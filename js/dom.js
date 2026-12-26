// Small helpers for building the page. Text always goes in as text, never as markup.
const SVG = 'http://www.w3.org/2000/svg';
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag); put(e, attrs, kids); return e;
}
export function s(tag, attrs, ...kids) { const e = document.createElementNS(SVG, tag); put(e, attrs, kids); return e; }
function put(e, attrs, kids) {
  if (attrs && (attrs.nodeType || typeof attrs !== 'object' || Array.isArray(attrs))) { kids = [attrs, ...kids]; attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) { if (v === null || v === undefined || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat(3)) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c));
}
/** A link that leaves the page, with a drawn arrow. Only https addresses become links. */
export function out(url, text) {
  let host = ''; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch {} const t = text || host || url; if (!/^https:\/\//.test(url)) return h('span', t);
  return h('a', { href: url, target: '_blank', rel: 'noopener' }, t, s('svg', { viewBox: '0 0 10 10', width: 10, height: 10, class: 'away', 'aria-hidden': 'true' }, s('path', { d: 'M1.5 8.5 8 2M3 1.6h5.4V7', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 })));
}
export const num = (v) => Math.round(v).toLocaleString('en-GB');
