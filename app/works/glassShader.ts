// Ray tracer for the glass tower. Scene units are block widths, y is up, and
// the origin is the centre of the tower's base. The camera repeats the CSS
// transform in WorksTower.module.css, so the picture lines up exactly with the
// invisible buttons on top of it.

export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Shows the accumulated picture, with a little dither against banding */
export const DISPLAY = `#version 300 es
precision highp float;
uniform sampler2D uImage;
out vec4 color;
void main() {
  vec4 c = texelFetch(uImage, ivec2(gl_FragCoord.xy), 0);
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  c += (n - 0.5) / 255.0 * step(0.002, c.a + c.r + c.g + c.b);
  c = clamp(c, 0.0, 1.0);
  color = vec4(min(c.rgb, vec3(1.0)), c.a);
}`;

export const trace = (count: number) => `#version 300 es
precision highp float;
precision highp int;
#define COUNT ${count}

// Loop lengths are uniforms so that compilers do not unroll the loops, which
// can take Windows drivers long enough to lose the context
uniform int uCount;
uniform int uBounces;
uniform int uShadowRays;
uniform vec4 uBlocks[COUNT];  // centre, then 1 if the block is turned
uniform int uColors[COUNT];   // 0 red, 1 yellow, 2 green
uniform vec2 uSize;           // canvas, in device px
uniform vec2 uCenter;         // centre of the stage in the canvas, device px
uniform float uUnit;          // one block width, device px
uniform float uBase;          // tower base below the stage's centre, in units
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform uint uFrame;
uniform sampler2D uNumbers;   // 8 columns of numbers
uniform float uRows;
out vec4 fragColor;

const float IOR = 1.5;
const float BEVEL = 0.06;
const vec3 LIGHT = normalize(vec3(-0.12, 1.0, -0.52));
const vec3 HALF = vec3(0.49, 0.295, 1.49);

uint seed;
float rnd() {
  seed = seed * 747796405u + 2891336453u;
  uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  return float((w >> 22u) ^ w) / 4294967296.0;
}

vec3 halfSize(int i) { return uBlocks[i].w > 0.5 ? HALF.zyx : HALF; }

// How much light each colour of glass soaks up per unit of thickness
vec3 absorb(int i) {
  int c = uColors[i];
  if (c == 0) return vec3(0.02, 1.35, 1.2);
  if (c == 1) return vec3(0.0, 0.1, 1.9);
  return vec3(1.15, 0.08, 0.72);
}
vec3 tint(int i) {
  int c = uColors[i];
  if (c == 0) return vec3(1.0, 0.035, 0.03);
  if (c == 1) return vec3(1.0, 0.6, 0.02);
  return vec3(0.02, 0.6, 0.12);
}

bool slab(vec3 ro, vec3 inv, vec3 c, vec3 h, out float a, out float b) {
  vec3 m = (c - ro) * inv, k = abs(inv) * h;
  vec3 lo = m - k, hi = m + k;
  a = max(max(lo.x, lo.y), lo.z);
  b = min(min(hi.x, hi.y), hi.z);
  return b > max(a, 0.0);
}

bool inBounds(vec3 ro, vec3 inv) {
  float a, b;
  return slab(ro, inv, (uBoundsMin + uBoundsMax) * 0.5,
              (uBoundsMax - uBoundsMin) * 0.5, a, b);
}

vec3 safeInv(vec3 d) {
  return 1.0 / mix(d, vec3(1e-6), lessThan(abs(d), vec3(1e-6)));
}

int nearest(vec3 ro, vec3 rd, out float t) {
  vec3 inv = safeInv(rd);
  t = 1e9;
  int id = -1;
  if (!inBounds(ro, inv)) return id;
  for (int i = 0; i < uCount; i++) {
    float a, b;
    if (slab(ro, inv, uBlocks[i].xyz, halfSize(i), a, b) && a > 0.0 && a < t) {
      t = a;
      id = i;
    }
  }
  return id;
}

// Light left after passing straight through every block on the way
vec3 through(vec3 ro, vec3 rd) {
  vec3 inv = safeInv(rd), sum = vec3(0.0);
  if (!inBounds(ro, inv)) return vec3(1.0);
  for (int i = 0; i < uCount; i++) {
    float a, b;
    if (slab(ro, inv, uBlocks[i].xyz, halfSize(i), a, b))
      sum += absorb(i) * (b - max(a, 0.0)) * 0.95 + 0.16;
  }
  return exp(-sum);
}

// Outward normals: the flat face, and the same with rounded-off edges
void normals(int i, vec3 p, out vec3 flatN, out vec3 n) {
  vec3 q = p - uBlocks[i].xyz, h = halfSize(i);
  vec3 e = abs(q) - h;
  flatN = e.x > e.y && e.x > e.z ? vec3(sign(q.x), 0.0, 0.0)
        : e.y > e.z ? vec3(0.0, sign(q.y), 0.0) : vec3(0.0, 0.0, sign(q.z));
  vec3 r = max(e + BEVEL, 0.0);
  n = normalize(sign(q) * r * r + flatN * 1e-5);
}

float fresnel(float c) {
  return 0.04 + 0.96 * pow(clamp(1.0 - c, 0.0, 1.0), 5.0);
}

float panel(vec3 d, vec3 c, vec3 u, vec2 size, float soft) {
  float z = dot(d, c);
  if (z <= 0.0) return 0.0;
  vec3 v = cross(c, u);
  vec2 p = abs(vec2(dot(d, u), dot(d, v)) / z) - size;
  return smoothstep(soft, -soft, max(p.x, p.y));
}

// Photo studio: dim blue room, a big softbox behind and two strip lights
vec3 studio(vec3 d) {
  vec3 c = mix(vec3(0.05, 0.12, 0.23), vec3(0.4, 0.52, 0.68),
               smoothstep(-0.1, 0.9, d.y));
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), LIGHT));
  c += panel(d, LIGHT, u, vec2(0.75, 0.5), 0.06) * vec3(3.6, 3.5, 3.3);
  vec3 left = normalize(vec3(-0.9, 0.35, 0.45));
  c += panel(d, left, normalize(cross(vec3(0.0, 1.0, 0.0), left)), vec2(0.16, 0.8), 0.04) * 3.2;
  vec3 right = normalize(vec3(0.55, 0.3, 0.9));
  c += panel(d, right, normalize(cross(vec3(0.0, 1.0, 0.0), right)), vec2(0.22, 0.6), 0.1) * 1.3;
  return c;
}

// What a block's surface mirrors. The lamps are close by, so they slide across
// a flat face instead of lighting it evenly.
vec3 gleam(vec3 p, vec3 r) {
  vec3 d = normalize(vec3(r.x, abs(r.y) * 0.8, r.z) * 3.0 + vec3(p.x, p.y - 2.1, p.z) * 0.55);
  vec3 c = mix(vec3(0.25, 0.4, 0.6), vec3(1.0, 1.1, 1.2), smoothstep(0.0, 0.8, d.y));
  // Window-like lamps to the right and left, leaning a little
  vec3 a = normalize(vec3(0.5, 0.3, 0.8)), b = normalize(vec3(-0.95, 0.3, -0.1));
  vec3 ua = normalize(vec3(0.85, 0.28, -0.5)), ub = normalize(vec3(0.1, 0.3, 1.0));
  c += panel(d, a, normalize(ua - a * dot(ua, a)), vec2(0.075, 1.2), 0.05) * 3.6;
  c += panel(d, b, normalize(ub - b * dot(ub, b)), vec2(0.075, 1.2), 0.05) * 4.0;
  return c + panel(d, LIGHT, normalize(cross(vec3(0.0, 1.0, 0.0), LIGHT)), vec2(0.7, 0.45), 0.2) * 1.8;
}

vec3 lightDir() {
  float r = sqrt(rnd()) * 0.085, a = rnd() * 6.2831853;
  return normalize(LIGHT + vec3(cos(a) * r, 0.0, sin(a) * r));
}

float pool(vec3 p) {
  float r = length(p.xz - vec2(0.5, 0.6));
  return exp(-r * r / 15.0);
}

vec3 backdrop(vec3 ro, vec3 rd) {
  if (rd.y > -1e-3) return studio(rd);
  vec3 p = ro - rd * (ro.y / rd.y);
  return vec3(0.05, 0.14, 0.28)
    + pool(p) * vec3(1.25, 1.3, 1.35) * through(p + vec3(0.0, 1e-3, 0.0), LIGHT);
}

// The number sandblasted into the end of a block: x sharp, y blurred
vec2 etched(int i, vec3 p, vec3 flatN) {
  vec3 q = p - uBlocks[i].xyz;
  bool turned = uBlocks[i].w > 0.5;
  if (turned ? flatN.x > -0.5 : flatN.z < 0.5) return vec2(0.0);
  vec2 uv = vec2(turned ? q.z / 0.98 : q.x / 0.98, -q.y / 0.59) + 0.5;
  vec2 cell = vec2(i % 8, i / 8), grid = vec2(8.0, uRows);
  return vec2(textureLod(uNumbers, (cell + clamp(uv, 0.01, 0.99)) / grid, 0.0).r,
              textureLod(uNumbers, (cell + clamp(uv - vec2(0.015, 0.035), 0.04, 0.96)) / grid, 3.0).r);
}

vec3 glass(vec3 ro, vec3 rd, int id, float t) {
  vec3 L = vec3(0.0), thr = vec3(1.0);
  bool inside = false;
  for (int k = 0; k < uBounces; k++) {
    if (!inside) {
      if (k > 0) id = nearest(ro, rd, t);
      if (id < 0) return L + thr * backdrop(ro, rd);
      vec3 p = ro + rd * t, f, n;
      normals(id, p, f, n);
      if (dot(n, rd) > -0.02) n = f;
      vec2 e = etched(id, p, f);
      L += thr * e.x * vec3(0.93, 0.95, 0.97) * 0.95;
      thr *= (1.0 - e.x * 0.95) * (1.0 - 0.55 * e.y * (1.0 - e.x));
      float F = fresnel(-dot(n, rd));
      vec3 r = reflect(rd, n);
      bool blocked = through(p + f * 1e-3, r).b < 0.9;
      L += thr * F * (blocked ? tint(id) * 0.2 + 0.05 : gleam(p, r));
      thr *= 1.0 - F;
      rd = refract(rd, n, 1.0 / IOR);
      ro = p - f * 5e-4;
      inside = true;
    } else {
      float a, b;
      slab(ro, safeInv(rd), uBlocks[id].xyz, halfSize(id), a, b);
      b = max(b, 0.0);
      vec3 p = ro + rd * b, f, n;
      normals(id, p, f, n);
      if (dot(n, rd) < 0.02) n = f;
      // Light scattered within the glass keeps deep colour from going black
      L += thr * tint(id) * 0.1 * (1.0 - exp(-b * 0.6));
      thr *= exp(-absorb(id) * b);
      float e = etched(id, p, f).x;
      L += thr * e * 0.5;
      thr *= 1.0 - e * 0.7;
      vec3 o = refract(rd, -n, IOR);
      if (dot(o, o) < 0.5 || dot(o, f) <= 0.0) {
        rd = normalize(reflect(rd, f));
        ro = p - f * 5e-4;
      } else {
        thr *= 1.0 - fresnel(dot(o, n));
        rd = o;
        ro = p + f * 5e-4;
        inside = false;
      }
    }
    if (max(thr.r, max(thr.g, thr.b)) < 0.01) return L;
  }
  return L + thr * 0.3;
}

vec3 display(vec3 c) {
  c *= 1.2;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

void main() {
  seed = uint(gl_FragCoord.x) * 1973u + uint(gl_FragCoord.y) * 9277u + uFrame * 26699u;
  rnd(); rnd();
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) + vec2(rnd(), rnd()) - 0.5;

  // perspective: 22 units; rotateX(-16deg) rotateY(40deg), undone
  vec2 s = (px - uCenter) / uUnit;
  vec3 ro = vec3(0.0, -uBase, 22.0), rd = normalize(vec3(s, -22.0));
  float ca = cos(radians(-16.0)), sa = sin(radians(-16.0));
  float cb = cos(radians(40.0)), sb = sin(radians(40.0));
  mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, ca, -sa, 0.0, sa, ca);
  mat3 ry = mat3(cb, 0.0, sb, 0.0, 1.0, 0.0, -sb, 0.0, cb);
  ro = ry * rx * ro; rd = ry * rx * rd;
  ro.y = -ro.y; rd.y = -rd.y;

  float t;
  int id = nearest(ro, rd, t);

  // The floor is the page itself: alpha darkens it, colour adds light
  vec4 ground = vec4(0.0);
  float mirror = 0.0;
  bool direct = id >= 0;
  if (!direct) {
    fragColor = ground;
    if (rd.y > -1e-3) return;
    vec2 edge = min(px, uSize - px) / uUnit;
    float fade = smoothstep(0.0, 1.3, edge.x) * smoothstep(0.0, 0.9, edge.y);
    if (fade <= 0.0) return;
    vec3 p = ro - rd * (ro.y / rd.y);
    p.y = 1e-3;

    vec3 T = vec3(0.0);
    float open = 0.0;
    for (int i = 0; i < uShadowRays * 2; i++) {
      bool sun = i < uShadowRays;
      float z = sqrt(rnd()), r = sqrt(1.0 - z * z), a = rnd() * 6.2831853;
      vec3 c = through(p, sun ? lightDir() : vec3(cos(a) * r, z, sin(a) * r)) / float(uShadowRays);
      if (sun) T += c;
      else open += dot(c, vec3(1.0 / 3.0));
    }
    float light = pool(p) * fade;
    float lum = dot(T, vec3(0.3, 0.5, 0.2));
    ground.rgb = light * 0.15 * vec3(0.75, 0.9, 1.0) * lum * open;
    // Coloured light the glass lets through
    ground.rgb += light * 0.75 * max(T - min(T.r, min(T.g, T.b)), 0.0) * mix(0.6, 1.0, open);
    ground.a = fade * 0.8 * (1.0 - (0.45 + 0.55 * lum) * mix(0.35, 1.0, open));

    // Polished floor: a faint, slightly blurred reflection of the tower
    vec3 m = normalize(vec3((rnd() - 0.5) * 0.035, 1.0, (rnd() - 0.5) * 0.035));
    mirror = fade * (0.05 + fresnel(-rd.y));
    ro = p;
    rd = reflect(rd, m);
    id = nearest(ro, rd, t);
    mirror *= exp(-(p.y + rd.y * t) * 0.5);
  }
  vec3 c = id >= 0 ? glass(ro, rd, id, t) : vec3(0.0);
  fragColor = direct ? vec4(display(c), 1.0)
    : vec4(pow(clamp(ground.rgb + mirror * c, 0.0, 1.0), vec3(1.0 / 1.5)), ground.a);
}`;
