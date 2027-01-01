import * as THREE from "three";
import { LEAF_REBOUND } from "../audio/effects/contacts.js";
import type { AcousticMaterial, ImpactOptions, SoundEngine } from "../audio/soundEngine.js";
import type { FrameInput, HandSide, HandState } from "../core/types.js";
import { poseMechanisms } from "../generators/core/mechanismPose.js";
import type { MechanismClosure, MechanismFragment, MechanismPart } from "../generators/core/types.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import type { KinematicBoxHandle, PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { Pulse } from "./interactionContracts.js";
import { pocketLoot } from "./pocketLoot.js";
import { Stuck, type Contact, type Gesture, type Motion } from "../mechanisms/mechanism.js";
import { mechanisms } from "../mechanisms/registry.js";

/** One per used part. Read its current world pose only when a cue actually fires. */
class PartSpeaker {
  private readonly point = new THREE.Vector3();

  constructor(readonly engine: SoundEngine, private readonly source: THREE.Object3D) {}

  private position() { return this.source.getWorldPosition(this.point); }

  playContact(kind: Parameters<SoundEngine["playContact"]>[0], strength: number, pan = 0, delay = 0) {
    this.engine.playContact(kind, strength, pan, delay, this.position());
  }

  playImpact(a: AcousticMaterial, b: AcousticMaterial, strength: number, options?: ImpactOptions) {
    this.engine.playImpact(a, b, strength, { ...options, pos: this.position() });
  }

  playChainClank(intensity?: number, pan?: number, wall?: boolean, mode?: Parameters<SoundEngine["playChainClank"]>[3]) {
    this.engine.playChainClank(intensity, pan, wall, mode, this.position());
  }

  playLatch(weight: number) { this.engine.playLatch(weight, this.position()); }
  playSlam(weight: number) { this.engine.playSlam(weight, this.position()); }
  playGrabPop(grab: boolean) { this.engine.playGrabPop(grab, this.position()); }
  playStoneBreak(intensity?: number) { this.engine.playStoneBreak(intensity, this.position()); }
  playCoinPling(index?: number) { this.engine.playCoinPling(index, this.position()); }
  startElectricArc() { return this.engine.startElectricArc(this.position()); }
  playTraceStart() { this.engine.playTraceStart(this.position()); }
  playTraceNodeSnap(edges?: number, total?: number) { this.engine.playTraceNodeSnap(edges, total, this.position()); }
  playTraceBreak() { this.engine.playTraceBreak(this.position()); }
  playTraceSolve() { this.engine.playTraceSolve(this.position()); }
}

interface Hold {
  part: MechanismPart;
  /** Missing while this hand only helps the other one with the same part. */
  gesture?: Gesture;
  /** Hand in the frame of the part. */
  readonly point: THREE.Vector3;
  /** A closed hand owns what it holds. An open one only pushes and may still take something else. */
  readonly closed: boolean;
  /** Where the hand pointed one frame ago. */
  readonly turn: THREE.Quaternion;
}

interface LiveClosure {
  readonly closure: MechanismClosure;
  readonly localCenter: THREE.Vector3;
  readonly handle: KinematicBoxHandle;
}

/** What a moving part asks the rest of the world to do. */
export interface MechanismEffects {
  readonly sound: SoundEngine;
  pulse(side: HandSide): Pulse;
  reward(id: string, node: number, pos: THREE.Vector3, part: MechanismPart, gem?: boolean): void;
  /** Kilograms in the basket of a part with a `pan`. */
  load(part: MechanismPart): number;
  extract(part: MechanismPart, item: string, distance: number, side: HandSide): void;
  /** Places of everything that lies around loose, the lantern included. */
  loose(): Iterable<THREE.Vector3>;
  /** How far this hand is from the nearest loose thing it could take instead. */
  touching(side: HandSide): number;
  /** Something heavy has hit the floor here. */
  dust(pos: THREE.Vector3, normal: THREE.Vector3): void;
  detach(part: MechanismPart, fragment: MechanismFragment, hands: Iterable<HandSide>): void;
}

