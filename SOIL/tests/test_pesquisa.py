"""Testes das ferramentas de pesquisa (registro, exportação e validação) e do lote.

    cd SOIL && python -m pytest -q
"""
import csv
import io
import json

import numpy as np
import pytest
from PIL import Image

from avaliar import linhas_csv, processar
from geomaker_solo import analisar_pixels
from geomaker_solo.cor import rgb_da_notacao
from geomaker_solo.pesquisa import (CAMPOS, avaliar, delta_e2000, kappa_cohen, kappa_ponderado, ler_munsell, para_csv,
                                    para_geojson, registro, relatorio_markdown, resposta_de_campo, sha256,
                                    similaridade, wilson)


def foto(notacao, semente=0, forma=(90, 120), folha=None):
    """Bytes de um PNG sintético da cor de uma ficha Munsell, com ruído; `folha`: cor da faixa de papel à direita."""
    rng = np.random.default_rng(semente)
    img = np.array(rgb_da_notacao(notacao), float) + rng.normal(0, 5, forma + (3,))
    if folha is not None:
        x = int(0.8 * forma[1])
        img[:, x:] = np.array(folha, float) + rng.normal(0, 1, (forma[0], forma[1] - x, 3))
    buf = io.BytesIO()
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(buf, "PNG")
    return buf.getvalue()


@pytest.mark.parametrize("lab1, lab2, esperado", [
    # Sharma, Wu & Dalal (2005), tabela de teste do CIEDE2000
    ((50.0, 2.6772, -79.7751), (50.0, 0.0, -82.7485), 2.0425),
    ((50.0, 0.0, 0.0), (50.0, -1.0, 2.0), 2.3669),
    ((50.0, 2.5, 0.0), (73.0, 25.0, -18.0), 27.1492),
    ((60.2574, -34.0099, 36.2677), (60.4626, -34.1751, 39.4387), 1.2644),
    ((22.7233, 20.0904, -46.6940), (23.0331, 14.9730, -42.5619), 2.0373),
])
def test_ciede2000_valores_de_referencia(lab1, lab2, esperado):
    for x, y in ((lab1, lab2), (lab2, lab1)):  # a fórmula é simétrica
        assert delta_e2000(x, y) == pytest.approx(esperado, abs=1e-4)


def test_ler_munsell_aceita_formatos_de_campo():
    m = ler_munsell("2,5yr 3/6")
    assert (m["h"], m["v"], m["c"]) == (2.5, 3.0, 6.0)
    assert ler_munsell("10R 4/6")["h"] == 0.0
    assert ler_munsell("5Y 6/3")["h"] == 15.0
    n = ler_munsell("N 5/")
    assert n["h"] is None and n["v"] == 5.0
    assert ler_munsell("") is None and ler_munsell(None) is None
    with pytest.raises(ValueError):
        ler_munsell("abc")
    # uma referência digitada errado não derruba a validação inteira
    m = avaliar([{"amostra": "x", "munsell_umida_ref": "5YR4-6", "umidade": "umido"}])
    assert m["referencias_invalidas"] == [("x", "munsell_umida_ref", "5YR4-6")]


def test_wilson_e_kappa():
    lo, hi = wilson(5, 10)
    assert lo == pytest.approx(0.2366, abs=1e-3) and hi == pytest.approx(0.7634, abs=1e-3)
    assert wilson(0, 0) == (None, None)
    assert kappa_cohen(list("AABB"), list("AABB")) == pytest.approx(1.0)
    assert kappa_cohen(list("AABB"), list("ABAB")) == pytest.approx(0.0)


def test_registro_csv_e_geojson():
    dados = foto("2.5YR 3/6")
    rgb = np.array(Image.open(io.BytesIO(dados)), float)
    res = analisar_pixels(rgb, -15.78, -47.93, "umido", "argilosa", horizonte="B", profundidade_cm=80)
    r1 = registro(res, "P1", "p1.png", sha256(dados), {"classe_ref": "LV"})
    res2 = analisar_pixels(rgb, None, None, "umido", None, simulacoes=0)
    r2 = registro(res2, "P2", "p2.png", sha256(dados))
    assert r1["horizonte"] == "B" and r1["profundidade_cm"] == 80 and r1["motor_versao"] == res["versao_motor"]
    assert len(r1["sha256"]) == 64 and 0 < r1["estabilidade"] <= 1
    assert r1["prob_1_p05"] <= r1["prob_1"] + 1e-9 or r1["prob_1_p05"] <= r1["prob_1_p95"]
    assert r2["estabilidade"] is None

    linhas = list(csv.DictReader(io.StringIO(para_csv([r1, r2]))))
    assert len(linhas) == 2 and linhas[0]["classe_ref"] == "LV"
    assert list(linhas[0].keys())[:len(CAMPOS)] == CAMPOS
    assert float(linhas[0]["latitude"]) == pytest.approx(-15.78)

    g = para_geojson([r1, r2])
    json.dumps(g)  # serializável
    assert g["type"] == "FeatureCollection" and len(g["features"]) == 1  # P2 não tem coordenadas
    assert g["features"][0]["geometry"]["coordinates"] == [-47.93, -15.78]


