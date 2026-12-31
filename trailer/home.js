import * as T from 'three'
import { buildPlayer } from './porcelain.js'
import { lamp, lean, gaze } from './performance.js'
import { openingCamera } from './opening.js'

const {lerp,smootherstep:ease}=T.MathUtils

// Keep the light attached to the solved lantern in the game and its porcelain
// counterpart on the rug. Only the optical bloom crosses the cut.
export function glow(ctx,point,camera,time){
  const p=point.clone().project(camera)
  if(p.z>1||p.z< -1)return
  const {width:w,height:h}=ctx.canvas
  const x=w*(1+p.x)/2,y=h*(1-p.y)/2
  const bloom=ease(time,82.08,82.5)*(1-ease(time,82.5,83.17))
  // The moving lantern scatters a little warm light across the lens.
  // Keep the drop clear and preserve the matching porcelain bloom.
  const approach=ease(time,64.9,65.6)*(1-ease(time,69.5,71.5))
  const radius=h*(.25+.29*approach+1.35*bloom)
  const color=ctx.createRadialGradient(x,y,0,x,y,radius)
  color.addColorStop(0,'#fff5c9')
  color.addColorStop(.24,'#ffe19fbd')
  color.addColorStop(.55,'#ffb35457')
  color.addColorStop(1,'#ff9b3700')
  ctx.save()
  ctx.globalCompositeOperation='screen'
  ctx.globalAlpha=(.17+.06*approach+.77*bloom)*(1-ease(time,83.3,84.8))
  ctx.fillStyle=color
  ctx.fillRect(x-radius,y-radius,2*radius,2*radius)
  ctx.restore()
  const wash=ease(time,82.21,82.5)*(1-ease(time,82.5,82.85))
  if(wash>0){
    ctx.save()
    ctx.fillStyle='rgba(255,239,201,'+.94*wash+')'
    ctx.fillRect(0,0,w,h)
    ctx.restore()
  }
}

export function homecoming(scene){
  const {root,head,limbs,torso}=buildPlayer(scene,'arc')
  root.visible=false
  const offset=lean(85)
  root.position.set(.25+offset.x,.036,-.25+offset.z)
  root.rotation.y=Math.PI
  const right=limbs[0].hand,left=limbs[1].hand
  for(const {foot,leg,s} of limbs){
    foot.position.set(.138*s,.065,.048)
    leg.rotation.x=0
  }
  const lantern=new T.Group()
  root.add(lantern)
  const brass=new T.MeshStandardMaterial({color:0xb97e30,metalness:.43,roughness:.36})
  const glass=new T.MeshBasicMaterial({color:0xffe6a3})
  function part(geometry,material,x,y,z){
    const m=new T.Mesh(geometry,material)
    m.position.set(x,y,z);m.castShadow=true;lantern.add(m)
    return m
  }
  part(new T.CylinderGeometry(.065,.065,.14,8),glass,0,0,0)
  for(const s of [-1,1])part(new T.CylinderGeometry(.078,.078,.016,8),brass,0,.076*s,0)
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2+.39
    part(new T.CylinderGeometry(.006,.006,.15,8),brass,.066*Math.cos(a),0,.066*Math.sin(a))
  }
  part(new T.CylinderGeometry(.025,.073,.042,8),brass,0,.104,0)
  part(new T.TorusGeometry(.056,.006,8,36),brass,0,.166,0)
  const [x,y,z]=lamp(85)
  const start=new T.Vector3(root.position.x-x,y,offset.z-z)
  const end=new T.Vector3(-.29,1.08,.32)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.01,40)
  const finish=new T.OrthographicCamera(-1,1,1,-1,.01,40)
  return {root,camera,lantern,set(time,aspect){
    const lower=ease(time,83.24,85.26),pull=ease(time,82.54,86.39)
    const touch=ease(time,84.29,85.43)*(1-ease(time,85.91,87.2))
    const breath=.009*Math.sin((time-82.5)*2.8)
    torso.position.y=breath
    head.position.y=1.56+breath
    head.rotation.set(lerp(-gaze(85).pitch,.11,lower)+.07*touch,
      lerp(gaze(85).yaw,-.64,ease(time,84,86.9)),.046*touch,'YXZ')
    right.position.copy(start).lerp(end,lower)
    right.position.x-=.113*ease(time,82.5,83.55)*(1-lower)
    lantern.position.copy(right.position);lantern.position.y-=.221
    lantern.rotation.z=.13*Math.sin((time-82.5)*4.7)*(1-lower)
    lantern.scale.setScalar(1-ease(time,84.03,84.98))
    lantern.visible=lantern.scale.x>.001
    left.position.set(.25,1.06+breath,.26).lerp(
      new T.Vector3(.232,.003,.121).applyQuaternion(head.quaternion).add(head.position),touch)
    openingCamera(finish,5,aspect)
    const focus=new T.Vector3(0,0,-11).applyQuaternion(finish.quaternion).add(finish.position)
    const aim=lantern.getWorldPosition(new T.Vector3())
    aim.addScaledVector(new T.Vector3(Math.cos(1.37),0,-Math.sin(1.37)),-.054)
    aim.lerp(new T.Vector3(.25,1.2,-.12),ease(time,82.54,84.64)).lerp(focus,pull)
    // Reserve the left half for the full project address before the text fades in.
    const card=ease(time,83.8,85.94)
    const size=lerp(.54,finish.top*2,pull)+card*3.1
    const rightAxis=new T.Vector3(Math.cos(.605),0,-Math.sin(.605))
    aim.addScaledVector(rightAxis,-aspect*card*(.24*size-.172*finish.top*2))
    camera.position.setFromSphericalCoords(11,Math.PI/2-lerp(.18,.413,pull),lerp(1.37,.605,pull)).add(aim)
    camera.lookAt(aim)
    Object.assign(camera,{top:size/2,bottom:-size/2,left:-size*aspect/2,right:size*aspect/2})
    camera.updateProjectionMatrix();camera.updateMatrixWorld()
  }}
}
