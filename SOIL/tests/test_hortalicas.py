"""Hortaliças para horta escolar e agricultura familiar (geomaker_solo/hortalicas.py e web/hortalicas.js).

Especificação: docs/HORTALICAS_ESPEC.md. Os testes do app (tests/js/hortalicas.test.js) conferem as regras e varrem as
combinações de fatores; aqui ficam a coerência da tabela com o gerador, a conta de um caso à mão e a paridade com o
JavaScript (tests/hortalicas_paridade.js) em entradas sorteadas, com e sem dados em falta.

    cd SOIL && python -m pytest -q tests/test_hortalicas.py
"""
import importlib.util
import pathlib
import random
import shutil

import pytest

from geomaker_solo import hortalicas as H
from geomaker_solo.dados import HORTALICAS as TAB
from test_agro import _comparar_com_js

NODE = shutil.which("node")
RAIZ = pathlib.Path(__file__).resolve().parents[1]
REGIOES = ["S", "SE", "NE", "CO", "N"]
IDS = [h["id"] for h in TAB["hortalicas"]]


def _gerador():
    """O módulo ferramentas/gerar_hortalicas.py, que não faz parte de um pacote."""
    spec = importlib.util.spec_from_file_location("gerar_hortalicas", RAIZ / "ferramentas" / "gerar_hortalicas.py")
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def test_tabela_e_a_que_o_gerador_escreve():
    # a base da FAO não vai no repositório: as colunas dela voltam da própria tabela, e o resto tem de sair igual
    g = _gerador()
    texturas = {v: k for k, v in g.TEXTURA_FAO.items()}
    fundos = {v: k for k, v in g.PROFUNDIDADE_FAO.items()}
    base = {h["ecocrop"]: {"TMIN": h["temp"][0], "TOPMN": h["temp"][1], "TOPMX": h["temp"][2], "TMAX": h["temp"][3],
                           "TEXT": ", ".join(texturas[t] for t in h["textura"]["otima"]),
                           "TEXTR": ", ".join(texturas[t] for t in h["textura"]["aceita"]),
                           "DEP": fundos[h["raiz_solo"][0]], "DEPR": fundos[h["raiz_solo"][1]],
                           "DRA": "poorly" if h["umido"] else "well"}
            for h in TAB["hortalicas"]}
    assert g.montar(base) == TAB


def test_transcricoes_tem_as_mesmas_hortalicas():
    g = _gerador()
    ids = [t[0] for t in g.linhas(g.ESPECIES)]
    assert ids == IDS
    assert [t[0] for t in g.linhas(g.PLANTIOS)] == ids and [t[0] for t in g.linhas(g.CUIDADOS)] == ids
    assert list(dict.fromkeys(t[0] for t in g.linhas(g.EPOCAS))) == ids
    for tabela in (g.AGUA, g.ACIDEZ):
        assert set(t[0] for t in g.linhas(tabela)) <= set(ids)
    assert g.AMENAS <= set(ids) and set(g.REGRAS) <= set(ids) and set(g.DIVERGENCIAS) <= set(ids)
    assert g.meses("10-2") == [10, 11, 12, 1, 2] and g.meses("5-5") == [5] and g.meses("*") == []


def test_caso_a_mao():
    clima = {"tmed": [27] * 12, "tmin": [22] * 12, "et0": [180] * 12, "et0_dia": [6] * 12, "chuva": [30] * 12}
    local = {"regiao": "NE", "clima": clima, "ad": 1, "v": 50, "t": 6, "prnt": 90, "ph": None}
    r = H.avaliar(H.planta("alface"), local)
    # (30 - 27) / (30 - 21) = 1/3, abaixo de 0,4: calor, com a cultivar de verão
    assert (r["veredito"], r["fatores"][0]["motivo"], r["meses"][0]["tipo"]) == ("manejo", "calor", "de verão")
    assert r["meses"][0]["s"] == pytest.approx(1 / 3)
    # 70 dias: dois meses inteiros e um terço, a 1,05 × 180 - 30 mm por mês
    assert r["agua"]["total"] == pytest.approx((1.05 * 180 - 30) * 70 / 30)
    # p = 0,30 + 0,04 × (5 - 6,3) = 0,248, de 30 mm de água disponível
    assert r["agua"]["lamina"] == pytest.approx(0.248 * 30)
    assert r["calcario"]["dose"] == pytest.approx([100 * 20 * 6 / 90, 100 * 30 * 6 / 90])


