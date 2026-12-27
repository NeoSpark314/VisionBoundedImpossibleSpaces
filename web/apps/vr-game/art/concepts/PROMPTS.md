# Concept Art Generation Prompts (`web/apps/vr-game/art/concepts/`)

This file stores the exact, style-locked prompts for the **6 foundational concept art sheets** of **Impossible Descent** (*"Sculpted Tabletop Realism"*: *Legend of Grimrock* heavy medieval stone weight × *Demeo* chunky hand-carved beveled readability).

When regenerating any sheet, save each 16:9 image into this folder (`web/apps/vr-game/art/concepts/`) using the exact target filename listed below so [ART_DIRECTION.md](../ART_DIRECTION.md) stays synced.

---

## Global Style Lock (Shared Across All 6 Sheets)

- **Style:** *"Sculpted Tabletop Realism"* — heavy, ancient medieval dungeon architecture with chunky `4–10 mm` 3D chamfered edges, deep recessed mortar joints, clean low-frequency micro-grain (no noisy photographic grunge), and rich dark crevice shadows.
- **Material Roughness Contrast:** Chalky matte weathered limestone (`roughness ~0.85`) vs. hammered dark wrought iron (`roughness ~0.42`) vs. burnished antique brass (`roughness ~0.32`) vs. dry split oak (`roughness ~0.78`) vs. warm matte terracotta clay vs. wet glossy water streaks/puddles (`roughness ~0.22`).
- **Color & Lighting Discipline:** ~85% dark quarry stone & forged iron; ~15% warm amber lantern light (`#ffb454`), burnished antique brass (`#c89b4b`), muted olive moss, oxidized verdigris, terracotta, wax, and stamped gold.
- **In-Engine $r = 1$ Lighting Note:** Any lit wall candle shown in `A1`/`B1` is **mood-only concept illustration**. In-engine, walls and sconces are strictly **unlit (`emissive = 0`, zero wall `PointLight`s)** and 100% bound to horizontal lantern fog so the $r = 1$ impossible-space cutoff is never broken.
- **Studio Background (Sheets A3, B1, D1, E1):** Solid warm dark obsidian (`#14110f`) with warm grazing amber studio key light from upper-left and subtle cool slate rim light.

---

## A1 — Hero Corridor Mood Keyframe
**Target File:** `A1_corridor_mood_keyframe.jpg` (16:9 landscape)

> First-person VR concept art painting looking straight down an intimate, very narrow medieval subterranean mason's crypt corridor (roughly 50 to 60 cm wide) that turns a corner into absolute pitch-black darkness just two floor tiles ahead. "Sculpted Tabletop Realism" art style, blending the heavy ancient medieval dungeon stone weight of Legend of Grimrock with the chunky hand-sculpted beveled readability and warm miniature craftsmanship of Demeo. Every architectural element has deep 3D sculptural relief, bold chunky 5–10 mm chamfered stone edges, clean low-frequency stone micro-grain without noisy photographic grunge, and rich ambient crevice shadows. Strong material roughness contrast: chalky matte weathered limestone blocks, hammered dark wrought iron, burnished antique brass, weathered oak, and glossy wet moisture. The main light source is a warm glowing octagonal antique brass lantern held in the lower-left foreground (no visible hand or arm), casting dramatic grazing warm amber candlelight (#ffb454) across the heavily beveled 3D stone wall blocks, deep recessed mortar joints, carved stone plinth base, and upper cornice trim. On the left wall sits a deep recessed arched stone alcove with a small hinged slatted oak-and-iron cupboard shutter swung half open to reveal a weathered skull, terracotta clay jar, and thick emerald glass potion vial; bolted beside it is a small riveted antique-bronze delver wall plate. On the right wall sits a freshly lit wrought-iron wall sconce holding a tiny warm beeswax candle flame, and heavy hanging hammered wrought-iron chains mounted to an iron ring catching warm specular glints. Ahead at the doorway arch, a subtle antique-brass directional chevron inlay glints beneath the proud keystone and along the floor threshold, while subtle glossy wet seepage runs down the lower stones onto uneven 3D beveled flagstones. Deep inky shadow falloff into pure black emptiness two tiles ahead. Pure environment concept art, no UI, no HUD, no readable overlay text, no people, no monsters.

---

## A2 — Vaulted Chamber Keyframe
**Target File:** `A2_chamber_vista_keyframe.jpg` (16:9 landscape)

