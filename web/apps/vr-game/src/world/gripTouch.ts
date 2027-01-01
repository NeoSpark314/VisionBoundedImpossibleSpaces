import * as THREE from "three";
import type { AcousticMaterial, SoundEngine } from "../audio/soundEngine.js";
import type { MechanismPart } from "../generators/core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import type { Pulse } from "./interactionContracts.js";

/** How far from a fist something may be and still count as gripped. */
const FIST = 0.045, NEAR = 1.6;

/** Answers a fist that closes on something it cannot use right now, such as an open clamp, a fixed hook or a wall. */
export class GripTouch {
  private readonly local = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly box = new THREE.Box3();

  constructor(private readonly physics: PhysicsWorld, private readonly mats: MaterialLibrary, private readonly sound: SoundEngine) {}

  answer(at: THREE.Vector3, parts: readonly MechanismPart[], fixtures: readonly { built: { root: THREE.Object3D } }[], pulse: Pulse) {
    let felt: AcousticMaterial | undefined;
    for (const { root } of [...parts, ...fixtures.map(f => f.built)]) {
      // Moving parts sound loose, because that is what they are.
      if ((felt = this.touched(root, at))) break;
    }
    felt ??= this.surface(at);
    if (!felt) return;
    this.sound.playImpact("glove", felt, 0.42, { pos: at });
    pulse(felt === "wood" ? 0.3 : 0.36, felt === "wood" ? 30 : 20);
  }

  private touched(root: THREE.Object3D, at: THREE.Vector3): AcousticMaterial | undefined {
    if (root.getWorldPosition(this.local).distanceTo(at) > NEAR) return;
    let felt: AcousticMaterial | undefined;
    root.traverseVisible(node => {
      if (felt || !(node instanceof THREE.Mesh) || node instanceof THREE.InstancedMesh) return;
      const geometry = node.geometry as THREE.BufferGeometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const reach = FIST / node.getWorldScale(this.scale).x;
      if (this.box.copy(geometry.boundingBox!).expandByScalar(reach).containsPoint(node.worldToLocal(this.local.copy(at))))
        felt = node.material === this.mats.timberWood ? "wood" : node.material === this.mats.ironGrate || node.material === this.mats.brass ? "iron" : "stone";
    });
    return felt;
  }

  private surface(at: THREE.Vector3): AcousticMaterial | undefined {
    const { rapier, world, surfaces } = this.physics;
    const hit = world.intersectionWithShape(at, { x: 0, y: 0, z: 0, w: 1 }, new rapier.Ball(FIST), rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,
      groups.occupied, undefined, undefined, c => surfaces.has(c.handle));
    return hit ? surfaces.get(hit.handle) : undefined;
  }
}
