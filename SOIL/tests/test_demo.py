"""Testes do roteiro do vídeo narrado de demonstração (ferramentas/narracao_demo.py e gerar_demo.py)."""
import pathlib
import re

import pytest

# gerar_demo e narracao_demo importam SciPy e Pillow no topo: sem eles, o arquivo é pulado em vez de falhar.
pytest.importorskip("scipy")
pytest.importorskip("PIL")

import gerar_demo as G  # noqa: E402  # pylint: disable=wrong-import-position
import narracao_demo as N  # noqa: E402  # pylint: disable=wrong-import-position

RAIZ = pathlib.Path(__file__).resolve().parents[1]

TEXTO = " ".join(f["texto"] + " " + (f["fala"] or "") for c in N.CENAS for f in c["falas"])


def test_cada_cena_do_video_tem_narracao_tecnica_e_efeito():
    nomes = [c["cena"] for c in N.CENAS]
    assert nomes == [nome for nome, _fn, _chegada in G.ROTEIRO_NARRADO]
    for c in N.CENAS:
        assert c["falas"] and c["tecnica"].strip() and c["efeito"].strip(), c["cena"]


def test_oferta_bate_com_os_creditos_do_app():
    creditos = (RAIZ / "web" / "creditos.js").read_text(encoding="utf-8")
    por_chave = int(re.search(r"CREDITOS_POR_CHAVE\s*=\s*(\d+)", creditos).group(1))
    oferta = " ".join(f["texto"] for f in N.FALAS["oferta"])
    assert f"O primeiro código libera {por_chave} análises completas" in oferta
    assert f"soma mais {por_chave}" in oferta
    botao = re.search(
        r'id="pedir-chave"[^>]*>([^<]+)<', (RAIZ / "web" / "index.html").read_text(encoding="utf-8")
    ).group(1)
    assert botao in oferta  # o nome do botão é o mesmo da tela


def test_narracao_nao_promete_o_que_o_app_nao_cumpre():
    assert not re.search(r"gr[aá]tis|gratuit", TEXTO, re.I)  # as análises dependem de chave
    assert "não substitui o laboratório" in TEXTO
    assert "seis amostras de teste" in TEXTO  # a validação mostrada usa amostras sintéticas


def test_selo_na_aula_em_cada_funcao():
    funcoes = ["entrada", "classificacao", "indices", "sensibilidade", "mapa", "territorio", "composicao",
               "culturas", "laudo", "desktop", "aparelhos"]
    for nome in funcoes:
        assert any(f["aula"] for f in N.FALAS[nome]), nome


def test_tempos_e_duracao_seguem_a_fala():
    info = {"x": [{"seg": 2.0, "aula": None}, {"seg": 3.0, "aula": None}]}
    t = N.tempos(info, "x")
    assert t[0]["ini"] == pytest.approx(N.INICIO)
    assert t[1]["ini"] == pytest.approx(N.INICIO + 2.0 + N.PAUSA)
    assert N.duracao_cena(info, "x", 1.0) == pytest.approx(N.INICIO + 5.0 + N.PAUSA + N.CAUDA)
    assert N.duracao_cena(info, "x", 60.0) == 60.0


def test_pronuncia_troca_siglas_e_preserva_palavras():
    fala = N.pronuncia("O pH e a CTC no PDF, com GPS e WhatsApp")
    for sigla in ("pH", "CTC", "PDF", "GPS", "WhatsApp"):
        assert sigla not in fala
    assert N.pronuncia("PDFs") == "PDFs"  # só a palavra inteira


def test_roteiro_comentado_tem_todas_as_cenas_e_referencias():
    md = N.roteiro_md()
    for c in N.CENAS:
        assert c["titulo"] in md
    for autor in ("LOEWENSTEIN", "KAHNEMAN", "MAYER", "GIGERENZER", "GOLLWITZER"):
        assert autor in md


def test_lab_rgb_bate_com_valores_de_referencia():
    np = pytest.importorskip("numpy")
    rgb = G.lab_rgb(np.array([100.0, 0.0]), np.array([0.0, 0.0]), np.array([0.0, 0.0]))
    assert rgb[0].tolist() == [255, 255, 255] and rgb[1].tolist() == [0, 0, 0]
    meio = G.lab_rgb(np.array([53.39]), np.array([0.0]), np.array([0.0]))[0]
    assert abs(int(meio[0]) - 128) <= 1  # L* 53,39 é o cinza sRGB 128
