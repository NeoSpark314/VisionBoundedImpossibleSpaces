import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const ivory=0xf5f4f2, chalk=0xfdfbf6, putty=0xdedbd4, blue=0x216bec, brass=0xbb8b4e
const shapes=new Map(),finishes=new Map()
function part(parent,x=0,y=0,z=0){
  const g=new T.Group()
  parent.add(g)
  g.position.set(x,y,z)
  return g
}
function form(p,geo,c,x,y,z){
  if(!finishes.has(c)) finishes.set(c,new T.MeshStandardMaterial({
    color:c,roughness:c===0x102856?.22:c===blue?.46:.78,metalness:c===brass?.28:0,
    shadowSide:T.FrontSide
  }))
  const m=new T.Mesh(geo,finishes.get(c))
  m.position.set(x,y,z)
  m.castShadow=m.receiveShadow=true
  p.add(m)
  return m
}
function block(p,c,x,y,z,w,h,d,r=.012){
  const key=[w,h,d,r].join()
  if(!shapes.has(key))shapes.set(key,new RoundedBoxGeometry(w,h,d,4,r))
  return form(p,shapes.get(key),c,x,y,z)
}
const sphere=new T.SphereGeometry(1,48,32)
function egg(p,c,x,y,z,a,b,d){
  const m=form(p,sphere,c,x,y,z)
  m.scale.set(a,b,d)
  return m
}
function disc(p,c,x,y,z,r,h,top=r){
  return form(p,new T.CylinderGeometry(top,r,h,64),c,x,y,z)
}
// Smooth silhouettes from a section through the object. Each pair is height, radius.
function turned(p,c,x,y,z,section,depth=1){
  const points=new T.SplineCurve(section.map(([h,r])=>new T.Vector2(r,h))).getPoints(64)
  for(const point of points) point.x=Math.max(0,point.x)
  const m=form(p,new T.LatheGeometry(points,64),c,x,y,z)
  m.scale.z=depth
  return m
}
function limb(p,c,points,r){
  const curve=new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v)))
  form(p,new T.TubeGeometry(curve,24,r,24),c,0,0,0)
  for(const v of [points[0],points.at(-1)]) egg(p,c,...v,r,r,r)
}

export function buildPlayer(parent,style){
  const root=part(parent)
  const limbs=[]
  const floating=style==='float', human=style==='stride'
  const head=part(root,0,1.56,0)
  head.rotation.x=.075
  egg(head,blue,0,0,0,.151,.166,.152)
  // The white band and continuous dark lens carry gaze at the scale of the room.
  disc(head,ivory,0,.012,0,.157,.046)
  block(head,chalk,0,.008,.113,.355,.157,.171,.053)
  block(head,0x102856,0,.01,.163,.327,.13,.099,.048)
  for(const s of [-1,1]){
    disc(head,putty,.178*s,.009,.1,.027,.005).rotation.z=Math.PI/2
  }
  block(head,0x7ec5ff,-.065,.044,.213,.086,.005,.002,.001)
  let torso
  if(human){
    disc(root,blue,0,1.39,0,.087,.19)
    turned(root,blue,0,0,0,[[.75,0],[.8,.14],[.94,.174],[1.09,.16],[1.28,.208],[1.35,.17],[1.406,0]],.66)
  }else{
    torso=turned(root,blue,0,0,0,[[floating?.56:.823,0],[floating?.62:.831,.112],[.91,.182],[1.19,.218],[1.305,.191],[1.345,.117],[1.355,0]],.74)
  }
  for(const s of [-1,1]){
    let leg,foot
    if(!floating){
      leg=part(root,s*.096,.835,0)
      leg.rotation.z=s*.054
      leg.rotation.x=s*.113
      turned(leg,blue,0,0,0,[[-.795,0],[-.765,.055],[-.68,.066],[-.39,.077],[-.14,.086],[-.057,.077],[-.025,0]],.99)
      foot=block(root,blue,s*.138,.065,.048-s*.088,.163,.13,.272,.062)
    }
    const y=s===1?1.06:1.16,z=s===1?.31:.344
    if(human)limb(root,blue,[[s*.188,1.271,0],[s*.261,1.018,.027],[s*.246,.97,.103],[s*.21,y,z]],.064)
    const hand=part(root,s*(human?.21:.292),y,z)
    hand.rotation.z=-s*.32
    hand.rotation.x=-.35
    egg(hand,blue,0,0,0,.073,.093,.076)
    if(human)egg(hand,blue,-s*.052,.024,.016,.034,.052,.044)
    limbs.push({s,leg,foot,hand,y,z})
  }
  return {root,head,torso,limbs}
}

