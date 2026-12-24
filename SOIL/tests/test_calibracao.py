"""Calibração da cor: o app (JS) e o Python dão o mesmo resultado, e o ajuste bate com a biblioteca de referência."""
import json
import math
import pathlib
import shutil
import subprocess
import tempfile

import numpy as np
import pytest

from geomaker_solo import calibracao as cal
from geomaker_solo.cor import lab_para_linear, linear_para_srgb, rgb_para_lab
from geomaker_solo.dados import CALIBRACAO, FICHAS

RAIZ = pathlib.Path(__file__).resolve().parents[1]
FOLHA = CALIBRACAO["folha"]["ar_livre"]["lab"]
LAB = {f["n"]: rgb_para_lab(f["rgb"]).tolist() for f in FICHAS}
CORES = ["2.5YR 3/6", "2.5YR 5/8", "5YR 4/4", "5YR 6/6", "7.5YR 5/6", "7.5YR 7/4", "10YR 3/3", "10YR 5/4", "10YR 6/8",
         "10YR 8/2", "2.5Y 7/4", "5Y 6/2", "10R 4/6", "7.5YR 2.5/2", "10YR 4/2", "2.5YR 4/3"]


def _foto(cena, luz=(1, 1, 1), semente=1, ruido=1.0):
    """Foto de uma cena em CIELAB (alt x larg x 3) sob a luz dada, com ruído e 8 bits por canal."""
    lin = lab_para_linear(cena) * np.asarray(luz, float)
    rgb = 255 * linear_para_srgb(lin) + np.random.default_rng(semente).normal(0, ruido, np.shape(cena))
    return np.clip(np.round(rgb), 0, 255).astype(np.uint8)


def _cena(fundo, faixa=None, alt=120, larg=160):
    cena = np.empty((alt, larg, 3))
    cena[:] = fundo
    yy, xx = np.mgrid[0:alt, 0:larg]
    cena[np.hypot(xx / larg - 0.55, yy / alt - 0.55) < 0.33] = LAB["2.5YR 4/6"]
    if faixa is not None:
        cena[:, :int(0.2 * larg)] = faixa
    return cena


