import type { TileWalls, VirtualNodeKind } from "@vision-spaces/engine";
import { computeArchitecturalZone } from "../graphics/biomeGrammar.js";
import type { Cardinal, WallMountAnchor } from "../generators/core/types.js";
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
      readonly gem?: boolean;
      readonly shelfYaw?: number;
      readonly localPos: readonly [number, number, number];
      /** Optional tile-local Euler [pitchX, yawY, rollZ] ("YXZ" order) for resting/leaning coins. */
      readonly localRot?: readonly [number, number, number];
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
      /** Clamped oak chest. `localYaw` 0 opens toward +z. */
      readonly role: "chest";
      /** Needs a key instead of two free hands. */
      readonly locked?: boolean;
      readonly localPos: readonly [number, number, number];
      readonly localYaw: number;
    }
  | {
      readonly id: string;
      /** Beam with three long chains across the passage. `localYaw` 0 spans along x. */
      readonly role: "curtain";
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
    };

export interface TileContentPlan {
  readonly nodeId: number;
  /** Deterministic floor/ceiling props for this tile (tile-local coordinates). */
  readonly props: readonly PlannedProp[];
}

const CARDINALS: readonly Cardinal[] = ["N", "E", "S", "W"];
const COIN_THICKNESS = 0.006;
const COIN_MIN_SEPARATION = 0.043;
const LEAN_PITCH = 0.22; // ~12.6 deg: rests high rim cleanly on top of a 6 mm neighbor coin
const LEAN_LIFT = 0.0041; // 19 mm * sin(0.22) so low rim touches the support surface cleanly
const LEAN_OFFSET = 0.025;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function makeWallHook(id: string, dir: Cardinal, s: number, h: number): PlannedProp {
  const y = Math.min(1.54, h - 0.36);
  const inset = s * 0.5 - 0.14;
  const off = s * 0.22;
  if (dir === "N") return { id, role: "hook", localPos: [off, y, -inset], localYaw: 0 };
  if (dir === "S") return { id, role: "hook", localPos: [-off, y, inset], localYaw: Math.PI };
  if (dir === "E") return { id, role: "hook", localPos: [inset, y, off], localYaw: -Math.PI * 0.5 };
  return { id, role: "hook", localPos: [-inset, y, -off], localYaw: Math.PI * 0.5 };
}

const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" } as const;
const OUTWARD = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] } as const;

/** A hook right beside a machine on the wall `side`, away from the gate that is `ahead`. */
function hookBeside(id: string, side: Cardinal, ahead: Cardinal, s: number): PlannedProp {
  const [ox, oz] = OUTWARD[side], [gx, gz] = OUTWARD[ahead], away = s / 2 - 0.05;
  // Straight ahead of a wall that lies before the gate there is no such side, and either will do.
  const across = ox * gx + oz * gz ? [oz, -ox] : [-gx, -gz];
  return { id, role: "hook", localPos: [ox * away + across[0]! * 0.19, 1.62, oz * away + across[1]! * 0.19], localYaw: -CARDINALS.indexOf(side) * Math.PI / 2 };
}

function pushCoinStack(
  out: PlannedProp[],
  idPrefix: string,
  cx: number,
  baseY: number,
  cz: number,
  height: number,
  seed: number,
  shelfYaw?: number
): void {
  let x = cx;
  let z = cz;
  for (let k = 0; k < height; k++) {
    if (k > 0) {
      x += (hashInt(seed, k * 13 + 1, 701) - 0.5) * 0.0042;
      z += (hashInt(seed, k * 13 + 2, 702) - 0.5) * 0.0042;
    }
    const yaw = hashInt(seed, k * 13 + 3, 703) * Math.PI * 2;
    out.push({
      id: `${idPrefix}_s${k}`,
      role: "coin",
      shelfYaw,
      localPos: [x, baseY + k * COIN_THICKNESS, z],
      localRot: [0, yaw, 0],
    });
  }
}

