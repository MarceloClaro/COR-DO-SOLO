"""Fontes online do dossiê (seção 10 de docs/AGROTERRITORIAL_ESPEC.md).

Lista do MMA/INPE pelo CAR, clima mensal da NASA POWER com a ET0, água disponível do SoilGrids, produção do município
(IBGE, PAM) e taxas de referência (BCB, SGS). Os testes usam respostas reais gravadas em 18/12/2026, no ponto de teste
de Crateús (tests/agro/online/, com o endereço de cada uma em capturas.json). A paridade com web/agro.js roda os mesmos
casos, inclusive os inválidos, nos dois lados (tests/agro_online_paridade.js).

    cd SOIL && python -m pytest -q tests/test_agro_online.py
"""
import copy
import json
import math
import pathlib
import re
import shutil
import statistics

import pytest

from geomaker_solo import agro as A
from geomaker_solo.dados import AGRO as REG, AJUSTE_ET0, TERRITORIO
from test_agro import _arcgis, _car, _comparar_com_js, _dossie, _lev, _req, _wfs, RESP

SOIL = pathlib.Path(__file__).resolve().parents[1]
ONLINE = SOIL / "tests" / "agro" / "online"
CAPTURAS = json.loads((ONLINE / "capturas.json").read_text(encoding="utf-8"))
NODE = shutil.which("node")
HOJE = "2026-12-18"
CAR_CONSTA = "AC-1200013-216D04BF92C04FBEAA086058D52739C6"
CAR_CRATEUS = "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"
P7 = ["T2M_MAX_AVG", "T2M_MIN_AVG", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "PRECTOTCORR"]


def _bruto(nome):
    """Texto da resposta gravada, sem mudar os fins de linha."""
    return (ONLINE / nome).read_bytes().decode("utf-8")


def _json(nome):
    return json.loads(_bruto(nome))


# --------------------------------------------------------------- 10 hosts --
def test_hosts_das_fontes_online():
    assert {"rest.isric.org", "servicodados.ibge.gov.br", "api.bcb.gov.br"} <= set(TERRITORIO["hosts"])
    js = (SOIL / "web" / "meteorologia.js").read_text(encoding="utf-8")
    ponte = set(re.findall(r'"([^"]+)"', re.search(r"var HOSTS = \[([^\]]*)\]", js).group(1)))
    assert {"power.larc.nasa.gov", "terrabrasilis.dpi.inpe.br"} <= ponte
    assert all(c["url"].startswith("https://") and c["status"] == 200 for c in CAPTURAS.values())
    assert CAPTURAS["lista_mma_consta.txt"]["cors"] is None, "o INPE não manda CORS: vai pela ponte nativa"


# ------------------------------------------------------- 10.1 lista do MMA/INPE --
def test_endereco_da_lista_do_mma():
    base = "https://terrabrasilis.dpi.inpe.br/app/prodes/mcr/download_txt.php?k=10&car_imovel="
    assert A.url_lista_mma(CAR_CRATEUS) == base + CAR_CRATEUS == CAPTURAS["lista_mma_crateus.txt"]["url"]
    assert A.url_lista_mma(f" {CAR_CRATEUS.lower()}\n") == base + CAR_CRATEUS, "aparado e em maiúsculas"
    for ruim in ("CE-230410-E3D86FADDA3F40E49546F0A108BBC5A2", "CE2304103E3D86FADDA3F40E49546F0A108BBC5A2",
                 "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A", "CE-2304103-G3D86FADDA3F40E49546F0A108BBC5A2",
                 "C1-2304103-E3D86FADDA3F40E49546F0A108BBC5A2", "", None, 2304103, [CAR_CRATEUS],
                 "ſE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"):
        with pytest.raises(ValueError, match="código do CAR"):
            A.url_lista_mma(ruim)


CONSTA = {"situacao": "ok", "consta": True, "codigo_car": CAR_CONSTA, "status_car": "PE",
          "condicao": "Aguardando análise", "cod_ibge": "1200013", "municipio": "Acrelândia", "bioma": "Amazônia",
          "area_ha": 7073.6641, "modulos": 70.0018,
          "supressao_ha": {"2019": 1.71816338485248, "2020": 2.06609479022735, "2021": 27.87150005923698, "2022": 0,
                           "2023": 14.30094952982637, "2024": 12.97438672311375, "2025": 0, "2026": 0},
          "total_ha": 58.93, "poligonos": 9, "processado_em": "2026-11-16 08:38:32"}


def test_lista_do_mma_imovel_que_consta():
    texto = _bruto("lista_mma_consta.txt")
    assert "\r\n" in texto and texto.count("uuids_prodes;") == 9, "resposta real: chave;valor com CRLF"
    assert A.ler_lista_mma(texto, CAR_CONSTA) == CONSTA
    assert A.ler_lista_mma(texto.replace("\r\n", "\n"), CAR_CONSTA.lower()) == CONSTA, "LF e código em minúsculas"
    assert A.ler_lista_mma("\ufeff" + texto, CAR_CONSTA) == CONSTA, "BOM no começo"
    virgula = A.ler_lista_mma(texto.replace("m_fiscal;70.0018", "m_fiscal;70,0018"), CAR_CONSTA)
    assert virgula["modulos"] is None and virgula["area_ha"] == 7073.6641, "número que não se lê sai nulo"
    sem_campos = A.ler_lista_mma(f"cod_imovel;{CAR_CONSTA}\r\n", CAR_CONSTA)
    assert sem_campos["supressao_ha"] == {} and sem_campos["total_ha"] is None and sem_campos["condicao"] is None


