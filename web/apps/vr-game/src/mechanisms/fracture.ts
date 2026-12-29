import type { Mechanism } from "./mechanism.js";

export const fracture: Mechanism = {
  hollow: true,
  cooldown: .23,
  begin(c) {
    const {x,y,z} = c.point;
    if (c.progress === 1 || Math.abs(x) > .115 || Math.abs(y) > .15 || z > .09) return;
    if (!c.triggerPressed && (c.desktop || c.normalSpeed > -.65)) return;
    const next = Math.min(1, c.progress + .5);
    c.sound.playBoneClatter(next);
    c.pulse(.55 + next * .35, 44);
    return next;
  },
};
