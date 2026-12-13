"""Gera os ícones do APK (android/app/src/main/res/mipmap-*) a partir do logo do app.

Logo: três horizontes de solo (A escuro, B vermelho, C amarelado) e um broto.
    python ferramentas/gerar_icones.py
"""
import pathlib

from PIL import Image, ImageDraw

RAIZ = pathlib.Path(__file__).resolve().parents[1]
RES = RAIZ / "android" / "app" / "src" / "main" / "res"
FUNDO = (245, 241, 234, 255)
DENSIDADES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
ALTA = 1024  # desenha grande e reduz (antisserrilhado)


def bezier(p0, p1, p2, p3, n=40):
    """Pontos (n + 1) da curva de Bézier cúbica de controle p0..p3."""
    return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d
                  for a, b, c, d in zip(p0, p1, p2, p3)) for t in (i / n for i in range(n + 1))]


def desenhar_logo(dr, escala, dx, dy):
    """Desenha o logo (coordenadas do SVG 48x48 de web/index.html)."""
    def pt(x, y):
        return (dx + x * escala, dy + y * escala)
    for y, cor in ((18, "#5b3a24"), (27, "#a8461d"), (36, "#d39a3c")):
        dr.rounded_rectangle([pt(4, y), pt(44, y + 8)], radius=2 * escala, fill=cor)
    folha_d = bezier((24, 17), (24, 11), (28, 7), (34, 6)) + bezier((34, 6), (33, 12), (30, 16), (24, 17))
    folha_e = bezier((24, 17), (24, 12), (21, 9), (16, 8)) + bezier((16, 8), (17, 13), (19, 16), (24, 17))
    for folha in (folha_d, folha_e):
        dr.polygon([pt(x, y) for x, y in folha], fill="#4f9a4a")


def icone(forma):
    """Ícone em alta resolução: "quadrado", "redondo" ou primeiro plano do adaptável."""
    img = Image.new("RGBA", (ALTA, ALTA), (0, 0, 0, 0))
    dr = ImageDraw.Draw(img)
    if forma == "quadrado":
        dr.rounded_rectangle([0, 0, ALTA - 1, ALTA - 1], radius=ALTA * 0.18, fill=FUNDO)
        escala = ALTA * 0.78 / 40
    elif forma == "redondo":
        dr.ellipse([0, 0, ALTA - 1, ALTA - 1], fill=FUNDO)
        escala = ALTA * 0.62 / 40
    else:  # primeiro plano do ícone adaptável (108 dp, zona segura de 66 dp)
        escala = ALTA * (58 / 108) / 40
    dx = ALTA / 2 - 24 * escala
    dy = ALTA / 2 - 25 * escala
    desenhar_logo(dr, escala, dx, dy)
    return img


def main():
    """Grava os ícones de todas as densidades e o icone.png do web."""
    for nome, fator in DENSIDADES.items():
        pasta = RES / f"mipmap-{nome}"
        pasta.mkdir(parents=True, exist_ok=True)
        for arquivo, forma, dp in (("ic_launcher.png", "quadrado", 48), ("ic_launcher_round.png", "redondo", 48),
                                   ("ic_launcher_foreground.png", "frente", 108)):
            px = round(dp * fator)
            icone(forma).resize((px, px), Image.LANCZOS).save(pasta / arquivo, optimize=True)
    icone("quadrado").resize((512, 512), Image.LANCZOS).save(RAIZ / "web" / "icone.png", optimize=True)
    print("ícones gerados em", RES)


if __name__ == "__main__":
    main()
