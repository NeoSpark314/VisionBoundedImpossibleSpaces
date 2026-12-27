import { registerFloorKit } from "../core/registry.js";
import { ironGrateFloorKit } from "./ironGrateFloor.js";
import { cobbleFloorKit, flagstoneFloorKit } from "./stoneFloors.js";

export function registerBuiltinFloorKits(): void {
  registerFloorKit(flagstoneFloorKit);
  registerFloorKit(cobbleFloorKit);
  registerFloorKit(ironGrateFloorKit);
}
