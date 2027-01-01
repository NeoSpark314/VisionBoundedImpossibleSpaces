import * as THREE from "three";
import type { HandSide, HandState } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { PhysicalPalm } from "../physics/physicalPalm.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import { Glove } from "./glove.js";

// Thumb through little finger, thumb opposition, then bend transferred from the
// knuckle to the two outer joints. The shorter little finger needs less bend
// to clear a round grip. All offsets are in the glove frame, in metres.
const POSES = {
  handle:  [.77, .56, .61, .54, .42, .88, .22],
  chain:   [.82, .48, .50, .47, .37, .94, .24],
  crank:   [.74, .40, .40, .37, .30, .82, .22],
  lantern: [.51, .69, .74, .69, .57, .55, .28],
  press:   [.21, .01, .02, .03, .05, .12, .04],
  rim:     [.64, .29, .29, .29, .31, .63, .28],
  support: [.53, .10, .09, .10, .12, .48, .17],
  block:   [.54, .23, .21, .22, .25, .48, .24],
  wrap:    [.59, .38, .31, .26, .21, .67, .22],
  fist:    [.96, .91, .94, .96, .99, 1, 0],
} as const;

export type GripStyle = Exclude<keyof typeof POSES, "fist">;

// Rings are anchored at their centre, rims and blocks at the touched surface.
const GRIP_CLEARANCE: Partial<Record<GripStyle, number>> = {
  crank: .026, chain: .022, lantern: .038, press: .006, rim: .017, support: .012,
};

export interface GripPose {
  center: THREE.Vector3;
  radius: number;
  kind: "handle" | "wrap" | "block";
}

/** How long the glove takes to glide between an object and the real hand, in seconds. */
const LET_GO = 0.13, TAKE_HOLD = 0.1;
/** A hold that moves this much more than the hand in one frame is a new hold. */
const NEW_HOLD = 0.05;

/** Presentation follows solved poses. Optical providers can replace controller curl estimates. */
export class HandVisual {
  showDesktop = false;
  private glove: Glove;
  private marker = new THREE.Mesh(new THREE.TorusGeometry(.026,.0015,5,20),
    new THREE.MeshBasicMaterial({ color:0xd9ad72, transparent:true, depthWrite:false }));
  private axis = new THREE.Vector3();
  private ray = new THREE.Vector3();
  private offset = new THREE.Vector3();
  /** What is left of the last jump between object and hand. It only bends the picture and never delays a grab. */
  private readonly rest = { at: new THREE.Vector3(), turn: new THREE.Quaternion(), left: 0, time: LET_GO };
  private readonly seen = new THREE.Vector3();
  private readonly seenTurn = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  /** Where the glove belonged and where the real hand was in the last frame. */
  private readonly place = new THREE.Vector3();
  private readonly real = new THREE.Vector3();
  private shown = false;
  private holding = false;
  private probe;
  private nearProbe;
  private curls = [0,0,0,0,0];

  constructor(private side: HandSide, root: THREE.Group, mats: MaterialLibrary, private physics: PhysicsWorld) {
    this.glove = new Glove(side,mats);
    this.marker.visible = false;
    root.add(this.glove.mesh, this.marker);
    this.probe = new physics.rapier.Ball(.01);
    this.nearProbe = new physics.rapier.Ball(.13);
  }

  /** A detached twin of the marker, which first appears only when a hand lags behind. */
  warmup(): THREE.Object3D[] { return [new THREE.Mesh(this.marker.geometry, this.marker.material)]; }

