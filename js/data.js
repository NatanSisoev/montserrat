// Loads the data files and gives them the shape the app works with: metres, look-ups, search.
import { needsHands, permit, readGraph } from './graph.js';
import { indexNeedles, toOutline } from './passages.js';

export const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f·]/g, '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
const small = new Set(['el', 'la', 'l', 'els', 'les', 'en', 'n', 'na', 'd', 'de', 'del', 'dels', 'los', 'las', 'i', 's']);

/** Trail classes: how much a path asks of you. The class decides colour and pattern on the map. */
export const CLASS = [
  { id: 'easy', name: 'Easy path or track', note: 'marked or wide, SAC T1' },
  { id: 'path', name: 'Mountain path', note: 'SAC T2 to T3, or not graded' },
  { id: 'hands', name: 'Hands needed', note: 'SAC T4 and up, or rock steeper than 56° under the line' },
  { id: 'gear', name: 'Equipped gully or via ferrata', note: 'chains, ropes or irons; some need a permit or are closed' },
  { id: 'faint', name: 'Faint or on one old map only', note: 'dotted: may be overgrown or gone' },
  { id: 'road', name: 'Road or street', note: '' },
];
export function classOf(e) {
  if (e.c || e.vf) return 3; if (!e.walk) return 5;
  if (needsHands(e)) return 2;
  if (e.v >= 4 || (e.s >= 3 && !e.also)) return 4;
  return e.kind === 'track' || e.kind === 'steps' || e.t === 1 || (e.kind === 'footway' && !(e.t > 1)) ? 0 : 1;
}

export async function load(base, step) {
  const names = ['needles', 'trails', 'routes', 'places', 'photos'], got = {}; let n = 0;
  await Promise.all(names.map(async (k) => { const r = await fetch(`${base}${k}.json`); if (!r.ok) throw new Error(`${k}.json: ${r.status}`); got[k] = await r.json(); step(++n / names.length); }));
  return shape(got);
}

