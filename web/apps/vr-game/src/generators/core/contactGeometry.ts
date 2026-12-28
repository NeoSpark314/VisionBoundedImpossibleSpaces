import type { Cardinal } from "./types.js";

/** Metres in a wall's face frame. z=0 is the structural wall, +z faces the player. */
export type ContactMaterial = "wood" | "stone" | "iron";
export interface ContactBox {
  x0: number; x1: number; y0: number; y1: number; z0: number; z1: number;
  material: ContactMaterial;
}
export interface WallContacts {
  opening?: { left: number; right: number; bottom: number; top: number; depth: number };
  boxes: ContactBox[];
}
export interface TileContacts {
  height: number;
  postSize: number;
  postMaterial: ContactMaterial;
  faces: Partial<Record<Cardinal, WallContacts>>;
}
