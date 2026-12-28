/**
 * Declarative behavior registry for physical grabbable/throwable/breakable dungeon items.
 *
 * Adding a new throwable or breakable prop only requires adding a 6–10 line entry here
 * (plus registering its procedural generator under `src/generators/props/`). No switch
 * statements need editing across `WorldPropManager` or `PhysicsWorld`.
 */

export type ItemFoleyKind = "ceramic" | "glass" | "bone" | "stone" | "wood" | "metal";
export type ItemBreakEffect = "none" | "clay_vase_shards" | "potion_vapor_pop" | "wood_splinters";

export interface ItemBehaviorSpec {
  readonly propId: string;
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
  /** Optional range `[min, max]` of bonus gold coins spilled when broken. */
  readonly breakLootCoins?: readonly [number, number];
}

const REGISTRY = new Map<string, ItemBehaviorSpec>();

function registerBehavior(spec: ItemBehaviorSpec): void {
  REGISTRY.set(spec.propId, spec);
}

registerBehavior({
  propId: "clay_vase",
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
  propId: "potion_vial",
  massKg: 0.3,
  restitution: 0.18,
  friction: 0.62,
  breakImpulse: 0.42,
  breakSpeed: 1.75,
  breakEffect: "potion_vapor_pop",
  foley: "glass",
});

registerBehavior({
  propId: "crypt_skull",
  massKg: 0.55,
  restitution: 0.34,
  friction: 0.65,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "bone",
});

registerBehavior({
  propId: "secret_brick",
  massKg: 3.2,
  restitution: 0.08,
  friction: 0.82,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "stone",
});

registerBehavior({
  propId: "rubble_stone",
  massKg: 0.8,
  restitution: 0.22,
  friction: 0.78,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "stone",
});

for (const [size, massKg] of [["light", .18], ["medium", .55], ["heavy", 1.35]] as const) {
  registerBehavior({ propId: "block_" + size, massKg, restitution: .04, friction: .78,
    breakImpulse: null, breakSpeed: null, breakEffect: "none", foley: "wood" });
}

registerBehavior({
  propId: "small_crate",
  massKg: 1.1,
  restitution: 0.15,
  friction: 0.72,
  breakImpulse: 1.45,
  breakSpeed: 2.6,
  breakEffect: "wood_splinters",
  foley: "wood",
  breakLootCoins: [2, 4],
});

registerBehavior({
  propId: "dungeon_key",
  massKg: 0.2,
  restitution: 0.28,
  friction: 0.55,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "metal",
});

registerBehavior({
  propId: "crypt_relic",
  massKg: 0.9,
  restitution: 0.2,
  friction: 0.6,
  breakImpulse: null,
  breakSpeed: null,
  breakEffect: "none",
  foley: "metal",
});

export function getItemBehavior(propId: string): ItemBehaviorSpec | undefined {
  return REGISTRY.get(propId);
}

export function listItemBehaviors(): readonly ItemBehaviorSpec[] {
  return [...REGISTRY.values()];
}
