import type { TileWalls, VirtualNodeKind } from "@vision-spaces/engine";
import type { Cardinal, WallMountAnchor, WallSlot } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import type { DungeonDirector } from "./dungeonDirector.js";

/**
 * Pure, engine- & renderer-independent declarative prop placement produced by
 * `DungeonContentPlanner`. Level pacing, encounter beats, and puzzle graphs live here—
 * cleanly separated from `@vision-spaces/engine` math and `WorldPropManager` physics.
 */
export type PlannedProp =
  | {
      readonly id: string;
      readonly role: "coin";
      readonly shelfYaw?: number;
      readonly localPos: readonly [number, number, number];
    }
  | {
      readonly id: string;
      readonly role: "grabbable";
      readonly urn?: WallMountAnchor["urn"];
      readonly onShelf?: boolean;
      readonly propId: string;
      readonly variantSeed: number;
      readonly localPos: readonly [number, number, number];
      readonly localYaw: number;
    }
  | {
      readonly id: string;
      readonly role: "hook";
      readonly localPos: readonly [number, number, number];
      readonly localYaw: number;
    }
  | {
      readonly id: string;
      readonly role: "chain";
      readonly hooked?: boolean;
      readonly linkCount: number;
      readonly localPos: readonly [number, number, number];
      readonly localYaw: number;
    }
  | {
      readonly id: string;
      readonly role: "static_decor";
      readonly propId: string;
      readonly variantSeed: number;
      readonly localPos: readonly [number, number, number];
      readonly localYaw: number;
    };

export interface TileContentPlan {
  readonly nodeId: number;
  /** Gameplay wall-slot reservations fed directly into `TileReconciler` -> `TileBuilder`. */
  readonly wallSlots: Partial<Record<Cardinal, WallSlot>>;
  /** Deterministic floor/ceiling props for this tile (tile-local coordinates). */
  readonly props: readonly PlannedProp[];
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];

/**
 * Deterministic, frozen-per-node level content planner.
 * Decides wall-slot reservations (for levers, shutters, plaques) and prop/loot placements
 * independently of both art geometry details and physics simulation.
 */
export class DungeonContentPlanner {
  private readonly plans = new Map<number, TileContentPlan>();
  private worldSeed: number | null = null;

  clear(): void {
    this.plans.clear();
    this.worldSeed = null;
  }

  getTilePlan(
    director: DungeonDirector,
    nodeId: number,
    kind: VirtualNodeKind,
    walls: TileWalls
  ): TileContentPlan {
    if (this.worldSeed !== director.worldSeed) {
      this.plans.clear();
      this.worldSeed = director.worldSeed;
    }
    const cached = this.plans.get(nodeId);
    if (cached) return cached;

    const plan = this.buildTilePlan(director, nodeId, kind, walls);
    this.plans.set(nodeId, plan);
    return plan;
  }