def test_lista_do_mma_imovel_que_nao_consta_e_falhas():
    assert _bruto("lista_mma_crateus.txt") == "", "o código que não consta devolve corpo vazio"
    vazio = {"situacao": "ok", "consta": False, "codigo_car": CAR_CRATEUS}
    assert A.ler_lista_mma("", CAR_CRATEUS) == vazio
    assert A.ler_lista_mma(" \r\n\ufeff", CAR_CRATEUS) == vazio
    texto = _bruto("lista_mma_consta.txt")
    assert A.ler_lista_mma(texto, CAR_CRATEUS) == {"situacao": "falha", "motivo": "a resposta é de outro imóvel"}
    assert A.ler_lista_mma("<html>Requisição inválida!</html>", CAR_CRATEUS) == {
        "situacao": "falha", "motivo": "resposta sem o código do imóvel"}
    assert A.ler_lista_mma(None, CAR_CRATEUS) == {"situacao": "falha", "motivo": "resposta não é texto"}
    with pytest.raises(ValueError, match="código do CAR"):
        A.ler_lista_mma("", "CE-1")


def _fontes_lista(resultado, quando="2026-12-18T14:00:00Z", codigo=CAR_CONSTA):
    return {"lista_mma": {"url": A.url_lista_mma(codigo), "consultado_em": quando, "resultado": resultado}}


def test_triagem_do_2_9_17_com_a_lista():
    regra, op = _req("mcr_2_9_17"), {"data": "2026-12-18", "recursos": "controlados"}
    lev = _lev({"car": _wfs([_car(cod_imovel=CAR_CONSTA)])})
    sem = A.triagem(regra, lev, HOJE, op, REG)
    assert sem["estado"] == "PENDENTE" and "lista_mma" not in sem, "sem consulta, nada muda"
    consta = A.triagem(regra, lev, HOJE, op, REG, _fontes_lista(A.ler_lista_mma(_bruto("lista_mma_consta.txt"),
                                                                                   CAR_CONSTA)))
    assert consta["estado"] == "INDICIO_REVISAR"
    for trecho in ("consta da lista do MMA/INPE", "58,93 ha", "2021: 27,87 ha", "2019: 1,72 ha", "16/11/2026",
                   "18/12/2026", "MCR 2-9-18", "03/01/2028"):
        assert trecho in consta["nota"], trecho
    assert "2022" not in consta["nota"], "só os anos com supressão"
    assert consta["calculo"]["inicio"] == "2028-01-03", "o marco continua calculado"
    assert consta["lista_mma"] == {"situacao": "ok", "codigo_car": CAR_CONSTA, "consta": True, "total_ha": 58.93,
                                   "processado_em": "2026-11-16 08:38:32", "consultado_em": "2026-12-18T14:00:00Z"}
    sem_data = A.triagem(regra, lev, HOJE, {"recursos": "controlados"}, REG,
                         _fontes_lista(A.ler_lista_mma(_bruto("lista_mma_consta.txt"), CAR_CONSTA)))
    assert sem_data["estado"] == "INDICIO_REVISAR" and "data da operação" in sem_data["nota"]

    crateus = _lev({"car": RESP["car"]})
    nao = A.triagem(regra, crateus, HOJE, op, REG, _fontes_lista(A.ler_lista_mma("", CAR_CRATEUS),
                                                                 codigo=CAR_CRATEUS))
    assert nao["estado"] == "PENDENTE" and nao["lista_mma"]["consta"] is False
    for trecho in ("não consta", "15 módulos fiscais", "não prova", "18/12/2026"):
        assert trecho in nao["nota"], trecho
    outro = A.triagem(regra, crateus, HOJE, op, REG,
                      _fontes_lista(A.ler_lista_mma(_bruto("lista_mma_consta.txt"), CAR_CONSTA)))
    assert outro["estado"] == "PENDENTE" and "outro CAR" in outro["nota"] and CAR_CONSTA in outro["nota"]
    falhou = A.triagem(regra, crateus, HOJE, op, REG,
                       _fontes_lista({"situacao": "falha", "motivo": "resposta sem o código do imóvel"}))
    assert falhou["estado"] == "PENDENTE" and "falhou (resposta sem o código do imóvel)" in falhou["nota"]
    assert falhou["lista_mma"]["situacao"] == "falha"
    sem_car = A.triagem(regra, _lev({"car": _wfs([])}), HOJE, {**op, "modulos_fiscais": 20}, REG,
                        _fontes_lista(A.ler_lista_mma(_bruto("lista_mma_consta.txt"), CAR_CONSTA)))
    assert sem_car["estado"] == "INDICIO_REVISAR", "sem CAR no ponto, vale o código consultado"


