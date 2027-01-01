import { liftLanding } from "../src/graphics/biomeGrammar.js";
import { DungeonContentPlanner, type PlannedProp } from "../src/world/contentPlanner.js";
import { generateEulerPuzzle, verifyEulerPuzzle } from "../src/mechanisms/eulerGraph.js";
import { InputRecording, replayInputs } from "../src/development/inputRecording.js";
import { ElevatorPedestal } from "../src/scenes/elevatorPedestal.js";
import { ElevatorRig } from "../src/scenes/elevatorRig.js";
import { liftLayout } from "../src/scenes/liftLayout.js";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandState } from "../src/core/types.js";
import { getPropGenerator } from "../src/generators/core/registry.js";
import { PoseDrive, gripLimits } from "../src/physics/poseDrive.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { buildClayVaseShards } from "../src/generators/props/dynamic/clayVase.js";
import { buildTileColliders } from "../src/physics/tileColliders.js";
import { PickupGuide } from "../src/world/pickupGuide.js";
import { ChainSystem } from "../src/world/chainSystem.js";
import { groups } from "../src/physics/physicsWorld.js";
import { CoinSystem } from "../src/world/coinSystem.js";
import { ContactSpace, PickupFocus } from "../src/world/contactSpace.js";
import { buildHangingChainProp } from "../src/generators/props/dynamic/hangingChain.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { AmbientDust } from "../src/graphics/atmosphere.js";
import { makeCell, makeDeco } from "../src/preview/fixtures.js";
import type { MechanismPart } from "../src/generators/core/types.js";
import { disposeOwnedGeometries } from "../src/generators/core/uvTools.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { PendulumChainController } from "../src/physics/pendulumChain.js";
import { LanternCarry } from "../src/world/lanternCarry.js";
import { LanternRig } from "../src/physics/lanternRig.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { ProgressionGuard } from "../src/world/progressionGuard.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

/** The classic M of the trace gauge, in metres from the plaque centre. */
const tracePath = [[-.094, -.086], [-.094, .086], [0, -.012], [.094, .086], [.094, -.086]] as const;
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
    startTravel: vi.fn(),
    startScrape: vi.fn(() => ({ setIntensity: vi.fn(), stop: vi.fn() })),
    startElectricArc: vi.fn(() => ({ setState: vi.fn(), stop: vi.fn() })),
    playTraceStart: vi.fn(),
    playTraceNodeSnap: vi.fn(),
    playTraceBreak: vi.fn(),
    playTraceSolve: vi.fn(),
    playLanternClank: vi.fn(),
    playCoinPling: (s: number) => plings.push(s),
    playGemPickup: vi.fn(),
    playCeramicShatter: (i: number) => shatters.push(i),
    playGlassPop: (i: number) => pops.push(i),
    playLiquidSlosh: vi.fn(),
    playStoneBreak: vi.fn(),
    playContact: vi.fn(),
    playImpact: vi.fn(),
    playChainClank: (i: number) => clanks.push(i),
    playGrabPop: vi.fn(),
    playLatch: vi.fn(),
    playSlam: vi.fn(),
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

// Keep the dense pickup fixture out of the playable landing.
class PickupFixture extends DungeonContentPlanner {
  override getTilePlan(...args: Parameters<DungeonContentPlanner["getTilePlan"]>) {
    const [director, nodeId, kind] = args;
    if (nodeId !== director.startNodeId) return super.getTilePlan(...args);
    const {tileSize:s, ceilingHeight:h} = director.transform;
    const props: PlannedProp[] = [];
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
      return { nodeId, props };
    }

}