def _local(s):
    """Um local sorteado, com cada bloco às vezes ausente."""
    def talvez(valor, chance=0.85):
        return valor if s.random() < chance else None
    centro, amplitude = s.uniform(10, 30), s.uniform(0, 6)
    tmed = [centro + amplitude * s.uniform(-1, 1) for _ in range(12)]
    clima = {"tmed": tmed, "tmin": [t - s.uniform(3, 8) for t in tmed], "et0": [s.uniform(40, 220) for _ in range(12)],
             "chuva": [s.choice([0, s.uniform(0, 320)]) for _ in range(12)]}
    clima["et0_dia"] = [x / 30.4 for x in clima["et0"]]
    return {"regiao": talvez(s.choice(REGIOES), 0.95), "clima": talvez(clima, 0.9),
            "altitude": talvez(s.uniform(0, 1500)),
            "textura": talvez(s.choice(["arenosa", "media", "argilosa", "muito_argilosa"]), 0.95),
            "drenagem": talvez(s.choice(["boa", "boa", "moderada", "imperfeita", "ma"]), 0.95),
            "profundidade": talvez(s.choice(["raso", "medio", "profundo", "profundo"]), 0.95),
            "declive": talvez(s.choice([8, 20, s.uniform(0, 30)])),
            "pedras": s.random() < 0.3, "classe_sodica": s.random() < 0.2,
            "ece": talvez(s.choice([s.uniform(0, 3), s.uniform(0, 14)]), 0.6),
            "pst": talvez(s.choice([6, 15, s.uniform(0, 20)]), 0.4),
            "v": talvez(s.uniform(5, 95), 0.9), "t": talvez(s.uniform(1, 25), 0.95), "ph": talvez(s.uniform(4, 8), 0.5),
            "prnt": s.choice([60, 80, 100]), "ad": talvez(s.uniform(0.3, 1.8), 0.9)}


def _python(casos):
    """Cada caso no módulo Python; onde a função recebe a hortaliça, o caso traz o código, como no executor em JS."""
    por_codigo = {"agua_do_ciclo", "mes_de_plantio", "rendimento", "calcario", "adubo"}
    saida = {}
    for nome, lista in casos.items():
        saida[nome] = []
        for args in lista:
            if nome in por_codigo:
                args = [H.planta(args[0])] + args[1:]
            r = H.do_mes(H.analisar(args[0]), args[1]) if nome == "do_mes" else getattr(H, nome)(*args)
            saida[nome].append({"ok": r})
    return saida


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    s = random.Random(20261225)
    locais = [_local(s) for _ in range(400)]
    com_clima = [e for e in locais if e["clima"]]
    com_regiao = [e for e in locais if e["regiao"]]
    casos = {
        "aptidao_termica": [[t / 2, h["temp"]] for t in range(0, 80, 3) for h in TAB["hortalicas"]],
        "meses_do_ciclo": [[m, d] for m in range(1, 13) for d in (25, 30, 31, 60, 90, 95, 360, 500)],
        "regiao_de": [[u] for u in ("CE", "SP", "RS", "DF", "TO", "ZZ", None)],
        "agua_do_ciclo": [[i, s.randint(1, 12), s.randint(30, 360), s.choice(com_clima)] for i in IDS for _ in range(6)]
        + [["alface", 1, 60, {"clima": None}]],
        "mes_de_plantio": [[i, s.randint(1, 12), s.choice(com_regiao)] for i in IDS for _ in range(30)],
        "rendimento": [[i, x] for i in IDS for x in (0, 1, 1.3, 2.5, 6, 12, 40)],
        "calcario": [[i, s.choice(locais)] for i in IDS for _ in range(8)],
        "adubo": [[i] for i in IDS],
        "analisar": [[e] for e in locais],
        "do_mes": [[e, s.randint(1, 12)] for e in locais[:60]],
    }
    js, _ = _comparar_com_js(tmp_path, "hortalicas_paridade.js", casos, _python)
    listas = [c["ok"] for c in js["analisar"]]
    motivos = {(f["id"], f["motivo"]) for r in listas for a in r["lista"] for f in a["fatores"] if f["nivel"]}
    assert {("epoca", m) for m in ("regiao", "calor", "frio", "noites", "divergencia")} <= motivos
    fatores = {"altitude", "textura", "drenagem", "profundidade", "pedras", "declive", "sais", "sodio"}
    assert fatores <= {m[0] for m in motivos}
    assert {a["veredito"] for r in listas for a in r["lista"]} == set(H.VEREDITOS)
    faltas = {"regiao", "clima", "textura", "drenagem", "profundidade", "declive", "sais", "quimica"}
    assert {f for r in listas for f in r["faltas"]} == faltas
