"""Testes do motor Python e da paridade com o motor JavaScript do APK.

    cd SOIL && python -m pytest -q
"""
import importlib.util
import json
import math
import os
import pathlib
import shutil
import subprocess
import types

import numpy as np
import pytest

from geomaker_solo import analisar_pixels, classificacao, detectar_bioma, recomendar
from geomaker_solo.motor import Aleatorio, conjunto_predicao, relacao_textural
from geomaker_solo.caracteristicas import extrair_caracteristicas, prever_mlp
from geomaker_solo.cor import (alvo_folha, converter_umidade, ganhos_branco, lab_para_rgb, munsell_de_lab,
                               rgb_da_notacao, rgb_para_lab)
from geomaker_solo.dados import CALIBRACAO, CLASSES, CULTURAS, FICHAS, PERGUNTAS, REFERENCIA, TERRITORIO

RAIZ = pathlib.Path(__file__).resolve().parents[1]


def imagem_ficha(notacao, ruido=6, semente=0, forma=(90, 120), fundo=None):
    """Imagem sintética da cor de uma ficha Munsell, com ruído e moldura opcional."""
    rng = np.random.default_rng(semente)
    img = np.array(rgb_da_notacao(notacao), float) + rng.normal(0, ruido, forma + (3,))
    if fundo is not None:  # moldura de outra cor (ex.: azulejo branco)
        img[:12], img[-12:], img[:, :12], img[:, -12:] = fundo, fundo, fundo, fundo
    return np.clip(img, 0, 255)


def imagem_mosqueada(semente=1):
    """Imagem acinzentada (10YR 6/2) com manchas vermelhas (2.5YR 4/8): solo mosqueado."""
    img = imagem_ficha("10YR 6/2", semente=semente)
    img[::2, ::3] = rgb_da_notacao("2.5YR 4/8")
    img[1::4, 1::2] = rgb_da_notacao("2.5YR 4/8")
    return img


def test_fichas_munsell_voltam_para_si_mesmas():
    for f in FICHAS:
        assert munsell_de_lab(rgb_para_lab(np.array(f["rgb"], float)))["notacao"] == f["n"]


@pytest.mark.parametrize("cidade,lat,lon,bioma", [
    ("Brasília", -15.79, -47.88, "Cerrado"), ("Manaus", -3.12, -60.02, "Amazônia"),
    ("Petrolina", -9.39, -40.50, "Caatinga"), ("Crateús", -5.18, -40.68, "Caatinga"),
    ("Bagé", -31.33, -54.10, "Pampa"), ("Corumbá", -19.01, -57.65, "Pantanal"),
    ("São Paulo", -23.55, -46.63, "Mata Atlântica"), ("Belém", -1.46, -48.49, "Amazônia"),
])
def test_bioma_ibge(cidade, lat, lon, bioma):
    assert detectar_bioma(lat, lon)["nome"] == bioma, cidade


def test_fora_do_brasil():
    assert detectar_bioma(40.4, -3.7)["nome"] is None  # Madri


@pytest.mark.parametrize("notacao,opcoes,esperado", [
    ("2.5YR 3/6", {"textura": "argilosa", "lat": -17.8, "lon": -51}, "LV"),
    ("10YR 5/6", {"textura": "argilosa", "lat": -3.1, "lon": -60}, "LA"),
    ("10YR 7/3", {"textura": "arenosa", "lat": -12, "lon": -45.5}, "RQ"),
    ("5GY 5/1", {"drenagem": "ma", "relevo": "plano", "lat": -15.8, "lon": -47.9}, "GX"),
    ("10YR 4/3", {"profundidade_solo": "ate_50", "relevo": "forte_ondulado", "lat": -5.18, "lon": -40.68}, "RL"),
])
def test_classificacao_casos_tipicos(notacao, opcoes, esperado):
    r = analisar_pixels(imagem_ficha(notacao), umidade="umido", simulacoes=0, **opcoes)
    assert r["classes"][0]["codigo"] == esperado
    assert abs(sum(c["prob"] for c in r["classes"]) + r["fora_lista"] - 1) < 1e-9
    motivos = " ".join(r["classes"][0]["motivos"])
    assert "vezes mais comum nesta classe" in motivos and "Critério do SiBCS" in motivos


