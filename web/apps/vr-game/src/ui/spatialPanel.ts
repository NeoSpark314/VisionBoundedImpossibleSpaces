import * as THREE from "three";
import { THEME } from "./theme.js";

export type PanelButtonVariant = "default" | "primary" | "subtle" | "accent";

export interface PanelButtonSpec {
  readonly id: string;
  readonly label: string;
  readonly x: number; // normalized 0..1 on canvas
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly primary?: boolean;
  readonly variant?: PanelButtonVariant;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export interface PanelButtonRowItem {
  readonly id: string;
  readonly label: string;
  /** Relative horizontal flex weight inside the row (defaults to 1). */
  readonly weight?: number;
  readonly primary?: boolean;
  readonly variant?: PanelButtonVariant;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

export interface PanelButtonRowSpec {
  readonly height?: number;
  readonly items: readonly PanelButtonRowItem[];
}

export interface PanelStatusBadge {
  readonly text: string;
  readonly tone: "ready" | "warn" | "neutral";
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
        out.push({
          id: item.id,
          label: item.label,
          x: curX,
          y: curY,
          w: bw,
          h: rh,
          primary: item.primary,
          variant: item.variant,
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
  readonly statusBadge?: PanelStatusBadge;
  readonly lines: readonly string[];
  readonly monospaceLines?: boolean;
  readonly centerHeader?: boolean;
  readonly buttons: readonly PanelButtonSpec[];
  /** Subtle version stamp in bottom-right frame margin (triple-tappable for Dev Drawer). */
  readonly versionStamp?: string;
  readonly onVersionStampTap?: () => void;
}

export interface PanelRayResult {
  readonly hit: boolean;
  readonly activated: boolean;
  readonly distance: number;
  readonly hoveredButtonId: string | null;
}

/** Draw a chamfered octagonal plaque path (Demeo-inspired carved stone & brass look). */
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

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * Unified 3D Spatial UI Plaque working identically in WebXR (right controller laser)
 * and Desktop mode (mouse raycast). Styled as a carved dark-stone & antique-brass
 * tabletop card with embossed corner rivets, soft lantern warmth, and high passthrough legibility.
 */
export class SpatialPanel {
  readonly mesh: THREE.Mesh;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private content: PanelRenderContent = { title: "", lines: [], buttons: [] };
  private hoveredButtonId: string | null = null;
  private hoveredStamp = false;
  private readonly cw: number;
  private readonly ch: number;
  private onHoverChange: ((hovering: boolean) => void) | null = null;

  constructor(
    widthMeters = 0.86,
    heightMeters = 0.56,
    alwaysOnTop = false,
    canvasWidth = 768,
    canvasHeight = 520
  ) {
    this.cw = canvasWidth;
    this.ch = canvasHeight;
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
      opacity: 0.98,
      fog: false,
      depthTest: !alwaysOnTop,
      depthWrite: !alwaysOnTop,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = "spatial_ui_panel";
    if (alwaysOnTop) {
      this.mesh.renderOrder = 990;
    }

    // Solid warm obsidian backing plate so walking behind a panel in VR never shows mirrored backwards text
    const backGeo = new THREE.PlaneGeometry(widthMeters * 0.985, heightMeters * 0.985);
    backGeo.rotateY(Math.PI);
    const backMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.panelBack,
      side: THREE.FrontSide,
      transparent: true,
      opacity: 0.94,
      fog: false,
      depthTest: !alwaysOnTop,
      depthWrite: !alwaysOnTop,
    });
    const backMesh = new THREE.Mesh(backGeo, backMat);
    backMesh.position.z = -0.005;
    if (alwaysOnTop) backMesh.renderOrder = 989;
    this.mesh.add(backMesh);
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
      if (nx >= btn.x && nx <= btn.x + btn.w && ny >= btn.y && ny <= btn.y + btn.h) {
        found = btn;
        break;
      }
    }

    // Subtle generous hotspot in bottom-right frame margin for hidden version stamp triple-tap
    const overStamp =
      !found &&
      Boolean(this.content.versionStamp && this.content.onVersionStampTap) &&
      nx >= 0.80 &&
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
      if (found && !found.disabled) {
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
    const W = this.cw;
    const H = this.ch;
    const c = THEME.css;

    ctx.clearRect(0, 0, W, H);

    // 1. Chamfered carved dark-obsidian stone plaque background
    const pad = 6;
    const chamfer = 22;
    traceChamferRect(ctx, pad, pad, W - pad * 2, H - pad * 2, chamfer);

    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, "rgba(33, 27, 23, 0.96)");
    bgGrad.addColorStop(0.55, "rgba(22, 18, 15, 0.97)");
    bgGrad.addColorStop(1, "rgba(16, 13, 11, 0.98)");
    ctx.fillStyle = bgGrad;
    ctx.fill();

    // Subtle warm lantern glow from top-center
    const glow = ctx.createRadialGradient(W * 0.5, 42, 10, W * 0.5, 80, W * 0.58);
    glow.addColorStop(0, "rgba(232, 180, 96, 0.13)");
    glow.addColorStop(1, "rgba(232, 180, 96, 0.0)");
    ctx.save();
    ctx.clip();
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Outer antique-brass rim
    traceChamferRect(ctx, pad, pad, W - pad * 2, H - pad * 2, chamfer);
    ctx.strokeStyle = c.brass;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Delicate inner filigree inset border
    traceChamferRect(ctx, pad + 9, pad + 9, W - (pad + 9) * 2, H - (pad + 9) * 2, chamfer - 6);
    ctx.strokeStyle = "rgba(200, 155, 75, 0.30)";
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Four embossed brass corner studs
    const studInset = 24;
    const studs: readonly [number, number][] = [
      [studInset, studInset],
      [W - studInset, studInset],
      [studInset, H - studInset],
      [W - studInset, H - studInset],
    ];
    for (const [sx, sy] of studs) {
      ctx.beginPath();
      ctx.arc(sx, sy, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = c.brass;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx - 1, sy - 1, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = c.brassBright;
      ctx.fill();
    }

    // 2. Header (carved serif title + optional subtitle + ornamental rule)
    const centered = Boolean(this.content.centerHeader);
    const tx = centered ? W * 0.5 : 42;
    ctx.textAlign = centered ? "center" : "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = c.inkPrimary;
    ctx.font = W < 620 ? THEME.font.displayCompact : THEME.font.display;
    ctx.fillText(this.content.title, tx, 28, W - 84);

    let cursorY = 74;
    if (this.content.subtitle) {
      ctx.fillStyle = c.inkSecondary;
      ctx.font = THEME.font.subtitle;
      ctx.fillText(this.content.subtitle, tx, cursorY, W - 84);
      cursorY += 28;
    }

    // Ornamental brass divider with center diamond
    const ruleY = cursorY + 8;
    const ruleGrad = ctx.createLinearGradient(42, ruleY, W - 42, ruleY);
    ruleGrad.addColorStop(0, "rgba(200, 155, 75, 0.08)");
    ruleGrad.addColorStop(0.5, "rgba(200, 155, 75, 0.62)");
    ruleGrad.addColorStop(1, "rgba(200, 155, 75, 0.08)");
    ctx.strokeStyle = ruleGrad;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(42, ruleY);
    ctx.lineTo(W - 42, ruleY);
    ctx.stroke();

    ctx.fillStyle = c.brass;
    ctx.beginPath();
    ctx.moveTo(W * 0.5, ruleY - 4);
    ctx.lineTo(W * 0.5 + 5, ruleY);
    ctx.lineTo(W * 0.5, ruleY + 4);
    ctx.lineTo(W * 0.5 - 5, ruleY);
    ctx.closePath();
    ctx.fill();

    let bodyY = ruleY + 18;

    // 3. Optional Status Pill Badge (clean player-facing status)
    if (this.content.statusBadge) {
      const badge = this.content.statusBadge;
      const pillH = 38;
      const pillW = Math.min(W - 88, Math.max(260, badge.text.length * 11.5 + 48));
      const pillX = centered ? (W - pillW) * 0.5 : 42;
      traceRoundedRect(ctx, pillX, bodyY, pillW, pillH, 19);
      ctx.fillStyle =
        badge.tone === "ready" ? c.readyBg : badge.tone === "warn" ? c.warnBg : c.neutralBg;
      ctx.fill();
      ctx.strokeStyle =
        badge.tone === "ready" ? c.readyBorder : badge.tone === "warn" ? c.warnBorder : c.neutralBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle =
        badge.tone === "ready" ? c.readyText : badge.tone === "warn" ? c.warnText : c.neutralText;
      ctx.font = '600 18px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(badge.text, pillX + pillW * 0.5, bodyY + pillH * 0.5, pillW - 24);
      bodyY += pillH + 14;
    }

    // 4. Body Lines
    ctx.textAlign = centered ? "center" : "left";
    ctx.textBaseline = "top";
    ctx.font = this.content.monospaceLines ? THEME.font.mono : THEME.font.body;
    const lineStep = this.content.monospaceLines ? 26 : 29;
    for (const line of this.content.lines) {
      const isWarn = line.startsWith("!");
      ctx.fillStyle = isWarn ? c.warnText : c.inkSecondary;
      ctx.fillText(line.replace(/^!\s*/, ""), tx, bodyY, W - 84);
      bodyY += lineStep;
    }

    // 5. Tactile Beveled Buttons
    for (const btn of this.content.buttons) {
      const bx = btn.x * W;
      const by = btn.y * H;
      const bw = btn.w * W;
      const bh = btn.h * H;
      const isHover = btn.id === this.hoveredButtonId;
      const variant: PanelButtonVariant = btn.variant ?? (btn.primary ? "primary" : "default");

      traceRoundedRect(ctx, bx, by, bw, bh, 8);

      if (btn.disabled) {
        ctx.fillStyle = c.surfaceDisabled;
        ctx.fill();
        ctx.strokeStyle = "rgba(130, 120, 108, 0.28)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (variant === "primary") {
        const g = ctx.createLinearGradient(bx, by, bx, by + bh);
        g.addColorStop(0, isHover ? c.goldHoverTop : c.goldFillTop);
        g.addColorStop(1, isHover ? c.goldHoverBottom : c.goldFillBottom);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = isHover ? "#fff0c9" : c.brassBright;
        ctx.lineWidth = isHover ? 2.5 : 2;
        ctx.stroke();
      } else if (variant === "subtle") {
        ctx.fillStyle = isHover ? "rgba(200, 155, 75, 0.20)" : "rgba(28, 23, 19, 0.72)";
        ctx.fill();
        ctx.strokeStyle = isHover ? c.brassBright : "rgba(200, 155, 75, 0.34)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (variant === "accent") {
        ctx.fillStyle = isHover ? "rgba(194, 82, 66, 0.34)" : "rgba(122, 48, 38, 0.30)";
        ctx.fill();
        ctx.strokeStyle = isHover ? "#f2a082" : "rgba(200, 110, 88, 0.55)";
        ctx.lineWidth = 1.75;
        ctx.stroke();
      } else {
        ctx.fillStyle = isHover ? c.surfaceRaisedHover : c.surfaceRaised;
        ctx.fill();
        ctx.strokeStyle = isHover ? c.brassBright : c.brassDim;
        ctx.lineWidth = isHover ? 2.2 : 1.6;
        ctx.stroke();
      }

      // Subtle inner top bevel sheen on enabled buttons
      if (!btn.disabled) {
        ctx.strokeStyle =
          variant === "primary" ? "rgba(255, 245, 214, 0.35)" : "rgba(244, 236, 220, 0.08)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(bx + 8, by + 2.5);
        ctx.lineTo(bx + bw - 8, by + 2.5);
        ctx.stroke();
      }

      ctx.fillStyle = btn.disabled
        ? c.inkMuted
        : variant === "primary"
          ? c.inkDark
          : c.inkPrimary;
      ctx.font = variant === "primary" ? THEME.font.buttonPrimary : THEME.font.button;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(btn.label, bx + bw * 0.5, by + bh * 0.5 + 1, Math.max(20, bw - 18));
    }

    // 6. Quiet Bottom-Right Version Stamp (triple-tap target for hidden Dev Drawer)
    if (this.content.versionStamp) {
      ctx.textAlign = "right";
      ctx.textBaseline = "bottom";
      ctx.font = THEME.font.stamp;
      ctx.fillStyle = this.hoveredStamp ? c.brass : "rgba(184, 171, 150, 0.34)";
      ctx.fillText(this.content.versionStamp, W - 36, H - 15);
    }

    this.texture.needsUpdate = true;
  }
}
