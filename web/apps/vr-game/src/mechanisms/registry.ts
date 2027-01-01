import { balcony_door, bolt, brake, crank, gate, lever, pull, push, rising_gate } from "./controls.js";
import { clamp, lid } from "./chest.js";
import { fracture } from "./fracture.js";
import type { Mechanism } from "./mechanism.js";
import { trace } from "./trace.js";
import { axle, driven_gate, gear_crank, hoist, scale } from "./works.js";

const registered = { trace, bolt, brake, balcony_door, crank, gate, lever, pull, push, rising_gate, fracture, clamp, lid, hoist, gear_crank, axle, scale, driven_gate } satisfies Record<string, Mechanism>;
export type MechanismKind = keyof typeof registered;
export const mechanisms: Readonly<Record<MechanismKind, Mechanism>> = registered;
