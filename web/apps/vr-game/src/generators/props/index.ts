import { listItemBehaviors } from "./items.js";
import { registerPropGenerator } from "../core/registry.js";
// Hero props (polished)
import { elevatorPedestalPropSpec } from "./hero/elevatorPedestal.js";
import { lanternPropSpec } from "./hero/lantern.js";
// Interactive mechanisms (polished + locked-in placeholders)
import { alcoveShutterPropSpec } from "./interactive/alcoveShutter.js";
import { ceilingHandlePropSpec, moveHandlePropSpec, rotateHandlePropSpec } from "./interactive/floorHandles.js";
import { keyedDoorPropSpec } from "./interactive/keyedDoor.js";
import { portcullisGatePropSpec } from "./interactive/portcullisGate.js";
import { pressurePlatePropSpec } from "./interactive/pressurePlate.js";
import { pullChainPropSpec } from "./interactive/pullChain.js";
import { pushButtonPropSpec } from "./interactive/pushButton.js";
import { treasureChestPropSpec } from "./interactive/treasureChest.js";
import { woodCrankSpec } from "./interactive/woodCrank.js";
import { wallLeverPropSpec } from "./interactive/wallLever.js";
// Dynamic physics toys & breakables
import { hangingChainPropSpec } from "./dynamic/hangingChain.js";
// Collectibles
import { goldCoinPropSpec } from "./collectibles/goldCoin.js";
// Diegetic guidance, lore & sensory decor
import { cobwebPropSpec } from "./decor/cobweb.js";
import { drippingWaterPropSpec } from "./decor/drippingWater.js";
import { lorePlatePropSpec } from "./decor/lorePlate.js";
import { wayfinderTrimPropSpec } from "./decor/wayfinderTrim.js";

/**
 * Register all built-in procedural prop generators organized by behavioral archetype:
 * - `hero/`         — core player & focal props (lantern, elevatorPedestal)
 * - `interactive/`  — mechanisms & puzzles (pushButton, floorHandles, treasureChest, alcoveShutter,
 *                     wallLever, pullChain, portcullisGate, keyedDoor, secretBrick, pressurePlate)
 * - `dynamic/`      — breakable / throwable physics toys (hangingChain, clayVase, cryptSkull,
 *                     potionVial, rubbleStone, smallCrate)
 * - `collectibles/` — pickup items (goldCoin, dungeonKey, cryptRelic)
 * - `decor/`        — diegetic guidance, lore & ambient juice (lorePlate, wayfinderTrim,
 *                     drippingWater, cobweb)
 */
export function registerBuiltinProps(): void {
  // Hero
  registerPropGenerator(lanternPropSpec);
  registerPropGenerator(elevatorPedestalPropSpec);

  // Interactive
  registerPropGenerator(pushButtonPropSpec);
  registerPropGenerator(moveHandlePropSpec);
  registerPropGenerator(rotateHandlePropSpec);
  registerPropGenerator(ceilingHandlePropSpec);
  registerPropGenerator(treasureChestPropSpec);
  registerPropGenerator(alcoveShutterPropSpec);
  registerPropGenerator(wallLeverPropSpec);
  registerPropGenerator(woodCrankSpec);
  registerPropGenerator(pullChainPropSpec);
  registerPropGenerator(portcullisGatePropSpec);
  registerPropGenerator(keyedDoorPropSpec);
  registerPropGenerator(pressurePlatePropSpec);

  // Dynamic
  registerPropGenerator(hangingChainPropSpec);
  for (const {model} of listItemBehaviors()) registerPropGenerator(model);

  // Collectibles
  registerPropGenerator(goldCoinPropSpec);

  // Decor & Diegetic Guidance
  registerPropGenerator(lorePlatePropSpec);
  registerPropGenerator(wayfinderTrimPropSpec);
  registerPropGenerator(drippingWaterPropSpec);
  registerPropGenerator(cobwebPropSpec);
}
