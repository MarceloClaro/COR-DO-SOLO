"""Leitura de fotos igual em todo o projeto (app Streamlit, treino e APK).

A análise usa a foto reduzida para no máximo 160 px no lado maior, o mesmo
tamanho usado pelo app offline (web/app.js) e pelo treino do modelo.
"""
import numpy as np
from PIL import Image, ImageOps
from pillow_heif import register_heif_opener

LADO_ANALISE = 160
EXTENSOES_FOTO = ("jpg", "jpeg", "png", "webp", "tif", "tiff", "heic", "heif")

register_heif_opener()


def abrir_imagem(arquivo):
    """Abre a foto já na orientação correta (EXIF do celular) e em RGB."""
    with Image.open(arquivo) as img:
        return ImageOps.exif_transpose(img).convert("RGB")


def reduzir(img, lado=LADO_ANALISE):
    """Cópia reduzida (lado maior = `lado`) como array uint8 H x W x 3."""
    p = img.copy()
    p.thumbnail((lado, lado), Image.LANCZOS)
    return np.asarray(p, dtype=np.uint8)


def ref_branco_em(rgb, fx, fy, raio=2):
    """Média RGB de uma janela 5x5 na posição relativa (fx, fy) da imagem reduzida."""
    h, w = rgb.shape[:2]
    x, y = round(fx * (w - 1)), round(fy * (h - 1))
    jan = rgb[max(0, y - raio):y + raio + 1, max(0, x - raio):x + raio + 1].reshape(-1, 3)
    return jan.astype(float).mean(axis=0).tolist()