export function player(parent,style='arc'){
  return buildPlayer(parent,style).root
}

// Arc faces local +Z, while the replay camera faces -Z. Only the head follows
// a glance. Each foot stays on its own patch of floor while the other swings.
export function arcWalker(parent){
  const {root,head,torso,limbs}=buildPlayer(parent,'arc')
  const up=new T.Vector3(0,1,0),down=new T.Vector3(0,-1,0),ankle=new T.Vector3()
  return (pose,cutaway)=>{
    const {x,y,yaw,pitch,look,bob,f}=pose
    root.position.set((x-2.5)*.5,.002,(2.5-y)*.5)
    root.rotation.y=Math.PI+yaw-look
    head.rotation.set(-pitch,look,0,'YXZ')
    head.position.y=1.56+bob
    torso.position.y=bob
    for(const {s,foot,leg,hand,y:height,z} of limbs){
      // Step around the first corner one shoe at a time, keeping the other planted.
      const pivot=pose.i===3&&f===0
      const turn=pivot?1+yaw/(Math.PI/2):0
      const progress=T.MathUtils.clamp(2*(pivot?turn:f)-(s>0?1:0),0,1)
      const lift=.066*Math.sin(Math.PI*progress)**2
      const step=pivot?0:.5*(progress-f)
      const heading=pivot?(progress-turn)*Math.PI/2:0
      foot.rotation.y=heading
      foot.position.set(.138*s,.065+lift,.048+step).applyAxisAngle(up,heading)
      ankle.set(.138*s,.065+lift,step).applyAxisAngle(up,heading)
      leg.position.y=.835+bob
      ankle.sub(leg.position)
      leg.scale.y=ankle.length()/.775
      leg.quaternion.setFromUnitVectors(down,ankle.normalize())
      hand.position.set(s*(.292-.13*cutaway),height+bob,z-.28*step-.11*cutaway)
    }
  }
}

