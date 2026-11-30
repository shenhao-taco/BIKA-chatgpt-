"""Regenerate committed PWA/Android icons with Pillow (from the gateway venv)."""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]


def icon(size, foreground=False):
    image = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0) if foreground else "#416447")
    draw = ImageDraw.Draw(image)
    ink = "#f7f7eb"
    # Safe central area also works under Android adaptive-icon masks.
    draw.line([(275, 300), (345, 295), (430, 310), (512, 350), (595, 310), (680, 295), (749, 300), (749, 685), (680, 680), (595, 695), (512, 735), (430, 695), (345, 680), (275, 685), (275, 300)], fill=ink, width=24, joint="curve")
    draw.line([(512, 350), (512, 735)], fill=ink, width=22)
    draw.line([(335, 420), (395, 425), (450, 445)], fill=ink, width=17, joint="curve")
    draw.line([(335, 510), (395, 515), (450, 535)], fill=ink, width=17, joint="curve")
    draw.line([(574, 445), (630, 425), (690, 420)], fill=ink, width=17, joint="curve")
    return image.resize((size, size), Image.Resampling.LANCZOS)


for size in (192, 512):
    icon(size).save(ROOT / f"public/icon-{size}.png")

resources = ROOT / "android/app/src/main/res"
for density, size in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    folder = resources / f"mipmap-{density}"
    for name in ("ic_launcher", "ic_launcher_round"):
        icon(size).save(folder / f"{name}.png")
    icon(round(size * 2.25), True).save(folder / "ic_launcher_foreground.png")

for target in resources.glob("drawable*/splash.png"):
    with Image.open(target) as old:
        image = Image.new("RGB", old.size, "#f8f9f5")
    logo = icon(min(160, min(image.size) // 4))
    image.paste(logo, ((image.width - logo.width) // 2, (image.height - logo.height) // 2), logo)
    image.save(target)
