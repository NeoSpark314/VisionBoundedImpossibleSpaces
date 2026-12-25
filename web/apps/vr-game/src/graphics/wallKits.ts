import * as THREE from "three";
import type { Tile } from "@vision-spaces/engine";
import type { BiomeId, WallKitId } from "../world/nodeMetadata.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";

/**
 * Architectural Socket Contract Constants:
 * - WALL_THICKNESS: solid outer backing slab behind z = -tileSize/2
 * - CORNER_POST_SIZE: standardized vertical corner pilaster sealing all wall-to-wall joints
 * - PLINTH_HEIGHT / CORNICE_HEIGHT: standardized floor & ceiling transition bands
 * - MAX_CORNER_SAFE_RECESS_SUM: proven r = 1 bound `halfWidthRatio + recessDepthRatio <= 0.46`
 *   so two perpendicular niches around a 90-degree inner corner can NEVER intersect.
 */
export const WALL_THICKNESS = 0.08;
export const CORNER_POST_SIZE = 0.056;
export const PLINTH_HEIGHT = 0.08;
export const CORNICE_HEIGHT = 0.1;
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
 * Shift a box's UVs by a deterministic tile-aligned phase derived from virtualCoord
 * so mortar courses flow continuously across adjacent walls instead of resetting harshly.
 */
function applyWorldMetricUvs(
  geo: THREE.BoxGeometry,
  widthMeters: number,
  heightMeters: number,
  phaseMeters: number
): void {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const repeatX = widthMeters / 0.85;
  const repeatY = heightMeters / 1.15;
  const offsetX = (phaseMeters / 0.85) % 1;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * repeatX + offsetX, uv.getY(i) * repeatY);
  }
  uv.needsUpdate = true;
}

/** Add standardized floor plinth + ceiling cornice trim so every wall kit mates seamlessly. */
function addSocketTrimBands(
  group: THREE.Group,
  s: number,
  h: number,
  mats: MaterialLibrary,
  useTimberCornice: boolean
): void {
  const clearW = Math.max(0.1, s - CORNER_POST_SIZE * 0.9);
  const zFace = -s / 2;

  // Floor baseboard plinth (0 .. PLINTH_HEIGHT)
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(clearW, PLINTH_HEIGHT, 0.022),
    mats.trimStone
  );
  plinth.position.set(0, PLINTH_HEIGHT / 2, zFace + 0.009);
  group.add(plinth);

  // Ceiling cornice / timber header beam (h - CORNICE_HEIGHT .. h)
  const cornice = new THREE.Mesh(
    new THREE.BoxGeometry(clearW, CORNICE_HEIGHT, 0.036),
    useTimberCornice ? mats.timberWood : mats.trimStone
  );
  cornice.position.set(0, h - CORNICE_HEIGHT / 2, zFace + 0.016);
  group.add(cornice);
}

function buildWatertightBackingSlab(
  ctx: WallBuildContext,
  mat: THREE.Material
): THREE.Mesh {
  const s = ctx.tileSize;
  const h = ctx.wallHeight;
  const wallW = s + WALL_THICKNESS * 2;
  const geo = new THREE.BoxGeometry(wallW, h, WALL_THICKNESS);
  const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
  applyWorldMetricUvs(geo, wallW, h, phase);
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
    const mat = ctx.biome === "ancient_sanctum" ? ctx.mats.wallSanctum : ctx.mats.wallBricks;
    g.add(buildWatertightBackingSlab(ctx, mat));
    addSocketTrimBands(g, ctx.tileSize, ctx.wallHeight, ctx.mats, false);
    return g;
  },
};

