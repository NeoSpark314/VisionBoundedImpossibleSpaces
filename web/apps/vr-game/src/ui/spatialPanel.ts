import * as THREE from "three";
import { buildMenuFrame, PANEL_CLIP } from "../generators/props/hero/menuFrame.js";
import { deterministicRand, disposeOwnedGeometries } from "../generators/core/uvTools.js";

export type PanelButtonRowItem = {
  readonly id: string;
  readonly label: string;
  readonly weight?: number;
  readonly primary?: boolean;
  /** Small text without a frame, for choices nobody needs in order to play. */
  readonly quiet?: boolean;
  readonly disabled?: boolean;
} & (
  | { readonly caption: "label" | "value"; readonly onClick?: never }
  | { readonly caption?: never; readonly onClick: () => void }
);

export type PanelButtonSpec = PanelButtonRowItem & {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};

export interface PanelButtonRowSpec {
  readonly height?: number;
  readonly items: readonly PanelButtonRowItem[];
}

/**
 * Clean declarative row-grid helper for `SpatialPanel` buttons so menus
 * never hand-calculate normalized `(x, y, w, h)` floats.
 */
export function layoutButtonRows(
  rows: readonly PanelButtonRowSpec[],
  opts: { top?: number; bottom?: number; marginX?: number; gapX?: number; gapY?: number } = {}
): PanelButtonSpec[] {
  const top = opts.top ?? 0.44;
  const bottom = opts.bottom ?? 0.94;
  const marginX = opts.marginX ?? 0.055;
  const gapX = opts.gapX ?? 0.018;
  const gapY = opts.gapY ?? 0.022;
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
        out.push({ ...item, x: curX, y: curY, w: bw, h: rh });
        curX += bw + gapX;
      }
    }
    curY += rh + gapY;
  }
  return out;
}

export interface PanelRenderContent {
  readonly title?: string;
  readonly lines: readonly string[];
  readonly monospaceLines?: boolean;
  readonly buttons: readonly PanelButtonSpec[];
  /** Subtle version stamp in bottom-right frame margin (triple-tappable for developer tools). */
  readonly versionStamp?: string;
  readonly onVersionStampTap?: () => void;
}

export interface PanelRayResult {
  readonly hit: boolean;
  readonly activated: boolean;
  readonly distance: number;
  readonly hoveredButtonId: string | null;
}

function traceChamferRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  c: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

// One repeating grain shared by the canvas faces and unlit stone rims.
let grain: THREE.CanvasTexture | undefined;
function slateGrain() {
  if (grain) return grain;
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const ctx = tile.getContext("2d")!;
  const pixels = ctx.createImageData(128, 128);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const tone = 255 - 125 * deterministicRand(717, i) ** 3;
    pixels.data.set([tone, tone, tone, 255], i);
  }
  ctx.putImageData(pixels, 0, 0);
  grain = new THREE.CanvasTexture(tile);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  return grain;
}

/** One UV interaction surface for mouse and controller rays, independent of the frame. */
export class SpatialPanel {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry>;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private content: PanelRenderContent = { title: "", lines: [], buttons: [] };
  private hoveredButtonId: string | null = null;
  private hoveredStamp = false;
  private readonly stone: THREE.MeshBasicMaterial;
  private frame?: THREE.Group;
  get widthMeters(): number { return this.mesh.geometry.parameters.width; }
  private onHoverChange: ((hovering: boolean) => void) | null = null;

