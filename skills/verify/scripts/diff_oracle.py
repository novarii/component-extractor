# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow", "numpy"]
# ///
"""
Quantitative diff oracle: replica vs live, aligned in canvas coordinates.

Removes the lossy human eye from the loop. Reports the signals that actually
distinguish the composite — glow brightness/spread, texture prominence, and a
top->bottom luminance profile — plus a native-res diff heatmap.

Usage: uv run diff_oracle.py <replica.png> <live.png>
Both are full DPR2 screenshots (3024x1426). Canvas origins:
  replica hero -> device (0,0);  live canvas -> device (434,258); size 2160x1440.
"""
import sys
import numpy as np
from PIL import Image

REP = sys.argv[1] if len(sys.argv) > 1 else "/tmp/claude/crack3-replica.png"
LIVE = sys.argv[2] if len(sys.argv) > 2 else "/tmp/claude/vercel-live-full.png"
OUT = sys.argv[3] if len(sys.argv) > 3 else "/tmp/claude/diff-heatmap.png"

REP_O = (0, 0)        # replica canvas origin (device px)
LIVE_O = (434, 258)   # live canvas origin (device px)
CW, CH = 2160, 1440   # canvas size (device px)

load = lambda p: np.asarray(Image.open(p).convert("RGB")).astype(np.float32)
rep, live = load(REP), load(LIVE)
LUM = np.array([0.299, 0.587, 0.114])
lum = lambda a: a @ LUM

# common visible height (live is cut off at the fold)
vis_h = min(rep.shape[0] - REP_O[1], live.shape[0] - LIVE_O[1], CH)
vis_w = CW


def crop(img, o, x0, y0, x1, y1):
    return img[o[1] + y0:o[1] + y1, o[0] + x0:o[0] + x1]


def hf(g):  # high-frequency energy: mean abs first-difference (texture prominence)
    return float((np.abs(np.diff(g, 0)).mean() + np.abs(np.diff(g, 1)).mean()) / 2)


def stats(name, x0, y0, x1, y1):
    r, l = crop(rep, REP_O, x0, y0, x1, y1), crop(live, LIVE_O, x0, y0, x1, y1)
    lr, ll = lum(r), lum(l)
    print(f"[{name}]  ({x1-x0}x{y1-y0})")
    print(f"  mean-lum   replica {lr.mean():6.1f}   live {ll.mean():6.1f}   ratio {lr.mean()/max(ll.mean(),1e-6):5.2f}  (target 1.0)")
    print(f"  HF-energy  replica {hf(lr):6.2f}   live {hf(ll):6.2f}   ratio {hf(lr)/max(hf(ll),1e-6):5.2f}  (target 1.0)")
    print(f"  pixel MAE  {np.abs(r-l).mean():6.1f} / 255")


print(f"visible region: {vis_w}x{vis_h}  (live cut at fold)\n")
stats("UPPER  glow-spread, text-free", 0, 0, vis_w, 340)
stats("FLANKS glow+texture, beside triangle", 0, max(0, vis_h-420), 820, vis_h)
stats("FULL   visible (incl. live text)", 0, 0, vis_w, vis_h)

# top->bottom luminance profile (12 strips)
prof = lambda img, o: [round(float(s.mean()), 1) for s in np.array_split(lum(crop(img, o, 0, 0, vis_w, vis_h)), 12, 0)]
print("\nrow luminance profile (top -> bottom, 12 strips):")
print("  replica:", prof(rep, REP_O))
print("  live   :", prof(live, LIVE_O))

# diff heatmap (native res, amplified)
rf, lf = crop(rep, REP_O, 0, 0, vis_w, vis_h), crop(live, LIVE_O, 0, 0, vis_w, vis_h)
d = np.clip(np.abs(rf - lf).mean(2) * 2, 0, 255).astype(np.uint8)
Image.fromarray(d).save(OUT)
print(f"\nsaved diff heatmap -> {OUT}")
