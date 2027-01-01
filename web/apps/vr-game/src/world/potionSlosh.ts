import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { HandSide } from "../core/types.js";
import type { LiveGrabbable } from "./propHand.js";
import { actuator, type PropHapticCallbacks } from "./interactionContracts.js";

interface SloshState {
  wobbleX: number;
  wobbleZ: number;
  vx: number;
  vz: number;
  prevLinX: number;
  prevLinY: number;
  prevLinZ: number;
  initialized: boolean;
  sloshCooldown: number;
  readonly uniformData: [number, number, number, number];
}

const SPRING_OMEGA = 13.5; // rad/s — lively liquid slosh frequency for an 8 cm glass flask
const DAMPING_ZETA = 0.20;
const MAX_TILT = 0.72; // ~36 deg max dynamic wave tilt
const BASE_FILL_OFFSET = 0.014; // resting waterline ~70 mm inside 10..111 mm cavity

/**
 * Lightweight 2D damped-spring fluid slosh simulation for live `potion_vial` items.
 * Updates the shared `MaterialLibrary.potionLiquid` uniform via `onBeforeRender` per vial
 * so every bottle sloshes independently with zero cloned materials or shader recompiles.
 */
export class PotionSlosh {
  private readonly states = new Map<string, SloshState>();
  private readonly hookedMeshes = new WeakSet<THREE.Object3D>();
  private readonly upVec = new THREE.Vector3();

  constructor(private readonly mats: MaterialLibrary) {}

  clear(): void {
    this.states.clear();
  }

  getState(id: string): readonly [number, number, number, number] | undefined {
    return this.states.get(id)?.uniformData;
  }

  update(
    dt: number,
    items: ReadonlyMap<string, LiveGrabbable>,
    heldBy: (id: string) => HandSide | undefined,
    sound: SoundEngine,
    haptics: PropHapticCallbacks
  ): void {
    const safeDt = Math.max(0.004, Math.min(0.05, dt));
    const liveIds = new Set<string>();

    for (const item of items.values()) {
      if (item.propId !== "potion_vial" || item.broken || item.disposed) continue;
      liveIds.add(item.id);

      let st = this.states.get(item.id);
      if (!st) {
        st = {
          wobbleX: 0,
          wobbleZ: 0,
          vx: 0,
          vz: 0,
          prevLinX: 0,
          prevLinY: 0,
          prevLinZ: 0,
          initialized: false,
          sloshCooldown: 0,
          uniformData: [0, 0, BASE_FILL_OFFSET, 0],
        };
        this.states.set(item.id, st);
      }

      this.bindLiquidHook(item, st);

      const lv = item.body.linvel();
      const av = item.body.angvel();
      let accX = 0;
      let accZ = 0;
      if (st.initialized) {
        accX = THREE.MathUtils.clamp((lv.x - st.prevLinX) / safeDt, -14, 14);
        accZ = THREE.MathUtils.clamp((lv.z - st.prevLinZ) / safeDt, -14, 14);
      } else {
        st.initialized = true;
      }
      st.prevLinX = lv.x;
      st.prevLinY = lv.y;
      st.prevLinZ = lv.z;

      // Angular tilt velocity around world Z tilts fluid in X; around world X tilts fluid in Z.
      const angX = THREE.MathUtils.clamp(av.z * 0.65, -8, 8);
      const angZ = THREE.MathUtils.clamp(-av.x * 0.65, -8, 8);

      // Semi-implicit Euler 2D harmonic oscillator matching physical tan(theta) = a / g
      const k = SPRING_OMEGA * SPRING_OMEGA;
      const c = 2 * DAMPING_ZETA * SPRING_OMEGA;
      const targetX = -accX / 9.81 + angX * 0.055;
      const targetZ = -accZ / 9.81 + angZ * 0.055;
      const forceX = k * (targetX - st.wobbleX) - c * st.vx;
      const forceZ = k * (targetZ - st.wobbleZ) - c * st.vz;
      st.vx += forceX * safeDt;
      st.vz += forceZ * safeDt;
      st.wobbleX += st.vx * safeDt;
      st.wobbleZ += st.vz * safeDt;

      const mag = Math.hypot(st.wobbleX, st.wobbleZ);
      if (mag > MAX_TILT) {
        const s = MAX_TILT / mag;
        st.wobbleX *= s;
        st.wobbleZ *= s;
        st.vx *= 0.65;
        st.vz *= 0.65;
      }

      // Slightly adjust fill height when inverted so the narrower neck stays visually full
      this.upVec.set(0, 1, 0).applyQuaternion(item.built.root.quaternion);
      const fillOffset = BASE_FILL_OFFSET - (1 - this.upVec.y) * 0.002;
      const sloshAmp = Math.min(1, (mag * 1.6 + Math.hypot(st.vx, st.vz) * 0.16));

      st.uniformData[0] = st.wobbleX;
      st.uniformData[1] = st.wobbleZ;
      st.uniformData[2] = fillOffset;
      st.uniformData[3] = sloshAmp;

      // Subtle tactile slosh cue & liquid swish sound when vigorously shaking a held flask
      st.sloshCooldown = Math.max(0, st.sloshCooldown - safeDt);
      const side = heldBy(item.id);
      if (side && st.sloshCooldown <= 0 && Math.hypot(accX, accZ) > 5.5 && sloshAmp > 0.35) {
        st.sloshCooldown = 0.26;
        const strength = Math.min(1, (Math.hypot(accX, accZ) - 4.5) / 8);
        sound.playLiquidSlosh(0.35 + strength * 0.55, item.built.root.position);
        actuator(haptics, side)(0.06 + strength * 0.07, 11);
      }
    }

    for (const id of [...this.states.keys()]) {
      if (!liveIds.has(id)) this.states.delete(id);
    }
  }

  private bindLiquidHook(item: LiveGrabbable, st: SloshState): void {
    const liquidSocket = item.built.sockets.liquid as THREE.Object3D | undefined;
    if (!liquidSocket) return;
    liquidSocket.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || this.hookedMeshes.has(obj)) return;
      this.hookedMeshes.add(obj);
      const mats = this.mats;
      obj.onBeforeRender = () => {
        const [wx, wz, fill, amp] = st.uniformData;
        mats.setPotionLiquidState(wx, wz, fill, amp);
      };
      obj.onAfterRender = () => {
        mats.setPotionLiquidState(0, 0, BASE_FILL_OFFSET, 0);
      };
    });
  }
}
