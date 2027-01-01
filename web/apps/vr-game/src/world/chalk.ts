import * as THREE from "three";
import type { ContinuousCue } from "../audio/effects/scrape.js";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { HandSide } from "../core/types.js";
import { CHALK } from "../generators/props/dynamic/worksParts.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { projectDecal } from "../graphics/surfaceDecal.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { Pulse } from "./interactionContracts.js";
import type { LiveGrabbable } from "./propHand.js";

/** One piece of a stroke, cut out of the stone it lies on. In world space, because the room of a visit never moves. */
export interface ChalkMark {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly uv: Float32Array;
}

const MAX_VERTICES = 65536;
/** The oldest strokes of a tile wear off once it holds more than this. Enough for about twelve metres of line. */
export const MAX_TILE_CHALK = 12000;
/** Distance between two pieces of a stroke, half its width, and how deep into the joints the chalk gets. */
const STEP = 0.014, HALF_WIDTH = 0.009, GROOVE = 0.035;
/** How close the tip has to be to the stone. */
const TOUCH = 0.016;
const SCENERY = (groups.prop & 0xffff0000) | (groups.scenery >>> 16);

interface Stroke { readonly last: THREE.Vector3; readonly tip: THREE.Vector3; cue?: ContinuousCue; speed: number; buzz: number; away: number }

/** Lines that a held piece of chalk leaves on every stone it touches. They belong to the visit they were drawn in. */
export class Chalk {
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly probe: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly position = new THREE.BufferAttribute(new Float32Array(MAX_VERTICES * 3), 3);
  private readonly normal = new THREE.BufferAttribute(new Int8Array(MAX_VERTICES * 4), 4, true);
  private readonly uv = new THREE.BufferAttribute(new Float32Array(MAX_VERTICES * 2), 2);
  private readonly mounted = new Map<number, readonly ChalkMark[]>();
  private readonly strokes: Partial<Record<HandSide, Stroke>> = {};
  private used = 0;
  private readonly axis = new THREE.Vector3();

  constructor(private readonly root: THREE.Group, private readonly physics: PhysicsWorld, private readonly sound: SoundEngine,
    mats: MaterialLibrary, private readonly architecture?: THREE.Group) {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of [["position", this.position], ["normal", this.normal], ["uv", this.uv]] as const) {
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.setDrawRange(0, 3);
    this.mesh = new THREE.Mesh(geometry, mats.chalk);
    this.probe = new THREE.Mesh(geometry, mats.chalk);
    for (const mesh of [this.mesh, this.probe]) mesh.receiveShadow = true;
    this.mesh.name = "chalk_marks";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    root.add(this.mesh);
  }

  get vertexCount() { return this.used; }

  /** One hand with what it holds. Draws where the tip touches still stone. */
  draw(side: HandSide, item: LiveGrabbable | undefined, dt: number, director: DungeonDirector, pulse: Pulse) {
    const touch = item?.propId === "chalk_stub" ? this.touch(item) : undefined;
    let stroke = this.strokes[side];
    if (!touch) {
      // A hand that trembles must not chop the sound into pieces.
      if (stroke && (stroke.away += dt) > 0.05) this.lift(side);
      return;
    }
    if (!stroke) this.strokes[side] = stroke = { last: touch.point.clone(), tip: touch.point.clone(), speed: 0, buzz: 0, away: 0 };
    stroke.away = 0;
    const moved = touch.point.distanceTo(stroke.last), fast = touch.point.distanceTo(stroke.tip) / dt;
    stroke.tip.copy(touch.point);
    stroke.speed += (Math.min(2, fast) - stroke.speed) * Math.min(1, dt * 18);
    if (moved >= STEP) {
      // Too far for one movement. The tip has jumped to another stone.
      if (moved < 0.15) {
        this.mark(stroke.last, touch.point, touch.normal, director);
        stroke.cue ??= this.sound.startScrape?.(3.4);
        stroke.buzz -= moved;
        if (stroke.buzz <= 0) {
          stroke.buzz = 0.025;
          pulse(Math.min(0.22, 0.08 + fast * 0.1), 10);
        }
      }
      stroke.last.copy(touch.point);
    }
    stroke.cue?.setIntensity(Math.min(1, stroke.speed * 0.9));
  }

  private lift(side: HandSide) {
    this.strokes[side]?.cue?.stop();
    delete this.strokes[side];
  }

