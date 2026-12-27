import * as THREE from "three";
import { normalizeYaw } from "../core/playArea.js";
import type { IInteractable } from "../core/types.js";
import {
  buildMoveHandleProp,
  buildRotateHandleProp,
} from "../generators/props/interactive/floorHandles.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { intersectHorizontalPlane } from "../input/interactionRouter.js";
import { THEME } from "../ui/theme.js";

export interface HandleCallbacks {
  readonly onPosePreview: (originOffsetX: number, originOffsetZ: number, rotationYaw: number) => void;
  readonly onPoseCommit: (originOffsetX: number, originOffsetZ: number, rotationYaw: number) => void;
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
 * Two unmistakable, Demeo-inspired 3D floor alignment handles active in Lobby Adjust Mode:
 * 1. **Move Medallion** (center compass puck + subtle floor drag surface) — slides grid on `y = 0`
 * 2. **Rotation Compass Handle** (front brass arc + orb) — rotates `rotationYaw` around center
 *
 * Works identically via far-field VR controller laser drag (no bending down) and Desktop mouse drag.
 */
export class PlaySpaceHandles {
  readonly root = new THREE.Group();

  private readonly moveGroup = new THREE.Group();
  private readonly rotateGroup = new THREE.Group();
  private readonly compassTicksGroup = new THREE.Group();
  private readonly floorDragHitMesh: THREE.Mesh;

  private readonly moveBrassMat: THREE.MeshStandardMaterial;
  private readonly moveGlowMat: THREE.MeshBasicMaterial;
  private readonly rotBrassMat: THREE.MeshStandardMaterial;
  private readonly rotGlowMat: THREE.MeshBasicMaterial;
  private readonly tickMat: THREE.LineBasicMaterial;
  private readonly hitMat: THREE.MeshBasicMaterial;

  private readonly interactables: IInteractable[];
  private callbacks: HandleCallbacks | null = null;

  private originX = 0;
  private originZ = 0;
  private yaw = 0;
  private gridHalfDepth = 1.25;

  private dragGrabOffsetX = 0;
  private dragGrabOffsetZ = 0;
  private dragRotStartAngleOffset = 0;
  private lastSnapIndex = -1;
  private moveHovered = false;
  private moveActive = false;
  private rotHovered = false;
  private rotActive = false;
  private pulseTime = 0;

  private readonly tempHit = new THREE.Vector3();

  constructor() {
    this.root.name = "playspace_handles_root";
    this.root.visible = false;

    const moveProp = buildMoveHandleProp({} as MaterialLibrary);
    this.moveGroup.add(moveProp.root);
    this.moveBrassMat = moveProp.sockets.brassMat;
    this.moveGlowMat = moveProp.sockets.glowMat;
    this.root.add(this.moveGroup);

    this.tickMat = new THREE.LineBasicMaterial({
      color: THEME.hex.brassBright,
      transparent: true,
      opacity: 0.45,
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
    this.rotBrassMat = rotProp.sockets.brassMat;
    this.rotGlowMat = rotProp.sockets.glowMat;
    this.root.add(this.rotateGroup);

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

    this.interactables = [
      makeMoveInteractable("playspace_handle_move", this.moveGroup),
      rotInteractable,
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
      this.refreshHighlight();
    }
  }

  isDragging(): boolean {
    return this.moveActive || this.rotActive;
  }

  /** Sync handle footprint & world pose when grid dimensions or saved pose change. */
  syncLayout(
    widthTiles: number,
    heightTiles: number,
    tileSize: number,
    originOffsetX: number,
    originOffsetZ: number,
    rotationYaw: number
  ): void {
    this.originX = originOffsetX;
    this.originZ = originOffsetZ;
    this.yaw = normalizeYaw(rotationYaw);

    const wMeters = widthTiles * tileSize;
    const dMeters = heightTiles * tileSize;
    this.gridHalfDepth = dMeters * 0.5;

    // Resize floor drag hit surface to match grid footprint
    this.floorDragHitMesh.geometry.dispose();
    this.floorDragHitMesh.geometry = new THREE.PlaneGeometry(wMeters, dMeters);

    // Position rotation compass handle comfortably outside the front (+Z) grid perimeter
    const rotDist = this.gridHalfDepth + Math.max(0.26, tileSize * 0.45);
    this.rotateGroup.position.set(0, 0, rotDist);

    // Rebuild 15-degree compass tick ring matching outer handle radius
    this.rebuildCompassTicks(rotDist);
    this.syncTransformOnly();
  }

  /** Gentle breathing animation when handles are visible in Adjust Mode. */
  update(dt: number): void {
    if (!this.root.visible) return;
    this.pulseTime += dt;
    const bob = Math.sin(this.pulseTime * 2.8) * 0.008;
    this.moveGroup.position.y = this.moveActive ? 0.02 : bob;
    this.rotateGroup.position.y = this.rotActive ? 0.02 : -bob;
  }

  private syncTransformOnly(): void {
    this.root.position.set(this.originX, 0, this.originZ);
    this.root.rotation.y = this.yaw;
  }

  private refreshHighlight(): void {
    const moveColor = this.moveActive
      ? THEME.hex.handleActive
      : this.moveHovered
        ? THEME.hex.handleHover
        : THEME.hex.handleIdle;
    this.moveBrassMat.color.setHex(moveColor);
    this.moveBrassMat.emissiveIntensity = this.moveActive ? 0.48 : this.moveHovered ? 0.30 : 0.14;
    this.moveGlowMat.opacity = this.moveActive ? 0.95 : this.moveHovered ? 0.85 : 0.55;

    const rotColor = this.rotActive
      ? THEME.hex.handleActive
      : this.rotHovered
        ? THEME.hex.handleHover
        : THEME.hex.handleIdle;
    this.rotBrassMat.color.setHex(rotColor);
    this.rotBrassMat.emissiveIntensity = this.rotActive ? 0.52 : this.rotHovered ? 0.32 : 0.16;
    this.rotGlowMat.opacity = this.rotActive ? 0.95 : this.rotHovered ? 0.85 : 0.60;

    this.compassTicksGroup.visible = this.rotHovered || this.rotActive;
    this.tickMat.opacity = this.rotActive ? 0.72 : 0.38;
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
