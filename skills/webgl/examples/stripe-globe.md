# Example run — Stripe `GradientNoiseGlobe`

> A worked record of one extraction, kept out of `SKILL.md` so the method there stays
> instance-free. This is the "if stripe.com vanished, would I still need it?" → **no** pile:
> exact module IDs, captured constants, and the recovery story. Useful as a concrete example
> of the method, not as method itself. Future runs should add a sibling file here
> (`examples/<site>-<component>.md`) rather than threading specifics back into `SKILL.md`.

Replica + extracted assets live in `../../stripe-money-movement/`.

## What it is
`stripe.com` → "Access borderless money movement with stablecoins and crypto" =
**`GradientNoiseGlobe`** (Three.js, WebGL2, **main-thread render** — the only worker,
`dotGeneration.worker.js`, is *pure geometry compute*, not an offscreen renderer).

## How it was recovered
- **Assets:** `map_dots.png` (alpha = land mask the generator scatters onto), `palette`.
- **Generator:** Fibonacci-sphere → Poisson jitter → kept where mask alpha > 0 (ported from
  the worker; captured worker input confirmed `dotCount 60000, radius 2, poissonJitter 0.75`).
- **Shaders** (webpack string modules): dot vtx `49708` / frag `64875`; shell `3536`/`59238`;
  atmosphere `46766`/`17569`.
- **Pillar 1–3 (live GL instrumentation, `_glcap.js`):** every uniform + camera matrix —
  replaced an eye-tuned `S=100` world-scale hack and a 2× `u_canvasHeight` bug.
- **Pillar 4 (scene graph, `_scenecap.js`):** one dump → `{Mesh:13, Line2:5, Points:1}`,
  `occluders:[Mesh]`, `depthTestOff:[Points,Mesh]`, `animatedExtent: Line2 via u_visibleRange`.
  Every 4th-pillar fact below came from this dump (each had cost a multi-turn back-and-forth
  before the tool existed).
- **Arc/pill system (source-read, the `er` class):** spawn cadence, color tables, pill state
  machine, plus live-sampled `--ui-*` CSS vars for the overlay motion curve.

## Captured constants (the instance values)
| thing | value |
|---|---|
| camera | pos `(0,0,11.7)`, **fov 25°**, near `0.1`, far `1000` |
| globe | centered at world `(0,-1,0)`, `u_radius 2` |
| dots | `u_dotSize 0.12`, `u_canvasHeight` = **CSS** height (e.g. 728), refHeight 800, **17,925** points drawn, material `depthTest:false` (exempt from occlusion) |
| dot gradient | stops `[0.024, 0.379, 0.794]`, angle 225°; colors top/mid/bottom |
| depth fade | front `0.25`, back `-0.1`, min `0.15`, curve `2` |
| corona | participation 0.2, burst 0.6, flightDur `8.857`, fadeDur `1.714`, launch `6.667` |
| occluder | `backgroundSphere` = `SphereGeometry(0.993·r)`, `colorWrite:false, depthWrite:true, renderOrder -1` |
| arc markers | `PlaneGeometry(.4,.4)` **Mesh** (not Sprite), oriented `setFromUnitVectors((0,0,1), normal)`, `markerScale 0.2` (main) / `0.12` (simple), texture `createMarkerTexture` (glow halo 25% + ring + white core), sequential `easeOutCubic` reveal (600/550 ms main, 300/250 simple) |
| arc lines | fat `Line2`, draw-on then **retract** start→dest via `u_visibleRange` (`lineRetreat 2200 ms` main / `800 ms` simple, `easeInOutCubic`) — not a fade; `depthTest:true` (occluded behind globe) |
| arc spawn | main `maxActive 4`, 1500–4000 ms, peak `0.1–0.275`, anti-bunch 80 px, right-edge exclusion 0.3; simple `maxActive 3`, 800–2000 ms; color pairs from `Q`/`ee` |
| pills | wallet icons (`ei` array → `wallets.data.js`), `getRandomUIData` (amount `floor(999·rand)+1`, currency CASH if Phantom else USDC/USDB), rides 5%→95% (`uiTravelEndT 0.95`) and floats radially off the line `arcPt + r·lerp(.01,.25,d)` |
| render | `pixelRatio = min(devicePixelRatio, 2)`, `outputColorSpace srgb` |

## Genuinely not matchable
City-DB endpoints and rotation phase — stochastic-instant, not pixel-matchable. Approximate
the *mechanic* (arcs between visible land points), not the exact sequence.
