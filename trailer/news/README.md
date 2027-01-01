# Version news

One picture per version, made of shots from the running game. [v0.5.0.jpg](v0.5.0.jpg) comes from the list in [v0.5.0.js](v0.5.0.js).

```powershell
npm ci --prefix web
node trailer/news/render.mjs v0.5.0
```

This takes a few seconds and needs Edge or Chrome. It uses port 5190 or the next free one, so the game's own server can keep running.

## The next version

Copy the newest list, name it after the version and replace its scenes. Each scene has:

- `label` and `text`. The script stops when a text is too long for its picture.
- `play`, a scene that the real game plays, with its physics, hands and lantern. Every case of the [performance tests](../../web/apps/vr-game/test/perf/cases.ts) works here, through `findCase`. New mechanisms have such a case anyway. For a closer look, build a small room with `byHand` or `script`.
- `at`, the second at which the picture is taken, and `camera`, in metres from the floor in the middle of the tile where the player starts. -x is west, -z is north. `near` cuts away a wall in front of the camera.
- `exposure` if it needs another brightness than the rest of the list, and `size` for a scene that fills more than one cell.

`more` holds lines for what no picture can show, such as sound.

Then show it in the [README of the repository](../../README.md): near the top, change the path of the picture, its alt text and the line below it.

To find the best moment and camera, render one scene at twelve moments into `trailer/output/news/`:

```powershell
node trailer/news/render.mjs v0.5.0 --scene warden
```

The stone and iron textures are set to High. The pictures are brighter than the headset shows them, because the lantern is the only light and a small picture needs more. Older lists are a record of their picture. They may stop working when the game changes.
