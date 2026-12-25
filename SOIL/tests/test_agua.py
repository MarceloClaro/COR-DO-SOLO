"""Água no solo, evaporação, irrigação e salinidade (geomaker_solo/agua.py e web/agua.js).

Especificação: docs/AGUA_SOLO_ESPEC.md. Os testes do app (tests/js/agua.test.js) seguem as seções da especificação;
aqui ficam os mesmos casos centrais no Python, conferidos com o oráculo independente (tests/oraculo_agua.py, que grava
tests/agua/oraculo.json), e a paridade com o JavaScript (tests/agua_paridade.js): os mesmos casos, inclusive os
inválidos, rodam nos dois lados e as saídas e as mensagens de erro precisam coincidir.

    cd SOIL && python -m pytest -q tests/test_agua.py
"""
import copy
import datetime
import json
import math
import pathlib
import random
import shutil

import pytest

from geomaker_solo import agro as A
from geomaker_solo import agua as G
from geomaker_solo.dados import AGUA as TAB, AJUSTE_ET0, BASES_AGRO, CLASSES, CULTURAS
from test_agro import _comparar_com_js

SOIL = pathlib.Path(__file__).resolve().parents[1]
FIX = SOIL / "tests" / "agua"
NODE = shutil.which("node")
TABELAS = {"agua": TAB, "solos": CLASSES, "culturas": CULTURAS, "bases": BASES_AGRO, "ajuste": AJUSTE_ET0}
T = "2026-12-16T13:00:00Z"
LAT, LON = -5.178, -40.678
AJUSTE = A.ajuste_inmet(LAT, LON, AJUSTE_ET0)
COLETA = {"lat": LAT, "lon": LON, "data_hora_utc": T}
CRATEUS, SAO_PAULO = 2304103, 3550308
MILHO = TAB["culturas"]["Milho"]
_APAGAR = object()        # nas alterações, apaga a chave


def _ler(nome):
    return json.loads((FIX / nome).read_text(encoding="utf-8"))


DIARIO_RESP = _ler("power_diario_2026-08-18_12-15.json")
MENSAL_RESP = _ler("power_mensal_2001_2025.json")
OR = _ler("oraculo.json")


def _perto(a, b, tol=1e-9, msg=""):
    assert isinstance(a, (int, float)) and abs(a - b) <= tol, f"{msg}: {a} ≠ {b}"


def _relativo(a, b, tol=1e-9, msg=""):
    _perto(a, b, tol * max(1, abs(b)), msg)


def _fixo(x, casas):
    """Texto com `casas` decimais (os valores comparados não caem em empate de arredondamento)."""
    return format(x, f".{casas}f")


def _alterado(base, *mudancas):
    """Cópia de `base` com as mudanças (caminho, valor); o valor _APAGAR apaga a chave."""
    q = copy.deepcopy(base)
    for caminho, valor in mudancas:
        alvo = q
        for k in caminho[:-1]:
            alvo = alvo[k]
        if valor is _APAGAR:
            del alvo[caminho[-1]]
        else:
            alvo[caminho[-1]] = valor
    return q


def _montar_produto():
    j = G.janela_diaria(T, LON)
    diario = {"url": G.url_power_diario(LAT, LON, j), **G.ler_power_diario(DIARIO_RESP)}
    normais = {"url": G.url_normais(LAT, LON, T), **G.ler_normais(MENSAL_RESP)}
    return {"estado": "ok", "modo": "coleta", "T": T, "diario": diario, "normais": normais,
            "fontes": [diario["url"], normais["url"]]}


_PRODUTO = _montar_produto()


def _produto():
    return copy.deepcopy(_PRODUTO)


def _entrada(**extra):
    e = {"produto": _produto(), "revisao_aprovada": True, "coleta": dict(COLETA), "cultura": "Milho",
         "fase": "intermediaria", "bioma": "Caatinga", "classes": [{"codigo": "PV", "fonte": "imagem"}],
         "granulometria": {"areia": 400, "silte": 400, "argila": 200}, "composicao": None, "zr_informada": None,
         "sistema": None, "agua": {"ecw": None, "ras": None}, "solo_quimica": {"cees": None, "pst": None},
         "municipio_ibge": None, "relevo": None}
    e.update(extra)
    return e


def _dias(n, chuva, et0):
    inicio = datetime.date(2026, 1, 1)
    return [{"data": (inicio + datetime.timedelta(days=i)).isoformat(),
             "chuva": chuva(i) if callable(chuva) else chuva, "et0": et0(i) if callable(et0) else et0}
            for i in range(n)]


def _serie_fixture():
    """ET0 da fixture e os dias (data, chuva, ET0) que o avaliar passa ao balanço."""
    e = G.et0_diaria(G.ler_power_diario(DIARIO_RESP), AJUSTE)
    return e, [{"data": d["data"], "chuva": d["chuva"], "et0": d["et0"]} for d in e["dias"]]


COMPOSICAO = {"argila": {"min": 15, "max": 25, "est": 20}, "silte": {"min": 35, "max": 45, "est": 40},
              "areia": {"min": 30, "max": 50, "est": 40}}
OP_MILHO = {"kc": OR["kc"], "p_tab": 0.5, "fator": 1, "convergencia": 0.05}


# ------------------------------------------------------------------ Parte B --
def test_enderecos_e_janela_do_dia_solar():
    j = G.janela_diaria(T, LON)
    assert j == {"inicio": "2026-08-18", "fim": "2026-12-15", "dias": 120, "dia_solar": "2026-12-16"}
    assert G.url_power_diario(LAT, LON, j) == (
        "https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M_MAX,T2M_MIN,T2MDEW,RH2M,"
        "WS2M,ALLSKY_SFC_SW_DWN,PS,GWETTOP,GWETROOT,GWETPROF,EVLAND&community=AG&longitude=-40.6780"
        "&latitude=-5.1780&start=20260818&end=20261215&format=JSON&time-standard=LST")
    assert G.url_normais(LAT, LON, T) == A.url_power_mensal(LAT, LON, 2001, 2025, "2026-12-16")
    assert G.janela_diaria("2026-12-17T01:00:00Z", LON) == j
    assert G.janela_diaria("2026-12-16T10:00:00-03:00", LON) == j
    assert G.janela_diaria("2026-12-16T15:00:00Z", 150) == {"inicio": "2026-08-19", "fim": "2026-12-16", "dias": 120,
                                                            "dia_solar": "2026-12-17"}
    assert G.anos_normais(T, LON) == {"inicio": 2001, "fim": 2025}
    assert G.anos_normais("2027-01-01T01:00:00Z", LON) == {"inicio": 2001, "fim": 2025}
    assert G.anos_normais("2027-01-01T12:00:00Z", LON) == {"inicio": 2002, "fim": 2026}
    for ruim in ("16/12/2026", "2026-12-16T13:00:00", "2026-02-30T00:00:00Z", "٢٠٢٦-12-16T13:00:00Z", None):
        with pytest.raises(ValueError, match="instante inválido"):
            G.janela_diaria(ruim, LON)
    with pytest.raises(ValueError, match="longitude"):
        G.janela_diaria(T, 181)


def test_leitura_da_serie_diaria_e_das_normais():
    s = G.ler_power_diario(DIARIO_RESP)
    assert len(s["datas"]) == 120 and (s["inicio"], s["fim"]) == ("2026-08-18", "2026-12-15")
    assert sorted(s["valores"]) == sorted(G.PARAMETROS)
    assert (s["versao_api"], s["time_standard"]) == ("v2.10.6", "LST")
    assert s["fontes_dados"] == ["MERRA2", "GEOSIT", "SYN1DEG", "FLASHFLUX", "POWER"]
    assert s["ponto_fonte"] == {"lat": -5.178, "lon": -40.678, "alt": 389.89}
    nulos = [d for d, v in zip(s["datas"], s["valores"]["ALLSKY_SFC_SW_DWN"]) if v is None]
    assert nulos == ["2026-11-05", "2026-12-14", "2026-12-15"]
    assert G.ler_power_diario(json.dumps(DIARIO_RESP)) == s
    with pytest.raises(ValueError, match="parâmetro ausente na resposta da POWER: EVLAND"):
        G.ler_power_diario(_alterado(DIARIO_RESP, (("properties", "parameter", "EVLAND"), _APAGAR)))
    for texto in ("{x", "NaN"):     # o JSON.parse do app também recusa NaN
        with pytest.raises(ValueError, match="o texto não é JSON"):
            G.ler_power_diario(texto)
    n = G.ler_normais(MENSAL_RESP)
    assert (n["situacao"], n["ano_inicio"], n["ano_fim"], len(n["meses"])) == ("ok", 2001, 2025, 12)
    assert len(n["chuva_anos"]) == 25
    chuva = MENSAL_RESP["properties"]["parameter"]["PRECTOTCORR"]
    _perto(n["chuva_anos"]["2001"][0], chuva["200101"] * 31, 1e-12, "janeiro de 2001 em mm")
    _perto(n["chuva_anos"]["2004"][1], chuva["200402"] * 29, 1e-12, "fevereiro bissexto")
    with pytest.raises(ValueError, match="normais da POWER"):
        G.ler_normais({})


def test_auditoria_do_produto():
    p = _produto()
    lista = G.conferir_produto(p, COLETA)
    assert lista and all(x["produto"] == "agua_solo" for x in lista)
    assert [x for x in lista if x["resultado"] == "bloqueio"] == []
    alertas = " | ".join(x["mensagem"] for x in lista if x["resultado"] == "alerta")
    assert "Radiação solar (ALLSKY_SFC_SW_DWN) sem valor em 3 dias: 05/11/2026" in alertas and "GEOS-IT" in alertas
    bloqueios = [((("diario", "ponto_fonte", "lat"), LAT + 0.02), "localizacao"),
                 ((("normais", "ponto_fonte", "lon"), LON - 0.02), "localizacao"),
                 ((("diario", "inicio"), "2026-08-17"), "cronologia"),
                 ((("diario", "fim"), "2026-12-16"), "cronologia"),
                 ((("normais", "ano_fim"), 2026), "cronologia"), ((("T",), "2026-12-15T13:00:00Z"), "cronologia"),
                 ((("diario", "unidades", "PRECTOTCORR"), "mm/hour"), "unidade"),
                 ((("normais", "unidades", "T2M_MAX_AVG"), "K"), "unidade"),
                 ((("diario", "time_standard"), "UTC"), "unidade"), ((("diario", "url"), ""), "procedencia"),
                 ((("diario", "versao_api"), None), "procedencia"), ((("normais", "fontes_dados"), []), "procedencia")]
    for mudanca, verificacao in bloqueios:
        b = [x for x in G.conferir_produto(_alterado(p, mudanca), COLETA) if x["resultado"] == "bloqueio"]
        assert any(x["verificacao"] == verificacao for x in b), (mudanca, b)
    # a mensagem diz o parâmetro em palavras, com a sigla da NASA entre parênteses
    for mudanca, trecho in (((("normais", "unidades", "T2M_MAX_AVG"), "K"),
                             "Média das temperaturas máximas (T2M_MAX_AVG) em K (esperada C)"),
                            ((("diario", "valores", "PRECTOTCORR", 0), -1), "Chuva (PRECTOTCORR) com valor negativo"),
                            ((("diario", "valores", "GWETTOP", 0), 1.2),
                             "Umidade da superfície do solo (GWETTOP) fora de 0 a 1")):
        assert any(trecho in x["mensagem"] for x in G.conferir_produto(_alterado(p, mudanca), COLETA)), trecho
    ind = G.conferir_produto({"estado": "indisponivel", "motivo": "sem internet", "modo": "coleta", "T": T}, COLETA)
    assert [(x["verificacao"], x["resultado"]) for x in ind] == [("procedencia", "alerta")]
    assert "sem internet" in ind[0]["mensagem"]
    assert not G.conferir_produto(None, COLETA)
    agora = _alterado(p, (("modo",), "agora"))
    assert [x for x in G.conferir_produto(agora, COLETA) if x["resultado"] == "bloqueio"] == []


