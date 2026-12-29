import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

/** Origin at the suspension eye, saddle at the low point of the forged J. */
export function buildHook(mats: MaterialLibrary, wall = false) {
  const root = new THREE.Group();
  const batch = new GeometryBatcher();
  const iron = mats.ironGrate;
  if (wall) {
    batch.addBufferGeometry(mats.timberWood, new THREE.BoxGeometry(.115,.115,.23).translate(0,.44,-.095));
    batch.addBufferGeometry(iron, new THREE.BoxGeometry(.123,.125,.043).translate(0,.44,-.012));
    batch.addBufferGeometry(iron, new THREE.CylinderGeometry(.015,.018,.4,8).translate(0,.19,0));
    batch.addBufferGeometry(iron, new THREE.BoxGeometry(.15,.26,.045).translate(0,.4,-.19));
  }
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0,.013,0), new THREE.Vector3(0,-.045,0),
    new THREE.Vector3(0,-.102,.008), new THREE.Vector3(0,-.122,.046),
    new THREE.Vector3(0,-.104,.082), new THREE.Vector3(0,-.069,.092),
  ]);
  batch.addBufferGeometry(iron,new THREE.TubeGeometry(curve,18,.012,8));
  batch.addBufferGeometry(mats.brass,new THREE.SphereGeometry(.014,8,6).translate(0,-.069,.092));
  batch.addBufferGeometry(mats.brass,new THREE.CylinderGeometry(.019,.019,.022,8).translate(0,-.026,0));
  const stats = batch.flushToGroup(root);
  const saddle = new THREE.Object3D();
  saddle.name = "hook_saddle";
  saddle.position.set(0,-.122,.046);
  root.add(saddle);
  return { root, sockets:{saddle}, spine:curve.points, stats, bounds:new THREE.Box3().setFromObject(root),
    dispose: () => disposeOwnedGeometries(root) };
}
