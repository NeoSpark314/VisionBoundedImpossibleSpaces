import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface TreasureChestSockets extends Record<string, unknown> {
  readonly lidPivot: THREE.Group;
  readonly claspPivot: THREE.Group;
  readonly lootAnchor: THREE.Object3D;
}

/**
 * Procedural placeholder for the Iron-Bound Oak Treasure Chest.
 * Sockets: `lidPivot` (rotates around X to lift lid), `claspPivot` (front brass latch),
 * `lootAnchor` (interior center where coins/keys/relics spawn).
 */
export function buildTreasureChestProp(mats: MaterialLibrary): PropBuildResult<TreasureChestSockets> {
  const root = new THREE.Group();
  root.name = "prop_treasure_chest";

  const w = 0.44;
  const hBase = 0.22;
  const d = 0.28;

  // Static chest base + iron corner bands
  const baseBatch = new GeometryBatcher();
  baseBatch.addBox(mats.timberWood, { cx: 0, cy: hBase * 0.5, cz: 0, sx: w, sy: hBase, sz: d, tone: [0.95, 0.9, 0.84], aoFront: 0.92, aoSide: 0.86 });
  for (const sx of [-1, 1]) {
    baseBatch.addBox(mats.ironGrate, {
      cx: sx * (w * 0.44), cy: hBase * 0.5, cz: 0, sx: 0.036, sy: hBase + 0.008, sz: d + 0.012, aoFront: 0.88,
    });
  }
  const baseStats = baseBatch.flushToGroup(root);

  // Hinged curved lid pivoted along rear top edge (-z, hBase)
  const lidPivot = new THREE.Group();
  lidPivot.name = "socket_lidPivot";
  lidPivot.position.set(0, hBase, -d * 0.5);
  root.add(lidPivot);

  const lidBatch = new GeometryBatcher();
  const lidH = 0.11;
  lidBatch.addBox(mats.timberWood, {
    cx: 0, cy: lidH * 0.45, cz: d * 0.5, sx: w + 0.012, sy: lidH, sz: d + 0.012,
    tone: [0.98, 0.92, 0.86],
    aoFront: 0.94,
  });
  for (const sx of [-1, 1]) {
    lidBatch.addBox(mats.ironGrate, {
      cx: sx * (w * 0.44), cy: lidH * 0.46, cz: d * 0.5, sx: 0.038, sy: lidH + 0.01, sz: d + 0.02, aoFront: 0.9,
    });
  }
  const lidStats = lidBatch.flushToGroup(lidPivot);

  // Front burnished-brass clasp pivoted at front lid rim
  const claspPivot = new THREE.Group();
  claspPivot.name = "socket_claspPivot";
  claspPivot.position.set(0, 0.01, d + 0.014);
  lidPivot.add(claspPivot);

  const claspBatch = new GeometryBatcher();
  claspBatch.addBox(mats.brass, { cx: 0, cy: -0.032, cz: 0.008, sx: 0.056, sy: 0.075, sz: 0.018, aoFront: 1.0 });
  const claspStats = claspBatch.flushToGroup(claspPivot);

  const lootAnchor = new THREE.Object3D();
  lootAnchor.name = "socket_lootAnchor";
  lootAnchor.position.set(0, hBase * 0.65, 0);
  root.add(lootAnchor);

  return {
    root,
    sockets: { lidPivot, claspPivot, lootAnchor },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, (hBase + lidH) * 0.5, 0], halfExtents: [w * 0.52, (hBase + lidH) * 0.5, d * 0.52] },
    stats: {
      drawCalls: baseStats.drawCalls + lidStats.drawCalls + claspStats.drawCalls,
      triangles: baseStats.triangles + lidStats.triangles + claspStats.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const treasureChestPropSpec: PropGeneratorSpec<TreasureChestSockets> = {
  id: "treasure_chest",
  label: "Iron-Bound Treasure Chest",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt arched slatted oak barrel-lid, hammered riveted straps, rear iron hinges & ornate brass padlock clasp.",
  requiredSockets: ["lidPivot", "claspPivot", "lootAnchor"],
  build: (mats) => buildTreasureChestProp(mats),
};
