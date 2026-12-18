"""Bases oficiais e cálculos do dossiê (seções 4.13 a 4.16 e 5.1 de docs/AGROTERRITORIAL_ESPEC.md).

Módulo fiscal e classe do imóvel, contexto do município, ET0 FAO-56 (exemplos do boletim conferidos em fao.org em
18/12/2026), janela do ZARC na tábua de risco do Ceará e conferência das bases geradas a partir dos arquivos oficiais
(SOIL/ferramentas/gerar_bases_agro.py). A paridade com web/agro.js roda os mesmos casos, inclusive os inválidos, nos
dois lados (tests/agro_bases_paridade.js).

    cd SOIL && python -m pytest -q tests/test_agro_bases.py
"""
import json
import pathlib
import shutil
import subprocess

import pytest

from geomaker_solo import agro as A
from geomaker_solo.dados import BASES_AGRO, ZARC_CE
from test_agro import _diferencas

SOIL = pathlib.Path(__file__).resolve().parents[1]
NODE = shutil.which("node")
MILHO = "12015080000011"          # Milho 1ª Safra
CAJU = "12011780437041"           # Caju Anão Produção (perene)
ABACAXI = "12010040000041"        # tem ZARC no Ceará, mas não em Crateús


# ------------------------------------------------------------------- 5.1 bases --
def test_bases_oficiais_contagens_e_linhas_conhecidas():
    mf = BASES_AGRO["modulo_fiscal"]
    assert len(mf["municipios"]) == 5570 and mf["campos"] == ["mf_ha", "fmp_ha"]
    assert mf["municipios"]["2304103"] == [80, 4], "Crateús"
    assert mf["municipios"]["4314902"] == [5, 2], "Porto Alegre"
    assert mf["municipios"]["5101837"] == [90, 4], "Boa Esperança do Norte, incluída pela IE INCRA 6/2025"
    assert "2605459" not in mf["municipios"], "Fernando de Noronha não tem módulo fiscal"
    assert all(0 < fmp <= m for m, fmp in mf["municipios"].values())
    semi, sudene = BASES_AGRO["semiarido"]["municipios"], BASES_AGRO["sudene"]["municipios"]
    assert (len(semi), len(sudene)) == (1477, 2074) and set(semi) <= set(sudene)
    assert all(len(c) == 7 and c.isdigit() for c in list(mf["municipios"]) + semi + sudene)
    for chave in ("modulo_fiscal", "semiarido", "sudene"):
        for ident in BASES_AGRO[chave]["fontes"]:
            fonte = BASES_AGRO["fontes"][ident]
            assert fonte["url"].startswith("https://") and fonte["orgao"] and fonte["conferido_em"], ident
    assert BASES_AGRO["fontes"]["incra_indices_2013"]["sha256"] == (
        "27a73b9360db24dc5d6eab40f83faf6d9dbccd1afdfe91776fbf431d828dbb0d")
    assert BASES_AGRO["fontes"]["incra_ie_5_2022"]["sha256"] == (
        "048191e59288640b99131f61c0f7bb5f6e05ff79f90f07b6c848958c26addf5c")


def test_tabua_do_zarc_do_ceara():
    z = ZARC_CE
    assert z["uf"] == "CE" and len(z["municipios"]) == 184 and all(m.startswith("23") for m in z["municipios"])
    assert len(z["combos"]) == len(z["matriz"]) == 447 and all(len(linha) == 184 for linha in z["matriz"])
    assert all(len(r) == 36 and set(r) <= set(".234") for r in z["riscos"])
    assert all(-1 <= x < len(z["riscos"]) for linha in z["matriz"] for x in linha)
    assert len({tuple(c) for c in z["combos"]}) == len(z["combos"])
    safra, perene = z["fontes"]["zarc_safra"], z["fontes"]["zarc_perene"]
    assert safra["sha256"] == "11bf8935fca3b2b14aa68f9c1e5a246a3de0651727fb0ad4389dbf7b47dbd38c"
    assert perene["sha256"] == "620db55bb755994644e9828c447c2340414352fbf867fb4c3b600ab291260ade"
    assert (safra["linhas_uf"], perene["linhas_uf"]) == (23967, 47294) and safra["licenca"] == "CC-BY"
    assert all(n == " ".join(n.split()) for _, n, _ in z["culturas"])


