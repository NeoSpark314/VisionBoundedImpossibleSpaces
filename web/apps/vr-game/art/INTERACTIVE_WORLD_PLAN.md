# Impossible Descent — Interactive World, Props & Guidance Plan

This document locks in the cohesive object roster, VR-first interaction primitives, baked-in player guidance, and phased implementation scope for **Impossible Descent** (`web/apps/vr-game/`).

See also: [ART_DIRECTION.md](./ART_DIRECTION.md) (visual style) · [PROCEDURAL_GENERATOR_GUIDE.md](./PROCEDURAL_GENERATOR_GUIDE.md) (generator code contract) · [ARCHITECTURE.md](../ARCHITECTURE.md) (module boundaries).

---

## 1. Setting & Core Exploration Fantasy: *"The Sunken Mason's Vault"*

You descend from your real room into a forgotten subterranean mason's crypt and treasury—heavy beveled limestone, forged wrought iron, antique brass mechanisms, crumbling clay vessels, and dry-humored bronze surveyor plates left behind by earlier delvers.

**Two-Hand VR Ergonomics (Designed for `45–60 cm` Room-Scale Corridors):**
- **Left Hand (Lantern & Flame):** Holds the physical swinging brass lantern—illuminates masonry relief, **ignites unlit wall sconces** as permanent breadcrumbs, **singes away cobwebs**, and reveals hidden glints inside dark wall alcoves.
- **Right Hand (Action & Magnetic Pull):** Grabs, throws, smashes vases/vials, flips chest clasps, lifts heavy lids, pulls wall levers and ceiling chains, turns keys, swings open doors/alcove shutters, and **force-pulls coins** (*Dungeons of Eternity* style: *pling-pling-pling!* straight into your hand).
- **Zero-UI Affordance Rule:** **Burnished brass / warm amber** = interactive, grabbable, or valuable. **Dark hammered iron** = structural or barred. **Matte stone** = architecture (except subtle proud loose bricks dusted with mortar).

---

## 2. The 7 Reusable VR Interaction Primitives

All 24 planned objects are driven by **7 small, composable controllers** in `src/world/` + `src/physics/` bound strictly to generator `sockets` and `colliderHint` (zero gameplay code inside `src/generators/`):

| # | Primitive | Tactile VR Feel & Behavior | Powers |
|---|---|---|---|
| **1** | **`MagneticCollectible`** | Point open/gripped right hand within ~`1.6 m` (`~35°` cone) → coins/gems/keys pop free and arc in staggered `65 ms` bursts into your hand/pouch with rising-pitch pentatonic *pling-pling-pling!* audio + crisp `15 ms` haptic ticks. | Gold coins, keys (optional assist), small gems |
| **2** | **`DirectGrabbable` + `Breakable`** | Physical grab & real VR throw velocity via Rapier dynamic bodies. Impacts above `~2.2 m/s` shatter `Breakable` props into 4–6 chunky procedural shards + dust/vapor pop + optional hidden coin scatter! | Clay vases, potion vials, skulls/bones, rubble stones, small crates, keys, relics |
| **3** | **`HingedPivot`** | 1-axis physical hinge with realistic weight/damping, angular-velocity wood/iron creak audio, open/closed latch detents, and optional `lockedByKeyId` / brass clasp gate. | Treasure chests, keyed doors, hinged wall alcove shutters |
| **4** | **`LeverAndRatchet`** | Constrained rotational arc (wall lever) or vertical pull stroke (ceiling pull-chain) with 5–6 tactile haptic ratchet notches (*clack-clack-CHUNK!*) triggering a linked `targetId` in `DungeonDirector`. | Forged wall levers, ceiling pull-chains |
| **5** | **`DiegeticPushButton`** *(built)* | Physical proximity push + pointer click with spring return and armed amber rune feedback. Reused for wall/floor triggers (hands, feet, or thrown weight!). | Lift pedestal, secret loose wall bricks, floor pressure plates |
| **6** | **`PendulumChain`** | Articulated 5–8 link Rapier chain suspended from ceiling/wall rings; naturally swings and clanks when brushed by your lantern, hand, or head, and can be grabbed and whipped. | Ambient hanging chains (and pull-chain upper links) |
| **7** | **`LanternReactive`** | Detects left-hand lantern flame within `~18 cm` to trigger persistent flame interactions per `virtualNodeId`. | Ignitable wall sconces, burnable cobwebs, chamber braziers |

