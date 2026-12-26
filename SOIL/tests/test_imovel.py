"""Imóvel, mapa síntese e divisão da área por melhor uso (geomaker_solo/imovel.py e web/imovel.js).

Especificação: docs/IMOVEL_USO_ESPEC.md. Os testes do app (tests/js/imovel.test.js, I1 a I14) seguem a especificação;
aqui ficam os casos centrais no Python e a paridade com o JavaScript (tests/imovel_paridade.js, I15): os mesmos casos,
com polígonos reais do SIGEF (tests/imovel/sigef_crateus.json, sem o número da matrícula), relevo plano, em degrau e
ondulado e trechos de drenagem, rodam nos dois lados e as saídas precisam coincidir.

    cd SOIL && python -m pytest -q tests/test_imovel.py
"""
import json
import math
import pathlib
import shutil

import pytest

from geomaker_solo import imovel as I
from geomaker_solo import territorio as T
from geomaker_solo.dados import IMOVEL as TAB
from test_agro import _comparar_com_js

SOIL = pathlib.Path(__file__).resolve().parents[1]
SIGEF = json.loads((SOIL / "tests" / "imovel" / "sigef_crateus.json").read_text(encoding="utf-8"))
NODE = shutil.which("node")
RAD = math.pi / 180
PLAT, PLON = -5.18, -40.70
VEG = "Savana-Estépica Arborizada"
# trecho reto norte-sul 2 m a leste do ponto: os centros das células ficam a 3, 7, 13, 17, 23, 27, 33 e 37 m do eixo
DX = 2 / I.Elipsoide(TAB["elipsoide"]).kx(PLAT)
RIO = [{"codigo": 1, "rio": "Riacho de teste", "strahler": 2,
        "caminhos": [[[PLON + DX, PLAT - 0.02], [PLON + DX, PLAT + 0.02]]]}]
FURADO = [[[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]]]
DUAS = FURADO + [[[[20, 0], [30, 0], [30, 10], [20, 10], [20, 0]]]]
WGS84 = {"a": 6378137, "inverso_achatamento": 298.257223563}


# -------------------------------------------------------------------------------------- casos --
def _quadrado(lon, lat, lado):
    return [[[[lon, lat], [lon + lado, lat], [lon + lado, lat + lado], [lon, lat + lado], [lon, lat]]]]


def _resultado(fonte, poligonos, **extra):
    r = {"id": fonte, "situacao": "ok", "n": len(poligonos), "dados": {"poligonos": poligonos}}
    r.update(extra)
    return r


def _lev(*resultados):
    return {"municipio": {"uf": "CE"}, "resultados": [r for r in resultados if r]}


def _vazio():
    return _lev(_resultado("car", []), _resultado("sigef", []))


def _geo(lat, lon):
    g = T.tiles_terreno(lat, lon)
    return {k: g[k] for k in ("z", "mpp", "x0", "y0", "lado")}, g["c"]


def _terreno(lat, lon, declive, oeste=None):
    """Plano com declive (m/m) ao longo de x; com `oeste`, outro declive a oeste do ponto (como no teste do app)."""
    geo, c = _geo(lat, lon)
    mpp, alt = geo["mpp"], []
    for _ in range(geo["lado"]):
        for j in range(geo["lado"]):
            if oeste is None:
                alt.append(300 + declive * mpp * j)
            elif j < c:
                alt.append(300 + oeste * mpp * j)
            else:
                alt.append(300 + oeste * mpp * c + declive * mpp * (j - c))
    return {"geo": geo, "alturas": alt}


def _ondulado(lat, lon):
    """Relevo ondulado determinístico, de quase plano a mais de 100% de declive, em múltiplos de 1/256 m (Terrarium)."""
    geo, _ = _geo(lat, lon)
    n = geo["lado"]
    return {"geo": geo, "alturas": [round((300 + 360 * math.sin(i / 9) + 120 * math.cos(j / 6) + 0.5 * j) * 256) / 256
                                    for i in range(n) for j in range(n)]}