  constructor(
    widthMeters: number, heightMeters: number,
    private readonly alwaysOnTop: boolean, private readonly slate = false
  ) {
    this.canvas = document.createElement("canvas");
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Failed to acquire 2D context for SpatialPanel");
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const surface = {
      fog: false, depthTest: !alwaysOnTop, depthWrite: !alwaysOnTop, toneMapped: false,
    };
    this.stone = new THREE.MeshBasicMaterial({
      ...surface, vertexColors: true, map: slateGrain(), transparent: alwaysOnTop,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(widthMeters, heightMeters),
      new THREE.MeshBasicMaterial({ ...surface, transparent: true, map: this.texture, alphaTest: 0.1 }));
    this.mesh.name = "spatial_ui_panel";
    if (alwaysOnTop) this.mesh.renderOrder = 990;
    this.setSize(widthMeters, heightMeters);
  }

  setSize(width: number, height: number) {
    if (this.frame) {
      if (width === this.widthMeters && height === this.mesh.geometry.parameters.height) return;
      this.mesh.remove(this.frame);
      disposeOwnedGeometries(this.frame);
      this.mesh.geometry.dispose();
      this.mesh.geometry = new THREE.PlaneGeometry(width, height);
      this.texture.dispose();
      this.hoveredButtonId = null;
      this.hoveredStamp = false;
    }
    this.canvas.width = Math.round(width * 1200);
    this.canvas.height = Math.round(height * 1200);
    this.frame = buildMenuFrame(width, height, this.slate, this.stone);
    // Keep the group's sort order equal to the face's parent. Three sorts groups before meshes.
    if (this.alwaysOnTop) this.frame.children.forEach(child => { child.renderOrder = 989; });
    this.mesh.add(this.frame);
  }

  setHoverCallback(cb: ((hovering: boolean) => void) | null): void {
    this.onHoverChange = cb;
  }

  setContent(content: PanelRenderContent): void {
    this.content = content;
    this.redraw();
  }

  clearHover(): void {
    if (this.hoveredButtonId !== null || this.hoveredStamp) {
      this.hoveredButtonId = null;
      this.hoveredStamp = false;
      this.redraw();
    }
  }

  /** Intersect an arbitrary world-space ray (VR controller or Desktop mouse) against this plaque. */
  handleRay(raycaster: THREE.Raycaster, triggerPressed: boolean): PanelRayResult {
    if (!this.mesh.visible) {
      this.clearHover();
      return { hit: false, activated: false, distance: Infinity, hoveredButtonId: null };
    }
    const hits = raycaster.intersectObject(this.mesh, false);
    if (hits.length === 0 || !hits[0]!.uv) {
      this.clearHover();
      return { hit: false, activated: false, distance: Infinity, hoveredButtonId: null };
    }

    const hit = hits[0]!;
    const uv = hit.uv!;
    const nx = uv.x;
    const ny = 1 - uv.y; // flip V to match top-down canvas coordinates

    let found: PanelButtonSpec | null = null;
    for (const btn of this.content.buttons) {
      if (btn.onClick && nx >= btn.x && nx <= btn.x + btn.w && ny >= btn.y && ny <= btn.y + btn.h) {
        found = btn;
        break;
      }
    }

    // Subtle generous hotspot in bottom-right frame margin for hidden version stamp triple-tap
    const overStamp =
      !found &&
      Boolean(this.content.versionStamp && this.content.onVersionStampTap) &&
      nx >= 0.64 &&
      nx <= 0.985 &&
      ny >= 0.90 &&
      ny <= 0.99;

    const newHover = found && !found.disabled ? found.id : null;
    if (newHover !== this.hoveredButtonId || overStamp !== this.hoveredStamp) {
      const enteredInteractive = newHover !== null && newHover !== this.hoveredButtonId;
      this.hoveredButtonId = newHover;
      this.hoveredStamp = overStamp;
      this.redraw();
      if (enteredInteractive) {
        this.onHoverChange?.(true);
      }
    }

    if (triggerPressed) {
      if (found?.onClick && !found.disabled) {
        found.onClick();
        return { hit: true, activated: true, distance: hit.distance, hoveredButtonId: this.hoveredButtonId };
      }
      if (overStamp && this.content.onVersionStampTap) {
        this.content.onVersionStampTap();
        return { hit: true, activated: true, distance: hit.distance, hoveredButtonId: null };
      }
    }

    return { hit: true, activated: false, distance: hit.distance, hoveredButtonId: this.hoveredButtonId };
  }

  private redraw(): void {
    const ctx = this.ctx;
    const { width: w, height: h } = this.canvas;
    const { title, lines, buttons, monospaceLines, versionStamp } = this.content;
    const ivory = "#fff4df";
    const text = (value: string, x: number, y: number, max: number, size: number,
      color = ivory, left = false, mono = false) => {
      const font = mono ? "500 SIZEpx Consolas, monospace" : "600 SIZEpx system-ui, sans-serif";
      ctx.font = font.replace("SIZE", String(size));
      const scale = Math.min(1, max / ctx.measureText(value).width);
      if (scale < 1) ctx.font = font.replace("SIZE", String(size * scale));
      ctx.fillStyle = color;
      ctx.textAlign = left ? "left" : "center";
      ctx.textBaseline = "middle";
      ctx.fillText(value, x, y);
    };
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    traceChamferRect(ctx, 0, 0, w, h, PANEL_CLIP * 1200);
    ctx.clip();
    ctx.fillStyle = "#201f1d";
    ctx.fillRect(0, 0, w, h);
    const top = Math.min(...buttons.map(b => b.y), 1) * h;
    const unit = top / ((title ? 1.55 : 0) + lines.length + 0.65);
    let y = unit * 0.325;
    if (title) {
      text(title, w/2, y + unit*0.77, w*0.89, Math.min(57, unit*1.08));
      y += unit*1.55;
    }
    for (const line of lines) {
      text(line, monospaceLines ? w*0.056 : w/2, y+unit/2, w*0.89,
        Math.min(monospaceLines ? 24 : 32, unit*0.76), "#ded4c2", !!monospaceLines, monospaceLines);
      y += unit;
    }
    for (const b of buttons) {
      const x = b.x*w, y = b.y*h, bw = b.w*w, bh = b.h*h;
      if (b.caption) {
        const label = b.caption === "label";
        text(b.label, label ? x : x+bw/2, y+bh/2, bw, label ? 36 : 43, ivory, label);
        continue;
      }
      const hover = !b.disabled && b.id === this.hoveredButtonId;
      if (b.quiet) {
        text(b.label, x, y+bh/2, bw, 23, hover ? ivory : "#afa592", true);
        if (hover) ctx.fillRect(x, y+bh/2+15, Math.min(bw, ctx.measureText(b.label).width), 2);
        continue;
      }
      const fill = ctx.createLinearGradient(0,y,0,y+bh);
      fill.addColorStop(0, b.primary ? hover ? "#ffe39b" : "#e4bd70" : hover ? "#716044" : "#484640");
      fill.addColorStop(1, b.primary ? hover ? "#e5b358" : "#b6873e" : hover ? "#50422d" : "#302f2c");
      ctx.globalAlpha = b.disabled ? 0.43 : 1;
      traceChamferRect(ctx,x,y,bw,bh,7);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = hover ? ivory : b.primary ? "#f8d68e" : "#777269";
      ctx.lineWidth = hover ? 4 : 2;
      ctx.stroke();
      text(b.label, x+bw/2, y+bh/2, bw*0.92, Math.min(bh*0.55, b.label.length === 1 ? 52 : 37),
        b.primary ? "#20190f" : ivory);
      ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = ctx.createPattern(slateGrain().image, "repeat")!;
    ctx.fillRect(0,0,w,h);
    ctx.restore();
    if (versionStamp) text(versionStamp,w*0.80,h*0.946,w*0.34,20,this.hoveredStamp ? ivory : "#afa592",false,true);
    this.texture.needsUpdate = true;
  }
}
