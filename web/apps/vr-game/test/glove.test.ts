import { expect, it } from "vitest";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { Glove } from "../src/hands/glove.js";
import { findCoplanarOverlaps } from "./coplanarCheck.js";

it.each(["left", "right"] as const)("keeps the %s glove cuff free of coplanar faces", side => {
  const mats = new MaterialLibrary(undefined, 128);
  const glove = new Glove(side, mats);
  try {
    glove.mesh.visible = true;
    // The cuff is rigid in the bind pose, behind the palm (+Z).
    const overlaps = findCoplanarOverlaps(glove.mesh, {
      ignoreTri: tri => tri.cz < .035,
      minArea: 1e-6,
    });
    expect(overlaps.worst).toBeNull();
  } finally {
    glove.dispose();
    mats.dispose();
  }
});
