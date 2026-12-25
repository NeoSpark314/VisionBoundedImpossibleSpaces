import * as THREE from "three";
import type { VisibleTileCell } from "@vision-spaces/engine";
import { gridToWorld, type GridTransform } from "../core/types.js";
import type { BoxColliderSpec } from "../physics/physicsWorld.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";
import { computeNodeDecoration, type Cardinal } from "../world/nodeMetadata.js";

export interface BuiltTileAssembly {
  readonly group: THREE.Group;
  readonly colliders: readonly BoxColliderSpec[];
}

const WALL_THICKNESS = 0.08;

/**
 * Modular procedural tile builder (walls, concave stone niches, Roman numeral plaques,
 * recessed floor grates over sub-floor pits, vaulted ceiling shafts, and room corner pillars).
 *
 * Every wall collider sits strictly on the outer perimeter of the tile so a 50 cm corridor
 * retains its full walkable interior width.
 */
export function buildTileAssembly(
  cell: VisibleTileCell,
  backboneIndex: number | null,
  worldSeed: number,
  tf: GridTransform,
  mats: MaterialLibrary,
  assets: AssetRegistry
): BuiltTileAssembly {
  const group = new THREE.Group();
  const colliders: BoxColliderSpec[] = [];

  const s = tf.tileSize;
  const h = tf.ceilingHeight;
  const center = gridToWorld(cell.tile, tf, 0);
  group.position.copy(center);

  // If this cell inside V_box is solid rock (non-floor), no interior geometry needed
  // (walls are built outward from adjacent floor cells).
  if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) {
    return { group, colliders };
  }

  const deco = computeNodeDecoration(worldSeed, cell.virtualNodeId, cell.kind, backboneIndex, cell.walls);

  const wallMat =
    deco.wallVariant === "room"
      ? mats.wallRoom
      : deco.wallVariant === "mossy"
        ? mats.wallMossy
        : deco.wallVariant === "damp"
          ? mats.wallDamp
          : mats.wallDry;

  // --- 1. Floor (Solid Flagstone or Recessed Iron Grate Pit) ---
  if (deco.floorVariant === "iron_grate") {
    buildIronGrateFloor(group, s, mats);
  } else {
    const floorMat = cell.kind === "room" ? mats.floorRoom : mats.floorFlagstone;
    const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, s), floorMat);
    floorMesh.position.y = -0.03;
    group.add(floorMesh);
  }

  // Flat walkable physics floor collider at y = 0 (even over iron grates)
  colliders.push({
    center: new THREE.Vector3(center.x, -0.04, center.z),
    halfExtents: new THREE.Vector3(s * 0.5, 0.04, s * 0.5),
  });

  // --- 2. Ceiling (Solid Slab or Recessed Overhead Shaft) ---
  if (deco.ceilingVariant === "shaft") {
    buildCeilingShaft(group, s, h, mats);
  } else {
    const ceilMesh = new THREE.Mesh(new THREE.BoxGeometry(s, 0.08, s), mats.ceilingStone);
    ceilMesh.position.y = h + 0.04;
    group.add(ceilMesh);
  }

  // --- 3. Perimeter Walls (Solid, Concave Niche, or Chiseled Roman Plaque) ---
  const faces: readonly { dir: Cardinal; angleY: number; nx: number; nz: number }[] = [
    { dir: "N", angleY: 0, nx: 0, nz: -1 },
    { dir: "S", angleY: Math.PI, nx: 0, nz: 1 },
    { dir: "E", angleY: -Math.PI / 2, nx: 1, nz: 0 },
    { dir: "W", angleY: Math.PI / 2, nx: -1, nz: 0 },
  ];

  for (const f of faces) {
    if (!cell.walls[f.dir]) continue;

    const wallHolder = new THREE.Group();
    wallHolder.rotation.y = f.angleY;
    group.add(wallHolder);

    const isNiche = deco.nicheFace === f.dir;
    const isPlaque = deco.romanPlaque?.face === f.dir;

    if (isNiche) {
      buildConcaveNicheWall(wallHolder, s, h, wallMat, mats, assets);
    } else {
      // Extend panel width by WALL_THICKNESS on both ends so 90-degree corners seal 100% watertight
      const wallW = s + WALL_THICKNESS * 2;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(wallW, h, WALL_THICKNESS), wallMat);
      panel.position.set(0, h / 2, -s / 2 - WALL_THICKNESS / 2);
      wallHolder.add(panel);

      // Subtle baseboard stone trim along floor edge
      const trim = new THREE.Mesh(new THREE.BoxGeometry(s, 0.07, 0.018), mats.trimStone);
      trim.position.set(0, 0.035, -s / 2 + 0.006);
      wallHolder.add(trim);

      if (isPlaque && deco.romanPlaque) {
        const plaqueW = Math.min(0.32, s * 0.62);
        const plaqueMat = mats.getRomanPlaqueMaterial(deco.romanPlaque.label);
        const plaque = new THREE.Mesh(new THREE.BoxGeometry(plaqueW, plaqueW, 0.022), plaqueMat);
        plaque.position.set(0, 1.38, -s / 2 + 0.008);
        wallHolder.add(plaque);
      }
    }

    // Exact static wall collider recessed strictly outside the walkable tile boundary
    const halfX = f.nx === 0 ? s * 0.5 : WALL_THICKNESS * 0.5;
    const halfZ = f.nz === 0 ? s * 0.5 : WALL_THICKNESS * 0.5;
    colliders.push({
      center: new THREE.Vector3(
        center.x + f.nx * (s * 0.5 + WALL_THICKNESS * 0.5),
        h * 0.5,
        center.z + f.nz * (s * 0.5 + WALL_THICKNESS * 0.5)
      ),
      halfExtents: new THREE.Vector3(halfX, h * 0.5, halfZ),
    });
  }

  // --- 4. Optional Corner Trim Pillar inside Rigid Rooms ---
  if (deco.roomCornerPillar) {
    const cornerX = cell.walls.E ? s * 0.5 - 0.045 : cell.walls.W ? -s * 0.5 + 0.045 : null;
    const cornerZ = cell.walls.S ? s * 0.5 - 0.045 : cell.walls.N ? -s * 0.5 + 0.045 : null;
    if (cornerX !== null && cornerZ !== null) {
      const override = assets.instantiateOverride("room_pillar");
      if (override) {
        override.position.set(cornerX, 0, cornerZ);
        group.add(override);
      } else {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.085, h, 0.085), mats.trimStone);
        pillar.position.set(cornerX, h / 2, cornerZ);
        group.add(pillar);
      }
    }
  }

  return { group, colliders };
}

