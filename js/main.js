// Starts the app and keeps the panel, the map and the chosen walk in step.
import { h, s, num } from './dom.js';
import { CLASS, load } from './data.js';
import { Terrain } from './terrain.js';
import { LINE, View } from './view.js';
import { Labels } from './labels.js';
import { foot, footing, instructions, km, snap, spot, walk } from './guide.js';
import { clean, effort, nearest, way } from './graph.js';
import { toOutline } from './passages.js';
import { along, compassMap } from './strip.js';
import { compass, gpx, toMap } from './geo.js';
import { Clock, Follower } from './follow.js';
import { address, fetched, json } from './files.js';
import { match, pack, read, settle, tidy, unpack } from './track.js';
import * as ui from './ui.js';

const $ = (id) => document.getElementById(id), body = $('body'), panel = $('panel'), hud = $('hud'), ahead = $('ahead'), RAD = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const small = matchMedia('(max-width: 820px)'), turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
const store = { get: () => { try { return JSON.parse(localStorage.getItem('montserrat') || '{}'); } catch { return {}; } }, set: (v) => { try { localStorage.setItem('montserrat', JSON.stringify(v)); return true; } catch { return false; } } };
let D, view, labels, terrain, spotAt = null, watch = null;

const app = window.app = {
  stack: [], strips: [], tracks: [], said: '', words: false, allRocks: false, walk: null, at: null, following: null, plan: { a: null, b: null, level: 'easy' }, picking: null,
  get phone() { return small.matches; }, canSave: !window.claude,
  get canLocate() { const p = document.permissionsPolicy || document.featurePolicy; return !!navigator.geolocation && window.isSecureContext && !window.claude && p?.allowsFeature?.('geolocation') !== false; },
  width() { const c = getComputedStyle(body); return Math.floor(body.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight)); },
};

// ---------- colours ----------
const probe = document.body.appendChild(h('i', { hidden: true })), pen = (name) => { probe.style.color = `var(${name})`; const m = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number); return { t: `rgb(${m[0]},${m[1]},${m[2]})`, v: m.slice(0, 3).map((x) => x / 255) }; };
function theme() {
  if (!view) return; const [paper, ink, soft, easy, path, hands, violet, ochre] = ['--paper', '--ink', '--ink-soft', '--easy', '--path', '--hands', '--pen-violet', '--pen-ochre'].map(pen);
  view.look.night = document.documentElement.dataset.theme === 'dark'; view.css = { ink: ink.t, paper: paper.t, halo: paper.t, left: violet.t, right: ochre.t }; app.classes = { easy: easy.t, path: path.t, hands: hands.t, gear: hands.t, faint: path.t, road: soft.t };
  view.colours = { paper: paper.v, ink: ink.v, soft: soft.v, left: violet.v, right: ochre.v, pick: path.v, easy: easy.v, path: path.v, hands: hands.v, gear: hands.v, faint: path.v, road: soft.v, stream: soft.v, rail: ink.v, track: ink.v, way: ink.v, zone: ink.v, width: { easy: 2.6, path: 2.4, hands: 2.6, gear: 2.2, faint: 2.2, road: 1.6, stream: 1.1, rail: 2, track: 1.3, pick: 3, zone: 2.6 } };
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', paper.t); view.need(); if (app.tour) app.tour.dirty = true;
}
document.addEventListener('themechange', theme);

// ---------- moving the map ----------
const cut = () => (small.matches ? (panel.dataset.sheet === 'low' ? 118 : innerHeight * 0.46) / view.h : 0);
/** The part of the map's height that no sheet and no instructions cover, on a phone. */
const free = () => (small.matches && !hud.hidden && panel.dataset.sheet === 'low' ? clamp((hud.getBoundingClientRect().top - $('map').getBoundingClientRect().top) / view.h, 0.3, 1) : 1 - cut());
function room() { if (!view || !$('legend')) return; $('legend').hidden = !hud.hidden; $('credit').hidden = small.matches && !hud.hidden; view.inset = [0, small.matches ? 1 - free() : hud.hidden ? 0.06 : 0.12]; const m = $('map').getBoundingClientRect(), R = []; for (const e of [$('tools'), $('legend'), hud, ahead, $('credit'), $('lost')]) if (!e.hidden) { const r = e.getBoundingClientRect(); if (r.width) R.push([r.left - m.left - 4, r.top - m.top - 4, r.right - m.left + 4, r.bottom - m.top + 4]); } if (small.matches) R.push([0, view.h * (1 - cut()) - 4, view.w, view.h]); view.covered = R; view.need(); }
app.sheet = (to) => { panel.dataset.sheet = to; room(); }; app.half = () => { if (small.matches && panel.dataset.sheet !== 'half') app.sheet('half'); };
/** Camera distance so that points fit in the free part of the map. */
function fit(P, yaw, tilt = 52, pad = 1.28) {
  const a = yaw * RAD, U = P.map((p) => p[0] * Math.cos(a) - p[1] * Math.sin(a)), V = P.map((p) => p[0] * Math.sin(a) + p[1] * Math.cos(a)), mm = (L) => L.reduce((b, v) => [Math.min(b[0], v), Math.max(b[1], v)], [1e9, -1e9]), [u0, u1] = mm(U), [v0, v1] = mm(V), u = (u0 + u1) / 2, v = (v0 + v1) / 2, F = 1 / Math.tan(19 * RAD), hv = ((v1 - v0) / 2) * pad, hu = ((u1 - u0) / 2) * pad, t = tilt * RAD, free = 1 - cut();
  const x = u * Math.cos(a) + v * Math.sin(a), y = -u * Math.sin(a) + v * Math.cos(a); return { mode: 'orbit', fov: 38, x, y, z: view.calmHeight(x, y), yaw, tilt, dist: clamp(Math.max((hu * F * view.h) / view.w + hv * Math.sin(t) * 0.5, (hv * Math.cos(t) * F) / free + hv * Math.sin(t)), 150, 11000) };
}
/** The direction to look from in which a rock is not hidden behind others. */
function clearYaw(x, y, z, dist, tilt, near) {
  let best = [1e9, near]; for (let k = 0; k < 24; k++) { const yaw = near + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 15, a = yaw * RAD, t = tilt * RAD, e = [x - Math.sin(a) * Math.sin(t) * dist, y - Math.cos(a) * Math.sin(t) * dist, z + Math.cos(t) * dist], d = [x - e[0], y - e[1], z - e[2]], q = terrain.hit(e, d.map((v) => v / dist), dist), hid = q === null ? 0 : Math.max(0, dist - q - 25), v = hid * 4 + Math.abs(turn(near, yaw)); if (v < best[0]) best = [v, yaw]; } return ((best[1] % 360) + 360) % 360;
}
/** The flattest look, from `tilt` downwards, at which a point is not hidden behind rock. */
function clearTilt(x, y, z, dist, yaw, tilt = 58) {
  const a = yaw * RAD; for (let t = tilt; t > 6; t -= 6) { const r = t * RAD, e = [x - Math.sin(a) * Math.sin(r) * dist, y - Math.cos(a) * Math.sin(r) * dist, z + Math.cos(r) * dist], q = terrain.hit(e, [x - e[0], y - e[1], z - e[2]].map((v) => v / dist), dist); if (q === null || q > dist - 4) return t; } return 6;
}
function toNeedle(k) {
  const n = D.needles[k], wide = Math.hypot(n.box[2] - n.box[0], n.box[3] - n.box[1]), tall = clamp(n.tall, 12, 160), z = n.z - tall * 0.42, dist = clamp(Math.max(tall * 3.1, wide * 2.7) + 70, 150, 620) / (1 - cut() * 0.5), tilt = 63, near = view.cam.mode === 'orbit' ? view.cam.yaw : 0; return view.fly({ mode: 'orbit', fov: 38, x: n.x, y: n.y, z, dist, tilt, yaw: clearYaw(n.x, n.y, z, dist, tilt, near) });
}
app.lookAt = (d) => { const p = along(app.walk, d); view.fly({ mode: 'orbit', fov: 38, x: p.x, y: p.y, z: p.z, dist: 300, tilt: clearTilt(p.x, p.y, p.z + 1, 300, Math.atan2(p.hx, p.hy) / RAD, 56), yaw: Math.atan2(p.hx, p.hy) / RAD }, 700); };

