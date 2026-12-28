import { registerWallKit, type WallKitSpec } from "../core/registry.js";
import { drainageVentKit, timberBracedKit } from "./featureWalls.js";
import { slidingBoltKit, looseStoneKit, fracturedCacheKit, winchGateKit } from "./exploration.js";
import { guildReliefWallKit } from "./multiTileWalls.js";
import { clearanceSlotKit, grandArchAlcoveKit, sluiceKit, urnGalleryKit } from "./vaultBays.js";
import { concaveNicheKit, romanPlaqueKit } from "./slotWalls.js";
import {
  brickCrackedKit,
  brickPlainKit,
  buttressWallKit,
  irregularStonesKit,
} from "./stoneWalls.js";

// A through-going brace, plaque or grille cannot be cut in half for a lever.
// Keep the backing and the planned slot, dropping only the competing feature.
function reserveMount(kit: WallKitSpec): WallKitSpec {
  return {
    ...kit,
    emit(ctx, batch, host) {
      const wall = ctx.slot && ctx.slot.kind !== "none" ? brickPlainKit : kit;
      wall.emit(ctx, batch, host);
    },
  };
}

export function registerBuiltinWallKits(): void {
  registerWallKit(brickPlainKit);
  registerWallKit(reserveMount(slidingBoltKit));
  registerWallKit(reserveMount(looseStoneKit));
  registerWallKit(reserveMount(fracturedCacheKit));
  registerWallKit(winchGateKit);
  registerWallKit(brickCrackedKit);
  registerWallKit(irregularStonesKit);
  registerWallKit(reserveMount(buttressWallKit));
  registerWallKit(reserveMount(drainageVentKit));
  registerWallKit(reserveMount(timberBracedKit));
  registerWallKit(concaveNicheKit);
  registerWallKit(clearanceSlotKit);
  registerWallKit(reserveMount(romanPlaqueKit));
  registerWallKit(grandArchAlcoveKit);
  registerWallKit(guildReliefWallKit);
  registerWallKit(sluiceKit);
  registerWallKit(urnGalleryKit);
}
