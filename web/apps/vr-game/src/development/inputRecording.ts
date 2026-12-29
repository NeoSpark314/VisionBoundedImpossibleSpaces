import { Quaternion, Raycaster, Vector3 } from "three";
import type { DungeonMode, FrameInput, HandState } from "../core/types.js";

type Point = [number, number, number];
type Quat = [number, number, number, number];
type RecordedHand = Omit<HandState, "pos" | "indexTip" | "quat" | "aimDir" | "pullDir" | "linearVel"> & {
  indexTip?: Point;
  pos: Point | null;
  quat: Quat | null;
  aimDir: Point | null;
  pullDir?: Point;
  linearVel: Point;
};

export interface Sample {
  dt: number;
  head: Point;
  headQuat?: Quat;
  lamp: Point;
  left?: RecordedHand;
  right?: RecordedHand;
  direct: [boolean, boolean];
  ray: [Point, Point];
  ui: [boolean, boolean, boolean];
  stick: [number, number];
}

export type RecordingEventKind =
  | "bookmark"
  | "visit_changed"
  | "lantern_hook"
  | "grab"
  | "release"
  | "shatter"
  | "coin_collect"
  | "mechanism"
  | "off_path"
  | "blackout"
  | "perf_spike";

export interface RecordingEvent {
  t: number;
  kind: RecordingEventKind;
  nodeId: number;
  detail?: string;
}

export interface PerfSample {
  t: number;
  ms: number;
  p95?: number;
  gpuMs?: number;
  draws: number;
  tris: number;
  nodeId: number;
  spike?: boolean;
}

export interface InputClipFixture {
  mode: DungeonMode;
  seed: number;
  width: number;
  height: number;
  tileSize: number;
  origin: readonly [number, number];
  startNodeId: number;
  tile: readonly [number, number];
  /** Initial lantern world position relative to recording origin/yaw so t=0 matches live play. */
  initialLanternPos?: Point;
  device?: "xr" | "emulator";
  quality?: string;
}

export interface InputClip {
  version: 2;
  createdAt: string;
  fixture: InputClipFixture;
  frames: Sample[];
  events: RecordingEvent[];
  perf: PerfSample[];
}

export interface PerfMeterSnapshot {
  readonly lastFrameMs: number;
  readonly lastDraws: number;
  readonly lastTris: number;
  readonly avgMs: number;
  readonly p95Ms: number;
  readonly lastGpuMs?: number;
  readonly windowSeq: number;
}

export interface KeyframeTarget {
  readonly t: number;
  readonly label: string;
  readonly reason: string;
}

export interface UploadRecordingResult {
  readonly ok: boolean;
  readonly file?: string;
  readonly summaryFile?: string;
  readonly fallbackDownloaded?: boolean;
  readonly error?: string;
}

const MAX_SECONDS = 90;
const MAX_FRAMES = 8100;
const SPIKE_THRESHOLD_MS = 20;

/** Quantize floats to 1e-4 (0.1 mm precision) to keep JSON clips compact. */
function q(v: number): number {
  return Math.round(v * 1e4) / 1e4;
}

function q3(v: readonly number[]): Point {
  return [q(v[0]!), q(v[1]!), q(v[2]!)];
}

function q4(v: readonly number[]): Quat {
  return [q(v[0]!), q(v[1]!), q(v[2]!), q(v[3]!)];
}

/**
 * Capture gameplay inputs, sparse semantic events, user bookmarks, and frame-time
 * telemetry relative to a fixture without room anchors or camera imagery.
 * Never feed recorded head motion to an immersive XR session.
 */
export class InputRecording {
  readonly clip: InputClip;
  seconds = 0;
  private lastWindowSeq = -1;
  private lastSpikeTime = -1;
  private bookmarkCount = 0;

  get full(): boolean {
    return this.seconds >= MAX_SECONDS || this.clip.frames.length >= MAX_FRAMES;
  }

  get bookmarks(): number {
    return this.bookmarkCount;
  }

  constructor(
    fixture: InputClipFixture,
    private origin: Vector3,
    private yaw: number
  ) {
    this.clip = {
      version: 2,
      createdAt: new Date().toISOString(),
      fixture,
      frames: [],
      events: [],
      perf: [],
    };
  }