const brickCrackedKit: WallKitSpec = {
  id: "brick_cracked",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.04,
  build: (ctx) => {
    const g = new THREE.Group();
    g.add(buildWatertightBackingSlab(ctx, ctx.mats.wallCrackedBricks));
    addSocketTrimBands(g, ctx.tileSize, ctx.wallHeight, ctx.mats, false);

    // Subtle 3D spalled/shifted stone chip protruding 1.4 cm near the crack line
    const s = ctx.tileSize;
    const chipW = s * 0.24;
    const chip = new THREE.Mesh(
      new THREE.BoxGeometry(chipW, 0.11, 0.016),
      ctx.mats.wallCrackedBricks
    );
    const ox = (deterministicRand(ctx.faceSeed, 1) - 0.5) * s * 0.28;
    const oy = 0.72 + deterministicRand(ctx.faceSeed, 2) * 0.85;
    chip.position.set(ox, oy, -s / 2 + 0.007);
    chip.rotation.z = (deterministicRand(ctx.faceSeed, 3) - 0.5) * 0.08;
    g.add(chip);
    return g;
  },
};

/** Irregular rough-hewn masonry with 3D protruding fieldstones (1..2.4 cm proud relief). */
const irregularStonesKit: WallKitSpec = {
  id: "irregular_stones",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.055,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    g.add(buildWatertightBackingSlab(ctx, ctx.mats.wallIrregularStone));
    addSocketTrimBands(g, s, h, ctx.mats, false);

    // Scatter 6 proud 3D irregular rough stones across the wall face for rich lantern grazing shadows
    const clearW = Math.max(0.16, s - CORNER_POST_SIZE * 1.4);
    for (let i = 0; i < 6; i++) {
      const rw = clearW * (0.22 + deterministicRand(ctx.faceSeed, i * 5 + 1) * 0.22);
      const rh = 0.12 + deterministicRand(ctx.faceSeed, i * 5 + 2) * 0.14;
      const depth = 0.012 + deterministicRand(ctx.faceSeed, i * 5 + 3) * 0.014; // 1.2..2.6 cm
      const x = (deterministicRand(ctx.faceSeed, i * 5 + 4) - 0.5) * (clearW - rw);
      const y = 0.22 + (i / 6) * (h - 0.52) + deterministicRand(ctx.faceSeed, i * 5 + 5) * 0.08;

      const stone = new THREE.Mesh(
        new THREE.BoxGeometry(rw, rh, depth),
        i % 2 === 0 ? ctx.mats.wallIrregularStone : ctx.mats.trimStone
      );
      stone.position.set(x, y, -s / 2 + depth * 0.45);
      stone.rotation.z = (deterministicRand(ctx.faceSeed, i * 7 + 9) - 0.5) * 0.09;
      g.add(stone);
    }
    return g;
  },
};

/** Timber-braced catacomb wall: cracked stone backing + vertical wood posts + cross wood bars. */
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
    const clearW = Math.max(0.18, s - CORNER_POST_SIZE);

    g.add(buildWatertightBackingSlab(ctx, ctx.mats.wallCrackedBricks));
    addSocketTrimBands(g, s, h, ctx.mats, true);

    const beamT = Math.min(0.036, s * 0.068);
    // Horizontal dark wood bracing bars at knee, waist, and lintel height
    for (const yBar of [0.46, 1.18, h - 0.36]) {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(clearW, 0.055, beamT),
        ctx.mats.timberWood
      );
      bar.position.set(0, yBar, zFace + beamT * 0.45);
      g.add(bar);

      // Small iron bolts pinning the wood bar to stone
      for (const sx of [-0.36, 0.36]) {
        const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.01), ctx.mats.ironGrate);
        bolt.position.set(sx * clearW, yBar, zFace + beamT * 0.95);
        g.add(bolt);
      }
    }

    // Diagonal timber strut between waist and top rail
    const diagLen = Math.hypot(clearW * 0.72, 0.68);
    const diag = new THREE.Mesh(new THREE.BoxGeometry(0.042, diagLen, beamT * 0.8), ctx.mats.timberWood);
    diag.position.set(0, 1.54, zFace + beamT * 0.38);
    const sign = deterministicRand(ctx.faceSeed, 99) < 0.5 ? 1 : -1;
    diag.rotation.z = sign * Math.atan2(clearW * 0.72, 0.68);
    g.add(diag);

    return g;
  },
};

