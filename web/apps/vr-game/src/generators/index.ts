import { registerBuiltinCeilingKits } from "./ceilings/ceilingKits.js";
import { registerBuiltinFloorKits } from "./floors/index.js";
import { registerBuiltinProps } from "./props/index.js";
import { registerBuiltinWallKits } from "./walls/index.js";

let initialized = false;

/** Idempotently register all built-in procedural wall, floor, ceiling, and prop generators. */
export function ensureGeneratorsRegistered(): void {
  if (initialized) return;
  initialized = true;
  registerBuiltinWallKits();
  registerBuiltinFloorKits();
  registerBuiltinCeilingKits();
  registerBuiltinProps();
}