  /**
   * Derive shelf-mounted props dynamically from whatever real geometric `WallMountAnchor`s
   * the mounted tile's wall kits actually emitted (zero hard-coded shelf heights!).
   */
  planAnchorProps(
    worldSeed: number,
    nodeId: number,
    anchors: readonly WallMountAnchor[]
  ): readonly PlannedProp[] {
    const out: PlannedProp[] = [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i]!;
      if (a.kind !== "alcove_shelf") continue;
      const roll = hashInt(worldSeed, nodeId * 7 + i, 311);
      const [lx, ly, lz] = a.localPos;
      // Respect the free shelf footprint, including clearance behind the item.
      if (a.urn) {
        out.push({ role: "grabbable", id: `n${nodeId}_urn_${a.cardinal}_${i}`, onShelf: true,
          propId: "clay_vase", urn: a.urn, localPos: a.localPos, localYaw: a.localYaw, variantSeed: nodeId + i });
      } else if (roll < 0.50 && a.width >= 0.096 && a.depth >= 0.10) {
        out.push({
          id: `n${nodeId}_shelf_${a.cardinal}_${i}_vial`,
          role: "grabbable",
          propId: "potion_vial",
          variantSeed: nodeId + i,
          onShelf: true,
          localPos: [lx, ly, lz],
          localYaw: a.localYaw,
        });
      } else {
        for (let k = 0; k < 2; k++) {
          const off = (k - 0.5) * 0.044;
          const ox = Math.cos(a.localYaw) * off;
          const oz = -Math.sin(a.localYaw) * off;
          out.push({
            id: `n${nodeId}_shelf_${a.cardinal}_${i}_c${k}`,
            role: "coin",
            shelfYaw: a.localYaw, localPos: [lx + ox, ly, lz + oz],
          });
        }
      }
    }
    return out;
  }

  private buildTilePlan(
    director: DungeonDirector,
    nodeId: number,
    kind: VirtualNodeKind,
    walls: TileWalls
  ): TileContentPlan {
    const s = director.transform.tileSize;
    const h = director.transform.ceilingHeight;
    const seed = director.worldSeed;
    const props: PlannedProp[] = [];
    const wallSlots: Partial<Record<Cardinal, WallSlot>> = {};

    if (director.lab) {
      const coord = director.session.getNodes()[nodeId]!.virtualCoord;
      return { nodeId, wallSlots, props: director.lab.props(coord, s, h) };
    }
    const r0 = hashInt(seed, nodeId, 301);
    const r1 = hashInt(seed, nodeId, 302);
    const r2 = hashInt(seed, nodeId, 303);

    // 1. Start Chamber Showcase — guarantees immediate tactile VR toys right outside the lift
    if (nodeId === director.startNodeId) {
      for (let i = 0; i < 5; i++) {
        const angle = -0.7 + i * 0.35;
        const rad = s * 0.34;
        props.push({
          id: `n${nodeId}_start_coin_${i}`,
          role: "coin",
          localPos: [Math.sin(angle) * rad, 0.002, -Math.cos(angle) * rad],
        });
      }
      props.push(
        {
          id: `n${nodeId}_start_vase`,
          role: "grabbable",
          propId: "clay_vase",
          variantSeed: 0,
          localPos: [-s * 0.28, 0.004, -s * 0.26],
          localYaw: 0.4,
        },
        {
          id: `n${nodeId}_start_skull`,
          role: "grabbable",
          propId: "crypt_skull",
          variantSeed: 0,
          localPos: [s * 0.26, 0.004, -s * 0.26],
          localYaw: -0.5,
        },
        {
          id: `n${nodeId}_start_vial`,
          role: "grabbable",
          propId: "potion_vial",
          variantSeed: 0,
          localPos: [s * 0.14, 0.004, -s * 0.3],
          localYaw: 0,
        },
        {
          id: `n${nodeId}_start_chain`,
          role: "chain",
          linkCount: 9, hooked: true,
          localPos: [s * 0.24, h + (kind === "room" ? 0.3 : 0), s * 0.18],
          localYaw: 0,
        }
      );
      return { nodeId, wallSlots, props };
    }

    // 2. Dead-End Spurs — rewarding treasure pockets
    if (kind === "spur") {
      props.push({
        id: `n${nodeId}_spur_vase`,
        role: "grabbable",
        propId: "clay_vase",
        variantSeed: nodeId,
        localPos: [-s * 0.2, 0.004, -s * 0.16],
        localYaw: r0 * Math.PI * 2,
      });
      const count = 3 + Math.floor(r1 * 3);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + r2;
        const rad = 0.05 + (i % 2) * 0.045;
        props.push({
          id: `n${nodeId}_spur_coin_${i}`,
          role: "coin",
          localPos: [s * 0.14 + Math.cos(a) * rad, 0.002, s * 0.1 + Math.sin(a) * rad],
        });
      }
      if (r2 < 0.5) {
        props.push({
          id: `n${nodeId}_spur_vial`,
          role: "grabbable",
          propId: "potion_vial",
          variantSeed: nodeId + 2,
          localPos: [s * 0.18, 0.004, -s * 0.18],
          localYaw: 0,
        });
      }
      return { nodeId, wallSlots, props };
    }

    // 3. Vaulted Chambers (`kind === "room"`)
    if (kind === "room") {
      const closedCount = CARDINALS.filter((d) => walls[d]).length;
      if (closedCount >= 2 && r0 < 0.55) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.26;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.26;
        props.push({
          id: `n${nodeId}_room_vase`,
          role: "grabbable",
          propId: "clay_vase",
          variantSeed: nodeId,
          localPos: [cx, 0.004, cz],
          localYaw: r1 * 4,
        });
      } else if (closedCount >= 2 && r0 < 0.8) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.24;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.24;
        props.push({
          id: `n${nodeId}_room_rubble`,
          role: "grabbable",
          propId: "rubble_stone",
          variantSeed: nodeId,
          localPos: [cx, 0, cz],
          localYaw: 0,
        });
      }
      if (r1 < 0.45) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + r0;
          props.push({
            id: `n${nodeId}_room_coin_${i}`,
            role: "coin",
            localPos: [Math.cos(a) * 0.08, 0.002, Math.sin(a) * 0.08],
          });
        }
      }
      if (r2 < 0.35) {
        props.push({
          id: `n${nodeId}_room_chain`,
          role: "chain",
          linkCount: 10, hooked: nodeId % 2 === 0,
          localPos: [(r0 - 0.5) * s * 0.35, h + 0.3, (r1 - 0.5) * s * 0.35],
          localYaw: 0,
        });
      }
      return { nodeId, wallSlots, props };
    }

    // 4. Corridors — hanging chains, loose coin trails & corner clay vessels
    if (r0 < 0.24) {
      const sideX = walls.E ? s * 0.28 : walls.W ? -s * 0.28 : (r1 - 0.5) * s * 0.3;
      const sideZ = walls.S ? s * 0.28 : walls.N ? -s * 0.28 : (r2 - 0.5) * s * 0.3;
      props.push({
        id: `n${nodeId}_corr_chain`,
        role: "chain",
        linkCount: 6 + (nodeId % 3),
        localPos: [sideX, h, sideZ],
        localYaw: 0,
      });
    } else if (r0 < 0.38) {
      for (let i = 0; i < 3; i++) {
        props.push({
          id: `n${nodeId}_corr_coin_${i}`,
          role: "coin",
          localPos: [(i - 1) * 0.065, 0.002, (r1 - 0.5) * 0.14],
        });
      }
    } else if (r0 < 0.48) {
      const sideX = walls.E ? s * 0.26 : walls.W ? -s * 0.26 : s * 0.22;
      const sideZ = walls.S ? s * 0.26 : walls.N ? -s * 0.26 : -s * 0.22;
      props.push({
        id: `n${nodeId}_corr_vase`,
        role: "grabbable",
        propId: "clay_vase",
        variantSeed: nodeId,
        localPos: [sideX, 0.004, sideZ],
        localYaw: r2 * Math.PI,
      });
    }

    return { nodeId, wallSlots, props };
  }
}
