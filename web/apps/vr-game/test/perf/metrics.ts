import { Matrix4, Quaternion, Vector3 } from "three";

/** A click on the page always gets the calm screen. Only the runner may show the moving camera. */
export function replayDisplay(remote?: string) {
  return remote === "unmasked" ? "unmasked" : "masked";
}

/** Preserve each real eye's offset and projection relative to the viewer. Only for the test camera, never the tracked game rig. */
export function replayTransform(position: Vector3, orientation: Quaternion, viewer: Float32Array) {
  return new Matrix4().compose(position, orientation.clone().normalize(), new Vector3(1, 1, 1))
    .multiply(new Matrix4().fromArray(viewer).invert());
}

export interface FrameSample {
  /** Until the next callback, so it includes everything this frame caused. */
  intervalMs: number;
  readonly cpuMs: number;
  readonly draws: number;
  readonly triangles: number;
}

/** What the runner receives for one stretch of play. Times are on the clock of the device. */
export interface Visit {
  readonly id: string;
  readonly plain?: string;
  readonly from: number;
  readonly measuredFrom: number;
  readonly to: number;
  readonly frames: number;
  readonly cpuP50: number;
  readonly cpuP95: number;
  readonly draws: number;
  readonly triangles: number;
  readonly missedSlots: number;
  readonly worstMs: number;
  /** Every late frame. `cpuMs` is our own part. If that is short, the browser or the headset held the frame up. */
  readonly lateFrames: readonly { readonly frame: number; readonly ms: number; readonly cpuMs: number }[];
  /** Shaders and buffers that were created during play instead of while loading. */
  readonly programs: readonly string[];
  readonly buffers: number;
  readonly errors: readonly string[];
}

function at(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(p * sorted.length) - 1] ?? 0;
}

export function summarizeFrames(samples: readonly FrameSample[], hz: number) {
  const budget = 1000 / hz, cpu = samples.map(s => s.cpuMs);
  return {
    frames: samples.length, cpuP50: at(cpu, 0.5), cpuP95: at(cpu, 0.95),
    draws: at(samples.map(s => s.draws), 0.5), triangles: at(samples.map(s => s.triangles), 0.5),
    missedSlots: samples.reduce((n, s) => n + Math.max(0, Math.round(s.intervalMs / budget) - 1), 0),
    worstMs: Math.max(0, ...samples.map(s => s.intervalMs)),
    lateFrames: samples.flatMap(({ intervalMs, cpuMs }, frame) =>
      Math.round(intervalMs / budget) > 1 ? [{ frame, ms: Number(intervalMs.toFixed(1)), cpuMs: Number(cpuMs.toFixed(1)) }] : []),
  };
}

interface ShaderProgram { readonly name: string; readonly type?: string; readonly cacheKey?: string }

/** The key ends with the material's own `customProgramCacheKey`, which tells the game's shaders apart. */
function describeProgram({ name, type, cacheKey = "" }: ShaderProgram) {
  const own = cacheKey.slice(cacheKey.lastIndexOf(",") + 1);
  return [name || type, /^[\w:.|-]{1,60}$/.test(own) ? own : ""].filter(Boolean).join(" ");
}

/** Notices shaders and buffers that appear after `mark`. */
export class FirstUse {
  private buffers = 0;
  private known = new Set<unknown>();
  private names: string[] = [];

  constructor(private readonly programs: () => readonly ShaderProgram[], gl: WebGL2RenderingContext) {
    const original = gl.bufferData.bind(gl) as (...args: unknown[]) => void;
    gl.bufferData = ((...args: unknown[]) => { this.buffers++; original(...args); }) as typeof gl.bufferData;
  }

  mark() {
    this.buffers = 0;
    this.names = [];
    this.known = new Set(this.programs());
  }

  look() {
    for (const program of this.programs()) {
      if (this.known.has(program)) continue;
      this.known.add(program);
      this.names.push(describeProgram(program));
    }
  }

  report() { return { programs: this.names, buffers: this.buffers }; }
}
