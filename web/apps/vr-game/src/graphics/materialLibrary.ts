import * as THREE from "three";

/** Deterministic integer hash in [0, 1). */
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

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

/** Tileable Sobel tangent-space normal map from float heightfield (0..1). */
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

interface MasonryOptions {
  readonly seed: number;
  readonly rows: number;
  readonly cols: number;
  readonly baseRgb: readonly [number, number, number];
  readonly mortarRgb: readonly [number, number, number];
  readonly mossAmount: number;
  readonly crackIntensity: number; // 0 = clean, 1 = deep jagged cracks
  readonly normalStrength: number;
  readonly roughnessBase: number;
}

function buildMasonryMaterial(opts: MasonryOptions): THREE.MeshStandardMaterial {
  const size = 256;
  const heights = new Float32Array(size * size);

  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d")!;
  const rImg = rCtx.createImageData(size, size);

  const rowH = size / opts.rows;
  const colW = size / opts.cols;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rowH);
    const localY = (y % rowH) / rowH;
    const xOffset = (row % 2) * (colW * 0.5);
    const fromBottom = 1.0 - y / size;

    for (let x = 0; x < size; x++) {
      const shiftedX = (x + xOffset) % size;
      const col = Math.floor(shiftedX / colW);
      const localX = (shiftedX % colW) / colW;

      const edgeY = Math.min(localY, 1 - localY);
      const edgeX = Math.min(localX, 1 - localX);
      const mortar = edgeY < 0.06 || edgeX < 0.042;
      const bevel = Math.min(1, Math.min(edgeY / 0.14, edgeX / 0.1));

      const stoneTint = (hash2(col, row, opts.seed) - 0.5) * 28;
      const micro = fbm(x * 0.075, y * 0.075, opts.seed + 7, 4);
      const grain = fbm(x * 0.22, y * 0.22, opts.seed + 53, 3);

      let h = mortar ? 0.12 + micro * 0.09 : 0.44 + bevel * 0.3 + micro * 0.18 + grain * 0.08;
      let r = mortar ? opts.mortarRgb[0] : opts.baseRgb[0] + stoneTint + (micro - 0.5) * 30;
      let g = mortar ? opts.mortarRgb[1] : opts.baseRgb[1] + stoneTint + (micro - 0.5) * 28;
      let b = mortar ? opts.mortarRgb[2] : opts.baseRgb[2] + stoneTint + (micro - 0.5) * 26;
      let rough = opts.roughnessBase + (mortar ? 0.14 : (grain - 0.5) * 0.15);

      // Jagged diagonal structural cracks (ridge-noise zero-crossings)
      if (opts.crackIntensity > 0 && !mortar) {
        const warp = fbm(x * 0.045, y * 0.045, opts.seed + 701, 4);
        const ridge = Math.abs(warp - 0.5);
        const crackWidth = 0.017 * opts.crackIntensity;
        if (ridge < crackWidth) {
          const depth = 1.0 - ridge / crackWidth;
          h = Math.max(0.04, h - depth * 0.48);
          r *= 1 - depth * 0.62;
          g *= 1 - depth * 0.62;
          b *= 1 - depth * 0.62;
          rough = Math.min(0.98, rough + depth * 0.2);
        }
      }

      // Organic lower moss skirt
      if (opts.mossAmount > 0) {
        const mossNoise = fbm(x * 0.06, y * 0.06, opts.seed + 211, 4);
        const mossReach = opts.mossAmount * (0.16 + 0.26 * mossNoise);
        const mossMask = Math.max(0, Math.min(1, (mossReach - fromBottom) / 0.12));
        if (mossMask > 0.01) {
          const mMix = mossMask * (mortar ? 0.94 : 0.72);
          r = r * (1 - mMix) + (40 + grain * 24) * mMix;
          g = g * (1 - mMix) + (74 + mossNoise * 38) * mMix;
          b = b * (1 - mMix) + (34 + grain * 16) * mMix;
          h += mMix * 0.12 * grain;
          rough = Math.min(0.98, rough + mMix * 0.16);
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

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, opts.normalStrength);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap,
    roughness: 1.0,
    metalness: 0.04,
  });
}