// ---------- lines ----------
const inside = (p) => p[0] > 5 && p[1] > 5 && p[0] < view.size[0] - 5 && p[1] < view.size[1] - 5;
const pieces = (L, S, style) => { const o = []; for (let i = 1; i < L.length; i++) if (inside(L[i - 1]) && inside(L[i])) o.push(L[i - 1][0], L[i - 1][1], L[i - 1][2], L[i][0], L[i][1], L[i][2], S[i - 1], S[i], style.call ? style((S[i - 1] + S[i]) / 2) : style, 0); return o; };
const lengths = (L) => { const S = [0]; for (let i = 1; i < L.length; i++) S.push(S[i - 1] + Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1])); return S; };
app.banned = (z, day = new Date()) => { const t = (v) => +v.slice(5, 7) * 100 + +v.slice(8, 10), n = (day.getMonth() + 1) * 100 + day.getDate(); return n >= t(z.a) && n <= t(z.b); };
app.drawZones = () => { labels.state.zones = view.show.zones ? D.zones : null; view.setLines('zones', () => (view.show.zones ? D.zones.flatMap((z) => z.p.flatMap((r) => { const L = []; for (let i = 0; i < r.length; i += 2) { const j = (i + 2) % r.length, l = Math.hypot(r[j] - r[i], r[j + 1] - r[i + 1]), n = Math.max(1, Math.ceil(l / 12)); for (let k = 0; k < n; k++) { const x = r[i] + ((r[j] - r[i]) * k) / n, y = r[i + 1] + ((r[j + 1] - r[i + 1]) * k) / n; L.push([x, y, (terrain.height(x, y) ?? 700) + 1]); } } L.push(L[0]); return pieces(L, lengths(L), LINE.zone); })) : [])); };

// ---------- which card is open ----------
const remember = (key) => { try { history.replaceState(null, '', '#' + key); } catch {} };
app.go = (key, how = {}) => {
  const top = app.stack[app.stack.length - 1]; if (!how.back && (!top || top.key !== key)) { if (top) top.y = body.scrollTop; app.stack.push({ key }); if (app.stack.length > 40) app.stack.shift(); } remember(key); render(key, how);
};
app.back = () => { app.stack.pop(); const t = app.stack[app.stack.length - 1] || { key: 'find' }; app.go(t.key, { back: true, y: t.y }); };
const MENU = [['find', 'Find'], ['routes', 'Routes'], ['plan', 'Plan'], ['layers', 'Layers'], ['safety', 'Safety']], HOME = { needle: 'find', place: 'find', code: 'find', area: 'find', lost: 'find', region: 'find', spot: 'find', path: 'routes', route: 'routes', track: 'routes', walk: 'plan', sources: 'safety' };
function menu(on) { $('menu').replaceChildren(...MENU.map(([k, t]) => h('button', { type: 'button', 'aria-current': k === on ? 'true' : null, onclick: () => { app.stack = []; app.go(k); if (small.matches && panel.dataset.sheet === 'low') app.half(); } }, h('span', { class: 'mark' }, t)))); }

const WALKS = ['route', 'path', 'walk', 'track'];
function render(key, how) {
  const cutAt = key.indexOf('-'), kind = cutAt < 0 ? key : key.slice(0, cutAt), id = cutAt < 0 ? '' : key.slice(cutAt + 1), S = labels.state; let card; app.key = key; if (app.tour) app.tourStop(true);
  const quiet = ['layers', 'safety', 'sources'].includes(kind);                                    // these cards leave the map as it is
  if (!quiet) { S.focus = null; S.hover = null; S.sel = null; S.pins = []; if (!WALKS.includes(kind)) dropWalk(); }
  if (kind === 'needle') { const k = D.byId.get(id); if (k === undefined) return app.go('find'); S.focus = k; view.setMarks({ pick: [D.needles[k].p] }); if (!how.stay) toNeedle(k); card = ui.needle(app, k); }
  else if (kind === 'route') { const rev = id.endsWith('--back'), r = D.routes.find((q) => q.id === id.replace(/--back$/, '')); if (!r) return app.go('routes'); if (r.steps) { const st = r.steps.map(([e, from, to]) => ({ e, from, to })); const gear = r.gear && !/^(none|no)\b/i.test(r.gear) ? r.gear : null, asks = walk(D, st).hard.some((q) => q.kind === 'gear' || q.kind === 'hands'), extra = !asks && (gear || r.hands) ? `The descriptions speak of ${gear ? `equipment: ${gear.replace(/[.\s]+$/, '')}` : 'places where you need your hands'}. They do not say exactly where.` : null; card = openWalk(rev ? back(st) : st, { title: r.n, route: r, reversed: rev, extra, base: 'route-' + r.id }, how); } else { dropWalk(); if (r.at) { S.sel = r.at; view.fly({ mode: 'orbit', fov: 38, x: r.at.x, y: r.at.y, z: terrain.height(r.at.x, r.at.y) ?? 800, dist: 420, tilt: 55 }); } card = ui.textRoute(app, r); } }
  else if (kind === 'path') { const rev = id.endsWith('--back'), i = parseInt(id, 10), e = D.graph.edges[i]; if (!e) return app.go('routes'); let st = samePath(i); if (walk(D, st).hard.some((q) => q.against)) st = back(st); card = openWalk(rev ? back(st) : st, { title: e.n || CLASS[e.cls].name, sub: ui.pathFacts(app, i), reversed: rev, base: 'path-' + i }, how); }
  else if (kind === 'track') { const rev = id.endsWith('--back'), t = app.tracks.find((q) => q.id === id.replace(/--back$/, '')); if (!t) return app.go('routes');
    try {
      const m = placed(t); if (m.ready) { card = openWalk(rev ? back(m.steps) : m.steps, { title: t.n, track: t, note: [how.said, ui.trackNote(m, t)].filter(Boolean).join(' '), reversed: rev, base: 'track-' + t.id }, how); drawTrack(t); }
      else { dropWalk(); card = ui.waiting(app, t, m.failed && (() => { m.failed = false; render(key, how); })); if (!m.failed) terrain.under(m.loose.flatMap((e) => e.line)).then((ok) => { settle(D.graph, m, ground, ok); m.ready = ok || m.known > 1; m.failed = !m.ready; if (app.key === key) render(key, how); }); }
    } catch (e) { console.error(e); app.said = `“${t.n}” could not be shown.`; return app.go('routes'); } }
  else if (kind === 'walk') card = planned(id === 'back', how);
  else if (kind === 'place') { const p = D.places[+id]; if (!p) return app.go('find'); S.sel = p; toSpot(p.x, p.y, how); card = ui.place(app, p); }
  else if (kind === 'code') { const c = D.codes.find((q) => q.c === id); if (!c) return app.go('find'); S.pins = [{ x: c.x, y: c.y, z: terrain.height(c.x, c.y) ?? 800, t: c.c }]; toSpot(c.x, c.y, how); card = ui.code(app, c); }
  else if (kind === 'area') { const l = D.labels[+id]; if (!l) return app.go('find'); S.pins = [{ x: l.x, y: l.y, z: terrain.height(l.x, l.y) ?? 800, t: l.n }]; toSpot(l.x, l.y, how); card = ui.area(app, l); }
  else if (kind === 'spot') { if (!spotAt) return app.go('find'); S.pins = [{ ...spotAt, t: `${num(spotAt.z)} m` }]; card = ui.ground(app, spotAt); }
  else if (kind === 'lost') card = ui.lost(app, D.unplaced[+id] || D.unplaced[0]);
  else if (kind === 'region') { if (!D.regions[id]) return app.go('find'); if (!how.back) view.fly(fit(D.needles.filter((n) => n.region == id).map((n) => [n.x, n.y]), 20, 56, 1.02)); card = ui.region(app, id); }
  else card = (ui[{ routes: 'routes', plan: 'plan', layers: 'layers', safety: 'safety', sources: 'about' }[kind]] || ui.find)(app);
  if (!quiet && kind !== 'needle' && !WALKS.includes(kind)) view.setMarks({});
  body.replaceChildren(...card.flat(Infinity).filter(Boolean)); body.scrollTop = how.y || 0; menu(HOME[kind] || (MENU.some((m) => m[0] === kind) ? kind : 'find')); view.need();
  if (small.matches && !how.back && panel.dataset.sheet === 'full' && !['find', 'routes', 'plan', 'layers', 'safety', 'sources'].includes(kind)) app.sheet('half');
}
const toSpot = (x, y, how) => { if (!how.stay) view.fly({ mode: 'orbit', fov: 38, x, y, z: terrain.height(x, y) ?? 800, dist: clamp(view.cam.mode === 'orbit' ? view.cam.dist : 400, 260, 520), tilt: 52 }); };

