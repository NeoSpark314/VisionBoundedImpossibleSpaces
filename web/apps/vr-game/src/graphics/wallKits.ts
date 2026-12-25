import * as THREE from "three";
import type { Tile } from "@vision-spaces/engine";
import type { BiomeId, WallKitId } from "../world/nodeMetadata.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";

/**
 * Architectural Socket Contract Constants:
 * - WALL_THICKNESS: static Rapier physics collider thickness behind z = -tileSize/2
 *   (visual walls are pure zero-overlap FrontSide shells at z = -tileSize/2 -> mathematically zero corner z-fighting!)
 * - CORNER_POST_SIZE: vertical corner pilaster placed ONLY at true concave 90-degree corners
 * - PLINTH_HEIGHT / CORNICE_HEIGHT: trim bands cleanly trimmed by insetL/insetR to butt flush against pilasters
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
  /** Width of any concave corner pilaster on the left (-X) edge of this face (0 if open/straight). */
  readonly insetL: number;
  /** Width of any concave corner pilaster on the right (+X) edge of this face (0 if open/straight). */
  readonly insetR: number;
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
 * Apply true world-metric UVs to a Three.js PlaneGeometry (1.0 m x 1.0 m per repeat, zero stretching).
 */
export function applyPlaneWorldUvs(
  geo: THREE.PlaneGeometry,
  widthMeters: number,
  heightMeters: number,
  metersPerRepeat = 1.0,
  phaseX = 0,
  phaseY = 0,
  rotate90 = false
): THREE.PlaneGeometry {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const repU = (rotate90 ? heightMeters : widthMeters) / metersPerRepeat;
  const repV = (rotate90 ? widthMeters : heightMeters) / metersPerRepeat;
  const offU = phaseX / metersPerRepeat;
  const offV = phaseY / metersPerRepeat;
  for (let i = 0; i < uv.count; i++) {
    const u0 = uv.getX(i);
    const v0 = uv.getY(i);
    if (rotate90) {
      uv.setXY(i, v0 * repU + offU, u0 * repV + offV);
    } else {
      uv.setXY(i, u0 * repU + offU, v0 * repV + offV);
    }
  }
  uv.needsUpdate = true;
  return geo;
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

/** Compute clear horizontal span & center X after trimming for concave corner pilasters. */
function clearSpan(ctx: WallBuildContext): { width: number; centerX: number } {
  const width = Math.max(0.08, ctx.tileSize - ctx.insetL - ctx.insetR);
  const centerX = (ctx.insetL - ctx.insetR) * 0.5;
  return { width, centerX };
}

/**
 * Add floor plinth & ceiling cornice trimmed cleanly by `insetL`/`insetR` so they butt flush
 * against concave corner pilasters with ZERO interpenetration or coplanar z-fighting.
 */
function addSocketTrimBands(
  group: THREE.Group,
  ctx: WallBuildContext,
  phase: number,
  useTimberCornice: boolean
): void {
  const s = ctx.tileSize;
  const h = ctx.wallHeight;
  const zFace = -s / 2;
  const { width, centerX } = clearSpan(ctx);

  // Floor baseboard plinth (0 .. PLINTH_HEIGHT), proud of wall at +0.011 m
  const plinthGeo = applyBoxWorldUvs(
    new THREE.BoxGeometry(width, PLINTH_HEIGHT, 0.022),
    width,
    PLINTH_HEIGHT,
    0.022,
    1.0,
    phase + ctx.insetL,
    0
  );
  const plinth = new THREE.Mesh(plinthGeo, ctx.mats.trimStone);
  plinth.position.set(centerX, PLINTH_HEIGHT / 2, zFace + 0.011);
  group.add(plinth);

  // Ceiling cornice / timber header beam (h - CORNICE_HEIGHT .. h), proud at +0.015 m
  const corniceGeo = applyBoxWorldUvs(
    new THREE.BoxGeometry(width, CORNICE_HEIGHT, 0.03),
    width,
    CORNICE_HEIGHT,
    0.03,
    1.0,
    phase + ctx.insetL,
    0,
    useTimberCornice
  );
  const cornice = new THREE.Mesh(corniceGeo, useTimberCornice ? ctx.mats.timberWood : ctx.mats.trimStone);
  cornice.position.set(centerX, h - CORNICE_HEIGHT / 2, zFace + 0.015);
  group.add(cornice);
}

/**
 * Pure FrontSide wall surface shell at `z = -s / 2` (exact width `s`, height `h`).
 * Zero side end-caps and zero backing volume inside adjacent solid tiles -> mathematically
 * impossible to z-fight at straight wall seams OR convex 90-degree turn corners!
 */
function buildWallSurfacePlane(
  ctx: WallBuildContext,
  mat: THREE.Material
): THREE.Mesh {
  const s = ctx.tileSize;
  const h = ctx.wallHeight;
  const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
  const geo = applyPlaneWorldUvs(new THREE.PlaneGeometry(s, h), s, h, 1.0, phase, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, h / 2, -s / 2);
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
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * ctx.tileSize;
    const mat = ctx.biome === "ancient_sanctum" ? ctx.mats.wallSanctum : ctx.mats.wallBricks;
    g.add(buildWallSurfacePlane(ctx, mat));
    addSocketTrimBands(g, ctx, phase, false);
    return g;
  },
};

