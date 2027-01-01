import * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import { SlackChain } from "../../mechanisms/slackChain.js";
import { CRANK, HOIST, SCALE } from "../../mechanisms/works.js";
import { GeometryBatcher } from "../core/geometryBatcher.js";
import { hewnOak } from "../core/hewnOak.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallBuildContext, WallKitSpec } from "../core/registry.js";
import { AGED_OAK, AGED_BRONZE, boltHead, DARK_IRON, oakGrip, POLISHED_IRON, WORN_OAK } from "../core/workshop.js";
import { emitGear, gearRadius, LOOSE_TEETH } from "../props/dynamic/worksParts.js";
import { gateKey, machineKey } from "./passageGate.js";
import { brickPlainKit } from "./stoneWalls.js";
import { buildBay, recess } from "./vaultBays.js";

const LINK = 0.056, WHEEL = HOIST.strand;

/** Forged chain along y. Every other link is turned, so the pattern repeats after two. */
function emitChain(batch: GeometryBatcher, mats: MaterialLibrary, x: number, from: number, to: number, z: number) {
  for (let i = 0, y = from; y <= to; i++, y += LINK) {
    const link = new THREE.TorusGeometry(0.017, 0.0075, 5, 8).scale(1, 1.75, 1).rotateY(i % 2 * Math.PI / 2 + 0.3);
    batch.addBufferGeometry(mats.ironGrate, link.translate(x, y, z), { tone: [1.3, 1.2, 1.12] });
  }
}

/** Octagonal shaft under the ceiling that leads from the machine to what it moves. `turn` gives its angle. */
function driveShaft(ctx: WallBuildContext, batch: GeometryBatcher, host: THREE.Object3D, poser: THREE.Object3D, turn: (t: number) => number) {
  const { mats, tileSize: s, wallHeight: h } = ctx, y = h - 0.17, z = -s / 2 + 0.085, half = s / 2;
  const shaft = new THREE.Group(), turning = new GeometryBatcher();
  shaft.name = "works_shaft";
  shaft.position.set(0, y, z);
  turning.addBufferGeometry(mats.timberWood, new THREE.CylinderGeometry(0.036, 0.036, s, 8).rotateZ(Math.PI / 2), { tone: AGED_OAK });
  for (const x of [-0.17, 0.17]) {
    turning.addBufferGeometry(mats.ironGrate, new THREE.CylinderGeometry(0.041, 0.041, 0.026, 8).rotateZ(Math.PI / 2).translate(x, 0, 0), { tone: DARK_IRON });
    turning.addBox(mats.timberWood, { cx: x * 0.4, cy: 0.037, cz: 0, sx: 0.022, sy: 0.022, sz: 0.022, tone: WORN_OAK });
  }
  turning.flushToGroup(shaft);
  host.add(shaft);
  for (const x of [0.06 - half, half - 0.06]) {
    hewnOak(batch, mats.timberWood, { cx: x, cy: y, cz: (z - half) / 2 + 0.02, sx: 0.05, sy: 0.13, sz: z + half + 0.05, tone: AGED_OAK });
    boltHead(batch, mats, [x, y + 0.04, z + 0.046], [0, 0, 1], 0.018);
  }
  const drive = new THREE.Object3D();
  bindPose(drive, t => { shaft.rotation.x = turn(t); });
  poser.add(drive);
}

const frame = { artStatus: "placeholder", ...recess } as const;
/** The machines need the full depth of a wall that nobody can see from behind. Any other wall gets an empty niche. */
const needsDepth = (emit: WallKitSpec["emit"]): WallKitSpec["emit"] => (ctx, batch, host) => {
  if (ctx.backingClearance === "exclusive") emit(ctx, batch, host);
  else buildBay(ctx, batch, 1, 1.4);
};

