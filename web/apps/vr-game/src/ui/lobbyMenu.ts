import type { PlayAreaCapabilities } from "@vision-spaces/engine";
import {
  MAX_CEILING_HEIGHT,
  MAX_TILE_SIZE,
  MIN_CEILING_HEIGHT,
  MIN_TILE_SIZE,
  type DungeonMode,
  type GridTransform,
} from "../core/types.js";
import { versionStamp } from "../core/version.js";
import { layoutButtonRows, type SpatialPanel, type PanelButtonRowSpec } from "./spatialPanel.js";
import { THEME, type MultiTapTrigger } from "./theme.js";

export type LobbyMode = "ready" | "adjust";

export interface LobbyCallbacks {
  readonly passthrough?: boolean;
  /** Missing where only one view is available. */
  readonly onSwitchView?: () => void;
  readonly onEnterAdjustMode: () => void;
  readonly onSaveAndDoneAdjust: () => void;
  readonly onAdjustTileSize: (deltaMeters: number) => void;
  readonly onAdjustCeilingHeight?: (deltaMeters: number) => void;
  readonly onAdjustGridSize: (deltaWidth: number, deltaHeight: number) => void;
  readonly onRotateQuarterTurn: () => void;
  readonly onAutoFit: () => void;
  readonly onVersionStampTripleTap: () => void;
}

export type LobbyCapabilitySummary = Pick<
  PlayAreaCapabilities,
  "dominantSccSize" | "boundedWindingSccSize" | "supportedRoomSizes"
>;

/** Concise player-facing notice when the fitted play area cannot generate the full dungeon feature set. */
export function playAreaCapabilityNotice(
  caps: LobbyCapabilitySummary | undefined,
  dungeonMode: DungeonMode
): string {
  if (!caps) return "";
  if (caps.dominantSccSize === 0) return "Increase the play area to use the lift";
  if (dungeonMode !== "dungeon") return "";
  if (caps.supportedRoomSizes.length === 0) {
    return "Small space · corridors only (4×5+ for full dungeon)";
  }
  if (caps.boundedWindingSccSize === null) {
    return "Compact space · 4×5+ recommended for full variety";
  }
  return "";
}

export function renderLobbyMenu(
  panel: SpatialPanel, versionTap: MultiTapTrigger, tf: GridTransform, dungeonMode: DungeonMode,
  mode: LobbyMode, canDescend: boolean, onElevatorTile: boolean, cb: LobbyCallbacks, statusNotice: string,
  capabilities?: LobbyCapabilitySummary
) {
  const s = tf.tileSize;
  const h = tf.ceilingHeight;
  const metres = (tiles: number) => (tiles * s).toFixed(2).replace(/(\.\d)0$/, "$1");
  const dimensions = `${metres(tf.width)} × ${metres(tf.height)} m`;
  const tileSize = Math.round(s * 100) + " cm";
  const ceilingLabel = `${h.toFixed(2)} m`;
  const [width, height] = mode === "adjust" ? THEME.panels.adjust : THEME.panels.lobby;
  panel.setSize(width, height);
  const stamp = {
    versionStamp,
    onVersionStampTap: () => {
      if (versionTap.recordTap()) cb.onVersionStampTripleTap();
    },
  };
  const capNotice = playAreaCapabilityNotice(capabilities, dungeonMode);
  const notice = statusNotice || (!canDescend ? "Increase the play area to use the lift" : capNotice);

  if (mode === "ready") {
    const fixture = dungeonMode === "lab" ? "Lab · " : dungeonMode === "course" ? "Test course · " : dungeonMode === "works" ? "Machines · " : "";
    const liftHint = canDescend && onElevatorTile ? "Pull the handle down, then release" : "";
    const lines = [
      `${dimensions}  ·  ${tileSize}  ·  ${ceilingLabel} high`,
      notice,
      notice !== liftHint ? liftHint : "",
    ].filter(Boolean);
    panel.setContent({
      ...stamp,
      title: `${fixture}${tf.width} × ${tf.height} tiles`,
      lines,
      buttons: [...layoutButtonRows([{ items: [{
        id: "adjust_space", label: "Adjust play area", primary: !canDescend, onClick: cb.onEnterAdjustMode,
      }] }], { top: 0.6, bottom: 0.86, marginX: 0.1 }), ...(cb.onSwitchView ? [{
        // In the margin beside the version, so it does not look like a step towards starting the game.
        id: "switch_view", label: cb.passthrough ? "Switch to VR" : "Switch to mixed reality", quiet: true, onClick: cb.onSwitchView,
        x: 0.1, y: 0.885, w: 0.5, h: 0.11,
      }] : [])],
    });
    return;
  }

  const stepper = (id: string, label: string, value: string, atMin: boolean, atMax: boolean,
    change: (direction: number) => void): PanelButtonRowSpec => ({
    items: [
      { id: id + "_label", label, caption: "label", weight: 2 },
      { id: id + "_minus", label: "−", disabled: atMin, onClick: () => change(-1) },
      { id: id + "_value", label: value, caption: "value", weight: 1.65 },
      { id: id + "_plus", label: "+", disabled: atMax, onClick: () => change(1) },
    ],
  });
  const rows: PanelButtonRowSpec[] = [
    stepper("grid_w", "Width", String(tf.width), tf.width <= 3, tf.width >= 10, d => cb.onAdjustGridSize(d, 0)),
    stepper("grid_d", "Depth", String(tf.height), tf.height <= 3, tf.height >= 10, d => cb.onAdjustGridSize(0, d)),
    stepper("tile", "Tile size", tileSize, s <= MIN_TILE_SIZE + 0.001, s >= MAX_TILE_SIZE - 0.001,
      d => cb.onAdjustTileSize(d * 0.05)),
    stepper("ceiling", "Ceiling", ceilingLabel, h <= MIN_CEILING_HEIGHT + 0.001, h >= MAX_CEILING_HEIGHT - 0.001,
      d => cb.onAdjustCeilingHeight?.(d * 0.05)),
    { items: [
      { id: "rotate_90", label: "Rotate 90°", onClick: cb.onRotateQuarterTurn },
      { id: "auto_fit", label: "Auto-fit", onClick: cb.onAutoFit },
    ] },
    { items: [{ id: "save_done", label: "Done", primary: true, onClick: cb.onSaveAndDoneAdjust }] },
  ];
  panel.setContent({
    ...stamp,
    title: `${dimensions}  ·  ${ceilingLabel}`,
    lines: notice ? [notice] : [],
    buttons: layoutButtonRows(rows, { top: notice ? 0.22 : 0.17, bottom: 0.91, gapY: 0.026, gapX: 0.03 }),
  });
}
