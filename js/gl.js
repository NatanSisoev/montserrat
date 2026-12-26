// WebGL2 helpers and the shader programs. Positions are metres relative to the eye, x east, y north, z up.

export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n' + s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0; for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); u[k] = gl.getUniformLocation(p, a.name); } return { p, u };
}
export function texture(gl, { w, h, inner, format, type, data, filter = gl.LINEAR, mips = false, src }) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (src) gl.texImage2D(gl.TEXTURE_2D, 0, inner, format, type, src); else gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter); if (mips) gl.generateMipmap(gl.TEXTURE_2D); return t;
}

export const groundVS = `
layout(location=0) in uvec4 aG;                       // column, row, 1 on the skirt that hides cracks between tiles
uniform sampler2D uH; uniform mat4 uM; uniform vec3 uO; uniform float uCell; uniform ivec2 uQuad;
out vec3 vP; out vec2 vT; out float vH;
void main() {
  ivec2 g = ivec2(aG.xy) + uQuad; float h = texelFetch(uH, g, 0).r;
  vP = vec3(uO.x + float(g.x) * uCell, uO.y + float(256 - g.y) * uCell, uO.z + h - float(aG.z) * (uCell * 6. + 3.));
  vT = (vec2(g) + .5) / 257.; vH = h; gl_Position = uM * vec4(vP, 1.);
}`;