// ---------- the chosen walk ----------
const back = (st) => st.map((q) => ({ e: q.e, from: q.to, to: q.from })).reverse();
function dropWalk() { if (hud.dataset.kind === 'gps' && !hud.hidden) { hud.hidden = ahead.hidden = true; room(); } if (!app.walk) return; app.walk = null; app.at = null; app.profile = null; app.strips = []; Object.assign(labels.state, { sides: null, walker: null }); view.show.dim = 0; view.setLines('way', () => []); view.setLines('track', () => []); view.setMarks({}); }
function openWalk(steps, o, how) {
  const W = walk(D, steps); W.side = new Map(); const best = new Map(); for (const p of W.passes) { const s = p.how === 'over' || p.how === 'top' ? 'on' : p.vague || p.facing ? null : p.side, b = best.get(p.i); if (!b) best.set(p.i, { d: p.d, s }); else if (s && b.s && s !== b.s && s !== 'on' && b.s !== 'on') b.s = 'both'; else if (!b.s || (s && p.d < b.d)) Object.assign(b, { d: p.d, s: s || b.s }); } for (const [i, b] of best) W.side.set(i, b.s);          // a rock passed on both hands gets no colour
  W.extra = o.extra; const wayAt = (d) => (W.blank.some((r) => d > r.from && d < r.to) ? LINE.track : LINE.way);
  if (app.following && app.following !== o.base && hud.dataset.kind === 'gps') { hud.hidden = ahead.hidden = true; room(); }                        // another route is only looked at: the followed one goes on when its card is open again
  app.walk = W; app.open = o; app.at = null; app.steps = instructions(D, W); Object.assign(labels.state, { sides: W.side, walker: null }); view.show.dim = 0.55; view.setLines('track', () => []); view.setLines('way', () => pieces(W.line, W.S, W.blank.length ? wayAt : LINE.way));
  const of = (side) => [...W.side].filter(([, q]) => q === side).map(([i]) => D.needles[i].p); view.setMarks({ left: of('left'), right: of('right') });
  const a = W.line[0], b = W.line[W.line.length - 1]; labels.state.pins = [{ x: a[0], y: a[1], z: a[2], t: 'Start' }, ...(Math.hypot(a[0] - b[0], a[1] - b[1]) > 40 ? [{ x: b[0], y: b[1], z: b[2], t: 'End' }] : [])];
  if (!how.stay && !how.back) { const far = Math.hypot(b[0] - a[0], b[1] - a[1]), yaw = far > W.len * 0.22 ? Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD : view.cam.yaw; view.fly(fit(W.line, yaw, W.len > 5000 ? 42 : 50)); }   // the walk runs up the screen, so left is left
  return ui.walkCard(app, W, o);
}
/** All of a path: the pieces with the same name, or up to the next junctions. */
function samePath(i) {
  const g = D.graph, e0 = g.edges[i], used = new Set([i]), st = [{ e: i, from: 0, to: e0.len }];
  for (const front of [false, true]) for (let k = 0; k < 120; k++) { const q = front ? st[0] : st[st.length - 1], e = g.edges[q.e], f = q.to > q.from, n = front === f ? e.a : e.b, C = g.nodes[n].e.filter((j) => !used.has(j) && (e0.n ? g.edges[j].n === e0.n : g.nodes[n].e.length === 2 && g.edges[j].walk)); if (!C.length) break; const j = C.reduce((a, c) => (g.edges[c].len > g.edges[a].len ? c : a)), x = g.edges[j]; used.add(j); const away = x.a === n; front ? st.unshift(away ? { e: j, from: x.len, to: 0 } : { e: j, from: 0, to: x.len }) : st.push(away ? { e: j, from: 0, to: x.len } : { e: j, from: x.len, to: 0 }); }
  return st;
}
app.reverse = () => { const o = app.open; app.stack.pop(); app.go(o.reversed ? o.base : o.base === 'walk' ? 'walk-back' : o.base + '--back', { stay: following() }); const g = labels.state.gps; if (g && app.following === app.open.base) onWalk(g, time.t); };
app.mark = (d, i = null) => { const W = app.walk; if (!W) return; app.at = d; labels.state.walker = d === null ? null : along(W, d); labels.state.hover = i; for (const q of app.strips) q.g.place(d !== null && d >= q.a - 0.5 && d <= q.b + 0.5 ? d - q.a : null); app.profile?.place(d); view.nod(); };

// ---------- planning ----------
const LEVELS = ['easy', 'hands', 'gear'], how = (l) => ({ hands: l > 0, gear: l > 1 });
app.pointOf = (key) => { const i = key.indexOf('-'), kind = key.slice(0, i), id = key.slice(i + 1); if (kind === 'needle') { const k = D.byId.get(id); return { k, t: D.needles[k].n }; } if (kind === 'route') { const r = D.routes.find((q) => q.id === id); if (r.steps) { const p = spot(D, { e: r.steps[0][0], s: r.steps[0][1] }); return { x: p[0], y: p[1], t: `Start of ${r.n}` }; } return r.at ? { x: r.at.x, y: r.at.y, t: r.at.n } : null; } if (kind === 'path') { const e = D.graph.edges[+id], p = e.line[0]; return { x: p[0], y: p[1], t: e.n }; } const o = kind === 'place' ? D.places[+id] : kind === 'code' ? D.codes.find((c) => c.c === id) : D.labels[+id]; return { x: o.x, y: o.y, t: o.n || `Signpost ${o.c}` }; };
app.setPoint = (key, q) => { if (!q) return; app.picking = null; app.plan[key] = q; app.go('plan'); if (app.plan.a && app.plan.b) app.go('walk'); };
const named = (q) => (q.t ? q : { ...q, t: D.needles[q.k].n || 'an unnamed rock' });
app.planTo = (q) => { app.plan.b = named(q); app.go(app.plan.a ? 'walk' : 'plan'); }; app.planFrom = (q) => { app.plan.a = named(q); app.go(app.plan.b ? 'walk' : 'plan'); };
app.pick = (key) => { app.picking = app.picking === key ? null : key; app.go('plan'); if (small.matches) app.sheet(app.picking ? 'low' : 'half'); };
function planned(reversed, opt) {
  const Q = app.plan; if (!Q.a || !Q.b) return ui.plan(app); const at = (q, l) => { const ok = (e) => effort(e, true, how(l)) < Infinity || effort(e, false, how(l)) < Infinity; return q.k !== undefined ? foot(D, q.k, ok) : snap(D, q.x, q.y, 500, ok); }, A = reversed ? Q.b : Q.a, B = reversed ? Q.a : Q.b, l = LEVELS.indexOf(Q.level);
  const find = (k) => { const a = at(A, k), b = at(B, k), r = a && b && way(D.graph, a, b, (e, f) => effort(e, f, how(k))); return r && r.steps.length ? { a, b, k, steps: clean(D.graph, r.steps) } : null; }, R = find(l);
  if (!R) {                                          // say what harder ground would give, and leave it to them
    dropWalk(); let up = null; for (let k = l + 1; k < 3 && !up; k++) up = find(k);
    return [h('h2', 'No way found'), h('p', { style: 'margin-top:12px' }, up ? `There is no way from ${A.t} to ${B.t} on ${l ? 'paths and rock steps' : 'paths'} alone. There is one of ${km(walk(D, up.steps).len)} ${up.k === 1 ? 'that needs your hands in places' : 'that uses gullies with chains, ropes or irons'}.` : `The map has no open path from ${A.t} to ${B.t}.`), h('p', { class: 'note' }, 'Abseil descents, and gullies that are closed today or need a permit, are left out on purpose.'),
      h('div', { class: 'acts' }, up && h('button', { type: 'button', class: 'button', onclick: () => { Q.level = LEVELS[up.k]; app.go(app.key); } }, up.k === 1 ? 'Show it, hands needed' : 'Show it, equipped'), h('button', { type: 'button', class: up ? 'button quiet' : 'button', onclick: () => app.go('plan') }, 'Change the plan'))];
  }
  const { a, b, steps } = R;
  const goal = B.k !== undefined ? B : A.k !== undefined ? A : null, F = goal && (goal === B ? b : a), closer = goal && l < 2 && F.d > 25 ? at(goal, 2) : null, note = [goal && (F.d < 2 ? `It ${goal === B ? 'ends' : 'starts'} at the foot of the rock.` : `It ${goal === B ? 'ends' : 'starts'} ${Math.round(F.d)} m from the rock.`), closer && closer.d < F.d * 0.6 && `With equipped ways and scrambling you can get to ${Math.max(1, Math.round(closer.d))} m from it.`, 'Worked out from the map, not a published route.'].filter(Boolean).join(' ');
  return [...openWalk(steps, { title: `${A.t} to ${B.t}`, note, reversed, base: 'walk' }, opt), h('p', { class: 'note' }, h('button', { type: 'button', class: 'link', onclick: () => app.go('plan') }, 'Change the plan'))];
}

