import * as THREE from "three";
import {
  d1,
  EXPLORER_PRESETS,
  floorPlanVisibleSet,
  inGrid,
  tileKey,
  visibleComponent,
  type FloorPlanGraph,
  type PlacedRoom,
  type SpaceSession,
  type Tile,
  type TileWalls,
  type VirtualNode,
  type VisibleTileCell,
  type VisibleWorld,
  type WalkableMask,
} from "@vision-spaces/engine";
import {
  DEFAULT_CEILING_HEIGHT,
  DEFAULT_TILE_SIZE,
  gridToWorld,
  type GridTransform,
} from "../core/types.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { getPropGenerator } from "../generators/core/registry.js";
import type { Cardinal, WallMountAnchor } from "../generators/core/types.js";
import { disposeOwnedGeometries, hashInt } from "../generators/core/uvTools.js";
import { buildGoldCoinProp } from "../generators/props/collectibles/goldCoin.js";
import { buildUrn } from "../generators/props/dynamic/clayVase.js";
import { buildHangingChainProp } from "../generators/props/dynamic/hangingChain.js";
import { buildLanternProp } from "../generators/props/hero/lantern.js";
import type { DoorwayMark } from "../generators/structures/doorwayArches.js";
import { AmbientDust } from "../graphics/atmosphere.js";
import { LightingRig } from "../graphics/lighting.js";
import { MaterialLibrary } from "../graphics/materialLibrary.js";
import { buildTileAssembly } from "../graphics/tileBuilder.js";
import { WallSpanPlanner, type WallSpanSessionView } from "../graphics/wallSpanPlanner.js";

/** Wire payload sent from the landing page / 2D Explorer to `embed.html`. */
export interface EmbedSessionSnapshot {
  readonly playArea: WalkableMask;
  readonly nodes: readonly VirtualNode[];
  readonly edges: readonly (readonly [number, number])[];
  readonly rooms: readonly PlacedRoom[];
  readonly timeline: readonly number[];
  readonly seed: number;
  readonly tileSize?: number;
}

export type EmbedInboundMessage =
  | { readonly type: "load_session"; readonly snapshot: EmbedSessionSnapshot }
  | {
      readonly type: "set_step";
      readonly nodeId: number;
      readonly timelineIdx: number;
      readonly playing: boolean;
      readonly stepDurationMs: number;
    }
  | { readonly type: "set_visible"; readonly visible: boolean };

export type EmbedOutboundMessage =
  | { readonly type: "embed_ready" }
  | { readonly type: "embed_error"; readonly message: string }
  | { readonly type: "camera_pose"; readonly angleDeg: number; readonly nodeId: number }
  | { readonly type: "user_drag_start" };

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

function doorwayMark(
  from: VirtualNode,
  to: VirtualNode,
  rooms: readonly PlacedRoom[]
): DoorwayMark | undefined {
  if (from.kind === "corridor" && to.kind === "spur") return "spur";
  if (from.kind === "spur" || to.kind === "spur" || from.kind === to.kind) return;
  const entering = to.kind === "room";
  const door = entering ? to : from;
  const room = door.roomId === null ? undefined : rooms[door.roomId];
  if (!room || (entering ? room.role === "start" : room.role === "final")) return;
  const doors = room.doorNodeIds;
  if (doors[entering ? 0 : doors.length - 1] === door.id) return "forward";
}

/**
 * Lightweight, physics-free graph facade over a serialized `SpaceSession` snapshot.
 * Computes exact r=1 `VisibleWorld` via `@vision-spaces/engine` and feeds `WallSpanPlanner`.
 */
export class SnapshotGraph implements WallSpanSessionView {
  readonly playArea: WalkableMask;
  readonly nodes: readonly VirtualNode[];
  readonly rooms: readonly PlacedRoom[];
  readonly timeline: readonly number[];
  readonly seed: number;
  private readonly adj: number[][];
  private readonly edgeSet = new Set<string>();
  private readonly blockedSet: Set<string>;
  private readonly fp: FloorPlanGraph;

  constructor(snap: EmbedSessionSnapshot) {
    this.playArea = snap.playArea;
    this.nodes = snap.nodes;
    this.rooms = snap.rooms;
    this.timeline = snap.timeline;
    this.seed = snap.seed;
    this.blockedSet = new Set(snap.playArea.blocked.map(tileKey));
    this.adj = Array.from({ length: snap.nodes.length }, () => []);
    for (const [u, v] of snap.edges) {
      if (u < snap.nodes.length && v < snap.nodes.length) {
        this.adj[u]!.push(v);
        this.adj[v]!.push(u);
        this.edgeSet.add(`${Math.min(u, v)}:${Math.max(u, v)}`);
      }
    }
    this.fp = {
      width: snap.playArea.width,
      height: snap.playArea.height,
      pos: snap.nodes.map((n) => n.tile),
      edges: snap.edges,
    };
  }

  getNodes(): readonly VirtualNode[] {
    return this.nodes;
  }

