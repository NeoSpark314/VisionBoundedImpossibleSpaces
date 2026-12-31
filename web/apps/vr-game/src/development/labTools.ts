import { Quaternion, Vector3 } from "three";
import { listItemBehaviors } from "../generators/props/items.js";
import type { GameServices } from "../core/phaseController.js";
import type { PanelButtonRowSpec } from "../ui/spatialPanel.js";
import { InputRecording } from "./inputRecording.js";
import { gridToWorld, type FrameInput } from "../core/types.js";
import type { GuardUpdateResult } from "../world/progressionGuard.js";

/**
 * Unified Lab & Recording toolkit:
 * - Provides physics wireframe, studio light, prop spawning, and grip tuning in `Lab` / `Test Course`
 * - Manages server-backed Quest 3 / Desktop `InputRecording` (v2) with 1-button bookmarks,
 *   automatic semantic gameplay events, and FrameMeter telemetry across all modes (`lab`, `course`, `dungeon`).
 */
export class LabTools {
  inspect = false;
  gloves = false;
  lighting = false;
  status = "";
  recordNotice = "";
  private index = 0;
  private readonly items = listItemBehaviors().map((item) => item.model.id);
  private recording?: InputRecording;
  private uploading = false;

  // Lightweight state diff trackers for automatic sparse semantic events while recording
  private prevCoins = 0;
  private prevShards = 0;
  private prevLeftHeld: string | null = null;
  private prevRightHeld: string | null = null;
  private prevOffPath = false;
  private prevBlackout = false;
  private readonly mechMilestones = new Map<string, number>();

  constructor(private services: GameServices) {}

  get isRecording(): boolean {
    return !!this.recording;
  }

  get recordingStatus(): string {
    if (this.recording) {
      const hint = this.services.getRuntime().isEmulator ? "B to flag" : "L-Stick to flag";
      return `REC ${this.recording.seconds.toFixed(1)}s · ${this.recording.bookmarks} bookmark(s) · ${hint}`;
    }
    return this.recordNotice;
  }

  startRecording(): void {
    const s = this.services;
    const director = s.getDirector();
    const tf = director.transform;
    const nodeId = s.guard.getActiveNodeId();
    const node = director.session.getNodes()[nodeId]!;
    const originTile = director.fixture?.origin ?? [0, 0];
    const startOrigin = gridToWorld(node.tile, tf);
    const yaw = tf.rotationYaw ?? 0;
    const runtime = s.getRuntime();
    const invTurn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -yaw);
    const lanternRel = s.lantern.getWorldPosition().sub(startOrigin).applyQuaternion(invTurn);
    const q4 = (n: number) => Math.round(n * 1e4) / 1e4;

