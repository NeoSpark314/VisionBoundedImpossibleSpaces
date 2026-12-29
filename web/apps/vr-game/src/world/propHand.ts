import { PickupGuide } from "./pickupGuide.js";
import { HandVisual, type GripPose } from "../hands/handVisual.js";
import { ContactFeedback } from "./contactFeedback.js";
import { PhysicalPalm } from "../physics/physicalPalm.js";
import { PhysicalGrab } from "../physics/physicalGrab.js";
import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";
import type { HandSide, HandState } from "../core/types.js";
import type { PropBuildResult, WallMountAnchor } from "../generators/core/types.js";
import type { ItemBehaviorSpec } from "../generators/props/items.js";

export class PropHand {
  readonly guide: PickupGuide;
  readonly visual: HandVisual;
  readonly feedback: ContactFeedback;
  readonly palm: PhysicalPalm;
  aimed = "";
  aimTime = 0;
  readonly grip: PhysicalGrab;
  flight?: { prop: LiveGrabbable; start: THREE.Vector3; lip: THREE.Vector3;
    goal: THREE.Vector3; elapsed: number; duration: number; fromShelf: boolean };
  heldPropId: string | null = null;
  /** True once the current grip squeeze has owned a prop, mechanism, chain, or lantern; clears only on grip release. */
  gripCommitted = false;
  private readonly comScratch = new THREE.Vector3();

  constructor(readonly side: HandSide, root: THREE.Group, physics: PhysicsWorld, mats: MaterialLibrary, sound: SoundEngine, architecture?: THREE.Group) {
    this.guide = new PickupGuide(root,mats,physics);
    this.visual = new HandVisual(side, root, mats, physics);
    this.grip = new PhysicalGrab(physics);
    this.palm = new PhysicalPalm(physics, side);
    this.feedback = new ContactFeedback(mats, sound, architecture);
  }

  present(stepDt: number, tracked?: HandState, item?: LiveGrabbable, handle?: THREE.Vector3) {
    let pose: GripPose | undefined;
    if (handle && !item)
      pose = { kind: "handle", center: handle, radius: .015 };
    else if (item) {
      const shape = item.built.colliderHint;
      const radius = !shape ? .04 : shape.kind === "box" ? Math.min(...shape.halfExtents) : shape.radius;
      pose = { kind: shape?.kind === "box" ? "block" : "wrap",
        center: this.comScratch.copy(item.body.worldCom()), radius };
    }
    this.visual.update(stepDt, tracked, this.palm, pose);
  }

  clear() {
    this.aimed = "";
    this.guide.sparks.visible = false;
    this.visual.hide();
    this.palm.clear();
    this.feedback.reset();
    this.grip.release();
    this.flight = undefined;
    this.heldPropId = null;
    this.gripCommitted = false;
  }
}

export interface LiveGrabbable {
  readonly id: string;
  readonly propId: string;
  readonly behavior: ItemBehaviorSpec;
  readonly variantSeed: number;
  ownerNodeId: number;
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  readonly colliderHandle: number;
  shelfOrigin?: THREE.Vector3;
  lastImpact: number;
  held: boolean;
  armTimer: number;
  broken: boolean;
  disposed: boolean;
  shelfNormal?: THREE.Vector3;
  readonly originNode: number;
  readonly urn?: WallMountAnchor["urn"];
  readonly grabLocalOffset: THREE.Vector3;
}
