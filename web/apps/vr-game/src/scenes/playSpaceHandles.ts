import * as THREE from "three";
import { normalizeYaw } from "../core/playArea.js";
import {
  clampCeilingHeight,
  DEFAULT_CEILING_HEIGHT,
  MIN_CEILING_HEIGHT,
  worldToLocalXZ,
  type FrameInput,
  type HandState,
  type IInteractable,
} from "../core/types.js";
import {
  buildCeilingHandleProp,
  buildMoveHandleProp,
  buildRotateHandleProp,
} from "../generators/props/interactive/floorHandles.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { intersectHorizontalPlane, intersectVerticalPlane } from "../input/interactionRouter.js";
import { THEME } from "../ui/theme.js";

export interface HandleCallbacks {
  readonly onPosePreview: (originOffsetX: number, originOffsetZ: number, rotationYaw: number) => void;
  readonly onPoseCommit: (originOffsetX: number, originOffsetZ: number, rotationYaw: number) => void;
  readonly onCeilingPreview?: (ceilingHeight: number) => void;
  readonly onCeilingCommit?: (ceilingHeight: number) => void;
  readonly onHoverTick?: () => void;
  readonly onSnapTick?: () => void;
}

const DEFAULT_SNAP_THRESHOLD_RAD = (6.5 * Math.PI) / 180; // soft 6.5-degree magnetic snap around cardinal 90° angles

/**
 * Pure magnetic snap helper for play-space rotation: softly snaps near 0°/90°/180°/270°
 * while allowing smooth free rotation at any intermediate room angle.
 */
export function applyMagneticAngleSnap(
  rawYaw: number,
  thresholdRad = DEFAULT_SNAP_THRESHOLD_RAD
): { yaw: number; snapped: boolean; snapIndex: number } {
  const norm = normalizeYaw(rawYaw);
  const halfPi = Math.PI / 2;
  const k = Math.round(norm / halfPi);
  const target = normalizeYaw(k * halfPi);
  const diff = Math.abs(normalizeYaw(norm - target));
  if (diff <= thresholdRad) {
    return { yaw: target, snapped: true, snapIndex: ((k % 4) + 4) % 4 };
  }
  return { yaw: norm, snapped: false, snapIndex: -1 };
}

/** Pure horizontal move projection helper for floor handle dragging. */
export function computeDragMove(
  hitX: number,
  hitZ: number,
  grabOffsetX: number,
  grabOffsetZ: number
): { x: number; z: number } {
  return {
    x: hitX - grabOffsetX,
    z: hitZ - grabOffsetZ,
  };
}

/** Pure rotation drag calculation around `(centerX, centerZ)` from a floor-plane hit point. */
export function computeDragRotate(
  hitX: number,
  hitZ: number,
  centerX: number,
  centerZ: number,
  startAngleOffset: number,
  snapThresholdRad = DEFAULT_SNAP_THRESHOLD_RAD
): { yaw: number; snapped: boolean; snapIndex: number } {
  const dx = hitX - centerX;
  const dz = hitZ - centerZ;
  if (dx * dx + dz * dz < 1e-4) {
    return applyMagneticAngleSnap(startAngleOffset, snapThresholdRad);
  }
  // Angle in Three.js Y-up right-handed coordinates: +Z local rotates to (+sin(yaw), +cos(yaw))
  const pointerAngle = Math.atan2(dx, dz);
  return applyMagneticAngleSnap(pointerAngle - startAngleOffset, snapThresholdRad);
}

/**
 * Clean, high-contrast 3D room-setup handles active in Lobby Adjust Mode:
 * 1. **Move Puck** (center floor compass + floor drag surface) — slides grid on `y = 0`
 * 2. **Rotate Arc** (front curved bar + opposing arrows) — rotates `rotationYaw` around center
 * 3. **Ceiling Canopy & Height Handle** — shows the max physical ceiling cap at `y = ceilingHeight`;
 *    adjust smoothly (no snapping) by raising a hand/controller above head level or laser-dragging.
 */
export class PlaySpaceHandles {
  readonly root = new THREE.Group();

  private readonly moveGroup = new THREE.Group();
  private readonly rotateGroup = new THREE.Group();
  private readonly ceilingGroup = new THREE.Group();
  private readonly ceilingCanopyGroup = new THREE.Group();
  private readonly compassTicksGroup = new THREE.Group();
  private readonly floorDragHitMesh: THREE.Mesh;

