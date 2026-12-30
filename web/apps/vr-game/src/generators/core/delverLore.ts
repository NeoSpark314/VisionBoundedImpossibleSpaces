export type LoreConcept =
  | "surveyor_guild"
  | "masons_wages"
  | "barnaby_log"
  | "quarry_works"
  | "field_craft";

export type LoreContextTag =
  | "onboarding"
  | "force_pull"
  | "urns_crates"
  | "loose_stone"
  | "fractured_cache"
  | "sliding_bolt"
  | "winch_gate"
  | "trace_tablet"
  | "balcony_door"
  | "lantern_hook"
  | "depth_lift"
  | "deep_vault"
  | "general";

export interface LorePlateEntry {
  readonly id: string;
  readonly title: string;
  readonly lines: readonly string[];
  readonly concept: LoreConcept;
  readonly contextTag: LoreContextTag;
  readonly minDepth?: 1 | 2 | 3;
  readonly maxDepth?: 1 | 2 | 3;
}

/**
 * 32 arm's-length readable Quarry Delver Slates organized across 5 running concepts
 * and live-mechanic context tags so consecutive runs stay varied and rewarding.
 */
export const DELVER_LORE_PLATES: readonly LorePlateEntry[] = [
  // --- Concept 1: Surveyor's Guild vs. Folded Geometry ---
  {
    id: "survey_01_fold",
    title: "SURVEYOR LOG I",
    lines: ["Trace the seams.", "Trust your lantern.", "These halls fold back."],
    concept: "surveyor_guild",
    contextTag: "onboarding",
    maxDepth: 2,
  },
  {
    id: "survey_02_bootprints",
    title: "SURVEYOR LOG II",
    lines: ["Chalked a mile east.", "Met my own bootprints.", "Blaming the apprentice."],
    concept: "surveyor_guild",
    contextTag: "general",
  },
  {
    id: "survey_03_compass",
    title: "SURVEYOR LOG IV",
    lines: ["Compass spins all day.", "Maps fail audit again.", "Walk by lantern alone."],
    concept: "surveyor_guild",
    contextTag: "general",
  },
  {
    id: "survey_04_blueprints",
    title: "SURVEYOR MEMO",
    lines: ["Stop folding blueprints.", "The halls fold themselves.", "Vellum costs silver."],
    concept: "surveyor_guild",
    contextTag: "general",
  },
  {
    id: "survey_05_corridor",
    title: "CHIEF DRAFTSMAN",
    lines: ["Tunnel nine now sits", "inside tunnel two.", "Do not bill overtime."],
    concept: "surveyor_guild",
    contextTag: "general",
    minDepth: 2,
  },
  {
    id: "survey_06_audit",
    title: "AUDIT NOTICE",
    lines: ["Three surveyors went in.", "Four surveyors came out.", "Payroll is now frozen."],
    concept: "surveyor_guild",
    contextTag: "general",
    minDepth: 2,
  },

  // --- Concept 2: Mason's Union & Wages ---
  {
    id: "mason_01_urns",
    title: "MASON'S WARNING",
    lines: ["Stop smashing the urns.", "They hold my wages,", "not ancient curses."],
    concept: "masons_wages",
    contextTag: "urns_crates",
  },
  {
    id: "mason_02_crates",
    title: "CARPENTER'S PLEA",
    lines: ["Leave the oak crates be.", "My lunch and my pay", "sit under those slats."],
    concept: "masons_wages",
    contextTag: "urns_crates",
  },
  {
    id: "mason_03_payroll",
    title: "PAYROLL DISPUTE",
    lines: ["Foreman taxed the box.", "We hid pay in the walls.", "Knock softly, friend."],
    concept: "masons_wages",
    contextTag: "loose_stone",
  },
  {
    id: "mason_04_kiln",
    title: "KILN MASTER",
    lines: ["Glazed jars hold ashes.", "Plain clay holds my rent.", "Shake before you smash."],
    concept: "masons_wages",
    contextTag: "urns_crates",
  },
  {
    id: "mason_05_bolts",
    title: "UNION NOTICE",
    lines: ["Who keeps prying bolts?", "Slide them shut again", "once you rob us clean."],
    concept: "masons_wages",
    contextTag: "sliding_bolt",
  },
  {
    id: "mason_06_gems",
    title: "QUARRY CUTTER",
    lines: ["Coins pay for bread.", "Cut stones buy a farm.", "Check the deep seams."],
    concept: "masons_wages",
    contextTag: "deep_vault",
    minDepth: 2,
  },

  // --- Concept 3: Delver Barnaby's Episodic Field Log ---
  {
    id: "barnaby_01_chalk",
    title: "DELVER BARNABY I",
    lines: ["Counted 40 steps east.", "Ended up behind myself.", "Bringing chalk next run."],
    concept: "barnaby_log",
    contextTag: "general",
  },
  {
    id: "barnaby_02_brick",
    title: "DELVER BARNABY II",
    lines: ["Pulled a loose block out.", "Kept the rock, left gold.", "Smartest delver alive."],
    concept: "barnaby_log",
    contextTag: "loose_stone",
  },
  {
    id: "barnaby_03_winch",
    title: "DELVER BARNABY III",
    lines: ["Let go of the wheel", "one inch before the latch.", "Gate ate my wool cap."],
    concept: "barnaby_log",
    contextTag: "winch_gate",
  },
  {
    id: "barnaby_04_balcony",
    title: "DELVER BARNABY IV",
    lines: ["Raised a cliff shutter.", "Saw fifty feet of air.", "Closed it very gently."],
    concept: "barnaby_log",
    contextTag: "balcony_door",
  },
  {
    id: "barnaby_05_trace",
    title: "DELVER BARNABY V",
    lines: ["Traced a groove twice.", "Slate went cold again.", "One line each, Barnaby."],
    concept: "barnaby_log",
    contextTag: "trace_tablet",
  },
  {
    id: "barnaby_06_hook",
    title: "DELVER BARNABY VI",
    lines: ["Hung my lamp on a hook", "to hoist a heavy block.", "Walked off in the dark."],
    concept: "barnaby_log",
    contextTag: "lantern_hook",
  },

  // --- Concept 4: Sunken Quarry & Cistern Engineering ---
  {
    id: "quarry_01_cistern",
    title: "CISTERN NOTICE",
    lines: ["Water rises past II.", "Grates drain to the sump.", "Mind slick flagstones."],
    concept: "quarry_works",
    contextTag: "general",
    minDepth: 2,
  },
  {
    id: "quarry_02_cableway",
    title: "CABLEWAY RULES",
    lines: ["Stand square on the oak.", "Pull the iron brake down.", "Mind the chasm breeze."],
    concept: "quarry_works",
    contextTag: "depth_lift",
    maxDepth: 2,
  },
  {
    id: "quarry_03_strata",
    title: "SHAFT WARDEN",
    lines: ["Two cableways down", "sits the Sump Vault.", "One brake lifts you home."],
    concept: "quarry_works",
    contextTag: "depth_lift",
  },
  {
    id: "quarry_04_gauge",
    title: "FLOOD GAUGE",
    lines: ["Three tiers cut in rock.", "Deeper pockets hold gems.", "Keep your lantern close."],
    concept: "quarry_works",
    contextTag: "general",
  },
  {
    id: "quarry_05_vault",
    title: "QUARRY FOREMAN",
    lines: ["Level three holds the haul.", "Empty every hidden bay,", "then ride to daylight."],
    concept: "quarry_works",
    contextTag: "deep_vault",
    minDepth: 3,
  },
  {
    id: "quarry_06_seep",
    title: "PUMP KEEPER",
    lines: ["Hear dripping overhead?", "Old shafts sweat gold—", "and rust every hinge."],
    concept: "quarry_works",
    contextTag: "general",
  },

  // --- Concept 5: Tactile Field Craft & Secret Hunting ---
  {
    id: "craft_01_pull",
    title: "VAULT STEWARD",
    lines: ["Reach out and grip—", "scattered coin flies to hand.", "Gold remembers greed."],
    concept: "field_craft",
    contextTag: "force_pull",
    maxDepth: 2,
  },
  {
    id: "craft_02_loose",
    title: "APPRENTICE TIP",
    lines: ["If a limestone block", "sits proud of the mortar,", "grip the notch and pull."],
    concept: "field_craft",
    contextTag: "loose_stone",
  },
  {
    id: "craft_03_fracture",
    title: "HOLLOW SEAM",
    lines: ["Tap a cracked stone face.", "If it rings out hollow,", "strike twice to break it."],
    concept: "field_craft",
    contextTag: "fractured_cache",
  },
  {
    id: "craft_04_bolt",
    title: "SHUTTER LATCH",
    lines: ["Heavy oak wall bolts", "bar small masonry bays.", "Slide straight up to lock."],
    concept: "field_craft",
    contextTag: "sliding_bolt",
  },
  {
    id: "craft_05_winch",
    title: "WINCH KEEPER",
    lines: ["Turn the oak wheel full", "till the iron pawl clicks,", "else the gate drops shut."],
    concept: "field_craft",
    contextTag: "winch_gate",
  },
  {
    id: "craft_06_trace_basic",
    title: "SEAL PRIMER",
    lines: ["One unbroken stroke:", "begin on a brass stud,", "fill every groove once."],
    concept: "field_craft",
    contextTag: "trace_tablet",
    maxDepth: 2,
  },
  {
    id: "craft_07_trace_master",
    title: "SEAL MASTER",
    lines: ["Two brass studs are ends.", "Never trace a line twice.", "Stone opens for neat work."],
    concept: "field_craft",
    contextTag: "trace_tablet",
    minDepth: 2,
  },
  {
    id: "craft_08_hook",
    title: "LANTERN REST",
    lines: ["Need both hands free?", "Wall hooks and J-chains", "keep your flame aloft."],
    concept: "field_craft",
    contextTag: "lantern_hook",
  },
];

