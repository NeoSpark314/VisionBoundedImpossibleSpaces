import * as THREE from "three";
import type { FrameInput, HandSide, HandState } from "../core/types.js";
import { LANTERN_PIVOT_Y, type LanternRig } from "../physics/lanternRig.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";

const sides = ["left","right"] as const;

/** Owns the bail constraint. Only a completed grasp can authorize progression. */
export class LanternCarry {
  owner?: HandSide;
  private pulling?: HandSide;
  private first = true;
  private missed = 0;
  private strain = 0;
  private elapsed = 0;
  private target = new THREE.Vector3();
  private delta = new THREE.Vector3();
  private probe;
  private orientation = new THREE.Quaternion();

  constructor(private rig: LanternRig, private physics: PhysicsWorld) {
    this.probe = new physics.rapier.Ball(.018);
  }

  get reserved() { return this.owner ?? this.pulling; }

  reset() {
    this.owner = this.pulling = undefined;
    this.first = true;
    this.missed = this.strain = this.elapsed = 0;
  }

  /** Explicit menu recovery. Always within the current visit, never at the tracked head. */
  recover(center: THREE.Vector3) {
    this.reset();
    this.first = false;
    this.rig.teleport(center.clone().setY(.115));
    this.rig.free(0);
  }

  private clear(from: THREE.Vector3, to: THREE.Vector3) {
    const { world, rapier } = this.physics;
    return !world.castShape(from,this.orientation,this.delta.subVectors(to,from),this.probe,
      0,1,true,rapier.QueryFilterFlags.ONLY_FIXED,groups.lantern);
  }

  update(dt: number, input: FrameInput, busy: (side: HandSide) => boolean,
         pulse: (side: HandSide, strength: number) => void) {
    const handle = this.rig.getGripPosition();
    const hands = { left: input.leftHand, right: input.rightHand };
    const position = (hand: HandState) => {
      if (hand === hands.left && hand.source === "desktop")
        return this.target.copy(input.lanternTargetPos).setY(input.lanternTargetPos.y + LANTERN_PIVOT_Y);
      return this.target.copy(hand.pos!);
    };
    if (this.first) {
      this.first = false;
      this.owner = sides.find(side => hands[side]?.pos && hands[side]?.gripDown && !busy(side));
      if (!this.owner) {
        this.recover(this.rig.getWorldPosition());
        return;
      }
    }

    // Accept a direct transfer before processing the previous hand's release edge.
    for (const side of sides) {
      const hand = hands[side];
      if (!hand?.pos || !hand.gripPressed || !hand.gripDown || side === this.reserved || busy(side)) continue;
      const goal = position(hand);
      const distance = goal.distanceTo(handle);
      if (distance < .13 && this.clear(handle,goal)) {
        this.owner = side;
        this.pulling = undefined;
        this.strain = this.missed = 0;
        pulse(side,.38);
        break;
      }
      if (this.reserved || distance > 1.65 || !hand.aimDir) continue;
      const aimed = this.delta.subVectors(handle,goal).normalize().dot(hand.aimDir) > .94;
      if ((aimed || (side === "left" && hand.source === "desktop")) &&
          this.clear(handle,goal) && this.clear(input.headPos,handle)) {
        this.pulling = side;
        this.elapsed = 0;
        pulse(side,.14);
        break;
      }
    }

    const side = this.reserved;
    const hand = side && hands[side];
    if (side && hand?.pos && hand.gripDown && !hand.gripReleased) {
      this.missed = 0;
      const goal = position(hand);
      const distance = goal.distanceTo(handle);
      if (this.pulling) {
        this.elapsed += dt;
        if (distance < .065) {
          this.owner = side;
          this.pulling = undefined;
          this.strain = 0;
          pulse(side,.42);
        } else if (this.elapsed > .85 || !this.clear(handle,goal)) {
          this.pulling = undefined;
        }
      } else {
        this.strain = distance > .36 ? this.strain + dt : 0;
        if (this.strain > .22) this.owner = undefined;
      }
      if (this.reserved) {
        goal.y -= LANTERN_PIVOT_Y;
        this.rig.updateTarget(goal,dt);
        return;
      }
    } else if (this.owner && !hand?.pos && (this.missed += dt) < .1) {
      this.rig.updateTarget(handle.setY(handle.y-LANTERN_PIVOT_Y),dt);
      return;
    }
    this.owner = this.pulling = undefined;
    this.strain = this.missed = 0;
    this.rig.free(dt);
  }
}
