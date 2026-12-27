# Impossible Descent — Art Direction & Concept Art Reference Guide

This document defines the unified visual direction, material palette, VR spatial craft rules, and concept art references for **Impossible Descent** (`web/apps/vr-game/`). For the locked-in interactive object roster, VR physics toys, and baked-in player guidance plan, see [INTERACTIVE_WORLD_PLAN.md](./INTERACTIVE_WORLD_PLAN.md). For the live 28-prop placeholder tracker and art-team handoff checklist, see [ASSET_HANDOFF_CHECKLIST.md](./ASSET_HANDOFF_CHECKLIST.md). For the engineering contract on turning these references into batched procedural Three.js code, see [PROCEDURAL_GENERATOR_GUIDE.md](./PROCEDURAL_GENERATOR_GUIDE.md).

---

## 1. Visual Target: *"Sculpted Tabletop Realism"*
### (*Legend of Grimrock* Weight × *Demeo* Tactile Craft)

Our corridors are intimate (`45–60 cm` tiles, eyes `20–30 cm` from walls) and lit by a **single swinging warm brass lantern** inside an $r = 1$ pitch-black dungeon (`FOG_FAR_RATIO = 0.90 × tileSize`). At this distance in standalone VR, flat painted textures shimmer and feel papery—whereas **real 3D beveled form + strong material roughness contrast** feels genuinely heavy and tangible.

| Pillar | Visual Rule | Why It Works in VR + 100% Procedural Geometry |
|---|---|---|
| **1. Real 3D Form Over Texture Noise** | Every major stone block, beam, strap, rivet, keystone, and flange is **real beveled 3D geometry** (`4–10 mm` chamfers) with clean low-frequency micro-grain normal maps and baked dark crevice AO. | Under a moving point light, 3D chamfers sweep with warm golden rim highlights and zero texture aliasing at `25 cm`. |
| **2. Heavy, Chunky Proportions** | Exaggerate physical thickness slightly on iron bars, chain links, key bows, coin edges, latches, and hinges—stone should look like 50 kg blocks and iron like forged blacksmith work. | Reads clearly in dim lantern light, feels solid to grab/push in VR, and synthesizes cleanly in procedural geometry. |
| **3. Material & Roughness Contrast** | Pair **matte chalky limestone** (`roughness ~0.85`) against **hammered wrought iron** (`metalness ~0.75, roughness ~0.42`), **burnished antique brass** (`metalness ~0.82, roughness ~0.32`), **dry split oak** (`roughness ~0.78`), and **wet glossy seepage/puddles** (`roughness ~0.22`). | Specular contrast under a single moving light creates an unmistakable sense of mass, dampness, and physical craft. |
| **4. Warm-vs-Cool Accent Discipline** | Keep ~85% of surfaces in rich weathered quarry stone & dark iron so the remaining ~15%—**lantern amber (`#ffb454`), burnished brass (`#c89b4b`), damp olive moss, oxidized verdigris, terracotta clay, wax, and gold coins**—pop like jewels in the dark. | Eliminates muddy monochrome fatigue and provides diegetic affordance: **brass/amber = interactive or valuable**; **dark iron = structural or barred**. |
| **5. Seamless Lobby-to-Crypt Cohesion** | The Passthrough Lobby uses the same carved obsidian-slate, antique brass, wrought iron, and warm parchment/amber language as the Lift Pedestal, Lantern, and Crypt chambers. | Descending from your real living room feels like one continuous physical world. |

---

## 1.5 Strict $r = 1$ Vision-Bounded Lighting Rule (Zero Self-Illuminating Walls!)

> **CRITICAL MATHEMATICAL & VISUAL CONSTRAINT (Enforced by `test/generators.test.ts`):**
> Our $r = 1$ Vision-Bounded Impossible Space relies on a strict horizontal blackness cutoff (`FOG_FAR_RATIO = 0.90 × tileSize`) centered exclusively on the **player's left-hand lantern**.
>
> - **NO self-illuminating walls, floors, or ceilings:** Every wall kit (`emissive = 0`), floor kit, and ceiling kit MUST be **100% unlit** and illuminated **only** by the player's lantern.
> - **NO `THREE.PointLight` or independent light sources** inside any wall kit, sconce, brazier, or dungeon prop.
> - **Concept art clarification (`A1` & `B1`):** The lit candle flame depicted on the right wall of `A1` and Panel 1 of `B1` is **artistic mood reference only**. In-engine, all wall sconces hold **unlit beeswax candle stubs** by default. Any future player-ignited breadcrumb or chamber brazier ember MUST use a strictly **horizontal lantern-fogged material (`applyHorizontalLanternFog`, zero `PointLight`)** so every pixel fades cleanly to `#000000` black before `FOG_FAR_RATIO × tileSize`—preventing distant pop-in across impossible-space boundaries.

---

## 1.6 Multi-Tile Architectural Wall Spans (`2–3` Tiles = `1.0–1.5 m`)

To support larger, grander medieval structures (especially inside `2×2` / `3×3` vaulted chambers and straight corridor runs) without breaking per-tile $V_\square$ streaming:
- Multi-tile walls are authored as **sliced per-tile wall kits** (`supportedSpanLengths: [2]` or `[2, 3]`) reading `ctx.span` (`index: 0..length-1` along local `+X`).
- Tile `0` emits the **Left Cap**, interior tiles emit continuous **Center Bays**, and tile `length - 1` emits the **Right Cap**—joining flush at `±tileSize/2` with zero overhang.
- Outer halves of the end tiles keep the proven $r = 1$ corner-safe recess bound (`recessHalfWidthRatio + recessDepthRatio <= 0.46`), while the interior seam between tiles can open into a continuous `~60–90 cm` wide vaulted niche, tomb bay, or sweeping guild relief frieze!

