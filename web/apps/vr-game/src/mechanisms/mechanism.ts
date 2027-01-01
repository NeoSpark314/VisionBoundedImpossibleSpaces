import type { TravelKind } from "../audio/effects/scrape.js";
import type { Vector3 } from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { EulerPuzzle, TraceVisualState } from "./eulerGraph.js";

type Cues = Pick<
  SoundEngine,
  | "playContact"
  | "playChainClank"
  | "playImpact"
  | "startElectricArc"
  | "playTraceStart"
  | "playTraceNodeSnap"
  | "playTraceBreak"
  | "playTraceSolve"
  | "playGrabPop"
  | "playStoneBreak"
  | "playCoinPling"
>;

/** Local metres, +Z towards the player. Positions are scratch values for this frame. */
export interface Contact {
  point: Vector3;
  /** The other hand, when both hold a `twoHanded` part. */
  helper?: Vector3;
  /** Where the handle of the part is right now, for parts that have one. Only set while a hand closes. */
  grip?: Vector3;
  progress: number;
  dt: number;
  desktop: boolean;
  gripPressed: boolean;
  gripDown: boolean;
  triggerPressed: boolean;
  triggerDown: boolean;
  normalSpeed: number;
  /** How far the hand turned around the z axis since the last frame, in radians. */
  twist: number;
  blocked: boolean;
  sound: Cues;
  /** Kilograms that lie in the part, for parts with a `pan`. */
  load: number;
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
  /** Where the hand holds the part. With `helper`, where the other hand does that is at this point and only helps. */
  gripPoint?(helper?: Vector3): Vector3;
  /** Speed the part keeps when the hand lets go, in progress per second. */
  readonly speed?: number;
}

/** A hand that pulls at a part which something else still holds. It hangs on, and the part rattles with every tug. */
export class Stuck implements Gesture {
  private readonly last: Vector3;
  /** How far the part gives, in the unit of progress. */
  give = 0;

  constructor(start: Contact, private readonly play: number) {
    this.last = start.point.clone();
    this.rattle(start, 0.35);
  }

  private rattle({ sound, pulse }: Contact, strength: number) {
    sound.playContact("iron", strength);
    sound.playContact("wood", strength * 0.9, 0, 0.05);
    pulse(strength, 26);
  }

  step(c: Contact) {
    if (!c.gripDown) return;
    const pull = this.last.distanceTo(c.point);
    if (pull > 0.025) {
      this.last.copy(c.point);
      this.give = this.give ? 0 : this.play;
      this.rattle(c, Math.min(0.6, 0.3 + pull / c.dt * 0.15));
    }
    return c.progress;
  }
}

/**
 * `load` is the weight in kilograms that lies in the part, for parts with a `pan`. `locked` tells that the part named
 * in `lockedBy` has moved.
 */
export interface Motion { grace: number; speed: number; load?: number; locked?: boolean }

export interface Mechanism {
  readonly travel?: TravelKind;
  /** A puzzle can reserve its initial progress for tracing before a drawer moves. */
  readonly travelStart?: number;
  readonly requiresGrip?: boolean;
  readonly hollow?: boolean;
  readonly fingertip?: boolean;
  /** Allow grabbing from either side of a traversable doorway (`+Z` or `-Z`). */
  readonly twoSided?: boolean;
  /** A second hand may take hold of the same part and add its strength. */
  readonly twoHanded?: boolean;
  /** How far a holding hand may stray, measured in the wall plane or around a free-standing part (default 0.34 m). */
  readonly maxHoldRadius?: number;
  /** How far the part rattles while something locks it, in the unit of progress. */
  readonly play?: number;
  /** How far the part jerks by itself, in the unit of progress, when nobody has found it for a while. */
  readonly stir?: number;
  /** How heavy the catch is that holds the finished part, from 0 to 1. Every catch gets its sound and pulse from this. */
  readonly latch?: number;
  readonly cooldown?: number;
  /** How far a hand may pass through the wall face while working this part (default 45 mm). */
  readonly through?: number;
  /** Where a hand near `point` holds the part, for parts that offer more than one place. */
  gripAt?(progress: number, point: Vector3): Vector3;
  /** Undefined misses, a number is instantaneous, a gesture captures the hand. */
  begin?(contact: Contact): Gesture | number | undefined;
  idle?(progress: number, dt: number, blocked: boolean, motion: Motion, sound: Cues): number;
}
