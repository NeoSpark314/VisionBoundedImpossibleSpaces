import { registerPropGenerator } from "../core/registry.js";
// Hero props (polished)
import { elevatorPedestalPropSpec } from "./hero/elevatorPedestal.js";
import { lanternPropSpec } from "./hero/lantern.js";
// Interactive mechanisms (polished + locked-in placeholders)
import { alcoveShutterPropSpec } from "./interactive/alcoveShutter.js";
import { moveHandlePropSpec, rotateHandlePropSpec } from "./interactive/floorHandles.js";
import { keyedDoorPropSpec } from "./interactive/keyedDoor.js";
import { portcullisGatePropSpec } from "./interactive/portcullisGate.js";
import { pressurePlatePropSpec } from "./interactive/pressurePlate.js";
import { pullChainPropSpec } from "./interactive/pullChain.js";
import { pushButtonPropSpec } from "./interactive/pushButton.js";
import { secretBrickPropSpec } from "./interactive/secretBrick.js";
import { treasureChestPropSpec } from "./interactive/treasureChest.js";
import { wallLeverPropSpec } from "./interactive/wallLever.js";
// Dynamic physics toys & breakables
import { clayVasePropSpec } from "./dynamic/clayVase.js";
import { cryptSkullPropSpec } from "./dynamic/cryptSkull.js";
import { hangingChainPropSpec } from "./dynamic/hangingChain.js";
import { potionVialPropSpec } from "./dynamic/potionVial.js";
import { rubbleStonePropSpec } from "./dynamic/rubbleStone.js";
import { smallCratePropSpec } from "./dynamic/smallCrate.js";
// Collectibles
import { cryptRelicPropSpec } from "./collectibles/cryptRelic.js";
import { dungeonKeyPropSpec } from "./collectibles/dungeonKey.js";
import { goldCoinPropSpec } from "./collectibles/goldCoin.js";
// Diegetic guidance, lore & sensory decor
import { chamberBrazierPropSpec } from "./decor/chamberBrazier.js";
import { cobwebPropSpec } from "./decor/cobweb.js";
import { drippingWaterPropSpec } from "./decor/drippingWater.js";
import { lorePlatePropSpec } from "./decor/lorePlate.js";
import { wallSconcePropSpec } from "./decor/wallSconce.js";
import { wayfinderTrimPropSpec } from "./decor/wayfinderTrim.js";

/**
 * Register all built-in procedural prop generators organized by behavioral archetype:
 * - `hero/`         — core player & focal props (lantern, elevatorPedestal)
 * - `interactive/`  — mechanisms & puzzles (pushButton, floorHandles, treasureChest, alcoveShutter,
 *                     wallLever, pullChain, portcullisGate, keyedDoor, secretBrick, pressurePlate)
 * - `dynamic/`      — breakable / throwable physics toys (hangingChain, clayVase, cryptSkull,
 *                     potionVial, rubbleStone, smallCrate)
 * - `collectibles/` — pickup items (goldCoin, dungeonKey, cryptRelic)
 * - `decor/`        — diegetic guidance, lore & ambient juice (lorePlate, wayfinderTrim, wallSconce,
 *                     drippingWater, cobweb, chamberBrazier)
 */
export function registerBuiltinProps(): void {
  // Hero
  registerPropGenerator(lanternPropSpec);
  registerPropGenerator(elevatorPedestalPropSpec);

  // Interactive
  registerPropGenerator(pushButtonPropSpec);
  registerPropGenerator(moveHandlePropSpec);
  registerPropGenerator(rotateHandlePropSpec);
  registerPropGenerator(treasureChestPropSpec);
  registerPropGenerator(alcoveShutterPropSpec);
  registerPropGenerator(wallLeverPropSpec);
  registerPropGenerator(pullChainPropSpec);
  registerPropGenerator(portcullisGatePropSpec);
  registerPropGenerator(keyedDoorPropSpec);
  registerPropGenerator(secretBrickPropSpec);
  registerPropGenerator(pressurePlatePropSpec);

  // Dynamic
  registerPropGenerator(hangingChainPropSpec);
  registerPropGenerator(clayVasePropSpec);
  registerPropGenerator(cryptSkullPropSpec);
  registerPropGenerator(potionVialPropSpec);
  registerPropGenerator(rubbleStonePropSpec);
  registerPropGenerator(smallCratePropSpec);

  // Collectibles
  registerPropGenerator(goldCoinPropSpec);
  registerPropGenerator(dungeonKeyPropSpec);
  registerPropGenerator(cryptRelicPropSpec);

  // Decor & Diegetic Guidance
  registerPropGenerator(lorePlatePropSpec);
  registerPropGenerator(wayfinderTrimPropSpec);
  registerPropGenerator(wallSconcePropSpec);
  registerPropGenerator(drippingWaterPropSpec);
  registerPropGenerator(cobwebPropSpec);
  registerPropGenerator(chamberBrazierPropSpec);
}
