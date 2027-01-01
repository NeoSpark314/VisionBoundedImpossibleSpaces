import { expect, it } from "vitest";
import { auditWav, encodeWavStereo16 } from "./audioWav.js";

const cues = [{ id: "first", frames: 2 }, { id: "second", frames: 2 }];
const encode = (sample: number) => encodeWavStereo16(
  Float32Array.of(0.5, 0, 0, 0, 0, 0),
  Float32Array.of(0, 0, 0, 0, sample, 0), 48000
);

it("checks each cue across both channels and skips inter-cue gaps", () => {
  expect(auditWav(encode(-0.75), cues, 1)).toBe(0.75);
  expect(() => auditWav(encode(0.000001), cues, 1)).toThrow("second is silent");
  expect(() => auditWav(encode(0.5).slice(0, -4), cues, 1)).toThrow("incomplete");
});

it.each([-1.1, 1.1])("rejects saturated PCM from a sample at %s", sample => {
  expect(() => auditWav(encode(sample), cues, 1)).toThrow("second clips");
});
