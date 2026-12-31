import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { getPotionPalette } from "../generators/props/dynamic/potionVial.js";
import { LIQUID_SHAPES, type LiquidShape } from "../graphics/liquidMarkAtlas.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { projectDecal, type DecalPatch } from "../graphics/surfaceDecal.js";
import { groups, type PhysicsWorld } from "../physics/physicsWorld.js";
import type { DungeonDirector, SavedLiquidMark } from "./dungeonDirector.js";

type Vec = { readonly x: number; readonly y: number; readonly z: number };

interface Drop {
  active: boolean;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  age: number;
  size: number;
  variant: number;
}

interface MarkRequest {
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly shape: LiquidShape;
  readonly variant: number;
  /** Seconds until the liquid arrives, and how long it takes to spread. */
  readonly delay: number;
  readonly spread: number;
}

interface LiveMark {
  readonly nodeId: number;
  readonly start: number;
  readonly count: number;
}

const MAX_DROPS = 64;
const MAX_VERTICES = 24576;
/** Older marks on a tile dry up once it holds this many vertices. */
const MAX_TILE_VERTICES = 7200;
/** Cutting a mark out of the stone is the expensive part, so late drops wait a frame or two. */
const MARKS_PER_FRAME = 3;
const GRAVITY = 9.81;
/** Relief of the masonry around its flat collision face, including the set-back joints. */
const RELIEF = 0.07;
const DROP_LIFE = 1.6;
const UP = new THREE.Vector3(0, 1, 0);

/** Fixed and moving scenery, but neither the lantern seal, hands nor other props. */
const SCENERY = (groups.prop & 0xffff0000) | (groups.scenery >>> 16);

/**
 * What a broken potion does to the room: ballistic drops that collide with the masonry through
 * Rapier rays, and the marks they leave on whatever stone they reach. Marks are cut from the
 * visible geometry once and then animate in the shader, so a dry dungeon costs nothing.
 */
export class PotionSplash {
  private readonly dropMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly dropProbe: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly drops: Drop[];
  private dropCursor = 0;

  private readonly markMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly markProbe: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly position = new THREE.BufferAttribute(new Float32Array(MAX_VERTICES * 3), 3);
  private readonly normal = new THREE.BufferAttribute(new Int8Array(MAX_VERTICES * 4), 4, true);
  private readonly mark = new THREE.BufferAttribute(new Float32Array(MAX_VERTICES * 4), 4);
  private readonly tint = new THREE.BufferAttribute(new Uint8Array(MAX_VERTICES * 4), 4, true);
  private marks: LiveMark[] = [];
  private used = 0;

  private readonly queue: MarkRequest[] = [];
  private director?: DungeonDirector;
  private ownerNodeId = -1;
  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private rngState = 0x2f6e2b1;

  constructor(
    private readonly root: THREE.Group,
    private readonly physics: PhysicsWorld,
    private readonly mats: MaterialLibrary,
    private readonly architecture?: THREE.Group
  ) {
    this.dropMesh = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(
      new THREE.IcosahedronGeometry(1, 1), mats.droplet, MAX_DROPS);
    this.dropMesh.name = "potion_splash_drops";
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dropMesh.setColorAt(0, new THREE.Color(0xffffff));
    this.dropMesh.count = 0;
    this.dropProbe = new THREE.InstancedMesh(this.dropMesh.geometry, mats.droplet, 1);
    this.dropProbe.instanceMatrix = this.dropMesh.instanceMatrix;
    this.dropProbe.instanceColor = this.dropMesh.instanceColor;
    this.drops = Array.from({ length: MAX_DROPS }, () => ({
      active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, size: 0, variant: 0,
    }));

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("normal", this.normal);
    geometry.setAttribute("aMark", this.mark);
    geometry.setAttribute("aTint", this.tint);
    for (const attribute of [this.position, this.normal, this.mark, this.tint]) attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setDrawRange(0, 3);
    this.markMesh = new THREE.Mesh(geometry, mats.liquidMark);
    this.markMesh.name = "potion_liquid_marks";
    this.markMesh.receiveShadow = true;
    this.markProbe = new THREE.Mesh(geometry, mats.liquidMark);
    this.markProbe.receiveShadow = true;
    for (const mesh of [this.dropMesh, this.markMesh]) {
      mesh.frustumCulled = false;
      mesh.visible = false;
      root.add(mesh);
    }
  }

