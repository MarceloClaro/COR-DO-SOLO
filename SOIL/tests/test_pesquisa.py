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
from geomaker_solo.pesquisa import (CAMPOS, avaliar, delta_e2000, kappa_cohen, ler_munsell, para_csv,
                                    para_geojson, registro, relatorio_markdown, sha256, wilson)


def foto(notacao, semente=0, forma=(90, 120)):
    rng = np.random.default_rng(semente)
    img = np.array(rgb_da_notacao(notacao), float) + rng.normal(0, 5, forma + (3,))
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
    assert delta_e2000(lab1, lab2) == pytest.approx(esperado, abs=1e-4)
    assert delta_e2000(lab2, lab1) == pytest.approx(esperado, abs=1e-4)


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


def test_lote_registra_erro_de_foto_invalida():
    linhas = [{"arquivo": "x.png", "_bytes": b"nao e imagem"}]
    registros, erros = processar(None, linhas, {}, 0.7, 4)
    assert registros == [] and erros and erros[0][0] == "x.png"