---

## 3. Locked-In Master Asset Catalog (24 Cohesive Assets)

All gameplay states persist by `virtualNodeId` in `DungeonDirector.getNodeState(id)` so backtracking is 100% consistent.

### A. Mechanisms & Interactive Structures (`src/generators/props/interactive/`)
| Asset | Generator File | Sockets | Interaction & Payoff | Phase |
|---|---|---|---|---|
| **Push Button** *(done)* | `pushButton.ts` | `plungerGroup`, `capMat`, `runeRingMat` | Physical hand push / ray press (Lift Pedestal). | Done |
| **Floor Handles** *(done)* | `floorHandles.ts` | `moveHandle`, `rotateHandle` | Passthrough Lobby grid move/rotate alignment. | Done |
| **Treasure Chest** | `treasureChest.ts` | `claspPivot`, `lidPivot`, `lootAnchor` | Flip brass clasp + physically lift creaking curved lid → reveals glowing coin pile ready to force-pull + key/relic! | **M2** |
| **Alcove Shutter** | `alcoveShutter.ts` | `shutterPivot`, `latchSocket` | Small hinged oak/iron-grate cupboard door mounted in a `WallSlot` recess—physically swing open to loot hidden shelves. | **M2** |
| **Wall Lever** | `wallLever.ts` | `handlePivot`, `ratchetWheel` | Grab oak/brass bar on riveted iron plate; pull `90°` through toothed ratchet notches to raise a portcullis or unlock a cache. | **M2** |
| **Ceiling Pull-Chain** | `pullChain.ts` | `ringHandle`, `anchorTop` | Hanging iron chain with chunky brass pull-ring at `~1.55 m`; grab & pull down `25 cm` with heavy chain-ratchet clunks to trigger grates/alcoves/bells. | **M2** |
| **Portcullis Gate** | `portcullisGate.ts` | `gateLeaf`, `winchMount` | Heavy iron barred gate fitted in a doorway arch (`DungeonDirector.setEdgeBlocked`); rises with deep iron-chain grind when triggered. | **M2** |
| **Keyed Oak Door** | `keyedDoor.ts` | `doorLeafPivot`, `lockSocket` | Heavy banded oak door with brass keyhole; touch matching key → heavy tumbler *CLUNK* → physically push/pull open! | **M2** |
| **Secret Push-Brick** | `secretBrick.ts` | `plungerGroup` | Slightly proud beveled stone brick with faint mortar dust in a `WallSlot`; push in `2.5 cm` with stone scrape to unseal a secret niche. | **M2** |
| **Floor Pressure Plate** | `pressurePlate.ts` | `plateGroup` | Raised stone slab with 4 brass corner pins; step on it OR toss a heavy skull/stone/vase onto it to hold open a gate! | **M3** |

