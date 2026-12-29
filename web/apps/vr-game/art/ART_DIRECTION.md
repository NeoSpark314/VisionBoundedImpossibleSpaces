# The flooded quarry

One hand-built fantasy dungeon. The stone, oak and iron all come from the same workshop. Vary how the place was built, where water collects and what has worn loose. Every view should have one shape you can recognize with the lantern moving.

![Dry buttress, damp drain and blind recess](concepts/passage.png)

## Read it from 25 cm away

At the center of the smallest tile a player is only 25 cm from the wall. Judge the nearest hand-sized patch first. Use uneven broken corners, a few broad stone planes and dark bedding joints. The wall needs real silhouette changes in stereo. Reserve high frequencies for pores, fibers, pitting and wear.

- **Stone** carries the weight. Courses typically start around 26–34 cm tall. Break their rhythm with unequal cuts, narrow packing courses, tilted faces and occasional deep fractures. The legacy `brick_plain` and `brick_cracked` IDs select quarry stone.
- **Oak** carries loads. Use broad stiles, overhead rafters and grips with iron collars. A cross brace with a fixed pin belongs to a shutter. Exposed spokes and a projecting handle belong to a movable wheel.
- **Iron** is hammered, oxidized and heavy. Leave enough clean metal for the lantern to pick out a worn edge. The hanging chain uses roughly 19 mm stock and 105 mm pitch.
- **Water and moss** change the reflected light. Wet streaks darken rock and lower roughness. Olive growth stays matte. Vary moisture locally using the quarry seed. A shared block keeps its colour across tile boundaries and on return visits.
- **Gold** is a deliberate exception to the large silhouettes. Keep the raised stamp, bright rim, staggered flight and rising collection sound.

![Handholds, wheel, chain, lever and treasure pocket](concepts/contact.png)

## Spend depth behind the wall

Use 50 cm as the minimum and default. Keep the resting chest-height relief at or below 35 mm on that tile. A 105 mm blind recess can house a 93 mm crank grip. A pulled stone can travel with the hand. It must leave an opaque, closed back when removed.

On uninterrupted interior quarry walls, let chipped roots and mortar recede up to 48 mm behind the boundary. Keep the proudest stone within 22 mm of the passage side. Use the resulting 70 mm range for uneven crowns and deep joints. Taper the setback to zero before the tile cut so a shallow neighbor can share the same edge. Keep these crevices sealed and purely visual.

Classify a wall by the fitted physical grid each time it mounts. If any slice faces the perimeter or an excluded cell, use solid masonry or a continuous relief. Put blind shelves on interior faces only. The fitted grid cannot certify that the player's hand or controller has a clear path. Keep the pickup near the lip and allow aim-assisted collection from the passage. See the [Meta Quest activity space guidance](https://www.meta.com/quest/safety-center/).

At 50 cm the shuttered niche has a 220 mm opening and a 115 mm return. The item center sits about 52 mm inside. Make the back read deeper with dark returns and a broad shelf. Preserve the full collision wall, the closed back and the lantern cutoff. Give extra triangles to chips, rounded grips and iron collars before adding more objects.

Two or three connected wall slices can carry a larger composition. Each slice owns its geometry. A neighboring slice can disappear without taking a control or its state with it. Never cut a view through to another virtual visit.

The player lantern is the only light during exploration. No fixtures, flames, embers, glowing loot, baked light pools or emissive hints. At 50 cm the horizontal fade starts at 18 cm and reaches black at 45 cm from the clamped lantern center. Optional lantern shadows attenuate that same source. Use 78% strength to leave a little reflected-looking light in shadow. Review the asset under neutral light too, then check it again with **Lantern + Fog**.

These images guide form and surface treatment. They are concept art. Use the [studio checks](ASSET_HANDOFF_CHECKLIST.md) to judge the generated geometry and the [interaction notes](INTERACTIVE_WORLD_PLAN.md) for what players can do.