def _caixa(geom):
    xs = [v[0] for poli in geom for anel in poli for v in anel]
    ys = [v[1] for poli in geom for anel in poli for v in anel]
    return min(xs), min(ys), max(xs), max(ys)


def _ponto_dentro(geom):
    """Um ponto dentro do polígono: o mais perto do centro da caixa numa grade de 41 × 41 (lat, lon)."""
    x0, y0, x1, y1 = _caixa(geom)
    pontos = [(x0 + (x1 - x0) * (i + 0.5) / 41, y0 + (y1 - y0) * (j + 0.5) / 41) for i in range(41) for j in range(41)]
    lon, lat = min((p for p in pontos if I.contem(geom, p[0], p[1])),
                   key=lambda p: (p[0] - (x0 + x1) / 2) ** 2 + (p[1] - (y0 + y1) / 2) ** 2)
    return round(lat, 6), round(lon, 6)


def _rio_diagonal(geom):
    """Trecho em zigue-zague de noroeste a sudeste pela caixa do polígono, com um ponto solto, um caminho vazio, um
    caminho que não é lista e um trecho a mais de 2 km da caixa (fora da margem)."""
    x0, y0, x1, y1 = _caixa(geom)
    xm, ym = (x0 + x1) / 2, (y0 + y1) / 2
    return [{"codigo": 7, "caminhos": [[[x0 - 0.002, y1 + 0.002], [xm - 0.001, ym + 0.002], [xm + 0.002, ym - 0.001],
                                        [x1 + 0.002, y0 - 0.002]], [[xm, ym]], []]},
            {"codigo": 8, "caminhos": ["x", [[x1 + 0.05, y0 - 0.05], [x1 + 0.06, y0 - 0.06]]]}]


def _e(lat=PLAT, lon=PLON, **extra):
    x = {"lat": lat, "lon": lon, "terreno": None, "trechos": [], "uf": "CE", "semiarido": True, "vegetacao": VEG}
    x.update(extra)
    return x


def _sigef():
    return T.interpretar("sigef", SIGEF)


def _parcela(area):
    return next(p for p in _sigef()["dados"]["poligonos"] if p["area_declarada_ha"] == area)


def _poligonos_teste():
    """Cadastros sintéticos em volta do ponto (CAR ativo, pendente, cancelado, fora e enorme; parcelas do SIGEF)."""
    return {
        "ativo": {"codigo": "CE-AT", "situacao": "AT", "area_declarada_ha": 400, "modulos_fiscais": 2.05,
                  "geometria": _quadrado(PLON - 0.01, PLAT - 0.01, 0.02)},
        "pendente": {"codigo": "CE-PE", "situacao": "PE", "area_declarada_ha": 100, "modulos_fiscais": 0.5,
                     "geometria": _quadrado(PLON - 0.005, PLAT - 0.005, 0.01)},
        "cancelado": {"codigo": "CE-CA", "situacao": "CA", "area_declarada_ha": 10, "modulos_fiscais": 0.1,
                      "geometria": _quadrado(PLON - 0.001, PLAT - 0.001, 0.002)},
        "fora": {"codigo": "CE-FORA", "situacao": "AT", "area_declarada_ha": 10, "modulos_fiscais": 0.1,
                 "geometria": _quadrado(PLON + 0.1, PLAT, 0.01)},
        "enorme": {"codigo": "G", "situacao": "AT", "area_declarada_ha": 99999, "modulos_fiscais": 900,
                   "geometria": _quadrado(PLON - 1, PLAT - 1, 2)},
        "sem_codigo": {"codigo": None, "situacao": None, "area_declarada_ha": 0, "modulos_fiscais": "2",
                       "geometria": _quadrado(PLON - 0.002, PLAT - 0.002, 0.004)},
        "parcela": {"codigo": "sig-1", "situacao": "CERTIFICADA", "area_declarada_ha": 50, "modulos_fiscais": None,
                    "geometria": _quadrado(PLON - 0.003, PLAT - 0.003, 0.006)},
        "cancelada": {"codigo": "sig-2", "situacao": "CANCELADA", "area_declarada_ha": 5, "modulos_fiscais": None,
                      "geometria": _quadrado(PLON - 0.0015, PLAT - 0.0015, 0.003)},
    }


