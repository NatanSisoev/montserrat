// The map itself: camera, input, and drawing the ground, trails and buildings.
import { program, texture, groundVS, groundFS, inkVS, inkFS, lineVS, lineFS, blockVS, blockFS } from './gl.js';
import { toOutline } from './passages.js';
import { bytes } from './files.js';

const RAD = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const rgb = (...H) => H.flatMap((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255));
/** Colours of the ground. Each cover has three: in shade, half lit, in the sun. */
export const GROUND = {
  day: { rock: rgb('#74697D', '#CFB7A3', '#FDEFDD'), wood: rgb('#2E483D', '#66835A', '#AABD80'), grass: rgb('#777B4B', '#BFBC76', '#EAE2A9'), wall: rgb('#A89A90', '#F4EBDF'), roof: rgb('#9C5840', '#DA946E'), haze: rgb('#DAE6EC'), sky: rgb('#A9C7DB'), halo: rgb('#FDFBF8'), water: rgb('#4583AE') },
  night: { rock: rgb('#25232B', '#665E5A', '#AEA193'), wood: rgb('#101A16', '#22352A', '#3C5640'), grass: rgb('#26281D', '#454731', '#6B694B'), wall: rgb('#3A3532', '#8F857B'), roof: rgb('#3C2820', '#7A4D3A'), haze: rgb('#1D2025'), sky: rgb('#101318'), halo: rgb('#14161A'), water: rgb('#5B8FB5') },
};
export const LINE = { easy: 0, path: 1, hands: 2, gear: 3, faint: 4, road: 5, stream: 6, rail: 7, track: 8, pick: 9, way: 10, zone: 11 };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class View {
  constructor(canvas, terrain, base) {
    this.canvas = canvas; this.terrain = terrain; this.base = base; this.size = terrain.size; this.phone = matchMedia('(pointer: coarse)').matches;
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('webgl2');
    this.cam = { mode: 'orbit', x: 2200, y: 4700, z: 900, dist: 2600, yaw: 20, tilt: 58, fov: 38, pitch: 0 }; this.inset = [0, 0];
    this.look = { photo: false, night: false }; this.colours = {}; this.detail = this.phone ? 2.3 : 3.4; this.dprMax = 2; this.smooth = true; this.sharp = 2; this.still = false; this.buffers = {}; this.show = { trails: true, streams: true, contours: true, zones: false, dim: 0, ghost: 0.62 };
    this.skins = new Map(); this.loads = 0; this.line = []; this.ready = false; this.after = []; this.pointers = new Map(); this.setup();
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; }); canvas.addEventListener('webglcontextrestored', () => { this.lost = false; for (const [k, t] of [...this.terrain.tiles]) if (t.state === 'ready') this.terrain.tiles.delete(k); this.skins.clear(); this.blocks = null; this.setup(); for (const [k, f] of Object.entries(this.sources || {})) this.setLines(k, f); if (this.houses) this.setBuildings(this.houses); this.setMarks(this.marks || {}); this.need(); });
    new ResizeObserver(() => { this.resize(); this.need(); }).observe(canvas); this.resize(); this.listen();
  }

  setup() {
    const gl = this.gl; this.ground = program(gl, groundVS, groundFS); this.ink = program(gl, inkVS, inkFS); this.lines = program(gl, lineVS, lineFS); this.block = program(gl, blockVS, blockFS);
    this.mesh = [1, 2].map((s) => {                                                            // a quarter of a tile, with skirts
      const m = 128 / s + 1, V = [], I = [], side = (L) => { const b = V.length / 4; for (const k of L) V.push(V[4 * k], V[4 * k + 1], 1, 0); for (let i = 0; i + 1 < L.length; i++) I.push(L[i], b + i, L[i + 1], L[i + 1], b + i, b + i + 1); };
      for (let r = 0; r < m; r++) for (let c = 0; c < m; c++) V.push(c * s, r * s, 0, 0); for (let r = 0; r + 1 < m; r++) for (let c = 0; c + 1 < m; c++) { const a = r * m + c; I.push(a, a + m, a + 1, a + 1, a + m, a + m + 1); }
      const R = [...Array(m).keys()]; side(R); side(R.map((k) => (m - 1) * m + k)); side(R.map((k) => k * m)); side(R.map((k) => k * m + m - 1));
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(V), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 4, gl.UNSIGNED_BYTE, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW); gl.bindVertexArray(null); return { vao, n: I.length };
    });
    this.empty = gl.createVertexArray(); this.corner = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.blank = texture(gl, { w: 1, h: 1, inner: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: new Uint8Array(4) }); this.markTex = this.blank; this.markBox = [0, 0, 1e9, 1e9]; this.fbo = null; this.buffers = {};
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  }

  resize(dpr) {
    const c = this.canvas, r = c.getBoundingClientRect(); this.w = Math.max(1, r.width); this.h = Math.max(1, r.height); this.dpr = dpr || Math.min(this.dprMax, window.devicePixelRatio || 1);
    c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr); this.fbo = null;
  }
  target() {
    const gl = this.gl, w = this.canvas.width, h = this.canvas.height; if (this.old) { const o = this.old; gl.deleteTexture(o.c); gl.deleteTexture(o.d); gl.deleteFramebuffer(o.f); if (o.soft) { gl.deleteRenderbuffer(o.soft.c); gl.deleteRenderbuffer(o.soft.d); gl.deleteFramebuffer(o.soft.f); } }
    const c = texture(gl, { w, h, inner: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: null }), d = texture(gl, { w, h, inner: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT, data: null, filter: gl.NEAREST }), f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, c, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, d, 0);
    // drawn with four samples a pixel first, so that rock edges are smooth
    let soft = null; if (this.smooth) { const q = gl.createFramebuffer(), n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), part = (kind, at) => { const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, kind, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b); return b; }; gl.bindFramebuffer(gl.FRAMEBUFFER, q); soft = { f: q, c: part(gl.RGBA8, gl.COLOR_ATTACHMENT0), d: part(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT) }; if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteRenderbuffer(soft.c); gl.deleteRenderbuffer(soft.d); gl.deleteFramebuffer(q); soft = null; } }
    this.old = this.fbo = { c, d, f, soft };
  }

  // ---------- camera ----------
  /** Ground height smoothed over about 100 m, so the camera does not jump over every needle. */
  calmHeight(x, y) { let s = 0, n = 0; for (const [a, b] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60], [42, 42], [-42, 42], [42, -42], [-42, -42]]) { const h = this.terrain.height(clamp(x + a, 1, this.size[0] - 1), clamp(y + b, 1, this.size[1] - 1)); if (h !== null) { s += h; n++; } } return n ? s / n : 700; }
  pose() {
    const c = this.cam, eyes = c.mode === 'eyes', yaw = c.yaw * RAD, p = (eyes ? c.pitch : c.tilt - 90) * RAD, sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(p), cp = Math.cos(p);
    const f = [sy * cp, cy * cp, sp], r = [cy, -sy, 0], u = [-sy * sp, -cy * sp, cp], e = eyes ? [c.x, c.y, c.z] : [c.x - f[0] * c.dist, c.y - f[1] * c.dist, c.z - f[2] * c.dist];
    if (!eyes) { const g = this.terrain.height(e[0], e[1]); if (g !== null && e[2] < g + 3) e[2] = g + 3; }
    const F = 1 / Math.tan((c.fov * RAD) / 2), asp = this.w / this.h, near = eyes ? 0.4 : clamp(c.dist * 0.03, 1, 60), far = 16000, a = (far + near) / (far - near), b = (2 * far * near) / (far - near), [ox, oy] = this.inset, X = F / asp;
    this.M = new Float32Array([X * r[0] + ox * f[0], F * u[0] + oy * f[0], a * f[0], f[0], X * r[1] + ox * f[1], F * u[1] + oy * f[1], a * f[1], f[1], X * r[2] + ox * f[2], F * u[2] + oy * f[2], a * f[2], f[2], 0, 0, -b, 0]);
    Object.assign(this, { eye: e, f, r, u, F, asp, near, far, px: 2 / F / this.canvas.height, ox, oy }); const M = this.M, row = (i, s) => [M[3] + s * M[i], M[7] + s * M[4 + i], M[11] + s * M[8 + i], M[15] + s * M[12 + i]]; this.planes = [row(0, 1), row(0, -1), row(1, 1), row(1, -1), row(2, 1)];
  }
  /** Screen position in CSS pixels and distance of a map point; null behind the camera. */
  project(x, y, z) {
    const a = x - this.eye[0], b = y - this.eye[1], c = z - this.eye[2], M = this.M, w = M[3] * a + M[7] * b + M[11] * c; if (w < this.near) return null;
    return [((M[0] * a + M[4] * b + M[8] * c) / w * 0.5 + 0.5) * this.w, (0.5 - (M[1] * a + M[5] * b + M[9] * c) / w * 0.5) * this.h, w];
  }
  /** Direction of the ray through a screen point. */
  ray(sx, sy) { const a = (((sx / this.w) * 2 - 1 - this.ox) * this.asp) / this.F, b = (1 - (sy / this.h) * 2 - this.oy) / this.F, d = this.f.map((v, i) => v + this.r[i] * a + this.u[i] * b), l = Math.hypot(...d); return d.map((v) => v / l); }
  groundAt(sx, sy) { const d = this.ray(sx, sy), t = this.terrain.hit(this.eye, d); return t === null ? null : this.eye.map((v, i) => v + d[i] * t); }
  /** Is a point hidden behind rock, seen from the camera? A rock does not hide its own top: `own` is its outline. */
  hidden(x, y, z, own) { const e = this.eye, d = [x - e[0], y - e[1], z - e[2]], l = Math.hypot(...d), n = d.map((v) => v / l), t = this.terrain.hit(e, n, l - 1.5 - l * 0.004); if (t === null) return false; if (!own) return true; const q = toOutline(e[0] + n[0] * t, e[1] + n[1] * t, own); return !(q.inside || q.d < 2.5); }

  set(c) { Object.assign(this.cam, c); this.flight = null; this.need(); }
  /** Move the camera smoothly. Resolves when it has arrived. */
  fly(to, ms = 1100) {
    const from = { ...this.cam }, goal = { ...from, ...to }; if (from.mode !== goal.mode || calm() || document.hidden) { this.cam = goal; this.flight = null; this.need(); return Promise.resolve(); }
    goal.yaw = from.yaw + (((goal.yaw - from.yaw) % 360) + 540) % 360 - 180; const far = Math.hypot(goal.x - from.x, goal.y - from.y), hop = goal.mode === 'orbit' ? clamp(Math.log2(far / Math.max(from.dist, goal.dist)) + 0.4, 0, 2.4) : 0;
    return new Promise((done) => { this.flight = { from, goal, hop, p: 0, late: 0, rate: 1, rough: 0, ms: ms * (1 + hop * 0.35), done }; this.need(); });
  }
  step(now) {
    const F = this.flight; if (!F) return; const dt = clamp(now - (F.last ?? now), 0, 120); F.last = now;
    F.rate = mix(F.rate, F.rough > 0.1 && F.p > 0.25 && F.late < 1700 ? 0.25 : 1, 0.14); F.late += dt * (1 - F.rate); F.p += (dt * F.rate) / F.ms;          // slows down for a moment when the ground at the goal has not arrived yet
    const t = clamp(F.p, 0, 1), k = t * t * (3 - 2 * t), a = F.from, b = F.goal, c = this.cam;
    for (const q of ['x', 'y', 'z', 'yaw', 'tilt', 'pitch', 'fov']) c[q] = mix(a[q], b[q], k); c.dist = Math.exp(mix(Math.log(a.dist), Math.log(b.dist), k) + F.hop * Math.sin(Math.PI * k) * 0.5);
    if (t < 1 && !((F.n = (F.n ?? -1) + 1) % 8)) this.ahead({ ...b, yaw: ((b.yaw % 360) + 360) % 360 });
    if (t >= 1) { this.flight = null; c.yaw = ((c.yaw % 360) + 360) % 360; F.done(); } this.need();
  }
  zoom(k, sx = this.w / 2, sy = this.h / 2) {
    const c = this.cam; if (c.mode === 'eyes') { c.fov = clamp(c.fov * k, 12, 85); return this.need(); }
    this.pose(); const g = this.groundAt(sx, sy), d = clamp(c.dist * k, 25, 11000), q = d / c.dist; if (g && Math.hypot(g[0] - c.x, g[1] - c.y) < c.dist * 4) { c.x = g[0] + (c.x - g[0]) * q; c.y = g[1] + (c.y - g[1]) * q; c.z = g[2] + (c.z - g[2]) * q; } c.dist = d; this.settle(); this.need();
  }
  /** Keep the camera over the map and its aim near the ground. */
  settle() { const c = this.cam; if (c.mode === 'eyes') return; c.x = clamp(c.x, 0, this.size[0]); c.y = clamp(c.y, 0, this.size[1]); const h = this.calmHeight(c.x, c.y); c.z = mix(c.z, clamp(c.z, h - 20, h + 90), 0.25); }

  listen() {
    const c = this.canvas, P = this.pointers, at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let start = null, two = null;
    const begin = (x, y) => { this.pose(); start = { x, y, cam: { ...this.cam }, g: this.cam.mode === 'orbit' ? this.groundAt(x, y) : null, t: performance.now(), far: 0 }; };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => { c.classList.add('tap'); c.focus({ preventScroll: true }); try { c.setPointerCapture(e.pointerId); } catch {} const p = at(e); P.set(e.pointerId, p); this.flight = null; this.touched = performance.now(); if (P.size === 1) { begin(...p); start.turn = e.button === 2 || e.ctrlKey || e.shiftKey || e.metaKey; } else if (P.size === 2) { two = null; if (start) start.far = 99; } });
    c.addEventListener('pointermove', (e) => {
      const p = at(e); if (!P.has(e.pointerId)) { if (this.onhover && e.pointerType === 'mouse') this.onhover(...p); return; }
      const old = P.get(e.pointerId); P.set(e.pointerId, p); const cam = this.cam;
      if (P.size === 1 && start) {
        start.far = Math.max(start.far, Math.hypot(p[0] - start.x, p[1] - start.y)); if (start.far < 5) return; const dx = p[0] - old[0], dy = p[1] - old[1];
        if (cam.mode === 'eyes') { const s = cam.fov / this.h; cam.yaw -= dx * s; cam.pitch = clamp(cam.pitch + dy * s, -80, 80); }
        else if (start.turn) { cam.yaw += dx * 0.28; cam.tilt = clamp(cam.tilt - dy * 0.24, 0, 87); }
        else if (start.g) { this.pose(); const a = this.ray(...old), b = this.ray(...p), h = start.g[2] - this.eye[2], s = (d) => (d[2] < -0.02 ? Math.min(h / d[2], cam.dist * 6) : cam.dist * 6), u = s(a), v = s(b); cam.x += clamp(a[0] * u - b[0] * v, -cam.dist, cam.dist); cam.y += clamp(a[1] * u - b[1] * v, -cam.dist, cam.dist); this.settle(); }
        else { const s = (cam.dist * 2) / this.F / this.h; cam.x -= (dx * this.r[0] - dy * this.f[0]) * s; cam.y -= (dx * this.r[1] - dy * this.f[1]) * s; this.settle(); }
        this.need();
      } else if (P.size === 2) {
        const [a, b] = [...P.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1]), w = Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (two) {
          const dw = Math.atan2(Math.sin(w - two.w), Math.cos(w - two.w)) / RAD, q = d / two.d; two.s += Math.abs(Math.log(q)) * 200 + Math.abs(dw) * 3; two.v += Math.abs(m[1] - two.m[1]);
          if (cam.mode === 'eyes') { cam.fov = clamp(cam.fov / q, 12, 85); cam.yaw -= ((m[0] - two.m[0]) * cam.fov) / this.h; }
          else if (!two.kind && two.v > 14 && two.s < two.v * 0.8) two.kind = 'tilt'; else if (!two.kind && two.s > 16) two.kind = 'zoom';
          if (two.kind === 'tilt') cam.tilt = clamp(cam.tilt - (m[1] - two.m[1]) * 0.3, 0, 87); else if (two.kind === 'zoom') { this.zoom(1 / q, ...m); cam.yaw -= dw; }
          Object.assign(two, { m, d, w }); this.need();
        } else two = { m, d, w, s: 0, v: 0, kind: null };
      }
    });
    const up = (e) => { if (!P.delete(e.pointerId)) return; if (P.size === 1) begin(...[...P.values()][0]), (start.far = 99); if (!P.size) { if (start && start.far < 6 && performance.now() - start.t < 600 && e.type === 'pointerup') this.onclick?.(start.x, start.y, e); start = null; this.onrest?.(); } two = null; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => this.onhover?.(null));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.flight = null; this.touched = performance.now(); this.zoom(Math.exp(clamp(e.deltaY * (e.deltaMode ? 20 : 1), -240, 240) * 0.0016), ...at(e)); clearTimeout(this.rest); this.rest = setTimeout(() => this.onrest?.(), 300); }, { passive: false });
    c.addEventListener('keydown', (e) => {
      c.classList.remove('tap');
      const m = this.cam, s = m.mode === 'eyes' ? 2 : m.dist * 0.08, k = e.key; let used = true; this.flight = null; this.touched = performance.now();
      const go = (a, b) => { const y = m.yaw * RAD; m.x = clamp(m.x + (Math.sin(y) * a + Math.cos(y) * b) * s, 0, this.size[0]); m.y = clamp(m.y + (Math.cos(y) * a - Math.sin(y) * b) * s, 0, this.size[1]); if (m.mode === 'eyes') m.z = this.terrain.height(m.x, m.y) + 1.7; else this.settle(); };
      if (e.shiftKey && k === 'ArrowLeft') m.yaw -= 6; else if (e.shiftKey && k === 'ArrowRight') m.yaw += 6; else if (e.shiftKey && k === 'ArrowUp') m.mode === 'eyes' ? (m.pitch = Math.min(80, m.pitch + 4)) : (m.tilt = clamp(m.tilt + 5, 0, 87)); else if (e.shiftKey && k === 'ArrowDown') m.mode === 'eyes' ? (m.pitch = Math.max(-80, m.pitch - 4)) : (m.tilt = clamp(m.tilt - 5, 0, 87));
      else if (k === 'ArrowUp') go(1, 0); else if (k === 'ArrowDown') go(-1, 0); else if (k === 'ArrowLeft') go(0, -1); else if (k === 'ArrowRight') go(0, 1); else if (k === '+' || k === '=') this.zoom(0.8); else if (k === '-') this.zoom(1.25); else if (k === 'n') this.fly({ yaw: 0 }, 500); else used = false;
      if (used) { e.preventDefault(); this.need(); }
    });
  }

  // ---------- what is drawn ----------
  /** Replace one set of lines. `make` returns a flat array of 10 numbers per piece: two ends, distance along at both, style, spare. */
  setLines(key, make) {
    this.sources = { ...this.sources, [key]: make }; const gl = this.gl, A = Float32Array.from(make()); let b = this.buffers[key];
    if (!b) { b = this.buffers[key] = { vao: gl.createVertexArray(), buf: gl.createBuffer() }; gl.bindVertexArray(b.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.corner); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); [[1, 3, 0], [2, 3, 12], [3, 4, 24]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, o); gl.vertexAttribDivisor(i, 1); }); gl.bindVertexArray(null); }
    gl.bindBuffer(gl.ARRAY_BUFFER, b.buf); gl.bufferData(gl.ARRAY_BUFFER, A, gl.STATIC_DRAW); b.n = A.length / 10; this.need();
  }
  setBuildings(list) { this.houses = list;
    const V = []; for (const b of list) {
      const lo = b[0] / 10, hi = b[1] / 10, P = []; let x = 0, y = 0; for (let k = 2; k < b.length; k += 2) { x += b[k]; y += b[k + 1]; P.push([x / 10, y / 10]); }
      P.forEach((p, i) => { const q = P[(i + 1) % P.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, n = [(q[1] - p[1]) / l, (p[0] - q[0]) / l, 0]; for (const [a, z] of [[p, lo - 3], [q, lo - 3], [p, hi], [p, hi], [q, lo - 3], [q, hi]]) V.push(...a, z, ...n); });
      for (const p of ears(P)) V.push(...p, hi, 0, 0, 1);
    }
    const gl = this.gl, vao = gl.createVertexArray(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12); gl.bindVertexArray(null); this.blocks = { vao, n: V.length / 6 }; this.need();
  }
  /** Tint rocks: {pick, left, right} are lists of outlines. */
  setMarks(m) {
    this.marks = m; const all = [...(m.pick || []), ...(m.left || []), ...(m.right || [])]; if (!all.length) { this.markTex = this.blank; this.markBox = [0, 0, 1e9, 1e9]; return this.need(); }
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of all) for (let k = 0; k < p.length; k += 2) { a = Math.min(a, p[k]); c = Math.max(c, p[k]); b = Math.min(b, p[k + 1]); d = Math.max(d, p[k + 1]); } a -= 3; b -= 3; c += 3; d += 3;
    const s = Math.min(4, 2048 / Math.max(c - a, d - b)), cv = document.createElement('canvas'); cv.width = Math.ceil((c - a) * s); cv.height = Math.ceil((d - b) * s); const g = cv.getContext('2d'), sx = cv.width / (c - a), sy = cv.height / (d - b); g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
    for (const [k, col] of [['right', '#00f'], ['left', '#0f0'], ['pick', '#f00']]) for (const p of m[k] || []) { g.fillStyle = col; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo((p[i] - a) * sx, (d - p[i + 1]) * sy); g.fill(); }
    const gl = this.gl; if (this.markTex !== this.blank) gl.deleteTexture(this.markTex); this.markTex = texture(gl, { src: cv, inner: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }); this.markBox = [a, b, 1 / (c - a), 1 / (d - b)]; this.need();
  }

  /** Ground cover and photo squares, loaded when first wanted. */
  skin(name, kind, rank) {
    const o = this.skins.get(name), gl = this.gl; if (o) { o.used = this.terrain.frame; return o.tex || null; } if (this.loads > 5 || (this.busyFrames && rank > 1)) return null;
    const n = { used: this.terrain.frame }; this.skins.set(name, n); this.loads++;
    const work = kind === 'photo' ? bytes(this.base, 'tiles/' + name).then((b) => createImageBitmap(new Blob([b], { type: 'image/webp' }))).then((src) => { const t = texture(gl, { src, inner: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, mips: true }); if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 6); src.close(); return t; })
      : this.terrain.job('skin', name).then((data) => { const whole = name === 'skin.bin', w = whole ? 1024 : 516, h = whole ? 896 : 516; return texture(gl, { w, h, inner: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data }); });
    work.then((t) => { n.tex = t; this.soon(); }, () => setTimeout(() => { this.skins.delete(name); this.need(); }, 8000)).finally(() => { this.loads--; const max = kind === 'photo' ? (this.phone ? 14 : 44) : this.phone ? 14 : 30, L = [...this.skins].filter(([k, v]) => v.tex && k[0] === name[0] && !/^(skin|photo)/.test(k)); if (L.length > max) { L.sort((a, b) => a[1].used - b[1].used); for (const [k, v] of L.slice(0, L.length - max)) { gl.deleteTexture(v.tex); this.skins.delete(k); } } });
    return null;
  }

  tex(t) {                                                                                     // height and slope textures of a tile
    if (t.gl) return true; if (this.uploads <= 0) return false; this.uploads--; const gl = this.gl, S = 257;
    t.gl = [texture(gl, { w: S, h: S, inner: gl.R32F, format: gl.RED, type: gl.FLOAT, data: t.H, filter: gl.NEAREST }), texture(gl, { w: S, h: S, inner: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE, data: t.G })]; t.G = null; return true;
  }
  seen(x0, y0, x1, y1, lo, hi) { const e = this.eye; for (const [a, b, c, d] of this.planes) if (a * ((a > 0 ? x1 : x0) - e[0]) + b * ((b > 0 ? y1 : y0) - e[1]) + c * ((c > 0 ? hi : lo) - e[2]) + d < 0) return false; return true; }
  /** Choose tiles: finer where the camera is close. */
  choose() {
    const T = this.terrain, out = [], e = this.eye, flying = this.flight && !this.going, K = (this.still ? Math.max(this.detail, this.phone ? 3.4 : 6.5) : this.detail) * clamp(Math.sqrt(this.canvas.height / 900), 0.8, 1.35) * Math.tan(19 * RAD) / Math.tan((this.cam.fov * RAD) / 2);
    let all = 0, rough = 0;
    // The view needs squares below one that is not here yet: ask for all of them now, or they would come one level after another. How high they lie is read from the coarse ground.
    const dive = (l, i, j) => {
      const s = 128 << l, h = s / 2; for (let q = 0; l && q < 4; q++) {
        const a = q & 1, b = q >> 1, x = i * s + a * h, y = j * s + b * h; if (x >= this.size[0] || y >= this.size[1] || !T.exists(l - 1, 2 * i + a, 2 * j + b)) continue; let lo = 1e9, hi = -1e9; for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) { const z = T.height(Math.min(this.size[0], x + u * h), Math.min(this.size[1], y + v * h)); if (z !== null) { lo = Math.min(lo, z); hi = Math.max(hi, z); } }
        if (hi < lo || !this.seen(x, y, x + h, y + h, lo - 25, hi + 25)) continue; const d = Math.hypot(Math.max(x - e[0], 0, e[0] - x - h), Math.max(y - e[1], 0, e[1] - y - h), Math.max(lo - 10 - e[2], 0, e[2] - hi - 10));
        if (d < K * h) { T.want(l - 1, 2 * i + a, 2 * j + b, d / h + l * 0.1); dive(l - 1, 2 * i + a, 2 * j + b); }
      }
    };
    const visit = (l, i, j) => {
      const t = T.get(l, i, j), s = 128 << l, h = s / 2;
      for (let q = 0; q < 4; q++) {
        const a = q & 1, b = q >> 1, x = i * s + a * h, y = j * s + b * h; if (x >= this.size[0] || y >= this.size[1] || !this.seen(x, y, x + h, y + h, t.lo - 10, t.hi + 3)) continue;
        const dx = Math.max(x - e[0], 0, e[0] - x - h), dy = Math.max(y - e[1], 0, e[1] - y - h), dz = Math.max(t.lo - e[2], 0, e[2] - t.hi), d = Math.hypot(dx, dy, dz);
        if (l && d < K * h && T.exists(l - 1, 2 * i + a, 2 * j + b)) { const c = T.get(l - 1, 2 * i + a, 2 * j + b); if (c && this.tex(c)) { visit(l - 1, 2 * i + a, 2 * j + b); continue; } if (c) this.pending = true; else if (!flying || l > 2) { T.want(l - 1, 2 * i + a, 2 * j + b, d / h + l * 0.1); dive(l - 1, 2 * i + a, 2 * j + b); }          // one that is still loading calls for a redraw when it comes
          let w = l, m = h; const X = x + h / 2, Y = y + h / 2; while (w && d < K * m && T.exists(w - 1, Math.floor(X / (64 << w)), Math.floor(Y / (64 << w)))) { w--; m /= 2; } if (l - w > 1) rough += Math.min(1, (h / d) ** 2); }
        all += Math.min(1, (h / Math.max(d, 1)) ** 2);
        out.push({ t, l, x: i * s, y: j * s, a, b, cx: x + h / 2, cy: y + h / 2, d, fine: (this.still && !this.phone) || (l === 0 && d < 110) });
      }
    };
    const roots = [[0, 0], [1, 0], [0, 1], [1, 1]].filter(([i, j]) => { const t = T.get(5, i, j); if (t && this.tex(t)) return true; if (t) this.pending = true; else T.want(5, i, j, -1); return false; }); for (const [i, j] of roots) visit(5, i, j); this.rough = roots.length ? rough / (all || 1) : 1; return out.sort((a, b) => a.d - b.d);          // rough: the part of the picture that is still two or more steps too coarse
  }
  /** Load the ground for where the camera is flying to. */
  ahead(goal) { const { cam, still, pending, rough } = this; this.cam = goal; this.still = this.going = true; this.pose(); this.choose(); if (this.flight) this.flight.rough = this.rough; Object.assign(this, { cam, still, pending, rough, going: false }); this.pose(); }

  need() { this.stale = true; this.nod(); }
  /** More of the ground has arrived. A picture at rest is drawn again at most four times a second, so the map stays quick to grab. */
  soon() { if (!this.still) return this.need(); this.due ||= setTimeout(() => { this.due = 0; this.need(); }, Math.max(40, 250 - (performance.now() - this.last))); }
  /** Draw the names again; the map under them only if something asked for it (need). */
  nod() { if (!this.queued && !this.lost) { this.queued = true; requestAnimationFrame((t) => { this.queued = false; if (this.stale) { this.stale = false; this.frame(t); } else this.ondraw?.(); }); } }
  /** While the camera moves the ground is drawn coarser; once it rests, a finer picture replaces it. */
  rested() { const c = this.cam, k = [c.mode, c.x, c.y, c.z, c.dist, c.yaw, c.tilt, c.pitch, c.fov, this.w, this.h].join(); if (k === this.wasAt) return; this.wasAt = k; this.still = false; clearTimeout(this.calmer); this.calmer = setTimeout(() => { this.still = true; this.need(); }, 170); }
  frame(now) {
    if (this.lost) return; const dt = now - (this.last || 0); this.last = now; this.step(now); for (const f of this.after.splice(0)) f(now); this.rested(); if (!this.still) this.pace(dt); const own = Math.min(this.dprMax, window.devicePixelRatio || 1), dpr = this.still && this.smooth && this.sharp && own < 1.9 ? this.sharp : own; if (Math.abs(dpr - this.dpr) > 0.01) this.resize(dpr);          // at rest: two by two for every pixel of the screen
    this.terrain.frame++; this.uploads = this.hold !== 0 ? 40 : this.still ? 12 : 5; this.pending = false; if (!this.fbo) this.target(); this.pose(); this.paint(); this.ondraw?.(); if (this.pending) setTimeout(() => this.soon(), 60);
    if (this.hold !== 0 && !this.bare) { if (!this.hold) { this.hold = now; setTimeout(() => this.need(), 9100); } if ((this.still && this.rough < 0.02) || now - this.hold > 9000) { this.hold = 0; this.onshape?.(); } }          // the first picture waits until the rock has its shape
    this.terrain.trim(this.phone ? 130 : 260, (t) => { if (t.gl) { for (const x of t.gl) this.gl.deleteTexture(x); t.gl = null; } });
  }
  /** Trade detail for speed while the picture is moving. */
  pace(dt) { if (dt > 250 || dt < 1) { this.slow = 0; return; } this.slow = (this.slow || 0) * 0.9 + dt * 0.1; this.count = (this.count || 0) + 1; if (this.count < 16) return; if (this.slow > 42 && this.detail > 1.5) { this.detail *= 0.86; this.count = 0; } else if (this.slow > 50 && this.smooth) { this.smooth = false; this.fbo = null; this.count = 0; } else if (this.slow > 60 && this.dprMax > 1) { this.dprMax = Math.max(1, this.dprMax - 0.5); this.resize(); this.count = 0; } else if (this.slow < 19 && this.detail < (this.phone ? 2.6 : 3.8)) { this.detail *= 1.04; this.count = 0; } }

  paint() {
    const gl = this.gl, C = this.colours, e = this.eye, c = this.cam, eyes = c.mode === 'eyes', night = this.look.night ? 1 : 0, K = this.covers || GROUND[night ? 'night' : 'day'], wide = this.look.photo ? this.skin('photo.webp', 'photo', 0) : null, photo = wide ? 1 : 0, set = (P, o) => { for (const [k, v] of Object.entries(o)) { const l = P.u[k]; if (!l) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 2) gl.uniform2fv(l, v); else if (v.length === 3) gl.uniform3fv(l, v); else if (v.length === 4) gl.uniform4fv(l, v); else if (v.length === 16 && k === 'uM') gl.uniformMatrix4fv(l, false, v); else if (v.length === 9 || v.length === 6) gl.uniform3fv(l, v); else gl.uniform4fv(l, v); } };
    const az = (c.yaw - 50 - 62 * Math.sin((eyes ? 80 : c.tilt) * RAD)) * RAD, sun = [Math.sin(az) * 0.72, Math.cos(az) * 0.72, 0.69], fog = eyes ? [300, 5200] : [c.dist * 1.25 + 350, c.dist * 3.4 + 2600], res = [this.canvas.width, this.canvas.height], NF = [this.near, this.far];
    const patches = this.choose(); this.patches = patches.length; this.bare = !patches.length && !this.terrain.lost.size;      // no ground yet: hold back lines and names
    const soft = this.fbo.soft; gl.bindFramebuffer(gl.FRAMEBUFFER, soft ? soft.f : this.fbo.f); gl.viewport(0, 0, ...res); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clearColor(...K.haze, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const G = this.ground; gl.useProgram(G.p); set(G, { uM: this.M, uEye: e, uHaze: K.haze, uRock: K.rock, uWood: K.wood, uGrass: K.grass, uSun: sun, uLeft: C.left, uRight: C.right, uPick: C.pick, uSize: this.size, uFog: fog, uPx: this.px, uDpr: this.dpr, uPhotoOn: photo, uNight: night, uLines: this.show.contours ? 1 : 0, uCalm: this.show.dim ? 1 : 0, uMarkBox: [this.markBox[0] - e[0], this.markBox[1] - e[1], this.markBox[2], this.markBox[3]] });
    ['uH', 'uN', 'uSkin', 'uPhoto', 'uMark'].forEach((k, i) => gl.uniform1i(G.u[k], i)); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.markTex);
    const whole = this.skin('skin.bin', 'skin', 0), map = [-e[0], -e[1], 1 / this.size[0], 1 / this.size[1]]; let mesh = null;
    for (const p of patches) {
      const m = this.mesh[p.fine ? 0 : 1]; if (m !== mesh) { gl.bindVertexArray(m.vao); mesh = m; } gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, p.t.gl[0]); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, p.t.gl[1]);
      let s = null, b = map; if (p.l < 4) { const X = Math.floor(p.cx / 1024), Y = Math.floor(p.cy / 1024); s = this.skin(`t_${X}_${Y}.bin`, 'skin', 1); if (s) b = [X * 1024 - 4 - e[0], Y * 1024 - 4 - e[1], 1 / 1032, 1 / 1032]; } gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, s || whole || this.blank); gl.uniform4fv(G.u.uSkinBox, b);
      let f = null, fb = map; if (photo) { if (p.l < 3) { const X = Math.floor(p.cx / 512), Y = Math.floor(p.cy / 512); f = this.skin(`p_${X}_${Y}.webp`, 'photo', 2); if (f) fb = [X * 512 - e[0], Y * 512 - e[1], 1 / 512, 1 / 512]; } if (!f && p.l < 5) { const X = Math.floor(p.cx / 2048), Y = Math.floor(p.cy / 2048); f = this.skin(`q_${X}_${Y}.webp`, 'photo', 1); if (f) fb = [X * 2048 - e[0], Y * 2048 - e[1], 1 / 2048, 1 / 2048]; } } gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, f || wide || this.blank); gl.uniform4fv(G.u.uPhotoBox, fb);
      gl.uniform3f(G.u.uO, p.x - e[0], p.y - e[1], -e[2]); gl.uniform1f(G.u.uCell, 0.5 * (1 << p.l)); gl.uniform2i(G.u.uQuad, p.a * 128, p.b ? 0 : 128); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
    }
    if (this.loads === 0 && patches.some((p) => p.l < 4 && !this.skins.get(`t_${Math.floor(p.cx / 1024)}_${Math.floor(p.cy / 1024)}.bin`))) this.pending = true;
    if (this.blocks && !this.bare) { gl.useProgram(this.block.p); set(this.block, { uM: this.M, uEye: e, uHaze: K.haze, uWall: K.wall, uRoof: K.roof, uSun: sun, uFog: fog }); gl.bindVertexArray(this.blocks.vao); gl.drawArrays(gl.TRIANGLES, 0, this.blocks.n); }
    if (soft) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, soft.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbo.f); gl.blitFramebuffer(0, 0, ...res, 0, 0, ...res, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST); gl.useProgram(this.ink.p); set(this.ink, { uRes: res, uNF: NF, uFog: fog, uHaze: K.haze, uSky: K.sky, uW: this.dpr, uInkOn: photo ? 0.7 : 1, uPx: this.px }); gl.uniform1i(this.ink.u.uC, 0); gl.uniform1i(this.ink.u.uD, 1);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.fbo.c); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.fbo.d); gl.bindVertexArray(this.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.bare) return; gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); const L = this.lines, S = this.show, mpp = (eyes ? 60 : c.dist) * this.px * this.dpr, far = clamp(1.15 - Math.log2(Math.max(mpp, 0.25) / 0.6) * 0.16, 0.5, 1.15); gl.useProgram(L.p); gl.uniform1i(L.u.uD, 1); set(L, { uM: this.M, uEye: e, uRes: res, uNF: NF, uPx: this.px, uDpr: this.dpr, uGrey: C.soft, uWide: eyes ? 0.55 : 0, uBias: eyes ? 0.5 : 1, uLift: eyes ? 0.12 : 0.5 });
    const St = new Float32Array(48); for (const [k, i] of Object.entries(LINE)) St.set([...(k === 'stream' ? K.water : C[k] || C.soft), C.width[k] ?? 1], 4 * i); gl.uniform4fv(L.u.uStyle, St);
    const go = (key, o = {}) => { const b = this.buffers[key]; if (!b || !b.n) return; set(L, { uArrow: o.arrow || 0, uTip: K.halo, uHalo: o.halo ? [...(o.edge || K.halo), o.halo] : [0, 0, 0, 0], uMore: o.more || 0, uGrow: (o.grow || 1) * far, uDim: o.dim || 0, uGhost: o.ghost ?? 0, uBehind: o.behind || 1e5, uWide: o.wide ?? (eyes ? 0.5 : 0) }); gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n); };
    if (S.streams && mpp < 7) go('base', { ghost: 0 }); if (S.zones) { go('zones', { halo: 0.95, more: 3 }); go('zones', { ghost: 0.5 }); }
    if (S.trails) { go('trails', { halo: 0.88 * (1 - S.dim * 0.85), more: 1.7 }); go('trails', { dim: S.dim, ghost: eyes ? 0 : S.ghost * (S.dim ? 0.5 : 1), behind: 130 }); }
    go('track', { halo: 0.7, more: 1 }); go('track', { ghost: 0 }); if (eyes) { go('way', { halo: 0.8, more: 2, wide: 0.4 }); go('way', { ghost: 0.4, arrow: 1, behind: 55, wide: 0.4 }); } else { go('way', { halo: 0.9, more: 3.2, grow: 1.9 }); go('way', { halo: 1, more: 1.3, grow: 1.9, edge: C.ink }); go('way', { ghost: 0.85, grow: 1.9, arrow: 1 }); } go('pick', { ghost: 0.8 }); gl.disable(gl.BLEND); gl.bindVertexArray(null);
  }
}

/** Triangles of a simple outline, by cutting ears. */
function ears(P) {
  const V = P.map((_, i) => i), out = [], area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); let guard = 0;
  while (V.length > 3 && guard++ < 600) {
    let done = false; for (let i = 0; i < V.length; i++) { const a = P[V[(i + V.length - 1) % V.length]], b = P[V[i]], c = P[V[(i + 1) % V.length]]; if (area(a, b, c) <= 1e-6) { if (Math.abs(area(a, b, c)) <= 1e-6) { V.splice(i, 1); done = true; break; } continue; } if (V.some((k) => { const p = P[k]; return p !== a && p !== b && p !== c && area(a, b, p) >= 0 && area(b, c, p) >= 0 && area(c, a, p) >= 0; })) continue; out.push(a, b, c); V.splice(i, 1); done = true; break; }
    if (!done) break;
  }
  if (V.length === 3) out.push(...V.map((k) => P[k])); return out;
}
export { toOutline };
