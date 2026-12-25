import * as THREE from "three";

/** Deterministic integer hash in [0, 1). */
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smoothly tileable periodic value noise on [0, 1)^2 with integer lattice periods (px, py). */
function periodicNoise(u: number, v: number, px: number, py: number, seed: number): number {
  const gx = u * px;
  const gy = v * py;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const xf = gx - x0;
  const yf = gy - y0;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);

  const ix0 = ((x0 % px) + px) % px;
  const ix1 = (ix0 + 1) % px;
  const iy0 = ((y0 % py) + py) % py;
  const iy1 = (iy0 + 1) % py;

  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Seamless tileable fractal Brownian motion on [0, 1)^2 (zero wrap seams). */
function periodicFbm(
  u: number,
  v: number,
  basePx: number,
  basePy: number,
  seed: number,
  octaves = 4
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePx;
  let py = basePy;
  for (let i = 0; i < octaves; i++) {
    sum += amp * periodicNoise(u, v, px, py, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

function configureTexture(tex: THREE.CanvasTexture, isColor: boolean): THREE.CanvasTexture {
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tileable 3x3 Gaussian pre-blur on a float heightfield.
 * Eliminates harsh 1-texel Sobel normal-map spikes & grazing-light halo ridges.
 */
function smoothHeightfield(src: Float32Array, size: number, passes = 1): Float32Array {
  let cur = src;
  for (let p = 0; p < passes; p++) {
    const dst = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const rowM = ym * size;
      const row0 = y * size;
      const rowP = yp * size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;
        dst[row0 + x] =
          (cur[rowM + xm]! +
            2 * cur[rowM + x]! +
            cur[rowM + xp]! +
            2 * cur[row0 + xm]! +
            4 * cur[row0 + x]! +
            2 * cur[row0 + xp]! +
            cur[rowP + xm]! +
            2 * cur[rowP + x]! +
            cur[rowP + xp]!) /
          16;
      }
    }
    cur = dst;
  }
  return cur;
}

/** Tileable Sobel tangent-space normal map from pre-smoothed float heightfield (0..1). */
function heightToNormalTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  smoothPasses = 1
): THREE.CanvasTexture {
  const blurred = smoothPasses > 0 ? smoothHeightfield(heights, size, smoothPasses) : heights;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const cx = ((x % size) + size) % size;
    const cy = ((y % size) + size) % size;
    return blurred[cy * size + cx]!;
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
  return configureTexture(new THREE.CanvasTexture(canvas), false);
}

interface MasonryOptions {
  readonly seed: number;
  readonly rows: number;
  readonly cols: number;
  readonly baseRgb: readonly [number, number, number];
  readonly mortarRgb: readonly [number, number, number];
  readonly mossAmount: number;
  readonly crackIntensity: number; // 0 = clean, 1 = angular fractured blocks
  readonly normalStrength: number;
  readonly normalScale: number;
  readonly roughnessBase: number;
}

/**
 * High-res (512x512) seamless tileable dressed stone / ashlar PBR material.
 * Represents 1.0 m x 1.0 m in world-metric UV space with fine weathered lime mortar,
 * natural mineral pitting, angular per-block stone fractures, and pre-smoothed normal maps.
 */
function buildMasonryMaterial(opts: MasonryOptions): THREE.MeshStandardMaterial {
  const size = 512;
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

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * opts.rows;
    const row = Math.floor(rowF) % opts.rows;
    const localY = rowF - Math.floor(rowF);
    const xShift = (row % 2) * 0.5;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const colF = u * opts.cols + xShift;
      const col = ((Math.floor(colF) % opts.cols) + opts.cols) % opts.cols;
      const localX = colF - Math.floor(colF);

      // Subtle hand-dressed edge irregularity
      const wobbleX = (periodicFbm(u, v, 10, 10, opts.seed + 19, 2) - 0.5) * 0.011;
      const wobbleY = (periodicFbm(u, v, 10, 10, opts.seed + 37, 2) - 0.5) * 0.015;
      const edgeY = Math.min(localY, 1 - localY) + wobbleY;
      const edgeX = Math.min(localX, 1 - localX) + wobbleX;

      // Realistic thin recessed lime mortar (never thick black cartoon lines)
      const mortarY = 0.032;
      const mortarX = 0.019;
      const inMortar = edgeY < mortarY || edgeX < mortarX;
      const bevelY = Math.max(0, Math.min(1, (edgeY - mortarY) / 0.06));
      const bevelX = Math.max(0, Math.min(1, (edgeX - mortarX) / 0.04));
      const bevel = Math.min(bevelX, bevelY);
      const smoothBevel = bevel * bevel * (3 - 2 * bevel);

      // Mineral & quarry color variation per stone block
      const tintL = (hash2(col, row, opts.seed) - 0.5) * 20;
      const tintWarm = (hash2(col, row, opts.seed + 13) - 0.5) * 9;
      const macro = periodicFbm(u, v, 5, 5, opts.seed + 7, 3);
      const medium = periodicFbm(u, v, 18, 18, opts.seed + 53, 3);
      const fine = periodicFbm(u, v, 64, 64, opts.seed + 97, 2);
      // Subtle horizontal stone bedding striations
      const strata = periodicFbm(u, v, 4, 24, opts.seed + 173, 2);

      let h = inMortar
        ? 0.22 + medium * 0.06
        : 0.48 + smoothBevel * 0.26 + (macro - 0.5) * 0.09 + (medium - 0.5) * 0.09 + (fine - 0.5) * 0.05 + (strata - 0.5) * 0.04;

      // Natural soft joint ambient occlusion
      const jointAo = inMortar ? 1.0 : 0.88 + 0.12 * smoothBevel;
      let r = inMortar
        ? opts.mortarRgb[0] + (medium - 0.5) * 14
        : (opts.baseRgb[0] + tintL + tintWarm + (macro - 0.5) * 18 + (medium - 0.5) * 15 + (strata - 0.5) * 10) * jointAo;
      let g = inMortar
        ? opts.mortarRgb[1] + (medium - 0.5) * 14
        : (opts.baseRgb[1] + tintL + (macro - 0.5) * 16 + (medium - 0.5) * 14 + (strata - 0.5) * 9) * jointAo;
      let b = inMortar
        ? opts.mortarRgb[2] + (medium - 0.5) * 14
        : (opts.baseRgb[2] + tintL - tintWarm * 0.5 + (macro - 0.5) * 16 + (medium - 0.5) * 13 + (strata - 0.5) * 8) * jointAo;

      let rough = opts.roughnessBase + (inMortar ? 0.06 : (fine - 0.5) * 0.09);

      // Authentic angular per-block hairline fractures (piecewise linear cracks constrained inside select blocks)
      if (opts.crackIntensity > 0 && !inMortar) {
        const blockCrackRoll = hash2(col, row, opts.seed + 701);
        if (blockCrackRoll < 0.42 * opts.crackIntensity) {
          // Deterministic diagonal fracture line across this specific stone block with subtle micro-jaggedness
          const cx0 = 0.2 + hash2(col, row, opts.seed + 709) * 0.6;
          const cy0 = 0.2 + hash2(col, row, opts.seed + 719) * 0.6;
          const ang = (hash2(col, row, opts.seed + 727) - 0.5) * 2.4;
          const dx = localX - cx0;
          const dy = localY - cy0;
          const along = dx * Math.cos(ang) + dy * Math.sin(ang);
          const perp = -dx * Math.sin(ang) + dy * Math.cos(ang);
          const jag = (periodicNoise(u, v, 32, 32, opts.seed + 733) - 0.5) * 0.055;
          const distLine = Math.abs(perp + jag);
          const halfLen = 0.24 + hash2(col, row, opts.seed + 739) * 0.24;
          const endTaper = Math.max(0, 1 - Math.abs(along) / halfLen);
          const crackHalfW = 0.014 * endTaper;
          if (crackHalfW > 0.002 && distLine < crackHalfW) {
            const depth = (1 - distLine / crackHalfW) * endTaper;
            const smoothD = depth * depth * (3 - 2 * depth);
            h = Math.max(0.24, h - smoothD * 0.22);
            r *= 1 - smoothD * 0.34;
            g *= 1 - smoothD * 0.34;
            b *= 1 - smoothD * 0.34;
            rough = Math.min(0.98, rough + smoothD * 0.08);
          }
        }
      }

      // Subtle muted damp lichen / moss nestled organically in mortar crevices
      if (opts.mossAmount > 0) {
        const patch = periodicFbm(u, v, 3, 3, opts.seed + 211, 4);
        const threshold = 0.71 - opts.mossAmount * 0.2 - (inMortar ? 0.1 : 0.0);
        const mossMask = Math.max(0, Math.min(1, (patch - threshold) / 0.22));
        if (mossMask > 0.01) {
          const mMix = mossMask * (inMortar ? 0.68 : 0.35);
          r = r * (1 - mMix) + (52 + fine * 14) * mMix;
          g = g * (1 - mMix) + (68 + medium * 18) * mMix;
          b = b * (1 - mMix) + (46 + fine * 12) * mMix;
          rough = Math.min(0.98, rough + mMix * 0.06);
        }
      }

      heights[y * size + x] = Math.max(0, Math.min(1, h));
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rv = Math.max(40, Math.min(250, Math.round(rough * 255)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = configureTexture(new THREE.CanvasTexture(aCanvas), true);
  const roughnessMap = configureTexture(new THREE.CanvasTexture(rCanvas), false);
  const normalMap = heightToNormalTexture(heights, size, opts.normalStrength, 2);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(opts.normalScale, opts.normalScale),
    roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
  });
}

/** High-res (512x512) seamless Voronoi irregular quarry stone / cobble PBR material (1.0 m x 1.0 m). */
function buildIrregularStoneMaterial(
  seed: number,
  cells: number,
  baseRgb: readonly [number, number, number],
  mossAmount: number,
  roughnessBase: number
): THREE.MeshStandardMaterial {
  const size = 512;
  const heights = new Float32Array(size * size);

  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  const ptsX = new Float32Array(cells * cells);
  const ptsY = new Float32Array(cells * cells);
  const tints = new Float32Array(cells * cells);
  const warms = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const i = cy * cells + cx;
      ptsX[i] = cx + 0.18 + hash2(cx, cy, seed + 1) * 0.64;
      ptsY[i] = cy + 0.18 + hash2(cx, cy, seed + 2) * 0.64;
      tints[i] = (hash2(cx, cy, seed + 3) - 0.5) * 26;
      warms[i] = (hash2(cx, cy, seed + 9) - 0.5) * 12;
    }
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const gy = v * cells;
    const cy0 = Math.floor(gy);

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * cells;
      const cx0 = Math.floor(gx);

      // Subtle coordinate domain warp so quarry stones look naturally chipped instead of straight polygons
      const warpX = (periodicFbm(u, v, 8, 8, seed + 151, 2) - 0.5) * 0.16;
      const warpY = (periodicFbm(u, v, 8, 8, seed + 167, 2) - 0.5) * 0.16;
      const wx = gx + warpX;
      const wy = gy + warpY;

      let dMin1 = 99;
      let dMin2 = 99;
      let bestTint = 0;
      let bestWarm = 0;

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const ncx = (((cx0 + ox) % cells) + cells) % cells;
          const ncy = (((cy0 + oy) % cells) + cells) % cells;
          const idx = ncy * cells + ncx;
          const px = ptsX[idx]! + (cx0 + ox - ncx);
          const py = ptsY[idx]! + (cy0 + oy - ncy);
          const d = Math.hypot(wx - px, wy - py);
          if (d < dMin1) {
            dMin2 = dMin1;
            dMin1 = d;
            bestTint = tints[idx]!;
            bestWarm = warms[idx]!;
          } else if (d < dMin2) {
            dMin2 = d;
          }
        }
      }

      const borderDist = dMin2 - dMin1;
      const inMortar = borderDist < 0.068;
      const dome = Math.max(0, Math.min(1, (borderDist - 0.068) / 0.2));
      const smoothDome = dome * dome * (3 - 2 * dome);
      const grain = periodicFbm(u, v, 18, 18, seed + 41, 3);
      const fine = periodicFbm(u, v, 48, 48, seed + 83, 2);

      let h = inMortar ? 0.2 + grain * 0.06 : 0.42 + smoothDome * 0.36 + (grain - 0.5) * 0.14 + (fine - 0.5) * 0.05;
      const ao = inMortar ? 1.0 : 0.87 + 0.13 * smoothDome;
      let r = inMortar ? 56 : (baseRgb[0] + bestTint + bestWarm + (grain - 0.5) * 18) * ao;
      let g = inMortar ? 54 : (baseRgb[1] + bestTint + (grain - 0.5) * 16) * ao;
      let b = inMortar ? 50 : (baseRgb[2] + bestTint - bestWarm * 0.5 + (grain - 0.5) * 15) * ao;

      // Muted earthy olive damp moss (natural cistern stonework, never neon green)
      if (mossAmount > 0) {
        const patch = periodicFbm(u, v, 3, 3, seed + 131, 4);
        const threshold = 0.68 - mossAmount * 0.2 - (inMortar ? 0.12 : 0.0);
        const mask = Math.max(0, Math.min(1, (patch - threshold) / 0.22));
        const mix = mask * (inMortar ? 0.65 : 0.32);
        r = r * (1 - mix) + (50 + fine * 14) * mix;
        g = g * (1 - mix) + (68 + grain * 18) * mix;
        b = b * (1 - mix) + (46 + fine * 12) * mix;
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

  const map = configureTexture(new THREE.CanvasTexture(aCanvas), true);
  const normalMap = heightToNormalTexture(heights, size, 1.45, 2);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.82, 0.82),
    roughness: roughnessBase,
    metalness: 0.0,
  });
}

