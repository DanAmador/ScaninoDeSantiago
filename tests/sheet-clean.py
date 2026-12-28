"""Before / red / gone beside each other: python tests/sheet-clean.py <folder of pictures> [part]"""
import sys
from pathlib import Path
from PIL import Image
d, part = Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "floaters"
for p in ("drone-0001", "drone-0103", "luma-brunnen"):
    views = [v for v in ("open", "whole") if (d / f"{part}-{p}-{v}-before.jpg").exists()]
    s = Image.new("RGB", (3 * 700, len(views) * 583))
    for j, v in enumerate(views):
        for i, k in enumerate(("before", "red", "gone")): s.paste(Image.open(d / f"{part}-{p}-{v}-{k}.jpg").crop((0, 0, 1080, 900)).resize((700, 583)), (i * 700, j * 583))
    if views: s.save(d / f"{part}-{p}.jpg", quality=88)
