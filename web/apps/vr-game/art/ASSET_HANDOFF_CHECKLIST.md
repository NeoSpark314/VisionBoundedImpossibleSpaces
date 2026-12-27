# Art Team Asset Handoff & Placeholder Replacement Checklist

Every locked-in prop for **Impossible Descent** (*"The Sunken Mason's Vault"*) now exists as a **registered, real-scale procedural generator** with its exact final file path, locked `sockets`, and `colliderHint`.

> **CRITICAL $r = 1$ LIGHTING RULE (Enforced by `test/generators.test.ts`):**
> **Zero self-illuminating walls and zero `THREE.Light`s in any wall kit or dungeon prop.** The lit wall candles in concept sheets `A1` / `B1` are mood-only references—in-engine, all wall sconces MUST remain **unlit (`emissive = 0`)** and every dungeon wall/prop material MUST use horizontal $r = 1$ lantern fog (`fog: true` + `hasLanternXzFog: true`) so nothing ever glows past the player's lantern cutoff!

The art & procedural-geometry team can upgrade **one file at a time** from `artStatus: "placeholder"` → `"polished"` **without touching any gameplay, physics, or world code**.

---

## How to Upgrade Any Placeholder to Final Sculpted Art (4 Steps)

1. **Open it live in Generator Studio**:
   ```powershell
   Set-Location web\apps\vr-game
   npm run dev
   ```
   Open `http://localhost:5174/preview.html?mode=props&prop=<prop_id>` (or use the **Cat** filter + **◀ / ▶** pager).
   - Check the **3D `AxesHelper`** markers—these show every required socket's exact origin & orientation.
   - Toggle **Lantern / Studio / Normals / Wire / Sweep** to inspect 3D bevel highlights at realistic grazing angles.
2. **Edit ONLY that prop's file** (`src/generators/props/<folder>/<file>.ts`):
   - Keep `id`, `category`, `requiredSockets`, socket local pivot conventions (e.g., `lidPivot` along rear hinge, `doorLeafPivot` along left jamb), and `colliderHint` scale intact.
   - Sculpt chunky `4–10 mm` 3D beveled forms using `GeometryBatcher` (`addBox`, `addBeveledStone`, `addBufferGeometry`) and shared `MaterialLibrary` materials (see [ART_DIRECTION.md](./ART_DIRECTION.md) & [PROCEDURAL_GENERATOR_GUIDE.md](./PROCEDURAL_GENERATOR_GUIDE.md)).
   - Flip `artStatus: "placeholder"` → `artStatus: "polished"`.
3. **Verify Automatically**:
   ```powershell
   npm run typecheck
   npm test
   npm run build
   ```
   `test/generators.test.ts` automatically validates sockets, bounds, determinism, and disposal across all 28 props.
4. **Check Advisory VR Guidelines** (shown live on the Generator Studio badge — soft targets, not hard failures) and commit locally.

---

## Master Prop Status Tracker (28 Registered Props)

### Hero Props (`src/generators/props/hero/` · Guide: `≤ 6` draws / `≤ 4,000` tris)
| Status | Prop ID | File | Locked Sockets | Studio Deep Link |
|---|---|---|---|---|
| **POLISHED** | `lantern` | `hero/lantern.ts` | `flameOrigin`, `flameMesh`, `gripPivot` | `preview.html?mode=props&prop=lantern` |
| **POLISHED** | `elevator_pedestal` | `hero/elevatorPedestal.ts` | `buttonMount`, `haloMat` | `preview.html?mode=props&prop=elevator_pedestal` |

