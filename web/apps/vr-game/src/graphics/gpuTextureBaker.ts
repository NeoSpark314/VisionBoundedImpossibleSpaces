import * as THREE from "three";

export interface BakedPbrTextures {
  readonly map: THREE.Texture;
  readonly normalMap: THREE.Texture;
  readonly roughnessMap?: THREE.Texture;
}

export interface BakeOptions {
  readonly size?: number;
  /** Bake into this layer of the shared stone arrays. */
  readonly layer?: number;
  /** Also write the roughness, which the normal map's alpha always holds, to a map of its own. */
  readonly roughnessMap?: boolean;
}

export interface MicroStoneRecipe {
  readonly kind: "micro_stone";
  readonly seed: number;
  readonly baseRgb: readonly [number, number, number];
  /** Strength of glossy mineral runoff. */
  readonly damp: number;
  readonly roughnessBase: number;
  readonly normalStrength: number;
}

export interface MortarBedRecipe {
  readonly kind: "mortar_bed";
  readonly seed: number;
  readonly normalStrength: number;
}

export interface MasonryGridRecipe {
  readonly kind: "masonry_grid";
  readonly seed: number;
  readonly rows: number;
  readonly cols: number;
  readonly baseRgb: readonly [number, number, number];
  readonly mortarRgb: readonly [number, number, number];
  readonly mossAmount: number;
  readonly crackIntensity: number;
  readonly roughnessBase: number;
  readonly normalStrength: number;
}

export interface TimberWoodRecipe {
  readonly kind: "timber_wood";
  readonly seed: number;
  readonly normalStrength: number;
}

/** Small repeating tile of fine detail. It is laid over the large stone and iron maps up close. */
export interface FineDetailRecipe {
  readonly kind: "fine_stone" | "fine_iron" | "fine_rust";
  readonly seed: number;
  readonly normalStrength: number;
}

export type ProceduralTextureRecipe =
  | FineDetailRecipe
  | MicroStoneRecipe
  | MortarBedRecipe
  | MasonryGridRecipe
  | TimberWoodRecipe
  | { readonly kind: "forged_iron"; readonly seed: number; readonly normalStrength: number };

/** How many fine tiles fit into one repeat of the large maps. */
export const FINE_REPEATS = 6;

const FULLSCREEN_VERT = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const NOISE_GLSL = /* glsl */ `
precision highp float;
varying vec2 vUv;

float hash2(vec2 p, float seed) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + seed * 0.0137);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// Mobile GPUs may round mod(n, n) up to n instead of 0, which leaves a hard seam where the texture
// repeats. Taking the remainder half a cell further in keeps every lattice index exact.
vec2 wrapCell(vec2 cell, vec2 period) {
  return floor(mod(cell + 0.5, period));
}

float periodicNoise(vec2 uv, vec2 period, float seed) {
  vec2 g = uv * period;
  vec2 i = floor(g);
  vec2 f = fract(g);
  vec2 s = f * f * (3.0 - 2.0 * f);
  vec2 i0 = wrapCell(i, period);
  vec2 i1 = wrapCell(i + 1.0, period);
  float a = hash2(vec2(i0.x, i0.y), seed);
  float b = hash2(vec2(i1.x, i0.y), seed);
  float c = hash2(vec2(i0.x, i1.y), seed);
  float d = hash2(vec2(i1.x, i1.y), seed);
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
}

float periodicFbm3(vec2 uv, vec2 baseP, float seed) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  vec2 p = baseP;
  for (int i = 0; i < 3; i++) {
    sum += amp * periodicNoise(uv, p, seed + float(i) * 31.0);
    norm += amp;
    amp *= 0.5;
    p *= 2.0;
  }
  return sum / norm;
}

// Nearest cell of a jittered lattice: offset to its center in xy, a random value in z, and the
// margin to the next cell in w.
vec4 periodicCell(vec2 uv, vec2 period, float seed) {
  vec2 g = uv * period, i = floor(g), f = fract(g);
  float d1 = 9.0, d2 = 9.0;
  vec3 best = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 id = wrapCell(i + o, period);
    vec2 r = f - o - vec2(hash2(id, seed), hash2(id, seed + 41.0));
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; best = vec3(r, hash2(id, seed + 83.0)); }
    else d2 = min(d2, d);
  }
  return vec4(best, sqrt(d2) - sqrt(d1));
}

float periodicFbm4(vec2 uv, vec2 baseP, float seed) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  vec2 p = baseP;
  for (int i = 0; i < 4; i++) {
    sum += amp * periodicNoise(uv, p, seed + float(i) * 31.0);
    norm += amp;
    amp *= 0.5;
    p *= 2.0;
  }
  return sum / norm;
}
`;

