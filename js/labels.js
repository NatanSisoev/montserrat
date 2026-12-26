// Names and small signs over the map, drawn on a flat canvas: chosen by size on screen, spread out, and left out when rock hides them.
import { plain } from './data.js';
const SANS = 'Arimo, Arial, Helvetica, sans-serif', SERIF = 'Cardo, "EB Garamond", "Times New Roman", serif';
const reachOf = { refuge: 5, station: 5, pass: 2.4, hermitage: 2.6, start: 5, parking: 2.2, cave: 1, spring: 1.1, view: 1.5, poi: 1.1, rescue: 0, phone: 0, defib: 0, rest: 0.6, junction: 0 };

export class Labels {
  constructor(canvas, D, view) { this.canvas = canvas; this.g = canvas.getContext('2d'); this.D = D; this.view = view; this.vis = new Map(); this.shown = new Set(); this.hits = []; this.widths = new Map(); this.state = { focus: null, hover: null, sides: null, walker: null, names: true, all: false, places: true, codes: false };
    const R = {}; for (const n of D.needles) if (n.region) { const r = (R[n.region] ||= [0, 0, 0, 0]); r[0] += n.x; r[1] += n.y; r[2] += n.z; r[3]++; } this.regions = Object.entries(R).map(([k, r]) => ({ k, n: D.regions[k], x: r[0] / r[3], y: r[1] / r[3], z: r[2] / r[3] }));
    this.paths = []; const seen = new Map(); for (const e of [...D.graph.edges].sort((a, b) => b.len - a.len)) { if (!e.n || !e.walk || e.len < 90) continue; const m = Math.floor(e.line.length / 2), p = e.line[m], near = seen.get(e.n) || []; if (near.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 650)) continue; near.push(p); seen.set(e.n, near); this.paths.push({ n: e.n, p, a: e.line[Math.max(0, m - 4)], b: e.line[Math.min(e.line.length - 1, m + 4)] }); }
  }
  size(font, text) { const k = font + text; let w = this.widths.get(k); if (w === undefined) { this.g.font = font; w = this.g.measureText(text).width; this.widths.set(k, w); } return w; }
  refont() { this.widths.clear(); }

  draw() {
    const { canvas: c, g, D, view: v, state: S } = this, dpr = Math.min(2, window.devicePixelRatio || 1), W = v.w, H = v.h; if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); const css = v.css, cam = v.cam, eyes = cam.mode === 'eyes', mpp = eyes ? 0.1 : cam.dist * v.px * v.dpr, flat = !eyes && cam.tilt < 22, boxes = [], hits = (this.hits = []), t0 = performance.now(), moved = v.moving; let undecided = false;
    const free = (x0, y0, x1, y1) => { if (x0 < 2 || y0 < 2 || x1 > W - 2 || y1 > H - 2) return false; for (const b of boxes) if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return false; return true; }, take = (x0, y0, x1, y1) => boxes.push([x0, y0, x1, y1]);
    for (const r of v.covered || []) take(...r);
    const text = (s, x, y, font, o = {}) => { g.font = font; g.textAlign = o.align || 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = o.halo || 4; g.strokeStyle = css.halo; g.globalAlpha = o.alpha ?? 1; g.strokeText(s, x, y); g.fillStyle = o.colour || css.ink; g.fillText(s, x, y); g.globalAlpha = 1; };
    const clear = (key, x, y, z, own) => {                                               // is the point in sight? checked a few at a time
      if (flat) return true; let o = this.vis.get(key); if (o && o.at === v.stamp) return o.ok; if (performance.now() - t0 > (moved ? 3.5 : 9)) { undecided = true; return o ? o.ok : false; } o = { at: v.stamp, ok: !v.hidden(x, y, z, own) }; this.vis.set(key, o); return o.ok; };

    // the walker
    if (S.walker && !eyes) { const w = S.walker, p = v.project(w.x, w.y, w.z + 1); if (p) { const q = v.project(w.x + w.hx * 8, w.y + w.hy * 8, w.z + 1), a = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0; g.save(); g.translate(p[0], p[1]); g.rotate(a); g.fillStyle = css.ink; g.strokeStyle = css.halo; g.lineWidth = 3; g.beginPath(); g.moveTo(15, 0); g.lineTo(-7, -9); g.lineTo(-3, 0); g.lineTo(-7, 9); g.closePath(); g.stroke(); g.fill(); g.restore(); take(p[0] - 14, p[1] - 14, p[0] + 14, p[1] + 14); } }
    if (S.gps && !eyes) { const w = S.gps, p = v.project(w.x, w.y, w.z + 1); if (p) { const r = Math.min(140, Math.max(9, w.acc / (p[2] * v.px * v.dpr))); g.globalAlpha = w.old ? 0.45 : 1; g.strokeStyle = css.ink; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.stroke(); g.setLineDash([]); g.fillStyle = css.ink; g.beginPath(); g.arc(p[0], p[1], 6, 0, 7); g.fill(); g.globalAlpha = 1; take(p[0] - 9, p[1] - 9, p[0] + 9, p[1] + 9); } }
    for (const m of S.pins || []) { const p = v.project(m.x, m.y, m.z + 1); if (!p) continue; const f = `700 15px ${SANS}`, w = this.size(f, m.t); g.fillStyle = css.ink; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0] - 5, p[1] - 9); g.lineTo(p[0] + 5, p[1] - 9); g.fill(); g.beginPath(); g.moveTo(p[0] - w / 2 - 9, p[1] - 31); g.lineTo(p[0] + w / 2 + 8, p[1] - 32); g.lineTo(p[0] + w / 2 + 10, p[1] - 9); g.lineTo(p[0] - w / 2 - 8, p[1] - 8); g.fill(); g.fillStyle = css.paper; g.font = f; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(m.t, p[0], p[1] - 20); take(p[0] - w / 2 - 10, p[1] - 33, p[0] + w / 2 + 10, p[1]); }

    // regions, seen from far
    if (!eyes && mpp > 2.1) for (const r of this.regions) { const p = v.project(r.x, r.y, r.z); if (!p) continue; const f = `italic 25px ${SERIF}`, w = this.size(f, r.n); if (free(p[0] - w / 2 - 4, p[1] - 15, p[0] + w / 2 + 4, p[1] + 15)) { take(p[0] - w / 2 - 4, p[1] - 15, p[0] + w / 2 + 4, p[1] + 15); text(r.n, p[0], p[1], f, { halo: 6 }); hits.push([p[0] - w / 2, p[1] - 14, p[0] + w / 2, p[1] + 14, 'region', r.k]); } }

    // where climbing is banned, with the dates
    for (const z of S.zones || []) { const p = v.project(z.x, z.y, (v.terrain.height(z.x, z.y) ?? 700) + 2); if (!p || mpp > 9) continue; const f = `700 14px ${SANS}`, f2 = `400 14px ${SANS}`, w = Math.max(this.size(f, 'No climbing'), this.size(f2, z.t)) / 2 + 5; if (!free(p[0] - w, p[1] - 18, p[0] + w, p[1] + 18)) continue; take(p[0] - w, p[1] - 18, p[0] + w, p[1] + 18); text('No climbing', p[0], p[1] - 8, f); text(z.t, p[0], p[1] + 9, f2); }

    // rocks
    const near = eyes ? 1 : Math.min(1, Math.max(0.15, 1.35 - mpp * 0.28)), list = []; if (S.names || S.focus !== null) D.needles.forEach((n, k) => {
      const side = S.sides && S.sides.get(k), star = k === S.focus || k === S.hover; if (!n.n && !star && !(S.all && side) && !(S.all && mpp < 0.5)) return; if (!S.names && !star && !side) return; const p = v.project(n.x, n.y, n.z); if (!p || p[0] < -20 || p[0] > W + 20 || p[1] > H + 30) return; if (p[1] < 34) { if (!eyes || p[2] > 160) { if (p[1] < -10) return; } else p[1] = 58; }
      const hp = n.tall / (p[2] * v.px * v.dpr), s = Math.log2(1 + hp) * 2.1 * near + n.rank * (1.35 - 0.8 * near) + (side ? 6 : 0) + (star ? 200 : 0) + (this.shown.has(k) ? 1.1 : 0) - (eyes && p[2] > 1500 ? 2 : 0); if (hp < 7 && !star && !side && n.rank < 5.5) return; if (n.rank < (S.sides ? 7.4 : near < 0.4 ? 8.6 : 0) && !star && !side) return; list.push([s, k, p, side, star]);
    });
    list.sort((a, b) => b[0] - a[0]); const now = new Set(); let left = Math.max(12, Math.round(((W * H) / (eyes ? 12000 : 16500)) * (0.35 + 0.65 * near)));
    for (const [, k, p, side, star] of list) {
      if (left <= 0) break; const n = D.needles[k]; if (!star && !clear(k, n.x, n.y, n.z, n.p)) continue;
      const name = n.n || 'unnamed rock', far = eyes ? `  ${p[2] < 950 ? `${Math.round(p[2] / 5) * 5} m` : `${(p[2] / 1000).toFixed(1)} km`}` : '', f = `${n.rank > 7.6 || star || side ? 700 : 400} ${star ? 17 : n.rank > 8.6 ? 16 : 14}px ${SANS}`, w = this.size(f, name + far) + (side ? 13 : 0), h = star ? 11 : 9;
      let y = null; for (const o of flat ? [-13, 14] : star ? [-26, -48, -70] : [-17, -35, -55, -77]) { const q = p[1] + o; if (free(p[0] - w / 2 - 4, q - h, p[0] + w / 2 + 4, q + h)) { y = q; break; } } if (y === null) { if (!star) continue; y = p[1] - 26; }
      if (!flat) { g.strokeStyle = css.halo; g.lineWidth = 3; g.beginPath(); g.moveTo(p[0], p[1] - 1); g.lineTo(p[0], y + h - 1); g.stroke(); g.strokeStyle = css.ink; g.lineWidth = star ? 2 : 1; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], y + h - 1); g.stroke(); } else { g.fillStyle = css.halo; g.beginPath(); g.arc(p[0], p[1], 3.4, 0, 7); g.fill(); g.fillStyle = css.ink; g.beginPath(); g.arc(p[0], p[1], 2, 0, 7); g.fill(); }
      const tx = p[0] + (side === 'left' ? 6 : side === 'right' ? -6 : 0); text(name + far, tx, y, f);
      if (side === 'left' || side === 'right') { const s = side === 'left' ? -1 : 1, x = p[0] + s * (w / 2 - 3); g.fillStyle = css[side]; g.strokeStyle = css.halo; g.lineWidth = 3; g.beginPath(); g.moveTo(x + s * 6, y); g.lineTo(x - s * 4, y - 6); g.lineTo(x - s * 4, y + 6); g.closePath(); g.stroke(); g.fill(); }
      take(p[0] - w / 2 - 4, y - h, p[0] + w / 2 + 4, y + h); hits.push([p[0] - w / 2 - 4, y - h - 4, p[0] + w / 2 + 4, y + h + 4, 'needle', k]); now.add(k); left--;
    }
    this.shown = now;

    // places
    const T = v.terrain; if (S.places && !eyes) for (const o of D.places) {
      const r = reachOf[o.k] ?? 1; if (!(S.sel === o) && mpp > r) continue; if (S.sel !== o && /^(Junction|End of|Start of|Top of|Foot of)/.test(o.n)) continue; const z = T.height(o.x, o.y); if (z === null) continue; const p = v.project(o.x, o.y, z), here = p ? p[2] * v.px * v.dpr : 0; if (!p || (S.sel !== o && here > r * 1.15) || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H || !free(p[0] - 9, p[1] - 9, p[0] + 9, p[1] + 9) || (S.sel !== o && !clear('p' + o.i, o.x, o.y, z + 3))) continue;
      glyph(g, o.k, p[0], p[1], css); take(p[0] - 9, p[1] - 9, p[0] + 9, p[1] + 9); hits.push([p[0] - 13, p[1] - 13, p[0] + 13, p[1] + 13, 'place', o.i]);
      const f = `400 14px ${SANS}`, name = o.n.length > 34 ? o.n.slice(0, 32) + '…' : o.n, w = this.size(f, name); if (here < r * 0.55 || S.sel === o) for (const s of [1, -1]) { const x0 = s > 0 ? p[0] + 12 : p[0] - 12 - w; if (free(x0 - 2, p[1] - 9, x0 + w + 2, p[1] + 9)) { text(name, x0, p[1], f, { align: 'left' }); take(x0 - 2, p[1] - 9, x0 + w + 2, p[1] + 9); hits.push([x0 - 2, p[1] - 12, x0 + w + 2, p[1] + 12, 'place', o.i]); break; } }
    }
    if (S.codes && !eyes && mpp < 5) for (const [k, o] of D.codes.entries()) { const z = T.height(o.x, o.y), p = z === null ? null : v.project(o.x, o.y, z); if (!p) continue; const f = `700 14px ${SANS}`, w = this.size(f, o.c); if (!free(p[0] - w / 2 - 5, p[1] - 10, p[0] + w / 2 + 5, p[1] + 10)) continue; g.fillStyle = css.ink; g.beginPath(); g.moveTo(p[0] - w / 2 - 5, p[1] - 9); g.lineTo(p[0] + w / 2 + 4, p[1] - 10); g.lineTo(p[0] + w / 2 + 5, p[1] + 9); g.lineTo(p[0] - w / 2 - 4, p[1] + 10); g.fill(); g.fillStyle = css.paper; g.font = f; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(o.c, p[0], p[1] + 0.5); take(p[0] - w / 2 - 5, p[1] - 10, p[0] + w / 2 + 5, p[1] + 10); hits.push([p[0] - 20, p[1] - 13, p[0] + 20, p[1] + 13, 'code', k]); }

    // names that run along something: gullies, ridges, paths
    const along = (n, a, b, x, y, z, f, alpha, far) => { const p = v.project(x, y, z + 1); if (p && p[2] * v.px * v.dpr > far) return; const q = v.project(x + a, y + b, z + 1); if (!p || !q || p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H) return; let r = Math.atan2(q[1] - p[1], q[0] - p[0]); if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 2) return; if (r > Math.PI / 2) r -= Math.PI; if (r < -Math.PI / 2) r += Math.PI; if (Math.abs(r) > 1.35 && !flat) r = 0; const w = this.size(f, n) / 2 + 3, dx = Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * 9, dy = Math.abs(Math.sin(r)) * w + Math.abs(Math.cos(r)) * 9; if (!free(p[0] - dx, p[1] - dy, p[0] + dx, p[1] + dy) || !clear('l' + n + (x | 0), x, y, z + 4)) return; take(p[0] - dx, p[1] - dy, p[0] + dx, p[1] + dy); g.save(); g.translate(p[0], p[1]); g.rotate(r); text(n, 0, 0, f, { alpha }); g.restore(); };
    if (!eyes && mpp < 2.6) {
      if (S.names) for (const o of D.labels) { if (mpp > (o.k === 'ridge' || o.k === 'area' ? 2.6 : 1.7)) continue; const z = T.height(o.x, o.y); if (z !== null) along(o.n, Math.cos((o.r * Math.PI) / 180) * 10, Math.sin((o.r * Math.PI) / 180) * 10, o.x, o.y, z, `italic ${o.k === 'area' || o.k === 'ridge' ? 19 : 17}px ${SERIF}`, 0.85, o.k === 'area' || o.k === 'ridge' ? 2.6 : 1.7); }
      if (S.trails !== false && mpp < 1.5 && !S.sides) for (const o of this.paths) along(o.n, o.b[0] - o.a[0], o.b[1] - o.a[1], ...o.p, `400 14px ${SANS}`, 0.8, 1.5);
    }
    if (undecided) v.need();
  }
  at(x, y) { for (let i = this.hits.length - 1; i >= 0; i--) { const h = this.hits[i]; if (x >= h[0] && x <= h[2] && y >= h[1] && y <= h[3]) return { kind: h[4], k: h[5] }; } return null; }
}