### Interactive Mechanisms (`src/generators/props/interactive/` · Guide: `≤ 5` draws / `≤ 2,800` tris)
| Status | Prop ID | File | Locked Sockets | Sculpting Brief |
|---|---|---|---|---|
| **POLISHED** | `push_button` | `interactive/pushButton.ts` | `plungerGroup`, `capMat`, `runeRingMat` | Lift pedestal & reusable plunger |
| **POLISHED** | `move_handle` | `interactive/floorHandles.ts` | `brassMat`, `glowMat` | Lobby floor move compass |
| **POLISHED** | `rotate_handle` | `interactive/floorHandles.ts` | `brassMat`, `glowMat` | Lobby floor rotation handle |
| **PLACEHOLDER** | `treasure_chest` | `interactive/treasureChest.ts` | `lidPivot`, `claspPivot`, `lootAnchor` | Arched slatted barrel-lid, riveted iron straps, rear hinges & ornate brass clasp |
| **PLACEHOLDER** | `alcove_shutter` | `interactive/alcoveShutter.ts` | `shutterPivot`, `latchSocket` | Slatted oak-and-iron grate cupboard door for wall recesses + brass pull ring |
| **PLACEHOLDER** | `wall_lever` | `interactive/wallLever.ts` | `handlePivot`, `ratchetWheel` | Riveted iron backplate, toothed ratchet quadrant, turned oak-and-brass grip |
| **PLACEHOLDER** | `pull_chain` | `interactive/pullChain.ts` | `anchorTop`, `ringHandle` | Forged ceiling ratchet collar, hammered oval iron links & heavy brass pull ring |
| **PLACEHOLDER** | `portcullis_gate` | `interactive/portcullisGate.ts` | `gateLeaf`, `winchMount` | Spiked octagonal iron bars, riveted cross-rails & overhead winch drum |
| **PLACEHOLDER** | `keyed_door` | `interactive/keyedDoor.ts` | `doorLeafPivot`, `lockSocket` | Individual beveled oak planks, domed rivets, recessed brass keyhole & pull rings |
| **PLACEHOLDER** | `secret_brick` | `interactive/secretBrick.ts` | `plungerGroup` | Chiseled proud limestone block, faint mason glyph & dusty mortar lip |
| **PLACEHOLDER** | `pressure_plate` | `interactive/pressurePlate.ts` | `plateGroup` | Carved rune stone medallion slab + 4 antique-brass corner guide pins |

### Dynamic Physics Toys (`src/generators/props/dynamic/` · Guide: `≤ 3` draws / `≤ 2,000` tris)
| Status | Prop ID | File | Locked Sockets | Sculpting Brief |
|---|---|---|---|---|
| **POLISHED** | `hanging_chain` | `dynamic/hangingChain.ts` | `anchorTop`, `tipSocket`, `links` | Hammered octagonal-section links with weld seams & bolted ring mount |
| **POLISHED** | `clay_vase` | `dynamic/clayVase.ts` | `centerOfMass` | 3 lathe variants (amphora, urn, jar) + ear handles, shoulder ribs & fracture shards |
| **POLISHED** | `crypt_skull` | `dynamic/cryptSkull.ts` | `centerOfMass` | Chunky beveled brow ridge, zygomatic arches, nasal cavity & notched teeth |
| **POLISHED** | `potion_vial` | `dynamic/potionVial.ts` | `centerOfMass`, `corkSocket` | Octagonal thick glass flask, lantern-lit liquid, brass collar & wax cork |
| **PLACEHOLDER** | `rubble_stone` | `dynamic/rubbleStone.ts` | `centerOfMass` | Fractured ashlar corner chunks with cleaved planes & mossy underside tint |
| **PLACEHOLDER** | `small_crate` | `dynamic/smallCrate.ts` | `centerOfMass` | Recessed oak slat panels, diagonal bracing, iron hoops & splinter debris |