  getNeighbors(nodeId: number): readonly number[] {
    return this.adj[nodeId] ?? [];
  }

  getRooms(): readonly PlacedRoom[] {
    return this.rooms;
  }

  getTimeline(): readonly number[] {
    return this.timeline;
  }

  getVisibleWorld(activeNodeId: number): VisibleWorld {
    const node = this.nodes[activeNodeId];
    if (!node) return { playerNodeId: activeNodeId, playerTile: [0, 0], cells: [], visibleNodeIds: [] };
    const vis = floorPlanVisibleSet(this.fp, this.adj, activeNodeId, "box");
    const comp = visibleComponent(this.fp, this.adj, activeNodeId, vis);
    const tileOwner = new Map<string, number>();
    for (const nid of comp) tileOwner.set(tileKey(this.nodes[nid]!.tile), nid);

    const [px, py] = node.tile;
    const cells: VisibleTileCell[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const tile: Tile = [px + dx, py + dy];
        if (!inGrid(this.playArea.width, this.playArea.height, tile)) continue;
        const k = tileKey(tile);
        const ownerId = tileOwner.get(k);
        if (ownerId !== undefined) {
          const onode = this.nodes[ownerId]!;
          const walls = { N: true, E: true, S: true, W: true };
          for (const nbrId of this.adj[ownerId]!) {
            if (!tileOwner.has(tileKey(this.nodes[nbrId]!.tile))) continue;
            const [nx, ny] = this.nodes[nbrId]!.tile;
            const ddx = nx - tile[0];
            const ddy = ny - tile[1];
            if (ddy === 1) walls.N = false;
            else if (ddy === -1) walls.S = false;
            else if (ddx === 1) walls.E = false;
            else if (ddx === -1) walls.W = false;
          }
          cells.push({
            tile,
            isFloor: true,
            virtualNodeId: ownerId,
            kind: onode.kind,
            isBlocked: false,
            roomId: onode.roomId,
            walls,
          });
        } else {
          cells.push({
            tile,
            isFloor: false,
            virtualNodeId: null,
            kind: null,
            isBlocked: this.blockedSet.has(k),
            roomId: null,
            walls: { N: true, E: true, S: true, W: true },
          });
        }
      }
    }
    return { playerNodeId: activeNodeId, playerTile: node.tile, cells, visibleNodeIds: comp };
  }

  hasEdge(u: number, v: number): boolean {
    return this.edgeSet.has(`${Math.min(u, v)}:${Math.max(u, v)}`);
  }
}

interface CachedTile {
  readonly signature: string;
  readonly nodeId: number;
  readonly group: THREE.Group;
  readonly chains: readonly THREE.Object3D[];
}

function normalizeAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function lerpAngle(a: number, b: number, t: number): number {
  return a + normalizeAngle(b - a) * t;
}

/**
 * Pure-visual, Rapier-free 3D walk-through preview rendered with `vr-game`'s exact
 * procedural wall/floor/ceiling kits, `MaterialLibrary` ($r=1$ lantern fog & ground mist),
 * `AmbientDust`, decorative props, and foreground swaying brass lantern.
 */