/** High-res (512x512) seamless carved chiseled limestone trim material for pilasters, arches, plinths. */
function buildTrimStoneMaterial(seed = 641): THREE.MeshStandardMaterial {
  const size = 512;
  const heights = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Subtle carved ashlar block joints every 0.25 m
    const band = (v * 4) % 1;
    const seam = Math.min(band, 1 - band) < 0.025;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = periodicFbm(u, v, 6, 6, seed, 3);
      const grain = periodicFbm(u, v, 24, 24, seed + 31, 3);
      const chisel = periodicFbm(u, v, 64, 16, seed + 67, 2);

      const h = seam ? 0.24 : 0.56 + (macro - 0.5) * 0.1 + (grain - 0.5) * 0.1 + (chisel - 0.5) * 0.06;
      heights[y * size + x] = Math.max(0, Math.min(1, h));

      const base = seam ? 64 : 96 + (macro - 0.5) * 16 + (grain - 0.5) * 14 + (chisel - 0.5) * 8;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(base + 4)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base - 6)));
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  const map = configureTexture(new THREE.CanvasTexture(aCanvas), true);
  const normalMap = heightToNormalTexture(heights, size, 1.1, 2);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.9,
    metalness: 0.0,
  });
}

/** High-res (512x512) seamless aged dark timber wood material with vertical wood grain along V. */
function buildTimberWoodMaterial(seed = 808): THREE.MeshStandardMaterial {
  const size = 512;
  const heights = new Float32Array(size * size);
  const aCanvas = document.createElement("canvas");
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = periodicFbm(u, v, 6, 2, seed, 3);
      const ring = Math.sin((u * 12 + warp * 3.2) * Math.PI * 2) * 0.5 + 0.5;
      const fiber = periodicFbm(u, v, 36, 6, seed + 17, 3);
      const h = 0.38 + ring * 0.28 + fiber * 0.22;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.round(56 + ring * 24 + fiber * 14);
      aImg.data[idx + 1] = Math.round(40 + ring * 17 + fiber * 10);
      aImg.data[idx + 2] = Math.round(27 + ring * 11 + fiber * 7);
      aImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  const map = configureTexture(new THREE.CanvasTexture(aCanvas), true);
  const normalMap = heightToNormalTexture(heights, size, 1.15, 2);

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughness: 0.86,
    metalness: 0.0,
  });
}

