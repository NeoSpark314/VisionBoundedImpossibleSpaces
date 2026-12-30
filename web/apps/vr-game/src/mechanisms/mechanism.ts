import type { Vector3 } from "three";
import type { SoundEngine } from "../audio/soundEngine.js";

type Cues = Pick<SoundEngine, "playContact" | "startScrape" | "playGrabPop" | "playBoneClatter" | "playCoinPling">;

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
  extract(item: string, distance: number): void;
}

export interface Gesture {
  step(contact: Contact): number | undefined;
  /** Release continuous effects on interruption, tracking loss or unmount. */
  end?(): void;
  gripPoint?(): Vector3;
}

export interface Motion { grace: number; speed: number }

export interface Mechanism {
  readonly requiresGrip?: boolean;
  readonly hollow?: boolean;
  readonly fingertip?: boolean;
  /** Allow grabbing from either side of a traversable doorway (`+Z` or `-Z`). */
  readonly twoSided?: boolean;
  /** Maximum local XY radius while dragging tall vertical controls (default 0.34 m). */
  readonly maxHoldRadius?: number;
  readonly cooldown?: number;
  /** Undefined misses, a number is instantaneous, a gesture captures the hand. */
  begin?(contact: Contact): Gesture | number | undefined;
  idle?(progress: number, dt: number, blocked: boolean, motion: Motion, sound: Cues): number;
}