  get markCount() { return this.marks.length; }
  get dropCount() { return this.dropMesh.count; }

  private rand(): number {
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 0x100000000;
  }

  private cast(origin: Vec, dir: Vec, distance: number): RAPIER.RayColliderIntersection | null {
    const { world, rapier } = this.physics;
    return world.castRayAndGetNormal(new rapier.Ray(origin, dir), distance, true,
      rapier.QueryFilterFlags.EXCLUDE_DYNAMIC, SCENERY);
  }

  /**
   * Burst a potion at its center of mass. `velocity` is its speed before the contact that broke it.
   * The liquid keeps going that way, so the surface it hits is the one the bottle was thrown at.
   */
  burst(origin: THREE.Vector3, velocity: Vec, variant: number, ownerNodeId = -1, director?: DungeonDirector): void {
    this.director = director;
    this.ownerNodeId = ownerNodeId;
    this.physics.world.updateSceneQueries();
    const incoming = new THREE.Vector3(velocity.x, velocity.y, velocity.z).clampLength(0, 7);
    const speed = incoming.length();
    const hit = this.findSurface(origin, incoming);
    if (hit) {
      this.hitSurface(hit.point, hit.normal, incoming, speed, variant);
    } else {
      for (let i = 0; i < 44; i++) {
        const dir = this.direction();
        this.emit(origin, dir.multiplyScalar(0.5 + this.rand() * 1.5).addScaledVector(incoming, 0.45), variant);
      }
    }
  }

