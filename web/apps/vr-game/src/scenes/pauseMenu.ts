import * as THREE from "three";
import { GAME_VERSION } from "../core/types.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "../ui/spatialPanel.js";
import { MultiTapTrigger } from "../ui/theme.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

export interface PauseMenuCallbacks {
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

  constructor() {
    this.panel = new SpatialPanel(0.64, 0.44, true, 640, 440);
    this.panel.mesh.visible = false;
  }

  isOpen(): boolean {
    return this.open;
  }

  setOpen(
    open: boolean,
    headPose: { pos: THREE.Vector3; forwardXZ: THREE.Vector3 },
    director: DungeonDirector,
    cb: PauseMenuCallbacks
  ): void {
    this.open = open;
    this.panel.mesh.visible = open;
    if (!open) {
      this.panel.clearHover();
      return;
    }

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

    const rows: PanelButtonRowSpec[] = [
      {
        height: 1.35,
        items: [{ id: "resume", label: "Resume", primary: true, onClick: cb.onResume }],
      },
      {
        height: 1.0,
        items: [{ id: "return_lobby", label: "Return to Lobby", variant: "subtle", onClick: cb.onReturnLobby }],
      },
    ];

    const buttons = layoutButtonRows(rows, {
      top: 0.49,
      bottom: 0.87,
      marginX: 0.11,
      gapY: 0.036,
    });

    this.panel.setContent({
      title: "PAUSED",
      centerHeader: true,
      statusBadge: {
        text: `${visited} Tiles Explored  ·  ${roomLabel}`,
        tone: "neutral",
      },
      lines: [],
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
