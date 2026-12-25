import { tileKey } from "@vision-spaces/engine";
import type { DungeonDirector } from "../world/dungeonDirector.js";

/**
 * Lightweight optional Desktop Debug Minimap (toggle via 'G' key) showing
 * the physical room grid, blue 3x3 lantern box, rooms, spurs, and head/lantern status.
 */
export class DebugMinimap {
  readonly element: HTMLDivElement;
  private visible = false;
  private lastRenderKey = "";

  constructor() {
    this.element = document.createElement("div");
    this.element.id = "debug-minimap";
    this.element.style.display = "none";
  }

  toggle(): boolean {
    this.visible = !this.visible;
    this.element.style.display = this.visible ? "block" : "none";
    if (this.visible) this.lastRenderKey = "";
    return this.visible;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.element.style.display = v ? "block" : "none";
    if (v) this.lastRenderKey = "";
  }

  render(
    director: DungeonDirector,
    activeNodeId: number,
    lanternOffPath: boolean,
    headOutOfBounds: boolean
  ): void {
    if (!this.visible) return;
    const tf = director.transform;
    const visited = director.getVisitedCount();
    const renderKey = `${director.worldSeed}:${director.session.getGraphVersion()}:${activeNodeId}:${lanternOffPath ? 1 : 0}:${headOutOfBounds ? 1 : 0}:${visited}:${tf.width}x${tf.height}:${tf.tileSize}`;
    if (renderKey === this.lastRenderKey) return;
    this.lastRenderKey = renderKey;

    const vis = director.getVisibleWorld(activeNodeId);
    const cellMap = new Map(vis.cells.map((c) => [tileKey(c.tile), c]));
    const blockedSet = new Set(director.fit.mask.blocked.map(tileKey));
    const [px, py] = vis.playerTile;

    const cell = Math.floor(150 / Math.max(tf.width, tf.height));
    const w = tf.width * cell + 8;
    const h = tf.height * cell + 8;
    const parts: string[] = [];

    for (let x = 0; x < tf.width; x++) {
      for (let y = 0; y < tf.height; y++) {
        const rx = 4 + x * cell;
        const ry = 4 + (tf.height - 1 - y) * cell;
        const k = `${x},${y}`;
        const c = cellMap.get(k);
        let fill = blockedSet.has(k) ? "#3a2222" : "#24272d";
        if (c) {
          fill = !c.isFloor ? "#5a5f69" : c.kind === "room" ? "#d6e4ff" : c.kind === "spur" ? "#ffe9cc" : "#ffffff";
        }
        parts.push(`<rect x="${rx}" y="${ry}" width="${cell}" height="${cell}" fill="${fill}" stroke="#121417" stroke-width="0.9"/>`);
      }
    }

    // 3x3 blue lantern box
    const bx0 = Math.max(0, px - 1);
    const bx1 = Math.min(tf.width - 1, px + 1);
    const by0 = Math.max(0, py - 1);
    const by1 = Math.min(tf.height - 1, py + 1);
    parts.push(
      `<rect x="${4 + bx0 * cell}" y="${4 + (tf.height - 1 - by1) * cell}" width="${(bx1 - bx0 + 1) * cell}" height="${(by1 - by0 + 1) * cell}" fill="none" stroke="#4f86f7" stroke-width="1.8"/>`
    );

    const cx = 4 + (px + 0.5) * cell;
    const cy = 4 + (tf.height - 0.5 - py) * cell;
    parts.push(`<circle cx="${cx}" cy="${cy}" r="${Math.max(3, cell * 0.22)}" fill="${lanternOffPath ? "#ff6b35" : "#1e40af"}"/>`);

    const status = headOutOfBounds
      ? "HEAD IN WALL"
      : lanternOffPath
        ? "LANTERN OFF-PATH"
        : `Node #${activeNodeId} · Visited ${director.getVisitedCount()}`;

    this.element.innerHTML = `
      <div class="mm-head">God View (G) · ${tf.width}×${tf.height} @ ${Math.round(tf.tileSize * 100)}cm</div>
      <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join("")}</svg>
      <div class="mm-foot">${status}</div>
    `;
  }
}
