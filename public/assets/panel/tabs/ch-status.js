// CHARTERING · Vessel Status: read-only board of our ships for other departments (crew, supply …) — charterers and
// charter period, position, next port, cargo name, next dry dock and each port's agent with contact details.
// Data comes from Fleet, Port calls & agents, noon reports and Position Monitor (modules/chartering_status.php);
// the server sends only these fields, never hire, PDA / FDA, owners, bank or notes. Nothing is edited here.
// "Export PDF" (and Ctrl+P on this tab) prints a separate A4 report of the vessels on screen: the panel itself lives in a
// fixed-height scroll box, so printing the page as it is only gave the part that was visible.
import { h, fill, debounce, matches, fmtDate, daysBetween, today, isoDate, copyText, toast, store } from '../core/dom.js';
import { get } from '../core/api.js';
import { live } from '../core/live.js';
import { searchBox } from '../core/ui.js';

const PURPOSES = { load: 'Loading', disch: 'Discharging', load_disch: 'Load & disch', bunker: 'Bunkering', transit: 'Transit / canal', repair: 'Repair / dry dock', crew: 'Crew change', other: 'Other' };
const CALL_STATUS = { planned: ['Planned', 'gray'], nominated: ['Agent nominated', 'blue'], appointed: ['Agent appointed', 'blue'], arrived: ['Arrived', 'amber'],
    alongside: ['Alongside', 'green'], sailed: ['Sailed', 'purple'] };
const ROLES = { full: 'Full agency', protecting: 'Protecting agent', husbandry: 'Husbandry agent', other: '' };
const ENTITIES = ['ch_fleet', 'ch_fleet_addendum', 'ch_fleet_voyage', 'ch_port_call', 'ch_noon_report', 'ch_watch', 'ch_watch_event'];
const REFRESH_MS = 5 * 60 * 1000; // AIS positions arrive from the server's cron without a live change

/** Employment today — same rule as Fleet's fleetState (tabs/ch-fleet.js), worded for other departments. */
function employment(v, t = today()) {
    if (v.status === 'drydock') return ['In dry dock', 'amber'];
    if (v.status === 'idle') return ['Idle', 'gray'];
    if (v.status === 'open' || !v.charterers) return ['Open (no charter)', 'gray'];
    if (v.delivery_date && v.delivery_date > t) return [`Fixed · delivery ${fmtDate(v.delivery_date)}`, 'blue'];
    if (v.redel_max && v.redel_max < t) return [v.status === 'on_hire' ? 'On hire' : 'Redelivery due', v.status === 'on_hire' ? 'green' : 'amber'];
    if (v.redel_min && v.redel_min <= t) return ['On hire · redelivery window', 'amber'];
    return ['On hire', 'green'];
}