// Detail of 0.3 to 5 mm on a tile of about 13 cm. Returns height, tint and roughness around zero.
const FINE_GLSL = /* glsl */ `
vec3 fineStone(vec2 uv, float seed) {
  float drift = periodicFbm3(uv, vec2(7.0), seed + 5.0) - 0.5;
  float grit = periodicFbm3(uv, vec2(38.0), seed + 11.0) - 0.5;
  // Mineral grains, each with its own tilt and shade.
  vec4 grain = periodicCell(uv + 0.006 * grit, vec2(83.0), seed + 23.0);
  float tilt = dot(grain.xy, vec2(cos(grain.z * 6.2832), sin(grain.z * 6.2832)));
  float fleck = smoothstep(0.90, 0.96, grain.z) - smoothstep(0.10, 0.04, grain.z);
  // Open pores, more of them in some places than in others.
  vec4 pore = periodicCell(uv + 0.012 * grit, vec2(21.0), seed + 47.0);
  float pit = smoothstep(0.30, 0.10, length(pore.xy) + 0.35 * grit) * step(0.52 - 0.9 * drift, pore.z);
  vec4 prick = periodicCell(uv, vec2(57.0), seed + 71.0);
  pit = max(pit, 0.6 * smoothstep(0.30, 0.08, length(prick.xy)) * step(0.72, prick.z));
  // Hairline cracks that come and go.
  float line = abs(periodicFbm3(uv + 0.02 * grit, vec2(5.0, 4.0), seed + 97.0) - 0.5);
  float crack = smoothstep(0.011, 0.002, line) * smoothstep(0.02, 0.14, drift + 0.05);
  return vec3(0.34 * grit + 0.16 * tilt - 0.42 * pit - 0.30 * crack,
    0.55 * grit + 0.22 * (grain.z - 0.5) + 0.34 * fleck - 0.60 * pit - 0.55 * crack,
    0.30 * grit + 0.35 * pit - 0.45 * max(fleck, 0.0));
}

// Straight scratches: one short line in some cells of a turned lattice.
float scratches(vec2 uv, vec2 period, float seed) {
  vec2 g = uv * period, cell = floor(g), f = fract(g) - 0.5;
  vec2 id = wrapCell(cell, period);
  float turn = (hash2(id, seed) - 0.5) * 0.5;
  float across = abs(f.y + turn * f.x + 0.5 * (hash2(id, seed + 7.0) - 0.5));
  float reach = 0.46 * hash2(id, seed + 13.0);
  return smoothstep(0.05, 0.015, across) * smoothstep(reach, reach * 0.6, abs(f.x)) * step(0.55, hash2(id, seed + 19.0));
}

// Rust is 0 on bare metal and 1 on scale. Bare metal is scratched, rust is pitted and flaky.
vec3 fineIron(vec2 uv, float seed, float rust) {
  float skin = periodicFbm3(uv, vec2(44.0), seed + 11.0) - 0.5;
  float drift = periodicFbm3(uv, vec2(6.0), seed + 17.0) - 0.5;
  vec4 pock = periodicCell(uv + 0.014 * skin, vec2(33.0), seed + 29.0);
  float pit = smoothstep(0.34, 0.06, length(pock.xy) + 0.6 * skin) * step(0.90 - 0.35 * rust - 0.8 * drift, pock.z);
  // Flakes of scale with broken rims.
  float flake = periodicFbm3(uv + 0.02 * skin, vec2(15.0), seed + 41.0);
  float lift = smoothstep(0.50, 0.53, flake), rim = lift * smoothstep(0.60, 0.53, flake);
  float cut = max(scratches(uv, vec2(5.0, 29.0), seed + 53.0), scratches(vec2(uv.y, uv.x + uv.y), vec2(4.0, 23.0), seed + 61.0));
  cut *= 1.0 - 0.75 * rust;
  return vec3(0.20 * skin - 0.24 * pit + rust * (0.16 * lift + 0.08 * rim) - 0.16 * cut,
    0.45 * skin - 0.45 * pit + rust * (0.30 * rim - 0.16 * lift) + 0.60 * cut,
    0.25 * skin + 0.40 * pit + 0.15 * rust * lift - 0.55 * cut);
}
`;

// Height(R), roughness(G) and tint(B), each around 0.5. There is no color pass.
const fineFrag = (sample: string) => /* glsl */ `
${NOISE_GLSL}
${FINE_GLSL}
uniform float uSeed;
void main() {
  vec3 f = ${sample};
  gl_FragColor = vec4(0.5 + 0.5 * f.x, 0.5 + 0.5 * f.z, clamp(0.5 + 0.5 * f.y, 0.0, 1.0), 1.0);
}
`;

// Mode 0 = Albedo (sRGB), Mode 1 = Height(R) + Roughness(G)
const MICRO_STONE_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uMode;
uniform float uSeed;
uniform vec3 uBaseRgb;
uniform float uMoss;
uniform float uRoughBase;

