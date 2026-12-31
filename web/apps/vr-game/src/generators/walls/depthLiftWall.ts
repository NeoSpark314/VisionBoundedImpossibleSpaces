import * as THREE from "three";
import { GeometryBatcher, type RgbColor } from "../core/geometryBatcher.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { brickPlainKit } from "./stoneWalls.js";

const ironPlate: RgbColor = [0.84, 0.80, 0.76];
const ironBright: RgbColor = [1.08, 1.00, 0.90];
const brassCap: RgbColor = [1.04, 0.92, 0.72];

/**
 * Wall-mounted cast-iron Depth Lift winch brake installed inside each floor's
 * mid-dungeon Depth Lift Chamber.
 *
 * - Mirrors the tactile downward pull muscle memory of the lobby `ElevatorPedestal`
 *   without encroaching on the oak lift floor footprint (works identically on 2×2 and 1×1 decks).
 * - Stays strictly within `maxChestProtrusionRatio: 0.07` (`<= 0.035 m` at `tileSize = 0.5 m`),
 *   uses 100% lantern-fogged `MaterialLibrary` materials, zero lights, and zero coplanar overlaps.
 */
export const depthLiftBrakeKit: WallKitSpec = {
  id: "depth_lift_brake",
  clearFoot: true,
  label: "Depth Lift Winch Brake",
  artStatus: "polished",
  artBrief: "Heavy forged-iron vertical brake housing bolted into quarry masonry with brass-capped turned oak pull bar and twin iron guide tracks.",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.07,
  emit(ctx: WallBuildContext, batch: GeometryBatcher, propHost: THREE.Group) {
    const cy = 1.24;
    const face = -ctx.tileSize * 0.5;
    // Reserve clean flat masonry patch behind the cast-iron winch brake plate
    const slot = { kind: "interactable_mount", id: "depth_lift_brake", centerY: cy - 0.06, width: 0.24, height: 0.42 } as const;
    brickPlainKit.emit({ ...ctx, slot }, batch, propHost);

    const m = ctx.mats;
    // 1. Heavy forged-iron backplate bolted onto the quarry wall (z = face .. face + 0.010)
    batch.addBox(m.ironGrate, {
      cx: 0,
      cy: cy - 0.085,
      cz: face + 0.005,
      sx: 0.19,
      sy: 0.36,
      sz: 0.010,
      tone: ironPlate,
    });

    // 2. Twin flanking vertical forged-iron guide rails framing the pull slot (z = face + 0.010 .. face + 0.020)
    for (const sx of [-1, 1]) {
      batch.addBox(m.ironGrate, {
        cx: sx * 0.056,
        cy: cy - 0.085,
        cz: face + 0.015,
        sx: 0.024,
        sy: 0.32,
        sz: 0.010,
        tone: ironBright,
      });
      // Corner mounting bolts proud on the outer plate corners
      for (const sy of [-1, 1]) {
        batch.addBox(m.ironGrate, {
          cx: sx * 0.078,
          cy: cy - 0.085 + sy * 0.155,
          cz: face + 0.013,
          sx: 0.014,
          sy: 0.014,
          sz: 0.006,
          tone: ironBright,
        });
      }
    }

    // 3. Dark recessed slot channel + 4 tactile iron ratchet detent bars inside the track
    batch.addBox(m.pitDarkStone, {
      cx: 0,
      cy: cy - 0.085,
      cz: face + 0.0115,
      sx: 0.076,
      sy: 0.28,
      sz: 0.003,
    });
    for (let i = 0; i < 4; i++) {
      const ny = cy - 0.02 - i * 0.052;
      batch.addBox(m.brass, {
        cx: 0,
        cy: ny,
        cz: face + 0.0145,
        sx: 0.064,
        sy: 0.007,
        sz: 0.003,
        tone: brassCap,
      });
    }

    // 4. Heavy vertical iron guide-rod rising up the wall toward the overhead shaft pulley
    batch.addBox(m.ironGrate, {
      cx: 0,
      cy: (cy + 0.095 + ctx.wallHeight) * 0.5,
      cz: face + 0.008,
      sx: 0.020,
      sy: Math.max(0.1, ctx.wallHeight - (cy + 0.095)),
      sz: 0.014,
      tone: ironPlate,
    });

    // 5. Animated vertical-pull oak & brass brake bar mounted in `propHost` (slides down 0.18 m!)
    const root = new THREE.Group();
    root.name = "depth_lift_brake_root";
    root.position.set(0, cy, face + 0.013);
    propHost.add(root);

    const handleGroup = new THREE.Group();
    handleGroup.name = "depth_lift_brake_handle";
    const hb = new GeometryBatcher();
    // Single-draw moving oak brake bar & carriage (keeps Quest 3 draw calls minimal!)
    hb.addBox(m.timberWood, {
      cx: 0,
      cy: 0,
      cz: 0.0055,
      sx: 0.064,
      sy: 0.036,
      sz: 0.009,
      tone: [0.44, 0.38, 0.34],
    });
    // Turned oak pull bar proud of the carriage (front reaches face + 0.032 <= 0.035!)
    hb.addBox(m.timberWood, { cx: 0, cy: 0, cz: 0.0145, sx: 0.132, sy: 0.024, sz: 0.011, alignVToLongest: true });
    // Chunky flared oak end pommels butt-jointed cleanly at |x| = 0.066 .. 0.080 (zero coplanar overlap)
    for (const sx of [-1, 1]) {
      hb.addBox(m.timberWood, {
        cx: sx * 0.073,
        cy: 0,
        cz: 0.0145,
        sx: 0.014,
        sy: 0.030,
        sz: 0.013,
        tone: brassCap,
      });
    }
    hb.flushToGroup(handleGroup);
    root.add(handleGroup);

    const grip = new THREE.Object3D();
    grip.position.set(0, 0, 0.016);
    handleGroup.add(grip);

    bindPose(handleGroup, (t) => {
      handleGroup.position.y = -0.18 * t;
    });

    ctx.contacts?.boxes.push({
      x0: -0.10,
      x1: 0.10,
      y0: cy - 0.27,
      y1: cy + 0.10,
      z0: 0,
      z1: 0.032,
      material: "iron",
    });

    ctx.addMechanism?.({
      root,
      grip,
      kind: "brake",
      nodeId: ctx.nodeId,
      key: `depth_lift:${ctx.nodeId}`,
      touch: new THREE.Box3(new THREE.Vector3(-0.11, -0.24, -0.02), new THREE.Vector3(0.11, 0.06, 0.06)),
    });
  },
};