# ----------------------------------------------------- 4.13 módulo fiscal e classe --
def test_modulo_fiscal_do_municipio():
    assert A.modulo_fiscal("2304103", BASES_AGRO) == {"cod_ibge": "2304103", "mf_ha": 80, "fmp_ha": 4}
    assert A.modulo_fiscal(2304103, BASES_AGRO)["mf_ha"] == 80
    assert A.modulo_fiscal(" 2304103\n", BASES_AGRO)["cod_ibge"] == "2304103", "texto aparado como no JS"
    assert A.modulo_fiscal("2605459", BASES_AGRO) is None
    for ruim in ("230410", "23041030", "23O4103", "\uff12\uff13\uff10\uff14\uff11\uff10\uff13", 230410, 2304103.5,
                 True, None, [2304103]):
        with pytest.raises(ValueError, match="código do município"):
            A.modulo_fiscal(ruim, BASES_AGRO)
    with pytest.raises(ValueError, match="bases oficiais"):
        A.modulo_fiscal("2304103", None)


@pytest.mark.parametrize("area, modulos, texto, classe, faixa, alerta", [
    (3, 0.0375, "0,04", "abaixo_fmp", "ate_4", False),
    (320, 4, "4,00", "pequena", "ate_4", False),
    (320.2, 4.0025, "4,00", "media", "4_a_15", True),
    (1200, 15, "15,00", "media", "4_a_15", False),
    (1200.3, 15.00375, "15,00", "acima_15", "acima_15", True),
    (1200.8, 15.01, "15,01", "acima_15", "acima_15", False),
])
def test_classe_do_imovel_em_crateus(area, modulos, texto, classe, faixa, alerta):
    r = A.classe_imovel(area, 80, 4)
    assert r["modulos"] == pytest.approx(modulos) and r["modulos_texto"] == texto
    assert (r["classe"], r["faixa"]) == (classe, faixa)
    assert any("duas casas" in a for a in r["alertas"]) is alerta
    assert "Lei 8.629/1993" in r["base"]


def test_classe_do_imovel_sem_fmp_e_entradas_invalidas():
    r = A.classe_imovel(3, 80, None)
    assert r["classe"] == "pequena" and any("fração mínima" in a for a in r["alertas"])
    for args, msg in [((0, 80, 4), "área do imóvel"), ((10, 0, 4), "módulo fiscal"), ((10, 80, 0), "fração mínima"),
                      ((10, 80, 81), "fração mínima"), ((True, 80, 4), "área do imóvel"), ((10, "80", 4), "módulo")]:
        with pytest.raises(ValueError, match=msg):
            A.classe_imovel(*args)


def test_modulos_calculados_conferem_com_o_car():
    ok = A.conferir_modulos_car(163.8851, 80, 2.0486)       # CAR real do ponto de teste
    assert not ok["divergente"] and ok["calculados"] == pytest.approx(2.04856375) and ok["diferenca_rel"] < 1e-4
    ruim = A.conferir_modulos_car(163.8851, 80, 2.3)
    assert ruim["divergente"] and ruim["diferenca_rel"] == pytest.approx(0.1093201, rel=1e-6)
    assert A.conferir_modulos_car(101, 100, 1)["divergente"] is False, "1% exato não diverge"
    with pytest.raises(ValueError, match="módulos fiscais do CAR"):
        A.conferir_modulos_car(10, 80, 0)


# ----------------------------------------------------------- 4.14 contexto --
def test_contexto_do_municipio():
    c = A.contexto_municipio("2304103", BASES_AGRO)
    assert (c["mf_ha"], c["fmp_ha"], c["semiarido"], c["sudene"]) == (80, 4, True, True)
    assert c["fontes"]["semiarido"] == ["ibge_semiarido_2025"] and c["base_gerada_em"] == "2026-12-18"
    sao_luis = A.contexto_municipio(2111300, BASES_AGRO)
    assert (sao_luis["semiarido"], sao_luis["sudene"]) == (False, True), "São Luís: SUDENE sem Semiárido"
    poa = A.contexto_municipio("4314902", BASES_AGRO)
    assert (poa["mf_ha"], poa["semiarido"], poa["sudene"]) == (5, False, False)
    noronha = A.contexto_municipio("2605459", BASES_AGRO)
    assert noronha["mf_ha"] is None and noronha["fmp_ha"] is None and noronha["sudene"] is True
    with pytest.raises(ValueError, match="código do município"):
        A.contexto_municipio("abc", BASES_AGRO)


