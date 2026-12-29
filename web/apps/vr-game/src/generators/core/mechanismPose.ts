import type { Object3D } from "three";
import type { ContactMaterial } from "./contactGeometry.js";
import type { MechanismFragment } from "./types.js";

// The model owns its moving nodes. Studio scrubbing and live play use the same
// absolute pose. Weak keys let unloaded models and their closures expire together.
const poses = new WeakMap<Object3D, (t: number) => void>();

export function bindPose(node: Object3D, apply: (progress: number) => void) {
  poses.set(node, apply);
}

/** Bind a wall piece that hides in previews and detaches into a real falling body in live play. */
export function bindFragment(
  node: Object3D,
  threshold: number,
  material: ContactMaterial = "stone",
  massKg = 0.55
): MechanismFragment {
  bindPose(node, t => { node.visible = t < threshold; });
  return { node, threshold, material, massKg };
}

export function poseMechanisms(root: Object3D, progress: number) {
  root.traverse(node => poses.get(node)?.(progress));
}
