"""Pairs of pictures, before beside after: python tests/before-after.py <out.jpg> <width> <pairs a row> "title" before after ..."""
import sys
from PIL import Image, ImageDraw, ImageFont
out, w, cols, rest = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4:]
font = ImageFont.truetype("segoeui.ttf", 19)
def cell(title, a, b):
    ims = [Image.open(p).convert("RGB") for p in (a, b)]; ims = [i.resize((w, round(i.height * w / i.width)), Image.LANCZOS) for i in ims]
    h = max(i.height for i in ims); c = Image.new("RGB", (2 * w + 6, h + 34), "#23273a"); d = ImageDraw.Draw(c)
    d.text((8, 4), title, font=font, fill="#f3efe9")
    for k, i in enumerate(ims):
        c.paste(i, (k * (w + 6), 34)); s = ("before", "after")[k]; x = k * (w + 6); d.rectangle((x, 34, x + 76, 62), fill="#23273a"); d.text((x + 8, 34), s, font=font, fill="#ffc179")
    return c
cells = [cell(*rest[k:k + 3]) for k in range(0, len(rest), 3)]; rows = [cells[k:k + cols] for k in range(0, len(cells), cols)]
W = max(sum(c.width + 14 for c in r) for r in rows); H = sum(max(c.height for c in r) + 14 for r in rows); sheet = Image.new("RGB", (W, H), "#161d30"); y = 0
for r in rows:
    x = 0
    for c in r: sheet.paste(c, (x, y)); x += c.width + 14
    y += max(c.height for c in r) + 14
sheet.save(out, quality=86)
