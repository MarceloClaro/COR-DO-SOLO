"""Triagem para crédito rural (geomaker_solo/agro.py e web/agro.js).

Especificação: docs/AGROTERRITORIAL_ESPEC.md. Os testes do app (tests/js/agro.test.js) seguem as seções da
especificação; aqui ficam os mesmos casos centrais no Python, a tabela oficial de água disponível do MAPA
(tests/agro/zarc_ad_mapa.json, 5.151 linhas) e a paridade com o JavaScript: os mesmos casos, inclusive os inválidos,
rodam nos dois lados e as saídas e as mensagens de erro precisam coincidir.

    cd SOIL && python -m pytest -q tests/test_agro.py
"""
import copy
import json
import math
import pathlib
import re
import shutil
import subprocess

import pytest

from geomaker_solo import agro as A
from geomaker_solo import territorio as T
from geomaker_solo.dados import AGRO as REG

SOIL = pathlib.Path(__file__).resolve().parents[1]
RESP = json.loads((SOIL / "tests" / "territorio" / "respostas.json").read_text(encoding="utf-8"))
ORACULO = json.loads((SOIL / "tests" / "agro" / "zarc_ad_mapa.json").read_text(encoding="utf-8"))
NODE = shutil.which("node")
APROVADO = re.compile(r"aprovad[oa]", re.IGNORECASE)
HOJE = "2026-12-13"
CAR = RESP["car"]["features"][0]["properties"]
CODIGO_CAR = "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"
PROJETO = {
    "taxa": 0.1,
    "periodos": [
        {"receita": 0, "custo": 0, "investimento": 1000, "liberacao": 800, "servico_divida": 0},
        {"receita": 900, "custo": 300, "investimento": 0, "liberacao": 0, "servico_divida": 500},
        {"receita": 900, "custo": 300, "investimento": 0, "liberacao": 0, "servico_divida": 400},
    ],
}
LINHA = {"id": "x", "estado": "ATENDIDO_DOCUMENTADO", "evidencias": ["ev-1"], "conferido": True, "base": "item",
         "justificativa": ""}


def _lev(respostas, quando="2026-12-11T12:00:00Z"):
    """Levantamento do ponto a partir de respostas (reais ou sintéticas), como o app monta."""
    return T.montar(-5.26, -40.78, [T.interpretar(i, r) for i, r in respostas.items()], quando)


def _camada_guardada(lev, consulta_em="2026-10-01T12:00:00Z"):
    """Camadas que ficaram da consulta anterior, sem resposta do serviço na nova (GeoTerritorio.completarCamadas)."""
    return {**lev, "resultados": [{**r, "consulta_em": consulta_em} for r in lev["resultados"]]}


def _arcgis(atributos):
    return {"features": [{"attributes": a} for a in atributos]}


def _wfs(props):
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": None, "properties": p}
                                                      for p in props]}


def _car(**extra):
    return {**CAR, **extra}


def _req(ident):
    for p in REG["perfis"]:
        for r in p["requisitos"]:
            if r["id"] == ident:
                return r
    raise KeyError(ident)


def _dossie(**extra):
    d = {"id": "dossie-teste", "perfil": "pronaf_2026_2027",
         "operacao": {"data": "2026-12-13", "recursos": "controlados", "finalidade": "custeio", "modulos_fiscais": None,
                      "coletivo": None},
         "levantamento": _lev({"car": RESP["car"], "ucs": _arcgis([]), "ti_funai": RESP["ti_funai"],
                               "quilombolas": _arcgis([]), "embargos": RESP["embargos"],
                               "florestas_publicas": RESP["florestas_publicas"]}),
         "perfil_revisado_em": None, "evidencias": [], "requisitos": {}, "extras": []}
    d.update(extra)
    return d


def _tudo_atendido(d):
    ids = [l["id"] for l in A.avaliar_dossie(d, REG, HOJE)["linhas"]]
    d["evidencias"] = [{"id": "ev-aaaaaaaaaaaa", "tipo": "car_demonstrativo", "sha256": "a" * 64, "bytes": 10,
                        "anexado_em": "2026-12-13T10:00:00Z"}]
    for ident in ids:
        d["requisitos"][ident] = {"estado": "ATENDIDO_DOCUMENTADO", "evidencias": ["ev-aaaaaaaaaaaa"],
                                  "conferido_em": "2026-12-13T10:00:00Z", "justificativa": ""}
    return d


# ------------------------------------------------------------------ 4.1 a 4.6 --
def test_estados_situacoes_e_rotulos():
    assert A.ESTADOS == ["ATENDIDO_DOCUMENTADO", "PENDENTE", "NAO_ATENDIDO", "INDICIO_REVISAR",
                         "NAO_APLICAVEL_JUSTIFICADO", "FONTE_INDISPONIVEL", "CONFLITO"]
    assert A.SITUACOES == ["DOSSIE_EM_PREPARACAO", "PENDENCIAS_PARA_ANALISE", "APTO_PARA_ENCAMINHAMENTO_A_REVISAO",
                           "ESTUDO_LIVRE"]
    for e in A.ESTADOS + A.SITUACOES:
        assert A.ROTULOS[e] and not APROVADO.search(A.ROTULOS[e])


@pytest.mark.parametrize("mf, coletivo, inicio, faixa", [(4, False, "2028-01-03", "ate_4"),
                                                         (4.01, False, "2027-07-01", "4_a_15"),
                                                         (15, False, "2027-07-01", "4_a_15"),
                                                         (15.01, False, "2027-01-04", "acima_15"),
                                                         (20, True, "2028-01-03", "coletivo")])
def test_supressao_faixas(mf, coletivo, inicio, faixa):
    r = A.supressao("2026-12-13", mf, {"coletivo": coletivo, "escopo": "controlados"})
    assert (r["inicio"], r["faixa"]) == (inicio, faixa)


def test_supressao_marco_e_escopo():
    assert A.supressao("2027-01-03", 16, {"escopo": "controlados"})["situacao"] == "MARCO_FUTURO_REVISAR"
    assert A.supressao("2027-01-04", 16, {"escopo": "controlados"})["situacao"] == "MARCO_ATINGIDO_REVISAR"
    assert A.supressao("2027-01-04", 16, {"escopo": "direcionados"})["situacao"] == "MARCO_ATINGIDO_REVISAR"
    assert A.supressao("2027-01-04", 16)["situacao"] == "ESCOPO_REVISAR"
    assert A.supressao("2027-01-04", 16, {"escopo": "outros"})["situacao"] == "ESCOPO_REVISAR"
    assert "não autoriza supressão" in A.supressao("2027-01-04", 16)["nota"]
    for args in [("2026-12-13", 0), ("2026-12-13", True), ("2026-12-13", "4"), ("2026-02-30", 4), ("13/12/2026", 4)]:
        with pytest.raises(ValueError):
            A.supressao(*args)
    with pytest.raises(ValueError):
        A.supressao("2026-12-13", 4, {"coletivo": "sim"})
    with pytest.raises(ValueError):
        A.supressao("2026-12-13", 4, {"escopo": "livres"})


