import { PickupGuide } from "./pickupGuide.js";
import { HandVisual, type GripPose, type GripStyle } from "../hands/handVisual.js";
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
  /** Body-local surface anchor for dual-grip or heavy-block glove placement. */
  readonly holdLocalPoint = new THREE.Vector3();
  hasHoldPoint = false;
  private source?: HandState["source"];
  private readonly comScratch = new THREE.Vector3();
  private readonly anchorScratch = new THREE.Vector3();

  constructor(readonly side: HandSide, root: THREE.Group, physics: PhysicsWorld, mats: MaterialLibrary, sound: SoundEngine) {
    this.guide = new PickupGuide(root,mats,physics);
    this.visual = new HandVisual(side, root, mats, physics);
    this.grip = new PhysicalGrab(physics);
    this.palm = new PhysicalPalm(physics, side);
    this.feedback = new ContactFeedback(sound, physics);
  }

  /** A controller left behind and a newly tracked wrist can be on opposite sides
   * of a wall. Rebuild only the contact proxy through PhysicalPalm's safe spawn.
   * JointHand owns temporary occlusion and neither path changes grip ownership. */
  syncTracking(hand?: HandState) {
    if (!hand?.pos || !hand.source || hand.source === this.source) return;
    if (this.source) {
      this.palm.clear();
      this.visual.hide();
    }
    this.source = hand.source;
  }

  present(stepDt: number, tracked?: HandState, item?: LiveGrabbable, handle?: THREE.Vector3, style?: GripStyle) {
    let pose: GripPose | undefined;
    if (handle && !item)
      pose = { kind: "handle", center: handle, radius: .015 };
    else if (item) {
      const shape = item.built.colliderHint;
      const radius = !shape ? .04 : shape.kind === "box" ? Math.min(...shape.halfExtents) : shape.radius;
      const center = this.comScratch.copy(item.body.worldCom());
      if (this.hasHoldPoint) {
        this.anchorScratch.copy(this.holdLocalPoint).applyQuaternion(item.body.rotation());
        center.add(this.anchorScratch);
      }
      style = undefined;
      if (item.behavior.tool) style = "handle";
      else if (shape?.kind === "cylinder" && shape.rim && this.hasHoldPoint
        && this.holdLocalPoint.y >= shape.halfHeight - .07) style = "rim";
      else if (this.hasHoldPoint && shape?.kind === "box") style = "support";
      pose = {
        kind: shape?.kind === "box" ? "block" : "wrap",
        center,
        radius: this.hasHoldPoint ? Math.min(radius, 0.032) : radius,
      };
    }
    this.visual.update(stepDt, tracked, this.palm, pose, style);
  }

  clear() {
    this.source = undefined;
    this.aimed = "";
    this.guide.sparks.visible = false;
    this.visual.hide();
    this.palm.clear();
    this.feedback.reset();
    this.grip.release();
    this.flight = undefined;
    this.heldPropId = null;
    this.gripCommitted = false;
    this.hasHoldPoint = false;
    this.holdLocalPoint.set(0, 0, 0);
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
  readonly colliderHandles: readonly number[];
  readonly spawnPose: { readonly position: THREE.Vector3; readonly quaternion: THREE.Quaternion };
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
  /** Speed this frame, and the speed an impact this frame started with. */
  readonly velocity: THREE.Vector3;
  readonly travel: THREE.Vector3;
}