def test_revisao_sem_o_produto():
    r = G.avaliar(_entrada(produto=None), TABELAS)
    assert (r["situacao"], r["motivo"]) == ("sem_produto", TAB["textos"]["revisao_antiga"])
    assert G.avaliar(_entrada(produto=None, revisao_aprovada=False), TABELAS)["motivo"] == TAB["textos"]["sem_revisao"]
    i = G.avaliar(_entrada(produto={"estado": "indisponivel", "motivo": "sem internet", "modo": "coleta", "T": T}),
                  TABELAS)
    assert i["situacao"] == "indisponivel" and "sem internet" in i["motivo"]


# ------------------------------------------------------------- Parte C: solo --
def test_classe_textural_nas_fronteiras_do_usda():
    casos = [(40, 40, 20, "Loam", "Franca"), (52, 28, 20, "Loam", "Franca"),
             (53, 27, 20, "Sandy clay loam", "Franco-argiloarenosa"), (86, 14, 0, "Sand", "Areia"),
             (85, 15, 0, "Loamy sand", "Areia franca"), (45, 15, 40, "Clay", "Argila"),
             (46, 14, 40, "Sandy clay", "Argiloarenosa"), (10, 85, 5, "Silt", "Silte"),
             (20, 60, 20, "Silt loam", "Franco-siltosa"), (10, 55, 35, "Silty clay loam", "Franco-argilossiltosa"),
             (30, 40, 30, "Clay loam", "Franco-argilosa"), (5, 45, 50, "Silty clay", "Argilossiltosa"),
             (65, 25, 10, "Sandy loam", "Franco-arenosa")]
    for a, s, c, usda, sbcs in casos:
        r = G.classe_textural(a, s, c, TAB)
        assert (r["usda"], r["sbcs"]) == (usda, sbcs), (a, s, c)
    assert [G.classe_textural(*x, TAB)["grupo"] for x in ((40, 40, 20), (86, 14, 0), (45, 15, 40))] == \
        ["media", "grossa", "fina"]
    # seis solos em g/kg inteiros em que a soma binária dá 14,999999999999998 (achado pela conferência em Lean)
    for a, s, c in ((878, 66, 56), (883, 51, 66), (888, 36, 76), (893, 21, 86), (896, 12, 92), (898, 6, 96)):
        assert G.classe_textural(a / 10, s / 10, c / 10, TAB)["usda"] == "Loamy sand", (a, s, c)
    muito = G.classe_textural(15, 20, 65, TAB)
    assert (muito["sbcs"], muito["retencao"]["linha"]) == ("Muito argilosa", "Clay")
    assert G.classe_textural(53, 27, 20, TAB)["retencao"]["calculada"] is True
    assert G.classe_textural(40, 40, 20, TAB)["retencao"] == {
        "linha": "Loam", "theta_cc": [0.2, 0.3], "theta_pmp": [0.07, 0.17], "rew": [8, 10], "tew": [16, 22],
        "calculada": False}
    usadas = {G.classe_textural(100 - c - s, s, c, TAB)["usda"] for c in range(101) for s in range(101 - c)}
    assert usadas == set(TAB["classes_texturais"]), "as 12 classes do triângulo aparecem na grade"
    with pytest.raises(ValueError, match="somar 100%"):
        G.classe_textural(40, 40, 21, TAB)
    with pytest.raises(ValueError, match="areia"):
        G.classe_textural(-1, 81, 20, TAB)


def test_agua_disponivel_do_laboratorio_e_da_estimativa():
    assert G.agua_disponivel({"areia": 400, "silte": 400, "argila": 200}, None) == {
        "ad": 1.33, "faixa": [1.33, 1.33], "origem": "laboratorio", "textura": {"areia": 40, "silte": 40, "argila": 20},
        "aviso": None}
    with pytest.raises(ValueError, match="somar 1000 g/kg"):
        G.agua_disponivel({"areia": 400, "silte": 400, "argila": 199}, None)
    est = G.agua_disponivel(None, COMPOSICAO)
    assert (est["origem"], est["ad"]) == ("estimativa", 1.33)
    cantos = [A.zarc_ad(100 - c - s, s, c)["ad"] for c, s in ((15, 35), (15, 45), (25, 35), (25, 45))] + [1.33]
    assert est["faixa"] == [min(cantos), max(cantos)] and est["faixa"][0] < est["faixa"][1]
    parcial = G.agua_disponivel({"areia": 400, "silte": None, "argila": None}, COMPOSICAO)
    assert parcial["origem"] == "estimativa" and "incompleta" in parcial["aviso"]
    # a argila medida vale mesmo sozinha: o silte continua o estimado, até onde couber, e a areia é o que falta
    medida = G.agua_disponivel({"areia": None, "silte": None, "argila": 600}, COMPOSICAO)
    assert medida["origem"] == "argila_medida" and "argila medida" in medida["aviso"]
    assert medida["textura"] == {"areia": 0, "silte": 40, "argila": 60}
    pontos = [A.zarc_ad(40 - s, s, 60)["ad"] for s in (40, 35)]
    assert medida["ad"] == pontos[0] and medida["faixa"] == [min(pontos), max(pontos)]
    with pytest.raises(ValueError, match="argila: informe um valor de 0 a 1000"):
        G.agua_disponivel({"argila": 1200}, COMPOSICAO)
    with pytest.raises(ValueError, match="granulometria"):
        G.agua_disponivel(None, None)
    rasa = {"argila": {"min": 50, "max": 70, "est": 60}, "silte": {"min": 30, "max": 45, "est": 35},
            "areia": {"min": 0, "max": 20, "est": 5}}
    r = G.agua_disponivel(None, rasa)
    assert r["faixa"][0] <= r["ad"] <= r["faixa"][1], "cantos com areia negativa ficam de fora"


def test_profundidade_das_raizes_pelas_classes_do_solo():
    cana = TAB["culturas"]["Cana-de-açúcar"]

    def zr(classes, informada=None, cultura=cana):
        return G.profundidade_raizes(cultura, classes, CLASSES, informada, TAB)
    assert zr([{"codigo": "PV", "fonte": "imagem"}]) == {
        "zr_irrigacao": 1.0, "zr_sequeiro": 1.5, "tabela": [1.0, 1.5], "origem": "tabela", "restricoes": [],
        "fontes": cana["zr"]}
    la = zr([{"codigo": "PV", "fonte": "imagem"}, {"codigo": "LA", "fonte": "mapa do IBGE"}])
    assert la["zr_sequeiro"] == 1.0
    assert la["restricoes"] == [{"codigo": "LA", "fonte": "mapa do IBGE", "motivo": "horizontes_coesos"}]
    rl = zr([{"codigo": "RL", "fonte": "imagem"}])
    assert (rl["zr_irrigacao"], rl["zr_sequeiro"]) == (0.5, 0.5)
    assert [x["motivo"] for x in rl["restricoes"]] == ["pedregosidade", "raso"]
    gx = zr([{"codigo": "GX", "fonte": "mapa do IBGE"}])
    assert [x["motivo"] for x in gx["restricoes"]] == ["encharcamento", "drenagem ma"] and gx["zr_sequeiro"] == 1.0
    inf = zr([{"codigo": "RL", "fonte": "imagem"}], 0.8)
    assert (inf["zr_irrigacao"], inf["zr_sequeiro"], inf["origem"]) == (0.8, 0.8, "informada")
    with pytest.raises(ValueError, match="Zr informada: use de 0,1 a 3 m"):
        zr([], 5)
    # a menor das fontes para irrigar; no sequeiro, o zoneamento, a pesquisa ou a maior da FAO
    for cultura, esperado in {"Feijão": (0.5, 0.6), "Milho": (0.6, 0.6), "Caju": (0.6, 1.0), "Coco": (0.6, 0.6),
                              "Pastagens": (0.5, 1.5), "Palma forrageira": (0.3, 0.4)}.items():
        r = zr([{"codigo": "LVA", "fonte": "imagem"}], cultura=TAB["culturas"][cultura])
        assert (r["zr_irrigacao"], r["zr_sequeiro"]) == esperado, cultura


def test_fracao_p_ajustada_a_etc_e_a_textura():
    _perto(G.fracao_p(0.55, 1, 8), 0.43, 1e-12)
    _perto(G.fracao_p(0.55, 0.95, 5), 0.5225, 1e-12)
    assert G.fracao_p(0.65, 1.05, 1) == 0.8
    assert G.fracao_p(0.30, 0.95, 10) == 0.1


# ------------------------------------------------- Parte C: clima e cultura --
def test_kc_da_fase_exemplos_do_fao56_limites_e_fases():
    milho = {"kc": {"ini": 0.3, "mid": 1.2, "end": [0.35, 0.6]}, "h": 2}
    feijao = {"kc": {"ini": 0.4, "mid": 1.15, "end": 0.35}, "h": 0.4}
    assert _fixo(G.kc_fase(milho, "intermediaria", 4.6, 44)["kc"], 2) == "1.30"      # Mocha
    assert _fixo(G.kc_fase(milho, "intermediaria", 1.3, 75)["kc"], 2) == "1.07"      # Taipei
    assert _fixo(G.kc_fase(feijao, "intermediaria", 2.2, 30)["kc"], 2) == "1.19"     # Kimberly

    def kc(u2, rh):
        return G.kc_fase(milho, "intermediaria", u2, rh)["kc"]
    assert (kc(10, 44), kc(0.2, 44), kc(3, 5), kc(3, 95)) == (kc(6, 44), kc(1, 44), kc(3, 20), kc(3, 80))
    baixa = G.kc_fase({"kc": {"ini": 0.4, "mid": 0.9, "end": 0.8}, "h": 0.1}, "intermediaria", 5, 20)
    assert (baixa["kc"], baixa["ajustado"]) == (0.9, False)
    ini = G.kc_fase(milho, "inicial", 5, 20)
    assert (ini["kc"], ini["ajustado"]) == (0.3, False)
    fim = G.kc_fase(milho, "final", 4.6, 44)
    _perto(fim["kc_tab"], 0.475, 1e-12)
    _perto(fim["kc"], 0.475 + (0.04 * 2.6 - 0.004 * -1) * (2 / 3) ** 0.3, 1e-12)
    assert fim["ajustado"] is True
    assert G.kc_fase(feijao, "final", 4.6, 44)["kc"] == 0.35
    assert G.kc_fase(milho, "intermediaria", None, None)["kc"] == 1.2
    _perto(G.kc_fase(TAB["culturas"]["Feijão-caupi"], "final", 2, 45)["kc_tab"], 0.475, 1e-12)
    with pytest.raises(ValueError, match="fase"):
        G.kc_fase(milho, "colheita", 2, 45)
    _perto(G.ur_minima(30, 15), 100 * math.exp(17.27 * 15 / 252.3) / math.exp(17.27 * 30 / 267.3), 1e-12)
    assert G.ur_minima(20, 22) == 100


