import * as THREE from "three";
import type { VistaMotif, VistaPortalKind } from "../../generators/core/types.js";
import { hashInt } from "../../generators/core/uvTools.js";
import type { MaterialLibrary } from "../materialLibrary.js";
import {
  buildSunkenCisternGeometries,
  VISTA_MOTIF_YAW,
  type SunkenCisternGeometries,
} from "./sunkenCisternDiorama.js";
import { buildGreatWheel, GreatWheel, WheelDrive } from "./greatWheel.js";
import { createVistaMaterials, type VistaMaterialSet } from "./vistaMaterials.js";

/** World-space active vista portal emitted by mounted tiles (`TileReconciler.vistaPortals`). */
export interface WorldVistaPortal {
  readonly key: string;
  readonly kind: VistaPortalKind;
  readonly worldPos: THREE.Vector3;
  readonly worldQuat: THREE.Quaternion;
  /** World-space XZ center of the portal's host tile (for exact V_box Chebyshev horizon fade). */
  readonly tileCenterXZ: THREE.Vector2;
  readonly width: number;
  readonly height: number;
  readonly isOuterPerimeter: boolean;
  readonly motifSeed: number;
  /** Optional wall-mechanism key (`balcony_door:<nodeId>`) physically occluding this vista while closed. */
  readonly gateKey?: string;
}

const MAX_PORTAL_SLOTS = 4;
const MOTIFS: readonly VistaMotif[] = ["aqueduct", "cistern_shaft", "stair_chasm"];

/**
 * Pure geometric-occlusion vista horizon:
 * - Every vista is physically occluded from `d_inf >= 2` and diagonal dark tiles by real solid
 *   geometry: deep ~42° splayed embrasures on side-wall windows (`quarry_window`), and solid
 *   counterweighted oak-and-iron doors + 90° stone vestibules (`balcony_door` on `cliff_parapet`).
 * - Consequently, visible vistas stay at **100% realistic outdoor brightness** (`1.0` across
 *   `d_inf <= 1.28 * tileSize`) with ZERO artificial fade-in! Only an unseen late safety clamp
 *   (`1.28s -> 1.45s`, strictly behind closed stone walls) guarantees 0.0 before tile unmount.
 */
export function computePortalVisibility(
  lanternXZ: THREE.Vector2,
  tileCenterXZ: THREE.Vector2,
  tileSize: number
): number {
  const dInf = Math.max(
    Math.abs(lanternXZ.x - tileCenterXZ.x),
    Math.abs(lanternXZ.y - tileCenterXZ.y)
  );
  const near = tileSize * 1.28;
  const far = tileSize * 1.45;
  if (dInf <= near) return 1;
  if (dInf >= far) return 0;
  const t = (dInf - near) / Math.max(1e-4, far - near);
  // Smoothstep falloff (1 -> 0)
  return 1 - t * t * (3 - 2 * t);
}

/** Deterministic architectural motif & elevation offset per portal seed (stable on backtracking). */
export function selectVistaMotif(motifSeed: number): {
  readonly motif: VistaMotif;
  readonly sectorYaw: number;
  readonly elevationOffset: number;
} {
  const h0 = hashInt(motifSeed, 17, 3);
  const h1 = hashInt(motifSeed, 29, 7);
  const h2 = hashInt(motifSeed, 43, 11);
  const motif = MOTIFS[Math.floor(h0 * MOTIFS.length) % MOTIFS.length]!;
  const jitterYaw = (h1 - 0.5) * 0.32;
  const elevationOffset = (h2 - 0.5) * 3.0;
  return {
    motif,
    sectorYaw: VISTA_MOTIF_YAW[motif] + jitterYaw,
    elevationOffset,
  };
}

interface PortalSlot {
  readonly ref: number;
  readonly group: THREE.Group;
  readonly maskMesh: THREE.Mesh;
  readonly maskMat: THREE.MeshBasicMaterial;
  readonly depthResetMesh: THREE.Mesh;
  readonly depthResetMat: THREE.ShaderMaterial;
  readonly dioramaRoot: THREE.Group;
  readonly wheel: GreatWheel;
  readonly mats: VistaMaterialSet;
}

