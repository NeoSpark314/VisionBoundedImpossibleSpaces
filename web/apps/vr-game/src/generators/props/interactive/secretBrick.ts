import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface SecretBrickSockets extends Record<string, unknown> {
  readonly plungerGroup: THREE.Group;
}

/**
 * Procedural placeholder for a Secret Loose Push-Brick mounted in a `WallSlot`.
 * Sits slightly proud (~2.8 cm) with subtle warm bevel highlight and slides inward (`-z`) when pushed.
 */
export function buildSecretBrickProp(mats: MaterialLibrary): PropBuildResult<SecretBrickSockets> {
  const root = new THREE.Group();
  root.name = "prop_secret_brick";

  // Recessed dark mortar collar
  const frameBatch = new GeometryBatcher();
  frameBatch.addBox(mats.stoneMortarBed, { cx: 0, cy: 0, cz: -0.015, sx: 0.165, sy: 0.095, sz: 0.03, aoFront: 0.55 });
  const frameStats = frameBatch.flushToGroup(root);

  // Pushable beveled limestone block
  const plungerGroup = new THREE.Group();
  plungerGroup.name = "socket_plungerGroup";
  root.add(plungerGroup);

  const brickBatch = new GeometryBatcher();
  brickBatch.addBeveledStone(mats.stoneBlock, {
    x0: -0.075,
    x1: 0.075,
    y0: -0.041,
    y1: 0.041,
    zBase: -0.01,
    depth: 0.048,
    bevel: 0.008,
    uvPhaseX: 0,
    uvPhaseY: 0,
    tone: [1.04, 1.0, 0.94],
    aoBase: 0.72,
    aoFace: 0.98,
  });
  const brickStats = brickBatch.flushToGroup(plungerGroup);

  return {
    root,
    sockets: { plungerGroup },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0, 0.015], halfExtents: [0.08, 0.045, 0.032] },
    stats: {
      drawCalls: frameStats.drawCalls + brickStats.drawCalls,
      triangles: frameStats.triangles + brickStats.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const secretBrickPropSpec: PropGeneratorSpec<SecretBrickSockets> = {
  id: "secret_brick",
  label: "Secret Loose Push-Brick",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt chiseled limestone block with faint faint mason glyph, dusty mortar lip & crisp 8 mm chamfer.",
  requiredSockets: ["plungerGroup"],
  build: (mats) => buildSecretBrickProp(mats),
};
