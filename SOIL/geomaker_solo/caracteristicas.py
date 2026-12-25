"""Características numéricas da foto para o modelo TensorFlow treinável.

São as entradas da rede neural (MLP) treinada por treinar_modelo.py. O mesmo
cálculo existe em web/motor.js (função caracteristicas), então o modelo roda
igual no app Streamlit e no APK.
"""
import math

import numpy as np

from . import cor
from .motor import mascara_solo, preparar_pixels

NOMES = ["L_media", "a_media", "b_media", "L_desvio", "a_desvio", "b_desvio",
         "L_p10", "a_p10", "b_p10", "L_p50", "a_p50", "b_p50", "L_p90", "a_p90", "b_p90",
         "munsell_h", "munsell_v", "munsell_c", "frac_acinzentado", "frac_avermelhado",
         "gradiente_h", "gradiente_v", "umida"]


def _percentil(ordenado, q):
    """Percentil com interpolação linear (igual ao padrão do numpy)."""
    n = len(ordenado)
    pos = q * (n - 1)
    i = int(math.floor(pos))
    f = pos - i
    return float(ordenado[i] * (1 - f) + ordenado[i + 1] * f) if i + 1 < n else float(ordenado[i])


def extrair_caracteristicas(rgb, area=0.7, ref_branco=None, umidade="seco", luz=None):
    """Vetor das 23 características (NOMES) do solo na foto; ValueError se houver pouco solo visível."""
    px, cw, ch = preparar_pixels(rgb, area, ref_branco, luz)
    lab = cor.rgb_para_lab(px)
    ok = mascara_solo(lab) == 0
    if ok.sum() < 200:
        raise ValueError("Pouco solo visível na área analisada.")
    v = lab[ok]
    media = v.mean(axis=0)
    desvio = np.sqrt(((v - media) ** 2).mean(axis=0))
    ordenados = [np.sort(v[:, j]) for j in range(3)]
    perc = [_percentil(ordenados[j], q) for q in (0.1, 0.5, 0.9) for j in range(3)]
    m = cor.munsell_de_lab(perc[3:6])
    croma = np.hypot(v[:, 1], v[:, 2])
    hab = np.degrees(np.arctan2(v[:, 2], v[:, 1]))
    L = lab[:, 0].reshape(ch, cw)
    okm = ok.reshape(ch, cw)
    par_h = okm[:, :-1] & okm[:, 1:]
    par_v = okm[:-1, :] & okm[1:, :]
    gh = float(np.abs(L[:, 1:] - L[:, :-1])[par_h].mean()) if par_h.any() else 0.0
    gv = float(np.abs(L[1:, :] - L[:-1, :])[par_v].mean()) if par_v.any() else 0.0
    return np.array([*media, *desvio, *perc, m["h"], m["v"], m["c"],
                     float((croma < 10).mean()), float((hab < 50).mean()),
                     gh, gv, 1.0 if umidade == "umido" else 0.0], dtype=float)


def prever_mlp(modelo, x):
    """Executa a rede exportada (JSON) com numpy: mesmas contas do TensorFlow."""
    h = (np.asarray(x, dtype=float) - np.array(modelo["media"])) / np.array(modelo["desvio"])
    for camada in modelo["camadas"]:
        h = h @ np.array(camada["pesos"]) + np.array(camada["vies"])
        if camada["ativacao"] == "relu":
            h = np.maximum(h, 0)
        elif camada["ativacao"] == "softmax":
            e = np.exp(h - h.max())
            h = e / e.sum()
    return {c: float(p) for c, p in zip(modelo["classes"], h)}
