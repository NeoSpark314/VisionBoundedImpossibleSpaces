import * as T from 'three'
import { buildPlayer } from './porcelain.js'

const {lerp,smootherstep:ease}=T.MathUtils
const pulse=(t,a,b,c,d)=>ease(t,a,b)-ease(t,c,d)
export const roomFade=t=>ease(t,8.32,9.72)*(1-ease(t,85.5,88))
export const modelRise=(t,x,y)=>{
  const at=9.35+.123*Math.hypot(x-1,y)+.12*y
  const u=t-at
  return (ease(u,0,.71)+.022*pulse(u,.41,.69,.69,.91))*(1-ease(t,85,87))
}

// Stage coordinates are metres. Each footstep has two fixed world-space
// contacts. Interpolate the free foot only, including its heading.
const stance=[
  [[-.787,.477,.47],[-.691,.99,1.04],[-.75,1.112,Math.PI/2]],
  [[-1.033,.603,.47],[-.84,1.37,1.28],[-.75,1.388,Math.PI/2]]
]
const phases=[[[1.18,1.86],[2.65,3.22]],[[1.94,2.58],[3.3,3.68]]]
export const contacts=phases.flat().map(pair=>pair[1]).sort((a,b)=>a-b)
function footAt(t,k){
  let [x,z,angle]=stance[k][0],lift=0,roll=0
  phases[k].forEach(([a,b],index)=>{
    const u=T.MathUtils.clamp((t-a)/(b-a),0,1)
    const f=ease(u,0,1),height=Math.sin(Math.PI*u)**2
    const [ex,ez,heading]=stance[k][index+1]
    x=lerp(x,ex,f);z=lerp(z,ez,f);angle=lerp(angle,heading,f)
    lift+=height*(index?.033:.076)
    roll+=height*(.18-.32*f)
  })
  return {x,z,angle,lift,roll}
}

export function openingActor(parent){
  const {root,head,limbs,torso}=buildPlayer(parent,'arc')
  const up=new T.Vector3(0,1,0)
  // Bend the continuous porcelain silhouette without introducing a knee seam.
  const legs=limbs.map(({leg})=>{
    const mesh=leg.children[0], geometry=mesh.geometry
    const pos=geometry.attributes.position, rest=pos.array.slice()
    const normals=geometry.attributes.normal, original=normals.array.slice()
    const normal=new T.Vector3()
    return bend=>{
      for(let i=0;i<pos.count;i++){
        const u=T.MathUtils.clamp(-pos.getY(i)/.775,0,1)
        pos.setZ(i,rest[3*i+2]+bend*Math.sin(Math.PI*u)**2)
        // Inverse transpose of the bend keeps the lathe seam smooth.
        normal.fromArray(original,3*i)
        normal.y+=normal.z*bend*Math.PI/.775*Math.sin(2*Math.PI*u)
        normal.normalize()
        normals.setXYZ(i,normal.x,normal.y,normal.z)
      }
      pos.needsUpdate=true
      normals.needsUpdate=true
    }
  })
  return t=>{
    const settle=ease(t,9.2,11.8)
    const breath=Math.sin(t*2.15)*(1-settle)
    const inhale=pulse(t,3.8,5.25,5.25,6.96)
    const transfer=pulse(t,.92,1.32,1.54,2.04)-pulse(t,1.58,2,2.34,2.86)
      +.64*pulse(t,2.4,2.82,3,3.39)-.36*pulse(t,3.05,3.4,3.53,4)
    const walk=ease(t,.81,3.49)
    const yaw=lerp(.47,Math.PI/2,ease(t,1.47,3.86))
    const x=lerp(-.91,-.75,walk)-.075*transfer+.014*breath
    const z=lerp(.54,1.25,walk)+.043*transfer
    const bob=.006*breath+.019*inhale-.025*pulse(t,.81,1.19,1.22,1.58)
      +.024*transfer*transfer-.023*pulse(t,2.97,3.57,3.63,4.03)
    root.position.set(x,.036,z)
    root.rotation.y=yaw
    torso.position.y=bob
    torso.rotation.z=.043*transfer
    torso.rotation.y=-.19*pulse(t,4.52,5.86,6.27,7.63)
    const touch=pulse(t,.02,.57,.97,1.61)
    const glance=pulse(t,4.18,5.27,6.1,7.22)
    const down=pulse(t,6.66,7.9,8.96,10.45)
    head.position.y=1.56+bob
    head.rotation.set(.09+.105*touch+.17*down-.104*glance+.05*pulse(t,.53,.74,.74,1.18),
      -.23*touch+.31*pulse(t,.81,1.85,2.18,3.23)-.64*glance,
      -.055*touch+.035*glance,'YXZ')
    for(const [k,{s,foot,leg,hand,y:height,z:reach}] of limbs.entries()){
      // Local positive X points towards -Z after the actor faces east.
      const f=footAt(t,1-k)
      foot.position.set(f.x-x,.065+f.lift,f.z-z).applyAxisAngle(up,-yaw)
      const ankle=foot.position.clone()
      // The toe offset follows the planted shoe's heading, independent of hip yaw.
      foot.position.addScaledVector(new T.Vector3(Math.sin(f.angle-yaw),0,Math.cos(f.angle-yaw)),.048)
      foot.rotation.set(f.roll,f.angle-yaw,0,'YXZ')
      leg.position.y=.835+bob
      ankle.sub(leg.position)
      legs[k](f.lift*1.26)
      leg.quaternion.setFromUnitVectors(new T.Vector3(0,-1,0),ankle.clone().normalize())
      leg.scale.y=ankle.length()/.775
      const lift=s===1?touch:0
      hand.position.set(s*lerp(.285,.162,settle),height+bob+.012*breath,
        reach-.11*settle+s*.081*transfer)
      hand.position.y+=s*.034*transfer+.03*glance-.041*down
      hand.position.x+=s*.037*down
      if(s<0){
        const rest=1-ease(t,1.42,2.52)
        hand.position.x-=.113*rest
        hand.position.z-=.265*rest
        hand.position.y-=.151*rest
      }
      hand.position.y+=.034*inhale
      hand.position.z+=.042*glance
      const temple=new T.Vector3(.232,.003,.121).applyQuaternion(head.quaternion).add(head.position)
      hand.position.lerp(temple,lift)
      hand.position.x+=s*.048*Math.sin(Math.PI*lift)
      hand.rotation.x=-.35+.6*lift
    }
  }
}