/**
 * Single-pass hardware stencil portal renderer for Subterranean Vistas ("The Sunken Quarry Cistern").
 *
 * Architecture:
 * - Builds ONE shared procedural 3D diorama geometry (`SunkenCisternGeometries`, ~4 draw calls/slot)
 *   and pre-allocates `MAX_PORTAL_SLOTS = 4` stencil slots (refs 1..4) — zero runtime GPU allocations.
 * - Pass order inside Three.js's single stereo forward pass (Desktop + Quest 3 XRProjectionLayer):
 *   - `renderOrder 0`: Dungeon opaque walls, window jambs, iron bars, props, hands.
 *   - `renderOrder 10+3i`: Stencil aperture mask quad (`depthTest: true`, `colorWrite: false`, `stencilWrite: ref`).
 *   - `renderOrder 11+3i`: Far-plane depth reset quad inside `stencil == ref` (`depthFunc: AlwaysDepth`).
 *   - `renderOrder 12+3i`: Self-shaded 3D Sunken Cistern diorama (`stencil == ref`, `depthTest: true`).
 *   - `renderOrder 500`: `LightingRig.dungeonBackdrop` (early-Z skips vista pixels, locks alpha = 1.0 elsewhere).
 * - Also supports `setOpenMode(true, ...)` for Phase 4's Open-Air Vista Lift (bypasses stencil so the
 *   full 360° Sunken Cistern surrounds the descending lift cage).
 */
export class VistaSystem {
  readonly root = new THREE.Group();

  private readonly sharedQuad = new THREE.PlaneGeometry(1, 1);
  private readonly geos: SunkenCisternGeometries;
  private readonly wheelGeos = buildGreatWheel();
  /** The waterwheel of the whole expedition. */
  readonly wheel = new WheelDrive();
  private readonly slots: PortalSlot[] = [];
  private readonly warmupObjects: THREE.Object3D[] = [];
  private readonly originScratch = new THREE.Vector3();
  private readonly rotScratch = new THREE.Quaternion();
  private readonly eulerScratch = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly matLib?: MaterialLibrary;

  private activeSlotCount = 0;
  private portalProximity = 0;
  private audioPortal: WorldVistaPortal | null = null;
  private openMode = false;
  private elapsed = 0;

  constructor(mats?: MaterialLibrary) {
    this.matLib = mats;
    this.root.name = "subterranean_vista_root";
    this.geos = buildSunkenCisternGeometries();

    for (let i = 0; i < MAX_PORTAL_SLOTS; i++) {
      const ref = i + 1;
      const baseOrder = 10 + i * 4;
      const group = new THREE.Group();
      group.name = `vista_slot_${ref}`;
      group.visible = false;

      // 1. Aperture stencil writer (occluded naturally by window bars, jambs, props, and gloves)
      const maskMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        colorWrite: false,
        depthWrite: false,
        depthTest: true,
        fog: false,
        stencilWrite: true,
        stencilWriteMask: 0xff,
        stencilRef: ref,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.ReplaceStencilOp,
      });
      const maskMesh = new THREE.Mesh(this.sharedQuad, maskMat);
      maskMesh.renderOrder = baseOrder;
      maskMesh.frustumCulled = false;
      group.add(maskMesh);