void main() {
  vec2 uv = vUv;
  float macro = periodicFbm3(uv, vec2(6.0, 6.0), uSeed + 7.0);
  float medium = periodicFbm3(uv, vec2(20.0, 20.0), uSeed + 31.0);
  float fine = periodicFbm3(uv, vec2(64.0, 64.0), uSeed + 73.0);
  float ultra = periodicNoise(uv, vec2(192.0, 192.0), uSeed + 97.0);
  float strata = periodicFbm3(uv, vec2(5.0, 32.0), uSeed + 113.0);
  float chisel = periodicFbm3(vec2(uv.x + uv.y, uv.y), vec2(48.0, 16.0), uSeed + 157.0);

  float pitRaw = periodicNoise(uv, vec2(48.0, 48.0), uSeed + 199.0);
  float pit = pitRaw < 0.14 ? (0.14 - pitRaw) / 0.14 : 0.0;
  float microPitRaw = periodicNoise(uv, vec2(128.0, 128.0), uSeed + 223.0);
  float microPit = microPitRaw < 0.11 ? (0.11 - microPitRaw) / 0.11 : 0.0;

  float cleavage = periodicFbm3(uv + vec2(0.04 * medium, 0.02 * fine), vec2(9.0, 12.0), uSeed + 317.0);
  float cleft = abs(cleavage - 0.43 + 0.12 * (fine - 0.5));
  float vein = 1.0 - smoothstep(0.0, 0.021, cleft);
  float tooth = periodicNoise(uv, vec2(384.0), uSeed + 287.0);
  // Broken quarry faces are made of small tilted planes with ragged ridges between them.
  vec2 bent = uv + 0.03 * vec2(medium - 0.5, periodicFbm3(uv, vec2(20.0), uSeed + 401.0) - 0.5);
  vec4 plane = periodicCell(bent, vec2(11.0, 13.0), uSeed + 421.0);
  vec4 flake = periodicCell(bent + 0.012 * (fine - 0.5), vec2(37.0, 41.0), uSeed + 463.0);
  float cleaved = dot(plane.xy, vec2(cos(plane.z * 6.2832), sin(plane.z * 6.2832))) * 0.15
    + dot(flake.xy, vec2(cos(flake.z * 6.2832), sin(flake.z * 6.2832))) * 0.07;
  float ridge = 1.0 - smoothstep(0.0, 0.12, plane.w);
  float h = 0.55 + cleaved + (tooth - 0.5) * 0.06 - vein * 0.052
    + (macro - 0.5) * 0.10
    + (medium - 0.5) * 0.12
    + (fine - 0.5) * 0.08
    + (ultra - 0.5) * 0.04
    + (strata - 0.5) * 0.06
    + (chisel - 0.5) * 0.05
    - pit * 0.16
    - microPit * 0.09;

  vec3 col = uBaseRgb
    + vec3(69.0, 64.0, 58.0) * (macro - 0.5)
    + vec3(36.0, 33.0, 31.0) * (medium - 0.5)
    + vec3(28.0, 26.0, 24.5) * (fine - 0.5)
    + vec3(19.0, 17.0, 15.0) * (ultra - 0.5)
    + vec3(11.0, 10.0, 9.0) * (strata - 0.5)
    - vec3(22.0, 21.0, 19.0) * pit
    - vec3(24.0, 22.0, 20.0) * microPit
    - vec3(26.0) * vein + vec3(31.0) * (tooth - 0.5)
    + vec3(26.0, 25.0, 23.0) * cleaved * 4.0 + vec3(15.0, 14.0, 12.0) * ridge * fine;

  float rough = uRoughBase + (fine - 0.5) * 0.10 + (ultra - 0.5) * 0.04 + pit * 0.08;

  if (uMoss > 0.001) {
    // Mineral runoff leaves thin broken streaks with a wet sheen.
    float runoff = periodicFbm4(uv + vec2(0.05 * (macro - 0.5), 0.0), vec2(15.0, 2.0), uSeed + 251.0);
    float wet = smoothstep(0.71 - uMoss * 0.28, 0.82 - uMoss * 0.18, runoff + 0.2 * (medium - 0.5) + 0.12 * (fine - 0.5));
    col *= 1.0 - 0.3 * wet;
    rough = mix(rough, 0.30 + fine * 0.34, wet);
  }

  if (uMode < 0.5) {
    // Alpha holds tufts and crumbs. The stone shader uses them to break up moss and worn edges.
    float tuft = 0.5 + (periodicFbm3(uv, vec2(26.0), uSeed + 509.0) - 0.5) * 1.2
      + (periodicFbm3(uv, vec2(120.0), uSeed + 541.0) - 0.5) * 1.3;
    gl_FragColor = vec4(pow(clamp(col / 255.0, 0.0, 1.0), vec3(2.2)), clamp(tuft, 0.0, 1.0));
  } else {
    gl_FragColor = vec4(clamp(h, 0.0, 1.0), clamp(rough, 0.16, 0.98), 0.0, 1.0);
  }
}
`;

const MORTAR_BED_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uMode;
uniform float uSeed;

void main() {
  vec2 uv = vUv;
  float coarse = periodicFbm3(uv, vec2(14.0, 14.0), uSeed);
  float grit = periodicFbm3(uv, vec2(64.0, 64.0), uSeed + 47.0);
  float sand = periodicNoise(uv, vec2(192.0, 192.0), uSeed + 89.0);
  float dust = periodicNoise(uv, vec2(420.0), uSeed + 173.0);
  // Crumbly lime mortar with small stones showing through.
  vec4 pebble = periodicCell(uv + 0.008 * (grit - 0.5), vec2(44.0), uSeed + 131.0);
  float stone = step(0.62, pebble.z) * (1.0 - smoothstep(0.16, 0.34, length(pebble.xy)));
  float h = 0.36 + (coarse - 0.5) * 0.22 + (grit - 0.5) * 0.24 + (sand - 0.5) * 0.10 + (dust - 0.5) * 0.08 + stone * 0.16;
  float base = 57.0 + (coarse - 0.5) * 34.0 + (grit - 0.5) * 52.0 + (sand - 0.5) * 34.0 + (dust - 0.5) * 36.0 + stone * 19.0;
  vec3 col = vec3(base + 2.0, base, base - 4.0);

  if (uMode < 0.5) {
    gl_FragColor = vec4(pow(clamp(col / 255.0, 0.0, 1.0), vec3(2.2)), 1.0);
  } else {
    gl_FragColor = vec4(clamp(h, 0.0, 1.0), 0.96, 0.0, 1.0);
  }
}
`;