def _casos_escolha():
    p = _poligonos_teste()
    lat301, lon301 = _ponto_dentro(_parcela(301.8355)["geometria"])
    return [
        [_lev(_resultado("car", [p["cancelado"], p["pendente"], p["fora"], p["ativo"]]),
              _resultado("sigef", [p["parcela"]])), PLAT, PLON],
        [_lev(_resultado("car", [p["cancelado"]]), _resultado("sigef", [p["parcela"]])), PLAT, PLON],
        [_lev(_resultado("car", [p["ativo"], dict(p["pendente"], codigo="CE-AT2", situacao="AT")])), PLAT, PLON],
        [_lev({"id": "car", "situacao": "falhou", "motivo": "HTTP500"}, _resultado("sigef", [])), PLAT, PLON],
        [_lev(_resultado("car", [], n=1)), PLAT, PLON],
        [_lev(_resultado("car", [dict(p["ativo"], geometria=_quadrado(0, 0, 0.001))])), PLAT, PLON],
        [_lev(_resultado("car", [p["enorme"]])), PLAT, PLON],
        [_lev(_resultado("car", [p["sem_codigo"], p["pendente"]]), _resultado("sigef", [p["cancelada"], p["parcela"]])),
         PLAT, PLON],
        [_lev(_sigef()), lat301, lon301],
        [_lev(_sigef()), PLAT, PLON],
        [None, PLAT, PLON],
        [{"resultados": [None, {"id": "sigef"}]}, PLAT, PLON],
    ]


def _casos_zoneamento():
    """[levantamento, entrada] para o caminho do app (escolher e dividir) e [entrada] com o imóvel pronto."""
    p = _poligonos_teste()
    ond = _ondulado(PLAT, PLON)
    lat301, lon301 = _ponto_dentro(_parcela(301.8355)["geometria"])
    g1662 = _parcela(1662.704)["geometria"]
    lat1662, lon1662 = _ponto_dentro(g1662)
    furado = {"codigo": "CE-FURO", "situacao": "AT", "area_declarada_ha": 160, "modulos_fiscais": 1.5,
              "geometria": [[_quadrado(PLON - 0.006, PLAT - 0.006, 0.012)[0][0],
                             _quadrado(PLON + 0.001, PLAT + 0.001, 0.003)[0][0]],
                            _quadrado(PLON + 0.008, PLAT - 0.002, 0.004)[0]]}
    m = 2 / I.Elipsoide(TAB["elipsoide"]).ky(PLAT)
    minusculo = {"codigo": "CE-MIN", "situacao": "AT", "area_declarada_ha": 0.0016, "modulos_fiscais": 0.01,
                 "geometria": _quadrado(PLON - m, PLAT - m, 2 * m)}
    janela = I.escolher(_vazio(), PLAT, PLON, TAB)
    return {
        "zonear_cadastro": [
            [_vazio(), _e(terreno=_terreno(PLAT, PLON, 0))],
            [_vazio(), _e(terreno=_terreno(PLAT, PLON, 0.3), trechos=RIO)],
            [_vazio(), _e(terreno=_terreno(PLAT, PLON, 0.02, 0.6), trechos=RIO, semiarido=False)],
            [_vazio(), _e(trechos=None, uf=None)],
            [_vazio(), _e(terreno=ond, trechos=RIO + _rio_diagonal(janela["geometria"]), uf="PA", vegetacao=None)],
            [_vazio(), _e(terreno=ond, uf="MT", vegetacao="Floresta Ombrófila Densa")],
            [_lev(_resultado("car", []), _sigef()),
             _e(lat301, lon301, terreno=_ondulado(lat301, lon301),
                trechos=_rio_diagonal(_parcela(301.8355)["geometria"]))],
            [_lev(_sigef()), _e(lat1662, lon1662, terreno=_ondulado(lat1662, lon1662), trechos=_rio_diagonal(g1662))],
            [_lev(_resultado("car", [furado])), _e(terreno=ond, trechos=RIO)],
            [_lev(_resultado("car", [dict(p["ativo"], modulos_fiscais=6)])), _e(terreno=_terreno(PLAT, PLON, 0.1),
                                                                                trechos=RIO)],
            [_lev(_resultado("car", [minusculo])), _e(terreno=ond, trechos=RIO)],
            # o raio da BHO: cobre a janela (4,3 km) ou deixa uma parte de fora (0,5 km)
            [_vazio(), _e(terreno=ond, trechos=RIO, raio_drenagem_m=4300)],
            [_vazio(), _e(terreno=ond, trechos=RIO, raio_drenagem_m=500)],
        ],
        "zonear": [[_e(imovel=dict(janela, area_ha=None), terreno=_terreno(PLAT, PLON, 0.07), trechos=RIO)]],
    }


