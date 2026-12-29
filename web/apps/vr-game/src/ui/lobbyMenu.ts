import { GAME_VERSION, MAX_TILE_SIZE, MIN_TILE_SIZE, type DungeonMode, type GridTransform } from "../core/types.js";
import { layoutButtonRows, type SpatialPanel, type PanelButtonRowSpec } from "./spatialPanel.js";
import type { MultiTapTrigger } from "./theme.js";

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
  const widthM = (tf.width * s).toFixed(1);
  const depthM = (tf.height * s).toFixed(1);
  const cm = Math.round(s * 100);
  const handleVersionTap = (): void => {
    if (versionTap.recordTap()) {
      cb.onVersionStampTripleTap();
    }
  };

  if (mode === "ready") {
    const rows: PanelButtonRowSpec[] = [
      {
        height: 1.0,
        items: [
          {
            id: "adjust_space",
            label: "Adjust Space",
            primary: !canDescend,
            variant: canDescend ? "default" : "primary",
            onClick: cb.onEnterAdjustMode,
          },
        ],
      },
    ];

    const buttons = layoutButtonRows(rows, {
      top: 0.65,
      bottom: 0.85,
      marginX: 0.16,
    });

    panel.setContent({
      title: dungeonMode === "lab" ? "INTERACTION LAB" : dungeonMode === "course" ? "4×4 TEST COURSE" : "IMPOSSIBLE DESCENT",
      centerHeader: true,
      statusBadge: !canDescend
        ? { text: "Play Space Too Small  ·  Adjust to Begin", tone: "warn" }
        : onElevatorTile
          ? { text: "Take the lantern and pull the brake", tone: "ready" }
          : { text: `Play Space Ready  ·  ${widthM} × ${depthM} m`, tone: "ready" },
      lines: [
        statusNotice
          ? `! ${statusNotice}`
          : !canDescend
            ? "! Open Adjust Play Space to widen your floor area."
            : onElevatorTile
              ? "Hold the lantern. Grip the wooden bar and pull down."
              : "Stand on the ring, take the lantern and pull the brake.",
      ],
      buttons,
      versionStamp: GAME_VERSION,
      onVersionStampTap: handleVersionTap,
    });
  } else {
    const rows: PanelButtonRowSpec[] = [
      {
        height: 1.0,
        items: [
          {
            id: "grid_w_minus",
            label: "Width −",
            disabled: tf.width <= 3,
            onClick: () => cb.onAdjustGridSize(-1, 0),
          },
          {
            id: "grid_w_plus",
            label: "Width +",
            disabled: tf.width >= 10,
            onClick: () => cb.onAdjustGridSize(1, 0),
          },
          {
            id: "grid_d_minus",
            label: "Depth −",
            disabled: tf.height <= 3,
            onClick: () => cb.onAdjustGridSize(0, -1),
          },
          {
            id: "grid_d_plus",
            label: "Depth +",
            disabled: tf.height >= 10,
            onClick: () => cb.onAdjustGridSize(0, 1),
          },
        ],
      },
      {
        height: 1.0,
        items: [
          {
            id: "tile_minus",
            label: "Tile −5 cm",
            disabled: s <= MIN_TILE_SIZE + 0.001,
            onClick: () => cb.onAdjustTileSize(-0.05),
          },
          {
            id: "tile_plus",
            label: "Tile +5 cm",
            disabled: s >= MAX_TILE_SIZE - 0.001,
            onClick: () => cb.onAdjustTileSize(0.05),
          },
          {
            id: "rotate_90",
            label: "Rotate 90°",
            variant: "subtle",
            onClick: cb.onRotateQuarterTurn,
          },
          {
            id: "auto_fit",
            label: "Auto-Fit",
            variant: "subtle",
            onClick: cb.onAutoFit,
          },
        ],
      },
      {
        height: 1.3,
        items: [
          {
            id: "save_done",
            label: "Save & Done",
            primary: true,
            onClick: cb.onSaveAndDoneAdjust,
          },
        ],
      },
    ];

    const buttons = layoutButtonRows(rows, {
      top: 0.44,
      bottom: 0.89,
      marginX: 0.06,
      gapX: 0.018,
      gapY: 0.024,
    });

    panel.setContent({
      title: "Adjust Play Space",
      centerHeader: true,
      statusBadge: canDescend
        ? { text: `${widthM} × ${depthM} m   ·   ${tf.width} × ${tf.height} tiles @ ${cm} cm`, tone: "neutral" }
        : { text: `Too Small (${tf.width} × ${tf.height})  ·  Increase Width / Depth`, tone: "warn" },
      lines: [
        statusNotice
          ? `! ${statusNotice}`
          : "Drag the floor compass to move or spin your grid.",
      ],
      buttons,
      versionStamp: GAME_VERSION,
      onVersionStampTap: handleVersionTap,
    });
  }
}