  sample(dt: number, input: FrameInput): void {
    if (this.full) return;
    this.seconds += dt;
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -this.yaw);
    const point = (v: Vector3): Point => q3(v.clone().sub(this.origin).applyQuaternion(turn).toArray());
    const vector = (v: Vector3): Point => q3(v.clone().applyQuaternion(turn).toArray());
    const quat = (r: Quaternion): Quat => q4(r.clone().premultiply(turn).toArray());
    const hand = (h?: HandState): RecordedHand | undefined =>
      h && {
        ...h,
        indexTip: h.indexTip && point(h.indexTip),
        pos: h.pos && point(h.pos),
        quat: h.quat && quat(h.quat),
        aimDir: h.aimDir && vector(h.aimDir),
        pullDir: h.pullDir && vector(h.pullDir),
        linearVel: vector(h.linearVel),
        curls: h.curls && (h.curls.map(q) as unknown as readonly [number, number, number, number, number]),
      };
    const ray = input.uiRaycaster.ray;
    this.clip.frames.push({
      dt: q(dt),
      head: point(input.headPos),
      headQuat: input.headQuat ? quat(input.headQuat) : undefined,
      lamp: point(input.lanternTargetPos),
      left: hand(input.leftHand),
      right: hand(input.rightHand),
      direct: [!!input.leftHandPos, !!input.rightHandPos],
      ray: [point(ray.origin), vector(ray.direction)],
      ui: [input.uiTriggerDown, input.uiTriggerPressed, input.uiTriggerReleased],
      stick: [q(input.stickX), q(input.stickY)],
    });
  }

  recordEvent(kind: RecordingEventKind, nodeId: number, detail?: string): void {
    if (this.full) return;
    this.clip.events.push({
      t: Math.round(this.seconds * 1000) / 1000,
      kind,
      nodeId,
      ...(detail ? { detail } : {}),
    });
  }

  bookmark(nodeId: number, detail?: string): number {
    this.bookmarkCount++;
    this.recordEvent("bookmark", nodeId, detail ?? `#${this.bookmarkCount}`);
    return this.bookmarkCount;
  }

  samplePerf(meter: PerfMeterSnapshot, nodeId: number): void {
    if (this.full) return;
    const t = Math.round(this.seconds * 1000) / 1000;
    // Record rolling 750ms window buckets
    if (meter.windowSeq !== this.lastWindowSeq && meter.avgMs > 0) {
      this.lastWindowSeq = meter.windowSeq;
      this.clip.perf.push({
        t,
        ms: Math.round(meter.avgMs * 100) / 100,
        p95: Math.round(meter.p95Ms * 100) / 100,
        ...(meter.lastGpuMs !== undefined ? { gpuMs: Math.round(meter.lastGpuMs * 100) / 100 } : {}),
        draws: meter.lastDraws,
        tris: meter.lastTris,
        nodeId,
      });
    }
    // Capture isolated frame spikes (>20ms, throttled to 4/sec)
    if (meter.lastFrameMs >= SPIKE_THRESHOLD_MS && this.seconds - this.lastSpikeTime >= 0.25) {
      this.lastSpikeTime = this.seconds;
      this.clip.perf.push({
        t,
        ms: Math.round(meter.lastFrameMs * 100) / 100,
        draws: meter.lastDraws,
        tris: meter.lastTris,
        nodeId,
        spike: true,
      });
      this.recordEvent("perf_spike", nodeId, `${meter.lastFrameMs.toFixed(1)}ms`);
    }
  }

  /**
   * Upload recording + compact summary.md to the local Vite dev server (`POST /__dev/recordings`).
   * Falls back to browser download when running on a static host without dev middleware.
   */
  async upload(name?: string): Promise<UploadRecordingResult> {
    const summary = formatRecordingSummary(this.clip);
    try {
      const res = await fetch("/__dev/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, clip: this.clip, summary }),
      });
      if (res.ok) {
        const data = (await res.json()) as { file?: string; summaryFile?: string };
        return { ok: true, file: data.file, summaryFile: data.summaryFile };
      }
    } catch {
      // Dev endpoint unavailable (e.g. static preview build); fall through to local download
    }
    this.download(name);
    return { ok: true, fallbackDownloaded: true };
  }

  download(name?: string): void {
    const base = name ?? `${this.clip.fixture.mode}-${Date.now()}`;
    const link = document.createElement("a");
    link.download = `${base}.rec.json`;
    link.href = URL.createObjectURL(new Blob([JSON.stringify(this.clip)], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
}

/**
 * Generate a concise, token-efficient (~400-600 token) Markdown summary of a recording
 * so an agent can diagnose perf spikes, anomalies, and user bookmarks before rendering images.
 */
export function formatRecordingSummary(clip: InputClip): string {
  const f = clip.fixture;
  const duration = clip.frames.reduce((acc, s) => acc + s.dt, 0);
  const visitedNodes = new Set<number>([f.startNodeId]);
  for (const e of clip.events) visitedNodes.add(e.nodeId);

  const lines: string[] = [
    `# Recording Summary — ${f.mode.toUpperCase()}`,
    `- **Recorded**: ${clip.createdAt} (${f.device ?? "unknown"}${f.quality ? `, ${f.quality}` : ""})`,
    `- **Fixture**: mode=\`${f.mode}\`, seed=${f.seed}, grid=${f.width}×${f.height} @ ${Math.round(f.tileSize * 100)} cm, startNode=#${f.startNodeId}`,
    `- **Duration**: ${duration.toFixed(2)}s (${clip.frames.length} frames, ${visitedNodes.size} node(s) visited)`,
  ];

  // Performance summary
  const buckets = clip.perf.filter((p) => !p.spike);
  const spikes = clip.perf.filter((p) => p.spike).sort((a, b) => b.ms - a.ms);
  if (buckets.length > 0 || spikes.length > 0) {
    const avgMs =
      buckets.length > 0 ? buckets.reduce((a, b) => a + b.ms, 0) / buckets.length : 0;
    const maxP95 =
      buckets.length > 0 ? Math.max(...buckets.map((b) => b.p95 ?? b.ms)) : 0;
    const avgDraws =
      buckets.length > 0 ? Math.round(buckets.reduce((a, b) => a + b.draws, 0) / buckets.length) : 0;
    const avgTris =
      buckets.length > 0 ? (buckets.reduce((a, b) => a + b.tris, 0) / buckets.length / 1000).toFixed(1) : "0";
    const maxSpike = spikes[0]?.ms ?? maxP95;
    lines.push(
      "",
      "## Performance",
      `- **Avg**: ${avgMs > 0 ? `${(1000 / avgMs).toFixed(0)} fps (${avgMs.toFixed(1)} ms)` : "n/a"} · **Worst p95**: ${maxP95.toFixed(1)} ms · **Max spike**: ${maxSpike.toFixed(1)} ms · **Draws/Tris**: ${avgDraws} / ${avgTris}k`
    );
    if (spikes.length > 0) {
      lines.push("- **Top spikes**:");
      for (const s of spikes.slice(0, 5)) {
        lines.push(`  - \`t=${s.t.toFixed(2)}s\` node=#${s.nodeId}: **${s.ms.toFixed(1)} ms** (${s.draws} draws, ${(s.tris / 1000).toFixed(1)}k tris)`);
      }
    }
  }

  // User bookmarks (highest priority for visual inspection)
  const bookmarks = clip.events.filter((e) => e.kind === "bookmark");
  lines.push("", `## Bookmarks (${bookmarks.length})`);
  if (bookmarks.length === 0) {
    lines.push("- None flagged (press Left-Stick on Quest or `B` on Desktop while recording).");
  } else {
    for (const b of bookmarks) {
      const lo = Math.max(0, b.t - 0.2).toFixed(2);
      const hi = Math.min(duration, b.t + 0.2).toFixed(2);
      lines.push(`- \`t=${b.t.toFixed(2)}s\` (node=#${b.nodeId}) ${b.detail ?? ""} — window \`${lo}s..${hi}s\``);
    }
  }

  // Compact semantic timeline + anomaly counters
  const counts: Partial<Record<RecordingEventKind, number>> = {};
  for (const e of clip.events) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  const countStr = Object.entries(counts)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");
  lines.push("", "## Events", `- **Counts**: ${countStr || "none"}`);

  // Keep event log compact (cap at 24 high-signal lines)
  const notable = clip.events.filter(
    (e) => e.kind !== "coin_collect" && e.kind !== "perf_spike"
  );
  const shown = notable.slice(0, 24);
  for (const e of shown) {
    lines.push(`- \`${e.t.toFixed(2)}s\` **${e.kind}** node=#${e.nodeId}${e.detail ? ` (${e.detail})` : ""}`);
  }
  if (notable.length > shown.length) {
    lines.push(`- … ${notable.length - shown.length} additional event(s) omitted`);
  }

  // Recommended contact-sheet keyframes
  const keys = selectKeyframeTimestamps(clip);
  if (keys.length > 0) {
    lines.push("", "## Suggested Contact-Sheet Keyframes");
    lines.push(keys.map((k) => `\`${k.t.toFixed(2)}s\` (${k.label})`).join(" · "));
  }

  return lines.join("\n") + "\n";
}

/**
 * Pick up to `maxFrames` highest-value timestamps for a single contact-sheet PNG:
 * 1. Every user bookmark gets a 3-frame burst `[t-0.2s, t, t+0.2s]`
 * 2. Top perf spikes (>16ms)
 * 3. High-signal events (`blackout`, `off_path`, `shatter`, `mechanism`, `visit_changed`)
 * 4. Evenly spaced anchors if the clip has sparse events
 */
export function selectKeyframeTimestamps(clip: InputClip, maxFrames = 12): KeyframeTarget[] {
  const duration = clip.frames.reduce((acc, s) => acc + s.dt, 0);
  if (clip.frames.length === 0 || maxFrames <= 0) return [];

  const chosen: KeyframeTarget[] = [];
  const nearExisting = (t: number, minGap: number) =>
    chosen.some((c) => Math.abs(c.t - t) < minGap);
  const add = (t: number, label: string, reason: string, minGap = 0.14) => {
    if (chosen.length >= maxFrames) return;
    const clamped = Math.max(0, Math.min(duration, Math.round(t * 100) / 100));
    if (nearExisting(clamped, minGap)) return;
    chosen.push({ t: clamped, label, reason });
  };

  // 1. User bookmarks (3-frame burst around each)
  const bookmarks = clip.events.filter((e) => e.kind === "bookmark");
  for (let i = 0; i < bookmarks.length; i++) {
    const b = bookmarks[i]!;
    const tag = `BM${i + 1}`;
    add(b.t - 0.2, `${tag} -0.2s`, `bookmark #${i + 1} pre`, 0.08);
    add(b.t, `${tag} @${b.t.toFixed(1)}s`, `bookmark #${i + 1}`, 0.08);
    add(b.t + 0.2, `${tag} +0.2s`, `bookmark #${i + 1} post`, 0.08);
  }

  // 2. Top perf spikes
  const spikes = clip.perf
    .filter((p) => p.spike || p.ms >= 16)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 2);
  for (const s of spikes) {
    add(s.t, `SPIKE ${s.ms.toFixed(0)}ms`, `perf spike node #${s.nodeId}`, 0.15);
  }

  // 3. Anomalies & key interactions
  const priorityOrder: RecordingEventKind[] = [
    "blackout",
    "off_path",
    "shatter",
    "mechanism",
    "visit_changed",
    "grab",
  ];
  for (const kind of priorityOrder) {
    for (const e of clip.events) {
      if (e.kind !== kind) continue;
      add(e.t, `${kind}${e.detail ? `:${e.detail.slice(0, 10)}` : ""}`, `event ${kind} node #${e.nodeId}`, 0.6);
      if (chosen.length >= maxFrames) break;
    }
  }

  // 4. Fill remaining slots with evenly spaced samples across the clip (at least start/mid/end)
  const minOverview = Math.min(maxFrames, Math.max(4, Math.min(8, Math.ceil(duration / 3))));
  if (chosen.length < minOverview) {
    const slots = minOverview - chosen.length;
    for (let i = 0; i < slots; i++) {
      const frac = slots === 1 ? 0.5 : i / (slots - 1);
      add(frac * duration, `T=${(frac * duration).toFixed(1)}s`, "timeline overview", 0.4);
    }
  }

  chosen.sort((a, b) => a.t - b.t);
  return chosen;
}

/** For offline regression tests & visual replay. Rebase a recorded reach to any fixture pose. */
export function* replayInputs(
  clip: Pick<InputClip, "frames"> & { version: number },
  origin = new Vector3(),
  yaw = 0
) {
  if (clip.version !== 1 && clip.version !== 2) throw new Error("Unsupported input clip");
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
  const vector = (v: Point) => new Vector3(...v).applyQuaternion(turn);
  const point = (v: Point) => vector(v).add(origin);
  const hand = (h?: RecordedHand): HandState | undefined =>
    h && {
      ...h,
      indexTip: h.indexTip && point(h.indexTip),
      pos: h.pos && point(h.pos),
      quat: h.quat && new Quaternion(...h.quat).premultiply(turn),
      aimDir: h.aimDir && vector(h.aimDir),
      pullDir: h.pullDir && vector(h.pullDir),
      linearVel: vector(h.linearVel),
    };
  for (const f of clip.frames) {
    const leftHand = hand(f.left);
    const rightHand = hand(f.right);
    const input: FrameInput = {
      headPos: point(f.head),
      headQuat: f.headQuat ? new Quaternion(...f.headQuat).premultiply(turn) : undefined,
      lanternTargetPos: point(f.lamp),
      leftHand,
      rightHand,
      leftHandPos: f.direct[0] ? leftHand?.pos ?? null : null,
      rightHandPos: f.direct[1] ? rightHand?.pos ?? null : null,
      uiRaycaster: new Raycaster(point(f.ray[0]), vector(f.ray[1])),
      uiTriggerDown: f.ui[0],
      uiTriggerPressed: f.ui[1],
      uiTriggerReleased: f.ui[2],
      stickX: f.stick[0],
      stickY: f.stick[1],
    };
    yield { dt: f.dt, input };
  }
}
