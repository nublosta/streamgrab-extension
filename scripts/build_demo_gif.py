"""Build docs/screenshots/demo-flow.gif from the English demo captures."""

from pathlib import Path
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
EN_DIR = REPO_ROOT / "docs" / "screenshots" / "en"
OUT_PATH = REPO_ROOT / "docs" / "screenshots" / "demo-flow.gif"

TARGET_WIDTH = 760
FRAME_DURATION_MS = 1500
FRAMES = [
    ("choice.png", (11, 13, 16)),
    ("speed.png", (11, 13, 16)),
    ("settings.png", (11, 13, 16)),
    ("settings-light.png", (246, 248, 250)),
]


def main() -> int:
    resized: list[tuple[Image.Image, tuple[int, int, int]]] = []
    for name, bg in FRAMES:
        src = EN_DIR / name
        if not src.is_file():
            raise FileNotFoundError(f"Missing screenshot: {src}")
        with Image.open(src) as img:
            rgb = img.convert("RGB")
            ratio = TARGET_WIDTH / rgb.width
            target_height = round(rgb.height * ratio)
            scaled = rgb.resize((TARGET_WIDTH, target_height), Image.Resampling.LANCZOS)
            resized.append((scaled, bg))

    canvas_height = max(img.height for img, _ in resized)
    paletted: list[Image.Image] = []
    for img, bg in resized:
        canvas = Image.new("RGB", (TARGET_WIDTH, canvas_height), bg)
        canvas.paste(img, (0, 0))
        quant = canvas.quantize(
            colors=128,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.NONE,
        )
        paletted.append(quant)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    paletted[0].save(
        OUT_PATH,
        format="GIF",
        save_all=True,
        append_images=paletted[1:],
        duration=FRAME_DURATION_MS,
        loop=0,
        disposal=2,
        optimize=True,
    )
    print(f"Wrote {OUT_PATH} ({OUT_PATH.stat().st_size:,} bytes, {len(paletted)} frames, {TARGET_WIDTH}x{canvas_height})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
