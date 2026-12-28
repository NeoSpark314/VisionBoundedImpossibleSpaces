import * as THREE from "three";
import { DEPTH_TIER_LABELS, type DebugConfig } from "../core/debugConfig.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { layoutButtonRows, SpatialPanel, type PanelButtonRowSpec } from "./spatialPanel.js";

export interface LobbyDebugCallbacks {
  readonly onLab: (open: boolean) => void;
  readonly onInstantEnter: () => void;
  readonly onNewSeed: () => void;
  readonly onCycleTier: () => void;
  readonly onToggleShowcase: () => void;
  readonly onResetSavedSpace: () => void;
  readonly onCloseDebug: () => void;
  /** Emulator-only testing shortcuts (undefined in real WebXR — never moves a VR player). */
  readonly onEmulatorWarpToSeal?: () => void;
  readonly onEmulatorCycleRoom?: () => void;
}

export interface DungeonDebugCallbacks {
  readonly onCycleTier: () => void;
  readonly onToggleShowcase: () => void;
  readonly onToggleInspectorLight: () => void;
  /** VR-safe frontier steering: links Final Chamber <= 5 walking steps ahead without moving the player! */
  readonly onSteerFinal: () => void;
  readonly onCloseDebug: () => void;
  /** Emulator-only warp/teleport shortcuts (strictly unavailable in real WebXR!). */
  readonly onEmulatorJumpSteps?: (delta: number) => void;
  readonly onEmulatorJumpNextRoom?: () => void;
  readonly onEmulatorJumpNearestSpur?: () => void;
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
    this.panel = new SpatialPanel(0.68, 0.58, true, 660, 580);
    this.panel.mesh.visible = false;
  }

  setVisible(visible: boolean): void {
    this.panel.mesh.visible = visible;
    if (!visible) this.panel.clearHover();
  }

  /** Position the Dev Drawer cleanly to the right of a host SpatialPanel, angled gently inward. */
  dockBeside(hostPanelMesh: THREE.Object3D, hostWidthMeters: number): void {
    const hostPos = new THREE.Vector3();
    const hostQuat = new THREE.Quaternion();
    hostPanelMesh.getWorldPosition(hostPos);
    hostPanelMesh.getWorldQuaternion(hostQuat);

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(hostQuat).normalize();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hostQuat).normalize();
    const offsetRight = hostWidthMeters * 0.5 + 0.34 + 0.05;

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
            label: emulatorMode
              ? "Skip Lift (Emu)"
              : onElevatorTile
                ? "Skip Lift (On Seal)"
                : "Stand on Seal to Skip",
            primary: true,
            disabled: !canInstant,
            onClick: cb.onInstantEnter,
          },
          { id: "dbg_seed", label: "New Seed", weight: 0.72, onClick: cb.onNewSeed },
        ],
      },
      {
        items: [
          { id: "dbg_tier", label: `Wear: ${DEPTH_TIER_LABELS[debug.tierOverride]}`, onClick: cb.onCycleTier },
          { id: "dbg_showcase", label: `Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`, onClick: cb.onToggleShowcase },
        ],
      },
    ];

    rows.push({ height: 1, items: [
      { id: "lab", label: "Interaction Lab", onClick: () => cb.onLab(true) },
      { id: "shelves", label: "Shelf Lab", onClick: () => cb.onLab(false) },
    ] });
    if (emulatorMode && (cb.onEmulatorCycleRoom || cb.onEmulatorWarpToSeal)) {
      rows.push({
        items: [
          ...(cb.onEmulatorCycleRoom
            ? [{ id: "dbg_emu_room", label: "Sim Room", onClick: cb.onEmulatorCycleRoom }]
            : []),
          ...(cb.onEmulatorWarpToSeal
            ? [{ id: "dbg_emu_seal", label: "Warp → Seal", onClick: cb.onEmulatorWarpToSeal }]
            : []),
        ],
      });
    }

    rows.push({
      items: [
        { id: "dbg_clear_save", label: "Clear Saved", onClick: cb.onResetSavedSpace },
        { id: "dbg_close", label: "Hide Dev (F2)", variant: "accent", onClick: cb.onCloseDebug },
      ],
    });

    const buttons = layoutButtonRows(rows, {
      top: 0.44,
      bottom: 0.94,
      marginX: 0.055,
      gapX: 0.02,
      gapY: 0.02,
    });

    this.panel.setContent({
      title: emulatorMode ? "Dev Drawer · Emulator" : "Dev Drawer · VR Lobby",
      subtitle: "F2 / ` or triple-tap version stamp",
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
      `Node #${activeNodeId} · Visited ${director.getVisitedCount()} · ${rooms} room(s)`,
      `${tf.width}×${tf.height} @ ${cm}cm · Seed ${director.worldSeed}`,
      note
        ? `! ${note}`
        : `Wear: ${DEPTH_TIER_LABELS[debug.tierOverride]} · Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`,
    ];

    // Always-safe VR tools (never teleport the player!)
    const rows: PanelButtonRowSpec[] = [
      {
        items: [
          { id: "dbg_tier", label: `Wear: ${DEPTH_TIER_LABELS[debug.tierOverride]}`, onClick: cb.onCycleTier },
          { id: "dbg_showcase", label: `Showcase: ${debug.showcaseKits ? "ON" : "OFF"}`, onClick: cb.onToggleShowcase },
        ],
      },
      {
        items: [
          {
            id: "dbg_light",
            label: `Light: ${debug.inspectorLight ? "Inspector" : "Lantern r=1"}`,
            onClick: cb.onToggleInspectorLight,
          },
          { id: "dbg_final", label: "Steer Final (≤5)", onClick: cb.onSteerFinal },
        ],
      },
    ];

    // Emulator-only warp controls (strictly absent in real WebXR sessions!)
    if (emulatorMode) {
      rows.push(
        {
          items: [
            ...(cb.onEmulatorJumpSteps
              ? [{ id: "dbg_jump10", label: "Warp +10", onClick: () => cb.onEmulatorJumpSteps!(10) }]
              : []),
            ...(cb.onEmulatorJumpNextRoom
              ? [{ id: "dbg_jump_room", label: "Warp → Room", onClick: cb.onEmulatorJumpNextRoom }]
              : []),
          ],
        },
        {
          items: [
            ...(cb.onEmulatorJumpNearestSpur
              ? [{ id: "dbg_jump_spur", label: "Warp → Spur", onClick: cb.onEmulatorJumpNearestSpur }]
              : []),
            ...(cb.onEmulatorReplayElevator
              ? [{ id: "dbg_replay", label: "Replay Lift", onClick: cb.onEmulatorReplayElevator }]
              : []),
          ],
        }
      );
    }

    rows.push({
      items: [
        { id: "dbg_close", label: "Hide Dev Drawer (F2)", variant: "accent", onClick: cb.onCloseDebug },
      ],
    });

    const buttons = layoutButtonRows(rows, {
      top: 0.39,
      bottom: 0.94,
      marginX: 0.055,
      gapX: 0.02,
      gapY: 0.02,
    });

    this.panel.setContent({
      title: emulatorMode ? "Dev Drawer · Emulator" : "Dev Drawer · VR Safe",
      subtitle: emulatorMode ? "L light · G minimap · F2 toggle" : "Zero-teleport VR debug tools",
      lines,
      monospaceLines: true,
      buttons,
    });
  }
}
