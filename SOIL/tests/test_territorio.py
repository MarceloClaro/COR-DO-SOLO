"""Levantamento automático do território (geomaker_solo/territorio.py e web/territorio.js).

As respostas reais dos serviços no ponto de teste (Crateús, CE: -5,26, -40,78) foram gravadas em
tests/territorio/respostas.json em 11/12/2026; as camadas sigef, quilombolas, ucs, ti_funai e florestas_publicas,
em 18/12/2026, quando passaram ao GeoPortal do INCRA, às bases sincronizadas do PAMGIA e ao CNFP do SFB.
Os testes não usam a internet.

    cd SOIL && python -m pytest -q tests/test_territorio.py
"""
import datetime
import io
import json
import math
import pathlib
import random
import re
import shutil
import ssl
import subprocess
import types
import urllib.error
import urllib.parse

import numpy as np
import pytest
from PIL import Image

from geomaker_solo import AUTOR, analisar_pixels, gerar_laudo, recomendar
from geomaker_solo import territorio as T
from geomaker_solo.dados import PERGUNTAS, TERRITORIO

SOIL = pathlib.Path(__file__).resolve().parents[1]
FIX = SOIL / "tests" / "territorio"
RESP = json.loads((FIX / "respostas.json").read_text(encoding="utf-8"))
HOJE = datetime.date(2026, 12, 11)
LAT, LON = -5.26, -40.78
NODE = shutil.which("node")

# Campos que identificam pessoas: nunca podem ser pedidos aos serviços
PESSOAIS = {
    "nome_embargado",
    "cpf_cnpj_embargado",
    "cpf",
    "cnpj",
    "NOME",
    "nome",
    "titular",
    "TITULAR",
    "nome_proprietario",
}
# Exceção conferida: no CNFP, "nome" é o nome da floresta pública (gleba, assentamento, território), não de pessoa
NOMES_DE_AREA = {("florestas_publicas", "nome")}


def _buscar_fixo(uf_esperada="CE"):
    urls = {c["url"]: c["id"] for c in T.consultas(LAT, LON, uf_esperada, HOJE)}
    pedidas = []

    def buscar(url, limite):
        pedidas.append((urls.get(url), limite))
        if url not in urls:
            raise AssertionError("URL inesperada: " + url)
        return RESP[urls[url]]
    return buscar, pedidas


# ----------------------------------------------------------------- formatação --
def test_fmt_arredonda_meio_para_longe_do_zero_e_usa_virgula():
    assert T.fmt(2.25, 1) == "2,3"
    assert T.fmt(-2.25, 1) == "-2,3"
    assert T.fmt(82.0, 1) == "82"
    assert T.fmt(0.04, 1) == "0"
    assert T.fmt(-0.04, 1) == "0"
    assert T.fmt(1.5, 2) == "1,5"
    assert T.fmt(1234.5678, 2) == "1.234,57"
    assert T.texto_valor(None) == "—"
    assert T.texto_valor(True) == "—"
    assert T.texto_valor(2304103) == "2304103"
    assert T.texto_valor(2.0) == "2"
    assert T.texto_valor(163.8851) == "163,9"
    assert T.texto_valor("  a \n b ") == "a b"
    assert T.texto_valor("   ") == "—"
    assert T.texto_valor("muito fraco : até 50m") == "muito fraco: até 50 m"
    assert T.texto_valor("de 50 a 100m; NP3m") == "de 50 a 100 m; NP3m"


# -------------------------------------------------------------------- consultas --
def test_todas_as_fontes_tem_host_liberado_e_nao_pedem_dados_pessoais():
    hosts = set(TERRITORIO["hosts"])
    urls = [c["url"] for c in T.consultas(LAT, LON, "CE", HOJE)]
    urls += [T.url_mapa(m, LAT, LON) for m in T.MAPAS["wms"]] + [t["url"] for t in T.tiles_terreno(LAT, LON)["tiles"]]
    for u in urls:
        assert u.startswith("https://"), u
        assert urllib.parse.urlsplit(u).hostname in hosts, u
        assert "outFields=%2A" not in u and "outFields=*" not in u
    for f in T.FONTES:
        assert not {c for c in PESSOAIS & set(f["campos"]) if (f["id"], c) not in NOMES_DE_AREA}, f["id"]
        assert set(re.findall(r"\{(\w+)\}", f["rotulo"])) <= set(f["campos"]), f["id"]
    assert len({f["id"] for f in T.FONTES}) == len(T.FONTES)


def test_apk_e_pagina_liberam_exatamente_os_hosts_do_levantamento():
    java = (
        SOIL / "android" / "app" / "src" / "main" / "java" / "org" / "geomaker" / "solo" / "MainActivity.java"
    ).read_text(encoding="utf-8")
    bloco = re.search(
        r"HOSTS_TERRITORIO = new java\.util\.HashSet<>\(java\.util\.Arrays\.asList\(([^;]*)\)\);", java
    ).group(1)
    assert set(re.findall(r'"([^"]+)"', bloco)) == set(TERRITORIO["hosts"])
    assert 'return vazio(403, "Forbidden")' in java, "o resto da internet continua bloqueado"
    html = (SOIL / "web" / "index.html").read_text(encoding="utf-8")
    csp = re.search(r'Content-Security-Policy" content="([^"]+)"', html).group(1)
    conectar = next(p for p in csp.split(";") if p.strip().startswith("connect-src")).split()[1:]
    # no navegador a página também consulta as fontes meteorológicas (no APK elas vão pela ponte nativa)
    js = (SOIL / "web" / "meteorologia.js").read_text(encoding="utf-8")
    meteo = set(re.findall(r'"([^"]+)"', re.search(r"var HOSTS = \[([^\]]*)\]", js).group(1)))
    assert {urllib.parse.urlsplit(h).hostname for h in conectar if h.startswith("https://")} == set(
        TERRITORIO["hosts"]
    ) | meteo
    assert html.index("territorio.js") < html.index("relatorio.js") < html.index("app.js")


def test_url_arcgis_com_e_sem_raio():
    quil = T.url_fonte(T.POR_ID["quilombolas"], LAT, LON)
    assert "/query?geometry=-40.780000%2C-5.260000&" in quil
    assert "distance=10000&units=esriSRUnit_Meter" in quil and quil.endswith("returnGeometry=false&f=json")
    mun = T.url_fonte(T.POR_ID["municipio"], LAT, LON)
    assert "distance=" not in mun and "outFields=NMMunicipio%2CSGEstado%2CCDMunicipio" in mun


