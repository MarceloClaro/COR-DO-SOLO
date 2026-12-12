"""Gera o lote sintético da tela de validação do vídeo: fotos de solo com cor e textura simuladas e metadados.csv.

As cores vêm da notação Munsell úmida de referência de cada classe; a textura é ruído com torrões e manchas.
O vídeo mostra o selo "exemplo com imagens sintéticas": isto não mede a acurácia em campo.

    python lote_sintetico.py [pasta]   # padrão: lote/
"""
import csv
import pathlib
import sys

import numpy as np
from PIL import Image, ImageFilter

AQUI = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parents[1]))
from geomaker_solo import cor  # noqa: E402

# (classe de referência, Munsell úmida, textura, horizonte, profundidade, lat, lon): biomas coerentes com a classe
AMOSTRAS = [
    ("LV", "2.5YR 3/6", "argilosa", "B", 80, -15.78, -47.93),
    ("LV", "2.5YR 3/4", "argilosa", "B", 90, -16.68, -49.25),
    ("LV", "10R 3/6", "argilosa", "B", 100, -17.79, -50.92),
    ("LA", "10YR 5/6", "argilosa", "B", 90, -3.10, -60.02),
    ("LA", "7.5YR 5/6", "argilosa", "B", 80, -2.53, -54.70),
    ("PVA", "5YR 4/6", "media", "B", 60, -22.75, -45.60),
    ("PVA", "5YR 5/6", "media", "B", 70, -21.20, -43.80),
    ("RQ", "10YR 6/4", "arenosa", "B", 80, -12.55, -46.10),
    ("RQ", "10YR 5/3", "arenosa", "A", 15, -9.40, -40.50),
    ("GX", "5Y 5/1", "argilosa", "B", 50, -18.50, -56.80),
    ("GX", "2.5Y 4/1", "argilosa", "B", 60, -19.20, -57.40),
    ("RL", "10YR 4/2", "media", "A", 10, -5.18, -40.68),
]


def foto(rgb, rng, lado=(800, 600)):
    w, h = lado
    base = np.ones((h, w, 3), np.float32) * np.array(rgb, np.float32)
    torroes = Image.fromarray((rng.random((h // 8, w // 8)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
    torroes = np.asarray(torroes.filter(ImageFilter.GaussianBlur(6)), np.float32)[..., None] / 255
    grao = rng.normal(0, 0.05, (h, w, 1)).astype(np.float32)
    img = base * (0.82 + 0.36 * torroes + grao)
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def gerar(pasta):
    pasta.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(2026)
    linhas = []
    for i, (classe, munsell, textura, hor, prof, lat, lon) in enumerate(AMOSTRAS, 1):
        arq = f"S{i:02d}_{classe}.jpg"
        foto(cor.rgb_da_notacao(munsell), rng).save(pasta / arq, quality=90)
        linhas.append({"arquivo": arq, "amostra": f"S{i:02d}-{classe}", "lat": lat, "lon": lon, "umidade": "umido",
                       "textura": textura, "horizonte": hor, "profundidade_cm": prof, "ref_branco_x": "",
                       "ref_branco_y": "", "classe_ref": classe, "munsell_umida_ref": munsell, "munsell_seca_ref": "",
                       "observacao": "imagem sintética (vídeo)"})
    with open(pasta / "metadados.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(linhas[0]))
        w.writeheader()
        w.writerows(linhas)
    print(len(linhas), "fotos em", pasta)


if __name__ == "__main__":
    gerar(pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / "lote")
