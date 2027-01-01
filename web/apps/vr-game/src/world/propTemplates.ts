import * as THREE from "three";
import { getPropGenerator } from "../generators/core/registry.js";
import type { PropBuildResult } from "../generators/core/types.js";
import { buildClayVaseShards, buildUrn, type UrnShape } from "../generators/props/dynamic/clayVase.js";
import { buildPotionGlassShards } from "../generators/props/dynamic/potionVial.js";
import { buildSplinters } from "../generators/props/dynamic/smallCrate.js";
import { buildCurtainBeam } from "../generators/props/interactive/chainCurtain.js";
import { buildOakChestProp, type OakChestSockets } from "../generators/props/interactive/oakChest.js";
import { buildHook } from "../generators/props/dynamic/lanternHook.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { listItemBehaviors } from "../generators/props/items.js";

/** Models that stay where they are mounted. */
const FIXTURES = /^(wallHook|chest.*|curtain:.*)$/;

type Template = PropBuildResult<Record<string, unknown>>;

/** Duplicate transforms and remap sockets (including nested, unnamed ones).
 * Only the library owns the shared vertex buffers and materials. */
export function instance<T extends Template>(source: T) {
  const root = source.root.clone();
  const sockets: Record<string, THREE.Object3D> = {};
  function copy(node: THREE.Object3D): THREE.Object3D {
    if (node === source.root) return root;
    if (!node.parent) throw new Error("Detached prop socket");
    return copy(node.parent).children[node.parent.children.indexOf(node)]!;
  }
  for (const [key, socket] of Object.entries(source.sockets)) {
    if (!(socket instanceof THREE.Object3D)) throw new Error("Unsupported prop socket " + key);
    sockets[key] = copy(socket);
  }
  return { ...source, root, sockets: sockets as T["sockets"], dispose() {} };
}

const referenceRadius = .05;
const referenceHeight = .2;
const reference = (jade:boolean, tall = false) => ({
  radius: referenceRadius, height: tall ? .24 : referenceHeight, jade,
});

/** A finite catalogue. Arbitrary shelf dimensions affect transforms and
 * collider hints only, so the cache cannot grow with the route length. */
export class PropTemplates {
  private readonly models = new Map<string, Template>();
  private readonly pieces = new Map<string, Template[]>();

  constructor(private mats: MaterialLibrary) {}

  private model(key: string, build: () => Template) {
    let source = this.models.get(key);
    if (!source) {
      source = build();
      this.models.set(key, source);
    }
    return source;
  }

  private item(id: string, seed: number) {
    const spec = getPropGenerator(id);
    const variant = Math.abs(Math.trunc(seed)) % (spec.variantCount ?? 1);
    return this.model(id + ":" + variant, () => spec.build(this.mats, undefined, variant));
  }

  /** Include both rendered overhang and collision padding when finding free floor space. */
  placementBounds(id: string, seed: number) {
    const { bounds, colliderHint: hint } = this.item(id, seed);
    const box = bounds.clone();
    if (hint) {
      const center = new THREE.Vector3(...hint.center);
      const half = hint.kind === "box" ? new THREE.Vector3(...hint.halfExtents) :
        new THREE.Vector3(hint.radius, hint.kind === "sphere" ? hint.radius : hint.halfHeight, hint.radius);
      box.expandByPoint(center.clone().sub(half));
      box.expandByPoint(center.add(half));
    }
    return box;
  }

  private jar(shape: UrnShape) {
    const tall = shape.height > referenceHeight;
    return this.model("urn:" + shape.jade + ":" + tall, () => buildUrn(this.mats,reference(shape.jade,tall)));
  }

  private fragments(seed: number, urn?: UrnShape) {
    const variant = Math.abs(Math.trunc(seed)) % getPropGenerator("clay_vase").variantCount!;
    const key = urn ? "urn:" + urn.jade : "vase:" + variant;
    let parts = this.pieces.get(key);
    if (!parts) {
      parts = buildClayVaseShards(this.mats,variant,urn && reference(urn.jade));
      this.pieces.set(key,parts);
    }
    return parts;
  }