function pushLeaningCoin(
  out: PlannedProp[],
  id: string,
  baseX: number,
  baseY: number,
  baseZ: number,
  dirAngle: number,
  shelfYaw?: number
): void {
  // With YXZ Euler, positive pitchX tilts local -Z UP; ry = PI/2 - dirAngle aims local -Z back onto (baseX, baseZ).
  const x = baseX + Math.cos(dirAngle) * LEAN_OFFSET;
  const z = baseZ + Math.sin(dirAngle) * LEAN_OFFSET;
  const ry = Math.PI * 0.5 - dirAngle;
  out.push({
    id,
    role: "coin",
    shelfYaw,
    localPos: [x, baseY + LEAN_LIFT, z],
    localRot: [LEAN_PITCH, ry, 0],
  });
}

function pushScatteredCoins(
  out: PlannedProp[],
  idPrefix: string,
  cx: number,
  baseY: number,
  cz: number,
  count: number,
  spreadR: number,
  bounds: readonly [number, number, number, number],
  seed: number,
  occupied: [number, number][]
): void {
  const [minX, maxX, minZ, maxZ] = bounds;
  let placed = 0;
  for (let i = 0; i < count; i++) {
    let px = clamp(cx, minX, maxX);
    let pz = clamp(cz, minZ, maxZ);
    let accepted = false;
    for (let attempt = 0; attempt < 14; attempt++) {
      const a = hashInt(seed, i * 29 + attempt * 3 + 1, 731) * Math.PI * 2;
      const r = Math.sqrt(hashInt(seed, i * 29 + attempt * 3 + 2, 732)) * spreadR;
      const tx = clamp(cx + Math.cos(a) * r, minX, maxX);
      const tz = clamp(cz + Math.sin(a) * r, minZ, maxZ);
      if (occupied.every(([ox, oz]) => Math.hypot(tx - ox, tz - oz) >= COIN_MIN_SEPARATION)) {
        px = tx;
        pz = tz;
        accepted = true;
        break;
      }
    }
    if (!accepted && occupied.length > 0) continue;
    occupied.push([px, pz]);
    const yaw = hashInt(seed, i * 29 + 7, 733) * Math.PI * 2;
    out.push({
      id: `${idPrefix}_${placed}`,
      role: "coin",
      localPos: [px, baseY, pz],
      localRot: [0, yaw, 0],
    });
    placed++;
  }
}

