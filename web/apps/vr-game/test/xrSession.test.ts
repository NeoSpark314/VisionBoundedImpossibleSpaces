import { afterEach, expect, it, vi } from "vitest";
import { WebXrAnchorService } from "../src/input/xrAnchorProvider.js";

afterEach(() => vi.unstubAllGlobals());

function session() {
  const remove = vi.fn();
  const xr = {
    restorePersistentAnchor: async () => ({ anchorSpace: {}, delete: remove }),
    deletePersistentAnchor: vi.fn(async () => {}),
  };
  return { xr: xr as unknown as XRSession, remove, forget: xr.deletePersistentAnchor };
}

it("releases a restored anchor that arrives after a session switch", async () => {
  const anchors = new WebXrAnchorService();
  const first = session(), next = session();
  anchors.attachSession(first.xr);
  const stale = anchors.restorePersistentAnchor("old");
  anchors.attachSession(next.xr);
  expect(await stale).toBe(false);
  expect(first.remove).toHaveBeenCalledOnce();
  expect(anchors.hasActiveAnchor()).toBe(false);
  expect(await anchors.restorePersistentAnchor("current")).toBe(true);
  anchors.detachSession();
  expect(next.remove).toHaveBeenCalledOnce();
});

it("cancels a pending save and discards a late handle without clearing the new anchor", async () => {
  vi.stubGlobal("XRRigidTransform", class {});
  const anchors = new WebXrAnchorService();
  const first = session(), next = session();
  anchors.attachSession(first.xr);
  let finish!: (uuid: string) => void;
  const handle = new Promise<string>(resolve => { finish = resolve; });
  const request = vi.fn(() => handle);
  const remove = vi.fn();
  const frame = {
    createAnchor: async () => ({ anchorSpace: {}, requestPersistentHandle: request, delete: remove }),
  } as unknown as XRFrame;
  const save = anchors.createPersistentAnchor({ x: 1, z: 2, yaw: 0 });
  anchors.tickFrame(frame, {} as XRReferenceSpace);
  await Promise.resolve();
  expect(request).toHaveBeenCalledOnce();
  anchors.attachSession(next.xr);
  expect(await save).toBeNull();
  expect(await anchors.restorePersistentAnchor("current")).toBe(true);
  finish("orphan");
  await vi.waitFor(() => expect(remove).toHaveBeenCalledOnce());
  expect(first.forget).toHaveBeenCalledWith("orphan");
  expect(next.forget).not.toHaveBeenCalled();
  expect(next.remove).not.toHaveBeenCalled();
  expect(anchors.hasActiveAnchor()).toBe(true);
});
