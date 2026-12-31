import * as THREE from "three";
import { afterAll, describe, expect, it } from "vitest";
import { createSpaceSession, makeRectMask } from "@vision-spaces/engine";
import { CORNICE_HEIGHT, PLINTH_HEIGHT, type Cardinal } from "../src/generators/core/types.js";
import { FACE_AROUND_CORNER, FACE_RIGHT, FACE_STEP } from "../src/generators/core/wallCorners.js";
import { disposeOwnedGeometries } from "../src/generators/core/uvTools.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { computeTileCorners } from "../src/graphics/wallSpanPlanner.js";
import { makeDeco } from "../src/preview/fixtures.js";
import { findCoplanarOverlaps } from "./coplanarCheck.js";

const FACES: readonly Cardinal[] = ["N", "E", "S", "W"];

describe("Outside wall corners", () => {
  const mats = new MaterialLibrary(undefined, 128);
  afterAll(() => mats.dispose());
  const stoneLayer = mats.stoneLayers.indexOf(mats.stoneBlock);

  const mask = makeRectMask(5, 5);
  const session = createSpaceSession({ playArea: mask, maxWinding: 4, straightness: 0.35, revisitAvoidance: 12, seed: 19 });
  session.startInRoom({ width: 2, height: 2 }, true);
  session.advanceFrontier(24);
  session.requestPassThroughRoom({ width: 2, height: 2 });
  session.advanceFrontier(18);
  session.attachDeadEndSpurs(4, 4, 2);
  const nodes = session.getNodes();
  const step = (id: number, [dx, dy]: readonly [number, number], sign = 1) => session.getNeighbors(id).find(n =>
    nodes[n]!.tile[0] === nodes[id]!.tile[0] + sign * dx && nodes[n]!.tile[1] === nodes[id]!.tile[1] + sign * dy);

  /** Tile meshes in virtual coordinates, so neighbors line up whatever their physical cell. */
  function build(id: number, tileSize: number, kit = "irregular_stones") {
    const node = nodes[id]!;
    const cell = session.getVisibleWorld(id).cells.find(c => c.virtualNodeId === id)!;
    const built = buildTileAssembly({
      cell, virtualCoord: node.virtualCoord, backboneIndex: node.backboneIndex, doorwayArches: [],
      corners: computeTileCorners(session, id),
      forcedDecoration: makeDeco({ wallKits: { N: kit, E: kit, S: kit, W: kit } }),
    }, 42, { width: 5, height: 5, tileSize, ceilingHeight: 2.1 }, mats);
    built.group.position.set(node.virtualCoord[0] * tileSize, 0, -node.virtualCoord[1] * tileSize);
    built.group.updateMatrixWorld(true);
    return built.group;
  }

  /** Every wall-stone vertex on the shared plane of two tiles, within `reach` of the wall end. */
  function seam(group: THREE.Group, at: THREE.Vector3, normal: THREE.Vector3, reach: number) {
    const out = new Map<string, number[]>();
    const p = new THREE.Vector3();
    group.traverse(o => {
      if (!(o instanceof THREE.Mesh) || !o.geometry.getAttribute("stoneLayer")) return;
      const { position, normal: n, uv, color, stoneLayer: layer } = o.geometry.attributes;
      for (let i = 0; i < position!.count; i++) {
        if (layer!.getX(i) !== stoneLayer) continue;
        p.fromBufferAttribute(position as THREE.BufferAttribute, i).applyMatrix4(o.matrixWorld).sub(at);
        if (p.y < PLINTH_HEIGHT + 0.001 || p.y > 2.1 - 0.05 - CORNICE_HEIGHT || Math.abs(p.dot(normal)) > 1e-5) continue;
        if (Math.hypot(p.x, p.z) > reach) continue;
        const v = [p.x, p.y, p.z, n!.getX(i), n!.getY(i), n!.getZ(i), uv!.getX(i), uv!.getY(i),
          color!.getX(i), color!.getY(i), color!.getZ(i), layer!.getY(i) / 255, layer!.getZ(i) / 255];
        out.set(v.map(n => Math.round(n * 1e4) || 0).join(","), v);
      }
    });
    return [...out.values()];
  }

  /** Vertices of `a` without a counterpart in `b`. */
  const unmatched = (a: number[][], b: number[][]) =>
    a.filter(v => !b.some(w => w.every((n, i) => Math.abs(n - v[i]!) < (i < 11 ? 3e-4 : 0.006))));

  const world = ([x, y]: readonly [number, number]) => new THREE.Vector3(x, 0, -y);

  it("finds the same corners from all three tiles that meet there", () => {
    const found = new Set<Cardinal>();
    for (const { id } of nodes) {
      for (const face of computeTileCorners(session, id).turns) {
        const before = step(id, FACE_RIGHT[face], -1)!, after = step(id, FACE_STEP[face])!;
        expect(computeTileCorners(session, before).lineEnds[face]?.[1]).toBe(0);
        expect(computeTileCorners(session, after).lineEnds[FACE_AROUND_CORNER[face]]?.[0]).toBe(0);
        found.add(face);
      }
    }
    expect([...found].sort()).toEqual([...FACES].sort());
  });

  it.each([0.5, 0.8])("wraps closed stones around every turn at %s m", tileSize => {
    let turns = 0;
    for (const { id } of nodes) {
      for (const face of computeTileCorners(session, id).turns) {
        turns++;
        const right = world(FACE_RIGHT[face]), out = world(FACE_STEP[face]);
        const corner = world(nodes[id]!.virtualCoord).add(out.clone().sub(right).multiplyScalar(0.5)).multiplyScalar(tileSize);
        const turn = build(id, tileSize);
        const before = build(step(id, FACE_RIGHT[face], -1)!, tileSize);
        const after = build(step(id, FACE_STEP[face])!, tileSize);
        // Sample only the wall end itself. Other walls of these tiles are a whole tile away.
        const a = seam(before, corner, right, 0.03), b = seam(after, corner, out, 0.03);
        expect(a.length).toBeGreaterThan(20);
        expect(b.length).toBeGreaterThan(20);
        // Both walls hand over identical vertices, so the edge has no crack, step or shading seam.
        // At the mortar root the edge shrinks to a point, where only the position has to agree.
        const exposed = (edge: number[][]) => edge.filter(v => Math.hypot(v[0]!, v[2]!) > 1e-4);
        for (const [wall, normal] of [[a, right], [b, out]] as const) {
          const edge = exposed(seam(turn, corner, normal, 0.03));
          expect(unmatched(edge, exposed(wall))).toEqual([]);
          expect(unmatched(exposed(wall), edge)).toEqual([]);
        }
        const all = new THREE.Group().add(turn, before, after);
        // Ceiling beam tops are out of sight, and so are cornice joints beside the ceiling slabs.
        const overlaps = findCoplanarOverlaps(all, { ignoreTri: t => t.cy > (t.ny > 0.9 ? 1.9 : 2.074) });
        expect(overlaps.hitCount, JSON.stringify(overlaps.worst)).toBe(0);
        disposeOwnedGeometries(all);
      }
    }
    expect(turns).toBeGreaterThan(8);
  });

  it("matches straight seams near corners", () => {
    let near = 0;
    for (const { id } of nodes) {
      for (const face of FACES) {
        const next = step(id, FACE_RIGHT[face]);
        if (next === undefined || step(id, FACE_STEP[face]) !== undefined || step(next, FACE_STEP[face]) !== undefined) continue;
        if (computeTileCorners(session, next).lineEnds[face]?.[1] === 0) near++;
        const right = world(FACE_RIGHT[face]), out = world(FACE_STEP[face]);
        const at = world(nodes[id]!.virtualCoord).add(out.add(right).multiplyScalar(0.5)).multiplyScalar(0.5);
        const l = build(id, 0.5), r = build(next, 0.5);
        const a = seam(l, at, right, 0.06);
        expect(a.length).toBeGreaterThan(8);
        const b = seam(r, at, right, 0.06);
        expect(unmatched(a, b)).toEqual([]);
        expect(unmatched(b, a)).toEqual([]);
        disposeOwnedGeometries(l);
        disposeOwnedGeometries(r);
      }
    }
    expect(near).toBeGreaterThan(3);
  });
});
