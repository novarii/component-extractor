# Worked example — resend.com hero "floating cube"

Reference run for the `webgl` skill. Replica + full write-up in
`../../resend-floating-cube/`. This file is an example *of* the method (exact IDs,
captured constants, recovery stories), not the method itself.

## One-line outcome

The hero cube is a **Spline scene** (`@splinetool/runtime@1.10.76`,
`resend.com/static/cube.splinecode`) on Three.js **r149**, main-thread WebGL2. Rebuilt
dependency-light on Three r160 (`MeshPhongMaterial` + injected fresnel) from live capture.

## Classify

```
canvas present, getContext('2d') does NOT throw  → main-thread render (not OffscreenCanvas)
getContext('webgl2') truthy                       → WebGL2
no global THREE / no __r3f / no spline globals     → library bundled, identify later
```
The cube is the `<canvas>` (parent `animate-webgl-scale-in-fade`, wrapper `grayscale`).
A sibling `cube.mp4` (0×0) is the `detect-gpu` fallback, **not** the live hero — don't be
fooled into the "just download the video" branch.

## What cracked it: instrument, don't grep

Turbopack chunk names are obfuscated and R3F-style intrinsic strings (`"boxGeometry"`,
`"meshStandardMaterial"`) **did not exist** — because it's not R3F, it's Spline emitting
`NodeMaterial`. Static grep was a dead end. The live hooks were the whole game:

- `_glcap.js` → 1 WebGL2 ctx; `drawElements(count=2148)` (one cubelet's indices) × ~many.
- `_scenecap.js` → scene index 2 = the cube: `{Mesh:32, Group:33, SpotLight:1,
  DirectionalLight:1, HemisphereLight:1, Camera:2}`. The other ~37 scenes are
  post-processing passes (1 fullscreen `Mesh`, `depthTest:false`, uniforms `range` /
  `focusRange` → DoF/temporal). `passMeshCounts` from a `render` hook confirmed it:
  `{1: ~3600, 32: ~240}` — i.e. ~15 fullscreen post passes per cube draw.

## The four pillars recovered

1. **Live GL** — confirmed WebGL2, draw counts.
2. **Scene graph** (`_scenecap`) — 27 cubelets `BoxGeometry 100³` (vCount 600 = rounded box)
   + 5 intro bars `50×430×108`, under nested rotation groups
   `Cube → rotation → section N → Cube Instance → mesh`.
3. **Render camera** (hook on the live `renderer.render`, filter `sceneMeshes>20`) —
   projection matrix had `pm[15]=1, pm[11]=0` ⇒ **OrthographicCamera** (the `fov:45` /
   `near:-50000` on the object were red herrings). pos `(576,576,576)`→origin, half-h 274.7.
4. **Material** — `material.fragmentShader` is compiled GLSL; functions `spe_blend`,
   `sphericalTexture`, `customColor`, `fresnel`, `matcap`, `rainbow` ⇒ **Spline**. Model is
   **BlinnPhong** (`material.specularShininess`), params in packed `nodeU*` uniforms:
   `nodeU9 #0a0a0a` (diffuse), `nodeU12 #333333` (specular), `nodeU13 5` (shininess),
   fresnel `nodeU17 #d8d8d8 / 0.1 / pow 2`. ~7 distinct cubelet materials; ~6 use a 128²
   halftone dot texture (`sphericalTexture`).

## Animation (rAF sampler into a `window` array, 120 fps)

- Tumble: **constant 36°/s about X (`Cube` group) and Y (`rotation` group)**, locked → 10 s
  per revolution. Quaternion→angle was linear in t (35.8–36.1°/s), axes `-X` / `-Y`.
- Twists: re-found `section*` groups every frame (they re-parent cubelets, so a static ref
  goes stale). Pattern = **180° half-turn (~1.6–1.8 s eased) → hold 3–5 s → reverse**, then
  a different layer. Never net-scrambles → modelled as twist-out-and-back on a temp pivot.

## Gotchas hit (new + confirmations of SKILL.md ones)

- **Inject gotcha, twice.** `addScriptToEvaluateOnNewDocument` and
  `Emulation.setEmulatedMedia` both apply per-target — set on the current session then
  `Page.reload`. Calling `new_tab` *after* setting them gives a fresh target without them
  (first `__scenecap` dump returned `renderers:null`; first reduced-motion test was a false
  positive until reloaded in-place).
- **`flat` is a reserved GLSL word** — naming an `onBeforeCompile` variable `flat` silently
  blanked the cube (VALIDATE_STATUS false). Check `console.error` when meshes vanish.
- **ACES crushed the dark cube to black** — the original outputs **Linear**. Switching
  Three to `NoToneMapping` + sRGB output + low hemisphere fill restored the studio contrast.
- **Confirmed:** "a video in the network list is not the render" (here `cube.mp4` is the
  detect-gpu fallback); "read the camera matrices, not the camera object's props" (the
  ortho projection was only obvious from `projectionMatrix`, not `fov`/`near`).
- **NodeMaterial ≠ ungreppable.** When a material's `type` is `NodeMaterial`/`ShaderMaterial`,
  `material.fragmentShader` + `material.uniforms` give you the compiled GLSL and the resolved
  param values directly — no need to find the node graph in the bundle.
- **The "look" was textures, not lighting — extract them off the GPU, don't fake them.**
  First pass rebuilt the gloss with `MeshPhongMaterial` + a fresnel rim and it read flat. The
  actual Spline material blends **matcaps** (sampled by view-space normal) over a near-black
  base — that's the polished reflection. Enumerate every texture-valued uniform across the
  cube's materials (`material.uniforms[k].value.isTexture`), dedupe by `uuid`, then dump each
  to PNG by drawing `tex.image` to a 2D canvas and `toDataURL('image/png')` (same-origin →
  not tainted). Got **11**: dark glossy matcaps, a bright one, a **rainbow/iridescent** matcap,
  and a random **speckle/grain** (the "dotted" cubelets — *not* a regular grid; only obvious
  at full res). Rebuilding with `MeshMatcapMaterial(matcap: <extracted>)` per cubelet was both
  simpler and far more faithful than any light rig.
- **Matcap over a dark base = matcap × gray `color`.** Full-strength matcaps render silver; the
  live cube is dark. `MeshMatcapMaterial` multiplies the matcap by `.color`, so a ~0x707070
  tint reproduces "partial matcap over near-black" without touching the texture.
- **Spline's `sphericalTexture` on a flat face isn't a UV map.** Projecting the grain by the
  geometry's (wonky RoundedBox) UVs looked wrong; triplanar-projecting by object-space position
  (`an.x>.5 ? pos.zy : ...`) put the grain on the faces correctly.

## Second pass — "missing a layer": matcap-only was wrong, it's a LIT base + matcap overlay

The matcap-only rebuild above read **patchy** (every cubelet a different full-strength
view-space sphere → adjacent faces look unrelated). Re-instrumenting the live materials showed
the real model and three things the first pass missed:

- **The cubelets render with TWO materials swapped per frame (MRT velocity pass).** Reading
  `mesh.material` (or `_scenecap`'s snapshot) catches the **velocity** material — `nodeU0–U5`,
  uniforms `previousModelViewMatrix`/`previousProjectionMatrix`, frag writes `gVelocity`
  (`layout(location=1)`), **no matcap**. The color "beauty" material is only assigned during its
  pass. Don't try to catch the swap via a `mesh.material` setter (flaky); **hook
  `renderer.renderBufferDirect(cam, scene, geo, material, object, group)` and read the `material`
  arg at draw time**, keyed by `object.uuid`. (Note: beauty mats *also* write `gVelocity`, so a
  naive "has gVelocity ⇒ velocity pass" filter misclassifies them — filter on `BlinnPhong`/
  `matcap`/`sphericalTexture` instead.)
- **The cube is BlinnPhong-LIT; the matcap is a low-alpha overlay.** Decoding each variant's
  `main()` blend stack (`diffuseColor = spe_blend(...)` and the final `outgoingLight = spe_blend(...)`)
  showed: near-black diffuse base + `#333` specular, **lit by the 3-light rig**, then matcap
  blended on top at **α ≈ 0.2–1.0** (screen/overlay), plus fresnel (`#d8d8d8`, only one variant)
  and rainbow. The *shared lighting* is what fuses 27 pieces into one object — the missing
  layer. Rebuild on **`MeshPhongMaterial`** + the captured lights, inject matcap/speckle/fresnel
  via `onBeforeCompile`. (The old "matcap-only was more faithful" note was a local optimum: the
  first Phong attempt lacked the matcap overlay *and* the captured params.)
- **There are exactly 7 beauty variants, in counts 7/6/4/4/3/2/1** across the 27 (count by
  `material.uuid` from the draw hook). Per variant, find the matcap sampler as the `nodeU` arg to
  `matcap(...)` in the frag and its blend α/mode as the args to the wrapping `spe_blend`; same for
  `sphericalTexture(...)`/`triplanarTexture(...)`. The **fine perforated dot grid** is `tex_03`
  (200²) triplanar; the **coarse glitter** is `tex_00` (2000²) spherical — both only obvious at
  native res (the 128px montage aliased the grid into mush).
- **The low-key drama is a *shadow* layer, not just light intensities.** After matching the
  lit base + textures, the replica still read flat/grey next to the live cube. The missing layer:
  `renderer.shadowMap.enabled` is **on**, the SpotLight has **`castShadow:true`** (1024² PCF,
  `normalBias 1`, shadow cam `near 100`/`far 2100`/`fov 44`), and **all 32 meshes cast *and*
  receive**. The self-shadowing (grooves, occluded cubelets, the away-side) is what produces the
  deep-shadow / bright-key contrast. `_scenecap`/the GL hook won't volunteer this — read
  `renderer.shadowMap.enabled`, `light.castShadow`, `light.shadow.*`, and per-mesh
  `castShadow`/`receiveShadow` explicitly. Pair it with a low hemisphere fill so the shadowed
  side actually goes near-black (a strong ambient fill re-flattens what the shadow just carved).
- **`onBeforeCompile` injection point: modify `outgoingLight` BEFORE `#include <opaque_fragment>`,
  not at `<dithering_fragment>`.** This cost the most time: the injected matcap/speckle code
  compiled fine (confirmed via a `shaderSource` hook — the GLSL was present) but **nothing changed
  on screen**, because `<opaque_fragment>` (r154+; `<output_fragment>` older) already wrote
  `gl_FragColor` from `outgoingLight`. Editing `outgoingLight` *after* that is dead code. The tell:
  `onBeforeCompile` runs, the source contains your code, yet the render is byte-identical to the
  stock material → you're downstream of the pixel write. Texture detail textures added to the
  linear `outgoingLight` should also be tagged `LinearSRGBColorSpace` (no sRGB decode), and tiled
  coarsely enough (≈25 features/face) that mipmapping doesn't average them to flat gray.

## Third pass — "missing crucial details": it was too GREY + over-textured, and missing two whole layers

A later review said the replica still looked off. Re-instrumenting the **beauty** materials with a
fresh `renderBufferDirect` hook (`/tmp/_matcap.js`: per `object.uuid`, record `feat` from regexing
`material.fragmentShader` for `matcap`/`sphericalTexture`/`triplanarTexture`/`fresnel`/`rainbow`,
plus the resolved `nodeU*` scalars) settled it definitively. Five findings, all "read the shader,
don't eyeball":

- **Two layers were missing entirely.** The 27 cubelets break down (by feature set) as
  **7/6/5/4/3/2**, and across them **rainbow is on 15/27** and **fresnel on 16/27** — the prior
  rebuild had **zero rainbow** and fresnel on **one**. The `rainbow` is *procedural* thin-film
  (`rainbow()`→`attenuation()`→`simplexFast()` in the frag), an angle-dependent interference colour
  from `vPosition` + view·normal — **not** the `tex_06` "rainbow matcap" on the GPU (that's a decoy).
  The `fresnel` (`bias+scale·pow(abs(factor+V·N),intensity)`) is the bevel "kicker"; for the **ortho**
  camera `V·N == −normal.z` (the vert shader sets `vWorldViewDir = -viewMatrix[*][2]`, a constant), so
  it lights the filleted edges. Port both verbatim; don't approximate the rim with `pow(1-NdotV)`.
- **Decode the final blend line, in order.** `cubelet_frag.glsl:346` is one nested
  `spe_blend(spe_blend(spe_blend(lit, fresnel), matcap), rainbow)` — i.e. the stack is **fresnel →
  matcap → rainbow** applied to the lit `outgoingLight`. The `nodeU*` map (read off a cubelet whose
  `feat` matches the extracted frag exactly): base `nodeU9 #0a0a0a`@.85, spec `nodeU12 #333`, shin
  `nodeU13 5`, lit-blend `nodeU15 .5`, fresnel `#d8d8d8`/.1/1/2/α.4/overlay, matcap α.2/overlay,
  rainbow film5/move7/α1/overlay. (Uniform packing differs per variant — only trust `nodeU*` indices
  on the variant whose compiled frag you actually have.)
- **The detail texture is a ~15% ACCENT, not a coat.** Diffuse `= spe_blend(detailTex, customColor(base),
  customAlpha)` with `customAlpha ≈ 0.85` → `mix(tex, base, 0.85)`. The earlier 0.35–0.7 strength
  made every face look screen-doored. And a **bright** detail (the `tex_07` carbon weave, mean .52)
  must be added as a **mean-subtracted pattern** (`base + (tex−mean)·k`), or mixing toward it lifts
  the whole face to grey.
- **A flat face samples ONE matcap texel.** So a matcap with a bright *centre* paints the whole
  camera-facing face uniformly bright (→ grey). The live's matcaps have **near-black centres**
  (`tex_02`/`tex_04` centre ≈ 0.00; measure `img[h/2,w/2]`) so flat faces stay black and only the
  curved bevel sweeps the highlight. Pick matcaps by centre luma, not overall.
- **Exposure: measure a luma histogram, don't guess, and the key must be GENTLE.** The live cube is
  `p50≈0.055 / p90≈0.12 / mean≈0.08` — mostly deep black with **sparse** bright catches. The replica
  sat at `p50 0.13 / p90 0.36` (2.5× too bright, a uniform grey haze). A *strong* `SpotLight` blows
  flat faces to medium grey and kills the chiaroscuro — drop it (here `intensity 10 → ~1.0`), kill the
  ambient/hemi fill, and add a **mid-tone crush** `pow(outgoingLight, ~1.45)` as the in-shader stand-in
  for the page's EffectComposer grade. That single curve moved every percentile into the live's range
  at once. Cutting `SPOT_I`/`litMix`/matcap-α alone barely moved `p90` — the haze was *contrast*, not
  level. Verify with the histogram across **several tumble poses** (one frame lies; the cube's lit area
  swings with pose), and don't compare a larger/more-face-on replica crop against the live's darkest frame.
- **Preprocessor gotcha when injecting before a chunk:** `STACK + '#include <opaque_fragment>'` yields
  `}#include …` on one line → `ERROR: '#': invalid character`. The `#include` must start a line —
  concatenate `STACK + '\n#include <opaque_fragment>'`.

## Fourth pass — DECOMPILING the `.splinecode` for byte-exact ground truth

When the user asked "can't you decompile the splinecode", the answer turned out to be **yes**, and
it's the cleanest source of truth — better than instrumenting per-frame. The trail:

- **`.splinecode` is MessagePack** — the first bytes `…a5 73 63 65 6e 65` are `fixstr(5)="scene"`.
  `file` says "data", but `xxd` + `strings` shows plaintext keys (`postprocessing`, `objects`,
  `depthOfField`, `frames`). **No encryption.**
- **It's msgpackr** (Kris Zyp), using its **records/structures** feature: ext type **`0x72`(114)** =
  inline schema definitions + references (the `&63` record-id scheme). Decode the runtime bundle and
  you'll see `case 212: t==114 → SD(byte&63)` and a `bn[]` extension table (0=undefined, 101=Error,
  105/112=cyclic refs, 115=Set, 116=typed-array, 255=Date) — the msgpackr structured-clone set.
- **Stock `msgpackr` (Node) can't decode it** — Spline ships a *forked* msgpackr with extra ext
  codes; you get `Unknown extension 3`. A hand-rolled MessagePack walker also fails: the schema-ref
  shortcut (`colorAverage` emits bare `int 71 == ord('G')` to reuse object G's schema) is
  **type-directed** — you can't tell a literal int from a schema-ref without Spline's type table
  (a color component `216` from `#d8d8d8` is indistinguishable from an object id). So:
- **Let the runtime decode it, then read its output.** Load `cube.splinecode` via
  `@splinetool/runtime` (`new Application(canvas); app.load(url)`), then the fully-parsed scene is on
  **`app._data`** (`app._scene` is the built Three scene; `app._data` is the raw decoded tree).
  `JSON.stringify(app._data, replacer)` (replacer handles BigInt / typed arrays / cycles) → a 10 MB
  `scene.json`. Pull it out of the page in ~800 KB chunks via `JSON.stringify(s.slice(a,b))`.
- **The decoded tree is a CRDT structure**: nodes are `{fi (fractional index), id, data:{…}, children:[]}` —
  read object props from `node.data`, recurse `node.children`. Lights/camera/materials/states all live there.
- **Payoff** (all exact, no eyeballing): post-processing = **bloom only** (the rest disabled — so a
  competitor "moody grade" may be mostly *absence* of grade + bloom); fog **off**; SpotLight **10** /
  DirectionalLight **2**; tumble `−359°` X & Y over **10000 ms** linear; twists `section` groups
  **−180°**, easing **4**, **2000/3000 ms** over **3000/5000 ms** delays, **`pingpong-rewind`** (so
  the "hold then reverse" we modelled is literally a pingpong tween); material = `color`→`light(toon)`
  →matcap→fresnel→rainbow layer stack with specular `#0b0c31`. **When a WebGL component is a Spline
  scene, decompiling `app._data` beats per-frame instrumentation for everything except the compiled
  GLSL** (which you still read off `material.fragmentShader`).