/**
 * Patch a Three.js Material so linear fog is evaluated in the horizontal XZ plane
 * around the physical lantern (`uLanternXZ`), rather than 3D camera Z-depth.
 */
function applyHorizontalLanternFog<T extends THREE.Material>(
  mat: T,
  lanternXZUniform: { value: THREE.Vector2 }
): T {
  if (mat.userData?.hasLanternXzFog) return mat;
  mat.userData = { ...mat.userData, hasLanternXzFog: true };
  mat.customProgramCacheKey = () => "lantern_xz_fog_v2";
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLanternXZ = lanternXZUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <fog_pars_vertex>",
        `#include <fog_pars_vertex>
#ifdef USE_FOG
varying vec3 vFogWorldPos;
#endif`
      )
      .replace(
        "#include <fog_vertex>",
        `#include <fog_vertex>
#ifdef USE_FOG
vec4 fogWorldPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
fogWorldPosition = instanceMatrix * fogWorldPosition;
#endif
vFogWorldPos = ( modelMatrix * fogWorldPosition ).xyz;
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <fog_pars_fragment>",
        `#include <fog_pars_fragment>
#ifdef USE_FOG
uniform vec2 uLanternXZ;
varying vec3 vFogWorldPos;
#endif`
      )
      .replace(
        "#include <fog_fragment>",
        `#ifdef USE_FOG
float fogHorizDist = length( vFogWorldPos.xz - uLanternXZ );
float fogT = clamp( ( fogHorizDist - fogNear ) / max( 0.001, fogFar - fogNear ), 0.0, 1.0 );
float fogFactor = pow( fogT, 1.45 );
gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`
      );
  };
  return mat;
}

