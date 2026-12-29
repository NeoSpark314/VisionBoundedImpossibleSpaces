import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildSunkenCisternGeometries } from "../src/graphics/vista/sunkenCisternDiorama.js";
import {
  computePortalVisibility,
  selectVistaMotif,
  VistaSystem,
  type WorldVistaPortal,
} from "../src/graphics/vista/vistaSystem.js";

function makePortal(key: string, x: number, z: number, kind: WorldVistaPortal["kind"] = "window"): WorldVistaPortal {
  return {
    key,
    kind,
    worldPos: new THREE.Vector3(x, kind === "abyss" ? -0.35 : 1.3, z),
    worldQuat: new THREE.Quaternion(),
    tileCenterXZ: new THREE.Vector2(x, z),
    width: 0.34,
    height: 0.78,
    isOuterPerimeter: true,
    motifSeed: key.length * 37 + Math.round(x * 10),
  };
}

describe("Subterranean Vistas — Sunken Quarry Cistern & Stencil Portals", () => {
  it("builds bounded, non-empty, vertex-colored Sunken Cistern geometry within Quest 3 triangle budget", () => {
    const geos = buildSunkenCisternGeometries();
    expect(geos.triangleCount).toBeGreaterThan(2000);
    expect(geos.triangleCount).toBeLessThan(35000);

    for (const geo of [geos.masonry, geos.water, geos.embers]) {
      const pos = geo.getAttribute("position");
      const col = geo.getAttribute("color");
      expect(pos.count).toBeGreaterThan(0);
      expect(col.count).toBe(pos.count);
      for (let i = 0; i < Math.min(300, pos.count); i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
    }
    geos.dispose();
  });

  it("enforces pop-free V_box Chebyshev portal fade strictly before d_inf = 2 unmount", () => {
    const s = 0.5;
    const center = new THREE.Vector2(0, 0);
    // 100% visible inside own tile and close neighbor approach
    expect(computePortalVisibility(new THREE.Vector2(0, 0), center, s)).toBe(1);
    expect(computePortalVisibility(new THREE.Vector2(0.4, 0.2), center, s)).toBe(1);
    // Smooth mid-range fade between 0.85s and 1.38s
    const mid = computePortalVisibility(new THREE.Vector2(0.56, 0), center, s);
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(0.9);
    // Strictly 0.0 at 1.38s — well before d_inf=2 tile unmount at >= 1.47s
    expect(computePortalVisibility(new THREE.Vector2(s * 1.38, 0), center, s)).toBe(0);
    expect(computePortalVisibility(new THREE.Vector2(0, s * 1.47), center, s)).toBe(0);
  });

  it("selects deterministic architectural motifs across seeds", () => {
    const a = selectVistaMotif(42);
    const b = selectVistaMotif(42);
    expect(a).toEqual(b);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(selectVistaMotif(i * 19 + 7).motif);
    expect(seen.size).toBe(3);
  });

  it("manages stencil portal slots, culls distant portals, warms up cleanly, and toggles 360 open mode", () => {
    const vista = new VistaSystem();
    const warmupBatches = [...vista.warmup()];
    expect(warmupBatches.length).toBe(1);
    expect(warmupBatches[0]!.length).toBeGreaterThanOrEqual(6);

    const portals = [
      makePortal("near_a", 0, 0),
      makePortal("near_b", 0.5, 0, "abyss"),
      makePortal("far_c", 2.0, 0),
    ];
    vista.update(1 / 60, portals, new THREE.Vector2(0, 0), 0.5);
    expect(vista.activePortals).toBe(2);
    expect(vista.proximity).toBe(1);

    // Moving past 1.4s culls all portals cleanly (zero active draws)
    vista.update(1 / 60, portals, new THREE.Vector2(5, 5), 0.5);
    expect(vista.activePortals).toBe(0);
    expect(vista.proximity).toBe(0);

    // Open 360 mode activates slot 0 without stencil clipping
    vista.setOpenMode(true, new THREE.Vector3(0, 0, 0), 0.5, 0.85, -2);
    expect(vista.activePortals).toBe(1);
    expect(vista.proximity).toBeCloseTo(0.85, 4);

    vista.setOpenMode(false);
    expect(vista.activePortals).toBe(0);
    vista.dispose();
  });
});