  /** Stone under the front end of the chalk, or beside it when it lies flat on a wall. */
  private touch(item: LiveGrabbable) {
    const { world, rapier } = this.physics, turn = item.built.root.quaternion, base = item.body.translation();
    const point = (x: number) => new THREE.Vector3(x, CHALK.radius, 0).applyQuaternion(turn).add(base);
    const tip = point(CHALK.half - CHALK.radius);
    const near = world.projectPoint(tip, false, rapier.QueryFilterFlags.EXCLUDE_DYNAMIC | rapier.QueryFilterFlags.EXCLUDE_KINEMATIC, SCENERY);
    if (!near) return;
    const on = new THREE.Vector3().copy(near.point), away = on.distanceTo(tip);
    if (away > CHALK.radius + TOUCH || (!near.isInside && away < 1e-5)) return;
    const normal = this.axis.copy(tip).sub(on).multiplyScalar(near.isInside ? -1 : 1);
    if (normal.lengthSq() < 1e-10) return;
    return { point: on, normal: normal.normalize().clone() };
  }

  private mark(from: THREE.Vector3, to: THREE.Vector3, normal: THREE.Vector3, director: DungeonDirector) {
    if (!this.architecture) return;
    const middle = from.clone().add(to).multiplyScalar(0.5), up = to.clone().sub(from), length = up.length();
    up.divideScalar(length);
    if (Math.abs(up.dot(normal)) > 0.95) return;
    // The air in front of the stone tells which tile it belongs to.
    const local = new THREE.Vector3(), back = new THREE.Quaternion();
    const tiles = this.architecture.children.flatMap(tile => {
      const nodeId = tile.userData.nodeId as number | undefined, half = tile.userData.halfSize as number | undefined;
      if (nodeId === undefined || half === undefined) return [];
      local.copy(middle).addScaledVector(normal, 0.03).sub(tile.position).applyQuaternion(back.copy(tile.quaternion).invert());
      return [{ tile, nodeId, outside: Math.max(Math.abs(local.x), Math.abs(local.z)) - half }];
    }).filter(t => t.outside < 0.3).sort((a, b) => a.outside - b.outside);
    for (const { tile, nodeId } of tiles) {
      back.copy(tile.quaternion).invert();
      const patch = projectDecal(tile, {
        point: middle.clone().sub(tile.position).applyQuaternion(back), normal: normal.clone().applyQuaternion(back), up: up.clone().applyQuaternion(back),
        halfWidth: HALF_WIDTH, halfHeight: length / 2 + 0.003, depth: GROOVE,
      }, 0.0012);
      if (!patch) continue;
      const turn = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(tile.quaternion));
      const saved: ChalkMark = { ...patch };
      new THREE.BufferAttribute(saved.position, 3).applyMatrix4(new THREE.Matrix4().compose(tile.position, tile.quaternion, new THREE.Vector3(1, 1, 1)));
      new THREE.BufferAttribute(saved.normal, 3).applyMatrix3(turn);
      this.keep(nodeId, saved, director);
      return;
    }
  }

  private keep(nodeId: number, mark: ChalkMark, director: DungeonDirector) {
    const list = director.getNodeState(nodeId).chalk;
    list.push(mark);
    let total = 0;
    for (const m of list) total += m.position.length / 3;
    if (total > MAX_TILE_CHALK) {
      // A tenth at once, so that a full wall is not copied again for every new piece.
      let gone = 0;
      while (total > MAX_TILE_CHALK * 0.9) total -= list[gone++]!.position.length / 3;
      list.splice(0, gone);
      this.mounted.set(nodeId, list);
      this.rebuild();
    } else if (this.mounted.has(nodeId)) this.append(mark);
  }

  private append({ position, normal, uv }: ChalkMark) {
    const count = position.length / 3, start = this.used;
    if (start + count > MAX_VERTICES) return;
    this.position.array.set(position, start * 3);
    this.uv.array.set(uv, start * 2);
    for (let i = 0; i < count; i++) this.normal.setXYZ(start + i, normal[i * 3]!, normal[i * 3 + 1]!, normal[i * 3 + 2]!);
    this.used += count;
    for (const attribute of [this.position, this.normal, this.uv]) {
      attribute.addUpdateRange(start * attribute.itemSize, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, this.used);
    this.mesh.visible = true;
  }

  private rebuild() {
    this.used = 0;
    for (const attribute of [this.position, this.normal, this.uv]) attribute.clearUpdateRanges();
    for (const list of this.mounted.values()) for (const mark of list) this.append(mark);
    this.mesh.visible = this.used > 0;
  }

  mount(nodeId: number, marks: readonly ChalkMark[]) {
    this.mounted.set(nodeId, marks);
    for (const mark of marks) this.append(mark);
  }

  unmount(nodeId: number) {
    const marks = this.mounted.get(nodeId);
    this.mounted.delete(nodeId);
    if (marks?.length) this.rebuild();
  }

  clear() {
    for (const side of ["left", "right"] as const) this.lift(side);
    this.mounted.clear();
    this.rebuild();
  }

  *warmup(): Generator<THREE.Object3D[]> { yield [this.probe]; }

  dispose() {
    this.clear();
    this.mesh.geometry.dispose();
    this.root.remove(this.mesh);
  }
}
