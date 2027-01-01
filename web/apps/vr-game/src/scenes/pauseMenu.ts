import { THEME, MultiTapTrigger } from "../ui/theme.js";
import type { RenderQuality, QualityControl } from "../graphics/renderQuality.js";
import * as THREE from "three";
import { versionStamp } from "../core/version.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "../ui/spatialPanel.js";
import { EXPEDITION_FLOORS, type DungeonDirector } from "../world/dungeonDirector.js";

export interface PauseMenuCallbacks {
  readonly quality: RenderQuality;
  /** The chosen textures are not the ones in use yet. */
  readonly texturesWait: boolean;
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
  readonly distance = 0.92;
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

    this.panel.mesh.position.copy(headPose.pos).addScaledVector(fwd, this.distance);
    this.panel.mesh.position.y = Math.max(1.16, headPose.pos.y - 0.04);
    this.panel.mesh.lookAt(headPose.pos.x, this.panel.mesh.position.y, headPose.pos.z);
  }

  refresh(director: DungeonDirector, cb: PauseMenuCallbacks): void {
    const visited = director.getVisitedCount();
    const control = (key: QualityControl) => ({
      id: key, label: cb.quality.label(key), onClick: () => cb.onQuality(key),
    });
    const rows: PanelButtonRowSpec[] = [
      { height: 1, items: [control("shadow"), control("strength")] },
      { height: 1, items: [control("textures")] },
      {
        height: 1.35,
        items: [{ id: "recover", label: "Retrieve lantern", onClick: cb.onRecover }, { id: "resume", label: "Resume", primary: true, onClick: cb.onResume }],
      },
      {
        height: 1.0,
        items: [...(director.fixture ? [{ id: "reset_lab", label: director.mode === "lab" ? "Reset room" : "Reset course", onClick: cb.onResetLab }] : []),
          { id: "return_lobby", label: "Return to lobby", onClick: cb.onReturnLobby }],
      },
    ];

    if (director.fixture) rows.splice(3, 0, {
      height: 1, items: [
        { id: "haptics", label: "Haptics " + Math.round(cb.feel.haptics * 100) + "%", onClick: () => cb.onTune("haptics") },
        { id: "speed", label: "Pull " + cb.feel.speed + "×", onClick: () => cb.onTune("speed") },
      ],
    });
    if (cb.recordRow && !this.tools) {
      rows.splice(2, 0, cb.recordRow);
    }
    if (cb.lab) {
      if (this.tools) rows.splice(0,rows.length,...cb.lab.rows);
      rows.splice(this.tools ? rows.length : Math.min(rows.length, 5), 0, {
        height: 1, items: [{ id: "tools", label: this.tools ? "Back" : "Lab tools", onClick: () => {
          this.tools = !this.tools;
          this.refresh(director,cb);
        }}],
      });
    }
    const buttons = layoutButtonRows(rows, {
      top: 0.22,
      bottom: 0.9,
      marginX: 0.055,
      gapY: 0.016,
    });

    const title = director.mode === "lab"
      ? `${cb.pullStats.caught} / ${cb.pullStats.launched} pulls caught`
      : director.fixture
        ? `${visited} / ${director.session.getNodes().length} tiles explored`
        : `Floor ${director.depth} / ${EXPEDITION_FLOORS} · ${visited} ${visited === 1 ? "tile" : "tiles"}`;
    const status = this.tools && cb.lab ? cb.lab.status : cb.recordStatus;
    this.panel.setContent({
      title,
      lines: [...(status ? [status] : []), ...(cb.texturesWait ? ["New textures from your next ride down from the lobby"] : [])],
      buttons,
      versionStamp,
      onVersionStampTap: () => {
        if (this.versionTapTrigger.recordTap()) {
          cb.onVersionStampTripleTap();
        }
      },
    });
  }
}
