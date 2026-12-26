"""Análise integrada do solo (geomaker_solo/cruzamentos.py e web/cruzamentos.js).

Especificação: docs/CRUZAMENTOS_ESPEC.md. Os testes do app (tests/js/cruzamentos.test.js) conferem as regras; aqui ficam
os quadros-guia contra o texto do livro, o balanço mensal contra a equação diferencial de que ele é a solução e a
paridade com o JavaScript (tests/cruzamentos_paridade.js) em milhares de entradas sorteadas, com e sem dados em falta.

    cd SOIL && python -m pytest -q tests/test_cruzamentos.py
"""
import random
import shutil

import pytest

from geomaker_solo import cruzamentos as X
from geomaker_solo.dados import CRUZAMENTOS as TAB
from test_agro import _comparar_com_js

NODE = shutil.which("node")
CRATEUS = {"chuva": [106.9, 123.2, 171.2, 147.9, 64.8, 29.4, 13.3, 8.3, 1.2, 6.2, 12.1, 29.9],
           "et0": [154.0, 132.8, 136.5, 123.5, 119.4, 121.9, 141.5, 170.1, 193.2, 207.4, 186.6, 177.2]}
SIMBOLOS = {"N": 0, "N/L": 0.5, "L": 1, "L/M": 1.5, "M": 2, "M/F": 2.5, "F": 3, "F/MF": 3.5, "MF": 4}
# Tabela 11 do livro (região semiárida), linha a linha, como está impressa: fatores f, h, o, e, m nos manejos A, B e C
SEMIARIDO = """
boa      N/L N   N   | L/M L/M L/M | L   L   N/L | L   N/L N   | M   L/M N
regular  L   L   L   | M   M   M   | M   L/M L   | L/M L   N/L | M/F M   L
restrita M   L/M L/M | M/F M/F M/F | F   M   M   | M/F M   L/M | F   M/F M
"""


def test_quadro_guia_do_semiarido_confere_com_o_livro():
    for linha in SEMIARIDO.strip().splitlines():
        classe, resto = linha.split(None, 1)
        for fator, graus in zip("fhoem", resto.split("|")):
            esperado = [SIMBOLOS[g] for g in graus.split()]
            assert TAB["quadro_guia"]["semiarido"]["lavoura"][classe][fator] == esperado, (classe, fator)


def test_balanco_mensal_e_a_solucao_da_equacao_diferencial():
    # nos meses secos, dS/dt = -(ET0 - P)·S/CAD: a integração passo a passo tem de dar o mesmo armazenamento
    b = X.balanco_mensal(CRATEUS["chuva"], CRATEUS["et0"], 133)
    s, n = b["meses"][-1]["armazenamento"], 2000
    for mes in b["meses"]:
        falta = mes["et0"] - mes["chuva"]
        if falta <= 0:
            s = min(133, s - falta)
        else:
            h, k = 1 / n, falta / 133
            for _ in range(n):
                k1 = -k * s
                k2 = -k * (s + h * k1 / 2)
                k3 = -k * (s + h * k2 / 2)
                s += h * (k1 + 2 * k2 + 2 * k3 - k * (s + h * k3)) / 6
        assert s == pytest.approx(mes["armazenamento"], abs=1e-6), mes["mes"]
    assert b["sem_agua"] == [6, 7, 8, 9, 10, 11, 12]


def test_exemplo_do_sertao_em_python():
    g = {"nutrientes": 1, "sais": 0, "h": 3, "o": 0, "e": 0, "m": 1}
    r = X.aptidao(g, "semiarido")
    assert (r["simbolo"], r["limitantes"]["B"]) == ("4(p)", ["h"])


def _talvez(sorteio, valor, chance=0.85):
    return valor if sorteio.random() < chance else None


