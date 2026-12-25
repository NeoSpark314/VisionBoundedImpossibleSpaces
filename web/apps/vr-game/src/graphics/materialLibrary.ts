import * as THREE from "three";

/** Deterministic integer hash in [0, 1). */
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise. */
function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/** Build a tangent-space normal map CanvasTexture from a float heightfield (0..1). */
function heightToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const cx = ((x % size) + size) % size;
    const cy = ((y % size) + size) % size;
    return heights[cy * size + cx]!;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dZ = 1.0;
      const invLen = 1.0 / Math.hypot(dX, dY, dZ);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dX * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dY * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dZ * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

interface StoneTexOptions {
  readonly seed: number;
  readonly rows: number;
  readonly cols: number;
  readonly baseRgb: readonly [number, number, number];
  readonly mortarRgb: readonly [number, number, number];
  readonly mossAmount: number; // 0..1 bottom moss skirt
  readonly normalStrength: number;
  readonly roughnessBase: number;
}

function buildStonePbrMaterial(opts: StoneTexOptions): THREE.MeshStandardMaterial {
  const size = 256;
  const heights = new Float32Array(size * size);

  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext("2d")!;
  const rImg = rCtx.createImageData(size, size);

  const rowH = size / opts.rows;
  const colW = size / opts.cols;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rowH);
    const localY = (y % rowH) / rowH;
    const xOffset = (row % 2) * (colW * 0.5);
    // Normalized vertical coordinate from bottom (0 at bottom, 1 at top)
    const fromBottom = 1.0 - y / size;

    for (let x = 0; x < size; x++) {
      const shiftedX = (x + xOffset) % size;
      const col = Math.floor(shiftedX / colW);
      const localX = (shiftedX % colW) / colW;

      // Distance from mortar seam
      const edgeY = Math.min(localY, 1 - localY);
      const edgeX = Math.min(localX, 1 - localX);
      const mortar = edgeY < 0.065 || edgeX < 0.045;
      const bevel = Math.min(1, Math.min(edgeY / 0.14, edgeX / 0.1));

      const stoneTint = (hash2(col, row, opts.seed) - 0.5) * 24;
      const micro = fbm(x * 0.08, y * 0.08, opts.seed + 7, 4);
      const grain = fbm(x * 0.22, y * 0.22, opts.seed + 53, 3);

      let h = mortar ? 0.12 + micro * 0.1 : 0.42 + bevel * 0.32 + micro * 0.2 + grain * 0.08;

      let r = mortar ? opts.mortarRgb[0] : opts.baseRgb[0] + stoneTint + (micro - 0.5) * 32;
      let g = mortar ? opts.mortarRgb[1] : opts.baseRgb[1] + stoneTint + (micro - 0.5) * 30;
      let b = mortar ? opts.mortarRgb[2] : opts.baseRgb[2] + stoneTint + (micro - 0.5) * 28;
      let rough = opts.roughnessBase + (mortar ? 0.15 : (grain - 0.5) * 0.16);

      // Organic moss growth along the bottom skirt of the wall
      if (opts.mossAmount > 0) {
        const mossNoise = fbm(x * 0.06, y * 0.06, opts.seed + 211, 4);
        const mossReach = opts.mossAmount * (0.18 + 0.28 * mossNoise);
        const mossMask = Math.max(0, Math.min(1, (mossReach - fromBottom) / 0.12));
        if (mossMask > 0.01) {
          const mMix = mossMask * (mortar ? 0.95 : 0.72);
          const mr = 42 + grain * 24;
          const mg = 74 + mossNoise * 38;
          const mb = 36 + grain * 16;
          r = r * (1 - mMix) + mr * mMix;
          g = g * (1 - mMix) + mg * mMix;
          b = b * (1 - mMix) + mb * mMix;
          h += mMix * 0.14 * grain;
          rough = Math.min(0.98, rough + mMix * 0.18);
        }
      }

      heights[y * size + x] = Math.max(0, Math.min(1, h));
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rv = Math.max(30, Math.min(250, Math.round(rough * 255)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, opts.normalStrength);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
}

/**
 * Procedural PBR Material Library (albedo + Sobel normal maps + roughness maps).
 * All textures are generated deterministically on startup with zero external image fetches.
 */
export class MaterialLibrary {
  readonly wallMossy: THREE.MeshStandardMaterial;
  readonly wallDry: THREE.MeshStandardMaterial;
  readonly wallDamp: THREE.MeshStandardMaterial;
  readonly wallRoom: THREE.MeshStandardMaterial;
  readonly floorFlagstone: THREE.MeshStandardMaterial;
  readonly floorRoom: THREE.MeshStandardMaterial;
  readonly ceilingStone: THREE.MeshStandardMaterial;
  readonly pitDarkStone: THREE.MeshStandardMaterial;
  readonly ironGrate: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;
  readonly lanternGlass: THREE.MeshStandardMaterial;
  readonly trimStone: THREE.MeshStandardMaterial;
  private readonly plaqueCache = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    this.wallMossy = buildStonePbrMaterial({
      seed: 101,
      rows: 8,
      cols: 3,
      baseRgb: [108, 104, 96],
      mortarRgb: [46, 44, 40],
      mossAmount: 0.95,
      normalStrength: 2.6,
      roughnessBase: 0.84,
    });

    this.wallDry = buildStonePbrMaterial({
      seed: 202,
      rows: 7,
      cols: 3,
      baseRgb: [118, 110, 99],
      mortarRgb: [52, 48, 43],
      mossAmount: 0.22,
      normalStrength: 2.4,
      roughnessBase: 0.88,
    });

    this.wallDamp = buildStonePbrMaterial({
      seed: 303,
      rows: 9,
      cols: 4,
      baseRgb: [86, 90, 94],
      mortarRgb: [36, 39, 42],
      mossAmount: 0.6,
      normalStrength: 2.8,
      roughnessBase: 0.68, // slightly damper sheen under point light
    });

    this.wallRoom = buildStonePbrMaterial({
      seed: 404,
      rows: 6,
      cols: 2,
      baseRgb: [114, 108, 102],
      mortarRgb: [48, 45, 42],
      mossAmount: 0.35,
      normalStrength: 2.2,
      roughnessBase: 0.8,
    });

    this.floorFlagstone = buildStonePbrMaterial({
      seed: 505,
      rows: 3,
      cols: 3,
      baseRgb: [94, 90, 84],
      mortarRgb: [38, 36, 33],
      mossAmount: 0.0,
      normalStrength: 2.0,
      roughnessBase: 0.86,
    });

    this.floorRoom = buildStonePbrMaterial({
      seed: 606,
      rows: 2,
      cols: 2,
      baseRgb: [104, 98, 90],
      mortarRgb: [44, 41, 38],
      mossAmount: 0.0,
      normalStrength: 1.8,
      roughnessBase: 0.78,
    });

    this.ceilingStone = buildStonePbrMaterial({
      seed: 707,
      rows: 4,
      cols: 4,
      baseRgb: [72, 70, 68],
      mortarRgb: [30, 29, 28],
      mossAmount: 0.0,
      normalStrength: 1.9,
      roughnessBase: 0.92,
    });

    this.pitDarkStone = new THREE.MeshStandardMaterial({
      color: 0x1b1a18,
      roughness: 0.96,
      metalness: 0.05,
    });

    this.ironGrate = new THREE.MeshStandardMaterial({
      color: 0x3b3e42,
      roughness: 0.52,
      metalness: 0.82,
    });

    this.brass = new THREE.MeshStandardMaterial({
      color: 0xc2984b,
      roughness: 0.34,
      metalness: 0.86,
    });

    this.lanternGlass = new THREE.MeshStandardMaterial({
      color: 0xffe4aa,
      emissive: 0xffa73b,
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
    });

    this.trimStone = new THREE.MeshStandardMaterial({
      color: 0x5c5852,
      roughness: 0.88,
      metalness: 0.05,
    });
  }

  /**
   * Generate (and cache) a chiseled Roman-numeral stone tablet material with real engraved normal map.
   */
  getRomanPlaqueMaterial(label: string): THREE.MeshStandardMaterial {
    const cached = this.plaqueCache.get(label);
    if (cached) return cached;

    const size = 256;
    const heights = new Float32Array(size * size);

    const aCanvas = document.createElement("canvas");
    aCanvas.width = size;
    aCanvas.height = size;
    const aCtx = aCanvas.getContext("2d")!;

    // Base carved stone slab
    aCtx.fillStyle = "#7a7368";
    aCtx.fillRect(0, 0, size, size);
    aCtx.strokeStyle = "#48423a";
    aCtx.lineWidth = 10;
    aCtx.strokeRect(10, 10, size - 20, size - 20);

    // Subtle chisel mask canvas for heightfield
    const hCanvas = document.createElement("canvas");
    hCanvas.width = size;
    hCanvas.height = size;
    const hCtx = hCanvas.getContext("2d")!;
    hCtx.fillStyle = "#c8c8c8";
    hCtx.fillRect(0, 0, size, size);
    hCtx.strokeStyle = "#505050";
    hCtx.lineWidth = 12;
    hCtx.strokeRect(10, 10, size - 20, size - 20);

    const fontSize = label.length <= 2 ? 112 : label.length <= 4 ? 84 : 64;
    aCtx.font = `700 ${fontSize}px Georgia, serif`;
    aCtx.textAlign = "center";
    aCtx.textBaseline = "middle";
    aCtx.fillStyle = "#332e28";
    aCtx.fillText(label, size / 2, size / 2 + 4);

    hCtx.font = `700 ${fontSize}px Georgia, serif`;
    hCtx.textAlign = "center";
    hCtx.textBaseline = "middle";
    hCtx.fillStyle = "#222222"; // deeply recessed carved glyph
    hCtx.fillText(label, size / 2, size / 2 + 4);

    const aData = aCtx.getImageData(0, 0, size, size);
    const hData = hCtx.getImageData(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const grain = (fbm(x * 0.12, y * 0.12, 991, 3) - 0.5) * 26;
        aData.data[idx] = Math.max(0, Math.min(255, aData.data[idx]! + grain));
        aData.data[idx + 1] = Math.max(0, Math.min(255, aData.data[idx + 1]! + grain));
        aData.data[idx + 2] = Math.max(0, Math.min(255, aData.data[idx + 2]! + grain));
        heights[y * size + x] = hData.data[idx]! / 255 + grain * 0.002;
      }
    }
    aCtx.putImageData(aData, 0, 0);

    const map = new THREE.CanvasTexture(aCanvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const normalMap = heightToNormalTexture(heights, size, 3.4);

    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughness: 0.85,
      metalness: 0.05,
    });
    this.plaqueCache.set(label, mat);
    return mat;
  }
}
