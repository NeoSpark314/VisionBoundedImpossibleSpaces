import type { Cardinal } from "./types.js";

/** Metres in a wall's face frame. z=0 is the structural wall, +z faces the player. */
export type ContactMaterial = "wood" | "stone" | "iron";
export interface ContactBox {
  x0: number; x1: number; y0: number; y1: number; z0: number; z1: number;
  material: ContactMaterial;
}
export interface WallOpening {
  left: number; right: number; bottom: number; top: number; depth: number;
  /** Optional forward sill ledge (+Z metres) flush with `bottom`. */
  sillOut?: number;
}
export interface WallContacts {
  opening?: WallOpening;
  boxes: ContactBox[];
}
export interface TileContacts {
  height: number;
  openTop?: boolean;
  postSize: number;
  postMaterial: ContactMaterial;
  faces: Partial<Record<Cardinal, WallContacts>>;
}
