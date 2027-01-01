import { THEME } from "./theme.js";
import * as THREE from "three";
import { type DebugConfig } from "../core/debugConfig.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "./spatialPanel.js";

export interface LobbyDebugCallbacks {
  readonly onEnterMode: (mode: "lab" | "course" | "works") => void;
  readonly onInstantEnter: () => void;
  readonly onNewSeed: () => void;
  readonly onToggleShowcase: () => void;
  readonly onResetSavedSpace: () => void;
  readonly onCloseDebug: () => void;
  /** Emulator-only testing shortcuts (undefined in real WebXR — never moves a VR player). */
  readonly onEmulatorWarpToLift?: () => void;
  readonly onEmulatorCycleRoom?: () => void;
}

export interface DungeonDebugCallbacks {
  readonly onToggleShowcase: () => void;
  readonly onToggleInspectorLight: () => void;
  /** VR-safe frontier steering: links Final Chamber <= 5 walking steps ahead without moving the player! */
  readonly onSteerFinal: () => void;
  readonly onCloseDebug: () => void;
  /** Emulator-only warp/teleport shortcuts (strictly unavailable in real WebXR!). */
  readonly onEmulatorJumpSteps?: (delta: number) => void;
  readonly onEmulatorJumpNextRoom?: () => void;
  readonly onEmulatorJumpNearestSpur?: () => void;
  readonly onEmulatorJumpDepthLift?: () => void;
  readonly onEmulatorReplayElevator?: () => void;
}

/**
 * Strictly isolated Dev / QA floating side drawer (`SpatialPanel`).
 * Docks cleanly to the right of the active player plaque ONLY when `debug.debugMode === true`.
 *
 * Explicitly separates:
 * - **VR-safe tools** (never move/teleport the player)
 * - **Desktop Emulator testing shortcuts** (only shown when `emulatorMode === true`)
 */
export class DebugPanel {
  readonly panel: SpatialPanel;

  constructor() {
    this.panel = new SpatialPanel(...THEME.panels.debug);
    this.panel.mesh.visible = false;
  }

  setVisible(visible: boolean): void {
    this.panel.mesh.visible = visible;
    if (!visible) this.panel.clearHover();
  }

  /** Position the Dev Drawer cleanly to the right of a host SpatialPanel, angled gently inward. */
  dockBeside(host: SpatialPanel): void {
    const hostPos = new THREE.Vector3();
    const hostQuat = new THREE.Quaternion();
    host.mesh.getWorldPosition(hostPos);
    host.mesh.getWorldQuaternion(hostQuat);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(hostQuat).normalize();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hostQuat).normalize();
    const offsetRight = (host.widthMeters + this.panel.widthMeters) / 2 + 0.065;

    this.panel.mesh.position
      .copy(hostPos)
      .addScaledVector(right, offsetRight)
      .addScaledVector(fwd, 0.06);