/** Tileable Voronoi irregular fieldstone / cobble PBR material. */
function buildIrregularStoneMaterial(
  seed: number,
  cells: number,
  baseRgb: readonly [number, number, number],
  mossAmount: number,
  roughnessBase: number
): THREE.MeshStandardMaterial {
  const size = 256;
  const heights = new Float32Array(size * size);

  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  // Jittered Voronoi feature points on a tileable `cells x cells` lattice
  const ptsX = new Float32Array(cells * cells);
  const ptsY = new Float32Array(cells * cells);
  const tints = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const i = cy * cells + cx;
      ptsX[i] = cx + 0.18 + hash2(cx, cy, seed + 1) * 0.64;
      ptsY[i] = cy + 0.18 + hash2(cx, cy, seed + 2) * 0.64;
      tints[i] = (hash2(cx, cy, seed + 3) - 0.5) * 34;
    }
  }

  for (let y = 0; y < size; y++) {
    const gy = (y / size) * cells;
    const cy0 = Math.floor(gy);
    const fromBottom = 1.0 - y / size;

    for (let x = 0; x < size; x++) {
      const gx = (x / size) * cells;
      const cx0 = Math.floor(gx);

      let dMin1 = 99;
      let dMin2 = 99;
      let bestTint = 0;

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const ncx = (((cx0 + ox) % cells) + cells) % cells;
          const ncy = (((cy0 + oy) % cells) + cells) % cells;
          const idx = ncy * cells + ncx;
          const px = ptsX[idx]! + (cx0 + ox - ncx);
          const py = ptsY[idx]! + (cy0 + oy - ncy);
          const d = Math.hypot(gx - px, gy - py);
          if (d < dMin1) {
            dMin2 = dMin1;
            dMin1 = d;
            bestTint = tints[idx]!;
          } else if (d < dMin2) {
            dMin2 = d;
          }
        }
      }

      const borderDist = dMin2 - dMin1;
      const mortar = borderDist < 0.085;
      const roundDome = Math.min(1, borderDist / 0.28);
      const grain = fbm(x * 0.14, y * 0.14, seed + 41, 3);

      let h = mortar ? 0.1 + grain * 0.08 : 0.35 + roundDome * 0.45 + grain * 0.16;
      let r = mortar ? 34 : baseRgb[0] + bestTint + (grain - 0.5) * 26;
      let g = mortar ? 33 : baseRgb[1] + bestTint + (grain - 0.5) * 24;
      let b = mortar ? 30 : baseRgb[2] + bestTint + (grain - 0.5) * 22;

      if (mossAmount > 0) {
        const mNoise = fbm(x * 0.07, y * 0.07, seed + 131, 4);
        const reach = mossAmount * (0.2 + 0.3 * mNoise);
        const mask = Math.max(0, Math.min(1, (reach - fromBottom) / 0.14));
        const mix = mask * (mortar ? 0.95 : 0.65);
        r = r * (1 - mix) + (38 + grain * 22) * mix;
        g = g * (1 - mix) + (76 + mNoise * 36) * mix;
        b = b * (1 - mix) + (32 + grain * 16) * mix;
      }

      heights[y * size + x] = Math.max(0, Math.min(1, h));
      const pIdx = (y * size + x) * 4;
      aImg.data[pIdx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[pIdx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const normalMap = heightToNormalTexture(heights, size, 3.1);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughness: roughnessBase,
    metalness: 0.05,
  });
}

/** Procedural aged dark timber wood material with stretched wood grain & normal map. */
function buildTimberWoodMaterial(seed = 808): THREE.MeshStandardMaterial {
  const size = 256;
  const heights = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Stretched directional grain along Y
      const ring = Math.sin((x * 0.22 + fbm(x * 0.04, y * 0.015, seed, 3) * 14) * 0.8) * 0.5 + 0.5;
      const fiber = fbm(x * 0.25, y * 0.035, seed + 17, 3);
      const h = 0.35 + ring * 0.35 + fiber * 0.25;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(54 + ring * 26 + fiber * 16);
      aImg.data[idx + 1] = Math.round(38 + ring * 18 + fiber * 11);
      aImg.data[idx + 2] = Math.round(25 + ring * 12 + fiber * 8);
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  const map = new THREE.CanvasTexture(aCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  const normalMap = heightToNormalTexture(heights, size, 2.0);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.82,
    metalness: 0.02,
  });
}

/**
 * Procedural PBR Material Library (albedo + Sobel normal maps + roughness maps)
 * covering all biome wall kits (bricks, cracked bricks, irregular boulders, damp cistern,
 * dressed ashlar, aged timber beams, cobble/flagstone floors, iron grates, brass, Roman plaques).
 */
export class MaterialLibrary {
  readonly wallBricks: THREE.MeshStandardMaterial;
  readonly wallCrackedBricks: THREE.MeshStandardMaterial;
  readonly wallIrregularStone: THREE.MeshStandardMaterial;
  readonly wallDamp: THREE.MeshStandardMaterial;
  readonly wallSanctum: THREE.MeshStandardMaterial;
  readonly wallMossy: THREE.MeshStandardMaterial;
  readonly wallDry: THREE.MeshStandardMaterial;
  readonly wallRoom: THREE.MeshStandardMaterial;