def test_dossie_passa_as_fontes_para_a_triagem():
    d = _dossie(levantamento=_lev({"car": _wfs([_car(cod_imovel=CAR_CONSTA)]), "ucs": _arcgis([])}),
                fontes=_fontes_lista(A.ler_lista_mma(_bruto("lista_mma_consta.txt"), CAR_CONSTA)))
    linha = [l for l in A.avaliar_dossie(d, REG, HOJE)["linhas"] if l["id"] == "mcr_2_9_17"][0]
    assert linha["triagem"]["estado"] == "INDICIO_REVISAR" and linha["estado"] == "INDICIO_REVISAR"


# -------------------------------------------------------------- 10.2 NASA POWER --
def test_endereco_da_power_mensal():
    url = A.url_power_mensal(-5.26, -40.78, 2001, 2025, HOJE)
    assert url == CAPTURAS["power_mensal_2001_2025.json"]["url"]
    assert "T2M_MAX_AVG%2CT2M_MIN_AVG%2CT2MDEW%2CWS2M%2CALLSKY_SFC_SW_DWN%2CPS%2CPRECTOTCORR" in url
    assert "start=1984&end=2013" in A.url_power_mensal(-5.26, -40.78, 1984, 2013, HOJE), "30 anos desde 1984"
    for ini, fim in ((1983, 2000), (2001, 2026), (1990, 2020), (2010, 2009), (2001.5, 2010), (True, 2010),
                     ("2001", 2010)):
        with pytest.raises(ValueError, match="anos da série"):
            A.url_power_mensal(-5.26, -40.78, ini, fim, HOJE)
    with pytest.raises(ValueError, match="latitude"):
        A.url_power_mensal(91, -40.78, 2001, 2025, HOJE)
    with pytest.raises(ValueError, match="longitude"):
        A.url_power_mensal(-5.26, -181, 2001, 2025, HOJE)
    with pytest.raises(ValueError, match="data de hoje"):
        A.url_power_mensal(-5.26, -40.78, 2001, 2025, "18/12/2026")


def _media(resp, nome, mes, anos):
    return sum(resp["properties"]["parameter"][nome][f"{a}{mes:02d}"] for a in anos) / len(anos)


def test_clima_mensal_da_power():
    resp = _json("power_mensal_2001_2025.json")
    c = A.clima_power(resp)
    assert (c["situacao"], c["lat"], c["lon"], c["altitude_m"], c["inicio"], c["fim"]) == (
        "ok", -5.26, -40.78, 438.57, 2001, 2025)
    anos = range(2001, 2026)
    for m, mes in enumerate(c["meses"], start=1):
        assert mes["mes"] == m and mes["anos"] == 25
        for chave, nome in zip(("tmax", "tmin", "tdew", "u2", "rs", "ps", "chuva_mm_dia"), P7):
            assert mes[chave] == pytest.approx(_media(resp, nome, m, anos), rel=1e-12), (m, chave)
    dias = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    assert [mes["chuva_mm"] for mes in c["meses"]] == pytest.approx([mes["chuva_mm_dia"] * d for mes, d in
                                                                     zip(c["meses"], dias)])
    assert c["meses"][0]["tmax"] == pytest.approx(32.964, abs=6e-4), "média das máximas diárias (T2M_MAX_AVG)"
    assert c["meses"][0]["chuva_mm"] == pytest.approx(106.2, abs=0.05)
    assert c["meses"][8]["chuva_mm"] == pytest.approx(1.4, abs=0.05)


def test_clima_da_power_com_valor_de_preenchimento():
    resp = _json("power_mensal_1983_1984.json")
    radiacao = resp["properties"]["parameter"]["ALLSKY_SFC_SW_DWN"]
    assert radiacao["198301"] == -999.0 and radiacao["198401"] != -999.0, "resposta real: radiação só a partir de 1984"
    c = A.clima_power(resp)
    assert all(m["anos"] == 1 for m in c["meses"]), "1983 sai inteiro: falta a radiação"
    assert c["meses"][0]["tmax"] == resp["properties"]["parameter"]["T2M_MAX_AVG"]["198401"]
    sem = copy.deepcopy(resp)
    for k in sem["properties"]["parameter"]["ALLSKY_SFC_SW_DWN"]:
        sem["properties"]["parameter"]["ALLSKY_SFC_SW_DWN"][k] = -999.0
    vazio = A.clima_power(sem)
    assert vazio["situacao"] == "ok" and vazio["meses"] == [None] * 12, "mês sem nenhum ano válido sai nulo"
    et0 = A.et0_mensal(vazio)
    assert et0["meses"] == [None] * 12 and et0["total_et0_mm"] is None and et0["total_chuva_mm"] is None
    faltando = copy.deepcopy(resp)
    del faltando["properties"]["parameter"]["PS"]
    assert A.clima_power(faltando) == {"situacao": "falha", "motivo": "resposta da POWER sem os parâmetros pedidos"}
    assert A.clima_power([]) == {"situacao": "falha", "motivo": "resposta da POWER inválida"}


