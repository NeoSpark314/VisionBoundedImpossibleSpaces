import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HandSide } from "../core/types.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";

/** One skinned draw per glove. Local -Z follows the fingers, +Y is the thumb edge. */
export class Glove {
  readonly mesh: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private digits: THREE.Bone[][] = [];
  private sign: number;

  constructor(side: HandSide, mats: MaterialLibrary) {
    const sign = this.sign = side === "left" ? 1 : -1;
    const bones = [new THREE.Bone()];
    const wrist = bones[0]!;
    const parts: THREE.BufferGeometry[] = [];
    const leather = 0x794329, piping = 0xac7040, edge = 0x3c231b, brass = 0xca9349;
    // Dimensions in mm. Each padded section overlaps the hinge of its neighbour.
    function pad(bone: THREE.Bone, color: number, x: number,y: number,z: number,
                 w: number,h: number,d: number,r: number) {
      bone.updateWorldMatrix(true,false);
      const g = new RoundedBoxGeometry(w,h,d,1,r).translate(x,y,z).scale(.001,.001,.001)
        .applyMatrix4(bone.matrixWorld);
      const n = g.getAttribute("position").count;
      const tint = new THREE.Color(color);
      const colors = new Float32Array(3*n), indices = new Uint16Array(4*n), weights = new Float32Array(4*n);
      const index = bones.indexOf(bone);
      for (let i=0;i<n;i++) {
        tint.toArray(colors,3*i);
        indices[4*i] = index;
        weights[4*i] = 1;
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors,3));
      g.setAttribute("skinIndex", new THREE.BufferAttribute(indices,4));
      g.setAttribute("skinWeight", new THREE.BufferAttribute(weights,4));
      parts.push(g);
    }

    pad(wrist,leather,0,0,0,41,85,91,16);
    pad(wrist,edge,-17*sign,0,1,13,74,68,6);
    pad(wrist,leather,-20*sign,0,3,11,69,60,5);
    pad(wrist,edge,0,0,60,62,81,48,14);
    pad(wrist,piping,0,0,80,65,84,8,4);
    pad(wrist,leather,0,0,54,67,86,20,7);
    pad(wrist,brass,-33*sign,0,54,6,30,23,3);
    pad(wrist,edge,-36*sign,0,54,4,22,14,2);
    pad(wrist,brass,-39*sign,4,54,3,14,3,1);
    for (const y of [-27,27]) for (let i=0;i<6;i++)
      pad(wrist,piping,-26*sign,y,-12+i*7,2,2,4,1);

    for (let i=0;i<5;i++) {
      const thumb = i === 0;
      const chain: THREE.Bone[] = [];
      const y = thumb ? 34 : 52-i*21;
      const width = thumb ? 25 : i===4 ? 18 : 20;
      const length = [53,73,80,74,59][i]!;
      if (!thumb) {
        pad(wrist,piping,-18*sign,y,-26,20,19,24,8);
        pad(wrist,brass,-28*sign,y,-26,4,9,10,2);
      }
      let parent = wrist;
      let dz = thumb ? 17 : -34;
      for (const ratio of thumb ? [.55,.45] : [.44,.32,.24]) {
        const joint = new THREE.Bone();
        joint.position.set(thumb && parent===wrist ? sign*.016 : 0, parent===wrist ? y*.001 : 0, dz*.001);
        parent.add(joint);
        bones.push(joint);
        chain.push(joint);
        const segment = length*ratio;
        pad(joint,edge,0,0,-segment/2,width,width-1,segment+6,7);
        pad(joint,leather,-2*sign,0,-segment/2,width-1,width,segment+2,7);
        dz = -segment;
        parent = joint;
      }
      this.digits.push(chain);
    }
    const geometry = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    this.mesh = new THREE.SkinnedMesh(geometry,new THREE.MeshStandardMaterial({ vertexColors:true, roughness:.79 }));
    this.mesh.name = side + "_gauntlet";
    this.mesh.add(wrist);
    this.mesh.bind(new THREE.Skeleton(bones));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    mats.applyDungeonFog(this.mesh);
  }

  pose(curls: readonly number[], dt: number) {
    const t = 1-Math.exp(-30*dt);
    this.digits.forEach((chain,i) => {
      const curl = THREE.MathUtils.clamp(curls[i] ?? 0,0,1);
      chain.forEach((joint,j) => {
        const bend = i === 0 ? (j === 0 ? .77 : -.12) + curl*.4 :
          .08 + curl*[1.22,1.43,.93][j]!;
        joint.rotation.y = THREE.MathUtils.lerp(joint.rotation.y,-this.sign*bend,t);
        joint.rotation.x = i===0 ? (j===0 ? .36 : -.42)-curl*.6 : j===0 ? (2.4-i)*.06*(1-curl) : 0;
      });
    });
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.skeleton.dispose();
  }
}
