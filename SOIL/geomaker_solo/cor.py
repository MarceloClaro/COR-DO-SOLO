"""Cor: sRGB -> CIELAB, balanço de branco, estimativa Munsell e conversão seco/úmido.

Toda a lógica aqui tem um espelho exato em web/motor.js (mesmas constantes),
para que o app Streamlit e o APK deem o mesmo resultado.
"""
import math

import numpy as np

from .dados import CALIBRACAO, FICHAS, REFERENCIA

_M = np.array([[0.4124564, 0.3575761, 0.1804375],
               [0.2126729, 0.7151522, 0.0721750],
               [0.0193339, 0.1191920, 0.9503041]])
_M_INVERSA = np.linalg.inv(_M)
_BRANCO_D65 = np.array([0.95047, 1.0, 1.08883])

PAGINAS = [(0.0, "10R"), (2.5, "2.5YR"), (5.0, "5YR"), (7.5, "7.5YR"),
           (10.0, "10YR"), (12.5, "2.5Y"), (15.0, "5Y")]
VALORES = [2, 2.5, 3, 4, 5, 6, 7, 8]
CROMAS = [1, 2, 3, 4, 6, 8]
TEXTURAS = ("arenosa", "media", "argilosa", "muito_argilosa")


def srgb_para_linear(c):
    """Desfaz a curva gama do sRGB: valores codificados (0-1) para luz linear."""
    c = np.asarray(c, dtype=float)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_para_srgb(c):
    """Aplica a curva gama do sRGB: luz linear (cortada em 0-1) para valores codificados."""
    c = np.clip(np.asarray(c, dtype=float), 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def rgb_para_lab(rgb):
    """RGB 0-255 (..., 3) -> CIELAB D65 (..., 3)."""
    return linear_para_lab(srgb_para_linear(np.asarray(rgb, dtype=float) / 255.0))


def linear_para_lab(lin):
    """RGB linear -> CIELAB D65, sem corte em 1: a folha ao ar livre reflete mais azul do que o sRGB representa."""
    xyz = np.asarray(lin, dtype=float) @ _M.T / _BRANCO_D65
    eps, kappa = 216 / 24389, 24389 / 27
    f = np.where(xyz > eps, np.cbrt(xyz), (kappa * xyz + 16) / 116)
    return np.stack([116 * f[..., 1] - 16,
                     500 * (f[..., 0] - f[..., 1]),
                     200 * (f[..., 1] - f[..., 2])], axis=-1)


def lab_para_linear(lab):
    """CIELAB D65 -> RGB linear (sem cortar em 0-1)."""
    lab = np.asarray(lab, dtype=float)
    fy = (lab[..., 0] + 16) / 116
    f = np.stack([fy + lab[..., 1] / 500, fy, fy - lab[..., 2] / 200], axis=-1)
    eps, kappa, cubo = 216 / 24389, 24389 / 27, f * f * f
    return (np.where(cubo > eps, cubo, (116 * f - 16) / kappa) * _BRANCO_D65) @ _M_INVERSA.T


def lab_para_rgb(lab):
    """CIELAB D65 -> RGB 0-255."""
    return linear_para_srgb(lab_para_linear(lab)) * 255.0


def luz_valida(luz):
    """Condição de luz da folha branca; sem informação, a padrão (ao ar livre)."""
    folha = CALIBRACAO["folha"]
    return luz if isinstance(folha.get(luz), dict) else folha["padrao"]


def alvo_folha(luz=None):
    """RGB linear conhecido da folha branca. O papel não é cinza neutro: o branqueador o deixa azulado ao ar livre
    (docs/CALIBRACAO_ESPEC.md)."""
    return lab_para_linear(CALIBRACAO["folha"][luz_valida(luz)]["lab"])


def ganhos_branco(ref_rgb, luz=None):
    """Ganho de cada canal que leva a folha branca da foto à cor conhecida dela."""
    ref, g = srgb_para_linear(np.asarray(ref_rgb, dtype=float)[:3] / 255.0), CALIBRACAO["ganho"]
    return np.clip(alvo_folha(luz) / np.maximum(ref, 1e-4), g["min"], g["max"])


def balancear_branco(rgb, ref_rgb, luz=None):
    """Corrige a iluminação usando uma folha branca fotografada junto da amostra."""
    lin = srgb_para_linear(np.asarray(rgb, dtype=float) / 255.0)
    return linear_para_srgb(lin * ganhos_branco(ref_rgb, luz)) * 255.0


_FICHAS_LAB = rgb_para_lab(np.array([f["rgb"] for f in FICHAS], dtype=float))
_IDX_CROMATICAS = np.array([i for i, f in enumerate(FICHAS) if f["pg"] != "GLEY"])
_POR_NOTACAO = {f["n"]: f for f in FICHAS}


def _mais_proximo(lista, x):
    return min(lista, key=lambda v: (abs(v - x), v))


def _fmt(x):
    return str(int(x)) if float(x).is_integer() else str(x)


def nove_casas(x):
    """Arredonda para 9 casas como o Math.round do app: quatro fichas de valor 3 dão 3, não 3,0000000000000004."""
    return math.floor(x * 1e9 + 0.5) / 1e9


def munsell_de_lab(lab):
    """Estima a cor Munsell (contínua) de uma cor CIELAB.

    Retorna a ficha mais próxima da carta (notação) e H/V/C contínuos por
    interpolação (inverso da distância) entre as 4 fichas cromáticas mais próximas.
    """
    lab = np.asarray(lab, dtype=float)
    d = np.sqrt(((_FICHAS_LAB - lab) ** 2).sum(axis=1))
    i_min = int(np.argmin(d))
    ordem = _IDX_CROMATICAS[np.argsort(d[_IDX_CROMATICAS], kind="stable")[:4]]
    w = 1.0 / (d[ordem] + 0.5) ** 2
    h, v, c = (nove_casas(sum(w[j] * FICHAS[i][canal] for j, i in enumerate(ordem)) / w.sum()) for canal in "hvc")
    ficha = FICHAS[i_min]
    return {"notacao": ficha["n"], "h": h, "v": v, "c": c,
            "gley": ficha["pg"] == "GLEY", "delta_e": float(d[i_min]), "rgb": ficha["rgb"]}


def notacao_munsell(h, v, c, gley_ref=None):
    """Aproxima H/V/C contínuos para a ficha da carta (ex.: '2.5YR 3/6')."""
    vv = _mais_proximo(VALORES, v)
    if gley_ref:
        if gley_ref.startswith("N"):
            return f"N{_fmt(vv)}"
        pagina, resto = gley_ref.split(" ")
        return f"{pagina} {_fmt(vv)}/{resto.split('/')[1]}"
    if c < 0.75:
        return f"N{_fmt(vv)}"
    hh = min(max(h, 0.0), 15.0)
    pagina = min(PAGINAS, key=lambda p: (abs(p[0] - hh), p[0]))[1]
    return f"{pagina} {_fmt(vv)}/{_mais_proximo(CROMAS, c)}"


def decompor(notacao):
    """'2.5YR 3/6' -> ('2.5YR', 3.0, 6.0); 'N5' -> ('N', 5.0, 0.0)."""
    if notacao.startswith("N"):
        return "N", float(notacao[1:]), 0.0
    pagina, vc = notacao.split(" ")
    v, c = vc.split("/")
    return pagina, float(v), float(c)


def rgb_da_notacao(notacao):
    """Cor sRGB de uma ficha; se não existir (fora do gamut), usa a mais parecida."""
    if notacao in _POR_NOTACAO:
        return _POR_NOTACAO[notacao]["rgb"]
    pagina, v, c = decompor(notacao)
    melhor, dist = None, math.inf
    for f in FICHAS:
        pf, vf, cf = decompor(f["n"])
        dd = abs(vf - v) * 2 + abs(cf - c) + (0 if pf == pagina else 3)
        if dd < dist:
            melhor, dist = f, dd
    return melhor["rgb"]


def mudar_umidade(m, para, textura=None):
    """Valor e croma no outro estado de umidade, pela regressão medida em horizontes com as duas leituras na carta.

    O matiz não muda; umedecer nunca clareia e secar nunca escurece.
    """
    i = TEXTURAS.index(textura) if textura in TEXTURAS else None
    w = REFERENCIA["umidade"][para]["sem_textura" if i is None else "com_textura"]
    v, c = (w[canal][i or 0] + w[canal][-2] * m["v"] + w[canal][-1] * m["c"] for canal in ("v", "c"))
    return {"h": m["h"], "v": min(max(v, 1.5), m["v"]) if para == "umido" else max(min(v, 9.0), m["v"]),
            "c": m["c"] if m["gley"] else max(c, 0.0)}


def converter_umidade(m, para, textura=None):
    """Estima a cor no outro estado de umidade ('umido' ou 'seco'), com a notação da carta."""
    u = mudar_umidade(m, para, textura)
    notacao = notacao_munsell(u["h"], u["v"], u["c"], m["notacao"] if m["gley"] else None)
    return {"notacao": notacao, **u, "gley": m["gley"], "rgb": rgb_da_notacao(notacao)}


def formatar_munsell(notacao):
    """Notação no padrão brasileiro: vírgula decimal e neutros como 'N 5/'."""
    if notacao.startswith("N"):
        return f"N {notacao[1:].replace('.', ',')}/"
    return notacao.replace(".", ",")


def indice_avermelhamento(m_seco):
    """Índice de avermelhamento de Torrent et al. (1980): RR = (10 - H) x C / V (cor seca)."""
    rr = max(0.0, (10 - m_seco["h"]) * m_seco["c"] / max(m_seco["v"], 0.5))
    if m_seco["c"] <= 2:
        txt = "Croma baixo: pouco óxido de ferro livre (solo acinzentado, lavado ou gleizado)."
    elif rr >= 7:
        txt = "Alto: provável predomínio de hematita (óxido de ferro vermelho)."
    elif rr >= 2.5:
        txt = "Moderado: mistura de hematita e goethita."
    else:
        txt = "Baixo: provável predomínio de goethita (óxido de ferro amarelo)."
    return {"valor": rr, "interpretacao": txt}
