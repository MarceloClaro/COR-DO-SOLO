"""Testes do vídeo narrado, do GIF e da página do vídeo (ferramentas/video).

Todo número que a voz diz ou que um infográfico mostra tem de vir dos dados do app (pasta dados/) ou do exemplo gravado
na visita do laudo de demonstração (ferramentas/video/exemplo.json).
"""
import html
import json
import pathlib
import re
import struct

import pytest

# gerar_demo e narracao_demo importam SciPy e Pillow no topo: sem eles, o arquivo é pulado em vez de falhar.
pytest.importorskip("scipy")
pytest.importorskip("PIL")

from PIL import Image  # noqa: E402  # pylint: disable=wrong-import-position

import demo_cenas as K  # noqa: E402  # pylint: disable=wrong-import-position
import demo_graficos as D  # noqa: E402  # pylint: disable=wrong-import-position
import gerar_demo as G  # noqa: E402  # pylint: disable=wrong-import-position
import legendas as LG  # noqa: E402  # pylint: disable=wrong-import-position
import narracao_demo as N  # noqa: E402  # pylint: disable=wrong-import-position
import pagina  # noqa: E402  # pylint: disable=wrong-import-position

RAIZ = pathlib.Path(__file__).resolve().parents[1]
DOCS, SITE = RAIZ.parent / "docs", RAIZ.parent / "site"
EXEMPLO = json.loads(G.EXEMPLO.read_text(encoding="utf-8"))
VOZ = json.loads(N.FALAS_DO_VIDEO.read_text(encoding="utf-8"))
TEXTO = " ".join(f["texto"] + " " + (f["fala"] or "") for c in N.CENAS for f in c["falas"])
GRATIS = re.compile(r"gr[aá]tis|gratuit", re.I)


def dito(cena):
    """O texto da narração de uma cena."""
    return " ".join(f["texto"] for f in N.FALAS[cena])


def cem(fracao):
    """Fração em casos de cada cem, arredondada como o app arredonda."""
    return int(100 * fracao + 0.5)


# ----------------------------------------------------------------- roteiro --
def test_cada_cena_do_video_tem_narracao_tecnica_e_efeito():
    assert [c["cena"] for c in N.CENAS] == [nome for nome, _fn, _chegada in G.ROTEIRO_NARRADO]
    for c in N.CENAS:
        assert c["falas"] and c["tecnica"].strip() and c["efeito"].strip(), c["cena"]
    assert {nome for nome, *_ in G.ROTEIRO_GIF} <= set(N.FALAS)


def test_oferta_bate_com_os_creditos_do_app():
    creditos = (RAIZ / "web" / "creditos.js").read_text(encoding="utf-8")
    por_chave = int(re.search(r"CREDITOS_POR_CHAVE\s*=\s*(\d+)", creditos).group(1))
    assert f"O primeiro código libera {por_chave} análises completas" in dito("oferta")
    assert f"soma mais {por_chave}" in dito("oferta")
    assert f"o primeiro código libera {por_chave} análises completas" in dito("gancho")
    app = (RAIZ / "web" / "index.html").read_text(encoding="utf-8")
    assert re.search(r'id="pedir-chave"[^>]*>([^<]+)<', app).group(1) in dito("oferta")  # o nome do botão é o da tela


def test_narracao_nao_promete_o_que_o_app_nao_cumpre():
    assert not GRATIS.search(TEXTO)                           # as análises dependem de chave
    assert not re.search(r"aprovad[oa]", TEXTO, re.I)         # o app não aprova crédito
    assert not re.search(r"tudo funciona sem internet|100% offline", TEXTO, re.I)  # mapas e clima pedem rede
    assert "não substitui o laboratório" in dito("convite")
    assert "não é desmembramento nem georreferenciamento" in dito("imovel")
    assert "seis fotos simuladas" in dito("desktop")          # as medidas do lote mostram a ferramenta, não o acerto
    assert "não aprova crédito" in " ".join(sub for _, sub, _ in K.APARELHOS)


def test_selo_na_aula_em_cada_funcao_do_app():
    com_selo = {cena for cena, falas in N.FALAS.items() if any(f["aula"] for f in falas)}
    assert com_selo == {"folha", "entrada", "classificacao", "sensibilidade", "territorio", "agua", "imovel",
                        "integrada", "culturas", "contas", "laudo", "desktop", "aparelhos"}
    for falas in N.FALAS.values():
        selos = [f["aula"] for f in falas if f["aula"]]
        assert len(selos) <= 1 and all(len(s) <= 50 for s in selos)  # um por cena, e cabe ao lado do título


def test_a_voz_recebe_tudo_por_extenso():
    for cena, falas in N.FALAS.items():
        for f in falas:
            falado = N.pronuncia(f["fala"] or f["texto"])
            assert not re.search(r"\d", falado), (cena, falado)


