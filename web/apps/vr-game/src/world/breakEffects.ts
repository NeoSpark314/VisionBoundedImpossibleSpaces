import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { PropBuildResult, WallMountAnchor } from "../generators/core/types.js";
import type { PropTemplates } from "./propTemplates.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { PhysicsWorld } from "../physics/physicsWorld.js";

import type { SoundEngine } from "../audio/soundEngine.js";
import type { ItemBreakEffect } from "../generators/props/items.js";
import type { Pulse } from "./interactionContracts.js";

interface TransientShard {
  readonly built: PropBuildResult<Record<string, unknown>>;
  readonly body: RAPIER.RigidBody;
  age: number;
  maxAge: number;
}

interface TransientVaporBurst {
  readonly mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

const MAX_ACTIVE_SHARDS = 25;

export class BreakEffects {
  constructor(private root: THREE.Group, private physics: PhysicsWorld, private mats: MaterialLibrary,
              private templates: PropTemplates) {}
  get count() { return this.shards.length; }

  private readonly shards: TransientShard[] = [];
  private readonly bursts: TransientVaporBurst[] = [];

  clear() {
    for (const s of this.shards) {
      this.root.remove(s.built.root);
      this.physics.removeDynamicBody(s.body);
      s.built.dispose();
    }
    this.shards.length = 0;

    for (const b of this.bursts) {
      this.root.remove(b.mesh);
    }
    this.bursts.length = 0;

  }

  play(
    effect: ItemBreakEffect, sound: SoundEngine, pulse: Pulse,
    variantSeed: number,
    worldPos: THREE.Vector3,
    worldQuat: THREE.Quaternion,
    inheritVel: { readonly x: number; readonly y: number; readonly z: number },
    urn?: WallMountAnchor["urn"]
  ): void {
    let shardProps;
    switch (effect) {
      case "none": return;
      case "potion_vapor_pop":
        sound.playGlassPop(.88);
        pulse(.36, 24);
        this.spawnVaporBurst(variantSeed, worldPos.clone().add(new THREE.Vector3(0, .06, 0)));
        return;
      case "clay_vase_shards":
        sound.playCeramicShatter(.92);
        pulse(.45, 32);
        shardProps = this.templates.shards(variantSeed, urn);
        break;
      case "wood_splinters":
        sound.playContact("wood", 1);
        sound.playContact("wood", .65, 0, .045);
        pulse(.38, 26);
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
      const { body } = this.physics.createDynamicPropBody(hint, worldPos, worldQuat, {
        mass: 0.12,
        restitution: 0.22,
        friction: 0.72,
        ccd: false,
      });
      const angle = (i / shardProps.length) * Math.PI * 2;
      const radial = 0.85 + Math.random() * 0.65;
      body.setLinvel(
        {
          x: inheritVel.x * 0.35 + Math.cos(angle) * radial,
          y: Math.max(0.4, inheritVel.y * 0.25 + 0.9 + Math.random() * 0.5),
          z: inheritVel.z * 0.35 + Math.sin(angle) * radial,
        },
        true
      );
      body.setAngvel(
        { x: (Math.random() - 0.5) * 9, y: (Math.random() - 0.5) * 9, z: (Math.random() - 0.5) * 9 },
        true
      );
      this.shards.push({ built: sh, body, age: 0, maxAge: 8.5 });
    }
  }

  private readonly vapor = new Map<number, THREE.Mesh>();

  *warmup() {
    yield [0,1,2].map(seed => this.cloud(seed));
  }

  dispose() {
    this.clear();
    for (const mesh of this.vapor.values()) mesh.geometry.dispose();
    this.vapor.clear();
  }

  private cloud(variantSeed: number) {
    const key = Math.abs(variantSeed) % 3;
    const template = this.vapor.get(key);
    if (template) return template;
    const geo = new THREE.IcosahedronGeometry(0.06, 1);
    const colors = new Float32Array(geo.attributes.position!.count * 3);
    const tint =
      key === 1
        ? [0.95, 0.65, 0.2]
        : key === 2
          ? [0.28, 0.58, 0.96]
          : [0.22, 0.85, 0.52];
    for (let i = 0; i < colors.length; i += 3) {
      colors[i] = tint[0]!;
      colors[i + 1] = tint[1]!;
      colors[i + 2] = tint[2]!;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, this.mats.vialGlass);
    this.vapor.set(key,mesh);
    return mesh;
  }

  spawnVaporBurst(variantSeed: number, worldPos: THREE.Vector3): void {
    const mesh = this.cloud(variantSeed).clone();
    mesh.position.copy(worldPos);
    this.root.add(mesh);
    this.bursts.push({ mesh, age: 0, maxAge: 0.6 });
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

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]!;
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.root.remove(b.mesh);
        this.bursts.splice(i, 1);
      } else {
        const u = b.age / b.maxAge;
        b.mesh.scale.setScalar(1 + u * 3.8);
        b.mesh.position.y += dt * 0.35;
      }
    }
  }
}
