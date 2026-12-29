import { Vector3 } from "three";
import { gridToWorld } from "../core/types.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { liftLayout } from "./liftLayout.js";

/** Lift furniture and arrow use grid-local coordinates. The menu faces the grid in world space. */
export function lobbyLayout(director: DungeonDirector) {
  const {transform: tf, startTile, startNodeId, session} = director;
  const deck = liftLayout(director);
  const neighbor = session.getNeighbors(startNodeId)[0];
  const next = neighbor === undefined ? undefined : session.getNodes()[neighbor]?.tile;
  const arrow = next && Math.atan2(next[0] - startTile[0], next[1] - startTile[1]);
  const distance = Math.min(1.02, Math.max(.68, tf.height * tf.tileSize * .36));
  const yaw = tf.rotationYaw ?? 0;
  const target = new Vector3(tf.originOffsetX ?? 0, 1.4, tf.originOffsetZ ?? 0);
  return {
    deck, arrow, furnitureYaw: deck.wide ? deck.yaw : arrow ?? 0,
    seal: gridToWorld(startTile, {...tf, rotationYaw:0, originOffsetX:0, originOffsetZ:0}),
    target, menu: target.clone().sub(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(distance)),
  };
}

export function viewerMenu(head: Vector3, direction: Vector3) {
  const forward = direction.clone().setY(0);
  if (forward.lengthSq() < 1e-4) forward.set(0,0,-1);
  const target = head.clone().setY(Math.max(1.18, head.y - .12));
  return { target, menu: target.clone().addScaledVector(forward.normalize(), 1.05) };
}
