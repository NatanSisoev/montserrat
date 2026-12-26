// How a walk passes the needles: which side, how close, round it, over it, or between two.
// Pure functions, so the app and the tests run the same code.

/** Distance from point to a closed outline, the nearest point on it, and whether the point is inside. */
export function toOutline(px, py, P) {
  let best = 1e18, bx = 0, by = 0, inside = false;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) {
    const ax = P[j], ay = P[j + 1], cx = P[i], cy = P[i + 1], dx = cx - ax, dy = cy - ay;
    if ((ay > py) !== (cy > py) && px < ((ax - cx) * (py - cy)) / (ay - cy) + cx) inside = !inside;
    const l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
    const x = ax + t * dx, y = ay + t * dy, d = (px - x) ** 2 + (py - y) ** 2;
    if (d < best) { best = d; bx = x; by = y; }
  }
  return { d: Math.sqrt(best), x: bx, y: by, inside };
}

/** Even samples along a line of [x, y, z] metres, with distance walked and heading. */
export function sample(line, step = 2) {
  const L = [0];
  for (let i = 1; i < line.length; i++) L.push(L[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = L[L.length - 1], n = Math.max(1, Math.round(total / step)), S = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const s = (total * k) / n;
    while (i < line.length - 1 && L[i] < s) i++;
    const a = line[i - 1], b = line[Math.min(i, line.length - 1)], t = L[i] > L[i - 1] ? (s - L[i - 1]) / (L[i] - L[i - 1]) : 0;
    S.push({ s, x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t });
  }
  // heading over about 12 m, so that one crooked step does not swap left and right
  const w = Math.max(1, Math.round(6 / step)); S.bends = bends(S, step); let q = 0;
  S.forEach((p, i) => { while (q < S.bends.length && S.bends[q] < i) q++; const lo = q ? S.bends[q - 1] : 0, hi = S.bends[q] ?? n, a = S[Math.max(lo, i - w)], b = S[Math.min(hi, i + w)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; p.hx = (b.x - a.x) / l; p.hy = (b.y - a.y) / l; });
  return S;
}

/** Where the walk turns back on itself, by more than 140 degrees within 8 m either way: the numbers of those samples. */
function bends(S, step) {
  const w = Math.max(2, Math.round(8 / step)), out = []; let from = -1;
  for (let k = w; k + w <= S.length; k++) {
    let back = false; if (k + w < S.length) { const a = S[k - w], b = S[k], c = S[k + w], ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y, l = Math.hypot(ux, uy) * Math.hypot(vx, vy); back = l > 0 && (ux * vx + uy * vy) / l < -0.77; }
    if (back && from < 0) from = k; else if (!back && from >= 0) { out.push((from + k - 1) >> 1); from = -1; }
  }
  return out;
}

/** Points spread evenly over a rock, its top counting for several. */
function spread(n) {
  if (n.dots) return n.dots; const P = n.p, D = []; let A = 0, a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { A += P[j] * P[i + 1] - P[i] * P[j + 1]; a = Math.min(a, P[i]); c = Math.max(c, P[i]); b = Math.min(b, P[i + 1]); d = Math.max(d, P[i + 1]); }
  const g = Math.max(0.8, Math.sqrt(Math.abs(A) / 72)); for (let x = a + g / 2; x < c; x += g) for (let y = b + g / 2; y < d; y += g) if (toOutline(x, y, P).inside) D.push([x, y, 1]);
  D.push([n.x, n.y, Math.max(1, D.length * 0.2)]); return (n.dots = D);
}
/** On which hand the bulk of a rock lies between two samples: 1 all on the left, -1 all on the right, near 0 ahead, behind or both. Near parts count more. */
function hand(S, k0, k1, n) {
  let s = 0, w = 0;
  for (const [x, y, m] of spread(n)) { let b = 1e18, j = k0; for (let k = k0; k <= k1; k++) { const d = (S[k].x - x) ** 2 + (S[k].y - y) ** 2; if (d < b) { b = d; j = k; } } const l = Math.sqrt(b), v = m / (6 + l); w += v; if (l > 0.01) s += (v * (S[j].hx * (y - S[j].y) - S[j].hy * (x - S[j].x))) / l; }
  return w ? s / w : 0;
}

/** Needles sorted into 100 m squares, for quick look-up. */
export function indexNeedles(needles, cell = 100) {
  const G = new Map();
  needles.forEach((n, i) => {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (let k = 0; k < n.p.length; k += 2) { a = Math.min(a, n.p[k]); c = Math.max(c, n.p[k]); b = Math.min(b, n.p[k + 1]); d = Math.max(d, n.p[k + 1]); }
    n.box = [a, b, c, d];
    for (let u = Math.floor((a - 60) / cell); u <= Math.floor((c + 60) / cell); u++) for (let v = Math.floor((b - 60) / cell); v <= Math.floor((d + 60) / cell); v++) {
      const k = u + ',' + v; if (!G.has(k)) G.set(k, []); G.get(k).push(i);
    }
  });
  return { cell, G, needles };
}

/** Below this no side is stated. */
const VAGUE = 0.16;

/** How far away a needle still matters: tall ones are seen from further off. */
export const reach = (n) => Math.max(22, Math.min(55, 16 + 0.6 * Math.max(0, n.z - (n.f ? n.f[1] : n.z - 10))));

/**
 * Everything a walk passes, in walking order.
 * line: [[x, y, z], ...] in metres. Returns [{i, how, side, at, from, to, d, rise, turn, ...}], where
 *   how  = 'side' | 'over' | 'top' | 'round' | 'ends'
 *   side = 'left' | 'right' (of the walker), d = metres to the rock, rise = metres from the path to its top.
 *   sure = 0 to 1, how clearly the bulk of the rock is on that side. vague: too close to call, so no side may be stated.
 *   facing = 'ahead' | 'behind' for a rock at the start or the end that is not beside the walker.
 */
export function passages(line, index, step = 2) {
  if (line.length < 2) return [];
  const S = sample(line, step), { cell, G, needles } = index, near = new Map(), end = S[S.length - 1].s;
  S.forEach((p, k) => {
    for (const i of G.get(Math.floor(p.x / cell) + ',' + Math.floor(p.y / cell)) || []) {
      const n = needles[i], b = n.box, R = reach(n);
      if (p.x < b[0] - R || p.x > b[2] + R || p.y < b[1] - R || p.y > b[3] + R) continue;
      const q = toOutline(p.x, p.y, n.p); if (!q.inside && q.d > R) continue;
      if (!near.has(i)) near.set(i, []);
      near.get(i).push({ k, d: q.inside ? 0 : q.d, deep: q.inside ? q.d : 0, side: p.hx * (q.y - p.y) - p.hy * (q.x - p.x), nx: q.x, ny: q.y });
    }
  });
  const out = [];
  for (const [i, H] of near) {
    const n = needles[i], runs = []; let run = [];
    for (const h of H) { if (run.length && h.k - run[run.length - 1].k > 12) { runs.push(run); run = []; } run.push(h); }
    runs.push(run);
    // where the walk turns back, each way gets its own passage, unless the rock stays on the same hand (the path goes round it)
    const legs = runs.flatMap((r) => { const L = [[]]; for (const h of r) { const q = L[L.length - 1], last = q[q.length - 1]; if (last && S.bends.some((b) => last.k <= b && b < h.k)) L.push([h]); else q.push(h); } const G = []; for (const q of L) { const v = hand(S, q[0].k, q[q.length - 1].k, n), g = G[G.length - 1]; if (g && g.v * v > 0) { g.v = (g.v * g.r.length + v * q.length) / (g.r.length + q.length); g.r.push(...q); } else G.push({ r: [...q], v }); } return G; });
    for (const { r, v } of legs) {
      let m = r[0]; for (const h of r) if (h.d < m.d || (h.d === 0 && m.d === 0 && h.deep > m.deep)) m = h;
      const p = S[m.k], core = r.filter((h) => h.d <= m.d + 9);
      let l = 0, w = 0; for (const h of core) if (h.d > 0) { const u = 1 / (2 + h.d); w += u; l += u * Math.max(-1, Math.min(1, h.side / Math.max(h.d, 0.5))); }
      const cut = r.some((h) => h.d === 0), split = !cut && w > 0 && (l / w) * v < 0, sure = Math.abs(v) * (split ? 0.4 : 1);      // split: the nearest face is on one hand, the bulk on the other
      // turn: how far the walker's bearing from the middle of the rock swings while beside it
      let turn = 0, prev = null; const [cx, cy] = middle(n);
      for (const h of r) { if (h.d > 25) continue; const a = Math.atan2(S[h.k].y - cy, S[h.k].x - cx); if (prev !== null) { let t = a - prev; t -= 2 * Math.PI * Math.round(t / (2 * Math.PI)); turn += t; } prev = a; }
      turn = (turn * 180) / Math.PI;
      const on = r.filter((h) => h.d === 0), deep = Math.max(0, ...on.map((h) => h.deep)), high = Math.max(...on.map((h) => S[h.k].z), -1e9);
      const o = { i, side: v >= 0 ? 'left' : 'right', sure, at: p.s, from: S[core[0].k].s, to: S[core[core.length - 1].k].s, d: m.d, rise: n.z - p.z, turn: Math.round(turn), x: p.x, y: p.y };
      const across = on.length * step;
      if (on.length && n.z - high < 3.5 && deep >= 0.8) { o.how = 'top'; o.rise = n.z - high; }
      else if (deep > 2.6 && across > 5 && (!n.f || high > n.f[0] + 4)) {        // a col at its foot is not 'over' it
         o.how = 'over'; o.below = n.z - high; o.across = across;
         if (o.below > 6) {                                                         // far below the top it only crosses the foot: say where the top is
           let q = S[on[0].k]; for (const h of on) { const c = S[h.k]; if (Math.hypot(c.x - n.x, c.y - n.y) < Math.hypot(q.x - n.x, q.y - n.y)) q = c; }
           o.how = 'side'; o.cross = true; o.side = q.hx * (n.y - q.y) - q.hy * (n.x - q.x) >= 0 ? 'left' : 'right'; o.sure = 1; o.at = q.s; o.x = q.x; o.y = q.y; o.rise = n.z - q.z; } }
      else if (Math.abs(turn) > 215) o.how = 'round';
      else o.how = 'side';
      if ((m.k === S.length - 1 || m.k === 0) && end > 60 && o.how === 'side' && !o.cross) {
        const dx = cx - p.x, dy = cy - p.y, f = (p.hx * dx + p.hy * dy) / (Math.hypot(dx, dy) || 1); if (Math.abs(f) > 0.8) { if (m.d >= 12) continue; o.facing = f > 0 ? 'ahead' : 'behind'; }      // not beside the walker
        if (m.d < 12) o.how = m.k ? 'ends' : 'starts';
      }
      if (o.how === 'side' && !o.cross && o.d > 20 && o.to - o.from < 4) continue;                       // only touched the edge of its reach, at a turning point
      if (o.how !== 'top' && o.how !== 'over' && !o.cross && !o.facing && o.sure < VAGUE) o.vague = true;
      out.push(o);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

function middle(n) { if (!n.mid) { let x = 0, y = 0; for (let k = 0; k < n.p.length; k += 2) { x += n.p[k]; y += n.p[k + 1]; } n.mid = [(2 * x) / n.p.length, (2 * y) / n.p.length]; } return n.mid; }

/** Narrow places: a rock on each hand at the same time. Returns [{at, left, right, width}]. */
export function gaps(list, widest = 20) {
  const out = [], C = list.filter((p) => (p.how === 'side' || p.how === 'round') && !p.vague && p.sure >= 0.3);
  for (const a of C) for (const b of C) {
    if (a.side !== 'left' || b.side !== 'right' || a.i === b.i) continue;
    const from = Math.max(a.from, b.from), to = Math.min(a.to, b.to), width = a.d + b.d;
    if (to >= from && width <= widest && Math.abs(a.at - b.at) < 40) out.push({ at: Math.min(to, Math.max(from, (a.at + b.at) / 2)), left: a.i, right: b.i, width });
  }
  // where several pairs overlap keep the tightest
  out.sort((p, q) => p.width - q.width); const keep = [];
  for (const g of out) if (!keep.some((k) => Math.abs(k.at - g.at) < 12)) keep.push(g);
  return keep.sort((p, q) => p.at - q.at);
}

/** The same walk in the other direction. */
export function reversed(list, total) {
  return list.map((p) => ({ ...p, side: p.side === 'left' ? 'right' : 'left', at: total - p.at, from: total - p.to, to: total - p.from, turn: -p.turn, how: p.how === 'ends' ? 'starts' : p.how === 'starts' ? 'ends' : p.how })).reverse();
}