def test_et0_diaria_da_fixture_igual_ao_oraculo():
    e, _ = _serie_fixture()
    r, o = e["resumo"], OR["et0"]
    assert len(e["dias"]) == r["dias"] == 120
    assert (r["com_et0"], r["lacunas"]) == (o["com_et0"], o["lacunas"])
    for k, ko in (("et0_total", "total"), ("et0_media", "media"), ("et0_max", "maxima"),
                  ("frac_rad_media", "frac_rad_media"), ("rs_rso_media", "rs_rso_media"), ("u2_media", "u2_media"),
                  ("rhmin_media", "rhmin_media"), ("chuva_total", "chuva_total")):
        _relativo(r[k], o[ko], 1e-12, k)
    _relativo(e["dias"][0]["et0"], o["primeiro"], 1e-12, "primeiro dia")
    assert e["dias"][79]["et0"] is None and "ALLSKY_SFC_SW_DWN" in e["dias"][79]["motivo"]
    assert r["aviso"] == AJUSTE["aviso"] and r["dias_corrigidos"] == o["com_et0"]
    _relativo(G.kc_fase(MILHO, "intermediaria", r["u2_media"], r["rhmin_media"])["kc"], OR["kc"], 1e-12, "Kc")
    cru = G.et0_diaria(G.ler_power_diario(DIARIO_RESP))
    assert cru["resumo"]["aviso"] == A.AVISO_POWER and cru["resumo"]["dias_corrigidos"] == 0
    for k, ko in (("et0_total", "total"), ("et0_media", "media"), ("et0_max", "maxima"), ("u2_media", "u2_media"),
                  ("rhmin_media", "rhmin_media")):
        _relativo(r["nasa"][k], o["nasa"][ko], 1e-12, k)
        assert cru["resumo"][k] == cru["resumo"]["nasa"][k] == r["nasa"][k]


# ------------------------------------------------------------ Parte C: balanço --
def test_balanco_do_exemplo_do_tomate_do_fao56():
    b = G.balanco_intervalo(_dias(10, 0, 6), {"taw": 160, "kc": 1, "p_fixo": 0.4, "dr0": [55, 55]})
    dr = [61.0, 67.0, 72.8, 78.3, 83.4, 88.2, 92.6, 96.9, 100.8, 104.5]
    ks = [1.00, 1.00, 0.97, 0.91, 0.85, 0.80, 0.75, 0.70, 0.66, 0.62]
    for i, d in enumerate(b["dias"]):
        assert d["lo"] == d["hi"] and d["raw"] == 64
        assert _fixo(d["hi"], 1) == _fixo(dr[i], 1), f"Dr do dia {i + 1}"
        assert _fixo(d["ks"][0], 2) == _fixo(ks[i], 2), f"Ks do dia {i + 1}"


def test_balanco_em_faixa_da_fixture_igual_ao_oraculo_de_forca_bruta():
    e, ds = _serie_fixture()
    for zona, taw in (("funda", OR["caso"]["taw_funda"]), ("irrigacao", OR["caso"]["taw_irr"])):
        b = G.balanco_intervalo(ds, {"taw": taw, **OP_MILHO})
        for i, d in enumerate(b["dias"]):
            _perto(d["lo"], OR[zona]["dias"][i][0], 0.02, f"{zona} lo {d['data']}")
            _perto(d["hi"], OR[zona]["dias"][i][1], 0.02, f"{zona} hi {d['data']}")
        assert b["convergidos"] == OR[zona]["convergidos"]
        _perto(b["final"]["lo"], OR[zona]["final"][0], 0.02)
        _perto(b["final"]["hi"], OR[zona]["final"][1], 0.02)
        if zona == "irrigacao":
            for i, d in enumerate(b["dias"]):
                _perto(d["eta"][0], OR["irrigacao"]["eta"][i][0], 0.02, f"ETa mín. {d['data']}")
                _perto(d["eta"][1], OR["irrigacao"]["eta"][i][1], 0.02, f"ETa máx. {d['data']}")
    taw = OR["caso"]["taw_funda"]
    seq = G.balanco_intervalo(ds, {"taw": taw, **OP_MILHO})
    assert seq["primeiro_convergido"] == OR["funda"]["primeiro_convergido"]
    emax = e["resumo"]["et0_max"]
    for f in (0, 0.25, 0.5, 0.75, 1):          # a faixa contém o balanço pontual de qualquer estado inicial
        for g in (0, 0.5, 1):                   # e de qualquer ET0 nos dias sem ET0
            d0 = f * taw
            for i, d in enumerate(ds):
                c = OR["kc"] * (g * emax if d["et0"] is None else d["et0"])
                p = G.fracao_p(0.5, 1, c)
                d1 = max(d0 - d["chuva"], 0)
                d0 = min(taw, d1 + c * (1 if d1 <= p * taw else (taw - d1) / ((1 - p) * taw)))
                assert seq["dias"][i]["lo"] - 1e-9 <= d0 <= seq["dias"][i]["hi"] + 1e-9, (f, g, d["data"])
    sem = G.balanco_intervalo(_dias(3, lambda i: None if i == 1 else 0, 5),
                              {"taw": 100, "kc": 1, "p_fixo": 0.5, "dr0": [40, 60]})
    _perto(sem["dias"][0]["lo"], 45, 1e-12)
    _perto(sem["dias"][0]["hi"], 64, 1e-12)
    assert sem["dias"][1]["lo"] == 5
    _perto(sem["dias"][1]["hi"], 64 + 5 * (100 - 64) / 50, 1e-12)


def test_decisao_nas_quatro_situacoes():
    base = _dias(10, 0, 5)
    op = {"taw": 100, "kc": 1, "p_tab": 0.5, "fator": 1, "dias_referencia": 7}

    def com(lo, hi, ds=None):
        return {"dias": [{**d, "lo": lo, "hi": hi} for d in (ds or base)], "final": {"lo": lo, "hi": hi}}
    irr = G.decisao(com(60, 70), op)
    assert (irr["acao"], irr["lamina"]) == ("irrigar", [60, 70])
    _perto(irr["raw_ref"], 50, 1e-12)
    ag = G.decisao(com(20, 30), op)
    assert (ag["acao"], ag["dias"]) == ("aguardar", [4, 6])
    assert G.decisao(com(40, 60), op)["acao"] == "medir"
    lac = [{**d, "et0": None if i >= 3 else 5} for i, d in enumerate(base)]
    assert G.decisao(com(60, 70, lac), op)["acao"] == "indeterminada"
    assert G.decisao(com(50, 55), op)["acao"] == "irrigar", "Dr mín. igual à RAW já irriga"


def test_manejo_irrigado_na_fixture_igual_ao_oraculo():
    _, ds = _serie_fixture()
    m = G.balanco_irrigado(ds, {"taw": OR["caso"]["taw_irr"], "kc": OR["kc"], "p_tab": 0.5, "fator": 1,
                                "trecho_minimo": 7})
    o = OR["manejo"]
    assert (m["situacao"], m["inicio"], m["fim"], m["dias"], m["n"]) == ("ok", o["inicio"], o["fim"], o["dias"], o["n"])
    for ev, oe in zip(m["eventos"], o["eventos"]):
        assert ev["data"] == oe["data"]
        _relativo(ev["lamina"], oe["lamina"], 1e-12)
    for k in ("total_liquido", "total_etc", "total_eta", "total_chuva", "percolacao", "lamina_media",
              "intervalo_medio"):
        _relativo(m[k], o[k], 1e-12, k)
    op = {"taw": 100, "kc": 1, "p_tab": 0.5, "fator": 1, "trecho_minimo": 7}
    assert G.balanco_irrigado(_dias(20, lambda i: 80 if i == 10 else 0, 6), op)["percolacao"] > 0
    assert G.balanco_irrigado(_dias(20, 0, 6), op)["percolacao"] == 0
    assert G.balanco_irrigado(_dias(6, 0, 6), op)["situacao"] == "sem_trecho"


def test_evaporacao_do_solo_exposto_exemplo_7_3_e_fixture():
    ev = G.evaporacao_intervalo(_dias(10, 0, 4.5), {"tew": 20, "rew": 9, "kcb": 0.15, "kc_max": 1.2, "few": 1,
                                                     "de0": [0, 0]})
    de = [4.73, 9.45, 13.98, 16.57, 18.04, 18.88, 19.36, 19.64, 19.79, 19.88]
    for i, d in enumerate(ev["dias"]):
        assert d["lo"] == d["hi"] and _fixo(d["hi"], 2) == _fixo(de[i], 2), f"De do dia {i + 1}"
    _, ds = _serie_fixture()
    f = G.evaporacao_intervalo(ds, {"tew": OR["caso"]["tew"], "rew": OR["caso"]["rew"], "kcb": 0.15, "kc_max": 1.2,
                                    "few": 1, "convergencia": 0.05})
    for i, d in enumerate(f["dias"]):
        _perto(d["lo"], OR["evaporacao"]["dias"][i][0], 0.01, f"De mín. {d['data']}")
        _perto(d["hi"], OR["evaporacao"]["dias"][i][1], 0.01, f"De máx. {d['data']}")
    for q in (0, 1):
        _perto(f["total"][q], OR["evaporacao"]["total"][q], 0.05)
        _perto(f["ultimos7"][q], OR["evaporacao"]["ultimos7"][q], 0.01)
    r = G.avaliar(_entrada(granulometria={"areia": 530, "silte": 270, "argila": 200}), TABELAS)
    v = r["evaporacao"]
    assert (r["textura"]["usda"], v["situacao"], v["calculada"]) == ("Sandy clay loam", "ok", True)
    assert (v["tew"], v["rew"], v["tew_medio"], v["rew_medio"]) == ([13, 22], [5, 9], 17.5, 7)


def _evaporado(ds, tew, rew, de, sem_chuva, sem_et0):
    """Evaporação total de um só par REW e TEW, uma umidade inicial e um valor para os dias sem dado."""
    total = 0.0
    for d in ds:
        de = max(0.0, de - (sem_chuva if d["chuva"] is None else d["chuva"]))
        kr = 1.0 if de <= rew else (tew - de) / (tew - rew)
        e = min(tew - de, kr * 1.05 * (sem_et0 if d["et0"] is None else d["et0"]))
        de += e
        total += e
    return total