export const groundFS = `
in vec3 vP; in vec2 vT; in float vH;
uniform sampler2D uN, uSkin, uPhoto, uMark;
uniform vec4 uSkinBox, uPhotoBox, uMarkBox;           // west and south relative to the eye, 1 / width, 1 / height
uniform vec3 uEye, uSun, uLeft, uRight, uPick, uHaze, uRock[3], uWood[3], uGrass[3];      // each cover: in shade, half lit, in the sun
uniform vec2 uSize, uFog;                             // map size; fog start and length
uniform float uPx, uDpr, uPhotoOn, uNight, uLines, uCalm;     // metres per pixel at one metre; device pixels; looks; contour lines; quieter colours behind a chosen walk
layout(location=0) out vec4 oC;

const vec2 RING[8] = vec2[8](vec2(.4, .1), vec2(-.1, .4), vec2(-.4, -.1), vec2(.1, -.4), vec2(.7, .7), vec2(-.7, .7), vec2(-.7, -.7), vec2(.7, -.7));
vec2 at(vec4 b, vec2 p) { return vec2((p.x - b.x) * b.z, 1. - (p.y - b.y) * b.w); }
vec2 rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(rnd(i).x, rnd(i + vec2(1, 0)).x, f.x), mix(rnd(i + vec2(0, 1)).x, rnd(i + vec2(1, 1)).x, f.x), f.y); }
vec3 ramp(vec3 c[3], float t) { t = clamp(t, 0., 1.); return t < .5 ? mix(c[0], c[1], t * 2.) : mix(c[1], c[2], t * 2. - 1.); }
float grey(vec3 c) { return dot(c, vec3(.3, .59, .11)); }
// one set of contour lines: half width w in pixels, fading out where they would run together
float contour(float z, float every, float w) { float c = z / every, f = max(fwidth(c), 1e-6), d = abs(fract(c - .5) - .5) / f; w = min(w, .075 / f); return (1. - smoothstep(w - .5, w + .5, d)) * (1. - smoothstep(.1, .26, f)) * min(1., w + .5); }

void main() {
  vec2 W = vP.xy + uEye.xy; if (W.x < 0. || W.y < 0. || W.x > uSize.x || W.y > uSize.y) discard;
  float dist = length(vP), mpp = dist * uPx, css = mpp * uDpr; vec2 g = texture(uN, vT).rg * 2. - 1.; float nz = sqrt(max(1. - dot(g, g), .002)); vec3 n = normalize(vec3(g, nz));
  vec2 su = at(uSkinBox, vP.xy); vec4 sk = texture(uSkin, su); float tree = sk.r * 31.9, stone = sk.g, sky = sk.b;
  float lit = dot(n, uSun), steep = smoothstep(.76, .5, nz), open = smoothstep(.12, .88, sky);
  float rim = smoothstep(0., 160., min(min(W.x, W.y), min(uSize.x - W.x, uSize.y - W.y))), far = clamp((dist - uFog.x) / uFog.y, 0., 1.);
  // the colour of a marked rock: sharp where the ground is gentle; on a wall, where a metre sideways is tens of metres down, it fades out towards the foot
  vec4 mk = vec4(0.); vec2 mu = at(uMarkBox, vP.xy); if (mu.x > 0. && mu.y > 0. && mu.x < 1. && mu.y < 1.) { float wide = mix(.4, 3.8, smoothstep(.72, .4, nz)); for (int i = 0; i < 8; i++) mk += texture(uMark, mu + RING[i] * wide * uMarkBox.zw); mk = smoothstep(.2, .95, mk / 8.); }
  float face = smoothstep(.35, .65, abs(n.x) / max(abs(n.x) + abs(n.y), 1e-3));                                                       // 0: the wall runs east-west, 1: north-south
  vec3 col; float cover = 0.;
  if (uPhotoOn < .5) {
    float L = clamp(lit * .6 + .4, 0., 1.) * mix(.5, 1., open), bare = max(smoothstep(.1, .6, stone), steep), wood = smoothstep(1., 3.6, tree) * (1. - steep * .8);
    // rock: flat beds and the streaks that water leaves on the walls
    float beds = (noise(vec2(vH * .3 + noise(W * .03) * 2.5, (W.x - W.y) * .008)) - .5) * smoothstep(3., 1., mpp) + (noise(vec2(vH * 1.15, (W.x + W.y) * .04)) - .5) * .7 * smoothstep(.9, .25, mpp), runs = (mix(noise(vec2(W.x * .7, vH * .03)), noise(vec2(W.y * .7, vH * .03)), face) - .5) * steep * smoothstep(1.3, .35, mpp);
    vec3 rock = ramp(uRock, L + beds * .15 + runs * .09);
    if (mpp < .07 && bare > .2) { vec2 q = (steep > .5 ? vec2(face > .5 ? W.y : W.x, vH) : W) * 2.7, r = rnd(floor(q)); float R = .15 + .2 * r.y, d = length(fract(q) - .5 - (r - .5) * .45); rock *= 1. + (1. - smoothstep(R * .7, R, d)) * (r.x - .42) * (.14 + .2 * steep) * smoothstep(.07, .02, mpp); }      // the pebbles in it, close up
    vec3 meadow = ramp(uGrass, L + (noise(W * .2) - .5) * .2 + (noise(W * 1.1) - .5) * .14 * smoothstep(.5, .12, mpp)); col = mix(meadow, rock, bare);
    // woods: from far the measured height of the trees, lit like the ground; close up one crown after another
    float px = 5. / css, near = smoothstep(3.5, 8., px) * (1. - steep); if (wood > .01) {
      float e = max(2.2, mpp * 1.3); vec2 ex = vec2(e * uSkinBox.z, 0.), ey = vec2(0., e * uSkinBox.w), tg = vec2(texture(uSkin, su + ex).r - texture(uSkin, su - ex).r, texture(uSkin, su - ey).r - texture(uSkin, su + ey).r) * 31.9 / (2. * e);
      vec3 nc = normalize(vec3(n.xy / max(n.z, .4) - tg * .75, 1.)); vec3 w = ramp(uWood, clamp(dot(nc, uSun) * .72 + .2, 0., 1.) * mix(.5, 1., open) + (noise(W * .07) - .5) * .16 + (noise(W * .45) - .5) * .12 * smoothstep(2.4, .8, mpp)); col = mix(col, mix(w, mix(col, uWood[0], .7), near), wood);
    }
    if (near > 0. && (tree > .2 || stone < .95)) {      // the nearest of the scattered trunks owns the ground around it, so crowns touch and overlap as in a real wood
      const mat2 T = mat2(.891, .454, -.454, .891); const float C = 4.2; vec2 bend = (vec2(noise(W * .62), noise(W * .62 + 31.)) - .5) * .62 + (vec2(noise(W * 1.9), noise(W * 1.9 + 13.)) - .5) * .3 * smoothstep(.4, .12, mpp), p = T * W / C + bend, c = floor(p), to = vec2(0.), own = c; float F = 9., G = 9.; for (int i = 0; i < 9; i++) { vec2 id = c + vec2(i % 3 - 1, i / 3 - 1), r = rnd(id), q = id + .5 + (r - .5) * .94 - p; float l = length(q) / (.72 + .5 * fract(r.x * 7.3 + r.y * 3.1)); if (l < F) { G = F; F = l; to = q; own = id; } else G = min(G, l); }
      float t = texture(uSkin, at(uSkinBox, ((p - bend + to) * C) * T - uEye.xy)).r * 31.9; vec2 r = rnd(own + 17.);
      if (t > 1.8) {
        float leaf = (noise(W * 2.6) - .5) * smoothstep(.3, .08, mpp), clump = noise(W * .95 + r * 9.) - .5, R = C * (.62 + .22 * r.x) * clamp(t / 6., .6, 1.15), l = length(to) * C + clump * 1.1 + leaf * .5, a = 1. - smoothstep(R - max(.3, mpp * 1.3), R, l); vec2 q = -(to * C) * T / R; float up = sqrt(max(0., 1. - min(dot(q, q), 1.)));
        float li = dot(normalize(vec3(q * .8 + g * .5, up + .55)), uSun) * .62 + .2 + clump * .34 + leaf * .42 + (r.y - .5) * .16 + (noise(W * .06) - .5) * .18 - (1. - smoothstep(.0, .34, G - F)) * .13;
        col = mix(col, ramp(uWood, clamp(li, 0., 1.) * mix(.6, 1., open)), a * near); cover = a * near;
      }
    }
    if (uLines > 0.) { float a = max(contour(vH, 5., .4 * uDpr) * .3 * smoothstep(.9, .35, css), max(contour(vH, 25., .5 * uDpr) * .62 * smoothstep(4., 1.5, css), contour(vH, 100., .7 * uDpr) * .8 * smoothstep(12., 5., css))); col = mix(col, col * mix(vec3(.50, .45, .47), vec3(1.55), uNight), a * uLines * (1. - cover * .75) * (1. - steep * .6) * (1. - far)); }
  } else {
    vec3 ph = texture(uPhoto, at(uPhotoBox, vP.xy)).rgb; float strata = noise(vec2(vH * 1.7, dot(W, vec2(.05)))) * .5 + noise(vec2(vH * .45 + 7., dot(W, vec2(.02)))) * .5;
    vec3 rock = mix(vec3(.60, .53, .48), vec3(.83, .75, .68), strata) * (.93 + .14 * noise(W * 1.3 + vH));
    float wall = smoothstep(.62, .3, nz) * smoothstep(.1, .6, stone + steep * .5); col = mix(ph, rock, wall * .85); col *= mix(.62, 1.12, smoothstep(-.35, .85, lit)) * mix(.66, 1., smoothstep(.22, .86, sky)); col = mix(col, vec3(grey(col)), .12); if (uNight > .5) col *= .78;
  }
  float y = grey(col); col = mix(col, vec3(y) * vec3(1.03, 1., .96), uCalm * .55);
  float m = max(mk.r, max(mk.g, mk.b)); vec3 hue = mk.r > max(mk.g, mk.b) ? uPick : mk.g > mk.b ? uLeft : uRight; col = mix(col, y < .5 ? mix(hue * .4, hue, y * 2.) : mix(hue, mix(hue, vec3(1.), .8), y * 2. - 1.), m * .72);
  oC = vec4(mix(uHaze, col, rim * (1. - far * .85)), rim);
}`;