def test_et0_mensal_em_crateus():
    c = A.clima_power(_json("power_mensal_2001_2025.json"))
    r = A.et0_mensal(c)
    assert r["situacao"] == "ok" and len(r["meses"]) == 12
    jan, setembro = r["meses"][0], r["meses"][8]
    assert jan["et0_mm_dia"] == pytest.approx(5.758, abs=0.001)
    assert setembro["et0_mm_dia"] == pytest.approx(8.800, abs=0.001)
    assert r["total_et0_mm"] == pytest.approx(2342.2, abs=0.1) and r["total_chuva_mm"] == pytest.approx(673.7, abs=0.1)
    # cálculo independente feito na pesquisa das fontes (2001 a 2025): 5,74, 8,83 e cerca de 2.346 mm
    assert abs(jan["et0_mm_dia"] - 5.74) < 0.05 and abs(setembro["et0_mm_dia"] - 8.83) < 0.05
    assert abs(r["total_et0_mm"] / 2346 - 1) < 0.005
    assert r["aviso"] == A.AVISO_POWER and "50 km" in r["aviso"] and "sem a correção" in r["aviso"]
    assert r["total_et0_nasa_mm"] == r["total_et0_mm"]
    # cada mês é o et0_fao56 do dia 15, com a pressão da POWER, a altitude da célula e o G dos meses vizinhos
    t = [(m["tmax"] + m["tmin"]) / 2 for m in c["meses"]]
    for i, mes in enumerate(c["meses"]):
        e = A.et0_fao56({"tmax": mes["tmax"], "tmin": mes["tmin"], "tdew": mes["tdew"], "u2": mes["u2"],
                         "rs": mes["rs"], "lat": c["lat"], "dia_ano": A.dia_do_mes_15(i + 1), "altitude": 438.57,
                         "pressao_kpa": mes["ps"], "g": A.g_mensal(t[i - 1], t[i], t[(i + 1) % 12])})
        assert r["meses"][i]["et0_mm_dia"] == pytest.approx(e["et0"], rel=1e-12)
        assert r["meses"][i]["alertas"] == e["alertas"]


def test_et0_mensal_com_meses_faltando_e_entradas_invalidas():
    c = A.clima_power(_json("power_mensal_2001_2025.json"))
    furado = copy.deepcopy(c)
    furado["meses"][5] = None                     # junho sem dados
    r = A.et0_mensal(furado)
    assert r["meses"][5] is None and r["total_et0_mm"] is None and r["total_chuva_mm"] is None
    assert any("mês anterior" in a for a in r["meses"][6]["alertas"]), "julho: G = 0 sem junho"
    assert r["meses"][4]["et0_mm_dia"] == pytest.approx(
        A.et0_mensal(c)["meses"][4]["et0_mm_dia"], abs=0.02), "maio: G só com abril (eq. 44)"
    ruim = copy.deepcopy(c)
    ruim["meses"][0]["tmin"] = 99                 # mínima acima da máxima: o FAO-56 recusa
    jan = A.et0_mensal(ruim)["meses"][0]
    assert jan["et0_mm_dia"] is None and any("mínima maior que a máxima" in a for a in jan["alertas"])
    for entrada in (None, {"situacao": "falha", "motivo": "x"}, {**c, "meses": c["meses"][:11]}):
        with pytest.raises(ValueError, match="climaPower"):
            A.et0_mensal(entrada)
    with pytest.raises(ValueError, match="latitude"):
        A.et0_mensal({**c, "lat": None})


def test_et0_mensal_corrigida_pelas_estacoes_igual_ao_oraculo():
    """Regra C6a de docs/AGUA_SOLO_ESPEC.md; os outros casos estão em tests/js/ajuste_et0.test.js."""
    oraculo = json.loads((SOIL / "tests" / "agua" / "oraculo.json").read_text(encoding="utf-8"))
    clima = A.clima_power(json.loads((SOIL / "tests" / "agua" / "power_mensal_2001_2025.json").read_text("utf-8")))
    aj = A.ajuste_inmet(-5.178, -40.678, AJUSTE_ET0)
    assert (aj["situacao"], aj["regiao"], aj["estacoes"][0]["codigo"]) == ("ok", "NE", "A342")
    for m, o in zip(aj["meses"], oraculo["ajuste"]["meses"]):
        assert [m[k] for k in o] == pytest.approx(list(o.values()), rel=1e-12)
    r = A.et0_mensal(clima, aj)
    assert r["aviso"] == aj["aviso"] == AJUSTE_ET0["textos"]["corrigida"]
    for m, o in zip(r["meses"], oraculo["plano"]["meses"]):
        assert m["et0_mm"] == pytest.approx(o["et0_mm"], rel=1e-12)
        assert m["et0_nasa_mm"] == pytest.approx(o["et0_nasa_mm"], rel=1e-12)
    assert r["total_et0_mm"] == pytest.approx(oraculo["plano"]["et0_anual"], rel=1e-12)
    with pytest.raises(ValueError, match="ajuste_et0.json"):
        A.ajuste_inmet(-5.178, -40.678, None)