def test_car_precisa_da_uf_e_usa_a_camada_do_estado():
    assert T.url_fonte(T.POR_ID["car"], LAT, LON) is None
    u = T.url_fonte(T.POR_ID["car"], LAT, LON, "CE")
    assert "typeName=sicar%3Asicar_imoveis_ce&" in u
    assert "cql_filter=INTERSECTS(geo_area_imovel%2CPOINT(-40.780000%20-5.260000))" in u


def test_url_modis_usa_janela_recente_e_anos_completos():
    ndvi = T.url_fonte(T.POR_ID["ndvi"], LAT, LON, hoje=HOJE)
    # 11/12/2026 é o dia 345; 150 dias antes, 14/07/2026 (dia 195)
    assert "startDate=A2026195&endDate=A2026345" in ndvi
    assert "band=250m_16_days_NDVI" in ndvi and "kmAboveBelow=0&kmLeftRight=0" in ndvi
    npp = T.url_fonte(T.POR_ID["npp"], LAT, LON, hoje=HOJE)
    assert "startDate=A2022001&endDate=A2026001" in npp
    # o Terra (MOD13Q1, MOD17A3HGF) parou de observar em 1º/12/2026: as duas séries vêm do Aqua
    assert "/MYD13Q1/subset?" in ndvi and "/MYD17A3HGF/subset?" in npp


def test_url_soilgrids_pede_argila_ph_carbono_ate_1_metro():
    u = T.url_fonte(T.POR_ID["soilgrids"], LAT, LON)
    assert u.startswith("https://rest.isric.org/soilgrids/v2.0/properties/query?lon=-40.780000&lat=-5.260000")
    for p in ("property=clay", "property=phh2o", "property=soc", "depth=0-5cm", "depth=60-100cm", "value=mean"):
        assert p in u


# --------------------------------------------------------------- interpretação --
def test_interpreta_as_respostas_reais_do_ponto_de_teste():
    r = {i: T.interpretar(i, RESP[i]) for i in RESP}
    assert all(x["situacao"] == "ok" for x in r.values())
    assert r["municipio"]["dados"] == {"nome": "Crateús", "uf": "CE", "ibge": "2304103"}
    assert r["car"]["texto"].endswith("163,9 ha · 2 módulos fiscais · cadastro ativo.")
    assert r["quilombolas"]["alerta"] and r["quilombolas"]["texto"].startswith("1 num raio de 10 km: QUEIMADAS")
    assert r["mineracao"]["alerta"] and "MINÉRIO DE COBRE" in r["mineracao"]["texto"]
    assert r["embargos"]["texto"] == "Nada no ponto." and not r["embargos"]["alerta"]
    assert r["terras_indigenas"]["texto"] == "Nada num raio de 10 km."
    ped = r["pedologia"]["dados"]
    assert ped["simbolo"] == "PVe" and ped["codigo"] == "PV" and ped["componentes"] == ["PV", "LVA", "SX"]
    assert ped["ordem"] == "ARGISSOLO"
    geo = r["geologia"]["dados"]
    assert geo["litos"][0] == "gnaisse" and geo["sigla"] == "NP2NP3(G)tsq"
    sg = r["soilgrids"]["dados"]
    assert (
        20 < sg["argila_a"] < 30 < sg["argila_b"] < 40
        and sg["relacao"] == pytest.approx(sg["argila_b"] / sg["argila_a"])
    )
    assert sg["atende_b_textural"] is False and "não sugere B textural" in r["soilgrids"]["texto"]
    nd = r["ndvi"]["dados"]
    assert (
        nd["n"] == 7
        and 0.26 < nd["min"] <= nd["media"] <= nd["max"] < 0.38
        and nd["classe"] == "vegetação rala ou seca"
    )
    npp = r["npp"]["dados"]
    assert npp["anos"] == ["2022", "2023", "2024", "2025"]
    assert npp["ms_t_ha_ano"] == pytest.approx(npp["media_kgc_m2"] * 10 / 0.47)


def test_unidade_geologica_sem_litologia_termina_na_sigla():
    """Sem a litologia na carta, o rótulo não termina num travessão solto."""
    r = T.interpretar("geologia", {"features": [{"properties": {"nm_unidade": "Piauí", "letra_simb": "C2pi",
                                                                "nm_lito1": None}}]})
    assert r["texto"] == "No ponto: Piauí (C2pi)."


def test_lista_longa_e_limitada_a_cinco_itens():
    f = T.POR_ID["ucs"]
    resp = {
        "features": [
            {"attributes": {"nome_uc": f"UC {i}", "categoria": "APA", "grupo": "US", "esfera": "estadual",
                            "pl_manejo": "Não"}}
            for i in range(8)
        ]
    }
    r = T.interpretar("ucs", resp)
    assert r["n"] == 8 and len(r["itens"]) == 5
    assert r["texto"].endswith("UC 4 (APA, US, estadual; plano de manejo: Não) e mais 3.")
    assert r["alerta"] and f["atencao"]


# Quilombola com fase repetida, vazia, nula, numérica e feição sem atributos
FASES_VARIADAS = {
    "features": [
        {"attributes": {"nm_comunid": "A", "fase": "  Titulado  ", "esfera": "FEDERAL"}},
        {"attributes": {"nm_comunid": "A", "fase": "Titulado", "esfera": "FEDERAL"}},
        {"attributes": {"nm_comunid": "B", "fase": "   ", "esfera": "ESTADUAL"}},
        {"attributes": {"nm_comunid": "C", "fase": None, "esfera": None}},
        {"attributes": {"nm_comunid": "D", "fase": 3, "esfera": "FEDERAL"}},
        None,
    ]
}