export const chainHoistKit: WallKitSpec = {
  id: "chain_hoist", label: "Chain hoist (rough)", ...frame, needsDepth: true, opensGate: {},
  emit: needsDepth((ctx, batch, host) => {
    const bottom = 0.8, top = Math.min(2, ctx.wallHeight - 0.34), bay = buildBay(ctx, batch, bottom, top);
    if (!bay) return;
    const { m, face, l, r, depth, solid } = bay, y = 1.36, root = new THREE.Group(), z = HOIST.depth;
    root.position.set(0, y, face);
    host.add(root);
    solid(m.timberWood, l, r, top - 0.05, top, -0.13, 0.004, AGED_OAK);
    const axis = top - y - 0.05 - WHEEL - 0.036, chains: SlackChain[] = [];
    for (const side of [-1, 1]) {
      const strand = new THREE.Group(), links = new GeometryBatcher();
      strand.name = "works_chain";
      // Counted from the wheel down, and long enough that its end stays below the sill.
      const hang = axis - LINK / 2, length = Math.ceil((hang - bottom + y + 0.02) / LINK) + 2;
      emitChain(links, m, side * WHEEL, hang - length * LINK, hang + 1e-6, z);
      links.flushToGroup(strand);
      const run = (t: number) => (HOIST.chain * t) % (2 * LINK);
      bindPose(strand, t => { strand.position.y = side < 0 ? run(t) : 2 * LINK - run(t); });
      root.add(strand);
      chains.push(new SlackChain({ links: strand, x: side * WHEEL, z, back: -depth, half: r,
        top: () => axis, bottom: () => bottom - y, shift: () => strand.position.y }));
    }
    const wheel = new THREE.Group(), turning = new GeometryBatcher();
    wheel.name = "works_wheel";
    wheel.position.set(0, axis, z);
    turning.addBufferGeometry(m.timberWood, new THREE.CylinderGeometry(WHEEL - 0.012, WHEEL - 0.012, 0.04, 8).rotateX(Math.PI / 2), { tone: AGED_OAK });
    for (const s of [-1, 1]) turning.addBufferGeometry(m.timberWood,
      new THREE.CylinderGeometry(WHEEL + 0.016, WHEEL + 0.016, 0.014, 8).rotateX(Math.PI / 2).translate(0, 0, s * 0.027), { tone: AGED_OAK });
    turning.addBufferGeometry(m.ironGrate, new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8).rotateX(Math.PI / 2), { tone: POLISHED_IRON });
    turning.addBox(m.timberWood, { cx: WHEEL * 0.7, cy: 0, cz: 0.037, sx: 0.02, sy: 0.02, sz: 0.012, tone: WORN_OAK });
    turning.flushToGroup(wheel);
    bindPose(wheel, t => { wheel.rotation.z = -HOIST.chain * t / WHEEL; });
    root.add(wheel);
    driveShaft(ctx, batch, host, root, t => HOIST.chain * t / WHEEL / 2);
    ctx.addMechanism?.({ root, kind: "hoist", chains, nodeId: ctx.nodeId, key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId), lift: 1 });
  }),
};

/** Teeth and sideways offset of each gear above the crank. The second one is missing. */
const TRAIN = [[8, 0], [LOOSE_TEETH, 0.012], [10, -0.018], [14, 0.01], [8, -0.02]] as const;

/** Places and angles of the train. Neighbours always stand tooth in gap. */
export function gearTrain() {
  const gears: { teeth: number; x: number; y: number; ratio: number; phase: number }[] = [];
  for (const [teeth, x] of TRAIN) {
    const below = gears.at(-1);
    if (!below) {
      gears.push({ teeth, x, y: 0, ratio: 1, phase: 0 });
      continue;
    }
    const apart = gearRadius(teeth) + gearRadius(below.teeth), dx = x - below.x, dy = Math.sqrt(apart ** 2 - dx ** 2);
    const at = Math.atan2(dy, dx), share = below.teeth / teeth;
    gears.push({ teeth, x, y: below.y + dy, ratio: -below.ratio * share, phase: at + Math.PI + Math.PI / teeth - share * (below.phase - at) });
  }
  return gears;
}