def _entrada(s):
    """Uma entrada sorteada, com cada bloco às vezes ausente."""
    codigo = s.choice(["LV", "PVA", "RQ", "RL", "TC", "GX", "SN", "VX", "NV"])
    classe = {"codigo": codigo, "drenagem": s.choice(["boa", "moderada", "imperfeita", "ma"]),
              "profundidade": s.choice(["raso", "medio", "profundo"]),
              "restricoes": s.sample(["erosao", "sodicidade", "encharcamento", "lixiviacao"], s.randint(0, 2))}
    medidos = [k for k in "vtm" if s.random() < 0.5]
    quimica = {"v": s.uniform(0, 100), "t": s.uniform(1, 25), "m": s.choice([0, s.uniform(0, 90)]), "medidos": medidos,
               "p": _talvez(s, s.uniform(0, 50), 0.5), "k": _talvez(s, s.uniform(0, 120), 0.5),
               "mo": _talvez(s, s.uniform(1, 80), 0.5), "m_b": _talvez(s, s.uniform(0, 90), 0.3)}
    escala = s.choice([0.3, 1, 2])
    clima = {"chuva": [s.choice([0, s.uniform(0, 250)]) * escala for _ in range(12)],
             "et0": [s.uniform(60, 220) for _ in range(12)], "semiarido": s.random() < 0.4}
    fontes = [{"fonte": "laboratorio", "valor": s.uniform(0, 100), "camada": "cima"},
              {"fonte": "tato", "grupo": s.choice(["arenosa", "media"]), "camada": s.choice(["cima", "baixo"])},
              {"fonte": "soilgrids", "valor": s.uniform(5, 70)}]
    lamina = _talvez(s, s.uniform(0, 2000))
    return {
        "lat": _talvez(s, s.uniform(-33, 5)), "bioma": s.choice(["Caatinga", "Cerrado", "Pampa"]),
        "classe": _talvez(s, classe), "horizonte": s.choice(["A", "B", None]), "mosqueado": s.random() < 0.3,
        "cor": _talvez(s, {"v": s.uniform(2, 8), "c": s.uniform(0, 8), "gley": s.random() < 0.1}),
        "drenagem": _talvez(s, s.choice(["boa", "moderada", "imperfeita", "ma"]), 0.5),
        "profundidade_solo": _talvez(s, s.choice(["ate_50", "50_a_100", "mais_de_100"]), 0.5),
        "transicao_abrupta": s.choice([True, False, None]), "quimica": _talvez(s, quimica, 0.95),
        "cees": _talvez(s, s.choice([s.uniform(0, 4), s.uniform(3, 20)]), 0.4),
        "pst": _talvez(s, s.uniform(0, 25), 0.4), "ecw": _talvez(s, s.uniform(0, 4), 0.6),
        "argila": _talvez(s, {"valor": s.choice([15, 35, 60, s.uniform(0, 100)]), "origem": "laboratorio"}, 0.95),
        "textura_usda": _talvez(s, s.choice(list(TAB["infiltracao"]))), "clima": _talvez(s, clima, 0.9),
        "ad": _talvez(s, s.uniform(0.3, 1.8), 0.95), "lamina_anual": lamina, "metodo": s.choice(["Superfície", None]),
        "evaporacao": _talvez(s, {"faixa": [s.uniform(0, 50), s.uniform(50, 90)], "dias": 120}),
        "terreno": _talvez(s, {"declive": _talvez(s, s.choice([3, 8, 20, s.uniform(0, 60)]), 0.9),
                               "tpi": s.uniform(-15, 30)}, 0.9),
        "mapa": s.choice(["classe", "componente", "ordem", "diverge", "sem_solo", None]),
        "fontes_argila": s.sample(fontes, s.randint(0, 3)),
        "ndvi": _talvez(s, {"media": s.uniform(0.1, 0.9), "meses": s.sample(range(1, 13), s.randint(1, 5))}),
    }


def _python(casos):
    saida = {}
    for nome, lista in casos.items():
        saida[nome] = []
        for args in lista:
            try:
                saida[nome].append({"ok": getattr(X, nome)(*args)})
            except ValueError as err:
                saida[nome].append({"erro": str(err)})
    return saida


