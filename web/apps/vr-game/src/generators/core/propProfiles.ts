import * as THREE from "three";
import type { RgbColor } from "./geometryBatcher.js";

type Ring = readonly [radius: number, height: number, tint: RgbColor | number];

/** Turn a profile in millimetres. Each ring carries a linear RGB tint or an AO scalar.
 * The result stays in millimetres until the caller places it in the prop. */
export function turn(rows: readonly Ring[], sides: number, faceted = false): THREE.BufferGeometry {
  const geo = new THREE.LatheGeometry(rows.map(([r, y]) => new THREE.Vector2(r, y)), sides);
  const position = geo.getAttribute("position");
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const [, , tint] = rows[i % rows.length]!;
    if (typeof tint === "number") colors.push(tint, tint, tint);
    else colors.push(...tint);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  if (!faceted) return geo;
  const flat = geo.toNonIndexed();
  geo.dispose();
  flat.computeVertexNormals();
  return flat;
}
