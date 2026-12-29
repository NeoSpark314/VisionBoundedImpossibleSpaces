import { GAME_VERSION, MAX_TILE_SIZE, MIN_TILE_SIZE, type DungeonMode, type GridTransform } from "../core/types.js";
import { layoutButtonRows, type SpatialPanel, type PanelButtonRowSpec } from "./spatialPanel.js";
import { THEME, type MultiTapTrigger } from "./theme.js";

export type LobbyMode = "ready" | "adjust";

export interface LobbyCallbacks {
  readonly onEnterAdjustMode: () => void;
  readonly onSaveAndDoneAdjust: () => void;
  readonly onAdjustTileSize: (deltaMeters: number) => void;
  readonly onAdjustGridSize: (deltaWidth: number, deltaHeight: number) => void;
  readonly onRotateQuarterTurn: () => void;
  readonly onAutoFit: () => void;
  readonly onVersionStampTripleTap: () => void;
}

export function renderLobbyMenu(
  panel: SpatialPanel, versionTap: MultiTapTrigger, tf: GridTransform, dungeonMode: DungeonMode,
  mode: LobbyMode, canDescend: boolean, onElevatorTile: boolean, cb: LobbyCallbacks, statusNotice: string
) {
  const s = tf.tileSize;
  const metres = (tiles: number) => (tiles * s).toFixed(2).replace(/(\.\d)0$/, "$1");
  const dimensions = `${metres(tf.width)} × ${metres(tf.height)} m`;
  const tileSize = Math.round(s * 100) + " cm";
  const [width, height] = mode === "adjust" ? THEME.panels.adjust : THEME.panels.lobby;
  panel.setSize(width, height);
  const stamp = {
    versionStamp: GAME_VERSION,
    onVersionStampTap: () => {
      if (versionTap.recordTap()) cb.onVersionStampTripleTap();
    },
  };
  const notice = statusNotice || (!canDescend ? "Increase the play area to use the lift" : "");

  if (mode === "ready") {
    const fixture = dungeonMode === "lab" ? "Lab · " : dungeonMode === "course" ? "Test course · " : "";
    const hint = notice || (onElevatorTile ? "Pull the handle down, then release" : "");
    panel.setContent({
      ...stamp,
      title: `${fixture}${tf.width} × ${tf.height} tiles`,
      lines: [`${dimensions}  ·  ${tileSize} tiles`, hint].filter(Boolean),
      buttons: layoutButtonRows([{ items: [{
        id: "adjust_space", label: "Adjust play area", primary: !canDescend, onClick: cb.onEnterAdjustMode,
      }] }], { top: 0.6, bottom: 0.86, marginX: 0.1 }),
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
    { items: [
      { id: "rotate_90", label: "Rotate 90°", onClick: cb.onRotateQuarterTurn },
      { id: "auto_fit", label: "Auto-fit", onClick: cb.onAutoFit },
    ] },
    { items: [{ id: "save_done", label: "Done", primary: true, onClick: cb.onSaveAndDoneAdjust }] },
  ];
  panel.setContent({
    ...stamp,
    title: dimensions,
    lines: notice ? [notice] : [],
    buttons: layoutButtonRows(rows, { top: notice ? 0.23 : 0.19, bottom: 0.91, gapY: 0.033, gapX: 0.03 }),
  });
}
