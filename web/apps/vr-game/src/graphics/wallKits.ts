import * as THREE from "three";
import type { Tile } from "@vision-spaces/engine";
import type { BiomeId, WallKitId } from "../world/nodeMetadata.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";

/**
 * Architectural Socket Contract Constants:
 * - WALL_THICKNESS: solid outer backing slab behind z = -tileSize/2
 * - CORNER_POST_SIZE: vertical corner pilaster placed ONLY at true 90-degree corners
 * - PLINTH_HEIGHT / CORNICE_HEIGHT: continuous floor & ceiling transition bands (exact width `s`, zero overlap!)
 * - MAX_CORNER_SAFE_RECESS_SUM: proven r = 1 bound `halfWidthRatio + recessDepthRatio <= 0.46`
 *   so two perpendicular niches around a 90-degree inner corner can NEVER intersect.
 */
export const WALL_THICKNESS = 0.08;
export const CORNER_POST_SIZE = 0.056;
export const PLINTH_HEIGHT = 0.08;
export const CORNICE_HEIGHT = 0.095;
export const MAX_CORNER_SAFE_RECESS_SUM = 0.46;

export interface WallBuildContext {
  readonly tileSize: number;
  readonly wallHeight: number;
  readonly biome: BiomeId;
  readonly virtualCoord: Tile;
  readonly nodeId: number;
  readonly faceSeed: number;
  readonly romanLabel: string | null;
  readonly mats: MaterialLibrary;
  readonly assets: AssetRegistry;
}

export interface WallKitSpec {
  readonly id: WallKitId;
  /** Half-width of any outward recess as a fraction of tileSize (0 if solid). */
  readonly recessHalfWidthRatio: number;
  /** Outward recess depth as a fraction of tileSize (0 if solid). */
  readonly recessDepthRatio: number;
  /** Maximum inward protrusion at chest height (0.8..1.8 m) as a fraction of tileSize. */
  readonly maxChestProtrusionRatio: number;
  readonly build: (ctx: WallBuildContext) => THREE.Group;
}