# ----------------------------------------------------------------- números --
def test_numeros_da_narracao_vem_dos_dados_do_app():
    acerto = D.dados("referencia_solos")["desempenho"]["B"]["resumo"]["4.0"]
    assert f"em {cem(acerto['cor']['top1'])} de cada 100" in dito("acerto")
    completo = acerto["completo"]
    assert f"em {cem(completo['top1'])}. E está entre as três primeiras em {cem(completo['top3'])}" in dito("acerto")
    assert f"No chute, seriam {cem(D.acertos()[0][1] / 100)}" in dito("acerto")

    erro = D.dados("calibracao")["erro"]
    assert 0.45 <= 1 - erro["papel"] / erro["sem_papel"] < 0.5 and "cai quase pela metade" in dito("folha")

    assert f"{len(D.dados('territorio')['fontes'])} camadas públicas" in dito("territorio")
    et0 = D.dados("ajuste_et0")
    mes = et0["validacao"]["mes"]
    assert f"{len(et0['estacoes'])} estações do INMET" in dito("agua")
    assert f"cai de {mes['sem']['rmse_pct']:.0f} para {mes['com']['rmse_pct']:.0f} por cento" in dito("agua")

    culturas, hortalicas = D.dados("culturas")["culturas"], D.dados("hortalicas")["hortalicas"]
    assert f"São {len(culturas)} culturas" in dito("culturas") and f"E {len(hortalicas)} hortaliças" in dito("culturas")
    provas = D.dados("provas")
    assert f"{len(provas['teoremas'])} teoremas" in dito("contas")
    assert f"mais de {provas['paridade']['casos'] // 1000} mil casos" in dito("contas")


def test_numeros_do_exemplo_na_narracao():
    assert EXEMPLO["versao"] == D.dados("autor")["versao"]    # o vídeo é da versão publicada
    assert [k["nome"].split()[0] for k in EXEMPLO["classes"][:3]] == ["Argissolo"] * 3
    assert "os três nomes mais prováveis são Argissolos" in dito("classificacao")
    assert EXEMPLO["conjunto"]["abster"] and EXEMPLO["confianca"] == "baixa" and "Confiança baixa" in dito("montecarlo")
    assert f"venceu em {cem(EXEMPLO['incerteza']['frequencia'][0]['freq'])} de cada 100" in dito("montecarlo")
    assert EXEMPLO["incerteza"]["n"] == 1000 and "Mil simulações" in dito("montecarlo")

    ultimo = EXEMPLO["agua"]["dias"][-1]
    assert EXEMPLO["agua"]["decisao"] == "irrigar" and ultimo["falta"][0] > ultimo["raw"]
    assert "é hora de irrigar" in dito("agua")
    assert EXEMPLO["agua"]["manejo"]["percolacao_mm"] == 0    # "sem desperdício": a reposição não passa das raízes
    assert len(EXEMPLO["cruzamentos"]) <= 14 and "em até 14 comparações" in dito("integrada")  # 14: test_cruzamentos.py
    contas = EXEMPLO["contas"]
    assert all(k["ok"] for k in contas) and f"até {len(contas)} delas" in dito("contas")
    assert f"com {EXEMPLO['laudo']['paginas']} páginas" in dito("laudo")


def test_simulacoes_do_video_sao_as_do_app():
    cores, vence, freq = D.nuvem(EXEMPLO)
    assert len(cores) == len(vence) == EXEMPLO["incerteza"]["n"]
    assert freq == EXEMPLO["incerteza"]["frequencia"]
    # a nuvem fica em volta da cor medida, com o erro de câmera usado pelo app
    assert abs(cores.mean(axis=0) - EXEMPLO["grupos"][0]["lab"]).max() < 0.4
    assert abs(cores.std(axis=0) - EXEMPLO["incerteza"]["sigma_lab"]).max() < 0.4


def test_irrigacao_do_video_refaz_a_conta_do_app():
    serie, laminas, falta = D.irrigado(EXEMPLO["agua"])
    m, taw = EXEMPLO["agua"]["manejo"], EXEMPLO["agua"]["taw"]
    assert len(laminas) == m["n"] and serie[0][0] == m["inicio"] and serie[-1][0] == m["fim"]
    assert sum(laminas) == pytest.approx(m["total_mm"], abs=0.02)
    assert falta == pytest.approx(m["falta_final_mm"], abs=0.02)
    assert all(0 <= fim <= ini <= taw for _dia, ini, fim in serie)


def test_exemplo_nao_leva_dado_que_identifica():
    texto = json.dumps(EXEMPLO, ensure_ascii=False)
    assert not re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-", texto)  # código da parcela
    assert not re.search(r"cpf|cnpj|propriet|matr[ií]cula|chave", texto, re.I)


# ------------------------------------------------------------ ritmo e voz --
def test_tempos_das_frases_em_ordem():
    info = {"laudo": [{"seg": 2.0}, {"seg": 1.5}, {"seg": 3.0}], "final": [{"seg": 0.5}]}
    ts = N.tempos(info, "laudo")
    assert [round(x["ini"], 2) for x in ts] == [0.3, 2.6, 4.4]
    assert ts[0]["fim"] < ts[1]["ini"] < ts[1]["fim"] < ts[2]["ini"]
    assert ts[2]["aula"] == N.FALAS["laudo"][2]["aula"]
    assert N.duracao_cena(info, "laudo") == pytest.approx(0.3 + 2.0 + 1.5 + 3.0 + 2 * 0.3 + 0.4, abs=0.5 / N.FPS)
    assert N.duracao_cena(info, "final") == N.MINIMO  # fala curta: a cena dura o mínimo


