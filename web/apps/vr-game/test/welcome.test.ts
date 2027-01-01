import { afterEach, expect, it, vi } from "vitest";
import { desktopShortcut, detectMode, presentEntry } from "../src/ui/bootOverlay.js";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("prefers passthrough and keeps VR available when AR probing fails", async () => {
  expect(await detectMode({ isSessionSupported: async () => true })).toBe("immersive-ar");
  expect(await detectMode({ isSessionSupported: async mode => {
    if (mode === "immersive-ar") throw new Error("unsupported");
    return true;
  } })).toBe("immersive-vr");
  expect(await detectMode({ isSessionSupported: async () => true }, "immersive-vr")).toBe("immersive-vr");
  expect(await detectMode({ isSessionSupported: async mode => mode === "immersive-ar" }, "immersive-vr")).toBe("immersive-ar");
  expect(await detectMode()).toBe("desktop");
  expect(await detectMode({ isSessionSupported: async () => false })).toBe("desktop");
});

it("bounds the wait for stalled XR probes", async () => {
  vi.useFakeTimers();
  const mode = detectMode({ isSessionSupported: () => new Promise<boolean>(() => {}) });
  await vi.runAllTimersAsync();
  expect(await mode).toBe("desktop");
});

it("keeps debug links usable on a headset unless desktop is explicit", async () => {
  for (const search of ["?debug=1", "?mode=lab", "?course=1&skip=1"]) {
    const params = new URLSearchParams(search);
    expect(await desktopShortcut(params, Promise.resolve("desktop"))).toBe(true);
    expect(await desktopShortcut(params, Promise.resolve("immersive-ar"))).toBe(false);
  }
  expect(await desktopShortcut(new URLSearchParams("desktop=1"), Promise.resolve("immersive-vr"))).toBe(true);
  expect(await desktopShortcut(new URLSearchParams("debug=0"), Promise.resolve("desktop"))).toBe(false);
});

it("requests entry synchronously, blocks duplicate clicks and retries after denial", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("navigator", {});
  const button = { disabled: false, onclick: async () => {} };
  const error = { hidden: true, textContent: "" };
  const fallback = { hidden: true };
  const elements: Record<string, object> = {
    "#vr-fallback": fallback, "#btn-enter-vr": button, "#desktop-option": { querySelector: () => ({}) },
    "#entry-info": {}, "#entry-error": error,
  };
  const root = { querySelector: (id: string) => elements[id], classList: { add: vi.fn() } };
  const enter = vi.fn().mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"));
  presentEntry(root as unknown as HTMLElement, "immersive-ar", enter);
  const attempt = button.onclick();
  expect(enter).toHaveBeenCalledWith("immersive-ar");
  await button.onclick();
  await attempt;
  expect(enter).toHaveBeenCalledOnce();
  expect(error.hidden).toBe(false);
  expect(fallback.hidden).toBe(true);
  expect(button.disabled).toBe(false);
  await button.onclick();
  expect(enter).toHaveBeenCalledTimes(2);
  expect(error.hidden).toBe(true);
});
