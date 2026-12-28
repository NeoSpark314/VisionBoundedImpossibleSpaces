import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { hewnOak } from "../../core/hewnOak.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ElevatorPedestalSockets extends Record<string, unknown> {
  readonly handle: THREE.Group;
  readonly shelf: THREE.Group;
  readonly lock: THREE.Group;
}

export interface ElevatorPedestalParams {
  readonly wide?: boolean;
}

/** One assembly for the studio, parked lift and moving cage. Local +Z faces the player. */
export function buildElevatorPedestalProp(
  mats: MaterialLibrary, params?: ElevatorPedestalParams
): PropBuildResult<ElevatorPedestalSockets> {
  const root = new THREE.Group();
  root.name = "prop_elevator_pedestal";
  const shelf = new THREE.Group(), handle = new THREE.Group(), lock = new THREE.Group();
  root.add(shelf,handle,lock);
  const spread = params?.wide === false ? .095 : .17;
  const fixed = new GeometryBatcher();
  const bar = new GeometryBatcher();
  const oak = mats.timberWood, iron = mats.ironGrate;
  shelf.position.x = -spread;
  hewnOak(fixed,oak,{cx:-spread,cy:.42,cz:0,sx:.126,sy:.84,sz:.126});
  hewnOak(fixed,oak,{cx:-spread,cy:.865,cz:0,sx:.188,sy:.07,sz:.18});
  hewnOak(fixed,oak,{cx:spread,cy:.62,cz:0,sx:.123,sy:1.24,sz:.104});
  fixed.addBox(iron,{cx:spread,cy:1.045,cz:.06,sx:.07,sy:.38,sz:.04});
  for (const [cx,heights] of [[-spread,[.09,.76,.854]],[spread,[.07,.8,1.23]]] as const) {
    for (const cy of heights) {
      const w = cy === .854 ? .192 : .145;
      fixed.addBox(iron,{cx,cy,cz:0,sx:w,sy:cy===.854 ? .035 : .06,sz:w-.004});
      for (const dx of [-.045,.045])
        fixed.addBufferGeometry(mats.brass,new THREE.OctahedronGeometry(.012).translate(cx+dx,cy,w/2));
    }
  }
  handle.position.set(spread,1.15,.135);
  bar.addBox(iron,{cx:0,cy:0,cz:-.05,sx:.04,sy:.05,sz:.11});
  bar.addBufferGeometry(oak,new THREE.CylinderGeometry(.032,.032,.17,10).rotateZ(Math.PI/2));
  for (const dx of [-.079,.079])
    bar.addBufferGeometry(mats.brass,new THREE.CylinderGeometry(.039,.039,.023,10)
      .rotateZ(Math.PI/2).translate(dx,0,0));
  lock.position.set(spread,1.085,.095);
  lock.add(new THREE.Mesh(new THREE.BoxGeometry(.11,.033,.05),mats.brass));
  const base = fixed.flushToGroup(root), moving = bar.flushToGroup(handle);
  return {
    root, sockets:{handle,shelf,lock}, bounds:new THREE.Box3().setFromObject(root),
    stats:{drawCalls:base.drawCalls+moving.drawCalls+1,triangles:base.triangles+moving.triangles+12},
    dispose:() => disposeOwnedGeometries(root),
  };
}

export const elevatorPedestalPropSpec: PropGeneratorSpec<
  ElevatorPedestalSockets,
  ElevatorPedestalParams
> = {
  id: "elevator_pedestal",
  label: "Oak lantern stand and lift brake",
  category: "hero",
  artStatus: "polished",
  requiredSockets: ["handle", "shelf", "lock"],
  build: (mats, params) => buildElevatorPedestalProp(mats, params),
};