# ------------------------------------------------------------ 4.15 ET0 FAO-56 --
def test_radiacao_no_topo_da_atmosfera_exemplos_8_e_10():
    ex8 = A.radiacao_extraterrestre(-20, 246)                 # 3 de setembro, 20°S
    assert ex8["ra"] == pytest.approx(32.2, abs=0.05) and ex8["n_horas"] == pytest.approx(11.7, abs=0.05)
    ex10 = A.radiacao_extraterrestre(-22.9, 135)              # Rio de Janeiro, 15 de maio
    assert ex10["ra"] == pytest.approx(25.1, abs=0.05) and ex10["n_horas"] == pytest.approx(10.9, abs=0.05)
    polar = A.radiacao_extraterrestre(80, 355)                # noite polar: sem NaN
    assert polar["ra"] == 0 and polar["n_horas"] == 0
    for args in ((91, 100), (-20, 0), (-20, 367), (-20, 1.5), (None, 100)):
        with pytest.raises(ValueError):
            A.radiacao_extraterrestre(*args)


def test_fluxo_de_calor_no_solo_exemplo_13_e_dia_15():
    assert A.g_mensal(14.1, 16.1, 18.8) == pytest.approx(0.329)       # Argel, abril (eq. 43)
    assert A.g_mensal(14.1, 16.1, None) == pytest.approx(0.28)        # sem o mês seguinte (eq. 44)
    assert [A.dia_do_mes_15(m) for m in range(1, 13)] == [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349]
    for ruim in (0, 13, 1.5, "1", True, None):
        with pytest.raises(ValueError, match="mês"):
            A.dia_do_mes_15(ruim)


BANGKOK = {"tmax": 34.8, "tmin": 25.6, "ea": 2.85, "u2": 2, "rs": 22.65, "lat": 13.73, "dia_ano": 105,
           "altitude": 2, "g": 0.14}


def test_et0_exemplo_17_bangkok():
    r = A.et0_fao56(BANGKOK)
    esperado = {"ra": (38.06, 0.05), "n_horas": (12.31, 0.02), "rso": (28.54, 0.05), "rns": (17.44, 0.01),
                "rnl": (3.11, 0.02), "rn": (14.33, 0.03), "delta": (0.246, 0.001), "gama": (0.0674, 0.0002),
                "pressao_kpa": (101.3, 0.05), "es": (4.42, 0.01), "ea": (2.85, 1e-12), "et0": (5.72, 0.02)}
    for k, (v, tol) in esperado.items():
        assert r[k] == pytest.approx(v, abs=tol), k
    assert r["origem_ea"] == "informado" and r["g"] == 0.14 and not r["alertas"]
    assert A.g_mensal(29.2, 30.2, None) == pytest.approx(0.14)         # G do exemplo: março 29,2 °C


def test_et0_umidade_pressao_e_alertas():
    orvalho = A.et0_fao56({**BANGKOK, "ea": None, "tdew": 17})
    assert orvalho["origem_ea"] == "orvalho" and orvalho["ea"] == pytest.approx(1.938, abs=0.001)
    ur = A.et0_fao56({**BANGKOK, "tmax": 25, "tmin": 18, "ea": None, "ur_media": 68})
    assert ur["origem_ea"] == "umidade" and ur["ea"] == pytest.approx(1.779, abs=0.001)
    prioridade = A.et0_fao56({**BANGKOK, "tdew": 17, "ur_media": 68})
    assert prioridade["origem_ea"] == "orvalho", "orvalho, depois umidade, depois ea"
    so_pressao = A.et0_fao56({**BANGKOK, "altitude": None, "pressao_kpa": 101.3})
    assert so_pressao["rso"] == pytest.approx(0.75 * so_pressao["ra"]), "z = 0 quando só a pressão vem"
    ambos = A.et0_fao56({**BANGKOK, "altitude": 500, "pressao_kpa": 100})
    assert ambos["pressao_kpa"] == 100 and ambos["rso"] == pytest.approx((0.75 + 2e-5 * 500) * ambos["ra"])
    nublado = A.et0_fao56({**BANGKOK, "rs": 40})
    assert any("céu claro" in a for a in nublado["alertas"])
    frio = A.et0_fao56({"tmax": 1, "tmin": 0, "ur_media": 100, "u2": 0, "rs": 8, "lat": -30, "dia_ano": 172,
                        "altitude": 0, "g": 5})
    assert frio["et0"] < 0 and any("negativa" in a for a in frio["alertas"]), "não corta para zero sem avisar"
    escuro = A.et0_fao56({**BANGKOK, "rs": 6.3})              # 6,3 kWh/m²/dia digitado como MJ
    assert any("abaixo de 0,3" in a for a in escuro["alertas"])