/** Build a concave wall niche (recessed 14 cm at chest height with stone ledge for future relics/items). */
function buildConcaveNicheWall(
  holder: THREE.Group,
  s: number,
  h: number,
  wallMat: THREE.Material,
  mats: MaterialLibrary,
  assets: AssetRegistry
): void {
  const wallW = s + WALL_THICKNESS * 2;
  const nicheBot = 1.02;
  const nicheTop = 1.54;
  const nicheH = nicheTop - nicheBot;
  const nicheW = s * 0.56;
  const sideW = (wallW - nicheW) * 0.5;
  const recessDepth = 0.14;
  const zFace = -s / 2;

  // Bottom slab below niche (full watertight corner width)
  const bot = new THREE.Mesh(new THREE.BoxGeometry(wallW, nicheBot, WALL_THICKNESS), wallMat);
  bot.position.set(0, nicheBot / 2, zFace - WALL_THICKNESS / 2);
  holder.add(bot);

  // Top slab above niche
  const topH = h - nicheTop;
  const top = new THREE.Mesh(new THREE.BoxGeometry(wallW, topH, WALL_THICKNESS), wallMat);
  top.position.set(0, nicheTop + topH / 2, zFace - WALL_THICKNESS / 2);
  holder.add(top);

  // Left and right jambs flanking niche
  const jambL = new THREE.Mesh(new THREE.BoxGeometry(sideW, nicheH, recessDepth), wallMat);
  jambL.position.set(-wallW / 2 + sideW / 2, nicheBot + nicheH / 2, zFace - recessDepth / 2);
  holder.add(jambL);

  const jambR = new THREE.Mesh(new THREE.BoxGeometry(sideW, nicheH, recessDepth), wallMat);
  jambR.position.set(wallW / 2 - sideW / 2, nicheBot + nicheH / 2, zFace - recessDepth / 2);
  holder.add(jambR);

  // Recessed back stone wall
  const back = new THREE.Mesh(new THREE.BoxGeometry(nicheW + 0.02, nicheH + 0.02, 0.04), mats.pitDarkStone);
  back.position.set(0, nicheBot + nicheH / 2, zFace - recessDepth - 0.02);
  holder.add(back);

  // Stone shelf ledge
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(nicheW + 0.04, 0.032, recessDepth + 0.02), mats.trimStone);
  ledge.position.set(0, nicheBot + 0.016, zFace - recessDepth / 2);
  holder.add(ledge);

  // Placeholder for future pickable niche props (or custom glTF override)
  const prop = assets.instantiateOverride("wall_niche_prop");
  if (prop) {
    prop.position.set(0, nicheBot + 0.035, zFace - recessDepth * 0.55);
    holder.add(prop);
  }
}

