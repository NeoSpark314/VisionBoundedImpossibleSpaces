import { registerCeilingKit, type CeilingKitSpec } from "../core/registry.js";

const rafterDepth = .118;
const ribDepth = .048;
const shaftInner = (s:number) => s - 2*Math.max(.05,s*.14);
const rafterOffset = (s:number) => s*.25;
const barOffset = (s:number) => shaftInner(s)*.22;

/** Resolve a planned suspension point against the kit actually built, in tile metres. */
export function ceilingMount(kit:string, s:number, h:number, x:number, z:number): [number,number,number] {
  switch (kit) {
    case "timber_rafters": return [x,h-rafterDepth,Math.sign(z || 1)*rafterOffset(s)];
    case "room_vault": return [x,h-ribDepth,0];
    case "shaft": return [Math.sign(x || 1)*barOffset(s),h+.02,0];
    default: return [x,h,z];
  }
}

export const slabCeilingKit: CeilingKitSpec = {
  id: "slab",
  label: "Stone Slab Ceiling",
  emit: (ctx, batcher) => {
    const halfS = ctx.tileSize * 0.5;
    batcher.addHorizontalRect(
      ctx.mats.ceilingStone,
      -halfS,
      halfS,
      -halfS,
      halfS,
      ctx.ceilingHeight,
      false,
      ctx.phaseX + halfS,
      ctx.phaseZ + halfS,
      1.0
    );
  },
};

export const timberRaftersCeilingKit: CeilingKitSpec = {
  id: "timber_rafters",
  label: "Timber Rafters Ceiling",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const halfS = s * 0.5;
    batcher.addHorizontalRect(
      ctx.mats.ceilingStone,
      -halfS,
      halfS,
      -halfS,
      halfS,
      h,
      false,
      ctx.phaseX + halfS,
      ctx.phaseZ + halfS,
      1.0
    );
    for (const off of [-rafterOffset(s), rafterOffset(s)]) {
      batcher.addBox(ctx.mats.timberWood, {
        cx: 0,
        cy: h - rafterDepth/2,
        cz: off,
        sx: s,
        sy: rafterDepth,
        sz: 0.108,
        metersPerRepeat: 0.7,
        uvPhaseX: ctx.phaseX,
        alignVToLongest: true,
        aoFront: 0.92,
        aoSide: 0.85,
        aoBack: 0.68,
      });
    }
  },
};

export const roomVaultCeilingKit: CeilingKitSpec = {
  id: "room_vault",
  label: "Vaulted Chamber Ceiling",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const halfS = s * 0.5;
    batcher.addHorizontalRect(
      ctx.mats.ceilingStone,
      -halfS,
      halfS,
      -halfS,
      halfS,
      h,
      false,
      ctx.phaseX + halfS,
      ctx.phaseZ + halfS,
      1.0
    );
    batcher.addBox(ctx.mats.trimStone, {
      cx: 0,
      cy: h - ribDepth/2,
      cz: 0,
      sx: s,
      sy: ribDepth,
      sz: 0.04,
      aoFront: 0.94,
      aoSide: 0.88,
      aoBack: 0.72,
    });
    batcher.addBox(ctx.mats.trimStone, {
      cx: 0,
      cy: h - 0.022,
      cz: 0,
      sx: 0.04,
      sy: 0.044,
      sz: s,
      aoFront: 0.94,
      aoSide: 0.88,
      aoBack: 0.72,
    });
  },
};

export const shaftCeilingKit: CeilingKitSpec = {
  id: "shaft",
  label: "Barred Overhead Shaft",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.ceilingHeight;
    const mats = ctx.mats;
    const halfS = s * 0.5;
    // The stone frame owns the first section of the opening on all four sides.
    const frameHeight = 0.06;
    const shaftH = 0.44;
    const inner = shaftInner(s);
    const border = (s-inner)/2;
    const hIn = inner * 0.5;

    batcher.addBox(mats.ceilingStone, {
      cx: 0,
      cy: h + frameHeight / 2,
      cz: -halfS + border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
      uvPhaseX: ctx.phaseX,
      uvPhaseY: ctx.phaseZ,
    });
    batcher.addBox(mats.ceilingStone, {
      cx: 0,
      cy: h + frameHeight / 2,
      cz: halfS - border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
      uvPhaseX: ctx.phaseX,
      uvPhaseY: ctx.phaseZ + s - border,
    });
    batcher.addBox(mats.ceilingStone, {
      cx: -halfS + border * 0.5,
      cy: h + frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
      uvPhaseX: ctx.phaseX,
      uvPhaseY: ctx.phaseZ + border,
    });
    batcher.addBox(mats.ceilingStone, {
      cx: halfS - border * 0.5,
      cy: h + frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
      uvPhaseX: ctx.phaseX + s - border,
      uvPhaseY: ctx.phaseZ + border,
    });

    batcher.addHorizontalRect(mats.pitDarkStone, -hIn, hIn, -hIn, hIn, h + shaftH, false, 0, 0, 1.0, 0.55);

    for (const off of [-barOffset(s), barOffset(s)]) {
      batcher.addBox(mats.ironGrate, {
        cx: off,
        cy: h + 0.04,
        cz: 0,
        sx: 0.04,
        sy: 0.04,
        sz: inner,
      });
    }
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.72, 0.5);
    batcher.withTransform(Math.PI, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.72, 0.5);
    });
    batcher.withTransform(Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.72, 0.5);
    });
    batcher.withTransform(-Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, h + frameHeight, h + shaftH, -hIn, 0, 0, 1.0, 0.72, 0.5);
    });
  },
};

export function registerBuiltinCeilingKits(): void {
  registerCeilingKit(slabCeilingKit);
  registerCeilingKit(timberRaftersCeilingKit);
  registerCeilingKit(roomVaultCeilingKit);
  registerCeilingKit(shaftCeilingKit);
}
