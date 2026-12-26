// The walking network: decoding, nearest path, shortest way, walking time, and matching a drawn line to it.

/** Unpack data/trails.json. Positions become metres east and north of the map corner. */
export function readGraph(T) {
  const walk = new Set(T.walk), nodes = [], edges = [];
  for (let i = 0; i < T.nodes.length; i += 3) nodes.push({ x: T.nodes[i] / 10, y: T.nodes[i + 1] / 10, z: T.nodes[i + 2] / 10, e: [] });
  T.edges.forEach((r, i) => {
    const line = [], S = [0]; let x = 0, y = 0, z = 0, up = 0, down = 0;
    for (let k = 0; k < r.g.length; k += 3) {
      x += r.g[k]; y += r.g[k + 1]; z += r.g[k + 2]; line.push([x / 10, y / 10, z / 10]);
      if (k) { const a = line[line.length - 2], b = line[line.length - 1]; S.push(S[S.length - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
    }
    // climb, ignoring wiggles under 2 m
    let ref = line[0][2]; for (const p of line) { const d = p[2] - ref; if (d > 2) { up += d; ref = p[2]; } else if (d < -2) { down -= d; ref = p[2]; } }
    // a normal path that shares a few metres with an equipped gully stays a normal path
    const len = S[S.length - 1], own = (k) => r.n && len < 70 && !(r.t > 2) && !r.n.toLowerCase().includes(k.toLowerCase().split(/[ ']/)[0]), c = r.c && own(r.c) ? undefined : r.c, vf = r.vf && own(r.vf) ? undefined : r.vf;
    const note = (T.notices || [])[r.o], e = { ...r, c, vf, x: r.x || (note?.shut ? 'shut' : vf === 'La Teresina' && !c ? 1 : undefined), note: note?.t, i, line, S, len, up, down, walk: walk.has(r.k), kind: T.kinds[r.k], canal: c ? T.canals[c] : null };   // La Teresina is closed for good
    e.box = line.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [1e9, 1e9, -1e9, -1e9]);
    edges.push(e); nodes[r.a].e.push(i); if (r.b !== r.a) nodes[r.b].e.push(i);
  });
  // connected parts of the network, so that planning does not start on a cut-off scrap of path
  const part = new Int32Array(nodes.length).fill(-1), size = []; nodes.forEach((_, n0) => { if (part[n0] >= 0) return; const id = size.length, Q = [n0]; let l = 0; part[n0] = id; while (Q.length) { const n = Q.pop(); for (const i of nodes[n].e) { const e = edges[i]; l += e.len / 2; for (const m of [e.a, e.b]) if (part[m] < 0) { part[m] = id; Q.push(m); } } } size.push(l); }); const main = size.indexOf(Math.max(...size)); for (const e of edges) e.main = part[e.a] === main;
  // squares of 100 m for finding the nearest path
  const G = new Map(), cell = 100;
  for (const e of edges) { const seen = new Set(); for (let i = 1; i < e.line.length; i++) { const a = e.line[i - 1], b = e.line[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 25) || 1; for (let k = 0; k <= n; k++) { const q = Math.floor((a[0] + ((b[0] - a[0]) * k) / n) / cell) + ',' + Math.floor((a[1] + ((b[1] - a[1]) * k) / n) / cell); if (!seen.has(q)) { seen.add(q); if (!G.has(q)) G.set(q, []); G.get(q).push(e.i); } } } }
  return { nodes, edges, G, cell, relations: T.relations, canals: T.canals, sources: T.sources };
}

/** Point at distance s along an edge. */
export function pointAt(e, s) {
  let i = 1; while (i < e.S.length - 1 && e.S[i] < s) i++;
  const a = e.line[i - 1], b = e.line[i], l = e.S[i] - e.S[i - 1], t = l ? Math.max(0, Math.min(1, (s - e.S[i - 1]) / l)) : 0;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Closest places on the network: [{e, s, d}], best first, at most one per edge. */
export function nearest(g, x, y, R = 60, max = 1, ok = (e) => e.walk) {
  const out = [], seen = new Set(), r = Math.ceil(R / g.cell), u = Math.floor(x / g.cell), v = Math.floor(y / g.cell);
  for (let a = u - r; a <= u + r; a++) for (let b = v - r; b <= v + r; b++) for (const i of g.G.get(a + ',' + b) || []) {
    if (seen.has(i)) continue; seen.add(i); const e = g.edges[i]; if (!ok(e)) continue;
    let best = R, at = -1;
    for (let k = 1; k < e.line.length; k++) {
      const p = e.line[k - 1], q = e.line[k], dx = q[0] - p[0], dy = q[1] - p[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l)) : 0, d = Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy);
      if (d < best) { best = d; at = e.S[k - 1] + t * (e.S[k] - e.S[k - 1]); }
    }
    if (at >= 0) out.push({ e: i, s: at, d: best });
  }
  return out.sort((p, q) => p.d - q.d).slice(0, max);
}

/** Walking minutes, by the MIDE / DIN 33466 rule: the larger of flat and height time plus half the smaller. */
export function minutes(e, forward = true, part = 1) {
  const kmh = e.kind === 'track' || !e.walk ? 5 : e.t >= 5 ? 1.8 : e.t === 4 ? 2.4 : e.t === 3 || e.c ? 3 : 4, slow = e.t >= 4 || e.c || e.vf, up = (forward ? e.up : e.down) * part, dn = (forward ? e.down : e.up) * part;
  const flat = ((e.len * part) / 1000 / kmh) * 60, h = (up / (slow ? 330 : 400) + dn / (slow ? 450 : 600)) * 60; return Math.max(flat, h) + Math.min(flat, h) / 2;
}

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Does this path ask for hands? Graded T4 and up, or rock steeper than 56 degrees under the line where nobody graded it as plain walking. */
export const needsHands = (e) => e.t >= 4 || (!!e.walk && e.st > 0.3 && !(e.t <= 2));
/**
 * What the park map says about an equipped gully, on a given day: {state: free | permit | season | closed, open, text, way, link, rope}.
 * open means by the park's calendar, never that somebody has looked today. rope: it is abseiled, with what the descriptions say ('' if nothing).
 */
export function permit(c, day = new Date()) {
  const s = `${c.Estat || ''} ${c.Info || ''}`, link = /^https/.test(c.Info || '') ? c.Info : null, way = c.Sentit === 'descens' ? 'down' : c.Sentit === 'ascens' ? 'up' : null, md = (day.getMonth() + 1) * 100 + day.getDate(), out = (state, open, text) => ({ state, open, text, way, link, rope: c.ab });
  if (/A-?3|Prohibi/i.test(s)) return out('closed', false, 'Closed all year');
  const season = /B-?1/.test(s) ? [101, 630] : /C-?9/.test(s) ? [215, 531] : null, word = (n) => `${n % 100} ${MONTH[Math.floor(n / 100) - 1]}`;
  if (season) { const shut = md >= season[0] && md <= season[1]; return out('season', !shut, `Closed every year from ${word(season[0])} to ${word(season[1])}${shut ? ', so closed now' : '. Outside those months the park allows it, but ask on the day'}`); }
  if (/autoritzaci/i.test(s)) { const some = /\/sajolida/.test(link || ''), on = md >= 815 && md <= 1115; return out('permit', false, some ? `Permit needed, given only from 15 August to 15 November${on ? '' : ', so closed now'}` : 'Permit needed'); } return out('free', true, 'No permit needed, by the park’s map');
}

/** How much the route finder dislikes an edge. how: {hands, gear, any}. Ways that are shut today, need a permit or are abseiled are left out. */
export function effort(e, forward, how = {}) {
  let m = minutes(e, forward); if (how.any) return m * (e.s >= 3 ? 1.5 : 1) * (e.walk ? 1 : 1.2);
  if (e.x) return Infinity;
  if (e.canal) { if (!how.gear) return Infinity; const p = permit(e.canal, how.day); if (!p.open || p.rope !== undefined || (p.way === 'down' && (forward ? e.up > e.down : e.down > e.up)) || (p.way === 'up' && (forward ? e.down > e.up : e.up > e.down))) return Infinity; }
  if (e.vf && !how.gear) return Infinity;
  if (needsHands(e)) { if (!how.hands) return Infinity; if (e.t >= 5) m *= 1.5; }
  if (e.v >= 3) m *= 1.6; if (e.s >= 3) m *= 1.8;                                  // faint, or on one older map only
  if (!e.walk) m *= 1.3;
  return m;
}

class Heap { constructor() { this.h = []; } push(k, v) { const h = this.h; h.push([k, v]); let i = h.length - 1; while (i) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
  pop() { const h = this.h, r = h[0], l = h.pop(); if (h.length) { h[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= h.length) break; if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++; if (h[i][0] <= h[c][0]) break; [h[c], h[i]] = [h[i], h[c]]; i = c; } } return r; } get size() { return this.h.length; } }

/**
 * Cheapest way between two places on the network, each {e, s}.
 * Returns {steps: [{e, from, to}], cost} with from/to in metres along each edge, or null.
 */
export function way(g, A, B, cost = (e, f) => effort(e, f), limit = Infinity) {
  const w = (e, a, b) => { const c = cost(e, b >= a); return e.len ? (c * Math.abs(b - a)) / e.len : 0; };
  let best = limit, last = null; const eA = g.edges[A.e], eB = g.edges[B.e], D = new Map(), from = new Map(), H = new Heap();
  if (A.e === B.e) { best = Math.min(best, w(eA, A.s, B.s)); if (best < limit || (limit === Infinity && best < Infinity)) last = { direct: true }; }
  const reachNode = (n, c, st) => { if (c < (D.get(n) ?? Infinity) && c < best) { D.set(n, c); from.set(n, st); H.push(c, n); } };
  reachNode(eA.a, w(eA, A.s, 0), { e: A.e, from: A.s, to: 0, prev: -1 }); reachNode(eA.b, w(eA, A.s, eA.len), { e: A.e, from: A.s, to: eA.len, prev: -1 });
  while (H.size) {
    const [c, n] = H.pop(); if (c > D.get(n)) continue; if (c >= best) break;
    if (n === eB.a) { const t = c + w(eB, 0, B.s); if (t < best) { best = t; last = { n, from: 0 }; } }
    if (n === eB.b) { const t = c + w(eB, eB.len, B.s); if (t < best) { best = t; last = { n, from: eB.len }; } }
    for (const i of g.nodes[n].e) { const e = g.edges[i], f = e.a === n, c2 = cost(e, f); if (c2 === Infinity) continue; reachNode(f ? e.b : e.a, c + c2, { e: i, from: f ? 0 : e.len, to: f ? e.len : 0, prev: n }); }
  }
  if (!last) return null; const steps = [];
  if (last.direct) steps.push({ e: A.e, from: A.s, to: B.s });
  else { if (Math.abs(last.from - B.s) > 0.05) steps.push({ e: B.e, from: last.from, to: B.s }); let n = last.n; while (n !== -1) { const s = from.get(n); if (Math.abs(s.from - s.to) > 0.05) steps.push({ e: s.e, from: s.from, to: s.to }); n = s.prev; } steps.reverse(); }
  return { steps, cost: best };
}

/** The line of a list of steps, as one polyline. */
export function lineOf(g, steps) {
  const out = [];
  for (const { e: i, from, to } of steps) {
    const e = g.edges[i], f = to >= from, P = [pointAt(e, from)];
    if (f) { for (let k = 0; k < e.S.length; k++) if (e.S[k] > from + 0.01 && e.S[k] < to - 0.01) P.push(e.line[k]); } else for (let k = e.S.length - 1; k >= 0; k--) if (e.S[k] < from - 0.01 && e.S[k] > to + 0.01) P.push(e.line[k]);
    P.push(pointAt(e, to)); for (const p of P) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p); }
  }
  return out;
}

/** Join steps along one edge and drop there-and-back stubs shorter than `stub` metres. */
export function clean(g, steps, stub = 45) {
  let S = steps.map((s) => ({ ...s })), again = true;
  while (again) {
    again = false;
    for (let i = 1; i < S.length; i++) if (S[i].e === S[i - 1].e && Math.abs(S[i].from - S[i - 1].to) < 0.6) {
      const a = S[i - 1], b = S[i], back = b.to > b.from !== a.to > a.from;
      if (!back || Math.min(Math.abs(a.to - a.from), Math.abs(b.to - b.from)) < stub) { S.splice(i - 1, 2, { e: a.e, from: a.from, to: b.to }); if (Math.abs(a.from - b.to) < 0.05) S.splice(i - 1, 1); again = true; break; }
    }
  }
  return S;
}

/** Follow a drawn line of [x, y] over the network. Returns {steps, off} with off = mean distance in metres, or null. */
export function follow(g, line, spacing = 60, R = 32) {
  const L = [0]; for (let i = 1; i < line.length; i++) L.push(L[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = L[L.length - 1], n = Math.max(1, Math.round(total / spacing)), V = [];
  for (let k = 0, i = 1; k <= n; k++) { const s = (total * k) / n; while (i < line.length - 1 && L[i] < s) i++; const t = L[i] > L[i - 1] ? (s - L[i - 1]) / (L[i] - L[i - 1]) : 0, x = line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, y = line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t, c = nearest(g, x, y, R, 5, () => true); if (c.length) V.push({ s, c }); }
  if (V.length < 2) return null;
  const plain = (e) => e.len * (e.walk ? 1 : 1.05); let prev = V[0].c.map((c) => ({ v: (c.d / 8) ** 2, back: null, c }));
  for (let k = 1; k < V.length; k++) {
    const gap = V[k].s - V[k - 1].s, now = V[k].c.map((c) => ({ v: Infinity, back: null, c }));
    for (const p of prev) if (p.v < Infinity) for (const q of now) { const r = way(g, p.c, q.c, plain, gap * 2.2 + 70); if (!r) continue; const v = p.v + (q.c.d / 8) ** 2 + Math.abs(r.cost - gap) / 9; if (v < q.v) { q.v = v; q.back = p; q.steps = r.steps; } }
    if (now.every((q) => q.v === Infinity)) return k < 3 ? follow(g, line.slice(1), spacing, R) : null;
    prev = now;
  }
  let q = prev.reduce((a, b) => (b.v < a.v ? b : a)), steps = []; if (q.v === Infinity) return null; let off = 0, m = 0;
  while (q) { off += q.c.d; m++; if (q.steps) steps = q.steps.concat(steps); q = q.back; }
  return { steps: clean(g, steps), off: off / m };
}