/** Build an iron floor grate over a 36 cm deep dark stone pit (adds vertical visual depth). */
function buildIronGrateFloor(group: THREE.Group, s: number, mats: MaterialLibrary): void {
  const pitDepth = 0.36;
  const border = Math.max(0.045, s * 0.11);
  const inner = s - 2 * border;

  // Outer stone curb frame (4 pieces around the pit opening)
  const frameN = new THREE.Mesh(new THREE.BoxGeometry(s, 0.05, border), mats.trimStone);
  frameN.position.set(0, -0.025, -s / 2 + border / 2);
  group.add(frameN);

  const frameS = new THREE.Mesh(new THREE.BoxGeometry(s, 0.05, border), mats.trimStone);
  frameS.position.set(0, -0.025, s / 2 - border / 2);
  group.add(frameS);

  const frameW = new THREE.Mesh(new THREE.BoxGeometry(border, 0.05, inner), mats.trimStone);
  frameW.position.set(-s / 2 + border / 2, -0.025, 0);
  group.add(frameW);

  const frameE = new THREE.Mesh(new THREE.BoxGeometry(border, 0.05, inner), mats.trimStone);
  frameE.position.set(s / 2 - border / 2, -0.025, 0);
  group.add(frameE);

  // Dark recessed pit walls + bottom
  const pitBottom = new THREE.Mesh(new THREE.PlaneGeometry(inner, inner), mats.pitDarkStone);
  pitBottom.rotation.x = -Math.PI / 2;
  pitBottom.position.y = -pitDepth;
  group.add(pitBottom);

  const pitWallMat = mats.pitDarkStone;
  const pw1 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), pitWallMat);
  pw1.position.set(0, -pitDepth / 2, -inner / 2);
  group.add(pw1);

  const pw2 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), pitWallMat);
  pw2.rotation.y = Math.PI;
  pw2.position.set(0, -pitDepth / 2, inner / 2);
  group.add(pw2);

  const pw3 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), pitWallMat);
  pw3.rotation.y = Math.PI / 2;
  pw3.position.set(-inner / 2, -pitDepth / 2, 0);
  group.add(pw3);

  const pw4 = new THREE.Mesh(new THREE.PlaneGeometry(inner, pitDepth), pitWallMat);
  pw4.rotation.y = -Math.PI / 2;
  pw4.position.set(inner / 2, -pitDepth / 2, 0);
  group.add(pw4);

  // Iron grate bars flush with floor surface
  const bars = 4;
  for (let i = 1; i <= bars; i++) {
    const off = -inner / 2 + (inner * i) / (bars + 1);
    const barX = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.014, 0.014), mats.ironGrate);
    barX.position.set(0, -0.008, off);
    group.add(barX);

    const barZ = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, inner), mats.ironGrate);
    barZ.position.set(off, -0.012, 0);
    group.add(barZ);
  }
}

/** Build a recessed ceiling shaft rising 42 cm above the standard ceiling with iron crossbars. */
function buildCeilingShaft(group: THREE.Group, s: number, h: number, mats: MaterialLibrary): void {
  const shaftH = 0.42;
  const border = Math.max(0.05, s * 0.14);
  const inner = s - 2 * border;

  // Ceiling perimeter trim
  const cN = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, border), mats.ceilingStone);
  cN.position.set(0, h + 0.03, -s / 2 + border / 2);
  group.add(cN);

  const cS = new THREE.Mesh(new THREE.BoxGeometry(s, 0.06, border), mats.ceilingStone);
  cS.position.set(0, h + 0.03, s / 2 - border / 2);
  group.add(cS);

  const cW = new THREE.Mesh(new THREE.BoxGeometry(border, 0.06, inner), mats.ceilingStone);
  cW.position.set(-s / 2 + border / 2, h + 0.03, 0);
  group.add(cW);

  const cE = new THREE.Mesh(new THREE.BoxGeometry(border, 0.06, inner), mats.ceilingStone);
  cE.position.set(s / 2 - border / 2, h + 0.03, 0);
  group.add(cE);

  // Dark shaft cap & iron rafters
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(inner, inner), mats.pitDarkStone);
  cap.rotation.x = Math.PI / 2;
  cap.position.y = h + shaftH;
  group.add(cap);

  for (const off of [-inner * 0.22, inner * 0.22]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(inner, 0.025, 0.025), mats.ironGrate);
    beam.position.set(0, h + 0.05, off);
    group.add(beam);
  }
}
