// Reads the map files: one by one, or as parts of a few big packs where a host limits the number of files (tools/pack.mjs).
let map = {}, packs = null, mode = null; const whole = new Map(), links = new Map();

/**
 * Take the files of this map, given by tiles/index.json: {packs, stamp, dir}. `stamp` is the fingerprint of all map files and part of their address,
 * so an old copy is never taken for a new file. That matters: a square holds only what differs from the coarser one, and two maps mixed give spikes.
 */
export function useMap(I) { map = I; packs = I.packs || null; }
/** The address of a file. With `dir` the squares are in a folder named after the fingerprint: servers in between may ignore what follows a question mark. */
export const address = (name, I = map) => (I.packs || !I.stamp ? name : I.dir && name.startsWith('tiles/') ? name.replace('tiles/', `tiles/${I.stamp}/`) : `${name}?v=${I.stamp}`);

const get = async (url, range) => { const r = await fetch(url, range ? { headers: { Range: range } } : undefined); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };
/** Read an answer piece by piece and tell how many bytes are here. */
async function told(r, say) { const R = r.body.getReader(), P = []; let n = 0; for (;;) { const { done, value } = await R.read(); if (done) break; P.push(value); say((n += value.length)); } return new Blob(P).arrayBuffer(); }
/** The bytes of one file. `name` is relative to the app folder, for example tiles/top.bin. */
export async function bytes(root, name, say) {
  const at = packs && packs[name]; if (!at) { const r = await get(root + address(name)); return say && r.body ? told(r, say) : r.arrayBuffer(); }
  const [file, from, n] = at, url = root + file, cut = async () => { if (!whole.has(file)) whole.set(file, get(url).then((r) => r.blob()).catch((e) => { whole.delete(file); throw e; })); return (await whole.get(file)).slice(from, from + n).arrayBuffer(); };
  if (mode && (await mode) === 'whole') return cut();
  const part = async () => { const r = await get(url, `bytes=${from}-${from + n - 1}`); if (r.status !== 206) { r.body?.cancel(); return null; } const b = await r.arrayBuffer(); return b.byteLength === n ? b : null; };
  if (mode) return (await part()) || cut();
  const first = part(); mode = first.then((b) => (b ? 'part' : 'whole'), () => { mode = null; return 'part'; }); return (await first) || cut();      // the first answer shows whether the host sends parts of a file
}
/** An address that an image can load. */
export function link(name) {
  if (!packs || !packs[name]) return Promise.resolve(address(name));
  if (!links.has(name)) links.set(name, bytes('', name).then((b) => URL.createObjectURL(new Blob([b], { type: 'image/webp' })))); return links.get(name);
}