export function openingCamera(camera,t,aspect){
  const pull=ease(t,.35,4.86)
  const rise=ease(t,7.58,11.94)
  const card=pull*(1-ease(t,6.68,9.36))
  const azimuth=lerp(lerp(-.025,.605,pull),0,rise)
  const pitch=lerp(lerp(.119,.413,pull),Math.atan2(9,.86),rise)
  const size=lerp(lerp(2.17,7.55,pull)-.29*ease(t,4.4,7.42),4.12,rise)*Math.max(1,1/aspect)
  const focus=new T.Vector3(lerp(-.9,0,pull),lerp(lerp(.93,1.08,pull),.39,rise),
    lerp(.54+.46*ease(t,1,3),0,pull))
  const right=new T.Vector3(Math.cos(azimuth),0,-Math.sin(azimuth))
  focus.addScaledVector(right,-.172*size*aspect*card)
  camera.position.setFromSphericalCoords(11,Math.PI/2-pitch,azimuth).add(focus)
  camera.lookAt(focus)
  Object.assign(camera,{left:-size*aspect/2,right:size*aspect/2,top:size/2,bottom:-size/2})
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

// Project dimensions from the rug rather than pinning a badge to the screen.
export function dimensions(ctx,cam,t){
  const alpha=pulse(t,7.04,7.51,9.73,10.58)
  if(!alpha)return
  const screen=(x,z)=>{
    const p=new T.Vector3(x,.038,z).project(cam)
    return [(1+p.x)*960,(1-p.y)*540]
  }
  ctx.save()
  ctx.scale(ctx.canvas.width/1920,ctx.canvas.height/1080)
  ctx.globalAlpha=alpha
  ctx.lineWidth=3.2;ctx.strokeStyle='#865925';ctx.fillStyle='#153352'
  ctx.font='600 46px "Segoe UI",sans-serif';ctx.textAlign='center'
  for(const [i,[start,end]] of [[screen(-1.5,1.67),screen(1.5,1.67)],
    [screen(1.67,1.5),screen(1.67,-1.5)]].entries()){
    const [x,y]=start,dx=end[0]-x,dy=end[1]-y,len=Math.hypot(dx,dy)
    const f=ease(t,7.04+i*.33,7.88+i*.33)
    ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(dy,dx))
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(len*f,0)
    for(const at of [0,len*f]){ctx.moveTo(at,-9);ctx.lineTo(at,9)}
    ctx.stroke();ctx.globalAlpha*=ease(f,.55,1)
    ctx.fillText('3 m',len/2,53)
    ctx.restore()
  }
  ctx.restore()
}
