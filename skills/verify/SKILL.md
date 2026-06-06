---
name: verify
description: >-
  Verify a replicated/extracted web component against its live original with
  quantitative oracles instead of the lossy human eye — the SHARED verify loop for
  every extraction modality (webgl, css-composite, svg-js-generator, canvas2d).
  Decides whether a mismatch is a real defect or just animation phase, proves which
  layer is at fault, and turns "looks a bit off" into a measured signal. Use after
  you have a replica and a live original to compare, ESPECIALLY when the component
  animates, when single-frame screenshots disagree but you can't say why, or when
  a user says "the colors/brightness are a little off."
---

# Verification oracles (shared across extraction skills)

> **Status: battle-tested.** Built across the Stripe `GradientNoiseGlobe` (perceptual,
> stochastic) and Vercel triangle-hero (animated procedural shader + CSS composite) runs.
> The temporal oracle below *cracked* Vercel: it disproved a months-old "it's just phase"
> hypothesis in one number and localized a missing CSS layer. See `examples/`.

The other skills extract a component (read the shaders, the generator, the computed CSS).
**This skill closes the loop**: it tells you whether what you rebuilt actually matches, and
when it doesn't, *what specifically* is wrong. It is deliberately modality-agnostic — the
oracle doesn't care whether the pixels came from WebGL, canvas2d, or a stack of blended
CSS gradients. Every extraction skill's "verify" step should hand off to here.

Driver: **browser-harness** (heredoc form, on `$PATH`) for capture; **`uv run`** for the oracles.

## Files in this skill (progressive disclosure)

- **`scripts/temporal_oracle.py`** — the headline tool. N frames per side → **time-averaged
  luminance** (persistent structure) + **temporal-std / "flicker"** (per-pixel motion) +
  12-strip profiles + `-avg`/`-std`/`-avgdiff` heatmaps. Alignment is per-target (env vars,
  see its header). Read it when you reach an **animated** component.
- **`scripts/diff_oracle.py`** — single-frame spatial oracle (mean-lum / HF-energy / MAE per region
  + luminance profile + heatmap). Necessary but **insufficient for anything that moves** —
  use it for static composites and as a quick first look.

---

## The one principle

**Measure a signal that is invariant to the thing you're confused about.** Don't argue about
pixels — find a statistic that *cancels out* the dimension you can't control, so the only
thing left is the real difference. This single move collapsed the whole Vercel hypothesis
space twice:

- Confused about animation **phase**? → compare the **temporal-std (flicker) field**. It's
  invariant to phase: a pixel that animates flickers the same amount no matter *when* you
  caught it. (Live's top showed `std=0.0` across 40 frames → not a dark phase, a *dead*
  region → a real defect. One number killed "it's just phase.")
- Confused about **compositing**? → read the **raw layer in isolation**. Live's raw shader
  matched the replica's (median 63 vs 66) → the shader was innocent → the bug *had* to be in
  the CSS layers above it. Ruled out the shader, uniforms, time-base, and noise in one shot.

Corollary: **a single frame of an animated component is almost never a valid oracle** — it
measures phase, not correctness. Promote to the temporal oracle the moment anything moves.

---

## Classify first — which oracle