def _cartela(alt=240, larg=320):
    cena = np.empty((alt, larg, 3))
    cena[:] = FOLHA
    for k, cor in enumerate(CALIBRACAO["cartela24"]["cores"]):
        x, y = 0.15 + 0.14 * (k % 6), 0.2 + 0.2 * (k // 6)
        cena[int((y - 0.06) * alt):int((y + 0.06) * alt), int((x - 0.05) * larg):int((x + 0.05) * larg)] = cor["lab"]
    return cena, [[0.15, 0.2], [0.85, 0.2], [0.85, 0.8], [0.15, 0.8]]


def _pares(leitura, cores, ruido, fotos=4, semente=5):
    rng = np.random.default_rng(semente)
    return [{"conhecida": LAB[n], "medida": (np.asarray(leitura(np.array(LAB[n]))) + rng.normal(0, ruido, 3)).tolist(),
             "foto": f"f{i % fotos}" if fotos else None} for i, n in enumerate(cores)]


def _imagem(faz, rgb, **mais):
    return {"faz": faz, "rgb": rgb.reshape(-1).tolist(), "larg": rgb.shape[1], "alt": rgb.shape[0], **mais}


def _viesado(v):
    return 0.88 * v[0] + 9, 1.25 * v[1] - 1, 1.15 * v[2] + 3


def _misturado(v):
    return 0.9 * v[0] + 0.25 * v[1] + 6, 0.8 * v[1] + 0.3 * v[2] - 4, -0.12 * v[0] + 0.2 * v[1] + 0.9 * v[2] + 5


def _folha_da_foto(*args):
    try:
        return cal.folha_da_foto(*args)
    except ValueError as e:
        return {"erro": str(e)}


def _casos():
    """(caso para o JS, função e argumentos em Python)."""
    casos = []
    tags = {"271": "samsung", "272": "SM-G991B", "33434": 0.004, "33437": 1.8, "34855": 50, "41986": 0, "41987": 1,
            "37385": 16}
    for t in (tags, {}, {"271": "Xiaomi", "272": "Xiaomi 13T", "33434": 0}):
        casos.append(({"faz": "camera", "tags": t}, cal.camera, ({int(k): v for k, v in t.items()},)))
    for ev, claridade in ((14.2, 0.25), (9.3, 0.25), (None, 0.2), (12.0, 0.7)):
        cam = {"ev100": ev}
        casos.append(({"faz": "luz", "camera": cam, "claridade": claridade}, cal.sugerir_luz, (cam, claridade)))
    degrau = _cena(FOLHA, alt=90, larg=120)
    degrau[:] = FOLHA
    luzes = (((.42, .36, .22), 1), ((.5, .5, .5), 1.3), ((.5, .5, .5), 1.15), ((1.6, 1.6, 1.6), 1), ((.1, .1, .1), 1),
             ((.9, .5, .17), 1))
    for i, (luz, quebra) in enumerate(luzes):
        rgb = _foto(degrau, luz, i)
        rgb[:, 60:] = _foto(degrau, np.array(luz) / quebra, i + 50)[:, 60:]
        for condicao in ("ar_livre", "interior", None):
            casos.append((_imagem("folha", rgb, luz=condicao), cal.avaliar_folha, (rgb, condicao)))
    cenas = (([48, -28, 34], FOLHA), (LAB["10YR 7/3"], FOLHA), (LAB["7.5YR 5/6"], None), (LAB["10YR 8/2"], None))
    for i, (fundo, faixa) in enumerate(cenas):
        rgb = _foto(_cena(fundo, faixa), (.75, .7, .5), i)
        casos.append((_imagem("achar", rgb), cal.achar_folha, (rgb,)))
        pontos = ((None, False), (None, True), ([.05, .5], False), ([.55, .55], True), ([1.2, .5], False))
        for ponto, procurar in pontos:
            casos.append((_imagem("da_foto", rgb, ponto=ponto, procurar=procurar), _folha_da_foto,
                          (rgb, ponto, procurar)))
        for fx, fy in ((0.08, 0.5), (0.55, 0.55), (0.99, 0.01)):
            casos.append((_imagem("ponto", rgb, fx=fx, fy=fy), cal.folha_no_ponto, (rgb, fx, fy)))
            casos.append((_imagem("cor_ponto", rgb, fx=fx, fy=fy, ganhos=[1.3, 1.4, 2.1]), cal.cor_no_ponto,
                          (rgb, fx, fy, [1.3, 1.4, 2.1])))
    folhas = (([120, 110, 100], [230, 220, 215], 13, 11.9), ([120, 110, 100], [230, 150, 90], None, 12),
              ([99, 100, 101], [99, 100, 101], 10, 10), ([226.4, 229, 240], [226.3, 229, 239.9], 11.7, 11.7))
    for a, b, c1, c2 in folhas:
        cams = [None if ev is None else {"ev100": ev} for ev in (c1, c2)]
        casos.append(({"faz": "comparar", "so": {"ref": a}, "no_solo": {"ref": b}, "cam1": cams[0], "cam2": cams[1]},
                      cal.comparar_folhas, ({"ref": a}, {"ref": b}, *cams)))
    conjuntos = [_pares(_viesado, CORES, .6), _pares(_viesado, CORES[:10], .6), _pares(_misturado, CORES, .3),
                 _pares(_misturado, CORES, .3, 0), _pares(lambda v: v, CORES, 3), _pares(_viesado, CORES[:5], .6),
                 _pares(_viesado, [CORES[2]] * 14, 0), _pares(_viesado, CORES, 2, 2)]
    casos += [({"faz": "ajustar", "pares": p}, cal.ajustar, (p,)) for p in conjuntos]
    cena, cantos = _cartela()
    rgb = _foto(cena, (.8, .75, .6), 3)
    for toque in (cantos, cantos[2:] + cantos[:2], [[.4, .4], [.5, .4], [.5, .5], [.4, .5]]):
        ganhos = [1 / .8, 1 / .75, 1 / .6]
        casos.append((_imagem("cartela", rgb, cantos=toque, ganhos=ganhos), cal.ler_cartela, (rgb, toque, ganhos)))
    return casos


def _comparar(a, b, onde):
    if isinstance(a, dict):
        assert isinstance(b, dict) and set(a) == set(b), (onde, sorted(set(a) ^ set(b or {})))
        for k, v in a.items():
            _comparar(v, b[k], f"{onde}.{k}")
    elif isinstance(a, (list, tuple, np.ndarray)):
        assert len(a) == len(b), onde
        for i, v in enumerate(a):
            _comparar(v, b[i], f"{onde}[{i}]")
    elif isinstance(a, (float, int, np.floating)) and not isinstance(a, (bool, np.bool_)):
        assert b is not None and math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-7), (onde, a, b)
    else:
        assert a == b, (onde, a, b)


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js não instalado")
def test_app_e_python_calibram_igual():
    """Câmera, luz, folha, comparação, ajuste do aparelho e cartela: mesmo resultado, campo a campo."""
    casos = _casos()
    with tempfile.TemporaryDirectory() as pasta:
        arq = pathlib.Path(pasta) / "casos.json"
        arq.write_text(json.dumps([c for c, _, _ in casos]), encoding="utf-8")
        comando = ["node", str(RAIZ / "tests" / "calibracao_paridade.js"), str(arq)]
        saida = subprocess.run(comando, capture_output=True, text=True, check=True)
    for (caso, funcao, args), js in zip(casos, json.loads(saida.stdout)):
        _comparar(funcao(*args), js, caso["faz"])