const SIDES = ["right", "left"] as const;

/** Seconds without a touch before a machine beside the player jerks, seconds until it does so again, and how long that takes. */
const STIR_AFTER = 10, STIR_AGAIN = 8, STIR_TIME = 0.7;
/** How long something that watches it keeps looking. */
const STIR_LOOK = 3;

/** How far a closed hand may get in front of or behind what it holds on a wall. */
const HOLD_DEPTH = 0.4;

const normalOut = (root: THREE.Object3D) => new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld);

function computeLocalBounds(node: THREE.Object3D): THREE.Box3 {
  node.updateMatrixWorld(true);
  const inv = node.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const rel = new THREE.Matrix4();
  const tmp = new THREE.Box3();
  node.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry.computeBoundingBox();
    if (!obj.geometry.boundingBox) return;
    rel.multiplyMatrices(inv, obj.matrixWorld);
    tmp.copy(obj.geometry.boundingBox).applyMatrix4(rel);
    box.union(tmp);
  });
  return box;
}

/**
 * Runs every fixed moving part: on walls, in passages and standing free. Each hand works its own part,
 * or both work one. Only numbers survive streaming. Object references expire with the visual tile.
 */
export class MechanismSystem {
  private readonly speakers = new WeakMap<MechanismPart, PartSpeaker>();
  private readonly holds: Partial<Record<HandSide, Hold>> = {};
  private readonly returns = new Map<string, Motion>();
  private readonly closures = new Map<MechanismPart, LiveClosure[]>();
  private readonly mountedParts = new Set<MechanismPart>();
  /** Hands that are already closed around a part, because they just put it there. */
  private readonly passed: Partial<Record<HandSide, string>> = {};
  private click?: { side: HandSide; delay: number };
  private impactDelay = 0;
  /** The machine beside the player that nobody has touched yet. */
  private untouched?: { key: string; seconds: number };
  /** Speed of every leaf that hangs on a working machine, in progress per second. Up is positive. */
  private readonly leafSpeeds = new WeakMap<MechanismPart, number>();
  private readonly travel = new Map<MechanismPart, NonNullable<ReturnType<SoundEngine["startTravel"]>>>();
  /** Leaves that have slammed and jump once more before they rest. `height` is in progress. */
  private readonly rebounds = new Map<MechanismPart, { age: number; readonly height: number }>();
  private poses = new WeakMap<MechanismPart, number>();
  private readonly point = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly worldCenter = new THREE.Vector3();
  private readonly worldQuat = new THREE.Quaternion();

  constructor(private readonly physics: PhysicsWorld) {}

  private speaker(part: MechanismPart, sound: SoundEngine): PartSpeaker {
    let speaker = this.speakers.get(part);
    if (!speaker || speaker.engine !== sound) {
      speaker = new PartSpeaker(sound, part.grip ?? part.root);
      this.speakers.set(part, speaker);
    }
    return speaker;
  }

  holding(side: HandSide) {
    return this.holds[side] !== undefined;
  }

  gripping(side: HandSide) {
    return this.holds[side]?.closed === true;
  }

  /** Whether this hand is closed around `part`. */
  grips(side: HandSide, part: MechanismPart) {
    return this.gripping(side) && this.holds[side]!.part === part;
  }

  /** A hand keeps hold of what it has just put into a machine. Counts for the next update only. */
  passTo(side: HandSide, part: MechanismPart) {
    this.passed[side] = part.key;
  }

  /** Turn of `now` against `before` around the z axis of `root`. */
  private twist(root: THREE.Object3D, before: THREE.Quaternion, now: THREE.Quaternion) {
    const frame = root.getWorldQuaternion(this.worldQuat), by = before.clone().invert().premultiply(now);
    by.premultiply(frame.clone().invert()).multiply(frame);
    return 2 * Math.atan2(by.z * Math.sign(by.w || 1), Math.abs(by.w));
  }

