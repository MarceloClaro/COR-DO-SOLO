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


def _ferramenta():
    spec = importlib.util.spec_from_file_location("conferir_provas", SOIL / "ferramentas" / "conferir_provas.py")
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
    assert len(cert["teoremas"]) >= 35
    for teo in cert["teoremas"]:
        assert len(teo["enunciado"]) > 30, teo["nome"]
        assert set(teo["axiomas"]) <= PERMITIDOS, teo["nome"]
    principais = {t["nome"] for t in cert["teoremas"] if t["titulo"]}
    assert {"faixa_contem_o_real", "irrigar_vale_sempre", "aguardar_vale_sempre", "medir_so_quando_preciso",
            "conta_da_agua_fecha", "irrigacao_ate_o_consumo", "classe_textural_correta"} <= principais


def test_paridade_exata_registrada(cert):
    """As contas do app diferem das feitas com frações exatas só pelo arredondamento do computador."""
    par = cert["paridade"]
    assert par["casos"] >= 6000 and par["maior_diferenca"] < 1e-9
    contas = {c["conta"]: c for c in par["por_conta"]}
    for conta in ("fracaoP", "balanco", "evaporacao", "manejo", "decisao", "textura", "baseAD", "lixiviacao",
                  "comLixiviacao", "bruta", "rendimento", "necessidade", "calagem", "et0"):
        assert contas[conta]["casos"] > 0 and contas[conta]["divergencias"] == 0, conta


def test_hipoteses_dos_teoremas_valem_em_todas_as_tabelas():
    """O que os teoremas supõem (p_tab × f ≤ 0,8; REW < TEW; eficiência de 0 a 1...) é verdade nos dados do app."""
    tab = json.loads((SOIL / "dados" / "agua.json").read_text(encoding="utf-8"))
    const = tab["constantes"]
    fator = max(const["p_textura"].values())
    for nome, cult in tab["culturas"].items():
        assert 0 < cult["p"] * fator <= 0.8, nome
        kcs = [cult["kc"][k] for k in ("ini", "mid", "end")]
        assert min(min(k) if isinstance(k, list) else k for k in kcs) >= 0, nome
        if cult.get("salinidade"):
            assert cult["salinidade"]["b"] > 0 and cult["salinidade"]["limiar"] > 0, nome
    for linha, val in tab["tabela19"].items():
        assert 0 <= sum(val["rew"]) / 2 < sum(val["tew"]) / 2, linha
    assert 0 <= const["kcb_solo"] <= const["kc_max_solo"] and const["few"] >= 0
    assert all(0 < s["eficiencia"] <= 1 for s in tab["sistemas"])


@pytest.mark.skipif(shutil.which("lake") is None or not (PROVAS / ".lake").exists(),
                    reason="Lean 4 não instalado: os teoremas são refeitos onde houver lake e Mathlib")
def test_provas_refeitas_do_zero(cert):
    """Com o Lean instalado, refaz os teoremas, os axiomas e a comparação, e exige o mesmo certificado."""
    novo = _ferramenta().conferir()
    for chave in ("lean", "mathlib", "teoremas", "lemas", "fontes", "funcoes", "paridade"):
        assert novo[chave] == cert[chave], chave
