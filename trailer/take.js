import { Quaternion, Euler, Vector3 } from 'three'
import layout from './layout.json'
import { gaze, lean, lamp, leftHand } from './performance.js'
import { createReplay } from '../web/apps/vr-game/src/development/replayRunner.ts'

export const fixed = {
  mode: 'course', width: 6, height: 6, origin: [0,0], start: layout.pos[0],
  load(session) { session.loadFixedLayout(layout, layout.route, layout.rooms) },
  fixtures({id, kind}) {
    const spans = id===23||id===24 ? {N:{kitId:'urn_gallery',index:24-id,length:2,spanSeed:114,isRoomWall:true}} : {}
    return { spans, decoration: {
      floorKit: kind === 'room' ? 'cobble' : 'flagstone', ceilingKit: 'timber_rafters',
      cornerStyle: 'stone_quoin', romanLabel: null, roomCornerPillar: false,
      wallKits: { N: id === 2 ? 'concave_niche' : 'irregular_stones',
        S: 'brick_cracked', E: 'timber_braced', W: 'irregular_stones' }
    }}
  },
  props({id}) {
    return id === 24 ? [{ id:'urn', role:'grabbable', propId:'clay_vase',
      variantSeed:15, localPos:[.08,.004,.05], localYaw:.7 }] : []
  }
}

export const hz = 120
export const smooth = x => (x = Math.min(1,Math.max(0,x)), x*x*(3-2*x))
export const ramp = (t,a,b) => smooth((t-a)/(b-a))
export const arrivals = [16,17.5,19,26,30,33,36,38,40,41.5,43,44.5,46,47.5,49,50.5,52,53.5,55,56.5,58,68,71,74]
export const starts = [16,17.5,24.5,28,31.5,35,37,39,40.5,41.5,43,44.5,46.5,47.5,49,50.5,52,54,55,56.5,66,69,72]
export function pose(t) {
  let i = arrivals.findLastIndex(time => time <= t)
  i = Math.max(0,i)
  const f = i === 23 ? 0 : ramp(t,starts[i],arrivals[i+1])
  const [a,b] = layout.pos[i], [c,d] = layout.pos[i+1]
  const x = a+(c-a)*f, y = b+(d-b)*f
  const glance = ramp(t,20,21)-ramp(t,22,23)
  const look = Math.PI/2*(glance-.75*(ramp(t,35,36)-ramp(t,36,37)))
  const yaw = look + Math.PI/2 * (-1+ramp(t,26,27.5)
    +ramp(t,39.7,40.6)+ramp(t,45.7,46.6)+ramp(t,53,54)+ramp(t,59,60.5)
    +.42*ramp(t,73,78)-.35*ramp(t,79,84))
  const pitch = -.09-.12*glance-.52*ramp(t,66,69)+.33*ramp(t,71,74)-.44*ramp(t,75,82)
  const offset=lean(t)
  return {x:x+2*offset.x,y:y-2*offset.z,...(t>=67.5?gaze(t):{yaw,pitch}),look,i,f,
    bob:.015*Math.sin(Math.PI*f)**2+offset.y}
}

export function clip() {
  const frames = []
  const origin=new Vector3(-.75,0,1.25)
  for(let tick=0;tick<=69*hz;tick++){
    const t = 16+tick/hz
    const {x,y,yaw,pitch,bob} = pose(t)
    const head = [(x-1)*.5,1.58+bob,-y*.5]
    const q = new Quaternion().setFromEuler(new Euler(pitch,yaw,0,'YXZ'))
    const aim = new Vector3(0,0,-1).applyQuaternion(q).toArray()
    const reach=.10+.14*ramp(t,65,68)-.14*ramp(t,72,74)
    const pos = [head[0]-reach*Math.sin(yaw)+.075*Math.cos(yaw),1.32+bob+.1*ramp(t,66,68)-.12*ramp(t,74,78),
      head[2]-reach*Math.cos(yaw)-.075*Math.sin(yaw)]
    if(t>=66){
      const [x,h,z]=lamp(t),blend=ramp(t,66,67.5)
      const target=[x-origin.x,h+bob,head[2]+z-lean(t).z]
      for(let j=0;j<3;j++)pos[j]+=(target[j]-pos[j])*blend
    }
    const left=leftHand(t,hz,origin)
    const wrist=t>=67.5?new Quaternion().setFromEuler(new Euler(-.22,.19,-.08,'YXZ')):q
    const right = {pos,quat:wrist.toArray(),aimDir:aim,linearVel:[0,0,0],
      gripDown:true,gripPressed:tick===0,gripReleased:false,
      triggerDown:false,triggerPressed:false,triggerReleased:false}
    frames.push({dt:1/hz,head,headQuat:q.toArray(),lamp:pos,right,left,
      ray:[head,aim],ui:[false,false,false],direct:[!!left,true],stick:[0,0]})
  }
  return {version:2,frames,events:[],perf:[],createdAt:'',fixture:{mode:'course',seed:42,
    width:6,height:6,tileSize:.5,origin:[0,0],startNodeId:0,tile:fixed.start}}
}

export const replay = renderer => createReplay(clip(), {renderer, textureSize:renderer?1024:128}, {fixed})