def _gerador():
    """ferramentas/gerar_referencia_solos.py: a conta que ajustou os pesos e mediu o acerto."""
    pytest.importorskip("scipy")
    caminho = RAIZ / "ferramentas" / "gerar_referencia_solos.py"
    spec = importlib.util.spec_from_file_location("gerar_referencia_solos", caminho)
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def test_conjunto_de_90_cobre_em_qualquer_grupo_de_perfis():
    """O teorema conjunto_de_90 (provas/GeoMakerProvas/Classificacao.lean) na função que fez os cortes do app."""
    g, rng = _gerador(), np.random.default_rng(7)
    for n in (10, 11, 37, 200, 701):
        for p in (rng.random(n), rng.beta(0.3, 3, n), np.round(rng.random(n), 1), np.zeros(n)):
            dentro = np.mean([p[i] >= g.corte_conformal(np.delete(p, i)) for i in range(n)])
            assert dentro >= 0.9, (n, dentro)


def _perfis_das_tabelas(horizonte):
    """Desfaz as contagens do JSON: uma linha por perfil, com cor e classe; e uma por perfil, com lugar e classe."""
    cores = [(li[:3], k) for li in REFERENCIA["cores"][horizonte] for k, n in zip(li[3::2], li[4::2]) for _ in range(n)]
    celulas = [(li[0], li[1], k) for li in REFERENCIA["celulas"] for k, n in zip(li[2::2], li[3::2]) for _ in range(n)]
    return cores, celulas


@pytest.mark.parametrize("horizonte", ["A", "B"])
def test_conta_do_app_repete_a_que_mediu_o_acerto(horizonte):
    g = _gerador()
    cores, celulas = _perfis_das_tabelas(horizonte)
    consulta = np.array([[2.5, 3, 6], [10, 6.4, 3.2], [12.5, 5, 0], [7.1, 4.4, 1.3]])
    esperado = g.verossimilhanca_cor(np.array([c for c, _ in cores], float), np.array([k for _, k in cores]), consulta)
    for q, linha in zip(consulta, esperado):
        obtido, _ = classificacao.densidade_cor(horizonte, [(1.0, {"h": q[0], "v": q[1], "c": q[2], "gley": False})])
        assert np.allclose(obtido, linha, rtol=1e-12, atol=0)
    # lugar: o gerador recebe perfis; aqui, um por contagem, cada um no canto da sua célula
    biomas, k = list(REFERENCIA["biomas"]), len(REFERENCIA["classes"])
    pontos = [(-15.8, -47.9, "Cerrado"), (-5.18, -40.68, "Caatinga"), (math.nan, math.nan, None)]
    de_bioma = [(j, c) for j, b in enumerate(biomas) for c, n in enumerate(REFERENCIA["biomas"][b]) for _ in range(n)]
    pais = [c for c, n in enumerate(REFERENCIA["n"]["B"]) for _ in range(n)]
    assert len(pais) == len(cores) if horizonte == "B" else len(pais) < len(cores)
    for lat, lon, bioma in pontos:
        base = types.SimpleNamespace(biomas=biomas, classe=np.array(pais), bioma=np.full(len(pais), -1),
                                     lat=np.full(len(pais), 95.0), lon=np.full(len(pais), 0.0))
        teste = types.SimpleNamespace(lat=np.array([lat]), lon=np.array([lon]), bioma=np.array([-1]))
        so_pais = g.priori_local(base, np.arange(len(pais)), teste, np.array([0]))[0]
        valores, geral = classificacao.frequencia_local(None, None, None)
        assert np.allclose(valores, so_pais, rtol=1e-12) and np.allclose(geral, so_pais, rtol=1e-12)
        if bioma:                       # célula a célula: soma dos pesos de cada perfil, suavizada pelo bioma
            nb = np.bincount([c for j, c in de_bioma if biomas[j] == bioma], minlength=k)
            a, b = REFERENCIA["parametros"]["suavizacao_bioma"], REFERENCIA["parametros"]["suavizacao_local"]
            do_bioma, w = (nb + a * geral) / (nb.sum() + a), np.zeros(k)
            for y, x, c in celulas:
                d2 = (lat - y - .5) ** 2 + ((lon - x - .5) * math.cos(math.radians(lat))) ** 2
                w[c] += math.exp(-d2 / (2 * REFERENCIA["parametros"]["raio_graus"] ** 2))
            assert np.allclose(classificacao.frequencia_local(lat, lon, bioma)[0], (w + b * do_bioma) / (w.sum() + b),
                               rtol=1e-12)
    for nome in ("textura", "textura_a", "relevo", "mosqueado"):
        tabela = g.tabela_evidencia(np.array(REFERENCIA["contagens"][nome], float))
        for nivel in range(tabela.shape[1]):
            assert np.allclose(classificacao.tabela_evidencia(nome, nivel)[0], tabela[:, nivel], rtol=1e-12)


