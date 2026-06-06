# Vercel homepage infrastructure globe ("Deploy once, deliver everywhere")

Replica: `../../vercel-globe/`. Reference run for an **inline-SVG component whose
geometry is JS-generated but whose motion is declarative SMIL** — a hybrid the
method file's "no `<animate>`/SMIL" guard would wave off. It isn't a sibling-skill
case: the *generator* is still JS in the bundle; SMIL is just the playback layer it
emits. Extract the generator + capture the emitted SMIL verbatim.

## Where everything was

- **Component:** chunk `38sbm37cgkcnq.js` (34 KB, lightly minified), export
  `DeployGlobe`. Found by grepping the downloaded bundle for the trace colours
  (`2C8CE1`/`45DEC4`), the testids (`globe-wireframe`, `deploy-node`), the SR copy
  (`Cascading pulses`), and the CSS-module stems (`fNfkpG`, `bkV04W`, `QBqKTa`) —
  all four intersected on that one file.
- **Geometry is a sphere, projected.** `<circle r=400 cx=400 cy=400>` + 9 meridians
  (elliptical arcs `M 400 800 A rx 400 0 0 0 400 0`, `rx ∈ ±{400,328.701,235.355,
  123.097},0`) + 9 parallels (horizontal chords). `viewBox="-1 -1 802 402"` crops to
  the top dome. `longitudeDivisions:8, latitudeDivisions:10, half:true`.
- **Grid coords → SVG:** nodes live on an integer grid `x∈[-3..3], y∈[0..5]`; `y=5`
  is the pole, `y=0` the equator, `SVG_y = (5−y)·80`. Routes are encoded as a
  **`directions` string** walked from an `origin` (`d`=down a meridian, `u`=up,
  `l`/`r`=along a parallel). e.g. node 0: `origin(3,5)`, `"ddd"` → `(3,2)`.
- **Two route sets** in the config: 5 **delivered** routes (`L[].deployment`,
  teal `#45DEC4`) and **20 deploy-cascade** routes (`I[]`, blue `#2C8CE1`, from the
  same 5 node origins fanning out, `delay:.15*i`).

## The mechanism (transcribe verbatim, don't model)

Each route is a static `<path>` (`d` = the walked segments) whose **stroke is a
`radialGradient`** with `gradientUnits="userSpaceOnUse"`; SMIL animates the
gradient's `cx/cy/r` along the path's waypoints (r 0→120→0) plus the path `opacity`,
so a ~120-unit glowing blob travels pole→node. Timing maps cleanly:
`dur = duration + repeatDelay` (teal: `3 + 1.5 = 4.5s`), with `delay`/travel baked
into the `keyTimes`. So **the emitted `<animate>` elements already encode the
generator's output** — capturing the DOM groups verbatim *is* the transcription;
no need to re-derive the projection (`matrixRelativeToOrigin`).

## State machine (the part a static snapshot hides)

`start → (2s) typing → building → (5s) deployed`, gated by `useInView`. Blue cascade
shows in start/typing/building; on `deployed` it fades out and the teal routes +
node pulses fade in (AnimatePresence, terminal until Replay). Terminal pill types
`~ vercel-site/ git push` → `building…` → `deployed` with the replay refresh-icon in
its right slot.

## The crack — measure the live signal over time

The first read came from one DOM snapshot: 5 teal routes, constant `#45DEC4` →
"static 5-route teal loop." Wrong on two counts only visible **live over time**:
the trace colour cycles **blue→teal**, and the route *count* is 20→5 across the
deploy cycle. Sampling `getComputedStyle(gradient)` / the rendered trace pixel every
0.4 s for ~24 s exposed both. Lesson: for a time-driven SVG, a single `outerHTML` is
a *phase*, not the design — drive the cycle and sample the driving values.

## Rebuild + verify

`scripts/build_globe2.py`: parse the two verbatim captures
(`vercel-globe/extracted/{deployed-state,deploy-cascade}.svg`) with **lxml** (NOT
bs4/html.parser — it lowercases `radialGradient`/`viewBox`/`keyTimes` and breaks
SVG), tag the deployed-only layers, resolve the design-system CSS vars to hex, wrap
the JS state machine + pill. Phase-locked single-frame diff (deterministic SMIL,
both `setCurrentTime`-aligned) of the deployed state: **mean |Δ| ≈ 0.4–1.2/255**,
globe box **982×492** on both — pixel-identical.

## Gotchas specific to this run

- **`node-module__dot` (r8) is `display:none` live.** Drop the class CSS and the
  gray disc covers the Vercel triangle — looked like blobby markers until hidden.
- **`setCurrentTime` phase-locks SMIL** → valid single-frame diffs without the
  temporal oracle. But the live mounts its teal loop at deploy-completion, so its
  SMIL local time carries an offset vs a from-zero replica; judge geometry/colour,
  treat the glow position as phase.
- **`browser-harness` `js()` caps long sleeps** (~10s `setTimeout` in
  `Runtime.evaluate` timed out). Chain short sleeps; the daemon was the "harness
  issue" the prior attempt hit — `pkill -f browser_harness; rm /tmp/bu-default.sock`
  resets a wedged socket.
