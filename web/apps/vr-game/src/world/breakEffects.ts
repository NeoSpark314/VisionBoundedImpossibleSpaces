import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { ContactMaterial } from "../generators/core/contactGeometry.js";
import type { PropBuildResult, WallMountAnchor } from "../generators/core/types.js";
import { disposeOwnedGeometries } from "../generators/core/uvTools.js";
import type { PropTemplates } from "./propTemplates.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import { PotionSplash } from "./potionSplash.js";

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

const MAX_ACTIVE_SHARDS = 25;
const MAX_DUST_MOTES = 32;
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

  readonly splash: PotionSplash;

  private rngState = 0x517cc1b7;

  private nextRand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 0x100000000;
  }

  constructor(
    private root: THREE.Group,
    private physics: PhysicsWorld,
    private mats: MaterialLibrary,
    private templates: PropTemplates,
    architecture?: THREE.Group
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

    this.splash = new PotionSplash(root, physics, mats, architecture);
  }

  get count() { return this.shards.length; }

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

  clear() {
    for (const s of this.shards) {
      this.root.remove(s.built.root);
      this.physics.removeDynamicBody(s.body);
      s.built.dispose();
    }
    this.shards.length = 0;

    this.splash.clear();

    for (const m of this.dustPool) m.active = false;
    this.dustMesh.count = 0;
    this.dustMesh.visible = false;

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
    /** Center of the contents, and their velocity before the contact that broke the item. */
    contents: THREE.Vector3,
    travel: THREE.Vector3,
    urn?: WallMountAnchor["urn"],
    ownerNodeId?: number,
    director?: DungeonDirector
  ): void {
    let shardProps;
    switch (effect) {
      case "none": return;
      case "potion_vapor_pop":
        sound.playGlassPop(0.92, worldPos);
        pulse(0.40, 26);
        this.splash.burst(contents, travel, variantSeed, ownerNodeId, director);
        shardProps = this.templates.glassShards(variantSeed);
        break;
      case "clay_vase_shards":
        sound.playCeramicShatter(0.92, worldPos);
        pulse(0.45, 32);
        this.emitDust(worldPos, undefined, 7, 1.15);
        shardProps = this.templates.shards(variantSeed, urn);
        break;
      case "wood_splinters":
        sound.playContact("wood", 1, 0, 0, worldPos);
        sound.playContact("wood", 0.65, 0, 0.045, worldPos);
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
        collisionGroups: groups.debris,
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
    // It keeps the geometry of the hidden original, which is on the GPU already.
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

    sound.playContact(material, 0.72, 0, 0, worldPos);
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
    yield [this.dustWarmupMesh];
    yield* this.splash.warmup();
  }

  dispose() {
    this.clear();
    this.dustWarmupMesh.dispose();
    this.dustMesh.removeFromParent();
    this.dustMesh.geometry.dispose();
    this.dustMesh.material.dispose();
    this.splash.dispose();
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

    this.splash.update(dt);
  }
}
