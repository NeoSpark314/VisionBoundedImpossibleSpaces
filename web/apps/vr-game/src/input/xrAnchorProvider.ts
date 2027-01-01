import * as THREE from "three";

export interface AnchorPose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

/**
 * Decoupled WebXR Persistent Anchor service interface so `PlaySpaceManager` and unit tests
 * never depend directly on browser WebXR globals or `XRFrame` internals.
 */
export interface IXrAnchorService {
  isSupported(): boolean;
  isPersistentSupported(): boolean;
  hasActiveAnchor(): boolean;
  /** Attempt to restore a previously persisted anchor UUID into the active XR session. */
  restorePersistentAnchor(uuid: string): Promise<boolean>;
  /**
   * Queue creation of a new persistent anchor at `pose` (y = 0, yaw around +Y).
   * Resolves on the next XRFrame with the new persistent UUID, or `null` if unavailable.
   */
  createPersistentAnchor(pose: AnchorPose): Promise<string | null>;
  /** Delete a previously persisted anchor UUID on the headset so stale anchors never accumulate. */
  deletePersistentAnchor(uuid: string): Promise<void>;
  /** Detach the currently tracked runtime anchor without deleting persistent storage. */
  clearActiveAnchor(): void;
  /**
   * Called each WebXR frame with `(xrFrame, refSpace)` to read the live tracked world pose
   * of the active anchor and fulfill any queued anchor creation requests.
   */
  tickFrame(xrFrame: XRFrame | null, refSpace: XRReferenceSpace | null): AnchorPose | null;
}

/** No-op anchor service used in Desktop mode and headless environments. */
export class NullXrAnchorService implements IXrAnchorService {
  isSupported(): boolean {
    return false;
  }
  isPersistentSupported(): boolean {
    return false;
  }
  hasActiveAnchor(): boolean {
    return false;
  }
  async restorePersistentAnchor(): Promise<boolean> {
    return false;
  }
  async createPersistentAnchor(): Promise<string | null> {
    return null;
  }
  async deletePersistentAnchor(): Promise<void> {}
  clearActiveAnchor(): void {}
  tickFrame(): AnchorPose | null {
    return null;
  }
}

// Structural WebXR Anchors Module extensions (optional browser capabilities such as Meta Quest Browser)
interface WebXrAnchorLike {
  readonly anchorSpace: XRSpace;
  delete?: () => void;
  requestPersistentHandle?: () => Promise<string>;
}

interface WebXrSessionAnchorsExt {
  readonly persistentAnchors?: readonly string[];
  restorePersistentAnchor?: (uuid: string) => Promise<WebXrAnchorLike>;
  deletePersistentAnchor?: (uuid: string) => Promise<void>;
}

interface WebXrFrameAnchorsExt {
  createAnchor?: (pose: XRRigidTransform, space: XRSpace) => Promise<WebXrAnchorLike>;
  readonly trackedAnchors?: ReadonlySet<WebXrAnchorLike>;
}

function releaseAnchor(anchor: WebXrAnchorLike | null | undefined): void {
  try {
    anchor?.delete?.();
  } catch {
    // A session that has already ended may reject deletion.
  }
}

interface PendingCreateRequest {
  readonly pose: AnchorPose;
  readonly resolve: (uuid: string | null) => void;
}

/** Extract flattened Y-up yaw (radians) from an XR quaternion `(x, y, z, w)`. */
export function extractYawFromQuaternion(q: { x: number; y: number; z: number; w: number }): number {
  const quat = new THREE.Quaternion(q.x, q.y, q.z, q.w);
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
  fwd.y = 0;
  if (fwd.lengthSq() < 1e-6) return 0;
  fwd.normalize();
  return Math.atan2(-fwd.x, -fwd.z);
}

/**
 * Concrete WebXR Anchors + Persistent Anchors adapter attached to an active `XRSession`.
 * Gracefully degrades whenever a browser/headset lacks persistent anchor APIs.
 */
export class WebXrAnchorService implements IXrAnchorService {
  private session: (XRSession & WebXrSessionAnchorsExt) | null = null;
  private activeAnchor: WebXrAnchorLike | null = null;
  private pendingCreate: PendingCreateRequest | null = null;
  private creating: PendingCreateRequest | null = null;
  private latestPose: AnchorPose | null = null;

  attachSession(session: XRSession): void {
    this.detachSession();
    this.session = session as XRSession & WebXrSessionAnchorsExt;
  }

  detachSession(): void {
    if (this.pendingCreate) {
      this.pendingCreate.resolve(null);
      this.pendingCreate = null;
    }
    this.creating?.resolve(null);
    this.creating = null;
    this.clearActiveAnchor();
    this.session = null;
    this.latestPose = null;
  }

