import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandState } from "../src/core/types.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { buildHangingChainProp } from "../src/generators/props/dynamic/hangingChain.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { PendulumChainController } from "../src/physics/pendulumChain.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { ProgressionGuard } from "../src/world/progressionGuard.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

function createMockSound(): SoundEngine & {
  readonly plings: number[];
  readonly shatters: number[];
  readonly pops: number[];
  readonly clanks: number[];
} {
  const plings: number[] = [];
  const shatters: number[] = [];
  const pops: number[] = [];
  const clanks: number[] = [];
  return {
    plings,
    shatters,
    pops,
    clanks,
    playCoinPling: (s: number) => plings.push(s),
    playCeramicShatter: (i: number) => shatters.push(i),
    playGlassPop: (i: number) => pops.push(i),
    playBoneClatter: vi.fn(),
    playChainClank: (i: number) => clanks.push(i),
    playGrabPop: vi.fn(),
  } as unknown as SoundEngine & {
    readonly plings: number[];
    readonly shatters: number[];
    readonly pops: number[];
    readonly clanks: number[];
  };
}

function makeHand(overrides: Partial<HandState>): HandState {
  return {
    pos: new THREE.Vector3(0, 1.1, 0),
    quat: new THREE.Quaternion(),
    aimDir: new THREE.Vector3(0, 0, -1),
    linearVel: new THREE.Vector3(),
    gripDown: false,
    gripPressed: false,
    gripReleased: false,
    triggerDown: false,
    triggerPressed: false,
    triggerReleased: false,
    ...overrides,
  };
}

function makeInput(headPos: THREE.Vector3, rightHand: HandState): FrameInput {
  return {
    headPos,
    lanternTargetPos: headPos.clone().add(new THREE.Vector3(-0.12, -0.35, -0.2)),
    leftHandPos: null,
    rightHandPos: rightHand.pos,
    rightHand,
    uiRaycaster: new THREE.Raycaster(),
    uiTriggerDown: false,
    uiTriggerPressed: false,
    uiTriggerReleased: false,
    stickX: 0,
    stickY: 0,
  };
}