| Component | Oracle |
|---|---|
| **Static** (declarative CSS, a frozen SVG, a non-animated composite) | `scripts/diff_oracle.py` — single frame is canonical; aim for low MAE + matching HF-energy. |
| **Animated, deterministic** (a time-driven shader, a CSS keyframe loop) | `scripts/temporal_oracle.py` — N frames; match the **time-averaged** field AND the **flicker** field. There's no single canonical frame. |
| **Animated, stochastic** (particle fields, spawned arcs, physics) | **Perceptual** — there is no frame to match and time-averaging a random field is weak. Compare silhouette, color distribution, density, motion character; isolate one layer at a time. (See the webgl skill's verify step.) |

> Decide this *before* you start screenshotting. Reaching for a pixel-diff on an animated
> field is the classic dead end — you'll "diagnose" a defect that is pure phase.

---

## Pipeline (deterministic-animated case — the temporal oracle)

### 1. Pin the capture conditions (or you'll measure your setup, not the component)
- **Same DPR on both tabs.** A replica and original on different-DPI monitors / browser zoom
  render the same code chunky-vs-fine. Check `devicePixelRatio` on both; pin it.
- **Focused tab.** A backgrounded tab throttles `requestAnimationFrame` to ~1 Hz and may pause
  on `visibilitychange`. Capture through a `new_tab`-foreground tab, `Page.bringToFront`.
- **Let the component reach steady state** (CSS opacity fade-ins, lazy mount on scroll).

### 2. Capture the alignment, then N frames per side
Get each canvas/element's device-px origin from `getBoundingClientRect()*devicePixelRatio`
(the css-composite skill's enumeration probe prints this). Then capture ~30–40 frames spread
across a few seconds — they do **NOT** need to be phase-aligned; time-averaging handles that.

```bash
browser-harness <<'PY'
new_tab("https://target.example/"); wait_for_load()
js("new Promise(r=>setTimeout(r,3000))")          # steady state
for i in range(40):
    capture_screenshot(f"/tmp/claude/live-{i:02d}.png")   # NUMBERED — see gotcha #1
    js("new Promise(r=>setTimeout(r,250))")
goto_url("about:blank")                            # stop the rAF loop (heat) the moment you're done
PY
```

### 3. Run the oracle and read the two fields
```bash
LIVE_ORIGIN="433,258" CANVAS_SIZE="2160,1440" \
  uv run scripts/temporal_oracle.py '/tmp/claude/rep-[0-9][0-9].png' '/tmp/claude/live-[0-9][0-9].png' /tmp/claude/t
```
- **`-avgdiff` flat but single frames differed wildly** → it was pure **phase**; you're done.
- **A persistent blob in `-avgdiff`** → a real defect; its *location* tells you the layer.
- **Flicker (`-std`) profiles diverge** → the animated region differs in *extent* or
  *amplitude*. A region static in one and alive in the other (`std≈0` vs `std>0`) is a
  structural/compositing defect, **not** phase. This is the single most diagnostic readout.

### 4. When a region still mismatches — isolate-and-measure (don't theorize)
Hold everything fixed except one variable, capture, measure. This is how you attribute a
brightness/color gap without deriving blend math:
- **Prove a layer innocent:** hide all siblings, set the suspect layer to `opacity:1`,
  screenshot, compare its raw stats to the replica's same-isolation capture. (Vercel: raw
  shaders matched → bug was in CSS compositing, not GLSL.)
- **Find the responsible variable:** toggle ONE thing per capture (an `isolation`, a
  `background`, an opacity), measure the region mean each time, watch which toggle moves the
  number toward the target. (Vercel: toggling the `isolation` boundary moved bloom lum 54→108
  toward live's 122 — that *was* the bug.)

---

## Gotchas (field-tested)

- **#1 Frame-glob contamination — namespace your experiment shots.** A loose `live-*.png`
  glob silently swallows your `live-shader-only.png` / `live-sr.png` isolation captures into
  the frame average (Vercel: live "flicker" jumped 4→25, all numbers garbage). Always use a
  **strict numbered glob** (`live-[0-9][0-9].png`) for the frame set, or write experiment
  screenshots to a different directory.
- **Live page chrome contaminates region means — mask or avoid it.** The original is a real
  page: heading text, buttons, grid-guide lines sit *over* the component and inflate any
  region mean (Vercel: the MID-band gap was entirely the "Build and deploy" heading + CTA
  buttons, not a hero defect — visible as text-row spikes in the luminance profile). Prefer
  text-free regions, read the **flicker** field (static text → std 0), and mask known UI before
  trusting a luminance ratio. A residual that lives exactly where the page's text is, is chrome.
- **`preserveDrawingBuffer:false` reads back blank.** A live WebGL canvas drawn with the
  default `preserveDrawingBuffer:false` returns all-zero pixels via `drawImage`/`readPixels`
  *outside* its rAF — and clip-based `Page.captureScreenshot` can return blank too. Use
  full-viewport `capture_screenshot` + crop, or read inside the draw loop.
- **Single-frame phase noise is ~±10%.** Don't chase a 10% region-lum difference between two
  single frames of a moving field — average frames first. Sub-10% after time-averaging is a
  match (it's within the residual you can't phase-align away).
- **Heat.** A continuous 60–120fps shader on *two* tabs cooks the machine. `goto_url
  ("about:blank")` / close tabs the instant capture finishes; don't leave them looping.
- **The measurement perturbs what it measures (observer effect).** Polling page state every
  frame from the driver (a `js()`/CDP round-trip per tick) throttles the very
  `requestAnimationFrame` you're sampling, producing phantom "freezes" in the signal — a fade
  read as frozen-then-snap that was actually smooth. Have the page **record its own trace** into
  an in-page array each frame and read it **once** at the end; and drive **real** input (CDP
  mouse moves), not synthetic events, when the handler path is what you're testing. A
  hover/decay defect is invisible to code-reading — only the signal-vs-time curve vs live
  exposes it (e.g. a one-line `dt` bug that zeroed the per-frame decay).

---

## Limitations / bail conditions

- **Stochastic systems have no canonical frame** and weak time-averages — fall back to
  perceptual comparison (silhouette / distribution / motion), per-layer isolation.
- **You can't align the canvases** (different aspect, cropped fold) → compare normalized
  crops or scale-invariant statistics (profiles, distributions), not raw MAE.
- The oracle measures *appearance*, not *mechanism* — a matching time-average can still hide
  a wrong easing curve. For motion fidelity, sample the driving variable over time (see the
  webgl skill's CSS-var frame sampler), don't just average pixels.

---

## Worked examples (instance-specific — kept out of the method above)

- **`examples/vercel-triangle.md`** — the temporal oracle's reference run: flicker field
  disproved "it's just phase," localized a missing `.gradient::before` vignette, then
  isolate-and-measure attributed a 2.3× brightness gap to a CSS `isolation` boundary. Replica:
  `../vercel-crack/`.
- Stripe `GradientNoiseGlobe` — the **stochastic/perceptual** end of the spectrum; its verify
  notes live in `../webgl/SKILL.md` (step 5) and `../webgl/examples/stripe-globe.md`.

When you finish a run that exercises the oracles, add `examples/<site>-<component>.md` here.