    this.recording = new InputRecording(
      {
        mode: director.mode,
        seed: director.worldSeed,
        width: director.fixture?.width ?? tf.width,
        height: director.fixture?.height ?? tf.height,
        tileSize: tf.tileSize,
        origin: [originTile[0], originTile[1]],
        startNodeId: nodeId,
        tile: [node.tile[0] - originTile[0], node.tile[1] - originTile[1]],
        initialLanternPos: [q4(lanternRel.x), q4(lanternRel.y), q4(lanternRel.z)],
        device: runtime.isEmulator ? "emulator" : "xr",
        quality: `${s.quality.label("shadow")} / ${s.quality.label("strength")}`,
      },
      startOrigin,
      yaw
    );
    this.recordNotice = "";
    this.prevCoins = s.worldProps.getTotalCoins();
    this.prevShards = s.worldProps.getActiveCounts().shards;
    this.prevLeftHeld = s.worldProps.getHeldPropId("left");
    this.prevRightHeld = s.worldProps.getHeldPropId("right");
    this.prevOffPath = false;
    this.prevBlackout = false;
    this.mechMilestones.clear();
    for (const [k, v] of director.mechanismProgress) {
      this.mechMilestones.set(k, v >= 0.99 ? 2 : v >= 0.5 ? 1 : 0);
    }
    s.sound.playHandleSnap();
  }

  discardRecording(): void {
    this.recording = undefined;
    this.recordNotice = "Recording discarded";
  }

  saveRecording(onDone?: () => void): void {
    const rec = this.recording;
    if (!rec || this.uploading) return;
    this.uploading = true;
    this.recordNotice = "Saving recording…";
    this.recording = undefined;
    void rec.upload().then((res) => {
      this.uploading = false;
      this.recordNotice = res.file
        ? `Saved ${res.file}`
        : res.fallbackDownloaded
          ? "Downloaded .rec.json (offline)"
          : "Save failed";
      onDone?.();
    });
  }

  bookmark(): boolean {
    if (!this.recording) return false;
    const s = this.services;
    const nodeId = s.guard.getActiveNodeId();
    const count = this.recording.bookmark(nodeId);
    s.sound.playCoinPling(Math.min(7, 4 + count));
    const rt = s.getRuntime();
    rt.pulseLeftHaptic(0.45, 34);
    rt.pulseRightHaptic(0.45, 34);
    return true;
  }

  noteLanternHook(hanging: boolean): void {
    if (!this.recording) return;
    this.recording.recordEvent(
      "lantern_hook",
      this.services.guard.getActiveNodeId(),
      hanging ? "hung" : "unhooked"
    );
  }

  sampleInput(dt: number, input: FrameInput): void {
    this.recording?.sample(dt, input);
    const report = (hand: typeof input.leftHand) =>
      !hand?.pos ? "lost" : (hand.source ?? "tracked") + (hand.gripDown ? " grip" : " open");
    this.status = "L " + report(input.leftHand) + "   R " + report(input.rightHand);
  }

  sampleTelemetry(guardRes: GuardUpdateResult): void {
    const rec = this.recording;
    if (!rec) return;
    const s = this.services;
    const nodeId = guardRes.activeNodeId;
    const director = s.getDirector();

    if (guardRes.activeNodeChanged) {
      rec.recordEvent("visit_changed", nodeId);
    }
    if (guardRes.lanternOffPath && !this.prevOffPath) {
      rec.recordEvent("off_path", nodeId);
    }
    this.prevOffPath = guardRes.lanternOffPath;

    if (guardRes.headOutOfBounds && !this.prevBlackout) {
      rec.recordEvent("blackout", nodeId);
    }
    this.prevBlackout = guardRes.headOutOfBounds;

    const coins = s.worldProps.getTotalCoins();
    if (coins > this.prevCoins) {
      rec.recordEvent("coin_collect", nodeId, `+${coins - this.prevCoins} (total ${coins})`);
      this.prevCoins = coins;
    }

    const shards = s.worldProps.getActiveCounts().shards;
    if (shards > this.prevShards) {
      rec.recordEvent("shatter", nodeId, `${shards - this.prevShards} shards`);
    }
    this.prevShards = shards;

    const leftHeld = s.worldProps.getHeldPropId("left");
    if (leftHeld !== this.prevLeftHeld) {
      if (leftHeld) rec.recordEvent("grab", nodeId, `L:${leftHeld}`);
      else if (this.prevLeftHeld) rec.recordEvent("release", nodeId, `L:${this.prevLeftHeld}`);
      this.prevLeftHeld = leftHeld;
    }

    const rightHeld = s.worldProps.getHeldPropId("right");
    if (rightHeld !== this.prevRightHeld) {
      if (rightHeld) rec.recordEvent("grab", nodeId, `R:${rightHeld}`);
      else if (this.prevRightHeld) rec.recordEvent("release", nodeId, `R:${this.prevRightHeld}`);
      this.prevRightHeld = rightHeld;
    }

    for (const [key, val] of director.mechanismProgress) {
      const stage = val >= 0.99 ? 2 : val >= 0.5 ? 1 : 0;
      const prev = this.mechMilestones.get(key) ?? 0;
      if (stage > prev) {
        this.mechMilestones.set(key, stage);
        rec.recordEvent("mechanism", nodeId, `${key}=${stage === 2 ? "100%" : "50%"}`);
      }
    }

    rec.samplePerf(s.meter, nodeId);
  }

  clear(): void {
    this.recording = undefined;
    this.uploading = false;
    this.recordNotice = "";
    this.inspect = this.lighting = this.gloves = false;
    this.services.worldProps.setDesktopGloves(false);
    this.services.worldProps.inspect(false);
  }

  recordRow(refresh: () => void, resume: () => void): PanelButtonRowSpec {
    if (this.recording) {
      return {
        height: 1,
        items: [
          {
            id: "saveClip",
            label: `Save ${this.recording.seconds.toFixed(1)}s`,
            primary: true,
            onClick: () => {
              this.saveRecording(refresh);
              refresh();
            },
          },
          {
            id: "bookmarkClip",
            label: `Flag (${this.recording.bookmarks})`,
            onClick: () => {
              this.bookmark();
              refresh();
            },
          },
          {
            id: "discardClip",
            label: "Discard",
            onClick: () => {
              this.discardRecording();
              refresh();
            },
          },
        ],
      };
    }
    return {
      height: 1,
      items: [
        {
          id: "recordClip",
          label: "Record 90 s",
          onClick: () => {
            this.startRecording();
            resume();
          },
        },
      ],
    };
  }

  rows(refresh: () => void, resume: () => void, resetProps: () => void): PanelButtonRowSpec[] {
    const s = this.services;
    const director = s.getDirector();
    const props = s.worldProps;
    const item = this.items[this.index]!;
    return [
      {
        height: 1,
        items: [
          {
            id: "inspect",
            label: this.inspect ? "Hide physics" : "Show physics",
            onClick: () => {
              this.inspect = !this.inspect;
              props.inspect(this.inspect);
              resume();
            },
          },
          {
            id: "illumination",
            label: this.lighting ? "Lantern only" : "Studio light",
            onClick: () => {
              this.lighting = !this.lighting;
              resume();
            },
          },
        ],
      },
      {
        height: 1,
        items: [
          {
            id: "item",
            label: item[0]!.toUpperCase() + item.slice(1).replaceAll("_", " ") + " ›",
            onClick: () => {
              this.index = (this.index + 1) % this.items.length;
              refresh();
            },
          },
          {
            id: "spawn",
            label: "Spawn",
            onClick: () => {
              if (props.spawnLabItem(item, director, s.guard.getActiveNodeId())) resume();
              else {
                this.status = "Clear space on this tile first";
                refresh();
              }
            },
          },
        ],
      },
      {
        height: 1,
        items: [
          { id: "resetProps", label: "Reset props", onClick: resetProps },
          {
            id: "resetWalls",
            label: "Reset controls",
            onClick: () => {
              director.mechanismProgress.clear();
              props.resetMechanisms();
              resume();
            },
          },
        ],
      },
      {
        height: 1,
        items: [
          {
            id: "drive",
            label: "Grip " + props.gripStrength + "x",
            onClick: () => {
              const values = [0.65, 1, 1.35];
              props.tuneGrip(values[(values.indexOf(props.gripStrength) + 1) % values.length]!);
              refresh();
            },
          },
          ...(this.services.getRuntime().isEmulator
            ? [
                {
                  id: "gloves",
                  label: this.gloves ? "Hide gloves" : "Show gloves",
                  onClick: () => {
                    this.gloves = !this.gloves;
                    props.setDesktopGloves(this.gloves);
                    resume();
                  },
                },
              ]
            : []),
          { id: "resumeLab", label: "Resume", primary: true, onClick: resume },
        ],
      },
      this.recordRow(refresh, resume),
    ];
  }
}
