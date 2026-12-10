"""Testes do motor Python e da paridade com o motor JavaScript do APK.

    cd SOIL && python -m pytest -q
"""
import json
import os
import pathlib
import shutil
import subprocess

import numpy as np
import pytest

from geomaker_solo import analisar_pixels, detectar_bioma, recomendar
from geomaker_solo.caracteristicas import extrair_caracteristicas, prever_mlp
from geomaker_solo.cor import munsell_de_lab, rgb_da_notacao, rgb_para_lab
from geomaker_solo.dados import CLASSES, CULTURAS, FICHAS

RAIZ = pathlib.Path(__file__).resolve().parents[1]


def imagem_ficha(notacao, ruido=6, semente=0, forma=(90, 120), fundo=None):
    rng = np.random.default_rng(semente)
    img = np.array(rgb_da_notacao(notacao), float) + rng.normal(0, ruido, forma + (3,))
    if fundo is not None:  # moldura de outra cor (ex.: azulejo branco)
        img[:12], img[-12:], img[:, :12], img[:, -12:] = fundo, fundo, fundo, fundo
    return np.clip(img, 0, 255)


def imagem_mosqueada(semente=1):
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


@pytest.mark.parametrize("notacao,umidade,lat,lon,textura,esperado", [
    ("2.5YR 3/6", "umido", -15.8, -47.9, None, "LV"),         # vermelho, Cerrado
    ("5YR 4/6", "umido", -15.8, -47.9, None, "LVA"),          # vermelho-amarelo, Cerrado
    ("10YR 5/6", "umido", -3.1, -60.0, None, "LA"),           # amarelo, Amazônia
    ("10YR 7/3", "seco", -15.8, -47.9, "arenosa", "RQ"),      # areia clara, Cerrado
    ("10YR 2/1", "umido", -31.3, -54.1, "argilosa", "M"),     # preto, Pampa
    ("5GY 5/1", "umido", -19.0, -57.6, None, "GX"),           # gleizado, Pantanal
])
def test_classificacao_casos_tipicos(notacao, umidade, lat, lon, textura, esperado):
    r = analisar_pixels(imagem_ficha(notacao), lat=lat, lon=lon, umidade=umidade, textura=textura)
    assert r["classes"][0]["codigo"] == esperado
    assert abs(sum(c["prob"] for c in r["classes"]) - 1) < 1e-9


def test_amostra_seca_vira_umida_mais_escura():
    r = analisar_pixels(imagem_ficha("2.5YR 5/6"), lat=-15.8, lon=-47.9, umidade="seco")
    g = r["grupos"][0]
    assert g["umida"]["v"] < g["medida"]["v"]
    assert g["seca"] is g["medida"]


def test_fundo_branco_e_descartado():
    r = analisar_pixels(imagem_ficha("2.5YR 3/6", fundo=245), area=1.0, lat=-15.8, lon=-47.9)
    assert r["pixels"]["excluidos"]["brilho"] + r["pixels"]["excluidos"]["fundo"] > 0
    assert all(g["medida"]["c"] >= 3 for g in r["grupos"] if g["prop"] > 0.05)


def test_mosqueado_favorece_plintossolo():
    r = analisar_pixels(imagem_mosqueada(), lat=-18.0, lon=-56.5, umidade="umido")
    assert r["mosqueado"]
    assert "FF" in [c["codigo"] for c in r["classes"][:2]]


def test_pouco_solo_gera_erro():
    with pytest.raises(ValueError):
        analisar_pixels(np.full((60, 60, 3), 250.0))