/** Copies the ground to the screen, with a thin edge and a soft shadow behind whatever stands in front, so that each needle comes away from the next. */
export const inkVS = `out vec2 vU; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vU = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
export const inkFS = `
in vec2 vU; uniform sampler2D uC, uD; uniform vec2 uRes, uNF, uFog; uniform vec3 uHaze, uSky; uniform float uW, uInkOn, uPx; layout(location=0) out vec4 oC;
float inv(vec2 u) { float z = texture(uD, u).r * 2. - 1.; return (uNF.y + uNF.x - z * (uNF.y - uNF.x)) / (2. * uNF.x * uNF.y); }      // 1 / distance: linear across any flat surface
void main() {
  vec4 q = texture(uC, vU); if (texture(uD, vU).r > .99999) { oC = vec4(q.rgb + (mix(uHaze, uSky, smoothstep(.5, 1., vU.y)) - uHaze) * (1. - q.a), 1.); return; }          // a: how much of the pixel is ground
  float w = inv(vU), d = 1. / w, e = 0., o = 0.; vec2 s = uW / uRes; float need = max(1.1, d * uPx * 5.);
  for (int i = 0; i < 4; i++) {
    vec2 r = (i == 0 ? vec2(1, 0) : i == 1 ? vec2(0, 1) : i == 2 ? vec2(.7, .7) : vec2(.7, -.7)) * s; e += smoothstep(need, need * 7., (2. * w - inv(vU + r) - inv(vU - r)) * d * d);
    o += smoothstep(.012, .16, (inv(vU + r * 4.) + inv(vU - r * 4.)) * d - 2.) * .5 + smoothstep(.012, .2, (inv(vU + r * 11.) + inv(vU - r * 11.)) * d - 2.) * .5;
  }
  float far = clamp((d - uFog.x) / uFog.y, 0., 1.), k = uInkOn * q.a * (1. - far * .8); vec3 c = q.rgb; c = mix(c, c * vec3(.46, .43, .52), min(o * .3, .85) * k); oC = vec4(mix(c, c * vec3(.36, .33, .38), min(e * .42, .72) * k), 1.);
}`;

/** Lines with a width in pixels: trails, outlines, railways, the chosen way. Parts behind rock are drawn as pale dashes. */
export const lineVS = `
layout(location=0) in vec2 aC; layout(location=1) in vec3 aA; layout(location=2) in vec3 aB; layout(location=3) in vec4 aS;   // corner; ends; distance along at both ends, style, spare
uniform mat4 uM; uniform vec3 uEye; uniform vec2 uRes; uniform vec4 uStyle[12]; uniform float uLift, uGrow, uMore, uDpr, uPx, uWide;                            // uWide: real width in metres, used when standing on the ground
flat out vec4 vE; flat out int vK; out vec2 vL; flat out float vLen; out float vR;
void main() {
  vec4 a = uM * vec4(aA + vec3(0, 0, uLift) - uEye, 1.), b = uM * vec4(aB + vec3(0, 0, uLift) - uEye, 1.); float n = .4, sa = aS.x, sb = aS.y;
  vK = int(aS.z); float w = uStyle[vK].a * uGrow; vE = vec4(0.); vLen = 0.; vR = 0.; vL = vec2(0.); gl_Position = vec4(2., 2., 2., 1.);
  if (w <= 0. || (a.w < n && b.w < n)) return;
  if (a.w < n) { float t = (n - a.w) / (b.w - a.w); a = mix(a, b, t); sa = mix(sa, sb, t); } else if (b.w < n) { float t = (n - b.w) / (a.w - b.w); b = mix(b, a, t); sb = mix(sb, sa, t); }
  vec2 p = a.xy / a.w * uRes * .5, q = b.xy / b.w * uRes * .5, d = q - p; float l = length(d); d = l > 1e-3 ? d / l : vec2(1, 0); float dd = aC.x < .5 ? a.w : b.w; vR = (w * .5 + uMore) * uDpr; if (uWide > 0.) vR = clamp(uWide * .5 / (dd * uPx), vR, 30. * uDpr) ; float h = vR + 1. + (vK == 3 ? 3.5 * uDpr : 0.);
  vL = vec2(mix(-h, l + h, aC.x), aC.y * h); vec2 s = p + d * vL.x + vec2(-d.y, d.x) * vL.y; vLen = l; vE = vec4(1. / a.w, 1. / b.w, sa / a.w, sb / b.w);
  gl_Position = vec4(s / (uRes * .5), 0., 1.);
}`;
export const lineFS = `
flat in vec4 vE; flat in int vK; in vec2 vL; flat in float vLen; in float vR;
uniform sampler2D uD; uniform vec2 uRes, uNF; uniform vec4 uStyle[12]; uniform vec4 uHalo; uniform float uPx, uDpr, uDim, uBias, uGhost, uArrow, uBehind; uniform vec3 uGrey, uTip; layout(location=0) out vec4 oC;
void main() {
  float t = clamp(vL.x / max(vLen, 1e-3), 0., 1.), iw = mix(vE.x, vE.y, t), d = 1. / iw, s = mix(vE.z, vE.w, t) * d;
  float z = texture(uD, gl_FragCoord.xy / uRes).r * 2. - 1., g = 2. * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)), bias = uBias + d * uPx * uDpr * 2.6, seen = 1. - smoothstep(bias, bias * 1.6 + .4, d - g);
  float off = length(vec2(max(0., max(-vL.x, vL.x - vLen)), vL.y)), a = clamp(vR + .5 - off, 0., 1.), u = exp2(floor(log2(max(d * uPx * uDpr, 1e-4) * 9.) + .5)), f = fract(s / u);
  bool halo = uHalo.a > 0.; vec3 c = uStyle[vK].rgb;
  if (vK == 4) { float m = d * uPx, w4 = u * .62; vec2 o4 = vec2((fract(s / w4) - .5) * w4 / m, vL.y); a = halo ? a * .5 : clamp(vR + .7 - length(o4), 0., 1.); }                                                       // faint: dots
  if (vK == 3 && !halo) a = max(a, clamp(vR + 3.5 * uDpr + .5 - abs(vL.y), 0., 1.) * smoothstep(1. / 7., 0., abs(fract(s / (u * 1.6)) - .5)) * step(0., vL.x) * step(vL.x, vLen));   // equipped: rungs
  if (vK == 7 || vK == 11) a *= step(.35, abs(fract(s / (u * 1.4)) - .5) * 2.);                                              // railway and limits: long dashes
  float ghost = halo ? 0. : uGhost * smoothstep(uBehind, uBehind * .6, d - g) * smoothstep(.6, .5, abs(fract(s / (u * 1.7)) - .5) * 2.) * clamp(vR * .62 + .5 - abs(vL.y), 0., 1.);                    // behind rock
  if (uArrow > 0.) { float m = d * uPx, w = u * 6., q = abs(fract((s + abs(vL.y) * m) / w) - .5) * w / m; c = mix(uTip, c, smoothstep(.8 * uDpr, 1.6 * uDpr, q)); }      // direction: small chevrons
  a *= mix(ghost, 1., seen); if (halo) { c = uHalo.rgb; a *= uHalo.a; } else c = mix(c, uGrey, uDim); a *= mix(1., .55, uDim); if (a < .01) discard; oC = vec4(c * a, a);
}`;

/** Buildings: plain blocks, lit like the ground. */
export const blockVS = `layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; uniform mat4 uM; uniform vec3 uEye; out vec3 vN; out vec3 vP; void main() { vN = aN; vP = aP - uEye; gl_Position = uM * vec4(vP, 1.); }`;
export const blockFS = `in vec3 vN; in vec3 vP; uniform vec3 uHaze, uSun, uWall[2], uRoof[2]; uniform vec2 uFog; layout(location=0) out vec4 oC;
void main() { float t = smoothstep(-.4, .9, dot(vN, uSun)), far = clamp((length(vP) - uFog.x) / uFog.y, 0., 1.); oC = vec4(mix(vN.z > .5 ? mix(uRoof[0], uRoof[1], t) : mix(uWall[0], uWall[1], t), uHaze, far * .85), 1.); }`;