def test_umidade_e_faixas_repetem_o_gerador():
    g = _gerador()
    for f in FICHAS[::7]:
        m = {"notacao": f["n"], "h": f["h"] or 0, "v": f["v"], "c": f["c"], "gley": f["pg"] == "GLEY"}
        for para in ("umido", "seco"):
            for i, textura in enumerate([None, *REFERENCIA["niveis"]["textura"]]):
                esperado = g.aplicar_umidade(REFERENCIA["umidade"], m, para, i - 1 if i else None)
                obtido = converter_umidade(m, para, textura)
                assert obtido["v"] == pytest.approx(esperado["v"], abs=1e-12)
                assert obtido["c"] == pytest.approx(esperado["c"], abs=1e-12)
    quantis = [REFERENCIA["faixas"]["B"][c]["argila"]["q"] for c in ("LV", "PA", "RQ")]
    for u in (.05, .1, .5, .9):
        pesos = [.5, .3, .2]
        assert classificacao.quantil_da_mistura(pesos, quantis, u) == g.quantil_da_mistura(pesos, quantis, u)


def test_leitura_munsell_exata_nos_limites():
    """Se as 4 fichas vizinhas têm o mesmo valor (ou croma, ou matiz), a leitura é esse número, sem resto binário."""
    fichas = [f for f in FICHAS if f["pg"] != "GLEY"]
    lab = rgb_para_lab(np.array([f["rgb"] for f in fichas], float))
    iguais = 0
    for a in range(0, len(fichas), 3):
        for b in range(a + 1, len(fichas), 5):
            ponto = (lab[a] + lab[b]) / 2
            perto = [fichas[i] for i in np.argsort(np.linalg.norm(lab - ponto, axis=1), kind="stable")[:4]]
            m = munsell_de_lab(ponto)
            for canal in "hvc":
                if len({f[canal] for f in perto}) == 1:
                    iguais += 1
                    assert m[canal] == perto[0][canal]
    assert iguais > 100


def test_amostra_seca_vira_umida_mais_escura():
    r = analisar_pixels(imagem_ficha("2.5YR 5/6"), lat=-15.8, lon=-47.9, umidade="seco")
    g = r["grupos"][0]
    assert g["umida"]["v"] < g["medida"]["v"]
    assert g["seca"] is g["medida"]


def test_fundo_branco_e_descartado():
    r = analisar_pixels(imagem_ficha("2.5YR 3/6", fundo=245), area=1.0, lat=-15.8, lon=-47.9)
    assert r["pixels"]["excluidos"]["brilho"] + r["pixels"]["excluidos"]["fundo"] > 0
    assert all(g["medida"]["c"] >= 3 for g in r["grupos"] if g["prop"] > 0.05)


def test_mosqueado_pesa_como_medido():
    r = analisar_pixels(imagem_mosqueada(), lat=-18.0, lon=-56.5, umidade="umido", simulacoes=0)
    assert r["mosqueado"]
    fator = next(f for f in r["conta"]["fatores"] if f["id"] == "mosqueado")
    # nos perfis medidos, o mosqueado é mais comum em Plintossolos, Gleissolos e Planossolos que em Latossolos
    encharcados, bem_drenados = ("FF", "GX", "SX"), ("LV", "LVA", "NV")
    assert min(fator["valores"][c] for c in encharcados) > 2 * max(fator["valores"][c] for c in bem_drenados)
    assert any("Mosqueado na foto" in m for m in r["classes"][0]["motivos"])


def test_pouco_solo_gera_erro():
    with pytest.raises(ValueError):
        analisar_pixels(np.full((60, 60, 3), 250.0))


def test_calagem_saturacao_por_bases():
    r = analisar_pixels(imagem_ficha("2.5YR 3/6"), lat=-15.8, lon=-47.9, umidade="umido")
    rec = recomendar(r, "Soja", {"v_pct": 30, "ctc_t": 8}, prnt=80)
    assert rec["calagem"]["dose_t_ha"] == pytest.approx(8 * (60 - 30) / 80)
    assert rec["calagem"]["origem"] == "análise de laboratório"
    assert recomendar(r, "Soja", {"v_pct": 70, "ctc_t": 8})["calagem"]["dose_t_ha"] == 0
    assert recomendar(r, "Soja", {"v_pct": 30, "ctc_t": 8, "argila": 50, "m_pct": 40})["gessagem"][
        "dose_t_ha"
    ] == pytest.approx(2.5)


