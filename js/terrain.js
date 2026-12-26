// The ground: which tiles exist, which are loaded, and how high it is at a point.
import * as local from './decode.js';
const T = 256, id = (l, i, j) => l * 1e6 + i * 1000 + j;

export class Terrain {
  constructor(base, index, onload) {
    this.base = base; this.size = index.size; this.near = new Set(index.near.map((s) => s.join())); this.fine = new Set(index.fine.map((s) => s.join()));
    this.tiles = new Map(); this.onload = onload; this.busy = 0; this.wait = new Map(); this.n = 0; this.queue = []; this.frame = 0; this.lost = new Set();
    local.setMap(index); local.onpart((v) => this.onpart?.(v));
    try {
      this.worker = new Worker(new URL('./decode.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data: [id, r, err] }) => { if (id < 0) return this.onpart?.(r); const w = this.wait.get(id); this.wait.delete(id); r ? w.ok(r) : w.no(new Error(err)); };
      this.worker.onerror = () => { this.worker = null; for (const w of this.wait.values()) w.again(); this.wait.clear(); };       // not allowed here: decode on the page
      this.worker.postMessage([0, 'map', { packs: index.packs, stamp: index.stamp, dir: index.dir, first: index.first }]);
    } catch { this.worker = null; }
  }
  /** Run a job in the worker, or here if there is none. */
  job(kind, ...a) {
    if (!this.worker) return local[kind](this.base, ...a);
    return new Promise((ok, no) => { const no_ = ++this.n; this.wait.set(no_, { ok, no, again: () => local[kind](this.base, ...a).then(ok, no) }); this.worker.postMessage([no_, kind, new URL(this.base, document.baseURI).href, ...a]); });
  }
  exists(l, i, j) {
    const s = (T / 2) << l; if (i < 0 || j < 0 || i * s >= this.size[0] || j * s >= this.size[1]) return false;
    return l >= 2 || (l === 1 ? this.near.has(`${i >> 1},${j >> 1}`) : this.fine.has(`${i >> 2},${j >> 2}`));
  }
  get(l, i, j) { const t = this.tiles.get(id(l, i, j)); if (t) t.used = this.frame; return t && t.H ? t : null; }
  /** Ask for a tile. `rank` decides the order: smaller is sooner. */
  want(l, i, j, rank = 0) {
    const key = id(l, i, j), t = this.tiles.get(key); if (t) { t.used = this.frame; t.rank = rank; return; }
    if (!this.exists(l, i, j)) return; const n = { l, i, j, key, rank, used: this.frame, state: 'queued' }; this.tiles.set(key, n); this.queue.push(n); this.pump();
  }
  pump() {
    while (this.busy < 10 && this.queue.length) {
      let b = 0; this.queue.forEach((q, k) => { if (q.rank < this.queue[b].rank) b = k; }); const n = this.queue.splice(b, 1)[0];
      if (n.l < 4 && this.frame - n.used > 40) { this.tiles.delete(n.key); this.missing(n, false); continue; }                                            // no longer in view
      this.busy++; n.state = 'loading';
      this.job('tile', n.l, n.i, n.j).then((r) => { Object.assign(n, r, { state: 'ready' }); this.missing(n, false); this.onload(n); }, () => { n.tries = (n.tries || 0) + 1; if (n.tries > 1) this.missing(n, true); setTimeout(() => { n.state = 'queued'; this.queue.push(n); this.pump(); }, Math.min(20000, 1500 * n.tries)); }).finally(() => { this.busy--; this.pump(); });
    }
  }
  /** Keeps count of the tiles that do not arrive, and tells the page when that starts and when it is over. */
  missing(n, yes) { const was = this.lost.size; if (yes) this.lost.add(n.key); else this.lost.delete(n.key); if (!was !== !this.lost.size) this.onlost?.(this.lost.size > 0); }
  /** Forget tiles that have not been drawn for a while. */
  trim(max, drop) {
    if (this.tiles.size <= max) return;
    const old = [...this.tiles.values()].filter((t) => t.state === 'ready' && t.l < 4 && t.used < this.frame - 60).sort((a, b) => a.used - b.used);
    for (const t of old.slice(0, this.tiles.size - max)) { drop(t); this.tiles.delete(t.key); }
  }
  /** Ground height, from the finest tile that is loaded. Null outside the map. */
  height(x, y) {
    if (x < 0 || y < 0 || x > this.size[0] || y > this.size[1]) return null;
    for (let l = 0; l < 6; l++) {
      const s = (T / 2) << l, i = Math.min(Math.floor(x / s), Math.ceil(this.size[0] / s) - 1), j = Math.min(Math.floor(y / s), Math.ceil(this.size[1] / s) - 1), t = this.tiles.get(id(l, i, j)); if (!t || !t.H) continue;
      const u = Math.min(255.999, Math.max(0, ((x - i * s) / s) * T)), v = Math.min(255.999, Math.max(0, (1 - (y - j * s) / s) * T)), c = u | 0, r = v | 0, a = u - c, b = v - r, H = t.H, k = r * 257 + c;
      return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + 257] * (1 - a) + H[k + 258] * a) * b;
    }
    return null;
  }
  /** Load the finest ground under these points. Resolves to false when some of it does not arrive in time. */
  async under(P, ms = 15000) {
    const need = new Map(), end = performance.now() + ms; for (const [x, y] of P) for (let l = 0; l < 6; l++) { const s = (T / 2) << l, i = Math.floor(x / s), j = Math.floor(y / s); if (this.exists(l, i, j)) { need.set(id(l, i, j), [l, i, j]); break; } }
    for (;;) { let left = 0; for (const [k, q] of need) { const t = this.tiles.get(k); if (t && t.H) t.used = this.frame; else { left++; this.want(...q, 0); } } if (!left) return true; if (performance.now() > end) return false; await new Promise((r) => setTimeout(r, 60)); }
  }
  /** Where a ray first meets the ground: distance along it, or null. */
  hit(o, d, far = 14000, lift = 0) {
    let t = 0.5, was = 0;
    for (let k = 0; k < 900 && t < far; k++) {
      const z = o[2] + d[2] * t, h = this.height(o[0] + d[0] * t, o[1] + d[1] * t);
      if (h === null) { if (d[2] > 0 && z > 1300) return null; was = t; t += 25; continue; }
      const gap = z - h - lift;
      if (gap <= 0) { let a = was, b = t; for (let n = 0; n < 14; n++) { const m = (a + b) / 2, g = this.height(o[0] + d[0] * m, o[1] + d[1] * m); if (g !== null && o[2] + d[2] * m - g - lift <= 0) b = m; else a = m; } return b; }
      if (d[2] >= 0 && z > 1300) return null; was = t; t += Math.max(0.4 + t * 0.0012, gap * 0.35);
    }
    return null;
  }
}
