"""Provas formais das contas do laudo (pasta provas/, Lean 4) e o certificado que o app mostra (dados/provas.json).

O certificado liga três coisas: os teoremas (com os axiomas de que dependem), a comparação das mesmas contas feitas com
frações exatas pelo Lean e pelo JavaScript do app, e o SHA-256 de cada fonte. Se uma prova ou uma função conferida mudar
sem nova conferência, os testes daqui falham. Para refazer: python ferramentas/conferir_provas.py
"""
import importlib.util
import json
import re
import shutil
from pathlib import Path

import pytest

SOIL = Path(__file__).resolve().parents[1]
PROVAS = SOIL / "provas"
PERMITIDOS = {"propext", "Classical.choice", "Quot.sound"}


def _ferramenta(nome="conferir_provas"):
    spec = importlib.util.spec_from_file_location(nome, SOIL / "ferramentas" / f"{nome}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(scope="module", name="cert")
def _cert():
    return json.loads((SOIL / "dados" / "provas.json").read_text(encoding="utf-8"))


def test_provas_sem_atalhos():
    """Nenhuma prova pela metade nem axioma novo: só a lógica do Lean e a biblioteca Mathlib."""
    fontes = sorted((PROVAS / "GeoMakerProvas").glob("*.lean"))
    assert len(fontes) >= 9
    for arq in fontes:
        txt = re.sub(r"/-.*?-/", "", arq.read_text(encoding="utf-8"), flags=re.S)
        for proibido in ("sorry", "admit", "axiom", "native_decide", "implemented_by", "unsafe", "ofReduceBool"):
            assert not re.search(rf"\b{proibido}\b", txt), f"{arq.name}: {proibido}"


def test_certificado_acompanha_as_fontes(cert):
    """SHA-256 das provas e das funções iguais aos do certificado; todo teorema tem enunciado em português."""
    fer = _ferramenta()
    assert cert["fontes"] == fer.sha_das_provas(), "provas mudaram: rode ferramentas/conferir_provas.py"
    assert cert["funcoes"] == fer.sha_das_funcoes(), "funções do app mudaram: rode ferramentas/conferir_provas.py"
    assert [t["nome"] for t in cert["teoremas"]] == [t["nome"] for t in fer.teoremas()]
    assert len(cert["teoremas"]) >= 55
    for teo in cert["teoremas"]:
        assert len(teo["enunciado"]) > 30, teo["nome"]
        assert set(teo["axiomas"]) <= PERMITIDOS, teo["nome"]
    principais = {t["nome"] for t in cert["teoremas"] if t["titulo"]}
    assert {"faixa_contem_o_real", "irrigar_vale_sempre", "aguardar_vale_sempre", "medir_so_quando_preciso",
            "conta_da_agua_fecha", "irrigacao_ate_o_consumo", "classe_textural_correta", "limiar_exato",
            "evaporacao_garantida_no_periodo", "evaporacao_garantida_nos_ultimos_dias", "media_das_estacoes_entre",
            "et0_e_o_vento", "et0_corrigida_entre", "conjunto_de_90", "juncao_guarda_a_soma",
            "juncao_respeita_o_acordo", "cor_em_um_grupo_so", "folga_nao_troca_a_resposta",
            "segunda_calagem_basta"} <= principais


def test_paridade_exata_registrada(cert):
    """As contas do app diferem das feitas com frações exatas só pelo arredondamento do computador."""
    par = cert["paridade"]
    assert par["casos"] >= 6000 and par["maior_diferenca"] < 1e-9
    contas = {c["conta"]: c for c in par["por_conta"]}
    for conta in ("fracaoP", "pDoLimiar", "balanco", "evaporacao", "evaporacaoFaixa", "manejo", "decisao", "textura",
                  "baseAD", "lixiviacao", "comLixiviacao", "bruta", "rendimento", "necessidade", "calagem", "et0",
                  "et0Corrigida", "mediaEstacoes", "calagemAluminio"):
        assert contas[conta]["casos"] > 0 and contas[conta]["divergencias"] == 0, conta


def test_et0_igual_a_de_programas_independentes():
    """RefET e pyfao56 chegam à ET0 do app; se a conta do app mudar sem nova comparação, o teste falha."""
    lista, reais = _ferramenta("conferir_programas").casos()
    app = _ferramenta("conferir_programas").do_app(lista)
    grava = json.loads((SOIL / "dados" / "programas.json").read_text(encoding="utf-8"))["et0"]
    assert [p["programa"] for p in grava] == ["RefET", "pyfao56"]
    for prog in grava:
        assert prog["dias_reais"] == reais >= 100 and prog["climas_sorteados"] == len(lista) - reais >= 400
        assert prog["maior_diferenca_mm"] < 0.005 and prog["maior_diferenca_pct"] < 0.1
        assert prog["media_et0_app"] == round(sum(app) / len(app), 4), "rode ferramentas/conferir_programas.py"


def test_hipoteses_dos_teoremas_valem_em_todas_as_tabelas():
    """O que os teoremas supõem (p_tab × f ≤ 0,8; REW < TEW; eficiência de 0 a 1...) é verdade nos dados do app."""
    tab = json.loads((SOIL / "dados" / "agua.json").read_text(encoding="utf-8"))
    const = tab["constantes"]
    fator = max(const["p_textura"].values())

    def valores(x):
        return x if isinstance(x, list) else [] if x is None else [x]
    for nome, cult in tab["culturas"].items():
        if cult["p"] is None:   # os dois arrozes: solo com lâmina de água ou limite de umidade fixo
            assert cult.get("p_saturacao") or 0 < cult["p_limiar_cc"] < 1, nome
        else:
            assert 0 < cult["p"] * fator <= 0.8, nome
        assert min(min(valores(cult["kc"][k])) for k in ("ini", "mid", "end")) >= 0, nome
        sais = cult.get("salinidade") or {}
        assert all(v > 0 for k in ("limiar", "b") for v in valores(sais.get(k))), nome
    limiar = tab["culturas"]["Arroz de sequeiro"]["p_limiar_cc"]
    for linha, val in tab["retencao"].items():
        (tmin, tmax), (rmin, rmax) = val["tew"], val["rew"]
        assert 0 <= rmin <= rmax < tmax and 0 < tmin <= tmax and rmin + rmax < tmin + tmax, linha
        campo, murcha = sum(val["theta_cc"]) / 2, sum(val["theta_pmp"]) / 2
        # limiar_exato: a fração do arroz de sequeiro não encosta nos limites de 0,1 e 0,8 em nenhuma textura
        assert 0.1 * (campo - murcha) <= (1 - limiar) * campo <= 0.8 * (campo - murcha), linha
    assert 0 <= const["kcb_solo"] <= const["kc_max_solo"] and const["few"] >= 0
    assert all(0 < s["eficiencia"] <= 1 for s in tab["sistemas"])
    # conjunto_de_90: a parte que pode ficar de fora é 10%, e os perfis medidos bastam para um corte (⌊a (n + 1)⌋ ≥ 1)
    ref = json.loads((SOIL / "dados" / "referencia_solos.json").read_text(encoding="utf-8"))
    assert ref["alfa"] == 0.1 and all(ref["desempenho"][h]["completos"] >= 9 for h in "AB")


@pytest.mark.skipif(shutil.which("lake") is None or not (PROVAS / ".lake").exists(),
                    reason="Lean 4 não instalado: os teoremas são refeitos onde houver lake e Mathlib")
def test_provas_refeitas_do_zero(cert):
    """Com o Lean instalado, refaz os teoremas, os axiomas e a comparação, e exige o mesmo certificado."""
    novo = _ferramenta().conferir()
    for chave in ("lean", "mathlib", "teoremas", "lemas", "fontes", "funcoes", "paridade"):
        assert novo[chave] == cert[chave], chave
