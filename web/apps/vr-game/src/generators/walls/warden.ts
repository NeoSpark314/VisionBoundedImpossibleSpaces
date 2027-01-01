import * as THREE from "three";
import { MAW } from "../../mechanisms/maw.js";
import { GeometryBatcher, type RgbColor } from "../core/geometryBatcher.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallKitSpec } from "../core/registry.js";
import { DARK_IRON, oakGrip } from "../core/workshop.js";
import { gateKey, machineKey } from "./passageGate.js";
import { buildBay, recess } from "./vaultBays.js";

const STONE: RgbColor = [0.94, 0.88, 0.77], WORN: RgbColor = [1.18, 1.1, 0.96], HOLLOW: RgbColor = [0.05, 0.05, 0.05];
const EYE = 0.043, EYE_Y = 1.43, APART = 0.072;

/** Stone face with a wide mouth. Its eyes turn on their own, and on a deep wall there is a bar to pull in its mouth. */
export const wardenKit: WallKitSpec = {
  id: "warden", label: "Warden (rough)", artStatus: "placeholder", ...recess, needsDepth: true, opensGate: {},
  emit(ctx, batch, host) {
    const bottom = 1.02, top = 1.22, deep = ctx.backingClearance === "exclusive", bay = buildBay(ctx, batch, bottom, top);
    if (!bay) return;
    const { m, face, l, r, block, depth } = bay, mid = (bottom + top) / 2;
    const stone = (geometry: THREE.BufferGeometry, tone = STONE) => batch.addBufferGeometry(m.trimStone, geometry, { tone });
    // Forehead and cheeks are one slab. Brows, nose and lids stand out of it.
    block(m.trimStone, l - 0.01, r + 0.01, top + 0.08, 1.56, 0, 0.012);
    for (const s of [-1, 1]) {
      batch.addBox(m.trimStone, { cx: s * APART, cy: EYE_Y + 0.066, cz: face + 0.016, sx: 0.13, sy: 0.036, sz: 0.036, rotZ: s * 0.2, tone: WORN });
      stone(new THREE.TorusGeometry(EYE + 0.006, 0.011, 6, 14).translate(s * APART, EYE_Y, face + 0.012));
    }
    stone(new THREE.CylinderGeometry(0.018, 0.034, 0.15, 4).rotateY(Math.PI / 4).scale(1, 1, 0.9).translate(0, EYE_Y - 0.06, face + 0.006), WORN);
    for (const x of [-0.085, -0.03, 0.03, 0.085]) batch.addBox(m.trimStone, { cx: x, cy: top - 0.012, cz: face - 0.02, sx: 0.045, sy: 0.03, sz: 0.03, tone: WORN });
    block(m.trimStone, -0.09, 0.09, bottom - 0.15, bottom - 0.085, 0, 0.03);

    const eyes = [-1, 1].map(s => {
      const eye = new THREE.Group(), ball = new GeometryBatcher();
      eye.name = "warden_eye";
      ball.addBufferGeometry(m.trimStone, new THREE.SphereGeometry(EYE, 14, 10), { tone: WORN });
      ball.addBufferGeometry(m.pitDarkStone, new THREE.CylinderGeometry(0.019, 0.019, 0.008, 12).rotateX(Math.PI / 2).translate(0, 0, EYE - 0.003), { tone: HOLLOW });
      ball.addBufferGeometry(m.trimStone, new THREE.TorusGeometry(0.0195, 0.0035, 5, 12).translate(0, 0, EYE - 0.004), { tone: STONE });
      ball.flushToGroup(eye);
      eye.position.set(s * APART, EYE_Y - mid, -0.01);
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
    for (const x of [-0.055, 0.055]) iron.addBox(m.ironGrate, { cx: x, cy: 0, cz: -0.2, sx: 0.022, sy: 0.022, sz: 0.37, tone: DARK_IRON });
    iron.flushToGroup(bar);
    for (const x of [-0.055, 0.055]) batch.addBox(m.ironGrate, { cx: x, cy: mid, cz: face - depth + 0.012, sx: 0.05, sy: 0.06, sz: 0.024, tone: DARK_IRON });
    grip.name = "socket_grip";
    bar.add(grip);
    root.add(bar);
    bindPose(bar, t => { bar.position.z = MAW.back + MAW.way * t; });
    bar.position.z = MAW.back;
    ctx.addMechanism?.({ root, grip, kind: "maw", nodeId: ctx.nodeId, key: machineKey(ctx.nodeId), opens: gateKey(ctx.nodeId), lift: 1, eyes });
  },
};
