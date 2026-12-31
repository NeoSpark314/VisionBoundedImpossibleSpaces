import { arcWalker, room } from './porcelain.js'
import { lighting } from './studio.js'
import { openingActor, openingCamera, modelRise, roomFade } from './opening.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { ramp } from './take.js'

const cream=0xf5f2e9, gold=0xc28b36
const group = parent => {const g=new T.Group(); parent.add(g); return g}
const geometry = new Map(), materials=new Map()
function mesh(parent,shape,color,x,y,z) {
  if(!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({
    color,roughness:color===gold?.32:.68,metalness:color===gold?.42:0}))
  const m=new T.Mesh(shape,materials.get(color))
  m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;parent.add(m);return m
}
function box(parent,color,x,y,z,w,h,d,r=.016){
  const key=[w,h,d,r].join()
  if(!geometry.has(key))geometry.set(key,r?new RoundedBoxGeometry(w,h,d,2,r):new T.BoxGeometry(w,h,d))
  return mesh(parent,geometry.get(key),color,x,y,z)
}
function corridorWall(eyes,x,z){
  const solid=group(eyes)
  solid.position.set(x,0,z)
  box(solid,0x8c939a,0,1.17,0,.488,2.35,.488,0)
  for(let j=0;j<7;j++)box(solid,cream,0,.175+j*.35,0,.499,.347,.499,.008)
  box(solid,0xbfa570,0,1.4,0,.506,.022,.506,.004)
  box(solid,0x78838d,0,1.37,0,.505,.026,.505,.004)
  box(solid,0xdcdad4,0,1.82,0,.515,.045,.515,.007)
  return solid
}
function studio(bg) {
  const s=new T.Scene();s.background=new T.Color(bg)
  s.add(new T.HemisphereLight(0xfffcf5,0xb5caec,2.05))
  const sun=new T.DirectionalLight(0xfff8ee,1.15)
  sun.position.set(-3,7,-4);sun.castShadow=true
  sun.shadow.mapSize.set(2048,2048)
  Object.assign(sun.shadow.camera,{left:-4,right:4,bottom:-4,top:4,near:.1,far:16})
  sun.shadow.normalBias=.004;sun.shadow.bias=-.00015;sun.shadow.radius=10
  s.add(sun)
  return s
}

