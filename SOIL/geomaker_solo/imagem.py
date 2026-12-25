"""Leitura de fotos igual em todo o projeto (app Streamlit, treino e APK).

A análise usa a foto reduzida para no máximo 160 px no lado maior, o mesmo
tamanho usado pelo app offline (web/app.js) e pelo treino do modelo.
"""
import numpy as np
from PIL import Image, ImageOps

LADO_ANALISE = 160


def abrir_imagem(arquivo):
    """Abre a foto já na orientação correta (EXIF do celular) e em RGB."""
    return ImageOps.exif_transpose(Image.open(arquivo)).convert("RGB")


def reduzir(img, lado=LADO_ANALISE):
    """Cópia reduzida (lado maior = `lado`) como array uint8 H x W x 3."""
    p = img.copy()
    p.thumbnail((lado, lado), Image.LANCZOS)
    return np.asarray(p, dtype=np.uint8)
