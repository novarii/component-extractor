# Example: Vercel triangle hero — CSS composite extraction

Full narrative: `../../vercel-crack/HANDOFF.md`. Replica: `../../vercel-crack/index.html`.
This file is the **css-composite lens**: the layer graph and the two coupling defects.

## The composite (top to bottom z-order, inside `.gradient`, which is the isolation boundary)
1. **shader** `<canvas>` — grayscale WebGL2 field, `opacity:0.3`, `mix-blend:normal`. Backing
   1080×720 (NOT 2×). Extracted with the **webgl** sibling skill (verbatim GLSL + uniforms).
2. **rainbow** `<div>` — `mix-blend-mode: hard-light`, `background-color:#000` under
   `conic-gradient(from 180deg at 50% 70%, rgba(0,0,0,0) 0deg, rgba(0,89,171,.8) 72deg,
   rgba(15,255,169,.8) 144deg, rgba(255,206,32,.8) 216deg, rgba(197,0,0,.8) 288deg,
   rgba(0,0,0,0) 360deg)`.
3. **vignette** `.gradient::before` — `position:absolute; inset:0; z-index:100; mix-blend:
   normal; background: radial-gradient(150% 150% at 50% 150%, rgba(0,0,0,0) 0%, rgba(0,0,0,0)
   50%, rgb(0,0,0) 76%)`. **The layer the first attempt missed.**
4. **blackout** `<svg>` — 4 decorative black hatch paths in `<g transform="scale(1.1111)">`.
5. **triangle** `<svg>` — wireframe, in `.layer-triangle` *outside* `.gradient` (so the
   vignette/blend don't touch it).

`.hero` is plain (black bg, NO isolation). The blend-isolation context is the **`.gradient`
wrapper** (`z-index:0`, transparent bg).

## Defect 1 — missing pseudo-element (structural)
The radial vignette lives on `.gradient::before`. The prior attempt checked only the *hero's*
`::after`, declared "no vignette," and the replica's field stayed bright to the top. The
enumeration probe (sweep `::before`/`::after` of **every** descendant, with z-index) surfaced
it. Adding it crushed the upper/side field to static black, matching live.

## Defect 2 — isolation boundary (brightness/color)
Putting `isolation:isolate` + black bg on `.hero` made the rainbow `hard-light` blend against
**black** → composite lum 54, sat 0.61 (dark, oversaturated). Live isolates at the
**`.gradient`** wrapper (transparent) → blends against shader-over-transparent → lum 73, sat
0.19, matching exactly. **2.3× swing from the stacking context alone**, identical markup. The
fix: move `z-index:0; isolation:isolate` to `.gradient`, remove isolation from `.hero`.

## Computed-not-authored facts that bit
- Authored stylesheet: white bg / pastel / yellow-first. **Runtime computed:** black bg /
  saturated 0.8-alpha / blue-first. CSS vars overridden at runtime.
- Authored `scale(1.7)` on the gradient wrapper → computed `none` at desktop width (only fires
  at narrow `@container` widths).

## Verified with
`../../verify/` — temporal oracle (flicker field for the structural defect) + isolate-and-
measure (the brightness attribution table). See `../../verify/examples/vercel-triangle.md`.
