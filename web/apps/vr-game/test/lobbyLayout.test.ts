import { ExpeditionTotals } from "../src/core/expeditionTotals.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { PlaySpaceManager } from "../src/core/playSpaceStorage.js";
import { DEFAULT_CEILING_HEIGHT, type FrameInput } from "../src/core/types.js";
import { resolveTileCeilingHeight } from "../src/graphics/tileBuilder.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { PlaySpaceHandles } from "../src/scenes/playSpaceHandles.js";
import { LobbyScene } from "../src/scenes/lobbyScene.js";
import { ElevatorRig } from "../src/scenes/elevatorRig.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { vi } from "vitest";
import { expect, it } from "vitest";
import { Box3, Raycaster, Vector3 } from "three";
import { lobbyLayout, viewerMenu } from "../src/scenes/lobbyLayout.js";

it("keeps the plaque level at a comfortable height when looking up or down", () => {
  const head = new Vector3(1,1.7,-2);
  const {menu, target} = viewerMenu(head, new Vector3(0,1,0));
  expect(menu.y).toBeCloseTo(1.58);
  expect(menu.distanceTo(target)).toBeCloseTo(1.05);
  expect(menu.z).toBeCloseTo(-3.05);
  expect(head.y).toBe(1.7);
  expect(viewerMenu(new Vector3(), new Vector3(1,0,0)).menu.y).toBe(1.18);
});

it.each([.5,.75,1])("keeps both piers off the deck at %s m", size => {
  const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!,size),42);
  const {deck, brake, tablet} = lobbyLayout(dir);
  for (const pier of [brake,tablet])
    expect(Math.abs(pier.z-deck.local.z)).toBeGreaterThan(deck.span/2+.19);
  expect(Math.abs(tablet.x-brake.x)).toBeGreaterThan(.42);
});

it("persists lifetime counters independently and tolerates blocked storage", () => {
  let saved = "";
  vi.stubGlobal("localStorage", {getItem:()=>saved, setItem:(_:string,s:string)=>{ saved=s; }});
  try {
    const totals = new ExpeditionTotals();
    totals.add("gold");
    totals.add("gold");
    totals.add("gems");
    totals.add("dungeons");
    expect(new ExpeditionTotals()).toMatchObject({gold:2,gems:1,dungeons:1});
    vi.stubGlobal("localStorage", undefined);
    const offline = new ExpeditionTotals();
    offline.add("gold");
    expect(offline.gold).toBe(1);
  } finally { vi.unstubAllGlobals(); }
});

it("persists ceilingHeight smoothly, never exceeds the ceiling cap in rooms, and tracks overhead hand touches", async () => {
  expect(DEFAULT_CEILING_HEIGHT).toBe(2.2);
  for (const cap of [1.95, 2.05, 2.2, 2.5, 2.9]) {
    expect(resolveTileCeilingHeight(cap, "room")).toBeLessThanOrEqual(cap);
    expect(resolveTileCeilingHeight(cap, "corridor")).toBeLessThanOrEqual(cap);
  }

  // Persistence in PlaySpaceManager
  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  } as unknown as Storage;
  const mgrA = new PlaySpaceManager(undefined, store);
  expect(mgrA.getState().ceilingHeight).toBe(2.2);
  mgrA.setCeilingHeight(2.07);
  await mgrA.persistCurrent();
  const mgrB = new PlaySpaceManager(undefined, store);
  const fit = await mgrB.initializeFromBoundary(null);
  expect(fit.ceilingHeight).toBe(2.07);
  const dir = new DungeonDirector(fit, 42);
  expect(dir.transform.ceilingHeight).toBe(2.07);

  // Smooth continuous overhead hand touch (no 5 cm snapping) + safe head clamp
  const handles = new PlaySpaceHandles();
  const previews: number[] = [];
  const commits: number[] = [];
  handles.setCallbacks({
    onPosePreview: () => {},
    onPoseCommit: () => {},
    onCeilingPreview: (h) => previews.push(h),
    onCeilingCommit: (h) => commits.push(h),
  });
  handles.syncLayout(5, 5, 0.5, 0, 0, 0, 2.2);
  handles.setVisible(true);

  const frame = (handY: number, gripDown: boolean): FrameInput => ({
    headPos: new Vector3(0, 1.72, 0),
    lanternTargetPos: new Vector3(0, 1.1, 0),
    leftHandPos: null,
    rightHandPos: new Vector3(0.1, handY, 0.1),
    rightHand: {
      pos: new Vector3(0.1, handY, 0.1),
      quat: null,
      aimDir: null,
      linearVel: new Vector3(),
      gripDown,
      gripPressed: false,
      gripReleased: false,
      triggerDown: false,
      triggerPressed: false,
      triggerReleased: false,
    },
    uiRaycaster: new Raycaster(new Vector3(0, 1.72, 0), new Vector3(0, 0, -1)),
    uiTriggerDown: false,
    uiTriggerPressed: false,
    uiTriggerReleased: false,
    stickX: 0,
    stickY: 0,
  });

  // 1. Pinch/grip overhead at 2.03 m -> smoothly lowers ceiling to 2.03 m (exact 1 cm fit, no 5 cm snap!)
  handles.updateOverheadTouch(frame(2.03, true));
  expect(previews.at(-1)).toBe(2.03);
  // Release grip -> commits cleanly at 2.03 m
  handles.updateOverheadTouch(frame(2.03, false));
  expect(commits.at(-1)).toBe(2.03);

  // 2. Open-hand upward push (no grip needed!) to 2.37 m -> lifts smoothly to 2.37 m
  handles.updateOverheadTouch(frame(2.37, false));
  expect(previews.at(-1)).toBe(2.37);
  // Lowering open hand back down commits at 2.37 m without dragging ceiling down
  handles.updateOverheadTouch(frame(1.2, false));
  expect(commits.at(-1)).toBe(2.37);
});

