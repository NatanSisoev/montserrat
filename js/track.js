// A track recorded elsewhere (a GPX, KML or TCX file from Wikiloc, a watch or another app).
// Where it follows a known path it is put on that path; where it does not, its own line is kept.
import { nearest, way, clean, pointAt } from './graph.js';
import { toMap } from './geo.js';

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const run = (L) => { const S = [0]; for (let i = 1; i < L.length; i++) S.push(S[i - 1] + gap(L[i], L[i - 1])); return S; };
const middle = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];

/** What a file holds: {name, link, parts: [[[x, y], ...], ...]}, in metres from the map corner. Throws an Error a person can read. */
export function read(text, file = '') {
  const doc = new DOMParser().parseFromString(text.replace(/^\uFEFF/, ''), 'application/xml'), all = (e, t) => [...e.getElementsByTagNameNS('*', t)], word = (e, t) => (e ? all(e, t)[0]?.textContent.trim() : '') || '';
  if (all(doc, 'parsererror').length) throw new Error('This file could not be read. Save the track again as GPX and try once more.');
  const lists = (box, item, f) => all(doc, box).map((b) => all(b, item).map(f).filter((p) => p && p.every(Number.isFinite))), at = (e) => [+e.getAttribute('lon'), +e.getAttribute('lat')], num = (t) => (t === '' ? NaN : +t);
  let parts = [...lists('trkseg', 'trkpt', at), ...lists('Track', 'Trackpoint', (e) => [num(word(e, 'LongitudeDegrees')), num(word(e, 'LatitudeDegrees'))]), ...lists('Track', 'coord', (e) => e.textContent.trim().split(/\s+/).slice(0, 2).map(Number)), ...all(doc, 'LineString').map((e) => word(e, 'coordinates').split(/\s+/).map((t) => t.split(',').slice(0, 2).map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite)))].filter((p) => p.length > 1);
  if (!parts.length) parts = lists('rte', 'rtept', at).filter((p) => p.length > 1);
  if (!parts.length) throw new Error(all(doc, 'wpt').length ? 'This file has points but no line to follow.' : 'There is no track in this file.');
  const box = all(doc, 'trk')[0] || all(doc, 'rte')[0] || all(doc, 'Placemark')[0], name = [word(box, 'name'), word(all(doc, 'metadata')[0], 'name'), file.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ')].map((t) => t.replace(/^wikiloc(\.com)?\s*[-:|]\s*/i, '').trim()).find(Boolean) || 'Track', link = all(doc, 'link').map((e) => e.getAttribute('href') || '').find((u) => /^https:\/\//.test(u) && !/user\.do|\/user\//.test(u)) || null;
  return { name: name.slice(0, 90), link, parts: parts.map((p) => p.map(([lo, la]) => toMap(lo, la))) };
}

/** One line to walk: jumps taken out, near pieces joined, only what lies on the map. Returns {line, outside, left, why}: metres off the map, metres of other pieces left out, and what is wrong when there is no line. */
export function tidy(parts, size) {
  const on = (p) => p[0] > 6 && p[1] > 6 && p[0] < size[0] - 6 && p[1] < size[1] - 6, P = [], box = [1e9, 1e9, -1e9, -1e9]; let outside = 0;
  for (const raw of parts) {
    const q = raw.filter((p, i) => !(i && i < raw.length - 1 && gap(p, raw[i - 1]) > 45 && gap(p, raw[i + 1]) > 45 && gap(raw[i - 1], raw[i + 1]) < 30)); let l = null;
    for (const p of q) { if (!on(p)) { l = null; continue; } box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); if (l && gap(l[l.length - 1], p) > 400) l = null; if (!l) { l = P[P.length - 1]; if (!l || gap(l[l.length - 1], p) > 150) { l = []; P.push(l); } } if (!l.length || gap(l[l.length - 1], p) >= 5) l.push(p); }
    for (let i = 1; i < q.length; i++) if (!on(q[i]) || !on(q[i - 1])) outside += gap(q[i], q[i - 1]);
  }
  const len = P.map((l) => run(l).at(-1)), k = len.indexOf(Math.max(...len)); if (k >= 0 && len[k] >= 60) return { line: P[k], outside, left: len.reduce((a, b) => a + b, 0) - len[k] };
  return { line: [], outside, left: 0, why: k < 0 ? 'This track does not come onto this map of Montserrat.' : Math.hypot(box[2] - box[0], box[3] - box[1]) > 60 ? 'The points of this track are too far apart to follow.' : 'Less than 60 m of this track lie on the map, too short to follow.' };
}

const climb = (e) => { let r = e.line[0][2]; e.up = e.down = 0; for (const p of e.line) { const d = p[2] - r; if (d > 2) { e.up += d; r = p[2]; } else if (d < -2) { e.down -= d; r = p[2]; } } };
/** Heights that run evenly between two ends, for want of better ones. */
const level = (e, a, b) => { const u = a ?? b ?? 0, v = b ?? a ?? 0; e.line.forEach((p, i) => { p[2] = u + (v - u) * (e.len ? e.S[i] / e.len : 0); }); climb(e); };
/** Give the pieces that follow no known path their heights, once the finest ground under them is loaded (ok), and the stretches nobody recorded the heights of their ends. */
export function settle(g, m, height, ok) {
  for (const e of m.loose) {
    e.mute = ok ? null : 'ground'; if (!ok) { level(e, e.ends[0], e.ends[1]); continue; }
    const H = e.line.map((p) => height(p[0], p[1])); e.line.forEach((p, i) => { p[2] = middle(H.slice(Math.max(0, i - 2), i + 3)); }); climb(e);      // the middle of five, so that a stray point on top of a needle is no climb
  }
  const end = (q, far) => (q && g.edges[q.e].mute !== 'gap' ? pointAt(g.edges[q.e], far ? q.to : q.from)[2] : null); m.steps.forEach((q, i) => { if (g.edges[q.e].mute === 'gap') level(g.edges[q.e], end(m.steps[i - 1], true), end(m.steps[i + 1], false)); });
}

