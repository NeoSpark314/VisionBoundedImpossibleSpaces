import type { Vector3 } from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { EulerPuzzle, TraceVisualState } from "./eulerGraph.js";

type Cues = Pick<
  SoundEngine,
  | "playContact"
  | "startElectricArc"
  | "playTraceStart"
  | "playTraceNodeSnap"
  | "playTraceBreak"
  | "playTraceSolve"
  | "playGrabPop"
  | "playBoneClatter"
  | "playCoinPling"
>;

/** Local metres, +Z towards the player. Positions are scratch values for this frame. */
export interface Contact {
  point: Vector3;
  /** The other hand, when both hold a `twoHanded` part. */
  helper?: Vector3;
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
  /** Optional Eulerian trace puzzle bound to this wall mechanism. */
  tracePuzzle?: EulerPuzzle;
  /** True when completing the trace opens a recessed stone reward drawer. */
  hasRewardShelf?: boolean;
  /** Live per-edge visual overlay updater during active free-order Eulerian tracing. */
  setTraceVisual?: (state: TraceVisualState | null) => void;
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

/** `load` is the weight in kilograms that lies in the part, for parts with a `pan`. */
export interface Motion { grace: number; speed: number; load?: number }

export interface Mechanism {
  readonly requiresGrip?: boolean;
  readonly hollow?: boolean;
  readonly fingertip?: boolean;
  /** Allow grabbing from either side of a traversable doorway (`+Z` or `-Z`). */
  readonly twoSided?: boolean;
  /** A second hand may take hold of the same part and add its strength. */
  readonly twoHanded?: boolean;
  /** How far a holding hand may stray, measured in the wall plane or around a free-standing part (default 0.34 m). */
  readonly maxHoldRadius?: number;
  readonly cooldown?: number;
  /** How far a hand may pass through the wall face while working this part (default 45 mm). */
  readonly through?: number;
  /** Where a hand near `point` holds the part, for parts that offer more than one place. */
  gripAt?(progress: number, point: Vector3): Vector3;
  /** Undefined misses, a number is instantaneous, a gesture captures the hand. */
  begin?(contact: Contact): Gesture | number | undefined;
  idle?(progress: number, dt: number, blocked: boolean, motion: Motion, sound: Cues): number;
  /** Cues of a part that another part with the same key moves. */
  follow?(before: number, now: number, sound: Cues): void;
}
