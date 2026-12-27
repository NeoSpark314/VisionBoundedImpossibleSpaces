import { registerWallKit } from "../core/registry.js";
import { drainageVentKit, sconceWallKit, timberBracedKit } from "./featureWalls.js";
import { guildReliefWallKit } from "./multiTileWalls.js";
import { grandArchAlcoveKit, sluiceKit, urnGalleryKit } from "./vaultBays.js";
import { concaveNicheKit, romanPlaqueKit } from "./slotWalls.js";
import {
  brickCrackedKit,
  brickPlainKit,
  buttressWallKit,
  irregularStonesKit,
} from "./stoneWalls.js";

export function registerBuiltinWallKits(): void {
  registerWallKit(brickPlainKit);
  registerWallKit(sconceWallKit);
  registerWallKit(brickCrackedKit);
  registerWallKit(irregularStonesKit);
  registerWallKit(buttressWallKit);
  registerWallKit(drainageVentKit);
  registerWallKit(timberBracedKit);
  registerWallKit(concaveNicheKit);
  registerWallKit(romanPlaqueKit);
  registerWallKit(grandArchAlcoveKit);
  registerWallKit(guildReliefWallKit);
  registerWallKit(sluiceKit);
  registerWallKit(urnGalleryKit);
}