def test_calagem_saturacao_por_bases():
    r = analisar_pixels(imagem_ficha("2.5YR 3/6"), lat=-15.8, lon=-47.9, umidade="umido")
    rec = recomendar(r, "Soja", {"v_pct": 30, "ctc_t": 8}, prnt=80)
    assert rec["calagem"]["dose_t_ha"] == pytest.approx(8 * (60 - 30) / 80)
    assert rec["calagem"]["origem"] == "análise de laboratório"
    assert recomendar(r, "Soja", {"v_pct": 70, "ctc_t": 8})["calagem"]["dose_t_ha"] == 0
    assert recomendar(r, "Soja", {"v_pct": 30, "ctc_t": 8, "argila": 50, "m_pct": 40})["gessagem"]["dose_t_ha"] == pytest.approx(2.5)


def test_gerador_aleatorio_reproduzivel():
    from geomaker_solo.motor import Aleatorio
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
    h0, h1 = inc["munsell_umida"]["h"]
    assert h0 <= r1["grupos"][0]["umida"]["h"] + 1.0 and h1 >= r1["grupos"][0]["umida"]["h"] - 1.0
    # cor bem dentro da classe: estável
    assert inc["estabilidade"] >= 0.8 and inc["frequencia"][0]["codigo"] == "LV"
    assert analisar_pixels(img, lat=-15.8, lon=-47.9, umidade="umido", simulacoes=0)["incerteza"] is None


def test_horizonte_a_reduz_peso_da_cor():
    img = imagem_ficha("5YR 3/3", semente=2)
    rb = analisar_pixels(img, lat=-15.8, lon=-47.9, umidade="umido", horizonte="B")
    ra = analisar_pixels(img, lat=-15.8, lon=-47.9, umidade="umido", horizonte="A", profundidade_cm=10)
    assert ra["entrada"]["horizonte"] == "A" and ra["entrada"]["profundidade_cm"] == 10
    assert any("horizonte A" in a for a in ra["alertas"])
    # com a cor menos decisiva, a distribuição fica mais espalhada (entropia maior)
    ent = lambda r: -sum(c["prob"] * np.log(c["prob"]) for c in r["classes"])  # noqa: E731
    assert ent(ra) > ent(rb)


def test_dados_consistentes():
    for cod, c in CLASSES.items():
        for chave in ("cor", "textura", "composicao", "quimica", "atributos", "manejo"):
            assert chave in c, (cod, chave)
    for nome, c in CULTURAS.items():
        assert set(c["clima"]) == {"Amazônia", "Cerrado", "Caatinga", "Mata Atlântica", "Pampa", "Pantanal"}, nome


def _modelo_aleatorio(n_entrada=23, semente=3):
    rng = np.random.default_rng(semente)
    classes = list(CLASSES)[:5]
    return {"classes": classes, "media": rng.normal(0, 10, n_entrada).tolist(),
            "desvio": rng.uniform(1, 20, n_entrada).tolist(),
            "camadas": [{"pesos": rng.normal(0, .3, (n_entrada, 8)).tolist(), "vies": rng.normal(0, .1, 8).tolist(), "ativacao": "relu"},
                        {"pesos": rng.normal(0, .3, (8, 5)).tolist(), "vies": rng.normal(0, .1, 5).tolist(), "ativacao": "softmax"}]}


