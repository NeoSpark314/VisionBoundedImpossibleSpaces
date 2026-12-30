import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { gridToWorld, rotateLocalXZ, worldToLocalXZ, type GridTransform } from "../core/types.js";
import type { ContactMaterial } from "../generators/core/contactGeometry.js";
import type { PropBuildResult, WallMountAnchor } from "../generators/core/types.js";
import { createPotionSplatGeometry, getPotionPalette } from "../generators/props/dynamic/potionVial.js";
import { disposeOwnedGeometries } from "../generators/core/uvTools.js";
import type { PropTemplates } from "./propTemplates.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector, SavedPotionSplat } from "./dungeonDirector.js";

import type { SoundEngine } from "../audio/soundEngine.js";
import type { ItemBreakEffect } from "../generators/props/items.js";
import type { Pulse } from "./interactionContracts.js";

interface TransientShard {
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  age: number;
  maxAge: number;
}

interface DustMote {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number;
  maxAge: number;
  size: number;
}

interface SplashDrop {
  active: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number;
  maxAge: number;
  size: number;
  colorHex: number;
}

export interface LivePotionSplat {
  readonly ownerNodeId: number;
  readonly pos: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly variant: number;
  readonly yaw: number;
  readonly targetScale: number;
  age: number;
  readonly expandSec: number;
}

const MAX_ACTIVE_SHARDS = 25;
const MAX_DUST_MOTES = 32;
const MAX_SPLASH_DROPS = 32;
const MAX_ACTIVE_SPLATS = 24;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

// A detached probe can upload the actual instance buffers without changing
// visibility, count or parentage of an active effect.
function effectProbe<G extends THREE.BufferGeometry>(mesh: THREE.InstancedMesh<G, THREE.MeshStandardMaterial>) {
  const probe = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1);
  probe.instanceMatrix = mesh.instanceMatrix;
  probe.instanceColor = mesh.instanceColor;
  return probe;
}

export class BreakEffects {
  private readonly dustMesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  private readonly dustWarmupMesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  private readonly dustPool: DustMote[];
  private readonly dustMatrix = new THREE.Matrix4();
  private dustCursor = 0;

  private readonly splashMesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  private readonly splashWarmupMesh: THREE.InstancedMesh<THREE.OctahedronGeometry, THREE.MeshStandardMaterial>;
  private readonly splashPool: SplashDrop[];
  private splashCursor = 0;

  private readonly splatMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly splatWarmupMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly splats: LivePotionSplat[] = [];
  private splatsDirty = false;

  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchSpin = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchColor = new THREE.Color();
  private rngState = 0x517cc1b7;

