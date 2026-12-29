import type { Vector3 } from "three";
import type { SoundEngine } from "../audio/soundEngine.js";

type Cues = Pick<SoundEngine, "playContact" | "playGrabPop" | "playBoneClatter" | "playCoinPling">;

/** Local metres, +Z towards the player. Positions are scratch values for this frame. */
export interface Contact {
  point: Vector3;
  progress: number;
  dt: number;
  desktop: boolean;
  gripPressed: boolean;
  gripDown: boolean;
  triggerPressed: boolean;
  triggerDown: boolean;
  normalSpeed: number;
  blocked: boolean;
  sound: Cues;
  pulse(strength: number, ms: number): void;
  afterClick(): void;
  extract(): void;
}

export interface Gesture {
  step(contact: Contact): number | undefined;
  gripPoint?(): Vector3;
}

export interface Motion { grace: number; speed: number }

export interface Mechanism {
  readonly hollow?: boolean;
  readonly fingertip?: boolean;
  readonly cooldown?: number;
  readonly blocks?: (p: Vector3, ownHand: boolean) => boolean;
  /** Undefined misses, a number is instantaneous, a gesture captures the hand. */
  begin?(contact: Contact): Gesture | number | undefined;
  idle?(progress: number, dt: number, blocked: boolean, motion: Motion, sound: Cues): number;
}