export class EmbedWalkPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly mats: MaterialLibrary;
  private readonly lighting: LightingRig;
  private readonly dust: AmbientDust;
  private readonly tilesRoot = new THREE.Group();
  private readonly lanternGroup = new THREE.Group();
  private readonly lanternPivot = new THREE.Group();
  private readonly lanternLight: THREE.PointLight;
  private readonly flameMesh: THREE.Mesh;

  private graph: SnapshotGraph | null = null;
  private transform: GridTransform = {
    width: 5,
    height: 5,
    tileSize: DEFAULT_TILE_SIZE,
    ceilingHeight: DEFAULT_CEILING_HEIGHT,
  };
  private spanPlanner: WallSpanPlanner | null = null;
  private readonly mounted = new Map<string, CachedTile>();
  private readonly cache = new Map<string, CachedTile>();
  private readonly activeChains: THREE.Object3D[] = [];
  private static readonly CACHE_LIMIT = 48;

  // Playback & smooth camera interpolation state
  private activeNodeId = 0;
  private timelineIdx = 0;
  private playing = false;
  private stepDurationSec = 0.72;
  private moveFrom = new THREE.Vector3();
  private moveControl = new THREE.Vector3();
  private moveTo = new THREE.Vector3();
  private moveProgress = 1;
  private currentPos = new THREE.Vector3();
  private prevPos = new THREE.Vector3();
  private baseYaw = 0;
  private lookYaw = 0;
  private lookPitch = -0.08;
  private hoverYaw = 0;
  private hoverPitch = 0;
  private dragging = false;
  private hasDragged = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragBaseYaw = 0;
  private dragBasePitch = 0;
  private walkPhase = 0;
  private elapsed = 0;
  private lanternSwayX = 0;
  private lanternSwayZ = 0;
  private currentHoldFwd = 0.34;
  private prevVelX = 0;
  private prevVelZ = 0;
  private lastPostedDeg = 9999;
  private lastPostedTime = 0;
  private visible = true;
  private rafId = 0;
  private lastFrameMs = 0;
  private disposed = false;

  // Scratch vectors
  private readonly lanternPos = new THREE.Vector3();
  private readonly anchorPos = new THREE.Vector3();
  private readonly camFwd = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();

  private readonly onPose?: (angleDeg: number, nodeId: number) => void;
  private readonly onFirstDrag?: () => void;

  constructor(
    private readonly container: HTMLElement,
    callbacks?: {
      onPose?: (angleDeg: number, nodeId: number) => void;
      onFirstDrag?: () => void;
    }
  ) {
    ensureGeneratorsRegistered();
    this.onPose = callbacks?.onPose;
    this.onFirstDrag = callbacks?.onFirstDrag;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = false;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    container.appendChild(this.renderer.domElement);

    // Portrait aspect (~0.76) needs a wider vertical FOV (~86 deg -> ~71 deg horizontal)
    // so narrow 50cm corridors show both walls, floor flagstones, alcoves, and ceiling together.
    this.camera = new THREE.PerspectiveCamera(86, 3 / 4, 0.04, 24);
    this.scene.add(this.tilesRoot);

    this.mats = new MaterialLibrary(this.renderer, 512);
    this.mats.ensureFloorReady();
    this.lighting = new LightingRig(this.scene, this.renderer);
    this.applyPreviewLighting(DEFAULT_TILE_SIZE);

    // Foreground swaying brass lantern + warm r=1 point light
    const lanternProp = buildLanternProp(this.mats);
    this.flameMesh = lanternProp.sockets.flameMesh;
    this.lanternLight = new THREE.PointLight(0xffd299, 3.45, 3.4, 1.6);
    lanternProp.sockets.flameOrigin.add(this.lanternLight);
    // Hang lantern below pivot so sway rotates naturally around the top bail ring
    lanternProp.root.position.y = -0.145;
    lanternProp.root.scale.setScalar(0.88);
    this.lanternPivot.add(lanternProp.root);
    this.lanternGroup.add(this.lanternPivot);
    this.scene.add(this.lanternGroup);

    this.dust = new AmbientDust(this.mats);
    this.scene.add(this.dust.mesh);

    this.bindInput();
    this.resize();
    window.addEventListener("resize", this.handleResize);
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  loadSession(snapshot: EmbedSessionSnapshot): void {
    this.clearTiles();
    const tileSize = snapshot.tileSize ?? DEFAULT_TILE_SIZE;
    this.graph = new SnapshotGraph(snapshot);
    this.transform = {
      width: snapshot.playArea.width,
      height: snapshot.playArea.height,
      tileSize,
      ceilingHeight: DEFAULT_CEILING_HEIGHT,
    };
    this.spanPlanner = new WallSpanPlanner(snapshot.seed);
    this.applyPreviewLighting(tileSize);
    this.lanternLight.distance = Math.max(3.0, tileSize * 4.4);
    this.lanternLight.intensity = 2.75 + tileSize * 1.45;

    const firstId = snapshot.timeline[0] ?? 0;
    this.activeNodeId = firstId;
    this.timelineIdx = 0;
    const node = this.graph.nodes[firstId];
    if (node) {
      const wp = gridToWorld(node.tile, this.transform, 0);
      this.currentPos.copy(wp);
      this.prevPos.copy(wp);
      this.moveFrom.copy(wp);
      this.moveControl.copy(wp);
      this.moveTo.copy(wp);
      this.moveProgress = 1;
      this.baseYaw = this.computeLookAheadYaw(firstId, 0);
    }
    this.lookYaw = 0;
    this.lookPitch = -0.08;
    this.syncVisibleTiles(this.activeNodeId);
    this.emitPose(true);
  }

  setStep(nodeId: number, timelineIdx: number, playing: boolean, stepDurationMs: number): void {
    if (!this.graph) return;
    const node = this.graph.nodes[nodeId];
    if (!node) return;

    const prevNodeId = this.activeNodeId;
    const prevNode = this.graph.nodes[prevNodeId];
    this.playing = playing;
    this.stepDurationSec = Math.max(0.2, Math.min(2.5, stepDurationMs / 1000));

    const targetWorld = gridToWorld(node.tile, this.transform, 0);
    const adjacent =
      prevNode !== undefined &&
      prevNodeId !== nodeId &&
      d1(prevNode.tile, node.tile) === 1 &&
      this.graph.hasEdge(prevNodeId, nodeId);

    if (prevNodeId !== nodeId) {
      if (adjacent) {
        // Smoothly glide from current interpolated position into the new tile with a soft corner arc
        this.moveFrom.copy(this.currentPos);
        this.moveTo.copy(targetWorld);
        const cornerMid = gridToWorld(prevNode.tile, this.transform, 0);
        this.moveControl.lerpVectors(this.moveFrom, this.moveTo, 0.5).lerp(cornerMid, 0.25);
        this.moveProgress = 0;
      } else {
        this.currentPos.copy(targetWorld);
        this.prevPos.copy(targetWorld);
        this.moveFrom.copy(targetWorld);
        this.moveControl.copy(targetWorld);
        this.moveTo.copy(targetWorld);
        this.moveProgress = 1;
        this.baseYaw = this.computeLookAheadYaw(nodeId, timelineIdx);
      }
      this.activeNodeId = nodeId;
      this.timelineIdx = timelineIdx;
      this.syncVisibleTiles(nodeId);
      this.emitPose(true);
    } else {
      this.timelineIdx = timelineIdx;
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.lastFrameMs = performance.now();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.handleResize);
    this.unbindInput();
    this.clearTiles();
    this.dust.dispose();
    this.mats.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  // ---------------------------------------------------------------------------
  // Visible Tile Mounting & Decorative Static Props (Zero Physics)
  // ---------------------------------------------------------------------------

  private syncVisibleTiles(activeNodeId: number): void {
    if (!this.graph || !this.spanPlanner) return;
    const vis = this.graph.getVisibleWorld(activeNodeId);
    const desired = new Set<string>();

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null || cell.kind === null) continue;
      const key = tileKey(cell.tile);
      desired.add(key);
      const tile = this.prepareTile(cell);
      const existing = this.mounted.get(key);
      if (existing === tile) continue;
      if (existing) this.detachTile(key, existing);
      this.tilesRoot.add(tile.group);
      this.mounted.set(key, tile);
    }

    for (const [key, tile] of this.mounted) {
      if (!desired.has(key)) this.detachTile(key, tile);
    }

    this.activeChains.length = 0;
    for (const tile of this.mounted.values()) {
      this.activeChains.push(...tile.chains);
    }
  }

  private prepareTile(cell: VisibleTileCell): CachedTile {
    const graph = this.graph!;
    const id = cell.virtualNodeId!;
    const nodes = graph.nodes;
    const rooms = graph.rooms;
    const node = nodes[id]!;

    const doorwayArches: Cardinal[] = [];
    const doorwayMarks: Partial<Record<Cardinal, DoorwayMark>> = {};
    for (const nbrId of graph.getNeighbors(id)) {
      const nbr = nodes[nbrId]!;
      if (nbr.kind !== node.kind) {
        const dx = nbr.tile[0] - node.tile[0];
        const dy = nbr.tile[1] - node.tile[1];
        const dir: Cardinal = dy === 1 ? "N" : dy === -1 ? "S" : dx === 1 ? "E" : "W";
        doorwayArches.push(dir);
        doorwayMarks[dir] = doorwayMark(node, nbr, rooms);
      }
    }
    doorwayArches.sort();

    const wallSpans = this.spanPlanner!.getTileSpans(graph, id, cell.walls);
    const spanTag = CARDINALS.map((d) => {
      const sp = wallSpans[d];
      return sp ? `${d}:${sp.kitId}@${sp.index}/${sp.length}` : "";
    })
      .filter(Boolean)
      .join(",");
    const archTag = doorwayArches.map((d) => d + (doorwayMarks[d] ?? "")).join(",");
    const sig = `${id}:${cell.walls.N ? 1 : 0}${cell.walls.E ? 1 : 0}${cell.walls.S ? 1 : 0}${cell.walls.W ? 1 : 0}:${archTag}:${spanTag}`;

    const current = this.mounted.get(tileKey(cell.tile));
    if (current?.signature === sig) return current;
    const cached = this.cache.get(sig);
    if (cached) {
      this.cache.delete(sig);
      return cached;
    }

    const built = buildTileAssembly(
      {
        cell,
        playArea: graph.playArea,
        liveShelves: true,
        virtualCoord: node.virtualCoord,
        backboneIndex: node.backboneIndex,
        doorwayArches,
        doorwayMarks,
        wallSpans,
      },
      graph.seed,
      this.transform,
      this.mats
    );

    const chains = this.decorateTileWithStaticProps(
      built.group,
      id,
      node.kind,
      cell.walls,
      built.mountAnchors,
      built.suspension
    );

    return { signature: sig, nodeId: id, group: built.group, chains };
  }

  /** Place purely visual props from `generators/props/` (zero physics bodies). */
  private decorateTileWithStaticProps(
    tileGroup: THREE.Group,
    nodeId: number,
    kind: VirtualNode["kind"],
    walls: TileWalls,
    anchors: readonly WallMountAnchor[],
    suspension?: (x: number, z: number) => [number, number, number]
  ): THREE.Object3D[] {
    const seed = this.graph!.seed;
    const s = this.transform.tileSize;
    const h = this.transform.ceilingHeight;
    const chains: THREE.Object3D[] = [];

    const place = (
      obj: THREE.Object3D,
      lx: number,
      ly: number,
      lz: number,
      yaw = 0
    ) => {
      obj.position.set(lx, ly, lz);
      obj.rotation.y = yaw;
      tileGroup.add(obj);
    };

    // 1. Shelf props on real geometric WallMountAnchors (urns, vials, coins)
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i]!;
      if (a.kind !== "alcove_shelf") continue;
      const roll = hashInt(seed, nodeId * 7 + i, 311);
      const [lx, ly, lz] = a.localPos;
      if (a.urn) {
        const urn = buildUrn(this.mats, a.urn);
        place(urn.root, lx, ly, lz, a.localYaw);
      } else if (roll < 0.5 && a.width >= 0.096 && a.depth >= 0.1) {
        const vial = getPropGenerator("potion_vial").build(this.mats, undefined, nodeId + i);
        place(vial.root, lx, ly, lz, a.localYaw);
      } else {
        for (let k = 0; k < 2; k++) {
          const off = (k - 0.5) * 0.044;
          const coin = buildGoldCoinProp(this.mats);
          place(
            coin.root,
            lx + Math.cos(a.localYaw) * off,
            ly + 0.003,
            lz - Math.sin(a.localYaw) * off,
            a.localYaw + k * 0.6
          );
        }
      }
    }

    // 2. Floor & ceiling decorative props mirroring DungeonContentPlanner cadence
    const r0 = hashInt(seed, nodeId, 301);
    const r1 = hashInt(seed, nodeId, 302);
    const r2 = hashInt(seed, nodeId, 303);

    if (kind === "spur") {
      const vase = getPropGenerator("clay_vase").build(this.mats, undefined, nodeId);
      place(vase.root, -s * 0.2, 0.002, -s * 0.16, r0 * Math.PI * 2);
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2 + r2;
        const coin = buildGoldCoinProp(this.mats);
        place(coin.root, s * 0.14 + Math.cos(ang) * 0.06, 0.003, s * 0.1 + Math.sin(ang) * 0.06, ang);
      }
      return chains;
    }

    if (kind === "room") {
      const closedCount = CARDINALS.filter((d) => walls[d]).length;
      if (closedCount >= 2 && r0 < 0.62) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.26;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.26;
        const vase = getPropGenerator("clay_vase").build(this.mats, undefined, nodeId);
        place(vase.root, cx, 0.002, cz, r1 * 4);
      }
      if (r2 < 0.38) {
        const lx = (r0 - 0.5) * s * 0.34;
        const lz = (r1 - 0.5) * s * 0.34;
        const [sx, sy, sz] = suspension ? suspension(lx, lz) : [lx, h + 0.3, lz];
        const chain = buildHangingChainProp(this.mats, { linkCount: 9 });
        place(chain.root, sx, sy, sz, 0);
        chains.push(chain.root);
      }
      return chains;
    }

    // Corridors: occasional hanging chains, floor coins, and corner vases
    if (r0 < 0.22) {
      const sideX = walls.E ? s * 0.27 : walls.W ? -s * 0.27 : (r1 - 0.5) * s * 0.26;
      const sideZ = walls.S ? s * 0.27 : walls.N ? -s * 0.27 : (r2 - 0.5) * s * 0.26;
      const [sx, sy, sz] = suspension ? suspension(sideX, sideZ) : [sideX, h, sideZ];
      const chain = buildHangingChainProp(this.mats, { linkCount: 6 + (nodeId % 3) });
      place(chain.root, sx, sy, sz, 0);
      chains.push(chain.root);
    } else if (r0 < 0.36) {
      for (let i = 0; i < 3; i++) {
        const coin = buildGoldCoinProp(this.mats);
        place(coin.root, (i - 1) * 0.06, 0.003, (r1 - 0.5) * 0.14, i * 0.8);
      }
    } else if (r0 < 0.48) {
      const sideX = walls.E ? s * 0.26 : walls.W ? -s * 0.26 : s * 0.22;
      const sideZ = walls.S ? s * 0.26 : walls.N ? -s * 0.26 : -s * 0.22;
      const vase = getPropGenerator("clay_vase").build(this.mats, undefined, nodeId);
      place(vase.root, sideX, 0.002, sideZ, r2 * Math.PI);
    }

    return chains;
  }

  private detachTile(key: string, tile: CachedTile): void {
    this.tilesRoot.remove(tile.group);
    this.mounted.delete(key);
    this.cache.set(tile.signature, tile);
    if (this.cache.size > EmbedWalkPreview.CACHE_LIMIT) {
      const oldest = this.cache.values().next().value!;
      this.cache.delete(oldest.signature);
      disposeOwnedGeometries(oldest.group);
    }
  }

  private clearTiles(): void {
    for (const tile of this.mounted.values()) {
      this.tilesRoot.remove(tile.group);
      disposeOwnedGeometries(tile.group);
    }
    this.mounted.clear();
    for (const tile of this.cache.values()) disposeOwnedGeometries(tile.group);
    this.cache.clear();
    this.activeChains.length = 0;
    this.spanPlanner?.clear();
  }

  // ---------------------------------------------------------------------------
  // Camera Heading, Smooth Glide & Interactive Look-Around
  // ---------------------------------------------------------------------------

  private applyPreviewLighting(tileSize: number): void {
    this.lighting.applyDungeonMode(tileSize, false);
    if (this.scene.fog instanceof THREE.Fog) {
      // Preserve the exact r=1 pop-free horizon (`fog.far = 0.90 * tileSize`) while keeping
      // foreground/mid-tile walls warmer and more legible inside a narrow portrait preview.
      this.scene.fog.near = tileSize * 0.48;
    }
  }

  /** Extend the lantern cleanly forward down open passages and retract before closed walls. */
  private safeLanternReach(fwdX: number, fwdZ: number, tileSize: number): number {
    const graph = this.graph;
    if (!graph) return tileSize * 0.56;
    const vis = graph.getVisibleWorld(this.activeNodeId);
    const cell = vis.cells.find((c) => c.virtualNodeId === this.activeNodeId);
    if (!cell) return tileSize * 0.56;
    const dominantDir: Cardinal =
      Math.abs(fwdX) >= Math.abs(fwdZ)
        ? fwdX >= 0
          ? "E"
          : "W"
        : fwdZ <= 0
          ? "N"
          : "S";
    return cell.walls[dominantDir] ? tileSize * 0.34 : tileSize * 0.72;
  }

  private computeLookAheadYaw(nodeId: number, timelineIdx: number): number {
    const graph = this.graph;
    if (!graph) return this.baseYaw;
    const curNode = graph.nodes[nodeId];
    if (!curNode) return this.baseYaw;

    // Prefer looking along the next timeline step (or 1..2 steps ahead for corner anticipation)
    const tl = graph.timeline;
    const lookTarget = new THREE.Vector3();
    let hasTarget = false;
    if (tl[timelineIdx] === nodeId && timelineIdx + 1 < tl.length) {
      const n1 = graph.nodes[tl[timelineIdx + 1]!]!;
      const p1 = gridToWorld(n1.tile, this.transform, 0);
      if (timelineIdx + 2 < tl.length) {
        const n2 = graph.nodes[tl[timelineIdx + 2]!]!;
        const p2 = gridToWorld(n2.tile, this.transform, 0);
        lookTarget.lerpVectors(p1, p2, 0.28);
      } else {
        lookTarget.copy(p1);
      }
      hasTarget = true;
    } else {
      const nbrs = graph.getNeighbors(nodeId);
      if (nbrs.length > 0) {
        const n1 = graph.nodes[nbrs[0]!]!;
        lookTarget.copy(gridToWorld(n1.tile, this.transform, 0));
        hasTarget = true;
      }
    }

    if (!hasTarget) return this.baseYaw;
    const dx = lookTarget.x - this.currentPos.x;
    const dz = lookTarget.z - this.currentPos.z;
    if (dx * dx + dz * dz < 1e-4) return this.baseYaw;
    return Math.atan2(-dx, -dz);
  }

  private readonly tick = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.tick);
    if (!this.visible || document.hidden || !this.graph) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
    this.lastFrameMs = now;
    this.elapsed += dt;
    this.mats.setFogTime(this.elapsed);

    // 1. Advance smooth quadratic glide along the path
    this.prevPos.copy(this.currentPos);
    if (this.moveProgress < 1) {
      this.moveProgress = Math.min(1, this.moveProgress + dt / this.stepDurationSec);
      const u = this.moveProgress;
      const inv = 1 - u;
      this.currentPos.set(
        inv * inv * this.moveFrom.x + 2 * inv * u * this.moveControl.x + u * u * this.moveTo.x,
        0,
        inv * inv * this.moveFrom.z + 2 * inv * u * this.moveControl.z + u * u * this.moveTo.z
      );
    }

    const vx = (this.currentPos.x - this.prevPos.x) / dt;
    const vz = (this.currentPos.z - this.prevPos.z) / dt;
    const speed = Math.hypot(vx, vz);
    const ax = (vx - this.prevVelX) / dt;
    const az = (vz - this.prevVelZ) / dt;
    this.prevVelX = vx;
    this.prevVelZ = vz;

    if (speed > 0.05) {
      this.walkPhase += dt * Math.min(9.5, 4.5 + speed * 4.5);
    }

    // 2. Smoothly turn base camera heading into upcoming corners
    const desiredBaseYaw = this.computeLookAheadYaw(this.activeNodeId, this.timelineIdx);
    this.baseYaw = lerpAngle(this.baseYaw, desiredBaseYaw, 1 - Math.exp(-5.2 * dt));

    // 3. Smoothly glide gaze straight ahead whenever walking and not actively dragging
    //    (while paused, keep full free rotation with no auto-recenter).
    if (!this.dragging && this.playing) {
      const recenter = 1 - Math.exp(-3.4 * dt);
      this.lookYaw += (0 - this.lookYaw) * recenter;
      this.lookPitch += (-0.08 - this.lookPitch) * recenter;
    }

    const totalYaw = this.baseYaw + this.lookYaw + (this.dragging ? 0 : this.hoverYaw);
    const totalPitch = THREE.MathUtils.clamp(
      this.lookPitch + (this.dragging ? 0 : this.hoverPitch),
      -0.78,
      0.78
    );

    const bobY = speed > 0.05 ? Math.sin(this.walkPhase) * 0.015 * Math.min(1, speed * 1.4) : 0;
    const swayLat = speed > 0.05 ? Math.cos(this.walkPhase * 0.5) * 0.007 * Math.min(1, speed * 1.4) : 0;
    this.camFwd.set(-Math.sin(totalYaw), 0, -Math.cos(totalYaw));
    this.camRight.set(Math.cos(totalYaw), 0, -Math.sin(totalYaw));

    this.camera.position.set(
      this.currentPos.x + this.camRight.x * swayLat,
      1.45 + bobY,
      this.currentPos.z + this.camRight.z * swayLat
    );
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = totalYaw;
    this.camera.rotation.x = totalPitch;

    // 4. Swaying foreground brass lantern held high & extended forward (wall-safe)
    //    so corridors, arches, and alcoves are warmly lit while preserving the r=1 horizon.
    const s = this.transform.tileSize;
    const lanternYaw = this.baseYaw + this.lookYaw * 0.45;
    const holdFwdX = -Math.sin(lanternYaw);
    const holdFwdZ = -Math.cos(lanternYaw);
    const holdLeftX = -Math.cos(lanternYaw);
    const holdLeftZ = Math.sin(lanternYaw);
    const desiredReach = this.safeLanternReach(holdFwdX, holdFwdZ, s);
    this.currentHoldFwd += (desiredReach - this.currentHoldFwd) * (1 - Math.exp(-8.0 * dt));
    const holdLeft = Math.min(0.068, s * 0.135);
    const lanternBob = Math.sin(this.walkPhase + 0.6) * 0.012 * Math.min(1, speed * 1.5);

    this.lanternGroup.position.set(
      this.currentPos.x + holdFwdX * this.currentHoldFwd + holdLeftX * holdLeft,
      1.34 + lanternBob,
      this.currentPos.z + holdFwdZ * this.currentHoldFwd + holdLeftZ * holdLeft
    );

    // Gentle damped pendulum sway driven by walk cadence & corner turns
    const targetSwayX = THREE.MathUtils.clamp(-az * 0.035 + Math.sin(this.walkPhase * 0.5) * 0.04, -0.22, 0.22);
    const targetSwayZ = THREE.MathUtils.clamp(ax * 0.035 + Math.cos(this.walkPhase * 0.5) * 0.04, -0.22, 0.22);
    const swayBlend = 1 - Math.exp(-6.5 * dt);
    this.lanternSwayX += (targetSwayX - this.lanternSwayX) * swayBlend;
    this.lanternSwayZ += (targetSwayZ - this.lanternSwayZ) * swayBlend;
    this.lanternPivot.rotation.set(this.lanternSwayX, lanternYaw, this.lanternSwayZ);

    const wave =
      0.55 * Math.sin(this.elapsed * 10.7) +
      0.30 * Math.cos(this.elapsed * 18.3 + 0.7) +
      0.15 * Math.sin(this.elapsed * 29.1 + 1.9);
    const flicker = 1 + 0.055 * wave;
    this.flameMesh.scale.set(0.85 * flicker, 1.45 * flicker, 0.85 * flicker);
    this.lanternLight.intensity = (2.75 + s * 1.45) * (1 + 0.045 * wave);

    this.lanternPos.set(
      this.lanternGroup.position.x,
      this.lanternGroup.position.y - 0.145,
      this.lanternGroup.position.z
    );
    const activeNode = this.graph.nodes[this.activeNodeId];
    if (activeNode) {
      this.anchorPos.copy(gridToWorld(activeNode.tile, this.transform, 0));
      this.mats.setLanternFogPosition(this.lanternPos, this.anchorPos, s * 0.56);
    } else {
      this.mats.setLanternFogPosition(this.lanternPos);
    }

    // 5. Subtle ambient dust motes & gentle hanging-chain breeze
    this.dust.update(dt, this.lanternPos, "dungeon", s, this.lanternPos);
    for (let i = 0; i < this.activeChains.length; i++) {
      const ch = this.activeChains[i]!;
      ch.rotation.z = Math.sin(this.elapsed * 1.45 + i * 2.1) * 0.032;
      ch.rotation.x = Math.cos(this.elapsed * 1.15 + i * 1.7) * 0.022;
    }

    this.renderer.render(this.scene, this.camera);
    this.emitPose(false, totalYaw);
  };

  private emitPose(force: boolean, yaw = this.baseYaw + this.lookYaw): void {
    if (!this.onPose) return;
    const angleDeg = Math.round(((-yaw * 180) / Math.PI) * 10) / 10;
    const now = performance.now();
    if (!force && Math.abs(angleDeg - this.lastPostedDeg) < 0.8 && now - this.lastPostedTime < 120) {
      return;
    }
    this.lastPostedDeg = angleDeg;
    this.lastPostedTime = now;
    this.onPose(angleDeg, this.activeNodeId);
  }

  // ---------------------------------------------------------------------------
  // Pointer Look-Around & Resize Handlers
  // ---------------------------------------------------------------------------

  private readonly handleResize = (): void => this.resize();

  private resize(): void {
    const w = Math.max(120, this.container.clientWidth || 240);
    const h = Math.max(160, this.container.clientHeight || 320);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.dragging = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
    this.dragBaseYaw = this.lookYaw;
    this.dragBasePitch = this.lookPitch;
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
    this.renderer.domElement.style.cursor = "grabbing";
    if (!this.hasDragged) {
      this.hasDragged = true;
      this.onFirstDrag?.();
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (this.dragging) {
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      const yawLimit = this.playing ? 1.36 : 2.88; // ±78° walking, ±165° paused
      const pitchLimit = this.playing ? 0.62 : 0.78;
      this.lookYaw = THREE.MathUtils.clamp(this.dragBaseYaw - dx * 0.0085, -yawLimit, yawLimit);
      this.lookPitch = THREE.MathUtils.clamp(this.dragBasePitch - dy * 0.0065, -pitchLimit, pitchLimit);
      return;
    }
    // Gentle hover parallax when pointer moves across the frame
    if (rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      this.hoverYaw = -nx * 0.09;
      this.hoverPitch = -ny * 0.05;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.dragging = false;
    this.renderer.domElement.releasePointerCapture?.(e.pointerId);
    this.renderer.domElement.style.cursor = "grab";
  };

  private readonly onPointerLeave = (): void => {
    this.hoverYaw = 0;
    this.hoverPitch = 0;
  };

  private bindInput(): void {
    const el = this.renderer.domElement;
    el.style.cursor = "grab";
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("pointercancel", this.onPointerUp);
    el.addEventListener("pointerleave", this.onPointerLeave);
  }

  private unbindInput(): void {
    const el = this.renderer.domElement;
    el.removeEventListener("pointerdown", this.onPointerDown);
    el.removeEventListener("pointermove", this.onPointerMove);
    el.removeEventListener("pointerup", this.onPointerUp);
    el.removeEventListener("pointercancel", this.onPointerUp);
    el.removeEventListener("pointerleave", this.onPointerLeave);
  }
}

/** Serialize any live `@vision-spaces/engine` `SpaceSession` into an embed snapshot. */
export function serializeSpaceSession(session: SpaceSession, seed: number): EmbedSessionSnapshot {
  return {
    playArea: session.playArea,
    nodes: session.getNodes(),
    edges: session.getEdges(),
    rooms: session.getRooms(),
    timeline: session.getTimeline(),
    seed,
    tileSize: DEFAULT_TILE_SIZE,
  };
}

/** Boot standalone or iframe-embedded preview inside `embed.html`. */
export function bootEmbedPage(container: HTMLElement, hintEl?: HTMLElement | null): void {
  const post = (msg: EmbedOutboundMessage) => {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(msg, "*");
    }
  };

  let viewer: EmbedWalkPreview;
  try {
    viewer = new EmbedWalkPreview(container, {
      onPose: (angleDeg, nodeId) => post({ type: "camera_pose", angleDeg, nodeId }),
      onFirstDrag: () => {
        if (hintEl) hintEl.classList.add("faded");
        post({ type: "user_drag_start" });
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    post({ type: "embed_error", message });
    container.innerHTML = `<div class="embed-fallback">WebGL preview unavailable</div>`;
    return;
  }

  // Standalone convenience: `?preset=g5-floorplan` runs an auto-walk directly without a parent iframe
  const params = new URLSearchParams(window.location.search);
  const standalonePreset = params.get("preset");
  let standaloneTimer: number | null = null;
  if (standalonePreset || window.parent === window) {
    const preset =
      EXPLORER_PRESETS.find((p) => p.id === standalonePreset) ?? EXPLORER_PRESETS[0]!;
    const session = preset.build(7);
    viewer.loadSession(serializeSpaceSession(session, 7));
    const tl = session.getTimeline();
    let idx = 0;
    viewer.setStep(tl[0] ?? 0, 0, true, 780);
    standaloneTimer = window.setInterval(() => {
      idx = idx + 1 >= tl.length ? 0 : idx + 1;
      viewer.setStep(tl[idx] ?? 0, idx, true, 780);
    }, 780);
  }

  window.addEventListener("message", (event) => {
    const data = event.data as EmbedInboundMessage | null;
    if (!data || typeof data !== "object" || typeof data.type !== "string") return;
    if (standaloneTimer !== null) {
      window.clearInterval(standaloneTimer);
      standaloneTimer = null;
    }
    if (data.type === "load_session") {
      viewer.loadSession(data.snapshot);
    } else if (data.type === "set_step") {
      viewer.setStep(data.nodeId, data.timelineIdx, data.playing, data.stepDurationMs);
    } else if (data.type === "set_visible") {
      viewer.setVisible(data.visible);
    }
  });

  post({ type: "embed_ready" });
}