  private nextRand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 0x100000000;
  }

  constructor(
    private root: THREE.Group,
    private physics: PhysicsWorld,
    private mats: MaterialLibrary,
    private templates: PropTemplates
  ) {
    const dustGeo = new THREE.OctahedronGeometry(1, 0);
    const dustMat = new THREE.MeshStandardMaterial({
      color: 0xb6aa96,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, MAX_DUST_MOTES);
    this.dustMesh.name = "impact_dust_motes";
    this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.visible = false;
    this.dustMesh.count = 0;
    this.mats.applyDungeonFog(this.dustMesh);
    this.root.add(this.dustMesh);
    this.dustWarmupMesh = effectProbe(this.dustMesh);
    this.dustPool = Array.from({ length: MAX_DUST_MOTES }, () => ({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 0.5, size: 0.008,
    }));

    // Glossy liquid splash droplets (1 InstancedMesh draw call, per-instance potion tint)
    const splashGeo = new THREE.OctahedronGeometry(1, 0);
    const splashMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0.08,
    });
    this.splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, MAX_SPLASH_DROPS);
    this.splashMesh.name = "potion_splash_drops";
    this.splashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.splashMesh.frustumCulled = false;
    this.splashMesh.visible = false;
    this.splashMesh.setColorAt(0, new THREE.Color(0xffffff));
    this.splashMesh.count = 0;
    this.mats.applyDungeonFog(this.splashMesh);
    this.root.add(this.splashMesh);
    this.splashWarmupMesh = effectProbe(this.splashMesh);
    this.splashPool = Array.from({ length: MAX_SPLASH_DROPS }, () => ({
      active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, maxAge: 0.45, size: 0.009, colorHex: 0xffffff,
    }));

    // Tile-persistent glossy floor/wall potion splat decals (1 InstancedMesh draw call for all puddles)
    const splatGeo = createPotionSplatGeometry();
    this.splatMesh = new THREE.InstancedMesh(splatGeo, this.mats.potionSplat, MAX_ACTIVE_SPLATS);
    this.splatMesh.name = "potion_splat_decals";
    this.splatMesh.frustumCulled = false;
    this.splatMesh.castShadow = false;
    this.splatMesh.receiveShadow = true;
    this.splatMesh.visible = false;
    this.splatMesh.setColorAt(0, new THREE.Color(0xffffff));
    this.splatMesh.count = 0;
    this.root.add(this.splatMesh);
    this.splatWarmupMesh = effectProbe(this.splatMesh);
  }

  get count() { return this.shards.length; }
  get splatCount() { return this.splats.length; }

  private readonly shards: TransientShard[] = [];

  /** Emit tiny pooled dust puffs in a single InstancedMesh draw call (zero per-hit allocations). */
  emitDust(worldPos: THREE.Vector3, normal?: THREE.Vector3, count = 5, speedScale = 1): void {
    const nx = normal?.x ?? 0;
    const ny = normal?.y ?? 0.5;
    const nz = normal?.z ?? 0;
    for (let i = 0; i < count; i++) {
      const m = this.dustPool[this.dustCursor]!;
      this.dustCursor = (this.dustCursor + 1) % MAX_DUST_MOTES;
      m.active = true;
      m.x = worldPos.x + (this.nextRand() - 0.5) * 0.035;
      m.y = worldPos.y + (this.nextRand() - 0.5) * 0.035;
      m.z = worldPos.z + (this.nextRand() - 0.5) * 0.035;
      const spread = 0.35 * speedScale;
      m.vx = nx * (0.28 + this.nextRand() * 0.35) * speedScale + (this.nextRand() - 0.5) * spread;
      m.vy = ny * 0.25 * speedScale + (0.12 + this.nextRand() * 0.32) * speedScale;
      m.vz = nz * (0.28 + this.nextRand() * 0.35) * speedScale + (this.nextRand() - 0.5) * spread;
      m.age = 0;
      m.maxAge = 0.38 + this.nextRand() * 0.34;
      m.size = 0.0045 + this.nextRand() * 0.0055;
    }
  }

  /** Emit pooled glossy colored liquid droplets arcing outward on flask shatter. */
  emitSplash(
    worldPos: THREE.Vector3,
    variantSeed: number,
    inheritVel: { readonly x: number; readonly y: number; readonly z: number },
    count = 14
  ): void {
    const palette = getPotionPalette(variantSeed);
    for (let i = 0; i < count; i++) {
      const d = this.splashPool[this.splashCursor]!;
      this.splashCursor = (this.splashCursor + 1) % MAX_SPLASH_DROPS;
      const a = (i / count) * Math.PI * 2 + (this.nextRand() - 0.5) * 0.45;
      const spd = 0.65 + this.nextRand() * 1.15;
      d.active = true;
      d.x = worldPos.x + Math.cos(a) * 0.02;
      d.y = worldPos.y + 0.04 + this.nextRand() * 0.03;
      d.z = worldPos.z + Math.sin(a) * 0.02;
      d.vx = inheritVel.x * 0.22 + Math.cos(a) * spd;
      d.vy = Math.max(0.35, inheritVel.y * 0.15 + 0.85 + this.nextRand() * 0.95);
      d.vz = inheritVel.z * 0.22 + Math.sin(a) * spd;
      d.age = 0;
      d.maxAge = 0.34 + this.nextRand() * 0.24;
      d.size = 0.006 + this.nextRand() * 0.007;
      d.colorHex = palette.splatHex;
    }
  }

  /** Restore saved potion splats when a previously visited tile mounts back into V_box (zero allocations). */
  mountNodeSplats(
    nodeId: number,
    tile: readonly [number, number],
    tf: GridTransform,
    saved: readonly SavedPotionSplat[]
  ): void {
    if (saved.length === 0) return;
    const yaw = tf.rotationYaw ?? 0;
    const center = gridToWorld([tile[0], tile[1]], tf, 0);
    for (const s of saved) {
      const pRot = rotateLocalXZ(s.localPos[0], s.localPos[2], yaw);
      const nRot = rotateLocalXZ(s.localNormal[0], s.localNormal[2], yaw);
      this.pushLiveSplat({
        ownerNodeId: nodeId,
        pos: new THREE.Vector3(center.x + pRot.x, s.localPos[1], center.z + pRot.z),
        normal: new THREE.Vector3(nRot.x, s.localNormal[1], nRot.z).normalize(),
        variant: s.variant,
        yaw: s.yaw + yaw,
        targetScale: s.scale,
        age: 1,
        expandSec: 0,
      });
    }
    this.flushSplats();
  }

  /** Unmount a departing tile's splat decals cleanly (saved state remains on NodeState for return visits). */
  unmountNodeSplats(nodeId: number): void {
    let removed = false;
    for (let i = this.splats.length - 1; i >= 0; i--) {
      if (this.splats[i]!.ownerNodeId === nodeId) {
        this.splats.splice(i, 1);
        removed = true;
      }
    }
    if (removed) {
      this.splatsDirty = true;
      this.flushSplats();
    }
  }

  private pushLiveSplat(splat: LivePotionSplat): void {
    while (this.splats.length >= MAX_ACTIVE_SPLATS) {
      this.splats.shift();
    }
    this.splats.push(splat);
    this.splatsDirty = true;
  }

  /** Raycast onto fixed stone/wood masonry to place and persist a glossy puddle splat decal. */
  private recordPotionSplat(
    variantSeed: number,
    worldPos: THREE.Vector3,
    inheritVel: { readonly x: number; readonly y: number; readonly z: number },
    ownerNodeId?: number,
    director?: DungeonDirector
  ): void {
    const { world, rapier } = this.physics;
    world.updateSceneQueries();
    const origin = { x: worldPos.x, y: worldPos.y + 0.05, z: worldPos.z };

    let hitPos: THREE.Vector3 | null = null;
    let hitNormal: THREE.Vector3 | null = null;

    // 1. If thrown hard sideways into a wall, check forward impact ray first for a wall splat.
    const horizSpeed = Math.hypot(inheritVel.x, inheritVel.z);
    if (horizSpeed > 1.35) {
      const inv = 1 / horizSpeed;
      const wallRay = new rapier.Ray(origin, { x: inheritVel.x * inv, y: 0, z: inheritVel.z * inv });
      const wallHit = world.castRayAndGetNormal(wallRay, 0.36, true, rapier.QueryFilterFlags.ONLY_FIXED);
      if (wallHit && Math.abs(wallHit.normal.y) < 0.45) {
        const pt = wallRay.pointAt(wallHit.timeOfImpact);
        hitPos = new THREE.Vector3(pt.x, pt.y, pt.z);
        hitNormal = new THREE.Vector3(wallHit.normal.x, wallHit.normal.y, wallHit.normal.z).normalize();
      }
    }

    // 2. Otherwise project straight down onto the stone floor or alcove shelf.
    if (!hitPos) {
      const downRay = new rapier.Ray(origin, { x: 0, y: -1, z: 0 });
      const floorHit = world.castRayAndGetNormal(downRay, 1.8, true, rapier.QueryFilterFlags.ONLY_FIXED);
      if (floorHit) {
        const pt = downRay.pointAt(floorHit.timeOfImpact);
        hitPos = new THREE.Vector3(pt.x, pt.y, pt.z);
        hitNormal = new THREE.Vector3(floorHit.normal.x, floorHit.normal.y, floorHit.normal.z).normalize();
      } else {
        hitPos = new THREE.Vector3(worldPos.x, Math.max(0, worldPos.y - 0.04), worldPos.z);
        hitNormal = new THREE.Vector3(0, 1, 0);
      }
    }

    // Lift +3.5 mm along surface normal so puddle never z-fights with flagstones or wall relief.
    const pos = hitPos.addScaledVector(hitNormal!, 0.0035);
    const variant = Math.abs(Math.trunc(variantSeed)) % 3;
    const worldYaw = this.nextRand() * Math.PI * 2;
    const scale = 0.88 + this.nextRand() * 0.34;
    const nodeId = ownerNodeId ?? -1;

    this.pushLiveSplat({
      ownerNodeId: nodeId,
      pos,
      normal: hitNormal!,
      variant,
      yaw: worldYaw,
      targetScale: scale,
      age: 0,
      expandSec: 0.14,
    });

    if (director && ownerNodeId !== undefined) {
      const node = director.session.getNodes()[ownerNodeId];
      if (node) {
        const tf = director.transform;
        const rotYaw = tf.rotationYaw ?? 0;
        const center = gridToWorld(node.tile, tf, 0);
        const localP = worldToLocalXZ(pos.x, pos.z, center.x, center.z, rotYaw);
        const localN = worldToLocalXZ(hitNormal!.x, hitNormal!.z, 0, 0, rotYaw);
        const state = director.getNodeState(ownerNodeId);
        state.splats.push({
          localPos: [localP.lx, pos.y, localP.lz],
          localNormal: [localN.lx, hitNormal!.y, localN.lz],
          variant,
          yaw: worldYaw - rotYaw,
          scale,
        });
        if (state.splats.length > 8) state.splats.shift();
      }
    }
    this.flushSplats();
  }

  clear() {
    for (const s of this.shards) {
      this.root.remove(s.built.root);
      this.physics.removeDynamicBody(s.body);
      s.built.dispose();
    }
    this.shards.length = 0;

    this.splats.length = 0;
    this.splatMesh.count = 0;
    this.splatMesh.visible = false;
    this.splatsDirty = false;

    for (const m of this.dustPool) m.active = false;
    this.dustMesh.count = 0;
    this.dustMesh.visible = false;

    for (const d of this.splashPool) d.active = false;
    this.splashMesh.count = 0;
    this.splashMesh.visible = false;
    this.rngState = 0x517cc1b7;
  }

  play(
    effect: ItemBreakEffect,
    sound: SoundEngine,
    pulse: Pulse,
    variantSeed: number,
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    inheritVel: { readonly x: number; readonly y: number; readonly z: number },
    urn?: WallMountAnchor["urn"],
    ownerNodeId?: number,
    director?: DungeonDirector
  ): void {
    let shardProps;
    switch (effect) {
      case "none": return;
      case "potion_vapor_pop":
        sound.playGlassPop(0.92);
        pulse(0.40, 26);
        this.emitSplash(worldPos, variantSeed, inheritVel, 14);
        this.recordPotionSplat(variantSeed, worldPos, inheritVel, ownerNodeId, director);
        shardProps = this.templates.glassShards(variantSeed);
        break;
      case "clay_vase_shards":
        sound.playCeramicShatter(0.92);
        pulse(0.45, 32);
        this.emitDust(worldPos, undefined, 7, 1.15);
        shardProps = this.templates.shards(variantSeed, urn);
        break;
      case "wood_splinters":
        sound.playContact("wood", 1);
        sound.playContact("wood", 0.65, 0, 0.045);
        pulse(0.38, 26);
        this.emitDust(worldPos, undefined, 6, 1.0);
        shardProps = this.templates.splinters();
        break;
      default: throw new Error("Unknown effect " + (effect satisfies never));
    }
    for (let i = 0; i < shardProps.length; i++) {
      while (this.shards.length >= MAX_ACTIVE_SHARDS) {
        const oldest = this.shards.shift()!;
        this.root.remove(oldest.built.root);
        this.physics.removeDynamicBody(oldest.body);
        oldest.built.dispose();
      }
      const sh = shardProps[i]!;
      sh.root.position.copy(worldPos);
      sh.root.quaternion.copy(worldQuat);
      this.root.add(sh.root);

      const hint = sh.colliderHint ?? {
        kind: "box" as const,
        center: [0, 0.08, 0] as const,
        halfExtents: [0.04, 0.05, 0.04] as const,
      };
      const isGlass = effect === "potion_vapor_pop";
      const { body } = this.physics.createDynamicPropBody(hint, worldPos, worldQuat, {
        mass: isGlass ? 0.045 : 0.12,
        restitution: isGlass ? 0.34 : 0.22,
        friction: isGlass ? 0.56 : 0.72,
        ccd: false,
      });
      const angle = (i / shardProps.length) * Math.PI * 2;
      const radial = (isGlass ? 0.72 : 0.85) + this.nextRand() * 0.65;
      body.setLinvel(
        {
          x: inheritVel.x * 0.35 + Math.cos(angle) * radial,
          y: Math.max(0.35, inheritVel.y * 0.25 + (isGlass ? 0.75 : 0.9) + this.nextRand() * 0.5),
          z: inheritVel.z * 0.35 + Math.sin(angle) * radial,
        },
        true
      );
      body.setAngvel(
        { x: (this.nextRand() - 0.5) * 11, y: (this.nextRand() - 0.5) * 11, z: (this.nextRand() - 0.5) * 11 },
        true
      );
      this.shards.push({ built: sh, body, age: 0, maxAge: 8.5 });
    }
  }

  /**
   * Detach a wall-mounted breakable mesh into a live falling Rapier rigidbody.
   * Clones the piece's own geometry so it survives tile streaming/eviction cleanly.
   */
  detachMesh(
    source: THREE.Object3D,
    material: ContactMaterial,
    massKg: number,
    outwardNormal: THREE.Vector3,
    sound: SoundEngine,
    pulse: Pulse
  ): void {
    while (this.shards.length >= MAX_ACTIVE_SHARDS) {
      const oldest = this.shards.shift()!;
      this.root.remove(oldest.built.root);
      this.physics.removeDynamicBody(oldest.body);
      oldest.built.dispose();
    }

    source.updateMatrixWorld(true);
    const worldPos = source.getWorldPosition(new THREE.Vector3());
    const worldQuat = source.getWorldQuaternion(new THREE.Quaternion());
    const worldScale = source.getWorldScale(new THREE.Vector3());

    const clone = source.clone(true);
    clone.visible = true;
    clone.position.set(0, 0, 0);
    clone.quaternion.identity();
    clone.scale.copy(worldScale);
    clone.traverse(obj => {
      if (obj instanceof THREE.Mesh) obj.geometry = obj.geometry.clone();
    });
    clone.updateMatrixWorld(true);

    const localBounds = new THREE.Box3().setFromObject(clone);
    const center = localBounds.isEmpty()
      ? new THREE.Vector3()
      : localBounds.getCenter(new THREE.Vector3());
    const half = localBounds.isEmpty()
      ? new THREE.Vector3(0.04, 0.04, 0.025)
      : localBounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);

    const wrapper = new THREE.Group();
    wrapper.name = "detached_" + (source.name || "fragment");
    wrapper.position.copy(worldPos);
    wrapper.quaternion.copy(worldQuat);
    wrapper.add(clone);
    this.root.add(wrapper);

    const hint = {
      kind: "box" as const,
      center: [center.x, center.y, center.z] as const,
      halfExtents: [Math.max(0.012, half.x), Math.max(0.012, half.y), Math.max(0.012, half.z)] as const,
    };
    const { body } = this.physics.createDynamicPropBody(hint, worldPos, worldQuat, {
      mass: Math.max(0.08, massKg),
      restitution: material === "stone" ? 0.14 : 0.22,
      friction: material === "stone" ? 0.78 : 0.68,
      ccd: true,
      collisionGroups: groups.prop,
    });

    const normal = outwardNormal.clone().normalize();
    const tangent = new THREE.Vector3(-normal.z, 0, normal.x);
    const lateral = (this.nextRand() - 0.5) * 0.9;
    const kick = 0.65 + this.nextRand() * 0.5;
    body.setLinvel(
      {
        x: normal.x * kick + tangent.x * lateral,
        y: 0.35 + this.nextRand() * 0.45,
        z: normal.z * kick + tangent.z * lateral,
      },
      true
    );
    body.setAngvel(
      {
        x: (this.nextRand() - 0.5) * 8,
        y: (this.nextRand() - 0.5) * 8,
        z: (this.nextRand() - 0.5) * 8,
      },
      true
    );

    sound.playContact(material, 0.72);
    pulse(0.32, 22);
    this.emitDust(worldPos, normal, 6, 1.1);

    const built: PropBuildResult<Record<string, unknown>> = {
      root: wrapper,
      sockets: {},
      bounds: localBounds,
      colliderHint: hint,
      stats: { drawCalls: 1, triangles: 0 },
      dispose: () => disposeOwnedGeometries(wrapper),
    };
    this.shards.push({ built, body, age: 0, maxAge: 9.0 });
  }

  *warmup() {
    yield [this.dustWarmupMesh, this.splashWarmupMesh, this.splatWarmupMesh];
  }

  dispose() {
    this.clear();
    this.dustWarmupMesh.dispose();
    this.dustMesh.removeFromParent();
    this.dustMesh.geometry.dispose();
    this.dustMesh.material.dispose();
    this.splashWarmupMesh.dispose();
    this.splashMesh.removeFromParent();
    this.splashMesh.geometry.dispose();
    this.splashMesh.material.dispose();
    this.splatWarmupMesh.dispose();
    this.splatMesh.removeFromParent();
    this.splatMesh.geometry.dispose();
  }

  private flushSplats(): void {
    this.splatsDirty = false;
    const count = Math.min(this.splats.length, MAX_ACTIVE_SPLATS);
    for (let i = 0; i < count; i++) {
      const s = this.splats[i]!;
      const u = s.expandSec > 0 ? Math.min(1, s.age / s.expandSec) : 1;
      const ease = 1 - (1 - u) * (1 - u);
      const sc = s.targetScale * (0.28 + 0.72 * ease);
      this.scratchQuat.setFromUnitVectors(UP_AXIS, s.normal);
      this.scratchSpin.setFromAxisAngle(UP_AXIS, s.yaw);
      this.scratchQuat.multiply(this.scratchSpin);
      this.scratchScale.set(sc, 1, sc);
      this.dustMatrix.compose(s.pos, this.scratchQuat, this.scratchScale);
      this.splatMesh.setMatrixAt(i, this.dustMatrix);
      this.scratchColor.setHex(getPotionPalette(s.variant).splatHex);
      this.splatMesh.setColorAt(i, this.scratchColor);
    }
    this.splatMesh.count = count;
    this.splatMesh.visible = count > 0;
    if (count > 0) {
      this.splatMesh.instanceMatrix.needsUpdate = true;
      if (this.splatMesh.instanceColor) this.splatMesh.instanceColor.needsUpdate = true;
    }
  }

  update(dt: number): void {
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const sh = this.shards[i]!;
      sh.age += dt;
      if (sh.age >= sh.maxAge || !this.physics.isBodyAlive(sh.body)) {
        this.root.remove(sh.built.root);
        this.physics.removeDynamicBody(sh.body);
        sh.built.dispose();
        this.shards.splice(i, 1);
      } else {
        const t = sh.body.translation();
        const r = sh.body.rotation();
        sh.built.root.position.set(t.x, t.y, t.z);
        sh.built.root.quaternion.set(r.x, r.y, r.z, r.w);
      }
    }

    // Animate freshly splashed puddles expanding over ~0.14 s, then zero per-frame matrix churn!
    for (const s of this.splats) {
      if (s.expandSec > 0 && s.age < s.expandSec) {
        s.age = Math.min(s.expandSec, s.age + dt);
        this.splatsDirty = true;
      }
    }
    if (this.splatsDirty) this.flushSplats();

    let dustCount = 0;
    const drag = Math.exp(-3.4 * dt);
    for (let i = 0; i < MAX_DUST_MOTES; i++) {
      const m = this.dustPool[i]!;
      if (!m.active) continue;
      m.age += dt;
      if (m.age >= m.maxAge) {
        m.active = false;
        continue;
      }
      m.vx *= drag;
      m.vz *= drag;
      m.vy = (m.vy - 1.35 * dt) * drag;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      const u = m.age / m.maxAge;
      const s = m.size * (1 - u) * (0.65 + u * 0.9);
      this.dustMatrix.makeScale(s, s, s).setPosition(m.x, m.y, m.z);
      this.dustMesh.setMatrixAt(dustCount++, this.dustMatrix);
    }
    this.dustMesh.count = dustCount;
    this.dustMesh.visible = dustCount > 0;
    if (dustCount > 0) this.dustMesh.instanceMatrix.needsUpdate = true;

    let splashCount = 0;
    const dropDrag = Math.exp(-1.6 * dt);
    for (let i = 0; i < MAX_SPLASH_DROPS; i++) {
      const d = this.splashPool[i]!;
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.maxAge || d.y < -0.02) {
        d.active = false;
        continue;
      }
      d.vx *= dropDrag;
      d.vz *= dropDrag;
      d.vy -= 9.2 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const u = d.age / d.maxAge;
      const r = d.size * (1 - u * 0.65);
      this.dustMatrix.makeScale(r, r * 1.45, r).setPosition(d.x, d.y, d.z);
      this.splashMesh.setMatrixAt(splashCount, this.dustMatrix);
      this.scratchColor.setHex(d.colorHex);
      this.splashMesh.setColorAt(splashCount, this.scratchColor);
      splashCount++;
    }
    this.splashMesh.count = splashCount;
    this.splashMesh.visible = splashCount > 0;
    if (splashCount > 0) {
      this.splashMesh.instanceMatrix.needsUpdate = true;
      if (this.splashMesh.instanceColor) this.splashMesh.instanceColor.needsUpdate = true;
    }
  }
}
