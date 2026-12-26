// Turns a way over the network into what a walker needs: length, climb, time, sides, gaps, junctions, warnings.
import { lineOf, minutes, nearest, needsHands, permit, pointAt } from './graph.js';
import { passages, gaps, sample, toOutline, reach } from './passages.js';
import { compass } from './geo.js';

const turnTo = (a, b) => { let t = ((b - a) * 180) / Math.PI; return t - 360 * Math.round(t / 360); };                 // left is positive
const label = (n) => n.n || `an unnamed rock (${Math.round(n.tall)} m high)`;
export const called = label;

/** Direction of a line at its start (or, reversed, away from its end), over the first 12 metres. */
function heading(line, atEnd) {
  const L = atEnd ? [...line].reverse() : line, a = L[0]; let d = 0, b = L[L.length - 1];
  for (let i = 1; i < L.length; i++) { d += Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]); if (d > 12) { b = L[i]; break; } }
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

/** The point at a distance along a walk. */
function pointOn(W, d) { let i = 1; while (i < W.S.length - 1 && W.S[i] < d) i++; const a = W.line[i - 1], b = W.line[i], l = W.S[i] - W.S[i - 1], t = l ? Math.max(0, Math.min(1, (d - W.S[i - 1]) / l)) : 0; return a.map((v, k) => v + (b[k] - v) * t); }
const between = (W, a, b) => [pointOn(W, a), ...W.line.filter((_, i) => W.S[i] > a + 0.01 && W.S[i] < b - 0.01), pointOn(W, b)];
/** The part of a list of steps between two distances. */
export function slice(steps, a, b) { const o = []; let at = 0; for (const q of steps) { const l = Math.abs(q.to - q.from), u = Math.max(a, at), v = Math.min(b, at + l), d = q.to >= q.from ? 1 : -1; if (v - u > 0.05) o.push({ e: q.e, from: q.from + d * (u - at), to: q.from + d * (v - at) }); at += l; } return o; }