def _casos():
    return [
        dict(img=imagem_ficha("2.5YR 3/6", semente=1), opcoes=dict(lat=-15.8, lon=-47.9, umidade="umido", textura=None, area=0.7, k=4,
                                                                 modelo_probs={"LV": 0.6, "LA": 0.2, "RQ": 0.1, "GX": 0.05, "M": 0.05}), cultura="Soja"),
        dict(img=imagem_ficha("10YR 5/6", semente=2, fundo=240), opcoes=dict(lat=-3.1, lon=-60.0, umidade="seco", textura="argilosa", area=0.9, k=3), cultura="Mandioca"),
        dict(img=imagem_mosqueada(), opcoes=dict(lat=-19.0, lon=-57.6, umidade="umido", textura="media", area=0.6, k=5), cultura="Arroz irrigado"),
        dict(img=imagem_ficha("10YR 7/3", semente=4), opcoes=dict(lat=-5.18, lon=-40.68, umidade="seco", textura="arenosa", area=0.8, k=4,
                                                               ref_branco=[230, 222, 205]), cultura="Caju",
             analise={"v_pct": 35, "ctc_t": 3.5, "ph": 5.2, "argila": 9}),
        dict(img=imagem_ficha("5YR 4/4", semente=5), opcoes=dict(lat=None, lon=None, umidade="seco", textura=None, area=0.7, k=4), cultura="Café"),
        dict(img=imagem_ficha("7.5YR 3/2", semente=6), opcoes=dict(lat=-23.5, lon=-46.6, umidade="umido", textura="argilosa", area=0.7, k=3,
                                                               horizonte="A", profundidade_cm=10), cultura="Milho"),
        dict(img=imagem_ficha("5YR 5/6", semente=7), opcoes=dict(lat=-15.8, lon=-47.9, umidade="seco", textura="media", area=0.7, k=4,
                                                              horizonte="B", profundidade_cm=80, ref_branco=[240, 236, 228]), cultura="Soja"),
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
        x = extrair_caracteristicas(c["img"], op["area"], op.get("ref_branco"), op["umidade"])
        esperados.append((res, rec, x, prever_mlp(modelo, x)))
        alt, larg = c["img"].shape[:2]
        casos.append({"rgb": c["img"].reshape(-1).tolist(), "larg": larg, "alt": alt, "opcoes": op,
                      "cultura": c["cultura"], "analise": c.get("analise"), "modelo": modelo})
    arq = tmp_path / "casos.json"
    arq.write_text(json.dumps(casos))
    cmd = ["node", str(RAIZ / "tests" / "paridade.js"), str(arq)] + ([tfjs] if usar_tf else [])
    saida = json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
    tol = 2e-3 if usar_tf else 1e-6  # TensorFlow.js usa float32
    for (res, rec, x, mlp), js in zip(esperados, saida):
        assert [c["codigo"] for c in res["classes"][:3]] == [c["codigo"] for c in js["res"]["classes"][:3]]
        for cp, cj in zip(res["classes"], js["res"]["classes"]):
            assert cp["prob"] == pytest.approx(cj["prob"], abs=tol)
        assert res["grupos"][0]["medida"]["notacao"] == js["res"]["grupos"][0]["medida"]["notacao"]
        assert res["grupos"][0]["umida"]["notacao"] == js["res"]["grupos"][0]["umida"]["notacao"]
        assert res["bioma"]["nome"] == js["res"]["bioma"]["nome"]
        assert res["confianca"] == js["res"]["confianca"]
        assert res["entrada"]["horizonte"] == js["res"]["entrada"]["horizonte"]
        ip, ij = res["incerteza"], js["res"]["incerteza"]
        assert ip["estabilidade"] == pytest.approx(ij["estabilidade"], abs=0.02)
        assert ip["frequencia"][0]["codigo"] == ij["frequencia"][0]["codigo"]
        for ch in ("h", "v", "c"):
            assert ip["munsell_umida"][ch] == pytest.approx(ij["munsell_umida"][ch], abs=1e-6 if not usar_tf else 0.05)
        assert ip["prob_intervalo"] == pytest.approx(ij["prob_intervalo"], abs=tol * 10)
        assert [c["nome"] for c in res["culturas"]] == [c["nome"] for c in js["res"]["culturas"]]
        assert res["composicao"]["argila"]["est"] == pytest.approx(js["res"]["composicao"]["argila"]["est"], abs=tol * 100)
        assert res["pixels"] == js["res"]["pixels"]
        assert rec["calagem"]["dose_t_ha"] == pytest.approx(js["rec"]["calagem"]["dose_t_ha"], abs=tol * 10)
        assert (rec["gessagem"] is None) == (js["rec"]["gessagem"] is None)
        assert np.allclose(x, js["caracteristicas"], atol=1e-6)
        for cls, p in mlp.items():
            assert p == pytest.approx(js["mlp"][cls], abs=1e-4)