def test_faixa_da_evaporacao_contem_o_sorteio_de_solos_e_de_umidades():
    e, ds = _serie_fixture()
    emax, sorteio = e["resumo"]["et0_max"], random.Random(20261224)
    for linha, x in TAB["retencao"].items():
        r = G.evaporacao_faixa(ds, {"tew": x["tew"], "rew": x["rew"], "kcb": 0.15, "kc_max": 1.2, "few": 1})
        for _ in range(150):
            tew = sorteio.uniform(*x["tew"])
            rew = sorteio.uniform(x["rew"][0], min(x["rew"][1], tew - 1e-6))
            v = _evaporado(ds, tew, rew, sorteio.uniform(0, tew), sorteio.uniform(0, 60), sorteio.uniform(0, emax))
            assert r["total"][0] - 1e-9 <= v <= r["total"][1] + 1e-9, (linha, tew, rew)
        assert 0 <= r["ultimos7"][0] <= r["ultimos7"][1] <= r["total"][1]


# ---------------------------------------------------------- Parte C: reanálise --
def test_emenda_entre_merra2_e_geosit():
    s = G.ler_power_diario(DIARIO_RESP)
    em = G.emenda(s, TAB["constantes"])
    assert (em["tipo"], em["data"], em["indice"]) == ("emenda", OR["emenda"]["data"], OR["emenda"]["indice"])
    _perto(em["delta"], OR["emenda"]["delta"], 1e-12)
    assert [(t["rotulo"], t["inicio"], t["fim"]) for t in G.trechos(s, em)] == [
        ("MERRA-2", "2026-08-18", "2026-11-30"), ("GEOS-IT", "2026-12-01", "2026-12-15")]
    so = _alterado(s, (("fontes_dados",), ["MERRA2", "SYN1DEG", "POWER"]))
    assert G.emenda(so, TAB["constantes"])["tipo"] == "unico"
    assert [t["rotulo"] for t in G.trechos(so, G.emenda(so, TAB["constantes"]))] == ["MERRA-2"]
    plano = _alterado(s, (("valores", "GWETROOT"), [0.4] * 120), (("valores", "GWETPROF"), [0.4] * 120))
    ind = G.emenda(plano, TAB["constantes"])
    assert ind["tipo"] == "indeterminado" and not G.trechos(plano, ind)


def test_concordancia_dentro_de_um_so_trecho():
    r = G.avaliar(_entrada(), TABELAS)
    c = r["concordancia"]
    assert c["raiz"]["calculada"] is True and c["raiz"]["trecho"]["rotulo"] == "MERRA-2"
    _relativo(c["raiz"]["rho"], OR["concordancia"]["raiz"]["rho"], 1e-9, "ρ raízes")
    assert c["raiz"]["n"] == OR["concordancia"]["raiz"]["n"]
    assert c["raiz"]["nota"] == "concordância, não validação" and "p" not in c["raiz"]
    _relativo(c["superficie"]["rho"], OR["concordancia"]["superficie"]["rho"], 1e-9, "ρ superfície")
    assert c["superficie"]["n"] == OR["concordancia"]["superficie"]["n"]
    poucos = G.concordancia([0.1, 0.2, 0.3], [0.3, 0.2, 0.1], [True] * 3,
                            [{"rotulo": "MERRA-2", "inicio": "a", "fim": "b", "i0": 0, "i1": 2}], 10)
    assert poucos["calculada"] is False and "10 pares" in poucos["motivo"]
    for t, o in zip(r["reanalise"]["evland"], OR["evland"]):
        assert (t["inicio"], t["dias"], t["comparacao"]["dias"]) == (o["inicio"], o["dias"], o["comparacao"]["dias"])
        _relativo(t["total"], o["total"], 1e-12)
        _relativo(t["comparacao"]["evland"], o["comparacao"]["evland"], 1e-12)
        for q in (0, 1):
            _perto(t["comparacao"]["eta_seq"][q], o["comparacao"]["eta_seq"][q], 0.05)
    s = G.ler_power_diario(DIARIO_RESP)
    gw = r["reanalise"]["gwet"]["GWETROOT"]
    assert gw["ultimo"] == s["valores"]["GWETROOT"][119]
    _perto(gw["media7"], sum(s["valores"]["GWETROOT"][113:]) / 7, 1e-12)


# ----------------------------------------------- Parte C: plano, clima e sal --
def test_plano_mensal_com_a_chuva_de_ano_seco():
    _perto(G.percentil_seco([10, 1, 2, 3, 4, 5, 6, 7, 8, 9] + list(range(11, 26)), 0.2), 5.2, 1e-12)
    assert G.percentil_seco([3, 1, 2], 0.2) == 1
    p = G.avaliar(_entrada(), TABELAS)["plano"]
    o = OR["plano"]
    assert (p["mes_critico"], p["meses_lixiviacao"]) == (o["mes_critico"], o["meses_lixiviacao"])
    _relativo(p["total_liquido"], o["total_liquido"], 1e-12)
    for m, om in zip(p["meses"], o["meses"]):
        for k in ("kc", "u2", "rhmin", "et0_mm", "etc_mm", "chuva_normal", "p80", "necessidade"):
            _relativo(m[k], om[k], 1e-12, f"{k} mês {m['mes']}")
        if om["lamina"] is None:
            assert m["lamina"] is None and m["intervalo"] is None
        else:
            _relativo(m["lamina"], om["lamina"], 1e-12)
            _relativo(m["intervalo"], om["intervalo"], 1e-12)
        assert m["lixiviacao_natural"] == om["lixiviacao_natural"]
    gotas = next(b for b in p["brutos"] if b["id"] == "gotejamento")
    _relativo(gotas["total_bruto"], o["total_liquido"] / 0.95, 1e-12)
    _relativo(gotas["m3_ha"], o["total_liquido"] / 0.95 * 10, 1e-12)
    assert len(p["brutos"]) == 12


def test_contexto_climatico_semiarido_oficial_e_indicadores():
    n = G.ler_normais(MENSAL_RESP)
    com = G.contexto_clima(n, CRATEUS, BASES_AGRO, TAB, AJUSTE)
    assert com["oficial"]["semiarido"] is OR["semiarido_crateus"] and com["oficial"]["fontes"]
    _relativo(com["chuva_anual"], OR["plano"]["chuva_anual"], 1e-12)
    _relativo(com["et0_anual"], OR["plano"]["et0_anual"], 1e-12)
    _relativo(com["razao"], OR["plano"]["chuva_anual"] / OR["plano"]["et0_anual"], 1e-12)
    _relativo(com["et0_nasa_anual"], OR["plano"]["et0_nasa_anual"], 1e-12)
    assert com["meses"] == A.et0_mensal(n, AJUSTE)["meses"], "a mesma conta da aba Crédito rural"
    assert com["rotulo_razao"] == "Penman-Monteith; não é o índice de Thornthwaite"
    assert com["indicador_800"] is (OR["plano"]["chuva_anual"] <= 800) and com["hipotese_fao29"] is True
    sem = G.contexto_clima(n, None, BASES_AGRO, TAB)
    assert sem["oficial"] is None and sem["hipotese_fao29"] == sem["indicador_800"]
    umido = G.contexto_clima(n, SAO_PAULO, BASES_AGRO, TAB)
    assert (umido["oficial"]["semiarido"], umido["hipotese_fao29"]) == (False, False)
    assert umido["nota"] == TAB["textos"]["salinidade"]["clima_umido"]


def test_classes_da_agua_pela_fao29_nas_fronteiras():
    def sal(ecw):
        return G.classes_agua({"ecw": ecw, "ras": None}, TAB)["salinidade"]

    def inf(ras, ecw):
        return G.classes_agua({"ecw": ecw, "ras": ras}, TAB)["infiltracao"]

    def na(ras):
        return G.classes_agua({"ecw": None, "ras": ras}, TAB)["sodio_raizes"]
    assert [sal(0.69), sal(0.7), sal(3.0), sal(3.01)] == ["nenhuma", "leve a moderada", "leve a moderada", "severa"]
    assert [inf(2.99, 0.71), inf(2.99, 0.7), inf(2.99, 0.19)] == ["nenhuma", "leve a moderada", "severa"]
    assert inf(3, 0.71) == "leve a moderada", "RAS 3 já é da linha de 3 a 6"
    assert [inf(6, 1.2), inf(11.99, 2.0), inf(12, 2.0), inf(20, 2.9)] == [
        "leve a moderada", "nenhuma", "leve a moderada", "leve a moderada"]
    assert [inf(40, 5.1), inf(40, 2.8), inf(40.01, 6), inf(10, None)] == ["nenhuma", "severa", "fora da tabela", None]
    assert [na(2.99), na(3), na(9), na(9.01)] == ["nenhuma", "leve a moderada", "leve a moderada", "severa"]
    with pytest.raises(ValueError, match="CE da água"):
        G.classes_agua({"ecw": -1, "ras": None}, TAB)
    with pytest.raises(ValueError, match="CE da água"):
        G.classes_agua({"ecw": True, "ras": None}, TAB)


def test_lixiviacao_do_milho_e_caracteres_do_sibcs():
    def sal(ecw=None, ras=None, cees=None, pst=None, cultura="Milho", sistema=None, rhmin=None):
        return G.salinidade({"ecw": ecw, "ras": ras, "cees": cees, "pst": pst}, TAB["culturas"][cultura], sistema,
                            TAB, rhmin)
    s = sal(1.2)
    o = OR["salinidade_milho"]
    _perto(s["lixiviacao"]["alvo"], o["alvo"], 1e-12)
    _perto(s["lixiviacao"]["lr"], o["lr"], 1e-12)
    _perto(800 / (1 - s["lixiviacao"]["lr"]), o["aw_800"], 1e-9)
    assert s["lixiviacao"]["viavel"] is True and s["ece"]["origem"] == "esperada"
    _perto(s["ece"]["esperada"], 1.8, 1e-12)
    _perto(s["rendimento"], 100 - 12 * (1.8 - 1.7), 1e-12)
    assert sal(2)["lixiviacao"]["alvo"] == 1.7, "com ECw acima de 1,5 a ECe alvo é a do limiar"
    inv = sal(6, cultura="Feijão")
    assert (inv["lixiviacao"]["viavel"], inv["lixiviacao"]["texto"], inv["rendimento"]) == (
        False, TAB["textos"]["salinidade"]["inviavel"], 0)
    assert [sal(cees=x)["solo"]["salinidade"] for x in (3.99, 4, 6.99, 7)] == ["não salino", "salino", "salino",
                                                                               "sálico"]
    assert [sal(pst=x)["solo"]["sodicidade"] for x in (5.99, 6, 14.99, 15)] == ["não sódico", "solódico", "solódico",
                                                                                "sódico"]
    medida = sal(1.2, cees=3)
    assert (medida["ece"]["usada"], medida["ece"]["origem"]) == (3, "medida")
    vazio = sal()
    assert vazio["medir"] == ["CE da água a 25 °C (dS/m)", "RAS da água", "CE do extrato de saturação do solo (dS/m)",
                              "PST do solo (%)"]
    assert vazio["lixiviacao"] is None
    sem = sal(1.2, cultura="Banana")
    assert (sem["rendimento"], sem["lixiviacao"], sem["nota_tolerancia"]) == (
        None, None, TAB["textos"]["salinidade"]["sem_tolerancia"])
    txt = TAB["textos"]["salinidade"]
    assert sal(1.2, 4, sistema="pivo_central", rhmin=25)["agua"]["folhas"] == txt["folhas_ur_baixa"]
    assert sal(1.2, 4, sistema="pivo_central", rhmin=45)["agua"]["folhas"] == txt["folhas"]
    got = sal(1.2, 4, sistema="gotejamento", rhmin=25)
    assert (got["agua"]["folhas"], got["localizada"], got["agua"]["sodio_raizes"]) == (
        None, txt["localizada"], "leve a moderada")
    with pytest.raises(ValueError, match="PST"):
        sal(pst=101)