def test_gessagem_decidida_pela_camada_de_baixo():
    """Sousa, Lobato e Rein (2005, p. 13 e 15): de 20 a 60 cm, m acima de 20% ou cálcio abaixo de 0,5 cmolc/dm³; a dose
    usa a argila dessa camada."""
    def r(argila_b=None):
        return analisar_pixels(imagem_ficha("2.5YR 3/6"), lat=-15.8, lon=-47.9, umidade="umido",
                               argila_a=40 if argila_b else None, argila_b=argila_b)

    def rec(cultura="Soja", argila_b=None, **analise):
        x = recomendar(r(argila_b), cultura, {"argila": 30, **analise})
        return x["gessagem"], x["gessagem_motivo"]
    g, motivo = rec(argila_b=50, m_pct=5, m_b=21)
    assert motivo is None and g["medida"] and g["dose_t_ha"] == pytest.approx(2.5)
    assert "saturação por Al de 21%. Aplicar gesso agrícola: 50 × argila (50%)" in g["texto"]
    g, _ = rec("Café", m_b=30, ca_b=0.3)
    assert g["dose_t_ha"] == pytest.approx(75 * 30 / 1000)
    assert "saturação por Al de 30% e cálcio de 0,3 cmolc/dm³" in g["texto"]
    assert rec(m_b=5, ca_b=0.4)[0]["medida"] and rec(ca_b=0.4)[0]["medida"]
    # medida e boa, a camada de baixo vale sobre a suspeita da de cima
    assert rec(m_pct=60, m_b=20, ca_b=0.5) == (None, "a camada de baixo tem saturação por Al de 20% e cálcio de "
                                               "0,5 cmolc/dm³")
    assert rec(m_pct=60, m_b=8)[1] == "a camada de baixo tem saturação por Al de 8%; falta medir o cálcio dela"
    # só o cálcio, e bom: a suspeita do alumínio continua
    g, _ = rec(m_pct=60, ca_b=2)
    assert g["medida"] is False and "Se a análise de 20 a 60 cm confirmar" in g["texto"]
    assert rec(m_pct=5) == (None, "sem sinal de subsolo ácido com alumínio")
    assert rec("Arroz irrigado", m_b=60) == (None, "o cultivo é em solo alagado")


def test_gerador_aleatorio_reproduzivel():
    a, b = Aleatorio(7), Aleatorio(7)
    xs = [a() for _ in range(1000)]
    assert xs == [b() for _ in range(1000)]
    assert 0 <= min(xs) and max(xs) < 1 and abs(sum(xs) / 1000 - 0.5) < 0.05
    zs = [a.normal() for _ in range(4000)]
    assert abs(np.mean(zs)) < 0.06 and abs(np.std(zs) - 1) < 0.06


def test_incerteza_monte_carlo():
    img = imagem_ficha("2.5YR 3/6", semente=1)
    r1 = analisar_pixels(img, lat=-15.8, lon=-47.9, umidade="umido")
    r2 = analisar_pixels(img, lat=-15.8, lon=-47.9, umidade="umido")
    inc = r1["incerteza"]
    assert inc == r2["incerteza"]  # reproduzível (semente fixa)
    assert inc["n"] == 100 and 0 <= inc["estabilidade"] <= 1
    assert abs(sum(f["freq"] for f in inc["frequencia"]) - 1) < 1e-9
    assert all(f["codigo"] in CLASSES for f in inc["frequencia"])
    h0, h1 = inc["munsell_umida"]["h"]
    assert h0 <= r1["grupos"][0]["umida"]["h"] + 1.0 and h1 >= r1["grupos"][0]["umida"]["h"] - 1.0
    assert inc["sigma_lab"] == CALIBRACAO["erro"]["sem_papel"] and inc["conversao"] is False
    teorico = inc["sigma_lab"] * math.sqrt(8 / math.pi)               # ΔE médio de um erro gaussiano nos 3 canais
    assert abs(inc["delta_e_medio"] - teorico) < 4 * 0.6734 * inc["sigma_lab"] / math.sqrt(inc["n"])
    assert analisar_pixels(img, lat=-15.8, lon=-47.9, umidade="umido", simulacoes=0)["incerteza"] is None


def test_horizonte_a_usa_a_tabela_do_horizonte_a():
    img = imagem_ficha("5YR 3/3", semente=2)
    op = {"lat": -15.8, "lon": -47.9, "umidade": "umido", "textura": "media", "simulacoes": 0}
    rb = analisar_pixels(img, horizonte="B", **op)
    ra = analisar_pixels(img, horizonte="A", profundidade_cm=10, **op)
    assert ra["entrada"]["horizonte"] == "A" and ra["entrada"]["profundidade_cm"] == 10
    assert any("horizonte A" in a for a in ra["alertas"])
    cor_a, cor_b = ra["conta"]["fatores"][0], rb["conta"]["fatores"][0]
    assert cor_a["peso"] < cor_b["peso"] and cor_a["valores"] != cor_b["valores"]
    assert ra["desempenho"]["top1"] < rb["desempenho"]["top1"]


