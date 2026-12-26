// Keeps the app working without a signal. The app itself always comes from the copy on the device, so it opens at once where the signal is poor.
// A new version is fetched as a whole in the background and is used from the next time the page is opened. tools/site.mjs writes the fingerprints.
const VERSION = '91c7c29b7a', MAP = '63a3a0bd29', HASH = {"./":"28f4c06105eee01d","css/style.css":"6072b6abd9d75435","css/fonts.css":"51fa0b2ef9875964","fonts/arimo.woff2":"6a22ce0b2709c7e8","fonts/cardo.woff2":"ab263141cb65f2da","fonts/cardo-bold.woff2":"15e403f0e2dc2800","fonts/cardo-italic.woff2":"43503615882c4b16","icon.svg":"310565fb15d308cb","icon-180.png":"dee7c5a06dfbb8ae","icon-192.png":"9a9face1b816765a","icon-512.png":"13db32ea629e1cee","manifest.webmanifest":"230f3e7c3298d33e","js/data.js":"2e9e3332f438ff24","js/decode.js":"845114328e1833fd","js/dom.js":"781afeabd6bc7485","js/files.js":"aa3bc4d21819502b","js/follow.js":"2b362d4b33626f73","js/geo.js":"b15e751f4a7dc123","js/gl.js":"7d131344e7576de0","js/graph.js":"e1f5e522e4e750d0","js/guide.js":"b0c2d39a3080e46c","js/labels.js":"822a7d9104bc6527","js/main.js":"19ed00c5b7f22ac8","js/passages.js":"09a558d0900bea2d","js/strip.js":"b9da94feeaa93031","js/terrain.js":"31fa835aa71c34c8","js/track.js":"9ddc54cc8fa19848","js/ui.js":"d6851e7895d9b4b5","js/view.js":"15c5efd90a21b5bc","data/needles.json":"dabf100a83fbfedd","data/trails.json":"22389066a436bcba","data/routes.json":"e307904cc2caefc6","data/places.json":"52e19c30f6700908","data/photos.json":"505464c48a0ed9a4","data/base.json":"f37025715c984e64","tiles/index.json":"efa732dd6f7e9a22","tiles/63a3a0bd29/first_3211239e.bin":"3211239e71225954","tiles/63a3a0bd29/skin.bin":"68ae10a92db7362f","tiles/63a3a0bd29/top.bin":"4bd84fa3ecc041f4"}, APP = `montserrat-app-${VERSION}`, MAPS = 'montserrat-map-', TILES = MAPS + MAP;
const CORE = ['./', 'css/style.css', 'css/fonts.css', ...['arimo', 'cardo', 'cardo-bold', 'cardo-italic'].map((n) => `fonts/${n}.woff2`), 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest', ...['data', 'decode', 'dom', 'files', 'follow', 'geo', 'gl', 'graph', 'guide', 'labels', 'main', 'passages', 'strip', 'terrain', 'track', 'ui', 'view'].map((n) => `js/${n}.js`), ...['needles', 'trails', 'routes', 'places', 'photos', 'base'].map((n) => `data/${n}.json`), 'tiles/index.json'];
const FIRST = ['first_3211239e.bin', 'skin.bin', 'top.bin'].map((n) => `tiles/${MAP}/${n}`), HOME = new URL('./', location).pathname;

const print = async (r) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
/**
 * Fetch one file into a copy. The page has just loaded most of them, so what the browser still holds is used if its fingerprint is right. For some minutes after a new version is out, servers on the way may still hand out the old files: a file with the wrong
 * fingerprint stops the installation, the version in use stays, and the browser tries again at the next visit. What has already arrived is kept.
 */
async function put(store, n) {
  const right = async (r) => !HASH || (await print(r)) === HASH[n], old = await store.match(n); if (old && HASH && (await right(old))) return;
  if (HASH) try { const h = await fetch(n, { cache: 'force-cache' }); if (h.ok && (await right(h.clone()))) return await store.put(n, h); } catch {}
  let r; for (let k = 1; k < 5; k++) { r = await fetch(`${n}?v=${VERSION}`, { cache: 'reload' }); if (r.status < 500 && r.status !== 429) break; await new Promise((go) => setTimeout(go, 500 * k * k)); } if (!r.ok) throw new Error(`${n}: ${r.status}`); if (!(await right(r.clone()))) throw new Error(`${n} is not from this version`); await store.put(n, r);
}
addEventListener('install', (e) => e.waitUntil((async () => {
  const app = await caches.open(APP), map = await caches.open(TILES); const todo = [...CORE.map((n) => [app, n]), ...FIRST.map((n) => [map, n])]; await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length) await put(...todo.shift()); })); await skipWaiting();
})()));
/** Maps that somebody copied on purpose stay until the newer one is copied too (app.keep), and so does one that is being copied right now. */
const wanted = async (k) => { const m = await caches.open(k), busy = await m.match('copying'); return !!(await m.match('kept')) || (!!busy && Date.now() - Number(await busy.text()) < 36e5); };
addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('montserrat-') && k !== APP && k !== TILES && !(k.startsWith(MAPS) && (await wanted(k)))) await caches.delete(k);
  await clients.claim();
})()));

const page = async (q, path) => (await (await caches.open(APP)).match(q.mode === 'navigate' && (path === '' || path === 'index.html') ? './' : q, { ignoreSearch: true })) || fetch(q);
/** The list of map squares. An older map that was copied on purpose is used as a whole until the newer one is copied: squares of two maps do not fit together. */
async function index(q, path) {
  if (!new URL(q.url).searchParams.has('newest') && !(await (await caches.open(TILES)).match('kept'))) for (const k of await caches.keys()) if (k.startsWith(MAPS) && k !== TILES) { const m = await caches.open(k), I = (await m.match('kept')) && (await m.match('tiles/index.json')); if (I) return I; }
  return page(q, path);
}
async function tile(q, path) {
  const have = await caches.match(q); if (have) return have; const of = /^tiles\/([^/]+)\//.exec(path)?.[1]; let r = await fetch(q);
  if (r.status === 404 && of && of !== MAP && path.endsWith('.webp')) return fetch(path.replace(of, MAP));                       // the older map is no longer on the server; its aerial photo is the same
  if (r.status === 200) { const copy = r.clone(); caches.open(of ? MAPS + of : TILES).then((c) => c.put(q, copy)).catch(() => {}); } return r;
}
addEventListener('fetch', (e) => {
  const q = e.request, u = new URL(q.url); if (q.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(HOME)) return; const path = u.pathname.slice(HOME.length);
  e.respondWith(path === 'tiles/index.json' ? index(q, path) : /^(tiles|photos)\/.+\.(bin|webp)$/.test(path) ? tile(q, path) : page(q, path));
});
