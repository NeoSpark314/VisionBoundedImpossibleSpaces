import { traceTablet, traceGauge } from "./tracePanel.js";
import { registerWallKit, type WallKitSpec } from "../core/registry.js";
import { drainageVentKit, timberBracedKit } from "./featureWalls.js";
import { slidingBoltKit, looseStoneKit, fracturedCacheKit, winchGateKit } from "./exploration.js";
import { guildReliefWallKit } from "./multiTileWalls.js";
import { clearanceSlotKit, grandArchAlcoveKit, sluiceKit, urnGalleryKit } from "./vaultBays.js";
import { concaveNicheKit, delverSlateKit, romanPlaqueKit } from "./slotWalls.js";
import { quarryWindowKit } from "./windowWalls.js";
import { cliffParapetKit } from "./balconyWalls.js";
import { depthLiftBrakeKit } from "./depthLiftWall.js";
import { pushStoneKit } from "./passageGate.js";
import { chainHoistKit, gateLeverKit, gearMachineKit, weighBasketKit, wheelLeverKit } from "./works.js";
import { wardenKit } from "./warden.js";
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
  registerWallKit({ ...brickPlainKit, passage: { order: 3, weight: 11 } });
  registerWallKit({ ...reserveMount(slidingBoltKit), passage: { order: 8, weight: 2 } });
  registerWallKit({ ...reserveMount(looseStoneKit), passage: { order: 6, weight: 8 } });
  registerWallKit({ ...reserveMount(fracturedCacheKit), passage: { order: 7, weight: 4 } });
  registerWallKit(winchGateKit);
  registerWallKit({ ...brickCrackedKit, passage: { order: 4, weight: 12 } });
  registerWallKit({ ...irregularStonesKit, passage: { order: 0, weight: 24 } });
  registerWallKit({ ...reserveMount(buttressWallKit), passage: { order: 2, weight: 13 } });
  registerWallKit({ ...reserveMount(drainageVentKit), passage: { order: 5, weight: 8 } });
  registerWallKit({ ...reserveMount(timberBracedKit), passage: { order: 1, weight: 18 } });
  registerWallKit(concaveNicheKit);
  registerWallKit(clearanceSlotKit);
  registerWallKit(reserveMount(romanPlaqueKit));
  registerWallKit(reserveMount(delverSlateKit));
  registerWallKit(grandArchAlcoveKit);
  registerWallKit(guildReliefWallKit);
  registerWallKit(sluiceKit);
  registerWallKit(urnGalleryKit);
  registerWallKit(reserveMount(traceTablet));
  registerWallKit(reserveMount(traceGauge));
  registerWallKit(reserveMount(quarryWindowKit));
  registerWallKit(reserveMount(cliffParapetKit));
  registerWallKit(reserveMount(depthLiftBrakeKit));
  registerWallKit(pushStoneKit);
  registerWallKit(chainHoistKit);
  registerWallKit(gearMachineKit);
  registerWallKit(weighBasketKit);
  registerWallKit(wardenKit);
  registerWallKit(wheelLeverKit);
  registerWallKit(gateLeverKit);
}
