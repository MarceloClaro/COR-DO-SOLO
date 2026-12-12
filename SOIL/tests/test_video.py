"""Testes do roteiro e das legendas do vídeo (ferramentas/video)."""
import pathlib
import re
import sys

import pytest

RAIZ = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "ferramentas" / "video"))

import legendas  # noqa: E402
import roteiro  # noqa: E402

SITE_VIDEO = RAIZ.parent / "site" / "video"
LARGURA, LINHAS, DUR_MIN, CPS_MAX = 42, 2, 0.8, 20.0


# ------------------------------------------------------------------ roteiro --
def test_cada_cena_tem_tecnica_e_ids_unicos():
    ids = [f[0] for c in roteiro.CENAS for f in c["falas"]]
    assert len(ids) == len(set(ids))
    assert {c["id"] for c in roteiro.CENAS} == set(roteiro.TECNICA)


GRATUIDADE = re.compile(r"gratuit|gr[áa]tis|de\s+graça", re.IGNORECASE)


def test_roteiro_nao_promete_gratuidade():
    """O app offline funciona por créditos (cada chave libera 15 análises): nenhuma fala, legenda ou técnica
    pode dizer que ele é grátis."""
    textos = [t for c in roteiro.CENAS for _, leg, fala in c["falas"] for t in (leg, fala or "")]
    textos += list(roteiro.TECNICA.values())
    assert not [t for t in textos if GRATUIDADE.search(t)]


@pytest.mark.parametrize("arquivo", ["cenas.py", "pagina.py"])
def test_textos_na_tela_e_na_pagina_nao_prometem_gratuidade(arquivo):
    """Pílulas, quadro comparativo e cartão final do vídeo; textos da página. Só a linha do SoilGrids, um dado
    público, pode falar em gratuito."""
    fonte = (RAIZ / "ferramentas" / "video" / arquivo).read_text(encoding="utf-8")
    linhas = [x.strip() for x in fonte.splitlines() if GRATUIDADE.search(x) and "SoilGrids" not in x]
    assert not linhas, linhas


def test_pronuncia_troca_termos_tecnicos():
    fala = roteiro.pronuncia("A carta Munsell e o SiBCS no GeoMaker Solo")
    assert "Munsell" not in fala and "SiBCS" not in fala and "GeoMaker" not in fala


# ----------------------------------------------------------------- legendas --
@pytest.mark.parametrize("seg, srt, vtt", [
    (0.0, "00:00:00,000", "00:00:00.000"),
    (1.9996, "00:00:02,000", "00:00:02.000"),   # arredondamento não pode gerar ",1000"
    (59.9999, "00:01:00,000", "00:01:00.000"),
    (3661.5, "01:01:01,500", "01:01:01.500"),
])
def test_tempo_formata_e_arredonda(seg, srt, vtt):
    assert legendas.tempo(seg) == srt
    assert legendas.tempo(seg, ".") == vtt


TEXTO = ("E o pesquisador sabe que a leitura visual da cor muda com a luz e com o olhar de quem lê, "
         "e quase nunca vem com uma medida de incerteza.")


def test_blocos_respeitam_largura_e_numero_de_linhas():
    for bloco in legendas.blocos(TEXTO):
        linhas = bloco.split("\n")
        assert 1 <= len(linhas) <= LINHAS
        assert all(len(linha) <= LARGURA for linha in linhas), linhas


def test_blocos_preservam_todas_as_palavras():
    assert " ".join(" ".join(b.split("\n")) for b in legendas.blocos(TEXTO)).split() == TEXTO.split()


def test_texto_curto_vira_um_bloco_de_uma_linha():
    assert legendas.blocos("Conheça o GeoMaker Solo.") == ["Conheça o GeoMaker Solo."]


def test_blocos_nao_deixam_sobra_minuscula():
    # nenhuma legenda com uma ou duas palavras soltas no fim da fala ("quem lê,")
    for bloco in legendas.blocos(TEXTO):
        assert len(bloco.replace("\n", " ")) >= 16, bloco


def test_cues_cobrem_a_fala_sem_sobreposicao():
    cues = legendas.cues_da_fala(10.0, 17.0, TEXTO)
    assert cues[0][0] == pytest.approx(10.0) and cues[-1][1] == pytest.approx(17.0)
    for (a, b, _), (c, _, _) in zip(cues, cues[1:]):
        assert a < b <= c + 1e-9


def test_srt_e_vtt_bem_formados():
    cues = [(0.5, 2.0, "Olá"), (2.0, 3.25, "linha um\nlinha dois")]
    srt, vtt = legendas.srt(cues), legendas.vtt(cues)
    assert srt.startswith("1\n00:00:00,500 --> 00:00:02,000\nOlá\n\n2\n")
    assert vtt.startswith("WEBVTT\n\n00:00:00.500 --> 00:00:02.000\nOlá\n\n")
    assert "linha um\nlinha dois" in vtt


# ------------------------------------------------- legendas publicadas no site --
def _ler_vtt(caminho):
    blocos = caminho.read_text(encoding="utf-8").strip().split("\n\n")
    assert blocos[0] == "WEBVTT"

    def seg(x):
        h, m, s = x.split(":")
        return int(h) * 3600 + int(m) * 60 + float(s)
    cues = []
    for b in blocos[1:]:
        linhas = b.split("\n")
        ini, fim = (seg(x) for x in re.match(r"(\S+) --> (\S+)", linhas[0]).groups())
        cues.append((ini, fim, linhas[1:]))
    return cues


def test_legendas_publicadas_sao_legiveis():
    cues = _ler_vtt(SITE_VIDEO / "legendas_pt-BR.vtt")
    assert len(cues) > 50
    for ini, fim, linhas in cues:
        texto = " ".join(linhas)
        assert len(linhas) <= LINHAS and all(len(x) <= LARGURA for x in linhas), linhas
        assert fim - ini >= DUR_MIN, (ini, texto)
        assert len(texto) / (fim - ini) <= CPS_MAX, (ini, texto)
    for (a, b, _), (c, _, _) in zip(cues, cues[1:]):
        assert a < b <= c + 1e-6


def test_srt_publicado_tem_as_mesmas_legendas_do_vtt():
    srt = (SITE_VIDEO / "legendas_pt-BR.srt").read_text(encoding="utf-8").strip().split("\n\n")
    vtt = _ler_vtt(SITE_VIDEO / "legendas_pt-BR.vtt")
    assert len(srt) == len(vtt)
    assert [b.split("\n")[2:] for b in srt] == [linhas for _, _, linhas in vtt]


@pytest.mark.parametrize("arquivo", ["legendas_pt-BR.srt", "legendas_pt-BR.vtt"])
def test_legendas_publicadas_nao_prometem_gratuidade(arquivo):
    texto = (SITE_VIDEO / arquivo).read_text(encoding="utf-8")
    achados = [texto[max(0, m.start() - 40):m.end() + 40] for m in GRATUIDADE.finditer(texto)]
    assert not achados, achados