def test_cenas_encostam_uma_na_outra_em_quadros_inteiros():
    cenas, plano = N.capitulos(VOZ), G.planejar(VOZ)
    assert cenas[0][0] == 0 and all(a[1] == b[0] for a, b in zip(cenas, cenas[1:]))
    assert [p["t0"] for p in plano] == [ini for ini, _ in cenas]
    assert sum(p["n"] for p in plano) == pytest.approx(cenas[-1][1] * N.FPS)


def test_pronuncia_troca_siglas_inteiras():
    assert N.pronuncia("Sai em PDF, na estrutura da ABNT.") == "Sai em pê dê éfe, na estrutura da á bê ene tê."
    assert "PDFs" in N.pronuncia("Os PDFs")   # só a sigla inteira é trocada


def test_curvas_de_entrada_nao_voltam():
    """As curvas de entrada vão de 0 a 1 sem voltar: nada pisca nem anda para trás."""
    from demo_base import some, suave, surge  # pylint: disable=import-outside-toplevel
    passos = [suave(i / 100) for i in range(101)]
    assert passos[0] == 0 and passos[-1] == pytest.approx(1) and passos == sorted(passos)
    assert surge(1.0, 1.0) == 0 and surge(2.0, 1.0) == pytest.approx(1)
    assert some(1.0, 2.0) == pytest.approx(1) and some(2.0, 2.0) == pytest.approx(0)


# -------------------------------------------------------- o que se publica --
def _duracao_mp4(arq):
    """Duração do MP4, em segundos, lida da caixa mvhd."""
    b = arq.read_bytes()
    i = b.index(b"mvhd") + 4
    escala, dur = struct.unpack(">IQ", b[i + 20:i + 32]) if b[i] == 1 else struct.unpack(">II", b[i + 12:i + 20])
    return dur / escala


def _duracao_gif(arq):
    """Duração do GIF, em segundos: a soma dos tempos dos quadros."""
    gif, total = Image.open(arq), 0
    for i in range(gif.n_frames):
        gif.seek(i)
        total += gif.info["duration"]
    return total / 1000


def test_voz_legendas_e_roteiro_publicados_sao_os_desta_narracao():
    assert {cena: [f["legenda"] for f in falas] for cena, falas in VOZ.items()} \
        == {cena: [f["texto"] for f in falas] for cena, falas in N.FALAS.items()}
    assert (DOCS / "demo.srt").read_text(encoding="utf-8") == LG.srt(N.legendas(VOZ))
    assert (DOCS / "roteiro_demo.md").read_text(encoding="utf-8") == N.roteiro_md(VOZ)


def test_video_tem_som_legenda_e_a_duracao_da_narracao():
    mp4 = DOCS / "demo.mp4"
    assert _duracao_mp4(mp4) == pytest.approx(N.capitulos(VOZ)[-1][1], abs=0.2)
    dados = mp4.read_bytes()
    assert b"mp4a" in dados and b"tx3g" in dados              # áudio e legenda embutida
    assert len(dados) < 25e6 and (DOCS / "demo.gif").stat().st_size < 9e6


def test_pagina_publicada_e_a_gerada_desta_narracao():
    publicada = (SITE / "video" / "index.html").read_text(encoding="utf-8")
    assert publicada == pagina.montar()
    assert (SITE / "video" / "legendas_pt-BR.vtt").read_text(encoding="utf-8") == LG.vtt(N.legendas(VOZ))
    for c in N.CENAS:
        assert html.escape(c["titulo"]) in publicada and html.escape(c["falas"][0]["texto"]) in publicada
    prob, estavel = cem(EXEMPLO["classes"][0]["prob"]), cem(EXEMPLO["incerteza"]["frequencia"][0]["freq"])
    assert f"{prob}% de probabilidade" in publicada and f"{estavel}% de estabilidade" in publicada
    assert "fotos do lote são simuladas" in publicada and EXEMPLO["versao"] in publicada
    assert "gleba pública" in publicada  # o código da parcela aparece no laudo mostrado: não é imóvel de ninguém
    assert not GRATIS.search(publicada)


def test_readme_descreve_a_midia_publicada():
    leia = (RAIZ.parent / "README.md").read_text(encoding="utf-8")
    minutos, seg = divmod(int(_duracao_mp4(DOCS / "demo.mp4")), 60)  # como o tocador mostra: sem arredondar para cima
    assert f"{round(_duracao_gif(DOCS / 'demo.gif'))} s" in leia and f"{minutos} min {seg:02d} s" in leia
    alt = re.search(r'<img src="docs/demo\.gif" alt="([^"]+)"', leia).group(1)
    assert EXEMPLO["versao"] in alt and f"{EXEMPLO['laudo']['paginas']} páginas" in alt
    assert f"{len(D.dados('territorio')['fontes'])} camadas públicas" in leia
    assert not GRATIS.search(leia)