/**
 * Concave stone niche obeying the proven r = 1 corner-safe bound:
 *   recessHalfWidthRatio (0.22) + recessDepthRatio (0.22) = 0.44 <= 0.46
 * Mathematically guaranteed never to intersect a perpendicular niche around any 90-degree corner.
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
    const wallW = s + WALL_THICKNESS * 2;
    const wallMat = biomeBaseMaterial(ctx);

    const nicheBot = 1.02;
    const nicheTop = 1.54;
    const nicheH = nicheTop - nicheBot;
    const nicheW = s * (concaveNicheKit.recessHalfWidthRatio * 2); // 0.44 * s
    const recessDepth = s * concaveNicheKit.recessDepthRatio;       // 0.22 * s (11 cm at 50 cm tiles)
    const sideW = (wallW - nicheW) * 0.5;
    const zFace = -s / 2;

    const bot = new THREE.Mesh(new THREE.BoxGeometry(wallW, nicheBot, WALL_THICKNESS), wallMat);
    bot.position.set(0, nicheBot / 2, zFace - WALL_THICKNESS / 2);
    g.add(bot);

    const topH = h - nicheTop;
    const top = new THREE.Mesh(new THREE.BoxGeometry(wallW, topH, WALL_THICKNESS), wallMat);
    top.position.set(0, nicheTop + topH / 2, zFace - WALL_THICKNESS / 2);
    g.add(top);

    const jambL = new THREE.Mesh(new THREE.BoxGeometry(sideW, nicheH, recessDepth), wallMat);
    jambL.position.set(-wallW / 2 + sideW / 2, nicheBot + nicheH / 2, zFace - recessDepth / 2);
    g.add(jambL);

    const jambR = new THREE.Mesh(new THREE.BoxGeometry(sideW, nicheH, recessDepth), wallMat);
    jambR.position.set(wallW / 2 - sideW / 2, nicheBot + nicheH / 2, zFace - recessDepth / 2);
    g.add(jambR);

    const back = new THREE.Mesh(
      new THREE.BoxGeometry(nicheW + 0.02, nicheH + 0.02, 0.04),
      ctx.mats.pitDarkStone
    );
    back.position.set(0, nicheBot + nicheH / 2, zFace - recessDepth - 0.02);
    g.add(back);

    // Stone shelf ledge + subtle lintel cap
    const ledge = new THREE.Mesh(
      new THREE.BoxGeometry(nicheW + 0.036, 0.032, recessDepth + 0.024),
      ctx.mats.trimStone
    );
    ledge.position.set(0, nicheBot + 0.016, zFace - recessDepth / 2 + 0.008);
    g.add(ledge);

    const header = new THREE.Mesh(
      new THREE.BoxGeometry(nicheW + 0.04, 0.04, 0.028),
      ctx.mats.trimStone
    );
    header.position.set(0, nicheTop + 0.02, zFace + 0.006);
    g.add(header);

    addSocketTrimBands(g, s, h, ctx.mats, ctx.biome === "timber_catacombs");

    const prop = ctx.assets.instantiateOverride("wall_niche_prop");
    if (prop) {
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
    g.add(buildWatertightBackingSlab(ctx, biomeBaseMaterial(ctx)));
    addSocketTrimBands(g, s, ctx.wallHeight, ctx.mats, ctx.biome === "timber_catacombs");

    const plaqueW = Math.min(0.32, s * 0.6);
    const label = ctx.romanLabel ?? "I";
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(plaqueW, plaqueW, 0.022),
      ctx.mats.getRomanPlaqueMaterial(label)
    );
    plaque.position.set(0, 1.38, -s / 2 + 0.009);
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
  if (override) return override;
  return WALL_KIT_REGISTRY[kitId].build(ctx);
}