def test_folha_branca_tem_cor_conhecida():
    for luz, alvo in (("ar_livre", (.828, .846, 1.018)), ("interior", (.865, .877, .908))):
        assert np.allclose(alvo_folha(luz), alvo, atol=6e-4)
        ref = np.array([230.0, 222, 205])
        linear = np.where(ref / 255 <= .04045, ref / 255 / 12.92, ((ref / 255 + .055) / 1.055) ** 2.4)
        assert np.allclose(linear * ganhos_branco(ref, luz), alvo_folha(luz), atol=1e-12)
    assert np.array_equal(alvo_folha(None), alvo_folha("ar_livre"))
    fichas = np.array([f["rgb"] for f in FICHAS], float)
    assert np.allclose(lab_para_rgb(rgb_para_lab(fichas)), fichas, atol=1e-6)


def test_perfil_do_aparelho_so_vale_com_a_folha():
    img = imagem_ficha("5YR 4/6")
    perfil = {"id": "p1", "A": [[.9, 0, 0], [0, 1.1, 0], [0, 0, 1]], "b": [3, 0, -1], "sigma": 3}
    op = {"lat": -15.8, "lon": -47.9, "umidade": "umido", "simulacoes": 0}
    com = analisar_pixels(img, ref_branco=[235, 235, 235], luz="interior", perfil_cor=perfil, **op)
    sem = analisar_pixels(img, ref_branco=[235, 235, 235], luz="interior", **op)
    media = [np.sum([g["prop"] * np.array(g["lab"]) for g in r["grupos"]], axis=0) for r in (com, sem)]
    assert np.allclose(media[0], np.array([.9, 1.1, 1]) * media[1] + [3, 0, -1], atol=1e-9)
    assert com["erro_cor"]["total"] == 3 and sem["erro_cor"]["total"] == 4
    fora = analisar_pixels(img, perfil_cor=perfil, **op)
    assert fora["entrada"]["perfil_cor"] is None and fora["erro_cor"]["camera"] == 7.5
    assert any("calibração do aparelho" in a for a in fora["alertas"])


def test_dados_consistentes():
    assert list(CLASSES) == REFERENCIA["classes"][:-1] and len(CLASSES) == 22
    for cod, c in CLASSES.items():
        for chave in ("nome", "ordem", "descricao", "criterio_cor", "atributos", "manejo"):
            assert c[chave], (cod, chave)
        assert REFERENCIA["ordens"][cod] == c["ordem"]
        assert TERRITORIO["mineralogia"]["classes"][cod]
    for q in PERGUNTAS:
        assert [n["id"] for n in q["niveis"]] == ([] if q["id"] == "gradiente" else REFERENCIA["niveis"][q["id"]])
    assert sorted(q["id"] for q in PERGUNTAS) == sorted(REFERENCIA["evidencias"])
    for nome, c in CULTURAS.items():
        assert set(c["clima"]) == {"Amazônia", "Cerrado", "Caatinga", "Mata Atlântica", "Pampa", "Pantanal"}, nome


def _modelo_aleatorio(n_entrada=23, semente=3):
    rng = np.random.default_rng(semente)
    classes = list(CLASSES)[:5]
    return {
        "classes": classes,
        "media": rng.normal(0, 10, n_entrada).tolist(),
        "desvio": rng.uniform(1, 20, n_entrada).tolist(),
        "camadas": [
            {
                "pesos": rng.normal(0, 0.3, (n_entrada, 8)).tolist(),
                "vies": rng.normal(0, 0.1, 8).tolist(),
                "ativacao": "relu",
            },
            {
                "pesos": rng.normal(0, 0.3, (8, 5)).tolist(),
                "vies": rng.normal(0, 0.1, 5).tolist(),
                "ativacao": "softmax",
            },
        ],
    }