export const gearMachineKit: WallKitSpec = {
  id: "gear_machine", label: "Gear machine (rough)", ...frame, needsDepth: true, opensGate: { oak_gear: 1 },
  emit: needsDepth((ctx, batch, host) => {
    const bottom = 0.82, top = Math.min(2.02, ctx.wallHeight - 0.32), bay = buildBay(ctx, batch, bottom, top);
    if (!bay) return;
    const { m, face, depth } = bay, root = new THREE.Group(), seat = new THREE.Group();
    const low = 1.02, z = -0.11, gears = gearTrain(), key = machineKey(ctx.nodeId), seatKey = `gear_seat:${ctx.nodeId}`;
    root.position.set(0, low, face);
    host.add(root);
    // Turns the crank and its first gear while nothing is behind them. Its own group, because it has its own progress.
    const free = new THREE.Group(), loose = [new THREE.Group(), new THREE.Group()] as const, idler = new THREE.Object3D();
    free.position.copy(root.position);
    free.add(idler);
    host.add(free);
    root.add(...loose);
    bindPose(idler, t => { for (const node of loose) node.rotation.z = -2 * Math.PI * t; });
    const spin = (gear: typeof gears[number], node: THREE.Object3D) => {
      const pose = new THREE.Object3D();
      bindPose(pose, t => { node.rotation.z = gear.phase - gear.ratio * 2 * Math.PI * CRANK.turns * t; });
      root.add(pose);
    };
    for (const [i, gear] of gears.entries()) {
      if (low + gear.y > top + 0.05) break;
      const wheel = new THREE.Group(), turning = new GeometryBatcher();
      wheel.name = "works_gear_" + i;
      // Every axle sits in the back wall. The bare one is rubbed bright.
      batch.addBufferGeometry(m.ironGrate, new THREE.CylinderGeometry(0.017, 0.017, depth - 0.06, 10).rotateX(Math.PI / 2)
        .translate(gear.x, low + gear.y, face - (depth + 0.06) / 2), { tone: i === 1 ? POLISHED_IRON : DARK_IRON });
      emitGear(turning, m, gear.teeth);
      turning.flushToGroup(wheel);
      if (i !== 1) {
        wheel.position.set(gear.x, gear.y, z);
        (i ? root : loose[0]).add(wheel);
      } else {
        seat.position.set(gear.x, low + gear.y, face + z);
        wheel.visible = false;
        // Stands outside the crank's group, because its own progress says whether it is there.
        bindPose(wheel, t => {
          wheel.visible = t > 0;
          wheel.position.z = 0.06 * (1 - t);
        });
        seat.add(wheel);
        host.add(seat);
      }
      spin(gear, wheel);
    }
    const arm = new THREE.Group(), grip = new THREE.Object3D(), turning = new GeometryBatcher();
    arm.name = "works_crank";
    const reach = CRANK.radius, knob = -0.02;
    turning.addBox(m.ironGrate, { cx: reach / 2, cy: 0, cz: -0.066, sx: reach + 0.05, sy: 0.034, sz: 0.018, tone: DARK_IRON });
    turning.addBufferGeometry(m.ironGrate, new THREE.CylinderGeometry(0.028, 0.03, 0.07, 10).rotateX(Math.PI / 2).translate(0, 0, -0.075), { tone: DARK_IRON });
    turning.addBufferGeometry(m.timberWood, new THREE.CylinderGeometry(0.026, 0.026, 0.085, 10).rotateX(Math.PI / 2).translate(reach, 0, knob), { tone: WORN_OAK });
    turning.addBufferGeometry(m.ironGrate, new THREE.CylinderGeometry(0.028, 0.028, 0.012, 10).rotateX(Math.PI / 2).translate(reach, 0, knob + 0.046), { tone: POLISHED_IRON });
    turning.flushToGroup(arm);
    grip.name = "socket_grip";
    grip.position.set(reach, 0, knob);
    arm.add(grip);
    bindPose(arm, t => { arm.rotation.z = CRANK.start - 2 * Math.PI * CRANK.turns * t; });
    loose[1].add(arm);
    driveShaft(ctx, batch, host, root, t => 2 * Math.PI * CRANK.turns * t);
    ctx.addMechanism?.({ root: free, grip, kind: "free_crank", nodeId: ctx.nodeId, key: `free_crank:${ctx.nodeId}`, lockedBy: seatKey });
    ctx.addMechanism?.({ root, grip, kind: "gear_crank", nodeId: ctx.nodeId, key, opens: gateKey(ctx.nodeId), lift: 1, needs: [seatKey] });
    ctx.addMechanism?.({ root: seat, kind: "axle", nodeId: ctx.nodeId, key: seatKey, seats: "oak_gear", lockedBy: key,
      reach: new THREE.Box3(new THREE.Vector3(-0.11, -0.09, -0.06), new THREE.Vector3(0.11, 0.11, 0.16)) });
  }),
};