def _casos():
    sigef = _sigef()["dados"]["poligonos"]
    return {
        "fmt": [[0, 0], [0.5, 0], [1.5, 0], [2.5, 0], [-2.5, 0], [1234567.891, 0], [1234567.891, 1], [1234567.891, 2],
                [1.005, 2], [25000, 0], [20000, 0], [99.95, 1], [-0.0001, 1], [1000.1, 3], [0.06, 1]],
        "contem": [[FURADO, 2, 2], [FURADO, 5, 5], [FURADO, 11, 5], [FURADO, 0, 0], [FURADO, 10, 5], [FURADO, 4, 5],
                   [DUAS, 25, 5], [DUAS, 15, 5]]
                  + [[p["geometria"], *reversed(_ponto_dentro(p["geometria"]))] for p in sigef]
                  + [[p["geometria"], PLON, PLAT] for p in sigef],
        "area_ha": [[_quadrado(0, 0, 0.01)], [_quadrado(PLON, PLAT, 0.01)], [_quadrado(-51, -30, 0.01), WGS84],
                    [[[[[v[0] / 1000, v[1] / 1000] for v in anel] for anel in poli] for poli in FURADO]],
                    [[[[[0, 0], [1, 1], [0, 0]]]]], [_quadrado(PLON, PLAT, 0.01), None]]
                   + [[p["geometria"], TAB["elipsoide"]] for p in sigef],
        "janela": [[PLAT, PLON, 1000, TAB["elipsoide"]], [-30, -51, 500, None], [0, 0, 1000, WGS84],
                   [4.5, -60, 250, TAB["elipsoide"]]],
        "escolher": _casos_escolha(),
        "amazonia_legal": [["CE", -5, -40], ["mt", -12, -55], ["TO", -12.99, -48], ["TO", -13, -48], ["GO", -12.5, -49],
                           ["MA", -4, -44.01], ["MA", -4, -44], [None, -3, -52], ["", -3, -52], ["PA", -3, -52]],
        "reserva_legal": [["CE", -5, -40, "Savana-Estépica"], ["CE", -5, -40, None],
                          ["MT", -12, -55, "Floresta Ombrófila Aberta"], ["MT", -15, -55, "Savana Arborizada"],
                          ["RR", 3, -61, "Savana-Estépica Parque"], ["MA", -4, -45, "Floresta Estacional"],
                          ["MA", -4, -43, "Floresta Estacional"], ["TO", -10, -48, "Savana"],
                          ["TO", -14, -48, "Savana"],
                          ["PA", -3, -52, None], [None, -3, -52, "Floresta"], ["RR", 3, -61, "Campinarana Florestada"],
                          ["AM", -3, -60, "Formações Pioneiras"], ["AP", 1, -51, "SAVANA PARQUE"]],
        **_casos_zoneamento(),
    }