// ---------- walk through it, stand somewhere, follow by GPS ----------
const hudText = (now, then, side) => { hud.querySelector('.now').replaceChildren(...[side && ui.sideMark(side), side && ' ', now].filter(Boolean)); hud.querySelector('.then').textContent = then; };
/** The line above the instructions that stays for as long as the ground is not a normal path. */
const hudCare = (f) => { const p = hud.querySelector('.care'); if (!p) return; p.hidden = !f; p.textContent = f ? f.text : ''; p.classList.toggle('warn', !!f && f.grave > 1); };
function openHud(kind, ...controls) { hud.dataset.kind = kind; hud.dataset.mode = ''; hud.replaceChildren(h('p', { class: 'care', hidden: true }), h('p', { class: 'now' }), h('p', { class: 'then' }), h('div', { class: 'row' }, controls)); hud.hidden = false; if (small.matches) panel.dataset.sheet = 'low'; room(); }
function told(d) {                       // what to do here, and what comes next
  const W = app.walk, I = app.steps, p = along(W, d), urgent = (q) => q.k === 'turn' || q.k === 'warn', lower = (t) => (/^(Keep|Go|Climb|Cross|Reach|Junction|Straight|Finish|Arrive|Hands|Via|Pass|Turn|Leave|Join|Nothing|Closed|Private|The) /.test(t) ? t[0].toLowerCase() + t.slice(1) : t);
  // a junction or a warning comes before a rock beside it, and the rock moves to the second line
  const here = I.filter((q) => q.at <= d + 4 && d - q.at < 28), must = here.filter((q) => urgent(q) && d - q.at < 15).pop(), rock = here.filter((q) => !urgent(q)).pop(), cur = must || here.pop();
  let next = I.find((q) => q.at > d + 4); if (next && !urgent(next)) next = I.find((q) => urgent(q) && q.at > d + 4 && q.at < next.at + 15) || next;
  const then = next ? `In ${Math.max(1, Math.round(next.at - d))} m: ${lower(next.text)}` : `${km(Math.max(0, W.len - d))} left`, both = must && rock && rock.k !== 'go' && Math.abs(rock.at - must.at) < 20;
  hudText(cur ? cur.text : `Follow the path ${compass(p.hx, p.hy)}`, both ? `${rock.text}. ${next && next.at - d < 25 ? then : ''}`.trim() : then, cur?.side && cur.k !== 'over' && cur.k !== 'top' ? cur.side : null); hudCare(footing(W, d));
}
app.tourStart = () => {
  const W = app.walk; if (!W) return; const T = app.tour = { d: app.at && app.at < W.len - 5 ? app.at : 0, mode: 'behind', play: true, t: performance.now(), jump: true, dirty: true }, bar = h('input', { type: 'range', min: 0, max: Math.round(W.len), step: 1, value: T.d, 'aria-label': 'Distance along the walk', oninput: () => { T.d = +bar.value; T.dirty = T.jump = true; } }), play = h('button', { type: 'button', class: 'word', onclick: () => { if (!T.play && T.d >= W.len - 1) { T.d = 0; T.jump = true; } T.play = !T.play; T.t = performance.now(); draw(); } }), look = h('button', { type: 'button', class: 'word', onclick: () => { T.mode = T.mode === 'eyes' ? 'behind' : 'eyes'; T.dirty = T.jump = true; draw(); } });
  const draw = () => { play.textContent = T.play ? 'Pause' : 'Play'; look.textContent = T.mode === 'eyes' ? 'From above' : 'Eye level'; }; T.bar = bar; T.draw = draw; openHud('tour', play, bar, look, h('button', { type: 'button', class: 'word', onclick: () => app.tourStop() }, 'Close')); ahead.hidden = false; draw(); room(); requestAnimationFrame(tick);
};
app.tourStop = (silent) => { if (!app.tour) return; const d = app.tour.d; app.tour = null; hud.hidden = ahead.hidden = true; if (app.walk) { const p = along(app.walk, d), yaw = Math.atan2(p.hx, p.hy) / RAD; view.set({ mode: 'orbit', fov: 38, x: p.x, y: p.y, z: p.z, dist: 300, tilt: clearTilt(p.x, p.y, p.z + 1, 300, yaw), yaw }); } if (!silent) { app.mark(d); app.half(); } room(); };
function tick(now) {
  const T = app.tour, W = app.walk; if (!T || !W) return; const dt = Math.min(0.12, (now - T.t) / 1000); T.t = now;
  if (T.play) { T.d = Math.min(W.len, T.d + dt * (T.mode === 'eyes' ? 5 : 9)); T.bar.value = T.d; if (T.d >= W.len) { T.play = false; T.draw(); } }
  if (T.play || T.dirty || T.settle > 0) {
    const p = along(W, T.d), a = along(W, Math.max(0, T.d - 8)), b = along(W, Math.min(W.len, T.d + 24)), aim = Math.atan2(b.x - a.x, b.y - a.y) / RAD, k = T.jump ? 1 : 1 - Math.exp(-dt * 2), eyes = T.mode === 'eyes'; T.settle = T.play || T.dirty ? 1.5 : T.settle - dt; T.yaw = T.jump ? aim : T.yaw + turn(T.yaw, aim) * k;
    const z = eyes ? Math.max(terrain.height(p.x, p.y) ?? p.z, p.z - 1) + 1.7 : p.z; T.z = T.jump ? z : T.z + (z - T.z) * (1 - Math.exp(-dt * 5)); const pitch = clamp(Math.atan2(b.z + 1.7 - T.z, 24) / RAD, -30, 32) + 4; T.pitch = T.jump ? pitch : T.pitch + (pitch - T.pitch) * k;
    const dist = 175 / (1 - cut()); if (!eyes) { const c = along(W, Math.min(W.len, T.d + 12)), want = Math.min(clearTilt(p.x, p.y, p.z + 1, dist, T.yaw, 60), clearTilt(c.x, c.y, c.z + 1, dist, T.yaw, 60)); T.tilt = T.jump ? want : (T.tilt ?? 60) + (want - (T.tilt ?? 60)) * (1 - Math.exp(-dt * (want < T.tilt ? 3.5 : 0.9))); }   // look down more steeply when a rock stands in front
    if (!T.play) T.bar.value = T.d;
    T.jump = T.dirty = false;
    view.set(eyes ? { mode: 'eyes', x: p.x, y: p.y, z: T.z, yaw: T.yaw, pitch: T.pitch, fov: 64 } : { mode: 'orbit', fov: 38, x: p.x, y: p.y, z: T.z, yaw: T.yaw, tilt: T.tilt, dist }); app.mark(T.d); told(T.d); compassMap(ahead, D, W, p, view.css, app.classes);
  }
  requestAnimationFrame(tick);
}
app.stand = (x, y, yaw = view.cam.yaw, pitch = 6) => {
  const z = terrain.height(x, y); if (z === null) return; view.set({ mode: 'eyes', x, y, z: z + 1.7, yaw, pitch, fov: 62 }); app.standing = true; ahead.hidden = true;
  openHud('stand', h('span', { class: 'sub', style: 'flex:1' }, small.matches ? 'Drag to look around.' : 'Drag to look around, scroll to look closer, arrow keys to step.'), h('button', { type: 'button', class: 'word', onclick: () => app.leave() }, 'Back to the map')); facing();
};
app.leave = () => { const c = view.cam; app.standing = false; hud.hidden = true; if (c.mode === 'eyes') view.set({ mode: 'orbit', fov: 38, z: c.z, dist: 320, tilt: 60 }); app.half(); room(); };
function facing() { if (!app.standing || hud.hidden) return; const c = view.cam; hudText(`You stand at ${num(c.z - 1.7)} m, looking ${compass(Math.sin(c.yaw * RAD), Math.cos(c.yaw * RAD))}`, 'The names show the rocks in sight, with their distance.'); }
/** Stand on the path where a rock shows best: its top in sight, not too close. */
app.standAt = (F, n) => {
  const e = D.graph.edges[F.e], want = clamp(n.tall * 1.5, 18, 160); let best = null; for (let q = Math.max(0, F.s - 160); q <= Math.min(e.len, F.s + 160); q += 5) { const p = spot(D, { e: F.e, s: q }), g = terrain.height(p[0], p[1]); if (g === null) continue; const a = [p[0], p[1], g + 1.7], d = [n.x - a[0], n.y - a[1], n.z - 0.5 - a[2]], l = Math.hypot(...d), t = terrain.hit(a, d.map((v) => v / l), l - 1); let hid = 0; if (t !== null) { const o = toOutline(a[0] + (d[0] / l) * t, a[1] + (d[1] / l) * t, n.p); hid = o.inside || o.d < 3 ? 0 : 1; } const v = Math.abs(Math.log(l / want)) + hid * 3; if (!best || v < best.v) best = { v, a, d, l }; }
  if (!best) return; app.stand(best.a[0], best.a[1], Math.atan2(best.d[0], best.d[1]) / RAD, clamp(Math.atan2(best.d[2] - n.tall * 0.35, Math.hypot(best.d[0], best.d[1])) / RAD, -20, 60));
};
// Where you are. Between tall rocks the signal can be gone for minutes: the app then waits, and says how old the last position is.
let heard = 0, clock = 0, awake = null, guide = null, first = false, time = null;
const ROUGH = 60;                                      // a position worse than this many metres says nothing about left and right, or about the next junction
const onScreen = (g) => { const q = view.project(g.x, g.y, g.z + 1), low = view.h * free(); return q && q[0] > view.w * 0.2 && q[0] < view.w * 0.8 && q[1] > low * 0.18 && q[1] < low * 0.82; };
const toMe = (g, yaw) => view.fly({ mode: 'orbit', fov: 38, x: g.x, y: g.y, z: g.z, dist: clamp(view.cam.mode === 'orbit' && !first ? view.cam.dist : 320, 160, 480), tilt: 48, ...(yaw === undefined ? {} : { yaw }) });
const following = () => app.following && app.walk && app.open.base === app.following && !app.tour && !app.standing;
app.locate = () => {
  if (watch !== null) { const g = labels.state.gps; return g && !onScreen(g) ? toMe(g) : app.lose(); }                    // a second press brings you back into view, and only then switches it off
  first = true; heard = 0; time = new Clock(); clock = setInterval(signal, 5000);
  watch = navigator.geolocation.watchPosition((p) => {
    const [x, y] = toMap(p.coords.longitude, p.coords.latitude), acc = p.coords.accuracy || 30, t = time.at(p.timestamp); heard = performance.now();
    if (!(x > 0 && y > 0 && x < view.size[0] && y < view.size[1])) { labels.state.gps = null; app.me = null; gpsHud('You are outside this map', `It covers Montserrat only. You are about ${km(Math.hypot(x - 4100, y - 3800))} from its middle.`); return view.need(); }
    const g = labels.state.gps = { x, y, z: terrain.height(x, y) ?? 800, acc }; app.me = { x, y, t: 'Where I am' };
    if (following()) onWalk(g, t); else { if (first) toMe(g); if (hud.dataset.kind === 'gps' && !hud.hidden) { hud.hidden = ahead.hidden = true; room(); } }
    first = false; signal(); view.need();
  }, (e) => { if (e.code === 1) { app.lose(); openHud('note', h('button', { type: 'button', class: 'word', onclick: () => { hud.hidden = true; room(); } }, 'Close')); hudText('The browser may not use your location', 'Allow location for this page in the browser settings.'); } else if (!heard) gpsHud('No position yet', 'Rock walls block the signal. It goes on trying, and finds you sooner in the open.'); },
  { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 }); tools();
};
app.lose = () => { if (watch !== null) navigator.geolocation.clearWatch(watch); watch = null; clearInterval(clock); labels.state.gps = null; app.following = null; guide = null; awake?.release().catch(() => {}); awake = null; if (hud.dataset.kind === 'gps') hud.hidden = ahead.hidden = true; room(); tools(); };
/** The line under the instructions: how far to trust the position. */
function signal() {
  const g = labels.state.gps, old = heard ? Math.round((performance.now() - heard) / 1000) : 0, line = hud.querySelector('.signal'); if (g && g.old !== old > 20) { g.old = old > 20; view.need(); } if (!line || !g) return;
  line.textContent = old > 20 ? `No new position for ${old < 100 ? `${old} seconds` : `${Math.round(old / 60)} minutes`}. This is where you were.` : g.acc > 40 ? `Position only good to about ${Math.round(g.acc)} m. Do not trust left and right now.` : guide?.unsure ? 'The route passes here more than once.' : `Position good to about ${Math.max(5, Math.round(g.acc))} m. Between tall rocks it can be worse.`; line.classList.toggle('warn', old > 20 || g.acc > 40);
}
const gpsHud = (now, then, side, turned) => { const mode = turned ? 'turned' : ''; if (hud.hidden || hud.dataset.kind !== 'gps' || hud.dataset.mode !== mode) { openHud('gps', h('span', { class: 'sub signal' }, 'Between tall rocks GPS can be 10 m or more off.'), turned && h('button', { type: 'button', class: 'word', onclick: () => app.reverse() }, 'Turn the route round'), h('button', { type: 'button', class: 'word', onclick: () => app.lose() }, 'Stop')); hud.dataset.mode = mode; } hudText(now, then, side); hudCare(null); };
/** While a route is followed the screen stays on. The browser lets go of it whenever the page is hidden. */
const stayOn = async () => { try { if (app.following && !document.hidden && !awake) { awake = await navigator.wakeLock?.request('screen') ?? null; awake?.addEventListener('release', () => { awake = null; }); } } catch { awake = null; } };
document.addEventListener('visibilitychange', stayOn);
app.follow = () => { app.following = app.open.base; guide = null; first = true; const g = labels.state.gps; if (watch === null) app.locate(); stayOn(); gpsHud('Looking for you', 'This can take half a minute.'); if (g) { onWalk(g, time.t); first = false; } };
function onWalk(g, t) {
  if (g.acc > ROUGH) { gpsHud('The position is too rough to guide you', 'It finds you again in the open. Until then go by the marks and by what you see.'); ahead.hidden = true; return; }
  const W = app.walk, was = guide; if (was?.W !== W) { guide = new Follower(W, was && was.base === app.open.base && Math.abs(was.W.len - W.len) < 1 ? (was.turned === !!app.open.reversed ? was.at : W.len - was.at) : null); guide.base = app.open.base; guide.turned = !!app.open.reversed; }
  const f = guide.fix(g.x, g.y, g.acc, t), p = along(W, f.at); guide.at = f.at; guide.unsure = f.sure < 0.5; app.mark(f.at);
  const away = f.off && `You are ${Math.round(f.d)} m ${f.against || guide.unsure ? 'off' : `to the ${f.side} of`} the way. It is to the ${compass(f.to[0] - g.x, f.to[1] - g.y)}.`;    // left and right only for somebody who goes with the route
  if (f.off) gpsHud(away, `Go back the way you came, not straight across.${f.against ? ' You were also walking this route the other way round.' : ''}`, null, f.against);
  else if (f.against) gpsHud('You are walking this route the other way round', 'Left and right are swapped for you now.', null, true), hudCare(footing(W, f.at, true));
  else { gpsHud(); told(f.at); }
  ahead.hidden = false; compassMap(ahead, D, W, f.off ? { ...p, x: g.x, y: g.y } : p, view.css, app.classes);
  const yaw = Math.atan2(p.hx, p.hy) / RAD; if (first) toMe(g, yaw); else if (!view.flight && !onScreen(g) && performance.now() - (view.touched ?? -1e5) > 10000) toMe(g, yaw);
}