def test_granulometria_e_folga_do_ponto_flutuante():
    assert A.granulometria(50, 30, 20, {"metodo": "pipeta"})["situacao"] == "OK"
    assert A.granulometria(50, 30, 20)["situacao"] == "PENDENTE_METODO"
    assert A.granulometria(50, 30, 20, {"metodo": " \u00a0\ufeff"})["metodo"] == "PENDENTE", "o trim do JavaScript"
    assert A.granulometria(50, 30, 21, {"metodo": "x"})["fechamento"] == "FECHAMENTO_OK"
    assert A.granulometria(50, 30, 21.01, {"metodo": "x"})["fechamento"] == "REVISAR_FECHAMENTO"
    assert 0.1 + 64.1 + 35.8 != 100, "premissa: em ponto flutuante, essa soma dá 99,99999999999999"
    assert A.granulometria(0.1, 64.1, 35.8, {"tolerancia": 0, "metodo": "x"})["fechamento"] == "FECHAMENTO_OK"
    for args in [(-1, 30, 71), (101, 0, 0), (50, None, 50), (50, True, 50)]:
        with pytest.raises(ValueError):
            A.granulometria(*args)


def test_tipo_de_solo_do_zarc():
    casos = [(80, 9.99, None), (80, 10, 1), (30, 14.99, 1), (65, 15, 1), (64.9, 15, 2), (30, 34.99, 2), (30, 35, 3),
             (0, 100, 3)]
    for areia, argila, tipo in casos:
        assert A.zarc_tipo_solo(areia, argila)["tipo"] == tipo, (areia, argila)
    assert "abaixo de 10%" in A.zarc_tipo_solo(80, 9.99)["motivo"]
    with pytest.raises(ValueError):
        A.zarc_tipo_solo(70, 31)


def test_agua_disponivel_as_5151_linhas_da_calculadora_oficial_do_mapa():
    assert ORACULO["sha256"] == "a72f2e0da3b7e08cf747f2bac4c923431e66e102cb53b410c3d45063a3a28079"
    assert len(ORACULO["linhas"]) == 5151
    assert ORACULO["faixas"] == A.FAIXAS_AD
    erradas = [l for l in ORACULO["linhas"] if [A.zarc_ad(*l[:3])[k] for k in ("ad", "classe")] != l[3:]]
    assert not erradas, erradas[:5]


def test_agua_disponivel_exige_soma_100_sem_renormalizar():
    r = A.zarc_ad(40, 20, 39)
    assert r["ad"] is None and r["classe"] is None and "99%" in r["motivo"]
    assert A.zarc_ad(0.1, 64.1, 35.8)["ad"] is not None, "diferença de ponto flutuante abaixo de 1e-9"
    quase = A.zarc_solo(50, 30, 19.5, {"metodo": "pipeta", "profundidade_cm": [0, 40]})
    assert quase["tipo"]["tipo"] == 2, "fecha na tolerância: o tipo sai"
    assert quase["ad"]["ad"] is None, "a AD só com soma exatamente 100"
    assert len(A.zarc_solo(50, 30, 20)["alertas"]) == 2
    with pytest.raises(ValueError):
        A.zarc_solo(50, 30, 20, {"profundidade_cm": [10, 10]})


def test_irrigacao():
    r = A.irrigacao({"area_ha": 2, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 0.8})
    assert (r["etc_mm"], r["liquida_mm"], r["bruta_mm"], r["volume_m3"]) == (100, 100, 125, 2500)
    with pytest.raises(ValueError):
        A.irrigacao({"area_ha": 2, "et0_mm": 100, "kc": 1, "eficiencia": 0.8})
    mensal = A.irrigacao_mensal(3, 0.85, [{"mes": 1, "et0_mm": 150, "kc": 1, "chuva_efetiva_mm": 120},
                                          {"mes": 8, "et0_mm": 190, "kc": 1.1, "chuva_efetiva_mm": 0}])
    assert mensal["pico"]["mes"] == 8 and "não comprova" in mensal["nota"]
    with pytest.raises(ValueError):
        A.irrigacao_mensal(1, 0.8, [{"mes": 2, "et0_mm": 1, "kc": 1, "chuva_efetiva_mm": 0}] * 2)


# ------------------------------------------------------------------------ 4.7 --
def test_vpl_tir_e_payback():
    assert math.isclose(A.vpl([-1000, 600, 600], 0.1), 41.3223140495867, rel_tol=1e-12)
    x = (-600 + math.sqrt(600 * 600 + 4 * 600 * 1000)) / (2 * 600)
    t = A.tir([-1000, 600, 600])
    assert math.isclose(t["tir"], 1 / x - 1, rel_tol=1e-9) and t["motivo"] is None
    assert math.isclose(A.tir([0, -1000, 0, 1210])["tir"], 0.1, rel_tol=1e-9)
    assert A.tir([100, 50]) == {"tir": None, "motivo": "sem_troca_de_sinal"}
    assert A.tir([-100, 230, -132]) == {"tir": None, "motivo": "fluxo_nao_convencional"}
    assert math.isclose(A.tir([-1] + [0] * 299 + [1e300])["tir"], 9, rel_tol=1e-9), "potência que estoura não é erro"
    assert A.tir([-1e-300, 1e300]) == {"tir": None, "motivo": "sem_convergencia"}
    assert math.isclose(A.payback([-1000, 600, 600]), 1 + 400 / 600)
    assert A.payback([-1000, 100, 100]) is None and A.payback([10, 20]) == 0
    assert A.payback_descontado([-1000, 600, 500], 0.1) is None


def test_amortizacao():
    sac = A.amortizacao(1200, 0.1, 3, {"sistema": "SAC"})
    assert [round(p["parcela"], 9) for p in sac["periodos"]] == [520, 480, 440]
    price = A.amortizacao(1000, 0.1, 2, {"sistema": "PRICE"})
    pmt = 1000 * 0.1 / (1 - 1.1 ** -2)
    assert all(math.isclose(p["parcela"], pmt) for p in price["periodos"])
    assert abs(price["periodos"][-1]["saldo_final"]) < 1e-9
    cap = A.amortizacao(1200, 0.1, 3, {"sistema": "SAC", "carencia": 1, "juros_carencia": "capitalizados"})
    assert math.isclose(cap["periodos"][0]["saldo_final"], 1320) and cap["periodos"][0]["parcela"] == 0
    for n, sistema in [(0, "SAC"), (2.5, "SAC"), (2, "outro")]:
        with pytest.raises(ValueError):
            A.amortizacao(1000, 0.1, n, {"sistema": sistema})


