import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { hewnOak } from "../../core/hewnOak.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";

export function buildLiftDeck(mats: MaterialLibrary, span: number, height: number) {
  const root = new THREE.Group();
  const batch = new GeometryBatcher();
  const count = Math.ceil(span/.17);
  const pitch = span*.94/count;
  const oak = mats.timberWood, iron = mats.ironGrate;
  for (let i=0;i<count;i++) {
    const v = .85 + .08*((i*7)%4);
    batch.addBox(oak,{cx:(i-(count-1)/2)*pitch,cy:-.021,cz:0,sx:pitch-.003,sy:.085,sz:span*.94,
      alignVToLongest:true,uvPhaseX:i*.23,tone:[v,v,v]});
  }
  batch.addBufferGeometry(iron,new THREE.BoxGeometry(span*.94,.04,span*.94).translate(0,-.08,0));
  const width = Math.min(.09,.1*span);
  for (const z of [-1,1]) {
    batch.addBufferGeometry(iron,new THREE.BoxGeometry(span*.94,.012,.05).translate(0,.022,z*span*.35));
    for (const x of [-1,1]) {
      const px = x*span*.42, pz = z*span*.42;
      hewnOak(batch,oak,{cx:px,cy:height/2,cz:pz,sx:width,sy:height,sz:width});
      for (const y of [.09,.73,height-.12]) {
        batch.addBufferGeometry(iron,new THREE.BoxGeometry(width+.012,.075,width+.012).translate(px,y,pz));
        batch.addBufferGeometry(mats.brass,new THREE.OctahedronGeometry(.016).translate(px,y,pz-z*(width/2+.006)));
      }
      for (let i=0;i<8;i++) {
        const link = new THREE.TorusGeometry(.026,.008,6,10);
        link.scale(1,1.52,1).rotateY(i%2*Math.PI/2).translate(px,height+i*.06,pz);
        batch.addBufferGeometry(iron,link);
      }
    }
  }
  batch.flushToGroup(root);
  return root;
}
