"""Assemble l'aperçu animé du README (docs/images/apercu.gif) à partir des images de l'écran `readme`.

Usage, depuis la racine : `python tools/gif_readme.py` (Pillow requis), après
`cd frontend && ONLY=readme npx playwright test -c playwright.guide.config.ts`.
"""

from pathlib import Path

from PIL import Image

RACINE = Path(__file__).resolve().parents[1]
SOURCE = RACINE / "frontend" / "test-results" / "readme"
SORTIE = RACINE / "docs" / "images" / "apercu.gif"
LARGEUR = 880
PAUSE_MS, FONDU_MS, ETAPES = 2500, 80, 3


def main() -> None:
    chemins = sorted(SOURCE.glob("*.png"))
    assert chemins, f"aucune image dans {SOURCE}"
    ecrans = []
    for c in chemins:
        im = Image.open(c).convert("RGB")
        ecrans.append(im.resize((LARGEUR, round(im.height * LARGEUR / im.width)), Image.LANCZOS))
    images, durees = [], []
    for i, ecran in enumerate(ecrans):
        images.append(ecran)
        durees.append(PAUSE_MS)
        suivant = ecrans[(i + 1) % len(ecrans)]
        for k in range(1, ETAPES + 1):
            images.append(Image.blend(ecran, suivant, k / (ETAPES + 1)))
            durees.append(FONDU_MS)
    SORTIE.parent.mkdir(parents=True, exist_ok=True)
    # Palette commune tirée des écrans nets : les zones inchangées d'une image à l'autre se compressent bien.
    planche = Image.new("RGB", (LARGEUR, sum(e.height for e in ecrans)))
    y = 0
    for e in ecrans:
        planche.paste(e, (0, y))
        y += e.height
    palette = planche.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
    palettes = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im in images]
    palettes[0].save(SORTIE, save_all=True, append_images=palettes[1:], duration=durees, loop=0, optimize=True)
    print(f"{SORTIE.relative_to(RACINE)} : {len(images)} images, {SORTIE.stat().st_size // 1024} Ko")


if __name__ == "__main__":
    main()
