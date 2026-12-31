// Editorial models. Height separates virtual visits, it never represents physical elevation.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { lighting } from './studio.js'
import { ramp } from './take.js'
import layout from './layout.json'
import { roomPlan } from './trace.js'
import { branching } from './branching.js'
import { levels } from './examples.json'
import { travel, forkTime } from './edit.js'

const V=T.Vector3,up=new V(0,1,0),blue=0x155fdb,brass=0xc88931,ivory=0xfffbef,slate=0x91a9ba
const mix=T.MathUtils.lerp
const point=([x,y],w=6,h=6)=>new V((x-(w-1)/2)*.5,.1,((h-1)/2-y)*.5)

export function research(ctx,renderer,accumulate,samples){
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.01,60)
  scene.background=new T.Color(0xe4edf4)
  const moveLight=lighting(scene,true)
  const materials=new Map()
  function group(parent=scene){
    const g=new T.Group();parent.add(g);return g
  }
  function mesh(parent,geo,color,pos){
    if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({
      color,roughness:color===brass?.32:.68,metalness:color===brass?.3:0}))
    const m=new T.Mesh(geo,materials.get(color))
    m.position.copy(pos);m.castShadow=m.receiveShadow=true;parent.add(m);return m
  }
  const slab=new RoundedBoxGeometry(.477,.112,.477,3,.026)
  const bead=new T.SphereGeometry(1,32,20)
  const rod=new T.CylinderGeometry(1,1,1,20)
  function ball(g,p,r,c=blue){
    const m=mesh(g,bead,c,p);m.scale.setScalar(r);return m
  }
  function line(g,c=brass,r=.025){
    const m=mesh(g,rod,c,new V())
    return (a,b,f=1)=>{
      const direction=b.clone().sub(a)
      const len=direction.length()*f
      m.visible=len>.0001
      if(!m.visible)return
      m.scale.set(r,len,r)
      m.position.copy(a).lerp(b,f/2)
      m.quaternion.setFromUnitVectors(up,direction.normalize())
    }
  }
  mesh(scene,new T.BoxGeometry(80,.12,80),0xd9e1e9,new V(0,-.2,0))
  function board(w,h){
    const g=group()
    mesh(g,new RoundedBoxGeometry(.5*w+.08,.086,.5*h+.08,3,.03),0x6b8498,new V(0,-.073,0))
    for(let i=0;i<w*h;i++){
      const p=point([i%w,Math.floor(i/w)],w,h);p.y=-.018
      mesh(g,slab,slate,p)
    }
    return g
  }
  const walk=board(6,6),tree=board(3,5),room=board(6,6)
  const {grow,focus:target}=branching(tree,mesh,slab,ball,line,blue,brass,ivory)
  // Follow the measured segment only, from the first marker to its return.
  const route=layout.route.slice(2,21)
  const nodes=route.map((id,i)=>{
    const pos=point(layout.pos[id])
    const tile=mesh(walk,slab,ivory,pos)
    const pin=ball(walk,pos,.042,brass)
    const endpoint=i===0||i===route.length-1
    let ring
    if(endpoint){
      ring=mesh(walk,new T.TorusGeometry(.164,.019,12,56),brass,pos)
      ring.rotation.x=Math.PI/2
    }
    return {pos,tile,pin,ring}
  })
  const edges=nodes.slice(1).map(()=>line(walk,brass,.036))
  const axis=Array.from({length:16},()=>line(walk,blue,.014))
  const cursor=ball(walk,new V(),.104)
  const origin=ball(walk,new V(),.104)
  const marker=mesh(walk,new T.CylinderGeometry(.075,.075,.016,48),brass,new V(.25,.05,1.49))
  const ring=mesh(walk,new T.TorusGeometry(.11,.009,8,48),brass,marker.position)
  ring.rotation.x=Math.PI/2
  const entry=roomPlan.entry.map(i=>point(layout.pos[i]))
  const approach=roomPlan.approach.map(i=>point(layout.pos[i]))
  // Let the incoming floor recede into the board at the edge of this cutaway.
  const incoming=approach.map((p,i)=>mesh(room,slab,
    new T.Color(slate).lerp(new T.Color(ivory),ramp(i,-1,3)).getHex(),p))
  const pieces=entry.map((p,i)=>mesh(room,slab,i<2?ivory:0xe9bd70,p))
  const walls=[]
  for(let i=0;i<36;i++){
    const p=point([i%6,Math.floor(i/6)])
    if(entry.some(q=>q.equals(p))||approach.some(q=>q.equals(p)))continue
    const d=Math.min(...entry.map(q=>q.distanceTo(p)))
    if(d<.72)walls.push(mesh(room,new RoundedBoxGeometry(.49,.49,.49,3,.026),ivory,p))
  }
  // The door is the shared edge of the entry corridor and the first room tile.
  const threshold=entry[1].clone().lerp(entry[2],.5)
  const detail=group(room)
  function block(x,y,z,w,h,d,c=ivory,r=.008){
    return mesh(detail,new RoundedBoxGeometry(w,h,d,3,r),c,new V(x,y,z))
  }
  const gate=group(room)
  gate.position.set(threshold.x,.155,threshold.z)
  const arch=new T.Shape()
  arch.moveTo(-.25,0);arch.lineTo(-.25,.25)
  arch.absarc(0,.25,.25,Math.PI,0,true)
  arch.lineTo(.25,0);arch.lineTo(.206,0);arch.lineTo(.206,.25)
  arch.absarc(0,.25,.206,0,Math.PI,false)
  arch.lineTo(-.206,0);arch.closePath()
  mesh(gate,new T.ExtrudeGeometry(arch,{depth:.07,bevelSize:.004,bevelThickness:.004,
    bevelSegments:3,curveSegments:32}),brass,new V(0,0,-.035))
  for(const z of [-.47,.47])block(0,.157,z,.94,.003,.012,brass)
  for(const x of [-.47,.47])block(x,.157,0,.012,.003,.94,brass)
  block(0,.252,-.429,.884,.036,.14)
  block(0,.23,-.369,.84,.008,.01,brass)
  // Echo the urn seen in the niche and the actual lantern-lit shelf.
  const lathe=new T.LatheGeometry([[0,0],[.033,0],[.032,.019],[.056,.061],[.057,.081],
    [.023,.145],[.024,.162],[.032,.167],[.032,.178],[.022,.178],[.014,.134]]
    .map(([r,h])=>new T.Vector2(r,h)),48)
  for(const [x,s,c] of [[-.29,.68,ivory],[-.15,.88,brass],[.215,1.25,0x337c70],[.368,.61,ivory]]){
    mesh(detail,lathe,c,new V(x,.27,-.427)).scale.setScalar(s)
    const band=mesh(detail,new T.TorusGeometry(.056,.003,8,48),brass,new V(x,.27+.08*s,-.427))
    band.rotation.x=Math.PI/2
    band.scale.setScalar(s)
  }
  const thread=line(room,brass,.045)
  const guest=ball(room,entry[0],.092)
  const inside=new T.PerspectiveCamera(60,ctx.canvas.width/ctx.canvas.height,.008,100)
  const {width,height}=ctx.canvas
  function distance(t){
    const f=ramp(t,travel.begin,travel.end)
    const reveal=ramp(t,49.19,49.8)
    const metres=.5*(nodes.length-1)
    ctx.save();ctx.scale(width/1920,height/1080)
    ctx.globalAlpha=ramp(t,43.76,44.9)
    ctx.fillStyle='#885415';ctx.font='600 38px "Segoe UI",sans-serif'
    ctx.fillText('DISTANCE WALKED',118,398)
    ctx.font='600 136px "Segoe UI",sans-serif';ctx.fillStyle='#142f50'
    ctx.fillText((Math.floor(f*metres*10)/10).toFixed(1)+' m',110,552)
    ctx.globalAlpha=reveal
    ctx.font='600 53px "Segoe UI",sans-serif'
    ctx.fillText('Same physical tile.',118,648)
    for(const [p,title] of [[origin.position,'First visit'],[cursor.position,'Return']]){
      const q=p.clone().project(camera),x=960*(1+q.x),y=540*(1-q.y)
      ctx.strokeStyle='#245288';ctx.lineWidth=2.3
      ctx.beginPath();ctx.moveTo(x+32,y);ctx.lineTo(x+114,y);ctx.stroke()
      ctx.font='600 40px "Segoe UI",sans-serif';ctx.textAlign='left'
      ctx.lineWidth=7;ctx.strokeStyle='#edf4f9'
      const w=ctx.measureText(title).width
      ctx.fillStyle='#eff5fa';ctx.fillRect(x+114,y-32,w+34,64)
      ctx.fillStyle='#142f50';ctx.fillText(title,x+131,y+14)
    }
    ctx.restore()
  }
  function count(t){
    const level=levels.findLastIndex((_,i)=>t>=forkTime(i))
    if(level<0)return
    ctx.save();ctx.scale(width/1920,height/1080)
    const hold=1-ramp(t,60.07,60.45)
    ctx.globalAlpha=ramp(t,55.78,56.32)*hold
    ctx.fillStyle='#142f50';ctx.font='600 64px "Segoe UI",sans-serif'
    ctx.fillText(levels[level]+' routes',108,916)
    ctx.fillStyle='#885415';ctx.font='600 40px "Segoe UI",sans-serif'
    ctx.fillText('after '+(level+1)+(level?' choices':' choice'),110,977)
    ctx.textAlign='center'
    ctx.fillStyle='#314768';ctx.font='600 38px "Segoe UI",sans-serif'
    ctx.fillText('5 × 3 TILES',960,1010)
    ctx.globalAlpha=ramp(t,58.78,59.04)*hold
    ctx.fillStyle='#142f50';ctx.font='600 49px "Segoe UI",sans-serif';ctx.textAlign='right'
    ctx.fillText('Each route can',1810,914);ctx.fillText('branch again.',1810,976)
    ctx.restore()
  }
  function label(kicker,lines,alpha){
    ctx.save();ctx.scale(width/1920,height/1080);ctx.globalAlpha=alpha
    ctx.fillStyle='#885415';ctx.font='600 38px "Segoe UI",sans-serif'
    ctx.fillText(kicker,118,402)
    ctx.fillStyle='#142f50';ctx.font='600 68px "Segoe UI",sans-serif'
    lines.forEach((s,i)=>ctx.fillText(s,114,502+i*79))
    ctx.restore()
  }
  return function diagram(t,treeLayer=false){
    // Project the last gold segment and the entrance onto the same screen axis.
    const blend=ramp(t,60.61,60.98)
    if(blend>0&&blend<1&&!treeLayer){
      diagram(t,true)
      ctx.save()
      ctx.globalAlpha=blend
    }
    walk.visible=t<52.5
    tree.visible=!walk.visible&&(treeLayer||blend===0)
    room.visible=!walk.visible&&!tree.visible
    let pitch=.79,azimuth=.35,size=3.45,focus=.27,shift=.19,caption
    if(walk.visible){
      const tilt=ramp(t,43.16,46.6),lift=ramp(t,44.22,48.88)
      pitch=mix(1.476,.44,tilt)
      azimuth=-.53*ramp(t,43.16,45.68)+1.15*ramp(t,45.68,52.5)
      size=4.12+.78*lift;focus=.39+.87*lift;shift=.154*tilt
      const position=(nodes.length-1)*ramp(t,travel.begin,travel.end)
      nodes.forEach(({pos,tile,pin,ring},i)=>{
        const show=i===0?1:ramp(position,i-1.08,i-.17)
        pos.y=.103+2.32*ramp(i,1,17)*lift
        tile.position.copy(pos);tile.scale.setScalar(Math.max(.001,show))
        pin.position.copy(pos);pin.position.y+=.078
        pin.visible=tile.visible=show>.001
        if(ring){
          ring.position.copy(pin.position)
          ring.scale.setScalar(show*(1+.1*Math.sin(t*5)*ramp(t,48.7,49)))
          ring.visible=tile.visible
        }
      })
      edges.forEach((connect,i)=>connect(nodes[i].pin.position,nodes[i+1].pin.position,T.MathUtils.clamp(position-i,0,1)))
      const k=Math.min(nodes.length-2,Math.floor(position))
      cursor.position.copy(nodes[k].pin.position).lerp(nodes[k+1].pin.position,position-k)
      cursor.position.y+=.077
      origin.position.copy(nodes[0].pin.position);origin.position.y+=.077
      const high=nodes.at(-1).pin.position,low=nodes[0].pin.position
      axis.forEach((draw,i)=>{
        const p=high.clone().lerp(low,i/axis.length)
        const q=high.clone().lerp(low,(i+.54)/axis.length)
        draw(p,q,ramp(t,travel.end+.048*i,travel.end+.048*i+.09))
      })
    }else if(tree.visible){
      const sweep=ramp(t,53.42,56.6),spread=ramp(t,54.64,59.15)
      pitch=mix(1.05,.17,sweep)
      focus=.22+1.01*sweep+2.1*spread
      size=3.27+.86*sweep+5.84*spread
      shift=.18*(1-ramp(t,55,57.04))
      azimuth=-.15*sweep+.19*spread
      grow(t)
      caption=['5 × 3  ·  15 PHYSICAL TILES',['Two exits per','junction.'],ramp(t,52.5,52.9)*(1-ramp(t,55.25,56.08))]
    }else{
      const enter=ramp(t,62.75,65.08)
      const settle=ramp(t,60.88,61.97)
      size=mix(mix(3.43,4.01,settle),.66,enter)
      azimuth=.32*settle*(1-ramp(t,62,63.74))
      pitch=mix(mix(1.54,.99,settle),.026,enter)+.43*ramp(t,64.65,65.37)
      const trace=ramp(t,60.92,63.42)
      thread(entry[0].clone().lerp(entry[2],trace).setY(.17),entry[2].clone().setY(.17),1)
      shift=.19*(1-ramp(t,62.84,64.45))
      focus=mix(.27,.355,enter)
      pieces.forEach((m,i)=>m.scale.setScalar(.001+.999*ramp(t,60.4+i*.14,60.9+i*.14)))
      incoming.forEach(m=>m.scale.setScalar(.001+.999*ramp(t,60.48,60.94)))
      walls.forEach(m=>{
        m.scale.y=.001+ramp(t,61.12-.33*m.position.z,61.91-.33*m.position.z)
        m.position.y=.039+.245*m.scale.y
        m.visible=m.scale.y>.012
      })
      detail.scale.y=Math.max(.001,ramp(t,61.4,62.14))
      detail.position.y=.156*(1-detail.scale.y)
      detail.visible=detail.scale.y>.02
      gate.scale.y=Math.max(.001,ramp(t,61.18,61.97))
      guest.position.copy(entry[0]).lerp(entry[2],ramp(t,60.92,63.42)).setY(.25)
      guest.scale.setScalar(.092*(1-ramp(t,63.15,63.72)))
      guest.visible=t<63.72
      caption=['NEW EXAMPLE  ·  6 × 6 TILES',['A corridor','leads to a','2 × 2 room.'],ramp(t,60.85,61.24)*(1-ramp(t,62.93,63.32))]
    }
    const center=new V(0,focus,0).addScaledVector(new V(Math.cos(azimuth),0,-Math.sin(azimuth)),-shift*size*width/height)
    const dive=tree.visible?ramp(t,59.99,60.77):0
    if(dive){
      center.lerp(target.getPoint(.5),dive)
      size*=Math.pow(3.43*target.getLength()/size,dive)
      center.x-=.19*size*width/height*dive
      azimuth*=1-dive
      pitch*=1-dive
    }
    camera.position.setFromSphericalCoords(14,Math.PI/2-pitch,azimuth).add(center)
    camera.lookAt(center)
    if(dive)camera.rotateZ(-dive*Math.atan2(target.v2.x-target.v1.x,target.v2.y-target.v1.y))
    Object.assign(camera,{top:size/2,bottom:-size/2,left:-size*width/height/2,right:size*width/height/2})
    camera.updateProjectionMatrix()
    renderer.toneMapping=T.NoToneMapping
    let active=camera
    if(room.visible){
      // Start nearly orthographic, then pass from the model view to eye height.
      const enter=ramp(t,62.75,65.08)
      const match=1-ramp(t,60.88,61.97)
      center.x+=threshold.x*(enter+match)
      center.z+=entry[1].z*match
      inside.fov=mix(4,66,enter)
      const distance=size/(2*Math.tan(inside.fov*Math.PI/360))
      // The 4° establishing view puts the board over 50 m away. Keep the
      // near plane close to the board until we descend through the arch,
      // so the first millimetres of wall growth resolve above the tiles.
      inside.near=Math.max(.008,distance-5)
      inside.position.setFromSphericalCoords(distance,Math.PI/2-pitch,azimuth).add(center)
      inside.lookAt(center);inside.updateProjectionMatrix()
      active=inside
    }
    accumulate(scene,active,moveLight,samples)
    ctx.drawImage(renderer.domElement,0,0)
    if(room.visible&&t>64.46){
      // Reduce the model's ambient light around a narrowing pool of lantern light.
      const shade=ramp(t,64.46,65.22)
      const light=ctx.createRadialGradient(width*.56,height*.58,0,width*.56,height*.58,width*.58)
      light.addColorStop(0,'rgba(239,158,56,.19)')
      light.addColorStop(.4,'rgba(70,36,12,.62)')
      light.addColorStop(1,'rgba(9,12,17,.99)')
      ctx.save()
      ctx.globalAlpha*=shade
      ctx.fillStyle=light
      ctx.fillRect(0,0,width,height)
      ctx.restore()
    }
    if(caption)label(...caption)
    if(walk.visible)distance(t)
    if(tree.visible)count(t)
    if(blend>0&&blend<1&&!treeLayer)ctx.restore()
  }
}