@pytest.mark.skipif(NODE is None, reason="Node.js não instalado")
def test_paridade_python_javascript(tmp_path):
    s = random.Random(20261225)
    graus = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]
    chuvas = [[s.choice([0, s.uniform(0, 300)]) for _ in range(12)] for _ in range(60)]
    casos = {
        "balanco_mensal": [[c, [s.uniform(50, 220) for _ in c], s.uniform(5, 250)] for c in chuvas]
        + [[chuvas[0], chuvas[1], 0], [chuvas[0][:11], chuvas[1], 50], [[None] * 12, chuvas[1], 50]],
        "erosividade": [[c] for c in chuvas] + [[[0] * 12]],
        "grau_agua": [[n, c] for n in range(13) for c in (300, 500, 650, 700, 999, 1000, 1800)],
        "grau_fertilidade": [[{"v": s.uniform(0, 100), "t": s.uniform(0, 20), "m": s.uniform(0, 80),
                               "cees": s.choice([None, 3.9, 4, 8, 8.1, 15, 15.1]),
                               "pst": s.choice([None, 5.9, 6, 15, 15.1])}] for _ in range(200)],
        "grau_erosao": [[d, a] for d in (0, 2.9, 3, 7.9, 8, 13, 20, 45, 80) for a in (True, False)],
        "grau_mecanizacao": [[{"declive": d, "drenagem": o, "profundidade": z, "argila": a, "codigo": c}]
                             for d in (1, 3, 8, 20, 45) for o in TAB["drenagem"] for z in (0.5, 0.75, 1)
                             for a, c in ((10, "RQ"), (15, "PV"), (30, "VX"), (60, "LV"), (61, None))],
        "aptidao": [[{"nutrientes": s.choice(graus[:7]), "sais": s.choice([0, 0, 0, 2, 3, 4]), "h": s.choice(graus),
                      "o": s.choice([0, 1, 2, 3]), "e": s.choice(graus + [5]), "m": s.choice(graus)}, r]
                    for r in TAB["quadro_guia"] for _ in range(500)],
        "regiao": [[lat, a] for lat in (-30, -23.5, -23.4, -5, None) for a in (True, False, None)],
        "metodos": [[t, d] for t in TAB["infiltracao"] for d in (None, 0, 0.5, 0.6, 3, 3.1)],
        "sais_da_agua": [[s.uniform(0, 5), s.uniform(0, 2000)] for _ in range(20)],
        "grupo_textural": [[a] for a in (0, 14.99, 15, 35, 59.9, 60, 100)],
        "teor": [[t, a, x] for t in ("materia_organica", "ctc") for a in (10, 15, 35, 60, 61)
                 for x in (0.5, 0.8, 1, 1.5, 2.4, 3, 3.2, 4, 6, 9, 18.1)],
        "fosforo": [[a, p] for a in (5, 10, 15, 16, 35, 48, 60, 70, 85) for p in (None, 0, 3, 6, 6.1, 12, 25, 41)],
        "potassio": [[t, k] for t in (2, 3.99, 4, 12) for k in (None, 0, 15, 15.1, 25, 30, 40, 50, 80, 81)],
        "analisar": [[_entrada(s)] for _ in range(2500)],
    }
    js, _ = _comparar_com_js(tmp_path, "cruzamentos_paridade.js", casos, _python)
    analises = [c["ok"] for c in js["analisar"]]
    # os quatro níveis e as catorze leituras aparecem no sorteio, com e sem dado em falta
    assert {i["nivel"] for a in analises for i in a["itens"]} == {"alerta", "atencao", "informativo", "favoravel"}
    assert len({i["id"] for a in analises for i in a["itens"]}) == 14
    assert len({f["id"] for a in analises for f in a["faltas"]}) == 14
    assert {a["aptidao"]["grupo"] for a in analises if a["aptidao"]} == {1, 2, 3, 4, 5, 6}