@pytest.mark.parametrize("mudanca, msg", [
    ({"tmin": 35}, "mínima"), ({"u2": -1}, "vento"), ({"rs": -1}, "radiação"), ({"lat": 91}, "latitude"),
    ({"dia_ano": 0}, "dia do ano"), ({"dia_ano": 366.5}, "dia do ano"), ({"ea": None}, "ponto de orvalho"),
    ({"ea": None, "ur_media": 101}, "umidade"), ({"altitude": None}, "altitude ou a pressão"),
    ({"altitude": None, "pressao_kpa": 0}, "pressão"), ({"altitude": 9001}, "altitude"), ({"g": "0"}, "calor"),
    ({"tmax": None}, "máxima"), ({"ea": -0.1}, "vapor"),
])
def test_et0_entradas_invalidas(mudanca, msg):
    with pytest.raises(ValueError, match=msg):
        A.et0_fao56({**BANGKOK, **mudanca})


# ------------------------------------------------------------ 4.16 janela do ZARC --
def test_janela_do_milho_em_crateus():
    r = A.zarc_janela(ZARC_CE, {"geocodigo": "2304103", "cultura": MILHO, "solo": "AD5", "ciclo": 20, "manejo": 1})
    assert r["situacao"] == "INDICADO" and r["solo_da_cultura"] == "ad" and r["fonte"] == "zarc_safra"
    assert r["cultura"] == {"codigo": MILHO, "nome": "Milho 1ª Safra", "safra": "2026/2027"}
    assert len(r["linhas"]) == 1
    linha = r["linhas"][0]
    assert linha["portaria"] == "Port.218_de_10-07-2026"
    assert (linha["ciclo"], linha["solo"], linha["manejo"]) == (
        {"codigo": "20", "nome": "Grupo I"}, {"codigo": "15", "nome": "AD5"}, {"codigo": "1", "nome": "Sequeiro"})
    assert linha["decendios"][:8] == [None, None, 40, 30, 20, 30, 40, None] and linha["decendios"][8:] == [None] * 28
    assert linha["janelas"] == [
        {"risco": 40, "de": 3, "ate": 3, "texto": "21/01 a 31/01"},
        {"risco": 30, "de": 4, "ate": 4, "texto": "01/02 a 10/02"},
        {"risco": 20, "de": 5, "ate": 5, "texto": "11/02 a 20/02"},
        {"risco": 30, "de": 6, "ate": 6, "texto": "21/02 a 28/02"},
        {"risco": 40, "de": 7, "ate": 7, "texto": "01/03 a 10/03"},
    ]
    assert "portaria vigente" in r["nota"] and "cultivares" in r["nota"]