/** Small signs, drawn rather than typed so they look the same everywhere. */
export function glyph(g, k, x, y, css, r = 7) {
  g.save(); g.translate(x, y); g.lineJoin = g.lineCap = 'round'; const P = (...a) => { g.beginPath(); a.forEach(([u, v], i) => (i ? g.lineTo(u * r, v * r) : g.moveTo(u * r, v * r))); }, both = (fill) => { g.strokeStyle = css.halo; g.lineWidth = 5; g.stroke(); if (fill) { g.fillStyle = css.ink; g.fill(); } g.strokeStyle = css.ink; g.lineWidth = 1.6; g.stroke(); };
  if (k === 'refuge') { P([-0.9, 0.8], [-0.9, -0.1], [0, -0.95], [0.9, -0.1], [0.9, 0.8], [-0.9, 0.8]); both(true); } else if (k === 'spring') { g.beginPath(); g.moveTo(0, -r); g.bezierCurveTo(r * 0.9, r * 0.1, r * 0.6, r * 0.9, 0, r * 0.9); g.bezierCurveTo(-r * 0.6, r * 0.9, -r * 0.9, r * 0.1, 0, -r); both(false); }
  else if (k === 'cave') { g.beginPath(); g.moveTo(-r, r * 0.7); g.arc(0, r * 0.2, r * 0.85, Math.PI, 0); g.lineTo(r, r * 0.7); g.closePath(); both(true); } else if (k === 'hermitage') { P([0, -1], [0, 1]); both(); P([-0.6, -0.35], [0.6, -0.35]); both(); P([0, -1], [0, 1]); g.stroke(); }
  else if (k === 'pass') { g.beginPath(); g.arc(-r * 1.15, 0, r * 0.85, -0.9, 0.9); both(); g.beginPath(); g.arc(r * 1.15, 0, r * 0.85, Math.PI - 0.9, Math.PI + 0.9); both(); } else if (k === 'view') { P([0, -0.9], [0.9, 0.7], [-0.9, 0.7], [0, -0.9]); both(false); }
  else if (k === 'parking' || k === 'station' || k === 'start') { P([-0.95, -0.9], [0.9, -0.95], [0.95, 0.9], [-0.9, 0.95], [-0.95, -0.9]); both(true); g.fillStyle = css.paper; g.font = `700 ${r * 1.7}px Arimo, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(k === 'parking' ? 'P' : k === 'station' ? 'T' : 'S', 0, 0.8); }
  else { g.beginPath(); g.arc(0, 0, r * 0.45, 0, 7); both(false); } g.restore();
}
export { plain };