  /** Seconds since `key` began to jerk by itself. */
  private stirring(key: string) {
    const { untouched } = this;
    if (untouched?.key !== key || untouched.seconds < STIR_AFTER) return;
    return (untouched.seconds - STIR_AFTER) % STIR_AGAIN;
  }

  /** Whether this part has just drawn attention to itself. */
  calls(part: MechanismPart) {
    return (this.stirring(part.key) ?? Infinity) < STIR_LOOK;
  }

  /** A load tugs at its machine now and then, so that a player who overlooked it hears where it is and sees it move. */
  private stir(dt: number, parts: readonly MechanismPart[], director: DungeonDirector, active: number | undefined, effects: MechanismEffects) {
    const progress = director.mechanismProgress;
    const part = parts.find(p => p.nodeId === active && (p.opens || p.wakesWheel) && mechanisms[p.kind].stir && !progress.get(p.key) && !this.isHeld(p.key)
      && !(p.opens && progress.get(p.opens)) && !p.needs?.some(need => progress.get(need) !== 1));
    if (!part) { this.untouched = undefined; return; }
    if (this.untouched?.key !== part.key) this.untouched = { key: part.key, seconds: 0 };
    const beat = (at: number | undefined) => at === undefined || at >= STIR_TIME ? -1 : Math.floor(at / STIR_TIME * 2), before = beat(this.stirring(part.key));
    this.untouched.seconds += dt;
    const now = beat(this.stirring(part.key));
    if (now < 0 || now === before) return;
    const sound = this.speaker(part, effects.sound);
    sound.playImpact("iron", "iron", now ? 0.3 : 0.45);
    sound.playContact("iron", now ? 0.3 : 0.5);
  }

  /** Two jerks, the second one weaker. */
  private jerk(part: MechanismPart) {
    const at = this.stirring(part.key);
    if (at === undefined || at >= STIR_TIME) return 0;
    const u = at / STIR_TIME * 2;
    return mechanisms[part.kind].stir! * Math.sin(Math.PI * (u % 1)) * (u < 1 ? 1 : 0.55);
  }

  isHeld(key: string) {
    return SIDES.some(side => this.holds[side]?.part.key === key);
  }

  /** Visual hint only. The mechanism still owns its grip anchor and motion. */
  gripStyle(side: HandSide) {
    const hold = this.holds[side];
    if (!hold) return;
    switch (hold.part.kind) {
      case "hoist": return "chain";
      case "gear_crank": case "free_crank": case "crank": return "crank";
      case "scale": return hold.closed ? "handle" : "press";
      case "push": return "press";
    }
  }

  gripPoint(side: HandSide) {
    const hold = this.holds[side];
    if (!hold) return;
    const { part, gesture } = hold;
    const place = mechanisms[part.kind].gripAt?.(this.poses.get(part) ?? 0, hold.point);
    if (place) return part.root.localToWorld(place);
    const knob = part.grip?.getWorldPosition(new THREE.Vector3());
    const local = gesture ? gesture.gripPoint?.()
      : this.holds[side === "left" ? "right" : "left"]?.gesture?.gripPoint?.(hold.point);
    if (!local) return knob;
    const rim = part.root.localToWorld(local);
    return knob && knob.distanceTo(rim) < .07 ? knob : rim;
  }

  private release(side: HandSide) {
    const hold = this.holds[side];
    if (!hold) return;
    delete this.holds[side];
    hold.gesture?.end?.();
    if (hold.gesture) hold.part.onTrace?.(null);
  }

  private stopTravel(part: MechanismPart, seated = false) {
    this.travel.get(part)?.stop(seated);
    this.travel.delete(part);
  }

  cancel() {
    for (const part of this.travel.keys()) this.stopTravel(part);
    for (const side of SIDES) this.release(side);
  }