  isSupported(): boolean {
    return this.session !== null;
  }

  isPersistentSupported(): boolean {
    return Boolean(
      this.session &&
        typeof this.session.restorePersistentAnchor === "function" &&
        typeof this.session.deletePersistentAnchor === "function"
    );
  }

  hasActiveAnchor(): boolean {
    return this.activeAnchor !== null;
  }

  clearActiveAnchor(): void {
    releaseAnchor(this.activeAnchor);
    this.activeAnchor = null;
    this.latestPose = null;
  }

  async restorePersistentAnchor(uuid: string): Promise<boolean> {
    const session = this.session;
    if (!session || typeof session.restorePersistentAnchor !== "function") {
      return false;
    }
    // If the runtime advertises known persistentAnchors, verify UUID exists before restoring
    if (
      Array.isArray(session.persistentAnchors) &&
      !session.persistentAnchors.includes(uuid)
    ) {
      return false;
    }
    try {
      const restored = await session.restorePersistentAnchor(uuid);
      if (session !== this.session) {
        releaseAnchor(restored);
        return false;
      }
      if (!restored) return false;
      this.clearActiveAnchor();
      this.activeAnchor = restored;
      return true;
    } catch {
      return false;
    }
  }

  createPersistentAnchor(pose: AnchorPose): Promise<string | null> {
    if (!this.session || !this.isPersistentSupported()) {
      return Promise.resolve(null);
    }
    if (this.pendingCreate) {
      this.pendingCreate.resolve(null);
    }
    return new Promise<string | null>((resolve) => {
      this.pendingCreate = { pose, resolve };
    });
  }

  async deletePersistentAnchor(uuid: string): Promise<void> {
    if (!this.session || typeof this.session.deletePersistentAnchor !== "function") return;
    try {
      await this.session.deletePersistentAnchor(uuid);
    } catch {
      // Ignore already-removed or expired anchor handles
    }
  }

  private async createOnFrame(
    req: PendingCreateRequest,
    create: NonNullable<WebXrFrameAnchorsExt["createAnchor"]>,
    refSpace: XRReferenceSpace,
  ): Promise<void> {
    let anchor: WebXrAnchorLike | undefined;
    let handle: string | null = null;
    const session = this.session;
    try {
      const half = req.pose.yaw * 0.5;
      const transform = new XRRigidTransform(
        { x: req.pose.x, y: 0, z: req.pose.z, w: 1 },
        { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }
      );
      anchor = await create(transform, refSpace);
      if (this.creating !== req || !anchor?.requestPersistentHandle) return;
      const uuid = await anchor.requestPersistentHandle();
      if (!uuid) return;
      if (this.creating !== req) {
        // Only the originating session may release its unused persistent handle.
        await session?.deletePersistentAnchor?.(uuid);
        return;
      }
      this.clearActiveAnchor();
      this.activeAnchor = anchor;
      this.latestPose = req.pose;
      handle = uuid;
    } catch {
      // The runtime can decline creation or end while the request is pending.
    } finally {
      if (this.creating === req) this.creating = null;
      req.resolve(handle);
      if (!handle) releaseAnchor(anchor);
    }
  }

  tickFrame(xrFrame: XRFrame | null, refSpace: XRReferenceSpace | null): AnchorPose | null {
    if (!xrFrame || !refSpace) return null;
    const extFrame = xrFrame as XRFrame & WebXrFrameAnchorsExt;

    // 1. Fulfill any queued persistent anchor creation using the live XRFrame
    if (this.pendingCreate && !this.creating) {
      const req = this.pendingCreate;
      this.pendingCreate = null;
      if (typeof extFrame.createAnchor !== "function" || typeof XRRigidTransform === "undefined") {
        req.resolve(null);
      } else {
        this.creating = req;
        void this.createOnFrame(req, extFrame.createAnchor.bind(extFrame), refSpace);
      }
    }

    // 2. Poll live tracked pose of the active anchor
    if (this.activeAnchor) {
      if (extFrame.trackedAnchors && !extFrame.trackedAnchors.has(this.activeAnchor)) {
        return this.latestPose;
      }
      try {
        const pose = xrFrame.getPose(this.activeAnchor.anchorSpace, refSpace);
        if (pose) {
          const p = pose.transform.position;
          const q = pose.transform.orientation;
          this.latestPose = {
            x: p.x,
            z: p.z,
            yaw: extractYawFromQuaternion(q),
          };
          return this.latestPose;
        }
      } catch {
        // Ignore transient tracking loss
      }
    }

    return null;
  }
}