def test_viabilidade_e_cenarios():
    v = A.viabilidade(PROJETO)
    assert [p["fluxo_mutuario"] for p in v["periodos"]] == [-200, 100, 200]
    assert [p["dscr"] for p in v["periodos"]] == [None, 1.2, 1.5]
    sem_liberacao = copy.deepcopy(PROJETO)
    sem_liberacao["periodos"][0]["liberacao"] = 0
    assert A.viabilidade(sem_liberacao)["vpl"] == v["vpl"], "a liberação do empréstimo não muda o VPL do projeto"
    faltando = copy.deepcopy(PROJETO)
    del faltando["periodos"][1]["custo"]
    with pytest.raises(ValueError):
        A.viabilidade(faltando)
    c = A.cenarios(PROJETO, [{"id": "atraso", "preco": 0, "producao": 0, "custo": 0, "atraso": 1}])
    assert c[0]["dscr_min"] == -0.6 and c[0]["dscr_abaixo_de_1"] == [1] and c[0]["nome"] == "atraso"


# ------------------------------------------------------------------------ 4.8 --
def test_avaliar():
    assert A.avaliar([LINHA])["situacao"] == "PENDENCIAS_PARA_ANALISE", "perfil não revisado"
    assert A.avaliar([LINHA], {"perfil_revisado": True})["situacao"] == "APTO_PARA_ENCAMINHAMENTO_A_REVISAO"
    assert A.avaliar([LINHA], {"perfil_revisado": True, "parecer_assinado": True})["relatorio"] == "REVISAO_REGISTRADA"
    r = A.avaliar([LINHA, {"id": "b", "estado": "NAO_ATENDIDO", "evidencias": ["ev-2"], "conferido": True,
                           "base": "MCR 2-9-10"}], {"perfil_revisado": True, "parecer_assinado": True})
    assert r["bloqueios"] == ["b"] and r["motivos"] == {"b": ["estado_nao_aceito"]} and r["relatorio"] == "MINUTA"
    for linhas in ([LINHA, LINHA], [{**LINHA, "id": " "}], [{**LINHA, "estado": "APROVADO"}], ["x"]):
        with pytest.raises(ValueError):
            A.avaliar(linhas)


# ------------------------------------------------------------------------ 4.9 --
def test_triagem_sem_dado_nao_e_ausencia_de_impedimento():
    ucs = _req("mcr_2_9_5")
    assert A.triagem(ucs, None, HOJE)["estado"] == "FONTE_INDISPONIVEL"
    assert A.triagem(ucs, _lev({"car": RESP["car"]}), HOJE)["estado"] == "FONTE_INDISPONIVEL"
    falhou = A.triagem(ucs, _lev({"ucs": {"error": {"message": "tempo esgotado"}}}), HOJE)
    assert falhou["estado"] == "FONTE_INDISPONIVEL" and "tempo esgotado" in falhou["nota"]
    vencida = A.triagem(ucs, _lev({"ucs": _arcgis([])}, "2026-10-01T12:00:00Z"), HOJE)
    assert (vencida["estado"], vencida["idade_dias"]) == ("FONTE_INDISPONIVEL", 73)
    assert A.triagem(ucs, _lev({"ucs": _arcgis([])}, "2026-11-13T12:00:00Z"), HOJE)["estado"] == "PENDENTE"
    # a validade conta da consulta que trouxe a camada, e não da última (docs/AGUA_SOLO_ESPEC.md, M9)
    guardada = A.triagem(ucs, _camada_guardada(_lev({"ucs": _arcgis([])})), HOJE)
    assert guardada["estado"] == "FONTE_INDISPONIVEL"
    assert (guardada["consultado_em"], guardada["idade_dias"]) == ("2026-10-01", 73)
    nada = A.triagem(ucs, _lev({"ucs": _arcgis([])}), HOJE)
    assert nada["estado"] == "PENDENTE" and "imóvel inteiro" in nada["nota"]
    uc = {"nome_uc": "APA Exemplo", "categoria": "APA", "grupo": "US", "esfera": "federal", "pl_manejo": "Sim"}
    achou = A.triagem(ucs, _lev({"ucs": _arcgis([uc])}, "2026-01-01T00:00:00Z"), HOJE)
    assert achou["estado"] == "INDICIO_REVISAR", "indício continua indício mesmo velho"
    assert achou["itens"] == ["APA Exemplo (APA, US, federal; plano de manejo: Sim)"] and "10 km" in achou["nota"]


def _quilombo(fase, nome="Q"):
    return {"nm_comunid": nome, "fase": fase, "esfera": "FEDERAL"}


TIPO_B = {"nome": "GLEBA Y", "tipo": "TIPO B", "categoria": "SEM DESTINACAO", "governo": "ESTADUAL"}


def _sem_feicoes(lev):
    """Levantamento feito antes da 1.7.0: as camadas com fase não traziam dados.feicoes."""
    for r in lev["resultados"]:
        r.pop("dados", None)
    return lev


