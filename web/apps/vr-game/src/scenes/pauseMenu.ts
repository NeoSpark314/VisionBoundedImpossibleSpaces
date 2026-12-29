import { THEME } from "../ui/theme.js";
import type { RenderQuality, QualityControl } from "../graphics/renderQuality.js";
import * as THREE from "three";
import { GAME_VERSION } from "../core/types.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "../ui/spatialPanel.js";
import { MultiTapTrigger } from "../ui/theme.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

export interface PauseMenuCallbacks {
  readonly quality: RenderQuality;
  readonly stats: string;
  readonly onQuality: (key: QualityControl) => void;
  readonly pullStats: { launched: number; caught: number };
  readonly feel: { haptics: number; speed: number };
  readonly onTune: (key: "haptics" | "speed") => void;
  readonly onRecover: () => void;
  readonly recordRow?: PanelButtonRowSpec;
  readonly recordStatus?: string;
  readonly lab?: { status: string; rows: PanelButtonRowSpec[] };
  readonly onResetLab: () => void;
  readonly onResume: () => void;
  readonly onReturnLobby: () => void;
  readonly onVersionStampTripleTap: () => void;
}

/**
 * Clean, player-first in-dungeon Pause plaque (`SpatialPanel`).
 * Positioned uniformly from `IXrRuntime.getHeadPose()` with zero Desktop/VR branching;
 * all debug tools live strictly in the optional `DebugPanel` Dev Drawer docked beside it.
 */
export class PauseMenu {
  readonly panel: SpatialPanel;
  private readonly versionTapTrigger = new MultiTapTrigger(3, 1500);
  private open = false;
  private tools = false;

  constructor() {
    this.panel = new SpatialPanel(...THEME.panels.pause);
    this.panel.mesh.visible = false;
  }

  isOpen(): boolean {
    return this.open;
  }

  close() {
    this.open = false;
    this.tools = false;
    this.panel.mesh.visible = false;
    this.panel.clearHover();
  }

  setOpen(
    open: boolean,
    headPose: { pos: THREE.Vector3; forwardXZ: THREE.Vector3 },
    director: DungeonDirector,
    cb: PauseMenuCallbacks
  ): void {
    if (!open) return this.close();
    this.open = true;
    this.panel.mesh.visible = true;

    this.refresh(director, cb);

    const fwd = headPose.forwardXZ.clone();
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();

    this.panel.mesh.position.copy(headPose.pos).addScaledVector(fwd, 0.66);
    this.panel.mesh.position.y = Math.max(1.16, headPose.pos.y - 0.04);
    this.panel.mesh.lookAt(headPose.pos.x, this.panel.mesh.position.y, headPose.pos.z);
  }

  refresh(director: DungeonDirector, cb: PauseMenuCallbacks): void {
    const visited = director.getVisitedCount();
    const rooms = director.session.getRooms().length;
    const roomLabel = rooms === 1 ? "1 Chamber" : `${rooms} Chambers`;

    const control = (key: QualityControl) => ({
      id: key, label: cb.quality.label(key), onClick: () => cb.onQuality(key),
    });
    const rows: PanelButtonRowSpec[] = [
      { height: 1, items: [control("shadow"), control("strength")] },
      {
        height: 1.35,
        items: [{ id: "recover", label: "Recover light", onClick: cb.onRecover }, { id: "resume", label: "Resume", primary: true, onClick: cb.onResume }],
      },
      {
        height: 1.0,
        items: [...(director.fixture ? [{ id: "reset_lab", label: director.mode === "course" ? "Reset Course" : "Reset Room", onClick: cb.onResetLab }] : []),
          { id: "return_lobby", label: "Return to Lobby", variant: "subtle", onClick: cb.onReturnLobby }],
      },
    ];

    if (director.fixture) rows.splice(2, 0, {
      height: 1, items: [
        { id: "haptics", label: "Haptics " + Math.round(cb.feel.haptics * 100) + "%", onClick: () => cb.onTune("haptics") },
        { id: "speed", label: "Pull " + cb.feel.speed + "×", onClick: () => cb.onTune("speed") },
      ],
    });
    if (cb.recordRow && !this.tools) {
      rows.splice(1, 0, cb.recordRow);
    }
    if (cb.lab) {
      if (this.tools) rows.splice(0,rows.length,...cb.lab.rows);
      rows.splice(this.tools ? rows.length : Math.min(rows.length, 4), 0, {
        height: 1, items: [{ id: "tools", label: this.tools ? "Back" : "Lab tools", onClick: () => {
          this.tools = !this.tools;
          this.refresh(director,cb);
        }}],
      });
    }
    const buttons = layoutButtonRows(rows, {
      top: 0.38,
      bottom: 0.87,
      marginX: 0.11,
      gapY: 0.016,
    });

    const title =
      director.mode === "lab"
        ? "INTERACTION LAB"
        : director.mode === "course"
          ? "4×4 TEST COURSE"
          : "PAUSED";
    const statusLine =
      this.tools && cb.lab
        ? cb.lab.status
        : cb.recordStatus
          ? cb.recordStatus
          : cb.stats === "Sampling…"
            ? "Resume to measure gameplay"
            : cb.stats;
    this.panel.setContent({
      title,
      centerHeader: true,
      statusBadge: {
        text: director.mode === "lab"
          ? `Prop catches  ${cb.pullStats.caught} / ${cb.pullStats.launched} pulls`
          : director.mode === "course"
            ? `Course Node #${visited} / ${director.session.getNodes().length}`
            : `${visited} Tiles Explored  ·  ${roomLabel}`,
        tone: "neutral",
      },
      lines: [statusLine],
      buttons,
      versionStamp: GAME_VERSION,
      onVersionStampTap: () => {
        if (this.versionTapTrigger.recordTap()) {
          cb.onVersionStampTripleTap();
        }
      },
    });
  }
}
