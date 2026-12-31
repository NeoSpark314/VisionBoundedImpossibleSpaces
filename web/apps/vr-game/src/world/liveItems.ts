import * as THREE from "three";
import { getItemBehavior } from "../generators/props/items.js";
import type { WallMountAnchor } from "../generators/core/types.js";
import { prepareCasters } from "../graphics/renderQuality.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { LeftItem, NodeGameplayState } from "./dungeonDirector.js";
import type { LiveGrabbable } from "./propHand.js";
import type { PropTemplates } from "./propTemplates.js";

/** Only this owner creates or removes a rigid item, its model and both indices. */
export class LiveItems {
  readonly byId = new Map<string, LiveGrabbable>();
  readonly byCollider = new Map<number, LiveGrabbable>();

  constructor(private root: THREE.Group, private physics: PhysicsWorld, private templates: PropTemplates) {}

  spawn(
    id: string,
    propId: string,
    variantSeed: number,
    ownerNodeId: number,
    worldPos: THREE.Vector3,
    rotY: number,
    state: Pick<NodeGameplayState, "brokenIds" | "takenIds">,
    onShelf = false, urn?: WallMountAnchor["urn"]
  ): void {
    if (state.brokenIds[id] || state.takenIds[id]) return;
    const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    this.create({ id, propId, variantSeed, originNode: ownerNodeId, urn }, ownerNodeId, worldPos, quat, onShelf);
  }

  restore(item: LeftItem, ownerNodeId: number): void {
    this.create(item, ownerNodeId, new THREE.Vector3(...item.position), new THREE.Quaternion(...item.quaternion));
  }

  private create(
    { id, propId, variantSeed, originNode, urn }: Omit<LeftItem, "position" | "quaternion">,
    ownerNodeId: number, worldPos: THREE.Vector3, quat: THREE.Quaternion, onShelf = false
  ): void {
    if (this.byId.has(id)) return;
    const behavior = getItemBehavior(propId);
    if (!behavior) return;

    const built = this.templates.spawn(propId,variantSeed,urn);
    built.root.position.copy(worldPos);
    built.root.quaternion.copy(quat);
    this.root.add(built.root);

    prepareCasters(built.root);
    const hint = built.colliderHint ?? { kind: "sphere" as const, center: [0, 0.08, 0] as const, radius: 0.08 };
    const { body, collider, extras } = this.physics.createDynamicPropBody(hint, worldPos, quat, {
      mass: behavior.massKg,
      restitution: behavior.restitution,
      friction: behavior.friction,
    });

    const com = built.sockets.centerOfMass as THREE.Object3D | undefined;
    const grabLocalOffset = com ? com.position.clone().negate() : new THREE.Vector3(0, -0.08, 0);

    const live: LiveGrabbable = {
      id,
      propId,
      behavior,
      variantSeed,
      ownerNodeId,
      built,
      body,
      colliderHandles: [collider, ...extras].map(c => c.handle),
      shelfOrigin: onShelf ? worldPos.clone() : undefined, lastImpact: -1,
      held: false,
      armTimer: 0.45,
      broken: false,
      disposed: false,
      grabLocalOffset, originNode, urn, velocity: new THREE.Vector3(), travel: new THREE.Vector3(),
      spawnPose: { position: worldPos.clone(), quaternion: quat },
      shelfNormal: onShelf ? new THREE.Vector3(0, 0, 1).applyQuaternion(quat) : undefined,
    };
    this.byId.set(id, live);
    for (const handle of live.colliderHandles) this.byCollider.set(handle, live);
  }

  remove(item: LiveGrabbable) {
    if (item.disposed) return;
    item.disposed = true;
    this.byId.delete(item.id);
    for (const handle of item.colliderHandles) this.byCollider.delete(handle);
    this.root.remove(item.built.root);
    this.physics.removeDynamicBody(item.body);
    item.built.dispose();
  }

  clear() {
    for (const item of this.byId.values()) this.remove(item);
  }
}
