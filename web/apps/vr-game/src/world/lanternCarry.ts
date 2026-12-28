import { PickupFocus } from './contactSpace.js';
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
  private focus = new PickupFocus();
  private entry?: THREE.Vector3;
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

  reset(entry?: THREE.Vector3) {
    this.focus.dispose();
    this.entry = entry;
    this.owner = this.pulling = undefined;
    this.first = true;
    this.missed = this.strain = this.elapsed = 0;
  }

  /** Explicit menu recovery. Always within the current visit, never at the tracked head. */
  recover(center: THREE.Vector3) {
    this.reset();
    this.first = false;
    const { rapier, world } = this.physics;
    world.updateSceneQueries();
    const volume = new rapier.Cuboid(.068,.145,.068);
    const point = center.clone();
    // Search inside the minimum half-tile. Do not materialize inside another prop.
    for (const height of [.152,.465,.778]) {
      for (const [x,z] of [[0,0],[.12,0],[-.12,0],[0,.12],[0,-.12]] as const) {
        point.set(center.x+x,height,center.z+z);
        const occupied = world.intersectionWithShape(point,this.orientation,volume,undefined,undefined,
          undefined,undefined,c => c.collisionGroups() !== groups.lantern);
        if (!occupied) {
          this.rig.teleport(point.setY(height-.037));
          this.rig.free(0);
          return;
        }
      }
    }
    this.rig.teleport(center.clone().setY(1.1));
    this.rig.free(0);
  }

  private clear(from: THREE.Vector3, to: THREE.Vector3) {
    const { world, rapier } = this.physics;
    return !world.castShape(from,this.orientation,this.delta.subVectors(to,from),this.probe,
      0,1,true,rapier.QueryFilterFlags.ONLY_FIXED,groups.lantern);
  }

  update(dt: number, input: FrameInput, busy: (side: HandSide) => boolean,
         pulse: (side: HandSide, strength: number) => void) {
    this.focus.show([]);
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
        this.recover(this.entry ?? this.rig.getWorldPosition());
        return;
      }
    }

    if (!this.reserved && sides.some(side => {
      const hand = hands[side];
      if (!hand?.pos || !(hand.pullDir ?? hand.aimDir) || busy(side)) return false;
      const goal = position(hand);
      return goal.distanceTo(handle) < 1.65 && this.delta.subVectors(handle,goal).normalize().dot((hand.pullDir ?? hand.aimDir)!) > .94
        && this.clear(handle,goal) && this.clear(input.headPos,handle);
    })) this.focus.show([this.rig.group]);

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
      if (this.reserved || distance > 1.65 || !(hand.pullDir ?? hand.aimDir)) continue;
      const aimed = this.delta.subVectors(handle,goal).normalize().dot((hand.pullDir ?? hand.aimDir)!) > .94;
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