# --------------------------------------------------------------- 10.3 SoilGrids --
def test_endereco_e_agua_disponivel_do_soilgrids():
    assert A.url_soilgrids_agua(-5.26, -40.78) == CAPTURAS["soilgrids_agua.json"]["url"]
    resp = _json("soilgrids_agua.json")
    r = A.agua_soilgrids(resp)
    assert r["situacao"] == "ok" and r["prof_cm"] == 100 and len(r["camadas"]) == 5
    assert r["camadas"][0] == pytest.approx({"de": 0, "ate": 5, "espessura_cm": 5, "theta33": 28.6, "theta1500": 11.5,
                                             "ad_mm_cm": 1.71, "ad_mm": 8.55})
    assert r["total_mm"] == pytest.approx(130.9) and r["motivo"] is None
    assert "não análise de laboratório" in r["nota"]
    meio = A.agua_soilgrids(resp, 50)
    assert meio["total_mm"] == pytest.approx(72.0) and meio["camadas"][-1]["espessura_cm"] == 20
    assert A.agua_soilgrids(resp, 200)["total_mm"] == pytest.approx(259.9)
    assert A.agua_soilgrids(resp, None)["prof_cm"] == 100
    for ruim in (0, -5, 201, "100", True, math.nan):
        with pytest.raises(ValueError, match="profundidade"):
            A.agua_soilgrids(resp, ruim)


def test_soilgrids_com_falhas():
    resp = _json("soilgrids_agua.json")
    buraco = copy.deepcopy(resp)
    buraco["properties"]["layers"][1]["depths"][3]["values"]["mean"] = None
    r = A.agua_soilgrids(buraco)
    assert r["total_mm"] is None and r["motivo"] == "camada 30-60 cm sem valor" and r["camadas"][3]["ad_mm"] is None
    assert A.agua_soilgrids(buraco, 30)["total_mm"] == pytest.approx(51.0), "a camada sem valor fica abaixo"
    curto = copy.deepcopy(resp)
    for camada in curto["properties"]["layers"]:
        camada["depths"] = camada["depths"][:4]
    assert A.agua_soilgrids(curto)["motivo"] == "a resposta não chega a 100 cm"
    sem_fator = copy.deepcopy(resp)
    del sem_fator["properties"]["layers"][0]["unit_measure"]["d_factor"]
    assert A.agua_soilgrids(sem_fator) == {"situacao": "falha", "motivo": "resposta do SoilGrids sem d_factor"}
    so_uma = copy.deepcopy(resp)
    so_uma["properties"]["layers"] = so_uma["properties"]["layers"][:1]
    assert A.agua_soilgrids(so_uma) == {"situacao": "falha", "motivo": "resposta do SoilGrids sem wv0033 e wv1500"}
    assert A.agua_soilgrids("x")["situacao"] == "falha"


# ---------------------------------------------------------------- 10.4 IBGE, PAM --
def test_endereco_da_pam():
    assert A.url_pam("2304103", [40122, 40112, 40124, 40330], 5) == CAPTURAS["pam_crateus.json"]["url"]
    assert A.url_pam(2304103, [40122, "40122", " 40112 "], 3).endswith("&classificacao=782[40122,40112]")
    for produtos in ([], "40122", [40122.5], [True], ["milho"], list(range(1, 12)), [-1], ["1234567"]):
        with pytest.raises(ValueError, match="produtos da PAM"):
            A.url_pam("2304103", produtos, 5)
    for anos in (0, 11, 2.5, None):
        with pytest.raises(ValueError, match="anos da PAM"):
            A.url_pam("2304103", [40122], anos)
    with pytest.raises(ValueError, match="código do município"):
        A.url_pam("230410", [40122], 5)


def test_producao_do_municipio():
    r = A.ler_pam(_json("pam_crateus.json"))
    assert (r["situacao"], r["cod_ibge"], r["municipio"]) == ("ok", "2304103", "Crateús (CE)")
    assert r["anos"] == ["2021", "2022", "2023", "2024", "2025"]
    milho, feijao, soja, caju = r["produtos"]
    assert [p["codigo"] for p in r["produtos"]] == ["40122", "40112", "40124", "40330"]
    assert milho["nome"] == "Milho (em grão)" and milho["valores"]["2021"] == {
        "area_plantada_ha": 17900, "area_colhida_ha": 17900, "producao_t": 14231, "rendimento_kg_ha": 795,
        "valor_mil_reais": 19009}
    for p, serie in ((milho, [795, 1032, 699, 1085, 795]), (feijao, [289, 330, 176, 328, 229])):
        assert p["rendimento"] == pytest.approx({"anos": 5, "min": min(serie), "media": statistics.mean(serie),
                                                 "max": max(serie),
                                                 "cv_pct": statistics.stdev(serie) / statistics.mean(serie) * 100})
        assert p["ausentes"] == [] and p["anos_sem_colheita"] == []
    assert milho["rendimento"]["media"] == pytest.approx(881.2) and round(milho["rendimento"]["cv_pct"], 1) == 19.0
    assert round(feijao["rendimento"]["cv_pct"], 1) == 24.7
    assert soja["valores"]["2025"] == dict.fromkeys(milho["valores"]["2025"], 0), "\"-\" vale zero"
    assert soja["rendimento"] is None and soja["anos_sem_colheita"] == []
    assert all(v is None for ano in caju["valores"].values() for v in ano.values())
    assert len(caju["ausentes"]) == 25 and {(a["simbolo"], a["motivo"]) for a in caju["ausentes"]} == {
        ("...", "indisponível")}
    assert caju["ausentes"][0] == {"ano": "2021", "variavel": "area_plantada_ha", "simbolo": "...",
                                   "motivo": "indisponível"}
    assert "não são a produtividade do imóvel" in r["nota"]