/**
 * Deterministic, frozen-per-node level content planner.
 * Decides prop and loot placements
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
        const shelfSeed = worldSeed * 19 + nodeId * 53 + i * 17;
        const halfW = Math.max(0, a.width * 0.5 - 0.024);
        const halfD = Math.min(0.014, Math.max(0, a.depth * 0.5 - 0.024));
        const tx = Math.cos(a.localYaw);
        const tz = -Math.sin(a.localYaw);
        const nx = Math.sin(a.localYaw);
        const nz = Math.cos(a.localYaw);
        const toShelf = (along: number, depthOff: number): [number, number] => [
          lx + tx * along + nx * depthOff,
          lz + tz * along + nz * depthOff,
        ];
        const motif = hashInt(shelfSeed, 1, 317);
        const d0 = (hashInt(shelfSeed, 2, 318) - 0.5) * 2 * halfD;
        const d1 = (hashInt(shelfSeed, 3, 319) - 0.5) * 2 * halfD;
        const idBase = `n${nodeId}_shelf_${a.cardinal}_${i}`;

        if (motif < 0.42 && halfW >= 0.022) {
          // Mini-stack (2–3 coins) on one side + 1 loose coin slightly staggered across the shelf.
          const side = hashInt(shelfSeed, 4, 320) < 0.5 ? -1 : 1;
          const stackH = 2 + (hashInt(shelfSeed, 5, 321) < 0.45 ? 1 : 0);
          const stackOff = side * Math.min(halfW * 0.72, 0.024 + hashInt(shelfSeed, 6, 322) * 0.016);
          const [sx, sz] = toShelf(stackOff, d0);
          pushCoinStack(out, `${idBase}_c`, sx, ly, sz, stackH, shelfSeed + 7, a.localYaw);
          if (halfW >= 0.032) {
            const looseOff = -side * Math.min(halfW * 0.78, 0.024 + hashInt(shelfSeed, 7, 323) * 0.018);
            const [cx, cz] = toShelf(looseOff, d1);
            out.push({
              id: `${idBase}_loose`,
              role: "coin",
              shelfYaw: a.localYaw,
              localPos: [cx, ly, cz],
              localRot: [0, hashInt(shelfSeed, 9, 325) * Math.PI * 2, 0],
            });
          }
        } else if (motif < 0.76 && halfW >= 0.026) {
          // 2–3 irregularly staggered loose coins with slight depth variation (never a rigid symmetric pair).
          const count = halfW >= 0.056 && hashInt(shelfSeed, 10, 326) < 0.5 ? 3 : 2;
          const span = Math.min(halfW * 0.86, count === 3 ? 0.058 : 0.034);
          for (let k = 0; k < count; k++) {
            const base = ((k / (count - 1)) * 2 - 1) * span;
            const jitter = (hashInt(shelfSeed, 20 + k, 327) - 0.5) * 0.012;
            const along = clamp(base + jitter, -halfW, halfW);
            const depthOff = (hashInt(shelfSeed, 30 + k, 328) - 0.5) * 2 * halfD;
            const [cx, cz] = toShelf(along, depthOff);
            out.push({
              id: `${idBase}_c${k}`,
              role: "coin",
              shelfYaw: a.localYaw,
              localPos: [cx, ly, cz],
              localRot: [0, hashInt(shelfSeed, 40 + k, 329) * Math.PI * 2, 0],
            });
          }
        } else {
          // Tight 2-coin mini-stack + optional leaning coin resting against its base if shelf width allows.
          const centerOff = (hashInt(shelfSeed, 11, 330) - 0.5) * halfW * 0.6;
          const [sx, sz] = toShelf(centerOff, d0);
          pushCoinStack(out, `${idBase}_c`, sx, ly, sz, 2, shelfSeed + 13, a.localYaw);
          if (halfW >= 0.034) {
            const leanSign = centerOff > 0 ? -1 : 1;
            const dir = Math.atan2(tz * leanSign, tx * leanSign) + (hashInt(shelfSeed, 12, 331) - 0.5) * 0.25;
            pushLeaningCoin(out, `${idBase}_lean`, sx, ly, sz, dir, a.localYaw);
          }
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

    if (director.fixture) {
      const node = director.session.getNodes()[nodeId]!;
      return { nodeId, props: director.fixture.props(node, s, h) };
    }
    const node = director.session.getNodes()[nodeId];
    const r0 = hashInt(seed, nodeId, 301);
    const r1 = hashInt(seed, nodeId, 302);
    const r2 = hashInt(seed, nodeId, 303);
    const r3 = hashInt(seed, nodeId, 304);

    if (director.isLanding(nodeId)) return { nodeId, props };

    // 1. Floor 3 Final Vault Chamber — celebratory vault hoard on non-brake tiles before ascending home!
    if (director.isReturnLift(nodeId)) {
      const brake = director.getDepthLiftBrakePlacement();
      if (brake && brake.nodeId === nodeId) {
        // Keep the brake tile clear to step up to, mounting only a side lantern hook if a spare wall exists
        const hookDir = CARDINALS.find((d) => walls[d] && d !== brake.cardinal);
        if (hookDir) props.push(makeWallHook(`n${nodeId}_vault_hook`, hookDir, s, h));
        return { nodeId, props };
      }
      const floorBounds: readonly [number, number, number, number] = [
        walls.W ? -s * 0.30 : -s * 0.35,
        walls.E ? s * 0.30 : s * 0.35,
        walls.N ? -s * 0.30 : -s * 0.35,
        walls.S ? s * 0.30 : s * 0.35,
      ];
      const tileSeed = seed * 43 + nodeId * 97;
      const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.22;
      const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.22;
      const occupied: [number, number][] = [];
      if (cx !== 0 || cz !== 0) {
        occupied.push([cx, cz]);
        props.push({
          id: `n${nodeId}_vault_urn`,
          role: "grabbable",
          propId: r0 < 0.72 ? "clay_vase" : "small_crate",
          variantSeed: nodeId + 3,
          localPos: [cx, 0.004, cz],
          localYaw: r1 * Math.PI * 2,
        });
      }
      const hx = clamp(-cx * 0.65, floorBounds[0] + 0.05, floorBounds[1] - 0.05);
      const hz = clamp(-cz * 0.65, floorBounds[2] + 0.05, floorBounds[3] - 0.05);
      pushCoinStack(props, `n${nodeId}_vault_coin`, hx, 0.002, hz, 4, tileSeed + 1);
      occupied.push([hx, hz]);
      pushScatteredCoins(
        props,
        `n${nodeId}_vault_scatter`,
        hx,
        0.002,
        hz,
        3,
        0.11,
        floorBounds,
        tileSeed + 7,
        occupied
      );
      return { nodeId, props };
    }

    if (director.isDepthLift(nodeId)) return { nodeId, props };

    const depth = director.depth;
    const zone = computeArchitecturalZone(
      seed,
      depth,
      kind,
      node?.backboneIndex ?? null,
      node?.roomId ?? null
    );

    const floorBounds: readonly [number, number, number, number] = [
      walls.W ? -s * 0.31 : -s * 0.36,
      walls.E ? s * 0.31 : s * 0.36,
      walls.N ? -s * 0.31 : -s * 0.36,
      walls.S ? s * 0.31 : s * 0.36,
    ];
    const tileSeed = seed * 31 + nodeId * 97;

    const placement = director.placements.at(nodeId);
    // Toward the closed walls, where nobody trips over it.
    const aside = (away: number) => [(walls.E ? 1 : walls.W ? -1 : r1 < 0.5 ? 0.8 : -0.8) * s * away, (walls.S ? 1 : walls.N ? -1 : r2 < 0.5 ? 0.8 : -0.8) * s * away] as const;
    if (placement?.kind === "part") {
      const [x, z] = aside(0.22);
      placement.items.forEach((propId, i) => props.push({ id: `n${nodeId}_part_${propId}_${i}`, role: "grabbable", propId, variantSeed: nodeId + i,
        localPos: [x * (1 - i * 1.6), 0.004, z], localYaw: r0 * Math.PI * 2 }));
      // Something shiny for whoever came all the way.
      if (kind === "spur") pushScatteredCoins(props, `n${nodeId}_part_coin`, -x * 0.5, 0.002, -z * 0.5, 3, 0.09, floorBounds, tileSeed + 31, [[x, z]]);
      return { nodeId, props };
    }
    if (director.placements.hasChalk(nodeId)) {
      const [x, z] = aside(0.24);
      props.push({ id: `n${nodeId}_chalk`, role: "grabbable", propId: "chalk_stub", variantSeed: 0, localPos: [x, 0.004, z], localYaw: r0 * Math.PI * 2 });
      return { nodeId, props };
    }
    if (placement?.kind === "gate_stone" && placement.gate.machine) {
      // The load of a hoist needs both hands, so the lantern hangs beside it, on the side away from the gate.
      const { kit, side } = placement.gate.machine;
      if (kit === "chain_hoist") props.push(hookBeside(`n${nodeId}_machine_hook`, side, OPPOSITE[placement.gate.side], s));
      return { nodeId, props };
    }
    // 2. Dead-End Spurs — rewarding gold hoards & breakables (gems are reserved for trace_tablet puzzles)
    if (kind === "spur") {
      if (placement?.kind === "chest") {
        props.push({ id: `n${nodeId}_chest`, role: "chest", ...placement.locked && { locked: true }, localPos: [0, 0, 0], localYaw: CARDINALS.indexOf(placement.open) * -Math.PI / 2 + Math.PI });
        return { nodeId, props };
      }
      if (placement?.kind === "barrel") {
        // A few coins lie on the floor before it.
        props.push({ id: `n${nodeId}_spur_barrel`, role: "grabbable", propId: "oak_barrel", variantSeed: nodeId,
          localPos: [0, 0.002, 0], localYaw: r0 * Math.PI * 2 });
        const yaw = -CARDINALS.indexOf(placement.open) * Math.PI / 2;
        for (const [i, x] of [-0.29, 0.26, 0.33].entries()) {
          const z = -s * (0.36 - i * 0.02);
          props.push({ id: `n${nodeId}_spur_coin_${i}`, role: "coin",
            localPos: [(x * s * Math.cos(yaw) + z * Math.sin(yaw)), 0.002, (-x * s * Math.sin(yaw) + z * Math.cos(yaw))],
            localRot: [0, hashInt(tileSeed, i, 343) * Math.PI * 2, 0] });
        }
        return { nodeId, props };
      }
      const containerId = zone === "timber_shoring" && r3 < 0.45 ? "small_crate" : "clay_vase";
      props.push({
        id: `n${nodeId}_spur_vase`,
        role: "grabbable",
        propId: containerId,
        variantSeed: nodeId,
        localPos: [-s * 0.2, 0.004, -s * 0.16],
        localYaw: r0 * Math.PI * 2,
      });
      const hoardX = clamp(s * (0.11 + (r1 - 0.5) * 0.08), floorBounds[0] + 0.05, floorBounds[1] - 0.05);
      const hoardZ = clamp(s * (0.09 + (r2 - 0.5) * 0.08), floorBounds[2] + 0.05, floorBounds[3] - 0.05);
      const occupied: [number, number][] = [[-s * 0.2, -s * 0.16], [hoardX, hoardZ]];
      if (r1 < 0.55) {
        // Hoard motif A: 3–4 coin stack + 1 leaning coin + 2–3 scattered coins.
        const stackH = 3 + (r2 < 0.45 ? 1 : 0);
        pushCoinStack(props, `n${nodeId}_spur_coin`, hoardX, 0.002, hoardZ, stackH, tileSeed + 1);
        const leanDir = hashInt(tileSeed, 2, 341) * Math.PI * 2;
        pushLeaningCoin(props, `n${nodeId}_spur_coin_lean`, hoardX, 0.002, hoardZ, leanDir);
        occupied.push([hoardX + Math.cos(leanDir) * LEAN_OFFSET, hoardZ + Math.sin(leanDir) * LEAN_OFFSET]);
        pushScatteredCoins(
          props, `n${nodeId}_spur_coin_sc`, hoardX, 0.002, hoardZ,
          2 + (r0 < 0.45 ? 1 : 0), 0.11, floorBounds, tileSeed + 3, occupied
        );
      } else {
        // Hoard motif B: twin mini-stacks (3 + 2) + 1–2 spilled coins.
        pushCoinStack(props, `n${nodeId}_spur_coinA`, hoardX, 0.002, hoardZ, 3, tileSeed + 5);
        const pairAngle = hashInt(tileSeed, 6, 342) * Math.PI * 2;
        const bx = clamp(hoardX + Math.cos(pairAngle) * 0.052, floorBounds[0], floorBounds[1]);
        const bz = clamp(hoardZ + Math.sin(pairAngle) * 0.052, floorBounds[2], floorBounds[3]);
        pushCoinStack(props, `n${nodeId}_spur_coinB`, bx, 0.002, bz, 2, tileSeed + 7);
        occupied.push([bx, bz]);
        pushScatteredCoins(
          props, `n${nodeId}_spur_coin_sc`, hoardX, 0.002, hoardZ,
          2, 0.115, floorBounds, tileSeed + 9, occupied
        );
      }
      if (r2 < 0.42) {
        props.push({
          id: `n${nodeId}_spur_vial`,
          role: "grabbable",
          propId: "potion_vial",
          variantSeed: nodeId + 2,
          localPos: [s * 0.18, 0.004, -s * 0.18],
          localYaw: 0,
        });
      } else if (r2 < 0.64) {
        props.push({
          id: `n${nodeId}_spur_skull`,
          role: "grabbable",
          propId: "crypt_skull",
          variantSeed: nodeId,
          localPos: [s * 0.18, 0.004, -s * 0.18],
          localYaw: r3 * Math.PI * 2,
        });
      }
      return { nodeId, props };
    }

    // 3. Vaulted Chambers (`kind === "room"`)
    if (kind === "room") {
      const closedDirs = CARDINALS.filter((d) => walls[d]);
      const closedCount = closedDirs.length;
      const occupied: [number, number][] = [];
      if (closedCount >= 2 && r0 < 0.48) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.26;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.26;
        occupied.push([cx, cz]);
        props.push({
          id: `n${nodeId}_room_vase`,
          role: "grabbable",
          propId: zone === "timber_shoring" && r3 < 0.48 ? "small_crate" : "clay_vase",
          variantSeed: nodeId,
          localPos: [cx, 0.004, cz],
          localYaw: r1 * 4,
        });
      } else if (closedCount >= 2 && r0 < 0.68) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.25;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.25;
        occupied.push([cx, cz]);
        props.push({
          id: `n${nodeId}_room_crate`,
          role: "grabbable",
          propId: "small_crate",
          variantSeed: nodeId,
          localPos: [cx, 0.004, cz],
          localYaw: r2 * 2,
        });
      } else if (closedCount >= 2 && r0 < 0.84) {
        const cx = (walls.E ? 1 : walls.W ? -1 : 0) * s * 0.24;
        const cz = (walls.S ? 1 : walls.N ? -1 : 0) * s * 0.24;
        occupied.push([cx, cz]);
        props.push({
          id: `n${nodeId}_room_prop`,
          role: "grabbable",
          propId: r3 < 0.52 ? "crypt_skull" : "rubble_stone",
          variantSeed: nodeId,
          localPos: [cx, 0.002, cz],
          localYaw: r1 * Math.PI * 2,
        });
      }
      if (r1 < 0.48) {
        const cx = (hashInt(tileSeed, 11, 351) - 0.5) * s * 0.24;
        const cz = (hashInt(tileSeed, 12, 352) - 0.5) * s * 0.24;
        if (r2 < 0.52) {
          // Stacked chamber cache: 3-coin stack + leaning coin + 1–2 spilled coins.
          pushCoinStack(props, `n${nodeId}_room_coin`, cx, 0.002, cz, 3, tileSeed + 13);
          occupied.push([cx, cz]);
          const leanDir = hashInt(tileSeed, 14, 353) * Math.PI * 2;
          pushLeaningCoin(props, `n${nodeId}_room_coin_lean`, cx, 0.002, cz, leanDir);
          occupied.push([cx + Math.cos(leanDir) * LEAN_OFFSET, cz + Math.sin(leanDir) * LEAN_OFFSET]);
          pushScatteredCoins(
            props, `n${nodeId}_room_coin_sc`, cx, 0.002, cz,
            1 + (r0 < 0.5 ? 1 : 0), 0.105, floorBounds, tileSeed + 15, occupied
          );
        } else {
          // Organic dropped spill: 4 coins in an irregular loose cluster with 1 leaning overlap.
          pushScatteredCoins(
            props, `n${nodeId}_room_coin`, cx, 0.002, cz,
            3, 0.115, floorBounds, tileSeed + 17, occupied
          );
          const anchor = occupied[occupied.length - 1];
          if (anchor) {
            const leanDir = hashInt(tileSeed, 18, 354) * Math.PI * 2;
            pushLeaningCoin(props, `n${nodeId}_room_coin_lean`, anchor[0], 0.002, anchor[1], leanDir);
          }
        }
      }
      if (r2 < 0.35) {
        props.push({
          id: `n${nodeId}_room_chain`,
          role: "chain",
          linkCount: 10, hooked: nodeId % 2 === 0,
          localPos: [(r0 - 0.5) * s * 0.35, h, (r1 - 0.5) * s * 0.35],
          localYaw: 0,
        });
      }
      // Mount a handy wall lantern hook on one wall per chamber so players can hang their lamp naturally
      if (closedDirs.length > 0 && r3 < 0.28) {
        const hookDir = closedDirs[Math.floor(r0 * closedDirs.length)]!;
        props.push(makeWallHook(`n${nodeId}_room_hook`, hookDir, s, h));
      }
      return { nodeId, props };
    }

    // A few coins shine through the bars. Nothing may stand or hang in the way of the gate or its stone.
    if (placement?.kind === "gate") {
      pushScatteredCoins(props, `n${nodeId}_gate_coin`, 0, 0.002, 0, 3, 0.10, [-s * 0.2, s * 0.2, -s * 0.2, s * 0.2], tileSeed + 29, []);
      return { nodeId, props };
    }

    // 4. Corridors — hanging chains, organic coin spills/mini-stacks & zone-coherent breakables
    if (placement?.kind === "gate_stone" && r0 < 0.22) return { nodeId, props };
    if (placement?.kind === "curtain") {
      props.push({ id: `n${nodeId}_corr_curtain`, role: "curtain", localPos: [0, h, 0], localYaw: placement.alongX ? Math.PI / 2 : 0 });
    } else if (r0 < 0.22) {
      const sideX = walls.E ? s * 0.28 : walls.W ? -s * 0.28 : (r1 - 0.5) * s * 0.3;
      const sideZ = walls.S ? s * 0.28 : walls.N ? -s * 0.28 : (r2 - 0.5) * s * 0.3;
      props.push({
        id: `n${nodeId}_corr_chain`,
        role: "chain",
        linkCount: 6 + (nodeId % 3),
        hooked: r3 < 0.25,
        localPos: [sideX, h, sideZ],
        localYaw: 0,
      });
    } else if (r0 < 0.37) {
      // Bias slightly toward a closed corridor wall so coins feel tucked/dropped naturally rather than centered in a row.
      const biasX = (walls.E ? 0.12 : walls.W ? -0.12 : (r1 - 0.5) * 0.18) * s;
      const biasZ = (walls.S ? 0.12 : walls.N ? -0.12 : (r2 - 0.5) * 0.18) * s;
      const cx = clamp(biasX, floorBounds[0] + 0.04, floorBounds[1] - 0.04);
      const cz = clamp(biasZ, floorBounds[2] + 0.04, floorBounds[3] - 0.04);
      const occupied: [number, number][] = [];
      if (r2 < 0.45) {
        // Wall-side mini-stack (2–3 coins) + 1 loose coin nearby.
        const stackH = 2 + (r1 < 0.45 ? 1 : 0);
        pushCoinStack(props, `n${nodeId}_corr_coin`, cx, 0.002, cz, stackH, tileSeed + 21);
        occupied.push([cx, cz]);
        pushScatteredCoins(
          props, `n${nodeId}_corr_coin_sc`, cx, 0.002, cz,
          1, 0.085, floorBounds, tileSeed + 23, occupied
        );
      } else {
        // Dropped-pouch irregular scatter (3 coins, with an occasional leaning coin).
        const looseCount = r1 < 0.45 ? 2 : 3;
        pushScatteredCoins(
          props, `n${nodeId}_corr_coin`, cx, 0.002, cz,
          looseCount, 0.10, floorBounds, tileSeed + 25, occupied
        );
        if (looseCount === 2 && occupied[0]) {
          const leanDir = hashInt(tileSeed, 26, 361) * Math.PI * 2;
          pushLeaningCoin(props, `n${nodeId}_corr_coin_lean`, occupied[0][0], 0.002, occupied[0][1], leanDir);
        }
      }
    } else if (r0 < 0.52) {
      const sideX = walls.E ? s * 0.26 : walls.W ? -s * 0.26 : s * 0.22;
      const sideZ = walls.S ? s * 0.26 : walls.N ? -s * 0.26 : -s * 0.22;
      const propId =
        zone === "timber_shoring" && r3 < 0.55
          ? "small_crate"
          : zone === "deep_masonry" && r3 < 0.22
            ? "crypt_skull"
            : "clay_vase";
      props.push({
        id: `n${nodeId}_corr_vase`,
        role: "grabbable",
        propId,
        variantSeed: nodeId,
        localPos: [sideX, 0.004, sideZ],
        localYaw: r2 * Math.PI,
      });
    }

    return { nodeId, props };
  }
}
