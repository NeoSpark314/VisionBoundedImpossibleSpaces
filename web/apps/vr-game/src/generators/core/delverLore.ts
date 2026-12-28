/** Curated, short, arm's-length readable Bronze Delver Plates (baked-in guidance + dungeon wit). */
export interface LorePlateEntry {
  readonly id: string;
  readonly title: string;
  readonly lines: readonly string[];
  readonly hintTag: "navigation" | "force_pull" | "orientation" | "secrets" | "breakables" | "flavor";
}

export const DELVER_LORE_PLATES: readonly LorePlateEntry[] = [
  {
    id: "delver_01_orientation",
    title: "SURVEYOR NOTE I",
    lines: ["Trace the seams.", "Trust your lantern.", "These halls fold back."],
    hintTag: "orientation",
  },
  {
    id: "delver_02_force_pull",
    title: "VAULT STEWARD",
    lines: ["Reach out and pull", "scattered coin to hand.", "Gold remembers greed."],
    hintTag: "force_pull",
  },
  {
    id: "delver_03_vases",
    title: "MASON'S WARNING",
    lines: ["Stop smashing the urns.", "They hold my wages,", "not ancient curses."],
    hintTag: "breakables",
  },
  {
    id: "delver_04_chevrons",
    title: "GUILD MARK",
    lines: ["Brass threshold leads", "ever deeper below.", "Iron marks a side path."],
    hintTag: "navigation",
  },
  {
    id: "delver_05_bricks",
    title: "APPRENTICE TIP",
    lines: ["If a limestone block", "sits proud of the mortar,", "give it a firm push."],
    hintTag: "secrets",
  },
  {
    id: "delver_06_chains",
    title: "WINCH KEEPER",
    lines: ["Mind hanging chains.", "Some only clank—", "brass rings pull down."],
    hintTag: "secrets",
  },
  {
    id: "delver_07_plates",
    title: "HEAVY WORK",
    lines: ["Floor plates need weight.", "A spare skull or stone", "saves your knees."],
    hintTag: "secrets",
  },
  {
    id: "delver_08_humor",
    title: "DELVER BARNABY",
    lines: ["Counted 40 steps east.", "Ended up behind myself.", "Bringing chalk next run."],
    hintTag: "flavor",
  },
];

/** Keep hints for unimplemented interactions in Studio until those mechanics ship. */
export const liveLoreIndices = DELVER_LORE_PLATES.flatMap((entry, i) =>
  ["orientation", "navigation", "flavor", "force_pull", "breakables"].includes(entry.hintTag) ? [i] : []
);
export const LORE_WIDTH = 512;
export const LORE_HEIGHT = 256;
export const LORE_COLUMNS = 2;
export const LORE_ROWS = Math.ceil(DELVER_LORE_PLATES.length / LORE_COLUMNS);
