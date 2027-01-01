import { Group, Vector3 } from "three";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { ChainSystem } from "../src/world/chainSystem.js";
import { ContactSpace } from "../src/world/contactSpace.js";

/** Drive the real hanging links. The hand only controls the approach, pull and throw. */
export async function playChain(sound: SoundEngine, _strength: number, _pan: number,
  at: (time: number, play: () => void) => void, reverb: number) {
  const mats = new MaterialLibrary(undefined, 64), space = new ContactSpace();
  space.walls = [{ center: new Vector3(0, 0, -0.85), normal: new Vector3(0, 0, 1), half: 1 }];
  const physics = await PhysicsWorld.create();
  const chains = new ChainSystem(new Group(), mats, sound, space, physics);
  chains.hang("iron", 1, new Vector3(0.18, 2.3, -0.65), 9, 0);
  const head = new Vector3(0, 1.6, 0), forward = new Vector3(0, 0, -1);
  const haptics = { pulseLeftHaptic() {}, pulseRightHaptic() {} };
  sound.setDungeonAmbience(0.065);
  sound.setReverbLevel(reverb);
  const play = sound.playChainClank.bind(sound);
  let brushed = false, grabbed = false, taut = false, struck = false;
  let t = 0;
  sound.playChainClank = (...args) => {
    if (!args[4] || args[4].y >= 2.3) throw new Error("Missing moving link position");
    brushed ||= t < 2 && args[3] === "brush";
    grabbed ||= t === 3 && args[3] === "grab";
    taut ||= t > 3.5 && t < 5 && args[3] === "tug";
    struck ||= t > 6 && args[3] === "strike";
    play(...args);
  };
  let last = new Vector3();
  for (let frame = 1; frame < 10 * 72; frame++) at(frame / 72, () => {
    t = frame / 72;
    sound.setListener(head, forward);
    if (t >= 3 && t <= 6) {
      const pull = Math.min(1, Math.max(0, (t - 3.5) * 2));
      const swing = Math.min(1, Math.max(0, (t - 5) * 1.5));
      const pos = new Vector3(0.18 + 0.18 * pull, 1.32 - 0.12 * pull + 0.32 * swing,
        -0.65 + 0.42 * swing - Math.max(0, t - 5.85) ** 2 * 20);
      const hand = { pos, linearVel: pos.clone().sub(last).multiplyScalar(72), quat: null, aimDir: null,
        gripDown: t < 6, gripPressed: t === 3, gripReleased: t === 6,
        triggerDown: false, triggerPressed: false, triggerReleased: false };
      if (t === 3) {
        if (!chains.tryGrab(hand, haptics, "right")) throw new Error("Missed chain");
      } else chains.follow(hand);
      last = pos;
    }
    chains.update(1 / 72, t >= 0.8 && t <= 1.25 ? [{
      worldPos: new Vector3(0.18 + t - 1, 1.32, -0.565), worldVel: new Vector3(1, 0, 0),
      radius: 0.065, handSide: "right",
    }] : [], head, forward, haptics);
    if (frame === 9 * 72 && !(brushed && grabbed && taut && struck))
      throw new Error(`Incomplete chain gestures: brush=${brushed}, grab=${grabbed}, taut=${taut}, strike=${struck}`);
  });
  return () => { sound.playChainClank = play; chains.dispose(); physics.world.free(); mats.dispose(); };
}
