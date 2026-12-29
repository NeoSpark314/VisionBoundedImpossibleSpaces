import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface HeavyStoneSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/**
 * Heavy dressed-quarry counterweight block (7.4 kg — drags under one hand, lifts cleanly with two).
 * Features chamfered limestone plinth caps, an iron belly band, and forged iron side grab-loops
 * on +/-X where two hands naturally cup the block.
 */
export function buildHeavyStoneProp(mats: MaterialLibrary): PropBuildResult<HeavyStoneSockets> {
  const root = new THREE.Group();
  root.name = "prop_heavy_stone";

  const w = 0.27;
  const h = 0.168;
  const d = 0.176;
  const batcher = new GeometryBatcher();

  // Main dressed limestone block with top/bottom chamfered collar courses
  const stoneTone = [0.84, 0.80, 0.74] as const;
  const darkStone = [0.68, 0.65, 0.60] as const;
  batcher.addBox(mats.trimStone, {
    cx: 0, cy: h * 0.5, cz: 0,
    sx: w, sy: h - 0.024, sz: d,
    tone: stoneTone, aoFront: 0.92, aoSide: 0.86, aoBack: 0.92,
  });
  // Chamfered base and crown plinths
  batcher.addBox(mats.trimStone, {
    cx: 0, cy: 0.008, cz: 0,
    sx: w - 0.014, sy: 0.016, sz: d - 0.014,
    tone: darkStone, aoFront: 0.84, aoSide: 0.82,
  });
  batcher.addBox(mats.trimStone, {
    cx: 0, cy: h - 0.008, cz: 0,
    sx: w - 0.014, sy: 0.016, sz: d - 0.014,
    tone: stoneTone, aoFront: 0.96, aoSide: 0.90,
  });

  // Recessed carved mason's notch bars on top face
  for (const sx of [-0.042, 0.042]) {
    batcher.addBox(mats.ironGrate, {
      cx: sx, cy: h + 0.002, cz: 0,
      sx: 0.012, sy: 0.004, sz: 0.064,
      tone: [0.76, 0.74, 0.72], aoFront: 0.85,
    });
  }

  // Forged iron strap band wrapping the waist + corner rivets
  const bandH = 0.028;
  const bandY = h * 0.5;
  batcher.addBox(mats.ironGrate, {
    cx: 0, cy: bandY, cz: 0,
    sx: w + 0.008, sy: bandH, sz: d + 0.008,
    aoFront: 0.86, aoSide: 0.82,
  });
  for (const sz of [-1, 1]) {
    for (const sx of [-0.088, 0, 0.088]) {
      batcher.addBox(mats.ironGrate, {
        cx: sx, cy: bandY, cz: sz * (d * 0.5 + 0.006),
        sx: 0.012, sy: 0.012, sz: 0.006,
        aoFront: 0.92,
      });
    }
  }

  // Forged iron side grab handles on -X and +X (ergonomic two-handed hold points)
  for (const side of [-1, 1]) {
    const faceX = side * (w * 0.5 + 0.004);
    for (const sz of [-0.044, 0.044]) {
      batcher.addBox(mats.ironGrate, {
        cx: faceX + side * 0.010, cy: bandY, cz: sz,
        sx: 0.020, sy: 0.018, sz: 0.016,
        aoFront: 0.86, aoSide: 0.82,
      });
    }
    batcher.addBox(mats.ironGrate, {
      cx: faceX + side * 0.019, cy: bandY, cz: 0,
      sx: 0.012, sy: 0.016, sz: 0.104,
      aoFront: 0.92, aoSide: 0.86,
    });
  }

  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, h * 0.5, 0);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: {
      kind: "box",
      center: [0, h * 0.5, 0],
      halfExtents: [w * 0.5 + 0.024, h * 0.5, d * 0.5 + 0.005],
    },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const heavyStonePropSpec: PropGeneratorSpec<HeavyStoneSockets> = {
  id: "heavy_stone",
  label: "Heavy Quarry Counterweight Stone",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass"],
  build: (mats) => buildHeavyStoneProp(mats),
};