def test_alertas_de_cruzamento_com_o_solo_o_bioma_e_o_relevo():
    def temas(classes, **extra):
        e = {"cultura": "Milho", "bioma": "Cerrado", "classes": classes, "relevo": None, **extra}
        return [a["tema"] for a in G.cruzamentos(e, TABELAS)]
    um = {k: temas([{"codigo": k, "fonte": "imagem"}]) for k in ("LA", "RL", "GX", "VX", "SX", "RQ", "O")}
    assert um == {"LA": ["horizontes_coesos"], "RL": ["pedregosidade", "raso"], "GX": ["encharcamento", "drenagem"],
                  "VX": ["argila_expansiva", "drenagem"], "SX": ["encharcamento", "sodicidade", "drenagem"],
                  "RQ": ["lixiviacao"], "O": ["encharcamento", "subsidencia", "drenagem"]}
    pv = [{"codigo": "PV", "fonte": "imagem"}]
    assert temas(pv, relevo="forte ondulado") == ["relevo"] and temas(pv, relevo="suave ondulado") == []
    assert temas(pv, cultura="Trigo", bioma="Caatinga") == ["bioma"]
    a = G.cruzamentos({"cultura": "Café", "bioma": "Caatinga", "classes": [{"codigo": "LA", "fonte": "mapa do IBGE"}],
                       "relevo": None}, TABELAS)
    assert (a[0]["tema"], a[0]["texto"]) == ("bioma", TAB["textos"]["alertas"]["bioma_B"])
    assert a[1]["fonte"] == "classe LA (mapa do IBGE)"
    assert temas([{"codigo": "LA", "fonte": "imagem"}, {"codigo": "PA", "fonte": "mapa do IBGE"}]) == \
        ["horizontes_coesos"], "o mesmo alerta não se repete"


def test_culturas_sem_parametro_arroz_e_limitacoes():
    euc = G.avaliar(_entrada(cultura="Eucalipto"), TABELAS)
    assert (euc["situacao"], euc["motivo"]) == ("sem_parametro", TAB["textos"]["alertas"]["sem_parametro"])
    assert all(euc[k] is None for k in ("kc", "zr", "sequeiro", "irrigacao_zona", "manejo", "plano", "referencia"))
    assert euc["et0"]["com_et0"] > 0 and euc["evaporacao"]["total"][1] > 0 and len(euc["reanalise"]["evland"]) == 2
    arroz = G.avaliar(_entrada(cultura="Arroz irrigado"), TABELAS)
    assert arroz["situacao"] == "ok" and arroz["sequeiro"] is None and arroz["manejo"] is None
    assert arroz["kc"]["kc"] > 1 and arroz["etc"]["total"] > 0
    assert any(x["texto"] == TAB["textos"]["alertas"]["arroz"] for x in arroz["alertas"])
    seq = G.avaliar(_entrada(cultura="Arroz de sequeiro"), TABELAS)["irrigacao_zona"]
    assert seq["p_tab"] is None
    _perto(seq["p_fixo"], 0.1 * 0.25 / 0.13, 1e-12)
    with pytest.raises(ValueError, match="cultura sem tabela da água no solo: Uva"):
        G.avaliar(_entrada(cultura="Uva"), TABELAS)
    for r in (euc, arroz, G.avaliar(_entrada(produto=None), TABELAS), G.avaliar(_entrada(), TABELAS)):
        assert r["limitacoes"] == TAB["textos"]["limitacoes"], r["situacao"]
    assert len(TAB["textos"]["limitacoes"]) == 12


def test_avaliar_de_ponta_a_ponta_na_fixture():
    r = G.avaliar(_entrada(municipio_ibge=CRATEUS, agua={"ecw": 1.2, "ras": 4}, sistema="gotejamento"), TABELAS)
    assert (r["situacao"], r["motivo"], r["textura"]["sbcs"], r["ad"]["ad"]) == ("ok", None, "Franca", OR["caso"]["ad"])
    assert (r["zr"]["zr_irrigacao"], r["zr"]["zr_sequeiro"]) == (0.6, 0.6)
    _relativo(r["kc"]["kc"], OR["kc"], 1e-12)
    _relativo(r["irrigacao_zona"]["taw"], OR["caso"]["taw_irr"], 1e-12)
    _relativo(r["sequeiro"]["taw"], OR["caso"]["taw_seq"], 1e-12)
    dec = r["irrigacao_zona"]["decisao"]
    assert (dec["acao"], dec["texto"]) == (OR["decisao"]["acao"], TAB["textos"]["decisao"]["irrigar"])
    _relativo(dec["raw_ref"], OR["decisao"]["raw_ref"], 1e-12)
    assert len(r["irrigacao_zona"]["dias"]) == 120 and r["manejo"]["n"] == OR["manejo"]["n"]
    lr = r["salinidade"]["lixiviacao"]["lr"]
    _relativo(r["manejo"]["total_lr"], OR["manejo"]["total_liquido"] / (1 - lr), 1e-12)
    assert [s["id"] for s in r["manejo"]["sistemas"]] == ["gotejamento"], "com o sistema escolhido, só ele"
    _relativo(r["manejo"]["sistemas"][0]["total_bruto"], OR["manejo"]["total_liquido"] / (1 - lr) / 0.95, 1e-12)
    assert (r["reanalise"]["emenda"]["data"], r["clima"]["oficial"]["semiarido"]) == ("2026-12-01", True)
    assert r["salinidade"]["agua"]["salinidade"] == "leve a moderada"
    assert all(x["resultado"] != "bloqueio" for x in r["auditoria"]) and r["entrada"]["cultura"] == "Milho"
    todos = G.avaliar(_entrada(), TABELAS)
    assert len(todos["manejo"]["sistemas"]) == 12 and "lixiviação ficou em zero" in todos["manejo"]["nota_lr"]
    b = G.avaliar(_entrada(produto=_alterado(_produto(), (("diario", "unidades", "PRECTOTCORR"), "mm/hour"))),
                  TABELAS)
    assert b["situacao"] == "bloqueado" and "mm/hour" in b["motivo"]
    errada = {"areia": 400, "silte": 400, "argila": 100}
    inval = G.avaliar(_entrada(granulometria=errada), TABELAS)
    assert inval["situacao"] == "entrada_invalida" and "1000 g/kg" in inval["motivo"]
    assert G.conferir_entrada(_entrada(produto=None, granulometria=errada), TABELAS) == inval["motivo"]
    assert G.conferir_entrada(_entrada(produto=None), TABELAS) is None
    est = G.avaliar(_entrada(granulometria=None, composicao=COMPOSICAO), TABELAS)
    assert est["ad"]["origem"] == "estimativa" and est["sequeiro"]["taw_faixa"][0] < est["sequeiro"]["taw_faixa"][1]


# ------------------------------------------------------------------ paridade --
def _casos_consultas():
    instantes = [T, "2026-12-17T01:00:00Z", "2026-12-16T10:00:00-03:00", "2026-12-16T13:00Z", "2026-12-16T13:00:00.5Z",
                 "2026-12-16T13:00:00.123+05:30", "2024-03-01T02:00:00Z", "2026-01-01T00:00:00Z",
                 "2026-12-31T23:59:59-12:00", "2000-02-29T12:00:00+14:00", "1900-01-01T00:00:00Z",
                 "2999-12-31T23:59:59Z", "16/12/2026", "2026-12-16", "2026-12-16T13:00:00", "2026-02-30T00:00:00Z",
                 "2026-12-16T24:00:00Z", "2026-12-16T13:60:00Z", "2026-12-16T13:00:60Z", "2026-12-16T13:00:00+24:00",
                 "2026-12-16T13:00:00+03:60", "2026-12-16T13:00:00.1234Z", "2026-12-16T13:00:00Z ",
                 "٢٠٢٦-12-16T13:00:00Z", "1899-12-31T23:00:00Z", "3000-01-01T00:00:00Z", None, 20261216, ""]
    lons = [LON, 0, 150, -180, 180, 179.99, -0.0001, 181, -180.01, None, "40", True]
    j = G.janela_diaria(T, LON)
    pontos = [(LAT, LON), (0, 0), (-90, -180), (90, 180), (-5.17805, -40.67805), (1.00005, -1.00005),
              (-0.00004, 0.00004), (12.3456789, -45.000049999), (91, LON), (LAT, -181), (None, LON), ("1", LON)]
    janelas = [None, [], "2026", {"inicio": "2026-12-16", "fim": "2026-12-15"}, {"inicio": "2026-08-18"},
               {"inicio": "2026-02-30", "fim": "2026-03-01"}, {"inicio": "2026-12-15", "fim": "2026-12-15"}]
    return {
        "janela_diaria": [[t, LON] for t in instantes] + [[T, lon] for lon in lons],
        "anos_normais": [[T, LON], ["2027-01-01T01:00:00Z", LON], ["2027-01-01T12:00:00Z", LON], ["x", LON], [T, 200]],
        "url_power_diario": [[la, lo, j] for la, lo in pontos] + [[LAT, LON, x] for x in janelas],
        "url_normais": [[LAT, LON, T], [0, 0, "2027-01-01T12:00:00Z"], [-5.17805, -40.67805, T], [91, 0, T],
                        [LAT, LON, "x"], [LAT, 181, T]],
    }


def _par(r):
    return r["properties"]["parameter"]


def _casos_leitura():
    d, pp = DIARIO_RESP, ("properties", "parameter")
    datas = sorted(_par(d)["PRECTOTCORR"])
    buraco, invalida, curta, invertida = (copy.deepcopy(d) for _ in range(4))
    for p in G.PARAMETROS:
        del _par(buraco)[p]["20261001"]
        _par(invalida)[p]["20260230"] = 1.0
        _par(curta)[p] = {k: _par(d)[p][k] for k in datas[:2]}
        _par(invertida)[p] = dict(reversed(list(_par(d)[p].items())))
    renomeada = {("20200101" if k == datas[0] else k): v for k, v in _par(d)["T2M_MIN"].items()}
    infinito = json.dumps(_alterado(d, (pp + ("WS2M", datas[7]), "__INF__"))).replace('"__INF__"', "1e999")
    diario = [
        d, json.dumps(d), "{x", "NaN", "null", None, [], {"properties": {"parameter": []}}, {"properties": None},
        _alterado(d, (pp + ("EVLAND",), _APAGAR)), _alterado(d, (pp + ("PRECTOTCORR",), {})), buraco, invalida, curta,
        invertida, infinito, _alterado(d, (pp + ("T2M_MAX", "20270101"), 30.0)),
        _alterado(d, (pp + ("T2M_MIN",), renomeada)), _alterado(d, (pp + ("WS2M", datas[10]), "3.2")),
        _alterado(d, (pp + ("PS", datas[11]), None)), _alterado(d, (pp + ("RH2M", datas[12]), True)),
        _alterado(d, (("header", "fill_value"), -99), (pp + ("WS2M", datas[5]), -99), (pp + ("PS", datas[6]), -999)),
        _alterado(d, (pp + ("PRECTOTCORR", datas[3]), -999)), _alterado(d, (("header",), _APAGAR)),
        _alterado(d, (("header", "sources"), ["MERRA2", 5, None, "POWER"])),
        _alterado(d, (("header", "api", "version"), "")), _alterado(d, (("header", "api"), "v2")),
        _alterado(d, (("header", "fill_value"), "x")), _alterado(d, (("geometry",), _APAGAR)),
        _alterado(d, (("geometry", "coordinates"), [-40.678, "x"])), _alterado(d, (("parameters",), _APAGAR)),
        _alterado(d, (("parameters", "PRECTOTCORR"), {"units": 5}))]
    m, pm = MENSAL_RESP, ("properties", "parameter", "PRECTOTCORR")
    chuva = m["properties"]["parameter"]["PRECTOTCORR"]
    normais = [
        m, json.dumps(m), {}, "{x", None, _alterado(m, (("properties", "parameter", "T2MDEW"), _APAGAR)),
        _alterado(m, (pm, {k: v for k, v in chuva.items() if k.endswith("13")})),
        _alterado(m, (pm + ("200305",), _APAGAR), (pm + ("200406",), -999), (pm + ("200507",), "3"),
                  (pm + ("200100",), 5.0), (pm + ("199912",), 2.0)),
        _alterado(m, (("header", "fill_value"), -1), (pm + ("200808",), -1))]
    return {"ler_power_diario": [[x] for x in diario], "ler_normais": [[x] for x in normais]}


