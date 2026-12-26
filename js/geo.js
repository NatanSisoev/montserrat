// Map metres <-> longitude and latitude (ETRS89 / UTM 31N, GRS80; ETRS89 and WGS84 differ by under a metre), and GPX.
const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, lon0 = (3 * Math.PI) / 180, n = f / (2 - f), A = (a / (1 + n)) * (1 + n * n / 4 + n ** 4 / 64), e = Math.sqrt(f * (2 - f));
const al = [n / 2 - (2 * n * n) / 3 + (5 * n ** 3) / 16, (13 * n * n) / 48 - (3 * n ** 3) / 5, (61 * n ** 3) / 240];
const be = [n / 2 - (2 * n * n) / 3 + (37 * n ** 3) / 96, (n * n) / 48 + n ** 3 / 15, (17 * n ** 3) / 480];
export const origin = [396800, 4602100];                    // south-west corner of the map

/** Longitude and latitude in degrees to metres from the map corner. */
export function toMap(lon, lat) {
  const p = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180 - lon0, s = Math.sin(p), t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s)), x = Math.atan2(t, Math.cos(l)), y = Math.atanh(Math.sin(l) / Math.hypot(1, t));
  let X = x, Y = y; al.forEach((c, i) => { const m = 2 * (i + 1); X += c * Math.sin(m * x) * Math.cosh(m * y); Y += c * Math.cos(m * x) * Math.sinh(m * y); });
  return [500000 + k0 * A * Y - origin[0], k0 * A * X - origin[1]];
}
/** Metres from the map corner to [longitude, latitude] in degrees. */
export function toLonLat(mx, my) {
  const x = (my + origin[1]) / (k0 * A), y = (mx + origin[0] - 500000) / (k0 * A); let X = x, Y = y;
  be.forEach((c, i) => { const m = 2 * (i + 1); X -= c * Math.sin(m * x) * Math.cosh(m * y); Y -= c * Math.cos(m * x) * Math.sinh(m * y); });
  const chi = Math.sin(X) / Math.cosh(Y); let p = Math.asin(chi);
  for (let i = 0; i < 6; i++) p = Math.asin(Math.tanh(Math.atanh(chi) + e * Math.atanh(e * Math.sin(p))));
  return [((lon0 + Math.atan2(Math.sinh(Y), Math.cos(X))) * 180) / Math.PI, (p * 180) / Math.PI];
}
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A walk as a GPX file: the track, and a waypoint with the side at every needle it passes. */
export function gpx(name, line, marks, note) {
  const p = ([x, y, z], tag, inner = '') => { const [lo, la] = toLonLat(x, y); return `<${tag} lat="${la.toFixed(6)}" lon="${lo.toFixed(6)}"><ele>${z.toFixed(1)}</ele>${inner}</${tag}>`; };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Montserrat, needle by needle" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${xml(name)}</name><desc>${xml(note)}</desc></metadata>\n${marks.map((m) => p(m.p, 'wpt', `<name>${xml(m.name)}</name><desc>${xml(m.text)}</desc>`)).join('\n')}\n<trk><name>${xml(name)}</name><trkseg>\n${line.map((q) => p(q, 'trkpt')).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
}
const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], long = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
/** Compass word of a direction given in metres east and north. */
export const compass = (dx, dy, full = true) => { const c = names[Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) / 45) % 8]; return full ? long[c] : c; };
