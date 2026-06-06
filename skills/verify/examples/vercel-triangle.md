# Example: Vercel triangle hero — the temporal oracle's reference run

Full narrative: `../../vercel-crack/HANDOFF.md`. Replica: `../../vercel-crack/index.html`.
This file is the **verify-skill lens**: what the oracles measured and decided.

## Target
vercel.com/home hero: a grayscale WebGL shader (opacity 0.3) under a conic rainbow
(`hard-light`), a radial-vignette pseudo-element, and a wireframe SVG triangle. **Animated,
deterministic** (procedural noise, `time` advancing 0.5/s) → temporal oracle, not single-frame.

## Alignment (passed to temporal_oracle.py)
- replica hero → device origin `(0,0)`; live canvas → `(433,258)` (rect.left 216.5 × DPR2).
- canvas size `2160×1440` device (CSS 1080×720 @ DPR2). Backing store 1080×720.
- `LIVE_ORIGIN="433,258" CANVAS_SIZE="2160,1440"`.

## What the flicker field decided (the headline)
A prior hypothesis held the top-vs-bottom brightness mismatch was **animation phase**. The
single-frame oracle couldn't refute it. The temporal-std (flicker) profile did, in one row:

```
live flicker (top→bottom): [0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.8, 1.4, 3.8, 5.0, 4.7, 4.1]
```

The top five strips are **std = 0.0 across 40 frames** — not a dark *phase*, a *dead* region.
Persistent ⇒ a real defect ⇒ "something static is crushing the top to black." That pointed at
a missing CSS layer (the `.gradient::before` radial vignette), found via the css-composite
enumeration probe. After the fix, flicker ratios snapped to **0.99 (FLANKS) / 1.00 (top
strips, both static)**.

## What isolate-and-measure decided (brightness/color)
Residual: replica ~2.3× too dark and oversaturated. **Raw-layer readback** proved the shader
innocent — live raw shader median 66, replica 63 (match). So the gap was compositing. Then
**toggle one variable per capture, measure the region mean**:

```
shader+rainbow bloom lum   live target 122
  A isolate at .hero (black bg)        54   <- baseline (the bug)
  B shader opacity 1.0                 68
  C no isolation + transparent bg     100
  E isolate at .gradient (transparent) 108  <- the fix; sat 0.31 vs live 0.37
```

The `isolation` boundary was the single variable that moved it. Final region match after the
fix: bloom lum 73.1/sat 0.19 vs live 72.1/0.19; flanks within ±1 lum, ±0.01 sat.

## Gotchas this run minted
- **Frame-glob contamination:** a `live-*.png` glob swallowed `live-sr.png` /
  `live-shader-only.png` isolation captures → live "flicker" jumped 4→25, all numbers wrong.
  Fixed with `live-[0-9][0-9].png`. (Now gotcha #1 in the skill.)
- **Live chrome contaminates means:** the residual MID-band gap was entirely the page's white
  heading + CTA buttons (luminance-profile spikes at the text rows), not a hero defect.
- `preserveDrawingBuffer:false` on the live canvas → `drawImage`/`readPixels` read blank
  outside rAF; isolate via CSS + full-viewport screenshot instead.