  private boards() {
    if (!this.pieces.has("wood")) this.pieces.set("wood", buildSplinters(this.mats));
    return this.pieces.get("wood")!;
  }

  private glassPieces(seed: number) {
    const variant = Math.abs(Math.trunc(seed)) % (getPropGenerator("potion_vial").variantCount ?? 3);
    const key = "glass:" + variant;
    let parts = this.pieces.get(key);
    if (!parts) {
      parts = buildPotionGlassShards(this.mats, variant);
      this.pieces.set(key, parts);
    }
    return parts;
  }

  splinters() { return this.boards().map(instance); }
  glassShards(seed: number) { return this.glassPieces(seed).map(instance); }

  *warmup(): Generator<THREE.Object3D[]> {
    for (const {model, breakEffect} of listItemBehaviors()) {
      const propId = model.id;
      if (breakEffect === "wood_splinters") yield this.boards().map(p => p.root);
      const count = model.variantCount ?? 1;
      for (let i=0; i<count; i++) {
        yield [this.item(propId,i).root];
        if (breakEffect === "clay_vase_shards") yield this.fragments(i).map(p => p.root);
        if (breakEffect === "potion_vapor_pop") yield this.glassPieces(i).map(p => p.root);
      }
    }
    for (const jade of [false,true]) {
      yield [this.jar(reference(jade)).root, this.jar(reference(jade,true)).root];
      yield this.fragments(0,reference(jade)).map(p => p.root);
    }
    yield [this.wallHook().root];
    yield [this.curtainBeam(.5).root];
    yield [this.chest().root, this.chest(true).root];
  }

  /** The finite item and urn catalogue populated by warmup(), excluding debris and hardware. */
  *pickupRoots() {
    for (const [key, model] of this.models) {
      if (!FIXTURES.test(key)) yield model.root;
    }
  }

  wallHook() {
    return this.model("wallHook", () => buildHook(this.mats,true));
  }

  chest(locked = false) {
    return this.model(locked ? "chest:locked" : "chest", () => buildOakChestProp(this.mats, 0, locked)) as PropBuildResult<OakChestSockets>;
  }

  curtainBeam(width: number) {
    return this.model("curtain:" + width, () => buildCurtainBeam(this.mats, width));
  }

  spawn(id: string, seed: number, urn?: UrnShape): Template {
    if (!urn) return instance(this.item(id,seed));
    const result = instance(this.jar(urn));
    const base = reference(urn.jade,urn.height > referenceHeight);
    const radial = urn.radius / base.radius;
    for (const child of result.root.children) {
      if (!(child instanceof THREE.Mesh)) continue;
      child.scale.set(radial,urn.height / base.height,radial);
    }
    (result.sockets.centerOfMass as THREE.Object3D).position.y = urn.height/2;
    return { ...result, bounds:new THREE.Box3().setFromObject(result.root),
      colliderHint:{kind:"cylinder",center:[0,urn.height/2,0],radius:urn.radius,halfHeight:urn.height/2} };
  }

  shards(seed: number, urn?: UrnShape): Template[] {
    return this.fragments(seed,urn).map(source => {
      const part = instance(source);
      if (!urn) return part;
      const radial = urn.radius/referenceRadius;
      const scale = new THREE.Vector3(radial,urn.height/referenceHeight,radial);
      for (const child of part.root.children) if (child instanceof THREE.Mesh) child.scale.copy(scale);
      const bounds = new THREE.Box3(source.bounds.min.clone().multiply(scale),source.bounds.max.clone().multiply(scale));
      const center = bounds.getCenter((part.sockets.centerOfMass as THREE.Object3D).position);
      return {...part, bounds, colliderHint:{kind:"box",center:center.toArray(),
        halfExtents:bounds.getSize(new THREE.Vector3()).multiplyScalar(.5).toArray()}};
    });
  }

  dispose() {
    for (const model of this.models.values()) model.dispose();
    for (const parts of this.pieces.values()) for (const part of parts) part.dispose();
    this.models.clear();
    this.pieces.clear();
  }
}
