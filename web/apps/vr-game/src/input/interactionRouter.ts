import * as THREE from "three";
import type { FrameInput, IInteractable } from "../core/types.js";

/**
 * Unified 3D ray/pointer & drag router shared across WebXR controllers and Desktop mouse.
 *
 * Powers Lobby 3D floor handles today and future in-dungeon interactables (levers, doors,
 * keys, switches) with identical hit-distance priority and drag-focus locking:
 * - Active drags keep receiving `onDrag` / `onRelease` until the trigger is released.
 * - While idle, raycasts all enabled targets and routes hover/press to the closest hit
 *   (unless a UI panel was already hit closer along the ray).
 */
export class PointerInteractionRouter {
  private readonly targets = new Map<string, IInteractable>();
  private hoveredId: string | null = null;
  private draggingId: string | null = null;

  register(target: IInteractable): void {
    this.targets.set(target.id, target);
  }

  unregister(id: string): void {
    if (this.hoveredId === id) {
      this.targets.get(id)?.onHover?.(false);
      this.hoveredId = null;
    }
    if (this.draggingId === id) {
      this.draggingId = null;
    }
    this.targets.delete(id);
  }

  clear(): void {
    if (this.hoveredId) {
      this.targets.get(this.hoveredId)?.onHover?.(false);
    }
    this.hoveredId = null;
    this.draggingId = null;
    this.targets.clear();
  }

  isDragging(): boolean {
    return this.draggingId !== null;
  }

  cancelDrag(raycaster?: THREE.Raycaster): void {
    if (!this.draggingId) return;
    const t = this.targets.get(this.draggingId);
    this.draggingId = null;
    if (t && raycaster) {
      t.onRelease?.(raycaster);
    }
  }

  /**
   * Process one frame of ray input against registered interactables.
   * Pass `blockedByUiDistance` (the distance of a closer SpatialPanel hit, or `Infinity`)
   * so floating UI panels take clean priority over 3D floor handles behind them.
   */
  update(
    input: FrameInput,
    blockedByUiDistance = Infinity
  ): { hit: boolean; dragging: boolean; hoveredId: string | null } {
    // 1. Active drag holds focus until release
    if (this.draggingId !== null) {
      const active = this.targets.get(this.draggingId);
      if (!active || !isObjectVisibleInHierarchy(active.mesh)) {
        this.draggingId = null;
      } else {
        if (input.uiTriggerDown) {
          active.onDrag?.(input.uiRaycaster);
        }
        if (input.uiTriggerReleased || !input.uiTriggerDown) {
          this.draggingId = null;
          active.onRelease?.(input.uiRaycaster);
        }
        return { hit: true, dragging: this.draggingId !== null, hoveredId: this.hoveredId };
      }
    }

    // 2. Find closest visible target along the pointer ray
    let closestTarget: IInteractable | null = null;
    let closestHit: THREE.Intersection | null = null;
    let closestDist = blockedByUiDistance;

    for (const target of this.targets.values()) {
      if (!isObjectVisibleInHierarchy(target.mesh)) continue;
      const hits = input.uiRaycaster.intersectObject(target.mesh, true);
      if (hits.length === 0) continue;
      const h = hits[0]!;
      if (h.distance < closestDist) {
        closestDist = h.distance;
        closestTarget = target;
        closestHit = h;
      }
    }

    const nextHoverId = closestTarget ? closestTarget.id : null;
    if (nextHoverId !== this.hoveredId) {
      if (this.hoveredId) {
        this.targets.get(this.hoveredId)?.onHover?.(false);
      }
      this.hoveredId = nextHoverId;
      if (closestTarget && closestHit) {
        closestTarget.onHover?.(true, closestHit);
      }
    } else if (closestTarget && closestHit) {
      closestTarget.onHover?.(true, closestHit);
    }

    if (closestTarget && closestHit && input.uiTriggerPressed) {
      if (closestTarget.onPress || closestTarget.onDrag) {
        this.draggingId = closestTarget.id;
        closestTarget.onPress?.(input.uiRaycaster, closestHit);
      } else {
        closestTarget.onActivate?.();
      }
    }

    return {
      hit: closestTarget !== null,
      dragging: this.draggingId !== null,
      hoveredId: this.hoveredId,
    };
  }
}

/** Ray-plane intersection helper onto horizontal plane `y = planeY` (used by floor handles). */
export function intersectHorizontalPlane(
  raycaster: THREE.Raycaster,
  planeY = 0,
  out = new THREE.Vector3()
): THREE.Vector3 | null {
  const dirY = raycaster.ray.direction.y;
  if (Math.abs(dirY) < 1e-4) return null;
  const t = (planeY - raycaster.ray.origin.y) / dirY;
  if (t <= 0.02 || t > 18) return null;
  return out.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, t);
}

/** Ray-plane intersection onto a vertical plane passing through `planePoint` facing `normalXZ`. */
export function intersectVerticalPlane(
  raycaster: THREE.Raycaster,
  planePoint: THREE.Vector3,
  normalXZ: { readonly x: number; readonly z: number },
  out = new THREE.Vector3()
): THREE.Vector3 | null {
  const denom = raycaster.ray.direction.x * normalXZ.x + raycaster.ray.direction.z * normalXZ.z;
  if (Math.abs(denom) < 1e-4) return null;
  const num =
    (planePoint.x - raycaster.ray.origin.x) * normalXZ.x +
    (planePoint.z - raycaster.ray.origin.z) * normalXZ.z;
  const t = num / denom;
  if (t <= 0.02 || t > 18) return null;
  return out.copy(raycaster.ray.origin).addScaledVector(raycaster.ray.direction, t);
}

function isObjectVisibleInHierarchy(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}
