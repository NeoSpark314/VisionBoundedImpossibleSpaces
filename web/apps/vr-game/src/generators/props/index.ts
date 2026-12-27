import { registerPropGenerator } from "../core/registry.js";
import { elevatorPedestalPropSpec } from "./hero/elevatorPedestal.js";
import { lanternPropSpec } from "./hero/lantern.js";
import { moveHandlePropSpec, rotateHandlePropSpec } from "./interactive/floorHandles.js";
import { pushButtonPropSpec } from "./interactive/pushButton.js";

/**
 * Register all built-in procedural prop generators organized by behavioral archetype:
 * - `hero/`         — core player & focal props (lantern, elevatorPedestal)
 * - `interactive/`  — mechanisms & puzzles (pushButton, floorHandles; future: wallLever, keyedDoor, chest, pressurePlate)
 * - `dynamic/`      — future breakable / throwable physics toys (vase, skull, stone, crate)
 * - `collectibles/` — future pickup items (coin, key, relic)
 * - `decor/`        — future static ambient dressing (wallSconce, alcoveCandle, chainCluster)
 */
export function registerBuiltinProps(): void {
  registerPropGenerator(lanternPropSpec);
  registerPropGenerator(elevatorPedestalPropSpec);
  registerPropGenerator(pushButtonPropSpec);
  registerPropGenerator(moveHandlePropSpec);
  registerPropGenerator(rotateHandlePropSpec);
}
