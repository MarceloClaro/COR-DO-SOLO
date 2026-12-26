"""Prepara o exemplo do vídeo: a foto da amostra, a folha branca, as respostas do formulário e o lote simulado.

    python preparar_exemplo.py pasta

Grava na pasta:
    solo.jpg    a foto de exemplo do projeto (imagens/solo3.jpg), com a data da coleta no EXIF
    folha.jpg   uma folha branca simulada na mesma luz da foto (o laudo de exemplo diz isso nas observações)
    caso.json   as respostas do formulário, para laudo_visita_passada.js
    lote/       seis fotos simuladas (a cor de uma ficha Munsell, com ruído) e metadados.csv, para telas_navegador.js

Autor: Prof. Marcelo Claro.
"""
import json
import pathlib
import shutil
import sys

import numpy as np
from PIL import Image
from PIL.TiffImagePlugin import IFDRational

AQUI = pathlib.Path(__file__).resolve().parent
SOIL = AQUI.parents[1]
COLETA = "2026:12:16 10:00:00"
LOTE = (  # latitude, longitude, classe de referência e cor úmida de cada foto simulada
    ("-15,8", "-47,9", "LV", "2.5YR 3/6"), ("-15,8", "-47,9", "LVA", "5YR 4/6"), ("-3,1", "-60,0", "LA", "10YR 5/6"),
    ("-31,3", "-54,1", "M", "10YR 2/1"), ("-15,8", "-47,9", "PV", "2.5YR 4/6"), ("-9,4", "-40,5", "CX", "10YR 4/3"))


def simulada(rgb, tamanho, semente, ruido):
    """Imagem de uma cor só, com ruído de câmera reproduzível."""
    a = np.random.default_rng(semente).normal(0, ruido, (tamanho[1], tamanho[0], 3)) + np.asarray(rgb, float)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def fotos(pasta):
    """solo.jpg e folha.jpg, com os dados de câmera e a data da coleta."""
    exif = Image.Exif()
    exif[0x010F], exif[0x0110] = "Exemplo", "Celular de demonstracao"
    camera = exif.get_ifd(0x8769)
    camera[0x829A], camera[0x829D], camera[0x8827] = IFDRational(1, 60), IFDRational(18, 10), 320
    camera[0x9003] = COLETA
    solo = Image.open(SOIL.parent / "imagens" / "solo3.jpg").convert("RGB")
    solo.thumbnail((2080, 1560))
    solo.save(pasta / "solo.jpg", quality=92, exif=exif)
    # o azulejo branco da própria foto dá a luz do lugar: a folha simulada fica com a mesma dominante, sem estourar
    a = np.asarray(solo, float)
    branco = np.median(a[(a.min(2) > 200) & (a.max(2) < 246)], axis=0)
    simulada(branco, (1200, 900), 7, 2.0).save(pasta / "folha.jpg", quality=95, exif=exif)


def lote(pasta):
    """Seis fotos simuladas e a planilha com a classe de referência de cada uma."""
    carta = json.loads((SOIL / "dados" / "munsell_fichas.json").read_text(encoding="utf-8"))
    fichas = {f["n"]: f["rgb"] for f in carta}
    (pasta / "fotos").mkdir(parents=True, exist_ok=True)
    linhas = ["arquivo;lat;lon;umidade;horizonte;classe_ref;munsell_umida_ref"]
    for i, (lat, lon, classe, cor) in enumerate(LOTE):
        simulada(fichas[cor], (400, 300), i, 6.0).save(pasta / "fotos" / f"a{i}.jpg", quality=92)
        linhas.append(f"a{i}.jpg;{lat};{lon};umido;B;{classe};{cor.replace('.', ',')}")
    (pasta / "metadados.csv").write_text("\n".join(linhas) + "\n", encoding="utf-8")


def main():
    """Grava tudo na pasta pedida."""
    if len(sys.argv) != 2:
        sys.exit("uso: python preparar_exemplo.py pasta")
    pasta = pathlib.Path(sys.argv[1])
    pasta.mkdir(parents=True, exist_ok=True)
    fotos(pasta)
    lote(pasta / "lote")
    shutil.copyfile(AQUI / "caso.json", pasta / "caso.json")
    print("exemplo em", pasta)


if __name__ == "__main__":
    main()