    const angleInward = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      -0.22
    );
    this.panel.mesh.quaternion.copy(hostQuat).multiply(angleInward);
  }

  refreshLobby(
    director: DungeonDirector,
    debug: DebugConfig,
    storageTierLabel: string,
    emulatorMode: boolean,
    onElevatorTile: boolean,
    simRoomLabel: string | undefined,
    cb: LobbyDebugCallbacks,
    note = ""
  ): void {
    const tf = director.transform;
    const caps = director.capabilities;
    const cm = Math.round(tf.tileSize * 100);
    const deg = Math.round(((tf.rotationYaw ?? 0) * 180) / Math.PI);
    const roomsStr =
      caps.supportedRoomSizes.length > 0
        ? caps.supportedRoomSizes.map((r) => `${r.width}×${r.height}`).join(", ")
        : "corridors only";
    const canInstant = caps.dominantSccSize > 0 && (emulatorMode || onElevatorTile);

    const lines = [
      `Grid: ${tf.width}×${tf.height} @ ${cm}cm (${caps.walkableTiles} open) · Yaw ${deg}°`,
      `SCC ${caps.dominantSccSize} · λ=${caps.parryLambda.toFixed(3)} · ${caps.canUnwind ? "Unwind" : "Unbounded"}`,
      `Rooms: ${roomsStr} · Seed ${director.worldSeed}`,
      note
        ? `! ${note}`
        : `Store: ${storageTierLabel}${simRoomLabel ? ` · ${simRoomLabel.split(" ")[0]}` : ""}`,
    ];

    const rows: PanelButtonRowSpec[] = [
      {
        height: 1.1,
        items: [
          {
            id: "dbg_instant",
            label: emulatorMode || onElevatorTile ? "Skip descent" : "Stand on lift to skip",
            primary: true,
            disabled: !canInstant,
            onClick: cb.onInstantEnter,
          },
          { id: "dbg_seed", label: "New dungeon", weight: 0.72, onClick: cb.onNewSeed },
        ],
      },
      {
        items: [
          { id: "dbg_showcase", label: `Showcase ${debug.showcaseKits ? "on" : "off"}`, onClick: cb.onToggleShowcase },
        ],
      },
    ];

    rows.push({ height: 1, items: [
      { id: "lab", label: "Lab", onClick: () => cb.onEnterMode("lab") },
      { id: "course", label: "Test course", onClick: () => cb.onEnterMode("course") },
      { id: "works", label: "Machines", onClick: () => cb.onEnterMode("works") },
    ] });
    if (emulatorMode && (cb.onEmulatorCycleRoom || cb.onEmulatorWarpToLift)) {
      rows.push({
        items: [
          ...(cb.onEmulatorCycleRoom
            ? [{ id: "dbg_emu_room", label: "Change room", onClick: cb.onEmulatorCycleRoom }]
            : []),
          ...(cb.onEmulatorWarpToLift
            ? [{ id: "dbg_emu_lift", label: "Go to lift", onClick: cb.onEmulatorWarpToLift }]
            : []),
        ],
      });
    }

    rows.push({
      items: [
        { id: "dbg_clear_save", label: "Clear saved area", onClick: cb.onResetSavedSpace },
        { id: "dbg_close", label: "Close", onClick: cb.onCloseDebug },
      ],
    });

    const buttons = layoutButtonRows(rows, {
      top: 0.32,
      bottom: 0.94,
      marginX: 0.055,
      gapX: 0.02,
      gapY: 0.02,
    });

    this.panel.setContent({
      lines,
      monospaceLines: true,
      buttons,
    });
  }

  refreshDungeon(
    director: DungeonDirector,
    activeNodeId: number,
    debug: DebugConfig,
    emulatorMode: boolean,
    cb: DungeonDebugCallbacks,
    note = ""
  ): void {
    const tf = director.transform;
    const cm = Math.round(tf.tileSize * 100);
    const rooms = director.session.getRooms().length;
    const lines = [
      `Floor ${director.depth} · Node #${activeNodeId} · Visited ${director.getVisitedCount()} · ${rooms} rooms`,
      `${tf.width}×${tf.height} @ ${cm}cm · Seed ${director.worldSeed}`,
      ...(note ? [note] : []),
    ];

    // Always-safe VR tools (never teleport the player!)
    const rows: PanelButtonRowSpec[] = [
      {
        items: [
          { id: "dbg_showcase", label: `Showcase ${debug.showcaseKits ? "on" : "off"}`, onClick: cb.onToggleShowcase },
        ],
      },
      {
        items: [
          {
            id: "dbg_light",
            label: debug.inspectorLight ? "Use lantern" : "Inspector light",
            onClick: cb.onToggleInspectorLight,
          },
          { id: "dbg_final", label: "Add final chamber", onClick: cb.onSteerFinal },
        ],
      },
    ];

    // Emulator-only warp controls (strictly absent in real WebXR sessions!)
    if (emulatorMode) {
      rows.push(
        {
          items: [
            ...(cb.onEmulatorJumpSteps
              ? [{ id: "dbg_jump10", label: "Skip 10 tiles", onClick: () => cb.onEmulatorJumpSteps!(10) }]
              : []),
            ...(cb.onEmulatorJumpNextRoom
              ? [{ id: "dbg_jump_room", label: "Next room", onClick: cb.onEmulatorJumpNextRoom }]
              : []),
          ],
        },
        {
          items: [
            ...(cb.onEmulatorJumpNearestSpur
              ? [{ id: "dbg_jump_spur", label: "Nearest spur", onClick: cb.onEmulatorJumpNearestSpur }]
              : []),
            ...(cb.onEmulatorJumpDepthLift
              ? [{ id: "dbg_jump_lift", label: "Depth lift", primary: true, onClick: cb.onEmulatorJumpDepthLift }]
              : []),
            ...(cb.onEmulatorReplayElevator
              ? [{ id: "dbg_replay", label: "Replay descent", onClick: cb.onEmulatorReplayElevator }]
              : []),
          ],
        }
      );
    }

    rows.push({
      items: [
        { id: "dbg_close", label: "Close", onClick: cb.onCloseDebug },
      ],
    });

    const buttons = layoutButtonRows(rows, {
      top: 0.25,
      bottom: 0.94,
      marginX: 0.055,
      gapX: 0.02,
      gapY: 0.02,
    });

    this.panel.setContent({
      lines,
      monospaceLines: true,
      buttons,
    });
  }
}