describe("Milestone 1 — VR Interactions, Force-Pull Coins, Smashable Vases & Clanking Chains", () => {
  ensureGeneratorsRegistered();

  it("force-pulls starter gold coins in staggered arcs with rising-pitch pling streaks and persists collectedIds", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };

    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42);
    const manager = new WorldPropManager(physics, mats, sound);
    manager.sync(director, director.startNodeId);

    const initialCounts = manager.getActiveCounts();
    expect(initialCounts.coins).toBeGreaterThanOrEqual(5);
    expect(initialCounts.grabbables).toBeGreaterThanOrEqual(3);
    expect(initialCounts.chains).toBeGreaterThanOrEqual(1);

    // Stand at start tile, hold right grip pointing toward the arc of starter coins (local -Z)
    const startCenter = gridToWorld(director.startTile, director.transform, 0);
    const headPos = startCenter.clone().add(new THREE.Vector3(0, 1.6, 0.15));
    const handPos = startCenter.clone().add(new THREE.Vector3(0, 0.45, 0.18));
    const aimDir = new THREE.Vector3(0, -0.45, -1).normalize();

    for (let step = 0; step < 50; step++) {
      physics.step(1 / 60);
      const rightHand = makeHand({
        pos: handPos,
        aimDir,
        gripDown: true,
        gripPressed: false, // empty hand holding grip -> force-pull!
      });
      manager.update(1 / 60, makeInput(headPos, rightHand), headPos, director, haptics, false);
    }

    expect(manager.getTotalCoins()).toBeGreaterThanOrEqual(5);
    // Rising pentatonic pling streak 0, 1, 2, 3, 4...
    expect(sound.plings.slice(0, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(haptics.pulseRightHaptic).toHaveBeenCalled();

    // Persistence check: clearing visuals (without resetting director) and re-syncing must NOT respawn collected coins!
    const collectedBefore = Object.keys(director.getNodeState(director.startNodeId).collectedIds).length;
    expect(collectedBefore).toBeGreaterThanOrEqual(5);
    manager.clear(false);
    manager.sync(director, director.startNodeId);
    const startState = director.getNodeState(director.startNodeId);
    for (let i = 0; i < 5; i++) {
      expect(startState.collectedIds[`n${director.startNodeId}_start_coin_${i}`]).toBe(true);
    }

    manager.dispose();
    mats.dispose();
  });

  it("grabs a clay vase, preserves it across V_box unmount, and shatters it into 5 sculpted shards + bonus coins", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };

    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42);
    // Mount static floor collider beneath start tile so thrown vase hits real stone!
    const startCenter = gridToWorld(director.startTile, director.transform, 0);
    physics.setTileColliders("floor_test", [
      { center: new THREE.Vector3(startCenter.x, -0.05, startCenter.z), halfExtents: new THREE.Vector3(3, 0.05, 3) },
    ]);

    const manager = new WorldPropManager(physics, mats, sound);
    manager.sync(director, director.startNodeId);

    // Grab the starter clay vase at (-s*0.28, 0.12, -s*0.26)
    const vasePos = startCenter.clone().add(new THREE.Vector3(-0.5 * 0.28, 0.12, -0.5 * 0.26));
    const headPos = startCenter.clone().add(new THREE.Vector3(0, 1.6, 0));
    manager.update(
      1 / 60,
      makeInput(headPos, makeHand({ pos: vasePos, gripDown: true, gripPressed: true })),
      headPos,
      director,
      haptics,
      false
    );
    const heldId = manager.getHeldPropId();
    expect(heldId).toBe(`n${director.startNodeId}_start_vase`);

    // Move far down the dungeon so startNodeId leaves V_box — held vase MUST stay in hand!
    const farNode = director.session.getTimeline()[director.session.getTimeline().length - 1]!;
    manager.sync(director, farNode);
    expect(manager.getHeldPropId()).toBe(heldId);

    // Toss the held clay vase sharply downward onto the stone floor -> shatter!
    const releaseHand = makeHand({
      pos: startCenter.clone().add(new THREE.Vector3(0, 0.9, 0)),
      aimDir: new THREE.Vector3(0, -1, 0),
      gripDown: true,
      triggerPressed: true,
    });
    manager.update(1 / 60, makeInput(headPos, releaseHand), headPos, director, haptics, false);
    expect(manager.getHeldPropId()).toBeNull();

    // Step physics until impact triggers ceramic shatter into 5 shards + bonus coins
    for (let step = 0; step < 60; step++) {
      physics.step(1 / 60);
      manager.update(
        1 / 60,
        makeInput(headPos, makeHand({ pos: headPos })),
        headPos,
        director,
        haptics,
        false
      );
      if (sound.shatters.length > 0) break;
    }

    expect(sound.shatters.length).toBeGreaterThanOrEqual(1);
    expect(manager.getActiveCounts().shards).toBe(5);
    expect(director.getNodeState(director.startNodeId).brokenIds[heldId!]).toBe(true);

    manager.dispose();
    mats.dispose();
  });

  it("swings hanging forged iron chain links physically when brushed by a hand and reports clank speed", () => {
    const mats = new MaterialLibrary(undefined, 128);
    try {
      const chain = buildHangingChainProp(mats, { linkCount: 6 });
      chain.root.position.set(0, 2.0, 0);
      const ctrl = new PendulumChainController(chain.root, chain.sockets.links);

      const restTipX = chain.sockets.links[5]!.position.x;
      // Brush the lower links sharply along +X
      const brushRes = ctrl.update(1 / 60, [
        {
          worldPos: new THREE.Vector3(-0.04, 1.58, 0),
          worldVel: new THREE.Vector3(2.2, 0, 0),
          radius: 0.1,
          handSide: "right",
        },
      ]);

      expect(brushRes.maxContactSpeed).toBeGreaterThan(0.5);
      expect(brushRes.touchedHand).toBe("right");
      expect(chain.sockets.links[5]!.position.x).toBeGreaterThan(restTipX + 0.005);

      chain.dispose();
    } finally {
      mats.dispose();
    }
  });

  it("never panics in Rapier WASM when a tile unmounts in the exact same frame a prop registers a contact impact", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };

    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42);
    const reconciler = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);

    reconciler.sync(director, director.startNodeId);
    manager.sync(director, director.startNodeId);

    const startCenter = gridToWorld(director.startTile, director.transform, 0);
    const headPos = startCenter.clone().add(new THREE.Vector3(0, 1.6, 0));

    // Advance past the 0.45s spawn armTimer so resting props emit live contact forces on floor/walls
    for (let i = 0; i < 35; i++) {
      physics.step(1 / 60);
      manager.update(
        1 / 60,
        makeInput(headPos, makeHand({ pos: headPos })),
        headPos,
        director,
        haptics,
        false,
        director.startNodeId
      );
    }

    // Reproduce exact GameApp.tick() crash order:
    // 1. physics.step() queues contact forces for props on startNodeId
    // 2. reconciler.sync() + manager.sync() unmount startNodeId & delete its Rapier bodies
    // 3. manager.update() drains pendingImpacts -> MUST NOT touch freed Rapier handles!
    const farNode = director.session.getTimeline()[director.session.getTimeline().length - 1]!;
    for (let burst = 0; burst < 6; burst++) {
      physics.step(1 / 60);
      const targetNode = burst % 2 === 0 ? farNode : director.startNodeId;
      reconciler.sync(director, targetNode);
      manager.sync(director, targetNode, (nid) => reconciler.getTileMountAnchors(nid));
      expect(() =>
        manager.update(
          1 / 60,
          makeInput(headPos, makeHand({ pos: headPos })),
          headPos,
          director,
          haptics,
          false,
          targetNode
        )
      ).not.toThrow();
    }

    reconciler.clear();
    manager.dispose();
    mats.dispose();
  });

  it("survives a full-loop 25-step dungeon walk + backtrack fuzz (TileReconciler + WorldPropManager + ProgressionGuard + Rapier)", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };

    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 99);
    const reconciler = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);
    const guard = new ProgressionGuard();
    guard.reset(director.startNodeId, director.transform.tileSize);

    reconciler.sync(director, director.startNodeId);
    manager.sync(director, director.startNodeId);

    // Build a realistic forward + backtrack node route along the generated backbone
    director.session.advanceFrontier(12);
    const tl = director.session.getTimeline();
    const nodes = director.session.getNodes();
    const route: number[] = [];
    const maxStep = Math.min(20, tl.length - 1);
    for (let i = 0; i <= maxStep; i++) route.push(tl[i]!);
    for (let i = maxStep - 1; i >= Math.max(0, maxStep - 8); i--) route.push(tl[i]!);

    for (let r = 0; r < route.length; r++) {
      const nid = route[r]!;
      const node = nodes[nid]!;
      const wp = gridToWorld(node.tile, director.transform, 0);
      const headPos = wp.clone().add(new THREE.Vector3(0, 1.6, 0));
      const lanternPos = wp.clone().add(new THREE.Vector3(-0.08, 1.18, 0));

      // Simulate 6 frames per tile in exact GameApp.tick() order while grabbing, force-pulling, and tossing
      for (let f = 0; f < 6; f++) {
        physics.step(1 / 60);
        const res = guard.update(director, headPos, lanternPos, 1 / 60, lanternPos);
        if (res.activeNodeChanged) {
          reconciler.sync(director, res.activeNodeId);
          manager.sync(director, res.activeNodeId, (nid) => reconciler.getTileMountAnchors(nid));
        }

        const rightHand = makeHand({
          pos: wp.clone().add(new THREE.Vector3(0.12, 0.55 + (f % 3) * 0.2, -0.15)),
          aimDir: new THREE.Vector3(Math.sin(r), -0.35, -Math.cos(r)).normalize(),
          linearVel: new THREE.Vector3(0, 0.4, -2.5),
          gripDown: f < 4,
          gripPressed: f === 0,
          gripReleased: f === 4,
          triggerPressed: f === 3,
        });
        manager.update(
          1 / 60,
          makeInput(headPos, rightHand),
          lanternPos,
          director,
          haptics,
          false,
          res.activeNodeId
        );
      }
    }

    // Verify all mounted prop transforms remain finite (no NaN physics blowups)
    manager.root.traverse((obj) => {
      expect(Number.isFinite(obj.position.x)).toBe(true);
      expect(Number.isFinite(obj.position.y)).toBe(true);
      expect(Number.isFinite(obj.position.z)).toBe(true);
    });

    // Clean lobby reset + re-enter cycle must also succeed cleanly
    manager.clear(true);
    reconciler.clear();
    reconciler.sync(director, director.startNodeId);
    manager.sync(director, director.startNodeId);
    physics.step(1 / 60);

    reconciler.clear();
    manager.dispose();
    mats.dispose();
  });

  it("emits real geometric WallMountAnchors from alcove wall kits and auto-measures resized chain link spacing", () => {
    const mats = new MaterialLibrary(undefined, 128);
    try {
      // 1. Verify concave_niche emits an alcove_shelf anchor matching its randomized stone shelf height
      const built = buildTileAssembly(
        {
          cell: {
            tile: [1, 1],
            isFloor: true,
            isBlocked: false,
            virtualNodeId: 12,
            kind: "corridor",
            roomId: null,
            walls: { N: true, E: false, S: false, W: false },
          },
          virtualCoord: [1, 1],
          backboneIndex: 4,
          doorwayArches: [],
          forcedDecoration: {
            depthTier: "upper",
            cornerStyle: "stone_quoin",
            wallKits: { N: "concave_niche", E: "brick_plain", S: "brick_plain", W: "brick_plain" },
            romanLabel: null,
            floorKit: "flagstone",
            ceilingKit: "slab",
            roomCornerPillar: false,
          },
        },
        42,
        { width: 3, height: 3, tileSize: 0.5, ceilingHeight: 2.35 },
        mats
      );
      expect(built.mountAnchors.length).toBeGreaterThanOrEqual(1);
      const shelf = built.mountAnchors[0]!;
      expect(shelf.kind).toBe("alcove_shelf");
      expect(shelf.cardinal).toBe("N");
      // Shelf sits cleanly at the randomized 1.135..1.22m height inside the N recess (local z < -tileSize/2)
      expect(shelf.localPos[1]).toBeGreaterThan(1.1);
      expect(shelf.localPos[1]).toBeLessThan(1.25);
      expect(shelf.localPos[2]).toBeLessThan(-0.25);

      // 2. Verify PendulumChainController auto-measures arbitrary art-scaled link spacing (e.g. 0.11m chunky links!)
      const customRoot = new THREE.Group();
      const customLinks = [0, 1, 2, 3].map((i) => {
        const g = new THREE.Group();
        g.position.set(0, -0.11 * (i + 1), 0);
        customRoot.add(g);
        return g;
      });
      const ctrl = new PendulumChainController(customRoot, customLinks);
      for (let i = 0; i < 15; i++) ctrl.update(1 / 60, []);
      const spacing = customLinks[1]!.position.distanceTo(customLinks[2]!.position);
      expect(spacing).toBeCloseTo(0.11, 3);
    } finally {
      mats.dispose();
    }
  });
});
