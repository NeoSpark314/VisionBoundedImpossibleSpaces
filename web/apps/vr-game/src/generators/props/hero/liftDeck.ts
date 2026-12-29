import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";

/** Metres from the deck centre to the centre of one independently streamed tile. */
export interface DeckSlice { span: number; x: number; z: number }

/** Cut the same boards, straps and rivets at tile seams, preserving the grain. */
export function emitDeckFloor(batch: GeometryBatcher, mats: MaterialLibrary, tileSize: number,
                              {span, x, z}: DeckSlice) {
  const half = tileSize / 2;
  const count = Math.ceil(span / .17);
  const pitch = (span - .036) / count;
  batch.withTransform(0, -x, 0, -z, () => {
    batch.withClipWindows([{left:x-half, right:x+half, bottom:z-half, top:z+half, axis:2}], () => {
      batch.addBox(mats.ironGrate,{cx:0,cy:-.055,cz:0,sx:span,sy:.02,sz:span});
      for (let i=0; i<count; i++) {
        const v = .85 + .08*((i*7)%4);
        const cx = (i-(count-1)/2)*pitch;
        batch.addBox(mats.timberWood,{cx,cy:-.023,cz:0,sx:pitch-.003,sy:.046,sz:span-.036,
          alignVToLongest:true,uvPhaseX:i*.23,tone:[v,v,v]});
        for (const sign of [-1,1]) {
          const cz = sign * span * .35;
          if (!i) batch.addBox(mats.ironGrate,{cx:0,cy:.001,cz,sx:span-.032,sy:.006,sz:.048});
          batch.addBox(mats.ironGrate,{cx,cy:.005,cz,sx:.022,sy:.007,sz:.022});
        }
      }
    });
  });
}

export function buildLiftDeck(mats: MaterialLibrary, span: number, height: number) {
  const root = new THREE.Group();
  const batch = new GeometryBatcher();
  emitDeckFloor(batch, mats, span, {span,x:0,z:0});
  // Only the moving deck has taut suspension chains. Leave both approaches open.
  for (const sign of [-1,1]) {
    const x = sign * (span/2 - .056);
    batch.addBox(mats.ironGrate,{cx:x,cy:.009,cz:0,sx:.067,sy:.018,sz:.115});
    for (let i=0; i*.069 < height+.55; i++) {
      const link = new THREE.TorusGeometry(.025,.007,5,10);
      link.scale(1,1.58,1).rotateY(i%2*Math.PI/2).translate(x,.032+i*.069,0);
      batch.addBufferGeometry(mats.ironGrate,link);
    }
  }
  batch.flushToGroup(root);
  return root;
}

/**
 * Heavy raised limestone pit collar & antique-brass inner lip framing the lobby lift deck.
 * Mounted on the upper landing (`lobby.piers`) so the stone frame is solid and visible from
 * the start, then rises seamlessly in one piece with the masonry shaft on descent.
 */
export function buildLiftCurb(mats: MaterialLibrary, span: number) {
  const root = new THREE.Group();
  root.name = "lift_stone_curb";
  const batch = new GeometryBatcher();
  const innerHalf = span / 2 + 0.006;
  const curbH = 0.052;
  const curbThick = 0.085;
  const lipH = 0.022;
  const lipThick = 0.006;

  // Butt-joint N/S (even sides) and E/W (odd sides) cleanly so zero corner faces are coplanar.
  for (let side = 0; side < 4; side++) {
    const capCorners = side % 2 === 0;
    batch.withTransform((side * Math.PI) / 2, 0, 0, 0, () => {
      batch.addBox(mats.trimStone, {
        cx: 0,
        cy: curbH * 0.5,
        cz: -innerHalf - curbThick * 0.5,
        sx: capCorners ? 2 * (innerHalf + curbThick) : 2 * innerHalf,
        sy: curbH,
        sz: curbThick,
        uvPhaseX: side * 0.37,
      });
      batch.addBox(mats.brass, {
        cx: 0,
        cy: lipH * 0.5,
        cz: -innerHalf + lipThick * 0.5,
        sx: capCorners ? 2 * innerHalf : 2 * (innerHalf - lipThick),
        sy: lipH,
        sz: lipThick,
      });
    });
  }
  batch.flushToGroup(root);
  return root;
}