  /** Straight ahead if the bottle was moving, otherwise the nearest surface around it. */
  private findSurface(origin: THREE.Vector3, incoming: THREE.Vector3) {
    const directions = [new THREE.Vector3(0, -1, 0)];
    for (let i = 0; i < 8; i++) directions.push(new THREE.Vector3(Math.cos(i * Math.PI / 4), 0, Math.sin(i * Math.PI / 4)));
    const speed = incoming.length();
    const ahead = incoming.clone().divideScalar(speed || 1);
    if (speed > 0.6) directions.unshift(ahead);
    let best: { point: THREE.Vector3; normal: THREE.Vector3 } | null = null, nearest = Infinity;
    for (const dir of directions) {
      const hit = this.cast(origin, dir, dir === ahead ? 0.3 : 0.13);
      if (!hit || hit.timeOfImpact <= 0 || hit.collider.parent()?.isKinematic()) continue;
      if (hit.timeOfImpact < nearest) {
        nearest = hit.timeOfImpact;
        best = {
          point: origin.clone().addScaledVector(dir, hit.timeOfImpact),
          normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z).normalize(),
        };
      }
      if (dir === ahead) break;
    }
    return best;
  }

  private direction(): THREE.Vector3 {
    const y = this.rand() * 2 - 1, a = this.rand() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  }

  private hitSurface(point: THREE.Vector3, normal: THREE.Vector3, incoming: THREE.Vector3, speed: number, variant: number) {
    const slide = incoming.clone().addScaledVector(normal, -incoming.dot(normal));
    const side = new THREE.Vector3().crossVectors(normal, Math.abs(normal.y) > 0.7 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    const over = new THREE.Vector3().crossVectors(side, normal);
    const around = (a: number) => side.clone().multiplyScalar(Math.cos(a)).addScaledVector(over, Math.sin(a));
    const wall = Math.abs(normal.y) < 0.5;
    const size = 0.17 + Math.min(speed, 6) * 0.015;

    this.queue.push({
      point, normal, up: around(this.rand() * Math.PI * 2), halfWidth: size, halfHeight: size * (0.9 + this.rand() * 0.15),
      shape: this.rand() < 0.5 ? "splatA" : "splatB", variant, delay: 0, spread: 0.12,
    });

    // A sheet of liquid races outward and strikes the same surface again further out.
    const start = point.clone().addScaledVector(normal, 0.035);
    for (let i = 0; i < 20; i++) {
      const dir = around((i + this.rand()) / 20 * Math.PI * 2);
      const reach = size * (0.75 + this.rand() * 1.1);
      const time = 0.05 + this.rand() * 0.05;
      const vel = dir.multiplyScalar(reach / time).addScaledVector(slide, 0.6).addScaledVector(normal, -0.035 / time);
      vel.y += GRAVITY * time * 0.5;
      this.emit(start, vel, variant);
    }
    // The rest bounces back into the room and falls.
    for (let i = 0; i < 24; i++) {
      const vel = around(this.rand() * Math.PI * 2).multiplyScalar(0.2 + this.rand() * 1.1)
        .addScaledVector(normal, 0.35 + this.rand() * (0.7 + speed * 0.18)).addScaledVector(slide, 0.3);
      if (wall) vel.y += 0.35;
      this.emit(start, vel, variant);
    }
    if (wall) this.runDown(point, normal, size, variant);
  }

  /** Liquid on a wall gathers into runs, and what reaches the ground collects there. */
  private runDown(point: THREE.Vector3, normal: THREE.Vector3, size: number, variant: number) {
    const start = point.clone().addScaledVector(normal, 0.05);
    const floor = this.cast(start, { x: 0, y: -1, z: 0 }, 2.6);
    const drop = floor ? floor.timeOfImpact : 1;
    const side = new THREE.Vector3().crossVectors(UP, normal).normalize();
    for (let i = 0; i < 5; i++) {
      const across = ((i + this.rand()) / 5 - 0.5) * 2;
      const from = -size * 0.36 * Math.sqrt(1 - across * across * 0.8);
      const length = Math.min(0.07 + this.rand() * this.rand() * 0.6, drop + from - 0.01);
      if (length < 0.04) continue;
      this.queue.push({
        point: point.clone().addScaledVector(side, across * size * 0.42).addScaledVector(UP, from - length / 2),
        normal, up: UP, halfWidth: 0.012 + this.rand() * this.rand() * 0.02, halfHeight: length / 2,
        shape: "run", variant, delay: 0.1 + this.rand() * 0.5, spread: 1 + length * 6,
      });
    }
    if (!floor || drop > 1.7) return;
    const pool = 0.07 + this.rand() * 0.025;
    this.queue.push({
      point: new THREE.Vector3(start.x, start.y - drop, start.z).addScaledVector(normal, 0.02),
      normal: UP, up: normal, halfWidth: pool * 1.5, halfHeight: pool,
      shape: "splatB", variant, delay: 0.35 + drop * 0.5, spread: 1.6,
    });
  }

  private emit(from: THREE.Vector3, vel: THREE.Vector3, variant: number) {
    const d = this.drops[this.dropCursor]!;
    this.dropCursor = (this.dropCursor + 1) % MAX_DROPS;
    d.active = true;
    d.pos.copy(from);
    d.vel.copy(vel);
    d.age = 0;
    const big = this.rand();
    d.size = 0.0024 + big * big * big * 0.0066;
    d.variant = variant;
  }

  /** Round when it falls straight on, a streak when it grazes. */
  private land(d: Drop, point: THREE.Vector3, normal: THREE.Vector3) {
    const along = d.vel.clone().addScaledVector(normal, -d.vel.dot(normal));
    const speed = d.vel.length();
    const steep = Math.max(0.5, Math.abs(d.vel.dot(normal)) / Math.max(0.01, speed));
    const width = d.size * (1.7 + Math.min(1.4, speed * 0.35));
    if (along.lengthSq() < 1e-4) along.set(normal.y, normal.z, normal.x);
    this.queue.push({
      point, normal, up: along.negate().normalize(), halfWidth: width, halfHeight: width / steep,
      shape: "drop", variant: d.variant, delay: 0, spread: 0.05,
    });
    if (Math.abs(normal.y) < 0.5 && d.size > 0.005) {
      const length = 0.05 + this.rand() * 0.12;
      this.queue.push({
        point: point.clone().addScaledVector(UP, -length / 2), normal, up: UP,
        halfWidth: width, halfHeight: length / 2,
        shape: "run", variant: d.variant, delay: 0.15 + this.rand() * 0.6, spread: 1.4 + length * 6,
      });
    }
  }

  /** Every tile under the mark keeps its own part, so liquid always belongs to the visit it landed in. */
  private place(request: MarkRequest) {
    const reach = Math.max(request.halfWidth, request.halfHeight);
    if (!this.architecture) return this.placeFlat(request);
    const local = new THREE.Vector3(), quat = new THREE.Quaternion();
    for (const tile of this.architecture.children) {
      const nodeId = tile.userData.nodeId as number | undefined;
      const half = tile.userData.halfSize as number | undefined;
      if (nodeId === undefined || half === undefined) continue;
      quat.copy(tile.quaternion).invert();
      local.copy(request.point).sub(tile.position).applyQuaternion(quat);
      const outside = Math.max(Math.abs(local.x), Math.abs(local.z)) - half;
      if (outside > reach + RELIEF) continue;
      if (outside > 0 && !this.reaches(request, tile, local, half)) continue;
      const patch = projectDecal(tile, {
        point: local, normal: request.normal.clone().applyQuaternion(quat), up: request.up.clone().applyQuaternion(quat),
        halfWidth: request.halfWidth, halfHeight: request.halfHeight, depth: RELIEF,
      });
      if (patch) this.store(nodeId, tile.position, tile.quaternion, patch, request);
    }
  }

  /** A puddle must not continue on the far side of a wall. */
  private reaches(request: MarkRequest, tile: THREE.Object3D, local: THREE.Vector3, half: number): boolean {
    const inner = half - 0.03;
    const start = request.point.clone().addScaledVector(request.normal, 0.05);
    const target = new THREE.Vector3(
      THREE.MathUtils.clamp(local.x, -inner, inner), local.y, THREE.MathUtils.clamp(local.z, -inner, inner)
    ).applyQuaternion(tile.quaternion).add(tile.position).addScaledVector(request.normal, 0.05);
    const path = target.sub(start);
    const length = path.length();
    return length < 1e-4 || !this.cast(start, path.divideScalar(length), length);
  }

  /** Physics-only worlds have no stone to cut from. */
  private placeFlat(request: MarkRequest) {
    const { point, normal, halfWidth, halfHeight } = request;
    const v = request.up.clone().addScaledVector(normal, -request.up.dot(normal)).normalize();
    const u = new THREE.Vector3().crossVectors(v, normal);
    const uv = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);
    const position = new Float32Array(18), normals = new Float32Array(18);
    for (let i = 0; i < 6; i++) {
      point.clone().addScaledVector(u, uv[i * 2]! * halfWidth).addScaledVector(v, uv[i * 2 + 1]! * halfHeight).toArray(position, i * 3);
      normal.toArray(normals, i * 3);
    }
    this.store(this.ownerNodeId, new THREE.Vector3(), new THREE.Quaternion(), { position, normal: normals, uv }, request);
  }

  private store(nodeId: number, origin: THREE.Vector3, turn: THREE.Quaternion, patch: DecalPatch, request: MarkRequest) {
    const saved: SavedLiquidMark = {
      ...patch, origin: origin.toArray(), turn: turn.toArray(),
      shape: LIQUID_SHAPES[request.shape], aspect: Math.min(60, Math.round(request.halfHeight / request.halfWidth)), variant: request.variant,
      born: this.mats.fogTime + request.delay, spread: request.spread,
    };
    const list = nodeId >= 0 ? this.director?.getNodeState(nodeId).splats : undefined;
    if (list) {
      list.push(saved);
      let total = 0;
      for (const m of list) total += m.position.length / 3;
      while (list.length > 1 && total > MAX_TILE_VERTICES) total -= list.shift()!.position.length / 3;
    }
    this.show(nodeId, saved);
  }

  private show(nodeId: number, saved: SavedLiquidMark) {
    const count = saved.position.length / 3;
    if (count > MAX_VERTICES) return;
    while (this.used + count > MAX_VERTICES) {
      const oldest = this.marks[0]!;
      this.keep(m => m !== oldest);
    }
    const origin = new THREE.Vector3(...saved.origin), turn = new THREE.Quaternion(...saved.turn);
    const p = new THREE.Vector3();
    // The clock restarts with the app. A mark from the future has simply dried.
    const born = saved.born > this.mats.fogTime + 10 ? -1000 : saved.born;
    this.color.setHex(getPotionPalette(saved.variant).splatHex);
    for (let i = 0; i < count; i++) {
      const at = this.used + i;
      p.fromArray(saved.position, i * 3).applyQuaternion(turn).add(origin);
      this.position.setXYZ(at, p.x, p.y, p.z);
      p.fromArray(saved.normal, i * 3).applyQuaternion(turn);
      this.normal.setXYZW(at, p.x, p.y, p.z, 0);
      this.mark.setXYZW(at, saved.uv[i * 2]!, saved.uv[i * 2 + 1]!, born, saved.spread);
      this.tint.setXYZW(at, this.color.r, this.color.g, this.color.b, (saved.shape + saved.aspect * 4) / 255);
    }
    this.marks.push({ nodeId, start: this.used, count });
    this.touch(this.used, count);
    this.used += count;
    this.present();
  }

  private touch(start: number, count: number) {
    for (const attribute of [this.position, this.normal, this.mark, this.tint]) {
      attribute.addUpdateRange(start * attribute.itemSize, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  private present() {
    this.markMesh.geometry.setDrawRange(0, Math.max(3, this.used));
    this.markMesh.visible = this.used > 0;
  }

  /** Drop marks and close the gaps they leave in the shared buffers. */
  private keep(test: (mark: LiveMark) => boolean) {
    const next: LiveMark[] = [];
    let used = 0;
    for (const m of this.marks) {
      if (!test(m)) continue;
      if (m.start !== used) {
        for (const attribute of [this.position, this.normal, this.mark, this.tint])
          attribute.array.copyWithin(used * attribute.itemSize, m.start * attribute.itemSize, (m.start + m.count) * attribute.itemSize);
      }
      next.push({ ...m, start: used });
      used += m.count;
    }
    if (next.length === this.marks.length) return;
    this.marks = next;
    this.used = used;
    for (const attribute of [this.position, this.normal, this.mark, this.tint]) attribute.clearUpdateRanges();
    if (used) this.touch(0, used);
    this.present();
  }

  mountNode(nodeId: number, saved: readonly SavedLiquidMark[]) {
    for (const mark of saved) this.show(nodeId, mark);
  }

  unmountNode(nodeId: number) {
    this.keep(m => m.nodeId !== nodeId);
  }

  update(dt: number) {
    let count = 0;
    if (this.drops.some(d => d.active)) this.physics.world.updateSceneQueries();
    const drag = Math.exp(-0.9 * dt);
    for (const d of this.drops) {
      if (!d.active) continue;
      d.age += dt;
      d.vel.y -= GRAVITY * dt;
      d.vel.multiplyScalar(drag);
      const speed = d.vel.length(), step = speed * dt;
      const hit = step > 1e-6 ? this.cast(d.pos, d.vel.clone().divideScalar(speed), step) : null;
      if (hit) {
        d.active = false;
        // Moving scenery takes no marks, because they would stay behind in the air.
        if (hit.timeOfImpact > 0 && !hit.collider.parent()?.isKinematic()) {
          const point = d.pos.clone().addScaledVector(d.vel, hit.timeOfImpact / speed);
          this.land(d, point, new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z).normalize());
        }
        continue;
      }
      if (d.age > DROP_LIFE) {
        d.active = false;
        continue;
      }
      d.pos.addScaledVector(d.vel, dt);
      const stretch = 1 + Math.min(1.6, speed * 0.3);
      this.quat.setFromUnitVectors(UP, this.scale.copy(d.vel).divideScalar(speed || 1));
      this.scale.set(d.size / Math.sqrt(stretch), d.size * stretch, d.size / Math.sqrt(stretch));
      this.dropMesh.setMatrixAt(count, this.matrix.compose(d.pos, this.quat, this.scale));
      this.dropMesh.setColorAt(count++, this.color.setHex(getPotionPalette(d.variant).splatHex).multiplyScalar(0.45));
    }
    this.dropMesh.count = count;
    this.dropMesh.visible = count > 0;
    if (count) {
      this.dropMesh.instanceMatrix.needsUpdate = true;
      this.dropMesh.instanceColor!.needsUpdate = true;
    }
    for (let i = 0; i < MARKS_PER_FRAME && this.queue.length; i++) this.place(this.queue.shift()!);
  }

  clear() {
    for (const d of this.drops) d.active = false;
    this.dropMesh.count = 0;
    this.dropMesh.visible = false;
    this.queue.length = 0;
    this.keep(() => false);
    this.rngState = 0x2f6e2b1;
  }

  /** Detached twins that upload the real buffers without showing them. */
  *warmup(): Generator<THREE.Object3D[]> {
    yield [this.dropProbe, this.markProbe];
  }

  dispose() {
    this.clear();
    this.dropProbe.dispose();
    this.dropMesh.dispose();
    this.dropMesh.geometry.dispose();
    this.markMesh.geometry.dispose();
    this.root.remove(this.dropMesh, this.markMesh);
  }
}
