import { mechanisms } from "../mechanisms/registry.js";
import type { Pulse } from "./interactionContracts.js";
import { FOG_FAR_RATIO } from "../graphics/lighting.js";
import * as THREE from "three";
import type { AcousticMaterial, SoundEngine } from "../audio/soundEngine.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { HandState } from "../core/types.js";
import type { MechanismPart } from "../generators/core/types.js";
import type { ContactMaterial } from "../generators/core/contactGeometry.js";
import type { ItemBehaviorSpec, ItemFoleyKind } from "../generators/props/items.js";

export function foleyToAcoustic(foley: ItemFoleyKind): AcousticMaterial {
  return foley === "metal" ? "iron" : foley;
}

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

  private hollowAt(point: THREE.Vector3, parts: readonly MechanismPart[], director: DungeonDirector) {
    return parts.some(p => {
      if (!mechanisms[p.kind].hollow || director.mechanismProgress.get(p.key) === 1) return false;
      const local = p.root.worldToLocal(point.clone());
      return p.touch?.containsPoint(local) ?? false;
    });
  }

  palm(point: THREE.Vector3, impulse: number, surface: ContactMaterial | undefined,
       item: ItemBehaviorSpec | undefined, parts: readonly MechanismPart[],
       director: DungeonDirector, haptics: Pulse, actorMat?: "glove" | "brass" | "iron") {
    const strength = Math.min(.88, .14 + impulse * 1.45);
    if (surface) {
      const target: AcousticMaterial = this.hollowAt(point, parts, director) ? "hollow" : surface;
      this.sound.playImpact("glove", target, strength, { pos: point });
    } else if (actorMat && actorMat !== "glove") {
      this.sound.playImpact("glove", actorMat, strength, { pos: point });
    }
    if (item && impulse <= .15) {
      this.sound.playImpact("glove", foleyToAcoustic(item.foley), strength, {
        pos: point,
        massB: item.massKg,
      });
    }
    haptics(strength, surface === "wood" ? 30 : 16);
    this.tapDelay = .12;
  }

  gesture(hand: HandState, held: ItemBehaviorSpec | undefined, parts: readonly MechanismPart[], director: DungeonDirector,
                    haptics: Pulse) {
    const pos = hand.pos!;
    if (held?.breakLootCoins && this.shakeDelay <= 0 &&
        hand.linearVel.lengthSq() > .36 && this.lastVelocity.distanceTo(hand.linearVel) > .48) {
      this.sound.playContact("coin", .31, 0, 0, pos);
      this.sound.playContact("coin", .19, 0, .04, pos);
      haptics(.13, 12);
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
    const kind: AcousticMaterial = hollow ? "hollow" : mat === this.mats.timberWood ? "wood" :
      mat === this.mats.ironGrate || mat === this.mats.brass ? "iron" : "stone";
    const energy = Math.min(.85, .21 + hand.linearVel.length() * .28);
    this.sound.playImpact("glove", kind, energy, { pos: hit.point });
    haptics(energy * (kind === "wood" ? .55 : .8), kind === "wood" ? 33 : hollow ? 25 : 16);
    this.tapDelay = .16;
  }

  impact(
    beh: ItemBehaviorSpec,
    impulse: number,
    otherMaterial: AcousticMaterial = "stone",
    pos?: THREE.Vector3,
    otherMassKg?: number
  ): void {
    const intensity = Math.min(1, impulse * 0.48);
    this.sound.playImpact(foleyToAcoustic(beh.foley), otherMaterial, intensity, {
      pos,
      massA: beh.massKg,
      massB: otherMassKg,
    });
  }

}