const MASONRY_GRID_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uMode;
uniform float uSeed;
uniform float uRows;
uniform float uCols;
uniform vec3 uBaseRgb;
uniform vec3 uMortarRgb;
uniform float uMoss;
uniform float uCrack;
uniform float uRoughBase;

void main() {
  vec2 uv = vUv;
  float rowF = uv.y * uRows;
  float row = wrapCell(vec2(floor(rowF)), vec2(uRows)).x;
  float localY = fract(rowF);
  float xShift = step(0.5, fract(row * 0.5 + 0.25)) * 0.5;

  float colF = uv.x * uCols + xShift;
  float colIdx = wrapCell(vec2(floor(colF)), vec2(uCols)).x;
  float localX = fract(colF);

  float wobbleX = (periodicFbm3(uv, vec2(10.0, 10.0), uSeed + 19.0) - 0.5) * 0.011;
  float wobbleY = (periodicFbm3(uv, vec2(10.0, 10.0), uSeed + 37.0) - 0.5) * 0.015;
  float edgeY = min(localY, 1.0 - localY) + wobbleY;
  float edgeX = min(localX, 1.0 - localX) + wobbleX;

  float mortarY = 0.030;
  float mortarX = 0.020;
  bool inMortar = edgeY < mortarY || edgeX < mortarX;
  float bevelY = clamp((edgeY - mortarY) / 0.06, 0.0, 1.0);
  float bevelX = clamp((edgeX - mortarX) / 0.045, 0.0, 1.0);
  float bevel = min(bevelX, bevelY);
  float smoothBevel = bevel * bevel * (3.0 - 2.0 * bevel);

  float tintL = (hash2(vec2(colIdx, row), uSeed) - 0.5) * 20.0;
  float tintWarm = (hash2(vec2(colIdx, row), uSeed + 13.0) - 0.5) * 9.0;
  float macro = periodicFbm3(uv, vec2(5.0, 5.0), uSeed + 7.0);
  float medium = periodicFbm3(uv, vec2(20.0, 20.0), uSeed + 53.0);
  float fine = periodicFbm3(uv, vec2(72.0, 72.0), uSeed + 97.0);
  float strata = periodicFbm3(uv, vec2(4.0, 26.0), uSeed + 173.0);

  float h = inMortar
    ? 0.22 + medium * 0.06
    : 0.48 + smoothBevel * 0.26 + (macro - 0.5) * 0.09 + (medium - 0.5) * 0.09 + (fine - 0.5) * 0.05 + (strata - 0.5) * 0.04;

  float jointAo = inMortar ? 1.0 : 0.88 + 0.12 * smoothBevel;
  vec3 rgb = inMortar
    ? uMortarRgb + vec3((medium - 0.5) * 14.0)
    : (uBaseRgb
      + vec3(tintL + tintWarm, tintL, tintL - tintWarm * 0.5)
      + vec3(18.0, 16.0, 16.0) * (macro - 0.5)
      + vec3(15.0, 14.0, 13.0) * (medium - 0.5)
      + vec3(10.0, 9.0, 8.0) * (strata - 0.5)) * jointAo;

  float rough = uRoughBase + (inMortar ? 0.06 : (fine - 0.5) * 0.09);

  if (uCrack > 0.001 && !inMortar) {
    float blockRoll = hash2(vec2(colIdx, row), uSeed + 701.0);
    if (blockRoll < 0.42 * uCrack) {
      float cx0 = 0.2 + hash2(vec2(colIdx, row), uSeed + 709.0) * 0.6;
      float cy0 = 0.2 + hash2(vec2(colIdx, row), uSeed + 719.0) * 0.6;
      float ang = (hash2(vec2(colIdx, row), uSeed + 727.0) - 0.5) * 2.4;
      float dx = localX - cx0;
      float dy = localY - cy0;
      float along = dx * cos(ang) + dy * sin(ang);
      float perp = -dx * sin(ang) + dy * cos(ang);
      float jag = (periodicNoise(uv, vec2(36.0, 36.0), uSeed + 733.0) - 0.5) * 0.055;
      float distLine = abs(perp + jag);
      float halfLen = 0.24 + hash2(vec2(colIdx, row), uSeed + 739.0) * 0.24;
      float endTaper = max(0.0, 1.0 - abs(along) / halfLen);
      float crackHalfW = 0.013 * endTaper;
      if (crackHalfW > 0.002 && distLine < crackHalfW) {
        float depth = (1.0 - distLine / crackHalfW) * endTaper;
        float smoothD = depth * depth * (3.0 - 2.0 * depth);
        h = max(0.24, h - smoothD * 0.22);
        rgb *= 1.0 - smoothD * 0.34;
        rough = min(0.98, rough + smoothD * 0.08);
      }
    }
  }

  if (uMoss > 0.001) {
    float patchN = periodicFbm4(uv, vec2(3.0, 3.0), uSeed + 211.0);
    float threshold = 0.71 - uMoss * 0.20 - (inMortar ? 0.10 : 0.0);
    float mossMask = clamp((patchN - threshold) / 0.22, 0.0, 1.0);
    float mMix = mossMask * (inMortar ? 0.68 : 0.35);
    vec3 mossCol = vec3(52.0 + fine * 14.0, 68.0 + medium * 18.0, 46.0 + fine * 12.0);
    rgb = mix(rgb, mossCol, mMix);
    rough = min(0.98, rough + mMix * 0.06);
  }

  if (uMode < 0.5) {
    gl_FragColor = vec4(pow(clamp(rgb / 255.0, 0.0, 1.0), vec3(2.2)), 1.0);
  } else {
    gl_FragColor = vec4(clamp(h, 0.0, 1.0), clamp(rough, 0.16, 0.98), 0.0, 1.0);
  }
}
`;

const FORGED_IRON_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uMode;
uniform float uSeed;
uniform float uPores;
void main() {
  float scale = periodicFbm3(vUv, vec2(17.0), uSeed);
  float tooth = periodicFbm3(vUv, vec2(103.0), uSeed + 74.0);
  float pores = periodicNoise(vUv, vec2(372.0), uSeed + 131.0);
  // Overlapping hammer strikes about 2 cm wide, each a shallow dish with a raised lip.
  vec4 blow = periodicCell(vUv + 0.006 * (tooth - 0.5), vec2(46.0), uSeed + 211.0);
  float dish = min(1.0, dot(blow.xy, blow.xy) * 1.7);
  // Rust starts in pits and spreads as mottled brown scale.
  float oxide = smoothstep(0.40, 0.68, scale + 0.45 * (tooth - 0.5) + 0.18 * (pores - 0.5));
  float bloom = smoothstep(0.60, 0.80, scale + 0.6 * (tooth - 0.5));
  float worn = 0.70 + 0.34 * dish + 0.26 * (tooth - 0.5) + 0.3 * (pores - 0.5) + 0.14 * (blow.z - 0.5);
  vec3 iron = mix(vec3(0.255, 0.25, 0.25), vec3(0.285, 0.215, 0.17), oxide);
  iron = mix(iron, vec3(0.33, 0.215, 0.145), bloom * 0.7) * worn;
  float h = 0.30 + 0.055 * dish + 0.05 * scale + 0.075 * tooth * (0.4 + oxide) + 0.05 * uPores * pores;
  float rough = 0.42 + oxide * 0.30 + bloom * 0.12 + 0.14 * tooth;
  gl_FragColor = uMode < 0.5 ? vec4(pow(iron, vec3(2.2)), 1.0) : vec4(h, clamp(rough, 0.2, 0.98), 0.0, 1.0);
}
`;