def test_triagem_com_a_fase_da_camada():
    quil = _req("mcr_2_9_8")
    assert quil["verificacao"]["fases_impeditivas"] == ["TITULADO", "TITULO PARCIAL"]
    real = A.triagem(quil, _lev({"quilombolas": RESP["quilombolas"]}), HOJE)
    assert real["estado"] == "PENDENTE" and real["itens"] == ["QUEIMADAS (fase RTID, FEDERAL)"]
    assert "fase que não impede" in real["nota"] and "imóvel inteiro" in real["nota"]
    duas = _lev({"quilombolas": _arcgis([_quilombo("RTID", "A"), _quilombo("  Título   parcial ", "B")])})
    titulo = A.triagem(quil, duas, HOJE)
    assert titulo["estado"] == "INDICIO_REVISAR" and titulo["itens"] == ["B (fase Título parcial, FEDERAL)"]
    assert "fase que impede" in titulo["nota"]
    sem_fase = A.triagem(quil, _lev({"quilombolas": _arcgis([_quilombo(None)])}), HOJE)
    assert sem_fase["estado"] == "INDICIO_REVISAR" and "sem fase informada" in sem_fase["nota"]
    vencida = A.triagem(quil, _lev({"quilombolas": RESP["quilombolas"]}, "2026-10-01T12:00:00Z"), HOJE)
    assert vencida["estado"] == "FONTE_INDISPONIVEL" and "vencida" in vencida["nota"]
    velho = A.triagem(quil, _sem_feicoes(_lev({"quilombolas": RESP["quilombolas"]})), HOJE)
    assert velho["estado"] == "INDICIO_REVISAR" and "não traz a fase" in velho["nota"]
    flo = A.triagem(_req("mcr_2_9_14"), _lev({"florestas_publicas": RESP["florestas_publicas"]}), HOJE)
    assert flo["estado"] == "PENDENTE" and len(flo["itens"]) == 2 and "TIPO A" in flo["nota"]
    tipo_b = A.triagem(_req("mcr_2_9_14"), _lev({"florestas_publicas": _arcgis([TIPO_B])}), HOJE)
    assert tipo_b["estado"] == "INDICIO_REVISAR"
    ri = {"terrai_nom": "X", "fase_ti": "Encaminhada RI", "modalidade": "Tradicionalmente ocupada"}
    ti = A.triagem(_req("mcr_2_9_7"), _lev({"ti_funai": _arcgis([ri])}), HOJE)
    assert ti["estado"] == "INDICIO_REVISAR", "item 7: toda fase da camada da FUNAI impede"
    ruim = {**quil, "verificacao": {**quil["verificacao"], "fases_impeditivas": "TITULADO"}}
    with pytest.raises(ValueError, match="fases que impedem"):
        A.triagem(ruim, None, HOJE)


def test_aviso_do_requisito_vai_no_fim_da_nota():
    emb = _req("mcr_2_9_10")
    aviso = emb["verificacao"]["aviso"]
    assert "vigente" in aviso and "aviso" not in _req("mcr_2_9_5")["verificacao"]
    for lev in (_lev({"embargos": RESP["embargos"]}), _lev({"embargos": _arcgis([{"num_tad": 1}])}), None,
                _lev({"embargos": {"error": "fora do ar"}})):
        assert A.triagem(emb, lev, HOJE)["nota"].endswith(" " + aviso)
    with pytest.raises(ValueError, match="aviso"):
        A.triagem({**emb, "verificacao": {**emb["verificacao"], "aviso": 3}}, None, HOJE)


def test_registro_camadas_e_fases():
    camadas = T.POR_ID
    for p in REG["perfis"]:
        for r in p["requisitos"]:
            v = r["verificacao"]
            if v["tipo"] in ("camada", "car"):
                assert v["camada"] in camadas, r["id"]
            if "fases_impeditivas" in v:
                assert camadas[v["camada"]].get("fase"), r["id"]
    assert _req("mcr_2_9_7")["verificacao"]["camada"] == "ti_funai"
    assert _req("mcr_2_9_14")["verificacao"] == {"tipo": "camada", "camada": "florestas_publicas",
                                                 "validade_dias": 30, "fases_impeditivas": ["TIPO B"]}


def test_triagem_do_car_e_do_documento():
    regra = _req("mcr_2_9_3")
    um = A.triagem(regra, _lev({"car": RESP["car"]}), HOJE)
    assert um["estado"] == "PENDENTE" and CODIGO_CAR in um["nota"] and "ativo" in um["nota"]
    suspenso = A.triagem(regra, _lev({"car": _wfs([_car(status_imovel="SU")])}), HOJE)
    assert suspenso["estado"] == "INDICIO_REVISAR" and "suspenso" in suspenso["nota"]
    dois = A.triagem(regra, _lev({"car": _wfs([_car(), _car(cod_imovel="CE-2304103-0000")])}), HOJE)
    assert dois["estado"] == "CONFLITO"
    assert A.triagem(regra, _lev({"car": _wfs([_car(), _car()])}), HOJE)["estado"] == "PENDENTE"
    assert A.car_do_ponto(_lev({"car": _wfs([_car(tipo_imovel="AST")])}))["coletivo"] is True
    doc = A.triagem(_req("mcr_2_9_4"), None, HOJE, None, REG)
    assert "Consulta ao Cadastro de Empregadores (MTE)" in doc["nota"]


def test_triagem_da_supressao():
    regra, lev = _req("mcr_2_9_17"), _lev({"car": RESP["car"]})
    do_car = A.triagem(regra, lev, HOJE, {"data": "2026-12-13", "recursos": "controlados"})
    assert do_car["calculo"]["inicio"] == "2028-01-03" and do_car["calculo"]["modulos_fiscais"] == 2.0486
    assert "03/01/2028" in do_car["nota"]
    sem_data = A.triagem(regra, lev, HOJE, {"recursos": "controlados"})
    assert sem_data["calculo"] is None and "data da operação" in sem_data["nota"]


# ----------------------------------------------------------------------- 4.10 --
def test_dossie_do_pronaf():
    r = A.avaliar_dossie(_dossie(), REG, HOJE)
    assert [l["id"] for l in r["linhas"]] == ["mcr_2_9_3", "mcr_2_9_4", "mcr_2_9_5", "mcr_2_9_7", "mcr_2_9_8",
                                              "mcr_2_9_10", "mcr_2_9_14", "mcr_2_9_16", "mcr_2_9_17", "pronaf_caf"]
    resultado = r["resultado"]
    assert (resultado["situacao"], resultado["motivo_situacao"]) == ("DOSSIE_EM_PREPARACAO", "nada_registrado")
    assert all(l["estado"] != "ATENDIDO_DOCUMENTADO" for l in r["linhas"]), "a triagem nunca marca atendido"
    d = _tudo_atendido(_dossie(perfil_revisado_em="2026-12-13T11:00:00Z"))
    apto = A.avaliar_dossie(d, REG, HOJE)["resultado"]
    assert (apto["situacao"], apto["relatorio"]) == ("APTO_PARA_ENCAMINHAMENTO_A_REVISAO", "MINUTA")
    d["evidencias"].append({"id": "ev-bbbbbbbbbbbb", "tipo": "parecer_assinado", "sha256": "b" * 64, "bytes": 20,
                            "anexado_em": "2026-12-13T12:00:00Z"})
    assert A.avaliar_dossie(d, REG, HOJE)["resultado"]["relatorio"] == "REVISAO_REGISTRADA"
    fora = A.avaliar_dossie(_tudo_atendido(_dossie(operacao={"data": "2027-07-15", "recursos": "controlados"})), REG,
                            HOJE)
    caf = [l for l in fora["linhas"] if l["id"] == "pronaf_caf"][0]
    assert caf["estado"] == "PENDENTE" and caf["motivos"] == ["fora_de_vigencia"]
    assert A.avaliar_dossie(_dossie(perfil="estudo_livre"), REG, HOJE)["resultado"]["situacao"] == "ESTUDO_LIVRE"
    fne = A.avaliar_dossie(_dossie(perfil="fne_bnb"), REG, HOJE)["resultado"]
    assert fne["motivo_situacao"] == "perfil_nao_carregado"
    with pytest.raises(ValueError):
        A.avaliar_dossie(_dossie(perfil="inexistente"), REG, HOJE)