export function model(trace){
  const scene=new T.Scene(),eyes=studio(0xede9df)
  const moveLight=lighting(scene,true)
  const {furniture,marker}=room(scene)
  const ground=new T.Mesh(new T.PlaneGeometry(90,90),new T.MeshStandardMaterial({color:0xd9e1e9}))
  ground.rotation.x=-Math.PI/2;ground.position.y=-.217
  ground.receiveShadow=true;scene.add(ground)
  const opening=group(scene),walking=group(scene)
  const introduce=openingActor(opening),move=arcWalker(walking)
  walking.position.y=.034
  const grid=trace.cells.map(cell=>{
    const x=(cell.x-2.5)*.5,z=(2.5-cell.y)*.5
    const floor=box(scene,0xa7b7bf,x,-.01,z,.493,.023,.493,.008)
    const wall=box(scene,cream,x,0,z,.494,.38,.494,.025)
    const solid=corridorWall(eyes,x,z)
    return {cell,wall,floor,solid}
  })
  // Place the six inlays on the actual surfaces so the walking figure occludes them.
  const inlays=group(scene)
  const fill=new T.MeshBasicMaterial({color:0xffae26,transparent:true,depthWrite:false})
  const rim=new T.MeshBasicMaterial({color:0xab5905,transparent:true,depthWrite:false})
  const plate=new T.PlaneGeometry(.426,.426)
  const border=new T.RingGeometry(.299,.319,4,1,Math.PI/4)
  for(const [x,y] of trace.step.overlap){
    const cell=trace.cells.find(c=>c.x===x&&c.y===y)
    for(const [geometry,material] of [[plate,fill],[border,rim]]){
      const tile=new T.Mesh(geometry,material)
      tile.rotation.x=-Math.PI/2
      tile.position.set((x-2.5)*.5,.04+.38*cell.height(trace.step.at),(2.5-y)*.5)
      inlays.add(tile)
    }
  }
  box(eyes,0xd7d1c5,0,-.02,0,3.2,.04,3.2)
  box(eyes,cream,0,2.38,0,4,.1,4)
  for(const sign of [-1,1]){
    for(let i=0;i<6;i++){
      const u=(i-2.5)*.5
      corridorWall(eyes,u,sign*1.75)
      corridorWall(eyes,sign*1.75,u)
    }
  }
  // An inset panel identifies the wall that will become a passage.
  const niche=group(eyes)
  box(niche,0x968c78,.25,1.49,1.006,.32,.49,.012)
  box(niche,0xd2c6af,.25,1.49,1.015,.266,.436,.01)
  const profile=[[0,.031],[.008,.034],[.018,.032],[.052,.05],[.093,.052],
    [.12,.041],[.14,.023],[.157,.022],[.161,.026],[.166,.026],[.166,.017],[.145,.017]]
  mesh(niche,new T.LatheGeometry(profile.map(([h,r])=>new T.Vector2(r,h)),64),gold,.25,1.392,1.073)
  box(niche,cream,.25,1.38,1.065,.3,.024,.13)
  const contact=mesh(niche,new T.CircleGeometry(.039,48),0x89745a,.25,1.3922,1.073)
  contact.rotation.x=-Math.PI/2
  eyes.background=new T.Color(0x52667c)
  eyes.fog=new T.Fog(0x52667c,.27,.711)
  const light=new T.PointLight(0xffe6be,.064,1.1)
  eyes.add(light)
  const plan=new T.OrthographicCamera(-1,1,1,-1,.01,40)
  const pov=new T.PerspectiveCamera(94,1,.02,10)
  function set(t,p,aspect){
    const hold=ramp(t,30.38,31.17)*(1-ramp(t,34,34.95))
    inlays.visible=hold>0
    fill.opacity=.52*hold
    rim.opacity=hold
    const top=ramp(t,9,12)*(1-ramp(t,85,89))
    opening.visible=t<15;walking.visible=!opening.visible
    if(opening.visible)introduce(t)
    else move(p,top)
    openingCamera(plan,t<85?t:Math.max(5,12-1.6*(t-85)),aspect)
    for(const {cell,wall,floor,solid} of grid){
      const h=cell.height(t)
      const rise=modelRise(t,cell.x,cell.y)
      wall.scale.y=Math.max(.001,h*rise)
      wall.position.y=.038+.19*wall.scale.y
      wall.visible=h*rise>.001
      solid.visible=h>.5
      // Grow each inset on the rug before its wall rises. Keep its top
      // clear of the fabric so a moving camera never sees coplanar faces.
      const inset=Math.min(1,modelRise(t+.48,cell.x,cell.y))
      floor.visible=inset>.001
      floor.position.y=.0265
      floor.scale.set(inset,1,inset)
    }
    niche.visible=trace.cells[9].height(t)>.5
    marker.scale.setScalar(1+.52*ramp(t,12,15)*(1-ramp(t,83,85))+.36*Math.sin(Math.PI*ramp(t,43,46)))
    pov.position.set((p.x-2.5)*.5,1.58+p.bob,(2.5-p.y)*.5)
    pov.fov=109-33*ramp(t,64,67.5)
    pov.rotation.set(p.pitch-(.19+.13*ramp(p.look,0,Math.PI/2))*(1-ramp(t,64,67.5)),p.yaw,0,'YXZ')
    light.position.copy(pov.position);light.position.y-=.13
  }
  return {scene,eyes,plan,pov,set,moveLight,furniture,walking,roomFade,protectedTiles:trace.protectedTiles,step:trace.step}
}