/**
 * Procedural PBR Material Library (seamless 512x512 albedo + pre-smoothed Sobel normal + roughness)
 * calibrated to 1.0 m x 1.0 m world-metric UVs with authentic matte stoneware roughness.
 */
export class MaterialLibrary {
  readonly lanternXZUniform: { value: THREE.Vector2 } = { value: new THREE.Vector2(0, 0) };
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
      rows: 6,
      cols: 3,
      baseRgb: [104, 96, 86],
      mortarRgb: [64, 60, 55],
      mossAmount: 0.22,
      crackIntensity: 0.0,
      normalStrength: 1.35,
      normalScale: 0.8,
      roughnessBase: 0.91,
    });

    this.wallCrackedBricks = buildMasonryMaterial({
      seed: 151,
      rows: 6,
      cols: 3,
      baseRgb: [98, 91, 82],
      mortarRgb: [58, 55, 50],
      mossAmount: 0.35,
      crackIntensity: 1.0,
      normalStrength: 1.45,
      normalScale: 0.85,
      roughnessBase: 0.92,
    });

    this.wallIrregularStone = buildIrregularStoneMaterial(257, 6, [96, 94, 88], 0.65, 0.9);

    this.wallDamp = buildMasonryMaterial({
      seed: 303,
      rows: 5,
      cols: 3,
      baseRgb: [80, 86, 91],
      mortarRgb: [48, 52, 56],
      mossAmount: 0.65,
      crackIntensity: 0.4,
      normalStrength: 1.4,
      normalScale: 0.82,
      roughnessBase: 0.72,
    });

    this.wallSanctum = buildMasonryMaterial({
      seed: 404,
      rows: 4,
      cols: 2,
      baseRgb: [112, 106, 98],
      mortarRgb: [68, 64, 59],
      mossAmount: 0.12,
      crackIntensity: 0.0,
      normalStrength: 1.25,
      normalScale: 0.75,
      roughnessBase: 0.86,
    });

    this.wallMossy = this.wallIrregularStone;
    this.wallDry = this.wallBricks;
    this.wallRoom = this.wallSanctum;

    this.timberWood = buildTimberWoodMaterial(808);
    this.trimStone = buildTrimStoneMaterial(641);

    this.floorFlagstone = buildMasonryMaterial({
      seed: 505,
      rows: 3,
      cols: 3,
      baseRgb: [88, 84, 79],
      mortarRgb: [48, 45, 42],
      mossAmount: 0.12,
      crackIntensity: 0.45,
      normalStrength: 1.55,
      normalScale: 0.9,
      roughnessBase: 0.9,
    });

    this.floorCobble = buildIrregularStoneMaterial(555, 7, [78, 80, 76], 0.25, 0.84);

    this.floorRoom = buildMasonryMaterial({
      seed: 606,
      rows: 3,
      cols: 3,
      baseRgb: [98, 92, 85],
      mortarRgb: [56, 52, 48],
      mossAmount: 0.0,
      crackIntensity: 0.2,
      normalStrength: 1.5,
      normalScale: 0.88,
      roughnessBase: 0.86,
    });

    this.ceilingStone = buildMasonryMaterial({
      seed: 707,
      rows: 3,
      cols: 3,
      baseRgb: [68, 66, 64],
      mortarRgb: [38, 37, 35],
      mossAmount: 0.0,
      crackIntensity: 0.25,
      normalStrength: 1.25,
      normalScale: 0.72,
      roughnessBase: 0.94,
    });

    this.pitDarkStone = new THREE.MeshStandardMaterial({
      color: 0x181715,
      roughness: 0.96,
      metalness: 0.0,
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

    const foggedMaterials = [
      this.wallBricks,
      this.wallCrackedBricks,
      this.wallIrregularStone,
      this.wallDamp,
      this.wallSanctum,
      this.timberWood,
      this.floorFlagstone,
      this.floorCobble,
      this.floorRoom,
      this.ceilingStone,
      this.pitDarkStone,
      this.ironGrate,
      this.brass,
      this.trimStone,
    ];
    for (const m of foggedMaterials) {
      applyHorizontalLanternFog(m, this.lanternXZUniform);
    }
  }

  /**
   * Idempotently patch every fog-enabled material inside an arbitrary Object3D (e.g. an imported
   * `.glb` prop or wall override) so it obeys the exact same r = 1 horizontal lantern XZ fog.
   */
  applyDungeonFog(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material) return;
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of list) {
        if ("fog" in mat && (mat as THREE.Material & { fog?: boolean }).fog === false) continue;
        applyHorizontalLanternFog(mat, this.lanternXZUniform);
      }
    });
  }

  /**
   * Update the shared horizontal XZ fog center to track the physical lantern each frame,
   * optionally clamped within `maxOffset` of `anchorCenter` (the active tile center) so even
   * off-path arm stretching can never reveal an unmounted tile edge outside V_box.
   */
  setLanternFogPosition(
    worldPos: THREE.Vector3,
    anchorCenter?: THREE.Vector3,
    maxOffset?: number
  ): void {
    let fx = worldPos.x;
    let fz = worldPos.z;
    if (anchorCenter && maxOffset !== undefined) {
      fx = anchorCenter.x + Math.max(-maxOffset, Math.min(maxOffset, fx - anchorCenter.x));
      fz = anchorCenter.z + Math.max(-maxOffset, Math.min(maxOffset, fz - anchorCenter.z));
    }
    this.lanternXZUniform.value.set(fx, fz);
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

    aCtx.fillStyle = "#756e64";
    aCtx.fillRect(0, 0, size, size);
    aCtx.strokeStyle = "#4c463e";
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
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = (y * size + x) * 4;
        const grain = (periodicFbm(u, v, 10, 10, 991, 3) - 0.5) * 18;
        aData.data[idx] = Math.max(0, Math.min(255, aData.data[idx]! + grain));
        aData.data[idx + 1] = Math.max(0, Math.min(255, aData.data[idx + 1]! + grain));
        aData.data[idx + 2] = Math.max(0, Math.min(255, aData.data[idx + 2]! + grain));
        heights[y * size + x] = hData.data[idx]! / 255 + grain * 0.0012;
      }
    }
    aCtx.putImageData(aData, 0, 0);

    const map = configureTexture(new THREE.CanvasTexture(aCanvas), true);
    const normalMap = heightToNormalTexture(heights, size, 1.4, 1);

    const mat = applyHorizontalLanternFog(
      new THREE.MeshStandardMaterial({
        map,
        normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.9,
        metalness: 0.0,
      }),
      this.lanternXZUniform
    );
    this.plaqueCache.set(label, mat);
    return mat;
  }
}
