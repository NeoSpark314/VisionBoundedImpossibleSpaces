import { describe, expect, it } from "vitest";
import { SpaceSession, type FloorPlanGraph, type PlacedRoom } from "../src/index.js";

it("analyzes a play area once, however many dungeons use it", () => {
  const playArea = { width: 5, height: 5, blocked: [] };
  const build = (mask: typeof playArea, seed: number) => {
    const session = new SpaceSession({ playArea: mask, seed });
    session.startCorridor();
    session.requestPassThroughRoom();
    session.advanceFrontier(30);
    return session;
  };
  const first = build(playArea, 1), second = build(playArea, 2);
  expect(second.capabilities).toBe(first.capabilities);
  expect(second.getNodes()).toEqual(build({ ...playArea }, 2).getNodes());
  expect(second.getNodes()).not.toEqual(first.getNodes());
});

describe("fixed floor plan", () => {
  const mask = { width: 4, height: 4, blocked: [] };
  const plan: FloorPlanGraph = {
    ...mask,
    pos: [[0,0],[1,0],[2,0],[3,0],[3,1],[2,1],[0,1]],
    edges: [[0,1],[1,2],[2,3],[3,4],[4,5],[5,2],[0,6]],
  };
  const room: PlacedRoom = {
    id: 0, origin: [2,0], width: 2, height: 2, role: "final",
    nodeIds: [2,3,4,5], doorNodeIds: [2],
  };
  const route = [6,0,1,2,5];
  it("uses explicit visit order and retains the complete chamber", () => {
    const session = new SpaceSession({playArea:mask});
    session.loadFixedLayout(plan,route,[room]);
    expect(session.getTimeline()).toEqual(route);
    expect(session.getNeighbors(2)).toEqual([1,3,5]);
    expect(session.getPhysicalSnapshot(2).activeRoomIds).toEqual([0]);
    expect(session.getNodes()[5]?.kind).toBe("room");
  });
  it("rejects malformed takes before replacing the current graph", () => {
    const s = SpaceSession.fromFixedWalk(mask, [[0,0],[1,0]]);
    expect(() => s.loadFixedLayout(plan,[0,2],[room])).toThrow();
    expect(() => s.loadFixedLayout(plan,route,[{...room,doorNodeIds:[3]}])).toThrow();
    expect(() => s.loadFixedLayout({...plan,edges:[[0,99]]},[0],[])).toThrow();
    expect(() => s.loadFixedLayout({...plan,edges:plan.edges.slice(0,-1)},[0],[])).toThrow();
    expect(s.getTimeline()).toEqual([0,1]);
  });
});