function sofa(p){
  const g=part(p,-.45,0,-2.14)
  for(const x of [-1.34,1.34])for(const z of [-.32,.32]) disc(g,0xb7aa91,x,.07,z,.043,.14)
  block(g,putty,0,.2,0,3.04,.21,.9,.085)
  block(g,putty,0,.567,-.371,3.04,.78,.205,.09)
  for(const s of [-1,1]){
    block(g,ivory,s*1.443,.467,.02,.205,.537,.914,.094)
    block(g,ivory,s*.663,.397,.077,1.314,.215,.787,.083)
    block(g,chalk,s*.664,.757,-.235,1.323,.578,.236,.106).rotation.x=-.18
    const cushion=part(g,s*1.045,.715,.028)
    cushion.rotation.set(-.3,-s*.32,-s*.16)
    block(cushion,s<0?0xc0cdd4:0xe4d9c7,0,0,0,.476,.485,.194,.093)
  }
}
function plant(p,x,z){
  const g=part(p,x,0,z)
  turned(g,ivory,0,0,0,[[0,0],[.01,.196],[.06,.22],[.46,.261],[.487,.258],[.49,.239],[.43,.231]])
  disc(g,0xcac5b9,0,.437,0,.235,.02)
  for(let i=0;i<11;i++){
    const a=2.4*i, h=.39+.057*(i%6), r=.14+.095*(i%4)
    const stalk=part(g,0,.44,0)
    stalk.rotation.y=a
    limb(stalk,0x9cafaa,[[0,0,0],[.23*r,h*.58,0],[.67*r,h,0]],.009)
    const leaf=turned(stalk,[0x99b3a9,0xb7c9bc,0xc8d7ce][i%3],r,h+.105,0,
      [[-.225,0],[-.17,.071],[-.06,.116],[.08,.109],[.225,.047],[.296,0]],.22)
    leaf.rotation.order='ZXY'
    leaf.rotation.z=-.42-r*1.25
    leaf.rotation.y=Math.PI/2+.24*Math.cos(a)
  }
}
function lamp(p){
  const g=part(p,1.48,0,-2.08)
  disc(g,putty,0,.028,0,.258,.056)
  disc(g,brass,0,.885,0,.014,1.71)
  turned(g,ivory,0,1.425,0,[[0,.315],[.006,.329],[.02,.329],[.389,.24],[.408,.231],[.411,.21],[.411,0]])
  disc(g,brass,0,1.841,0,.038,.023)
  disc(g,chalk,0,1.427,0,.318,.009)
}
function prints(p){
  for(const s of [-1,1]){
    const g=part(p,-.5+s*.435,1.737,-2.553)
    block(g,putty,0,0,0,.792,1.028,.051)
    block(g,chalk,0,0,.024,.758,.992,.018)
    const color=s===1?0x9bb5c3:0xdbcab0
    const y=-s*.117
    block(g,color,0,y,.034,.482,.321,.004,.001)
    disc(g,color,0,y+s*.159,.034,.241,.004).rotation.x=Math.PI/2
    disc(g,s===1?0xe7d2ab:0x9cb7bf,0,-s*.112,.039,.14,.006).rotation.x=Math.PI/2
  }
}
export function room(parent){
  const g=part(parent)
  block(g,ivory,0,-.106,0,6.32,.212,5.49,.066)
  block(g,ivory,0,1.266,-2.665,6.32,2.54,.158,.037)
  // The cutout admits real sky samples through the panes.
  for(const [low,high] of [[-2.715,-1.84],[.77,2.675]])
    block(g,ivory,-3.081,1.266,(low+high)/2,.16,2.54,high-low,.008)
  for(const [low,high] of [[0,.54],[2.332,2.536]])
    block(g,ivory,-3.081,(low+high)/2,-.535,.16,high-low,2.63,.008)
  block(g,chalk,0,.067,-2.569,6.01,.137,.04)
  block(g,chalk,-2.984,.067,0,.04,.137,5.29)
  // Tall opening with a deep sill and narrow mullions.
  const window=part(g,-2.975,1.438,-.534)
  for(const s of [-1,1]){
    block(window,ivory,0,0,s*1.323,.108,1.92,.082)
    block(window,ivory,0,s*.922,0,.108,.076,2.704)
  }
  const sky=block(window,0xf6faff,.063,0,0,.022,1.79,2.588)
  sky.material=new T.MeshBasicMaterial({color:0xf9fcff})
  sky.castShadow=false
  for(const i of [-1.5,-.5,.5,1.5])block(window,chalk,.079,0,i*.87,.097,1.842,.046)
  block(window,chalk,.093,.33,0,.067,.039,2.634)
  block(window,chalk,.083,-.943,0,.237,.066,2.817)
  sofa(g);plant(g,-2.344,1.288);lamp(g);prints(g)
  const table=part(g,-2.494,0,-1.89)
  disc(table,ivory,0,.25,0,.242,.5,.122)
  disc(table,chalk,0,.518,0,.327,.046)
  for(const s of [0,1])block(table,s?0xe6d6bc:0xb8c9cd,0,.567+s*.054,0,.31,.05,.22,.006).rotation.y=s*.23
  const mat=part(parent)
  block(mat,0x9caeb6,0,.014,0,3.09,.028,3.09,.014)
  const rug=block(mat,0xcddadd,0,.027,0,3.043,.018,3.043,.009)
  // Alternating thread pairs, mipmapped so the weave fades at room scale.
  const yarn=new Uint8Array(64*64*4)
  for(let y=0;y<64;y++)for(let x=0;x<64;x++){
    const over=(Math.floor(x/4)+Math.floor(y/4))%2
    const value=[218,251,255,237][(over?x:y)%4]
    yarn.set([value,value,value,255],4*(y*64+x))
  }
  const weave=new T.DataTexture(yarn,64,64)
  weave.wrapS=weave.wrapT=T.RepeatWrapping
  weave.repeat.set(18,18)
  weave.generateMipmaps=true
  weave.minFilter=T.LinearMipMapLinearFilter
  weave.magFilter=T.LinearFilter
  weave.needsUpdate=true
  rug.material.map=weave
  for(const s of [-1,1]){
    block(mat,brass,0,.036,s*1.49,2.99,.002,.011,0)
    block(mat,brass,s*1.49,.036,0,.011,.002,2.99,0)
  }
  const marker=disc(mat,brass,.25,.038,1.49,.047,.006)
  return {furniture:g,mat,marker}
}