function deterministicRand(seed: number, idx: number): number {
  let h = Math.imul(seed ^ 0x85ebca6b, 3266489917) ^ Math.imul(idx + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Apply true per-face world-metric UVs to any Three.js BoxGeometry so every face (+-X, +-Y, +-Z)
 * samples 1.0 m x 1.0 m textures at 1:1 physical aspect ratio with zero stretching.
 *
 * When `alignVToLongest` is true (for timber beams/bars), faces wider than tall rotate UVs 90°
 * so vertical wood grain always runs cleanly along the timber's length.
 */
export function applyBoxWorldUvs(
  geo: THREE.BoxGeometry,
  sx: number,
  sy: number,
  sz: number,
  metersPerRepeat = 1.0,
  phaseX = 0,
  phaseY = 0,
  alignVToLongest = false
): THREE.BoxGeometry {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  // Three.js BoxGeometry face order: +X (sz,sy), -X (sz,sy), +Y (sx,sz), -Y (sx,sz), +Z (sx,sy), -Z (sx,sy)
  const faceDims: readonly (readonly [number, number])[] = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  const offU = phaseX / metersPerRepeat;
  const offV = phaseY / metersPerRepeat;

  for (let face = 0; face < 6; face++) {
    const [fw, fh] = faceDims[face]!;
    const rot = alignVToLongest && fw > fh;
    const repU = (rot ? fh : fw) / metersPerRepeat;
    const repV = (rot ? fw : fh) / metersPerRepeat;
    const base = face * 4;
    for (let k = 0; k < 4; k++) {
      const idx = base + k;
      const u0 = uv.getX(idx);
      const v0 = uv.getY(idx);
      if (rot) {
        uv.setXY(idx, v0 * repU + offU, u0 * repV + offV);
      } else {
        uv.setXY(idx, u0 * repU + offU, v0 * repV + offV);
      }
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Add continuous floor plinth & ceiling cornice bands of exact width `s` (zero overlap with
 * neighboring tiles, distinct Z offset from corner pilasters to prevent z-fighting).
 */
function addSocketTrimBands(
  group: THREE.Group,
  s: number,
  h: number,
  phase: number,
  mats: MaterialLibrary,
  useTimberCornice: boolean
): void {
  const zFace = -s / 2;

  // Floor baseboard plinth (0 .. PLINTH_HEIGHT), strictly proud of wall at +0.011 m
  const plinthGeo = applyBoxWorldUvs(
    new THREE.BoxGeometry(s, PLINTH_HEIGHT, 0.022),
    s,
    PLINTH_HEIGHT,
    0.022,
    1.0,
    phase,
    0
  );
  const plinth = new THREE.Mesh(plinthGeo, mats.trimStone);
  plinth.position.set(0, PLINTH_HEIGHT / 2, zFace + 0.011);
  group.add(plinth);

  // Ceiling cornice / timber header beam (h - CORNICE_HEIGHT .. h), strictly proud at +0.015 m
  const corniceGeo = applyBoxWorldUvs(
    new THREE.BoxGeometry(s, CORNICE_HEIGHT, 0.03),
    s,
    CORNICE_HEIGHT,
    0.03,
    1.0,
    phase,
    0,
    useTimberCornice
  );
  const cornice = new THREE.Mesh(corniceGeo, useTimberCornice ? mats.timberWood : mats.trimStone);
  cornice.position.set(0, h - CORNICE_HEIGHT / 2, zFace + 0.015);
  group.add(cornice);
}

/**
 * Non-overlapping wall backing slab of exact width `s` (spans -s/2 .. +s/2).
 * Eliminates the 16 cm coplanar overlap between neighboring straight walls that caused z-fighting;
 * outer 90-degree corners are sealed separately behind the corner by tileBuilder.
 */
function buildWatertightBackingSlab(
  ctx: WallBuildContext,
  mat: THREE.Material
): THREE.Mesh {
  const s = ctx.tileSize;
  const h = ctx.wallHeight;
  const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
  const geo = applyBoxWorldUvs(
    new THREE.BoxGeometry(s, h, WALL_THICKNESS),
    s,
    h,
    WALL_THICKNESS,
    1.0,
    phase,
    0
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, h / 2, -s / 2 - WALL_THICKNESS / 2);
  return mesh;
}

function biomeBaseMaterial(ctx: WallBuildContext): THREE.Material {
  switch (ctx.biome) {
    case "ancient_sanctum":
      return ctx.mats.wallSanctum;
    case "mossy_cistern":
      return ctx.mats.wallDamp;
    case "timber_catacombs":
      return ctx.mats.wallCrackedBricks;
    default:
      return ctx.mats.wallBricks;
  }
}

// --- Kit Builders ---

const brickPlainKit: WallKitSpec = {
  id: "brick_plain",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.03,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
    const mat = ctx.biome === "ancient_sanctum" ? ctx.mats.wallSanctum : ctx.mats.wallBricks;
    g.add(buildWatertightBackingSlab(ctx, mat));
    addSocketTrimBands(g, s, ctx.wallHeight, phase, ctx.mats, false);
    return g;
  },
};

/** Aged, fractured masonry with authentic angular per-block stone cracks (no crooked floating blocks). */
const brickCrackedKit: WallKitSpec = {
  id: "brick_cracked",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.035,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
    g.add(buildWatertightBackingSlab(ctx, ctx.mats.wallCrackedBricks));
    addSocketTrimBands(g, s, ctx.wallHeight, phase, ctx.mats, false);

    // Subtle chiseled dado string-course band at waist height (~0.95 m) for clean architectural depth
    const dadoGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(s, 0.042, 0.014),
      s,
      0.042,
      0.014,
      1.0,
      phase,
      0.95
    );
    const dado = new THREE.Mesh(dadoGeo, ctx.mats.trimStone);
    dado.position.set(0, 0.95, -s / 2 + 0.007);
    g.add(dado);
    return g;
  },
};

/** Irregular rough-hewn quarry fieldstone with clean stepped stone base plinth (zero mismatched slabs). */
const irregularStonesKit: WallKitSpec = {
  id: "irregular_stones",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.04,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
    g.add(buildWatertightBackingSlab(ctx, ctx.mats.wallIrregularStone));
    addSocketTrimBands(g, s, h, phase, ctx.mats, false);

    // Subtle stepped stone foundation curb right above plinth (zero floating patches)
    const curbH = 0.055;
    const curbGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(s, curbH, 0.016),
      s,
      curbH,
      0.016,
      1.0,
      phase,
      PLINTH_HEIGHT
    );
    const curb = new THREE.Mesh(curbGeo, ctx.mats.trimStone);
    curb.position.set(0, PLINTH_HEIGHT + curbH / 2, -s / 2 + 0.008);
    g.add(curb);
    return g;
  },
};