/** Aged, fractured masonry with authentic angular per-block stone cracks and clean dado band. */
const brickCrackedKit: WallKitSpec = {
  id: "brick_cracked",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.035,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
    const { width, centerX } = clearSpan(ctx);
    g.add(buildWallSurfacePlane(ctx, ctx.mats.wallCrackedBricks));
    addSocketTrimBands(g, ctx, phase, false);

    // Subtle chiseled dado string-course band trimmed cleanly to corner pilasters
    const dadoGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(width, 0.042, 0.014),
      width,
      0.042,
      0.014,
      1.0,
      phase + ctx.insetL,
      0.95
    );
    const dado = new THREE.Mesh(dadoGeo, ctx.mats.trimStone);
    dado.position.set(centerX, 0.95, -s / 2 + 0.007);
    g.add(dado);
    return g;
  },
};

/** Irregular rough-hewn quarry fieldstone with clean stepped stone foundation curb. */
const irregularStonesKit: WallKitSpec = {
  id: "irregular_stones",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.04,
  build: (ctx) => {
    const g = new THREE.Group();
    const s = ctx.tileSize;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;
    const { width, centerX } = clearSpan(ctx);
    g.add(buildWallSurfacePlane(ctx, ctx.mats.wallIrregularStone));
    addSocketTrimBands(g, ctx, phase, false);

    // Subtle stepped stone foundation curb strictly above plinth (zero overlap)
    const curbH = 0.055;
    const curbGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(width, curbH, 0.016),
      width,
      curbH,
      0.016,
      1.0,
      phase + ctx.insetL,
      PLINTH_HEIGHT
    );
    const curb = new THREE.Mesh(curbGeo, ctx.mats.trimStone);
    curb.position.set(centerX, PLINTH_HEIGHT + curbH / 2, -s / 2 + 0.008);
    g.add(curb);
    return g;
  },
};

/** Timber-braced catacomb wall: non-overlapping post-and-rail frame trimmed to corner pilasters. */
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
    const { width, centerX } = clearSpan(ctx);

    g.add(buildWallSurfacePlane(ctx, ctx.mats.wallCrackedBricks));
    addSocketTrimBands(g, ctx, phase, true);

    const beamT = Math.min(0.028, s * 0.054);
    const stileW = 0.034;
    const needStileL = ctx.insetL === 0;
    const needStileR = ctx.insetR === 0;
    const innerW = Math.max(0.1, width - (needStileL ? stileW : 0) - (needStileR ? stileW : 0));
    const innerCenterX = centerX + ((needStileL ? stileW : 0) - (needStileR ? stileW : 0)) * 0.5;
    const frameBot = PLINTH_HEIGHT;
    const frameTop = h - CORNICE_HEIGHT;
    const stileH = frameTop - frameBot;

    // Only emit bay side stiles where a corner pilaster isn't already framing that edge
    if (needStileL) {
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
      stile.position.set(centerX - width / 2 + stileW / 2, frameBot + stileH / 2, zFace + beamT / 2);
      g.add(stile);
    }
    if (needStileR) {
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
      stile.position.set(centerX + width / 2 - stileW / 2, frameBot + stileH / 2, zFace + beamT / 2);
      g.add(stile);
    }

    // Horizontal dark wood rails neatly mortised between stiles/pilasters (zero coplanar intersections)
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
      bar.position.set(innerCenterX, yBar, zFace + (beamT * 0.92) / 2);
      g.add(bar);

      for (const sx of [-0.36, 0.36]) {
        const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.008), ctx.mats.ironGrate);
        bolt.position.set(innerCenterX + sx * innerW, yBar, zFace + beamT * 0.92 + 0.004);
        g.add(bolt);
      }
    }

    // Diagonal timber strut recessed behind rail faces so joinery never z-fights
    const spanY = yTopRail - yMid - 0.052;
    const spanX = Math.max(0.08, innerW - 0.05);
    const diagLen = Math.hypot(spanX, spanY) - 0.02;
    const diagT = beamT * 0.72;
    const diagGeo = applyBoxWorldUvs(
      new THREE.BoxGeometry(0.036, diagLen, diagT),
      0.036,
      diagLen,
      diagT,
      0.7,
      0,
      0,
      true
    );
    const diag = new THREE.Mesh(diagGeo, ctx.mats.timberWood);
    diag.position.set(innerCenterX, (yMid + yTopRail) / 2, zFace + diagT / 2);
    const sign = deterministicRand(ctx.faceSeed, 99) < 0.5 ? 1 : -1;
    diag.rotation.z = sign * Math.atan2(spanX, spanY);
    g.add(diag);

    return g;
  },
};