def test_janela_situacoes_e_filtros():
    base = {"geocodigo": 2304103, "cultura": MILHO, "solo": " ad5 "}
    todos = A.zarc_janela(ZARC_CE, base)
    assert [l["ciclo"]["codigo"] for l in todos["linhas"]] == ["20", "21", "22"], "sem ciclo: todos, em ordem"
    assert A.zarc_janela(ZARC_CE, {**base, "solo": "AD1"})["situacao"] == "SEM_INDICACAO"
    tipo = A.zarc_janela(ZARC_CE, {**base, "solo": 2})
    assert tipo["situacao"] == "SEM_INDICACAO" and "classe de AD" in tipo["nota"]
    assert A.zarc_janela(ZARC_CE, {**base, "manejo": 2})["situacao"] == "SEM_INDICACAO"
    abacaxi = A.zarc_janela(ZARC_CE, {**base, "cultura": ABACAXI, "solo": 2})
    assert abacaxi["situacao"] == "SEM_ZARC_NO_MUNICIPIO" and abacaxi["fonte"] == "zarc_perene"
    nenhuma = A.zarc_janela(ZARC_CE, {**base, "cultura": "99999999999999"})
    assert nenhuma["situacao"] == "SEM_ZARC_NA_UF" and nenhuma["cultura"] is None and not nenhuma["linhas"]
    fora = A.zarc_janela(ZARC_CE, {**base, "geocodigo": "4314902"})
    assert fora["situacao"] == "FORA_DO_SNAPSHOT" and "Painel de Indicação de Riscos" in fora["nota"]
    caju = A.zarc_janela(ZARC_CE, {"geocodigo": "2304103", "cultura": CAJU, "solo": 3, "ciclo": "13", "manejo": 1})
    assert caju["solo_da_cultura"] == "tipo"
    assert caju["linhas"][0]["janelas"] == [{"risco": 20, "de": 1, "ate": 36, "texto": "01/01 a 31/12"}]


@pytest.mark.parametrize("mudanca, msg", [
    ({"solo": "AD7"}, "solo"), ({"solo": 4}, "solo"), ({"solo": None}, "solo"), ({"ciclo": 99}, "ciclo"),
    ({"manejo": 3}, "manejo"), ({"geocodigo": "230410"}, "código do município"), ({"cultura": " "}, "cultura"),
    ({"cultura": 12015080000011}, "cultura"),
])
def test_janela_entradas_invalidas(mudanca, msg):
    with pytest.raises(ValueError, match=msg):
        A.zarc_janela(ZARC_CE, {"geocodigo": "2304103", "cultura": MILHO, "solo": "AD5", **mudanca})
    with pytest.raises(ValueError, match="tábua do ZARC"):
        A.zarc_janela(None, {"geocodigo": "2304103", "cultura": MILHO, "solo": "AD5"})


# ------------------------------------------------------------- paridade com o JS --
def _casos():
    codigos = ["2304103", 2304103, " 2304103\n", "2605459", "4314902", "2111300", "5101837", "230410", "23O4103",
               2304103.5, True, None, [1], "9999999"]
    areas = [(3, 80, 4), (320, 80, 4), (320.2, 80, 4), (1200, 80, 4), (1200.3, 80, 4), (1200.8, 80, 4), (3, 80, None),
             (0.5, 5, 2), (1e6, 110, 5), (0, 80, 4), (10, 0, 4), (10, 80, 0), (10, 80, 81), (True, 80, 4),
             (10, "80", 4), (10, 80, "4"), (float("1e-9"), 80, 4)]
    et0 = [BANGKOK, {**BANGKOK, "ea": None, "tdew": 17},
           {**BANGKOK, "tmax": 25, "tmin": 18, "ea": None, "ur_media": 68},
           {**BANGKOK, "altitude": None, "pressao_kpa": 101.3}, {**BANGKOK, "altitude": 500, "pressao_kpa": 100},
           {**BANGKOK, "rs": 40}, {"tmax": 1, "tmin": 0, "ur_media": 100, "u2": 0, "rs": 0, "lat": -30, "dia_ano": 172,
                                   "altitude": 0},
           {"tmax": 1, "tmin": 0, "ur_media": 100, "u2": 0, "rs": 8, "lat": -30, "dia_ano": 172, "altitude": 0, "g": 5},
           {**BANGKOK, "rs": 6.3},
           {**BANGKOK, "lat": 89.9, "dia_ano": 1}, {**BANGKOK, "lat": -89.9, "dia_ano": 1, "rs": 0},
           {**BANGKOK, "g": None}, {**BANGKOK, "tmin": 35}, {**BANGKOK, "u2": -1}, {**BANGKOK, "lat": 91},
           {**BANGKOK, "dia_ano": 366.5}, {**BANGKOK, "ea": None}, {**BANGKOK, "ea": None, "ur_media": 101},
           {**BANGKOK, "altitude": None}, {**BANGKOK, "altitude": None, "pressao_kpa": 0}, {**BANGKOK, "g": "0"},
           {**BANGKOK, "altitude": -501}, None, [], {**BANGKOK, "tdew": True}]
    consultas = [{"geocodigo": g, "cultura": c, "solo": s, "ciclo": ci, "manejo": m}
                 for g in ("2304103", 2300101, "4314902", "2399999")
                 for c in (MILHO, CAJU, ABACAXI, "99999999999999")
                 for s in ("AD5", 3, " ad2 ")
                 for ci, m in ((None, None), (20, 1), ("13", "1"), (22, 2))]
    consultas += [{"geocodigo": "2304103", "cultura": MILHO, "solo": s} for s in ("AD7", 4, 0, None, True, 2.5)]
    consultas += [{"geocodigo": "2304103", "cultura": c, "solo": 1} for c in (" ", None, 5, f" {MILHO} ")]
    consultas += [{"geocodigo": "2304103", "cultura": MILHO, "solo": 1, "ciclo": c} for c in (99, "x", 20.5, True)]
    consultas += [{"geocodigo": "2304103", "cultura": MILHO, "solo": 1, "manejo": m} for m in (3, "", False)]
    consultas += [None, [], {"cultura": MILHO, "solo": 1}]
    return {
        "modulo_fiscal": codigos, "contexto_municipio": codigos, "classe_imovel": areas,
        "conferir_modulos_car": [(163.8851, 80, 2.0486), (163.8851, 80, 2.3), (101, 100, 1), (10, 80, 0),
                                 (10, None, 1), (99, 100, 1)],
        "radiacao_extraterrestre": [(-20, 246), (-22.9, 135), (80, 355), (-80, 172), (0, 81), (66.6, 172), (91, 1),
                                    (-20, 0), (-20, 1.5), (None, 100), ("10", 100)],
        "g_mensal": [(14.1, 16.1, 18.8), (14.1, 16.1, None), (29.2, 30.2, None), (None, 1, 2), (1, "2", 3),
                     (1, 2, True)],
        "dia_do_mes_15": [1, 6, 12, 0, 13, 1.5, "1", True, None],
        "et0_fao56": et0, "zarc_janela": consultas,
    }


