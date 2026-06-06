# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""
Temporal diff oracle: replica vs live, over N frames of the animation cycle.

The single-frame oracle (diff_oracle.py) measures the *instantaneous* shader
field, which for an animated procedural noise means it measures animation PHASE,
not defects. This oracle separates the two:

  - TIME-AVERAGED luminance field  -> the persistent structure (a real defect
    shows up here as a stable difference; pure phase averages out).
  - TEMPORAL STD (flicker) field   -> how much each pixel moves over the cycle.
    Replica and live should *flicker in the same places by the same amount* even
    if any single frame differs. A region that's static in one and active in the
    other is a real structural/setup difference.

Capture N frames of each (spread across a cycle; they do NOT need to be phase-
aligned — averaging handles that), drop them in two dirs, then:

  uv run temporal_oracle.py '<rep_glob>' '<live_glob>' <out_prefix>

  e.g. uv run temporal_oracle.py '/tmp/claude/rep-*.png' '/tmp/claude/live-*.png' /tmp/claude/temporal

Both inputs are full-DPR screenshots. ALIGNMENT IS PER-TARGET — set it via env vars:
  REP_ORIGIN="x,y"   replica canvas origin in device px   (default 0,0)
  LIVE_ORIGIN="x,y"  live   canvas origin in device px     (default 433,258 — Vercel run)
  CANVAS_SIZE="w,h"  canvas size in device px              (default 2160,1440 — Vercel run)
Get these from getBoundingClientRect()*devicePixelRatio on each tab (see css-composite
skill's layer-enumeration probe). USE A STRICT NUMBERED GLOB ('rep-[0-9][0-9].png') so
experiment/layer-isolation screenshots don't get swallowed into the frame set (gotcha #1).
"""
import os
import sys
import glob
import numpy as np
from PIL import Image

REP_GLOB = sys.argv[1] if len(sys.argv) > 1 else "/tmp/claude/rep-*.png"
LIVE_GLOB = sys.argv[2] if len(sys.argv) > 2 else "/tmp/claude/live-*.png"
OUT = sys.argv[3] if len(sys.argv) > 3 else "/tmp/claude/temporal"

_pair = lambda s, d: tuple(int(x) for x in os.environ[s].split(",")) if os.environ.get(s) else d
REP_O = _pair("REP_ORIGIN", (0, 0))          # replica canvas origin (device px)
LIVE_O = _pair("LIVE_ORIGIN", (433, 258))    # live canvas origin (device px)
CW, CH = _pair("CANVAS_SIZE", (2160, 1440))  # canvas size (device px)

LUM = np.array([0.299, 0.587, 0.114])


def load_lum_crop(path, o, vis_h):
    """Load one frame, crop to the canvas region, return luminance float array."""
    a = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    c = a[o[1]:o[1] + vis_h, o[0]:o[0] + CW]
    return c @ LUM


def stack(paths, o, vis_h):
    frames = [load_lum_crop(p, o, vis_h) for p in paths]
    return np.stack(frames, 0)  # (N, H, W)


def hf(g):  # high-frequency energy of a 2D field (texture prominence)
    return float((np.abs(np.diff(g, axis=0)).mean() + np.abs(np.diff(g, axis=1)).mean()) / 2)


def heat(field, path, scale=1.0):
    Image.fromarray(np.clip(field * scale, 0, 255).astype(np.uint8)).save(path)


def main():
    rep_paths = sorted(glob.glob(REP_GLOB))
    live_paths = sorted(glob.glob(LIVE_GLOB))
    if not rep_paths or not live_paths:
        sys.exit(f"no frames: rep={len(rep_paths)} ({REP_GLOB})  live={len(live_paths)} ({LIVE_GLOB})")

    # common visible height across every frame on both sides (live is cut at the fold)
    sample = lambda p: np.asarray(Image.open(p).convert("RGB")).shape[0]
    rep_h = min(sample(p) - REP_O[1] for p in rep_paths)
    live_h = min(sample(p) - LIVE_O[1] for p in live_paths)
    vis_h = min(rep_h, live_h, CH)

    rep = stack(rep_paths, REP_O, vis_h)     # (Nr, H, W)
    live = stack(live_paths, LIVE_O, vis_h)  # (Nl, H, W)
    print(f"replica frames: {rep.shape[0]}   live frames: {live.shape[0]}   region: {CW}x{vis_h}\n")

    rep_mean, live_mean = rep.mean(0), live.mean(0)
    rep_std, live_std = rep.std(0), live.std(0)

    def region(name, y0, y1, x0=0, x1=CW):
        rm, lm = rep_mean[y0:y1, x0:x1], live_mean[y0:y1, x0:x1]
        rs, ls = rep_std[y0:y1, x0:x1], live_std[y0:y1, x0:x1]
        print(f"[{name}]  ({x1-x0}x{y1-y0})")
        print(f"  time-avg lum   replica {rm.mean():6.1f}   live {lm.mean():6.1f}   ratio {rm.mean()/max(lm.mean(),1e-6):5.2f}  (target 1.0)")
        print(f"  flicker  std   replica {rs.mean():6.2f}   live {ls.mean():6.2f}   ratio {rs.mean()/max(ls.mean(),1e-6):5.2f}  (target 1.0)")
        print(f"  HF (on avg)    replica {hf(rm):6.2f}   live {hf(lm):6.2f}   ratio {hf(rm)/max(hf(lm),1e-6):5.2f}  (target 1.0)")

    region("UPPER  text-free", 0, min(340, vis_h))
    region("FLANKS beside triangle", max(0, vis_h - 420), vis_h, 0, 820)
    region("FULL   visible", 0, vis_h)

    prof = lambda f: [round(float(s.mean()), 1) for s in np.array_split(f, 12, 0)]
    print("\ntime-averaged row luminance profile (top -> bottom, 12 strips):")
    print("  replica:", prof(rep_mean))
    print("  live   :", prof(live_mean))
    print("\nflicker (temporal std) row profile (top -> bottom, 12 strips):")
    print("  replica:", prof(rep_std))
    print("  live   :", prof(live_std))

    heat(rep_mean, f"{OUT}-rep-avg.png")
    heat(live_mean, f"{OUT}-live-avg.png")
    heat(rep_std, f"{OUT}-rep-std.png", scale=4.0)   # amplify flicker for visibility
    heat(live_std, f"{OUT}-live-std.png", scale=4.0)
    heat(np.abs(rep_mean - live_mean), f"{OUT}-avgdiff.png", scale=2.0)
    print(f"\nsaved: {OUT}-{{rep,live}}-avg.png, -{{rep,live}}-std.png, -avgdiff.png")
    print("\nread me: a persistent diff in -avgdiff is a real defect; if -avgdiff is flat")
    print("but single-frame diffs were large, the mismatch was pure animation phase.")


if __name__ == "__main__":
    main()