def _casos():
    return [
        {
            "img": imagem_ficha("2.5YR 3/6", semente=1),
            "opcoes": {
                "lat": -15.8,
                "lon": -47.9,
                "umidade": "umido",
                "textura": None,
                "area": 0.7,
                "k": 4,
                "modelo_probs": {"LV": 0.6, "LA": 0.2, "RQ": 0.1, "GX": 0.05, "M": 0.05},
            },
            "cultura": "Soja",
        },
        {
            "img": imagem_ficha("10YR 5/6", semente=2, fundo=240),
            "opcoes": {"lat": -3.1, "lon": -60.0, "umidade": "seco", "textura": "argilosa", "area": 0.9, "k": 3},
            "cultura": "Mandioca",
        },
        {
            "img": imagem_mosqueada(),
            "opcoes": {"lat": -19.0, "lon": -57.6, "umidade": "umido", "textura": "media", "area": 0.6, "k": 5},
            "cultura": "Arroz irrigado",
        },
        {
            "img": imagem_ficha("10YR 7/3", semente=4),
            "opcoes": {
                "lat": -5.18,
                "lon": -40.68,
                "umidade": "seco",
                "textura": "arenosa",
                "area": 0.8,
                "k": 4,
                "ref_branco": [230, 222, 205],
                "luz": "interior",
                "relevo": "suave_ondulado",
                "estrutura": "graos_soltos",
            },
            "cultura": "Caju",
            "analise": {"v_pct": 35, "ctc_t": 3.5, "ph": 5.2, "argila": 9},
        },
        {
            "img": imagem_ficha("5YR 4/4", semente=5),
            "opcoes": {"lat": None, "lon": None, "umidade": "seco", "textura": None, "area": 0.7, "k": 4},
            "cultura": "Café",
        },
        {
            "img": imagem_ficha("7.5YR 3/2", semente=6),
            "opcoes": {
                "lat": -23.5,
                "lon": -46.6,
                "umidade": "umido",
                "textura": "argilosa",
                "area": 0.7,
                "k": 3,
                "horizonte": "A",
                "profundidade_cm": 10,
            },
            "cultura": "Milho",
        },
        {
            "img": imagem_ficha("5YR 5/6", semente=7),
            "opcoes": {
                "lat": -15.8,
                "lon": -47.9,
                "umidade": "seco",
                "textura": "media",
                "area": 0.7,
                "k": 4,
                "horizonte": "B",
                "profundidade_cm": 80,
                "ref_branco": [240, 236, 228],
                "perfil_cor": {"id": "x", "A": [[1.05, 0.01, 0], [0, 0.94, 0.02], [0.01, 0, 1.1]],
                               "b": [-1.5, 0.4, 0.8], "sigma": 2.9},
                "drenagem": "moderada",
                "cerosidade": "nitida",
                "profundidade_solo": "50_a_100",
            },
            "cultura": "Soja",
        },
        {
            "img": imagem_ficha("2.5YR 4/6", semente=8),
            "opcoes": {
                "lat": -22.9,
                "lon": -47.1,
                "umidade": "umido",
                "textura": "argilosa",
                "area": 0.7,
                "k": 4,
                "horizonte": "B",
                "argila_a": 18,
                "argila_b": 42,
                "transicao_abrupta": True,
            },
            "cultura": "Milho",
        },
        {
            "img": imagem_ficha("2.5YR 3/6", semente=9),
            "opcoes": {
                "lat": -15.8,
                "lon": -47.9,
                "umidade": "umido",
                "textura": "muito_argilosa",
                "area": 0.7,
                "k": 4,
                "argila_a": 55,
                "argila_b": 62,
            },
            "cultura": "Soja",
            "analise": {"v_pct": 35, "ctc_t": 9, "m_pct": 3, "m_b": 41.4, "ca_b": 0.3},
        },
        {
            "img": imagem_ficha("5YR 4/6", semente=10),
            "opcoes": {"lat": -15.8, "lon": -47.9, "umidade": "umido", "area": 0.7, "k": 4, "argila_b": "27,5"},
            "cultura": "Café",
            "analise": {"argila": 25, "m_pct": 60, "m_b": 12.2, "ca_b": None},
        },
    ]


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js não instalado")
@pytest.mark.parametrize("usar_tf", [False, True])
def test_paridade_python_javascript(tmp_path, usar_tf):
    tfjs = os.environ.get("TFJS_NODE")
    if usar_tf and not tfjs:
        pytest.skip("defina TFJS_NODE=/caminho/node_modules/@tensorflow/tfjs para testar o caminho TensorFlow.js")
    modelo = _modelo_aleatorio()
    casos, esperados = [], []
    for c in _casos():
        op = c["opcoes"]
        res = analisar_pixels(c["img"], **op)
        rec = recomendar(res, c["cultura"], c.get("analise"))
        x = extrair_caracteristicas(c["img"], op["area"], op.get("ref_branco"), op["umidade"], op.get("luz"))
        esperados.append((res, rec, x, prever_mlp(modelo, x)))
        alt, larg = c["img"].shape[:2]
        casos.append({"rgb": c["img"].reshape(-1).tolist(), "larg": larg, "alt": alt, "opcoes": op,
                      "cultura": c["cultura"], "analise": c.get("analise"), "modelo": modelo})
    arq = tmp_path / "casos.json"
    arq.write_text(json.dumps(casos))
    cmd = ["node", str(RAIZ / "tests" / "paridade.js"), str(arq)] + ([tfjs] if usar_tf else [])
    saida = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
    tol = 2e-3 if usar_tf else 1e-6  # TensorFlow.js usa float32
    for n, ((res, rec, x, mlp), js) in enumerate(zip(esperados, saida)):
        if usar_tf:                  # com float32, compara o que decide o resultado
            assert [c["codigo"] for c in res["classes"][:3]] == [c["codigo"] for c in js["res"]["classes"][:3]]
            for cp, cj in zip(res["classes"], js["res"]["classes"]):
                assert cp["prob"] == pytest.approx(cj["prob"], abs=tol)
            assert res["pixels"] == js["res"]["pixels"]
        else:                        # sem TensorFlow, o resultado inteiro tem de ser o mesmo, campo a campo
            _comparar(res, js["res"], f"caso {n}", tol)
            _comparar(rec, js["rec"], f"recomendação {n}", tol)
        assert np.allclose(x, js["caracteristicas"], atol=1e-6)
        for codigo, p in mlp.items():
            assert p == pytest.approx(js["mlp"][codigo], abs=1e-4)