def test_evidencia():
    sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"   # SHA-256 de "abc"
    assert A.evidencia("car_demonstrativo", sha, 3, "2026-12-13T10:00:00Z", REG) == {
        "id": "ev-ba7816bf8f01", "tipo": "car_demonstrativo", "sha256": sha, "bytes": 3,
        "anexado_em": "2026-12-13T10:00:00Z"}
    for args in [("car_demonstrativo", "xyz", 3), ("tipo_inventado", sha, 3), ("car_demonstrativo", sha, 0)]:
        with pytest.raises(ValueError):
            A.evidencia(*args, "2026-12-13T10:00:00Z", REG)


def test_a15_nenhuma_saida_diz_que_o_credito_foi_aprovado():
    assert not APROVADO.search(json.dumps(REG, ensure_ascii=False))
    saidas = [A.avaliar_dossie(_dossie(), REG, HOJE),
              A.avaliar_dossie(_tudo_atendido(_dossie(perfil_revisado_em="2026-12-13T11:00:00Z")), REG, HOJE),
              A.avaliar_dossie(_dossie(perfil="estudo_livre"), REG, HOJE),
              A.avaliar_dossie(_dossie(perfil="fne_bnb"), REG, HOJE),
              A.supressao("2027-02-01", 20, {"escopo": "controlados"}), A.zarc_solo(50, 30, 20)]
    for s in saidas:
        assert not APROVADO.search(json.dumps(s, ensure_ascii=False))


# ------------------------------------------------------------- paridade com o JS --
def _casos_calculadoras():
    fluxos = [[-1000, 600, 600], [0, -1000, 0, 1210], [1000, -1100], [100, 50], [-100, -50], [-100, 230, -132],
              [0, 0, 0], [5], [-1, 1000], [-1000, 100, 100], [-5, 1e-9], [-1000] + [150] * 10,
              [-100] + [0] * 9 + [200], [-1] + [0] * 299 + [1e300], [-1e-300, 1e300], [-1000, 600, 500],
              [0, -100, 200], [-50, 100, -80, 100], [], [1, None], "x"]
    periodo = {"receita": 0, "custo": 0, "investimento": 0, "liberacao": 0, "servico_divida": 0}
    adverso = copy.deepcopy(PROJETO)
    adverso["periodos"][1]["receita"] = 400
    return {
        "supressao": [[d, mf, o] for d in ("2026-12-13", "2027-01-03", "2027-01-04", "2027-07-01", "2028-01-03")
                      for mf in (2.0486, 4, 4.01, 15, 15.01, 40)
                      for o in ({"escopo": "controlados"}, {"escopo": "direcionados", "coletivo": True}, None)] + [
            ["2026-12-13", 0, None], ["2026-12-13", -1, None], ["2026-12-13", True, None], ["2026-12-13", "4", None],
            ["2026-13-01", 4, None], ["2026-02-30", 4, None], ["2024-02-29", 4, {"escopo": "outros"}],
            ["13/12/2026", 4, None], ["2026-12-13", 4, {"coletivo": "sim"}], ["2026-12-13", 4, {"escopo": "livres"}],
            [None, 4, None], ["2026-12-13", 4, []]],
        "granulometria": [[50, 30, 20, {"metodo": "pipeta"}], [50, 30, 20, None], [50, 30, 20, {"metodo": "   "}],
                          [50, 30, 20, {"metodo": "\u00a0\ufeff\u2028"}], [50, 30, 20, {"metodo": "\x1c"}],
                          [50, 30, 20, {"metodo": 5}], [50, 30, 10, {"metodo": "x"}], [50, 30, 21, {"metodo": "x"}],
                          [50, 30, 21.01, {"metodo": "x"}], [50, 30, 20.5, {"metodo": "x", "tolerancia": 0}],
                          [0.1, 64.1, 35.8, {"tolerancia": 0, "metodo": "x"}], [-1, 30, 71, None], [101, 0, 0, None],
                          [50, None, 50, None], [50, 30, 20, {"tolerancia": -1}], [50, 30, 20, {"tolerancia": 101}],
                          [50, False, 50, None]],
        "zarc_tipo_solo": [[80, 9.99], [80, 10], [30, 14.99], [65, 15], [64.9, 15], [30, 34.99], [30, 35], [0, 100],
                           [70, 31], [-1, 20], [50, "20"]],
        "classe_ad": [0, 0.33, 0.34, 0.45, 0.46, 0.6, 0.61, 0.79, 0.8, 1.05, 1.06, 1.39, 1.4, 2.87, -0.5, "1", None,
                      True],
        "zarc_ad": [[a, s, 100 - a - s] for a in range(0, 101, 7) for s in range(0, 101 - a, 9)] + [
            [0.1, 64.1, 35.8], [40, 20, 39], [40, 20, 40.5], [33.3, 33.3, 33.4], [-1, 50, 51], [50, 50, None]],
        "zarc_solo": [[50, 30, 20, o] for o in ({"metodo": "pipeta", "profundidade_cm": [0, 40]},
                                                {"metodo": "pipeta", "profundidade_cm": [0, 50]},
                                                {"metodo": "pipeta", "profundidade_cm": [10.25, 30]}, None,
                                                {"profundidade_cm": [5]}, {"profundidade_cm": [-1, 10]},
                                                {"profundidade_cm": [10, 10]}, {"profundidade_cm": "0-40"},
                                                {"profundidade_cm": [0, "40"]}, {"tolerancia": 0})] + [
            [50, 30, 10, {"metodo": "pipeta"}], [50, 30, 19.5, {"metodo": "p", "profundidade_cm": [0, 40]}],
            [60, 0.5, 40, None], [85, 10, 5, None]],
        "irrigacao": [{"area_ha": 2, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 0.8},
                      {"area_ha": 2, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 110, "eficiencia": 0.8},
                      {"area_ha": 2, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 0.8,
                       "contribuicao_solo_mm": 20},
                      {"area_ha": 1.5, "et0_mm": 150, "kc": 0.85, "chuva_efetiva_mm": 30, "eficiencia": 0.9},
                      {"area_ha": 2, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 0},
                      {"area_ha": 2, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 1.2},
                      {"area_ha": 0, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 0.8},
                      {"area_ha": 2, "et0_mm": -1, "kc": 1, "chuva_efetiva_mm": 0, "eficiencia": 0.8},
                      {"area_ha": 2, "et0_mm": 100, "kc": 1, "eficiencia": 0.8}, [], None],
        "irrigacao_mensal": [
            [3, 0.85, [{"mes": 1, "et0_mm": 150, "kc": 1, "chuva_efetiva_mm": 120},
                       {"mes": 8, "et0_mm": 190, "kc": 1.1, "chuva_efetiva_mm": 0},
                       {"mes": 9, "et0_mm": 200, "kc": 0.9, "chuva_efetiva_mm": 0, "contribuicao_solo_mm": 10}]],
            [1, 0.8, [{"mes": 3, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 200}]], [1, 0.8, []],
            [1, 0.8, [{"mes": 13, "et0_mm": 100, "kc": 1, "chuva_efetiva_mm": 0}]],
            [1, 0.8, [{"mes": 2.0, "et0_mm": 1, "kc": 1, "chuva_efetiva_mm": 0}] * 2],
            [1, 0.8, [{"mes": 0.5, "et0_mm": 1, "kc": 1, "chuva_efetiva_mm": 0}]], [1, 0.8, ["janeiro"]],
            [0, 0.8, [{"mes": 1, "et0_mm": 1, "kc": 1, "chuva_efetiva_mm": 0}]]],
        "vpl": [[f, t] for f in fluxos for t in (0.1, 0, -0.5)] + [[[-1000, 600], -1], [[-1000, 600], "0.1"]],
        "tir": fluxos,
        "payback": fluxos,
        "payback_descontado": [[f, 0.1] for f in fluxos] + [[[-1000, 600], -1]],
        "dscr": [[600, 500], [600, 0], [-100, 50], [600, -1], [None, 1], [1, True]],
        "amortizacao": [[p, t, n, o] for p, t, n in ((1200, 0.1, 3), (1000, 0.1, 2), (900, 0, 3), (5000, 0.0125, 12),
                                                     (100, 0.1, 1), (100, 1e-20, 2))
                        for o in ({"sistema": "SAC"}, {"sistema": "PRICE"}, {"sistema": "SAC", "carencia": 2},
                                  {"sistema": "PRICE", "carencia": 1, "juros_carencia": "capitalizados"})] + [
            [1000, 0.1, 0, {"sistema": "SAC"}], [1000, 0.1, 2.5, {"sistema": "SAC"}], [0, 0.1, 2, {"sistema": "SAC"}],
            [1000, 0.1, 2, {"sistema": "outro"}], [1000, -0.1, 2, {"sistema": "SAC"}], [1000, 0.1, 2, None],
            [1000, 0.1, 2, {"sistema": "SAC", "carencia": -1}],
            [1000, 0.1, 2, {"sistema": "SAC", "juros_carencia": "perdoados"}]],
        "viabilidade": [PROJETO, adverso, {"taxa": 0.1, "periodos": [periodo]}, {"taxa": 0.1, "periodos": []},
                        {"taxa": -1, "periodos": [periodo]}, {"taxa": 0.1, "periodos": [{**periodo, "custo": -1}]},
                        {"taxa": 0.1, "periodos": [{**periodo, "custo": None}]}, {"taxa": 0.1, "periodos": [None]},
                        None, []],
        "cenarios": [[PROJETO, [{"id": "base", "nome": "Base", "preco": 0, "producao": 0, "custo": 0, "atraso": 0},
                                {"id": "preco", "nome": "Preço −20%", "preco": -0.2, "producao": 0, "custo": 0,
                                 "atraso": 0},
                                {"id": " custo ", "nome": " ", "preco": 0, "producao": 0, "custo": 0.1, "atraso": 0},
                                {"id": "atraso", "preco": 0, "producao": 0, "custo": 0, "atraso": 1},
                                {"id": "fora", "preco": 0, "producao": 0, "custo": 0, "atraso": 5},
                                {"id": "adverso", "preco": -0.1, "producao": -0.1, "custo": 0.1, "atraso": 1}]],
                     [PROJETO, [{"id": "x", "preco": 0, "producao": 0, "custo": 0, "atraso": -1}]],
                     [PROJETO, [{"id": "x", "preco": -1.5, "producao": 0, "custo": 0, "atraso": 0}]],
                     [PROJETO, [{"id": "x", "preco": 0, "producao": 0, "custo": 0, "atraso": 0}] * 2],
                     [PROJETO, [{"id": "", "preco": 0, "producao": 0, "custo": 0, "atraso": 0}]],
                     [PROJETO, []], [PROJETO, [None]], [{"taxa": 0.1, "periodos": []}, [{"id": "x"}]]],
    }


