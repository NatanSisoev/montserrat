// The panel: search, cards for needles, routes, places and spots, the planner, layers, safety, sources.
// Every function returns a list of elements; main.js puts them in the panel and moves the map.
import { h, s, out, num } from './dom.js';
import { CLASS, GROUP, plain } from './data.js';
import { called, foot, hm, instructions, km, pathsAt, piece, say, snap, spot } from './guide.js';
import { nearest } from './graph.js';
import { along, profile, strip } from './strip.js';
import { compass, origin, toLonLat } from './geo.js';
import { link as address } from './files.js';
import { toOutline } from './passages.js';

// ---------- small parts ----------
const PIC = { needle: 'M2 20C6 19 5 8 9 4c2-2 4 0 5 5 1 6 1 10 6 11', route: 'M3 19c6-1 2-7 8-8s3-6 8-8', path: 'M3 19c6-1 2-7 8-8s3-6 8-8', place: 'M11 3 19 19H3Z', code: 'M3 5h16v12H3ZM7 11h8', region: 'M1 19 6 9l3 4 5-10 7 16', area: 'M1 19 6 9l3 4 5-10 7 16', lost: 'M7 8c0-6 9-5 8 0-1 3-4 3-4 6M11 18v1', plan: 'M4 18a2 2 0 1 0 .1 0M18 4 14 14' };
export const pic = (k) => s('svg', { viewBox: '0 0 22 22', width: 22, height: 22, class: 'g', 'aria-hidden': 'true' }, s('path', { d: PIC[k] || PIC.place, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
export const sideMark = (side) => s('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': 'true' }, side === 'left' || side === 'right' ? s('path', { d: side === 'left' ? 'M13 2 2 8l11 6Z' : 'M3 2l11 6-11 6Z', style: `fill:var(--pen-${side === 'left' ? 'violet' : 'ochre'});stroke:var(--ink);stroke-width:1.4;stroke-linejoin:round` }) : s('path', { d: side === 'over' ? 'M2 13C5 3 11 3 14 13' : side === 'gap' ? 'M4 2v12M12 2v12' : side === 'turn' ? 'M8 14V8L3 3M8 8l5-5' : side === 'warn' ? 'M8 2v7M8 12v1.5' : 'M8 5a3 3 0 1 0 .1 0', style: 'fill:none;stroke:var(--ink);stroke-width:2;stroke-linecap:round;stroke-linejoin:round' }));
/** A short piece of line as it looks on the map. */
export function swatch(id) {
  const col = { easy: 'green', path: 'blue', hands: 'red', gear: 'red', faint: 'blue' }[id], st = `stroke:${col ? `var(--pen-${col})` : 'var(--ink-soft)'};stroke-width:${id === 'road' ? 1.6 : 3};stroke-linecap:round;fill:none`;
  return s('svg', { viewBox: '0 0 34 12', width: 34, height: 12, 'aria-hidden': 'true' }, s('path', { d: 'M2 6H32', style: st + (id === 'faint' ? ';stroke-dasharray:.1 5.5' : '') }), id === 'gear' && s('path', { d: 'M7 2.5v7M14 2.5v7M21 2.5v7M28 2.5v7', style: st.replace('width:3', 'width:1.6') }));
}
const word = (t, on, f, attrs) => h('button', { type: 'button', class: 'word', 'aria-pressed': on === null ? null : String(!!on), onclick: f, ...attrs }, t);
const link = (t, f) => h('button', { type: 'button', class: 'link', onclick: f }, t);
const row = (k, t, d, f) => h('li', h('button', { type: 'button', class: 'line', onclick: f }, pic(k), h('span', { class: 't' }, t), d && h('span', { class: 'd' }, d)));
const facts = (list) => h('dl', { class: 'facts' }, list.filter((f) => f && f[1]).map(([a, b]) => [h('dt', a), h('dd', b)]));
const list = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const cap = (t) => { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1); };
const more = (title, make, open) => { const d = h('details', { open: open || null }, h('summary', title)); let done = false; const fill = () => { if (d.open && !done) { done = true; d.append(...list(make()).flat(3).filter(Boolean)); } }; d.addEventListener('toggle', fill); if (open) fill(); return d; };
export const date = (t) => { if (!t) return ''; const m = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?/.exec(t); return m ? [m[3] && +m[3], m[2] && ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1], m[1]].filter(Boolean).join(' ') : String(t); };
const sources = (urls, lead = 'Sources: ') => { const U = [...new Set(list(urls))].filter((u) => /^https:/.test(u)); if (!U.length) return null; const seen = new Map(); return h('p', { class: 'src' }, U.length > 1 ? lead : lead.replace('Sources', 'Source'), U.map((u, i) => { let n = ''; try { n = new URL(u).hostname.replace(/^www\./, ''); } catch {} const c = (seen.get(n) || 0) + 1; seen.set(n, c); return [i ? ', ' : '', out(u, c > 1 ? `${n} (${c})` : n)]; }), '.'); };
const LICENCE = { 'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/', 'CC BY 2.5': 'https://creativecommons.org/licenses/by/2.5/', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/' };
const back = (app) => app.stack.length > 1 && h('button', { type: 'button', class: 'back', onclick: () => app.back() }, 'Back');
const metres = (d) => (d < 1.5 ? 'touching the rock' : `${Math.round(d)} m from the rock`);

// ---------- find ----------
const CLASSICS = [['travessa-agulles', 'Among the needles from la Portella to Coll de les Agulles'], ['travessa-frares', 'The crest of the Enchanted Friars, with roped steps'], ['cami-portella', 'The marked path under the needles, to the refuge'], ['cami-nou-sant-jeroni', 'The balcony path to the highest top'], ['travessa-integral', 'The whole mountain, west to east']];
export function find(app) {
  const { D } = app, box = h('input', { type: 'search', id: 'q', placeholder: `Cavall Bernat, 57, Coll de Port${D.codes.length ? ', E104' : ''}`, autocomplete: 'off', 'aria-label': `Search needles, routes${D.codes.length ? ', places and signpost codes' : ' and places'}`, value: app.query || '' }), res = h('div', { id: 'results' });
  const show = () => { app.query = box.value; const q = box.value.trim(); res.replaceChildren(...(q ? results(app, q) : start(app)).flat(3).filter(Boolean)); };
  box.addEventListener('input', show); box.addEventListener('keydown', (e) => { if (e.key === 'Enter') res.querySelector('.line')?.click(); }); show();
  return [h('p', { class: 'lede' }, 'Every needle, every path, and which side of the rock the path takes.'), app.newer && h('p', { class: 'note' }, 'There is a newer version of this map. ', link('Load it', () => location.reload())), app.stale && h('p', { class: 'note' }, app.stale === 'old' ? 'There is a newer map than the copy on this device. The copy still works. ' : 'The copy of the map on this device is not complete any more. ', link(app.stale === 'old' ? 'Copy the new one' : 'Copy it again', () => app.go('layers')), ' before you go.'), h('p', { style: 'margin-top:14px' }, box), res];
}
export function hit(app, o) {
  const { D } = app;
  if (o.kind === 'needle') { const n = D.needles[o.k]; return { key: 'needle-' + n.i, pic: 'needle', t: o.name, d: [o.number && `number ${o.number}`, o.name !== n.n && `also ${n.n}`, n.section && `${n.section}, ${D.regions[n.region]}`, `${num(n.z)} m`].filter(Boolean).join(', ') }; }
  if (o.kind === 'route') { const r = D.routes[o.k]; return { key: 'route-' + r.id, pic: 'route', t: r.n, d: routeLine(r) }; }
  if (o.kind === 'place') { const p = D.places[o.k]; return { key: 'place-' + o.k, pic: 'place', t: p.n, d: KIND[p.k] || 'place' }; }
  if (o.kind === 'code') { const c = D.codes[o.k]; return { key: 'code-' + c.c, pic: 'code', t: c.c, d: `Emergency code on a signpost${c.w ? `: ${c.w}` : ''}` }; }
  if (o.kind === 'region') return { key: 'region-' + o.k, pic: 'region', t: D.regions[o.k], d: 'Region' };
  if (o.kind === 'area') { const l = D.labels[o.k]; return { key: 'area-' + o.k, pic: 'area', t: l.n, d: { gully: 'Gully or stream', ridge: 'Ridge', wall: 'Wall' }[l.k] || 'Area' }; }
  if (o.kind === 'path') return { key: 'path-' + o.k[0], pic: 'path', t: o.name, d: 'Path' };
  return { key: 'lost-' + o.k, pic: 'lost', t: o.name, d: 'In the lists, but no source gives its position' };
}
function results(app, q) {
  const R = app.D.find(q, 40); if (!R.length) return [h('p', { class: 'note' }, `Nothing found for “${q}”. Try part of the name, without el or la, or the number from a climbing guide.`)];
  return [h('ul', { class: 'rows', style: 'margin-top:10px' }, R.map((o) => { const x = hit(app, o); return row(x.pic, x.t, x.d, () => app.go(x.key)); }))];
}
function start(app) {
  const { D } = app; return [
    h('h3', 'Start with a classic'), h('ul', { class: 'rows' }, CLASSICS.map(([id, t]) => { const r = D.routes.find((q) => q.id === id); return r && row('route', r.n.replace(/ \(.*$/, ''), t, () => app.go('route-' + id)); })),
    h('h3', 'Or pick a region'), h('div', { class: 'words' }, Object.entries(D.regions).map(([k, n]) => word(n, null, () => app.go('region-' + k)))),
    h('p', { class: 'note' }, 'You can also tap any rock, path or spot on the map. ', app.phone ? 'Two fingers turn and tilt it.' : 'Drag to move, right-drag to turn and tilt, scroll to zoom.'),
    h('p', { class: 'note' }, `${num(D.needles.filter((n) => n.n).length)} named rocks, ${num(D.routes.length)} routes and ${num(D.graph.edges.filter((e) => e.walk && !e.own).reduce((a, e) => a + e.len, 0) / 1000)} km of paths. The map is a guide, not a guarantee: paths change and lines can be some metres off. Read `, link('safety', () => app.go('safety')), ' before you go.'),
  ];
}

// ---------- needle ----------
const picture = (name, attrs) => { const img = h('img', attrs); address(name).then((u) => { img.src = u; }, () => {}); return img; };
export function needle(app, k) {
  const { D } = app, n = D.needles[k], P = pathsAt(D, k), F = foot(D, k), routes = [...new Set(P.flatMap((p) => p.routes))].map((i) => D.routes[i]), e = n.e, C = D.climbs[n.i] || [];
  const near = []; for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const i of D.index.G.get(`${Math.floor(n.x / 100) + u},${Math.floor(n.y / 100) + v}`) || []) if (i !== k && D.needles[i].n && !near.includes(i)) near.push(i); near.sort((a, b) => Math.hypot(D.needles[a].x - n.x, D.needles[a].y - n.y) - Math.hypot(D.needles[b].x - n.x, D.needles[b].y - n.y));
  const up = e && (e.grade === 'walk' ? cap(e.note && e.note !== 'walk to the top' ? `walking: ${e.note}` : 'you can walk to the top') : `Climbers’ grade ${e.grade}${e.length_m ? `, ${e.length_m} m` : ''}${e.note ? `: ${e.note}` : ''}`);
  return [
    back(app), h('h2', n.n || 'Unnamed rock'), n.a && h('p', { class: 'sub' }, `Also ${n.a.join(', ')}`), n.q && h('p', { class: 'lede small' }, /[.!?]$/.test(n.q) ? n.q : n.q + '.'),
    n.photo && h('figure', { class: 'photo' }, picture(`photos/${n.photo.f}`, { alt: `Photo of ${n.n}`, width: n.photo.w, height: n.photo.h }), h('figcaption', `Photo: ${n.photo.by}, `, out(LICENCE[n.photo.lic], n.photo.lic), ', made smaller. ', out(n.photo.u, 'Original'))),
    facts([['Top', `${num(n.z)} m above the sea`], n.f && ['Stands', n.tall - n.short > 8 ? `${num(Math.max(0, n.short))} m above its uphill foot, ${num(n.tall)} m above its downhill foot` : `${num(n.tall)} m above its foot`],
      n.section && ['Where', [`${n.section}, in `, link(D.regions[n.region], () => app.go('region-' + n.region))]], n.g && [n.g.length > 1 ? 'Numbers' : 'Number', `${n.g.join(', ')} in the climbers’ lists`],
      ...app.D.zones.filter((z) => z.p.some((r) => toOutline(n.x, n.y, r).inside)).map((z) => ['Climbing', `Banned ${z.t}, ${z.for} (zone ${z.c}, dates of 2026)`]), ['Easiest way up', e ? [up, '. ', e.source && out(e.source)] : C.length ? 'Climbing routes only, listed below' : null]]),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button', onclick: () => app.planTo({ k }) }, 'Plan a walk here'), F && h('button', { type: 'button', class: 'button quiet only3d', onclick: () => app.standAt(F, n) }, 'See it from the path')),
    h('h3', P.length ? 'Paths that pass it' : 'No path passes it'),
    P.length ? h('ul', { class: 'rows' }, P.slice(0, 9).map((p) => h('li', h('button', { type: 'button', class: 'line', onclick: () => app.go('path-' + p.e) }, h('span', { class: 'g' }, swatch(CLASS[p.cls].id)), h('span', { class: 't' }, p.name || D.routes[p.routes[0]]?.n || 'Path'),
      h('span', { class: 'd' }, p.way === 'top' ? 'Goes to the top' : p.way === 'over' ? `Goes over it, ${Math.max(1, Math.round(p.below || 1))} m below the top` : [`On its ${p.way} side, ${metres(p.d)}. ${p.side ? `Walking ${p.going} you have it on your ${p.side} ` : 'The path runs straight at it or ends there.'}`, p.side && sideMark(p.side)])))))
      : h('p', F ? `The nearest mapped path is ${Math.round(F.d)} m from the rock.` : 'No mapped path comes within 600 m.'),
    routes.length > 0 && [h('h3', 'Routes along these paths'), h('div', { class: 'words' }, routes.slice(0, 12).map((r) => word(r.n.replace(/ \(.*$/, ''), null, () => app.go('route-' + r.id))))],
    near.length > 0 && [h('h3', 'Around it'), h('div', { class: 'words' }, near.slice(0, 7).map((i) => { const m = D.needles[i]; return word(`${m.n}, ${Math.round(Math.hypot(m.x - n.x, m.y - n.y) / 5) * 5} m ${compass(m.x - n.x, m.y - n.y, false)}`, null, () => app.go('needle-' + m.i)); }))],
    C.length > 0 && more(`Climbing routes (${C.length})`, () => h('ul', { class: 'plain' }, C.map((c) => h('li', out(`https://www.camptocamp.org/routes/${c.u}`, c.n), c.g ? `, ${c.g}` : '', c.h ? `, ${c.h} m` : '')))),
    n.d && [h('h3', 'Not certain'), h('ul', { class: 'plain' }, n.d.map((d) => h('li', d)))], n.m === 'bump' && !n.n && h('p', { class: 'note' }, 'Found in the laser height data. No list gives it a name.'), sources(n.l),
  ];
}

// ---------- routes ----------
const routeKm = (r) => (r.m && !r.part ? km(r.m) : typeof r.km === 'number' ? `${r.km} km` : r.m ? km(r.m) : null);
export const routeLine = (r) => [r.shut, routeKm(r), r.rope ? 'abseil descent' : r.hands && 'hands needed', !r.rope && r.gear && !/^(none|no)\b/i.test(r.gear) && 'equipped steps', !r.steps && 'no line on the map'].filter(Boolean).join(', ') || cap(r.kind);
export function routes(app) {
  const { D } = app, box = h('input', { type: 'search', id: 'rq', placeholder: 'Filter by name', autocomplete: 'off', 'aria-label': 'Filter routes by name', value: app.rq || '' }), kinds = h('div', { class: 'words', style: 'margin-top:12px' }), res = h('ul', { class: 'rows', style: 'margin-top:8px' });
  const show = () => { app.rq = box.value; const q = plain(box.value); kinds.replaceChildren(...Object.entries(GROUP).map(([g, t]) => word(`${t} (${D.routes.filter((r) => r.group === g).length})`, !q && app.group === g, () => { box.value = ''; app.group = g; show(); }))); const L = D.routes.filter((r) => (q ? [r.n, ...(r.alt || [])].some((t) => plain(t).includes(q)) : r.group === app.group)).sort((a, b) => !!b.steps - !!a.steps || a.n.localeCompare(b.n, 'ca')); res.replaceChildren(...(L.length ? L.map((r) => row(r.steps ? 'route' : 'place', r.n, routeLine(r), () => app.go('route-' + r.id))) : [h('li', h('p', { class: 'note' }, 'No route has that name.'))])); };
  app.group ||= 'traverse'; box.addEventListener('input', show); show(); const [top, foot] = tracks(app); return [...top, h('p', { style: 'margin-top:12px' }, box), kinds, res, ...foot];
}
/** Tracks people bring themselves: a file saved from Wikiloc, a watch or another app. */
function tracks(app) {
  const file = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { const f = [...file.files]; file.value = ''; if (f.length) app.openFiles(f); } }), said = app.said; app.said = '';
  return [[h('div', { class: 'duo' }, h('h2', 'Routes'), h('button', { type: 'button', class: 'button quiet', onclick: () => file.click() }, 'Open a GPX file'), file), said && h('p', { class: 'note warn', role: 'alert' }, said),
    ...(app.tracks.length ? [h('h3', 'Your own tracks'), h('ul', { class: 'rows', style: 'margin:4px 0 22px' }, app.tracks.map((t) => row('route', t.n, null, () => app.go('track-' + t.id))))] : [])],
  [h('h3', 'Tracks from Wikiloc and other apps'), h('p', { class: 'note' }, 'Save the track there as a GPX file, then open it with the button at the top, or drop it on this page. You get the same strip as for the other routes, with the rocks on your left and right. The file stays on this device.')]];
}
/** How a track was put on the map, in words. */
export function trackNote(m, t) {
  const holes = [m.filled > 30 && `${km(m.filled)} were not recorded; there the app follows the shortest known path`, m.hole > 1 && `${km(m.hole)} were not recorded and follow no known path, so there is only a straight line and no sides are given`].filter(Boolean).join('; ');
  const far = m.off >= 1 ? `, on average ${Math.round(m.off)} m from your recording` : '', rest = [t.o > 200 && `${km(t.o)} of the track lie outside this map`, t.l > 100 && `${km(t.l)} in separate pieces are left out`].filter(Boolean).join('; ');
  return [!m.own ? `It follows known paths all the way, so it is drawn on them${far}.` : !m.known ? 'It follows no known path on this map, so the line is the recording itself. Between tall rocks a recording can be 10 m or more off, so check each side with your own eyes.' : `${km(m.known)} follow known paths and are drawn on them${far}. The other ${km(m.own)} are on no known path: there the line is the recording itself, which between tall rocks can be 10 m or more off, so check each side with your own eyes.`, holes && `${holes}.`, rest && `${rest}.`, 'The thin line is your recording.'].filter(Boolean).join(' ');
}
const statusOf = (r) => { const t = typeof r.status === 'string' ? r.status : r.status?.state; return t ? [cap(t), r.status.date ? ` (${date(r.status.date)})` : '', '. ', r.status.source && out(r.status.source)] : null; };
function told(app, r, reversed) {                    // what the written descriptions say about a route
  return [
    list(r.wrong).length > 0 && h('div', { class: 'entry' }, h('span', { class: 'title' }, 'Where people go wrong'), h('ul', { class: 'plain' }, list(r.wrong).map((t) => h('li', t))), reversed && h('p', { class: 'sub' }, 'Written for the other direction.')),
    facts([['Open?', statusOf(r)], ['Paint marks', r.marks && cap(r.marks)], ['Equipment', r.gear && cap(r.gear)], ['Exposure', r.air && cap(r.air)], ['Difficulty', r.diff && cap(r.diff)], ['Published time', r.time && cap(r.time)], ['Published length', r.km && (r.part || !r.steps) && `${r.km}${typeof r.km === 'number' ? ' km' : ''}`], ['From', r.start && cap(r.start)], ['To', r.end && cap(r.end)]]),
    list(r.via).length > 0 && more('Points along it, from written descriptions', () => h('ol', { class: 'plain' }, r.via.map((v) => h('li', cap(v))))),
    list(r.sides).length > 0 && more(`Published notes on which side (${r.sides.length})`, () => [h('p', { class: 'sub' }, 'Copied in short form from written descriptions. The strip above is worked out from the terrain on its own.'), h('ul', { class: 'plain' }, r.sides.map((q) => h('li', h('b', q.needle), `: ${q.side}${q.note ? `. ${cap(q.note)}` : ''}${q.travel ? ` (${q.travel})` : ''}`)))]),
    r.notes && h('p', { class: 'note' }, r.notes), sources(r.src),
  ];
}
/** A route nobody has drawn: only words. */
export function textRoute(app, r) {
  return [back(app), h('h2', r.n), r.alt && h('p', { class: 'sub' }, `Also ${r.alt.join(', ')}`), h('p', { class: 'lede small' }, cap(r.kind) + '.'), h('p', { class: 'note' }, r.group === 'place' ? 'This is a place rather than a walk.' : 'There is no line for it on the map: no source draws one that fits the known paths. The text below is what the descriptions say.'),
    r.at && h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button', onclick: () => app.planTo({ x: r.at.x, y: r.at.y, t: r.at.n }) }, 'Plan a walk here')), told(app, r, false)];
}

// ---------- a walk: a route, a path or a plan ----------
const LINE_FROM = { 'park map': 'Line from the park’s own map.', 'official track': 'Line from the park’s published track.', 'OpenStreetMap name': 'Line from OpenStreetMap, by name.', 'waymarked in OpenStreetMap': 'Line from the waymarked route in OpenStreetMap; only the part inside this map.', 'places in the description': 'Nobody publishes this line. It joins the places named in the description along known paths, so check it against the text.', 'main places in the description': 'The line joins the main places named in the description along known paths.' };
export function walkCard(app, W, o) {
  const { D } = app, r = o.route, w = app.width(), hard = W.hard, reversed = !!o.reversed, first = W.S.findIndex((q) => q >= W.len / 2), upFirst = W.line.slice(0, first + 1).reduce((a, p, i, L) => a + (i ? Math.max(0, p[2] - L[i - 1][2]) : 0), 0);
  const closed = Map.groupBy ? [...Map.groupBy(hard.filter((q) => q.why), (q) => q.why)] : [...new Set(hard.filter((q) => q.why).map((q) => q.why))].map((k) => [k, hard.filter((q) => q.why === k)]), gear = hard.filter((q) => q.kind === 'gear'), hands = hard.filter((q) => q.kind === 'hands'), handsM = hands.reduce((a, q) => a + q.to - q.from, 0), gearM = gear.filter((q) => q.rope === undefined).reduce((a, q) => a + q.to - q.from, 0), gullies = [...gear.filter((q) => q.rules).sort((a, b) => a.grave - b.grave).reduce((m, q) => m.set(q.canal, q), new Map()).values()].sort((a, b) => b.grave - a.grave), worst = gullies[0]?.grave || 0, abseil = gullies.some((q) => q.rope !== undefined);
  const title = W.high - W.low < 30 ? 'It stays almost level' : W.up > W.down * 2.5 ? `It climbs ${num(W.up)} m, ${upFirst > W.up * 0.65 ? 'most of it in the first half' : upFirst < W.up * 0.35 ? 'most of it in the second half' : 'evenly'}` : W.down > W.up * 2.5 ? `It goes down ${num(W.down)} m` : `Up ${num(W.up)} m and down ${num(W.down)} m`;
  const place = (d, i) => app.mark(d, i), box = h('div'), views = h('div', { class: 'words', style: 'margin-top:26px' });
  const LONG = 2600, pieces = Math.max(1, Math.ceil(W.len / 2000)); let strips = [];
  const draw = (a, b) => { const V = pieces === 1 ? W : piece(D, W, a, b), g = strip(D, V, w, { onpick: (i) => app.go('needle-' + D.needles[i].i), onmove: (d, i) => place(d === null ? null : a + d, i), all: app.allRocks }); strips.push({ a, b, g }); return g; };
  const asStrip = () => { strips = []; app.strips = strips; return [h('p', { class: 'sub', style: 'margin-top:12px' }, 'The path pulled straight. Read it from the bottom up, so left on the page is left on the ground.'), h('div', { class: 'sides' }, h('span', { class: 'l' }, h('i'), 'On your left'), h('span', { class: 'r' }, 'On your right', h('i'))), W.len <= LONG ? draw(0, W.len) : Array.from({ length: pieces }, (_, i) => { const a = (W.len * i) / pieces, b = (W.len * (i + 1)) / pieces; return more(`${(a / 1000).toFixed(1)} to ${(b / 1000).toFixed(1)} km`, () => draw(a, b), i === 0); })]; };
  const asWords = () => { app.strips = []; const I = instructions(D, W, app.allRocks), ol = h('ol', { class: 'steps' }), add = (from) => { for (const q of I.slice(from, from + 150)) { const li = h('li', h('button', { type: 'button', onclick: () => { place(q.at, q.i ?? null); app.lookAt(q.at); } }, h('span', { class: 'a' }, q.at < 950 ? `${Math.round(q.at)} m` : `${(q.at / 1000).toFixed(2)} km`), sideMark(q.side && (q.k === 'side' || q.k === 'starts' || q.k === 'ends' || q.k === 'round') ? q.side : q.k === 'top' ? 'over' : q.k), h('span', { class: q.k === 'turn' || q.k === 'warn' ? 'strong' : null }, q.text))); li.dataset.at = q.at; ol.append(li); } if (from + 150 < I.length) { const m = h('li', h('button', { type: 'button', class: 'word', style: 'display:block;width:auto', onclick: () => { m.remove(); add(from + 150); } }, `Show ${Math.min(150, I.length - from - 150)} more`)); ol.append(m); } }; add(0); return [ol]; };
  const show = () => { views.replaceChildren(word('As a strip', !app.words, () => { app.words = false; show(); }), word('In words', app.words, () => { app.words = true; show(); }), word('Unnamed rocks too', app.allRocks, () => { app.allRocks = !app.allRocks; show(); })); box.replaceChildren(...(app.words ? asWords() : asStrip()).flat(3).filter(Boolean)); };
  const P = profile(D, W, w, { onmove: (d) => place(d) }); app.profile = P; show(); const said = h('p', { class: 'sub', role: 'status', style: 'margin-top:8px' });
  const known = r && r.sure && r.sure !== 'high' && `How sure the descriptions are: ${r.sure}.`;
  return [
    back(app), h('h2', o.title), r?.alt && h('p', { class: 'sub' }, `Also ${r.alt.join(', ')}`), o.sub && h('p', { class: 'sub' }, o.sub),
    h('div', { class: 'big' }, [[km(W.len), 'long'], [`${num(W.up)} m`, 'up'], [`${num(W.down)} m`, 'down'], !abseil && [hm(W.min), 'walking, without stops']].filter(Boolean).map(([a, b]) => h('div', h('b', a), h('span', b)))),
    o.note && h('p', { class: 'note' }, o.note),
    closed.length > 0 && h('div', { class: 'entry' }, h('span', { class: 'title warn' }, 'Closed in part'), h('ul', { class: 'plain' }, closed.map(([t, L]) => h('li', `${t}. ${cap(km(L.reduce((a, q) => a + q.to - q.from, 0)))} of this walk.`)))),
    W.notes.length > 0 && h('div', { class: 'entry' }, h('span', { class: 'title' }, 'Ask before you go'), h('ul', { class: 'plain' }, W.notes.map((q) => h('li', `${q.text}.`)))),
    W.extra && h('div', { class: 'entry' }, h('span', { class: 'title' }, 'Hands or equipment needed somewhere'), h('p', W.extra)),
    (gear.length > 0 || hands.length > 0) && h('div', { class: 'entry' }, h('span', { class: worst > 1 ? 'title warn' : 'title' }, worst === 4 ? 'Closed' : worst === 3 ? 'Wrong way round' : abseil ? 'Abseil descent, not a walk' : gearM > 40 ? 'Not a normal path' : handsM > 4 ? 'Hands needed in places' : 'One equipped step'), h('ul', { class: 'plain' }, gullies.map((q) => h('li', h('b', q.canal), '. ', q.says.map((t, i) => (i === 0 && q.grave > 1 ? [h('span', { class: 'warn' }, `${t}.`), ' '] : `${t}. `)), q.link && out(q.link, 'Park page'))), gearM > 0 && h('li', gearM > 40 ? `Ropes, chains or irons in places along ${km(gearM)}. Nobody checks them for you.` : `A rope, chain or irons for about ${Math.max(5, Math.round(gearM / 5) * 5)} m.`), handsM > 4 && h('li', `Steep rock or graded scrambling along ${km(handsM)}.`))),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button only3d', onclick: () => app.tourStart() }, 'Walk it in 3D'), h('button', { type: 'button', class: 'button quiet', onclick: () => app.reverse() }, 'Turn round'), app.canSave && h('button', { type: 'button', class: 'button quiet', onclick: async () => { said.textContent = 'Saving.'; said.textContent = await app.saveGpx(); } }, 'Save GPX'), app.canLocate && h('button', { type: 'button', class: 'button quiet', onclick: () => app.follow() }, 'Follow with GPS'), o.track && h('button', { type: 'button', class: 'button quiet', onclick: () => app.dropTrack(o.track) }, 'Remove this track')), said, o.track?.u && h('p', { class: 'note' }, out(o.track.u, 'Page of this track')),
    h('h3', title), P, views, box,
    r && told(app, r, reversed), h('p', { class: 'note' }, [r && LINE_FROM[r.line], r?.part && (r.part === 2 ? 'It stops before the end that the description names.' : 'Its length differs from the published one, so a piece may be missing or the source counts both ways.'), known, 'Sides and distances are worked out from the path line and the shape of each rock; near a rock the line can be some metres off.'].filter(Boolean).join(' ')),
  ];
}
/** A track while the ground under it is loading, or when it did not arrive. */
export const waiting = (app, t, retry) => [back(app), h('h2', t.n), h('p', { class: 'note', role: 'status' }, retry ? 'The ground under this track did not load, so its heights and sides cannot be worked out. Check the connection.' : 'Reading the ground under your track.'), retry && h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button', onclick: retry }, 'Try again'))];
export function pathFacts(app, i) {
  const e = app.D.graph.edges[i], SAC = ['', 'T1, hiking', 'T2, mountain hiking', 'T3, demanding mountain hiking', 'T4, alpine hiking, hands needed', 'T5, demanding alpine hiking', 'T6, difficult alpine hiking'], names = { osm: 'OpenStreetMap', park: 'park map', equipped: 'park map of equipped ways', bombers: 'fire service map', icgc: 'ICGC topographic map' };
  return [`${CLASS[e.cls].name}${e.t ? ` (SAC ${SAC[e.t]})` : ''}`, e.x && (e.vf ? 'closed for good, its irons were taken out in 2019' : 'closed'), e.p && `marks: ${e.p}`, e.r && e.r.join(', '), `drawn on: ${[...new Set([e.s ?? app.D.graph.sources.indexOf('osm'), ...(e.also || [])])].map((q) => names[app.D.graph.sources[q]] || app.D.graph.sources[q]).join(', ')}`].filter(Boolean).join('; ') + '.';
}

// ---------- places, codes, regions, spots ----------
export const KIND = { refuge: 'Mountain refuge', parking: 'Car park', hermitage: 'Hermitage or chapel', cave: 'Cave', spring: 'Spring', station: 'Station', view: 'Viewpoint', poi: 'Place', pass: 'Pass or gap', defib: 'Defibrillator', phone: 'Emergency phone', rest: 'Rest area', rescue: 'Rescue point', start: 'Place to start', junction: 'Path junction' };
const planButtons = (app, q) => h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button', onclick: () => app.planTo(q) }, 'Plan a walk here'), h('button', { type: 'button', class: 'button quiet', onclick: () => app.planFrom(q) }, 'Start from here'), h('button', { type: 'button', class: 'button quiet only3d', onclick: () => app.stand(q.x, q.y) }, 'Stand here'));
function around(app, x, y) {
  const { D } = app, [p] = nearest(D.graph, x, y, 400, 1), rocks = [], seen = new Set(); for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const i of D.index.G.get(`${Math.floor(x / 100) + u},${Math.floor(y / 100) + v}`) || []) if (!seen.has(i) && D.needles[i].n) { seen.add(i); rocks.push(i); }
  const d = (q) => Math.hypot(q.x - x, q.y - y), way = (q) => `${Math.round(d(q) / 5) * 5} m ${compass(q.x - x, q.y - y)}`, code = D.codes.reduce((a, c) => (!a || d(c) < d(a) ? c : a), null); rocks.sort((a, b) => d(D.needles[a]) - d(D.needles[b]));
  const pt = p && spot(D, p);
  return [facts([['Nearest path', p && link(`${D.graph.edges[p.e].n || CLASS[D.graph.edges[p.e].cls].name}${p.d < 3 ? ', right here' : `, ${way({ x: pt[0], y: pt[1] })}`}`, () => app.go('path-' + p.e))], ['Nearest code for 112', code && d(code) > 3 && link(`${code.c}, ${way(code)}`, () => app.go('code-' + code.c))]]), rocks.length > 0 && [h('h3', 'Rocks around'), h('div', { class: 'words' }, rocks.slice(0, 9).map((i) => word(`${D.needles[i].n}, ${way(D.needles[i])}`, null, () => app.go('needle-' + D.needles[i].i))))]];
}
export function place(app, p) { const R = (p.r || []).map((id) => app.D.routes.find((r) => r.id === id)).filter(Boolean); return [back(app), h('h2', p.n), h('p', { class: 'sub' }, [KIND[p.k], p.z && `${num(p.z)} m`].filter(Boolean).join(', ')), p.d && h('p', { style: 'margin-top:12px' }, p.d), planButtons(app, { x: p.x, y: p.y, t: p.n }), R.length > 0 && [h('h3', 'Routes'), h('div', { class: 'words' }, R.map((r) => word(r.n.replace(/ \(.*$/, ''), null, () => app.go('route-' + r.id))))], around(app, p.x, p.y), sources(p.src)]; }
export function code(app, c) { return [back(app), h('h2', c.c), h('p', { class: 'lede small' }, 'When you stand at this signpost, read its code to the 112 operator and they know where you are.'), h('p', { style: 'margin-top:10px' }, [c.w, c.old && 'This signpost is only on an older list and may have gone.'].filter(Boolean).join('. ')), !c.old && h('p', { class: 'src' }, 'Position from the park’s map of 27 November 2026. The code on the post itself is the one that counts.'), planButtons(app, { x: c.x, y: c.y, t: `Signpost ${c.c}` }), around(app, c.x, c.y)]; }
export function area(app, l) { return [back(app), h('h2', l.n), h('p', { class: 'sub' }, { gully: 'Gully or stream', ridge: 'Ridge', wall: 'Wall' }[l.k] || 'Area'), planButtons(app, { x: l.x, y: l.y, t: l.n }), around(app, l.x, l.y)]; }
export function lost(app, u) { return [back(app), h('h2', u.n), h('p', { style: 'margin-top:12px' }, `${u.g ? `Number ${u.g.join(', ')}. ` : ''}The climbers’ lists name this rock${u.s ? ` in the ${u.s} section` : ''}, but no source gives its position, so it is not on the map.`)]; }
export function ground(app, q) { const [lo, la] = toLonLat(q.x, q.y); return [back(app), h('h2', 'This spot'), h('p', { class: 'sub' }, `${num(q.z)} m above the sea`), planButtons(app, { ...q, t: `Spot at ${num(q.z)} m` }), around(app, q.x, q.y), h('p', { class: 'src' }, `Latitude ${la.toFixed(5)}, longitude ${lo.toFixed(5)}. UTM 31N ${Math.round(q.x + origin[0])}, ${Math.round(q.y + origin[1])}.`)]; }
export function region(app, k) {
  const { D } = app, S = new Map(); D.needles.forEach((n, i) => { if (n.region == k && n.n) { if (!S.has(n.section)) S.set(n.section, []); S.get(n.section).push(i); } }); const R = D.routes.filter((r) => r.steps && r.steps.some((q) => { const p = D.graph.edges[q[0]].line[0]; return D.near(p[0], p[1]) == k; })).slice(0, 14);
  return [back(app), h('h2', D.regions[k]), h('p', { class: 'sub' }, `${[...S.values()].reduce((a, l) => a + l.length, 0)} named rocks in ${S.size} sections`), R.length > 0 && [h('h3', 'Routes through it'), h('div', { class: 'words' }, R.map((r) => word(r.n.replace(/ \(.*$/, ''), null, () => app.go('route-' + r.id))))], h('h3', 'Rocks by section'), [...S].sort((a, b) => b[1].length - a[1].length).map(([n, L]) => more(`${n} (${L.length})`, () => h('div', { class: 'words' }, L.sort((a, b) => parseFloat(D.needles[a].g?.[0] || 999) - parseFloat(D.needles[b].g?.[0] || 999) || D.needles[a].n.localeCompare(D.needles[b].n, 'ca')).map((i) => word(D.needles[i].g ? `${D.needles[i].g[0]} ${D.needles[i].n}` : D.needles[i].n, null, () => app.go('needle-' + D.needles[i].i))))))];
}

// ---------- plan ----------
export const LEVEL = { easy: 'Paths only', hands: 'Hands allowed', gear: 'Equipped ways too' };
export function plan(app) {
  const Q = app.plan, mk = (key, label, hint) => {
    const inp = h('input', { type: 'text', id: 'plan-' + key, placeholder: hint, autocomplete: 'off', value: Q[key]?.t || '' }), sug = h('ul', { class: 'rows' });
    inp.addEventListener('input', () => { const R = inp.value.trim() ? app.D.find(inp.value, 6).filter((o) => o.kind !== 'lost' && o.kind !== 'region') : []; sug.replaceChildren(...R.map((o) => { const x = hit(app, o); return row(x.pic, x.t, x.d, () => { app.setPoint(key, app.pointOf(x.key)); }); })); }); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') sug.querySelector('.line')?.click(); });
    return [h('label', { class: 'field' }, label, inp), sug, h('p', { class: 'sub only3d', style: 'margin-top:6px' }, link(app.picking === key ? 'Now tap the map' : 'Pick it on the map', () => app.pick(key)))];
  };
  return [h('h2', 'Plan a walk'), mk('a', 'From', 'Can Maçana'), mk('b', 'To', 'A needle, a pass, a refuge'), h('div', { class: 'words', style: 'margin-top:18px' }, Object.entries(LEVEL).map(([k, t]) => word(t, Q.level === k, () => { Q.level = k; app.go('plan'); }))),
    h('p', { class: 'note' }, { easy: 'Up to SAC T3. No scrambling and no equipped gullies.', hands: 'Also T4 and up, and steep rock. No equipped gullies.', gear: 'Also gullies with chains, ropes or irons that need no permit and are not closed at this time of year. Never abseil descents.' }[Q.level]),
    h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button', disabled: !(Q.a && Q.b) || null, onclick: () => app.go('walk') }, 'Show the walk'), h('button', { type: 'button', class: 'button quiet', disabled: !(Q.a && Q.b) || null, onclick: () => { [Q.a, Q.b] = [Q.b, Q.a]; app.go('plan'); } }, 'Swap'))];
}

// ---------- layers ----------
/** Copy the map to the device, or say why that does not work here. */
function keeping(app) {
  const no = app.canKeep(); if (no === null) return null; const said = h('p', { class: 'sub', role: 'status', style: 'margin-top:8px' }), head = [h('h3', 'Without a signal'), h('p', 'Large parts of the mountain have none. At home, add this page to your home screen, open it from there and then copy the map. An iPhone keeps the two copies apart, and may throw away the one in the browser after a week.')]; let busy = false;
  if (no) return [...head, h('p', { class: 'note' }, { browser: 'This browser cannot keep the map. Open the page in Safari, Chrome or Firefox itself: not in a private window, and not inside another app.', later: 'The page is getting ready for that. If no button appears here within a minute, load the page again.', newer: 'There is a newer version of this map. Load it first, then copy it.' }[no], no === 'newer' && [' ', link('Load it', () => location.reload())])];
  app.copied().then((c) => { if (!busy) said.textContent = c.map && c.old ? 'An older map is on this device and still works. Copy the new one when you have a good connection.' : c.photos ? 'The map and the photos are on this device.' : c.map ? 'The map is on this device, without photos.' : c.kept ? 'The browser has thrown away part of the copy. Copy the map again.' : ''; }, () => {});
  const go = (photos) => async () => {
    if (busy) return; busy = true; said.replaceChildren('Starting.'); let r; try { r = await app.keep(photos, (n, all) => { if (n % 5 === 0 || n === all) said.textContent = `${n} of ${all} files.`; }); } catch (e) { r = { bad: -1, full: e.name === 'QuotaExceededError' }; } busy = false;
    said.replaceChildren(...(r.full ? [`This device has no room left. The map needs ${photos ? '100' : '50'} MB. Make some room and press again: what has arrived is kept.`] : r.bad < 0 ? ['That did not work. Check the connection and press again.'] : r.bad ? [`${r.bad} files did not arrive. Press again to fetch the rest.`] : r.reload ? ['The new map is on this device. ', link('Load it', () => location.reload())] : ['The map is on this device. Open it once without a signal to check.']));
  };
  return [...head, h('div', { class: 'acts' }, h('button', { type: 'button', class: 'button', onclick: go(false) }, 'Copy the map, 50 MB'), h('button', { type: 'button', class: 'button quiet', onclick: go(true) }, 'With photos, 100 MB')), said];
}
export function layers(app) {
  const V = app.view, S = app.labels.state, tick = (t, d, on, f) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: on || null, onchange: (e) => { f(e.target.checked); app.save(); } }), h('span', t, d && h('small', d))), zones = app.D.zones.filter((z) => app.banned(z));
  return [h('h2', 'Layers'), h('div', { class: 'words', style: 'margin-top:14px' }, word('Relief', !V.look.photo, () => { app.photo(false); app.go('layers'); }), word('Aerial photo', V.look.photo, () => { app.photo(true); app.go('layers'); })),
    h('div', { style: 'margin-top:10px' }, tick('Paths', null, V.show.trails, (v) => { V.show.trails = v; S.trails = v; V.need(); }), !V.look.photo && tick('Contour lines', 'Every 5 m close up, then every 25 and 100 m', V.show.contours, (v) => { V.show.contours = v; V.need(); }), tick('Names of rocks', null, S.names, (v) => { S.names = v; V.need(); }), tick('Rocks without a name', 'Labelled when you are close', S.all, (v) => { S.all = v; V.need(); }), tick('Refuges, passes, springs, hermitages', null, S.places, (v) => { S.places = v; V.need(); }), app.D.codes.length > 0 && tick('Emergency codes on signposts', 'Read one to 112 and they know where you are', S.codes, (v) => { S.codes = v; V.need(); }),
      tick('Climbing bans', `By the calendar of ${app.D.zones[0]?.a.slice(0, 4)}, ${zones.length || 'no'} area${zones.length === 1 ? ' is' : 's are'} closed to climbing today and ${app.D.zones.length - zones.length} at other times of the year. They are for climbers, not for walkers.`, V.show.zones, (v) => { V.show.zones = v; app.drawZones(); })),
    keeping(app), h('h3', 'What the lines mean'), h('ul', { class: 'rows' }, CLASS.map((c) => h('li', { style: 'display:grid;grid-template-columns:44px 1fr;padding:8px 0;align-items:start' }, h('span', { style: 'padding-top:5px' }, swatch(c.id)), h('span', h('b', { style: 'font:700 16px/1.4 var(--sans)' }, c.name), c.note && h('span', { class: 'sub', style: 'display:block' }, c.note))))),
    h('p', { class: 'note' }, 'A path turns into thin dashes where a rock hides it. On a chosen walk, rocks on your left are violet and rocks on your right are ochre.')];
}

// ---------- safety and sources ----------
const STATE = { in_force: 'in force', planned: 'planned', unconfirmed: 'not confirmed', recurring: 'comes back every dry spell', open_with_warning: 'open, take care' };
export function safety(app) {
  const { D } = app, C = D.closures.filter((c) => !['lifted', 'no_closure_found'].includes(c.state) && !(/^\d{4}-\d\d-\d\d$/.test(c.to) && new Date(`${c.to}T23:59:59`) < Date.now())), old = Math.floor((Date.now() - new Date(D.checked)) / 864e5), topics = { climbing: 'Climbing', new_routes: 'New climbing routes', canals: 'Equipped gullies', groups: 'Groups', dogs: 'Dogs', bike: 'Bikes and horses', bivouac: 'Sleeping out', fire: 'Fire', drones: 'Drones', air: 'Paragliding and slackline', caving: 'Caves', nature: 'Plants, animals and rocks', hiking: 'Walking', safety: 'Your own risk' }, item = (c) => h('li', h('b', c.title), c.detail ? `. ${c.detail} ` : '. ', c.source && out(c.source));
  return [h('h2', 'Safety'), h('div', { class: 'entry' }, h('span', { class: 'title' }, 'In an emergency call 112'), h('p', 'Read out the code on the nearest signpost, such as E104 or a B-10 plate. ', D.codes.length > 0 && link('Show the codes on the map', () => { app.labels.state.codes = true; app.view.need(); app.half(); })), h('p', 'No phone signal? Walk back to the last 112 plate: those stand where a call goes through.')),
    h('p', { style: 'margin-top:16px' }, 'Rock near a path is steep, and the drops are real. A line on this map does not mean the way is safe, open or still there. Turn back when the way in front of you does not match.'),
    h('p', 'This is a private project, not an official map of the park or of the rescue services. It comes without any guarantee.'),
    old > 30 && h('p', { class: 'warn', style: 'margin-top:12px' }, `The lists below are from ${date(D.checked)}, ${old < 60 ? `${old} days` : `${Math.round(old / 30.4)} months`} ago. Closures, bans and timetables have changed since. Look at `, out('https://muntanyamontserrat.gencat.cat/', 'the park’s site'), ' first.'),
    h('h3', `Closed or in doubt on ${date(D.checked)}`), h('ul', { class: 'plain' }, C.map((c) => h('li', h('b', c.title), ` (${STATE[c.state] || c.state}${c.from ? `, from ${date(c.from)}` : ''}${c.to ? ` to ${date(c.to)}` : ''}). ${c.detail || ''} `, c.source && out(c.source)))),
    h('h3', 'Before you go'), h('ul', { class: 'plain' }, D.safety.filter((q) => q.kind === 'safety' && !/^Emergency number|^Give the code/.test(q.title)).map(item)), more(`Trains, cable car and buses, as of ${date(D.checked)}`, () => h('ul', { class: 'plain' }, D.safety.filter((q) => q.kind === 'transport').map(item))),
    h('h3', 'Rules of the park'), Object.entries(topics).map(([t, n]) => { const L = D.rules.filter((q) => q.topic === t); return L.length > 0 && more(`${n}${L.length > 3 ? ` (${L.length})` : ''}`, () => h('ul', { class: 'plain' }, L.map(item))); }),
    h('p', { class: 'src' }, 'Checked on 25 and 26 December 2026. Closures change: look at ', out('https://muntanyamontserrat.gencat.cat/', 'the park’s site'), ' on the day. ', link('Where the map data comes from', () => app.go('sources')))];
}
export function about(app) {
  const { D } = app, L = (u, n, t) => h('li', out(u, n), `. ${t}`);
  return [back(app), h('h2', 'Where this comes from'), h('p', { style: 'margin-top:14px' }, 'The rocks are measured, not drawn by eye. Laser height data at 50 cm gave every tooth of rock its outline and height; names, numbers and paths from public lists were then placed on them.'),
    h('ul', { class: 'plain', style: 'margin-top:14px' }, L('https://www.icgc.cat/', 'ICGC', 'Height models from laser scans (LiDAR), the 2020 orthophoto, topographic names and buildings. Institut Cartogràfic i Geològic de Catalunya, CC BY 4.0.'), L('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors', 'Most of the path network, grades and many names. ODbL.'), L('https://www.gencat.cat/patronatmontserrat/MapaRegEscPNMM/', 'Parc Natural de la Muntanya de Montserrat', 'Named needles, paths, equipped gullies, climbing bans and the emergency codes on signposts. Patronat de la Muntanya de Montserrat, Generalitat de Catalunya; map dated 27 November 2026.'), D.graph.sources.includes('bombers') && L('https://interior.gencat.cat/ca/arees_dactuacio/bombers/seguretat_a_la_muntanya/muntanya_de_montserrat/', 'Bombers de la Generalitat', 'Rock names, some paths, and what the places of the signposts are called.'), L('https://totmontserrat.cat/', 'Tot Montserrat', 'Facts on needles and routes, in our own words, checked against the other lists. Read it for the full descriptions.'), L('https://www.camptocamp.org/', 'Camptocamp.org', 'Climbing routes and grades. CC BY-SA.'), L('https://ca.wikipedia.org/wiki/Llista_de_les_roques,_parets_i_agulles_de_Montserrat', 'Viquipèdia', 'List of rocks, walls and needles. CC BY-SA 4.0. Photos carry their own credit.'), L('https://www.summitpost.org/montserrat/240731', 'SummitPost', 'Numbered needle list, to cross-check names.'), L('https://www.kpujo.com/', 'Kpujo', 'Climbers’ list of needles with positions, to cross-check names and places.')),
    h('h3', 'How the sides are worked out'), h('p', 'The app follows the path line in steps of two metres and looks where each rock’s outline lies. Out of 53 published statements such as “keep la Monja on your left”, 49 agree. The other four were looked at one by one and show no wrong side: one describes the way to the start, two say “between” for a pass with both rocks on the same hand, and one names a rock that is not on the map.'),
    h('h3', 'What it cannot tell you'), h('ul', { class: 'plain' }, h('li', 'Path lines can be off by 5 to 10 m, more under trees and between tall rocks.'), h('li', `${num(D.needles.filter((n) => n.d).length)} rocks carry a note because the sources disagree; ${num(D.unplaced.length)} names have no position and are only in the search.`), h('li', 'Overhangs, loose rock, missing chains and fallen trees are not in the height data.'), h('li', 'Walking times are calculated, without rests, for dry ground.')), h('h3', 'What you may reuse'), h('p', 'The path network, the list of rocks and the places contain data from OpenStreetMap. As databases they stay under its licence, the ODbL. What was selected from Viquipèdia and Camptocamp stays under CC BY-SA. Every photo names its author and licence.'), h('h3', 'Your data'), h('p', 'Your position, tracks and plans stay on this device. The page sends them nowhere.'), h('p', { class: 'src' }, 'Data collected on 25 and 26 December 2026.')];
}
export { say, called, snap, along };