/**
 * Concave stone niche obeying the proven r = 1 corner-safe bound:
 *   recessHalfWidthRatio (0.22) + recessDepthRatio (0.22) = 0.44 <= 0.46
 * Constructed strictly from non-overlapping FrontSide planes (4 front surround + 5 inner cavity)
 * so zero coplanar faces exist even at convex 90-degree turns or adjacent perpendicular niches!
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
    const midY = nicheBot + nicheH / 2;
    const nicheW = s * (concaveNicheKit.recessHalfWidthRatio * 2); // 0.44 * s
    const recessDepth = s * concaveNicheKit.recessDepthRatio;       // 0.22 * s
    const sideW = (s - nicheW) * 0.5;
    const zFace = -s / 2;
    const phase = (ctx.virtualCoord[0] + ctx.virtualCoord[1]) * s;

    // 1. Four non-overlapping FrontSide surround planes at z = zFace
    const bot = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(s, nicheBot), s, nicheBot, 1.0, phase, 0),
      wallMat
    );
    bot.position.set(0, nicheBot / 2, zFace);
    g.add(bot);

    const topH = h - nicheTop;
    const top = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(s, topH), s, topH, 1.0, phase, nicheTop),
      wallMat
    );
    top.position.set(0, nicheTop + topH / 2, zFace);
    g.add(top);

    const jambL = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(sideW, nicheH), sideW, nicheH, 1.0, phase, nicheBot),
      wallMat
    );
    jambL.position.set(-s / 2 + sideW / 2, midY, zFace);
    g.add(jambL);

    const jambR = new THREE.Mesh(
      applyPlaneWorldUvs(
        new THREE.PlaneGeometry(sideW, nicheH),
        sideW,
        nicheH,
        1.0,
        phase + s - sideW,
        nicheBot
      ),
      wallMat
    );
    jambR.position.set(s / 2 - sideW / 2, midY, zFace);
    g.add(jambR);

    // 2. Five non-overlapping inward-facing cavity planes (zero exterior faces!)
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(nicheW, nicheH),
      ctx.mats.pitDarkStone
    );
    back.position.set(0, midY, zFace - recessDepth);
    g.add(back);

    const innerL = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(recessDepth, nicheH), recessDepth, nicheH, 1.0, 0, nicheBot),
      wallMat
    );
    innerL.rotation.y = Math.PI / 2;
    innerL.position.set(-nicheW / 2, midY, zFace - recessDepth / 2);
    g.add(innerL);

    const innerR = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(recessDepth, nicheH), recessDepth, nicheH, 1.0, 0, nicheBot),
      wallMat
    );
    innerR.rotation.y = -Math.PI / 2;
    innerR.position.set(nicheW / 2, midY, zFace - recessDepth / 2);
    g.add(innerR);

    const innerTop = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(nicheW, recessDepth), nicheW, recessDepth, 1.0, 0, 0),
      ctx.mats.trimStone
    );
    innerTop.rotation.x = Math.PI / 2;
    innerTop.position.set(0, nicheTop, zFace - recessDepth / 2);
    g.add(innerTop);

    const innerBot = new THREE.Mesh(
      applyPlaneWorldUvs(new THREE.PlaneGeometry(nicheW, recessDepth), nicheW, recessDepth, 1.0, 0, 0),
      ctx.mats.trimStone
    );
    innerBot.rotation.x = -Math.PI / 2;
    innerBot.position.set(0, nicheBot, zFace - recessDepth / 2);
    g.add(innerBot);

    // 3. Carved stone sill lip (strictly proud of zFace, non-coplanar with innerBot/jambs)
    const sillW = nicheW + 0.032;
    const sillH = 0.028;
    const sillD = 0.022;
    const sill = new THREE.Mesh(
      applyBoxWorldUvs(new THREE.BoxGeometry(sillW, sillH, sillD), sillW, sillH, sillD, 1.0),
      ctx.mats.trimStone
    );
    sill.position.set(0, nicheBot - sillH / 2 + 0.004, zFace + sillD / 2);
    g.add(sill);

    // Carved lintel header strictly proud of zFace
    const headW = nicheW + 0.036;
    const headH = 0.036;
    const headD = 0.022;
    const header = new THREE.Mesh(
      applyBoxWorldUvs(new THREE.BoxGeometry(headW, headH, headD), headW, headH, headD, 1.0),
      ctx.mats.trimStone
    );
    header.position.set(0, nicheTop + headH / 2, zFace + headD / 2);
    g.add(header);

    addSocketTrimBands(g, ctx, phase, ctx.biome === "timber_catacombs");

    const prop = ctx.assets.instantiateOverride("wall_niche_prop");
    if (prop) {
      ctx.mats.applyDungeonFog(prop);
      prop.position.set(0, nicheBot + 0.005, zFace - recessDepth * 0.55);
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
    g.add(buildWallSurfacePlane(ctx, biomeBaseMaterial(ctx)));
    addSocketTrimBands(g, ctx, phase, ctx.biome === "timber_catacombs");

    const plaqueW = Math.min(0.32, s * 0.58);
    const label = ctx.romanLabel ?? "I";
    const plaque = new THREE.Mesh(
      new THREE.BoxGeometry(plaqueW, plaqueW, 0.02),
      ctx.mats.getRomanPlaqueMaterial(label)
    );
    plaque.position.set(0, 1.38, -s / 2 + 0.01);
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