  readonly timberWood: THREE.MeshStandardMaterial;
  readonly floorFlagstone: THREE.MeshStandardMaterial;
  readonly floorCobble: THREE.MeshStandardMaterial;
  readonly floorRoom: THREE.MeshStandardMaterial;
  readonly ceilingStone: THREE.MeshStandardMaterial;
  readonly pitDarkStone: THREE.MeshStandardMaterial;
  readonly ironGrate: THREE.MeshStandardMaterial;
  readonly brass: THREE.MeshStandardMaterial;
  readonly lanternGlass: THREE.MeshStandardMaterial;
  readonly trimStone: THREE.MeshStandardMaterial;
  private readonly plaqueCache = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    this.wallBricks = buildMasonryMaterial({
      seed: 101,
      rows: 9,
      cols: 3,
      baseRgb: [118, 108, 96],
      mortarRgb: [46, 43, 39],
      mossAmount: 0.35,
      crackIntensity: 0.0,
      normalStrength: 2.5,
      roughnessBase: 0.85,
    });

    this.wallCrackedBricks = buildMasonryMaterial({
      seed: 151,
      rows: 9,
      cols: 3,
      baseRgb: [108, 100, 90],
      mortarRgb: [42, 39, 36],
      mossAmount: 0.55,
      crackIntensity: 1.0,
      normalStrength: 2.9,
      roughnessBase: 0.87,
    });

    this.wallIrregularStone = buildIrregularStoneMaterial(257, 6, [98, 96, 89], 0.95, 0.82);

    this.wallDamp = buildMasonryMaterial({
      seed: 303,
      rows: 8,
      cols: 4,
      baseRgb: [82, 88, 92],
      mortarRgb: [33, 36, 40],
      mossAmount: 0.85,
      crackIntensity: 0.5,
      normalStrength: 2.8,
      roughnessBase: 0.66,
    });

    this.wallSanctum = buildMasonryMaterial({
      seed: 404,
      rows: 5,
      cols: 2,
      baseRgb: [122, 116, 108],
      mortarRgb: [52, 49, 45],
      mossAmount: 0.2,
      crackIntensity: 0.0,
      normalStrength: 2.1,
      roughnessBase: 0.78,
    });

    // Aliases preserved for backwards compatibility with existing scenes (elevator/lobby)
    this.wallMossy = this.wallIrregularStone;
    this.wallDry = this.wallBricks;
    this.wallRoom = this.wallSanctum;

    this.timberWood = buildTimberWoodMaterial(808);

    this.floorFlagstone = buildMasonryMaterial({
      seed: 505,
      rows: 3,
      cols: 3,
      baseRgb: [94, 90, 84],
      mortarRgb: [38, 36, 33],
      mossAmount: 0.0,
      crackIntensity: 0.35,
      normalStrength: 2.0,
      roughnessBase: 0.86,
    });

    this.floorCobble = buildIrregularStoneMaterial(555, 5, [80, 82, 78], 0.0, 0.74);

    this.floorRoom = buildMasonryMaterial({
      seed: 606,
      rows: 2,
      cols: 2,
      baseRgb: [106, 100, 92],
      mortarRgb: [44, 41, 38],
      mossAmount: 0.0,
      crackIntensity: 0.0,
      normalStrength: 1.8,
      roughnessBase: 0.78,
    });

    this.ceilingStone = buildMasonryMaterial({
      seed: 707,
      rows: 4,
      cols: 4,
      baseRgb: [72, 70, 68],
      mortarRgb: [30, 29, 28],
      mossAmount: 0.0,
      crackIntensity: 0.25,
      normalStrength: 1.9,
      roughnessBase: 0.92,
    });

    this.pitDarkStone = new THREE.MeshStandardMaterial({
      color: 0x181715,
      roughness: 0.96,
      metalness: 0.05,
    });

    this.ironGrate = new THREE.MeshStandardMaterial({
      color: 0x3b3e42,
      roughness: 0.5,
      metalness: 0.84,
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
      roughness: 0.86,
      metalness: 0.05,
    });
  }

  /** Generate (and cache) a chiseled Roman-numeral stone tablet with real carved normal map. */
  getRomanPlaqueMaterial(label: string): THREE.MeshStandardMaterial {
    const cached = this.plaqueCache.get(label);
    if (cached) return cached;

    const size = 256;
    const heights = new Float32Array(size * size);
    const aCanvas = document.createElement("canvas");
    aCanvas.width = size;
    aCanvas.height = size;
    const aCtx = aCanvas.getContext("2d")!;

    aCtx.fillStyle = "#7a7368";
    aCtx.fillRect(0, 0, size, size);
    aCtx.strokeStyle = "#48423a";
    aCtx.lineWidth = 10;
    aCtx.strokeRect(10, 10, size - 20, size - 20);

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
    hCtx.fillStyle = "#222222";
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