def test_lote_e_validacao_ponta_a_ponta():
    texto = ("arquivo;amostra;umidade;textura;horizonte;classe_ref;munsell_umida_ref\n"
             "a.png;A1;umido;argilosa;B;LV;2.5YR 3/6\n"
             "b.png;B1;umido;media;B;LA;10YR 5/6\n"
             "c.png;C1;umido;argilosa;B;LV;2.5YR 3/6\n")
    linhas = linhas_csv(texto)
    assert linhas[0]["amostra"] == "A1"  # separador ';' detectado
    fotos = {"a.png": foto("2.5YR 3/6", 1), "b.png": foto("10YR 5/6", 2), "c.png": foto("2.5YR 3/6", 3)}
    for m in linhas:
        m["_bytes"] = fotos[m["arquivo"]]
    registros, erros = processar(None, linhas, {"lat": -15.78, "lon": -47.93}, 0.7, 4)
    assert not erros and len(registros) == 3
    assert all(r["latitude"] == -15.78 for r in registros)

    m = avaliar(registros)
    c = m["classificacao"]
    assert c["n"] == 3 and 0 <= c["acuracia_top1"] <= c["acuracia_top3"] <= 1
    assert sum(sum(l.values()) for l in c["matriz"].values()) == 3
    assert m["cor"]["umida"]["n"] == 3 and m["cor"]["umida"]["delta_e2000_mediano"] < 10
    rel = relatorio_markdown(m)
    assert "Acurácia" in rel or "acurácia" in rel


@pytest.mark.parametrize("coluna, texto, esperado", [
    ("drenagem", "Boa", "boa"), ("drenagem", " MÁ ", "ma"), ("profundidade_solo", "mais de 100 cm", "mais_de_100"),
    ("profundidade_solo", "50_a_100", "50_a_100"), ("estrutura", "Prismas ou colunas", "prismas"),
    ("cerosidade", "Brilho fraco", "fraca"), ("relevo", "forte ondulado", "forte_ondulado"),
    ("textura", "média", "media"), ("textura", "muito_argilosa", "muito_argilosa"),
    ("luz", "ao ar livre", "ar_livre"), ("luz", "interior", "interior"), ("drenagem", "", None), ("luz", None, None),
])
def test_resposta_de_campo_da_planilha(coluna, texto, esperado):
    assert resposta_de_campo(coluna, texto) == esperado


def test_lote_usa_as_respostas_de_campo_e_aponta_a_invalida():
    dados = foto("5YR 4/6", 4, folha=(210, 214, 220))
    linhas = linhas_csv(
        "arquivo,textura,estrutura,cerosidade,profundidade_solo,drenagem,relevo,luz,ref_branco_x,ref_branco_y\n"
        "a.png,Média,Blocos,Brilho nítido,mais_de_100,Boa,plano,interior,0.9,0.5\nb.png,media,,,,ótima,,,,\n"
    )
    for m in linhas:
        m["_bytes"] = dados
    registros, erros = processar(None, linhas, {}, 0.7, 4)
    assert len(registros) == 1 and len(erros) == 1
    r = registros[0]
    assert [r[c] for c in ("textura", "estrutura", "cerosidade", "profundidade_solo", "drenagem", "relevo", "luz")] == [
        "media", "blocos", "nitida", "mais_de_100", "boa", "plano", "interior"]
    assert erros[0][0] == "b.png" and "drenagem" in erros[0][1] and "boa, moderada, imperfeita, ma" in erros[0][1]


def test_lote_le_a_folha_no_ponto_da_planilha_ou_procura():
    """A posição vai de 0 a 1: com a folha à direita, o ponto (0,9; 0,5) está nela e o (0,5; 0,5) está no solo."""
    papel = (150, 160, 190)
    linhas = linhas_csv("arquivo,ref_branco_x,ref_branco_y\na.png,\"0,9\",\"0,5\"\nb.png,0.5,0.5\nc.png,,\nd.png,9,5\n")
    for m in linhas:
        m["_bytes"] = foto("5YR 3/4", 6, folha=papel)
    registros, erros = processar(None, linhas, {}, 0.6, 4)
    # erro da câmera e da conversão seco -> úmido: raiz de 4² + 3² com a folha, de 7,5² + 3² sem ela
    assert {r["arquivo"]: r["sigma_cor"] for r in registros} == {"a.png": 5.0, "c.png": 8.08}
    assert [a for a, _ in erros] == ["b.png", "d.png"] and "escuro demais" in erros[0][1] and "de 0 a 1" in erros[1][1]
    procurando, _ = processar(None, [linhas[2]], {"procurar_folha": True, "luz": "interior"}, 0.6, 4)
    assert procurando[0]["luz"] == "interior" and procurando[0]["sigma_cor"] == 5.0