/** Timber-braced catacomb wall: clean non-overlapping post-and-rail frame + diagonal strut + iron pins. */
const timberBracedKit: WallKitSpec = {
  id: "timber_braced",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.065,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;

    g.add(buildWatertightBackingSlab(ctx, ctx.mats.wallCrackedBricks));
    addSocketTrimBands(g, s, h, phase, ctx.mats, true);

    const beamT = Math.min(0.03, s * 0.056);
    const stileW = 0.036;
    const innerW = Math.max(0.14, s - 2 * stileW);
    const frameBot = PLINTH_HEIGHT;
    const frameTop = h - CORNICE_HEIGHT;
    const stileH = frameTop - frameBot;

    // Pair of vertical timber stiles framing the bay (strictly inside [frameBot, frameTop], zero overlap with trim!)
    for (const sx of [-1, 1]) {
      const stileGeo = applyBoxWorldUvs(
        new THREE.BoxGeometry(stileW, stileH, beamT),
        stileW,
        stileH,
        beamT,
        0.7,
        0,
        0,
        true
      );
      const stile = new THREE.Mesh(stileGeo, ctx.mats.timberWood);
      stile.position.set(sx * (s / 2 - stileW / 2), frameBot + stileH / 2, zFace + beamT / 2);
      g.add(stile);
    }

    // Horizontal dark wood rails neatly mortised BETWEEN the vertical stiles (zero coplanar intersections!)
    const yMid = 1.15;
    const yTopRail = frameTop - 0.16;
    for (const yBar of [0.46, yMid, yTopRail]) {
      const barGeo = applyBoxWorldUvs(
        new THREE.BoxGeometry(innerW, 0.052, beamT * 0.92),
        innerW,
        0.052,
        beamT * 0.92,
        0.7,
        0,
        yBar,
        true
      );
      const bar = new THREE.Mesh(barGeo, ctx.mats.timberWood);
      bar.position.set(0, yBar, zFace + (beamT * 0.92) / 2);
      g.add(bar);

      // Small iron bolts seated cleanly proud of rail face
      for (const sx of [-0.36, 0.36]) {
        const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.008), ctx.mats.ironGrate);
        bolt.position.set(sx * innerW, yBar, zFace + beamT * 0.92 + 0.004);
        g.add(bolt);
      }
    }

    // Diagonal timber strut recessed 2 mm behind rail faces so joinery never z-fights
    const spanY = yTopRail - yMid - 0.052;
    const spanX = innerW - 0.05;
    const diagLen = Math.hypot(spanX, spanY) - 0.02;
    const diagT = beamT * 0.72;
    const diagGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(0.038, diagLen, diagT),
      0.038,
      diagLen,
      diagT,
      0.7,
      0,
      0,
      true
    );
    const diag = new THREE.Mesh(diagGeo, ctx.mats.timberWood);
    diag.position.set(0, (yMid + yTopRail) / 2, zFace + diagT / 2);
    const sign = deterministicRand(ctx.faceSeed, 99) < 0.5 ? 1 : -1;
    diag.rotation.z = sign * Math.atan2(spanX, spanY);
    g.add(diag);

    return g;
  },
};

/**
 * Concave stone niche obeying the proven r = 1 corner-safe bound:
 *   recessHalfWidthRatio (0.22) + recessDepthRatio (0.22) = 0.44 <= 0.46
 * Uses exact width `s` with continuous world-metric UVs so zero overlap occurs with neighboring walls.
 */
