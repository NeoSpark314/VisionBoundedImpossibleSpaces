import { listItemBehaviors } from "./items.js";
import { registerPropGenerator } from "../core/registry.js";
// Hero props
import { elevatorPedestalPropSpec } from "./hero/elevatorPedestal.js";
import { lanternPropSpec } from "./hero/lantern.js";
// Live interactive mechanisms & calibration handles
import { ceilingHandlePropSpec, moveHandlePropSpec, rotateHandlePropSpec } from "./interactive/floorHandles.js";
import { portcullisGatePropSpec } from "./interactive/portcullisGate.js";
import { barredGatePropSpec } from "./interactive/barredGate.js";
import { chainCurtainPropSpec } from "./interactive/chainCurtain.js";
import { oakChestPropSpec } from "./interactive/oakChest.js";
import { pushStonePropSpec } from "./interactive/pushStone.js";
import { woodCrankSpec } from "./interactive/woodCrank.js";
import { wallLeverPropSpec } from "./interactive/wallLever.js";
// Dynamic physics toys & breakables
import { hangingChainPropSpec } from "./dynamic/hangingChain.js";
import { oakBarrelPropSpec } from "./dynamic/oakBarrel.js";
// Collectibles & quarry slate lore
import { goldCoinPropSpec } from "./collectibles/goldCoin.js";
import { lorePlatePropSpec } from "./decor/lorePlate.js";

/**
 * Register all active built-in procedural prop generators:
 * - `hero/`         — core player & focal props (lantern, elevatorPedestal)
 * - `interactive/`  — live mechanisms & handles (floorHandles, wallLever, woodCrank, portcullisGate, secretBrick,
 *                     oakChest, pushStone, barredGate, chainCurtain)
 * - `dynamic/`      — breakable / throwable physics toys (hangingChain, oakBarrel, clayVase, cryptSkull,
 *                     potionVial, rubbleStone, heavyStone, smallCrate, weight blocks)
 * - `collectibles/` — gold coins & cut gems
 * - `decor/`        — quarry-native delver slate tablets (`lore_plate`)
 */
export function registerBuiltinProps(): void {
  // Hero
  registerPropGenerator(lanternPropSpec);
  registerPropGenerator(elevatorPedestalPropSpec);

  // Interactive
  registerPropGenerator(moveHandlePropSpec);
  registerPropGenerator(rotateHandlePropSpec);
  registerPropGenerator(ceilingHandlePropSpec);
  registerPropGenerator(wallLeverPropSpec);
  registerPropGenerator(woodCrankSpec);
  registerPropGenerator(portcullisGatePropSpec);
  registerPropGenerator(oakChestPropSpec);
  registerPropGenerator(pushStonePropSpec);
  registerPropGenerator(barredGatePropSpec);
  registerPropGenerator(chainCurtainPropSpec);

  // Dynamic
  registerPropGenerator(hangingChainPropSpec);
  registerPropGenerator(oakBarrelPropSpec);
  for (const {model} of listItemBehaviors()) registerPropGenerator(model);

  // Collectibles & Quarry Slate
  registerPropGenerator(goldCoinPropSpec);
  registerPropGenerator(lorePlatePropSpec);
}