@pytest.mark.parametrize("leitura", [_viesado, _misturado])
def test_ajuste_bate_com_minimos_quadrados(leitura):
    """Os coeficientes são os de menor erro quadrado: conferidos pelas equações normais e por pequenas mudanças."""
    pares = _pares(leitura, CORES, .4)
    r = cal.ajustar(pares)
    x, y = np.array([p["medida"] for p in pares]), np.array([p["conhecida"] for p in pares])
    a, b = np.array(r["A"]), np.array(r["b"])
    sobra = y - (x @ a.T + b)
    assert np.abs(sobra.mean(0)).max() < 1e-9
    cruzado = np.abs(sobra.T @ x / len(x))
    assert (np.diag(cruzado) if r["modelo"] == "reta" else cruzado).max() < 1e-8
    rng = np.random.default_rng(1)
    for _ in range(50):
        outro = y - (x @ (a + np.diag(rng.normal(0, .02, 3))).T + b + rng.normal(0, .2, 3))
        assert (outro ** 2).sum() >= (sobra ** 2).sum()


def test_calibracao_melhora_celulares_como_os_publicados():
    """Celulares simulados com o viés publicado por Li et al. (2025): o erro medido fora do ajuste cai e é honesto."""
    vies_valor, vies_croma = (-0.93, -1.08, -0.23, -0.04), (-0.43, -0.67, -0.45, -0.62)
    rng = np.random.default_rng(7)
    todas = [f["n"] for f in FICHAS if f["pg"] != "GLEY"]
    for dv, dc in zip(vies_valor, vies_croma):
        def leitura(lab, dv=dv, dc=dc):
            croma = max(math.hypot(lab[1], lab[2]), 1e-6)
            escala = max(croma + 6.05 * dc, 0.5) / croma
            return lab[0] + 10.09 * dv, lab[1] * escala, lab[2] * escala
        r = cal.ajustar(_pares(leitura, CORES, 2.0, semente=int(rng.integers(1e6))))
        novas = [todas[i] for i in rng.choice(len(todas), 80, replace=False)]
        fora = _pares(leitura, novas, 2.0, semente=int(rng.integers(1e6)))
        antes = [np.subtract(p["medida"], p["conhecida"]) for p in fora]
        depois = [np.subtract(cal.aplicar(r, p["medida"]), p["conhecida"]) for p in fora]
        rms = [math.sqrt(np.mean(np.square(e))) for e in (antes, depois)]
        assert rms[1] < rms[0]
        assert 0.5 < rms[1] / r["erro_depois"] < 1.6, (dv, dc, rms, r["erro_depois"])


def test_folha_fica_na_cor_conhecida():
    """Com o ganho da folha, a própria folha volta à cor publicada do papel, sob qualquer luz dentro do limite."""
    rng = np.random.default_rng(3)
    for luz in ("ar_livre", "interior"):
        alvo = CALIBRACAO["folha"][luz]["lab"]
        for i in range(12):
            cena = np.empty((60, 80, 3))
            cena[:] = alvo
            cor_da_luz = rng.uniform(.35, .8) * rng.uniform(.85, 1.15, 3)       # exposição x tom que o celular deixou
            f = cal.avaliar_folha(_foto(cena, cor_da_luz, i), luz)
            assert f["ok"], (luz, i, f["problemas"])
            assert f["delta_e"] < CALIBRACAO["limites"]["delta_folha"], (luz, i, f["delta_e"])
