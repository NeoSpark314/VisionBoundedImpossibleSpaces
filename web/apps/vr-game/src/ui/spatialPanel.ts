import * as THREE from "three";

export interface PanelButtonSpec {
  readonly id: string;
  readonly label: string;
  readonly x: number; // normalized 0..1 on canvas
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly primary?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export interface PanelButtonRowItem {
  readonly id: string;
  readonly label: string;
  /** Relative horizontal flex weight inside the row (defaults to 1). */
  readonly weight?: number;
  readonly primary?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export interface PanelButtonRowSpec {
  readonly height?: number;
  readonly items: readonly PanelButtonRowItem[];
}

/**
 * Clean declarative row-grid helper for `SpatialPanel` buttons so new menus (settings,
 * inventory, puzzle hints, run summaries) never hand-calculate normalized `(x, y, w, h)` floats.
 */
export function layoutButtonRows(
  rows: readonly PanelButtonRowSpec[],
  opts: { top?: number; bottom?: number; marginX?: number; gapX?: number; gapY?: number } = {}
): PanelButtonSpec[] {
  const top = opts.top ?? 0.44;
  const bottom = opts.bottom ?? 0.94;
  const marginX = opts.marginX ?? 0.045;
  const gapX = opts.gapX ?? 0.018;
  const gapY = opts.gapY ?? 0.02;
  const usableW = 1 - 2 * marginX;
  const nRows = rows.length;
  if (nRows === 0) return [];

  const totalGapY = gapY * Math.max(0, nRows - 1);
  const availH = Math.max(0.05, bottom - top - totalGapY);
  const weightSumY = rows.reduce((acc, r) => acc + (r.height ?? 1), 0);

  const out: PanelButtonSpec[] = [];
  let curY = top;
  for (const row of rows) {
    const rh = ((row.height ?? 1) / weightSumY) * availH;
    const nCols = row.items.length;
    if (nCols > 0) {
      const totalGapX = gapX * Math.max(0, nCols - 1);
      const availW = Math.max(0.05, usableW - totalGapX);
      const weightSumX = row.items.reduce((acc, it) => acc + (it.weight ?? 1), 0);
      let curX = marginX;
      for (const item of row.items) {
        const bw = ((item.weight ?? 1) / weightSumX) * availW;
        out.push({
          id: item.id,
          label: item.label,
          x: curX,
          y: curY,
          w: bw,
          h: rh,
          primary: item.primary,
          disabled: item.disabled,
          onClick: item.onClick,
        });
        curX += bw + gapX;
      }
    }
    curY += rh + gapY;
  }
  return out;
}

export interface PanelRenderContent {
  readonly title: string;
  readonly subtitle?: string;
  readonly lines: readonly string[];
  readonly buttons: readonly PanelButtonSpec[];
}

/**
 * Unified 3D Spatial UI Panel that works identically in WebXR (right controller ray)
 * and Desktop mode (mouse raycast). Renders crisp high-DPI UI onto a CanvasTexture
 * mounted on a physical 3D plane in the scene—zero duplicated VR/Desktop menus.
 */
export class SpatialPanel {
  readonly mesh: THREE.Mesh;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private content: PanelRenderContent = { title: "", lines: [], buttons: [] };
  private hoveredButtonId: string | null = null;
  private readonly cw = 768;
  private readonly ch = 560;

  constructor(widthMeters = 0.88, heightMeters = 0.64, alwaysOnTop = false) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.cw;
    this.canvas.height = this.ch;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D context for SpatialPanel");
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const geo = new THREE.PlaneGeometry(widthMeters, heightMeters);
    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0.96,
      fog: false,
      depthTest: !alwaysOnTop,
      depthWrite: !alwaysOnTop,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = "spatial_ui_panel";
    if (alwaysOnTop) {
      this.mesh.renderOrder = 990;
    }

    // Solid dark slate backing plate so walking behind a panel in VR never shows mirrored backwards text
    const backGeo = new THREE.PlaneGeometry(widthMeters, heightMeters);
    backGeo.rotateY(Math.PI);
    const backMat = new THREE.MeshBasicMaterial({
      color: 0x121417,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0.92,
      fog: false,
      depthTest: !alwaysOnTop,
      depthWrite: !alwaysOnTop,
    });
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.position.z = -0.004;
    if (alwaysOnTop) backMesh.renderOrder = 989;
    this.mesh.add(backMesh);
  }

  setContent(content: PanelRenderContent): void {
    this.content = content;
    this.redraw();
  }

  /** Intersect an arbitrary world-space ray (VR controller or Desktop mouse) against this panel. */
  handleRay(raycaster: THREE.Raycaster, triggerPressed: boolean): { hit: boolean; activated: boolean } {
    if (!this.mesh.visible) return { hit: false, activated: false };
    const hits = raycaster.intersectObject(this.mesh, false);
    if (hits.length === 0 || !hits[0]!.uv) {
      if (this.hoveredButtonId !== null) {
        this.hoveredButtonId = null;
        this.redraw();
      }
      return { hit: false, activated: false };
    }

    const uv = hits[0]!.uv;
    const nx = uv.x;
    const ny = 1 - uv.y; // flip V to match top-down canvas coordinates

    let found: PanelButtonSpec | null = null;
    for (const btn of this.content.buttons) {
      if (nx >= btn.x && nx <= btn.x + btn.w && ny >= btn.y && ny <= btn.y + btn.h) {
        found = btn;
        break;
      }
    }

    const newHover = found && !found.disabled ? found.id : null;
    if (newHover !== this.hoveredButtonId) {
      this.hoveredButtonId = newHover;
      this.redraw();
    }

    if (triggerPressed && found && !found.disabled) {
      found.onClick();
      return { hit: true, activated: true };
    }
    return { hit: true, activated: false };
  }

  private redraw(): void {
    const ctx = this.ctx;
    const W = this.cw;
    const H = this.ch;

    // Clean dark stone-slate card with brass hairline border (high legibility in both passthrough & dark dungeon)
    ctx.fillStyle = "rgba(18, 20, 23, 0.94)";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#b8965a";
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, W - 8, H - 8);

    // Header
    ctx.fillStyle = "#f4efe6";
    ctx.font = "600 34px Georgia, serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(this.content.title, 34, 28);

    if (this.content.subtitle) {
      ctx.fillStyle = "#c4b9a5";
      ctx.font = "400 18px Inter, system-ui, sans-serif";
      ctx.fillText(this.content.subtitle, 34, 72);
    }

    // Hairline rule
    ctx.strokeStyle = "rgba(184, 150, 90, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(34, 108);
    ctx.lineTo(W - 34, 108);
    ctx.stroke();

    // Info lines
    ctx.font = "400 20px ui-monospace, Menlo, Consolas, monospace";
    let ly = 126;
    for (const line of this.content.lines) {
      ctx.fillStyle = line.startsWith("!") ? "#f29d52" : "#e3ddd2";
      ctx.fillText(line.replace(/^!\s*/, ""), 34, ly);
      ly += 30;
    }

    // Interactive buttons
    for (const btn of this.content.buttons) {
      const bx = btn.x * W;
      const by = btn.y * H;
      const bw = btn.w * W;
      const bh = btn.h * H;
      const isHover = btn.id === this.hoveredButtonId;

      if (btn.disabled) {
        ctx.fillStyle = "rgba(60, 62, 66, 0.45)";
        ctx.strokeStyle = "rgba(140, 140, 140, 0.35)";
      } else if (btn.primary) {
        ctx.fillStyle = isHover ? "#d9a95c" : "#b88940";
        ctx.strokeStyle = "#f4dca8";
      } else {
        ctx.fillStyle = isHover ? "rgba(184, 150, 90, 0.28)" : "rgba(38, 41, 46, 0.9)";
        ctx.strokeStyle = isHover ? "#e6c98e" : "rgba(184, 150, 90, 0.55)";
      }

      ctx.lineWidth = 2;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);

      ctx.fillStyle = btn.disabled ? "#777777" : btn.primary ? "#14120e" : "#f4efe6";
      ctx.font = `${btn.primary ? "600" : "500"} 21px Inter, system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(btn.label, bx + bw / 2, by + bh / 2, Math.max(20, bw - 14));
    }

    this.texture.needsUpdate = true;
  }
}