> Dark-fantasy dungeon crawler concept art in "Sculpted Tabletop Realism" style, blending heavy ancient medieval stone weight (Legend of Grimrock) with chunky hand-carved beveled architectural readability and warm tactile craft (Demeo). First-person perspective stepping forward through a massive, heavy carved stone archway—featuring a proud protruding keystone with a subtle inlaid antique-brass wayfinder chevron and thick stone side corbels—from a tight stone corridor into an open 3x3 vaulted subterranean mason's vault chamber, with pitch-black abyssal darkness enveloping the far distant edges and side recesses. In the lower-left foreground, a warm glowing octagonal burnished antique brass lantern radiates rich golden-amber light across the damp beveled limestone flagstones and glossy puddles, without any visible hand or character. Deeper in the chamber, a heavy hammered wrought-iron tripod brazier holds glowing dying amber embers, and a forged wall lever sits mounted beside a barred iron portcullis archway. Grand chamfered octagonal stone pillars anchor the corners, supporting dramatic overhead stone cross-vault ribs with deep 3D beveled masonry blocks and rich dark crevice shadows. Resting prominently on the damp flagstones is a chunky iron-bound dry split-oak treasure chest with its burnished brass clasp flipped and curved lid cracked open, revealing a gleaming pile of chunky octagonal gold coins inside. Warm matte terracotta clay amphorae and vases are tucked into the stone corner near the pillar, heavy dark wrought-iron chains (including a brass-ring pull-chain) hang down from the vaulting, and dusty cobwebs cling to the upper stone corners. Crisp material contrast between matte weathered limestone, dark hammered iron, burnished brass, rough split oak, warm clay, and wet reflective stone puddles. Pure environment concept art, strictly no text, no UI, no HUD, no characters.

---

## A3 — Depth Tiers & Core Material Swatches
**Target File:** `A3_depth_tiers_and_materials.jpg` (16:9 landscape)