def _pam_sintetica(series):
    """Uma variável por item de `series` ({id: {ano: texto}}), produto 40122 em Crateús."""
    return [{"id": vid, "variavel": "x", "unidade": "x", "resultados": [{
        "classificacoes": [{"id": "782", "nome": "Produto", "categoria": {"40122": "Milho (em grão)"}}],
        "series": [{"localidade": {"id": "2304103", "nivel": {"id": "N6", "nome": "Município"}, "nome": "Crateús (CE)"},
                    "serie": serie}]}]} for vid, serie in series.items()]


def test_pam_sinais_do_ibge_e_falhas():
    r = A.ler_pam(_pam_sintetica({"8331": {"2021": "10", "2022": "X", "2023": ".."},
                                  "216": {"2021": "-", "2022": "abc", "2023": "5"}, "9999": {"2021": "1"}}))
    p = r["produtos"][0]
    assert p["valores"]["2021"] == {"area_plantada_ha": 10, "area_colhida_ha": 0, "producao_t": None,
                                    "rendimento_kg_ha": None, "valor_mil_reais": None}
    assert p["anos_sem_colheita"] == ["2021"], "área plantada e nada colhido"
    assert p["ausentes"] == [{"ano": "2022", "variavel": "area_plantada_ha", "simbolo": "X", "motivo": "sigilo"},
                             {"ano": "2023", "variavel": "area_plantada_ha", "simbolo": "..",
                              "motivo": "não se aplica"},
                             {"ano": "2022", "variavel": "area_colhida_ha", "simbolo": "abc",
                              "motivo": "valor não reconhecido"}]
    assert A.ler_pam([]) == {"situacao": "ok", "cod_ibge": None, "municipio": None, "anos": [], "produtos": [],
                             "nota": A.ler_pam([])["nota"]}
    for ruim in ({"message": "erro"}, [{"id": "8331", "resultados": "x"}], [None],
                 [{"id": "8331", "resultados": [{"classificacoes": [], "series": []}]}]):
        assert A.ler_pam(ruim) == {"situacao": "falha", "motivo": "resposta da PAM inválida"}, ruim


# ----------------------------------------------------------------- 10.5 BCB, SGS --
def test_endereco_do_sgs():
    assert A.url_sgs(432, "2025-12-18", "2026-12-18") == CAPTURAS["sgs_432.json"]["url"]
    assert A.url_sgs("20770", "2024-12-18", "2026-12-18") == CAPTURAS["sgs_20770.json"]["url"]
    assert set(A.SERIES_SGS) == {"432", "433", "13522", "20770"}
    assert A.SERIES_SGS["20770"]["unidade"] == "% a.a."
    for serie in (11, "11", 432.5, True, None):
        with pytest.raises(ValueError, match="série do SGS"):
            A.url_sgs(serie, "2025-12-18", "2026-12-18")
    for ini, fim in (("2026-12-19", "2026-12-18"), ("2016-12-17", "2026-12-18")):
        with pytest.raises(ValueError, match="período do SGS"):
            A.url_sgs(433, ini, fim)
    assert "dataInicial=18/12/2016" in A.url_sgs(433, "2016-12-18", "2026-12-18"), "10 anos cabem"
    with pytest.raises(ValueError, match="data inicial"):
        A.url_sgs(433, "18/12/2025", "2026-12-18")