def _casos_auditoria():
    p = _produto()
    datas = p["diario"]["datas"]
    alteracoes = [
        (("diario", "ponto_fonte", "lat"), LAT + 0.02), (("diario", "ponto_fonte", "lat"), LAT + 0.01),
        (("normais", "ponto_fonte", "lon"), LON - 0.0101), (("diario", "ponto_fonte"), None),
        (("diario", "inicio"), "2026-08-17"), (("diario", "fim"), "2026-12-16"), (("diario", "datas"), datas[1:]),
        (("normais", "ano_fim"), 2026), (("normais", "ano_inicio"), 2000), (("normais", "ano_fim"), None),
        (("normais", "chuva_anos", "2026"), [1.0] * 12), (("normais", "chuva_anos", "2003"), [None] * 12),
        (("T",), "2026-12-15T13:00:00Z"), (("T",), "2026-12-16T10:00:00-03:00"), (("T",), None),
        (("modo",), "agora"), (("diario", "unidades", "PRECTOTCORR"), "mm/hour"),
        (("diario", "unidades", "EVLAND"), None), (("diario", "unidades"), None),
        (("normais", "unidades", "T2M_MAX_AVG"), "K"), (("diario", "time_standard"), "UTC"),
        (("diario", "time_standard"), None), (("diario", "valores", "PRECTOTCORR", 4), -0.5),
        (("diario", "valores", "GWETROOT", 9), 1.2), (("diario", "valores", "GWETTOP", 9), -0.01),
        (("diario", "valores", "WS2M", 2), None), (("diario", "valores", "T2M_MAX"), [None] * 120),
        (("diario", "valores", "EVLAND"), [1.0] * 119), (("diario", "valores"), None),
        (("diario", "fontes_dados"), ["MERRA2", "POWER"]), (("diario", "fontes_dados"), []), (("diario", "url"), ""),
        (("diario", "url"), "http://power.larc.nasa.gov/x"), (("normais", "url"), None),
        (("diario", "versao_api"), None), (("normais", "fontes_dados"), "MERRA2"), (("normais", "situacao"), "falha"),
        (("normais", "meses"), []), (("normais", "chuva_anos"), None), (("estado",), "indisponivel"),
        (("estado",), "erro"), (("diario",), None), (("normais",), [])]
    sete = _alterado(p, *((("normais", "chuva_anos", str(a), 3), None) for a in range(2001, 2008)))
    agora = _alterado(p, (("modo",), "agora"), (("T",), "2026-12-16T20:00:00Z"))
    casos = [[p, COLETA], [None, COLETA], [{}, COLETA], [{"estado": "indisponivel", "motivo": "sem internet"}, COLETA],
             [{"estado": "indisponivel"}, COLETA], [{"estado": "indisponivel", "motivo": ""}, COLETA], [p, None],
             [p, {"lat": LAT, "lon": LON}], [p, {"lat": "x", "lon": LON, "data_hora_utc": T}],
             [p, {"lat": LAT + 0.005, "lon": LON, "data_hora_utc": T}], [sete, COLETA], [agora, COLETA], [agora, None]]
    return {"conferir_produto": casos + [[_alterado(p, (c, v)), COLETA] for c, v in alteracoes]}


def _casos_solo():
    grade = [[100 - c - s, s, c] for c in range(101) for s in range(101 - c)]
    e = 1e-6
    textura = grade + [
        [45 + e, 15 - e, 40], [45 - e, 15 + e, 40], [20 + e, 53 - e, 27], [20 - e, 53 + e, 27], [52 + e, 28 - e, 20],
        [52 - e, 28, 20 + e], [53, 27 - e, 20 + e], [85 - e, 15 + e, 0], [70 - e, 30, e], [20, 80 - e, e],
        [10.5, 79.5, 10], [33.3, 33.3, 33.4], [40, 40, 20 + 1e-10], [40, 40, 20.000000002], [33.3, 33.3, 33.3],
        [40, 40, 21], [-1, 81, 20], [101, 0, -1], [None, 50, 50], ["40", 40, 20], [40, 40, True]]
    rasa = {"argila": {"min": 50, "max": 70, "est": 60}, "silte": {"min": 30, "max": 45, "est": 35},
            "areia": {"min": 0, "max": 20, "est": 5}}
    lab = {"areia": 400, "silte": 400, "argila": 200}
    agua = [
        [lab, None], [{**lab, "argila": 199}, None], [{**lab, "argila": 200.0000000001}, None],
        [{"areia": 0, "silte": 0, "argila": 1000}, None], [{"areia": 1000, "silte": 0, "argila": 0}, None],
        [{"areia": 333.3, "silte": 333.3, "argila": 333.4}, None], [{**lab, "areia": -1, "silte": 801}, None],
        [{**lab, "areia": "400"}, None], [{**lab, "argila": None}, COMPOSICAO], [{**lab, "argila": None}, None],
        [None, None], [{}, None], [[], COMPOSICAO], [None, COMPOSICAO], [None, rasa], [{**lab, "extra": 1}, None],
        [None, _alterado(COMPOSICAO, (("argila", "est"), 10))], [None, _alterado(COMPOSICAO, (("argila", "est"), 101))],
        [None, _alterado(COMPOSICAO, (("silte", "max"), _APAGAR))], [None, {**COMPOSICAO, "areia": None}],
        [{"areia": None, "silte": None, "argila": None}, COMPOSICAO]]
    pontas = {"argila": {"min": 0, "max": 100, "est": 100}, "silte": {"min": 0, "max": 100, "est": 0},
              "areia": {"min": 0, "max": 100, "est": 0}}
    agua += [[{"argila": c}, comp] for c in (0, 1, 123.4, 250, 600, 999.9, 1000, 1000.1, -1, "200", True)
             for comp in (COMPOSICAO, rasa, pontas)]
    agua += [[{"areia": a, "silte": s, "argila": c}, COMPOSICAO] for a, s, c in (
        (400, None, None), (None, 400, None), (400, None, 200), (None, 400, 200), (1200, None, 200), (None, -1, None))]
    agua += [[{"argila": 200}, None], [{"argila": 1200}, None]]
    um = [[{"codigo": k, "fonte": "imagem"}] for k in CLASSES]
    rl = [{"codigo": "RL", "fonte": "imagem"}]
    prof = [[param, [{"codigo": "PV", "fonte": "imagem"}], None] for param in TAB["culturas"].values()]
    prof += [[MILHO, x, None] for x in um + [
        [], None, "PV", [None, "PV", {"codigo": 5}, {"codigo": "XX"}, {"fonte": "imagem"}, {"codigo": "constructor"}],
        [{"codigo": "PV"}, {"codigo": "LA", "fonte": "mapa do IBGE"}, {"codigo": "RL", "fonte": None}],
        [{"codigo": "GX", "fonte": "a"}, {"codigo": "GX", "fonte": "b"}]]]
    prof += [[MILHO, rl, z] for z in (0.8, 0.1, 3.0, 0.09, 3.01, "1", True, 0, -1)]
    prof += [[param, [{"codigo": k, "fonte": "imagem"}], z, campo] for param in (MILHO, TAB["culturas"]["Feijão"])
             for k in ("LV", "RL", "GX", "PA") for z in (None, 0.8) for campo in _RESPOSTAS]
    return {"classe_textural": textura, "agua_disponivel": agua, "profundidade_raizes": prof,
            "fracao_p": [[p, f, c] for p in (0.1, 0.3, 0.55, 0.65, 0.8) for f in (0.95, 1, 1.05)
                         for c in (0, 1, 5, 8, 10, 15)]}


def _casos_clima():
    milho = {"kc": {"ini": 0.3, "mid": 1.2, "end": [0.35, 0.6]}, "h": 2}
    climas = [(None, None), (4.6, 44), (1.3, 75), (10, 5), (0.2, 95), (2, 45), (3.97, 27.4), (4.6, None)]
    kc = [[param, fase, u2, rh] for param in TAB["culturas"].values() for fase in G.FASES for u2, rh in climas]
    kc += [[{"kc": {"ini": 0.4, "mid": 0.9, "end": 0.8}, "h": 0.1}, "intermediaria", 5, 20],
           [{"kc": {"ini": 0.4, "mid": 1.15, "end": 0.35}, "h": 0.4}, "final", 4.6, 44],
           [milho, "colheita", 2, 45], [milho, None, 2, 45], [milho, "Intermediaria", 2, 45]]
    s = G.ler_power_diario(DIARIO_RESP)
    v = s["valores"]
    et0 = [s, _alterado(s, (("ponto_fonte", "alt"), None)),
           _alterado(s, (("valores", "T2M_MIN", 3), v["T2M_MAX"][3] + 1)),
           _alterado(s, (("valores", "T2M_MAX"), [None] * 120)), _alterado(s, (("ponto_fonte",), None)),
           _alterado(s, (("valores", "PRECTOTCORR"), [None] * 120)), _alterado(s, (("valores", "WS2M", 6), -1)),
           _alterado(s, (("valores", "T2MDEW", 5), v["T2M_MAX"][5] + 3))]
    parcial = {**AJUSTE, "meses": [None if m["mes"] in (9, 11) else m for m in AJUSTE["meses"]]}
    return {"kc_fase": kc, "et0_diaria": [[x, aj] for x in et0 for aj in (None, AJUSTE, parcial)] + [[s]],
            "ur_minima": [[30, 15], [20, 22], [35.5, 10.2], [0, -5], [-10, -20], [45, 30]]}