/** Everything about a walk given as steps [{e, from, to}] on the network. */
export function walk(D, steps) {
  const W = shape(D, steps), runs = []; W.passes = []; W.blank = [];
  // sides are worked out piece by piece, and never where nothing was recorded or the ground is not known (e.mute)
  for (const p of W.parts) { const why = D.graph.edges[p.e].mute || null, l = runs[runs.length - 1]; if (l && l.why === why) l.to = p.end; else runs.push({ from: p.at, to: p.end, why }); }
  for (const r of runs) {
    if (r.why) { W.blank.push(r); continue; }
    for (const p of passages(runs.length > 1 ? between(W, r.from, r.to) : W.line, D.index)) { if ((p.how === 'starts' && r.from > 1) || (p.how === 'ends' && r.to < W.len - 1)) { if (p.facing) continue; p.how = 'side'; } p.at += r.from; p.from += r.from; p.to += r.from; W.passes.push(p); }
  }
  W.gaps = gaps(W.passes); W.turns = turns(D, W); W.hard = hard(D, W); W.notes = notes(D, W); W.near = near(D, W); return W;
}
/** A stretch of a walk as a walk of its own, with everything that was worked out for the whole. */
export function piece(D, W, a, b) {
  const V = shape(D, slice(W.steps, a, b)), move = (q) => ({ ...q, at: q.at - a, ...(q.from === undefined ? {} : { from: Math.max(a, q.from) - a, to: Math.min(b, q.to) - a }) }); for (const k of ['passes', 'turns', 'near']) V[k] = W[k].filter((q) => q.at >= a && q.at <= b).map(move);
  V.blank = W.blank.filter((r) => r.to > a && r.from < b).map((r) => ({ ...r, from: Math.max(a, r.from) - a, to: Math.min(b, r.to) - a })); V.side = W.side; return V;
}
function shape(D, steps) {
  const g = D.graph, line = lineOf(g, steps), S = [0]; for (let i = 1; i < line.length; i++) S.push(S[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const len = S[S.length - 1]; let up = 0, down = 0, min = 0, at = 0; const parts = [];
  for (const s of steps) { const e = g.edges[s.e], f = s.to >= s.from, l = Math.abs(s.to - s.from), q = e.len ? l / e.len : 0; min += minutes(e, f, q); parts.push({ ...s, at, end: at + l, f }); at += l; }
  let ref = line[0] ? line[0][2] : 0; for (const p of line) { const d = p[2] - ref; if (d > 2) { up += d; ref = p[2]; } else if (d < -2) { down -= d; ref = p[2]; } }
  return { steps, parts, line, S, len, up, down, min, high: line.reduce((a, p) => Math.max(a, p[2]), -1e9), low: line.reduce((a, p) => Math.min(a, p[2]), 1e9) };
}

const swing = (t) => (Math.abs(t) < 20 ? 'straight on' : `${Math.abs(t) > 125 ? 'sharp ' : Math.abs(t) < 50 ? 'half ' : ''}${t > 0 ? 'left' : 'right'}`);
/** Junctions where you have to choose, places where a recorded track leaves or joins the known paths, and where the walk turns back. */
function turns(D, W) {
  const g = D.graph, out = [], bearing = (a, b) => { const p = pointOn(W, Math.max(0, a)), q = pointOn(W, Math.min(W.len, b)); return Math.atan2(q[1] - p[1], q[0] - p[0]); }, round = (at) => out.push({ at, turn: 180, text: 'Turn round here and go back the way you came', short: 'Turn round' });
  for (let k = 1; k < W.parts.length; k++) {
    const a = W.parts[k - 1], b = W.parts[k], ea = g.edges[a.e], eb = g.edges[b.e], n = a.f ? ea.b : ea.a;
    if (a.e === b.e && a.f !== b.f && Math.abs(a.to - b.from) < 1) { round(b.at); continue; }
    if (ea.own || eb.own) {
      if (ea.mute || eb.mute || (ea.own && eb.own)) continue; const t = turnTo(bearing(b.at - 12, b.at), bearing(b.at, b.at + 12)), to = swing(t), name = eb.n || 'the path';
      out.push({ at: b.at, turn: t, short: eb.own ? 'Leave the path' : 'Join the path', text: eb.own ? `${to === 'straight on' ? 'Go straight on where' : `Leave the path, going ${to}:`} no known path follows your track from here` : `Join ${name}, going ${to}` }); continue;
    }
    if (Math.abs(a.to - (a.f ? ea.len : 0)) > 1 || (b.f ? eb.a : eb.b) !== n) continue;
    const others = g.nodes[n].e.filter((i) => i !== a.e && i !== b.e); if (!others.length) continue;
    const into = heading(ea.line, a.f) + Math.PI, my = turnTo(into, heading(eb.line, !b.f));                                 // heading() at an end points back along the path
    const rest = others.flatMap((i) => { const e = g.edges[i], r = []; if (e.a === n) r.push({ e: i, t: turnTo(into, heading(e.line, false)) }); if (e.b === n) r.push({ e: i, t: turnTo(into, heading(e.line, true)) }); return r; });
    const all = [{ t: my, me: true }, ...rest].sort((p, q) => q.t - p.t), at = all.findIndex((o) => o.me), renamed = eb.n && eb.n !== ea.n ? eb.n : null;
    const plainOn = Math.abs(my) < 30 && rest.every((o) => Math.abs(o.t) > Math.abs(my) + 25); if (plainOn && !renamed) continue;
    const side = swing(my);
    const pick = all.length === 2 ? (at === 0 ? 'the left-hand path' : 'the right-hand path') : at === 0 ? 'the path furthest left' : at === all.length - 1 ? 'the path furthest right' : all.length === 3 ? 'the middle path' : `path ${at + 1} of ${all.length}, counting from the left`;
    out.push({ at: b.at, turn: my, side, pick, ways: all.length, name: renamed, easy: plainOn });
  }
  // a recording off the paths that comes back along itself
  const P = W.parts.filter((p) => g.edges[p.e].own && !g.edges[p.e].mute); if (P.length) { const Q = sample(W.line, 2); for (const b of Q.bends) { const s = Q[b].s; if (!P.some((p) => s > p.at + 20 && s < p.end - 20)) continue; const u = pointOn(W, s - 20), v = pointOn(W, s + 20); if (Math.hypot(u[0] - v[0], u[1] - v[1]) < 8) round(s); } }
  return out.sort((a, b) => a.at - b.at);
}

const shut = (e) => (e.x === 'shut' ? e.note : e.vf ? `${e.vf} is closed for good, its irons were taken out in 2019. Do not go in` : e.x === 'private' ? 'Private ground, no access' : 'Closed to walkers');
const cap = (t) => t[0].toUpperCase() + t.slice(1);
/** What is known about an equipped gully, in sentences, the most serious thing first. */
function ruling(p, h) {
  const T = [], calendar = `${p.text}`; if (h.shut) T.push(`${calendar}. Do not go in`);
  if (h.against) T.push(`It may only be taken going ${p.way}, and this walk goes ${h.goes} it. Do not take it this way round`);
  if (p.rope !== undefined) T.push(`An abseil descent, no way for walkers: it takes a rope, a harness and practice${p.rope ? `. ${cap(p.rope)}` : ''}`);
  if (!h.shut) T.push(calendar); if (p.way && !h.against) T.push(`Only going ${p.way}`); return T;
}
/**
 * Stretches that are closed or need hands, equipment or a permit. Runs closer than 25 m are joined. grave says how serious:
 * 4 closed, 3 against the only direction allowed, 2 abseiled, 1 equipped, 0 hands.
 */
function hard(D, W) {
  const out = [];
  for (const p of W.parts) {
    const e = D.graph.edges[p.e], kind = e.c ? 'gear' : e.x ? 'closed' : e.vf ? 'gear' : needsHands(e) ? 'hands' : null, why = kind === 'closed' ? shut(e) : null; if (!kind) continue;
    const l = out[out.length - 1]; if (l && l.kind === kind && l.canal === (e.c || null) && l.why === why && p.at - l.to < 25) { l.to = p.end; l.t = Math.max(l.t || 0, e.t || 0) || null; } else out.push({ kind, why, canal: e.c || null, rules: e.canal, from: p.at, to: p.end, t: e.t || null });
  }
  for (const h of out) {
    if (!h.rules) { h.grave = h.why ? 4 : h.kind === 'gear' ? 1 : 0; continue; }
    const p = permit(h.rules), z = (d) => pointOn(W, d)[2], up = z(h.to) - z(h.from); h.goes = Math.abs(up) < 8 ? null : up > 0 ? 'up' : 'down'; h.against = !!p.way && !!h.goes && p.way !== h.goes; h.rope = p.rope; h.link = p.link;
    h.shut = !p.open && p.state !== 'permit'; h.grave = h.shut ? 4 : h.against ? 3 : h.rope !== undefined ? 2 : 1; h.says = ruling(p, h);
  }
  return out.filter((h) => h.to - h.from > (h.canal ? 30 : h.why ? 8 : 4));                                  // equipped lines share their first metres with normal paths
}
/** Paths that are not closed but come with a warning: repairs, rockfall. */
function notes(D, W) {
  const out = []; for (const p of W.parts) { const e = D.graph.edges[p.e]; if (!e.note || e.x === 'shut') continue; const l = out.find((o) => o.text === e.note); if (l) { l.m += p.end - p.at; l.to = p.end; } else out.push({ text: e.note, from: p.at, to: p.end, m: p.end - p.at }); } return out.filter((o) => o.m > 10);
}
/** The kind of ground at a distance along a walk, in a few words, for people who are on their way: {text, grave}, or null on a normal path. turned: they walk it the other way round. */
export function footing(W, d, turned = false) {
  const b = W.blank.find((r) => d > r.from && d < r.to); if (b) return { text: b.why === 'gap' ? 'Not recorded here: the line is only a guess.' : 'The ground did not load here, so no sides.', grave: 2 };
  const h = W.hard.filter((q) => d >= q.from - 1 && d < q.to + 1).sort((p, q) => q.grave - p.grave)[0]; if (!h) return null;
  const only = h.rules && !h.shut && h.goes && permit(h.rules).way, grave = turned && only ? (h.goes === only ? 3 : h.rope !== undefined ? 2 : 1) : h.grave;
  return { text: `${['Hands needed here', 'Equipped stretch', 'Abseil gully, no way for walkers', 'Wrong way round for this gully', 'Closed here, do not go in'][grave]}, for another ${km(Math.max(10, turned ? d - h.from : h.to - d))}.`, grave };
}

/** Passes, springs, huts and position codes beside the walk. */
function near(D, W) {
  const P = sample(W.line, 10), out = [], R = { pass: 35, spring: 25, refuge: 60, hermitage: 45, cave: 18, view: 30, station: 60, start: 50, junction: 25, code: 14 };
  const test = (o, k) => { let b = R[k], at = -1; if (!b) return; for (const p of P) { const d = Math.hypot(p.x - o.x, p.y - o.y); if (d < b) { b = d; at = p.s; } } if (at >= 0) out.push({ at, d: b, k, o }); };
  for (const o of D.places) test(o, o.k); for (const c of D.codes) test(c, 'code');
  const kept = []; for (const q of out.sort((a, b) => a.at - b.at || a.d - b.d)) { if (/^(Junction|End of|Start of|Top of|Bottom of|Foot of)\b/.test(q.o.n || '')) continue; const w = bare(q.o.n || q.o.c), twin = kept.find((o) => o.k !== 'code' && q.k !== 'code' && Math.abs(o.at - q.at) < 60 && (bare(o.o.n).includes(w) || w.includes(bare(o.o.n)))); if (!twin) kept.push(q); else if (q.o.n.length < twin.o.n.length) twin.o = q.o; }
  return kept;
}
const bare = (t) => String(t).toLowerCase().replace(/\(.*$/, '').replace(/^(el|la|els|les|l')\s*/, '').trim();

const metres = (v) => (v < 1.5 ? 'touching it' : `${Math.round(v)} m away`);
/** One passage in words. */
export function say(D, p) {
  const n = D.needles[p.i], who = label(n), sure = p.sure < 0.35 ? 'mostly ' : '';
  if (p.how === 'top') return `Reach the top of ${who}${n.n ? ` (${Math.round(n.z)} m)` : ''}`;
  if (p.how === 'over') return `Climb over ${who}, ${Math.max(1, Math.round(p.below))} m below its top`;
  if (p.cross) return `Cross the foot of ${who}: its top is on your ${p.side}, ${Math.round(p.rise)} m above you`;
  if (p.facing) return p.how === 'starts' ? `Start at the foot of ${who}, which is ${p.facing === 'ahead' ? 'straight ahead' : 'behind you'}` : `Finish at the foot of ${who}, ${p.facing === 'ahead' ? 'straight ahead' : 'just behind you'}`;
  if (p.vague) return p.how === 'round' ? `Go round ${who}` : `Pass ${who}, ${metres(p.d)}: too close to call on which side`;
  if (p.how === 'round') return `Go round ${who}, keeping it on your ${p.side}`;
  if (p.how === 'starts') return `Start at the foot of ${who}, on your ${p.side}`;
  if (p.how === 'ends') return `Finish at the foot of ${who}, on your ${p.side}`;
  return `Keep ${who} ${sure}on your ${p.side}, ${metres(p.d)}`;
}

/** The walk as a list of instructions in order. `all` also lists rocks nobody has named. */
export function instructions(D, W, all = false) {
  const out = [], inGap = new Set();
  if (W.line.length > 1) out.push({ at: 0, k: 'go', text: `Set off ${compass(W.line[Math.min(5, W.line.length - 1)][0] - W.line[0][0], W.line[Math.min(5, W.line.length - 1)][1] - W.line[0][1])}` });
  if (W.extra) out.push({ at: 0, k: 'warn', text: W.extra });
  for (const r of W.blank) { const l = km(r.to - r.from); out.push({ at: r.from, k: 'warn', short: 'Not recorded', text: r.why === 'gap' ? `Nothing was recorded for the next ${l}. The straight line is only a guess, so no sides are given` : `The ground did not load for the next ${l}, so no sides are given there` }); }
  const show = (i, p) => D.needles[i].n || all || (D.needles[i].tall >= 25 && p && p.d < 6);
  for (const g of W.gaps) {
    const a = D.needles[g.left], b = D.needles[g.right]; if (!(a.n || b.n || all)) continue;
    out.push({ at: g.at, k: 'gap', left: g.left, right: g.right, text: `Go between ${label(a)} on your left and ${label(b)} on your right, about ${Math.max(1, Math.round(g.width))} m apart` });
    for (const p of W.passes) if ((p.i === g.left || p.i === g.right) && Math.abs(p.at - g.at) < 45) inGap.add(p);
  }
  for (const p of W.passes) if (!inGap.has(p) && show(p.i, p)) out.push({ at: p.at, k: p.how, i: p.i, side: p.vague || p.facing ? null : p.side, text: say(D, p) });
  for (const t of W.turns) out.push({ at: t.at, k: 'turn', turn: t.turn, short: t.short, text: t.text || (t.easy ? `Straight on, now ${t.name}` : `Junction: ${t.side === 'straight on' ? 'go straight on' : `go ${t.side}`} (${t.pick})${t.name ? `, onto ${t.name}` : ''}`) });
  for (const h of W.hard) { const l = Math.max(5, Math.round((h.to - h.from) / 5) * 5); out.push({ at: h.from, k: 'warn', short: ['Hands needed', 'Equipped', 'Abseil gully', 'Wrong way round', 'Closed'][h.grave], text: h.why ? `${h.why}. ${km(l)} of this walk ${l > 1 ? 'are' : 'is'} on it` : h.kind === 'gear' ? `${h.canal || 'Via ferrata'}: ${[...(h.says || []), h.rope === undefined && `ropes, chains or irons in places over the next ${km(l)}`].filter(Boolean).map((t, i) => (i ? cap(t) : t[0].toLowerCase() + t.slice(1))).join('. ')}` : `Hands needed for about ${l} m${h.t ? ` (SAC T${h.t})` : ' (steep rock under the line)'}` }); }
  for (const n of W.notes) out.push({ at: n.from, k: 'warn', short: 'Ask first', text: n.text });
  for (const q of W.near) if (q.k !== 'code') out.push({ at: q.at, k: 'place', text: q.o.n, place: q.o });
  if (W.line.length > 1) out.push({ at: W.len, k: 'end', text: 'Arrive' });
  const order = { go: 0, place: 1, turn: 2, warn: 3, gap: 4, end: 9 }; return out.sort((a, b) => a.at - b.at || (order[a.k] ?? 5) - (order[b.k] ?? 5));
}

/** Which paths run past a needle, on which side of it, how close, and which routes use them. */
export function pathsAt(D, k) {
  const n = D.needles[k], g = D.graph, R = reach(n), b = n.box, seen = new Set(), rows = new Map();
  for (let u = Math.floor((b[0] - R) / g.cell); u <= Math.floor((b[2] + R) / g.cell); u++) for (let v = Math.floor((b[1] - R) / g.cell); v <= Math.floor((b[3] + R) / g.cell); v++) for (const i of g.G.get(u + ',' + v) || []) {
    if (seen.has(i)) continue; seen.add(i); const e = g.edges[i], p = passages(e.line, D.index).filter((q) => q.i === k).sort((x, y) => x.d - y.d)[0]; if (!p) continue;
    const t = toOutline(p.x, p.y, n.p), dx = p.x - t.x, dy = p.y - t.y, way = p.how === 'over' || p.how === 'top' ? p.how : compass(...(p.d < 0.5 ? [p.x - n.x, p.y - n.y] : [dx, dy]));
    const S = sample(e.line, 4), q = S.reduce((a, c) => (Math.abs(c.s - p.at) < Math.abs(a.s - p.at) ? c : a)), routes = [...(D.used.get(i) || [])], name = e.n || (routes.length ? null : `${e.kind === 'path' ? 'Path' : e.kind[0].toUpperCase() + e.kind.slice(1)} without a name`);
    const key = (e.n || routes.join() || e.cls) + '|' + way, o = rows.get(key); if (!o || p.d < o.d) rows.set(key, { e: i, name, routes, way, d: p.d, side: p.vague || p.facing ? null : p.side, going: compass(q.hx, q.hy), cls: e.cls, rise: p.rise, below: p.below });
  }
  return [...rows.values()].sort((a, c) => a.d - c.d);
}

/** A place on the network next to a point, for planning: on the main network if there is any within reach. */
export function snap(D, x, y, R = 400, ok = (e) => e.walk) { for (const r of [40, 120, R]) for (const main of [true, false]) { const [q] = nearest(D.graph, x, y, r, 1, (e) => ok(e) && (e.main || !main)); if (q && (main || r === R)) return q; } return null; }
/** Where the paths come closest to a rock: {e, s, d}. */
export function foot(D, k, ok = (e) => e.walk) {
  const n = D.needles[k], R = Math.hypot(n.box[2] - n.box[0], n.box[3] - n.box[1]) / 2; let best = null;
  for (const r of [R + 60, R + 160, 600]) { for (const c of nearest(D.graph, n.x, n.y, r, 12, (e) => ok(e) && e.main)) { const e = D.graph.edges[c.e]; for (const p of sample(e.line, 3)) { const t = toOutline(p.x, p.y, n.p), d = t.inside ? 0 : t.d; if (d < r && (!best || d < best.d)) best = { e: c.e, s: Math.min(e.len, p.s), d }; } } if (best) return best; } return null;
}
export const spot = (D, q) => pointAt(D.graph.edges[q.e], q.s);
export function hm(min) { const m = Math.max(1, Math.round(min / 5) * 5 || Math.round(min)), h = Math.floor(m / 60); return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; }
export const km = (m) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