  reset() {
    this.poses = new WeakMap();
    this.mountedParts.clear();
    for (const list of this.closures.values()) {
      for (const entry of list) this.physics.removeKinematicBox(entry.handle);
    }
    this.closures.clear();
    this.cancel();
    this.returns.clear();
    this.rebounds.clear();
    this.click = undefined;
    this.impactDelay = 0;
    this.untouched = undefined;
  }

  private syncPartClosures(part: MechanismPart, t: number): void {
    if (!part.closures?.length) return;
    let list = this.closures.get(part);
    if (!list) {
      list = [];
      part.root.updateMatrixWorld(true);
      for (const closure of part.closures) {
        const bounds = closure.box ?? computeLocalBounds(closure.node);
        if (bounds.isEmpty()) continue;
        const localCenter = bounds.getCenter(new THREE.Vector3());
        const halfExtents = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        this.worldCenter.copy(localCenter).applyMatrix4(closure.node.matrixWorld);
        closure.node.getWorldQuaternion(this.worldQuat);
        const handle = this.physics.createKinematicBox(
          halfExtents,
          this.worldCenter,
          this.worldQuat,
          closure.material ?? "stone"
        );
        list.push({ closure, localCenter, handle });
      }
      this.closures.set(part, list);
    }
    part.root.updateMatrixWorld(true);
    for (const entry of list) {
      const { closure, localCenter, handle } = entry;
      this.worldCenter.copy(localCenter).applyMatrix4(closure.node.matrixWorld);
      closure.node.getWorldQuaternion(this.worldQuat);
      const enabled = closure.node.visible && (closure.openAt === undefined || t < closure.openAt);
      this.physics.syncKinematicBox(handle, this.worldCenter, this.worldQuat, enabled);
    }
  }

  /** Hand position in the frame of `part`, or undefined when it is out of reach. */
  private reach(part: MechanismPart, hand: HandState, input: FrameInput, desktop: boolean, hold?: Hold) {
    const { root, reach } = part, behavior = mechanisms[part.kind], stray = behavior.maxHoldRadius ?? 0.34, held = !!hold;
    const p = root.worldToLocal(this.point.copy(behavior.fingertip && hand.indexTip ? hand.indexTip : hand.pos!));
    if (desktop && hand.aimDir) {
      const eye = root.worldToLocal(input.headPos.clone());
      const ray = root.worldToLocal(input.headPos.clone().add(hand.aimDir)).sub(eye);
      if (reach) return held || new THREE.Ray(eye, ray.normalize()).intersectBox(reach, p) ? p : undefined;
      if (behavior.twoSided) {
        if (Math.abs(eye.z) > 0.85 || eye.z * ray.z >= -0.01 * Math.max(0.05, Math.abs(eye.z))) return;
      } else if (ray.z >= -0.01 || eye.z < 0 || eye.z > 0.8) return;
      p.copy(eye).addScaledVector(ray, -eye.z / ray.z);
    } else if (hold?.closed) {
      // The fist decides. A real hand meets no wall and no weight, so it may run well ahead of what it holds.
      return (reach ? p.length() < stray : Math.abs(p.z) < HOLD_DEPTH && Math.hypot(p.x, p.y) < stray) ? p : undefined;
    } else if (reach) {
      return (held ? p.length() <= stray : reach.containsPoint(p)) ? p : undefined;
    } else if (behavior.twoSided) {
      if (Math.abs(p.z) > (held ? 0.29 : 0.19)) return;
    } else if (p.z < -(behavior.through ?? 0.045) || p.z > (held ? 0.29 : 0.17)) return;
    return held && Math.hypot(p.x, p.y) > stray ? undefined : p;
  }