export const LORE_WIDTH = 512;
export const LORE_HEIGHT = 256;
export const LORE_COLUMNS = 4;
export const LORE_ROWS = Math.ceil(DELVER_LORE_PLATES.length / LORE_COLUMNS);

function hashPick(seed: number, salt: number): number {
  let h = Math.imul(seed | 0, 374761393) + Math.imul(salt | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Deterministic, context-aware quarry slate selector:
 * 1. Filters to entries valid for `depth` and unused in `usedIndices` (no duplicates in one expedition).
 * 2. Prefers exact `preferredTag` matches when available (e.g., placing a cracked-wall hint near a fractured cache).
 * 3. Balances higher-level concepts (`avoidConcepts`) so consecutive slates feel varied and witty.
 */
export function selectLorePlateIndex(
  seed: number,
  depth: number,
  preferredTag: LoreContextTag | undefined,
  usedIndices: ReadonlySet<number>,
  avoidConcepts?: ReadonlySet<LoreConcept>
): number {
  const clampedDepth = Math.max(1, Math.min(3, Math.round(depth)));
  const allIndices = DELVER_LORE_PLATES.map((_, i) => i);

  const depthEligible = allIndices.filter((i) => {
    const e = DELVER_LORE_PLATES[i]!;
    return (e.minDepth ?? 1) <= clampedDepth && clampedDepth <= (e.maxDepth ?? 3);
  });

  const unused = depthEligible.filter((i) => !usedIndices.has(i));
  const pool = unused.length > 0 ? unused : depthEligible.length > 0 ? depthEligible : allIndices;

  // Prefer matching contextual tag when requested
  let narrowed = preferredTag
    ? pool.filter((i) => DELVER_LORE_PLATES[i]!.contextTag === preferredTag)
    : [];

  // Fallback for general/unmatched tags: pick general or cross-concept notes
  if (narrowed.length === 0) {
    narrowed = pool.filter((i) => DELVER_LORE_PLATES[i]!.contextTag === "general");
  }
  if (narrowed.length === 0) narrowed = pool;

  // Prefer concepts not recently seen so running gags interleave naturally
  if (avoidConcepts && avoidConcepts.size > 0) {
    const freshConcept = narrowed.filter((i) => !avoidConcepts.has(DELVER_LORE_PLATES[i]!.concept));
    if (freshConcept.length > 0) narrowed = freshConcept;
  }

  const pick = Math.floor(hashPick(seed, clampedDepth * 37 + usedIndices.size * 13) * narrowed.length);
  return narrowed[Math.min(narrowed.length - 1, pick)]!;
}