def test_camadas_com_fase_devolvem_cada_feicao_com_a_fase():
    quil = T.interpretar("quilombolas", RESP["quilombolas"])
    assert quil["dados"] == {"feicoes": [{"rotulo": "QUEIMADAS (fase RTID, FEDERAL)", "fase": "RTID"}]}
    flo = T.interpretar("florestas_publicas", RESP["florestas_publicas"])
    assert flo["alerta"] and flo["n"] == 2 and flo["texto"].startswith("2 num raio de 10 km: PA XAVIER (TIPO A, PA,")
    assert flo["dados"]["feicoes"] == [
        {"rotulo": "PA XAVIER (TIPO A, PA, FEDERAL)", "fase": "TIPO A"},
        {"rotulo": "QUEIMADAS (TIPO A, TRQ, FEDERAL)", "fase": "TIPO A"},
    ]
    assert T.interpretar("ti_funai", RESP["ti_funai"])["dados"] == {"feicoes": []}
    assert "dados" not in T.interpretar("ucs", RESP["ucs"]), "camada sem fase não devolve feições"
    r = T.interpretar("quilombolas", FASES_VARIADAS)
    assert r["n"] == 5 and r["dados"]["feicoes"] == [
        {"rotulo": "A (fase Titulado, FEDERAL)", "fase": "Titulado"},
        {"rotulo": "B (fase —, ESTADUAL)", "fase": None},
        {"rotulo": "C (fase —, —)", "fase": None},
        {"rotulo": "D (fase 3, FEDERAL)", "fase": None},
        {"rotulo": "— (fase —, —)", "fase": None},
    ]
    # a lista de feições não é cortada em cinco: a triagem precisa ver todas
    muitas = {"features": [{"attributes": {"nm_comunid": f"Q{i}", "fase": "RTID", "esfera": "FEDERAL"}}
                           for i in range(7)]}
    assert len(T.interpretar("quilombolas", muitas)["dados"]["feicoes"]) == 7


def test_sigef_vem_do_wfs_do_incra():
    u = T.url_fonte(T.POR_ID["sigef"], LAT, LON)
    assert u.startswith("https://geoportal.incra.gov.br/geoserver/wfs?service=WFS&version=1.0.0&request=GetFeature")
    assert "typeName=geonode%3Asigef_geo&" in u
    assert "cql_filter=INTERSECTS(geometry%2CPOINT(-40.780000%20-5.260000))" in u
    assert "rt" not in T.POR_ID["sigef"]["campos"] and "nome_area" not in T.POR_ID["sigef"]["campos"]
    assert T.interpretar("sigef", RESP["sigef"])["texto"] == "Nada no ponto."
    # resposta real no ponto de controle (-5,414161, -40,919710), gravada em 18/12/2026
    parcela = json.loads((FIX / "sigef_controle.json").read_text(encoding="utf-8"))
    r = T.interpretar("sigef", parcela)
    assert r["itens"] == ["parcela 7a94373b-c0a9-4e7f-bde9-c28b00744541 · REGISTRADA · Particular · 1.358 ha · "
                          "matrícula 5973"]


def test_erros_viram_falha_sem_excecao():
    assert T.interpretar("ucs", {"error": {"code": 500, "message": "Erro\n interno"}})["texto"] == \
        "Sem resposta do serviço (Erro interno). Confira no mapa do ONR."
    assert T.interpretar("ucs", [])["situacao"] == "falhou"
    assert T.interpretar("ucs", {"x": 1})["situacao"] == "falhou"
    assert T.interpretar("soilgrids", {"properties": {"layers": []}})["situacao"] == "falhou"
    so_nulos = {"subset": [{"calendar_date": "2026-01-01", "data": [-3000]}]}
    sem = T.interpretar("ndvi", so_nulos)
    assert (sem["situacao"], sem["n"], sem["alerta"], sem["itens"]) == ("sem_dados", 0, False, [])
    assert sem["texto"].startswith("O serviço respondeu, mas não há valor neste pixel: nenhuma composição do período")
    assert T.interpretar("ndvi", {"subset": []})["texto"].startswith("Sem resposta do serviço (sem dados no pixel)")
    lev = T.montar(LAT, LON, [sem, T.falha("npp", "HTTP 502")], "2026-12-11T12:00:00Z")
    assert lev["falhas"] == 1, "só a falha conta como falha"


def test_levantar_consulta_o_car_com_a_uf_do_municipio_e_nunca_falha():
    buscar, pedidas = _buscar_fixo()
    lev = T.levantar(LAT, LON, buscar=buscar, hoje=HOJE)
    assert [r["id"] for r in lev["resultados"]] == [f["id"] for f in T.FONTES]
    assert lev["falhas"] == 0 and lev["alertas"] == 3
    assert lev["municipio"]["uf"] == "CE" and lev["pedologia"]["codigo"] == "PV"
    assert dict(pedidas)["ndvi"] == 80 and dict(pedidas)["municipio"] == TERRITORIO["tempo_limite_s"]
    assert T.resumo(lev) == (
        "Atenção: Territórios quilombolas (1); Florestas públicas (CNFP) (2); Processos minerários (1)."
    )
    assert "NDVI médio" in lev["biomassa"]["texto"] and "Agropecuária" in lev["biomassa"]["texto"]

    def fora_do_ar(url, limite):
        raise TimeoutError("sem rede")
    lev = T.levantar(LAT, LON, buscar=fora_do_ar, hoje=HOJE)
    assert lev["falhas"] == len(T.FONTES) and lev["alertas"] == 0
    car = next(r for r in lev["resultados"] if r["id"] == "car")
    assert "UF do ponto desconhecida" in car["texto"]
    assert lev["resultados"][0]["texto"] == "Sem resposta do serviço (tempo esgotado). Confira no mapa do ONR."
    # o mapa do ONR não tem NDVI, SoilGrids nem as cartas do IBGE: ali a saída é consultar de novo
    for r in lev["resultados"]:
        fora_do_onr = r["grupo"] in ("Meio físico", "Vegetação e biomassa")
        saida = "Consulte de novo mais tarde." if fora_do_onr else "Confira no mapa do ONR."
        assert r["texto"].endswith("). " + saida), r["id"]
    assert T.resumo(lev).endswith(f"{len(T.FONTES)} serviços sem resposta: consulte de novo mais tarde.")
    assert T.resumo({"resultados": [], "falhas": 1}).endswith(" 1 serviço sem resposta: consulte de novo mais tarde.")


def test_motivo_da_falha_em_palavras():
    """Quem lê o laudo não sabe o que é TimeoutError nem HTTPError; as palavras são as mesmas do app."""
    casos = [(TimeoutError("x"), "tempo esgotado"), (urllib.error.URLError(TimeoutError("x")), "tempo esgotado"),
             (urllib.error.HTTPError("http://x", 502, "x", None, None), "HTTP 502"),
             (urllib.error.URLError("x"), "falha de rede"), (ConnectionResetError("x"), "falha de rede"),
             (json.JSONDecodeError("x", "y", 0), "resposta que não se lê"), (KeyError("x"), "resposta que não se lê"),
             (RuntimeError("x"), "erro na consulta")]
    for erro, texto in casos:
        assert T.motivo_do_erro(erro) == texto, erro


