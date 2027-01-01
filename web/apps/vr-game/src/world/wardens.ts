import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { MechanismPart } from "../generators/core/types.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import { fitsSomewhere } from "./looseParts.js";
import type { LiveGrabbable } from "./propHand.js";

/** Parts that hide something and give no other sign of it. */
const SECRETS = new Set(["pull", "push", "fracture", "trace"]);
/** Stone starts to turn late, turns at one speed and then stands still again. */
const LATE = 0.3, SPEED = 1.5, IGNORE = 0.1, MAX_YAW = 0.62, MAX_PITCH = 0.5;
const SIGHT = 3, HAND = 0.3;
/** Seconds without any progress before a warden looks at what the player missed, and how long it looks there and back. */
export const PATIENCE = 60;
const LOOK = 6, BACK = 3;

interface Look { yaw: number; pitch: number; late: number; turning: boolean; grind: number }

/** Turns the eyes of stone faces: to a hand in the mouth, to the lantern, down to a bar that nobody pulls, and after a while to what is hidden nearby. */
export class Wardens {
  private readonly looks = new WeakMap<MechanismPart, Look>();
  private idle = 0;
  private known = -1;
  private readonly visited = new Set<number>();
  private readonly point = new THREE.Vector3();

  constructor(private readonly sound: SoundEngine) {}

  clear() {
    this.idle = 0;
    this.known = -1;
    this.visited.clear();
  }

  update(dt: number, parts: readonly MechanismPart[], lantern: THREE.Vector3, hands: readonly THREE.Vector3[],
         items: Iterable<LiveGrabbable>, director: DungeonDirector, active: number | undefined, calls: (part: MechanismPart) => boolean) {
    const faces = parts.filter(part => part.eyes);
    const loose = [...items];
    this.wait(dt, loose, director, active);
    if (!faces.length) return;
    const hinting = this.idle > PATIENCE && (this.idle - PATIENCE) % (LOOK + BACK) < LOOK;
    for (const part of faces) {
      const hand = hands.find(h => Math.abs(part.root.worldToLocal(this.point.copy(h)).z) < 0.2 && this.point.length() < HAND);
      const from = part.root.getWorldPosition(new THREE.Vector3());
      const goal = hand ?? (hinting ? this.hidden(from, parts, loose, director) : undefined)
        ?? (calls(part) ? part.grip!.getWorldPosition(new THREE.Vector3()) : undefined) ?? (lantern.distanceTo(from) < SIGHT ? lantern : undefined);
      this.turn(dt, part, goal);
    }
  }

  /** Anything finished, picked up or newly entered counts as progress. */
  private wait(dt: number, loose: readonly LiveGrabbable[], director: DungeonDirector, active: number | undefined) {
    if (active !== undefined) this.visited.add(active);
    let known = this.visited.size * 1000;
    for (const t of director.mechanismProgress.values()) known += Math.round(t * 20);
    for (const item of loose) if (item.held) known += 7;
    this.idle = known === this.known ? this.idle + dt : 0;
    this.known = known;
  }

  private hidden(from: THREE.Vector3, parts: readonly MechanismPart[], loose: readonly LiveGrabbable[], director: DungeonDirector) {
    const places = loose.filter(item => !item.held && !item.broken && fitsSomewhere(item.propId)).map(item => new THREE.Vector3().copy(item.body.worldCom()));
    for (const part of parts)
      if (SECRETS.has(part.kind) && !director.mechanismProgress.get(part.key)) places.push((part.grip ?? part.root).getWorldPosition(new THREE.Vector3()));
    const near = places.filter(p => p.distanceTo(from) < SIGHT).sort((a, b) => a.distanceTo(from) - b.distanceTo(from));
    return near[0];
  }

  private turn(dt: number, part: MechanismPart, goal: THREE.Vector3 | undefined) {
    let look = this.looks.get(part);
    if (!look) this.looks.set(part, look = { yaw: 0, pitch: 0, late: 0, turning: false, grind: 0 });
    let yaw = 0, pitch = 0;
    if (goal) {
      // Both eyes look the same way. Two that squint look silly.
      const at = part.root.worldToLocal(this.point.copy(goal)).sub(part.eyes![0]!.position.clone().add(part.eyes!.at(-1)!.position).multiplyScalar(0.5));
      const ahead = Math.max(0.06, at.z);
      yaw = THREE.MathUtils.clamp(Math.atan2(at.x, ahead), -MAX_YAW, MAX_YAW);
      pitch = THREE.MathUtils.clamp(Math.atan2(at.y, Math.hypot(at.x, ahead)), -MAX_PITCH, MAX_PITCH);
    }
    const dy = yaw - look.yaw, dp = pitch - look.pitch, away = Math.hypot(dy, dp);
    if (!look.turning) {
      look.late = away > IGNORE ? look.late + dt : 0;
      if (look.late < LATE) return;
      look.turning = true;
      look.grind = 0;
    }
    const step = Math.min(1, SPEED * dt / Math.max(1e-6, away));
    look.yaw += dy * step;
    look.pitch += dp * step;
    for (const eye of part.eyes!) eye.rotation.set(-look.pitch, look.yaw, 0, "YXZ");
    if ((look.grind -= dt) <= 0) {
      look.grind = 0.13;
      this.sound.playContact("scrape", 0.16, 0, 0, part.eyes![0]!.getWorldPosition(new THREE.Vector3()));
    }
    if (step === 1) {
      look.turning = false;
      look.late = 0;
      this.sound.playImpact("stone", "stone", 0.14, { pos: part.eyes![0]!.getWorldPosition(new THREE.Vector3()) });
    }
  }
}