def _python(entrada):
    """Os mesmos casos no Python, no formato do script do app: {ok: resultado}."""
    funcoes = {
        "fmt": I.fmt,
        "contem": I.contem,
        "area_ha": I.area_ha,
        "janela": I.janela,
        "escolher": lambda lev, lat, lon: I.escolher(lev, lat, lon, TAB),
        "amazonia_legal": lambda uf, lat, lon: I.amazonia_legal(uf, lat, lon, TAB["amazonia_legal"]),
        "reserva_legal": lambda uf, lat, lon, veg: I.reserva_legal(uf, lat, lon, veg, TAB),
        "zonear": lambda e: I.zonear(e, TAB),
        "zonear_cadastro": lambda lev, e: I.zonear(dict(e, imovel=I.escolher(lev, e["lat"], e["lon"], TAB)), TAB),
    }
    return {k: [{"ok": funcoes[k](*args)} for args in casos] for k, casos in entrada.items()}


def _classe(z, codigo):
    return next(c for c in z["classes"] if c["codigo"] == codigo)


def _grade(z):
    return [[c for c, n in lin for _ in range(n)] for lin in z["grade"]["linhas"]]


# -------------------------------------------------------------------------------------- testes --
def test_contem_e_area_no_elipsoide():
    """I3 e I4: par-ímpar com buraco e duas partes; área no GRS80 contra uma integral independente e contra o SIGEF."""
    assert I.contem(FURADO, 2, 2) and not I.contem(FURADO, 5, 5) and not I.contem(FURADO, 11, 5)
    assert I.contem(DUAS, 25, 5)
    el = I.Elipsoide()

    def mn(p):
        w = 1 - el.e2 * math.sin(p) ** 2
        return el.a * (1 - el.e2) / w ** 1.5 * (el.a / math.sqrt(w)) * math.cos(p)

    for lat, lon in ((0, 0), (PLAT, PLON), (-30, -51)):
        d, n = 0.01, 64
        h = d * RAD / n
        simpson = (mn(lat * RAD) + mn((lat + d) * RAD)
                   + sum((4 if k % 2 else 2) * mn(lat * RAD + k * h) for k in range(1, n))) * h / 3
        esperado = d * RAD * simpson / 1e4
        assert I.area_ha(_quadrado(lon, lat, d)) == pytest.approx(esperado, rel=1e-9)
    for p in _sigef()["dados"]["poligonos"]:
        assert I.area_ha(p["geometria"]) == pytest.approx(p["area_declarada_ha"], rel=5e-4), p["codigo"]


def test_escolha_do_imovel_e_janela():
    """I5 e I6: CAR ativo antes do SIGEF, cancelado nunca, empate pela menor área; sem polígono, janela de 1 km."""
    casos = _casos_escolha()
    e = I.escolher(*casos[0])
    assert (e["situacao"], e["fonte"], e["codigo"]) == ("ok", "car", "CE-AT")
    assert [s["fonte"] + ":" + s["codigo"] for s in e["sobrepostos"]] == ["car:CE-PE", "sigef:sig-1", "car:CE-CA"]
    assert any("difere da declarada" in a for a in e["alertas"])
    assert I.escolher(*casos[1])["fonte"] == "sigef"
    assert I.escolher(*casos[2])["codigo"] == "CE-AT2"
    sem = I.escolher(*casos[3])
    assert sem["situacao"] == "janela" and sem["codigo"] is None
    assert sem["motivos"] == {"car": "sem resposta do serviço", "sigef": "nenhum imóvel no ponto"}
    assert sem["area_ha"] == pytest.approx(100, abs=1e-4)
    assert any("25.000 ha" in a for a in I.escolher(*casos[6])["alertas"])
    mistos = I.escolher(*casos[7])
    assert mistos["codigo"] == "CE-PE"
    assert any("CAR sem código" in a and "SIGEF sig-2 (CANCELADA)" in a for a in mistos["alertas"]), mistos["alertas"]
    real = I.escolher(*casos[8])
    assert (real["fonte"], real["situacao_cadastro"]) == ("sigef", "CERTIFICADA")
    assert real["area_ha"] == pytest.approx(301.8355, rel=5e-4)
    assert real["motivos"] == {"car": "não consultado", "sigef": None}
    assert I.escolher(*casos[9])["motivos"]["sigef"] == "nenhum polígono contém o ponto"


