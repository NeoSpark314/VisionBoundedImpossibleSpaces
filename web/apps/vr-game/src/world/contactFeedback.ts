import type { PropHapticCallbacks } from "./interactionContracts.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { HandState } from "../core/types.js";
import type { WallMechanism } from "../generators/core/types.js";
import type { ContactMaterial } from "../generators/core/contactGeometry.js";
import type { ItemBehaviorSpec } from "./itemBehaviors.js";

export class ContactFeedback {
  constructor(private mats: MaterialLibrary, private sound: SoundEngine, private architecture?: THREE.Group) {}
  private tapDelay = 0;
  private shakeDelay = 0;
  private readonly lastVelocity = new THREE.Vector3();
  private readonly knockRay = new THREE.Raycaster();

  reset() {
    this.tapDelay = this.shakeDelay = 0;
    this.lastVelocity.set(0,0,0);
  }

  grabbed() { this.shakeDelay = .21; }

  tick(dt: number) {
    this.tapDelay -= dt;
    this.shakeDelay -= dt;
  }

  private hollowAt(point: THREE.Vector3, parts: readonly WallMechanism[], director: DungeonDirector) {
    return parts.some(p => {
      if ((p.kind !== "pull" && p.kind !== "fracture") || director.wallProgress.get(p.key) === 1) return false;
      const local = p.root.worldToLocal(point.clone());
      return Math.abs(local.x) < .116 && Math.abs(local.y) < .15 && Math.abs(local.z) < .09;
    });
  }

  palm(point: THREE.Vector3, impulse: number, surface: ContactMaterial | undefined,
       item: ItemBehaviorSpec | undefined, parts: readonly WallMechanism[],
       director: DungeonDirector, haptics: PropHapticCallbacks) {
    const strength = Math.min(.85, .12 + impulse * 1.45);
    if (surface) this.sound.playContact(this.hollowAt(point, parts, director) ? "hollow" : surface, strength);
    if (item && impulse <= .15) this.impact(item, strength);
    haptics.pulseRightHaptic(strength, surface === "wood" ? 30 : 16);
    this.tapDelay = .12;
  }

  gesture(hand: HandState, held: ItemBehaviorSpec | undefined, parts: readonly WallMechanism[], director: DungeonDirector,
                    haptics: PropHapticCallbacks) {
    const pos = hand.pos!;
    if (held?.breakLootCoins && this.shakeDelay <= 0 &&
        hand.linearVel.lengthSq() > .36 && this.lastVelocity.distanceTo(hand.linearVel) > .48) {
      this.sound.playContact("coin", .31);
      this.sound.playContact("coin", .19, 0, .04);
      haptics.pulseRightHaptic(.13, 12);
      this.shakeDelay = .19;
    }
    this.lastVelocity.copy(hand.linearVel);
    // Explicit assisted knock. Ordinary touches come from the physical palm.
    if (held || !hand.triggerPressed || !hand.aimDir || this.tapDelay > 0 || !this.architecture) return;
    const ray = this.knockRay;
    const dir = hand.aimDir;
    ray.set(pos.clone().addScaledVector(dir, -.14), dir);
    ray.far = .46;
    const hit = ray.intersectObject(this.architecture, true).find(h => h.object instanceof THREE.Mesh && h.object.visible);
    if (!hit) return;
    const fog = this.mats.lanternXZUniform.value;
    if (Math.hypot(hit.point.x - fog.x, hit.point.z - fog.y) >= director.transform.tileSize * FOG_FAR_RATIO) return;
    const mat = (hit.object as THREE.Mesh).material;
    const hollow = this.hollowAt(hit.point, parts, director);
    const kind = hollow ? "hollow" : mat === this.mats.timberWood ? "wood" :
      mat === this.mats.ironGrate || mat === this.mats.brass ? "iron" : "stone";
    const energy = Math.min(.85, .21 + hand.linearVel.length() * .28);
    this.sound.playContact(kind, energy);
    haptics.pulseRightHaptic(energy * (kind === "wood" ? .55 : .8), kind === "wood" ? 33 : hollow ? 25 : 16);
    this.tapDelay = .16;
  }

  impact(beh: ItemBehaviorSpec, impulse: number): void {
    const intensity = Math.min(1, impulse * 0.45);
    const kind = beh.foley === "metal" ? "iron" : beh.foley === "bone" ? "hollow" : beh.foley;
    this.sound.playContact(kind, intensity);
  }

}