def _casos_balanco():
    _, ds = _serie_fixture()
    taws = (OR["caso"]["taw_funda"], OR["caso"]["taw_irr"])
    chuvoso = _dias(15, lambda i: [0, 12, None, 0, 50][i % 5], lambda i: None if i % 4 == 3 else 4 + i % 3)
    intervalo = [
        [_dias(10, 0, 6), {"taw": 160, "kc": 1, "p_fixo": 0.4, "dr0": [55, 55]}],
        [_dias(3, lambda i: None if i == 1 else 0, 5), {"taw": 100, "kc": 1, "p_fixo": 0.5, "dr0": [40, 60]}],
        [chuvoso, {"taw": 80, "kc": 1.1, "p_tab": 0.5, "fator": 0.95, "et0_max": 9}],
        [chuvoso, {"taw": 80, "kc": 1.1, "p_tab": 0.5, "fator": 0.95, "convergencia": 0.2}],
        [_dias(12, 0, 5), {"taw": 10, "kc": 0, "p_fixo": 0.8}], [_dias(12, 50, 5), {"taw": 60, "kc": 1, "p_fixo": 0.5}],
        [_dias(4, 0, None), {"taw": 50, "kc": 1, "p_fixo": 0.5}],
        [_dias(4, 0, None), {"taw": 50, "kc": 1, "p_fixo": 0.5, "et0_max": 7}],
        [[], {"taw": 50, "kc": 1, "p_fixo": 0.5}],
        [[], {"taw": 50, "kc": 1, "p_fixo": 0.5, "et0_max": 7}], [_dias(3, 0, 5), {"taw": 0, "kc": 1, "p_fixo": 0.5}],
        [_dias(3, 0, 5), {"taw": -1, "kc": 1, "p_fixo": 0.5}], [_dias(3, 0, 5), {"taw": None, "kc": 1, "p_fixo": 0.5}],
        [_dias(3, 0, 5), {"taw": "100", "kc": 1, "p_fixo": 0.5}]]
    intervalo += [[ds, {"taw": taw, **OP_MILHO}] for taw in taws]
    base = _dias(10, 0, 5)
    op = {"taw": 100, "kc": 1, "p_tab": 0.5, "fator": 1, "dias_referencia": 7}

    def bal(lo, hi, ds_=None):
        return {"dias": [{**d, "lo": lo, "hi": hi} for d in (ds_ or base)], "final": {"lo": lo, "hi": hi}}
    lac = [{**d, "et0": None if i >= 3 else 5} for i, d in enumerate(base)]
    decisao = [[bal(lo, hi), op] for lo, hi in ((60, 70), (20, 30), (40, 60), (50, 55), (0, 0), (100, 100))]
    decisao += [[bal(60, 70, lac), op], [bal(60, 70, lac), {**op, "dias_referencia": 8}],
                [bal(20, 30), {**op, "kc": 0}], [bal(20, 30), {**op, "dias_referencia": None}],
                [bal(20, 30), {**op, "dias_referencia": 3}], [bal(20, 30), {**op, "dias_referencia": 20}],
                [bal(20, 30), {"taw": 100, "kc": 1.2, "p_fixo": 0.3}]]
    op_irr = {"taw": 100, "kc": 1, "p_tab": 0.5, "fator": 1, "trecho_minimo": 7}
    quebrado = _dias(30, lambda i: None if i in (12, 25) else (40 if i == 5 else 0), 6)
    irrigado = [[_dias(20, lambda i: 80 if i == 10 else 0, 6), op_irr], [_dias(20, 0, 6), op_irr],
                [_dias(6, 0, 6), op_irr], [_dias(7, 0, 6), op_irr], [quebrado, op_irr],
                [quebrado, {**op_irr, "trecho_minimo": 13}], [quebrado, {**op_irr, "trecho_minimo": None}],
                [_dias(25, 3, lambda i: 2 + i % 4), {"taw": 70, "kc": 1.1, "p_fixo": 0.45, "trecho_minimo": 7}],
                [ds, {"taw": taws[1], "kc": OR["kc"], "p_tab": 0.5, "fator": 1, "trecho_minimo": 7}]]
    ex35 = {"tew": 20, "rew": 9, "kcb": 0.15, "kc_max": 1.2, "few": 1}
    evaporacao = [[_dias(10, 0, 4.5), {**ex35, "de0": [0, 0]}], [_dias(10, 0, 4.5), ex35],
                  [_dias(10, 0, 4.5), {**ex35, "few": 0.5}], [chuvoso, {**ex35, "et0_max": 8}], [chuvoso, ex35],
                  [_dias(5, 0, 4), {**ex35, "kc_max": 0.15}], [_dias(5, 0, 4), {**ex35, "rew": 20}],
                  [_dias(5, 0, 4), {**ex35, "rew": -1}], [_dias(5, 0, 4), {**ex35, "tew": None}],
                  [_dias(5, 0, 4), {**ex35, "rew": "9"}],
                  [ds, {"tew": OR["caso"]["tew"], "rew": OR["caso"]["rew"], "kcb": 0.15, "kc_max": 1.2, "few": 1,
                        "convergencia": 0.05}]]
    solo = {"kcb": 0.15, "kc_max": 1.2, "few": 1}
    linhas = [{"tew": x["tew"], "rew": x["rew"], **solo} for x in TAB["retencao"].values()]
    areia = linhas[0]
    faixa = [[v, op_] for op_ in linhas for v in (ds, chuvoso, _dias(5, 3, 4))]
    faixa += [[chuvoso, {**areia, "few": 0.5}], [chuvoso, {**areia, "et0_max": 9}], [[], {**areia, "et0_max": 9}],
              [[], areia], [_dias(4, 0, None), areia], [ds, {**areia, "tew": 12}], [ds, {**areia, "rew": None}],
              [ds, {**areia, "tew": [12, 6]}], [ds, {**areia, "rew": [2, 12]}], [ds, {**areia, "rew": [-1, 2]}],
              [ds, {**areia, "tew": [0, 12]}], [ds, {**areia, "tew": ["6", 12]}], [ds, {**areia, "tew": [6]}]]
    return {"balanco_intervalo": intervalo, "decisao": decisao, "balanco_irrigado": irrigado,
            "evaporacao_intervalo": evaporacao, "evaporacao_faixa": faixa}


def _casos_reanalise():
    s = G.ler_power_diario(DIARIO_RESP)
    s = {"datas": s["datas"], "fontes_dados": s["fontes_dados"],
         "valores": {k: s["valores"][k] for k in ("GWETPROF", "GWETROOT", "PRECTOTCORR")}}
    c = {"emenda_delta": 0.03, "emenda_chuva_mm": 1}
    i = OR["emenda"]["indice"]
    series = [s, _alterado(s, (("fontes_dados",), ["MERRA2", "POWER"])), _alterado(s, (("fontes_dados",), ["GEOSIT"])),
              _alterado(s, (("fontes_dados",), [])), _alterado(s, (("fontes_dados",), "MERRA2,GEOSIT")),
              _alterado(s, (("valores", "GWETROOT"), [0.4] * 120), (("valores", "GWETPROF"), [0.4] * 120)),
              _alterado(s, (("valores", "PRECTOTCORR", i), 1.0)), _alterado(s, (("valores", "GWETPROF", i - 1), None)),
              _alterado(s, (("valores", "PRECTOTCORR", i - 1), 0.99))]
    emendas = [G.emenda(x, c) for x in series]
    tr = [{"rotulo": "MERRA-2", "inicio": "a", "fim": "b", "i0": 0, "i1": 5},
          {"rotulo": "GEOS-IT", "inicio": "c", "fim": "d", "i0": 6, "i1": 11}]
    x = [0.1, 0.4, 0.2, 0.2, 0.5, 0.3, 0.9, 0.8, 0.7, None, 0.6, 0.5]
    y = [0.3, 0.1, 0.2, 0.25, 0.6, 0.4, 0.1, 0.2, 0.3, 0.4, 0.5, 0.5]
    ok = [True] * 12
    concordancia = [[x, y, ok, [], 4], [x, y, ok, tr, 10], [x, y, ok, tr, 4], [x, y, ok, tr, 5], [x, y, ok, tr[:1], 4],
                    [[0.2] * 12, y, ok, tr, 4], [x, y, [k % 2 == 0 for k in range(12)], tr, 3],
                    [x, [None] * 6 + y[6:], ok, tr, 4], [[1, 2, 2, 3, 3, 3] * 2, [3, 2, 2, 1, 1, 1] * 2, ok, tr, 4]]
    return {"emenda": [[x, c] for x in series] + [[s, {"emenda_delta": 0.14 + 1e-10, "emenda_chuva_mm": 1}]],
            "trechos": [[x, em] for x, em in zip(series, emendas)], "concordancia": concordancia,
            "percentil_seco": [[list(range(1, 26)), 0.2], [[3, 1, 2], 0.2], [[], 0.2], [[None, None], 0.2], [[5], 0.2],
                               [[1, 2], 0.2], [[4, None, 1, 3, None, 2], 0.2], [[1, 2, 3, 4], 0.2], [[1, 2, 3, 4], 0.8],
                               [list(range(7)), 0.25], [[2.5, 2.5, 1, 7], 0.5], [list(range(25, 0, -1)), 0.5]]}


def _casos_plano():
    n = G.ler_normais(MENSAL_RESP)
    op = {"taw": 133, "p_tab": 0.5, "fator": 1, "lr": OR["salinidade_milho"]["lr"], "nota_lr": None, "sistema": None,
          "percentil": 0.2, "m3_por_mm_ha": 10}
    com_p = {k: v for k, v in TAB["culturas"].items() if v["p"] is not None}
    plano = [[n, param, "intermediaria", {**op, "p_tab": param["p"]}] for param in com_p.values()]
    plano += [[n, MILHO, fase, op] for fase in ("inicial", "final")]
    plano += [[n, MILHO, "intermediaria", {**op, "sistema": "gotejamento", "lr": 0, "m3_por_mm_ha": None,
                                           "nota_lr": "texto"}],
              [n, TAB["culturas"]["Arroz de sequeiro"], "intermediaria", {**op, "p_tab": None, "p_fixo": 0.19}],
              [n, MILHO, "intermediaria", {**op, "percentil": 0.5}],
              [_alterado(n, (("chuva_anos",), {})), MILHO, "intermediaria", op],
              [_alterado(n, (("chuva_anos", "2001"), "x"), (("chuva_anos", "abcd"), [10.0] * 12)), MILHO,
               "intermediaria", op],
              [n, MILHO, "intermediaria", {**op, "sistema": "xyz"}]]
    parcial = {**AJUSTE, "meses": [None if m["mes"] in (2, 9) else m for m in AJUSTE["meses"]]}
    plano += [[n_, param, fase, {**op, "ajuste": aj}] for aj in (AJUSTE, parcial) for n_ in (
        n, _alterado(n, (("meses", 4), None), (("meses", 7, "u2"), None))) for param in (MILHO, TAB["culturas"]["Caju"])
              for fase in G.FASES]
    contexto = [[n, CRATEUS], [n, None], [n, SAO_PAULO], [n, "2304103"], [n, " 2304103 "], [n, 9999999], [n, 123],
                [n, True], [_alterado(n, (("situacao",), "falha")), CRATEUS],
                [_alterado(n, (("meses", 4, "chuva_mm"), None)), None], [n, CRATEUS, AJUSTE], [n, None, parcial]]
    return {"plano_mensal": plano, "contexto_clima": contexto}