def test_divisao_plana_com_rio_reserva_e_faixa_consolidada():
    """I7, I9, I11 e I12 no Python: grade de 10 m, APP de 30 m, Reserva Legal perto da drenagem e art. 61-A."""
    janela = I.escolher(_vazio(), PLAT, PLON)
    plano = _terreno(PLAT, PLON, 0)
    z = I.zonear(_e(imovel=janela, terreno=plano, uf=None))
    assert (z["celula_m"], z["grade"]["nx"], z["grade"]["ny"], _classe(z, 6)["celulas"]) == (10, 100, 100, 10000)
    z = I.zonear(_e(imovel=janela, terreno=plano, trechos=RIO))
    assert _classe(z, 1)["celulas"] == 600
    assert abs(z["drenagem_m"] - 1000) <= 5
    assert _classe(z, 7)["celulas"] == 2000 and list(z["rl"]["origem"]) == ["6"]
    colunas = sorted({j for lin in _grade(z) for j, c in enumerate(lin) if c == 7})
    assert colunas == list(range(37, 47)) + list(range(53, 63))
    car = dict(janela, fonte="car", situacao="ok", codigo="CE-X", modulos_fiscais=2.0486)
    z = I.zonear(_e(imovel=car, terreno=plano, trechos=RIO))
    assert (z["consolidada"]["faixa_m"], z["rl"]["art67"]) == (15, True)
    assert z["consolidada"]["ha"] == pytest.approx(3)
    assert z["rl"]["falta_art15_ha"] == pytest.approx(z["rl"]["exigida_ha"] - 6)
    assert I.zonear(_e(imovel=janela, terreno=plano))["consolidada"] is None


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    """I15: os mesmos casos nos dois lados, com saídas iguais (números com tolerância relativa de 1e-9)."""
    _, py = _comparar_com_js(tmp_path, "imovel_paridade.js", _casos(), _python)
    zc = [r["ok"] for r in py["zonear_cadastro"]]
    assert [z["situacao"] for z in zc].count("ok") == 12 and zc[10]["situacao"] == "sem_celulas"
    assert not any("raio de" in a for a in zc[11]["alertas"]) and any("raio de 0,5 km" in a for a in zc[12]["alertas"])
    glebas = [z["glebas"] for z in zc if z["situacao"] == "ok"]
    assert sum(len(g["lista"]) for g in glebas) > 30 and any(g["demais"]["n"] for g in glebas)
    assert {x["codigo"] for g in glebas for x in g["lista"]} >= {1, 4, 5, 6, 7}
    assert zc[6]["fonte"] == "sigef" and zc[7]["fonte"] == "sigef" and zc[8]["fonte"] == "car"
    assert zc[7]["celula_m"] == 11 and zc[7]["cobertura_relevo_pct"] < 100
    assert sum(1 for c in zc[4]["classes"] if c["celulas"]) >= 5, "o relevo ondulado passa por várias classes"
    assert zc[5]["rl"]["percentual"] == 80 and zc[4]["rl"]["percentual"] is None
    assert zc[8]["consolidada"]["faixa_m"] == 8 and zc[9]["consolidada"]["faixa_m"] is None
    assert any("difere da declarada" in a for a in zc[9]["alertas"])
