import * as THREE from "three";
import { worldToTile } from "../core/types.js";
import type { ContactSpace } from "./contactSpace.js";
import type { DungeonDirector } from "./dungeonDirector.js";
import type { LiveItems } from "./liveItems.js";
import type { LiveGrabbable } from "./propHand.js";

const MOVED_METERS = 0.05, MOVED_RADIANS = 0.2;
/** Anything below the floor is lost, so it returns to its planned place instead. */
const LOST_BELOW = -0.3;

/**
 * Keeps every loose item with the visit it physically lies in, so it stays for as
 * long as that floor does and is found again where it was left.
 */
export class ItemHomes {
  private readonly nodes = new Map<string, number>();
  private readonly com = new THREE.Vector3();

  constructor(private readonly items: LiveItems, private readonly space: ContactSpace) {}

  /** Adopt the mounted visits. Call `track` first while the previous ones still apply. */
  sync(director: DungeonDirector, activeNodeId: number) {
    this.nodes.clear();
    for (const { tile, virtualNodeId } of director.getVisibleWorld(activeNodeId).cells)
      if (virtualNodeId !== null) this.nodes.set(tile.join(), virtualNodeId);
  }

  track(director: DungeonDirector) {
    for (const item of this.items.byId.values()) this.trackItem(item, director);
  }

  trackItem(item: LiveGrabbable, director: DungeonDirector) {
    if (item.shelfNormal) return;
    // A recess reaches behind its wall, into a tile that is empty now and may be another visit later.
    const mouth = this.space.mouth(this.com.copy(item.body.worldCom()));
    if (mouth) {
      item.ownerNodeId = mouth.nodeId;
      return;
    }
    const tile = worldToTile(this.com, director.transform)?.tile;
    item.ownerNodeId = (tile && this.nodes.get(tile.join())) ?? item.ownerNodeId;
  }

  /** Remember a departing item if someone moved it. */
  save(item: LiveGrabbable, director: DungeonDirector) {
    const p = item.body.translation(), q = item.body.rotation();
    const taken = director.getNodeState(item.originNode).takenIds;
    if (p.y < LOST_BELOW) {
      delete taken[item.id];
      return;
    }
    const { position, quaternion } = item.spawnPose;
    if (!taken[item.id] && ((item.shelfNormal && item.shelfOrigin) || (item.ownerNodeId === item.originNode &&
        position.distanceTo(p) < MOVED_METERS &&
        quaternion.angleTo(new THREE.Quaternion().copy(q)) < MOVED_RADIANS))) return;
    taken[item.id] = true;
    director.getNodeState(item.ownerNodeId).leftItems.push({
      id: item.id, propId: item.propId, variantSeed: item.variantSeed,
      originNode: item.originNode, urn: item.urn,
      position: [p.x, p.y, p.z], quaternion: [q.x, q.y, q.z, q.w],
    });
  }

  restore(nodeId: number, director: DungeonDirector) {
    const left = director.getNodeState(nodeId).leftItems;
    for (const item of left.splice(0)) this.items.restore(item, nodeId);
  }
}