const HOLE = 50;                                       // two recorded points further apart than this: nobody knows the way between them
/**
 * Put a recorded line on the network, sample by sample: each is on one of the paths near it or on none, and the cheapest chain wins.
 * Returns {steps, known, own, hole, filled, off, loose}: metres on known paths, on none, metres nobody recorded off the paths and along them,
 * the mean distance between recording and path, and the new edges that still need heights (settle).
 */
export function match(g, line) {
  const S = run(line), V = [], OFF = 2.4, SWITCH = 3.2, plain = (e) => e.len * (e.walk ? 1 : 1.03), sum = (L) => L.reduce((a, q) => a + Math.abs(q.to - q.from), 0);
  for (let a = 0, i = 1; i <= line.length; i++) {      // samples lie on what was recorded, not in the holes
    if (i < line.length && S[i] - S[i - 1] <= HOLE) continue; const l = S[i - 1] - S[a], n = l > 0 ? Math.max(1, Math.round(l / 35)) : 0;
    for (let k = 0, j = a + 1; k <= n; k++) { const s = n ? S[a] + (l * k) / n : S[a]; while (j < i - 1 && S[j] < s) j++; const q = line[n ? j - 1 : a], r = line[n ? j : a], d = n ? S[j] - S[j - 1] : 0, t = d ? (s - S[j - 1]) / d : 0, x = q[0] + (r[0] - q[0]) * t, y = q[1] + (r[1] - q[1]) * t; V.push({ s, p: [x, y], hole: !k && V.length > 0, c: nearest(g, x, y, 48, 6, (e) => !e.own) }); }
    a = i;
  }
  const cost = (c) => (c ? (c.d / 11) ** 2 / 2 : OFF), first = (c) => ({ v: cost(c), c, back: null, steps: null }); let prev = [...V[0].c, null].map(first);
  for (let k = 1; k < V.length; k++) {
    const l = V[k].s - V[k - 1].s, far = V[k].hole; prev = [...V[k].c, null].map((c) => {
      const best = { v: Infinity, c, back: null, steps: null };
      for (const p of prev) { let v = p.v + cost(c), steps = null; if (p.c && c) { if (v >= best.v) continue; const r = way(g, p.c, c, plain, far ? l * 3 + 150 : l * 2.4 + 80); if (!r) continue; v += far ? Math.max(0, r.cost - l * 1.3, l * 0.9 - r.cost) / 40 : Math.abs(r.cost - l) / 12; steps = r.steps; } else if (p.c || c) v += SWITCH; if (v < best.v) Object.assign(best, { v, back: p, steps }); }
      return best;
    });
  }
  const chain = []; for (let q = prev.reduce((a, b) => (b.v < a.v ? b : a)); q; q = q.back) chain.unshift(q);
  let steps = [], known = 0, own = 0, hole = 0, filled = 0, off = 0, m = 0; const loose = [], on = (c) => pointAt(g.edges[c.e], c.s);
  const add = (P, mute) => { const L = P.map((p, i) => (!mute && i && i < P.length - 1 ? [(P[i - 1][0] + 2 * p[0] + P[i + 1][0]) / 4, (P[i - 1][1] + 2 * p[1] + P[i + 1][1]) / 4, null] : [...p])), T = run(L), e = { own: true, mute, k: 'own', kind: 'path', walk: true, cls: 4, a: -1, b: -1, i: g.edges.length, line: L, S: T, len: T.at(-1), ends: [P[0][2], P.at(-1)[2]] }; if (P.length < 2 || e.len <= 1) return; level(e, ...e.ends); g.edges.push(e); steps.push({ e: e.i, from: 0, to: e.len }); if (!mute) loose.push(e); };
  for (let k = 1; k < chain.length; k++) {
    const q = chain[k]; if (q.c) { off += q.c.d; m++; } if (q.steps) { steps.push(...q.steps); if (V[k].hole) filled += sum(q.steps); continue; } let j = k; while (j < chain.length - 1 && !chain[j].c) j++;
    const a = chain[k - 1].c, b = chain[j].c, L = [a ? on(a) : [...V[k - 1].p, null], ...line.filter((_, i) => S[i] > V[k - 1].s + 4 && S[i] < V[j].s - 4).map((p) => [p[0], p[1], null]), b ? on(b) : [...V[j].p, null]];
    let from = 0; for (let i = 1; i <= L.length; i++) { const cut = i < L.length && gap(L[i], L[i - 1]) > HOLE; if (i < L.length && !cut) continue; add(L.slice(from, i), null); if (cut) add([L[i - 1], L[i]], 'gap'); from = i; } if (b) { off += b.d; m++; } k = j;
  }
  steps = clean(g, steps, 22); for (const q of steps) { const l = Math.abs(q.to - q.from), e = g.edges[q.e]; if (e.mute === 'gap') hole += l; else if (e.own) own += l; else known += l; }
  return { steps, known, own, hole, filled, off: m ? off / m : 0, loose };
}
/** To and from the few numbers kept on the device: whole metres, each point as the step from the last. */
export const pack = (line) => { let x = 0, y = 0; return line.flatMap((p) => { const a = Math.round(p[0]), b = Math.round(p[1]), o = [a - x, b - y]; x = a; y = b; return o; }); };
export const unpack = (g) => { let x = 0, y = 0; const o = []; for (let i = 0; i < g.length; i += 2) o.push([(x += g[i]), (y += g[i + 1])]); return o; };
