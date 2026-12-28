import type { HandSide } from "../core/types.js";

export type Pulse = (strength: number, durationMs?: number) => void;

export function actuator(output: PropHapticCallbacks, side: HandSide): Pulse {
  return side === "left" ? output.pulseLeftHaptic : output.pulseRightHaptic;
}

export interface PropHapticCallbacks {
  readonly pulseLeftHaptic: (strength: number, durationMs?: number) => void;
  readonly pulseRightHaptic: (strength: number, durationMs?: number) => void;
}
