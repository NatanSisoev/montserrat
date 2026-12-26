// Where on a route is somebody who walks it with GPS? One position says little: many routes pass the same spot twice, and between tall rocks
// GPS jumps by 10 m and more. So this keeps a chance for every 5 m of the route and for both directions of walking, moves the chances on as
// fast as people walk, and weighs them with every new position.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), PACE = 1.9;                       // metres a second at most, on foot

/** Seconds between positions. The time a position carries counts as long as it keeps pace with our own clock: some browsers give 0, seconds for milliseconds, or a time that runs back. */
export class Clock {
  constructor() { this.t = 0; this.own = 0; this.first = this.last = null; }
  at(stamp, now = Date.now()) {
    if (this.last === null) { this.first = stamp; this.last = now; return 0; } this.own += Math.max(0, now - this.last) / 1000; this.last = now;
    const t = (stamp - this.first) / 1000; return this.t = Math.max(this.t, Math.abs(t - this.own) < 4 ? t : this.own);
  }
}

export class Follower {
  /** W: a walk, with its line and the length along it (S). at: where on it to begin, if that is known. */
  constructor(W, at = null) {
    const n = this.n = Math.max(2, Math.ceil(W.len / 5) + 1), d = this.step = W.len / (n - 1), A = () => new Float64Array(n), [X, Y, U, V] = [this.X, this.Y, this.U, this.V] = [A(), A(), A(), A()]; this.W = W; this.t = null; this.high = undefined; this.past = [];
    for (let k = 0, i = 1; k < n; k++) { const s = k * d; while (i < W.S.length - 1 && W.S[i] < s) i++; const p = W.line[i - 1], q = W.line[i], l = Math.max(1e-6, W.S[i] - W.S[i - 1]), f = clamp((s - W.S[i - 1]) / l, 0, 1); X[k] = p[0] + (q[0] - p[0]) * f; Y[k] = p[1] + (q[1] - p[1]) * f; }
    for (let k = 0; k < n; k++) { const a = Math.max(0, k - 2), b = Math.min(n - 1, k + 2), x = X[b] - X[a], y = Y[b] - Y[a], l = Math.hypot(x, y) || 1; U[k] = x / l; V[k] = y / l; }
    // the same path walked the other way, earlier or later on the route
    const twin = this.twin = new Int32Array(n).fill(-1), cell = new Map(), key = (x, y) => `${Math.floor(x / 10)},${Math.floor(y / 10)}`; for (let k = 0; k < n; k++) { const q = key(X[k], Y[k]); (cell.get(q) || cell.set(q, []).get(q)).push(k); }
    for (let k = 0; k < n; k++) { let best = 9; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const m of cell.get(key(X[k] + 10 * i, Y[k] + 10 * j)) || []) if (Math.abs(m - k) * d > 30 && U[k] * U[m] + V[k] * V[m] < -0.5) { const r = Math.hypot(X[k] - X[m], Y[k] - Y[m]); if (r < best) { best = r; twin[k] = m; } } }
    const on = this.on = A(), no = this.no = A(); for (let k = 0; k < n; k++) { on[k] = at === null ? Math.exp((-3 * k) / n) + 0.1 : Math.exp(-Math.abs(k * d - at) / 60) + 1e-4; no[k] = on[k] * 0.03; }
  }
  /** Time goes by: with the route (on) or against it (no), standing or walking, now and then turning round. */
  move(dt) {                                                                                // three times in ten they have not moved at all
    const { n, on, no, twin } = this, M = (PACE * dt) / this.step, w = M < 2 ? [1 - M / 2, M / 2] : Array(Math.floor(M) + 1).fill(0.7 / (Math.floor(M) + 1)), a = new Float64Array(n), b = new Float64Array(n), q = Math.min(dt, 10) / 5, turn = 0.004 * q, swap = 0.02 * q; if (M >= 2) w[0] += 0.3;
    for (let k = 0; k < n; k++) for (let j = 0; j < w.length; j++) { a[Math.min(n - 1, k + j)] += on[k] * w[j]; b[Math.max(0, k - j)] += no[k] * w[j]; }
    let sum = 0; for (let k = 0; k < n; k++) sum += a[k] + b[k]; const eps = (sum * 1e-5) / n;
    for (let k = 0; k < n; k++) { on[k] = a[k] * (1 - turn) + b[k] * turn + eps; no[k] = b[k] * (1 - turn) + a[k] * turn + eps * 0.1; } for (let k = 0; k < n; k++) if (twin[k] >= 0) { on[twin[k]] += a[k] * swap; no[twin[k]] += b[k] * swap; }
  }
  /** A new position in metres, good to acc metres, t seconds on any clock. Returns where that is (at), how far the route is (d, to, side) and whether you are off it, or walk against it. */
  fix(x, y, acc = 10, t = 0) {
    const { n, X, Y, on, no, step } = this, first = this.t === null, dt = first ? 0 : clamp(t - this.t, 0, 900); this.t = t; if (dt > 0) this.move(dt);
    const R = new Float64Array(n); let near = 1e9; for (let k = 0; k < n; k++) { R[k] = Math.hypot(X[k] - x, Y[k] - y); if (R[k] < near) near = R[k]; }
    const s = Math.max(Math.hypot(acc * 0.7, 6), near * 0.5), pow = first ? 1 : clamp(dt / 5, 0.1, 1); let sum = 0;                                       // positions a second apart share their error
    for (let k = 0; k < n; k++) { const w = (Math.exp(-(R[k] * R[k] - near * near) / (2 * s * s)) + 1e-6) ** pow; on[k] *= w; no[k] *= w; sum += on[k] + no[k]; }
    // which way did they come over the last 20 m or more? That is known better than the place itself.
    const P = this.past; while (P.length && t - P[0][0] > 150) P.shift(); let go = null; for (let j = P.length - 1; j >= 0 && !go; j--) { const dx = x - P[j][1], dy = y - P[j][2], l = Math.hypot(dx, dy); if (l >= 20) go = [dx / l, dy / l]; } P.push([t, x, y]);
    if (go) { sum = 0; for (let k = 0; k < n; k++) { const w = Math.exp(0.45 * pow * (this.U[k] * go[0] + this.V[k] * go[1])); on[k] *= w; no[k] /= w; sum += on[k] + no[k]; } }
    let m = 0, top = -1; for (let k = 0; k < n; k++) { on[k] /= sum; no[k] /= sum; } for (let k = 0; k < n; k++) { let v = 0; for (let j = Math.max(0, k - 2); j <= Math.min(n - 1, k + 2); j++) v += on[j] + no[j]; if (v > top) { top = v; m = k; } }
    let at = 0, mass = 0, wrong = 0, sure = 0; for (let k = Math.max(0, m - 6); k <= Math.min(n - 1, m + 6); k++) { const v = on[k] + no[k]; sure += v; if (Math.abs(k - m) < 4) { at += v * k * step; mass += v; wrong += no[k]; } } at /= mass;
    // Somebody who stands still seems to drift both ways. Only a good 30 m of going back count as walking against the route.
    const back = wrong / mass > 0.85; if (!back || this.high === undefined || at > this.high) { this.high = at; this.from = [x, y]; }
    let d = 1e9, i = m; for (let k = Math.max(0, m - 8); k <= Math.min(n - 1, m + 8); k++) if (R[k] < d) { d = R[k]; i = k; }
    return { at, d, to: [X[i], Y[i]], off: d > Math.max(25, acc * 1.3), side: this.U[i] * (y - Y[i]) - this.V[i] * (x - X[i]) > 0 ? 'left' : 'right', against: back && this.high - at > 30 && Math.hypot(x - this.from[0], y - this.from[1]) > 24, sure };
  }
}