  private readonly moveBodyMat: THREE.MeshStandardMaterial;
  private readonly moveGlyphMat: THREE.MeshBasicMaterial;
  private readonly rotBodyMat: THREE.MeshStandardMaterial;
  private readonly rotGlyphMat: THREE.MeshBasicMaterial;
  private readonly ceilBodyMat: THREE.MeshStandardMaterial;
  private readonly ceilGlyphMat: THREE.MeshBasicMaterial;
  private readonly canopyLineMat: THREE.LineBasicMaterial;
  private readonly canopyPostMat: THREE.LineBasicMaterial;
  private readonly tickMat: THREE.LineBasicMaterial;
  private readonly hitMat: THREE.MeshBasicMaterial;

  private readonly interactables: IInteractable[];
  private callbacks: HandleCallbacks | null = null;

  private originX = 0;
  private originZ = 0;
  private yaw = 0;
  private gridHalfWidth = 1.25;
  private gridHalfDepth = 1.25;
  private ceilingHeight = DEFAULT_CEILING_HEIGHT;
  private lastHeadY = 1.62;

  private dragGrabOffsetX = 0;
  private dragGrabOffsetZ = 0;
  private dragRotStartAngleOffset = 0;
  private dragCeilStartOffsetY = 0;
  private readonly dragCeilNormalXZ = { x: 0, z: 1 };
  private readonly dragCeilPlanePt = new THREE.Vector3();
  private lastSnapIndex = -1;
  private moveHovered = false;
  private moveActive = false;
  private rotHovered = false;
  private rotActive = false;
  private ceilHovered = false;
  private ceilActive = false;
  private overheadTouchSide: "left" | "right" | null = null;
  private overheadTouchMode: "grab" | "push" | null = null;
  private overheadTouchDirty = false;
  private overheadHandNear = false;
  private pulseTime = 0;

  private readonly tempHit = new THREE.Vector3();