it("shows the raised stone lift curb in ready lobby mode and carries it up with the shaft on descent", () => {
  const grad = { addColorStop: () => {} };
  const ctx2d = new Proxy(
    {
      createLinearGradient: () => grad,
      createRadialGradient: () => grad,
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
      measureText: () => ({ width: 40 }),
    } as Record<string, unknown>,
    { get: (target, prop) => (prop in target ? target[prop as string] : () => {}) }
  );
  vi.stubGlobal("document", {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }),
  });
  vi.stubGlobal(
    "Path2D",
    function () {
      return new Proxy({}, { get: () => () => {} });
    }
  );
  const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42);
  const mats = new MaterialLibrary(undefined, 128);
  const lobby = new LobbyScene();
  const rig = new ElevatorRig();
  const noopCb = {
    onEnterAdjustMode: () => {},
    onSaveAndDoneAdjust: () => {},
    onAdjustTileSize: () => {},
    onAdjustGridSize: () => {},
    onRotateQuarterTurn: () => {},
    onAutoFit: () => {},
    onVersionStampTripleTap: () => {},
  };
  try {
    lobby.rebuild(dir, mats, rig, false, "ready", false, noopCb);
    const curb = lobby.piers.getObjectByName("lift_stone_curb");
    expect(curb).toBeDefined();
    expect(lobby.piers.visible).toBe(true);

    // Curb is already raised above floor (y = 0 .. 0.052 m) in the lobby before pulling the lever
    lobby.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(curb!);
    expect(box.min.y).toBeCloseTo(0, 4);
    expect(box.max.y).toBeGreaterThan(0.045);

    // Adjust mode hides the curb cleanly
    lobby.rebuild(dir, mats, rig, false, "adjust", false, noopCb);
    expect(lobby.piers.visible).toBe(false);
    expect(lobby.piers.getObjectByName("lift_stone_curb")).toBeUndefined();

    // Ready mode -> starting descent attaches lobby.piers (incl. curb) to shaftGroup seamlessly
    lobby.rebuild(dir, mats, rig, false, "ready", true, noopCb);
    const readyCurb = lobby.piers.getObjectByName("lift_stone_curb")!;
    expect(readyCurb).toBeDefined();
    const layout = lobbyLayout(dir);
    lobby.root.updateMatrixWorld(true);
    const beforePos = readyCurb.getWorldPosition(new Vector3());
    rig.start(layout.deck.center, dir.transform.rotationYaw ?? 0, lobby.piers);
    rig.root.updateMatrixWorld(true);
    const startPos = readyCurb.getWorldPosition(new Vector3());
    expect(startPos.distanceTo(beforePos)).toBeLessThan(1e-4);

    // Mid-descent, the stone curb rises smoothly upward with the masonry shaft
    rig.update(2.2, true);
    rig.root.updateMatrixWorld(true);
    const risingPos = readyCurb.getWorldPosition(new Vector3());
    expect(risingPos.y).toBeGreaterThan(0.2);
  } finally {
    rig.stop();
    mats.dispose();
    vi.unstubAllGlobals();
  }
});