// ---------- tracks from other apps ----------
const onPaths = new Map(), ground = (x, y) => terrain?.height(x, y) ?? null;
/** A track on the known paths. Its other stretches need the finest ground first (see render), so that no height or side comes from a rough one. */
const placed = (t) => { if (!onPaths.has(t.id)) { const m = match(D.graph, unpack(t.g)); m.ready = !m.loose.length; if (m.ready) settle(D.graph, m, ground, true); onPaths.set(t.id, m); } return onPaths.get(t.id); };
/** The recording itself, thin, under the way it was put on. Drawn again when finer ground has arrived. */
function drawTrack(t) {
  const L = unpack(t.g).map((p) => [p[0], p[1], 0]), key = app.key;
  const draw = () => { if (app.key !== key) return; for (const p of L) p[2] = (ground(p[0], p[1]) ?? 700) + 0.5; view.setLines('track', () => pieces(L, lengths(L), LINE.track)); };
  draw(); setTimeout(draw, 3000); setTimeout(draw, 9000);
}
/** Open track files: read them here in the page, keep the line on this device, show the last one. */
app.openFiles = async (files) => {
  let last = null, bad = ''; const more = []; for (const f of files) try {
    if (f.size > 4e7) throw new Error('This file is too large to be a track.'); const r = read(await f.text(), f.name), { line, outside, left, why } = tidy(r.parts, view.size || [8192, 7168]); if (why) throw new Error(why);
    const n = app.tracks.some((t) => t.n === r.name) ? `${r.name} (${app.tracks.filter((t) => t.n.startsWith(r.name)).length + 1})` : r.name, t = { id: `${n.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40) || 'track'}-${Date.now().toString(36).slice(-5)}`, n, u: r.link, g: pack(line), o: Math.round(outside), l: Math.round(left) };
    if (!placed(t).steps.length) throw new Error('This track is too short to follow.'); app.tracks = [t, ...app.tracks]; if (app.tracks.length > 12) more.push(`Twelve tracks fit here, so “${app.tracks.pop().n}” was taken off the list.`); last = t;
  } catch (e) { bad = `${f.name}: ${e.message}`; }
  if (!app.save() && last) more.push('This browser did not keep the track. Open the file again next time.'); const said = [bad, ...more].filter(Boolean).join(' '); if (last && !bad) app.go('track-' + last.id, { said }); else { app.said = said; app.go('routes'); if (small.matches) app.half(); }
};
app.dropTrack = (t) => { app.tracks = app.tracks.filter((q) => q !== t); app.save(); app.stack = []; app.go('routes'); };
addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
addEventListener('drop', (e) => { const f = [...(e.dataTransfer?.files || [])]; if (f.length) { e.preventDefault(); app.openFiles(f); } });