  /** How far the hand at `p` is from the handle of `part`. Without a known handle only a thing inside the fist comes first. */
  private handleAt(part: MechanismPart, p: THREE.Vector3, progress: number) {
    const place = mechanisms[part.kind].gripAt?.(progress, p) ?? (part.grip && part.root.worldToLocal(part.grip.getWorldPosition(this.origin)));
    return place ? Math.min(0.03, place.distanceTo(p) - 0.03) : 0.005;
  }

  /** Let one hand work the part it holds, or the first one it can begin. */
  private work(side: HandSide, hand: HandState, dt: number, parts: readonly MechanismPart[], director: DungeonDirector,
               active: number | undefined, input: FrameInput, fog: THREE.Vector2, blocked: ReadonlySet<string>,
               effects: MechanismEffects): boolean {
    const progress = director.mechanismProgress, desktop = side === "right" && input.rightHandPos === null;
    const pulse = effects.pulse(side);
    let hold = this.holds[side];
    const loose = !hold && hand.gripPressed && !desktop ? effects.touching(side) : Infinity;
    for (const part of parts) {
      const behavior = mechanisms[part.kind], gripPressed = hand.gripPressed || this.passed[side] === part.key;
      if (!behavior.begin || (hold && hold.part !== part)) continue;
      if (behavior.requiresGrip && !(hold ? hand.gripDown : gripPressed)) continue;
      if (behavior.cooldown && this.impactDelay) continue;
      const other = this.holds[side === "left" ? "right" : "left"], shared = other?.part === part;
      if (shared && !behavior.twoHanded) continue;
      if (part.lockedBy && progress.get(part.lockedBy)) continue;
      const { root, key } = part;
      // Contacts cannot reach through a closed wall to a different virtual visit.
      if (active === undefined || (active !== part.nodeId &&
          !director.session.getNeighbors(active).includes(part.nodeId))) continue;
      const p = this.reach(part, hand, input, desktop, hold);
      if (!p) continue;
      // A hand works in the dark what it can touch. Only the ray of the desktop view has to see it.
      const lit = desktop && (part.grip ?? root).getWorldPosition(this.origin);
      if (lit && Math.hypot(lit.x - fog.x, lit.z - fog.y) >= director.transform.tileSize * FOG_FAR_RATIO) continue;
      const old = progress.get(key) ?? 0;
      // A fist takes what it is closest to, so a handle cannot steal what lies beside it.
      if (loose < this.handleAt(part, p, old)) continue;
      const normal = this.normal.set(0, 0, 1).transformDirection(root.matrixWorld);
      const sound = this.speaker(part, effects.sound);
      const contact: Contact = {
        point: p, grip: !hold && part.grip ? root.worldToLocal(part.grip.getWorldPosition(this.origin)).clone() : undefined, helper: shared ? other.point : undefined, progress: old, dt, desktop, blocked: blocked.has(key),
        triggerDown: hand.triggerDown, triggerPressed: hand.triggerPressed,
        gripDown: hand.gripDown, gripPressed,
        twist: hold && hand.quat ? this.twist(root, hold.turn, hand.quat) : 0,
        normalSpeed: hand.linearVel.dot(normal), sound, pulse,
        load: part.pan ? effects.load(part) : 0,
        tracePuzzle: part.tracePuzzle,
        hasRewardShelf: Boolean(part.shelf),
        setTraceVisual: part.onTrace,
        afterClick: () => { this.click = { side, delay: .062 }; },
        extract: (item, distance) => effects.extract(part, item, distance, side),
      };
      const locked = old === 0 && part.needs?.some(need => progress.get(need) !== 1);
      if (hold) {
        hold.point.copy(p);
        if (hand.quat) hold.turn.copy(hand.quat);
      }
      // The last lock just opened, maybe by the other hand. The same grip goes on with the real part.
      if (!locked && hold?.gesture instanceof Stuck) hold.gesture = undefined;
      if (shared && other.gesture) {
        // The first hand moves the part. This one adds its strength.
        if (!hold && behavior.begin(contact) === undefined) continue;
        if (!hold) {
          sound.playGrabPop(true);
          pulse(.24, 18);
        }
        this.holds[side] ??= { part, point: p.clone(), closed: hand.gripDown, turn: hand.quat?.clone() ?? new THREE.Quaternion() };
        return true;
      }
      // A helper takes over when the first hand lets go.
      let action = hold?.gesture ?? behavior.begin(contact);
      if (action === undefined) continue;
      // It rattles, so the player looks for what holds it.
      if (locked && !hold?.gesture) action = new Stuck(contact, behavior.play ?? 0);
      const next = typeof action === "number" ? action : action.step(contact);
      if (next === undefined) {
        if (!hold && typeof action !== "number") action.end?.();
        continue;
      }
      if (typeof action !== "number") {
        if (hold) hold.gesture = action;
        else hold = this.holds[side] = { part, gesture: action, point: p.clone(), closed: hand.gripDown, turn: hand.quat?.clone() ?? new THREE.Quaternion() };
        if (behavior.idle) this.returns.set(key, { grace: .15, speed: action.speed ?? 0 });
      }
      // Manual player interaction always overrides an in-progress counterweight auto-close!
      director.autoClosingDoors.delete(key);
      this.impactDelay = behavior.cooldown ?? 0;
      progress.set(key, next);
      if (next === 1 && old < 1) this.complete(part, progress, sound, effects);
      return true;
    }
    return false;
  }