### B. Dynamic Physics Toys & Breakables (`src/generators/props/dynamic/`)
| Asset | Generator File | Sockets | Interaction & Payoff | Phase |
|---|---|---|---|---|
| **Hanging Clanking Chains** | `hangingChain.ts` | `anchorTop`, `link0..linkN` | Chunky forged oval links hanging near corridors/arches; swing & clank when brushed by hand or lantern; grabbable for pure VR tactility. | **M1** |
| **Breakable Clay Vases** | `clayVase.ts` | `centerOfMass` | 3 lathe variants (amphora, squat glazed urn, cracked jar) on alcove shelves & chamber corners. Throw to shatter into chunky terracotta shards + surprise coins! | **M1** |
| **Throwable Skull & Bone** | `cryptSkull.ts` | `centerOfMass` | Weathered stylized skull & femur tucked in niches; hollow bone clatter, great for smashing vases or weighting pressure plates. | **M1** |
| **Popping Potion Vials** | `potionVial.ts` | `centerOfMass`, `corkSocket` | Thick faceted glass bottles (emerald/amber/cobalt) in wall alcoves; throw to shatter with crisp glass *POP!* + glowing vapor puff. | **M3** |
| **Rubble Stones** | `rubbleStone.ts` | `centerOfMass` | Angular chiseled limestone chunks; heavy stone bounce & throwable tool for distant pressure plates or vases. | **M3** |
| **Splintering Small Crate** | `smallCrate.ts` | `centerOfMass` | Iron-hooped wooden supply box/cask in chambers; slam or throw hard to splinter into planks and spill hidden loot. | **M3** |

### C. Collectibles & Pickups (`src/generators/props/collectibles/`)
| Asset | Generator File | Sockets | Interaction & Payoff | Phase |
|---|---|---|---|---|
| **Stamped Gold Coins** | `goldCoin.ts` | `centerOfMass` | Chunky `~3.8 cm` octagonal antique-gold coins (singles & piles of 3–8). Hero showcase for **Force-Pull *Pling-Pling-Pling!*** vacuum into hand/pouch. | **M1** |
| **Forged Dungeon Keys** | `dungeonKey.ts` | `gripPivot`, `bitTip` | 3 silhouette- & alloy-coded keys (Brass Sun, Iron Cross, Verdigris Moon) hung in alcoves or hidden in chests/vases; snaps into matching locks. | **M2** |
| **Crypt Relics** | `cryptRelic.ts` | `centerOfMass`, `glowCore` | Ornate antique-brass astrolabe / chalice / idol in deep chambers; high-value run trophy with warm shimmer and harmonic chime. | **M3** |

### D. Diegetic Guidance, Readable Plates & Sensory Juice (`src/generators/props/decor/` + Wall Slots)
| Asset | Generator File | Sockets | Interaction & Payoff | Phase |
|---|---|---|---|---|
| **Engraved Lore & Hint Plates** | `lorePlate.ts` | `plateFace` | Cast-bronze & stone wall plates (`WallSlot: plaque`) with crisp, short readable text: depth milestones (`I, II, III...`), dry delver humor, and subtle hints (*"Mind the proud third brick"*, *"Light the sconces—these halls turn back on themselves"*). | **M1** |
| **Wayfinder Carvings & Inlays** | `wayfinderTrim.ts` | `chevronMount` | Subtle carved directional stone chevrons under forward doorway keystones, faint scratched explorer chalk marks, and warm-brass vs. rough-iron floor threshold strips distinguishing **Main Descent** vs. **Side Alcove**. | **M1** |
| **Ignitable Wall Sconces** | `wallSconce.ts` | `flameOrigin` | Unlit forged iron candle/torch sconces on walls. Hold your lantern close → warm *WHOOSH!* lights the sconce permanently for that `virtualNodeId` (organic player-built breadcrumb trail!). | **M1** |
| **Dripping Water & Puddle** | `drippingWater.ts` | `dripOrigin`, `puddleCenter` | Glossy dark puddle catching amber glint + rhythmic falling droplet + expanding ripple ring + spatialized *plink!* in `damp`/`deep` tiers. | **M3** |
| **Burnable Cobwebs** | `cobweb.ts` | `webRoot` | Upper-corner & alcove-mouth cobwebs you can swipe apart with your hand or singe away with your lantern flame (sometimes hiding a key peg or loose brick!). | **M3** |
| **Chamber Brazier** | `chamberBrazier.ts` | `emberBed` | Heavy wrought-iron tripod brazier anchoring `3×3` chambers; glows brighter when lit with your lantern as a memorable spatial landmark. | **M3** |

---