const concaveNicheKit: WallKitSpec = {
  id: "concave_niche",
  recessHalfWidthRatio: 0.22,
  recessDepthRatio: 0.22,
  maxChestProtrusionRatio: 0.04,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const wallMat = biomeBaseMaterial(ctx);

    const nicheBot = 1.02;
    const nicheTop = 1.54;
    const nicheH = nicheTop - nicheBot;
    const nicheW = s * (concaveNicheKit.recessHalfWidthRatio * 2); // 0.44 * s
    const recessDepth = s * concaveNicheKit.recessDepthRatio;       // 0.22 * s
    const sideW = (s - nicheW) * 0.5;
    const zFace = -s / 2;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;

    const bot = new THREE.Mesh(
      applyBoxWorldUvs(
        new THREE.BoxGeometry(s, nicheBot, WALL_THICKNESS),
        s,
        nicheBot,
        WALL_THICKNESS,
        1.0,
        phase,
        0
      ),
      wallMat
    );
    bot.position.set(0, nicheBot / 2, zFace - WALL_THICKNESS / 2);
    g.add(bot);

    const topH = h - nicheTop;
    const top = new THREE.Mesh(
      applyBoxWorldUvs(
        new THREE.BoxGeometry(s, topH, WALL_THICKNESS),
        s,
        topH,
        WALL_THICKNESS,
        1.0,
        phase,
        nicheTop
      ),
      wallMat
    );
    top.position.set(0, nicheTop + topH / 2, zFace - WALL_THICKNESS / 2);
    g.add(top);

    const jambL = new THREE.Mesh(
      applyBoxWorldUvs(
        new THREE.BoxGeometry(sideW, nicheH, recessDepth),
        sideW,
        nicheH,
        recessDepth,
        1.0,
        phase,
        nicheBot
      ),
      wallMat
    );
    jambL.position.set(-s / 2 + sideW / 2, nicheBot + nicheH / 2, zFace - recessDepth / 2);
    g.add(jambL);

    const jambR = new THREE.Mesh(
      applyBoxWorldUvs(
        new THREE.BoxGeometry(sideW, nicheH, recessDepth),
        sideW,
        nicheH,
        recessDepth,
        1.0,
        phase + s - sideW,
        nicheBot
      ),
      wallMat
    );
    jambR.position.set(s / 2 - sideW / 2, nicheBot + nicheH / 2, zFace - recessDepth / 2);
    g.add(jambR);

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(nicheW + 0.02, nicheH + 0.02, 0.04),
      ctx.mats.pitDarkStone
    );
    back.position.set(0, nicheBot + nicheH / 2, zFace - recessDepth - 0.02);
    g.add(back);

    // Carved stone shelf sill + lintel cap with world-metric UVs
    const ledgeW = nicheW + 0.036;
    const ledgeD = recessDepth + 0.022;
    const ledge = new THREE.Mesh(
      applyBoxWorldUvs(new THREE.BoxGeometry(ledgeW, 0.032, ledgeD), ledgeW, 0.032, ledgeD, 1.0, 0, 0),
      ctx.mats.trimStone
    );
    ledge.position.set(0, nicheBot + 0.016, zFace - recessDepth / 2 + 0.011);
    g.add(ledge);

    const headW = nicheW + 0.04;
    const header = new THREE.Mesh(
      applyBoxWorldUvs(new THREE.BoxGeometry(headW, 0.04, 0.024), headW, 0.04, 0.024, 1.0, 0, 0),
      ctx.mats.trimStone
    );
    header.position.set(0, nicheTop + 0.02, zFace + 0.012);
    g.add(header);

    addSocketTrimBands(g, s, h, phase, ctx.mats, ctx.biome === "timber_catacombs");

    const prop = ctx.assets.instantiateOverride("wall_niche_prop");
    if (prop) {
      ctx.mats.applyDungeonFog(prop);
      prop.position.set(0, nicheBot + 0.035, zFace - recessDepth * 0.55);
      g.add(prop);
    }

    return g;
  },
};

const romanPlaqueKit: WallKitSpec = {
  id: "roman_plaque",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.045,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
    g.add(buildWatertightBackingSlab(ctx, biomeBaseMaterial(ctx)));
    addSocketTrimBands(g, s, ctx.wallHeight, phase, ctx.mats, ctx.biome === "timber_catacombs");

    const plaqueW = Math.min(0.32, s * 0.6);
    const label = ctx.romanLabel ?? "I";
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(plaqueW, plaqueW, 0.022),
      ctx.mats.getRomanPlaqueMaterial(label)
    );
    plaque.position.set(0, 1.38, -s / 2 + 0.011);
    g.add(plaque);
    return g;
  },
};

/** Central registry of all procedural WallKitSpecs (add new wall styles here!). */
export const WALL_KIT_REGISTRY: Readonly<Record<WallKitId, WallKitSpec>> = {
  brick_plain: brickPlainKit,
  brick_cracked: brickCrackedKit,
  irregular_stones: irregularStonesKit,
  timber_braced: timberBracedKit,
  concave_niche: concaveNicheKit,
  roman_plaque: romanPlaqueKit,
};

/** Build a wall face using either an AssetRegistry `.glb` override or the registered procedural kit. */
export function buildWallKit(kitId: WallKitId, ctx: WallBuildContext): THREE.Object3D {
  const override = ctx.assets.instantiateOverride(`wall_kit:${kitId}`);
  if (override) {
    ctx.mats.applyDungeonFog(override);
    return override;
  }
  return WALL_KIT_REGISTRY[kitId].build(ctx);
}