def _casos_salinidade():
    ecws = [None, 0, 0.69, 0.7, 0.71, 1.2, 2.9, 3.0, 3.01, 5, 10]
    rass = [None, 0, 2.99, 3, 5.99, 6, 11.99, 12, 19.99, 20, 39.99, 40, 40.01, 50]
    classes = [[{"ecw": ecw, "ras": ras}] for ecw in ecws for ras in rass]
    classes += [[{"ecw": x, "ras": None}] for x in (-1, "1", True, 1e308)]
    classes += [[{"ecw": 1, "ras": x}] for x in (-0.1, False)]
    amostras = [{"ecw": 1.2}, {"ecw": 2}, {"ecw": 6}, {"ecw": 1.5}, {"ecw": 1.5000001}, {"ecw": 0}, {"ecw": 8.5},
                {"ecw": 5}, {}, {"cees": 3.99}, {"cees": 4}, {"cees": 7}, {"pst": 5.99}, {"pst": 15}, {"pst": 100},
                {"pst": 0}, {"ecw": 1.2, "ras": 4}, {"ras": 10}, {"ecw": 2.5, "ras": 15, "cees": 8, "pst": 20},
                {"pst": 101}, {"cees": -1}, {"pst": "x"}, {"ecw": -1}, {"ras": -1}]
    culturas = [MILHO, TAB["culturas"]["Feijão"], TAB["culturas"]["Banana"], TAB["culturas"]["Citros"], None]
    salinidade = [[{"ecw": None, "ras": None, "cees": None, "pst": None, **a}, cult, sis, rh]
                  for a in amostras for cult in culturas for sis in (None, "gotejamento", "pivo_central")
                  for rh in (None, 25)]
    salinidade += [[{"ecw": 1.2, "ras": 4}, MILHO, sis, rh] for sis in ("sulcos_abertos", "gotejamento_subterraneo",
                                                                         "xyz") for rh in (30, 29.999)]
    return {"classes_agua": classes, "salinidade": salinidade}


_RESPOSTAS = [None, {}, "ate_50",
              *({"profundidade": p, "drenagem": d} for p in (None, "ate_50", "50_a_100", "mais_de_100")
                for d in (None, "", "boa", "moderada", "imperfeita", "ma")),
              {"profundidade": "fundo"}, {"drenagem": "ruim"}, {"drenagem": 5}]


def _casos_cruzamentos():
    pv = [{"codigo": "PV", "fonte": "imagem"}]
    biomas = ["Amazônia", "Caatinga", "Cerrado", "Mata Atlântica", "Pampa", "Pantanal", None, "Desconhecido"]
    casos = [{"cultura": c, "bioma": b, "classes": pv, "relevo": None} for c in CULTURAS for b in biomas]
    casos += [{"cultura": "Milho", "bioma": "Cerrado", "classes": [{"codigo": k, "fonte": "imagem"}], "relevo": None}
              for k in CLASSES]
    casos += [{"cultura": "Milho", "bioma": "Cerrado", "classes": cl, "relevo": None} for cl in (
        None, "LA", [None, {"codigo": "XX"}, {"codigo": "LA"}],
        [{"codigo": "LA", "fonte": "imagem"}, {"codigo": "PA", "fonte": "mapa do IBGE"},
         {"codigo": "SX", "fonte": None}])]
    casos += [{"cultura": "Milho", "bioma": "Cerrado", "classes": pv, "relevo": r} for r in (
        "ondulado", "forte ondulado", "montanhoso", "escarpado", "suave ondulado", "plano", 5)]
    casos += [{"cultura": "Uva", "bioma": "Cerrado", "classes": pv, "relevo": None}, {"cultura": None, "classes": pv}]
    casos += [{"cultura": "Milho", "bioma": "Cerrado", "classes": [{"codigo": k, "fonte": "imagem"}], "relevo": None,
               "campo": campo} for k in ("LV", "RL", "GX", "SX") for campo in _RESPOSTAS]
    return {"cruzamentos": [[x] for x in casos]}


def _casos_avaliar():
    p = _produto()
    sem_et0 = _alterado(p, (("diario", "valores", "T2M_MAX"), [None] * 120))
    so_merra = _alterado(p, (("diario", "fontes_dados"), ["MERRA2", "POWER"]))
    plano = _alterado(p, (("diario", "valores", "GWETROOT"), [0.4] * 120), (("diario", "valores", "GWETPROF"),
                                                                             [0.4] * 120))
    agora = _alterado(p, (("modo",), "agora"), (("T",), "2026-12-16T20:00:00Z"))
    agua = {"ecw": 1.2, "ras": 4}
    casos = [_entrada(), _entrada(municipio_ibge=CRATEUS, agua=agua, sistema="gotejamento")]
    casos += [_entrada(municipio_ibge=CRATEUS, agua=agua, sistema=s) for s in (
        "sulcos_abertos", "gotejamento_subterraneo", "pivo_central", "microaspersao")]
    casos += [_entrada(cultura=c) for c in list(TAB["culturas"]) + TAB["sem_parametro"] if c != "Milho"]
    casos += [_entrada(fase=f) for f in ("inicial", "final", None)]
    casos += [_entrada(classes=[{"codigo": k, "fonte": "imagem"}]) for k in ("LA", "RL", "GX", "VX", "SX", "O", "RQ")]
    casos += [_entrada(campo=campo) for campo in ({"profundidade": "ate_50", "drenagem": "ma"},
                                                  {"profundidade": "50_a_100"}, {"drenagem": "ruim"})]
    casos += [
        _entrada(granulometria=None, composicao=COMPOSICAO),
        _entrada(granulometria={"areia": 400, "silte": None, "argila": None}, composicao=COMPOSICAO),
        _entrada(zr_informada=0.8), _entrada(agua={"ecw": 2.5, "ras": 15}, solo_quimica={"cees": 8, "pst": 20}),
        _entrada(municipio_ibge=SAO_PAULO, agua={"ecw": 0.5, "ras": 1}), _entrada(relevo="forte ondulado"),
        _entrada(bioma="Cerrado", cultura="Trigo"), _entrada(bioma=None),
        _entrada(granulometria={"areia": 530, "silte": 270, "argila": 200}),
        _entrada(granulometria={"areia": 150, "silte": 200, "argila": 650}),
        _entrada(granulometria={"areia": 900, "silte": 50, "argila": 50}), _entrada(agua=None, solo_quimica=None),
        _entrada(produto=None), _entrada(produto=None, revisao_aprovada=False),
        _entrada(produto={"estado": "indisponivel", "motivo": "sem internet"}),
        _entrada(produto={"estado": "indisponivel"}), _entrada(produto={"estado": "x"}),
        _entrada(produto=_alterado(p, (("diario", "unidades", "PRECTOTCORR"), "mm/hour"))),
        _entrada(produto=_alterado(p, (("diario", "time_standard"), "UTC"))),
        _entrada(coleta={**COLETA, "data_hora_utc": "2026-12-15T13:00:00Z"}),
        _entrada(produto=_alterado(p, (("diario", "ponto_fonte", "lat"), LAT + 0.05))),
        _entrada(fase="colheita"), _entrada(sistema="xyz"),
        _entrada(granulometria={"areia": 400, "silte": 400, "argila": 100}), _entrada(granulometria=None),
        _entrada(zr_informada=5), _entrada(agua={"ecw": -1, "ras": None}), _entrada(agua={"ecw": 1, "ras": "x"}),
        _entrada(solo_quimica={"cees": None, "pst": 120}), _entrada(solo_quimica={"cees": -2, "pst": None}),
        _entrada(municipio_ibge=123), _entrada(cultura="Uva"), _entrada(cultura=None),
        _entrada(granulometria={"areia": None, "silte": None, "argila": 600}, composicao=COMPOSICAO),
        _entrada(produto=sem_et0), _entrada(produto=so_merra), _entrada(produto=plano), _entrada(produto=agora)]
    return {"avaliar": [[x] for x in casos], "conferir_entrada": [[{**x, "produto": None}] for x in casos]}


def _casos():
    casos = {}
    for parte in (_casos_consultas, _casos_leitura, _casos_auditoria, _casos_solo, _casos_clima, _casos_balanco,
                  _casos_reanalise, _casos_plano, _casos_salinidade, _casos_cruzamentos, _casos_avaliar):
        casos.update(parte())
    return casos


_FUNCOES = {
    "janela_diaria": G.janela_diaria, "anos_normais": G.anos_normais, "url_power_diario": G.url_power_diario,
    "url_normais": G.url_normais, "ler_power_diario": G.ler_power_diario, "ler_normais": G.ler_normais,
    "conferir_produto": G.conferir_produto, "classe_textural": lambda a, s, c: G.classe_textural(a, s, c, TAB),
    "agua_disponivel": G.agua_disponivel,
    "profundidade_raizes": lambda param, classes, zr, campo=None: G.profundidade_raizes(
        param, classes, CLASSES, zr, TAB, campo),
    "fracao_p": G.fracao_p, "ur_minima": G.ur_minima, "kc_fase": G.kc_fase, "et0_diaria": G.et0_diaria,
    "balanco_intervalo": G.balanco_intervalo, "decisao": G.decisao, "balanco_irrigado": G.balanco_irrigado,
    "evaporacao_intervalo": G.evaporacao_intervalo, "evaporacao_faixa": G.evaporacao_faixa, "emenda": G.emenda,
    "trechos": G.trechos,
    "concordancia": G.concordancia, "percentil_seco": G.percentil_seco,
    "plano_mensal": lambda normais, param, fase, op: G.plano_mensal(normais, param, fase, {**op, "TAB": TAB}),
    "contexto_clima": lambda normais, cod, ajuste=None: G.contexto_clima(normais, cod, BASES_AGRO, TAB, ajuste),
    "classes_agua": lambda a: G.classes_agua(a, TAB),
    "salinidade": lambda e, cult, sistema, rhmin: G.salinidade(e, cult, sistema, TAB, rhmin),
    "cruzamentos": lambda e: G.cruzamentos(e, TABELAS), "conferir_entrada": lambda e: G.conferir_entrada(e, TABELAS),
    "avaliar": lambda e: G.avaliar(e, TABELAS)}


def _python(entrada):
    def rodar(f, args):
        try:
            return {"ok": f(*args)}
        except ValueError as e:
            return {"erro": str(e)}
    return {k: [rodar(_FUNCOES[k], args) for args in casos] for k, casos in entrada.items()}


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    js, _ = _comparar_com_js(tmp_path, "agua_paridade.js", _casos(), _python)
    assert set(js) == set(_FUNCOES), "todas as funções públicas entram na paridade"
    for k, lista in js.items():
        assert any("ok" in c for c in lista), f"{k}: nenhum caso válido"
    resultados = [c for k in js for c in js[k]]
    erros, oks = sum("erro" in c for c in resultados), sum("ok" in c for c in resultados)
    assert erros >= 150 and oks >= 6500, (erros, oks)      # os dois caminhos foram exercitados
    situacoes = {c["ok"]["situacao"] for c in js["avaliar"] if "ok" in c}
    assert situacoes == {"ok", "sem_parametro", "sem_produto", "indisponivel", "bloqueado", "entrada_invalida"}