// ---------- GPX ----------
app.saveGpx = async () => {
  const W = app.walk, o = app.open, short = (q) => (q.k === 'gap' ? `L ${D.needles[q.left].n || 'rock'}, R ${D.needles[q.right].n || 'rock'}` : q.k === 'turn' ? q.short || 'Junction' : q.k === 'warn' ? q.short || 'Take care' : `${q.side === 'left' ? 'L ' : q.side === 'right' ? 'R ' : q.k === 'over' || q.k === 'top' ? 'Over ' : 'By '}${q.i !== undefined ? D.needles[q.i].n || 'rock' : ''}`);
  const marks = app.steps.filter((q) => !['go', 'end', 'place'].includes(q.k)).map((q) => { const p = along(W, q.at); return { p: [p.x, p.y, p.z], name: short(q), text: q.text }; }), text = gpx(o.title, W.line, marks, 'Path data © OpenStreetMap contributors (ODbL) and Parc Natural de Montserrat. L and R are the side a rock is on when you walk in this direction.'), name = `montserrat-${o.title.normalize('NFD').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60)}.gpx`;
  try { if (app.downloads) { await app.downloads.save({ filename: name, data: text }); return `Saved ${name}.`; } const u = URL.createObjectURL(new Blob([text], { type: 'application/gpx+xml' })); h('a', { href: u, download: name }).click(); setTimeout(() => URL.revokeObjectURL(u), 20000); return `Saved ${name}. The rocks are in it as points, with their side.`; } catch { return 'The file was not saved.'; }
};

// ---------- keep the map on the device ----------
/** The addresses of every map square, and of the photos if asked for. */
const mapFiles = (photos, I = app.tiles) => {
  const N = ['top.bin', 'skin.bin', ...(I.first ? [I.first.name] : []), ...I.near.map((q) => `n_${q.join('_')}.bin`), ...I.fine.map((q) => `f_${q.join('_')}.bin`)], grid = (k, s, e) => { for (let x = 0; x * s < I.size[0]; x++) for (let y = 0; y * s < I.size[1]; y++) N.push(`${k}_${x}_${y}.${e}`); }; grid('m', 2048, 'bin'); grid('t', 1024, 'bin'); if (photos) { N.push('photo.webp'); grid('q', 2048, 'webp'); grid('p', 512, 'webp'); }
  return [...N.map((n) => address('tiles/' + n, I)), ...(photos ? D.needles.filter((n) => n.photo).map((n) => address(`photos/${n.photo.f}`, I)) : [])];
};
const MAPS = 'montserrat-map-', full = (p) => new URL(p, document.baseURI).href, newest = async () => (await fetch('tiles/index.json?newest')).json(), inCopy = async (I) => new Set((await (await caches.open(MAPS + I.stamp)).keys()).map((r) => r.url));
/** Why the map cannot be copied to this device now: '' (it can), 'browser' (never here), 'later' (after loading the page again), 'newer' (this page is an old version), or null: say nothing. */
app.canKeep = () => (window.claude || !app.tiles.stamp || app.tiles.packs ? null : !('serviceWorker' in navigator) || !window.caches || window.top !== window ? 'browser' : app.newer ? 'newer' : navigator.serviceWorker.controller ? '' : app.noKeep ? 'browser' : 'later');
/** Copy the newest map to the device, so the app works without a signal. Needs the service worker (sw.js). Gives {bad: files that are not there, full: no room left, reload: the page still shows an older map}. */
app.keep = async (photos, say) => {
  const I = await newest(), files = mapFiles(photos, I), all = files.length, name = MAPS + I.stamp, store = await caches.open(name); let done = 0, full_ = false; await store.put('copying', new Response(String(Date.now()))); try { await navigator.storage?.persist?.(); } catch {}
  const todo = [...files]; await Promise.all(Array.from({ length: 12 }, async () => { while (todo.length && !full_) { const f = todo.pop(); try { if (!(await store.match(f))) { const r = await fetched(f); if (r.status === 200) await store.put(f, r); } } catch (e) { if (e.name === 'QuotaExceededError') full_ = true; } say(++done, all); } }));
  const have = await inCopy(I), bad = files.filter((f) => !have.has(full(f))).length;                                   // counted afresh: what was fetched may be gone again
  if (!bad) { await store.put('tiles/index.json', new Response(JSON.stringify(I), { headers: { 'content-type': 'application/json' } })); await store.put('kept', new Response(photos ? 'photos' : 'map')); app.stale = ''; await oldMaps(); } await store.delete('copying'); return { bad, full: full_, reload: I.stamp !== app.tiles.stamp };
};
/** Older copies go as soon as the page itself shows the newest map and all of it is here. */
const oldMaps = async () => { if (app.newer) return; const I = await newest(); if (I.stamp !== app.tiles.stamp) return; const have = await inCopy(I); if (mapFiles(false, I).every((f) => have.has(full(f)))) for (const k of await caches.keys()) if (k.startsWith(MAPS) && k !== MAPS + I.stamp) await caches.delete(k); };
/** What is on the device: `map` and `photos` say whether all files of the map in use are there, `old` that a newer map exists, `kept` that it was once copied as a whole. */
app.copied = async () => { const have = await inCopy(app.tiles), all = (photos) => mapFiles(photos).every((f) => have.has(full(f))), I = await newest().catch(() => app.tiles); return { map: all(false), photos: all(true), kept: have.has(full('kept')), old: I.stamp !== app.tiles.stamp }; };
app.offline = async () => {
  const S = navigator.serviceWorker, before = !!S.controller;
  S.addEventListener('controllerchange', () => { if (before) app.newer = true; if (app.key === 'layers' || (app.newer && app.key === 'find' && !app.query)) app.go(app.key, { stay: true }); });
  try { await S.register('sw.js'); } catch { app.noKeep = true; if (app.key === 'layers') app.go('layers', { stay: true }); return; } await S.ready; if (app.canKeep() !== '') return;
  const c = await app.copied(); app.stale = c.kept && !c.map ? 'broken' : c.kept && c.old ? 'old' : ''; await oldMaps(); if (app.stale && app.key === 'find' && !app.query) app.go('find', { stay: true });
};

