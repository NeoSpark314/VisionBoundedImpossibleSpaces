export interface PropHapticCallbacks {
  readonly pulseLeftHaptic: (strength: number, durationMs?: number) => void;
  readonly pulseRightHaptic: (strength: number, durationMs?: number) => void;
}