> Clean, professional 16:9 landscape game-art concept reference sheet on a solid dark warm obsidian studio background (#14110f) for a VR dark-fantasy dungeon game. Art style: "Sculpted Tabletop Realism" (Legend of Grimrock medieval stone weight × Demeo chunky beveled hand-carved craft). Warm grazing amber lantern studio lighting from upper-left clearly reveals deep 3D chamfers, crisp beveled edges, and strong roughness contrast.
>
> Top half: Three large vertical 3D architectural wall-section studies side-by-side showing the progression of one cohesive quarry-stone crypt across three depth tiers:
> - Left ("UPPER CRYPT"): Dry warm-taupe and pale-slate dressed limestone blocks with crisp 3D beveled edges, chunky dry oak timber cornice, clean recessed mortar crevices, dusty upper-corner cobweb.
> - Middle ("DAMP LOWER"): Rougher irregular quarry fieldstone blocks, dark wet water-stain moisture gradient rising from the base floor, muted olive moss tucked into deep mortar joints, glossy wet drip streak catching amber light, rusted iron drainage grate edge at the bottom.
> - Right ("DEEP ANCIENT"): Darker heavy fractured ashlar stone blocks with deeper chiseled cracks, thick bolted hammered-iron reinforcement bracket, subtle oxidized verdigris bronze accent plate, deeply carved unlit ancient stone runes.
>
> Bottom half: Clean horizontal row of 8 chunky 3D sculpted material swatches under warm upper-left amber lantern light, each with a minimal clean label underneath: Dry Limestone, Damp Mossy Stone, Dark Mortar, Split Oak Timber, Hammered Wrought Iron, Burnished Antique Brass, Terracotta Clay, Wet Glossy Stone Puddle.

---

## B1 — Modular Dungeon Wall Kits Sheet
**Target File:** `B1_wall_kits_sheet.jpg` (16:9 landscape)

> Clean, professional 3D game architectural concept art sheet (16:9 landscape) on a solid dark warm charcoal studio background (#14110f) for a VR dark-fantasy dungeon crawler. Art style: "Sculpted Tabletop Realism" (Legend of Grimrock dungeon weight × Demeo chunky beveled craft). Every brick, chamfered block, carved plinth, iron bracket, rivet, and arch stone has bold chunky 3D beveled edges catching warm amber grazing lantern light from upper-left.
>
> Four tall, evenly spaced rectangular modular dungeon wall panels side-by-side in slight 3/4 view to showcase real 3D relief depth and deep recesses, with minimal clean labels below each:
> 1. "IGNITABLE SCONCE & WAYFINDER": Irregular chunky 3D beveled ashlar stone courses, carved stepped stone plinth and cornice, scrolled wrought-iron wall sconce holding a chunky beeswax candle stub, and an engraved antique-bronze delver wall plate + subtle brass keystone chevron inlay.
> 2. "SHUTTERED ARCHED ALCOVE": Deep recessed stone niche framed by sculpted side pilasters, 5 chunky angled voussoir arch stones with proud central keystone, a small hinged slatted oak-and-iron cupboard shutter swung half open to reveal an interior corbeled shelf holding a weathered skull, terracotta jar, and glowing emerald potion vial.
> 3. "REINFORCED BUTTRESS & SECRET BRICK": Heavy stepped stone pilaster column protruding forward, bound by thick bolted horizontal wrought-iron reinforcement straps with domed rivets, a hanging forged iron chain clasp, and one slightly proud beveled loose limestone push-brick dusted with mortar.
> 4. "DRAINAGE & HANGING CHAINS": Recessed low wrought-iron barred drainage culvert near the base with a subtle glistening trickle of dark water and glossy wet stone below, high narrow barred ventilation slit near the top, and heavy forged iron wall rings with swinging hanging chains.

---

## D1 — Hero & Interactive Mechanisms Sheet
**Target File:** `D1_hero_interactive_props.jpg` (16:9 landscape)

> Clean, professional 3D game-art prop design concept sheet (16:9 landscape) on a uniform dark warm obsidian studio background (#14110f) for a VR dark-fantasy dungeon crawler. Art style: "Sculpted Tabletop Realism" (Legend of Grimrock heavy medieval engineering × Demeo chunky hand-carved tactile craft). Strong warm amber rim light highlighting thick 5–10 mm chamfered bevels, hammered dark wrought iron, carved aged stone, dry oak timber, and burnished antique brass interactive accents.
>
> Six distinct, weighty, grab-able and pushable medieval dungeon mechanisms neatly arranged in crisp 3/4 views with minimal clean labels:
> 1. "HERO BRASS LANTERN": Ornate octagonal antique-brass frame, hammered conical chimney cap, chunky top bail ring, protective corner struts, glowing warm amber glass core.
> 2. "LIFT PEDESTAL": Waist-high fluted wrought-iron and octagonal carved-stone pedestal topped with a tilted antique-brass console housing a glowing amber rune push-button.
> 3. "KEYED IRON-BOUND DOOR & PORTCULLIS": Heavy thick oak plank door banded in riveted wrought-iron straps with a prominent burnished-brass keyhole lock escutcheon at waist height, paired beside a spiked forged iron portcullis gate.
> 4. "FORGED WALL LEVER & CEILING PULL-CHAIN": Heavy iron wall backplate with toothed ratchet quadrant and oak-and-brass pull lever; beside it a hanging forged iron ceiling ratchet pull-chain ending in a weighted burnished-brass pull ring.
> 5. "SECRET PUSH-BRICK & PRESSURE PLATE": A slightly proud chiseled stone wall push-brick dusted with mortar and a raised square floor stone pressure plate with 4 antique-brass corner guide pins.
> 6. "HINGED TREASURE CHEST": Chunky curved oak-and-iron dungeon chest shown slightly open on sturdy iron hinges with a flipped brass clasp, revealing a glowing pile of chunky octagonal gold coins inside.

---

## E1 — Dynamic Physics Toys, Environmental Juice & Collectibles Sheet
**Target File:** `E1_dynamic_toys_and_collectibles.jpg` (16:9 landscape)

> Clean, professional 3D game prop concept art sheet (16:9 landscape) in a neat 2x2 studio grid on a solid dark warm obsidian background (#14110f) for a VR dark-fantasy dungeon crawler. Art style: "Sculpted Tabletop Realism" (Legend of Grimrock heavy medieval craft × Demeo chunky beveled readability). Warm grazing amber studio lighting highlighting deep 3D silhouettes, matte terracotta, weathered bone, hammered iron, and gleaming antique gold/brass, with minimal clean section labels:
> - Top-left ("FORGED CHAINS & DRIPPING PUDDLE"): Heavy forged dark iron hanging chains made of thick beveled oval links suspended from a rugged iron wall/ceiling ring (built to swing and clank) + small glossy dark wet stone puddle vignette catching a glowing amber-lit falling water droplet and concentric ripple ring.
> - Top-right ("BREAKABLE CLAY VASES & AMPHORAE"): Three chunky pottery vessels (tall terracotta two-handled amphora, squat dark-glazed ceramic urn, cracked earthenware storage jar) plus a cluster of thick chunky broken ceramic shards.
> - Bottom-left ("THROWABLE DUNGEON PROPS & VIALS"): Chunky weathered stylized human skull & thick femur bone, angular fist-sized chiseled limestone rubble chunks, a sturdy small iron-hooped oak wooden supply crate, and three faceted thick-glass potion vials (emerald, amber, cobalt) with chunky cork stoppers.
> - Bottom-right ("COLLECTIBLES & GUIDANCE"): Chunky hand-struck octagonal antique gold coins & shimmering coin pile, 3 distinctly shaped forged keys (Brass Sun Key, Iron Cross Key, Verdigris Moon Key), an ornate glowing amber antique-brass astrolabe crypt relic, an engraved bronze delver wall plate, and a brass wayfinder chevron medallion.
