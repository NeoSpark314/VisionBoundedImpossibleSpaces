import * as THREE from "three";
import { tracePath } from "../../mechanisms/tracePath.js";
import { GeometryBatcher } from "../core/geometryBatcher.js";
import { bindPose } from "../core/mechanismPose.js";
import type { WallKitSpec } from "../core/registry.js";
import { irregularStonesKit } from "./stoneWalls.js";
import { clearanceSlotKit } from "./vaultBays.js";

/** A shallow slate tablet over a reserved patch of masonry. The lower gauge stays usable. */
function tablet(base: WallKitSpec, id: string, label: string): WallKitSpec {
  return {
    ...base, id, label, maxChestProtrusionRatio: .07,
    emit(ctx, batch, host) {
      const cy = 1.38, face = -ctx.tileSize / 2;
      const slot = {kind: "interactable_mount", id, centerY: cy, width: .293, height: .288} as const;
      base.emit({...ctx, slot}, batch, host);
      const m = ctx.mats;
      batch.addBeveledStone(m.trimStone, {
        x0: -.146, x1: .146, y0: cy-.144, y1: cy+.144, zBase: face, depth: .018,
        uvPhaseX: 0, uvPhaseY: 0, bevel: .009, tone: [.61,.6,.56],
      });
      ctx.contacts?.boxes.push({x0:-.146,x1:.146,y0:cy-.144,y1:cy+.144,z0:0,z1:.023,material:"stone"});
      const root = new THREE.Group();
      root.position.set(0, cy, face+.022);
      host.add(root);
      const metal = new GeometryBatcher();
      const segments = 32;
      const strokes = tracePath.length - 1;
      for (let i=0; i<=strokes; i++) {
        const [x,y] = tracePath[i]!;
        const stud = new THREE.CylinderGeometry(.014,.016,.006,i === strokes ? 4 : 12)
          .rotateX(Math.PI/2).translate(x,cy+y,face+.023);
        batch.addBufferGeometry(i ? m.ironGrate : m.brass, stud);
        if (i === strokes) break;
        const [bx,by] = tracePath[i+1]!;
        const angle = Math.atan2(by-y,bx-x);
        const length = Math.hypot(bx-x,by-y);
        batch.addBufferGeometry(m.pitDarkStone, new THREE.BoxGeometry(length,.022,.0026)
          .translate(length/2,0,0).rotateZ(angle).translate(x,cy+y,face+.0193+(i%2)*.0007));
        // Emit in tracing order. Each quad is a six-index step of a single draw.
        const nx = -(by-y)/length * .0045, ny = (bx-x)/length * .0045;
        const edge = (j: number, sign: number): [number, number, number] =>
          [x+(bx-x)*j/segments+nx*sign, y+(by-y)*j/segments+ny*sign, .005];
        for (let j=0; j<segments; j++) {
          metal.addQuad(m.collectibleMetal, edge(j,-1), edge(j+1,-1), edge(j+1,1), edge(j,1),
            [0,0], [1,0], [1,1], [0,1]);
        }
      }
      metal.flushToGroup(root);
      const strip = root.children[0] as THREE.Mesh;
      strip.visible = false;
      bindPose(strip, t => {
        strip.visible = t > 0;
        // A hidden strip keeps its full range for offscreen warmup.
        strip.geometry.setDrawRange(0, 6 * Math.ceil((t || 1)*strokes*segments));
      });
      ctx.addMechanism?.({
        root, kind: "trace", nodeId: ctx.nodeId, key: ctx.nodeId + ":" + ctx.cardinal + ":trace",
        touch: new THREE.Box3(new THREE.Vector3(-.122,-.114,-.022),new THREE.Vector3(.122,.114,.037)),
      });
    },
  };
}

export const traceTablet = tablet(irregularStonesKit, "trace_tablet", "Gilded trace seal");
export const traceGauge = tablet(clearanceSlotKit, "trace_gauge", "Trace seal and clearance gauge");
