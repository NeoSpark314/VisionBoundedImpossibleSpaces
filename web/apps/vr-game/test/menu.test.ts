import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { playAreaCapabilityNotice, renderLobbyMenu } from "../src/ui/lobbyMenu.js";
import { MultiTapTrigger } from "../src/ui/theme.js";
import type { PanelRenderContent, SpatialPanel } from "../src/ui/spatialPanel.js";
import { buildMenuFrame } from "../src/generators/props/hero/menuFrame.js";

it("keeps the tile counts, precise metric dimensions and adjustment actions together", () => {
  let menu!: PanelRenderContent;
  const panel = { setSize: vi.fn(), setContent: (c: PanelRenderContent) => { menu = c; } };
  const callbacks = {
    onEnterAdjustMode: vi.fn(), onSaveAndDoneAdjust: vi.fn(), onAdjustTileSize: vi.fn(),
    onAdjustCeilingHeight: vi.fn(), onAdjustGridSize: vi.fn(), onRotateQuarterTurn: vi.fn(),
    onAutoFit: vi.fn(), onVersionStampTripleTap: vi.fn(),
  };
  const show = (mode: "ready" | "adjust") => renderLobbyMenu(panel as unknown as SpatialPanel,
    new MultiTapTrigger(), { width: 3, height: 10, tileSize: 0.55, ceilingHeight: 3 },
    "dungeon", mode, true, false, callbacks, "");
  show("ready");
  expect(menu.title).toBe("3 × 10 tiles");
  expect(menu.versionStamp).toMatch(/^v\d+\.\d+\.\d+/);
  for (let i = 0; i < 3; i++) menu.onVersionStampTap?.();
  expect(callbacks.onVersionStampTripleTap).toHaveBeenCalledOnce();
  show("adjust");
  expect(menu.title).toBe("1.65 × 5.5 m  ·  3.00 m");
  expect(menu.buttons.filter(b => b.caption === "value").map(b => b.label)).toEqual(["3", "10", "55 cm", "3.00 m"]);
  expect(menu.buttons.filter(b => b.disabled).map(b => b.id)).toEqual(["grid_w_minus", "grid_d_plus", "ceiling_plus"]);
  for (const b of menu.buttons) {
    if (!b.disabled) b.onClick?.();
    expect(b.y + b.h).toBeLessThan(0.92);
  }
  expect(callbacks.onAdjustGridSize.mock.calls).toEqual([[1, 0], [0, -1]]);
  expect(callbacks.onAdjustTileSize.mock.calls).toEqual([[-0.05], [0.05]]);
  expect(callbacks.onAdjustCeilingHeight.mock.calls).toEqual([[-0.05]]);
  expect(callbacks.onSaveAndDoneAdjust).toHaveBeenCalledOnce();
});

it("offers the other view only where there is one", () => {
  let menu!: PanelRenderContent;
  const panel = { setSize: vi.fn(), setContent: (c: PanelRenderContent) => { menu = c; } }, onSwitchView = vi.fn(), nothing = () => {};
  const show = (view: { passthrough?: boolean; onSwitchView?: () => void }, mode: "ready" | "adjust" = "ready") => {
    renderLobbyMenu(panel as unknown as SpatialPanel, new MultiTapTrigger(), { width: 5, height: 5, tileSize: 0.55, ceilingHeight: 3 },
      "dungeon", mode, true, false, { ...view, onEnterAdjustMode: nothing, onSaveAndDoneAdjust: nothing, onAdjustTileSize: nothing,
        onAdjustGridSize: nothing, onRotateQuarterTurn: nothing, onAutoFit: nothing, onVersionStampTripleTap: nothing }, "");
    return menu.buttons.find(b => b.id === "switch_view");
  };
  expect(show({ passthrough: true })).toBeUndefined();
  expect(show({ passthrough: true, onSwitchView }, "adjust")).toBeUndefined();
  expect(show({ passthrough: false, onSwitchView })!.label).toBe("Switch to mixed reality");
  const button = show({ passthrough: true, onSwitchView })!;
  expect(button.label).toContain("VR");
  expect(button.quiet).toBe(true);
  button.onClick!();
  expect(onSwitchView).toHaveBeenCalledOnce();
});

it("batches each frame once and keeps its backing behind the UI plane", () => {
  for (const slate of [false, true]) {
    const frame = buildMenuFrame(0.54, 0.66, slate, new THREE.MeshBasicMaterial());
    expect(frame.children).toHaveLength(1);
    const bounds = new THREE.Box3().setFromObject(frame);
    expect(bounds.max.x).toBeCloseTo(0.27 + (slate ? 0.006 : 0.022), 3);
    const ray = new THREE.Raycaster(new THREE.Vector3(0,0,1), new THREE.Vector3(0,0,-1));
    expect(ray.intersectObject(frame)[0]!.point.z).toBeLessThan(0);
  }
});

it("shows concise capability warnings below full-dungeon play area thresholds and clears them at 4x5+", () => {
  expect(
    playAreaCapabilityNotice({ dominantSccSize: 0, boundedWindingSccSize: null, supportedRoomSizes: [] }, "dungeon")
  ).toContain("Increase the play area");
  expect(
    playAreaCapabilityNotice({ dominantSccSize: 8, boundedWindingSccSize: null, supportedRoomSizes: [] }, "dungeon")
  ).toContain("corridors only");
  expect(
    playAreaCapabilityNotice(
      { dominantSccSize: 36, boundedWindingSccSize: null, supportedRoomSizes: [{ width: 2, height: 2 }] },
      "dungeon"
    )
  ).toContain("4×5+");
  expect(
    playAreaCapabilityNotice(
      { dominantSccSize: 108, boundedWindingSccSize: 108, supportedRoomSizes: [{ width: 2, height: 2 }] },
      "dungeon"
    )
  ).toBe("");
  // Fixed Lab/Test Course fixtures stay clean of dungeon-size notices
  expect(
    playAreaCapabilityNotice({ dominantSccSize: 36, boundedWindingSccSize: null, supportedRoomSizes: [] }, "course")
  ).toBe("");
});
