import { secretBrickPropSpec } from "./interactive/secretBrick.js";
import { clayVasePropSpec } from "./dynamic/clayVase.js";
import { cryptSkullPropSpec } from "./dynamic/cryptSkull.js";
import { potionVialPropSpec } from "./dynamic/potionVial.js";
import { rubbleStonePropSpec } from "./dynamic/rubbleStone.js";
import { heavyStonePropSpec } from "./dynamic/heavyStone.js";
import { blockSpecs, smallCratePropSpec } from "./dynamic/smallCrate.js";
import { oakBarrelPropSpec } from "./dynamic/oakBarrel.js";
import { CHALK, chalkStubPropSpec, ironKeyPropSpec, ironWeightPropSpec, KEY, oakGearPropSpec } from "./dynamic/worksParts.js";
import type { PropGeneratorSpec } from "../core/registry.js";

export type ItemFoleyKind = "ceramic" | "glass" | "bone" | "stone" | "wood" | "metal";
export type ItemBreakEffect = "none" | "clay_vase_shards" | "potion_vapor_pop" | "wood_splinters";

export interface ItemBehaviorSpec {
  readonly model: Omit<PropGeneratorSpec, "requiredSockets"> & { readonly requiredSockets: readonly string[] };
  /** Real SI mass in kg used by Rapier dynamic rigidbody. */
  readonly massKg: number;
  readonly restitution: number;
  readonly friction: number;
  /** Impact impulse (N·s) above which the item shatters/pops (null = unbreakable). */
  readonly breakImpulse: number | null;
  /** Pre/post impact speed fallback (m/s) for shatter detection. */
  readonly breakSpeed: number | null;
  readonly breakEffect: ItemBreakEffect;
  readonly foley: ItemFoleyKind;
  /** Small enough for the hook under the lantern. */
  readonly hangs?: boolean;
  /** A tool points forward out of the fist. `at` is where the fist holds it, `axis` where it points, both from its base. */
  readonly tool?: { readonly at: readonly [number, number, number]; readonly axis: readonly [number, number, number] };
  /** Optional range `[min, max]` of bonus gold coins spilled when broken. */
  readonly breakLootCoins?: readonly [number, number];
}

const REGISTRY = new Map<string, ItemBehaviorSpec>();

function registerBehavior(spec: ItemBehaviorSpec): void {
  if (REGISTRY.has(spec.model.id)) throw new Error("Duplicate item " + spec.model.id);
  REGISTRY.set(spec.model.id, spec);
}

registerBehavior({
  model: clayVasePropSpec,
  massKg: 0.65,
  restitution: 0.16,
  friction: 0.68,
  breakImpulse: 0.85,
  breakSpeed: 2.0,
  breakEffect: "clay_vase_shards",
  foley: "ceramic",
  breakLootCoins: [2, 3],
});

registerBehavior({
  model: potionVialPropSpec,
  massKg: 0.3,
  restitution: 0.18,
  friction: 0.62,
  breakImpulse: 0.42,
  breakSpeed: 1.75,
  breakEffect: "potion_vapor_pop",
  foley: "glass",
});

registerBehavior({
  model: cryptSkullPropSpec,
  massKg: 0.55,
  restitution: 0.34,
  friction: 0.65,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "bone",
});

registerBehavior({
  model: secretBrickPropSpec,
  massKg: 3.2,
  restitution: 0.08,
  friction: 0.82,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "stone",
});

registerBehavior({
  model: rubbleStonePropSpec,
  massKg: 0.8,
  restitution: 0.22,
  friction: 0.78,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "stone",
});

registerBehavior({
  model: heavyStonePropSpec,
  massKg: 7.4,
  restitution: 0.05,
  friction: 0.55,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "stone",
});

// One hand can tip or drag it, two can just lift it.
registerBehavior({
  model: oakBarrelPropSpec,
  massKg: 9,
  restitution: 0.04,
  friction: 0.5,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "wood",
});

registerBehavior({
  model: oakGearPropSpec, massKg: 2.2, restitution: 0.08, friction: 0.7,
  breakImpulse: null, breakSpeed: null, breakEffect: "none", foley: "wood", hangs: true,
});

registerBehavior({
  model: ironWeightPropSpec, massKg: 3.5, restitution: 0.03, friction: 0.8,
  breakImpulse: null, breakSpeed: null, breakEffect: "none", foley: "metal", hangs: true,
});

registerBehavior({
  model: ironKeyPropSpec, massKg: 0.45, restitution: 0.1, friction: 0.7,
  breakImpulse: null, breakSpeed: null, breakEffect: "none", foley: "metal", hangs: true,
  tool: { at: [KEY.bow, KEY.flat, 0], axis: [1, 0, 0] },
});

registerBehavior({
  model: chalkStubPropSpec, massKg: 0.12, restitution: 0.1, friction: 0.12,
  breakImpulse: null, breakSpeed: null, breakEffect: "none", foley: "stone", hangs: true,
  tool: { at: [-0.018, CHALK.radius, 0], axis: [1, 0, 0] },
});

for (const model of blockSpecs) {
  const masses: Record<string, number> = { block_light: .18, block_medium: .55, block_heavy: 1.35 };
  registerBehavior({ model, massKg: masses[model.id]!, restitution: .04, friction: .78,
    breakImpulse: null, breakSpeed: null, breakEffect: "none", foley: "wood" });
}

registerBehavior({
  model: smallCratePropSpec,
  massKg: 1.1,
  restitution: 0.15,
  friction: 0.72,
  breakImpulse: 1.45,
  breakSpeed: 2.6,
  breakEffect: "wood_splinters",
  foley: "wood",
  breakLootCoins: [2, 4],
});

export function getItemBehavior(propId: string): ItemBehaviorSpec | undefined {
  return REGISTRY.get(propId);
}

export function listItemBehaviors(): readonly ItemBehaviorSpec[] {
  return [...REGISTRY.values()];
}