def _casos_dossie():
    lin = [LINHA, {"id": "a", "estado": "ATENDIDO_DOCUMENTADO", "evidencias": [], "conferido": False, "base": "",
                   "justificativa": ""},
           {"id": "b", "estado": "NAO_ATENDIDO", "evidencias": ["ev-2"], "conferido": True, "base": "MCR 2-9-10"},
           {"id": "c", "estado": "INDICIO_REVISAR", "evidencias": [], "conferido": False, "base": "MCR 2-9-7"},
           {"id": " d ", "estado": "NAO_APLICAVEL_JUSTIFICADO", "evidencias": ["e"], "conferido": True, "base": "x",
            "justificativa": "\u3000"}]
    uc = {"nome_uc": "APA Exemplo", "categoria": "APA", "grupo": "US", "esfera": "federal", "pl_manejo": "Sim"}
    levs = [None, {}, {"resultados": "x"}, {"resultados": [None, 3]}, _lev({"car": RESP["car"]}),
            _lev(dict(RESP)), _lev(dict(RESP), "2026-10-01T12:00:00Z"), _lev(dict(RESP), "sem data"),
            _lev({"ucs": {"error": {"message": "tempo esgotado"}}, "car": {"error": "fora do ar"}}),
            _lev({"ucs": _arcgis([uc] * 7), "car": _wfs([_car(status_imovel="SU")])}),
            _lev({"ucs": _arcgis([uc]), "car": _wfs([_car(status_imovel="CA", m_fiscal=None, area=None)])}),
            _lev({"car": _wfs([_car(), _car(cod_imovel="CE-2304103-0000")])}),
            _lev({"car": _wfs([_car(tipo_imovel="AST", m_fiscal=40, status_imovel="XX")])}),
            _lev({"car": _wfs([])}, "2026-01-02T00:00:00Z"), _lev({"car": _wfs([_car(m_fiscal=20)])}),
            _lev({"quilombolas": _arcgis([_quilombo("TITULADO"), _quilombo(None, "B"), _quilombo(" rtid ", "C")]),
                  "florestas_publicas": _arcgis([TIPO_B]), "ti_funai": _arcgis([{"fase_ti": None}])}),
            _sem_feicoes(_lev(dict(RESP))),
            _lev({"quilombolas": _arcgis([_quilombo("Decreto"), _quilombo("CCDRU")])}, "2026-10-01T12:00:00Z"),
            _camada_guardada(_lev(dict(RESP))), _camada_guardada(_lev(dict(RESP), None))]
    reqs = [_req(i) for i in ("mcr_2_9_3", "mcr_2_9_4", "mcr_2_9_5", "mcr_2_9_7", "mcr_2_9_8", "mcr_2_9_10",
                              "mcr_2_9_14", "mcr_2_9_17", "pronaf_caf")]
    operacoes = [None, {"data": "2026-12-13", "recursos": "controlados"},
                 {"data": "2027-02-01", "recursos": None, "modulos_fiscais": 20, "coletivo": False},
                 {"data": "2028-02-01", "recursos": "direcionados", "coletivo": True}, {"data": ""},
                 {"data": "2027-02-31", "recursos": "controlados", "modulos_fiscais": 3}]
    triagem = [[r, lev, hoje, op, com] for r in reqs for lev in levs for hoje in (HOJE, "2027-02-01")
               for op, com in ((operacoes[1], True), (None, False))]
    triagem += [[_req("mcr_2_9_17"), lev, HOJE, op, False] for lev in levs[4:] for op in operacoes]
    triagem += [[reqs[0], levs[4], None, None, False], [None, None, HOJE, None, False], [[], None, HOJE, None, False],
                [{"verificacao": {"tipo": "xyz"}}, None, HOJE, None, False],
                [{**reqs[2], "verificacao": {**reqs[2]["verificacao"], "validade_dias": 0}}, levs[5], HOJE, None,
                 False],
                [{**reqs[2], "verificacao": {"tipo": "camada", "camada": "ucs", "validade_dias": 400}}, levs[6], HOJE,
                 None, False],
                [{**reqs[1], "evidencias": ["inexistente", 7, None]}, None, HOJE, None, True],
                [{**reqs[4], "verificacao": {**reqs[4]["verificacao"], "fases_impeditivas": "TITULADO"}}, None, HOJE,
                 None, False],
                [{**reqs[4], "verificacao": {**reqs[4]["verificacao"], "fases_impeditivas": ["RTID", 3]}}, levs[5],
                 HOJE, None, False],
                [{**reqs[4], "verificacao": {**reqs[4]["verificacao"], "fases_impeditivas": []}}, levs[5], HOJE, None,
                 False],
                [{**reqs[5], "verificacao": {**reqs[5]["verificacao"], "aviso": "  "}}, levs[5], HOJE, None, False],
                [{**reqs[5], "verificacao": {**reqs[5]["verificacao"], "aviso": ["x"]}}, levs[5], HOJE, None, False]]
    fora = _tudo_atendido(_dossie(operacao={"data": "2027-07-15", "recursos": "controlados"},
                                  perfil_revisado_em="2026-12-13T11:00:00Z"))
    completo = _tudo_atendido(_dossie(perfil_revisado_em="2026-12-13T11:00:00Z"))
    com_parecer = copy.deepcopy(completo)
    com_parecer["evidencias"].append({"id": "ev-bbbbbbbbbbbb", "tipo": "parecer_assinado", "sha256": "b" * 64,
                                      "bytes": 20, "anexado_em": "2026-12-13T12:00:00Z"})
    impedido = copy.deepcopy(completo)
    impedido["requisitos"]["pronaf_caf"]["evidencias"] = ["ev-naoexiste000", 5]
    impedido["requisitos"]["mcr_2_9_10"] = {"estado": "NAO_ATENDIDO", "evidencias": ["ev-aaaaaaaaaaaa"],
                                            "conferido_em": " ", "justificativa": ""}
    impedido["requisitos"]["mcr_2_9_4"] = {"estado": "NAO_APLICAVEL_JUSTIFICADO", "evidencias": ["ev-aaaaaaaaaaaa"],
                                           "conferido_em": "2026-12-13T10:00:00Z", "justificativa": "não se aplica"}
    impedido["requisitos"]["mcr_2_9_7"] = {"estado": "", "conferido_em": True}
    impedido["extras"] = [{"id": "edital_1", "titulo": "Declaração de aptidão do edital", "base": "", "resumo": ""},
                          {"id": "edital_2", "titulo": "Plano de trabalho", "base": "Edital 02/2026, item 7.1"}]
    impedido["requisitos"]["edital_2"] = {"estado": "ATENDIDO_DOCUMENTADO", "evidencias": ["ev-aaaaaaaaaaaa"],
                                          "conferido_em": "2026-12-13T10:00:00Z"}
    fne = _tudo_atendido(_dossie(perfil="fne_bnb", perfil_revisado_em="2026-12-13T11:00:00Z",
                                 extras=[{"id": "bnb_1", "titulo": "Roteiro do banco", "base": "Roteiro BNB, item 3"}]))
    dossies = [_dossie(), fora, completo, com_parecer, impedido, fne, _dossie(perfil="fne_bnb"), _dossie(perfil="pncf"),
               _dossie(perfil="estudo_livre"), _dossie(perfil="pronamp_2026_2027"),
               _dossie(operacao={"recursos": "controlados"}), _dossie(operacao={"data": "2026-05-14"}),
               _dossie(levantamento=None, operacao=None), _dossie(levantamento={}, requisitos=[], evidencias="x"),
               _dossie(perfil="inexistente"), _dossie(operacao={"data": "2026-02-30"}),
               _dossie(evidencias=[{"tipo": "car_demonstrativo"}]), _dossie(requisitos={"mcr_2_9_3": "atendido"}),
               _dossie(requisitos={"mcr_2_9_3": {"estado": "APROVADO"}}),
               _dossie(extras=[{"id": "mcr_2_9_3", "titulo": "repetido", "base": "x"}]), _dossie(extras=[{"id": " "}])]
    sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    return {
        "avaliar": [[lin, o] for o in (None, {"perfil_revisado": True}, {"perfil_revisado": True,
                                                                          "parecer_assinado": True},
                                       {"perfil_revisado": "sim", "parecer_assinado": 1})] + [
            [[LINHA], {"perfil_revisado": True, "parecer_assinado": True}], [[], None], [[LINHA, LINHA], None],
            [[{**LINHA, "id": ""}], None], [[{**LINHA, "estado": "APROVADO"}], None], [["x"], None], ["x", None],
            [[{**LINHA, "estado": 5}], None]],
        "triagem": triagem,
        "car_do_ponto": levs,
        "avaliar_dossie": [[d, HOJE] for d in dossies] + [[_dossie(), "2026-13-01"], [None, HOJE]],
        "evidencia": [["car_demonstrativo", sha, 3, "2026-12-13T10:00:00Z", True],
                      ["car_demonstrativo", sha, 3, "2026-12-13T10:00:00.123-03:00", True],
                      ["car_demonstrativo", "xyz", 3, "2026-12-13T10:00:00Z", True],
                      ["car_demonstrativo", sha.upper(), 3, "2026-12-13T10:00:00Z", True],
                      ["tipo_inventado", sha, 3, "2026-12-13T10:00:00Z", True],
                      ["car_demonstrativo", sha, 3, "2026-12-13T10:00:00Z", False],
                      [None, sha, 3, "2026-12-13T10:00:00Z", True], [5, sha, 3, "2026-12-13T10:00:00Z", True],
                      ["car_demonstrativo", sha, -1, "2026-12-13T10:00:00Z", True],
                      ["car_demonstrativo", sha, 2.5, "2026-12-13T10:00:00Z", True],
                      ["car_demonstrativo", sha, 3, "2026-12-13", True],
                      ["car_demonstrativo", sha, 3, "2026-02-30T10:00:00Z", True],
                      ["car_demonstrativo", sha, 3, "2026-12-13T10:00:00Z\n", True]],
        "data_valida": ["2026-12-13", "2024-02-29", "2026-02-29", "1899-12-31", "1900-01-01", "2999-12-31",
                        "3000-01-01", "2026-1-01", "2026-00-10", "\uff12\uff10\uff12\uff16-01-01", "2026-12-13\n",
                        " 2026-12-13", 20261213, None, ""],
        "data_br": ["2026-12-13", "2026-12-13T10:00:00Z", "", None, "abc", "2026-12"],
    }