def _comparar(py, js, onde, tol):
    """Compara duas estruturas: números com tolerância, o resto igual."""
    if isinstance(py, dict):
        assert isinstance(js, dict) and set(py) == set(js), (onde, set(py) ^ set(js or {}))
        for chave in py:
            _comparar(py[chave], js[chave], f"{onde}.{chave}", tol)
    elif isinstance(py, (list, tuple)):
        assert isinstance(js, list) and len(py) == len(js), (onde, py, js)
        for i, (a, b) in enumerate(zip(py, js)):
            _comparar(a, b, f"{onde}[{i}]", tol)
    elif py is None or isinstance(py, (bool, str)):
        assert py == js and type(py) is type(js), (onde, py, js)
    else:
        assert py == pytest.approx(js, abs=tol, rel=tol), (onde, py, js)


# --------------------------------------------------- perfil com dois horizontes --
@pytest.mark.parametrize("a, b, limite, atende", [
    (45, 70, 1.5, True),    # A com mais de 40% de argila: B/A > 1,5
    (45, 67, 1.5, False),
    (30, 50, 1.7, False),   # A com 15 a 40%: B/A > 1,7
    (30, 52, 1.7, True),
    (40, 69, 1.7, True),    # 40% ainda é a faixa de 15 a 40%
    (15, 26, 1.7, True),
    (10, 18, 1.8, False),   # A com menos de 15%: B/A > 1,8 (estrito)
    (10, 19, 1.8, True),
])
def test_relacao_textural_pelos_limites_do_sibcs(a, b, limite, atende):
    p = relacao_textural(a, b)
    assert p["limite"] == limite
    assert p["relacao"] == pytest.approx(b / a)
    assert p["atende_b_textural"] is atende
    assert p["mudanca_abrupta"] is None          # transição não informada
    assert "Relação textural" in p["texto"]


def test_mudanca_textural_abrupta_e_entradas_invalidas():
    assert relacao_textural(10, 20, True)["mudanca_abrupta"] is True    # A < 20%: o B dobra
    assert relacao_textural(10, 19, True)["mudanca_abrupta"] is False
    assert relacao_textural(25, 45, True)["mudanca_abrupta"] is True    # A ≥ 20%: +20 pontos
    assert relacao_textural(25, 44, True)["mudanca_abrupta"] is False
    assert "mudança textural abrupta, comum em Planossolos" in relacao_textural(10, 20, True)["texto"]
    for a, b in ((None, 30), (20, None), (0, 30), ("", 30), ("x", 30), (20, 120)):
        assert relacao_textural(a, b) is None