def test_servidor_sobrecarregado_ou_rede_que_cai_ganham_um_segundo_pedido(monkeypatch):
    """A67, como no app: um só, 1,5 s depois, no tempo que resta; outras recusas e tempo esgotado não se repetem."""
    def pedir(respostas, gasto=0.0):
        """O que a consulta trouxe e, de cada pedido, a hora (s desde o primeiro) e o tempo-limite."""
        relogio, pedidos = [0.0], []

        def abrir(req, timeout, **_):
            pedidos.append((relogio[0], timeout))
            relogio[0] += gasto
            r = respostas[len(pedidos) - 1]
            if isinstance(r, Exception):
                raise r
            if r != 200:
                raise urllib.error.HTTPError(req.full_url, r, "x", None, io.BytesIO(b"recusa"))
            return io.BytesIO(b'"corpo"')

        def dormir(segundos):
            relogio[0] += segundos
        monkeypatch.setattr(T.urllib.request, "urlopen", abrir)
        monkeypatch.setattr(T, "time", types.SimpleNamespace(sleep=dormir, monotonic=lambda: relogio[0]))
        try:
            saida = T._buscar_http("https://servico/", 60)  # pylint: disable=protected-access
        except Exception as e:  # pylint: disable=broad-exception-caught  # o mesmo que levantar() faz
            saida = T.motivo_do_erro(e)
        return saida, pedidos

    for passageiro in (502, 503, 504, urllib.error.URLError("x"), ConnectionResetError("x")):
        assert pedir([passageiro, 200]) == ("corpo", [(0, 60), (1.5, 58.5)])
    assert pedir([503, 200], gasto=15) == ("corpo", [(0, 60), (16.5, 43.5)])
    assert pedir([503, 504, 200]) == ("HTTP 504", [(0, 60), (1.5, 58.5)])
    assert pedir([503, 200], gasto=59) == ("HTTP 503", [(0, 60)])
    for recusa in (400, 404, 429, 500):
        assert pedir([recusa, 200]) == (f"HTTP {recusa}", [(0, 60)])
    assert pedir([TimeoutError("x"), 200]) == ("tempo esgotado", [(0, 60)])
    # o SICAR só negocia a criptografia antiga: o segundo aperto de mão faz parte do mesmo pedido
    assert pedir([urllib.error.URLError(ssl.SSLError("x")), 200]) == ("corpo", [(0, 60), (0, 60)])


# ------------------------------------------------------------------ série do MODIS --
def _ornl(gravada, ruins, muda_desde=None):
    """O serviço de séries do ORNL como ele é (o mesmo de tests/js/_ornl.js): composição com defeito derruba o pedido
    que a inclui, e janela sem composição também volta como HTTP 400. A partir de muda_desde, HTTP 502."""
    pedidos = []

    def buscar(url, _limite):
        q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(url).query))
        ini, fim = (datetime.datetime.strptime(q[k], "A%Y%j").date().isoformat() for k in ("startDate", "endDate"))
        pedidos.append(f"{ini} a {fim}")
        ruim = next((d for d in sorted(ruins) if ini <= d <= fim), None)
        subset = [s for s in gravada["subset"] if ini <= s["calendar_date"] <= fim]
        if muda_desde and ini >= muda_desde:
            codigo, corpo = 502, "<title>Proxy Error</title>"
        elif ruim:
            codigo, corpo = 400, f"failed '…?modis_date={T.data_modis(datetime.date.fromisoformat(ruim))}&lat=-5.04'."
        elif not subset:
            codigo, corpo = 400, "No data available for time period"
        else:
            return {"subset": subset}
        raise urllib.error.HTTPError(url, codigo, "x", None, io.BytesIO(json.dumps(corpo).encode("utf-8")))
    return buscar, pedidos


def _casos_de_serie(n):
    """Janelas de 150 dias em 2026 e 2027, com até quatro composições com defeito e, às vezes, sem resposta no fim."""
    sorteio, casos = random.Random(20261225), []
    datas = [datetime.date(ano, 1, 1) + datetime.timedelta(days=d)
             for ano in (2025, 2026, 2027) for d in range(8, 365, 16)]
    gravada = {"subset": [{"calendar_date": d.isoformat(), "data": [sorteio.randint(2000, 9000)]} for d in datas]}
    for _ in range(n):
        hoje = datetime.date(2026, 6, 1) + datetime.timedelta(days=sorteio.randint(0, 560))
        dentro = [d.isoformat() for d in datas if hoje - datetime.timedelta(days=150) <= d <= hoje]
        ruins = sorted(sorteio.sample(dentro, sorteio.randint(0, 4)))
        muda = sorteio.choice(dentro) if sorteio.random() < 0.3 else None
        casos.append({"url": T.url_fonte(T.POR_ID["ndvi"], LAT, LON, None, hoje), "gravada": gravada, "ruins": ruins,
                      "muda_desde": muda, "dentro": dentro})
    return casos


def _serie(caso):
    buscar, pedidos = _ornl(caso["gravada"], caso["ruins"], caso["muda_desde"])
    try:
        r = T.interpretar("ndvi", T.buscar_serie(buscar, caso["url"], 60))
    except urllib.error.HTTPError as e:
        r = T.falha("ndvi", T.motivo_do_erro(e))
    return {"r": r, "pedidos": sorted(pedidos)}


def test_serie_do_modis_fica_sem_a_composicao_com_defeito_e_com_todas_as_outras():
    """Nenhuma composição boa se perde: ou está na série, ou num período que o texto declara sem resposta."""
    situacoes = set()
    for caso in _casos_de_serie(300):
        saida = _serie(caso)
        r, dados = saida["r"], saida["r"].get("dados") or {}
        assert len(saida["pedidos"]) == len(set(saida["pedidos"])) <= 15
        puladas, mudos = dados.get("puladas", []), dados.get("sem_resposta", [])
        situacoes.add((r["situacao"], bool(puladas), bool(mudos)))
        if r["situacao"] == "ok":
            assert set(puladas) <= set(caso["ruins"])
            boas = [d for d in caso["dentro"] if d not in puladas and not any(a <= d <= b for a, b in mudos)]
            assert dados["n"] == len(boas) and [dados["de"], dados["ate"]] == [boas[0], boas[-1]]
            assert r["texto"].count("composição de ") == len(puladas) and r["texto"].count("período de ") == len(mudos)
    assert {("ok", False, False), ("ok", True, False), ("ok", True, True), ("falhou", False, False)} <= situacoes


