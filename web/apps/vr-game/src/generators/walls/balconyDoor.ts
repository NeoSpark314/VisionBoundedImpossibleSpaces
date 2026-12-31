import * as THREE from "three";
import { GeometryBatcher, type RgbColor } from "../core/geometryBatcher.js";
import { POLISHED_IRON, WORN_OAK } from "../core/workshop.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallMechanism } from "../core/types.js";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";

const ironDark: RgbColor = [0.82, 0.78, 0.74];
const oakDark: RgbColor = [0.88, 0.80, 0.70];

/**
 * Pure procedural builder for the heavy counterweighted telescoping oak-and-iron quarry shutter
 * sealing every Cliff Overlook Balcony archway.
 *
 * - Physically blocks 100% of diagonal and `d_inf >= 2` sightlines while closed (`t = 0`),
 *   allowing the Sunken Quarry Cistern beyond to render at 100% full brightness with zero fake fade
 *   the moment the player lifts the door open!
 * - Uses 4 staggered telescoping oak slats that retract strictly inside the upper stone arch header
 *   (zero floor sweep on 50 cm tiles, zero ceiling poke-through, zero coplanar Z-fighting).
 */
export function emitBalconyDoor(
  mats: MaterialLibrary,
  tileSize: number,
  wallHeight: number,
  nodeId: number,
  angleY: number,
  batcher: GeometryBatcher,
  parentGroup: THREE.Group,
  addMechanism?: (part: WallMechanism) => void
): void {
  const half = tileSize * 0.5;
  const jambW = Math.max(0.032, tileSize * 0.075);
  const openW = Math.max(0.26, tileSize - jambW * 2);
  const doorTop = Math.min(wallHeight - 0.16, 2.02);
  const headerH = Math.max(0.16, wallHeight - doorTop);

  // 1. Static forged-iron vertical guide channels & heavy upper shutter-pocket lintel box
  batcher.withTransform(angleY, 0, 0, 0, () => {
    for (const sx of [-1, 1]) {
      batcher.addBox(mats.ironGrate, {
        cx: sx * (openW * 0.5 + 0.011),
        cy: doorTop * 0.5,
        cz: -half + 0.034,
        sx: 0.022,
        sy: doorTop,
        sz: 0.068,
        tone: ironDark,
      });
    }
    // Overhead heavy timber-and-iron pocket housing concealing all 4 retracted shutter slats
    batcher.addBox(mats.timberWood, {
      cx: 0,
      cy: doorTop + headerH * 0.5,
      cz: -half + 0.036,
      sx: openW + 0.048,
      sy: headerH,
      sz: 0.072,
      tone: oakDark,
    });
  });

  // 2. Animated mechanism root positioned in the doorway plane, facing OUTWARD (+Z toward the approaching player!)
  const cosY = Math.cos(angleY);
  const sinY = Math.sin(angleY);
  const doorZ = -half + 0.034;
  const root = new THREE.Group();
  root.name = `balcony_door_root_${nodeId}`;
  root.position.set(doorZ * sinY, 1.02, doorZ * cosY);
  root.rotation.y = angleY + Math.PI;
  parentGroup.add(root);

  // 3. Four overlapping heavy oak shutter slats on 4 strictly disjoint Z lanes (1 draw/slat, zero Z-fighting at any pose!)
  const slatCount = 4;
  const stepH = doorTop / slatCount;
  const slatH = stepH + 0.014; // 14 mm vertical overlap -> 100% light-tight when closed
  const slatWidth = openW + 0.012;
  const slatGroups: THREE.Group[] = [];
  const yClosedList: number[] = [];
  const yOpenList: number[] = [];

  for (let i = 0; i < slatCount; i++) {
    const sg = new THREE.Group();
    const yClosed = (i + 0.5) * stepH - 1.02;
    const yOpen = doorTop + 0.01 - 1.02 - (slatCount - 1 - i) * 0.012;
    yClosedList.push(yClosed);
    yOpenList.push(yOpen);
    sg.position.y = yClosed;

    // 4 strictly monotonic disjoint Z lanes (-0.021, -0.007, +0.007, +0.021) with 4 mm clearance between slats
    const zLane = -0.021 + i * 0.014;
    const sb = new GeometryBatcher();
    sb.addBox(mats.timberWood, {
      cx: 0,
      cy: 0,
      cz: zLane,
      sx: slatWidth,
      sy: slatH,
      sz: 0.008,
      alignVToLongest: true,
      uvPhaseY: i * 0.31,
      tone: oakDark,
    });
    // Dark forged-iron-toned reinforcement band proud on the front face of each slat (same draw call!)
    sb.addBox(mats.timberWood, {
      cx: 0,
      cy: 0,
      cz: zLane + 0.0052,
      sx: slatWidth - 0.012,
      sy: 0.028,
      sz: 0.0024,
      tone: [0.24, 0.22, 0.20],
    });
    // On the waist-height outer slat (i === 1), mount a proud two-sided pull-lift crossbar of worn oak
    // (cz = ±0.031 keeps 2 mm clearance from the overhead pocket housing faces at t = 1)
    if (i === 1) {
      sb.addBox(mats.timberWood, {
        cx: 0,
        cy: 0.14,
        cz: 0.031,
        sx: Math.min(0.22, openW * 0.62),
        sy: 0.024,
        sz: 0.010,
        tone: WORN_OAK,
      });
      sb.addBox(mats.timberWood, {
        cx: 0,
        cy: 0.14,
        cz: -0.031,
        sx: Math.min(0.22, openW * 0.62),
        sy: 0.024,
        sz: 0.010,
        tone: WORN_OAK,
      });
    }
    // On slat 2, hang a forged-iron pull-rod and bright-worn pull plate beside the right jamb:
    // - At t = 0 (closed): ring sits at ~0.80 m (hip height, well clear of the floor).
    // - At t = 1 (retracted overhead): ring hangs at ~1.55 m right within reach from either side!
    if (i === 2) {
      const pullX = Math.min(openW * 0.36, 0.21);
      const rodTop = -0.10;
      const rodLen = 0.34;
      sb.addBox(mats.ironGrate, {
        cx: pullX,
        cy: rodTop - rodLen * 0.5,
        cz: 0.034,
        sx: 0.009,
        sy: rodLen,
        sz: 0.008,
        tone: ironDark,
      });
      sb.addBox(mats.ironGrate, {
        cx: pullX,
        cy: rodTop - rodLen - 0.026,
        cz: 0.034,
        sx: 0.048,
        sy: 0.048,
        sz: 0.012,
        tone: POLISHED_IRON,
      });
    }
    sb.flushToGroup(sg);
    root.add(sg);
    slatGroups.push(sg);
  }

  // Grip marker tracking the lift cross-bar on slat 1
  const grip = new THREE.Object3D();
  grip.position.set(0, 0.14, 0.036);
  slatGroups[1]!.add(grip);

  // Invisible kinematic closure proxy matching the full closed door opening (releases at openAt: 0.72)
  const closureProxy = new THREE.Group();
  closureProxy.position.set(0, doorTop * 0.5 - 1.02, 0);
  root.add(closureProxy);

  bindPose(root, (t) => {
    for (let i = 0; i < slatCount; i++) {
      // Lower slats catch up smoothly with upper slats like a real stacked portcullis shutter
      const localT = THREE.MathUtils.clamp((t - i * 0.08) / (1 - (slatCount - 1) * 0.08), 0, 1);
      const eased = localT * localT * (3 - 2 * localT);
      slatGroups[i]!.position.y = THREE.MathUtils.lerp(yClosedList[i]!, yOpenList[i]!, eased);
    }
    closureProxy.visible = t < 0.72;
  });

  addMechanism?.({
    root,
    grip,
    kind: "balcony_door",
    nodeId,
    key: `balcony_door:${nodeId}`,
    touch: new THREE.Box3(
      new THREE.Vector3(-openW * 0.5, -0.45, -0.10),
      new THREE.Vector3(openW * 0.5, 0.90, 0.10)
    ),
    clearance: new THREE.Box3(
      new THREE.Vector3(-openW * 0.46, -0.95, -0.09),
      new THREE.Vector3(openW * 0.46, 0.88, 0.09)
    ),
    allowDrivingHand: true,
    closures: [
      {
        node: closureProxy,
        box: new THREE.Box3(
          new THREE.Vector3(-openW * 0.5, -doorTop * 0.5, -0.025),
          new THREE.Vector3(openW * 0.5, doorTop * 0.5, 0.025)
        ),
        material: "wood",
        openAt: 0.72,
      },
    ],
  });
}
