import * as T from 'three'
import { player, room, arcWalker } from './porcelain.js'
import { pose } from './take.js'

// Accumulate shadowed samples in linear light. A cosine-weighted sky and a broad
// key let chair legs, seams and the visor occlude one another at any camera angle.
export function lighting(scene,daylight){
  scene.add(new T.HemisphereLight(0xfafcff,0xe3eaff,daylight?.69:.54))
  const sun=new T.DirectionalLight()
  scene.add(sun)
  sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-4.7,right:4.7,top:4.7,bottom:-4.7,near:.2,far:25})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias=.003
  sun.shadow.bias=-.000085
  const key=new T.Vector3(-3.2,5,2).normalize()
  const u=new T.Vector3(0,1,0).cross(key).normalize()
  const v=key.clone().cross(u)
  // The pane opening shapes a warmer, narrower source across the rug.
  // Interleave with the broad key, retaining the same angular coverage.
  return (i,count)=>{
    const a=2.39996323*Math.floor(i/2)
    const f=(Math.floor(i/2)+.5)/Math.ceil(count/2)
    const x=Math.sqrt(f)*Math.cos(a),z=Math.sqrt(f)*Math.sin(a)
    if(i%2===0){
      sun.position.set(x,Math.sqrt(1-f),z)
      sun.color.setHex(0xe4eeff)
      sun.intensity=5.1
    }else if(daylight && i%4===3){
      sun.position.set(-1,.52+.053*x,-.23+.053*z)
      sun.color.setHex(0xffe6bc)
      sun.intensity=5.1
    }else{
      sun.position.copy(key).addScaledVector(u,x*.62).addScaledVector(v,z*.62)
      sun.color.setHex(0xfff5e1)
      sun.intensity=daylight?6.2:4.25
    }
    sun.position.normalize().multiplyScalar(12)
  }
}
function compose(scene,shot,style,aspect){
  const lineup=shot==='lineup'
  const cameras={
    room:[6.75,[5.6,5.4,8.1],[0,1.08,0]],
    title:[7.55,[5.6,5.4,8.1],[0,1.08,0]],
    portrait:[2.58,[6.2,2.7,1.58],[0,.93,0]],
    step:[2.54,[3.2,2.2,6],[0,.94,0]],
    detail:[1.28,[2,1.94,4],[0,1.27,0]],
    high:[6.5,[1.45,12,4],[0,.45,0]],
    lineup:[2.48,[0,1.94,8],[0,.935,0]]
  }
  const [size,eye,focus]=cameras[shot]
  const cam=new T.OrthographicCamera(-aspect*size/2,aspect*size/2,size/2,-size/2,.01,40)
  cam.position.set(...eye);cam.lookAt(...focus)
  const plain=lineup||shot==='detail'
  const floor=new T.Mesh(new T.PlaneGeometry(90,90),new T.MeshStandardMaterial({color:plain?0xe5e9ec:0xd9e1e9,roughness:.88}))
  floor.rotation.x=-Math.PI/2;floor.position.y=plain?0:-.217
  floor.receiveShadow=true;scene.add(floor)
  if(!plain)room(scene)
  if(shot==='step'){
    const stage=new T.Group()
    scene.add(stage)
    const p=pose(16.75)
    stage.position.set((2.5-p.x)*.5,.034,(p.y-2.5)*.5+.32)
    arcWalker(stage)(p,0)
    return cam
  }
  for(const [i,s] of (lineup?['stride','arc','float']:[style]).entries()){
    const root=player(scene,s)
    const wide=shot==='title'||shot==='room'||shot==='high'
    root.position.set(lineup?(i-1)*1.32:wide?.32:0,plain?0:.036,plain?0:wide?.53:.36)
    root.rotation.y=lineup?-.38:shot==='portrait'?1.20:1.18
  }
  return cam
}
export function integrator(renderer){
  const {width:w,height:h}=renderer.domElement
  const opts={type:T.HalfFloatType}
  const sample=new T.WebGLRenderTarget(w,h,opts)
  const sum=new T.WebGLRenderTarget(w,h,{...opts,depthBuffer:false})
  const quad=new T.Scene(), flat=new T.OrthographicCamera(-1,1,1,-1,0,2)
  const accumulate=new T.MeshBasicMaterial({map:sample.texture,transparent:true,
    blending:T.AdditiveBlending,depthTest:false,depthWrite:false})
  const resolve=new T.MeshBasicMaterial({map:sum.texture})
  const plane=new T.Mesh(new T.PlaneGeometry(2,2),accumulate)
  quad.add(plane)
  renderer.shadowMap.type=T.PCFShadowMap
  return (scene,camera,moveLight,samples,shift=0,width=w)=>{
    plane.material=accumulate
    accumulate.opacity=1/samples
    renderer.setViewport(0,0,w,h)
    // The POV's background can leave a nonblack clear color in the GL state.
    renderer.setRenderTarget(sum);renderer.setClearColor(0);renderer.clear()
    renderer.autoClear=false
    for(let i=0;i<samples;i++){
      moveLight(i,samples)
      camera.setViewOffset(width,h,(i*.75487767)%1-.5-shift*width,(i*.56984029)%1-.5,width,h)
      renderer.setRenderTarget(sample);renderer.clear();renderer.render(scene,camera)
      renderer.setRenderTarget(sum);renderer.render(quad,flat)
    }
    camera.clearViewOffset()
    renderer.autoClear=true
    plane.material=resolve
    renderer.setRenderTarget(null);renderer.render(quad,flat)
  }
}

export function still(renderer,shot,style,samples){
  const scene=new T.Scene()
  const {width:w,height:h}=renderer.domElement
  const camera=compose(scene,shot,style,w/h)
  const moveLight=lighting(scene,shot!=='lineup' && shot!=='detail')
  integrator(renderer)(scene,camera,moveLight,samples,shot==='title'?.172:0)
}
