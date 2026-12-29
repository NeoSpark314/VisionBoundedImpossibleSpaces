# The flooded quarry

One hand-built fantasy dungeon. The stone, oak and iron all come from the same workshop. Vary how the place was built, where water collects and what has worn loose. Every view should have one shape you can recognize with the lantern moving.

![Dry buttress, damp drain and blind recess](concepts/passage.png)

## Read it from 25 cm away

At the center of the smallest tile a player is only 25 cm from the wall. Judge the nearest hand-sized patch first. Use uneven broken corners, a few broad stone planes and dark bedding joints. The wall needs real silhouette changes in stereo. Reserve high frequencies for pores, fibers, pitting and wear.

- **Stone** carries the weight. Courses typically start around 26–34 cm tall. Break their rhythm with unequal cuts, narrow packing courses, tilted faces and occasional deep fractures. The legacy `brick_plain` and `brick_cracked` IDs select quarry stone.
- **Oak** carries loads. Use broad stiles, overhead rafters and grips with iron collars. A cross brace with a fixed pin belongs to a shutter. Exposed spokes and a projecting handle belong to a movable wheel.
- **Iron** is hammered, oxidized and heavy. Leave enough clean metal for the lantern to pick out a worn edge. Use forged `ironGrate` for architectural wall tie-anchors, mooring rings, cramps, tie-rods, and vault hardware (never decorative brass stars/sunbursts). The hanging chain uses roughly 19 mm stock and 105 mm pitch.
- **Water and moss** change the reflected light. Wet streaks darken rock and lower roughness. Olive growth stays matte. Vary moisture locally using the quarry seed. A shared block keeps its colour across tile boundaries and on return visits. Flowing culvert water (`mats.flowingWater`) sits beneath iron grates and ambient drips fall from wet ceilings. Keep every periodic noise `period` in `gpuTextureBaker.ts` an exact integer so UV tiles never show wrap seams.
- **Gold** is strictly reserved for loot (coins, gems) and active interactive feedback (trace-seal fill). Keep the raised stamp, bright rim, static resting stacks/leaners, top-down staggered flight and rising collection sound.
- **Milestones & Wayfinding**: Depth milestones use pure 3D carved quarry 5-tally stones (`||||/`) pinned with forged iron cramps (zero printed canvas plaques). Live lore plates and brass doorway chevrons are retired until redesigned to fit the raw flooded quarry.

![Handholds, wheel, chain, lever and treasure pocket](concepts/contact.png)

## Spend depth behind the wall

Taper broken stone back into the mortar near a tile edge. Keep chipped roots in shadow and rounded working surfaces within reach. Give a shelf a thick sill and dark returns. Leave enough room to see the object against its back. Every recess should look closed even after the player empties it.

## Subterranean vistas — The Sunken Quarry Cistern

Occasionally a barred perimeter window, abyssal floor grate, cliff overlook balcony, or open-air lift breaks the cramped stone passages and reveals the colossal flooded Piranesi/Escher limestone cistern beneath the floor.

![Barred quarry window into the Sunken Quarry Cistern](concepts/vista_window.png)
![Abyssal floor grate over the flooded cistern shaft](concepts/vista_abyss_grate.png)
![Cliff overlook balcony and mid-dungeon open-air vista lift](concepts/vista_balcony_lift.png)

- **Warm foreground vs. cool abyss**: Keep the near 25 cm stone jambs, forged-iron bars, and oak rails lit solely by the warm amber lantern (`~2700 K`), framing a cool misty slate-blue chasm (`~6800 K`) lit analytically by indirect overhead sinkhole light—zero extra real-time lights and zero neon/sci-fi glow.
- **Living cliff rock & Piranesi masonry**: Fuse rough stratified craggy cliff ledges and jagged rock overhangs with stacked blind arches, broken arched aqueducts, crooked Escher staircases, cantilevered oak hoists, and hanging rusty chains so the cistern feels carved straight out of living quarry bedrock.
- **Three depth layers**: Pair near-field stereo anchors (`2–6 m` flanking buttresses, wet ledges, and hanging hoist chains) with mid-distance crossing arched aqueducts / Escher stair flights (`12–35 m`), frothy backlit waterfalls with splash mist and overhead sinkhole light shafts, and far stratified cavern cliffs + soft warm amber glow pools tucked inside recessed gallery alcoves (`35–75 m`) for instant scale.
- **Zero-fade geometric occlusion**: Outdoor vistas never fade in unnaturally from darkness. Side-wall `quarry_window` embrasures (`~42°` baffle + closed opposite wall), recessed `abyss_grate` shaft collars, and `cliff_parapet` balconies guarded by heavy counterweighted telescoping oak-and-iron doorway shutters (`balcony_door`) + 90° L-bent stone vestibules physically block every `d_inf >= 2` and diagonal sightline, letting every visible vista shine at 100% brightness while preserving `alpha = 1.0`.

## Show how things move

A player should be able to predict motion from construction. Put a worn arc beside a pivot, polished wood at the grip and iron where a latch strikes. Keep decorative braces pinned flat. Reserve projecting handles for working controls.

The trace seal starts with a brass stud. A dark channel leads to an iron diamond. Gold appears as the hand moves along the channel and catches the lantern like a coin. Use reflected light for feedback. The dungeon stays dark when the lantern moves away.

For placement limits, recess dimensions and lighting settings see the [reference measurements](ASSET_HANDOFF_CHECKLIST.md#reference-dimensions-and-lighting).

These images guide form and surface treatment. They are concept art. Use the [studio checks](ASSET_HANDOFF_CHECKLIST.md) to judge the generated geometry and the [interaction notes](INTERACTIVE_WORLD_PLAN.md) for what players can do.
