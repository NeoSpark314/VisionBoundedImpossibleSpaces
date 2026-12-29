import { pierCourse } from "./liftPier.js";
import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { hewnOak } from "../../core/hewnOak.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ElevatorPedestalSockets extends Record<string, unknown> {
  readonly handle: THREE.Group;
  readonly lock: THREE.Group;
}

/** A stationary brake recessed between stone cheeks. Local +Z faces the player. */
export function buildElevatorPedestalProp(mats: MaterialLibrary): PropBuildResult<ElevatorPedestalSockets> {
  const root = new THREE.Group();
  root.name = "prop_elevator_pedestal";
  const handle = new THREE.Group(), lock = new THREE.Group();
  root.add(handle,lock);
  const fixed = new GeometryBatcher();
  const bar = new GeometryBatcher();
  const oak = mats.timberWood, iron = mats.ironGrate;
  pierCourse(fixed,mats,0,.32,0);
  pierCourse(fixed,mats,.32,.58,1);
  pierCourse(fixed,mats,.58,.82,2);
  pierCourse(fixed,mats,1.26,1.39,3);
  fixed.addBox(mats.stoneBlock,{cx:0,cy:1.04,cz:-.058,sx:.326,sy:.44,sz:.21});
  fixed.addBox(mats.pitDarkStone,{cx:0,cy:1.04,cz:.059,sx:.094,sy:.44,sz:.024});
  for (const sign of [-1,1]) {
    const x = sign*.064;
    fixed.addBeveledStone(mats.stoneBlock,{
      x0:sign*.131-.046,x1:sign*.131+.046,y0:.82,y1:1.26,zBase:.045,depth:.137,
      bevel:.012,uvPhaseX:sign*.33,uvPhaseY:.72
    });
    hewnOak(fixed,oak,{cx:x,cy:1.04,cz:.105,sx:.064,sy:.44,sz:.123});
    hewnOak(fixed,oak,{cx:0,cy:1.04+sign*.194,cz:.105,sx:.07,sy:.052,sz:.12});
    for (const y of [.866,1.21])
      fixed.addBufferGeometry(iron,new THREE.OctahedronGeometry(.018).translate(x,y,.169));
  }
  handle.position.set(0,1.15,.307);
  bar.addBox(iron,{cx:0,cy:0,cz:-.13,sx:.041,sy:.049,sz:.26});
  bar.addBufferGeometry(oak,new THREE.CylinderGeometry(.032,.032,.205,12).rotateZ(Math.PI/2));
  for (const dx of [-.089,.089])
    bar.addBufferGeometry(mats.brass,new THREE.CylinderGeometry(.035,.035,.012,12)
      .rotateZ(Math.PI/2).translate(dx,0,0));
  lock.position.set(0,1.085,.173);
  lock.add(new THREE.Mesh(new THREE.BoxGeometry(.105,.033,.036),mats.brass));
  const base = fixed.flushToGroup(root), moving = bar.flushToGroup(handle);
  return {
    root, sockets:{handle,lock}, bounds:new THREE.Box3().setFromObject(root),
    stats:{drawCalls:base.drawCalls+moving.drawCalls+1,triangles:base.triangles+moving.triangles+12},
    dispose:() => disposeOwnedGeometries(root),
  };
}

export const elevatorPedestalPropSpec: PropGeneratorSpec<
  ElevatorPedestalSockets
> = {
  id: "elevator_pedestal",
  label: "Oak lift brake",
  category: "hero",
  artStatus: "polished",
  requiredSockets: ["handle", "lock"],
  build: buildElevatorPedestalProp,
};