const stamp = (s) => { const m = String(s ?? '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}))?/); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4] ? ' ' + m[4] : ''}` : (s ? String(s) : ''); };
const days = (d) => { const n = daysBetween(today(), d); return n === null ? '' : n === 0 ? 'today' : n > 0 ? `in ${n} d` : `${-n} d ago`; };
const digits = (s) => String(s ?? '').replace(/[^\d+]/g, '');
const emails = (s) => String(s ?? '').split(/[;,\s]+/).map((x) => x.trim()).filter((x) => x.includes('@'));

/** 41.0350, 28.9700 → 41°02.1'N 028°58.2'E */
function latLon(lat, lon) {
    const part = (x, w, pos, neg) => { const a = Math.abs(x); const d = Math.floor(a); return `${String(d).padStart(w, '0')}°${((a - d) * 60).toFixed(1).padStart(4, '0')}'${x >= 0 ? pos : neg}`; };
    return `${part(lat, 2, 'N', 'S')} ${part(lon, 3, 'E', 'W')}`;
}

/** Hours from now to a port-local time (the port's zone when Ports knows it, else the browser's). */
function hoursTo(lt, tz) {
    if (!lt) return null;
    const wall = Date.parse(String(lt).replace(' ', 'T') + 'Z');
    if (!Number.isFinite(wall)) return null;
    let nowWall;
    try {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
            .formatToParts(new Date()).map((x) => [x.type, x.value]));
        nowWall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    } catch {
        nowWall = Date.now() - new Date().getTimezoneOffset() * 60000;
    }
    return (wall - nowWall) / 3600000;
}
const rel = (hrs) => (hrs === null ? '' : Math.abs(hrs) < 48 ? `${hrs >= 0 ? 'in ' : ''}${Math.round(Math.abs(hrs))} h${hrs < 0 ? ' ago' : ''}` : `${hrs >= 0 ? 'in ' : ''}${Math.round(Math.abs(hrs) / 24)} d${hrs < 0 ? ' ago' : ''}`);

/** The time that matters for a call now: ETA → ETB → ETD, or when it sailed. */
function callTime(c) {
    if (c.status === 'sailed') return c.atd ? ['Sailed', c.atd] : null;
    if (c.status === 'alongside') return c.etd ? ['ETD', c.etd] : c.ata ? ['Arrived', c.ata] : null;
    if (c.status === 'arrived') return c.etb ? ['ETB', c.etb] : c.etd ? ['ETD', c.etd] : c.ata ? ['Arrived', c.ata] : null;
    return c.eta ? ['ETA', c.eta] : null;
}

/** Where the vessel is now (port it lies at) and where it goes next. */
function whereabouts(v) {
    const at = v.calls.find((c) => c.status === 'arrived' || c.status === 'alongside');
    const next = v.calls.find((c) => !['arrived', 'alongside', 'sailed'].includes(c.status));
    const last = [...v.calls].reverse().find((c) => c.status === 'sailed');
    return { at, next, last };
}

/** Next port with the time that matters: port call → master's report → AIS destination. */
function nextPort(v, next) {
    return next ? [next.port, callTime(next)] : v.report_next ? [v.report_next.port, ['ETA', v.report_next.eta]]
        : v.ais_dest ? [v.ais_dest.dest, v.ais_dest.eta ? ['ETA (AIS)', v.ais_dest.eta] : null] : null;
}

function redelText(v) {
    return v.redel_min || v.redel_max
        ? `${v.redel_min ? fmtDate(v.redel_min) : '…'} – ${v.redel_max ? fmtDate(v.redel_max) : '…'}${v.redel_place ? ' · ' + v.redel_place : ''}` : (v.redel_place || '—');
}

const shipLine = (v) => [v.flag, v.vessel_type, v.imo ? `IMO ${v.imo}` : null, v.dwt ? `${Number(v.dwt).toLocaleString('en-US')} dwt` : null, v.teu ? `${v.teu} TEU` : null].filter(Boolean).join(' · ');
const posSource = (p) => (p.source === 'ais' ? 'AIS' : p.source === 'manual' ? 'manual' : 'master’s report');

function agentText(c) {
    return [c.agent_company, c.agent_person, ...emails(c.agent_email), ...emails(c.agent_ops_email).map((e) => `${e} (ops / 24h)`),
        c.agent_phone && `Tel ${c.agent_phone}`, c.agent_mobile && `Mobile ${c.agent_mobile}`].filter(Boolean).join('\n');
}

export async function mount(el, ctx) {
    el.lang = 'en';
    let data = { vessels: [], at: null };
    let search = store.get('ch_status_search', '');
    let loadedAt = null;
    const list = h('div.vs-grid');
    const info = h('span.dim.vs-updated');

    async function load() {
        try {
            data = await get('chartering/status');
            // Port calls don't carry the vessel name on this route — add it for the mail subject
            data.vessels.forEach((v) => v.calls.forEach((c) => { c.vessel = v.vessel; }));
            loadedAt = new Date();
            draw();
        } catch {
            fill(list, h('div.empty-state', 'Vessel status could not be loaded — check your connection and press Refresh.'));
        }
    }

    const shown = () => data.vessels.filter((v) => !search || matches([v.vessel, v.ex_name, v.imo, v.charterers, v.cargo, v.flag,
        ...v.calls.flatMap((c) => [c.port, c.country, c.agent_company, c.agent_person])].join(' '), search));

    function draw() {
        const rows = shown();
        info.textContent = `${rows.length}${rows.length !== data.vessels.length ? ' / ' + data.vessels.length : ''} vessels · updated ${loadedAt ? loadedAt.toTimeString().slice(0, 5) : '—'}`;
        if (!data.vessels.length) {
            fill(list, h('div.empty-state', 'No vessels yet. The board fills itself from the operations desk’s Fleet list.'));
            return;
        }
        fill(list, rows.length ? rows.map(card) : h('div.empty-state', 'No vessel matches the search.'));
    }

    function card(v) {
        const [state, cls] = employment(v);
        const { at, next, last } = whereabouts(v);
        const p = v.position;
        const nextLine = nextPort(v, next);
        const redel = redelText(v);
        const left = v.redel_max && v.redel_max >= today() ? `max ${days(v.redel_max)}` : '';

        return h('article.vs-card',
            h('header.vs-card__head',
                h('div.vs-card__name', h('b', v.vessel), v.ex_name ? h('small.dim', ` ex ${v.ex_name}`) : null,
                    h('div.vs-card__sub', shipLine(v))),
                h('span.ch-badge.' + cls, state)),
            h('dl.vs-kv',
                h('dt', 'Charterers'), h('dd', v.charterers ? h('b', v.charterers) : h('span.dim', '—'), v.period ? h('small.dim', ` · ${v.period}`) : null),
                v.delivery_date || v.delivery_place ? [h('dt', 'Delivery'), h('dd', [v.delivery_date ? fmtDate(v.delivery_date) : null, v.delivery_place].filter(Boolean).join(' · '))] : null,
                h('dt', 'Redelivery'), h('dd', redel, left ? h('small.dim', ` (${left})`) : null),
                h('dt', 'Now'), h('dd', at ? h('span', h('b', at.port), ` · ${CALL_STATUS[at.status]?.[0] ?? at.status}`, at.ata ? h('small.dim', ` since ${stamp(at.ata)} LT`) : null)
                    : p ? h('span', 'At sea') : last ? h('span', `Sailed ${last.port}`, last.atd ? h('small.dim', ` ${stamp(last.atd)} LT`) : null) : h('span.dim', '—')),
                h('dt', 'Position'), h('dd', p ? h('span',
                    h('a', { href: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=7/${p.lat}/${p.lon}`, target: '_blank', rel: 'noopener', title: 'Open on the map' }, latLon(p.lat, p.lon)),
                    h('small.dim', ` · ${stamp(p.at)} UTC · ${posSource(p)}${p.speed ? ` · ${p.speed} kn` : ''}${p.note ? ' · ' + p.note : ''}`)) : h('span.dim', 'no position yet')),
                h('dt', 'Next port'), h('dd', nextLine ? h('span', h('b', nextLine[0]), nextLine[1] ? h('small.dim', ` · ${nextLine[1][0]} ${stamp(nextLine[1][1])}${next ? ' LT · ' + rel(hoursTo(nextLine[1][1], next.tz)) : ''}`) : null) : h('span.dim', '—')),
                h('dt', 'Cargo'), h('dd', v.cargo || h('span.dim', '—')),
                h('dt', 'Next dry dock'), h('dd', v.next_dd ? h('span', fmtDate(v.next_dd), h('small.dim', ` (${days(v.next_dd)})`)) : h('span.dim', '—')),
                v.events.length ? [h('dt', 'Latest'), h('dd.vs-events', v.events.map((e) => h('span', `${e.code}${e.port ? ' ' + e.port : ''} ${stamp(e.at)}${e.tz ? ' ' + e.tz : ''}`)))] : null),
            v.calls.length ? h('div.vs-calls', v.calls.map(callRow))
                : h('p.dim.vs-nocall', v.last_voyage ? `No port call open · last voyage ${[v.last_voyage.load_port, v.last_voyage.disch_port].filter(Boolean).join(' → ')}` : 'No port call open'));
    }

    function callRow(c) {
        const t = callTime(c);
        const [label, cls] = CALL_STATUS[c.status] ?? [c.status, 'gray'];
        const mailTo = emails(c.agent_email);
        const cc = emails(c.agent_ops_email);
        const subject = encodeURIComponent(`MV ${c.vessel} / ${c.port}`);
        return h('section.vs-call' + (c.status === 'sailed' ? '.is-past' : ''),
            h('div.vs-call__head',
                h('b', c.port), c.country ? h('small.dim', ` ${c.country}`) : null,
                h('small.dim', ` · ${PURPOSES[c.purpose] ?? c.purpose ?? ''}${c.cargo ? ' · ' + c.cargo : ''}`),
                h('span.spacer'), h('span.ch-badge.' + cls, label)),
            t ? h('div.vs-call__time', `${t[0]} ${stamp(t[1])} LT`, h('small.dim', ` · ${rel(hoursTo(t[1], c.tz))}`),
                c.etb && t[0] !== 'ETB' && c.status !== 'sailed' ? h('small.dim', ` · ETB ${stamp(c.etb)}`) : null,
                c.etd && t[0] !== 'ETD' && c.status !== 'sailed' ? h('small.dim', ` · ETD ${stamp(c.etd)}`) : null) : null,
            c.agent_company ? h('div.vs-agent',
                h('div', h('span.dim', 'Agent: '), h('b', c.agent_company), ROLES[c.agent_role] ? h('small.dim', ` (${ROLES[c.agent_role]})`) : null, c.agent_person ? h('span', ` · ${c.agent_person}`) : null),
                h('div.vs-agent__links',
                    mailTo.length ? h('a', { href: `mailto:${mailTo.join(',')}?subject=${subject}${cc.length ? '&cc=' + cc.join(',') : ''}`, title: 'Write to the agent' }, '✉ ' + mailTo.join(', ')) : null,
                    cc.length ? h('small.dim', ` cc ${cc.join(', ')}`) : null,
                    c.agent_phone ? h('a', { href: `tel:${digits(c.agent_phone)}` }, '☎ ' + c.agent_phone) : null,
                    c.agent_mobile && c.agent_mobile !== c.agent_phone ? h('a', { href: `tel:${digits(c.agent_mobile)}` }, '📱 ' + c.agent_mobile) : null,
                    c.agent_mobile ? h('a.vs-wa', { href: `https://wa.me/${digits(c.agent_mobile).replace(/^\+/, '').replace(/^00/, '')}`, target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
                    h('button.tiny.ghost', { type: 'button', title: 'Copy the agent’s details', on: { click: () => { copyText(agentText(c)); toast('Agent details copied.'); } } }, '⧉ copy')))
                : h('div.vs-agent.dim', 'Agent not appointed yet'));
    }

    // ---- PDF / print report: one block per vessel on A4, only the vessels the search shows ----
    function reportShip(v) {
        const [state, cls] = employment(v);
        const { at, next, last } = whereabouts(v);
        const p = v.position;
        const nl = nextPort(v, next);
        const left = v.redel_max && v.redel_max >= today() ? ` (max ${days(v.redel_max)})` : '';
        const kv = (k, ...val) => [h('dt', k), h('dd', ...val)];
        return h('section.vsr-ship',
            h('header.vsr-ship__head',
                h('div', h('b.vsr-name', v.vessel), v.ex_name ? h('span.vsr-dim', ` ex ${v.ex_name}`) : null, h('div.vsr-dim', shipLine(v))),
                h('span.ch-badge.' + cls, state)),
            h('div.vsr-ship__body',
                h('dl.vsr-kv',
                    kv('Charterers', v.charterers ? h('b', v.charterers) : '—', v.period ? ` · ${v.period}` : ''),
                    v.delivery_date || v.delivery_place ? kv('Delivery', [v.delivery_date ? fmtDate(v.delivery_date) : null, v.delivery_place].filter(Boolean).join(' · ')) : null,
                    kv('Redelivery', redelText(v) + left),
                    kv('Now', at ? `${at.port} · ${CALL_STATUS[at.status]?.[0] ?? at.status}${at.ata ? ` since ${stamp(at.ata)} LT` : ''}`
                        : p ? 'At sea' : last ? `Sailed ${last.port}${last.atd ? ` ${stamp(last.atd)} LT` : ''}` : '—'),
                    kv('Position', p ? `${latLon(p.lat, p.lon)} · ${stamp(p.at)} UTC · ${posSource(p)}${p.speed ? ` · ${p.speed} kn` : ''}${p.note ? ' · ' + p.note : ''}` : 'no position yet'),
                    kv('Next port', nl ? h('span', h('b', nl[0]), nl[1] ? ` · ${nl[1][0]} ${stamp(nl[1][1])}${next ? ' LT' : ''}` : '') : '—'),
                    kv('Cargo', v.cargo || '—'),
                    kv('Next dry dock', v.next_dd ? `${fmtDate(v.next_dd)} (${days(v.next_dd)})` : '—'),
                    v.events.length ? kv('Latest', v.events.map((e) => `${e.code}${e.port ? ' ' + e.port : ''} ${stamp(e.at)}${e.tz ? ' ' + e.tz : ''}`).join(' · ')) : null),
                h('div.vsr-calls', v.calls.length ? v.calls.map(reportCall)
                    : h('p.vsr-dim', v.last_voyage ? `No port call open · last voyage ${[v.last_voyage.load_port, v.last_voyage.disch_port].filter(Boolean).join(' → ')}` : 'No port call open'))));
    }

    function reportCall(c) {
        const t = callTime(c);
        const times = [t ? `${t[0]} ${stamp(t[1])}` : null,
            c.status !== 'sailed' && c.etb && t?.[0] !== 'ETB' ? `ETB ${stamp(c.etb)}` : null,
            c.status !== 'sailed' && c.etd && t?.[0] !== 'ETD' ? `ETD ${stamp(c.etd)}` : null].filter(Boolean);
        const mail = emails(c.agent_email);
        const ops = emails(c.agent_ops_email);
        return h('div.vsr-call' + (c.status === 'sailed' ? '.is-past' : ''),
            h('div.vsr-call__head', h('b', c.port), c.country ? ` ${c.country}` : '',
                h('span.vsr-dim', ` · ${PURPOSES[c.purpose] ?? c.purpose ?? ''}${c.cargo ? ' · ' + c.cargo : ''}`),
                h('span.vsr-status', CALL_STATUS[c.status]?.[0] ?? c.status)),
            times.length ? h('div', times.join(' · ') + ' LT') : null,
            c.agent_company ? h('div.vsr-agent',
                h('div', 'Agent: ', h('b', c.agent_company), ROLES[c.agent_role] ? ` (${ROLES[c.agent_role]})` : '', c.agent_person ? ` · ${c.agent_person}` : ''),
                mail.length ? h('div', 'E-mail: ' + mail.join(', ')) : null,
                ops.length ? h('div', 'Ops / 24h: ' + ops.join(', ')) : null,
                c.agent_phone || c.agent_mobile ? h('div', [c.agent_phone ? `Tel ${c.agent_phone}` : null,
                    c.agent_mobile && c.agent_mobile !== c.agent_phone ? `Mobile ${c.agent_mobile}` : null].filter(Boolean).join(' · ')) : null)
                : h('div.vsr-dim', 'Agent not appointed yet'));
    }

    let restore = null;
    function buildReport() {
        if (restore) return;
        const rows = shown();
        let brand = '';
        try { brand = JSON.parse(document.getElementById('app')?.dataset.brand || '{}').ad || ''; } catch { /* no brand */ }
        const now = new Date();
        const rep = h('div.vs-report',
            h('header.vsr-head',
                h('div', h('div.vsr-title', 'Vessel Status'), brand ? h('div.vsr-dim', brand) : null),
                h('div.vsr-head__meta',
                    h('div', `${fmtDate(isoDate(now))} ${now.toTimeString().slice(0, 5)}`),
                    h('div.vsr-dim', `${rows.length} vessel${rows.length === 1 ? '' : 's'}${search ? ` · filter “${search}”` : ''}`),
                    h('div.vsr-dim', 'Port times local (LT) · positions UTC'))),
            rows.length ? rows.map(reportShip) : h('p', 'No vessel to show.'));
        const title = document.title;
        document.title = `Vessel Status ${isoDate(now)}`; // Chrome / Edge use it as the PDF file name
        document.body.append(rep);
        document.body.classList.add('vs-printing');
        restore = () => { rep.remove(); document.body.classList.remove('vs-printing'); document.title = title; restore = null; };
    }
    const afterPrint = () => restore?.();
    // Ctrl+P while this tab is open gives the same full report instead of the cut-off screen
    const beforePrint = () => { if (el.isConnected && el.getClientRects().length && data.vessels.length) buildReport(); };
    window.addEventListener('beforeprint', beforePrint);
    window.addEventListener('afterprint', afterPrint);

    function exportPdf() {
        if (!data.vessels.length) { toast('Nothing to export yet.'); return; }
        buildReport();
        window.print();
    }

    const reload = debounce(() => load(), 800);

    const finder = searchBox('Vessel, charterers, port, agent…', (q) => { search = q; store.set('ch_status_search', search); draw(); }, { value: search });
    fill(el, h('div.vs',
        h('div.toolbar', finder, info, h('span.spacer'),
            h('span.dim.vs-hint', 'Port times are local time (LT) · positions UTC'),
            h('button', { type: 'button', on: { click: () => reload() } }, 'Refresh'),
            h('button', { type: 'button', title: 'All vessels shown (search applies) as an A4 report — choose “Save as PDF” as the printer, or print it',
                on: { click: exportPdf } }, '⤓ Export PDF')),
        list));
    fill(list, h('div.empty-state', 'Loading…'));
    await load();

    const offs = ENTITIES.map((e) => live.on(e, () => reload()));
    const timer = setInterval(() => { if (!document.hidden) reload(); }, REFRESH_MS);
    return { dispose: () => { offs.forEach((off) => off()); clearInterval(timer); restore?.();
        window.removeEventListener('beforeprint', beforePrint); window.removeEventListener('afterprint', afterPrint); } };
}