export function shape({ needles: N, trails: T, routes: R, places: P, photos: F }) {
  const m = (v) => v / 10;
  const needles = N.needles.map((n) => {
    const o = { ...n, x: m(n.x[0]), y: m(n.x[1]), p: n.p.map(m) }; const s = N.sections[n.s]; o.section = s && s[0]; o.region = s && s[1]; o.photo = F[n.i];
    o.tall = n.f ? Math.max(0, n.z - n.f[1]) : 0; o.short = n.f ? Math.max(0, n.z - n.f[0]) : 0;
    o.rank = (n.n ? 2 : -3) + (n.c ? n.c.length * 0.45 : 0) + Math.min(90, o.tall) / 18 + (n.w ? 1.6 : 0) + (n.img ? 0.8 : 0) - (/\bRoca \d+$/.test(n.n || '') ? 2.5 : 0); return o;
  });
  const byId = new Map(needles.map((n, k) => [n.i, k])), graph = readGraph(T); for (const e of graph.edges) e.cls = classOf(e);
  const places = P.places.map((p, i) => ({ ...p, i, x: m(p.x[0]), y: m(p.x[1]) })), labels = P.labels.map((p) => ({ ...p, x: m(p.x[0]), y: m(p.x[1]) })), codes = P.codes.map((p) => ({ ...p, x: m(p.x[0]), y: m(p.x[1]) }));
  const zones = P.zones.map((z) => zoneOf({ ...z, p: z.p.map((r) => r.map(m)) })), closures = P.closures.map((c) => (c.x ? { ...c, x: m(c.x[0]), y: m(c.x[1]) } : c));
  const at = new Map(); for (const p of places) for (const r of p.r || []) if (!at.has(r)) at.set(r, p);
  const routes = R.map((r) => ({ ...r, ...asks(r, graph), group: groupOf(r), at: at.get(r.id) })), used = new Map();
  routes.forEach((r, k) => { for (const s of r.steps || []) { if (!used.has(s[0])) used.set(s[0], new Set()); used.get(s[0]).add(k); } });
  const D = { checked: P.checked || '2026-12-26', needles, byId, index: indexNeedles(needles), graph, places, labels, codes, zones, closures, rules: P.rules, safety: P.safety, climbs: P.climbs, routes, used, regions: Object.fromEntries(Object.entries(N.regions).map(([k, v]) => [k, v.replace(/^Regió (de les|dels|de|d')\s*/i, '').replace(/^./, (c) => c.toUpperCase())])), sections: N.sections, unplaced: N.unplaced };
  D.find = search(D); return D;
}

/** What to say about a route in a list: rope (it is abseiled) and shut (closed today, all of it or in part). */
function asks(r, g) {
  let all = 0, rope = 0, shut = 0; for (const [i, a, b] of r.steps || []) { const e = g.edges[i], l = Math.abs(b - a), p = e.canal && permit(e.canal); all += l; if (p && p.rope !== undefined) rope += l; if (e.x || (p && !p.open && p.state !== 'permit')) shut += l; }
  return { rope: rope > 30 || /abseil/i.test(r.kind || ''), shut: shut < 20 ? null : shut > all / 2 ? 'closed' : 'closed in part' };
}

/** A climbing ban: its dates in words, and a point well inside it for the label. */
function zoneOf(z) {
  const day = (t) => `${+t.slice(8, 10)} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+t.slice(5, 7) - 1]}`, big = z.p.reduce((a, r) => (r.length > a.length ? r : a)); z.t = z.a.slice(5) === '01-01' && z.b.slice(5) === '12-31' ? 'all year' : `${day(z.a)} to ${day(z.b)}`;
  z.for = /Aquila/.test(z.why) ? 'for Bonelli’s eagles and the nature reserve' : /Falco/.test(z.why) ? 'for nesting falcons' : /Reserva/.test(z.why) ? 'nature reserve' : 'for safety';
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9, best = [-1]; for (let k = 0; k < big.length; k += 2) { a = Math.min(a, big[k]); c = Math.max(c, big[k]); b = Math.min(b, big[k + 1]); d = Math.max(d, big[k + 1]); }
  for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) { const x = a + ((c - a) * i) / 20, y = b + ((d - b) * j) / 20, q = toOutline(x, y, big); if (q.inside && q.d > best[0]) best = [q.d, x, y]; } [, z.x, z.y] = best; return z;
}

export const GROUP = { traverse: 'Traverses and circuits', path: 'Paths', gully: 'Gullies and equipped ways', long: 'Long-distance and marked routes', place: 'Passes and places' };
function groupOf(r) {
  const k = `${r.kind || ''}`.toLowerCase();
  if (/^(gr|pr)\b|long-distance|round the massif/.test(k) || /^(gr|pr)-/.test(r.id)) return 'long';
  if (/travers|circuit|^ridge walk|long /.test(k)) return 'traverse';
  if (/gull|abseil|ferrata|equipped|descent/.test(k)) return 'gully';
  if (/^(pass|place|junction|summit|needles|difficult pass)/.test(k) && !r.steps) return 'place';
  return 'path';
}

/** Search over names, other names, guide numbers and emergency codes. Every typed word must start some word of the entry. */
function search(D) {
  const E = [], add = (kind, k, names, rank, sub) => { for (const [j, n] of names.entries()) if (n) E.push({ kind, k, name: n, main: names[0], words: plain(n).split(' '), rank: rank - (j ? 1.5 : 0), sub }); };
  D.needles.forEach((n, k) => { if (n.n) { add('needle', k, [n.n, ...(n.a || [])], n.rank, n); for (const g of n.g || []) E.push({ kind: 'needle', k, name: n.n, main: n.n, words: [g], rank: n.rank - 1, number: g, sub: n }); } });
  D.routes.forEach((r, k) => add('route', k, [r.n, ...(r.alt || [])], r.steps ? 7 : 4, r));
  D.places.forEach((p, k) => add('place', k, [p.n, ...(p.a || [])], { refuge: 6, station: 5, pass: 5.5, hermitage: 5, start: 6 }[p.k] || 3, p));
  D.codes.forEach((c, k) => add('code', k, [c.c, c.w], 1, c)); D.labels.forEach((l, k) => add('area', k, [l.n], 2.5, l));
  Object.entries(D.regions).forEach(([k, n]) => add('region', k, [n, `Regió de ${n}`], 9)); D.unplaced.forEach((u, k) => add('lost', k, [u.n, ...(u.a || [])], 0, u));
  const paths = new Map(); for (const e of D.graph.edges) if (e.n && e.walk) { if (!paths.has(e.n)) paths.set(e.n, []); paths.get(e.n).push(e.i); }
  const taken = new Set(D.routes.map((r) => plain(r.n))); for (const [n, list] of paths) if (!taken.has(plain(n))) add('path', list, [n], 3.5);
  return (q, max = 30) => {
    const W = plain(q).split(' ').filter(Boolean); if (!W.length) return []; const out = new Map(), core = W.filter((w) => !small.has(w)); const want = core.length ? core : W;
    for (const e of E) {
      let s = 0, ok = true;
      for (const w of want) { let b = 0; for (const x of e.words) if (x === w) { b = 3; break; } else if (x.startsWith(w)) b = Math.max(b, 1.4); else if (w.length > 3 && x.includes(w)) b = Math.max(b, 0.5); if (!b) { ok = false; break; } s += b; }
      if (!ok) continue; const own = e.words.filter((x) => !small.has(x)); if (own.length === want.length) s += 2.5; if (own[0] && own[0].startsWith(want[0])) s += 1;
      s = s * 3 + e.rank; const key = e.kind + ':' + (Array.isArray(e.k) ? e.name : e.k), o = out.get(key); if (!o || o.s < s) out.set(key, { ...e, s });
    }
    return [...out.values()].sort((a, b) => b.s - a.s || a.name.length - b.name.length).slice(0, max);
  };
}
