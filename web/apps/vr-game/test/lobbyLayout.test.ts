import { ExpeditionTotals } from "../src/core/expeditionTotals.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { vi } from "vitest";
import { expect, it } from "vitest";
import { Vector3 } from "three";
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
