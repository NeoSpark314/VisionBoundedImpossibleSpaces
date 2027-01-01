import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { hewnOak } from "../../core/hewnOak.js";
import { loft, type Point3 } from "../../core/loft.js";
import { bindPose } from "../../core/mechanismPose.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import { CLAMP_SWING, LID_SWING } from "../../../mechanisms/chest.js";
import { bowAt, KEYHOLE, keyTurn } from "../../../mechanisms/keyhole.js";
import { emitKey, KEY } from "../dynamic/worksParts.js";
import type { MechanismPart, PropBuildResult } from "../../core/types.js";
import { deterministicRand, disposeOwnedGeometries } from "../../core/uvTools.js";
import { AGED_BRONZE, AGED_OAK, boltHead, DARK_IRON, ironStrap, OAK_UV, oakGrip, POLISHED_IRON } from "../../core/workshop.js";

export interface OakChestSockets extends Record<string, unknown> {
  readonly lid: THREE.Group;
  readonly lidGrip: THREE.Object3D;
  /** Missing on a chest with a lock. */
  readonly clampLeft?: THREE.Group;
  readonly clampRight?: THREE.Group;
  /** The key and the bolt in the plate of a chest with a lock. */
  readonly lock?: THREE.Group;
  /** Floor of the open box, for loot. */
  readonly inside: THREE.Object3D;
}

const W = 0.4, D = 0.29, BODY = 0.24, CLAMP_X = 0.112, STRAP_X = 0.176, CLAMP_GRIP = 0.05, GRIP_OUT = 0.062;
/** Outside of the lid from its front edge over the top to the hinge, as [y, z]. */
const PROFILE = [[0, 1], [0.044, 1], [0.083, 0.76], [0.103, 0.29], [0.103, -0.29], [0.083, -0.76], [0.044, -1], [0, -1]]
  .map(([y, z]) => [y!, z! * D / 2] as const);

function lidNormal(i: number) {
  const a = PROFILE[Math.max(0, i - 1)]!, b = PROFILE[Math.min(PROFILE.length - 1, i + 1)]!;
  const y = a[1] - b[1], z = b[0] - a[0], inv = 1 / Math.hypot(y, z);
  return [0, y * inv, z * inv] as const;
}

type Moving = Pick<OakChestSockets, "lid" | "clampLeft" | "clampRight" | "lock">;
const PLATE_Y = 0.118, PLATE = 0.022, BOLT_BACK = 0.034;

function poseParts({ lid, clampLeft, clampRight, lock }: Moving) {
  if (lock) {
    const [key, bolt] = lock.children as THREE.Group[];
    bindPose(lock, t => {
      key!.visible = t > 0;
      // The key lies along x in its own frame, with its tip forward.
      key!.position.z = bowAt(t) + KEY.bow;
      key!.rotation.z = -KEYHOLE.turn * keyTurn(t);
      bolt!.position.x = BOLT_BACK * (t === 1 ? 1 : 0.35 * keyTurn(t));
    });
  }
  for (const clamp of [clampLeft, clampRight]) if (clamp) bindPose(clamp, t => { clamp.rotation.x = CLAMP_SWING * t; });
  bindPose(lid, t => { lid.rotation.x = -LID_SWING * t; });
}

const box = (x: number, y0: number, y1: number, z0: number, z1: number, x0 = -x) =>
  new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x, y1, z1));

/** The two clamps and the lid of a mounted chest. Each part moves on its own. The lid waits for both clamps. */
export function oakChestParts(root: THREE.Group, sockets: OakChestSockets, nodeId: number): MechanismPart[] {
  // A copied model has the same nodes but not their poses.
  poseParts(sockets);
  const key = (part: string) => `chest:${nodeId}:${part}`;
  const { lock } = sockets;
  const locks: MechanismPart[] = lock ? [{
    kind: "keyhole", key: key("lock"), nodeId, root: lock.parent as THREE.Group, seats: "iron_key",
    reach: box(0.1, -0.09, 0.09, -0.06, 0.24),
  }] : ([["left", sockets.clampLeft!], ["right", sockets.clampRight!]] as const).map(([side, clamp]) => ({
    kind: "clamp" as const, key: key(side), nodeId, root: clamp.parent as THREE.Group, grip: clamp.children.at(-1)!,
    reach: box(0.08, -0.16, 0.16, -0.03, 0.17),
  }));
  const wall = 0.034, x = W / 2, z = D / 2;
  return [...locks, {
    kind: "lid", key: key("lid"), nodeId, root: sockets.lid.parent as THREE.Group, grip: sockets.lidGrip,
    reach: box(0.24, -0.08, 0.46, -0.16, 0.45), needs: locks.map(lock => lock.key),
    // Relative to the hinge.
    shelf: [0, 0.054 - BODY - 0.002, z], lootTier: "hoard", openThreshold: 0.8,
    clearance: box(x, -BODY, 0.16, 0.02, D + 0.02), allowDrivingHand: true,
    closures: [
      { node: sockets.lid, box: box(x, 0.004, 0.105, 0, D), material: "wood" },
      ...[box(x, 0, 0.05, -z, z), box(x, 0, BODY, z - wall, z), box(x, 0, BODY, -z, wall - z),
        box(x, 0, BODY, -z, z, x - wall), box(wall - x, 0, BODY, -z, z, -x)]
        .map(bounds => ({ node: root, box: bounds, material: "wood" as const })),
    ],
  }];
}

