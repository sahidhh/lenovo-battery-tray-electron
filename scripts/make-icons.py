"""Generate resources/icons/*. Needs Pillow (dev-time only, not an npm dependency).

Run from the repo root:  python scripts/make-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "resources" / "icons"
SS = 8  # supersampling factor

COLORS = {
    "normal": (59, 130, 246, 255),        # blue
    "conservation": (34, 160, 90, 255),   # green
    "rapid": (245, 140, 20, 255),         # orange
}
WHITE = (255, 255, 255, 255)

# 64-unit design grid. Battery body, terminal nub, inner fill area.
BODY = (4, 16, 54, 48)
NUB = (54, 26, 60, 38)
INNER = (10, 22, 48, 42)
BOLT = [(34, 18), (20, 36), (30, 36), (26, 48), (44, 28), (34, 28), (38, 18)]


def battery(kind: str, size: int) -> Image.Image:
    k = size * SS / 64
    img = Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    sc = lambda box: tuple(v * k for v in box)  # noqa: E731
    r = 8 * k
    d.rounded_rectangle(sc(BODY), radius=r, fill=COLORS[kind])
    d.rounded_rectangle(sc(NUB), radius=2 * k, fill=COLORS[kind])
    x0, y0, x1, y1 = INNER
    if kind == "normal":
        d.rounded_rectangle(sc((x0, y0, x1, y1)), radius=3 * k, fill=WHITE)
    elif kind == "conservation":
        d.rounded_rectangle(sc((x0, y0, x0 + (x1 - x0) * 0.55, y1)), radius=3 * k, fill=WHITE)
    else:
        d.polygon([(x * k, y * k) for x, y in BOLT], fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


def app_icon(size: int) -> Image.Image:
    k = size * SS / 256
    img = Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((8 * k, 8 * k, 248 * k, 248 * k), radius=52 * k, fill=(24, 32, 56, 255))
    layer = battery("rapid", 256 * SS // SS)  # 256 px design, pasted scaled
    layer = layer.resize((int(176 * k), int(176 * k)), Image.LANCZOS)
    img.alpha_composite(layer, (int(40 * k), int(40 * k)))
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for kind, name in (("normal", "tray-normal"), ("conservation", "tray-conservation"), ("rapid", "tray-rapid")):
        battery(kind, 16).save(OUT / f"{name}.png")
        battery(kind, 32).save(OUT / f"{name}@2x.png")
    big = app_icon(512)
    big.save(OUT / "app.png")
    big.save(OUT / "app.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


if __name__ == "__main__":
    main()