def _python(entrada):
    """Os mesmos casos no Python, no formato do script do app: {ok: resultado} ou {erro: mensagem}."""
    def rodar(f, *args):
        try:
            return {"ok": f(*args)}
        except ValueError as e:
            return {"erro": str(e)}

    def reg(com):
        return REG if com else None

    um = {"irrigacao": A.irrigacao, "tir": A.tir, "payback": A.payback, "viabilidade": A.viabilidade,
          "classe_ad": A.classe_ad, "car_do_ponto": A.car_do_ponto, "data_valida": A.data_valida,
          "data_br": A.data_br}
    varios = {"supressao": A.supressao, "granulometria": A.granulometria, "zarc_tipo_solo": A.zarc_tipo_solo,
              "zarc_ad": A.zarc_ad, "zarc_solo": A.zarc_solo, "irrigacao_mensal": A.irrigacao_mensal, "vpl": A.vpl,
              "payback_descontado": A.payback_descontado, "dscr": A.dscr, "amortizacao": A.amortizacao,
              "cenarios": A.cenarios, "avaliar": A.avaliar}
    saida = {k: [rodar(f, c) for c in entrada[k]] for k, f in um.items()}
    saida.update({k: [rodar(f, *c) for c in entrada[k]] for k, f in varios.items()})
    saida["triagem"] = [rodar(A.triagem, *c[:4], reg(c[4])) for c in entrada["triagem"]]
    saida["avaliar_dossie"] = [rodar(A.avaliar_dossie, d, REG, hoje) for d, hoje in entrada["avaliar_dossie"]]
    saida["evidencia"] = [rodar(A.evidencia, *c[:4], reg(c[4])) for c in entrada["evidencia"]]
    return saida


