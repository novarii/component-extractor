# Example run — Vercel homepage triangle hero

> Rebuild: `../../vercel-triangle/` (layer-by-layer, starting fresh May 2026)

## What it is

`vercel.com/home` hero is **layered**, not a single WebGL object:

| layer | element | source |
|---|---|---|
| WebGL spectrum | `<canvas>` 1080×720 | `reference/{vertex,fragment}.glsl` |
| Rainbow color | conic + `hard-light` | `reference/hero-css.json` |
| Blackout masks | 4 SVG paths | `reference/blackout-paths.js` |
| Triangle wireframe | polygon + 35×2 lines | `shared/triangle.js` |

**Not** inline SVG-only — use the **webgl** skill.

## Public URL

- ✅ `https://vercel.com/home`
- ❌ `https://vercel.com` — dashboard redirect when logged in

## Layer demos

Serve `vercel-triangle/` and step through `layers/01-rainbow.html` … `06-composite.html`.
See `../../vercel-triangle/README.md`.

## Files

```
vercel-triangle/
  index.html
  layers/
  shared/
  reference/
```

Prior monolithic replica archived in git `9fda1b1`.
