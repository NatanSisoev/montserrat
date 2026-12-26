// Reads the terrain files written by pipeline/tiles.py. Runs in a worker, or on the page if workers are blocked.
import { bytes, useMap } from './files.js';
const T = 256, B = 2, M = T + 1 + 2 * B, N1 = (M + 1) >> 1, N0 = M >> 1;      // M points a side; N1 even and N0 odd ones
const files = new Map(), ints = new Map(); let first = new Map(), start = null;

/**
 * Take the files of this map (files.js). `first` is {name, size, list}: one small file with copies of the squares of the opening view, so that the first picture
 * needs one request and not twenty. Written by tools/stamp.mjs. Without it, or if it does not come, the squares are read from their own files.
 */
export function setMap(I) { useMap(I); start = I.first || null; first = new Map((start ? start.list : []).map((q, k) => [q.join('/'), k])); }
let tell = null; export const onpart = (f) => { tell = f; };

async function unzip(root, name) {
  const b = new Uint8Array(await bytes(root, 'tiles/' + name, start && name === start.name ? (n) => tell?.(Math.min(1, n / start.size)) : null));
  if (b[0] !== 0x1f || b[1] !== 0x8b) return b;                                 // the server already unpacked it
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** Which file holds a tile, and where in it. */
export function placeOf(l, i, j) {
  if (l === 5) return ['top.bin', j * 2 + i]; if (l === 4) return ['top.bin', 4 + j * 4 + i];
  if (l === 3) return [`m_${i >> 1}_${j >> 1}.bin`, (j & 1) * 2 + (i & 1)]; if (l === 2) return [`m_${i >> 2}_${j >> 2}.bin`, 4 + (j & 3) * 4 + (i & 3)];
  if (l === 1) return [`n_${i >> 1}_${j >> 1}.bin`, (j & 1) * 2 + (i & 1)]; return [`f_${i >> 2}_${j >> 2}.bin`, (j & 3) * 4 + (i & 3)];
}

/** One file, cut into its tiles. */
function file(base, name) {
  if (!files.has(name)) files.set(name, unzip(base, name).then((b) => {
    const V = new DataView(b.buffer, b.byteOffset), out = []; let p = 0;
    while (p < b.length) { const n = (name === 'top.bin' || name === start?.name) && out.length < 4 ? M * M : M * M - N1 * N1, c = V.getUint32(p + n, true); out.push({ codes: b.subarray(p, p + n), list: p + n + 4, V }); p += n + 4 + 2 * c; }
    return out;
  }).catch((e) => { files.delete(name); throw e; }));
  return files.get(name);
}

/** The stored part of a square, from the file of the opening view if it is there. */
async function part(base, l, i, j) {
  const k = first.get(`${l}/${i}/${j}`); if (k !== undefined) try { return (await file(base, start.name))[k]; } catch { first.clear(); }
  const [name, at] = placeOf(l, i, j); return (await file(base, name))[at];
}
/** Heights of a tile in whole steps, border included. */
async function steps(base, l, i, j) {
  const key = `${l}/${i}/${j}`; if (ints.has(key)) return ints.get(key);
  const [{ codes, list, V }, P] = await Promise.all([part(base, l, i, j), l < 5 ? steps(base, l + 1, i >> 1, j >> 1) : null]);
  let k = 0, e = list; const next = () => { const c = codes[k++]; if (c === 255) { const v = V.getInt16(e, true); e += 2; return v; } return c & 1 ? -((c + 1) >> 1) : c >> 1; };
  const A = new Int32Array(M * M);
  if (!P) { A[0] = next(); for (let r = 1; r < M; r++) A[r * M] = A[(r - 1) * M] + next(); for (let r = 0; r < M; r++) for (let c = 1; c < M; c++) A[r * M + c] = A[r * M + c - 1] + next(); }
  else {
    const r0 = B - 1 + (j & 1 ? 0 : T / 2), c0 = B - 1 + (i & 1 ? T / 2 : 0), p = (r, c) => P[(r + r0) * M + c + c0], q = (a, b, u, v) => (9 * (b + u) - a - v + 8) >> 4;
    for (let r = 0; r < N1; r++) for (let c = 0; c < N1; c++) A[2 * r * M + 2 * c] = p(r, c);
    for (let r = 0; r < N1; r++) for (let c = 0; c < N0; c++) A[2 * r * M + 2 * c + 1] = q(p(r, c - 1), p(r, c), p(r, c + 1), p(r, c + 2)) + next();
    for (let r = 0; r < N0; r++) for (let c = 0; c < N1; c++) A[(2 * r + 1) * M + 2 * c] = q(p(r - 1, c), p(r, c), p(r + 1, c), p(r + 2, c)) + next();
    for (let r = 1; r < M; r += 2) for (let c = 1; c < M; c += 2) A[r * M + c] = ((A[(r - 1) * M + c] + A[(r + 1) * M + c] + A[r * M + c - 1] + A[r * M + c + 1] + 2) >> 2) + next();
  }
  if (l > 0) { ints.set(key, A); if (ints.size > 260) ints.delete(ints.keys().next().value); }
  return A;
}

/** Heights (257 x 257 metres), slopes packed as normals, and the lowest and highest point. */
export async function tile(base, l, i, j) {
  const A = await steps(base, l, i, j), cell = 0.5 * 2 ** l; let Z = Float32Array.from(A, (v) => v / 10), W = new Float32Array(Z);
  // The file has 10 cm steps. Within half a step of the stored value take the smoothest ground, so flat slopes do not show terraces.
  for (let n = 0; n < 2; n++) {
    for (let r = 1; r < M - 1; r++) for (let c = 1; c < M - 1; c++) { const k = r * M + c, a = (4 * Z[k] + Z[k - 1] + Z[k + 1] + Z[k - M] + Z[k + M]) / 8, o = A[k] / 10; W[k] = a < o - 0.055 ? o - 0.055 : a > o + 0.055 ? o + 0.055 : a; }
    [Z, W] = [W, Z];
  }
  const S = T + 1, H = new Float32Array(S * S), G = new Uint8Array(S * S * 2); let lo = 1e9, hi = -1e9;
  for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) {
    const k = (r + B) * M + c + B, o = r * S + c, h = Z[k]; H[o] = h; if (h < lo) lo = h; if (h > hi) hi = h;
    const p = Z[k - M - 1], q = Z[k - M + 1], s = Z[k + M - 1], t = Z[k + M + 1], x = (2 * (Z[k - 1] - Z[k + 1]) + p - q + s - t) / (8 * cell), y = (2 * (Z[k + M] - Z[k - M]) + s - p + t - q) / (8 * cell), n = 1 / Math.sqrt(1 + x * x + y * y); G[2 * o] = 127.5 + 127.5 * x * n; G[2 * o + 1] = 127.5 + 127.5 * y * n;
  }
  return { H, G, lo, hi };
}

/** What lies on the ground, four bytes per cell: tree height (8 per metre, up to 31 m), rock share, open sky, spare. */
export async function skin(base, name) {
  const b = await unzip(base, name), n = b.length >> 1, o = new Uint8Array(n * 4); for (let k = 0; k < n; k++) { o[4 * k] = (b[k] & 63) * 4; o[4 * k + 1] = (b[k] >> 6) * 85; o[4 * k + 2] = b[n + k]; o[4 * k + 3] = 255; } return o;
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) { onpart((v) => self.postMessage([-1, v])); self.onmessage = async ({ data: [id, kind, base, ...a] }) => {
  if (kind === 'map') return setMap(base);
  try { if (kind === 'tile') { const r = await tile(base, ...a); self.postMessage([id, r], [r.H.buffer, r.G.buffer]); } else { const o = await skin(base, ...a); self.postMessage([id, o], [o.buffer]); } }
  catch (e) { self.postMessage([id, null, String(e)]); }
}; }
