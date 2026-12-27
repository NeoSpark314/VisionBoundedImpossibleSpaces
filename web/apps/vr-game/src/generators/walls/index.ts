import { registerWallKit } from "../core/registry.js";
import { drainageVentKit, sconceWallKit, timberBracedKit } from "./featureWalls.js";
import { grandArchAlcoveKit, guildReliefWallKit } from "./multiTileWalls.js";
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
}