def _diferencas(js, py, caminho="$"):
    """Os caminhos em que o resultado do JS e o do Python diferem. Números com tolerância relativa de 1e-9; o JSON
    do JS grava infinito e NaN como null."""
    if isinstance(js, dict) and isinstance(py, dict):
        if js.keys() != py.keys():
            return [f"{caminho}: chaves diferentes {sorted(js.keys() ^ py.keys())}"]
        return [d for k in js for d in _diferencas(js[k], py[k], f"{caminho}.{k}")]
    if isinstance(js, list) and isinstance(py, list):
        if len(js) != len(py):
            return [f"{caminho}: {len(js)} itens no JS e {len(py)} no Python"]
        return [d for i, (x, y) in enumerate(zip(js, py)) for d in _diferencas(x, y, f"{caminho}[{i}]")]
    numero = [isinstance(v, (int, float)) and not isinstance(v, bool) for v in (js, py)]
    if all(numero):
        igual = math.isclose(js, py, rel_tol=1e-9, abs_tol=1e-9)
    elif js is None and numero[1]:
        igual = not math.isfinite(py)
    else:
        igual = type(js) is type(py) and js == py
    return [] if igual else [f"{caminho}: JS {js!r} e Python {py!r}"]


def _comparar_com_js(tmp_path, script, casos, python):
    """Roda os mesmos casos no Python (função `python`) e no JS (tests/<script>), confere que dão o mesmo resultado e
    devolve as duas saídas. O Python recebe exatamente o JSON que o JS recebe."""
    texto = json.dumps(casos, ensure_ascii=False, allow_nan=False)
    arquivo = tmp_path / "casos.json"
    arquivo.write_text(texto, encoding="utf-8")
    proc = subprocess.run([NODE, str(SOIL / "tests" / script), str(arquivo)], capture_output=True, text=True,
                          timeout=120, cwd=SOIL, check=False)
    assert proc.returncode == 0, proc.stderr[-3000:]
    js = json.loads(proc.stdout)
    py = json.loads(json.dumps(python(json.loads(texto)), ensure_ascii=False))
    dif = _diferencas(js, py)
    assert not dif, "\n".join(dif[:20])
    return js, py


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    texto = json.dumps({**_casos_calculadoras(), **_casos_dossie()}, ensure_ascii=False, allow_nan=False)
    entrada = json.loads(texto)          # o Python recebe exatamente o que o JS recebe
    arquivo = tmp_path / "agro.json"
    arquivo.write_text(texto, encoding="utf-8")
    proc = subprocess.run([NODE, str(SOIL / "tests" / "agro_paridade.js"), str(arquivo)], capture_output=True,
                          text=True, timeout=120, cwd=SOIL, check=False)
    assert proc.returncode == 0, proc.stderr[-3000:]
    js, py = json.loads(proc.stdout), _python(entrada)
    assert js.keys() == py.keys()
    diferencas = _diferencas(js, py)
    assert not diferencas, "\n".join(diferencas[:20])
    resultados = [c for k in js for c in js[k]]
    erros, oks = sum("erro" in c for c in resultados), sum("ok" in c for c in resultados)
    assert erros >= 80 and oks >= 400, (erros, oks)   # os dois caminhos foram exercitados