def test_gradiente_textural_muda_a_classificacao():
    img = imagem_ficha("2.5YR 4/6", semente=3)
    op = {"lat": -22.9, "lon": -47.1, "umidade": "umido", "textura": "argilosa", "simulacoes": 50}
    base = analisar_pixels(img, **op)
    com_bt = analisar_pixels(img, **op, argila_a=18, argila_b=42)
    sem_bt = analisar_pixels(img, **op, argila_a=45, argila_b=50)

    def p(r, cods):
        return sum(c["prob"] for c in r["classes"] if c["codigo"] in cods)

    arg, lat = ("PV", "PVA", "PA"), ("LV", "LVA", "LA")
    assert base["perfil"] is None
    assert com_bt["perfil"]["atende_b_textural"] and not sem_bt["perfil"]["atende_b_textural"]
    assert p(com_bt, arg) > p(base, arg) > p(sem_bt, arg)
    assert p(com_bt, lat) < p(base, lat) < p(sem_bt, lat)
    assert com_bt["entrada"]["argila_a"] == 18 and com_bt["entrada"]["argila_b"] == 42
    assert any("Argila de baixo ÷ argila de cima (2,33)" in m for c in com_bt["classes"][:3] for m in c["motivos"])


# ------------------------------------------- conjunto de predição e abstenção --
CLASSES_TESTE = [{"codigo": c, "prob": p} for c, p in
                 (("LV", 0.55), ("PV", 0.32), ("CX", 0.02), ("RQ", 0.01))]
SEM_CALIBRACAO = {"alfa": 0.1, "qhat": None, "n_calibracao": 0}


def _medido(corte):
    return {"corte": corte, "n": 3021, "proximas": [{"evidencia": "estrutura", "top1": 0.4}]}


def test_conjunto_pelo_corte_medido():
    c = conjunto_predicao(CLASSES_TESTE, _medido(0.4), SEM_CALIBRACAO, 0.1)
    assert c["tipo"] == "perfis" and c["cobertura_alvo"] == pytest.approx(0.9) and c["n_calibracao"] == 3021
    assert c["classes"] == ["LV"] and not c["abster"] and "confirme no campo" in c["texto"]
    irmas = [{"codigo": k, "prob": p} for k, p in (("LV", 0.5), ("LVA", 0.3), ("LA", 0.1))]
    c = conjunto_predicao(irmas, _medido(0.05), SEM_CALIBRACAO, 0.02)
    assert c["ordem_comum"] == "Latossolos" and not c["abster"] and "Todas são Latossolos" in c["texto"]
    c = conjunto_predicao(CLASSES_TESTE, _medido(0.1), SEM_CALIBRACAO, 0.05)
    assert c["classes"] == ["LV", "PV"] and not c["abster"] and "Duas classes possíveis" in c["texto"]
    c = conjunto_predicao(CLASSES_TESTE, _medido(0.02), SEM_CALIBRACAO, 0.1)
    assert c["classes"] == ["LV", "PV", "CX"] and c["abster"] and c["outras"]
    assert "estrutura do torrão" in c["texto"] and "classe que o app não traz" in c["texto"]
    assert conjunto_predicao(CLASSES_TESTE, None, SEM_CALIBRACAO) is None


def test_conjunto_conformal_calibrado():
    cal = {"alfa": 0.1, "qhat": 0.7, "n_calibracao": 120}
    c = conjunto_predicao(CLASSES_TESTE, _medido(0.02), cal, 0.1)
    assert c["tipo"] == "conformal" and c["cobertura_alvo"] == pytest.approx(0.9)
    assert c["classes"] == ["LV", "PV"] and not c["abster"] and c["n_calibracao"] == 120
    assert "n = 120" in c["texto"]
    tudo = conjunto_predicao(CLASSES_TESTE, None, dict(cal, qhat=1.0))       # corte 0: todas as classes
    assert tudo["classes"] == ["LV", "PV", "CX", "RQ"] and tudo["abster"]
    vazio = conjunto_predicao(CLASSES_TESTE, None, dict(cal, qhat=0.2))      # ninguém chega a 0,8
    assert vazio["classes"] == [] and vazio["abster"] and "atípica" in vazio["motivo"]


def test_analise_traz_conjunto_e_desempenho_medidos():
    res = analisar_pixels(imagem_ficha("2.5YR 3/6", semente=1), lat=-15.8, lon=-47.9, umidade="umido", simulacoes=0,
                          ref_branco=[240, 240, 240])
    c, d = res["conjunto"], res["desempenho"]
    assert c["tipo"] == "perfis" and c["classes"] == [k["codigo"] for k in res["classes"] if k["prob"] >= d["corte"]]
    assert d["top1"] == REFERENCIA["desempenho"]["B"]["com_local"][1][0][0] / 1000
    assert [x["top1"] for x in d["proximas"]] == sorted((x["top1"] for x in d["proximas"]), reverse=True)