Use [Generator Studio](http://localhost:5174/preview.html?mode=props&cat=dynamic&sockets=0) to inspect the first three dynamic props. Switch **Seed** between 0 (amphora), 1 (glazed urn), and 2 (chipped storage jar). **Sockets** shows the pivots, including individual chain links.

- Call `buildClayVaseShards(mats, seed)` only when a vase breaks. The five pieces share the intact vessel's local coordinate frame. Each owns its geometry and provides a box hint and center of mass.
- The chain accepts `{ linkCount }` from 3 to 10. Drive the link pivots relative to the root. The mesh applies alternating quarter turns and `tipSocket` follows the last link. The cylinder hint covers the resting assembly.
- These generators provide geometry and attachment points. Gameplay still needs to trigger fractures and drive the link pivots.
- Vial seeds 0, 1 and 2 select emerald, amber and cobalt. The stopper and wax are children of `corkSocket`.

### Collectibles (`src/generators/props/collectibles/` · Guide: `≤ 2` draws / `≤ 1,200` tris)
| Status | Prop ID | File | Locked Sockets | Sculpting Brief |
|---|---|---|---|---|
| **POLISHED** | `gold_coin` | `collectibles/goldCoin.ts` | `centerOfMass` | Hand-struck beveled octagonal `~3.8 cm` coin with embossed mason emblem |
| **POLISHED** | `dungeon_key` | `collectibles/dungeonKey.ts` | `gripPivot`, `bitTip` | 3 bow silhouettes (Brass Sun, Iron Cross, Verdigris Moon) + warded bits |
| **POLISHED** | `crypt_relic` | `collectibles/cryptRelic.ts` | `centerOfMass`, `glowCore` | Graduated brass astrolabe with crossed gimbals and a glowing faceted amber core |

### Diegetic Guidance, Lore & Sensory Decor (`src/generators/props/decor/` · Guide: `≤ 3` draws / `≤ 2,000` tris)
| Status | Prop ID | File | Locked Sockets | Sculpting Brief |
|---|---|---|---|---|
| **POLISHED** | `lore_plate` | `decor/lorePlate.ts` | `plateFace` | Notched antique-bronze cartouche plaque + 4 corner rivets + inscription bed |
| **POLISHED** | `wayfinder_trim` | `decor/wayfinderTrim.ts` | `chevronMount` | Recessed mason's compass chevron relief with burnished brass inlay |
| **POLISHED** | `wall_sconce` | `decor/wallSconce.ts` | `flameOrigin` | Scrolled wrought-iron bracket, fleur backplate and unlit beeswax candle |
| **PLACEHOLDER** | `dripping_water` | `decor/drippingWater.ts` | `dripOrigin`, `puddleCenter` | Irregular glossy wet stone puddle film + animated teardrop & concentric ripples |
| **PLACEHOLDER** | `cobweb` | `decor/cobweb.ts` | `webRoot` | Sagging translucent dusty corner silk strands catching warm amber rim light |
| **POLISHED** | `chamber_brazier` | `decor/chamberBrazier.ts` | `emberBed` | Clawed forged tripod legs, riveted fire-cage ribs & fog-bounded ember bed |

---

[Lore plates](http://localhost:5174/preview.html?mode=props&prop=lore_plate&seed=7&sockets=0) use seeds 0–7 for the eight inscriptions in `src/generators/core/delverLore.ts`. Studio shows every entry. Live guild walls select only the candle, navigation and flavor entries. The plate face and bronze lettering share the same horizontal lantern cutoff as the wall.

[Wayfinder trim](http://localhost:5174/preview.html?mode=props&prop=wayfinder_trim&sockets=0) points along local +X. Forward room transitions carry the brass mark on the keystone and floor of the approach tile. An iron strip marks a side path. The reverse face carries no new arrow.

## Architectural Kits (`preview.html?mode=walls` & `?mode=tiles`)

All **13 wall kits** (9 single-tile + 4 sliced multi-tile spans under `src/generators/walls/`), 3 floor kits (`src/generators/floors/`), and 4 ceiling kits (`src/generators/ceilings/`) are active and auto-validated by `test/generators.test.ts` (enforcing zero self-illumination, universal `WallSlot` keep-outs, and the $r = 1$ corner-safe recess bound `<= 0.46`).

### Multi-Tile Wall Spans (`src/generators/walls/` · Previewed assembled in `preview.html?mode=walls`)
| Status | Wall Kit ID | Spans | File | Sculpting Brief |
|---|---|---|---|---|
| **POLISHED** | [`grand_arch_alcove`](http://localhost:5174/preview.html?mode=walls&page=2&panel=1) | 2 tiles | `walls/vaultBays.ts` | Vaulted tomb with a segmented stone arch, bronze sun seal, funerary urns and uneven spear rail |
| **POLISHED** | [`sluice_works`](http://localhost:5174/preview.html?mode=walls&page=2&panel=3) | 2–3 tiles | `walls/vaultBays.ts` | Sealed timber sluice with a worn cog and staggered iron weights |
| **POLISHED** | [`urn_gallery`](http://localhost:5174/preview.html?mode=walls&page=3&panel=0) | 2–3 tiles | `walls/vaultBays.ts` | Uneven shelves of sealed jade and terracotta vessels with a tall central or outer bay |
| **POLISHED** | `guild_relief_wall` | `2–3` tiles (`1.0–1.5 m`) | `walls/multiTileWalls.ts` | Sweeping 2–3-tile Mason's Guild carved frieze with outer pilasters, molded entablature rails & non-emissive antique-brass geometric inlay |

- Select **Left**, **Center** or **Right** in the wall catalog for a perspective view half a tile from the face. Try [the tomb under lantern fog](http://localhost:5174/preview.html?mode=walls&page=2&panel=1&view=center&light=fog&seed=7). Change **Seed** to move the focal detail and vary wear. Use `&span=2` to inspect shorter runs.
- The wheel, weights and urns are static wall details. A reserved mount overlapping the opening replaces that slice with solid masonry and closes the exposed sides.
- Inspect the [two-tile](http://localhost:5174/preview.html?mode=walls&page=2&panel=2&span=2) or [three-tile](http://localhost:5174/preview.html?mode=walls&page=2&panel=2&span=3) guild frieze. The shared span seed picks one inscription bay. Gameplay mounts take priority over carving.
- Multi-tile walls slice cleanly along tile boundaries (`ctx.span.index = 0 .. length - 1` along local `+X`) so `TileReconciler` can stream tiles in/out of $V_\square$ with zero pop and `WallSpanPlanner` automatically places them on contiguous room perimeters and straight corridor walls.