      // 2. Depth-reset quad strictly inside stencil == ref (pushes depth to far plane so interior-wall
      //    portals never get clipped by distant corridors behind the wall while foreground bars stay intact).
      //    Three.js requires `stencilWrite: true` to enable gl.STENCIL_TEST; `stencilWriteMask: 0x00` keeps stencil read-only.
      const depthResetMat = new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          void main() {
            vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            clip.z = clip.w * 0.999998;
            gl_Position = clip;
          }
        `,
        fragmentShader: /* glsl */ `
          void main() {
            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          }
        `,
        colorWrite: false,
        depthWrite: true,
        depthTest: true,
        depthFunc: THREE.AlwaysDepth,
        fog: false,
        stencilWrite: true,
        stencilWriteMask: 0x00,
        stencilRef: ref,
        stencilFunc: THREE.EqualStencilFunc,
        stencilFuncMask: 0xff,
        stencilFail: THREE.KeepStencilOp,
        stencilZFail: THREE.KeepStencilOp,
        stencilZPass: THREE.KeepStencilOp,
      });
      const depthResetMesh = new THREE.Mesh(this.sharedQuad, depthResetMat);
      depthResetMesh.renderOrder = baseOrder + 1;
      depthResetMesh.frustumCulled = false;
      group.add(depthResetMesh);

      // 3. Shared 3D Sunken Cistern diorama (5 batched draw calls, zero lights, zero shadow cost)
      const mats = createVistaMaterials(this.matLib);
      mats.setStencil(ref);

      const dioramaRoot = new THREE.Group();
      dioramaRoot.name = `vista_diorama_${ref}`;
      const meshes: [THREE.BufferGeometry, THREE.ShaderMaterial, string, number][] = [
        [this.geos.mistDome, mats.mistDome, "vista_mist_dome", baseOrder + 2],
        [this.geos.masonry, mats.masonry, "vista_masonry", baseOrder + 2],
        [this.geos.water, mats.water, "vista_water", baseOrder + 2],
        [this.geos.shafts, mats.shafts, "vista_shafts", baseOrder + 3],
        [this.geos.embers, mats.embers, "vista_embers", baseOrder + 3],
      ];
      for (const [geo, mat, name, order] of meshes) {
        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = name;
        mesh.renderOrder = order;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        dioramaRoot.add(mesh);
      }
      const wheel = new GreatWheel(this.wheelGeos, mats.masonry, baseOrder + 2);
      dioramaRoot.add(wheel.root);
      group.add(dioramaRoot);

      this.root.add(group);
      this.slots.push({
        ref,
        group,
        maskMesh,
        maskMat,
        depthResetMesh,
        depthResetMat,
        dioramaRoot,
        wheel,
        mats,
      });
      if (i === 0) {
        // Detached proxy meshes sharing slot 0's geometries & materials so GeometryWarmup.draw()
        // uploads GPU buffers/programs cleanly without ever reparenting live scene objects.
        this.warmupObjects.push(
          new THREE.Mesh(this.sharedQuad, maskMat),
          new THREE.Mesh(this.sharedQuad, depthResetMat),
          ...meshes.map(([geo, mat]) => new THREE.Mesh(geo, mat)),
          new THREE.Mesh(this.wheelGeos.wheel, mats.masonry),
          new THREE.Mesh(this.wheelGeos.frame, mats.masonry)
        );
      }
    }
  }

  get triangleCount(): number {
    return this.geos.triangleCount;
  }

  get activePortals(): number {
    return this.activeSlotCount;
  }

  /** Nearest visible portal's gate-adjusted volume (0..1) this frame, used to drive ambient cavern draft audio. */
  get proximity(): number {
    return this.portalProximity;
  }

  /** The very same opening used for volume. Open-mode vistas surround the listener. */
  get audioPosition(): THREE.Vector3 | null {
    return this.audioPortal?.worldPos ?? null;
  }

  /** Yield representative meshes for `GeometryWarmup` under the elevator blackout veil. */
  *warmup(): Generator<THREE.Object3D[]> {
    this.syncTextures();
    yield this.warmupObjects;
  }

  private syncTextures(): void {
    if (!this.matLib) return;
    for (const slot of this.slots) {
      slot.mats.syncStoneTextures(this.matLib);
    }
  }

  /**
   * Toggle open 360° vista mode (e.g. during the Mid-Dungeon Quarry Cableway ride or look-dev shots).
   * Disables stencil clipping on slot 0 and places the Sunken Cistern at `origin + offset`
   * (accepting either a scalar Y offset or a full 3D world offset vector for horizontal + vertical glides).
   */
  setOpenMode(
    enabled: boolean,
    origin?: THREE.Vector3,
    yaw = 0,
    visibility = 1,
    offset: number | THREE.Vector3 = 0
  ): void {
    this.openMode = enabled;
    if (enabled) this.syncTextures();
    const ox = typeof offset === "number" ? 0 : offset.x;
    const oy = typeof offset === "number" ? offset : offset.y;
    const oz = typeof offset === "number" ? 0 : offset.z;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      if (enabled && i === 0) {
        slot.group.visible = visibility > 0.001;
        slot.maskMesh.visible = false;
        slot.depthResetMesh.visible = false;
        slot.mats.setStencil(null);
        slot.mats.setVisibility(visibility);
        slot.mats.setTime(this.elapsed);
        if (origin) {
          this.originScratch.set(origin.x + ox, origin.y + oy, origin.z + oz);
        } else {
          this.originScratch.set(ox, oy, oz);
        }
        slot.dioramaRoot.position.copy(this.originScratch);
        slot.dioramaRoot.rotation.set(0, yaw, 0);
        slot.mats.setOrigin(origin ?? this.originScratch);
      } else {
        slot.group.visible = false;
        slot.maskMesh.visible = true;
        slot.depthResetMesh.visible = true;
        slot.mats.setStencil(slot.ref);
      }
    }
    this.activeSlotCount = enabled && visibility > 0.001 ? 1 : 0;
    this.audioPortal = null;
    this.portalProximity = enabled ? visibility : 0;
  }

  /**
   * Update active stencil portals for the current frame.
   * Automatically culls portals whose `uPortalVisibility <= 0.001` or whose physical balcony door
   * (`portal.gateKey`) is still closed — zero wasted GPU work and 100% full brightness once open!
   */
  update(
    dt: number,
    portals: readonly WorldVistaPortal[],
    lanternXZ: THREE.Vector2,
    tileSize: number,
    gateProgress?: ReadonlyMap<string, number>
  ): void {
    this.elapsed += Math.min(0.05, Math.max(0, dt));
    this.wheel.update(Math.min(0.05, Math.max(0, dt)));
    this.syncTextures();
    if (this.openMode) {
      this.slots[0]!.mats.setTime(this.elapsed);
      this.slots[0]!.wheel.show("stair_chasm", this.wheel);
      return;
    }

    // Score & pick up to MAX_PORTAL_SLOTS closest visible portals
    const ranked: { portal: WorldVistaPortal; vis: number; audioProx: number; distSq: number }[] = [];
    for (const portal of portals) {
      let openFrac = 1;
      if (portal.gateKey) {
        openFrac = gateProgress?.get(portal.gateKey) ?? 0;
        // Solid closed balcony door completely occludes the chasm -> skip stencil draws cleanly!
        if (openFrac <= 0.01) continue;
      }
      const vis = computePortalVisibility(lanternXZ, portal.tileCenterXZ, tileSize);
      if (vis <= 0.001) continue;
      const dx = lanternXZ.x - portal.worldPos.x;
      const dz = lanternXZ.y - portal.worldPos.z;
      ranked.push({
        portal,
        vis,
        audioProx: vis * Math.min(1, openFrac * 1.4),
        distSq: dx * dx + dz * dz,
      });
    }
    ranked.sort((a, b) => a.distSq - b.distSq);

    this.activeSlotCount = Math.min(MAX_PORTAL_SLOTS, ranked.length);
    this.audioPortal = ranked[0]?.portal ?? null;
    this.portalProximity = ranked[0]?.audioProx ?? 0;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      const entry = ranked[i];
      if (!entry) {
        slot.group.visible = false;
        continue;
      }

      const { portal, vis } = entry;
      slot.group.visible = true;
      slot.maskMesh.visible = true;
      slot.depthResetMesh.visible = true;
      slot.mats.setStencil(slot.ref);
      slot.mats.setTime(this.elapsed);
      slot.mats.setVisibility(vis);

      // Position stencil aperture & far-depth reset quad right on the portal opening
      slot.maskMesh.position.copy(portal.worldPos);
      slot.maskMesh.quaternion.copy(portal.worldQuat);
      slot.maskMesh.scale.set(portal.width, portal.height, 1);

      slot.depthResetMesh.position.copy(portal.worldPos);
      slot.depthResetMesh.quaternion.copy(portal.worldQuat);
      slot.depthResetMesh.scale.set(portal.width, portal.height, 1);

      // Orient the shared Sunken Cistern diorama to match this portal's motif & viewpoint
      const { motif, sectorYaw, elevationOffset } = selectVistaMotif(portal.motifSeed);
      slot.wheel.show(motif, this.wheel);
      if (portal.kind === "balcony") {
        // Panoramic balcony: anchor diorama to tile center with world-consistent yaw so adjacent
        // corner-balcony parapets stitch seamlessly into one continuous 360° chasm!
        this.originScratch.set(portal.tileCenterXZ.x, portal.worldPos.y + elevationOffset, portal.tileCenterXZ.y);
        slot.dioramaRoot.position.copy(this.originScratch);
        slot.dioramaRoot.rotation.set(0, sectorYaw, 0);
      } else {
        // Vertical wall window: extract horizontal yaw from portal orientation and align sector outward (-Z)
        this.eulerScratch.setFromQuaternion(portal.worldQuat, "YXZ");
        this.rotScratch.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.eulerScratch.y + sectorYaw);
        this.originScratch.set(portal.worldPos.x, portal.worldPos.y + elevationOffset, portal.worldPos.z);
        slot.dioramaRoot.position.copy(this.originScratch);
        slot.dioramaRoot.quaternion.copy(this.rotScratch);
      }
      slot.mats.setOrigin(this.originScratch);
    }
  }

  clear(): void {
    this.openMode = false;
    this.activeSlotCount = 0;
    this.audioPortal = null;
    this.portalProximity = 0;
    for (const slot of this.slots) {
      slot.group.visible = false;
      slot.mats.setStencil(slot.ref);
    }
  }

  dispose(): void {
    this.clear();
    this.sharedQuad.dispose();
    this.geos.dispose();
    for (const geo of Object.values(this.wheelGeos)) geo.dispose();
    for (const slot of this.slots) {
      slot.maskMat.dispose();
      slot.depthResetMat.dispose();
      slot.mats.dispose();
    }
  }
}