describe("Milestone 1 — VR Interactions, Force-Pull Coins, Smashable Vases & Clanking Chains", () => {
  ensureGeneratorsRegistered();

  it("blocks paths through masonry and restores only the focused material", () => {
    const space = new ContactSpace();
    space.walls = [{ center: new THREE.Vector3(), normal: new THREE.Vector3(0,0,1), half: .25 }];
    expect(space.clear(new THREE.Vector3(0, 1, .1), new THREE.Vector3(.1, 1, -.1))).toBe(false);
    expect(space.clear(new THREE.Vector3(.35, 1, .1), new THREE.Vector3(.35, 1, -.1))).toBe(true);
    const focus = new PickupFocus();
    const material = new THREE.MeshStandardMaterial();
    const selected = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const other = selected.clone();
    focus.show([selected]);
    expect(selected.material).not.toBe(material);
    expect(selected.material.emissive.getHex()).toBe(0);
    expect(other.material).toBe(material);
    focus.dispose();
    expect(selected.material).toBe(material);
  });

  it("keeps the shattering vessel's original shelf dimensions", () => {
    const mats = new MaterialLibrary(undefined, 128);
    const shards = buildClayVaseShards(mats, 0, { radius: .04, height: .14, jade: true });
    expect(shards).toHaveLength(5);
    for (const piece of shards) {
      expect(piece.bounds.max.y).toBeCloseTo(.14);
      expect(piece.bounds.max.x).toBeLessThan(.041);
      piece.dispose();
    }
    mats.dispose();
  });

  it("round trips a mixed-input reach and replays the brake stroke at a second fixture", () => {
    const mats = new MaterialLibrary(undefined,128);
    const stand = new ElevatorPedestal();
    stand.build(mats,{yaw:0, x:0, z:0});
    const clip = new InputRecording(
      { mode: "lab", seed: 42, width: 3, height: 2, tileSize: .5, origin: [1, 1], startNodeId: 0, tile: [1, 1] },
      stand.grip(),
      0
    );
    const pos = stand.grip();
    const left = makeHand({source:"controller",gripDown:true});
    for (let i=0;i<24;i++) {
      const right = makeHand({pos,source:"joints",gripPressed:i===0,gripDown:true,
        pullDir:new THREE.Vector3(-1,0,0),curls:[1,1,1,1,1]});
      clip.sample(.01,{...makeInput(new THREE.Vector3(0,1.6,0),right),leftHand:left,leftHandPos:left.pos});
      pos.y -= .01;
    }
    stand.build(mats,{yaw:Math.PI/2, x:1, z:-1});
    stand.setArmed(true);
    let count = 0;
    for (const {dt,input} of replayInputs(JSON.parse(JSON.stringify(clip.clip)),stand.grip(),Math.PI/2)) {
      expect(input.leftHand?.source).toBe("controller");
      expect(input.rightHand?.pullDir?.z).toBeCloseTo(1);
      expect(input.rightHand?.curls?.[4]).toBe(1);
      if (stand.update(dt,input, Infinity)) count++;
    }
    expect(count).toBe(1);
    mats.dispose();
  });

  it("catches an already closed grip on the end of the bar and follows a fast stroke", () => {
    const mats = new MaterialLibrary(undefined,128);
    const stand = new ElevatorPedestal();
    stand.build(mats,{yaw:Math.PI/4, x:0, z:0});
    stand.setArmed(true);
    expect(stand.root.position.length()).toBe(0);
    const pos = stand.grip().add(new THREE.Vector3(.13,0,.03));
    const input = makeInput(new THREE.Vector3(), makeHand({pos,source:"joints",gripDown:true}));
    stand.update(.01,input, Infinity);
    expect(stand.driver).toBe("right");
    pos.y -= .23;
    expect(stand.update(.03,input, Infinity)).toBe(true);
    mats.dispose();
  });

  it("pulls both coins out of a real stone niche toward a low, off-axis palm", async () => {
    const mats = new MaterialLibrary(undefined,128);
    const physics = await PhysicsWorld.create();
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5),42);
    const tf = {width:3,height:3,tileSize:.5,ceilingHeight:2.35};
    const cell = makeCell(1,1,12,"corridor",{N:true,E:false,S:false,W:false});
    const tile = buildTileAssembly({cell,virtualCoord:[1,1],backboneIndex:4,doorwayArches:[],
      liveShelves:true,forcedDecoration:makeDeco({wallKits:{N:"concave_niche"}})},42,tf,mats);
    physics.setTileColliders("niche",buildTileColliders(cell,tf,tile.contacts));
    physics.step(.02);
    const space = new ContactSpace();
    const root = new THREE.Group();
    const coins = new CoinSystem(root,mats,createMockSound(),space,physics);
    const normal = new THREE.Vector3(0,0,1);
    const p = new THREE.Vector3(...tile.mountAnchors.find(a=>!a.urn)!.localPos);
    space.eye.set(0,1.6,0);
    space.walls = [{center:new THREE.Vector3(0,0,-.25),normal,half:.25}];
    for (const x of [-.022,.022])
      coins.spawn("shelf"+x,dir.startNodeId,p.clone().setX(p.x+x),dir.getNodeState(dir.startNodeId),null,normal);
    const pos = new THREE.Vector3(Math.sign(p.x)*.22,.72,.14);
    const right = makeHand({pos,pullDir:p.clone().sub(pos).normalize(),gripDown:true});
    const pulses = {pulseLeftHaptic:vi.fn(),pulseRightHaptic:vi.fn()};
    const batch = root.getObjectByName("instanced_gold_coins") as THREE.InstancedMesh;
    coins.flush();
    expect(batch.count).toBe(2);
    const geometry = batch.geometry;
    const disposed = vi.fn();
    geometry.addEventListener("dispose",disposed);
    // A better-aligned prop wins without starting a coin flight.
    expect(coins.target(right,pulses,"right",.001)).toHaveLength(0);
    expect(coins.target(right,pulses,"right",.05)).toHaveLength(2);
    for (let i=0;i<50;i++) coins.update(1/72,{right},dir,pulses,1);
    expect(coins.total).toBe(2);
    const treasure = vi.fn();
    dir.onTreasure = treasure;
    const sound = createMockSound();
    const gemCoins = new CoinSystem(root, mats, sound, space, physics);
    for (let visit=0; visit<2; visit++) {
      gemCoins.spawn("gem",dir.startNodeId,p,dir.getNodeState(dir.startNodeId),null,normal,undefined,undefined,true);
      gemCoins.target(right,pulses,"right",.05);
      for (let i=0;i<50;i++) gemCoins.update(1/72,{right},dir,pulses,1);
    }
    expect(treasure).toHaveBeenCalledExactlyOnceWith("gems");
    expect(sound.playGemPickup).toHaveBeenCalledTimes(1);
    expect(pulses.pulseRightHaptic).toHaveBeenCalledWith(0.58, 34);
    expect(coins.total).toBe(2);
    gemCoins.dispose();
    expect(disposed).not.toHaveBeenCalled();
    coins.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
    disposeOwnedGeometries(tile.group);
    mats.dispose();
  });

  it("shows palm-axis sparks at a real floor and stops them at intervening stone", async () => {
    const mats = new MaterialLibrary(undefined,128);
    const physics = await PhysicsWorld.create();
    const guide = new PickupGuide(new THREE.Group(),mats,physics);
    const hand = makeHand({source:"joints",pullDir:new THREE.Vector3(0,-1,0)});
    const slab = (y:number) => ({center:new THREE.Vector3(0,y-.05,0),halfExtents:new THREE.Vector3(1,.05,1)});
    physics.setTileColliders("floor",[slab(0)]);
    physics.step(.02);
    guide.show(hand,.1,1.65);
    expect(guide.sparks.count).toBe(16);
    physics.setTileColliders("shelf",[slab(.5)]);
    physics.step(.02);
    guide.show(hand,.1,1.65);
    expect(guide.sparks.count).toBe(9);
    guide.show({...hand,gripDown:true},.1,1.65);
    expect(guide.sparks.visible).toBe(false);
    guide.dispose();
    mats.dispose();
  });

  it("seats the chain plate against the generated ceiling underside", () => {
    const mats = new MaterialLibrary(undefined,128);
    for (const ceilingKit of ["timber_rafters","room_vault","shaft","slab"] as const) {
      const cell = makeCell(1,1,1,"corridor",{N:false,E:false,S:false,W:false});
      const tile = buildTileAssembly({cell,virtualCoord:[1,1],backboneIndex:4,doorwayArches:[],
        forcedDecoration:makeDeco({ceilingKit})},42,
        {width:3,height:3,tileSize:.5,ceilingHeight:2.35},mats);
      const [x,y,z] = tile.suspension!(.06,-.07);
      tile.group.updateMatrixWorld(true);
      const ray = new THREE.Raycaster(new THREE.Vector3(x,1,z),new THREE.Vector3(0,1,0));
      expect(ray.intersectObject(tile.group)[0]?.point.y).toBeCloseTo(y,4);
      disposeOwnedGeometries(tile.group);
    }
    mats.dispose();
  });

  it("hangs up one waiting chain per frame and forgets those of a tile that is gone", async () => {
    const mats = new MaterialLibrary(undefined, 128);
    const system = new ChainSystem(new THREE.Group(), mats, createMockSound(), new ContactSpace(), await PhysicsWorld.create());
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const frame = () => { system.update(.014, [], new THREE.Vector3(), new THREE.Vector3(0, 0, -1), haptics); return system.count; };
    for (const [id, node] of [["a", 1], ["b", 1], ["c", 2]] as const) system.hang(id, node, new THREE.Vector3(node, 2, 0), 6, 0);
    expect(system.count).toBe(0);
    expect(frame()).toBe(1);
    system.unmount(1);
    expect([frame(), frame()]).toEqual([1, 1]);
    for (const id of ["d", "e"]) system.hang(id, 3, new THREE.Vector3(3, 2, 0), 6, 0);
    system.hangWaiting(true);
    expect(system.count).toBe(3);
    system.dispose();
    mats.dispose();
  });

  it("moves the physical hook with a saddle brush and removes it on unmount", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined,128);
    const system = new ChainSystem(new THREE.Group(),mats,createMockSound(),new ContactSpace(),physics);
    system.spawn("chain",1,new THREE.Vector3(0,2,0),6,.7,true);
    physics.step(.02);
    const saddle = [...system.hooks()][0]!;
    const start = saddle.getWorldPosition(new THREE.Vector3());
    const contact = (p:THREE.Vector3,mask:number) => physics.world.intersectionWithShape(
      p,new THREE.Quaternion(),new physics.rapier.Ball(.008),undefined,mask);
    expect(contact(start,groups.palm)).toBeTruthy();
    expect(contact(start,groups.bail)).toBeFalsy();
    const pulseRightHaptic = vi.fn();
    system.update(.014,[{worldPos:start.clone().add(new THREE.Vector3(.024,0,0)),
      radius:.055,handSide:"right"}],new THREE.Vector3(),new THREE.Vector3(0,0,-1),
      {pulseLeftHaptic:vi.fn(),pulseRightHaptic});
    physics.step(.02);
    const moved = saddle.getWorldPosition(new THREE.Vector3());
    expect(moved.distanceTo(start)).toBeGreaterThan(.005);
    expect(contact(moved,groups.prop)).toBeTruthy();
    system.unmount(1);
    physics.step(.02);
    expect(contact(moved,groups.palm)).toBeFalsy();
    mats.dispose();
  });

  it("leaves a compact lift stand on the neighbouring landing as the cage descends", () => {
    const mats = new MaterialLibrary(undefined,128);
    const stand = new ElevatorPedestal();
    stand.build(mats,{yaw:-Math.PI/2, x:.49, z:0});
    expect(stand.root.position.x).toBeCloseTo(.49);
    expect(stand.grip().x).toBeLessThan(.25);
    const rig = new ElevatorRig();
    rig.prepare(.5,2.35,mats);
    rig.start(new THREE.Vector3(),0,stand.root);
    const before = stand.grip();
    const ride = rig.update(rig.duration*.5);
    expect(ride.blackout).toBe(0);
    expect(ride.shaftTopY).toBeGreaterThan(1);
    expect(stand.grip().y-before.y).toBeCloseTo(ride.shaftTopY);
    const swap = rig.update(rig.duration*.16);
    expect(swap.blackout).toBe(1);
    expect(swap.revealDungeon).toBe(true);
    expect(rig.update(rig.duration*.28).blackout).toBeLessThan(1);
    expect(rig.update(rig.duration*.1).blackout).toBe(0);
    mats.dispose();
  });

  it("keeps the light count constant from lobby to blackout and precompiles the whole ride", () => {
    const mats = new MaterialLibrary(undefined, 128);
    const rig = new ElevatorRig();
    const scene = new THREE.Scene().add(rig.root, rig.skylight);
    const landing = new THREE.Group();
    scene.add(landing);
    // Three.js recompiles every lit material in the frame where this number changes.
    const lights = () => {
      let count = 0;
      scene.traverseVisible(o => { if (o instanceof THREE.Light) count++; });
      return count;
    };
    rig.stop();
    rig.holdSkylight();
    const deck = rig.prepare(1, 2.35, mats);
    scene.add(deck);
    expect(lights()).toBe(1);
    expect(rig.skylight.intensity).toBe(0);

    const compiled: THREE.Object3D[] = [];
    const renderer = { compileAsync: async (o: THREE.Object3D) => { compiled.push(o); } };
    rig.precompile(renderer as unknown as THREE.WebGLRenderer, new THREE.PerspectiveCamera(), scene, landing);
    expect(compiled).toEqual([rig.root, deck, landing]);
    // A light inside a compiled group would be counted twice and compile the wrong shaders.
    for (const group of compiled) group.traverse(o => expect(o).not.toBeInstanceOf(THREE.Light));

    rig.start(new THREE.Vector3(1, 0, 2), 0, landing);
    expect(lights()).toBe(1);
    let brightest = 0;
    for (let i = 0; i < 400; i++) {
      const ride = rig.update(1 / 72, false);
      expect(lights()).toBe(ride.revealDungeon ? 0 : 1);
      if (ride.revealDungeon) break;
      expect(rig.skylight.position.toArray()).toEqual([1, ride.shaftTopY + 1.2, 2]);
      brightest = Math.max(brightest, rig.skylight.intensity);
    }
    expect(lights()).toBe(0);
    expect(brightest).toBeGreaterThan(1);

    // The return ride brings the light back behind blackout and keeps it for the lobby.
    rig.startAscent(new THREE.Vector3(), 0, 1, 2.35, mats);
    expect(lights()).toBe(0);
    let finished = false;
    for (let i = 0; i < 500 && !finished; i++) {
      const ride = rig.updateAscent(1 / 72);
      expect(lights()).toBe(ride.swappedToShaft ? 1 : 0);
      finished = ride.finished;
    }
    expect(finished).toBe(true);
    rig.stop();
    mats.dispose();
  });

  it("reuses the parked deck and holds blackout through a slow landing upload", () => {
    const mats = new MaterialLibrary(undefined, 128);
    const rig = new ElevatorRig();
    const lobby = new THREE.Group();
    const parked = rig.prepare(1, 2.35, mats);
    lobby.add(parked);
    rig.start(new THREE.Vector3());
    expect(rig.root.getObjectById(parked.id)).toBe(parked);
    let previousBlackout = 0;
    let loading = false;
    for (let frame = 0; frame < 200; frame++) {
      const ride = rig.update(0.05, false);
      if (ride.revealDungeon) {
        expect(previousBlackout).toBe(1);
        expect(ride.blackout).toBe(1);
        loading = true;
      }
      expect(ride.finished).toBe(false);
      previousBlackout = ride.blackout;
    }
    expect(loading).toBe(true);
    expect(rig.update(0.05, true).blackout).toBe(1);
    expect(rig.update(2, true).finished).toBe(true);
    mats.dispose();
  });

  it("streams the four oak quadrants back after leaving the landing", async () => {
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5), 42);
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined,128);
    const tiles = new TileReconciler(physics,mats);
    const landing = () => tiles.root.children.filter(tile => tile.children.some(mesh =>
      mesh instanceof THREE.Mesh && mesh.material === mats.timberWood &&
      mesh.geometry.getAttribute("position").array.every((v:number,i:number) => i%3 !== 1 || v <= .001)));
    tiles.sync(dir,dir.startNodeId);
    const boards = landing();
    expect(boards).toHaveLength(4);
    const far = dir.session.getTimeline().find(id => dir.getVisibleWorld(id).cells.every(cell =>
      cell.virtualNodeId === null || !dir.isLanding(cell.virtualNodeId)))!;
    expect(far).toBeDefined();
    tiles.sync(dir,far);
    expect(boards.every(tile => !tile.parent)).toBe(true);
    tiles.sync(dir,dir.startNodeId);
    expect(landing()).toHaveLength(4);
    tiles.clear();
    mats.dispose();
  });

  it("keeps all four landing visits clear and leaves the shaft open to thrown objects", () => {
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5), 42);
    const planner = new DungeonContentPlanner();
    const mats = new MaterialLibrary(undefined, 128);
    const landing = dir.getVisibleWorld(dir.startNodeId).cells.filter(cell =>
      cell.virtualNodeId !== null && dir.isLanding(cell.virtualNodeId));
    expect(landing).toHaveLength(4);
    for (const cell of landing) {
      const id = cell.virtualNodeId!;
      expect(planner.getTilePlan(dir,id,cell.kind!,cell.walls).props).toEqual([]);
      const built = buildTileAssembly({
        cell, virtualCoord:dir.session.getNodes()[id]!.virtualCoord, backboneIndex:null,
        doorwayArches:[], forcedDecoration:liftLanding
      },dir.worldSeed,dir.transform,mats);
      expect(built.suspension).toBeUndefined();
      expect(built.mountAnchors).toHaveLength(0);
      const slabs = buildTileColliders(cell,dir.transform,built.contacts).filter(box =>
        box.halfExtents.x === .25 && box.halfExtents.z === .25);
      expect(slabs.map(box => box.center.y)).toEqual([-.04]);
    }
    mats.dispose();
  });

  it("lets a left hand operate the brake while the right hand is absent", () => {
    const mats = new MaterialLibrary(undefined,128);
    const stand = new ElevatorPedestal();
    stand.build(mats,{yaw:0, x:0, z:0});
    stand.setArmed(true);
    const pos = stand.grip();
    const input = {...makeInput(new THREE.Vector3(),makeHand({pos:null})),
      leftHand:makeHand({pos,source:"controller",gripDown:true}),leftHandPos:pos};
    stand.update(.01,input,Infinity);
    expect(stand.driver).toBe("left");
    pos.y -= .22;
    expect(stand.update(.01,input,Infinity)).toBe(true);
    expect(stand.awaitingRelease).toBe(true);
    expect(stand.released).toBe(false);
    stand.update(.01,{...input,leftHand:{...input.leftHand,gripDown:false,gripReleased:true}},Infinity);
    expect(stand.released).toBe(true);
    mats.dispose();
  });

  it("allows an empty-handed pull on a rotated lift", async () => {
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5);
    const dir = new DungeonDirector(fit,42);
    const layout = liftLayout(dir);
    expect(layout.span).toBe(1);
    const stand = new ElevatorPedestal();
    const mats = new MaterialLibrary(undefined,128);
    const parent = new THREE.Group();
    parent.rotation.y = .8;
    parent.add(stand.root);
    stand.build(mats,{yaw:Math.PI/2, x:.1, z:.3});
    const pos = stand.grip();
    const frame = (drop:number,pressed=false) => makeInput(new THREE.Vector3(0,1.6,0),
      makeHand({pos:pos.clone().setY(pos.y-drop),gripPressed:pressed,gripDown:true}));
    stand.setArmed(true);
    stand.update(.01,frame(0,true), Infinity);
    expect(stand.driver).toBe("right");
    expect(stand.update(.01,frame(.11), Infinity)).toBe(false);
    expect(stand.update(.01,frame(.21), Infinity)).toBe(true);
    expect(stand.update(.01,frame(.21), Infinity)).toBe(false);
    const before = stand.grip();
    const rig = new ElevatorRig();
    rig.prepare(layout.span,2.35,mats);
    rig.start(layout.center,.8,stand.root);
    expect(stand.grip().distanceTo(before)).toBeLessThan(.0001);
    const ride = rig.update(rig.duration*.5);
    expect(stand.grip().y-before.y).toBeCloseTo(ride.shaftTopY);
    expect(stand.grip().x).toBeCloseTo(before.x);
    expect(stand.grip().z).toBeCloseTo(before.z);
    mats.dispose();
  });

  it("sets down the lamp, pulls it up, transfers it, loses tracking and recovers it", async () => {
    const physics = await PhysicsWorld.create();
    const lamp = new LanternRig(physics,createMockSound(),new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial(),.5);
    const carry = new LanternCarry(lamp,physics);
    const hooks: THREE.Object3D[] = [];
    const head = new THREE.Vector3(0,1.6,.2);
    const tick = (right = makeHand({pos:null}), left?: HandState) => {
      carry.update(1/90,{...makeInput(head,right),leftHand:left,leftHandPos:left?.pos ?? null},()=>false,()=>{},hooks);
      physics.step(1/90);
      lamp.syncVisual(true);
    };
    physics.setTileColliders("floor",[{center:new THREE.Vector3(0,-.04,0),halfExtents:new THREE.Vector3(2,.04,2)}]);
    for (let i=0;i<120;i++) tick();
    expect(lamp.getWorldPosition().y).toBeCloseTo(.107,2);
    expect(lamp.getTiltRadians()).toBeLessThan(.05);
    const pos = new THREE.Vector3(0,1,0);
    const aimed = makeHand({pos,gripPressed:true,gripDown:true,aimDir:new THREE.Vector3(0,-1,0)});
    tick(aimed);
    expect(carry.reserved).toBe("right");
    expect(carry.owner).toBeUndefined();
    for (let i=0;i<60;i++) tick({...aimed,gripPressed:false});
    expect(carry.owner).toBe("right");
    const hook = new THREE.Object3D();
    hook.position.copy(lamp.getGripPosition()).y += .015;
    hooks.push(hook);
    tick(makeHand({pos,gripReleased:true}));
    for (let i=0;i<60;i++) tick();
    expect(carry.hanging).toBe(true);
    expect(carry.owner).toBeUndefined();
    expect(lamp.getGripPosition().distanceTo(hook.position)).toBeLessThan(.05);
    tick(aimed);
    expect(carry.hanging).toBe(true);
    tick({...aimed,gripPressed:false,pos:pos.clone().setY(1.07)});
    expect(carry.hanging).toBe(false);
    expect(carry.owner).toBe("right");
    tick(makeHand({pos,gripReleased:true}));
    expect(carry.hanging).toBe(true);
    hooks.pop();
    tick();
    expect(carry.hanging).toBe(false);
    tick(aimed);
    const transfer = makeHand({pos:lamp.getGripPosition(),gripPressed:true,gripDown:true});
    tick(makeHand({pos,gripReleased:true}),transfer);
    expect(carry.owner).toBe("left");
    tick();
    expect(carry.owner).toBe("left");
    for (let i=0;i<40;i++) tick();
    expect(carry.owner).toBeUndefined();
    expect(lamp.getWorldPosition().y).toBeLessThan(.4);
    carry.recover(new THREE.Vector3(.2,0,0));
    expect(lamp.getWorldPosition().x).toBeCloseTo(.2);
    expect(lamp.handLagGroup.visible).toBe(false);
    const blocker = physics.createDynamicPropBody({ kind:"box", halfExtents:[.04,.04,.04], center:[0,0,0] },
      new THREE.Vector3(.2,.04,0), new THREE.Quaternion());
    carry.recover(new THREE.Vector3(.2,0,0));
    expect(lamp.getWorldPosition().distanceTo(new THREE.Vector3(.2,.115,0))).toBeGreaterThan(.1);
    physics.removeDynamicBody(blocker.body);
    carry.recover(new THREE.Vector3(.2,0,0));
    physics.setTileColliders("wall",[{center:new THREE.Vector3(.1,1,0),halfExtents:new THREE.Vector3(.02,1,1)}]);
    tick();
    tick({...aimed, aimDir:lamp.getGripPosition().sub(pos).normalize()});
    expect(carry.reserved).toBeUndefined();
  });

  it("advances the active visit with a moving uncarried lantern unless paused", () => {
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5), 42, "lab");
    const guard = new ProgressionGuard();
    guard.reset(dir.startNodeId,.5);
    const id = dir.session.getNeighbors(dir.startNodeId)[0]!;
    const p = gridToWorld(dir.session.getNodes()[id]!.tile,dir.transform,1);
    expect(guard.update(dir,p,p,.016,null,false,[],false).activeNodeId).toBe(dir.startNodeId);
    expect(guard.update(dir,p,p,.016,null,false,[],true).activeNodeId).toBe(id);
  });

  it("fits the consolidated lab inside a 4x4 play area with backing margins", () => {
    const fit4 = {
      label: "4x4",
      source: "manual_grid" as const,
      mask: { width: 4, height: 4, blocked: [] },
      tileSize: 0.5,
      originOffsetX: 0,
      originOffsetZ: 0,
      rotationYaw: 0,
      polygonMeters: [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const,
    };
    const director = new DungeonDirector(fit4, 42, "lab");
    expect(director.mode).toBe("lab");
    expect(director.lab?.width).toBe(2);
    expect(director.lab?.height).toBe(2);
    expect(director.session.getNodes()).toHaveLength(4);
    expect(director.getVisibleWorld(director.startNodeId).cells.length).toBeLessThanOrEqual(9);
  });

  it("mounts the fitted interaction room with shared machinery, resettable loot and shelf props", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5);
    const director = new DungeonDirector(fit, 42, true);
    expect(director.lab?.width).toBe(3);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, createMockSound());
    tiles.sync(director, id);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);
    expect(tiles.mechanisms.map(p => p.kind).sort()).toEqual(["bolt","crank","fracture","gate","lever","pull","trace"]);
    expect(manager.getActiveCounts().chains).toBe(1);
    expect(manager.root.children.filter(o => o.name === "prop_shelf_urn").length).toBeGreaterThan(2);
    manager.inspect(true);
    manager.tuneGrip(1.35);
    expect(manager.spawnLabItem("block_light", director, id)).toBe(true);
    const blocks = manager.root.children.filter(o => o.name.startsWith("prop_block_"));
    expect(blocks).toHaveLength(4);
    const urns = manager.root.children.filter(o => o.name === "prop_shelf_urn");
    const before = urns.map(o => o.position.clone());
    for (let i=0;i<60;i++) physics.step(1/60);
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    manager.update(1/60, makeInput(head, makeHand({ pos: head })), head, director,
      { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() });
    for (const block of blocks) expect(Math.abs(block.position.y)).toBeLessThan(.005);
    urns.forEach((urn,i) => expect(urn.position.distanceTo(before[i]!)).toBeLessThan(.012));
    const east = gridToWorld([director.startTile[0]+1, director.startTile[1]],director.transform,1.02);
    for (const size of ["light", "heavy"]) {
      const fixture = getPropGenerator("block_" + size).build(mats);
      const { body } = physics.createDynamicPropBody(fixture.colliderHint!, east, new THREE.Quaternion());
      const drive = new PoseDrive(body, gripLimits);
      drive.position.copy(east).add(new THREE.Vector3(.32,0,0));
      const stop = physics.beforeStep(dt => drive.step(dt));
      for (let i=0;i<30;i++) physics.step(1/60);
      const distance = body.worldCom().x - east.x;
      if (size === "light") expect(distance).toBeGreaterThan(.30);
      else expect(distance).toBeLessThan(.18);
      stop();
      physics.removeDynamicBody(body);
      fixture.dispose();
    }
    director.mechanismProgress.set("test", 1);
    director.getNodeState(id).collectedIds.test = true;
    director.resetLab();
    expect(director.mechanismProgress.size).toBe(0);
    expect(director.getNodeState(id).collectedIds.test).toBeUndefined();
    manager.dispose();
    tiles.clear();
    mats.dispose();
  });

  it.each(["joints", "controller", "desktop"] as const)("traces the lab seal using %s and restores only completed strokes", async source => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5);
    const director = new DungeonDirector({...fit, rotationYaw: .46}, 42, true);
    const tiles = new TileReconciler(physics, mats);
    const sound = createMockSound();
    const manager = new WorldPropManager(physics, mats, sound);
    const pulses = {pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn()};
    const id = director.startNodeId;
    tiles.sync(director, id);
    const seal = () => tiles.mechanisms.find(p => p.kind === "trace")!;
    const part = seal();
    const local = (x: number,y: number,z: number) => part.root.localToWorld(new THREE.Vector3(x,y,z));
    const head = local(0,.18,.32);
    mats.setLanternFogPosition(local(0,0,.12));
    function frame(x: number,y: number, tracked = true) {
      const tip = local(x,y,.012);
      const hand = makeHand({
        source, pos: tracked ? local(x,y,.11) : null,
        indexTip: source === "joints" && tracked ? tip : undefined,
        triggerDown: source !== "joints", aimDir: tip.clone().sub(head).normalize(),
      });
      const input = makeInput(head,hand);
      manager.update(1/72, source === "desktop" ? {...input, rightHandPos:null} : input,
        head, director, pulses, false, part.nodeId, tiles.mechanisms);
    }
    const progress = () => director.mechanismProgress.get(part.key) ?? 0;
    // Every node is startable (including the far-right stud), while touching without moving stays at 0
    frame(.094,-.086);
    expect(progress()).toBe(0);
    // Jumping straight across the tablet breaks the previous stroke cleanly
    frame(-.094,-.086);
    expect(progress()).toBe(0);
    // Starting on vertex 0 and skipping straight to vertex 1 in one frame cannot complete the stroke
    frame(-.094,-.086);
    frame(-.094,.086);
    expect(progress()).toBe(0);
    frame(-.094,-.086);
    frame(-.094,-.046);
    expect(progress()).toBeGreaterThan(0);
    const arcCue = vi.mocked(sound.startElectricArc).mock.results.at(-1)!.value;
    frame(0,0,false);
    expect(arcCue.stop).toHaveBeenCalledOnce();
    expect(progress()).toBe(0);
    for (let i=1;i<tracePath.length;i++) {
      const [x,y] = tracePath[i-1]!, [u,v] = tracePath[i]!;
      for (let k=0;k<=10;k++) frame(x+(u-x)*k/10,y+(v-y)*k/10);
    }
    expect(progress()).toBe(1);
    expect(sound.playTraceSolve).toHaveBeenCalled();
    expect(sound.plings).toEqual([4]);
    expect(pulses.pulseRightHaptic).toHaveBeenCalledWith(.64,40);
    expect(pulses.pulseLeftHaptic).not.toHaveBeenCalled();
    tiles.clear();
    manager.update(1/72,makeInput(head, makeHand({pos:null})),head,director,pulses,false,id,[]);
    expect(manager.busy("right")).toBe(false);
    tiles.sync(director,id);
    frame(0,0);
    expect(seal()).not.toBe(part);
    expect(seal().root.children.every(o => o.visible)).toBe(true);
    expect(sound.plings).toEqual([4]);
    director.resetLab();
    frame(0,0,false);
    expect(seal().root.children.every(o => !o.visible)).toBe(true);
    manager.dispose();
    tiles.clear();
    mats.dispose();
  });

  it("auto-generates verified Eulerian one-stroke puzzles of increasing difficulty and opens the trace_tablet reward shutter", async () => {
    // 1. Every generated puzzle across 20 seeds x 3 tiers is connected, simple, spaced, and Eulerian
    const avgEdges: number[] = [];
    for (const tier of [1, 2, 3] as const) {
      let sum = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const puzzle = generateEulerPuzzle(seed * 17, tier);
        expect(verifyEulerPuzzle(puzzle), `tier ${tier} seed ${seed}`).toBe(true);
        sum += puzzle.edges.length;
      }
      avgEdges.push(sum / 20);
    }
    expect(avgEdges[1]!).toBeGreaterThan(avgEdges[0]!);
    expect(avgEdges[2]!).toBeGreaterThan(avgEdges[1]!);

    // 2. Live trace_tablet solves cleanly along its Eulerian trail, glides shutter open, and exposes gem+coins
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const pulses = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5);
    const director = new DungeonDirector(fit, 42, false, { depth: 2 });
    const manager = new WorldPropManager(physics, mats, sound);
    const nodeId = director.startNodeId;
    const cell = director.getVisibleWorld(nodeId).cells.find((c) => c.virtualNodeId === nodeId)!;
    const wallDir = (["N", "E", "S", "W"] as const).find((d) => cell.walls[d])!;
    const parts: MechanismPart[] = [];
    const built = buildTileAssembly(
      {
        cell,
        virtualCoord: [0, 0],
        backboneIndex: 14,
        doorwayArches: [],
        floorDepth: 2,
        forcedDecoration: makeDeco({ wallKits: { [wallDir]: "trace_tablet" }, floorDepth: 2 }),
        addMechanism: (p) => parts.push(p),
      },
      42,
      director.transform,
      mats
    );
    built.group.updateMatrixWorld(true);
    const part = parts[0]!;
    expect(part.tracePuzzle).toBeDefined();
    expect(part.shelf).toBeDefined();
    expect(part.closures?.length).toBeGreaterThan(0);

    const puzzle = part.tracePuzzle!;
    const local = (x: number, y: number, z: number) =>
      part.root.localToWorld(new THREE.Vector3(x, y, z));
    const head = local(0, 0, 0.36);
    mats.setLanternFogPosition(head);
    const frame = (x: number, y: number, down = true) => {
      const tip = local(x, y, 0.01);
      const hand = makeHand({
        pos: local(x, y, 0.08),
        triggerDown: down,
        aimDir: tip.clone().sub(head).normalize(),
      });
      manager.update(1 / 60, makeInput(head, hand), head, director, pulses, false, nodeId, parts);
    };

    // Initial mount spawns puzzle reward loot (at least 1 gem + coins), sealed behind shutter
    frame(0, 0, false);
    expect(manager.getActiveCounts().coins).toBeGreaterThanOrEqual(4);

    // Trace the full canonical Eulerian trail in one unbroken stroke
    for (let i = 0; i < puzzle.canonicalTrail.length - 1; i++) {
      const [ax, ay] = puzzle.vertices[puzzle.canonicalTrail[i]!]!;
      const [bx, by] = puzzle.vertices[puzzle.canonicalTrail[i + 1]!]!;
      for (let k = 0; k <= 10; k++) {
        frame(ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10, true);
      }
    }
    expect(director.mechanismProgress.get(part.key)).toBeGreaterThanOrEqual(0.85);
    expect(sound.plings).toContain(4);

    // Release finger: shutter smoothly glides open from 0.85 -> 1.0!
    for (let i = 0; i < 40; i++) frame(0, 0, false);
    expect(director.mechanismProgress.get(part.key)).toBe(1);
    const shutter = part.root.getObjectByName("socket_trace_shutter")!;
    expect(shutter.visible).toBe(false);

    disposeOwnedGeometries(built.group);
    manager.dispose();
    mats.dispose();
  });

  it("allows starting from any node, tolerates wide off-line VR drift, snaps near nodes, and restarts past threshold", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const pulses = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42, true);
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);
    const id = director.startNodeId;
    tiles.sync(director, id);
    const part = tiles.mechanisms.find((p) => p.kind === "trace")!;
    const local = (x: number, y: number, z: number) => part.root.localToWorld(new THREE.Vector3(x, y, z));
    const head = local(0, 0.16, 0.36);
    mats.setLanternFogPosition(local(0, 0, 0.12));

    const frame = (x: number, y: number, z = 0.012) => {
      const tip = local(x, y, z);
      const hand = makeHand({
        source: "joints",
        pos: local(x, y, z + 0.08),
        indexTip: tip,
        triggerDown: false,
        aimDir: tip.clone().sub(head).normalize(),
      });
      manager.update(1 / 72, makeInput(head, hand), head, director, pulses, false, part.nodeId, tiles.mechanisms);
    };
    const progress = () => director.mechanismProgress.get(part.key) ?? 0;

    // 1. Start from the MIDDLE node (index 2: [0, -0.012]) and drift 5.0 cm sideways off the line
    //    (previously failed at 3.0 cm!), pull slightly back to z = 0.08 m (previously failed at 3.7 cm!),
    //    then trace near vertex 1 ([-0.094, 0.086]) and verify it snaps cleanly!
    frame(0, -0.012, 0.012);
    expect(sound.playTraceStart).toHaveBeenCalledTimes(1);
    frame(-0.025, 0.015, 0.055);
    // 4.8 cm perpendicular off the segment [0, -0.012] -> [-0.094, 0.086] while floating 8 cm off wall
    frame(-0.012, 0.072, 0.080);
    expect(progress()).toBeGreaterThan(0);
    expect(sound.playTraceBreak).not.toHaveBeenCalled();
    // Curve back toward vertex 1 and snap within 2.5 cm
    frame(-0.052, 0.080, 0.045);
    frame(-0.076, 0.078, 0.025);
    expect(sound.playTraceNodeSnap).toHaveBeenCalledTimes(1);

    // 2. Pull fingertip back past the Z restart threshold (> 12.8 cm) -> clean break & reset!
    frame(-0.076, 0.078, 0.145);
    expect(sound.playTraceBreak).toHaveBeenCalledTimes(1);
    expect(progress()).toBe(0);

    // 3. Start from the OPPOSITE end (vertex 4: [0.094, -0.086]) and trace the M backwards to solve!
    const reversed = [...tracePath].reverse();
    for (let i = 1; i < reversed.length; i++) {
      const [ax, ay] = reversed[i - 1]!;
      const [bx, by] = reversed[i]!;
      for (let k = 0; k <= 10; k++) {
        // Add a realistic 2.2 cm sinusoidal VR wobble & 5 cm Z float during the trace
        const t = k / 10;
        const wobble = Math.sin(t * Math.PI) * 0.022;
        frame(ax + (bx - ax) * t + wobble, ay + (by - ay) * t, 0.018 + Math.sin(t * Math.PI) * 0.04);
      }
    }
    expect(progress()).toBe(1);
    expect(sound.playTraceSolve).toHaveBeenCalledTimes(1);

    manager.dispose();
    tiles.clear();
    mats.dispose();
  });

  it("contains spilled gold in a rotated thin corner and interrupts pulls against fixed geometry", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined,128);
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5),42);
    const root = new THREE.Group();
    const coins = new CoinSystem(root,mats,createMockSound(),new ContactSpace(),physics);
    const haptics = {pulseLeftHaptic:vi.fn(),pulseRightHaptic:vi.fn()};
    const yaw = .67;
    const axis = new THREE.Vector3(0,1,0);
    const rotate = (x:number,y:number,z:number) => new THREE.Vector3(x,y,z).applyAxisAngle(axis,yaw);
    physics.setTileColliders("corner",[
      {center:rotate(0,-.04,0),halfExtents:new THREE.Vector3(4,.04,4)},
      {center:rotate(.25,1,0),halfExtents:new THREE.Vector3(.006,1,4),rotationYaw:yaw},
      {center:rotate(0,1,.25),halfExtents:new THREE.Vector3(4,1,.006),rotationYaw:yaw},
    ]);
    const id = dir.startNodeId;
    for (let k=0;k<4;k++)
      coins.spawn("spill"+k,id,rotate(.2,.6,.2),dir.getNodeState(id),rotate(k+.55,1.35,3.55-k));
    expect(physics.world.bodies.len()).toBe(4);
    for (let i=0;i<50;i++) {
      physics.step(.05);
      coins.syncBodiesAndPockets(dir);
      coins.update(.05,{},dir,haptics,1);
      for (const pos of coins.getPositions()) {
        const p = pos.clone().applyAxisAngle(axis,-yaw);
        expect(Math.max(p.x,p.z)).toBeLessThan(.245);
        expect(p.y).toBeGreaterThan(-.008);
      }
    }
    coins.unmount(id);
    expect(physics.world.bodies.len()).toBe(0);
    const pos = rotate(.1,.5,0);
    coins.spawn("blocked",id,pos,dir.getNodeState(id),new THREE.Vector3());
    const right = makeHand({pos:rotate(.5,.5,0),aimDir:rotate(1,0,0),gripDown:true});
    coins.target(right,haptics,"right");
    for (let i=0;i<10;i++) coins.update(.05,{right},dir,haptics,1);
    expect(coins.total).toBe(0);
    expect(coins.getPositions()[0]!.distanceTo(pos)).toBeLessThan(.001);
    physics.step(.05);
    coins.syncBodiesAndPockets(dir);
    coins.update(.05,{},dir,haptics,1);
    expect(coins.getPositions()[0]!.y).toBeLessThan(pos.y);
    coins.clear(true);
    expect(physics.world.bodies.len()).toBe(0);
    mats.dispose();
  });

  it("force-pulls starter gold coins in staggered arcs with rising-pitch pling streaks and persists collectedIds", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };

    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42);
    const manager = new WorldPropManager(physics, mats, sound, undefined, new PickupFixture());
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

  it("holds independent items and drops only the untracked hand", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5), 42);
    const manager = new WorldPropManager(physics, mats, createMockSound(), undefined, new PickupFixture());
    manager.sync(director, director.startNodeId);
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    const leftHand = makeHand({ pos: head.clone().add(new THREE.Vector3(-.14,-1.48,-.13)), gripDown:true, gripPressed:true });
    const right = makeHand({ pos: head.clone().add(new THREE.Vector3(.13,-1.53,-.13)), gripDown:true, gripPressed:true });
    const output = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    manager.update(.016,{...makeInput(head,right),leftHand,leftHandPos:leftHand.pos},head,director,output);
    for (const side of ["left","right"]) {
      const glove = manager.root.getObjectByName(side+"_gauntlet") as THREE.SkinnedMesh;
      expect(glove.visible).toBe(true);
      expect(glove.skeleton.bones).toHaveLength(15);
      glove.updateMatrixWorld(true);
      glove.skeleton.update();
      glove.computeBoundingBox();
      const bounds = glove.boundingBox!.getSize(new THREE.Vector3());
      expect(bounds.z).toBeGreaterThan(.13);
      expect(bounds.z).toBeLessThan(.25);
    }
    expect(manager.getHeldPropId("left")).toContain("vase");
    expect(manager.getHeldPropId("right")).toContain("skull");
    expect(output.pulseLeftHaptic).toHaveBeenCalled();
    physics.step(.016);
    manager.update(.016,makeInput(head,right),head,director,output);
    expect(manager.getHeldPropId("left")).toBeNull();
    expect(manager.getHeldPropId("right")).toContain("skull");
    const receiving = makeHand({pos:right.pos,gripPressed:true,gripDown:true});
    manager.update(.016,{...makeInput(head,{...right,gripPressed:false}),leftHand:receiving,leftHandPos:right.pos},head,director,output);
    expect(manager.getHeldPropId("right")).toBeNull();
    expect(manager.getHeldPropId("left")).toContain("skull");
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

    const manager = new WorldPropManager(physics, mats, sound, undefined, new PickupFixture());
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

    for (let i=1; i<=30; i++) {
      const pos = vasePos.clone().lerp(headPos, i/60);
      manager.update(1/60, makeInput(headPos, makeHand({ pos, gripDown: true })), headPos, director, haptics, false);
      physics.step(1/60);
    }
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

  it("slides a shelf urn out before catching it and leaves early cancellations on the shelf", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5), 42);
    const manager = new WorldPropManager(physics, mats, createMockSound());
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const id = director.startNodeId;
    manager.sync(director, id, n => n !== id ? [] : [{
      kind: "alcove_shelf", cardinal: "N", localPos: [0, 1, -.3], localYaw: 0,
      width: .1, depth: .11, urn: { height: .16, radius: .04, jade: true }
    }]);
    const urn = manager.root.getObjectByName("prop_shelf_urn")!;
    const start = urn.position.clone();
    physics.setTileColliders("shelf", [{ center: start.clone().add(new THREE.Vector3(0,-.02,0)),
      halfExtents: new THREE.Vector3(.13,.02,.08) }]);
    const hand = start.clone().add(new THREE.Vector3(0, .08, .39));
    const tick = (down: boolean, pressed = false) => {
      physics.step(.016);
      manager.update(.016, makeInput(hand, makeHand({ pos: hand, gripDown: down, gripPressed: pressed, aimDir: new THREE.Vector3(0,0,hand.z < start.z ? 1 : -1) })),
        hand, director, haptics, false, id);
    };
    mats.setLanternFogPosition(start);
    const original = hand.clone();
    hand.z = start.z - .16;
    tick(true, true);
    for (let i = 0; i < 30; i++) tick(true);
    expect(manager.getHeldPropId()).toBeNull();
    tick(false);
    hand.copy(original);
    mats.setLanternFogPosition(hand);
    tick(true, true);
    tick(true);
    tick(true);
    expect(urn.position.z).toBeGreaterThan(start.z);
    expect(manager.getHeldPropId()).toBeNull();
    tick(false);
    for (let i=0; i<15; i++) tick(false);
    expect(urn.position.distanceTo(start)).toBeLessThan(.08);
    tick(true, true);
    for (let i = 0; i < 30; i++) tick(true);
    expect(manager.getHeldPropId()).toBe(`n${id}_urn_N_0`);
    expect(manager.pullStats).toEqual({ launched: 2, caught: 1 });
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
          worldPos: chain.sockets.links[5]!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(-0.04, 0, 0)),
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

  it("constrains a grabbed chain and a fast release against a rotated wall", () => {
    const mats = new MaterialLibrary(undefined, 128);
    const chain = buildHangingChainProp(mats, { linkCount: 9 });
    chain.root.position.set(.5, 2, .5);
    chain.root.rotation.y = Math.PI / 2;
    const ctrl = new PendulumChainController(chain.root, chain.sockets.links);
    ctrl.setRoom([{ center: new THREE.Vector3(.5, 0, .28), normal: new THREE.Vector3(0,0,1), half: .5 }]);
    ctrl.setGrab(8, new THREE.Vector3(.5, 1, -.4));
    let hit = 0;
    for (let frame = 0; frame < 60; frame++) {
      if (frame === 25) ctrl.setGrab(null, undefined, new THREE.Vector3(0,0,-6));
      const feedback = ctrl.update(1 / 72, []);
      if (frame === 0) expect(feedback.tension).toBeGreaterThan(0);
      hit = Math.max(hit, feedback.impact);
      for (const link of chain.sockets.links)
        expect(link.getWorldPosition(new THREE.Vector3()).z).toBeGreaterThan(.35);
    }
    expect(hit).toBeGreaterThan(0);
    chain.dispose();
    mats.dispose();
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
        mats.setLanternFogPosition(lanternPos, wp, 0.27);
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
          res.activeNodeId,
          reconciler.mechanisms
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
describe("Recessed exploration mechanisms", () => {
  it.each(["pull", "fracture", "crank", "lever", "bolt"])("drives %s from tracked hand poses and restores loot once", async kind => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42);
    const manager = new WorldPropManager(physics, mats, sound);
    const nodeId = director.startNodeId;
    const parts: MechanismPart[] = [];
    const span = kind === "crank" || kind === "lever";
    const kitId = span ? "winch_gate" : kind === "bolt" ? "sliding_bolt" : kind === "pull" ? "loose_stone" : "fractured_cache";
    const mount = () => {
      const tiles = new THREE.Group();
      for (let i = 0; i < (span ? 3 : 1); i++) {
        const built = buildTileAssembly({
          cell: makeCell(i, 0, nodeId, "corridor", { N: false, S: false, E: true, W: false }),
          virtualCoord: [i, 0], backboneIndex: i, doorwayArches: [],
          forcedDecoration: makeDeco({ wallKits: { E: kitId } }),
          wallSpans: span ? { E: { kitId, spanSeed: 2, length: 3, index: i, isRoomWall: false } } : {},
          addMechanism: part => parts.push(part),
        }, 42, { ...director.transform, rotationYaw: 0.67 }, mats);
        tiles.add(built.group);
      }
      return tiles;
    };
    const tiles = mount();
    const part = parts.find(p => p.kind === kind)!;
    const center = part.root.getWorldPosition(new THREE.Vector3());
    const frame = (pos: THREE.Vector3, values: Partial<HandState>, paused = false) => {
      manager.update(0.05, makeInput(center, makeHand({ pos, ...values })), center,
        director, haptics, paused, nodeId, parts);
    };
    const grip = { gripDown: true, gripPressed: true, triggerPressed: true };
    const point = (t: number) => {
      const angle = kind === "crank" ? -2 * Math.PI * t : 0.85 + 1.44 * t;
      return part.root.localToWorld(new THREE.Vector3(span ? 0.123*Math.cos(angle) : 0,
        span ? 0.123*Math.sin(angle) : kind === "bolt" ? t * .155 : 0, 0.045 + (kind === "pull" ? 0.12*t : 0)));
    };
    mats.setLanternFogPosition(center);
    frame(point(0), grip, true);
    expect(director.mechanismProgress.size).toBe(0);
    frame(point(0), grip);
    if (kind === "crank") {
      for (let i = 1; i <= 8; i++) frame(point(i/16), { gripDown: true });
      frame(point(.5), {});
      expect(director.mechanismProgress.get(part.key)).toBeCloseTo(.5);
      for (let i = 0; i < 21; i++) frame(point(.5), {});
      expect(director.mechanismProgress.get(part.key)).toBe(0);
      frame(point(0), grip);
    }
    if (kind === "fracture") {
      expect(director.mechanismProgress.get(part.key)).toBe(0.5);
      for (let i = 0; i < 6; i++) frame(point(0), {});
      frame(point(0), { linearVel: new THREE.Vector3(0, 0, -1).transformDirection(part.root.matrixWorld) });
    } else {
      for (let i = 1; i <= 16; i++) frame(point(i/16), { gripDown: true });
    }
    expect(director.mechanismProgress.get(part.key)).toBe(1);
    expect(haptics.pulseRightHaptic).toHaveBeenCalled();
    if (kind === "pull") expect(manager.getHeldPropId()).toBeTruthy();
    if (span) expect(parts[2]!.root.getObjectByName("socket_gateLeaf")!.position.y).toBeCloseTo(0.245);
    const expectedLoot = manager.getActiveCounts().coins;
    expect(expectedLoot).toBeGreaterThanOrEqual(3);
    if (kind === "fracture" || span) expect(expectedLoot).toBe(5);
    const coinPos = manager.getCoinPositions()[0]!;
    // The lantern is still at the control, which can be far away. A hand finds the coins without it.
    frame(coinPos.clone(), {});
    // All pocket items (gold coins + any cut gem) are collected; getTotalCoins counts gold coins
    expect(manager.getActiveCounts().coins).toBe(0);
    expect(manager.getTotalCoins()).toBeGreaterThanOrEqual(3);
    if (span || kind === "bolt") {
      mats.setLanternFogPosition(center);
      frame(point(1), {});
      frame(point(1), grip);
      for (let i = 15; i >= 0; i--) frame(point(i/16), { gripDown: true });
      expect(director.mechanismProgress.get(part.key)).toBeCloseTo(0);
      for (let i = 1; i <= 16; i++) frame(point(i/16), { gripDown: true });
      expect(director.mechanismProgress.get(part.key)).toBe(1);
      expect(manager.getActiveCounts().coins).toBe(0);
    }
    manager.clear(false);
    disposeOwnedGeometries(tiles);
    parts.length = 0;
    const restored = mount();
    frame(center, {});
    expect(manager.getActiveCounts().coins).toBe(0);
    expect(manager.getActiveCounts().grabbables).toBe(0);
    disposeOwnedGeometries(restored);
    manager.dispose();
    mats.dispose();
  });

  it("shows pocket coins before opening, blocks pulls while shut, extracts through real colliders when partway open, and spawns falling fracture shards", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42, true);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);

    tiles.sync(director, id);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    const tick = (hand: HandState, active = id) => {
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, hand), head, director, haptics, false, active, tiles.mechanisms);
    };

    // Mount frame: all pocket coins exist visibly before any mechanism is opened.
    tick(makeHand({ pos: head }));
    const gatePart = tiles.mechanisms.find(p => p.kind === "gate")!;
    const fracPart = tiles.mechanisms.find(p => p.kind === "fracture")!;
    const gateShelf = gatePart.root.localToWorld(new THREE.Vector3(...gatePart.shelf!));
    const gateNormal = new THREE.Vector3(0, 0, 1).transformDirection(gatePart.root.matrixWorld);
    mats.setLanternFogPosition(gateShelf);

    // 1. Portcullis closed (t = 0): coins are visible, but force-pull cannot take them through the bars.
    const pullPos = gateShelf.clone().addScaledVector(gateNormal, 0.36);
    const pullDir = gateShelf.clone().sub(pullPos).normalize();
    for (let i = 0; i < 20; i++) tick(makeHand({ pos: pullPos, pullDir, gripDown: true }));
    expect(manager.getTotalCoins()).toBe(0);

    // 2. Portcullis held partway open (t = 0.5): kinematic bars lift and all 3 coins pull out cleanly through real tile colliders.
    for (let i = 0; i < 45; i++) {
      director.mechanismProgress.set(gatePart.key, 0.5);
      tick(makeHand({ pos: pullPos, pullDir, gripDown: true }));
    }
    expect(manager.getTotalCoins()).toBe(3);

    // 3. Fractured cache: punching spawns real falling Rapier rigidbody shards (2 per hit = 4 total) and unlocks its coins.
    const fracCenter = fracPart.root.getWorldPosition(new THREE.Vector3());
    const fracNormal = new THREE.Vector3(0, 0, 1).transformDirection(fracPart.root.matrixWorld);
    const fracShelf = fracPart.root.localToWorld(new THREE.Vector3(...fracPart.shelf!));
    mats.setLanternFogPosition(fracCenter);
    const punchPos = fracCenter.clone().addScaledVector(fracNormal, 0.04);
    const punchVel = fracNormal.clone().multiplyScalar(-1.2);
    expect(manager.getActiveCounts().shards).toBe(0);
    tick(makeHand({ pos: punchPos, linearVel: punchVel, triggerPressed: true }), fracPart.nodeId);
    expect(director.mechanismProgress.get(fracPart.key)).toBe(0.5);
    expect(manager.getActiveCounts().shards).toBe(2);
    const shardObj = manager.root.children.find(c => c.name.startsWith("detached_cache_shard_"))!;
    const yStart = shardObj.position.y;
    for (let i = 0; i < 20; i++) tick(makeHand({ pos: head }), fracPart.nodeId);
    expect(shardObj.position.y).not.toBeCloseTo(yStart, 2);

    // Second hit detaches the remaining 2 shards and frees the 3 coins behind them.
    tick(makeHand({ pos: punchPos, linearVel: punchVel, triggerPressed: true }), fracPart.nodeId);
    expect(director.mechanismProgress.get(fracPart.key)).toBe(1);
    expect(manager.getActiveCounts().shards).toBe(4);
    const fracPullPos = fracShelf.clone().addScaledVector(fracNormal, 0.36);
    const fracPullDir = fracShelf.clone().sub(fracPullPos).normalize();
    for (let i = 0; i < 45; i++) tick(makeHand({ pos: fracPullPos, pullDir: fracPullDir, gripDown: true }), fracPart.nodeId);
    expect(manager.getTotalCoins()).toBe(6);

    tiles.clear();
    manager.dispose();
    mats.dispose();
  });

  it("lets the player rest the lantern inside a deep wall alcove without triggering off-path warnings", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const director = new DungeonDirector(fit, 42, true);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    tiles.sync(director, id);
    const guard = new ProgressionGuard();
    guard.reset(id, director.transform.tileSize);
    const lamp = new LanternRig(physics, createMockSound(), mats.brass, mats.lanternGlass, director.transform.tileSize);

    // Place the lantern inside a mounted alcove shelf volume on the lab room perimeter.
    const alcove = tiles.alcoves.find(a => a.halfExtents.y >= 0.14)!;
    expect(alcove).toBeDefined();
    const restPos = alcove.center.clone();
    restPos.y = alcove.center.y - alcove.halfExtents.y + 0.115;
    lamp.teleport(restPos);
    lamp.free(0);
    for (let i = 0; i < 60; i++) {
      physics.step(1 / 60);
      lamp.syncVisual();
    }
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    const res = guard.update(director, head, lamp.getWorldPosition(), 1 / 60, null, false, tiles.alcoves);
    expect(res.activeNodeId).toBe(id);
    expect(res.lanternOffPath).toBe(false);
    expect(res.returnMarkerActive).toBe(false);
    expect(lamp.getWorldPosition().y).toBeGreaterThan(alcove.center.y - alcove.halfExtents.y);

    tiles.clear();
    mats.dispose();
  });

  it("hangs straight vertical with a hinged bail ring at natural wrist tilt, rotates with wrist yaw, and tips only past the hinge stop", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const lamp = new LanternRig(physics, createMockSound(), mats.brass, mats.lanternGlass, 0.5);
    const carry = new LanternCarry(lamp, physics);
    const head = new THREE.Vector3(0, 1.6, 0.25);
    const handPos = new THREE.Vector3(0, 1.15, 0);

    // Grab with a naturally tilted (~40 deg) & rotated controller:
    // lantern must NOT snap horizontally and must stay straight vertical while the separate bail ring tilts into the fist.
    const naturalTilt = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.7));
    const tick = (quat: THREE.Quaternion, gripDown = true, gripPressed = false) => {
      const right = makeHand({ source: "controller", pos: handPos, quat, gripDown, gripPressed });
      carry.update(1 / 72, makeInput(head, right), () => false, () => {});
      physics.step(1 / 72);
      lamp.syncVisual();
    };
    lamp.teleport(new THREE.Vector3(0, 1.0, 0));
    tick(naturalTilt, true, true);
    const fwd = () => new THREE.Vector3(0, 0, -1).applyQuaternion(lamp.group.quaternion);
    const yaw = () => Math.atan2(-fwd().x, -fwd().z);
    const initialYaw = yaw();

    for (let i = 0; i < 45; i++) tick(naturalTilt);
    // Body hangs completely vertical despite ~40 deg natural controller tilt!
    expect(lamp.getTiltRadians()).toBeLessThan(0.06);
    const bailPivot = lamp.group.getObjectByName("socket_bail_pivot")!;
    expect(bailPivot.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.5);

    // Rotate wrist +90 degrees around Y while keeping natural tilt -> lantern yaw follows smoothly & stays vertical.
    for (let i = 1; i <= 60; i++) {
      const q = new THREE.Quaternion()
        .setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7 + (Math.PI / 2) * Math.min(1, i / 25))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.7));
      tick(q);
    }
    expect(yaw() - initialYaw).toBeGreaterThan(1.2);
    expect(lamp.getTiltRadians()).toBeLessThan(0.1);

    // Swing hand laterally -> free gravity pendulum dangles noticeably!
    let peakSwing = 0;
    for (let i = 0; i < 24; i++) {
      handPos.x += 0.015;
      tick(naturalTilt);
      peakSwing = Math.max(peakSwing, lamp.getTiltRadians());
    }
    expect(peakSwing).toBeGreaterThan(0.15);

    // Deliberately crank wrist far past the ~55 deg hinge stop (85 deg sideways) -> cap stop gently tips lantern.
    const extremeTilt = new THREE.Quaternion()
      .setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7 + Math.PI / 2)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.48));
    for (let i = 0; i < 70; i++) tick(extremeTilt);
    expect(lamp.getTiltRadians()).toBeGreaterThan(0.15);
    expect(lamp.getTiltRadians()).toBeLessThan(0.95);

    mats.dispose();
  });

  it("twists a grabbed hanging chain and its lower hook safely and unwinds smoothly on release", () => {
    const mats = new MaterialLibrary(undefined, 128);
    const chain = buildHangingChainProp(mats, { linkCount: 6 });
    chain.root.position.set(0, 2.0, 0);
    const ctrl = new PendulumChainController(chain.root, chain.sockets.links);
    const target = chain.sockets.links[3]!.getWorldPosition(new THREE.Vector3());

    // Grab link 3 and rotate wrist +90 degrees around Y.
    const q0 = new THREE.Quaternion();
    ctrl.setGrab(3, target, undefined, q0);
    ctrl.update(1 / 72, []);
    for (let i = 1; i <= 40; i++) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.PI / 2) * Math.min(1, i / 15));
      ctrl.setGrab(3, target, undefined, q);
      ctrl.update(1 / 72, []);
    }
    // Both grabbed link and free lower tip (hook mount) rotate cleanly with finite link positions.
    const tipSide = new THREE.Vector3(1, 0, 0).applyQuaternion(chain.sockets.links[5]!.quaternion);
    expect(Math.abs(Math.atan2(-tipSide.z, tipSide.x))).toBeGreaterThan(1.1);
    for (const l of chain.sockets.links) {
      expect(Number.isFinite(l.position.x) && Number.isFinite(l.position.y) && Number.isFinite(l.position.z)).toBe(true);
    }

    // Release -> torsional spring smoothly unwinds back toward 0 without exploding.
    ctrl.setGrab(null);
    for (let i = 0; i < 180; i++) ctrl.update(1 / 72, []);
    const unwound = new THREE.Vector3(1, 0, 0).applyQuaternion(chain.sockets.links[5]!.quaternion);
    expect(Math.abs(Math.atan2(-unwound.z, unwound.x))).toBeLessThan(0.25);

    chain.dispose();
    mats.dispose();
  });

  it("registers glove/brass actor materials, animates lantern candlelight flicker, casts glove shadows, and emits pooled dust puffs", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, true);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);
    const lamp = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, 0.5);

    // Lantern registers brass actor colliders and dynamically breathes light intensity while flickering.
    expect([...physics.actorMaterials.values()].filter(v => v === "brass").length).toBeGreaterThanOrEqual(3);
    const baseI = lamp.light.intensity;
    let minI = baseI, maxI = baseI;
    for (let i = 0; i < 40; i++) {
      lamp.updateTarget(new THREE.Vector3(0.05 * Math.sin(i * 0.2), 1.0, 0), 1 / 60);
      physics.step(1 / 60);
      lamp.syncVisual();
      minI = Math.min(minI, lamp.light.intensity);
      maxI = Math.max(maxI, lamp.light.intensity);
    }
    expect(maxI - minI).toBeGreaterThan(0.05);

    // Gloves cast & receive lantern shadows and emit pooled dust puffs on fracture.
    tiles.sync(director, id);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    manager.update(1 / 60, makeInput(head, makeHand({ pos: head })), head, director, haptics, false, id, tiles.mechanisms);
    const glove = manager.root.getObjectByName("right_gauntlet") as THREE.SkinnedMesh;
    expect(glove.castShadow && glove.receiveShadow).toBe(true);
    expect([...physics.actorMaterials.values()]).toContain("glove");

    const fracPart = tiles.mechanisms.find(p => p.kind === "fracture")!;
    const fracCenter = fracPart.root.getWorldPosition(new THREE.Vector3());
    const fracNormal = new THREE.Vector3(0, 0, 1).transformDirection(fracPart.root.matrixWorld);
    mats.setLanternFogPosition(fracCenter);
    const punchPos = fracCenter.clone().addScaledVector(fracNormal, 0.04);
    manager.update(1 / 60, makeInput(head, makeHand({ pos: punchPos, triggerPressed: true })), head, director, haptics, false, fracPart.nodeId, tiles.mechanisms);
    const dust = manager.root.getObjectByName("impact_dust_motes") as THREE.InstancedMesh;
    expect(dust.visible).toBe(true);
    expect(dust.count).toBeGreaterThan(0);

    // Ambient floating dust motes render cleanly in both lobby and dungeon with r=1 lantern fog.
    const ambient = new AmbientDust(mats);
    expect(ambient.mesh.material.userData.hasLanternXzFog).toBe(true);
    ambient.update(0.05, new THREE.Vector3(0, 1.6, 0), "lobby", 0.5);
    expect(ambient.mesh.visible).toBe(true);
    expect(ambient.mesh.count).toBeGreaterThan(10);
    ambient.update(0.05, new THREE.Vector3(0, 1.1, 0), "dungeon", 0.5, new THREE.Vector3(0, 1.1, 0));
    expect(ambient.mesh.visible).toBe(true);
    expect(ambient.mesh.count).toBeGreaterThan(0);
    ambient.dispose();

    // Lobby brake lever tolerates a natural VR downward forearm arc and signals when locked.
    const stand = new ElevatorPedestal();
    stand.build(mats,{yaw:0, x:0, z:0});
    stand.setArmed(false);
    const onLocked = vi.fn(), onGrab = vi.fn(), onTick = vi.fn();
    const grip = stand.grip();
    stand.update(0.016, makeInput(new THREE.Vector3(0, 1.6, 0), makeHand({ pos: grip, source: "controller", gripPressed: true, gripDown: true })), Infinity, { onLocked });
    expect(onLocked).toHaveBeenCalledOnce();
    stand.setArmed(true);
    const pullPos = grip.clone();
    expect(stand.update(0.016, makeInput(new THREE.Vector3(0, 1.6, 0), makeHand({ pos: pullPos, source: "controller", gripPressed: true, gripDown: true })), Infinity, { onGrab, onTick })).toBe(false);
    expect(onGrab).toHaveBeenCalledOnce();
    // Pull downward while arcing 23 cm toward the player's body -> still engages cleanly.
    pullPos.y -= 0.22;
    pullPos.z += 0.23;
    expect(stand.update(0.016, makeInput(new THREE.Vector3(0, 1.6, 0), makeHand({ pos: pullPos, source: "controller", gripDown: true })), Infinity, { onGrab, onTick })).toBe(true);
    expect(onTick).toHaveBeenCalled();

    tiles.clear();
    manager.dispose();
    mats.dispose();
  });

  it("batches coins in InstancedMesh, keeps resting stacks still, and peels stacked coins top-down on pull", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42);
    const stackFixture = {
      getTilePlan(_dir: DungeonDirector, nodeId: number) {
        if (nodeId !== director.startNodeId) return { nodeId, props: [] };
        return {
          nodeId,
          props: [
            { id: "stack_0", role: "coin" as const, localPos: [0, 0.002, -0.18] as const, localRot: [0, 0.2, 0] as const },
            { id: "stack_1", role: "coin" as const, localPos: [0.001, 0.008, -0.179] as const, localRot: [0, 1.1, 0] as const },
            { id: "stack_2", role: "coin" as const, localPos: [-0.001, 0.014, -0.181] as const, localRot: [0, 2.3, 0] as const },
            { id: "lean_0", role: "coin" as const, localPos: [0.025, 0.0061, -0.18] as const, localRot: [0.22, Math.PI / 2, 0] as const },
          ],
        };
      },
      planAnchorProps: () => [],
      clear: () => {},
    } as unknown as DungeonContentPlanner;

    const manager = new WorldPropManager(physics, mats, sound, undefined, stackFixture);
    manager.sync(director, director.startNodeId);
    const batch = manager.root.getObjectByName("instanced_gold_coins") as THREE.InstancedMesh;
    expect(batch).toBeInstanceOf(THREE.InstancedMesh);
    expect(batch.count).toBe(4);
    expect(manager.root.children.filter(c => c.name === "prop_gold_coin")).toHaveLength(0);

    const startCenter = gridToWorld(director.startTile, director.transform, 0);
    const headPos = startCenter.clone().add(new THREE.Vector3(0, 1.6, 0.25));
    const idleHand = makeHand({ pos: startCenter.clone().add(new THREE.Vector3(0, 0.7, 0.25)) });

    // Resting coins stay physically still (zero flat arcade spin).
    const beforeMat = new THREE.Matrix4();
    const afterMat = new THREE.Matrix4();
    batch.getMatrixAt(0, beforeMat);
    for (let i = 0; i < 15; i++) {
      manager.update(1 / 60, makeInput(headPos, idleHand), headPos, director, haptics, false);
    }
    batch.getMatrixAt(0, afterMat);
    expect(afterMat.elements).toEqual(beforeMat.elements);

    // Pull the stack: top coin (y = 0.014) peels off and collects first, then lower coins cascade.
    const pullPos = startCenter.clone().add(new THREE.Vector3(0, 0.45, 0.22));
    const pullDir = new THREE.Vector3(0, -0.45, -0.40).normalize();
    const pullHand = makeHand({ pos: pullPos, pullDir, gripDown: true, gripPressed: true });
    manager.update(1 / 60, makeInput(headPos, pullHand), headPos, director, haptics, false);
    // Advance just past the first coin's flight start: top coin (y=0.014) lifts before bottom coin (y=0.002).
    for (let i = 0; i < 4; i++) {
      manager.update(1 / 60, makeInput(headPos, { ...pullHand, gripPressed: false }), headPos, director, haptics, false);
    }
    const midPositions = manager.getCoinPositions();
    expect(midPositions[2]!.y).toBeGreaterThan(0.05); // top coin already airborne
    expect(midPositions[0]!.y).toBeCloseTo(0.002, 4); // bottom coin still waiting in stack cascade

    for (let i = 0; i < 45; i++) {
      manager.update(1 / 60, makeInput(headPos, { ...pullHand, gripPressed: false }), headPos, director, haptics, false);
    }
    expect(manager.getTotalCoins()).toBe(4);
    expect(batch.count).toBe(0);

    manager.dispose();
    mats.dispose();
  });

  it("never force-collects coins on a grip squeeze already committed to a sliding bolt or held urn", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42);
    const manager = new WorldPropManager(physics, mats, sound);
    const nodeId = director.startNodeId;
    manager.sync(director, nodeId);
    const parts: MechanismPart[] = [];
    const built = buildTileAssembly({
      cell: makeCell(director.startTile[0], director.startTile[1], nodeId, "corridor", { N: false, S: false, E: true, W: false }),
      virtualCoord: [0, 0], backboneIndex: 0, doorwayArches: [],
      forcedDecoration: makeDeco({ wallKits: { E: "sliding_bolt" } }),
      wallSpans: {},
      addMechanism: part => parts.push(part),
    }, 42, director.transform, mats);
    built.group.position.copy(gridToWorld(director.startTile, director.transform, 0));
    built.group.updateMatrixWorld(true);

    const bolt = parts.find(p => p.kind === "bolt")!;
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    const center = bolt.root.getWorldPosition(new THREE.Vector3());
    const shelfWorld = bolt.root.localToWorld(new THREE.Vector3(...bolt.shelf!));
    mats.setLanternFogPosition(center);
    const point = (t: number, z = 0.045) => bolt.root.localToWorld(new THREE.Vector3(0, t * 0.155, z));

    // 1. Grab the wooden bolt and lift it all the way up to unlock the 3 coins behind it.
    const slippedPos = point(1, 0.36);
    const aimIntoShelf = shelfWorld.clone().sub(slippedPos).normalize();
    physics.step(1 / 60);
    manager.update(0.05, makeInput(head, makeHand({ pos: point(0), aimDir: aimIntoShelf, gripDown: true, gripPressed: true })),
      center, director, haptics, false, nodeId, parts);
    for (let i = 1; i <= 12; i++) {
      physics.step(1 / 60);
      manager.update(0.05, makeInput(head, makeHand({ pos: point(i / 12), aimDir: aimIntoShelf, gripDown: true })),
        center, director, haptics, false, nodeId, parts);
    }
    expect(director.mechanismProgress.get(bolt.key)).toBe(1);
    expect(manager.getTotalCoins()).toBe(0);

    // 2. Pull hand back past mechanism hold range while STILL holding grip -> must NOT vacuum the unlocked coins!
    for (let i = 0; i < 30; i++) {
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, makeHand({ pos: slippedPos, aimDir: aimIntoShelf, gripDown: true })),
        center, director, haptics, false, nodeId, parts);
    }
    expect(manager.getTotalCoins()).toBe(0);

    // 3. Releasing grip and squeezing fresh empty-handed DOES collect the coins cleanly.
    physics.step(1 / 60);
    manager.update(1 / 60, makeInput(head, makeHand({ pos: slippedPos, aimDir: aimIntoShelf, gripDown: false, gripReleased: true })),
      center, director, haptics, false, nodeId, parts);
    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, makeHand({ pos: slippedPos, aimDir: aimIntoShelf, gripDown: true, gripPressed: i === 0 })),
        center, director, haptics, false, nodeId, parts);
    }
    expect(manager.getTotalCoins()).toBe(3);

    disposeOwnedGeometries(built.group);
    manager.dispose();
    mats.dispose();
  });

  it("supports unified dual-grip lifting and seamless hand-over on heavy stone and regular props", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, true);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);
    tiles.sync(director, id);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);

    const heavyObj = manager.root.children.find(o => o.name === "prop_heavy_stone")!;
    expect(heavyObj).toBeTruthy();
    const head = heavyObj.position.clone().add(new THREE.Vector3(0, 1.5, 0.35));
    mats.setLanternFogPosition(heavyObj.position);

    // 1. Heavy stone (7.4 kg > 49 N single-hand limit) cannot be remotely force-pulled into one hand.
    const farPos = heavyObj.position.clone().add(new THREE.Vector3(0, 0.6, 0.55));
    const farAim = heavyObj.position.clone().sub(farPos).normalize();
    manager.update(1 / 60, makeInput(head, makeHand({ pos: farPos, pullDir: farAim, gripDown: true, gripPressed: true })),
      heavyObj.position, director, haptics, false, id);
    expect(manager.getHeldPropId("right")).toBeNull();

    // 2. Grab opposite iron side handles with left then right -> enters dual-grip and lifts off floor.
    const restY = heavyObj.position.y;
    const q = heavyObj.quaternion.clone();
    const leftGrab = heavyObj.position.clone().add(new THREE.Vector3(-0.15, 0.084, 0).applyQuaternion(q));
    const rightGrab = heavyObj.position.clone().add(new THREE.Vector3(0.15, 0.084, 0).applyQuaternion(q));
    const qId = new THREE.Quaternion();
    const stepDual = (l: HandState, r: HandState) => {
      physics.step(1 / 60);
      manager.update(1 / 60, { ...makeInput(head, r), leftHand: l, leftHandPos: l.pos },
        heavyObj.position, director, haptics, false, id);
    };
    stepDual(
      makeHand({ pos: leftGrab, quat: qId, gripDown: true, gripPressed: true }),
      makeHand({ pos: rightGrab, quat: qId, gripDown: false })
    );
    expect(manager.getHeldPropId("left")).toBe("lab_heavy_stone");
    expect(manager.getHeldPropId("right")).toBeNull();

    stepDual(
      makeHand({ pos: leftGrab, quat: qId, gripDown: true }),
      makeHand({ pos: rightGrab, quat: qId, gripDown: true, gripPressed: true })
    );
    expect(manager.getHeldPropId("left")).toBe("lab_heavy_stone");
    expect(manager.getHeldPropId("right")).toBe("lab_heavy_stone");

    const liftedLeft = leftGrab.clone().add(new THREE.Vector3(0, 0.35, 0));
    const liftedRight = rightGrab.clone().add(new THREE.Vector3(0, 0.35, 0));
    for (let i = 0; i < 45; i++) {
      stepDual(
        makeHand({ pos: liftedLeft, quat: qId, gripDown: true }),
        makeHand({ pos: liftedRight, quat: qId, gripDown: true })
      );
    }
    expect(heavyObj.position.y).toBeGreaterThan(restY + 0.25);

    // 3. Releasing the left hand hands ownership smoothly to the right hand with zero drop!
    stepDual(
      makeHand({ pos: liftedLeft, quat: qId, gripDown: false, gripReleased: true }),
      makeHand({ pos: liftedRight, quat: qId, gripDown: true })
    );
    expect(manager.getHeldPropId("left")).toBeNull();
    expect(manager.getHeldPropId("right")).toBe("lab_heavy_stone");

    tiles.clear();
    manager.dispose();
    mats.dispose();
  });

  it("sloshes held potion liquid, shatters into glass shards + splash drops, and restores persistent tile splats on revisit", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, true);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);
    tiles.sync(director, id);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);

    // Spawn a fresh ruby-red potion vial (variant 1) directly on the start tile for slosh + smash testing.
    expect(manager.spawnLabItem("potion_vial", director, id)).toBe(true);
    const vialObj = [...manager.root.children].reverse().find(o => o.name === "prop_potion_vial")!;
    expect(vialObj).toBeTruthy();
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    mats.setLanternFogPosition(vialObj.position);

    // 1. Grab the potion vial and shake it laterally -> 2D spring slosh excites non-zero tilt.
    const gripPos = vialObj.position.clone().add(new THREE.Vector3(0, 0.072, 0));
    physics.step(1 / 60);
    manager.update(1 / 60, makeInput(head, makeHand({ pos: gripPos, gripDown: true, gripPressed: true })),
      vialObj.position, director, haptics, false, id);
    const heldId = manager.getHeldPropId("right")!;
    expect(heldId).toBe("lab_spawn_1");

    for (let i = 0; i < 16; i++) {
      const shakePos = gripPos.clone().add(new THREE.Vector3(Math.sin(i * 0.9) * 0.16, 0.45, 0));
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, makeHand({ pos: shakePos, gripDown: true })),
        shakePos, director, haptics, false, id);
    }
    const slosh = manager.getPotionSlosh(heldId)!;
    expect(Math.hypot(slosh[0], slosh[1])).toBeGreaterThan(0.05);

    // 2. Throw vial down onto the stone floor -> shatters into glass shards + cork + persistent liquid marks.
    const throwPos = gripPos.clone().add(new THREE.Vector3(0, 0.55, 0));
    physics.step(1 / 60);
    manager.update(1 / 60, makeInput(head, makeHand({
      pos: throwPos,
      aimDir: new THREE.Vector3(0, -1, 0),
      gripDown: true,
      triggerPressed: true,
    })), throwPos, director, haptics, false, id);

    for (let i = 0; i < 45; i++) {
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, makeHand({ pos: head })), head, director, haptics, false, id);
    }
    expect(sound.pops.length).toBeGreaterThanOrEqual(1);
    expect(manager.getActiveCounts().shards).toBeGreaterThanOrEqual(5);
    expect(manager.getActiveCounts().splats).toBeGreaterThanOrEqual(1);
    const marks = manager.root.getObjectByName("potion_liquid_marks") as THREE.Mesh;
    expect(marks.visible).toBe(true);

    // 3. Leaving and revisiting restores the saved marks.
    manager.clear(false);
    expect(manager.getActiveCounts().splats).toBe(0);
    expect(marks.visible).toBe(false);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);
    expect(manager.getActiveCounts().splats).toBeGreaterThanOrEqual(1);
    expect(marks.visible).toBe(true);

    tiles.clear();
    manager.dispose();
    mats.dispose();
  });

  it("splashes the wall a potion is thrown at, runs down it and keeps every mark with its tile", async () => {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) for (const speed of [3, 5, 8]) {
      const physics = await PhysicsWorld.create();
      const mats = new MaterialLibrary(undefined, 128);
      const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
      const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, true);
      const id = director.startNodeId;
      const tiles = new TileReconciler(physics, mats);
      const manager = new WorldPropManager(physics, mats, createMockSound(), tiles.root);
      tiles.sync(director, id);
      manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);
      const cell = director.getVisibleWorld(id).cells.find(c => c.virtualNodeId === id)!;
      if (!cell.walls[dx > 0 ? "E" : dx < 0 ? "W" : dz > 0 ? "S" : "N"]) continue;
      expect(manager.spawnLabItem("potion_vial", director, id)).toBe(true);
      const items = (manager as unknown as { items: { byId: Map<string, { propId: string; armTimer: number;
        body: { setTranslation(p: object, wake: boolean): void; setLinvel(v: object, wake: boolean): void } }> } }).items;
      const vial = [...items.byId.values()].reverse().find(i => i.propId === "potion_vial")!;
      const start = gridToWorld(director.startTile, director.transform, 1.2);
      vial.armTimer = 0;
      vial.body.setTranslation(start, true);
      vial.body.setLinvel({ x: dx * speed, y: 0.4, z: dz * speed }, true);
      const head = gridToWorld(director.startTile, director.transform, 1.6);
      for (let i = 0; i < 150; i++) {
        physics.step(1 / 60);
        manager.update(1 / 60, makeInput(head, makeHand({ pos: head })), head, director, haptics, false, id);
      }
      const saved = director.getNodeState(id).splats;
      expect(saved.length, `${dx},${dz} at ${speed} m/s`).toBeGreaterThan(8);
      // Total area by facing: the wall takes more than the floor, and both get some.
      let wall = 0, ground = 0;
      const [a, b, c] = [0, 1, 2].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const half = director.transform.tileSize / 2;
      for (const mark of saved) for (let i = 0; i < mark.position.length; i += 9) {
        a.fromArray(mark.position, i); b.fromArray(mark.position, i + 3); c.fromArray(mark.position, i + 6);
        expect(Math.max(Math.abs(a.x), Math.abs(a.z))).toBeLessThan(half + 0.12);
        const face = b.sub(a).cross(c.sub(a));
        const size = face.length() / 2;
        if (face.y > size) ground += size;
        else wall += size;
      }
      expect(wall, `${dx},${dz} at ${speed} m/s`).toBeGreaterThan(ground);
      expect(ground).toBeGreaterThan(0);
      const shown = manager.getActiveCounts().splats;
      manager.clear(false);
      expect(manager.getActiveCounts().splats).toBe(0);
      manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);
      expect(manager.getActiveCounts().splats).toBe(shown);
      tiles.clear();
      manager.dispose();
      mats.dispose();
    }
  }, 30000);

  it("grabs hanging chains after hovering open-handed and supports grabbing the lower J-hook directly", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const sound = createMockSound();
    const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, true);
    const id = director.startNodeId;
    const tiles = new TileReconciler(physics, mats);
    const manager = new WorldPropManager(physics, mats, sound);
    tiles.sync(director, id);
    manager.sync(director, id, n => tiles.getTileMountAnchors(n), undefined, tiles.alcoves);

    const saddle = [...manager.hooks()].find(h => h.name === "hook_saddle")!;
    expect(saddle).toBeTruthy();
    const head = gridToWorld(director.startTile, director.transform, 1.6);
    const hookPos = saddle.getWorldPosition(new THREE.Vector3());
    // Keep the lantern within fog range of the hook without parking its brush collider inside the hook.
    const lanternPos = hookPos.clone().add(new THREE.Vector3(-0.22, 0.1, 0));
    mats.setLanternFogPosition(lanternPos);

    // 1. Hover open-handed right next to the chain hook for several frames -> must NOT poison gripCommitted!
    for (let i = 0; i < 6; i++) {
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, makeHand({ pos: hookPos, gripDown: false })),
        lanternPos, director, haptics, false, id);
    }

    // 2. Squeeze grip directly on the J-hook saddle -> grabs cleanly and pulls the chain sideways!
    const liveHookPos = saddle.getWorldPosition(new THREE.Vector3());
    physics.step(1 / 60);
    manager.update(1 / 60, makeInput(head, makeHand({ pos: liveHookPos, gripDown: true, gripPressed: true })),
      lanternPos, director, haptics, false, id);
    expect(manager.busy("right")).toBe(true);

    const pulledPos = liveHookPos.clone().add(new THREE.Vector3(-0.18, 0.04, 0));
    for (let i = 0; i < 20; i++) {
      physics.step(1 / 60);
      manager.update(1 / 60, makeInput(head, makeHand({ pos: pulledPos, gripDown: true })),
        lanternPos, director, haptics, false, id);
    }
    const movedHook = saddle.getWorldPosition(new THREE.Vector3());
    expect(movedHook.x).toBeLessThan(liveHookPos.x - 0.08);

    // 3. Releasing drops the chain cleanly.
    physics.step(1 / 60);
    manager.update(1 / 60, makeInput(head, makeHand({ pos: pulledPos, gripDown: false, gripReleased: true })),
      lanternPos, director, haptics, false, id);
    expect(manager.busy("right")).toBe(false);

    tiles.clear();
    manager.dispose();
    mats.dispose();
  });
});