def _python(casos):
    def rodar(f, *args):
        try:
            return {"ok": f(*args)}
        except ValueError as e:
            return {"erro": str(e)}
    return {
        "modulo_fiscal": [rodar(A.modulo_fiscal, c, BASES_AGRO) for c in casos["modulo_fiscal"]],
        "contexto_municipio": [rodar(A.contexto_municipio, c, BASES_AGRO) for c in casos["contexto_municipio"]],
        "classe_imovel": [rodar(A.classe_imovel, *c) for c in casos["classe_imovel"]],
        "conferir_modulos_car": [rodar(A.conferir_modulos_car, *c) for c in casos["conferir_modulos_car"]],
        "radiacao_extraterrestre": [rodar(A.radiacao_extraterrestre, *c) for c in casos["radiacao_extraterrestre"]],
        "g_mensal": [rodar(A.g_mensal, *c) for c in casos["g_mensal"]],
        "dia_do_mes_15": [rodar(A.dia_do_mes_15, c) for c in casos["dia_do_mes_15"]],
        "et0_fao56": [rodar(A.et0_fao56, c) for c in casos["et0_fao56"]],
        "zarc_janela": [rodar(A.zarc_janela, ZARC_CE, c) for c in casos["zarc_janela"]],
    }


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    texto = json.dumps(_casos(), ensure_ascii=False, allow_nan=False)
    casos = json.loads(texto)          # o Python recebe exatamente o que o JS recebe
    arquivo = tmp_path / "bases.json"
    arquivo.write_text(texto, encoding="utf-8")
    proc = subprocess.run([NODE, str(SOIL / "tests" / "agro_bases_paridade.js"), str(arquivo)], capture_output=True,
                          text=True, timeout=120, cwd=SOIL, check=False)
    assert proc.returncode == 0, proc.stderr[-3000:]
    js = json.loads(proc.stdout)
    py = json.loads(json.dumps(_python(casos), ensure_ascii=False))
    dif = _diferencas(js, py)
    assert not dif, "\n".join(dif[:20])
    assert sum("ok" in r for r in py["zarc_janela"]) > 150 and sum("erro" in r for r in py["et0_fao56"]) >= 10