def test_series_do_sgs():
    futuro = A.ler_sgs(_json("sgs_432_com_futuro.json"), HOJE)
    assert futuro["futuros"] == 40 and len(futuro["valores"]) == 392 - 40
    assert futuro["ultimo"] == {"data": "2026-12-18", "valor": 13.75}
    assert futuro["valores"][0] == {"data": "2026-01-01", "valor": 15}
    assert A.ler_sgs(_json("sgs_432.json"), HOJE)["ultimo"] == {"data": "2026-12-18", "valor": 13.75}
    assert A.ler_sgs(_json("sgs_433.json"), HOJE)["ultimo"] == {"data": "2026-11-01", "valor": 0.36}
    assert A.ler_sgs(_json("sgs_13522.json"), HOJE)["ultimo"] == {"data": "2026-11-01", "valor": 4.82}
    rural = A.ler_sgs(_json("sgs_20770.json"), HOJE)
    assert rural["ultimo"] == {"data": "2026-10-01", "valor": 9.04} and rural["futuros"] == 0
    assert A.ler_sgs([], HOJE) == {"situacao": "ok", "valores": [], "ultimo": None, "futuros": 0}
    fora_de_ordem = A.ler_sgs([{"data": "01/02/2026", "valor": "2"}, {"data": "01/01/2026", "valor": 1}], HOJE)
    assert fora_de_ordem["ultimo"] == {"data": "2026-02-01", "valor": 2}
    for ruim, pos in (([{"data": "31/02/2026", "valor": "1"}], 1), ([{"data": "01/01/2026", "valor": "1,5"}], 1),
                      ([{"data": "01/01/2026", "valor": "1"}, {"data": "2026-01-02", "valor": "1"}], 2),
                      ([{"data": "01/01/2026"}], 1), ([None], 1)):
        assert A.ler_sgs(ruim, HOJE) == {"situacao": "falha",
                                         "motivo": f"item {pos} da série sem data ou valor legível"}
    assert A.ler_sgs({"erro": "x"}, HOJE) == {"situacao": "falha", "motivo": "resposta do SGS inválida"}
    with pytest.raises(ValueError, match="data de hoje"):
        A.ler_sgs([], "hoje")


# ------------------------------------------------------------- paridade com o JS --
def _casos():
    consta = _bruto("lista_mma_consta.txt")
    power = _json("power_mensal_2001_2025.json")
    power83 = _json("power_mensal_1983_1984.json")
    sem_ps = copy.deepcopy(power83)
    del sem_ps["properties"]["parameter"]["PS"]
    furado = copy.deepcopy(power83)
    furado["properties"]["parameter"]["WS2M"]["198406"] = -999.0
    furado["properties"]["parameter"]["T2M_MIN_AVG"]["198401"] = 99
    furado["geometry"]["coordinates"] = [-40.78, -5.26]
    solo = _json("soilgrids_agua.json")
    buraco = copy.deepcopy(solo)
    buraco["properties"]["layers"][1]["depths"][3]["values"]["mean"] = None
    sem_fator = copy.deepcopy(solo)
    sem_fator["properties"]["layers"][0]["unit_measure"]["d_factor"] = 0
    lev_consta = _lev({"car": _wfs([_car(cod_imovel=CAR_CONSTA)])})
    lev_crateus = _lev({"car": RESP["car"]})
    op = {"data": "2026-12-18", "recursos": "controlados"}
    fontes = [None, {}, {"lista_mma": None}, {"lista_mma": {"resultado": "x"}},
              _fontes_lista(A.ler_lista_mma(consta, CAR_CONSTA)), _fontes_lista(A.ler_lista_mma("", CAR_CRATEUS)),
              _fontes_lista({"situacao": "falha", "motivo": "tempo esgotado"}, quando=None),
              _fontes_lista({"situacao": "ok", "consta": True, "codigo_car": CAR_CONSTA, "supressao_ha": {},
                             "total_ha": None, "processado_em": None})]
    triagens = [[_req("mcr_2_9_17"), lev, HOJE, o, f] for lev in (lev_consta, lev_crateus, None)
                for o in (op, None, {"data": "2027-02-01", "recursos": "controlados", "modulos_fiscais": 20})
                for f in fontes]
    return {
        "url_lista_mma": [CAR_CRATEUS, CAR_CRATEUS.lower(), f"\t{CAR_CONSTA} ", "CE-230410-X", "", None, 7,
                          "ſE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"],
        "ler_lista_mma": [[consta, CAR_CONSTA], [consta.replace("\r\n", "\n"), CAR_CONSTA], ["", CAR_CRATEUS],
                          ["\ufeff \r\n", CAR_CRATEUS], [consta, CAR_CRATEUS], ["<html>x</html>", CAR_CRATEUS],
                          [None, CAR_CRATEUS], [12, CAR_CRATEUS], [consta, "x"],
                          [consta.replace("70.0018", "7e1").replace("7073.6641", "-1.5E-2"), CAR_CONSTA],
                          [f"constructor;1\r\ncod_imovel;{CAR_CONSTA.lower()}\r\nprodes_2030_ha;abc\r\n"
                           "total_prodes_2019_2030_ha;5\r\nqtd_pols_prodes;2.5\r\nsem ponto e vírgula", CAR_CONSTA]],
        "triagem": triagens,
        "url_power_mensal": [[-5.26, -40.78, 2001, 2025, HOJE], [0.0078125, -0.0078125, 1984, 2013, HOJE],
                             [-90, 180, 2025, 2025, HOJE], [-5.26, -40.78, 1983, 2000, HOJE],
                             [-5.26, -40.78, 2001, 2026, HOJE], [-5.26, -40.78, 1990, 2020, HOJE],
                             [-5.26, -40.78, 2001, 2025, "x"], [None, -40.78, 2001, 2025, HOJE],
                             [-5.26, 181, 2001, 2025, HOJE], [-5.26, -40.78, "2001", 2025, HOJE]],
        "clima_power": [power, power83, sem_ps, furado, None, [], {"properties": {"parameter": "x"}}],
        "ajuste_inmet": [[la + 0.31, lo + 0.17] for la in range(-33, 6, 3) for lo in range(-73, -34, 3)] + [
            [-5.178, -40.678], [None, -40], [-5, "x"], [91, 0], [-5, -40, None], [-5, -40, {}],
            [-5, -40, {**AJUSTE_ET0, "estacoes": []}],
            [-5, -40, {**AJUSTE_ET0, "estacoes": AJUSTE_ET0["estacoes"][:3]}]],
        "et0_mensal": [[c, onde] for c in (power, power83, furado, sem_ps)
                       for onde in (None, [-5.178, -40.678], [-29.7902, -55.7949], [-3.22727, -64.8007])],
        "url_soilgrids_agua": [[-5.26, -40.78], [0.0078125, 1e-7], [91, 0], [0, "1"]],
        "agua_soilgrids": [[solo, 100], [solo, 50], [solo, 200], [solo, 7.5], [solo, None], [buraco, 100],
                           [buraco, 30], [sem_fator, 100], [solo, 0], [solo, 201], [solo, "100"], ["x", 100],
                           [{"properties": {"layers": []}}, 100]],
        "url_pam": [["2304103", [40122, 40112, 40124, 40330], 5], [2304103, [40122, "40122", " 40112 "], 3],
                    ["2304103", [], 5], ["2304103", "40122", 5], ["2304103", [0, 999999], 10],
                    ["2304103", [1234567], 1], ["2304103", [40122], 11], ["230410", [40122], 5]],
        "ler_pam": [_json("pam_crateus.json"), [], {"message": "x"}, [None],
                    _pam_sintetica({"8331": {"2021": "10", "2022": "X", "2023": ".."},
                                    "216": {"2021": "-", "2022": "abc", "2023": "5"},
                                    "112": {"2021": "0", "2022": "1500.5", "2023": "1200"}})],
        "url_sgs": [[432, "2025-12-18", "2026-12-18"], ["20770", "2024-12-18", "2026-12-18"],
                    [11, "2025-12-18", "2026-12-18"], [433, "2026-12-19", "2026-12-18"],
                    [433, "2016-12-18", "2026-12-18"], [433, "2016-12-17", "2026-12-18"], [433, "x", "2026-12-18"]],
        "ler_sgs": [[_json("sgs_432_com_futuro.json"), HOJE], [_json("sgs_433.json"), HOJE], [[], HOJE],
                    [[{"data": "31/02/2026", "valor": "1"}], HOJE], [{"erro": 1}, HOJE], [[], "x"],
                    [[{"data": "01/02/2026", "valor": "2"}, {"data": "01/01/2026", "valor": 1}], HOJE]],
    }


