import { gridToWorld } from "../core/types.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

/** Only expand into cells actually assigned to the start room. The seal remains
 * on the first visit so starting the ride never changes the tracked pose. */
export function liftLayout(director: DungeonDirector) {
  const {startTile, transform:tf} = director;
  const room = director.session.getRooms().find(r => r.role === "start" &&
    r.width === 2 && r.height === 2 && r.nodeIds.includes(director.startNodeId));
  const tile = room ? [room.origin[0]+.5,room.origin[1]+.5] as const : startTile;
  const span = (room ? 2 : 1)*tf.tileSize;
  const center = gridToWorld(tile,tf);
  const local = gridToWorld(tile,{...tf,rotationYaw:0,originOffsetX:0,originOffsetZ:0});
  const yaw = room ? Math.atan2(tile[0]-startTile[0],tile[1]-startTile[1]) : 0;
  return {span,center,local,yaw,wide:!!room};
}
