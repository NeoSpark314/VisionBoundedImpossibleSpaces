import { Vector3 } from "three";
import { gridToWorld } from "../core/types.js";
import type { DungeonDirector } from "../world/dungeonDirector.js";
import { liftLayout } from "./liftLayout.js";

/** Lift furniture uses grid-local coordinates. The menu faces the grid in world space. */
export function lobbyLayout(director: DungeonDirector) {
  const {transform: tf, startTile} = director;
  const deck = liftLayout(director);
  const startPosition = gridToWorld(startTile, {...tf, rotationYaw:0, originOffsetX:0, originOffsetZ:0});
  // Put both plinths beyond the nearest Z edge. The arm alone reaches over the deck.
  const {side} = deck;
  const edge = deck.local.z + side * (deck.span/2 + .236);
  const inward = Math.sign(deck.local.x - startPosition.x) || 1;
  const brakeX = startPosition.x - inward * (deck.wide ? .135 : .11);
  const tabletX = deck.local.x + inward * Math.max(.39, deck.span*.31);
  const facing = side > 0 ? Math.PI : 0;
  const distance = Math.min(1.02, Math.max(.68, tf.height * tf.tileSize * .36));
  const yaw = tf.rotationYaw ?? 0;
  const target = new Vector3(tf.originOffsetX ?? 0, 1.4, tf.originOffsetZ ?? 0);
  return {
    deck, startPosition,
    brake: {x:brakeX, z:edge, yaw:facing},
    tablet: {x:tabletX, z:edge, yaw:facing + side*inward*.4},
    target, menu: target.clone().sub(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(distance)),
  };
}

export function viewerMenu(head: Vector3, direction: Vector3) {
  const forward = direction.clone().setY(0);
  if (forward.lengthSq() < 1e-4) forward.set(0,0,-1);
  const target = head.clone().setY(Math.max(1.18, head.y - .12));
  return { target, menu: target.clone().addScaledVector(forward.normalize(), 1.05) };
}
