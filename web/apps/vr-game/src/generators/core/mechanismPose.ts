import type { Object3D } from "three";

// The model owns its moving nodes. Studio scrubbing and live play use the same
// absolute pose. Weak keys let unloaded models and their closures expire together.
const poses = new WeakMap<Object3D, (t: number) => void>();

export function bindPose(node: Object3D, apply: (progress: number) => void) {
  poses.set(node, apply);
}

export function poseMechanisms(root: Object3D, progress: number) {
  root.traverse(node => poses.get(node)?.(progress));
}