  update(dt: number, hand: HandState | undefined, palm: PhysicalPalm, grip?: GripPose, style?: GripStyle) {
    const mesh = this.glove.mesh;
    mesh.visible = !!hand?.pos && (this.showDesktop || hand.source !== "desktop");
    this.marker.visible = false;
    if (!mesh.visible || !hand?.pos) {
      this.hide();
      return;
    }
    mesh.quaternion.copy(grip && hand.quat ? hand.quat : palm.rotation);
    mesh.position.copy(palm.position);
    const sign = this.side === "left" ? 1 : -1;
    const tracked = hand.source === "joints";
    const action = style ?? grip?.kind;
    const fist = hand.gripDown && hand.triggerDown;
    const pose = tracked ? undefined : action && !(action === "press" && fist) ? POSES[action]
      : fist ? POSES.fist : undefined;
    if (grip) {
      // The palm rests against the outside of the object, fingers close around the far edge.
      const radius = pose && action ? GRIP_CLEARANCE[action] ?? grip.radius : grip.radius;
      mesh.position.copy(grip.center).add(this.offset.set(-sign*(radius+.017),0,pose ? .038 : .047)
        .applyQuaternion(mesh.quaternion));
    }
    const lag = hand.pos.distanceTo(grip?.center ?? mesh.position);
    if (lag > .095 && grip?.kind !== "handle") {
      this.marker.visible = true;
      this.marker.position.copy(hand.pos);
      this.marker.quaternion.copy(hand.quat ?? palm.rotation);
      this.marker.material.opacity = Math.min(.5,(lag-.095)*3);
    }
    this.glide(dt, mesh, !!grip, hand.pos);
    // A broad vessel leaves the fingers open. Retain a little squeeze without
    // letting an untouched trigger turn a settled grip into a pointing gesture.
    const wrap = action === "wrap" && grip ? THREE.MathUtils.clamp((.044 - grip.radius) * 7, -.13, .3) : 0;
    // Broad-phase proximity check skips all 4 per-finger shape casts when the hand is in open space.
    const nearSurface = !grip && !!this.physics.world.intersectionWithShape(
      mesh.position, mesh.quaternion, this.nearProbe,
      this.physics.rapier.QueryFilterFlags.EXCLUDE_DYNAMIC, groups.occupied
    );
    for (let i=0;i<5;i++) {
      const input = hand.curls?.[i] ?? (
        i === 1 ? (hand.triggerDown ? .85 : hand.gripDown ? 0 : .15)
        : i === 0 ? (hand.gripDown ? .45 : .15)
        : hand.gripDown ? .93 : .15
      );
      let curl = pose ? pose[i]! + wrap * (i === 0 ? .4 : 1) + (input - .5) * .036 : input;
      const pointing = i === 1 && !grip && curl <= .1;
      if (nearSurface && i && curl < .8 && !pointing) {
        const start = this.axis.set(0,(52-i*21)*.001,-.027).applyQuaternion(mesh.quaternion).add(mesh.position);
        const travel = this.ray.set(0,0,-.091).applyQuaternion(mesh.quaternion);
        const hit = this.physics.world.castShape(start,mesh.quaternion,travel,this.probe,0,1,true,
          this.physics.rapier.QueryFilterFlags.EXCLUDE_DYNAMIC,groups.occupied);
        if (hit) curl = Math.max(curl, 1-hit.time_of_impact*.75);
      }
      this.curls[i] = curl;
    }
    this.glove.pose(this.curls, dt, pose?.[5], pose?.[6]);
  }

  /** The offset is relative to where the glove belongs, so it fades while the real hand moves on without lag. */
  private glide(dt: number, mesh: THREE.Object3D, holding: boolean, hand: THREE.Vector3) {
    const { rest } = this;
    // One hand that takes over from two, for example, gets another place on the same thing.
    const moved = holding && mesh.position.distanceTo(this.place) - hand.distanceTo(this.real) > NEW_HOLD;
    this.place.copy(mesh.position);
    this.real.copy(hand);
    if (this.shown && (holding !== this.holding || moved)) {
      rest.time = rest.left = holding ? TAKE_HOLD : LET_GO;
      rest.at.copy(this.seen).sub(mesh.position);
      rest.turn.copy(mesh.quaternion).invert().premultiply(this.seenTurn);
    }
    this.holding = holding;
    this.shown = true;
    if (rest.left > 0) {
      const u = rest.left / rest.time, share = u * u * (3 - 2 * u);
      mesh.position.addScaledVector(rest.at, share);
      mesh.quaternion.premultiply(this.turn.identity().slerp(rest.turn, share));
      rest.left -= dt;
    }
    this.seen.copy(mesh.position);
    this.seenTurn.copy(mesh.quaternion);
  }

  hide() {
    this.rest.left = 0;
    this.shown = false;
    this.marker.visible = this.glove.mesh.visible = false;
  }
  dispose() {
    this.marker.removeFromParent();
    this.marker.material.dispose();
    this.marker.geometry.dispose();
    this.glove.dispose();
  }
}
