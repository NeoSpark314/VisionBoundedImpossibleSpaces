import { Group, MathUtils, Mesh, type BufferAttribute } from "three";

/** Something round that a chain cannot pass through, in the frame of the machine. */
export interface ChainPress { x: number; y: number; z: number; radius: number; speed: number; side?: string }

/** Where the chain hangs and how far it can give way, in the frame of the machine. */
export interface SlackChainSpec {
  /** Holds the links, drawn straight. It may slide along y. */
  readonly links: Group;
  readonly x: number;
  readonly z: number;
  /** Both ends are held fast. They may move along y. */
  top(): number;
  bottom(): number;
  /** Height of the frame of `links`. */
  shift(): number;
  /** The stone behind and beside it. */
  readonly back: number;
  readonly half: number;
}

const NODES = 17, LINK = 0.02;
/** How fast a bend runs along the chain, and how soon it comes to rest. */
const WAVE = 2.4, CALM = 2.6;

/** How far a fist can pull the chain aside, `ends` away from the nearest fixed end. */
export const giveAt = (ends: number) => MathUtils.clamp(ends * 0.5, 0, 0.06);

/**
 * A loaded chain between two fixed ends. Whatever touches it bends it sideways, and it swings back. The machine never
 * asks it anything, so it cannot jam. It costs nothing while it hangs still.
 */
export class SlackChain {
  private readonly at = new Float32Array(NODES * 2);
  private readonly before = new Float32Array(NODES * 2);
  private readonly meshes: { attribute: BufferAttribute; straight: Float32Array }[] = [];
  private awake = false;
  /** What touched it hardest in the last update. */
  touchedBy?: ChainPress;

  get x() { return this.spec.x; }
  get z() { return this.spec.z; }
  /** Height halfway between its ends. */
  get middle() { return (this.spec.top() + this.spec.bottom()) / 2; }

  constructor(private readonly spec: SlackChainSpec) {
    spec.links.traverse(node => {
      if (!(node instanceof Mesh)) return;
      const attribute = node.geometry.getAttribute("position") as BufferAttribute;
      this.meshes.push({ attribute, straight: Float32Array.from(attribute.array) });
      node.geometry.boundingSphere!.radius += 0.2;
    });
  }

  /** Sideways offset of the chain at height `y`. */
  offset(y: number): readonly [number, number] {
    const bottom = this.spec.bottom(), t = MathUtils.clamp((y - bottom) / (this.spec.top() - bottom), 0, 1) * (NODES - 1);
    const i = Math.min(NODES - 2, Math.floor(t)), f = t - i, { at } = this;
    return [at[2 * i]! * (1 - f) + at[2 * i + 2]! * f, at[2 * i + 1]! * (1 - f) + at[2 * i + 3]! * f];
  }

  /** `fists` hold it at a place. Returns the speed of the hardest touch. */
  update(dt: number, presses: readonly ChainPress[], fists: readonly { x: number; y: number; z: number }[]) {
    const { spec, at, before } = this, bottom = spec.bottom(), top = spec.top(), gap = (top - bottom) / (NODES - 1);
    const near = presses.filter(p => Math.hypot(p.x - spec.x, p.z - spec.z) < p.radius + 0.2 && p.y > bottom - p.radius && p.y < top + p.radius);
    if (!this.awake && !fists.length && !near.some(p => Math.hypot(p.x - spec.x, p.z - spec.z) < p.radius + LINK)) return 0;
    this.awake = true;
    const step = Math.min(dt, 0.02), pull = Math.min(0.9, (WAVE * step / gap) ** 2), keep = Math.exp(-CALM * step);
    let touch = 0, moving = 0, left = 0, rightward = 0;
    for (let i = 1; i < NODES - 1; i++) {
      // The neighbour below still has to be read where it was before this step.
      const ownX = at[2 * i]!, ownZ = at[2 * i + 1]!;
      for (const axis of [0, 1]) {
        const n = 2 * i + axis, now = at[n]!, last = axis ? rightward : left;
        at[n] = now + (now - before[n]!) * keep + pull * (last + at[n + 2]! - 2 * now);
        before[n] = now;
      }
      left = ownX;
      rightward = ownZ;
    }
    for (let i = 1; i < NODES - 1; i++) {
      const y = bottom + i * gap;
      let x = spec.x + at[2 * i]!, z = spec.z + at[2 * i + 1]!;
      for (const fist of fists) {
        const share = 1 - Math.abs(fist.y - y) / gap;
        if (share <= 0) continue;
        x += (fist.x - x) * share * Math.min(1, dt * 30);
        z += (fist.z - z) * share * Math.min(1, dt * 30);
      }
      for (const p of near) {
        const reach = p.radius + LINK, across = reach ** 2 - (y - p.y) ** 2;
        if (across <= 0) continue;
        const wide = Math.sqrt(across), dx = x - p.x, dz = z - p.z, apart = Math.hypot(dx, dz);
        if (apart >= wide) continue;
        const hard = Math.min(p.speed, 3) + (wide - apart) * 0.35 / step;
        if (hard > touch) {
          touch = hard;
          this.touchedBy = p;
        }
        const k = apart > 1e-4 ? wide / apart : 0;
        x = p.x + dx * k;
        z = Math.max(spec.back + LINK, k ? p.z + dz * k : p.z - wide);
        // No room between it and the stone, so the chain slips to the side.
        const deep = z - p.z;
        if (Math.hypot(x - p.x, deep) < wide - 1e-4) x = p.x + (dx < 0 ? -1 : 1) * Math.sqrt(Math.max(0, across - deep ** 2));
      }
      at[2 * i] = MathUtils.clamp(x, -spec.half + LINK, spec.half - LINK) - spec.x;
      at[2 * i + 1] = Math.max(spec.back + LINK, z) - spec.z;
      moving = Math.max(moving, Math.abs(at[2 * i]!), Math.abs(at[2 * i + 1]!),
        4 * Math.abs(at[2 * i]! - before[2 * i]!), 4 * Math.abs(at[2 * i + 1]! - before[2 * i + 1]!));
    }
    if (moving < 0.0008 && !touch && !fists.length) {
      at.fill(0);
      before.fill(0);
      this.awake = false;
    }
    this.bend();
    return touch;
  }

  private bend() {
    const shift = this.spec.shift();
    for (const { attribute, straight } of this.meshes) {
      const out = attribute.array as Float32Array;
      for (let i = 0; i < straight.length; i += 3) {
        const [x, z] = this.offset(straight[i + 1]! + shift);
        out[i] = straight[i]! + x;
        out[i + 2] = straight[i + 2]! + z;
      }
      attribute.needsUpdate = true;
    }
  }
}