/** Heavy flat lever. It fits on any wall, and either lets the water onto the great wheel or frees the counterweight of a gate. */
const flatLever = (id: "wheel_lever" | "gate_lever", label: string): WallKitSpec => ({
  id, label, artStatus: "placeholder", recessHalfWidthRatio: 0, recessDepthRatio: 0, maxChestProtrusionRatio: 0.07,
  ...id === "gate_lever" && { opensGate: {} },
  emit(ctx, batch, host) {
    const face = -ctx.tileSize / 2, cy = 1.3, m = ctx.mats, way = 0.18;
    brickPlainKit.emit({ ...ctx, slot: { kind: "interactable_mount", id, centerY: cy - 0.08, width: 0.26, height: 0.46 } }, batch, host);
    batch.addBox(m.ironGrate, { cx: 0, cy: cy - way / 2, cz: face + 0.007, sx: 0.2, sy: way + 0.2, sz: 0.014, tone: DARK_IRON, chamfer: false });
    for (const x of [-0.055, 0.055]) batch.addBox(m.ironGrate, { cx: x, cy: cy - way / 2, cz: face + 0.02, sx: 0.03, sy: way + 0.14, sz: 0.02, tone: DARK_IRON, chamfer: false });
    for (const [x, y] of [[-0.083, 0.08], [0.083, -0.26]] as const) boltHead(batch, m, [x, cy + y, face + 0.014], undefined, 0.018);
    // Bronze waves or bronze bars tell what it is for.
    if (id === "gate_lever") for (const x of [-0.044, 0, 0.044]) batch.addBox(m.ironGrate, { cx: x, cy: cy + 0.16, cz: face + 0.016, sx: 0.016, sy: 0.07, sz: 0.016, tone: AGED_BRONZE });
    else for (const x of [-0.034, 0.034]) batch.addBufferGeometry(m.ironGrate, new THREE.TorusGeometry(0.034, 0.009, 4, 5, Math.PI).translate(x, cy + 0.145, face + 0.012), { tone: AGED_BRONZE });
    const root = new THREE.Group(), slide = new THREE.Group(), moving = new GeometryBatcher(), grip = new THREE.Object3D();
    root.position.set(0, cy, face);
    moving.addBox(m.ironGrate, { cx: 0, cy: 0, cz: 0.045, sx: 0.06, sy: 0.05, sz: 0.06, tone: POLISHED_IRON });
    oakGrip(moving, m, [0, 0, 0.085], 0.15);
    moving.flushToGroup(slide);
    grip.position.z = 0.085;
    slide.add(grip);
    root.add(slide);
    host.add(root);
    bindPose(slide, t => { slide.position.y = -way * t; });
    ctx.addMechanism?.({ root, grip, kind: "brake", nodeId: ctx.nodeId, ...id === "gate_lever"
      ? { key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId) } : { key: `wheel_lever:${ctx.nodeId}`, wakesWheel: true } });
  },
});
export const wheelLeverKit = flatLever("wheel_lever", "Wheel lever (rough)"), gateLeverKit = flatLever("gate_lever", "Gate lever (rough)");