## 4. Baked-In Player Guidance System (Zero Floating HUD)

Because impossible $r = 1$ spaces intentionally fold back over your physical room, guidance must feel **100% physical, readable at `50 cm`, and fun to discover**:

1. **Main Path vs. Side Spur Language:**
   - **Main Backbone doorways** carry a subtle **carved keystone chevron** + warm **brass threshold inlay** pointing deeper.
   - **Dead-end Spurs** are framed as cozy **deep stone alcoves / treasure pockets** (rough iron trim, shuttered cubbies, clay vases, chests, or levers) so players eagerly explore every side turn without ever wondering which way progresses.
2. **Player-Created Breadcrumbs (`virtualNodeId`-Persistent):**
   - Igniting unlit wall sconces with your lantern leaves warm, permanent markers in visited junctions—if you turn a corner and see a glowing sconce, you immediately feel the spatial magic of recognizing a real place you've been.
3. **Readable World Storytelling (Short, Punchy, Witty):**
   - **Milestone Plaques** every ~10 tiles (`I`, `II`, `III`…) give a satisfying sense of descent depth.
   - **Bronze Delver Plates** (3–4 short lines max, high-contrast engraved parchment/brass typography readable at arm's length) teach mechanics diegetically (force-pull, breaking jars, spotting loose bricks, pulling chains) while adding personality and dry dungeon humor.
4. **Sightline-Safe Puzzle Wiring ($r = 1$ Aware):**
   - Since fog cuts off at `~1–2` tiles, every switch (`wallLever`, `pullChain`, `secretBrick`, `pressurePlate`) is placed within **1–2 tiles** of its target OR visibly linked by a **ceiling iron chain conduit** + **3D spatialized audio** (*heavy iron winch grind* emanating from the exact direction of the gate that just opened!).

---

## 5. Phased Implementation Roadmap

Build and verify one vertical slice at a time (each slice uses `preview.html?mode=props`, `test/generators.test.ts`, and a dedicated VR playtest):

### Milestone 1 — *"Tactile Exploration & Force-Pull"* (Highest Fun-Per-Hour First)
- **Primitives:** `MagneticCollectible` (force-pull *pling-pling!*), `DirectGrabbable` + `Breakable`, `PendulumChain`, `LanternReactive`.
- **Generators & World Wiring:** `goldCoin`, `clayVase` (+ shards & coin drops), `cryptSkull`, `hangingChain`, `ignitableWallSconce`, `lorePlate`, `wayfinderTrim`.
- **Player Experience:** Walk the crypt with your lantern, swipe clanking chains, light sconces as breadcrumbs, read funny/helpful bronze plates, smash clay vases in wall alcoves, and force-pull coins with crisp *pling-pling-pling!* audio and haptics.

### Milestone 2 — *"Locks, Levers, Chains & Chests"* (Core Dungeon Mechanics)
- **Primitives:** `HingedPivot`, `LeverAndRatchet` (+ existing `DiegeticPushButton`).
- **Generators & World Wiring:** `treasureChest` (physical clasp + hinged lid + coin burst), `alcoveShutter`, `wallLever` + `portcullisGate`, `pullChain`, `keyedDoor` + `dungeonKey`, `secretBrick`.
- **Player Experience:** Open physical hinged wall cubbies and treasure chests, pull ratcheting wall levers and ceiling chains to raise barred gates, push hidden stone bricks, and unlock iron-bound doors with forged keys.

### Milestone 3 — *"Deep Vault Juice & Polish"* (Atmosphere & Sandbox Toybox)
- **Generators & World Wiring:** `floorPressurePlate`, `potionVial`, `rubbleStone`, `smallCrate`, `cryptRelic`, `drippingWater`, `burnableCobweb`, `chamberBrazier`.
- **Player Experience:** Toss skulls/stones onto pressure plates, shatter glowing potion vials, burn away cobwebs hiding secret bricks, hear water dripping into glossy puddles, and hunt ornate brass relics in deep chambers.
