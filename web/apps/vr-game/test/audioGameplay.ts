import { Vector3 } from "three";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { STROKES } from "./perf/handwork.js";
import { place } from "./playHarness.js";

/** Drive the actual gear train, gate and Rapier contacts on the workshop's suspended audio clock. */
export async function playWorks(sound: SoundEngine, _strength: number, _pan: number,
  at: (time: number, play: () => void) => void, reverb: number) {
  const mats = new MaterialLibrary(undefined, 64);
  const room = await place(mats, "works", 5, undefined, sound);
  const crank = room.parts().find(part => part.kind === "gear_crank")!;
  const stroke = STROKES[crank.kind]!;
  const progress = room.director.mechanismProgress;
  for (const key of crank.needs ?? []) progress.set(key, 1);
  const head = room.center(), forward = crank.root.getWorldPosition(new Vector3()).sub(head);
  forward.setY(0).normalize();
  sound.setListener(head, forward);
  sound.setDungeonAmbience(0.065);
  sound.setReverbLevel(reverb);
  const floor = head.clone().addScaledVector(forward, 0.65).setY(0.05);
  // Script only the break triggers, at the same strength as BreakEffects.
  for (let frame = 1; frame < 15 * 72; frame++) at(frame / 72, () => {
    const t = frame / 72;
    if (t === 1) sound.playCeramicShatter(0.92, floor);
    if (t === 2) sound.playGlassPop(0.92, floor);
    const elapsed = t < 7 ? t - 3 : t - 7;
    if (elapsed >= 0 && elapsed <= (t < 7 ? 2.5 : stroke.seconds)) {
      const local = new Vector3(...stroke.at(elapsed / stroke.seconds, crank));
      room.frame({ right: crank.root.localToWorld(local) });
    } else room.frame();
    const lifted = progress.get(crank.key) ?? 0;
    if ((t === 5 && lifted < 0.2) || (t === 6.75 && lifted !== 0) || (t === 13 && lifted !== 1))
      throw new Error(`Gear train at ${t}s reached ${lifted}`);
  });
  return () => { room.dispose(); mats.dispose(); };
}