def test_levantar_refaz_a_serie_e_o_periodo_vazio_nao_e_falha():
    fixo, _ = _buscar_fixo()
    gravada = {"subset": RESP["ndvi"]["subset"]}
    com_defeito, pedidos = _ornl(gravada, ["2026-09-14"])
    lev = T.levantar(LAT, LON, hoje=HOJE, buscar=lambda u, t: com_defeito(u, t) if "MYD13Q1" in u else fixo(u, t))
    ndvi = next(r for r in lev["resultados"] if r["id"] == "ndvi")
    assert lev["falhas"] == 0 and ndvi["dados"]["n"] == 6 and len(pedidos) == 3
    assert ndvi["texto"].endswith(" Ficou de fora, por falha do serviço: composição de 14/09/2026.")
    # nenhuma composição lida e uma parte sem resposta: é falha, não "sem composição no período"
    mudo, _ = _ornl(gravada, ["2026-07-28"], "2026-07-29")
    with pytest.raises(urllib.error.HTTPError, match="502"):
        T.buscar_serie(mudo, T.url_fonte(T.POR_ID["ndvi"], LAT, LON, None, HOJE), 60)
    vazio, _ = _ornl({"subset": []}, [])
    r = T.interpretar("ndvi", T.buscar_serie(vazio, T.url_fonte(T.POR_ID["ndvi"], LAT, LON, None, HOJE), 60))
    assert (r["situacao"], r["texto"]) == \
        ("sem_dados", "O serviço respondeu, mas não há composição do satélite no período consultado.")


def test_as_partes_de_uma_serie_ficam_com_o_que_resta_de_120_s(monkeypatch):
    """A68, com o relógio parado: em Python as partes são pedidas uma depois da outra."""
    gravada, url = {"subset": RESP["ndvi"]["subset"]}, T.url_fonte(T.POR_ID["ndvi"], LAT, LON, None, HOJE)
    agora, limites = [1000.0], []
    monkeypatch.setattr(T.time, "monotonic", lambda: agora[0])

    def com_espera(esperas):
        servico, _ = _ornl(gravada, ["2026-09-14"])
        limites.clear()

        def buscar(u, limite):
            limites.append(limite)
            agora[0] += esperas[len(limites) - 1]
            return servico(u, limite)
        T.buscar_serie(buscar, url, 80)
        return list(limites)
    assert com_espera([70, 45, 0]) == [80, 50, 5]
    assert com_espera([15, 10, 0]) == [80, 80, 80]
    assert com_espera([70, 60, 0]) == [80, 50, 1], "sem tempo, o último pedido leva o mínimo de 1 s"
    assert [T.POR_ID[k]["tempo_limite_s"] for k in ("ndvi", "npp")] == [80, 80]


# --------------------------------------------------------- cruzamento e inferência --
def test_cruzamento_com_o_mapa_de_solos():
    ped = T.interpretar("pedologia", RESP["pedologia"])["dados"]
    assert T.cruzar_pedologia(ped, "PV")["concordancia"] == "classe"
    assert T.cruzar_pedologia(ped, "LVA")["concordancia"] == "componente"
    assert T.cruzar_pedologia(ped, "PVA")["concordancia"] == "ordem"
    c = T.cruzar_pedologia(ped, "RQ")
    assert c["concordancia"] == "diverge" and "inclusões" in c["texto"] and "(associação com LVA, SX)" in c["texto"]
    urbana = T.unidade_pedologica({"legenda": "Área Urbana"})
    assert T.cruzar_pedologia(urbana, "PV")["concordancia"] == "sem_solo"
    assert T.cruzar_pedologia(None, "PV") is None


def test_mineralogia_junta_cor_classe_mapa_e_rocha():
    ped = T.interpretar("pedologia", RESP["pedologia"])["dados"]
    geo = T.interpretar("geologia", RESP["geologia"])["dados"]
    m = T.mineralogia("LVA", ped, geo, "Hematita domina.")
    bases = [i["base"] for i in m["itens"]]
    assert bases[0].startswith("Cor da amostra") and bases[1] == "Classe indicada pelo app (LVA)"
    assert bases[2] == "Unidade do mapa do IBGE (PVe)" and bases[3].startswith("Rocha de origem: gnaisse")
    assert "feldspatos" in m["itens"][3]["texto"] and "difratometria" in m["nota"]
    # a mesma classe no app e no mapa não se repete
    assert len(T.mineralogia("PV", ped, None)["itens"]) == 1
    sem_regra = T.mineralogia("XX", None, {"litos": ["rocha desconhecida"]})
    assert "não tem regra" in sem_regra["itens"][0]["texto"]
    assert T.mineralogia("XX", None, None) is None
    for r in T.MINERALOGIA["rochas"]:
        re.compile(r["padrao"])
    for cod in T.MINERALOGIA["classes"]:
        assert cod in T.CLASSES


