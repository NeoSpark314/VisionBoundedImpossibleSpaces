import { SpaceSession } from '@vision-spaces/engine'
import { fixed, hz, replay, ramp } from './take.js'
import layout from './layout.json'

// The room model shows the return configuration, including the previous
// turn. The earlier eastbound corridor is closed at this point in the walk.
const chamber=layout.rooms[0].nodeIds
const firstRoom=layout.route.findIndex(id=>chamber.includes(id))
export const roomPlan={
  approach:layout.route.slice(firstRoom-9,firstRoom-2),
  entry:[...layout.route.slice(firstRoom-2,firstRoom),...chamber]
}

// Two waves at the brass marker. The closing wall seats before the niche opens.
export const swap={close:45.44,open:47.54,duration:.94,delay:.25}
export const lesson={outline:18.9,lower:23.06,stagger:.36}
export const wallStart=(y,solid)=>solid
  ?swap.close+(4-y)*swap.delay
  :swap.open+(3-y)*swap.delay

// Reconstruct only what the observer may change between successive sightings.
// Keep pauses and node changes locked to the guarded lantern, not the camera.
export async function trace(study=false) {
  const session = new SpaceSession({playArea:{width:6,height:6,blocked:[]},maxWinding:null})
  fixed.load(session)
  const sim = await replay()
  const visits = []
  try {
    for(const {nodeId,frames} of sim.steps()) {
      if(visits.at(-1)?.id !== nodeId) visits.push({id:nodeId,t:16+(frames-1)/hz})
    }
    const report = sim.report()
    if(report.offPathFrames || report.blackoutFrames || String(visits.map(v=>v.id))!==String(layout.route))
      throw Error('Replay diverged: '+JSON.stringify(report))
  } finally { sim.dispose() }
  const cells = Array.from({length:36},(_,k)=>({x:k%6,y:Math.floor(k/6),changes:[]}))
  for (const {id} of visits) {
    const s = session.getPhysicalSnapshot(id)
    const floor = new Set(s.visibleFloorTiles.map(String))
    for (const [x,y] of s.visibleBoxTiles) {
      const cell = cells[y*6+x], solid = +!floor.has([x,y].join())
      if(cell.last == null) cell.initial = solid
      else if(cell.solid !== solid) {
        const start = visits[cell.last+1].t, end = visits[id].t
        const at = x===0 ? (study?lesson.lower+(1-y)*lesson.stagger:41.62) : wallStart(y,solid)
        if(at<=start || at+swap.duration>=end) throw Error('Unsafe change at '+[x,y])
        cell.changes.push({at,solid})
      }
      Object.assign(cell,{last:id,solid})
    }
  }
  for(const cell of cells) {
    cell.height = t=>cell.changes.reduce((h,c)=>h+(c.solid-h)*ramp(t,c.at,c.at+swap.duration),cell.initial??1)
  }
  const active=t=>visits.findLast(v=>v.t<=t)?.id??0
  const boxes=visits.map(({id})=>session.getPhysicalSnapshot(id).visibleBoxTiles)
  const overlap=session.getPhysicalSnapshot(5,4).overlapTiles
  const step={at:visits[5].t,overlap,before:boxes[4],after:boxes[5]}
  return {cells,visits,active,step,protectedTiles:t=>boxes[active(t)]}
}