const TIMBER_WOOD_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform float uMode;
uniform float uSeed;

// Long drying cracks that wander with the grain. Returns the depth of the nearest one.
float checks(vec2 g, vec2 period, float width, float seed) {
  float line = abs(periodicNoise(g, period, seed) - 0.5);
  float run = smoothstep(0.38, 0.56, periodicNoise(g, vec2(period.x, period.y * 2.0), seed + 29.0));
  return (1.0 - smoothstep(0.0, width, line)) * run;
}

void main() {
  vec2 uv = vUv;
  float warp = periodicFbm3(uv, vec2(5.0, 2.0), uSeed);
  // One knot per repeat, with the grain flowing around it.
  vec2 knot = (fract(uv + vec2(0.23, 0.12)) - 0.5) * vec2(17.0, 15.0);
  float away = length(knot);
  float burl = exp(-away * away * 0.5);
  vec2 grain = uv + vec2(0.05 * (warp - 0.5) + 0.05 * burl * sign(knot.x) * min(1.0, abs(knot.x)), 0.0);
  float ring = sin((grain.x * 31.0 + warp * 2.6) * 6.2831853) * 0.5 + 0.5;
  float swirl = sin(away * 13.0 + warp * 5.0) * 0.5 + 0.5;
  ring = mix(ring * ring, swirl, smoothstep(1.35, 0.7, away));
  float fiber = periodicFbm3(grain, vec2(129.0, 6.0), uSeed + 17.0);
  float fine = periodicNoise(grain, vec2(391.0, 24.0), uSeed + 53.0);
  float split = max(checks(grain, vec2(13.0, 1.0), 0.034, uSeed + 91.0),
    0.7 * checks(grain, vec2(31.0, 3.0), 0.055, uSeed + 137.0));
  float heart = smoothstep(0.62, 0.28, away);
  // Shallow scallops left by the adze run across the beam.
  float adze = periodicFbm3(uv, vec2(3.0, 11.0), uSeed + 173.0);
  float h = 0.36 + ring * 0.035 + fiber * 0.13 + fine * 0.04 + adze * 0.13 - split * 0.24 - heart * 0.05;
  float lightness = 0.36 + (0.5 - ring) * 0.20 + fiber * 0.44 + fine * 0.20 + (adze - 0.5) * 0.30;
  // Handled ridges bleach grey-brown while the hollows stay dark and warm.
  vec3 tone = mix(vec3(77.0, 60.0, 46.0), vec3(90.0, 80.0, 68.0), smoothstep(0.35, 0.75, fiber + 0.4 * (adze - 0.5)));
  vec3 col = tone * lightness * (1.0 - split * 0.78) * (1.0 - burl * 0.25 - heart * 0.35);

  if (uMode < 0.5) {
    gl_FragColor = vec4(pow(clamp(col / 255.0, 0.0, 1.0), vec3(2.2)), 1.0);
  } else {
    gl_FragColor = vec4(clamp(h, 0.0, 1.0), 0.76 + split * 0.2 - ring * 0.05, 0.0, 1.0);
  }
}
`;

const SOBEL_NORMAL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uHeightTex;
uniform float uTexel;
uniform float uStrength;
uniform float uTint;

float sampleSmoothH(vec2 uv) {
  float t = uTexel;
  float c = texture2D(uHeightTex, uv).r * 4.0;
  float e = (
    texture2D(uHeightTex, uv + vec2(-t, 0.0)).r +
    texture2D(uHeightTex, uv + vec2( t, 0.0)).r +
    texture2D(uHeightTex, uv + vec2(0.0, -t)).r +
    texture2D(uHeightTex, uv + vec2(0.0,  t)).r
  ) * 2.0;
  float k = (
    texture2D(uHeightTex, uv + vec2(-t, -t)).r +
    texture2D(uHeightTex, uv + vec2( t, -t)).r +
    texture2D(uHeightTex, uv + vec2(-t,  t)).r +
    texture2D(uHeightTex, uv + vec2( t,  t)).r
  );
  return (c + e + k) / 16.0;
}

void main() {
  float s = uTexel * 1.5;
  float tl = sampleSmoothH(vUv + vec2(-s,  s));
  float tc = sampleSmoothH(vUv + vec2(0.0, s));
  float tr = sampleSmoothH(vUv + vec2( s,  s));
  float ml = sampleSmoothH(vUv + vec2(-s, 0.0));
  float mr = sampleSmoothH(vUv + vec2( s, 0.0));
  float bl = sampleSmoothH(vUv + vec2(-s, -s));
  float bc = sampleSmoothH(vUv + vec2(0.0, -s));
  float br = sampleSmoothH(vUv + vec2( s, -s));

  float dX = (tr + 2.0 * mr + br - (tl + 2.0 * ml + bl)) * uStrength;
  float dY = (tl + 2.0 * tc + tr - (bl + 2.0 * bc + br)) * uStrength;
  vec3 n = normalize(vec3(-dX, -dY, 1.0));
  vec4 source = texture2D(uHeightTex, vUv);
  // A fine tile keeps its tint where other maps keep the normal's z.
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, mix(n.z * 0.5 + 0.5, source.b, uTint), source.g);
}
`;