# ------------------------------------------------------------------------ terreno --
def _geo(lado=41, mpp=30.0):
    return {"lado": lado, "mpp": mpp, "c": lado // 2}


def _plano(geo, leste=0.0, norte=0.0, base=300.0):
    """Altitude de um plano: sobe `leste` m/m para leste e `norte` m/m para norte (linha 0 é o norte)."""
    lado, mpp = geo["lado"], geo["mpp"]
    return [base + leste * j * mpp + norte * (lado - 1 - i) * mpp for i in range(lado) for j in range(lado)]


def test_declive_de_um_plano_inclinado():
    geo = _geo()
    t = T.terreno(_plano(geo, leste=0.05), geo)
    assert t["declive_ponto_pct"] == pytest.approx(5.0) and t["declive_medio_pct"] == pytest.approx(5.0)
    assert t["classe_relevo"] == "suave ondulado" and t["orientacao"] == "vertente voltada para oeste"
    assert t["tpi_m"] == pytest.approx(0, abs=1e-9) and t["posicao"] == "encosta"
    t = T.terreno(_plano(geo, norte=0.3), geo)
    assert t["declive_ponto_pct"] == pytest.approx(30.0) and t["classe_relevo"] == "forte ondulado"
    assert t["orientacao"] == "vertente voltada para sul"
    t = T.terreno(_plano(geo), geo)
    assert t["declive_ponto_pct"] == 0 and t["classe_relevo"] == "plano" and t["posicao"] == "área plana"
    assert t["orientacao"].startswith("sem orientação")
    assert T.terreno(_plano(geo, base=1172.4), geo)["texto"].startswith("Altitude de 1.172 m. Declive")


def test_topo_e_baixada_pela_posicao_topografica():
    geo = _geo()
    c, lado, mpp = geo["c"], geo["lado"], geo["mpp"]
    cone = [500 - 0.2 * mpp * math.hypot(i - c, j - c) for i in range(lado) for j in range(lado)]
    assert T.terreno(cone, geo)["posicao"].startswith("topo")
    vale = [300 + 0.2 * mpp * math.hypot(i - c, j - c) for i in range(lado) for j in range(lado)]
    t = T.terreno(vale, geo)
    assert t["posicao"].startswith("baixada") and "Gleissolos" in t["texto"]


def test_classes_de_relevo_e_curvas_de_nivel():
    assert [T.classe_relevo(x)["classe"] for x in (0, 2.99, 3, 8, 19.9, 45, 75, 200)] == \
        ["plano", "plano", "suave ondulado", "ondulado", "ondulado", "montanhoso", "escarpado", "escarpado"]
    assert [T.intervalo_curvas(a) for a in (0, 10, 60, 145, 1000, 10000)] == [1, 1, 5, 20, 100, 500]


def test_geometria_dos_tiles_cobre_a_janela():
    geo = T.tiles_terreno(LAT, LON)
    assert geo["z"] == 12 and geo["lado"] % 2 == 1 and 30 < geo["mpp"] < 40
    assert geo["lado"] * geo["mpp"] >= 2 * T.MAPAS["terreno"]["raio_m"]
    cobertos = {(t["x"], t["y"]) for t in geo["tiles"]}
    for gx in (geo["x0"], geo["x0"] + geo["lado"] - 1):
        for gy in (geo["y0"], geo["y0"] + geo["lado"] - 1):
            assert (gx // 256, gy // 256) in cobertos
    assert geo["tiles"][0]["url"].startswith("https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/")


def test_grade_decodifica_terrarium():
    geo = {"x0": 250, "y0": 250, "lado": 12, "c": 6, "mpp": 30.0}
    tiles = {}
    for tx in (0, 1):
        for ty in (0, 1):
            px = bytearray(256 * 256 * 4)
            for k in range(256 * 256):
                e = 300 + tx * 10 + ty * 100 + (k % 256) / 256 + 0.5     # altitude conhecida por tile
                v = e + 32768
                r, g = divmod(int(v), 256)
                px[4 * k:4 * k + 4] = bytes([r, g, int(round((v - int(v)) * 256)), 255])
            tiles[f"{tx}/{ty}"] = bytes(px)
    g = T.grade_terreno(geo, tiles)
    assert len(g) == 144
    assert g[0] == pytest.approx(300 + 250 / 256 + 0.5, abs=1 / 256)        # tile 0/0, x = 250
    assert g[11] == pytest.approx(310 + 5 / 256 + 0.5, abs=1 / 256)          # tile 1/0, x = 261 → 5
    assert g[-1] == pytest.approx(410 + 5 / 256 + 0.5, abs=1 / 256)          # tile 1/1
    assert T.grade_terreno(geo, {"0/0": tiles["0/0"]}) is None


def test_imagens_do_terreno_marcam_o_ponto():
    geo = _geo(31)
    grade = _plano(geo, leste=0.12)
    for modo in ("topografia", "declive"):
        px = T.imagem_terreno(grade, geo, modo)
        assert len(px) == 31 * 31 * 4
        c = (15 * 31 + 15) * 4
        assert px[c:c + 4] == [200, 0, 0, 255]
    dec = T.imagem_terreno(grade, geo, "declive")
    k = (2 * 31 + 2) * 4                     # longe da borda, onde o gradiente repete a última linha
    assert dec[k:k + 3] == T.classe_relevo(12)["cor"]


# --------------------------------------------------------------------------- mapas --
def test_urls_dos_mapas_wms_e_legenda():
    m = T.MAPAS["wms"][0]
    u = T.url_mapa(m, LAT, LON)
    assert "LAYERS=BDIA%3Agpc_pedo" in u and "WIDTH=512&HEIGHT=512" in u and "FORMAT=image%2Fpng" in u
    bbox = urllib.parse.parse_qs(urllib.parse.urlsplit(u).query)["BBOX"][0].split(",")
    x1, y1, x2, y2 = map(float, bbox)
    assert y2 - y1 == pytest.approx(0.2) and (x2 - x1) * math.cos(math.radians(LAT)) == pytest.approx(0.2, abs=1e-5)
    assert "REQUEST=GetLegendGraphic" in T.url_legenda(m, LAT, LON)


def test_recorta_so_a_ultima_secao_da_legenda():
    im = Image.open(FIX / "legenda_pedologia.png").convert("RGBA")
    px, (larg, alt) = list(im.tobytes()), im.size
    y0 = T.inicio_ultima_secao(px, larg, alt)
    assert 0 < y0 < alt
    # na seção recortada há quatro classes: Argissolo Vermelho, Planossolo Háplico, Área Urbana e água
    blocos, dentro = 0, False                # quadradinhos de cor na coluna x = 6
    for y in range(y0, alt):
        i = (y * larg + 6) * 4
        tinta = min(px[i:i + 3]) <= 245
        blocos += tinta and not dentro
        dentro = tinta
    assert blocos == 4
    assert 100 < T.largura_util(px, larg, alt, y0) <= larg
    assert T.inicio_ultima_secao([255] * (40 * 40 * 4), 40, 40) == -1


# ------------------------------------------------------------- paridade com o JS --
@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    pontos = [{"lat": LAT, "lon": LON, "uf": "CE"}, {"lat": -15.7801, "lon": -47.9292, "uf": None},
              {"lat": -29.123456, "lon": -51.000001, "uf": "RS"}]
    numeros = [0, 0.05, 0.15, 1.005, 2.5, -2.5, 12.345, 163.8851, 1e6 + 0.45, -0.004]
    valores = [None, True, 0, 7, 2.0, 1.25, " x  y ", "", 2304103, -3.75, "muito fraco : até 50m", "NP3m ; 100m, 20m."]
    ped = T.interpretar("pedologia", RESP["pedologia"])["dados"]
    geo = T.interpretar("geologia", RESP["geologia"])["dados"]
    extremos = [
        ["ucs", {"error": {"message": "falhou\tfeio"}}],
        ["ucs", {"error": "texto"}],
        ["ucs", {"features": None}],
        ["npp", {"subset": [{"calendar_date": "2025-01-01", "data": [40000]}]}],
        ["npp", {"subset": [{"calendar_date": "2025-01-01", "data": [5000]}]}],
        ["npp", {"subset": [{"calendar_date": "2025-01-01", "data": [-1000]}]}],
        ["npp", {"subset": [{"calendar_date": "2024-01-01", "data": [32762]},
                            {"calendar_date": "2025-01-01", "data": [32766]}]}],
        ["npp", {"subset": [{"calendar_date": "2025-01-01", "data": [32767]}]}],
        ["ndvi", {"subset": [{"calendar_date": "2025-01-01", "data": [-3000]}]}],
        ["ndvi", {"subset": []}],
        ["soilgrids", {"properties": {"layers": [{"name": "clay", "unit_measure": {"d_factor": 10},
                                                  "depths": [{"label": "0-5cm", "values": {"mean": None}}]}]}}],
        [
            "soilgrids",
            {
                "properties": {
                    "layers": [
                        {
                            "name": "phh2o",
                            "unit_measure": {"d_factor": 10},
                            "depths": [{"label": l, "values": {"mean": 55}} for l in ("0-5cm", "5-15cm", "15-30cm")],
                        }
                    ]
                }
            },
        ],
        [
            "ucs",
            {
                "features": [
                    {"attributes": {"NMUnidadeConservacao": f"UC {i}", "TPUnidadeConservacao": None, "DSDominio": 1.5}}
                    for i in range(7)
                ]
            },
        ],
        [
            "car",
            {
                "features": [
                    {"properties": {"cod_imovel": " CE-1  X ", "status_imovel": "SU", "tipo_imovel": "AST",
                                    "area": 12.5, "m_fiscal": None, "dat_criacao": "2020-01-02T03:04:05Z"}},
                    {"properties": {"cod_imovel": "CE-1 X", "status_imovel": "AT"}},
                    {"properties": {"cod_imovel": None, "area": 3}},
                    {"properties": {"cod_imovel": 2304103, "status_imovel": "", "tipo_imovel": "PCT", "area": "7",
                                    "m_fiscal": True, "dat_criacao": "sem data"}},
                ]
            },
        ],
        ["car", {"features": []}],
        ["quilombolas", FASES_VARIADAS],
        ["ti_funai", {"features": [
            {"attributes": {"terrai_nom": "Tapeba", "fase_ti": "Regularizada",
                            "modalidade": "Tradicionalmente ocupada"}},
            {"attributes": {"terrai_nom": "X", "fase_ti": "\u00a0Homologada\u2003 ", "modalidade": None}}]}],
        ["florestas_publicas", {"features": [
            {"attributes": {"nome": "GLEBA Y", "tipo": "TIPO B", "categoria": "SEM DESTINACAO",
                            "governo": "ESTADUAL"}}]}],
        ["sigef", json.loads((FIX / "sigef_controle.json").read_text(encoding="utf-8"))],
    ]
    cruzar = [[ped, c] for c in ("PV", "LVA", "PVA", "RQ", "LV")] + [
        [T.unidade_pedologica({"legenda": "Área Urbana"}), "PV"]
    ]
    mineral = [
        ["LVA", ped, geo, "Hematita."],
        ["PV", ped, None, None],
        ["XX", None, {"litos": ["basalto", "diabásio"]}, None],
        ["XX", None, None, None],
    ]
    grades = []
    for lado, f in ((21, lambda i, j: 300 + 7 * math.sin(i / 3) * math.cos(j / 4) + 0.37 * j),
                    (25, lambda i, j: 500 - 1.3 * math.hypot(i - 12, j - 12)),
                    (15, lambda i, j: 100.0)):
        g = {"lado": lado, "mpp": 31.7, "c": lado // 2}
        grades.append({"geo": g, "grade": [f(i, j) for i in range(lado) for j in range(lado)]})
    relevos = json.loads((FIX / "relevo_blocos.json").read_text(encoding="utf-8"))["blocos"]
    series = _casos_de_serie(80)
    im = Image.open(FIX / "legenda_pedologia.png").convert("RGBA")
    entrada = {"hoje": "2026-12-11", "pontos": pontos, "numeros": numeros, "valores": valores, "respostas": RESP,
               "extremos": extremos, "cruzar": cruzar, "mineralogia": mineral, "grades": grades, "relevos": relevos,
               "series": series,
               "legenda": {"px": list(im.tobytes()), "larg": im.size[0], "alt": im.size[1]}}
    arq = tmp_path / "entrada.json"
    arq.write_text(json.dumps(entrada, ensure_ascii=False), encoding="utf-8")
    r = subprocess.run([NODE, str(SOIL / "tests" / "territorio_paridade.js"), str(arq)], capture_output=True, text=True,
                       timeout=120, cwd=SOIL, check=False)
    assert r.returncode == 0, r.stderr[-3000:]
    js = json.loads(r.stdout)

    assert js["fmt"] == [[T.fmt(x, 0), T.fmt(x, 1), T.fmt(x, 2)] for x in numeros]
    assert js["texto_valor"] == [T.texto_valor(v) for v in valores]
    assert js["consultas"] == [T.consultas(p["lat"], p["lon"], p["uf"], HOJE) for p in pontos]
    assert js["mapas"] == [
        [[T.url_mapa(m, p["lat"], p["lon"]), T.url_legenda(m, p["lat"], p["lon"])] for m in T.MAPAS["wms"]]
        for p in pontos
    ]
    py_int = [T.interpretar(i, RESP[i]) for i in RESP]
    assert _aprox(js["interpretar"], py_int)
    assert _aprox(js["extremos"], [T.interpretar(i, x) for i, x in extremos])
    assert _aprox(js["series"], [_serie(c) for c in series])
    assert js["cruzar"] == [T.cruzar_pedologia(u, c) for u, c in cruzar]
    assert js["mineralogia"] == [T.mineralogia(*m) for m in mineral]
    for gj, g in zip(js["terreno"], grades):
        assert _aprox(gj["terreno"], T.terreno(g["grade"], g["geo"]))
        assert gj["topografia"] == T.imagem_terreno(g["grade"], g["geo"], "topografia")
        assert gj["declive"] == T.imagem_terreno(g["grade"], g["geo"], "declive")
    assert js["relevo"] == [T.corrigir_relevo(b["alturas"], b["lado"]) for b in relevos]
    assert [r["trocadas"] > 0 for r in js["relevo"]] == [b["tipo"] != "paredao" for b in relevos]
    assert _aprox(js["terreno_trocado"], [T.terreno(grades[0]["grade"], grades[0]["geo"], n) for n in (1, 7)])
    assert _aprox(js["tiles"], [T.tiles_terreno(p["lat"], p["lon"]) for p in pontos])
    y0 = T.inicio_ultima_secao(entrada["legenda"]["px"], im.size[0], im.size[1])
    assert js["legenda"] == y0 and js["largura_legenda"] == T.largura_util(
        entrada["legenda"]["px"], im.size[0], im.size[1], y0
    )
    lev = T.montar(LAT, LON, py_int, "2026-12-11T12:00:00Z")
    assert _aprox(js["montar"], lev)
    assert js["resumo"] == T.resumo(lev)


def _aprox(a, b, tol=1e-9):
    """Igualdade estrutural; números com tolerância relativa (log, tan e atan2 podem diferir no último bit)."""
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_aprox(a[k], b[k], tol) for k in a)
    if isinstance(a, list) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(_aprox(x, y, tol) for x, y in zip(a, b))
    if (
        isinstance(a, (int, float))
        and isinstance(b, (int, float))
        and not isinstance(a, bool)
        and not isinstance(b, bool)
    ):
        return math.isclose(a, b, rel_tol=tol, abs_tol=tol)
    if a != b:
        print("diferente:", repr(a)[:300], "!=", repr(b)[:300])
    return a == b


def test_laudo_markdown_traz_mineralogia_e_levantamento():
    rgb = np.full((40, 50, 3), (150, 70, 40), np.uint8)
    res = analisar_pixels(rgb, LAT, LON, "seco", "media", simulacoes=50)
    sem = gerar_laudo(res)
    assert "## Mineralogia provável" in sem and "difratometria" in sem and "## Levantamento automático" not in sem
    buscar, _ = _buscar_fixo()
    lev = T.levantar(LAT, LON, buscar=buscar, hoje=HOJE)
    geo = _geo()
    md = gerar_laudo(res, territorio={"lev": lev, "terreno": T.terreno(_plano(geo, leste=0.05), geo)})
    for trecho in (
        "## Levantamento automático do ponto",
        "Crateús – CE (IBGE 2304103)",
        "| **Territórios quilombolas** |",
        "Rocha de origem: gnaisse",
        "**Relevo:** Altitude",
        "**Vegetação e biomassa:**",
        "mapa.onr.org.br",
    ):
        assert trecho in md, trecho


def test_laudo_markdown_identifica_o_autor_e_segue_embrapa_ibge_e_abnt():
    """As mesmas regras do laudo em PDF do app: autor e ORCID no topo, nomenclatura do SiBCS (Embrapa), granulometria em
    g/kg, coordenadas com o sistema geodésico (IBGE), citações autor-data e referências no formato da ABNT (NBR 6023).
    """
    rgb = np.full((40, 50, 3), (150, 70, 40), np.uint8)
    res = analisar_pixels(rgb, LAT, LON, "seco", "media", simulacoes=50)
    md = gerar_laudo(
        res, recomendar(res, res["culturas"][0]["nome"]), "P01-Bw", data=datetime.datetime(2026, 12, 11, 9, 30)
    )
    linhas = md.split("\n")
    assert linhas[0] == "# Laudo de triagem de solo – GeoMaker Solo"
    assert linhas[1] == ("**Autor do método e do aplicativo:** Prof. Marcelo Claro · "
                         "ORCID [0000-0001-8996-2887](https://orcid.org/0000-0001-8996-2887)")
    assert f"*Gerado em 11/12/2026 09:30 · {AUTOR['app']} {AUTOR['versao']} · motor " in linhas[2]
    # Embrapa (SiBCS): classe em maiúsculas com o símbolo; granulometria e matéria orgânica em g/kg;
    # confirmação em laboratório
    top = res["classes"][0]
    assert f"- **{top['nome'].upper()} ({top['codigo']})** – " in md and f"**{top['nome']} (" not in md
    assert re.search(r"- Argila: \d+ g/kg \(faixa \d+–\d+ g/kg\)", md) and re.search(
        r"- Silte: \d+ g/kg · Areia: \d+ g/kg", md
    )
    assert re.search(r"- Matéria orgânica: \d+–\d+ g/kg", md)
    assert "(Santos *et al.*, 2025)" in md and "(Teixeira *et al.*, 2017)" in md
    # o que a chance quer dizer: ordem, acerto medido nos perfis de teste e o que mais ajudaria
    des, ordem = res["desempenho"], res["ordens"][0]
    assert f"- Ordem (1º nível): {ordem['ordem']} – {100 * ordem['prob']:.0f}%" in md
    assert f"acertou a classe em {100 * des['top1']:.0f}% e a ordem em {100 * des['ordem']:.0f}%" in md
    mais_util = next(p["pedido"] for p in PERGUNTAS if p["id"] == des["proximas"][0]["evidencia"])
    assert "(Embrapa Solos, 2026)" in md and f"O que mais ajuda agora é informar {mais_util}." in md
    assert "- Não respondido no campo: profundidade até a rocha, drenagem, " in md
    assert ("- Cor do celular: sem folha branca na foto; erro considerado de 7,5 por canal CIELAB "
            "(Li *et al.*, 2025)") in md
    assert "faixas típicas" not in md.lower()
    assert "Projeto independente, sem vínculo com a Embrapa." in md
    # IBGE: coordenadas em graus decimais e em graus, minutos e segundos, com hemisfério e sistema geodésico
    assert "- Coordenadas: -5,26000°, -40,78000° (5°15'36,0\" S, 40°46'48,0\" W; WGS 84" in md
    # ABNT: como citar e referências em ordem alfabética, título em destaque e "et al." em itálico
    assert "## Como citar" in md
    assert ("CLARO, M. **GeoMaker Solo**: triagem de solos por imagem segundo os critérios de cor do SiBCS. "
            f"Versão {AUTOR['versao']}. GeoMaker, 2026.") in md and "Acesso em: 11 dez. 2026." in md
    refs = md.split("## Referências\n")[1].split("\n---")[0].strip().split("\n\n")
    assert refs == sorted(refs, key=lambda r: r.replace("*", "").upper()) and len(refs) >= 5
    assert (
        "SANTOS, H. G. dos *et al.* **Sistema brasileiro de classificação de solos**. 6. ed. rev. e ampl. Brasília, "
        "DF: Embrapa, 2025. Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/handle/doc/1176834. "
        "Acesso em: 11 dez. 2026."
        in refs
    )
    assert any(
        r.startswith("SOUSA, D. M. G. de; LOBATO, E. (ed.). **Cerrado**") for r in refs
    ), "a correção cita a sua fonte"
    sem_correcao = gerar_laudo(res)
    assert "SOUSA, D. M. G." not in sem_correcao, "só entra na lista o que o texto citou"
    assert linhas[-1] == f"{AUTOR['app']} · {AUTOR['autor']} · ORCID {AUTOR['orcid']} · WhatsApp {AUTOR['whatsapp']}"
