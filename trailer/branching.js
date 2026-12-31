import * as T from 'three'
import { ramp } from './take.js'
import { stem, arms, shapes, corridors } from './examples.json'
import { bursts, forkTime } from './edit.js'

const V=T.Vector3,up=new V(0,1,0)
const base=([x,y])=>new V((1-y)*.5,.161,(2-x)*.5)
const mix=T.MathUtils.lerp
// Elevation is diagram space. Keep sibling subtrees in separate angular
// intervals. The length and turns of a verified corridor inform its glyph.
function crown(u,r){
  const a=2.36*(u-.5)
  const wave=.065*Math.sin(13*a)+.038*Math.cos(23*a)+.018*Math.sin(38*a)
  const radius=r*(1+wave*r/7)
  return new V(1.13*radius*Math.sin(a),.17+radius*Math.cos(a),
    .15*radius*Math.sin(4*a)+.19*Math.sin(12*a))
}

export function branching(parent,mesh,slab,ball,line,blue,brass,ivory){
  const entry=stem.map(base),junction=entry.at(-1),forks=arms.map(base).reverse()
  for(const p of [...entry,...forks]){
    mesh(parent,slab,ivory,p.clone().setY(.097))
    ball(parent,p,.046,brass)
  }
  const runner=ball(parent,entry[0],.094)
  const approach=line(parent,brass,.036)
  const choices=forks.map(()=>line(parent,brass,.036))
  const paths=[]
  let prev=forks.map(p=>({p,finish:54.1}))
  // Screen order is reversed at the root because model x decreases with grid y.
  const selected=145
  for(const [depth,layer] of corridors.entries()){
    const points=[]
    for(let i=0;i<layer.length;i++){
      const index=i^(layer.length>>1)
      const route=shapes[layer[index]]
      const turns=route.match(/(.)\1*/g).length-1
      const seed=Math.sin((i+7)*31.7+depth*83.1)
      const u=(i+.5+.085*seed)/layer.length
      const radius=[1.06,2.1,3.04,3.92,4.7,5.42,6.08,6.68,7.13][depth]
      const end=crown(u,radius+.035*(route.length-4)+.065*seed)
      const {p:start,finish:ready}=prev[depth?i>>1:i]
      const continuation=depth===8
      const hero=!continuation&&i===(selected>>(7-depth))
      const at=Math.max(ready,(continuation?59.04:bursts[depth])+.11*seed)
      // The slowest tips arrive on the exact boundary used by the counter.
      const lead=hero ? .106 : .05*(1+seed)
      const finish=continuation?60.63+.14*seed:forkTime(depth)-(i===0?0:lead)
      const axis=new V(end.x,end.y-.17,0).normalize()
      const delta=end.clone().sub(start)
      const along=axis.clone().multiplyScalar(delta.dot(axis))
      const across=delta.clone().sub(along)
      // A recessed shoulder reads like a corridor even at intermediate scales.
      const elbow=turns ? .19+.08*seed : .045
      const p=start.clone().addScaledVector(along,elbow)
      const q=p.clone().addScaledVector(across,.94).addScaledVector(along,turns ? .12 : .36)
      const spline=new T.CurvePath()
      for(const [a,b] of [[start,p],[p,q],[q,end]])spline.add(new T.LineCurve3(a,b))
      const path={spline,at,finish,hero,depth,continuation,end}
      paths.push(path)
      points.push({p:end,finish})
    }
    prev=points
  }
  const focus=paths.find(p=>p.hero&&p.depth===7).spline.curves.at(-1)
  const ink=new T.Color(0x1446a0),light=new T.Color(0x317fbc),gold=new T.Color(0xf19b19)
  const links=new T.InstancedMesh(new T.BoxGeometry(2,1,2),new T.MeshStandardMaterial({roughness:.48}),paths.length*3)
  const dots=new T.InstancedMesh(new T.SphereGeometry(1,10,8),new T.MeshStandardMaterial({roughness:.35}),paths.length)
  for(const batch of [links,dots]){
    batch.frustumCulled=false
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    parent.add(batch)
  }
  const matrix=new T.Object3D(),color=new T.Color(),diff=new V(),tip=new V()
  function instance(batch,c){
    matrix.updateMatrix()
    batch.setMatrixAt(batch.count,matrix.matrix)
    batch.setColorAt(batch.count++,c)
  }
  function grow(t){
    const f=ramp(t,52.5,53.35)
    runner.position.copy(entry[0]).lerp(junction,f).setY(.224)
    approach(entry[0],junction,f)
    choices.forEach((draw,i)=>draw(junction,forks[i],ramp(t,53.3,54.1)))
    links.count=dots.count=0
    const dive=ramp(t,60,60.78)
    const isolate=ramp(t,60.39,60.74)
    for(const {spline,at,finish,hero,depth,continuation,end} of paths){
      const f=ramp(t,at,finish)
      if(!f)continue
      const hot=1-ramp(t,finish,finish+.34)
      const pulse=depth===7?Math.exp(-((t-58.82-.42*(end.x/15+.5))**2)/.022):0
      const width=(hero ? .054-.003*depth : .041-.0042*depth)*(hero?1:(1-dive))
      if(width<.0001)continue
      color.copy(ink).lerp(light,depth/9).lerp(gold,hero?1:hot*.26)
      let length=f*spline.getLength()
      for(const part of spline.curves){
        if(length<=.00001)break
        const segment=part.getLength()
        tip.copy(part.v1).lerp(part.v2,Math.min(1,length/segment))
        diff.subVectors(tip,part.v1)
        matrix.position.copy(part.v1).lerp(tip,.5)
        const radius=part===focus?mix(width,focus.getLength()*.044,isolate):width*(1-isolate)
        if(radius<.0001){length-=segment;continue}
        matrix.scale.set(radius,diff.length()+radius*.68,radius)
        matrix.quaternion.setFromUnitVectors(up,diff.normalize())
        instance(links,color)
        length-=segment
      }
      if(continuation)continue
      matrix.position.copy(tip)
      matrix.scale.setScalar((hero ? .087 : .083-.008*depth)*Math.min(1,3*f)*(1+.17*hot+.72*pulse)*(1-dive))
      instance(dots,color.copy(ink).lerp(gold,hero?1:Math.max(pulse,hot)).multiplyScalar(1+1.6*pulse))
    }
    for(const batch of [links,dots]){
      batch.instanceMatrix.needsUpdate=true
      if(batch.instanceColor)batch.instanceColor.needsUpdate=true
    }
  }
  return {grow,focus}
}
