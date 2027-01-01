# The Flooded Quarry — Art Direction

One hand-built fantasy quarry dungeon: stone, oak, and forged iron from the same workshop. Every view at arm's length (25 cm from a 50 cm tile center) needs bold stereo silhouettes first, and pores/fibers/wear second.

![Dry buttress, damp drain and blind recess](concepts/passage.png)

## Materials & Surface Language

- **Stone**: 26–34 cm irregular courses, broken corners, broad hewn planes, deep shadowed bedding joints, tilted faces, leaning joints, and occasional fractures (`brick_plain`/`brick_cracked` IDs select quarry stone).
- **Floors & rubble**: Uneven flagstones with broken corners, flush with the walking surface. Chips and grit gather in drifts along the wall foot so walls never end in a straight line.
- **Oak**: Dark grey-brown with long drying cracks, knots and bleached worn edges, never orange. Load-bearing stiles, rafters, and grips with iron collars. Fixed cross-braces belong to shutters; exposed spokes + protruding handle belong to movable wheels.
- **Iron**: Dark, hammered, mottled with brown rust, heavy (`mats.ironGrate`) with worn edges catching grazing lantern light. Use iron for all architectural hardware (tie-anchors, rings, cramps, vault rings—never decorative brass stars). Hanging chain uses ~19 mm stock, 105 mm pitch.
- **Water & moss**: Wet streaks darken stone and lower roughness; matte olive moss grows out of joints and along top ledges, thickest near the floor. Keep moisture deterministic across tile seams/backtracking and `gpuTextureBaker.ts` periodic noise periods exact integers, and wrap lattice cells with `wrapCell` (plain `mod` leaves seams on mobile GPUs). Flowing culvert water (`mats.flowingWater`) runs beneath `iron_grate`; drips fall from wet ceilings.
- **Gold, milestones & slates**: Reserve gold (`collectibleMetal`) strictly for loot (coins/gems) and active trace-seal fill. Handles and working parts are never brass. Depth milestones (`roman_plaque`) pair carved stratum depth bars (1–3) with 3D quarry 5-tally stones (`||||/`) and iron cramps; contextual delver notes (`delver_slate`) use matte chalked dark slate pinned with forged iron cramps (zero brass).

![Handholds, wheel, chain, lever and treasure pocket](concepts/contact.png)

## Depth & Motion Readability

- Taper broken stone back into shadowed mortar near tile cuts; keep shelves deep with thick sills, dark returns, and closed opaque backs even when emptied.
- Signal motion from construction: worn arc beside pivots, polished grip wood, iron latch strike plates, projecting handles only on working controls. Trace seal: brass start stud -> dark groove -> iron diamond, filling with reflected gold under lantern light (dark when the lantern leaves).

## Interaction Language

Build everything the player can work with from the shared parts in `core/workshop.ts`.

- **Can I touch it?** Worn oak between iron ferrules, or iron rubbed bright, is a grip and fills the fist (4–6 cm). Dark iron and aged oak are structure. Hidden controls use the same signs, only quieter: a squarer stone, a clean joint, a pale palm hollow.
- **How does it move?** Push stones, pull chains down, turn wheels, lift lids. Push stones end flush with the wall, so they also suit outer walls. Anything that needs a hand inside belongs on interior walls.
- **Did it work?** Resist first, lag behind the hand, land with a click, grind and thud.
- **Size**: At most about 40 cm wide and on one tile, also when open.

## Subterranean Vistas — The Sunken Quarry Cistern

Barred perimeter windows (`quarry_window`), cliff overlook balconies (`cliff_parapet` behind `balcony_door`), and the mid-dungeon Quarry Cableway reveal a colossal flooded Piranesi/Escher limestone cistern.

![Barred quarry window into the Sunken Quarry Cistern](concepts/vista_window.png)
![Cliff overlook balcony and mid-dungeon open-air vista lift](concepts/vista_balcony_lift.png)

- **Warm foreground vs. cool chasm**: Warm handheld lantern (~2700 K) lights near 25 cm stone/iron/oak; cool misty slate-blue chasm (~6800 K) uses analytic overhead sinkhole light + baked quarry stone normal maps (zero extra real-time lights, zero neon/emissive).
- **Three depth layers**: Near stereo anchors (2–6 m cliff crags, chains), mid aqueducts/broken bridges/Escher stairs (12–35 m) with frothy waterfalls and sinkhole light shafts, and far cliffs + warm amber beacon/alcove glow pools (35–75 m).
- **Zero-fade geometric occlusion**: Side-wall window embrasures (~42° baffle + closed opposite wall) and `balcony_door` shutters + 90° L-vestibules physically block `d_inf >= 2` and diagonal sightlines so visible vistas stay 100% bright with `alpha = 1.0`. Floor and ceiling kits stay opaque (shallow culverts/lightwells).

See [ASSET_HANDOFF_CHECKLIST.md](ASSET_HANDOFF_CHECKLIST.md#reference-dimensions-and-lighting) for numeric limits and [TESTING.md](../TESTING.md#manual-spot-checks) for checks in the game.
