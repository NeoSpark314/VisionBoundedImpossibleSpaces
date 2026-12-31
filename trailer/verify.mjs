import assert from 'node:assert/strict'
import { fixed, replay, hz, pose } from './take.js'
import layout from './layout.json'
import { SpaceSession } from '@vision-spaces/engine'
import { trace, swap, lesson, roomPlan } from './trace.js'
import { sourceTime, editTime, bursts, forkTime, travel } from './edit.js'
import { levels, corridors, shapes, arms } from './examples.json'
import { grip,release,impact } from './performance.js'
assert.equal(levels.length,bursts.length)
levels.forEach((count,i)=>{
  assert.equal(count,2**(i+1))
  assert.ok(bursts[i]>=52.5&&forkTime(i)<60.5)
})
assert.equal(levels.at(-1),256)
// The diagram reverses grid y for screen x. Keep left/right subtrees attached
// to the corresponding moves in the validated floor plan.
assert.ok(arms[0][1]<arms[1][1])
assert.equal(corridors.length,levels.length+1)
for(const [depth,layer] of corridors.entries()){
  assert.equal(layer.length,2**(depth+1))
  for(const id of layer)assert.match(shapes[id],/^[NESW]+$/)
}
assert.ok(forkTime(7)>=58.75&&forkTime(7)<59)
assert.equal(sourceTime(travel.begin),null)
assert.equal(sourceTime(travel.end),null)
for(let frame=0;frame<5400;frame++){
  const t=frame/60,source=sourceTime(t)
  if(t>=42.5&&t<65)assert.equal(source,null)
  else assert.ok(source!==null&&Math.abs(editTime(source)-t)<1e-8)
}
assert.equal(sourceTime(65),67.5)
assert.equal(sourceTime(82.5),85)
assert.deepEqual(layout.pos[2],layout.pos[20])
assert.equal(layout.route.slice(2,20).length*.5,9)
const session = new SpaceSession({playArea:{width:6,height:6,blocked:[]},maxWinding:null})
fixed.load(session)
assert.throws(()=>session.loadFixedLayout(layout,[1,20],[]))
assert.deepEqual(session.getTimeline(),layout.route)
assert.equal(session.getPhysicalSnapshot(5,4).overlapTiles.length,6)
// Match the room cutaway to the guard at the moment of return.
const displayed=new Set([...roomPlan.approach,...roomPlan.entry].map(id=>String(layout.pos[id])))
const returned=session.getPhysicalSnapshot(roomPlan.entry[0])
const floors=new Set(returned.visibleFloorTiles.map(String))
for(const tile of returned.visibleBoxTiles)assert.equal(displayed.has(String(tile)),floors.has(String(tile)))
assert.ok(displayed.has('2,0')&&!displayed.has('4,0'))
const {cells,visits,protectedTiles,step} = await trace()
const before=new Set(protectedTiles(step.at-1/hz).map(String))
const after=protectedTiles(step.at).map(String)
assert.equal(before.size,9)
assert.equal(after.length,9)
assert.deepEqual(step.overlap.map(String).sort(),after.filter(tile=>before.has(tile)).sort())
// Check every guarded interval intersecting a moving wall, including the end poses.
for(const cell of cells)for(const {at} of cell.changes){
  for(const [i,{t}] of visits.entries()){
    if(t>at+swap.duration||(visits[i+1]?.t??85)<=at)continue
    assert.ok(!protectedTiles(t).some(([x,y])=>x===cell.x&&y===cell.y))
  }
}
assert.equal(cells[4].height(swap.open),1)
assert.equal(cells[9].height(swap.open),1)
assert.equal(cells[9].height(49),0)
const study=await trace(true)
const finish=lesson.lower+lesson.stagger+swap.duration
assert.deepEqual(pose(lesson.lower),pose(finish))
const changed=study.cells.filter(c=>c.height(lesson.lower)!==c.height(finish))
assert.deepEqual(changed.map(c=>[c.x,c.y]),[[0,0],[0,1]])
for(let tick=Math.floor(lesson.lower*hz);tick<=Math.ceil(finish*hz);tick++){
  const time=tick/hz
  assert.deepEqual(pose(time),pose(lesson.lower))
  assert.ok(study.protectedTiles(time).every(([x])=>x!==0))
}
// The niche glance must leave the same clipped 3 × 2 box on the rug.
assert.equal(protectedTiles(21.52).length,6)
assert.deepEqual(protectedTiles(21.52),protectedTiles(23.5))
assert.equal(protectedTiles(29.98).length,9)
for (const {id,t} of visits) {
  const snap = session.getPhysicalSnapshot(id)
  assert.deepEqual(protectedTiles(t),snap.visibleBoxTiles)
  const floor = new Set(snap.visibleFloorTiles.map(String))
  for (const [x,y] of snap.visibleBoxTiles) {
    const h = cells[y*6+x].height
    const end = visits[id+1]?.t ?? 85
    for (const at of [t,end-.0001]) assert.equal(h(at),Number(!floor.has([x,y].join())))
  }
}
const take = await replay()
try {
  const transitions = []
  let urn,shatter,following=0
  for (const {nodeId,frames,input} of take.steps()) {
    if (transitions.at(-1)?.id !== nodeId) transitions.push({id:nodeId,t:16+(frames-1)/hz})
    const time=16+(frames-1)/hz
    if(time<67.5)continue
    assert.equal(take.carry.owner,'right')
    if(time===74){
      urn=take.scene.getObjectsByProperty('name','prop_shelf_urn')
        .find(m=>m.position.x>0&&m.position.y>1.3)
      assert.ok(urn)
    }
    if(time>=grip&&time<release){
      assert.ok(input.leftHand.gripDown)
      if(time>=77.5){
        // Check the solved prop, not just the input: it must follow the hand clear of the shelf.
        assert.ok(urn.position.z>-.43&&urn.position.distanceTo(input.leftHand.pos)<.21)
        following++
      }
    }
    if(time===release)assert.ok(input.leftHand.gripReleased)
    if(time>=release&&!shatter&&take.report().brokenProps)shatter=time
  }
  const r = take.report()
  assert.ok(following>=2*hz)
  assert.equal(shatter,impact)
  assert.equal(r.brokenProps,1)
  assert.equal(urn.parent,null)
  assert.equal(editTime(impact),78.75)
  console.log(r)
  assert.deepEqual(transitions,visits)
  assert.deepEqual(transitions.map(v=>v.id),layout.route)
  assert.equal(r.offPathFrames+r.blackoutFrames,0)
  assert.equal(take.carry.owner,'right')
} finally { take.dispose() }