/** Big travelling chest: throw both clamps down or unlock it, then heave the lid up by its oak grip. */
export function buildOakChestProp(mats: MaterialLibrary, seed = 0, locked = false): PropBuildResult<OakChestSockets> {
  const root = new THREE.Group();
  root.name = "prop_oak_chest";
  const rand = (i: number) => deterministicRand(seed + 97, i);
  const tone = (i: number) => AGED_OAK.map(c => c * (0.8 + rand(i) * 0.45)) as [number, number, number];
  const oak = mats.timberWood, iron = mats.ironGrate;
  const body = new GeometryBatcher();

  // Box: two thick boards per side on hewn runners.
  for (const x of [-0.125, 0.125]) body.withTransform(Math.PI / 2, x, 0, 0, () =>
    hewnOak(body, oak, { cx: 0, cy: 0.018, cz: 0, sx: D + 0.004, sy: 0.036, sz: 0.052, tone: tone(1) }));
  const board = (BODY - 0.034) / 2;
  for (const [row, cy] of [0.034 + board / 2, 0.034 + board * 1.5].entries()) {
    for (const s of [1, -1]) {
      body.withTransform(s > 0 ? 0 : Math.PI, 0, 0, 0, () => hewnOak(body, oak,
        { cx: 0, cy, cz: D / 2 - 0.016, sx: W, sy: board - 0.002, sz: 0.032, tone: tone(10 + row + s * 3) }));
      body.withTransform(s * Math.PI / 2, 0, 0, 0, () => hewnOak(body, oak,
        { cx: 0, cy, cz: W / 2 - 0.018, sx: D - 0.06, sy: board - 0.002, sz: 0.03, tone: tone(20 + row + s * 3) }));
    }
  }
  body.addBox(oak, { cx: 0, cy: 0.044, cz: 0, sx: W - 0.05, sy: 0.016, sz: D - 0.05, tone: [0.5, 0.48, 0.45], chamfer: false });
  // Corner irons wrap both faces.
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const path: { p: Point3; n: Point3 }[] = [
      { p: [x * (W / 2 - 0.052), 0, z * D / 2], n: [0, 0, z] },
      { p: [x * W / 2, 0, z * D / 2], n: [x, 0, z] },
      { p: [x * W / 2, 0, z * (D / 2 - 0.052)], n: [x, 0, 0] },
    ];
    for (const y of [0.068, 0.2]) {
      ironStrap(body, mats, path.map(({ p, n }) => ({ p: [p[0], y, p[2]], n })), [0, -1, 0], 0.042);
      boltHead(body, mats, [x * (W / 2 - 0.03), y, z * (D / 2 + 0.006)], [0, 0, z]);
      boltHead(body, mats, [x * (W / 2 + 0.006), y, z * (D / 2 - 0.03)], [x, 0, 0]);
    }
  }
  // Clamp plates and their pivots.
  const pivotY = 0.16, pivotZ = D / 2 + 0.026;
  if (locked) {
    // One broad plate with a guard around the keyhole.
    body.addBox(iron, { cx: 0, cy: PLATE_Y, cz: D / 2 + PLATE / 2, sx: 0.15, sy: 0.15, sz: PLATE, tone: DARK_IRON });
    for (const x of [-0.06, 0.06]) for (const y of [-0.06, 0.06]) boltHead(body, mats, [x, PLATE_Y + y, D / 2 + PLATE], undefined, 0.018);
    body.addBufferGeometry(iron, new THREE.TorusGeometry(0.0225, 0.008, 6, 12).translate(0, PLATE_Y, D / 2 + PLATE), { tone: AGED_BRONZE });
    body.addBufferGeometry(iron, new THREE.CylinderGeometry(0.0165, 0.0165, 0.004, 10).rotateX(Math.PI / 2).translate(0, PLATE_Y, D / 2 + PLATE), { tone: [0.06, 0.06, 0.06] });
    for (const x of [-0.062, 0.062]) body.addBox(iron, { cx: x, cy: BODY - 0.022, cz: D / 2 + 0.02, sx: 0.024, sy: 0.04, sz: 0.04, tone: DARK_IRON });
  } else for (const x of [-CLAMP_X, CLAMP_X]) {
    body.addBox(iron, { cx: x, cy: pivotY, cz: D / 2 + 0.004, sx: 0.064, sy: 0.084, sz: 0.01, tone: DARK_IRON });
    for (const y of [-0.031, 0.031]) boltHead(body, mats, [x, pivotY + y, D / 2 + 0.009], undefined, 0.015);
    for (const s of [-1, 1])
      body.addBox(iron, { cx: x + s * 0.028, cy: pivotY, cz: D / 2 + 0.02, sx: 0.01, sy: 0.032, sz: 0.034, tone: DARK_IRON });
  }
  const bodyStats = body.flushToGroup(root);

  const lid = new THREE.Group();
  lid.name = "socket_lid";
  const lidHinge = new THREE.Group();
  lidHinge.position.set(0, BODY + 0.002, -D / 2);
  lidHinge.add(lid);
  root.add(lidHinge);
  const top = new GeometryBatcher();
  // Everything on the lid is laid out around the middle of the box, then moved off the hinge.
  top.withTransform(0, 0, 0, D / 2, () => {
    const point = (i: number, inset: number) => {
      const [y, z] = PROFILE[i]!, n = lidNormal(i);
      return [Math.max(0, y - n[1] * inset), z - n[2] * inset] as const;
    };
    for (let i = 0; i + 1 < PROFILE.length; i++) {
      const [ay, az] = PROFILE[i]!, [by, bz] = PROFILE[i + 1]!;
      const [cy, cz] = point(i + 1, 0.026), [dy, dz] = point(i, 0.026);
      const len = Math.hypot(by - ay, bz - az), e = 0.008, k = e / len;
      const ny = (az - bz) / len * e * 0.8, nz = (by - ay) / len * e * 0.8;
      const section = [
        [ay - ny, az - nz], [ay + (by - ay) * k, az + (bz - az) * k],
        [by - (by - ay) * k, bz - (bz - az) * k], [by - ny, bz - nz], [cy, cz], [dy, dz],
      ] as const;
      const jut = rand(40 + i) * 0.004;
      loft(top, oak, [-1, -0.34, 0.34, 1].map(x => section.map(([y, z]) => [x * (W / 2 + 0.002 + jut), y, z] as const)), {
        tone: tone(50 + i), uv: OAK_UV, uvPhase: [rand(60 + i), rand(70 + i)],
        // Bevel, face, bevel, seam, inside, seam.
        shade: side => side === 4 ? 0.6 : side === 1 ? 1.1 : side === 0 || side === 2 ? 0.85 : 0.35,
      });
    }
    // Gable boards close both ends under the staves.
    const gable = PROFILE.map((_, i) => point(i, 0.02));
    for (const s of [-1, 1]) for (const [x, facing] of [[W / 2 - 0.006, 1], [W / 2 - 0.034, -1]] as const) {
      const c = facing > 0 ? 0.72 : 0.42;
      const face = gable.map(([y, z]) => ({ p: [s * x, y, z] as const, c: [c, c * 0.97, c * 0.93] as const, uv: [y * OAK_UV[0], z * OAK_UV[1]] as const }));
      top.addPolygon(oak, s * facing > 0 ? face.reverse() : face);
    }
    for (const x of [-STRAP_X, STRAP_X]) {
      const path = PROFILE.map(([y, z], i) => ({ p: [x, y, z] as const, n: lidNormal(i) }));
      ironStrap(top, mats, path, [1, 0, 0], 0.05, 0.008);
      for (const [y, z, n] of [[0.022, D / 2 + 0.007, [0, 0, 1]], [0.11, 0, [0, 1, 0]], [0.099, D * 0.262, [0, 0.9, 0.42]]] as const)
        boltHead(top, mats, [x, y, z], n);
    }
    // Keepers the clamps bite on.
    // The hasp comes down between the guides of the bolt.
    if (locked) top.addBox(iron, { cx: 0, cy: 0.004, cz: D / 2 + 0.006, sx: 0.07, sy: 0.07, sz: 0.012, tone: POLISHED_IRON });
    else for (const x of [-CLAMP_X, CLAMP_X]) {
      top.addBox(iron, { cx: x, cy: 0.022, cz: D / 2 + 0.003, sx: 0.06, sy: 0.034, sz: 0.01, tone: DARK_IRON });
      top.addBox(iron, { cx: x, cy: 0.022, cz: D / 2 + 0.014, sx: 0.044, sy: 0.014, sz: 0.022, tone: POLISHED_IRON });
    }
    // The grip stands off the front edge on two forged arms.
    for (const x of [-0.05, 0.05])
      top.addBox(iron, { cx: x, cy: 0.024, cz: D / 2 + GRIP_OUT / 2, sx: 0.014, sy: 0.032, sz: GRIP_OUT + 0.012, tone: DARK_IRON });
    oakGrip(top, mats, [0, 0.024, D / 2 + GRIP_OUT], 0.108);
  });
  const lidStats = top.flushToGroup(lid);
  const lidGrip = new THREE.Object3D();
  lidGrip.name = "socket_lidGrip";
  lidGrip.position.set(0, 0.024, D + GRIP_OUT);
  lid.add(lidGrip);

  let lock: THREE.Group | undefined, lockStats = { drawCalls: 0, triangles: 0 };
  if (locked) {
    lock = new THREE.Group();
    lock.name = "socket_lock";
    const front = new THREE.Group(), key = new THREE.Group(), long = new THREE.Group(), bolt = new THREE.Group();
    front.position.set(0, PLATE_Y, D / 2 + PLATE);
    const bronze = new GeometryBatcher(), bar = new GeometryBatcher();
    emitKey(bronze, mats);
    const a = bronze.flushToGroup(long);
    long.rotation.y = Math.PI / 2;
    key.add(long);
    key.visible = false;
    bar.addBox(iron, { cx: 0, cy: BODY - 0.022 - PLATE_Y, cz: 0.02 - PLATE + 0.004, sx: 0.17, sy: 0.022, sz: 0.022, tone: POLISHED_IRON });
    const b = bar.flushToGroup(bolt);
    lock.add(key, bolt);
    front.add(lock);
    root.add(front);
    lockStats = { drawCalls: a.drawCalls + b.drawCalls, triangles: a.triangles + b.triangles };
  }
  const clamps = (locked ? [] : [["clampLeft", -CLAMP_X], ["clampRight", CLAMP_X]] as [string, number][]).map(([name, x]) => {
    const clamp = new THREE.Group(), batch = new GeometryBatcher();
    clamp.name = "socket_" + name;
    const hinge = new THREE.Group();
    hinge.position.set(x, pivotY, pivotZ);
    hinge.add(clamp);
    const pin = new THREE.CylinderGeometry(0.0095, 0.0095, 0.072, 8).rotateZ(Math.PI / 2);
    batch.addBufferGeometry(iron, pin, { tone: POLISHED_IRON });
    // One broad arm rises over the keeper and hooks behind it.
    const hook = BODY + 0.026 - pivotY;
    batch.addBox(iron, { cx: 0, cy: (hook + 0.02) / 2, cz: 0.007, sx: 0.04, sy: hook + 0.044, sz: 0.015, tone: DARK_IRON });
    batch.addBox(iron, { cx: 0, cy: hook + 0.018, cz: -0.007, sx: 0.04, sy: 0.016, sz: 0.03, tone: DARK_IRON });
    // A thick bar across the arm, rubbed bright, is where the fist closes to throw it down.
    batch.addBox(iron, { cx: 0, cy: CLAMP_GRIP, cz: 0.026, sx: 0.024, sy: 0.028, sz: 0.032, tone: DARK_IRON });
    const bar = new THREE.CylinderGeometry(0.0195, 0.0195, 0.076, 10).rotateZ(Math.PI / 2);
    batch.addBufferGeometry(iron, bar.translate(0, CLAMP_GRIP, 0.05), { tone: POLISHED_IRON });
    for (const s of [-1, 1]) {
      const end = new THREE.CylinderGeometry(0.023, 0.023, 0.01, 10).rotateZ(Math.PI / 2);
      batch.addBufferGeometry(iron, end.translate(s * 0.036, CLAMP_GRIP, 0.05), { tone: DARK_IRON });
    }
    const stats = batch.flushToGroup(clamp);
    const grip = new THREE.Object3D();
    grip.position.set(0, CLAMP_GRIP, 0.05);
    clamp.add(grip);
    root.add(hinge);
    return { clamp, stats };
  });
  const moving = { lid, ...(lock ? { lock } : { clampLeft: clamps[0]!.clamp, clampRight: clamps[1]!.clamp }) };
  poseParts(moving);

  const inside = new THREE.Object3D();
  inside.name = "socket_inside";
  inside.position.y = 0.052;
  root.add(inside);
  const stats = [bodyStats, lidStats, lockStats, ...clamps.map(c => c.stats)].reduce((a, b) =>
    ({ drawCalls: a.drawCalls + b.drawCalls, triangles: a.triangles + b.triangles }));
  return {
    root, sockets: { ...moving, lidGrip, inside }, stats,
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0.172, 0], halfExtents: [W / 2 + 0.008, 0.172, D / 2 + 0.008] },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const oakChestPropSpec: PropGeneratorSpec<OakChestSockets> = {
  id: "oak_chest", label: "Clamped oak chest", category: "interactive", artStatus: "polished",
  requiredSockets: ["lid", "lidGrip", "clampLeft", "clampRight", "inside"],
  build: (mats, _, seed) => buildOakChestProp(mats, seed),
};