  /** A part has reached its end. Its catch falls, every hand on it feels that, and whatever it opens starts to move. */
  private complete(part: MechanismPart, progress: Map<string, number>, sound: PartSpeaker, effects: MechanismEffects) {
    const { latch } = mechanisms[part.kind];
    if (latch) {
      sound.playLatch(latch);
      for (const side of SIDES) {
        if (this.holds[side]?.part.key !== part.key) continue;
        effects.pulse(side)(.4 + .6 * latch, 45);
        this.click = { side, delay: .062 };
      }
    }
    if (part.opens && !progress.get(part.opens)) progress.set(part.opens, part.lift === 1 ? 1 : 1e-3);
  }

  /** Whether the foot of a raised leaf is about to come down on somebody or something. Bars that a hand reaches through do not count. */
  private underLeaf({ root, drop }: MechanismPart, t: number, input: FrameInput, effects: MechanismEffects) {
    const foot = t * drop!.max.y;
    const meets = (point: THREE.Vector3 | null | undefined, above: number) => {
      if (!point) return false;
      const p = root.worldToLocal(this.point.copy(point));
      return Math.abs(p.x) < drop!.max.x && Math.abs(p.z) < drop!.max.z && p.y + above > foot - .07 && p.y < foot + .03;
    };
    if (meets(input.headPos, .14) || meets(input.leftHand?.pos ?? input.leftHandPos, .06) || meets(input.rightHand?.pos ?? input.rightHandPos, .06)) return true;
    for (const point of effects.loose()) if (meets(point, .1)) return true;
    return false;
  }