---

**Lighting constraint for the current game.** The handheld lantern is the only local light in the dungeon. Ignore lit wall candles in the reference sheets. Sconces have cold wicks, vials reflect the lantern, and brazier coals show a faint color within the lantern’s horizontal fog cutoff. None of these props casts light. Darkness must conceal space reconfiguration.

## 2. Generated Concept Art Reference Sheets

All 6 visual anchor sheets live in [`concepts/`](./concepts/) (with full style-locked prompts preserved in [`concepts/PROMPTS.md`](./concepts/PROMPTS.md)):

### Pack A — Mood, Lighting & Depth-Tier Progression
- **[A1 — Hero Corridor Mood Keyframe](./concepts/A1_corridor_mood_keyframe.jpg)**: First-person `50 cm` corridor under left-hand lantern light (`r = 1` darkness cutoff), showing 3D beveled masonry, open shuttered alcove (skull, jar, emerald vial), lit candle sconce, hanging chains, brass keystone & threshold chevrons, and wet 3D flagstones.
- **[A2 — Vaulted Chamber Keyframe](./concepts/A2_chamber_vista_keyframe.jpg)**: Entering a `3×3` vaulted mason's vault through a chevron-keystoned archway—octagonal pillars, ceiling cross-vault ribs, tripod brazier embers, wall lever beside a barred portcullis, cracked-open treasure chest brimming with gold coins, ceiling brass pull-ring, terracotta amphorae, and upper-corner cobwebs.
- **[A3 — Depth Tiers & Material Swatches](./concepts/A3_depth_tiers_and_materials.jpg)**: Progression across `upper` (dry limestone & oak), `damp` (irregular fieldstone, rising damp, olive moss, wet seepage), and `deep` (fractured dark ashlar, heavy iron, verdigris runes), plus 8 core material swatches.

### Pack B — Modular Architectural Wall Kits
- **[B1 — Modular Wall Kits Sheet](./concepts/B1_wall_kits_sheet.jpg)**: Four core wall kit archetypes showing real 3D relief & recesses: Ignitable Sconce & Wayfinder Plate, Shuttered Arched Alcove, Reinforced Buttress & Secret Push-Brick, and Recessed Drainage Culvert + Hanging Wall Chains.

### Pack D — Hero & Interactive Mechanisms
- **[D1 — Hero & Interactive Props Sheet](./concepts/D1_hero_interactive_props.jpg)**: Chunky, grab-able/pushable medieval mechanisms: Hero Brass Lantern, Waist-High Brass Lift Pedestal, Keyed Iron-Bound Door & Portcullis, Forged Wall Lever & Ceiling Ratchet Pull-Chain, Secret Push-Brick & Pressure Plate, and Hinged Iron-Bound Treasure Chest.

### Pack E/F — Dynamic Physics Toys, Water & Collectibles
- **[E1 — Dynamic Toys, Water & Collectibles Sheet](./concepts/E1_dynamic_toys_and_collectibles.jpg)**: Hanging forged iron chains, dripping water puddle + ripple ring, breakable clay amphorae/urns (+ ceramic shards), throwable skull/bone/rubble/crate & faceted glass potion vials, stamped octagonal gold coins, 3 silhouette-coded forged keys, glowing brass astrolabe relic, engraved bronze plate, and brass wayfinder chevron medallion.

---

## 3. Full Production Backlog for Future Concept & Generator Iterations

| Pack | Asset / Kit | Target Generator Path | Key Spatial / VR Notes |
|---|---|---|---|
| **Walls** | Coursed / Cracked / Fieldstone / Buttress | `src/generators/walls/stoneWalls.ts` | Chest protrusion `<= 0.07 × s` (`<= 3.5 cm` at `50 cm`) |
| **Walls** | Sconce / Drainage + Culvert / Timber Shoring | `src/generators/walls/featureWalls.ts` | Recess `halfWidthRatio + depthRatio <= 0.46` |
| **Walls** | Arched Alcove / Roman Plaque / Secret Brick / Hanging Chains Wall | `src/generators/walls/slotWalls.ts` | Honors universal `WallSlot` keep-outs |
| **Floors / Ceilings** | 3D Flagstones / Wet Cobbles / Iron Grate + Flowing Sewer / Vaults / Shafts | `src/generators/floors/`, `ceilings/` | Pit recess below `y = 0`; cobwebs/arches above `y = 2.0 m` |
| **Hero Props** | Brass Lantern, Lift Pedestal | `src/generators/props/hero/` | Sockets: `flameOrigin`, `gripPivot`, `buttonMount` |
| **Interactive** | Push Button, Floor Handles, Wall Lever, Keyed Door, Portcullis, Pressure Plate, Treasure Chest | `src/generators/props/interactive/` | Sockets: `plungerGroup`, `handlePivot`, `doorLeafPivot`, `lockSocket`, `lidPivot` |
| **Dynamic Toys** | Hanging Clanking Chains, Breakable Clay Vases (+ Shards), Throwable Skulls/Bones/Rubble, Splintering Crates | `src/generators/props/dynamic/` | Pure data `colliderHint` (zero Rapier imports in generator) |
| **Collectibles** | Stamped Gold Coins, Forged Keys, Crypt Relics | `src/generators/props/collectibles/` | Oversized readable silhouettes (`~3.5–4 cm` coins) |
| **Decor / Juice** | Dripping Water Droplet + Ripple Puddle, Alcove Candles, Potion Vials, Cobwebs, Roots, Chamber Braziers | `src/generators/props/decor/` | Low draw-call instancing/batching; glossy roughness on water |
