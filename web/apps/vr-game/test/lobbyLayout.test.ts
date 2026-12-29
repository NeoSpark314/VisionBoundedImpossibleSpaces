import { expect, it } from "vitest";
import { Vector3 } from "three";
import { viewerMenu } from "../src/scenes/lobbyLayout.js";

it("keeps the plaque level at a comfortable height when looking up or down", () => {
  const head = new Vector3(1,1.7,-2);
  const {menu, target} = viewerMenu(head, new Vector3(0,1,0));
  expect(menu.y).toBeCloseTo(1.58);
  expect(menu.distanceTo(target)).toBeCloseTo(1.05);
  expect(menu.z).toBeCloseTo(-3.05);
  expect(head.y).toBe(1.7);
  expect(viewerMenu(new Vector3(), new Vector3(1,0,0)).menu.y).toBe(1.18);
});
