import * as THREE from "three";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";

export const PIER_HALF = .19;

/** Four weathered stone faces share a solid core. Both piers stay on the upper floor. */
export function pierCourse(batch: GeometryBatcher, mats: MaterialLibrary, y: number, top: number, index: number) {
  const size = PIER_HALF - .026 - (index%3)*.005;
  batch.withTransform([.035,-.028,.015,0][index%4]!,0,0,0, () => {
    batch.addBox(mats.stoneBlock,{cx:0,cy:(y+top)/2,cz:0,sx:2*size,sy:top-y,sz:2*size,
      uvPhaseX:index*.39,tone:[.68,.64,.59]});
    for (let side=0; side<4; side++) {
      batch.withTransform(side*Math.PI/2,0,0,0, () => {
        batch.addBeveledStone(mats.stoneBlock,{
          x0:-size, x1:size, y0:y, y1:top, zBase:size-.002, depth:.023, bevel:.027,
          uvPhaseX:side*.31, uvPhaseY:index*.23, tone:index%2 ? [.84,.79,.69] : [.98,.94,.85],
          cornerJitter:[.008,.01,-.004, -.012,-.007,.003, .005,-.014,-.002, -.01,.005,.002]
        });
      });
    }
  });
}

/** The front socket accepts a transparent inscription in the scene layer. */
export function buildTabletPier(mats: MaterialLibrary) {
  const root = new THREE.Group();
  root.name = "progression_pier";
  const batch = new GeometryBatcher();
  pierCourse(batch,mats,0,.32,0);
  pierCourse(batch,mats,.32,.6,1);
  pierCourse(batch,mats,.6,.84,2);
  batch.flushToGroup(root);

  const tablet = new THREE.Group();
  tablet.rotation.x = -.52;
  tablet.position.set(0,1.04,.02);
  root.add(tablet);
  const frame = new GeometryBatcher();
  frame.addBox(mats.stoneBlock,{cx:0,cy:0,cz:-.036,sx:.376,sy:.48,sz:.072});
  frame.addBeveledStone(mats.stoneBlock,{
    x0:-.188,x1:.188,y0:-.24,y1:.24,zBase:0,depth:.024,bevel:.018,
    uvPhaseX:.15,uvPhaseY:.23,cornerJitter:[.009,.003,0,-.004,.003,0,.005,-.004,0,.002,.006,0]
  });
  frame.addBeveledStone(mats.pitDarkStone,{
    x0:-.157,x1:.157,y0:-.206,y1:.206,zBase:.024,depth:.006,bevel:.006,uvPhaseX:0,uvPhaseY:0
  });
  for (const x of [-.118,.118]) {
    frame.addBox(mats.ironGrate,{cx:x,cy:-.247,cz:0,sx:.04,sy:.02,sz:.098});
    frame.addBox(mats.ironGrate,{cx:x,cy:-.219,cz:.04,sx:.04,sy:.068,sz:.017});
    frame.addBufferGeometry(mats.ironGrate,new THREE.OctahedronGeometry(.014).translate(x,-.211,.049));
  }
  frame.flushToGroup(tablet);
  const face = new THREE.Group();
  face.position.z = .031;
  tablet.add(face);
  return {root,face};
}
