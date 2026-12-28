import * as THREE from "three";
import { DEFAULT_CEILING_HEIGHT } from "../core/types.js";
import { getPropGenerator } from "../generators/core/registry.js";
import type { DepthTier, WallKitId } from "../generators/core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly } from "../graphics/tileBuilder.js";
import { makeCell, makeDeco } from "./fixtures.js";

export const shots = [
  { id: "crypt", name: "The Sepulchre", width: 5, length: 6, feature: "grand_arch_alcove", span: 2 },
  { id: "winch", name: "Windlass", width: 3, length: 5, feature: "winch_gate", span: 3 },
  { id: "sluice", name: "Floodworks", width: 3, length: 7, feature: "sluice_works", span: 3 },
  { id: "gallery", name: "Hall of Ashes", width: 5, length: 5, feature: "urn_gallery", span: 3 },
] as const;

/** A static photographic set, deliberately isolated from the live space session.
 * The tile and prop builders are the same ones used by the game. */
export function buildShowcase(shot: typeof shots[number], tier: DepthTier, s: number, seed: number, mats: MaterialLibrary) {
  const { width, length, span, feature, id } = shot;
  const group = new THREE.Group();
  const dispose: (() => void)[] = [];
  const tf = { width, height: length, tileSize: s, ceilingHeight: DEFAULT_CEILING_HEIGHT };
  const sluice = id === "sluice" || id === "winch", gallery = id === "gallery";
  const west: WallKitId[] = ["brick_plain", "loose_stone", "timber_braced", "concave_niche",
    "buttress_wall", "drainage_vent", "brick_cracked"];
  const east: WallKitId[] = ["brick_cracked", "drainage_vent", "roman_plaque", "irregular_stones",
    "fractured_cache", "timber_braced", "buttress_wall"];
  const start = sluice ? 0 : 1;
  for (let y = 0; y < length; y++) {
    for (let x = 0; x < width; x++) {
      const node = y * width + x;
      const walls = { N: y === length - 1, W: x === 0, E: x === width - 1, S: y === 0 };
      const inSpan = walls.N && x >= start && x < start + span;
      const north = x === 0 ? "buttress_wall" : x === 3 ? "loose_stone" : "irregular_stones";
      const tile = buildTileAssembly({
        cell: makeCell(x, y, node, "room", walls, 0), virtualCoord: [x, y], backboneIndex: node,
        doorwayArches: [],
        wallSpans: inSpan ? { N: { kitId: feature, length: span, index: x - start, spanSeed: seed, isRoomWall: true } } : {},
        forcedDecoration: makeDeco(tier, {
          wallKits: { N: north, W: west[y]!, E: east[y]! }, romanLabel: "VI",
          ceilingKit: sluice ? "timber_rafters" : "room_vault", roomCornerPillar: true,
          floorKit: sluice && x === 1 ? "iron_grate" : gallery ? "cobble" : "flagstone",
        }),
      }, seed, tf, mats);
      group.add(tile.group);
    }
  }

  // Positions in tile units measured from the back wall. Seat the actual
  // generated bounds on the floor, including variants with different origins.
  const back = -length * s / 2;
  const point = (x: number, y: number, z: number) => new THREE.Vector3(x * s, y, back + z * s);
  const place = (key: string, x: number, z: number, yaw: number, variant = 0) => {
    const chain = key === "hanging_chain";
    const prop = getPropGenerator<Record<string, unknown>, { linkCount?: number }>(key)
      .build(mats, chain ? { linkCount: variant } : undefined, seed + variant);
    const y = chain ? (sluice ? DEFAULT_CEILING_HEIGHT : DEFAULT_CEILING_HEIGHT + 0.3) - prop.bounds.max.y : -prop.bounds.min.y;
    prop.root.position.copy(point(x, y, z));
    prop.root.rotation.y = yaw;
    group.add(prop.root);
    dispose.push(() => { prop.root.removeFromParent(); prop.dispose(); });
  };
  if (id === "winch") {
    place("hanging_chain", -1.17, 1.32, 0.26, 10);
    place("hanging_chain", 1.16, 1.82, -0.5, 9);
  } else if (sluice) {
    place("clay_vase", -0.94, 0.62, 0.18, 3);
    place("rubble_stone", -0.73, 1.15, 0.23);
    place("clay_vase", 0.96, 1.15, -0.5);
    place("crypt_skull", 0.74, 1.88, -0.56);
    place("rubble_stone", -0.86, 2.71, 0.82);
    place("hanging_chain", -0.76, 2.05, 0.1, 10);
    place("hanging_chain", 1.06, 1.62, 1, 7);
  } else {
    place("rubble_stone", gallery ? -1.78 : 1.76, 1.75, 0.32);
    place("clay_vase", 1.82, 0.56, -0.6, 2);
    place("clay_vase", -1.87, 0.62, 0.35, 1);
    place("clay_vase", -1.24, 0.91, -0.25, 4);
    place("crypt_skull", -0.73, 1.46, 0.42);
    place("potion_vial", -0.37, 1.36, 0.19, 2);
    place("potion_vial", -0.18, 1.53, 0.67, 1);
    place("rubble_stone", 0.95, 1.21, 0.62);
    place("hanging_chain", 1.65, 1.05, 0.35, 10);
    place("hanging_chain", -1.48, 1.65, -0.62, 8);
    if (!gallery) {
      place("rubble_stone", -1.46, 2.21, 0.34);
      place("clay_vase", -1.92, 2.43, -0.4, 6);
    }
  }

  // Only the presentation rig owns lights. Freeze the shadow map after the
  // first render of each set. All generators keep their original materials.
  group.traverse(o => {
    if (o instanceof THREE.Mesh) o.castShadow = o.receiveShadow = true;
  });
  const rig = new THREE.Group();
  const key = new THREE.SpotLight(0xffb762, 5.2 * (s / 0.5) ** 2, 0, 1.03, 0.64, 1.65);
  key.position.copy(point(id === "winch" ? 0.26 : sluice ? -0.86 : 1.42, 2.06, 2.95));
  key.target.position.copy(point(-0.45, 0.76, 0.4));
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  key.shadow.camera.near = 0.08;
  key.shadow.camera.far = 10;
  key.shadow.normalBias = 0.003;
  key.shadow.bias = -0.00015;
  key.shadow.autoUpdate = false;
  key.shadow.needsUpdate = true;
  const rim = new THREE.PointLight(0x679dde, 1.13 * (s / 0.5) ** 2, 6 * s, 1.65);
  rim.position.copy(point(sluice ? 0.8 : -1.6, 1.68, 1.12));
  rig.add(key, key.target, rim);
  group.add(rig);
  const camera = id === "winch" ? point(0, 1.31, 3.12) : sluice ? point(0.37, 1.09, 6.05) : gallery ? point(1.8, 1.29, 4.31) : point(-0.72, 1.15, 5.61);
  const target = id === "winch" ? point(0, 1.22, 0) : point(gallery ? -0.45 : 0, gallery ? 0.93 : 0.895, 0.55);
  return {
    group, rig, camera, target, lantern: point(sluice ? 0.86 : gallery ? 1.98 : -1.78, 1.02, sluice ? 4.2 : gallery ? 2.7 : 3.27),
    release() {
      for (const fn of dispose) fn();
      key.dispose();
    },
  };
}
