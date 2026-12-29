import { bolt, brake, crank, gate, lever, pull } from "./controls.js";
import { fracture } from "./fracture.js";
import type { Mechanism } from "./mechanism.js";

import { trace } from "./trace.js";

const registered = { trace, bolt, brake, crank, gate, lever, pull, fracture } satisfies Record<string, Mechanism>;
export type MechanismKind = keyof typeof registered;
export const mechanisms: Readonly<Record<MechanismKind, Mechanism>> = registered;