export const weighBasketKit: WallKitSpec = {
  id: "weigh_basket", label: "Weigh basket (rough)", ...frame, needsDepth: true, opensGate: { iron_weight: 2 },
  emit: needsDepth((ctx, batch, host) => {
    const top = Math.min(1.95, ctx.wallHeight - 0.34), bay = buildBay(ctx, batch, 0.68, top);
    if (!bay) return;
    const { m, face, l, r, depth, solid } = bay, root = new THREE.Group(), pan = new THREE.Group(), iron = new GeometryBatcher();
    root.position.set(0, 1.06, face);
    host.add(root);
    solid(m.timberWood, l, r, top - 0.05, top, -0.17, 0.004, AGED_OAK);
    pan.name = "works_basket";
    const { width: w, back, front, rim: low } = SCALE, wall = 0.012, high = 0.1, mid = (front + back) / 2;
    // Floor, front, back and sides. Each is drawn and solid.
    const boxes = [
      [-w, w, -0.02, 0, back, front],
      [-w, w, 0, low, front - wall, front],
      [-w, w, 0, high, back, back + wall],
      [-w, wall - w, 0, high, back, front],
      [w - wall, w, 0, high, back, front],
    ] as const;
    for (const [x0, x1, y0, y1, z0, z1] of boxes)
      iron.addBox(m.ironGrate, { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, sx: x1 - x0, sy: y1 - y0, sz: z1 - z0, tone: DARK_IRON });
    iron.addBox(m.ironGrate, { cx: 0, cy: low, cz: front - 0.004, sx: 2 * w + 0.008, sy: 0.02, sz: 0.022, tone: POLISHED_IRON });
    const ring = 0.36, slope = Math.atan2(w - 0.01, ring - high);
    for (const s of [-1, 1]) {
      iron.addBox(m.ironGrate, { cx: s * (w - 0.004) / 2, cy: (ring + high) / 2, cz: mid, rotZ: s * slope,
        sx: 0.016, sy: Math.hypot(w, ring - high), sz: 0.022, tone: DARK_IRON });
      boltHead(iron, m, [s * (w - 0.03), 0.03, front], [0, 0, 1], 0.016);
    }
    iron.addBufferGeometry(m.ironGrate, new THREE.TorusGeometry(0.022, 0.008, 6, 12).translate(0, ring + 0.01, mid), { tone: POLISHED_IRON });
    // Its upper end hides in the wall until the basket sinks.
    const links = new GeometryBatcher(), hung = new THREE.Group(), end = ring + 0.05, beam = top - 1.06 - 0.05;
    emitChain(links, m, 0, end, beam + 0.05 + SCALE.travel, mid);
    links.flushToGroup(hung);
    pan.add(hung);
    iron.flushToGroup(pan);
    const chain = new SlackChain({ links: hung, x: 0, z: mid, back: -depth, half: r,
      top: () => beam, bottom: () => end + pan.position.y, shift: () => pan.position.y });
    bindPose(pan, t => { pan.position.y = -SCALE.travel * t; });
    root.add(pan);
    driveShaft(ctx, batch, host, root, t => 5 * t);
    ctx.addMechanism?.({ root, kind: "scale", chains: [chain], nodeId: ctx.nodeId, key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId), lift: 0.05,
      pan: { node: pan, inside: new THREE.Box3(new THREE.Vector3(-w, -0.01, back), new THREE.Vector3(w, 0.3, front + 0.02)) },
      closures: boxes.map(([x0, x1, y0, y1, z0, z1]) => (
        { node: pan, material: "iron", box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)) })) });
  }),
};