def test_lote_registra_erro_de_foto_invalida():
    linhas = [{"arquivo": "x.png", "_bytes": b"nao e imagem"}]
    registros, erros = processar(None, linhas, {}, 0.7, 4)
    assert not registros and erros and erros[0][0] == "x.png"


# --------------------------------------------- rigor: distância taxonômica --
def _reg(ref, c1, p1, c2, p2, c3, p3, estab=0.9):
    return {"amostra": ref + c1, "classe_ref": ref, "classe_1": c1, "prob_1": p1, "classe_2": c2, "prob_2": p2,
            "classe_3": c3, "prob_3": p3, "estabilidade": estab}


LOTE_RIGOR = [
    _reg("LV", "LV", 0.7, "LVA", 0.2, "PV", 0.05),    # acerto
    _reg("LV", "LVA", 0.5, "LV", 0.4, "PV", 0.05),    # erro na mesma ordem (Latossolos)
    _reg("PV", "LV", 0.6, "PV", 0.3, "LVA", 0.05),    # erro entre ordens
    _reg("RQ", "RQ", 0.9, "LA", 0.05, "E", 0.03),     # acerto
]


def test_similaridade_pela_hierarquia_do_sibcs():
    assert similaridade("LV", "LV") == 1.0
    assert similaridade("LV", "LA") == 0.5          # mesma ordem
    assert similaridade("PV", "PVA") == 0.5
    assert similaridade("LV", "PV") == 0.0          # ordens diferentes
    assert similaridade("XX", "XX") == 1.0          # código desconhecido só casa consigo
    assert similaridade("XX", "LV") == 0.0


def test_kappa_ponderado_reduz_ao_de_cohen_com_pesos_identidade():
    ref, pred = list("AABBC"), list("ABBBC")
    assert kappa_ponderado(ref, pred, lambda a, b: float(a == b)) == pytest.approx(kappa_cohen(ref, pred))
    assert kappa_ponderado([], []) is None


def test_metricas_de_rigor_pedologico():
    c = avaliar(LOTE_RIGOR)["classificacao"]
    assert c["acuracia_top1"] == pytest.approx(0.5)
    assert c["acuracia_ordem"] == pytest.approx(0.75)                # 1º nível do SiBCS
    assert c["ic95_ordem"][0] < 0.75 < c["ic95_ordem"][1]
    assert c["acuracia_ponderada"] == pytest.approx((1 + 0.5 + 0 + 1) / 4)
    assert c["kappa_ponderado"] == pytest.approx(0.4)                 # calculado à mão
    assert c["kappa"] == pytest.approx(0.1875 / 0.6875)
    # Brier na partição {1ª, 2ª, 3ª, demais}: 0 = perfeito, 2 = pior
    assert c["brier"] == pytest.approx((0.135 + 0.615 + 0.855 + 0.0138) / 4)
    assert c["n_brier"] == 4
    cal = c["calibracao"]
    assert len(cal["faixas"]) == 10
    assert [f["n"] for f in cal["faixas"]] == [0, 0, 0, 0, 0, 1, 1, 1, 0, 1]
    assert cal["faixas"][7] == {"de": 0.7, "ate": 0.8, "n": 1, "confianca_media": 0.7, "acuracia": 1.0}
    assert cal["faixas"][0]["confianca_media"] is None
    assert cal["ece"] == pytest.approx((0.3 + 0.5 + 0.6 + 0.1) / 4)


def test_rigor_tolera_probabilidades_ausentes_ou_texto():
    regs = [dict(r) for r in LOTE_RIGOR]
    regs[0]["prob_1"] = "0,7"            # planilha com vírgula decimal
    regs[3]["prob_2"] = None             # sem probabilidade: fica fora do Brier e do ECE
    regs[3]["prob_1"] = ""
    c = avaliar(regs)["classificacao"]
    assert c["n_brier"] == 3
    assert c["brier"] == pytest.approx((0.135 + 0.615 + 0.855) / 3)
    assert sum(f["n"] for f in c["calibracao"]["faixas"]) == 3


def test_relatorio_traz_metricas_pedologicas():
    md = relatorio_markdown(avaliar(LOTE_RIGOR))
    for trecho in ("1º nível (ordem)", "Acurácia ponderada", "Kappa ponderado", "Rossiter", "Brier",
                   "ECE", "Calibração", "Exatidão do usuário", "Exatidão do produtor", "Brus"):
        assert trecho in md, trecho