def _python(casos):
    def rodar(f, *args):
        try:
            return {"ok": f(*args)}
        except ValueError as e:
            return {"erro": str(e)}

    def et0(resp, onde):
        return A.et0_mensal(A.clima_power(resp), onde and A.ajuste_inmet(*onde, AJUSTE_ET0))
    return {
        "url_lista_mma": [rodar(A.url_lista_mma, c) for c in casos["url_lista_mma"]],
        "ler_lista_mma": [rodar(A.ler_lista_mma, *c) for c in casos["ler_lista_mma"]],
        "triagem": [rodar(A.triagem, c[0], c[1], c[2], c[3], REG, c[4]) for c in casos["triagem"]],
        "url_power_mensal": [rodar(A.url_power_mensal, *c) for c in casos["url_power_mensal"]],
        "clima_power": [rodar(A.clima_power, c) for c in casos["clima_power"]],
        "ajuste_inmet": [rodar(A.ajuste_inmet, c[0], c[1], c[2] if len(c) > 2 else AJUSTE_ET0)
                         for c in casos["ajuste_inmet"]],
        "et0_mensal": [rodar(et0, *c) for c in casos["et0_mensal"]],
        "url_soilgrids_agua": [rodar(A.url_soilgrids_agua, *c) for c in casos["url_soilgrids_agua"]],
        "agua_soilgrids": [rodar(A.agua_soilgrids, *c) for c in casos["agua_soilgrids"]],
        "url_pam": [rodar(A.url_pam, *c) for c in casos["url_pam"]],
        "ler_pam": [rodar(A.ler_pam, c) for c in casos["ler_pam"]],
        "url_sgs": [rodar(A.url_sgs, *c) for c in casos["url_sgs"]],
        "ler_sgs": [rodar(A.ler_sgs, *c) for c in casos["ler_sgs"]],
    }


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    _, py = _comparar_com_js(tmp_path, "agro_online_paridade.js", _casos(), _python)
    assert sum("ok" in r for r in py["triagem"]) == len(py["triagem"]) == 72, "as 72 triagens rodam sem erro"
    assert sum("erro" in r for r in py["url_power_mensal"]) == 7
