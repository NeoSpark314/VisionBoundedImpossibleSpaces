import * as THREE from "three";
import { DEPTH_TIER_LABELS, type DebugConfig } from "../core/debugConfig.js";
import { GAME_VERSION } from "../core/types.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "../ui/spatialPanel.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

export interface PauseMenuCallbacks {
  onResume: () => void;
  onSteerFinal: () => void;
  onReturnLobby: () => void;
  onToggleDebugMode: () => void;
  onCycleTier: () => void;
  onToggleShowcase: () => void;
  onToggleInspectorLight: () => void;
  onJumpSteps: (delta: number) => void;
  onJumpNextRoom: () => void;
  onJumpNearestSpur: () => void;
  onReplayElevator: () => void;
}

/**
 * Floating 3D in-dungeon Pause & Debug Sandbox menu (`SpatialPanel`).
 * Works identically in VR (right controller laser) and Desktop (mouse ray),
 * laid out declaratively via `layoutButtonRows`.
 */
export class PauseMenu {
  readonly panel: SpatialPanel;
  private open = false;

  constructor() {
    // Always-on-top compact panel so it never gets occluded by stone walls in 45-50cm corridors
    this.panel = new SpatialPanel(0.7, 0.52, true);
    this.panel.mesh.visible = false;
  }

  isOpen(): boolean {
    return this.open;
  }

  setOpen(
    open: boolean,
    camera: THREE.Camera,
    director: DungeonDirector,
    debug: DebugConfig,
    cb: PauseMenuCallbacks,
    statusNote = ""
  ): void {
    this.open = open;
    this.panel.mesh.visible = open;
    if (!open) return;

    this.refresh(director, debug, cb, statusNote);

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    camera.getWorldPosition(pos);
    camera.getWorldQuaternion(quat);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();

    this.panel.mesh.position.copy(pos).addScaledVector(fwd, 0.66);
    this.panel.mesh.position.y = Math.max(1.16, pos.y - 0.04);
    this.panel.mesh.lookAt(pos.x, this.panel.mesh.position.y, pos.z);
  }

  refresh(
    director: DungeonDirector,
    debug: DebugConfig,
    cb: PauseMenuCallbacks,
    statusNote = ""
  ): void {
    const visited = director.getVisitedCount();
    const rooms = director.session.getRooms().length;
    const cm = Math.round(director.transform.tileSize * 100);

    const lines = [
      `Visited: ${visited} tiles · ${rooms} chamber(s) · ${cm} cm · Seed ${director.worldSeed}`,
      statusNote ||
        (debug.debugMode
          ? `Debug ON · Wear: ${DEPTH_TIER_LABELS[debug.tierOverride]} · Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`
          : "Hold lantern in left hand along open corridors."),
    ];

    const rows: PanelButtonRowSpec[] = !debug.debugMode
      ? [
          { height: 1.15, items: [{ id: "resume", label: "Resume Exploration", primary: true, onClick: cb.onResume }] },
          { height: 1.0, items: [{ id: "steer_final", label: "Steer to Final Chamber (≤ 5 steps)", onClick: cb.onSteerFinal }] },
          {
            height: 1.0,
            items: [
              { id: "return_lobby", label: "Return to Passthrough Lobby", weight: 2.0, onClick: cb.onReturnLobby },
              { id: "toggle_dbg", label: "Debug: OFF", weight: 1.0, onClick: cb.onToggleDebugMode },
            ],
          },
        ]
      : [
          {
            items: [
              { id: "resume", label: "Resume", primary: true, onClick: cb.onResume },
              { id: "toggle_dbg", label: "Debug: ON", onClick: cb.onToggleDebugMode },
            ],
          },
          {
            items: [
              { id: "tier", label: `Wear: ${DEPTH_TIER_LABELS[debug.tierOverride]}`, onClick: cb.onCycleTier },
              { id: "showcase", label: `Kit Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`, onClick: cb.onToggleShowcase },
            ],
          },
          {
            items: [
              { id: "light", label: `Light: ${debug.inspectorLight ? "Inspector" : "Lantern r=1"}`, onClick: cb.onToggleInspectorLight },
              { id: "jump10", label: "Jump +10 Steps", onClick: () => cb.onJumpSteps(10) },
            ],
          },
          {
            items: [
              { id: "jump_room", label: "Jump → Next Room", onClick: cb.onJumpNextRoom },
              { id: "jump_spur", label: "Jump → Nearest Spur", onClick: cb.onJumpNearestSpur },
            ],
          },
          {
            items: [
              { id: "steer_final", label: "Final Room", onClick: cb.onSteerFinal },
              { id: "replay_elev", label: "Replay Lift", onClick: cb.onReplayElevator },
              { id: "return_lobby", label: "Lobby", onClick: cb.onReturnLobby },
            ],
          },
        ];

    const buttons = layoutButtonRows(rows, {
      top: debug.debugMode ? 0.36 : 0.44,
      bottom: debug.debugMode ? 0.96 : 0.86,
      marginX: 0.045,
      gapX: 0.018,
      gapY: 0.02,
    });

    this.panel.setContent({
      title: `Impossible Descent · ${GAME_VERSION}`,
      subtitle: debug.debugMode
        ? "Dungeon Sandbox & Debug Menu (M / Tab · L light · G map)"
        : "Dungeon Menu (M / Tab or Left Menu Button)",
      lines,
      buttons,
    });
  }
}
