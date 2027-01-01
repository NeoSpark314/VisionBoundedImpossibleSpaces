import { Vector3 } from "three";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { STROKES } from "./perf/handwork.js";
import { place } from "./playHarness.js";

/** Drive the actual gear train, gate and Rapier contacts on the workshop's suspended audio clock. */
export async function playWorks(sound: SoundEngine, _strength: number, _pan: number,
  at: (time: number, play: () => void) => void, reverb: number, scene: "gameplay" | "tension" | "landing" | "lift_gate" = "gameplay") {
  const reverse = scene === "tension";
  const mats = new MaterialLibrary(undefined, 64);
  const room = await place(mats, "works", 5, undefined, sound);
  const crank = room.parts().find(part => part.kind === "gear_crank")!;
  const stroke = STROKES[crank.kind]!;
  const progress = room.director.mechanismProgress;
  for (const key of crank.needs ?? []) progress.set(key, 1);
  const head = room.center(), forward = crank.root.getWorldPosition(new Vector3()).sub(head);
  forward.setY(0).normalize();
  sound.setDungeonAmbience(0.065);
  sound.setReverbLevel(reverb);
  const floor = head.clone().addScaledVector(forward, 0.65).setY(0.05);
  // Script only the break triggers, at the same strength as BreakEffects.
  const second = scene === "lift_gate" ? 1 : reverse ? 9 : 7;
  let held = 0;
  const duration = scene === "landing" ? 10.5 : second + 8;
  for (let frame = 1; frame < duration * 72; frame++) at(frame / 72, () => {
    sound.setListener(head, forward);
    const t = frame / 72;
    if (scene === "gameplay" && t === 1) sound.playCeramicShatter(0.92, floor);
    if (scene === "gameplay" && t === 2) sound.playGlassPop(0.92, floor);
    // Slow take-up, wait under load, then wind back one second of the stroke by hand.
    const elapsed = t >= second ? t - second : reverse
      ? Math.min((t - 1) * 0.6, 2.4) - Math.max(0, t - 6) : t - 3;
    if (t >= second ? scene !== "landing" && elapsed <= stroke.seconds : elapsed >= 0 && t <= second - 1.5) {
      const local = new Vector3(...stroke.at(elapsed / stroke.seconds, crank));
      room.frame({ right: crank.root.localToWorld(local) });
    } else room.frame();
    const lifted = progress.get(crank.key) ?? 0;
    if (t === 5.5) held = lifted;
    if ((scene !== "lift_gate" && t === 5 && lifted < 0.2) || (t === second - 0.25 && lifted !== 0) || (t === second + 6 && lifted !== 1)
      || (reverse && t === 6 && Math.abs(held - lifted) > 0.01)
      || (reverse && t === 7 && !(lifted > 0 && lifted < held - 0.08)))
      throw new Error(`Gear train at ${t}s reached ${lifted}`);
  });
  return () => { room.dispose(); mats.dispose(); };
}