  /** `hands` holds only free hands. Returns the hands that worked a part this frame. */
  update(dt: number, parts: readonly MechanismPart[], director: DungeonDirector,
         active: number | undefined, input: FrameInput, hands: Partial<Record<HandSide, HandState>>,
         fog: THREE.Vector2, obstacles: readonly THREE.Vector3[], effects: MechanismEffects): ReadonlySet<HandSide> {
    // Prune kinematic closures and mount state for unmounted tiles so cached remounts restore cleanly.
    if (this.mountedParts.size > 0 || this.closures.size > 0) {
      const mounted = new Set(parts);
      for (const part of [...this.mountedParts]) {
        if (mounted.has(part)) continue;
        this.mountedParts.delete(part);
        this.poses.delete(part);
        this.stopTravel(part);
        this.rebounds.delete(part);
      }
      for (const [part, list] of this.closures) {
        if (mounted.has(part)) continue;
        for (const entry of list) this.physics.removeKinematicBox(entry.handle);
        this.closures.delete(part);
      }
    }

    const progress = director.mechanismProgress;
    if (this.click && (this.click.delay -= dt) <= 0) {
      effects.pulse(this.click.side)(.4, 22);
      this.click = undefined;
    }
    const blocked = new Set<string>();
    for (const part of parts) {
      const blocks = part.clearance;
      if (!blocks || !progress.get(part.key)) continue;
      const points = SIDES.filter(side => !(part.allowDrivingHand && this.holds[side]?.part === part))
        .map(side => side === "left" ? input.leftHand?.pos ?? input.leftHandPos : input.rightHand?.pos ?? input.rightHandPos);
      if (mechanisms[part.kind].twoSided && !this.isHeld(part.key)) points.push(input.headPos);
      for (const point of [...points, ...obstacles])
        if (point && blocks.containsPoint(part.root.worldToLocal(this.point.copy(point)))) blocked.add(part.key);
    }
    for (const leaf of parts) {
      const machine = leaf.drop && parts.find(part => part.lift && part.opens === leaf.key && progress.get(part.key));
      if (machine && !progress.get(leaf.key) && this.underLeaf(leaf, machine.lift! * progress.get(machine.key)!, input, effects)) blocked.add(machine.key);
    }
    this.impactDelay = Math.max(0, this.impactDelay - dt);
    const used = new Set<HandSide>();
    // The hand that moves a part goes before the one that helps.
    for (const side of this.holds.left?.gesture ? ["left", "right"] as const : SIDES) {
      const hand = hands[side], hold = this.holds[side];
      if (hold && !parts.includes(hold.part)) this.release(side);
      if (hand?.pos && this.work(side, hand, dt, parts, director, active, input, fog, blocked, effects)) used.add(side);
      else this.release(side);
      delete this.passed[side];
    }
    // Advance a shared winch or auto-closing balcony shutter once, regardless of which slices are mounted.
    const stepped = new Set<string>();
    for (const part of parts) {
      const { key, kind } = part;
      const idle = mechanisms[kind].idle;
      if ((!idle && !director.autoClosingDoors.has(key)) || stepped.has(key) || this.isHeld(key)) continue;
      stepped.add(key);
      const old = progress.get(key) ?? 0;
      if (director.autoClosingDoors.has(key)) {
        if (old <= 0) {
          director.autoClosingDoors.delete(key);
          this.returns.delete(key);
          continue;
        }
        if (blocked.has(key)) continue;
        const sound = this.speaker(part, effects.sound);
        const motion = this.returns.get(key) ?? { grace: 0, speed: 1.65 };
        this.returns.set(key, motion);
        // Snappy gravity-accelerated counterweight descent (~0.28 s full close) with wood/iron cues
        motion.speed = Math.min(5.2, motion.speed + dt * 11.5);
        const next = Math.max(0, old - dt * motion.speed);
        if (next === 0) {
          sound.playImpact("wood", "stone", 0.72);
          sound.playImpact("iron", "stone", 0.46);
          director.autoClosingDoors.delete(key);
          this.returns.delete(key);
        } else if (Math.floor(old * 8) !== Math.floor(next * 8)) {
          sound.playContact("ratchet", 0.16 + 0.12 * (1 - next));
        }
        progress.set(key, next);
        continue;
      }
      const load = part.pan && old < 1 ? effects.load(part) : 0;
      if (!idle || old === 1 || (old === 0 && !load)) { this.returns.delete(key); continue; }
      const motion = this.returns.get(key) ?? { grace: 0, speed: 0 };
      motion.load = load;
      motion.locked = !!part.lockedBy && !!progress.get(part.lockedBy);
      this.returns.set(key, motion);
      const sound = this.speaker(part, effects.sound), next = idle(old, dt, blocked.has(key), motion, sound);
      progress.set(key, next);
      if (next === 1) this.complete(part, progress, sound, effects);
    }
    this.stir(dt, parts, director, active, effects);
    for (const part of parts) {
      const { key, root, nodeId } = part;
      const tug = SIDES.map(side => this.holds[side]).find(hold => hold?.part === part)?.gesture;
      const machine = part.drop && parts.find(other => other.lift && other.opens === key);
      const led = machine ? machine.lift! * (progress.get(machine.key) ?? 0) : 0;
      // Whoever lifts it again ends the jump, so that the next fall is heard.
      if (led) this.rebounds.delete(part);
      const rebound = this.rebounds.get(part);
      let jump = 0;
      if (rebound) {
        const at = (rebound.age += dt) / LEAF_REBOUND;
        if (at < 1) jump = rebound.height * 4 * at * (1 - at);
      }
      const t = Math.max(progress.get(key) ?? 0, led, jump, tug instanceof Stuck ? tug.give : 0, this.jerk(part));
      const prev = this.poses.get(part);
      // Spawn tiered hidden pocket loot as soon as the mechanism mounts so it glints inside when opened.
      if (!this.mountedParts.has(part)) {
        this.mountedParts.add(part);
        if (part.shelf) {
          root.updateMatrixWorld(true);
          const shelf = new THREE.Vector3(...part.shelf);
          const tier = director.fixture && (part.lootTier === "rich") ? "common" : part.lootTier ?? "common";
          const seed = Math.abs(director.worldSeed * 19 + nodeId * 31 + key.length * 17);
          for (const [i, [x, y, z, gem]] of pocketLoot(part, tier, seed, director.depth).entries())
            effects.reward(key + (gem ? ":gem:" : ":gold:") + i, nodeId, root.localToWorld(new THREE.Vector3(x, y, z).add(shelf)), part, gem);
        }
      }
      const { travel: kind, travelStart = 0 } = mechanisms[part.kind];
      if (kind && prev !== undefined && (kind !== "drawer" || part.shelf)) {
        const speed = dt > 0 && prev >= travelStart ? (t - prev) / (dt * (1 - travelStart)) : 0;
        // The small jump after landing already has its own timed rebound sound.
        if (rebound || tug instanceof Stuck || t <= travelStart || t === 1 || Math.abs(speed) < 0.025) {
          if (this.travel.has(part)) this.stopTravel(part, t === 1 && prev < 1);
        } else {
          let travel = this.travel.get(part);
          if (!travel && Math.abs(speed) > 0.06) {
            travel = effects.sound.startTravel(root.getWorldPosition(this.point), kind);
            if (travel) this.travel.set(part, travel);
          }
          travel?.update(speed, t);
        }
      }
      if (prev === t) continue;
      if (machine && prev !== undefined) {
        const before = this.leafSpeeds.get(part) ?? 0;
        this.leafSpeeds.set(part, (t - prev) / dt);
        if (t === 0 && rebound) {
          this.rebounds.delete(part);
          for (const side of SIDES) effects.pulse(side)(18 * rebound.height, 30);
        } else if (t === 0) {
          const weight = Math.min(1, .15 + .45 * Math.abs(before));
          this.speaker(part, effects.sound).playSlam(weight);
          for (const side of SIDES) effects.pulse(side)(weight, 70);
          this.rebounds.set(part, { age: 0, height: .018 * weight });
          if (weight > .4) for (const x of [-.7, 0, .7])
            effects.dust(root.localToWorld(new THREE.Vector3(x * part.drop!.max.x, .01, 0)), normalOut(root));
        }
      }
      // Detach physical falling pieces only on live forward transitions (not remounts).
      if (prev !== undefined && t > prev && part.fragments) {
        root.updateMatrixWorld(true);
        for (const frag of part.fragments) {
          if (prev < frag.threshold && t >= frag.threshold) {
            effects.detach(part, frag, used);
          }
        }
      }
      this.poses.set(part, t);
      poseMechanisms(root, t);
      this.syncPartClosures(part, t);
    }
    return used;
  }
}