const EXTRACT_ROUGHNESS_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uHeightTex;
void main() {
  float r = texture2D(uHeightTex, vUv).g;
  gl_FragColor = vec4(r, r, r, 1.0);
}
`;

/**
 * Hardware-accelerated WebGL procedural PBR texture baker.
 *
 * Bakes seamless periodic albedo & pre-smoothed Sobel normal maps, with roughness in the normal's alpha
 * (and in a map of its own where asked for), directly into mipmapped GPU WebGLRenderTargets, with zero CPU->GPU upload stalls and full WebXR state
 * preservation. All stone and iron maps of a floor take about 0.2 s on Quest 3, and 0.4 s with high detail.
 */
export class GpuTextureBaker {
  readonly resolution: number;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly maxAnisotropy: number;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly camera: THREE.OrthographicCamera;
  private readonly scene: THREE.Scene;
  private readonly quadMesh: THREE.Mesh;
  private readonly heightRts = new Map<number, THREE.WebGLRenderTarget>();
  private readonly sobelMat: THREE.ShaderMaterial;
  private readonly roughMat: THREE.ShaderMaterial;
  private readonly recipeMaterials = new Map<ProceduralTextureRecipe["kind"], THREE.ShaderMaterial>();
  private stoneTargets?: readonly [THREE.WebGLArrayRenderTarget, THREE.WebGLArrayRenderTarget];

  private stoneArray(color: boolean, size: number, layers = 4) {
    const target = new THREE.WebGLArrayRenderTarget(size, size, layers, { depthBuffer: false });
    const t = target.texture;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = this.maxAnisotropy;
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    this.ownedTargets.push(target);
    return target;
  }

  private readonly ownedTargets: THREE.WebGLRenderTarget[] = [];

  constructor(renderer: THREE.WebGLRenderer, resolution = 1024) {
    this.renderer = renderer;
    this.resolution = resolution;
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scene = new THREE.Scene();

    this.sobelMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SOBEL_NORMAL_FRAG,
      uniforms: {
        uHeightTex: { value: null },
        uTexel: { value: 1 / resolution },
        uStrength: { value: 1.0 },
        uTint: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.roughMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: EXTRACT_ROUGHNESS_FRAG,
      uniforms: {
        uHeightTex: { value: null },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.sobelMat);
    this.scene.add(this.quadMesh);
  }

  /**
   * Reusable intermediate height+roughness target (RepeatWrapping so Sobel wraps seamlessly).
   * Larger maps have flatter steps between texels, which 8 bits would turn into terraces.
   */
  private heightRt(size: number, precise: boolean): THREE.WebGLRenderTarget {
    let rt = this.heightRts.get(size);
    if (!rt) {
      rt = new THREE.WebGLRenderTarget(size, size, {
        wrapS: THREE.RepeatWrapping,
        wrapT: THREE.RepeatWrapping,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: precise ? THREE.HalfFloatType : THREE.UnsignedByteType,
        generateMipmaps: false,
        depthBuffer: false,
        stencilBuffer: false,
      });
      this.heightRts.set(size, rt);
    }
    return rt;
  }

  /** Bake the fine tile: layer 0 for stone, 1 for bare iron, 2 for rust. Slope in rg, tint in b, roughness in a. */
  bakeFineTile(size: number): THREE.Texture {
    const target = this.stoneArray(false, size, 3);
    target.texture.anisotropy = 2;
    (["fine_stone", "fine_iron", "fine_rust"] as const).forEach((kind, layer) =>
      this.pass({ kind, seed: 1613, normalStrength: 1.05 }, size, undefined, target, layer));
    return target.texture;
  }

  private getRecipeMaterial(kind: ProceduralTextureRecipe["kind"]): THREE.ShaderMaterial {
    let mat = this.recipeMaterials.get(kind);
    if (mat) return mat;

    const fragByKind: Record<ProceduralTextureRecipe["kind"], string> = {
      micro_stone: MICRO_STONE_FRAG,
      mortar_bed: MORTAR_BED_FRAG,
      masonry_grid: MASONRY_GRID_FRAG,
      timber_wood: TIMBER_WOOD_FRAG,
      forged_iron: FORGED_IRON_FRAG,
      fine_stone: fineFrag("fineStone(vUv, uSeed)"),
      fine_iron: fineFrag("fineIron(vUv, uSeed, 0.0)"),
      fine_rust: fineFrag("fineIron(vUv, uSeed, 1.0)"),
    };

    mat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: fragByKind[kind],
      uniforms: {
        uMode: { value: 0 },
        uSeed: { value: 1 },
        uBaseRgb: { value: new THREE.Vector3(100, 96, 88) },
        uMortarRgb: { value: new THREE.Vector3(56, 52, 48) },
        uMoss: { value: 0 },
        uRoughBase: { value: 0.9 },
        uRows: { value: 4 },
        uCols: { value: 3 },
        uCrack: { value: 0 },
        uPores: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.recipeMaterials.set(kind, mat);
    return mat;
  }

  private createOutputTarget(size: number, isColor: boolean): THREE.WebGLRenderTarget {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.anisotropy = this.maxAnisotropy;
    rt.texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    this.ownedTargets.push(rt);
    return rt;
  }

  /**
   * Bake one procedural PBR recipe into GPU textures (safely preserving WebXR & renderer state).
   */
  bake(recipe: ProceduralTextureRecipe, { size = this.resolution, layer, roughnessMap = false }: BakeOptions = {}): BakedPbrTextures {
    const mat = this.getRecipeMaterial(recipe.kind);
    // The finest noise lies on a square grid, which larger maps would show on iron.
    mat.uniforms.uPores!.value = size > 1024 ? 0.3 : 1;

    if (recipe.kind === "micro_stone") {
      (mat.uniforms.uBaseRgb!.value as THREE.Vector3).set(
        recipe.baseRgb[0],
        recipe.baseRgb[1],
        recipe.baseRgb[2]
      );
      mat.uniforms.uMoss!.value = recipe.damp;
      mat.uniforms.uRoughBase!.value = recipe.roughnessBase;
    } else if (recipe.kind === "masonry_grid") {
      mat.uniforms.uRows!.value = recipe.rows;
      mat.uniforms.uCols!.value = recipe.cols;
      (mat.uniforms.uBaseRgb!.value as THREE.Vector3).set(
        recipe.baseRgb[0],
        recipe.baseRgb[1],
        recipe.baseRgb[2]
      );
      (mat.uniforms.uMortarRgb!.value as THREE.Vector3).set(
        recipe.mortarRgb[0],
        recipe.mortarRgb[1],
        recipe.mortarRgb[2]
      );
      mat.uniforms.uMoss!.value = recipe.mossAmount;
      mat.uniforms.uCrack!.value = recipe.crackIntensity;
      mat.uniforms.uRoughBase!.value = recipe.roughnessBase;
    }

    // Bake straight into the final layers. Normal alpha carries roughness,
    // avoiding a third array and copies of the separate stone textures.
    const arrays = layer === undefined ? undefined
      : this.stoneTargets ??= [this.stoneArray(true, size), this.stoneArray(false, size)];
    const albedoRt = arrays?.[0] ?? this.createOutputTarget(size, true);
    const normalRt = arrays?.[1] ?? this.createOutputTarget(size, false);
    const roughRt = roughnessMap ? this.createOutputTarget(Math.max(256, size >> 1), false) : undefined;
    this.pass(recipe, size, albedoRt, normalRt, layer, roughRt);
    return { map: albedoRt.texture, normalMap: normalRt.texture, ...(roughRt && { roughnessMap: roughRt.texture }) };
  }

  private pass(
    recipe: ProceduralTextureRecipe,
    size: number,
    albedoRt: THREE.WebGLRenderTarget | undefined,
    normalRt: THREE.WebGLRenderTarget,
    layer = 0,
    roughRt?: THREE.WebGLRenderTarget
  ): void {
    const mat = this.getRecipeMaterial(recipe.kind);
    mat.uniforms.uSeed!.value = recipe.seed;
    const heightRt = this.heightRt(size, size > 1024 || !albedoRt);
    // Preserve ALL renderer & WebXR state so baking can run safely even while VR is presenting!
    const prevTarget = this.renderer.getRenderTarget();
    const prevXrEnabled = this.renderer.xr.enabled;
    const prevScissorTest = this.renderer.getScissorTest();
    const prevToneMapping = this.renderer.toneMapping;
    const prevColorSpace = this.renderer.outputColorSpace;
    const prevAutoClear = this.renderer.autoClear;

    try {
      this.renderer.xr.enabled = false;
      this.renderer.setScissorTest(false);
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      this.renderer.autoClear = false;

      // Pass 1a: Albedo -> albedoRt
      this.quadMesh.material = mat;
      if (albedoRt) {
        mat.uniforms.uMode!.value = 0;
        this.renderer.setRenderTarget(albedoRt, layer);
        this.renderer.render(this.scene, this.camera);
      }

      // Pass 1b: Height(R) + Roughness(G) -> shared heightRt
      mat.uniforms.uMode!.value = 1;
      this.renderer.setRenderTarget(heightRt);
      this.renderer.render(this.scene, this.camera);

      // Pass 2: Pre-smoothed Sobel Normal -> normalRt
      this.sobelMat.uniforms.uHeightTex!.value = heightRt.texture;
      this.sobelMat.uniforms.uTexel!.value = 1 / size;
      // The slope is taken between neighboring texels, so larger maps need more strength for the same relief.
      this.sobelMat.uniforms.uStrength!.value = recipe.normalStrength * (albedoRt ? Math.max(1, size / 1024) : size / 512);
      this.sobelMat.uniforms.uTint!.value = albedoRt ? 0 : 1;
      this.quadMesh.material = this.sobelMat;
      this.renderer.setRenderTarget(normalRt, layer);
      this.renderer.render(this.scene, this.camera);

      // Pass 3 (optional): Roughness -> roughRt
      if (roughRt) {
        this.roughMat.uniforms.uHeightTex!.value = heightRt.texture;
        this.quadMesh.material = this.roughMat;
        this.renderer.setRenderTarget(roughRt);
        this.renderer.render(this.scene, this.camera);
      }
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      this.renderer.xr.enabled = prevXrEnabled;
      this.renderer.setScissorTest(prevScissorTest);
      this.renderer.toneMapping = prevToneMapping;
      this.renderer.outputColorSpace = prevColorSpace;
      this.renderer.autoClear = prevAutoClear;
    }
  }

  /** Frees baked maps. All layers of the stone arrays go together. */
  release(textures: readonly (THREE.Texture | null | undefined)[]): void {
    for (let i = this.ownedTargets.length - 1; i >= 0; i--)
      if (textures.includes(this.ownedTargets[i]!.texture)) this.ownedTargets.splice(i, 1)[0]!.dispose();
    if (this.stoneTargets?.some(target => textures.includes(target.texture))) this.stoneTargets = undefined;
  }

  /** Frees the intermediate targets. Baking again creates them anew. */
  releaseScratch(): void {
    for (const rt of this.heightRts.values()) rt.dispose();
    this.heightRts.clear();
  }

  dispose(): void {
    for (const rt of this.ownedTargets) rt.dispose();
    this.ownedTargets.length = 0;
    this.releaseScratch();
    this.quadGeo.dispose();
    this.sobelMat.dispose();
    this.roughMat.dispose();
    for (const m of this.recipeMaterials.values()) m.dispose();
    this.recipeMaterials.clear();
  }
}