// ---------- buttons on the map ----------
let needleIcon, scale; const tool = (label, f, ...kids) => h('button', { type: 'button', class: 'tool', 'aria-label': label, title: label, onclick: f }, kids), plus = (d) => s('svg', { viewBox: '0 0 18 18', width: 18, height: 18, 'aria-hidden': 'true' }, s('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.4 }));
function tools() {
  needleIcon = s('svg', { viewBox: '0 0 24 24', width: 24, height: 24, 'aria-hidden': 'true' }, s('path', { d: 'M12 1.5 16 12H8Z', fill: 'currentColor' }), s('path', { d: 'M12 22.5 8 12h8Z', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linejoin': 'round' })); const flat = view.cam.mode === 'orbit' && view.cam.tilt < 8;
  $('tools').replaceChildren(...[tool('Turn north up', () => view.fly({ yaw: 0 }, 500), needleIcon), tool(flat ? 'Tilt the map' : 'Look straight down', () => { if (app.standing) app.leave(); if (app.tour) app.tourStop(); view.fly({ tilt: view.cam.tilt < 8 ? 58 : 0 }, 700).then(tools); }, flat ? 'Tilt' : 'Flat'), tool('Zoom in', () => view.zoom(0.65), plus('M9 2v14M2 9h14')), tool('Zoom out', () => view.zoom(1.55), plus('M2 9h14')), tool(view.look.photo ? 'Relief' : 'Aerial photo', () => { app.photo(!view.look.photo); if (app.key === 'layers') app.go('layers'); }, view.look.photo ? 'Relief' : 'Photo'), app.canLocate && tool(watch === null ? 'Show where I am' : 'Stop showing where I am', () => app.locate(), s('svg', { viewBox: '0 0 22 22', width: 22, height: 22, 'aria-hidden': 'true' }, s('circle', { cx: 11, cy: 11, r: 6, fill: watch === null ? 'none' : 'currentColor', stroke: 'currentColor', 'stroke-width': 2 }), s('path', { d: 'M11 0v5M11 17v5M0 11h5M17 11h5', stroke: 'currentColor', 'stroke-width': 2 })))].filter(Boolean)); room();
}
app.photo = (on) => { view.look.photo = on; app.save(); tools(); view.need(); };
app.save = () => { const S = labels.state; return store.set({ photo: view.look.photo, contours: view.show.contours, trails: view.show.trails, names: S.names, all: S.all, places: S.places, codes: S.codes, tracks: app.tracks }); };
function legend() { scale = h('span', { class: 'scale' }, h('span'), h('i')); $('legend').replaceChildren(...CLASS.slice(0, 5).map((c, i) => h('span', { class: 'key' }, ui.swatch(c.id), ['Easy path', 'Mountain path', 'Hands needed', 'Equipped', 'Faint'][i])), scale); }
function measure() { const c = view.cam, on = c.mode === 'orbit' && c.tilt < 80; scale.style.visibility = on ? 'visible' : 'hidden'; if (!on) return; const m = c.dist * view.px * view.dpr * 120, p = 10 ** Math.floor(Math.log10(m)), v = m / p >= 5 ? 5 * p : m / p >= 2 ? 2 * p : p; scale.firstChild.textContent = v < 1000 ? `${v} m` : `${v / 1000} km`; scale.lastChild.style.width = `${(v / m) * 120}px`; }

// ---------- taps on the map ----------
const rockAt = (x, y) => { for (const i of D.index.G.get(`${Math.floor(x / 100)},${Math.floor(y / 100)}`) || []) if (toOutline(x, y, D.needles[i].p).inside) return i; return null; };
function tap(x, y, e) {
  const q = labels.at(x, y), g = view.groundAt(x, y);
  if (app.picking) { const key = app.picking; if (q?.kind === 'needle') return app.setPoint(key, { k: q.k, t: D.needles[q.k].n || 'an unnamed rock' }); if (q?.kind === 'place') return app.setPoint(key, app.pointOf('place-' + q.k)); if (g) app.setPoint(key, { x: g[0], y: g[1], t: `Spot at ${num(g[2])} m` }); return; }
  if (app.tour) return; if (q) { app.half(); if (q.kind === 'needle') return app.go('needle-' + D.needles[q.k].i, { stay: view.cam.mode === 'eyes' }); return app.go(q.kind === 'code' ? 'code-' + D.codes[q.k].c : `${q.kind}-${q.k}`); }
  if (!g || view.cam.mode === 'eyes') return; const reach = Math.max(3, (e?.pointerType === 'touch' ? 20 : 11) * Math.hypot(...g.map((v, i) => v - view.eye[i])) * view.px * view.dpr);
  if (app.walk) { let b = [reach, null]; app.walk.line.forEach((p, i) => { const d = Math.hypot(p[0] - g[0], p[1] - g[1]); if (d < b[0]) b = [d, app.walk.S[i]]; }); if (b[1] !== null) { app.mark(b[1]); const st = app.strips.find((k) => b[1] >= k.a && b[1] <= k.b); if (st) { const r = st.g.getBoundingClientRect(), o = body.getBoundingClientRect(); body.scrollTo({ top: body.scrollTop + r.top - o.top + st.g.yOf(b[1] - st.a) * (r.height / st.g.viewBox.baseVal.height) - o.height / 2 }); } return; } }
  const [p] = view.show.trails ? nearest(D.graph, g[0], g[1], Math.min(60, reach), 1, () => true) : []; app.half(); if (p) return app.go('path-' + p.e, { stay: true }); const k = rockAt(g[0], g[1]); if (k !== null) return app.go('needle-' + D.needles[k].i); spotAt = { x: g[0], y: g[1], z: g[2] }; app.stack = app.stack.filter((o) => o.key !== 'spot'); app.go('spot');
}

// ---------- the panel on a phone ----------
function sheets() {
  const grip = $('grip'), order = ['low', 'half', 'full']; let from = null; grip.addEventListener('click', () => { if (from === 'moved') { from = null; return; } const k = order.indexOf(panel.dataset.sheet); app.sheet(order[(k + 1) % 3]); });
  grip.addEventListener('pointerdown', (e) => { grip.setPointerCapture(e.pointerId); const t = new DOMMatrix(getComputedStyle(panel).transform); from = { y: e.clientY, top: panel.getBoundingClientRect().top + t.m42 * 0, moved: 0 }; });
  grip.addEventListener('pointermove', (e) => { if (!from || from === 'moved') return; from.moved = Math.max(from.moved, Math.abs(e.clientY - from.y)); if (from.moved < 6) return; panel.classList.add('drag'); const full = innerHeight - panel.offsetHeight; panel.style.setProperty('--down', `${clamp(from.top + e.clientY - from.y - full, 0, panel.offsetHeight - 100)}px`); });
  const end = () => { if (!from || from === 'moved') return; const moved = from.moved >= 6; panel.classList.remove('drag'); if (moved) { const y = panel.getBoundingClientRect().top / innerHeight; panel.style.removeProperty('--down'); app.sheet(y > 0.72 ? 'low' : y > 0.32 ? 'half' : 'full'); } from = moved ? 'moved' : null; }; grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
}

// ---------- start ----------
/** Stands in for the map where WebGL 2 is missing, so that cards and strips still work. */
function noMap() { const no = () => {}; return { cam: { mode: 'orbit', x: 4000, y: 3800, z: 800, dist: 4000, yaw: 0, tilt: 50, fov: 38 }, show: {}, look: {}, eye: [0, 0, 0], size: [8192, 7168], w: 800, h: 800, px: 0.001, dpr: 1, inset: [0, 0], need: no, nod: no, soon: no, set(c) { Object.assign(this.cam, c); }, fly(c) { Object.assign(this.cam, c); return Promise.resolve(); }, zoom: no, setLines: no, setMarks: no, setBuildings: no, project: () => null, groundAt: () => null, calmHeight: () => 800, hidden: () => true }; }
async function start() {
  const bar = $('bar'), progress = (v) => { if (bar.isConnected) bar.style.width = `${Math.round(v * 100)}%`; }; let half = 0; progress(0.05);
  const tiles = app.tiles = await json('tiles/index.json'); terrain = new Terrain('./', tiles, () => { if (!view) return; view.key = ''; if (app.standing && view.cam.mode === 'eyes') view.cam.z = (terrain.height(view.cam.x, view.cam.y) ?? view.cam.z - 1.7) + 1.7; view.soon(); });
  terrain.onlost = (yes) => { const p = $('lost'); p.hidden = !yes; p.textContent = !yes ? '' : app.newer ? 'There is a newer version of this map. Load the page again.' : 'Part of the ground is not loading. Check the connection. The map keeps trying.'; room(); };
  const old = !window.DecompressionStream; let blind = false; try { if (old) throw new Error('old'); view = new View($('ground'), terrain, './'); } catch { view = noMap(); blind = true; } app.view = view; let seen; const first = new Promise((ok) => { seen = ok; }), shown = () => { $('map').classList.remove('hold'); clearTimeout(late); seen(); }, late = setTimeout(() => { $('slow').textContent = 'The connection is slow. The map appears as soon as the ground is here.'; }, 12000); terrain.onpart = (v) => { $('part').textContent = v < 1 ? `${Math.round(v * 100)} %` : ''; }; view.onshape = shown; if (blind) shown(); theme(); view.cam = { mode: 'orbit', x: 2050, y: 4870, z: 940, dist: small.matches ? 1500 : 1250, yaw: 48, tilt: 66, fov: 38, pitch: 0 }; view.need();
  D = app.D = await load('data/', (v) => { half = v; progress(0.05 + v * 0.8); }); labels = app.labels = new Labels($('names'), D, view); if (blind) labels.draw = () => {}; const saved = store.get(); app.tracks = Array.isArray(saved.tracks) ? saved.tracks : []; Object.assign(labels.state, { names: saved.names ?? true, all: !!saved.all, places: saved.places ?? true, codes: !!saved.codes }); if (!blind) { view.show.trails = saved.trails ?? true; view.look.photo = !!saved.photo; view.show.contours = saved.contours ?? true; } labels.state.trails = view.show.trails;
  const cells = new Map(); D.near = (x, y) => { const c = `${Math.floor(x / 100)},${Math.floor(y / 100)}`; if (!cells.has(c)) { let b = [160, null]; for (const i of D.index.G.get(c) || []) { const n = D.needles[i], d = Math.hypot(n.x - x, n.y - y); if (n.region && d < b[0]) b = [d, n.region]; } cells.set(c, b[1]); } return cells.get(c); };
  const can = D.places.find((p) => p.n === 'Can Maçana'); if (can) app.plan.a = { x: can.x, y: can.y, t: 'Can Maçana' };
  view.setLines('trails', () => D.graph.edges.flatMap((e) => (e.own ? [] : pieces(e.line, e.S, e.cls))));
  let measured = 0; view.ondraw = () => { const c = view.cam, k = `${view.eye.map((v) => v.toFixed(2))},${c.yaw.toFixed(2)},${(c.mode === 'eyes' ? c.pitch : c.tilt).toFixed(2)},${c.fov.toFixed(1)},${view.w}`; if (k !== view.key) { view.key = k; view.stamp = (view.stamp || 0) + 1; view.moving = true; if (needleIcon) needleIcon.style.rotate = `${-c.yaw}deg`; measure(); if (app.standing) facing(); } else view.moving = false; if (!view.bare) labels.draw(); };
  view.onclick = tap; view.onhover = (x, y) => { if (x === null || app.tour) { if (labels.state.hover !== null && x === null) { labels.state.hover = null; view.nod(); } return; } const q = labels.at(x, y), k = q?.kind === 'needle' ? q.k : null; $('ground').classList.toggle('over', !!q); if (labels.state.hover !== k) { labels.state.hover = k; view.nod(); } }; view.onrest = () => { const f = view.cam.tilt < 8; if (f !== app.flat) { app.flat = f; tools(); } };
  try { sessionStorage.removeItem('tries'); } catch {} tools(); legend(); sheets(); menu('find'); $('sources').onclick = () => { app.go('sources'); app.half(); }; new ResizeObserver(() => room()).observe($('map')); document.fonts?.ready.then(() => { labels.refont(); view.need(); });
  let wide = app.width(), later; new ResizeObserver(() => { const w = app.width(); if (Math.abs(w - wide) < 4) return; wide = w; clearTimeout(later); later = setTimeout(() => { if (app.walk && !app.tour) render(app.key, { stay: true, back: true, y: body.scrollTop }); }, 200); }).observe(body);
  addEventListener('keydown', (e) => { const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || ''); if (e.key === '/' && !typing) { e.preventDefault(); app.stack = []; app.go('find'); $('q').focus(); } else if (e.key === 'Escape') { if (app.tour) app.tourStop(); else if (app.standing) app.leave(); else if (app.picking) app.pick(app.picking); else if (!typing && app.stack.length > 1) app.back(); } });
  addEventListener('hashchange', () => { const k = decodeURIComponent(location.hash.slice(1)); if (k && k !== app.key) app.go(k); });
  let key = 'find'; try { key = decodeURIComponent(location.hash.slice(1)) || 'find'; } catch {} try { app.go(key, { stay: key === 'find' }); } catch (e) { console.error(e); app.stack = []; app.go('find', { stay: true }); } if (blind) document.documentElement.classList.add('blind'), body.prepend(h('p', { class: 'entry' }, `${old ? 'This browser is too old for the 3D map: it needs Safari 16.4, Chrome 104 or Firefox 113, or anything newer.' : 'This browser cannot draw the 3D map (WebGL 2 is off).'} Search, routes and strips still work.`));
  json('data/base.json').then((B) => { view.setBuildings(B.buildings); view.setLines('base', () => B.lines.flatMap((l) => { const P = []; let x = 0, y = 0, z = 0; for (let k = 0; k < l.g.length; k += 3) { x += l.g[k]; y += l.g[k + 1]; z += l.g[k + 2]; P.push([x / 10, y / 10, z / 10]); } return pieces(P, lengths(P), l.k === 'stream' ? LINE.stream : LINE.rail); })); }).catch(() => {});
  if (window.claude?.use) window.claude.use('downloads').then((d) => { if (d) { app.downloads = d; app.canSave = true; } }, () => {});
  // The copy for the time without a signal waits until the map is on the screen and its squares are here: on a phone the two would share a slow line.
  if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window && !window.claude) { if (!navigator.serviceWorker.controller) { await first; for (let n = 0; n < 40 && (terrain.busy || view.loads); n++) await new Promise((r) => setTimeout(r, 500)); } app.offline().catch(() => {}); }
}
start().catch((e) => { console.error(e); const w = $('wait') || body.appendChild(h('p', { class: 'wait' })); w.textContent = 'The map data did not load. Check the connection and open the page again.'; $('bar')?.parentElement.remove(); });