  constructor() {
    this.root.name = "playspace_handles_root";
    this.root.visible = false;

    const moveProp = buildMoveHandleProp({} as MaterialLibrary);
    this.moveGroup.add(moveProp.root);
    this.moveBodyMat = moveProp.sockets.brassMat;
    this.moveGlyphMat = moveProp.sockets.glowMat;
    this.root.add(this.moveGroup);

    this.tickMat = new THREE.LineBasicMaterial({
      color: THEME.hex.handleGlyphIdle,
      transparent: true,
      opacity: 0.42,
      fog: false,
    });
    this.canopyLineMat = new THREE.LineBasicMaterial({
      color: THEME.hex.handleGlyphIdle,
      transparent: true,
      opacity: 0.56,
      fog: false,
    });
    this.canopyPostMat = new THREE.LineBasicMaterial({
      color: THEME.hex.handleGlyphIdle,
      transparent: true,
      opacity: 0.24,
      fog: false,
    });
    this.hitMat = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
      fog: false,
    });

    // Invisible floor drag surface covering the grid footprint so dragging anywhere on the floor slides smoothly
    this.floorDragHitMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), this.hitMat);
    this.floorDragHitMesh.rotation.x = -Math.PI / 2;
    this.floorDragHitMesh.position.y = 0.014;
    this.root.add(this.floorDragHitMesh);

    const rotProp = buildRotateHandleProp({} as MaterialLibrary);
    this.rotateGroup.add(rotProp.root);
    this.rotBodyMat = rotProp.sockets.brassMat;
    this.rotGlyphMat = rotProp.sockets.glowMat;
    this.root.add(this.rotateGroup);

    const ceilProp = buildCeilingHandleProp({} as MaterialLibrary);
    this.ceilingGroup.add(ceilProp.root);
    this.ceilBodyMat = ceilProp.sockets.brassMat;
    this.ceilGlyphMat = ceilProp.sockets.glowMat;
    this.root.add(this.ceilingGroup);

    this.root.add(this.ceilingCanopyGroup);

    // Subtle 15-degree compass ticks visible while hovering/dragging rotation
    this.compassTicksGroup.visible = false;
    this.root.add(this.compassTicksGroup);

    // Register interactables for PointerInteractionRouter
    const makeMoveInteractable = (id: string, mesh: THREE.Object3D): IInteractable => ({
      id,
      label: "Move Play Space",
      mesh,
      onHover: (hovering) => {
        if (hovering && !this.moveHovered) this.callbacks?.onHoverTick?.();
        this.moveHovered = hovering;
        this.refreshHighlight();
      },
      onPress: (raycaster) => {
        const hit = intersectHorizontalPlane(raycaster, 0, this.tempHit);
        if (!hit) return;
        this.moveActive = true;
        this.dragGrabOffsetX = hit.x - this.originX;
        this.dragGrabOffsetZ = hit.z - this.originZ;
        this.refreshHighlight();
      },
      onDrag: (raycaster) => {
        const hit = intersectHorizontalPlane(raycaster, 0, this.tempHit);
        if (!hit) return;
        const next = computeDragMove(hit.x, hit.z, this.dragGrabOffsetX, this.dragGrabOffsetZ);
        this.originX = next.x;
        this.originZ = next.z;
        this.syncTransformOnly();
        this.callbacks?.onPosePreview(this.originX, this.originZ, this.yaw);
      },
      onRelease: () => {
        if (!this.moveActive) return;
        this.moveActive = false;
        this.refreshHighlight();
        this.callbacks?.onPoseCommit(this.originX, this.originZ, this.yaw);
      },
    });

    const rotInteractable: IInteractable = {
      id: "playspace_handle_rotate",
      label: "Rotate Play Space",
      mesh: this.rotateGroup,
      onHover: (hovering) => {
        if (hovering && !this.rotHovered) this.callbacks?.onHoverTick?.();
        this.rotHovered = hovering;
        this.refreshHighlight();
      },
      onPress: (raycaster) => {
        const hit = intersectHorizontalPlane(raycaster, 0, this.tempHit);
        if (!hit) return;
        this.rotActive = true;
        const pointerAngle = Math.atan2(hit.x - this.originX, hit.z - this.originZ);
        this.dragRotStartAngleOffset = normalizeYaw(pointerAngle - this.yaw);
        this.lastSnapIndex = applyMagneticAngleSnap(this.yaw).snapIndex;
        this.refreshHighlight();
      },
      onDrag: (raycaster) => {
        const hit = intersectHorizontalPlane(raycaster, 0, this.tempHit);
        if (!hit) return;
        const next = computeDragRotate(
          hit.x,
          hit.z,
          this.originX,
          this.originZ,
          this.dragRotStartAngleOffset
        );
        if (next.snapped && next.snapIndex !== this.lastSnapIndex) {
          this.callbacks?.onSnapTick?.();
        }
        this.lastSnapIndex = next.snapIndex;
        this.yaw = next.yaw;
        this.syncTransformOnly();
        this.callbacks?.onPosePreview(this.originX, this.originZ, this.yaw);
      },
      onRelease: () => {
        if (!this.rotActive) return;
        this.rotActive = false;
        this.refreshHighlight();
        this.callbacks?.onPoseCommit(this.originX, this.originZ, this.yaw);
      },
    };

    const ceilInteractable: IInteractable = {
      id: "playspace_handle_ceiling",
      label: "Adjust Ceiling Height",
      mesh: this.ceilingGroup,
      onHover: (hovering) => {
        if (hovering && !this.ceilHovered) this.callbacks?.onHoverTick?.();
        this.ceilHovered = hovering;
        this.refreshHighlight();
      },
      onPress: (raycaster) => {
        this.dragCeilPlanePt.set(this.originX, this.ceilingHeight, this.originZ);
        const nx = raycaster.ray.origin.x - this.originX;
        const nz = raycaster.ray.origin.z - this.originZ;
        const len = Math.hypot(nx, nz);
        this.dragCeilNormalXZ.x = len > 1e-3 ? nx / len : 0;
        this.dragCeilNormalXZ.z = len > 1e-3 ? nz / len : 1;
        const hit = intersectVerticalPlane(raycaster, this.dragCeilPlanePt, this.dragCeilNormalXZ, this.tempHit);
        if (!hit) return;
        this.ceilActive = true;
        this.dragCeilStartOffsetY = hit.y - this.ceilingHeight;
        this.refreshHighlight();
      },
      onDrag: (raycaster) => {
        const hit = intersectVerticalPlane(raycaster, this.dragCeilPlanePt, this.dragCeilNormalXZ, this.tempHit);
        if (!hit) return;
        const minSafeY = Math.max(MIN_CEILING_HEIGHT, this.lastHeadY + 0.14);
        const nextH = clampCeilingHeight(hit.y - this.dragCeilStartOffsetY, minSafeY);
        if (Math.abs(nextH - this.ceilingHeight) >= 0.005) {
          this.ceilingHeight = nextH;
          this.syncCeilingVisuals();
          this.callbacks?.onCeilingPreview?.(this.ceilingHeight);
        }
      },
      onRelease: () => {
        if (!this.ceilActive) return;
        this.ceilActive = false;
        this.refreshHighlight();
        this.callbacks?.onCeilingCommit?.(this.ceilingHeight);
      },
    };

    this.interactables = [
      makeMoveInteractable("playspace_handle_move", this.moveGroup),
      rotInteractable,
      ceilInteractable,
      makeMoveInteractable("playspace_handle_floor_drag", this.floorDragHitMesh),
    ];
  }

  setCallbacks(cb: HandleCallbacks): void {
    this.callbacks = cb;
  }

  getInteractables(): readonly IInteractable[] {
    return this.interactables;
  }

  setVisible(visible: boolean): void {
    this.root.visible = visible;
    if (!visible) {
      this.moveHovered = false;
      this.moveActive = false;
      this.rotHovered = false;
      this.rotActive = false;
      this.ceilHovered = false;
      this.ceilActive = false;
      this.overheadTouchSide = null;
      this.overheadTouchMode = null;
      this.overheadTouchDirty = false;
      this.overheadHandNear = false;
      this.refreshHighlight();
    }
  }

  isDragging(): boolean {
    return this.moveActive || this.rotActive || this.ceilActive || this.overheadTouchSide !== null;
  }

  /** Sync handle footprint, ceiling canopy & world pose when grid dimensions or saved pose change. */
  syncLayout(
    widthTiles: number,
    heightTiles: number,
    tileSize: number,
    originOffsetX: number,
    originOffsetZ: number,
    rotationYaw: number,
    ceilingHeight = this.ceilingHeight
  ): void {
    this.originX = originOffsetX;
    this.originZ = originOffsetZ;
    this.yaw = normalizeYaw(rotationYaw);
    this.ceilingHeight = clampCeilingHeight(ceilingHeight);

    const wMeters = widthTiles * tileSize;
    const dMeters = heightTiles * tileSize;
    this.gridHalfWidth = wMeters * 0.5;
    this.gridHalfDepth = dMeters * 0.5;

    // Resize floor drag hit surface to match grid footprint
    this.floorDragHitMesh.geometry.dispose();
    this.floorDragHitMesh.geometry = new THREE.PlaneGeometry(wMeters, dMeters);

    // Position rotation arc comfortably outside the front (+Z) grid perimeter
    const rotDist = this.gridHalfDepth + Math.max(0.26, tileSize * 0.45);
    this.rotateGroup.position.set(0, 0, rotDist);

    // Rebuild 15-degree compass tick ring & overhead ceiling canopy
    this.rebuildCompassTicks(rotDist);
    this.syncCeilingVisuals();
    this.syncTransformOnly();
  }

  /**
   * Direct smooth continuous overhead ceiling fit (zero snapping):
   * - Raise either tracked hand or controller above head level (`headY + 0.14 m`) inside the play area:
   *   - Holding grip or pinch smoothly tracks `hand.y` both UP and DOWN; releasing locks the exact height.
   *   - Even with an open hand (no buttons), pushing upward past the canopy smoothly lifts it to your ceiling.
   */
  updateOverheadTouch(input: FrameInput): void {
    this.lastHeadY = input.headPos.y;
    if (!this.root.visible || this.moveActive || this.rotActive || this.ceilActive) return;

    const headY = input.headPos.y;
    const minSafeY = Math.max(MIN_CEILING_HEIGHT, headY + 0.14);
    const hands: readonly { side: "left" | "right"; pos: THREE.Vector3 | null; state?: HandState }[] = [
      { side: "left", pos: input.leftHand?.pos ?? input.leftHandPos, state: input.leftHand },
      { side: "right", pos: input.rightHand?.pos ?? input.rightHandPos, state: input.rightHand },
    ];

    const isInsideHoriz = (p: THREE.Vector3): boolean => {
      const { lx, lz } = worldToLocalXZ(p.x, p.z, this.originX, this.originZ, this.yaw);
      return Math.abs(lx) <= this.gridHalfWidth + 0.45 && Math.abs(lz) <= this.gridHalfDepth + 0.45;
    };

    let anyOverhead = false;
    for (const h of hands) {
      if (h.pos && h.pos.y > headY + 0.12 && isInsideHoriz(h.pos)) anyOverhead = true;
    }

    if (this.overheadTouchSide !== null) {
      const active = hands.find((h) => h.side === this.overheadTouchSide);
      const pos = active?.pos ?? null;
      const pressing = Boolean(active?.state?.gripDown || active?.state?.triggerDown);
      const stillValid =
        pos !== null &&
        pos.y > headY + 0.12 &&
        isInsideHoriz(pos) &&
        (this.overheadTouchMode === "grab" ? pressing : pos.y >= this.ceilingHeight - 0.03);

      if (!stillValid) {
        const commit = this.overheadTouchDirty;
        this.overheadTouchSide = null;
        this.overheadTouchMode = null;
        this.overheadTouchDirty = false;
        this.overheadHandNear = anyOverhead;
        this.refreshHighlight();
        if (commit) this.callbacks?.onCeilingCommit?.(this.ceilingHeight);
        return;
      }

      const targetY = this.overheadTouchMode === "push" ? Math.max(this.ceilingHeight, pos.y) : pos.y;
      const nextH = clampCeilingHeight(targetY, minSafeY);
      if (Math.abs(nextH - this.ceilingHeight) >= 0.005) {
        this.ceilingHeight = nextH;
        this.overheadTouchDirty = true;
        this.syncCeilingVisuals();
        this.callbacks?.onCeilingPreview?.(this.ceilingHeight);
      }
      return;
    }

    // Check for fresh engagement from either overhead hand
    for (const h of hands) {
      if (!h.pos || h.pos.y <= headY + 0.14 || !isInsideHoriz(h.pos)) continue;
      const pressing = Boolean(h.state?.gripDown || h.state?.triggerDown);
      if (pressing) {
        this.overheadTouchSide = h.side;
        this.overheadTouchMode = "grab";
        const nextH = clampCeilingHeight(h.pos.y, minSafeY);
        this.overheadTouchDirty = Math.abs(nextH - this.ceilingHeight) >= 0.005;
        this.ceilingHeight = nextH;
        this.syncCeilingVisuals();
        this.callbacks?.onCeilingPreview?.(this.ceilingHeight);
        this.refreshHighlight();
        return;
      }
      if (h.pos.y >= this.ceilingHeight - 0.015) {
        this.overheadTouchSide = h.side;
        this.overheadTouchMode = "push";
        const nextH = clampCeilingHeight(h.pos.y, minSafeY);
        this.overheadTouchDirty = Math.abs(nextH - this.ceilingHeight) >= 0.005;
        this.ceilingHeight = nextH;
        this.syncCeilingVisuals();
        this.callbacks?.onCeilingPreview?.(this.ceilingHeight);
        this.refreshHighlight();
        return;
      }
    }

    if (anyOverhead !== this.overheadHandNear) {
      this.overheadHandNear = anyOverhead;
      this.refreshHighlight();
    }
  }

  /** Subtle breathing motion when handles are visible in Adjust Mode. */
  update(dt: number): void {
    if (!this.root.visible) return;
    this.pulseTime += dt;
    const bob = Math.sin(this.pulseTime * 2.4) * 0.004;
    this.moveGroup.position.y = this.moveActive ? 0.01 : bob;
    this.rotateGroup.position.y = this.rotActive ? 0.01 : -bob;
  }

  private syncTransformOnly(): void {
    this.root.position.set(this.originX, 0, this.originZ);
    this.root.rotation.y = this.yaw;
  }

  private syncCeilingVisuals(): void {
    this.ceilingGroup.position.set(0, this.ceilingHeight, 0);
    while (this.ceilingCanopyGroup.children.length > 0) {
      const c = this.ceilingCanopyGroup.children.pop()!;
      if (c instanceof THREE.Line || c instanceof THREE.LineSegments) {
        c.geometry.dispose();
      }
    }
    const hw = this.gridHalfWidth + 0.006;
    const hd = this.gridHalfDepth + 0.006;
    const y = this.ceilingHeight;

    // Overhead ceiling perimeter frame + subtle diagonal cross-hair to center puck
    const ringPts = [
      new THREE.Vector3(-hw, y, -hd),
      new THREE.Vector3(hw, y, -hd),
      new THREE.Vector3(hw, y, hd),
      new THREE.Vector3(-hw, y, hd),
      new THREE.Vector3(-hw, y, -hd),
    ];
    this.ceilingCanopyGroup.add(
      new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), this.canopyLineMat)
    );

    // 4 faint vertical corner posts + subtle crossbars into the ceiling center handle
    const postPts: THREE.Vector3[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        postPts.push(new THREE.Vector3(sx * hw, 0.014, sz * hd), new THREE.Vector3(sx * hw, y, sz * hd));
      }
    }
    postPts.push(
      new THREE.Vector3(-hw, y, 0), new THREE.Vector3(-0.13, y, 0),
      new THREE.Vector3(0.13, y, 0), new THREE.Vector3(hw, y, 0),
      new THREE.Vector3(0, y, -hd), new THREE.Vector3(0, y, -0.13),
      new THREE.Vector3(0, y, 0.13), new THREE.Vector3(0, y, hd)
    );
    this.ceilingCanopyGroup.add(
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(postPts), this.canopyPostMat)
    );
  }

  private refreshHighlight(): void {
    const apply = (
      body: THREE.MeshStandardMaterial,
      glyph: THREE.MeshBasicMaterial,
      hovered: boolean,
      active: boolean
    ) => {
      body.color.setHex(active ? THEME.hex.handleActive : hovered ? THEME.hex.handleHover : THEME.hex.handleIdle);
      body.emissiveIntensity = active ? 0.24 : hovered ? 0.12 : 0.04;
      glyph.color.setHex(
        active ? THEME.hex.handleGlyphActive : hovered ? THEME.hex.handleGlyphHover : THEME.hex.handleGlyphIdle
      );
      glyph.opacity = active ? 1.0 : hovered ? 0.96 : 0.88;
    };

    apply(this.moveBodyMat, this.moveGlyphMat, this.moveHovered, this.moveActive);
    apply(this.rotBodyMat, this.rotGlyphMat, this.rotHovered, this.rotActive);

    const ceilActive = this.ceilActive || this.overheadTouchSide !== null;
    const ceilHover = this.ceilHovered || this.overheadHandNear;
    apply(this.ceilBodyMat, this.ceilGlyphMat, ceilHover, ceilActive);

    this.canopyLineMat.color.setHex(
      ceilActive ? THEME.hex.handleGlyphActive : ceilHover ? THEME.hex.handleGlyphHover : THEME.hex.handleGlyphIdle
    );
    this.canopyLineMat.opacity = ceilActive ? 0.95 : ceilHover ? 0.78 : 0.52;
    this.canopyPostMat.opacity = ceilActive ? 0.5 : ceilHover ? 0.34 : 0.2;

    this.compassTicksGroup.visible = this.rotHovered || this.rotActive;
    this.tickMat.opacity = this.rotActive ? 0.75 : 0.42;
  }

  private rebuildCompassTicks(radius: number): void {
    while (this.compassTicksGroup.children.length > 0) {
      const c = this.compassTicksGroup.children.pop()!;
      if (c instanceof THREE.Line || c instanceof THREE.LineSegments) {
        c.geometry.dispose();
      }
    }
    const pts: THREE.Vector3[] = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const major = deg % 90 === 0;
      const r0 = radius - (major ? 0.09 : 0.045);
      const r1 = radius + (major ? 0.05 : 0.025);
      pts.push(
        new THREE.Vector3(Math.sin(rad) * r0, 0.022, Math.cos(rad) * r0),
        new THREE.Vector3(Math.sin(rad) * r1, 0.022, Math.cos(rad) * r1)
      );
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    this.compassTicksGroup.add(new THREE.LineSegments(geo, this.tickMat));
  }
}
