import { gridToWorld } from "../core/types.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";

/** Only expand into cells actually assigned to the start room. The starting position remains
 * on the first visit so starting the ride never changes the tracked pose. */
export function liftLayout(director: DungeonDirector) {
  const {startTile, transform:tf} = director;
  const room = director.liftRoom;
  const tile = room ? [room.origin[0]+.5,room.origin[1]+.5] as const : startTile;
  const span = (room ? 2 : 1)*tf.tileSize;
  const center = gridToWorld(tile,tf);
  const local = gridToWorld(tile,{...tf,rotationYaw:0,originOffsetX:0,originOffsetZ:0});
  // Place the lamp in front of the player facing the brake. Stay clear of
  // the shaft wall and within the first visit's horizontal fog clamp.
  const side = Math.sign(tile[1]-startTile[1]) || Math.sign(local.z) || 1;
  const lamp = gridToWorld([
    startTile[0]+(tile[0]-startTile[0])*.84,
    startTile[1]-side*.22,
  ],tf,.115);
  return {span,center,local,side,lamp,wide:!!room};
}
