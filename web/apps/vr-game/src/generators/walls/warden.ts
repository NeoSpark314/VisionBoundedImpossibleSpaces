import * as THREE from "three";
import { MAW } from "../../mechanisms/maw.js";
import { GeometryBatcher, type RgbColor } from "../core/geometryBatcher.js";
import { bindPose } from "../core/mechanismPose.js";
import { loft, type Point3 } from "../core/loft.js";
import type { WallKitSpec } from "../core/registry.js";
import { addBar, addRound, DARK_IRON, oakGrip } from "../core/workshop.js";
import { gateKey, machineKey } from "./passageGate.js";
import { buildBay, recess } from "./vaultBays.js";

const STONE: RgbColor = [0.94, 0.88, 0.77], WORN: RgbColor = [1.18, 1.1, 0.96], HOLLOW: RgbColor = [0.05, 0.05, 0.05], HOLLOW_STONE: RgbColor = [0.5, 0.46, 0.4];
const EYE = 0.043, EYE_Y = 1.43, REACH = 0.0345, RELIEF = 0.42, APART = 0.072;

type Flat = readonly (readonly [number, number])[];

/** Stone face with a wide mouth. Its eyes turn on their own, and on a deep wall there is a bar to pull in its mouth. */
export const wardenKit: WallKitSpec = {
  id: "warden", label: "Warden", artStatus: "polished", ...recess, needsDepth: true, opensGate: {},
  emit(ctx, batch, host) {
    const bottom = 1.02, top = 1.22, deep = ctx.backingClearance === "exclusive", bay = buildBay(ctx, batch, bottom, top, false, recess, false, [0.24, 0.37]);
    if (!bay) return;
    const { m, face, l, r, block, depth, frame } = bay, mid = (bottom + top) / 2, wide = r + frame;
    /** Broad chiselled plane. `out` tells how far it stands out of the wall at any place, and its edges slope back to it. */
    const plane = (front: Flat, out: (x: number, y: number) => number, tone = STONE, slope = 0.012) => {
      const cx = front.reduce((n, p) => n + p[0], 0) / front.length, cy = front.reduce((n, p) => n + p[1], 0) / front.length;
      const ring = (grow: number, z?: number): Point3[] => front.map(([x, y]) =>
        [x + Math.sign(x - cx) * grow, y + Math.sign(y - cy) * grow, face + (z ?? Math.min(REACH, out(x, y) * RELIEF))] as const);
      // Light falls from above into every cut, so lower edges stay dark.
      const edge = (i: number) => {
        const p = front[i]!, q = front[(i + 1) % front.length]!, down = cy - (p[1] + q[1]) / 2, high = Math.max(...front.map(f => Math.abs(f[1] - cy)));
        return 0.72 - 0.42 * down / high;
      };
      loft(batch, m.trimStone, [ring(slope, -0.005), ring(0)], { tone, uv: [1, 1], uvPhase: [cx * 5, cy * 3], shade: edge });
    };
    /** The same plane on both halves of the face. */
    const both = (front: Flat, out: (x: number, y: number) => number, tone = STONE, slope = 0.012) => {
      for (const s of [-1, 1]) plane(front.map(([x, y]) => [s * x, y] as const), (x, y) => out(s * x, y), tone, slope);
    };
    // The face is one slab. Forehead, brows, cheeks, nose and lips are cut out of it in broad planes.
    block(m.trimStone, l - frame - 0.01, r + frame + 0.01, top + 0.08, 1.6, 0, 0.005, [0.72, 0.67, 0.58]);
    plane([[0.05 - wide, 1.588], [0.024 - wide, 1.546], [wide - 0.024, 1.546], [wide - 0.05, 1.588]], (_, y) => 0.034 + (1.588 - y) * 0.3);
    // Deep sockets under one heavy brow.
    both([[0.022, 1.478], [0.03, 1.392], [0.088, 1.374], [0.128, 1.4], [0.13, 1.49]], () => 0.0135, [0.3, 0.27, 0.23], 0);
    both([[0, 1.468], [wide - 0.014, 1.512], [wide - 0.01, 1.548], [0, 1.53]], (x, y) => 0.074 - x * 0.2 - (y - 1.47) * 0.35, WORN, 0.008);
    both([[0.04, 1.322], [wide - 0.03, 1.29], [wide - 0.01, 1.404], [0.086, 1.372]], (x, y) => 0.036 + (1.37 - y) * 0.16 - x * 0.06, WORN);
    // Nose: a narrow bridge that grows into a broad, blunt tip.
    plane([[-0.016, 1.476], [-0.034, 1.35], [0.034, 1.35], [0.016, 1.476]], (_, y) => 0.05 + (1.476 - y) * 0.3, WORN, 0.014);
    plane([[-0.034, 1.348], [-0.022, 1.33], [0.022, 1.33], [0.034, 1.348]], (_, y) => 0.087 - (1.348 - y) * 2.2, HOLLOW_STONE, 0.01);
    // A drooping moustache frames the mouth, and a beard in three strands carries the sill.
    const lip = (x: number, y: number) => 0.03 - x * 0.06 + (y - 1.24) * 0.5;
    both([[0, 1.244], [0.1, 1.226], [0.06, 1.306], [0, 1.312]], lip, WORN, 0.008);
    both([[0.1, 1.226], [wide - 0.026, 1.15], [wide - 0.004, 1.19], [wide - 0.02, 1.262], [0.06, 1.306]], (_, y) => 0.08 - (y - 1.15) * 0.08, WORN, 0.008);
    // The mark of the masons, cut into the forehead.
    for (const [x, y, sx, sy, rotZ] of [[0, 1.567, 0.005, 0.03, 0], [-0.011, 1.571, 0.005, 0.024, -0.9], [0.011, 1.571, 0.005, 0.024, 0.9]] as const)
      addBar(batch, m.trimStone, { cx: x, cy: y, cz: face + 0.0155, sx, sy, sz: 0.006, rotZ, tone: [0.2, 0.17, 0.14], chamfer: false });
    for (const s of [-1, 1]) {
      addRound(batch, m.trimStone, new THREE.SphereGeometry(EYE + 0.006, 14, 4, 0, 2 * Math.PI, 0, 1.12).rotateX(0.35)
        .translate(s * APART, EYE_Y, face - 0.015), { tone: STONE });
      for (const x of [0.026, 0.078]) plane([[s * x - 0.022, 1.218], [s * x - 0.017, 1.188], [s * x + 0.017, 1.188], [s * x + 0.022, 1.218]], () => 0.014, WORN, 0.004);
    }
    block(m.trimStone, l - frame - 0.01, r + frame + 0.01, 0.785, 0.945, 0, 0.005, [0.4, 0.37, 0.31]);
    both([[0.05, 0.93], [0.058, 0.826], [0.09, 0.842], [0.11, 0.93]], (_, y) => 0.036 - (0.93 - y) * 0.16);
    plane([[-0.045, 0.932], [-0.026, 0.79], [0.026, 0.79], [0.045, 0.932]], (_, y) => 0.05 - (0.932 - y) * 0.18, WORN);

    const eyes = [-1, 1].map(s => {
      const eye = new THREE.Group(), ball = new GeometryBatcher();
      eye.name = "warden_eye";
      addRound(ball, m.trimStone, new THREE.SphereGeometry(EYE, 16, 10), { tone: [1.5, 1.42, 1.28] });
      addRound(ball, m.pitDarkStone, new THREE.CylinderGeometry(0.018, 0.018, 0.008, 12).rotateX(Math.PI / 2).translate(0, 0, EYE - 0.003), { tone: HOLLOW });
      addRound(ball, m.trimStone, new THREE.TorusGeometry(0.0185, 0.0035, 5, 12).translate(0, 0, EYE - 0.004), { tone: STONE });
      ball.flushToGroup(eye);
      eye.position.set(s * APART, EYE_Y - mid, -0.0145);
      return eye;
    });
    const root = new THREE.Group();
    root.position.set(0, mid, face);
    root.add(...eyes);
    host.add(root);
    if (!deep) {
      // Nothing to pull here. It only watches.
      ctx.addMechanism?.({ root, kind: "gaze", nodeId: ctx.nodeId, key: `gaze:${ctx.nodeId}`, eyes });
      return;
    }
    const bar = new THREE.Group(), iron = new GeometryBatcher(), grip = new THREE.Object3D();
    bar.name = "warden_bar";
    oakGrip(iron, m, [0, 0, 0], 2 * MAW.width);
    for (const x of [-0.055, 0.055]) addBar(iron, m.ironGrate, { cx: x, cy: 0, cz: -0.2, sx: 0.022, sy: 0.022, sz: 0.37, tone: DARK_IRON });
    iron.flushToGroup(bar);
    for (const x of [-0.055, 0.055]) addBar(batch, m.ironGrate, { cx: x, cy: mid, cz: face - depth + 0.012, sx: 0.05, sy: 0.06, sz: 0.024, tone: DARK_IRON });
    grip.name = "socket_grip";
    bar.add(grip);
    root.add(bar);
    bindPose(bar, t => { bar.position.z = MAW.back + MAW.way * t; });
    bar.position.z = MAW.back;
    ctx.addMechanism?.({ root, grip, kind: "maw", nodeId: ctx.nodeId, key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId), lift: 1, eyes });
  },
};
