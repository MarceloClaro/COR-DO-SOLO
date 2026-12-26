"""Modelo treinado da classe do solo (docs/CLASSIFICACAO_ESPEC.md, 4a): o app calcula o que foi treinado.

O treino e a gravação ficam em ferramentas/modelo_solos.py; a leitura, em geomaker_solo/arvores.py e em web/motor.js
(tests/js/modelo_solos.test.js). A igualdade entre o Python e o JavaScript é conferida em test_motor.py.
"""
import importlib.util
import json
import math
import pathlib
import types

import numpy as np
import pytest

from geomaker_solo import arvores, classificacao
from geomaker_solo.dados import FICHAS, MODELO_SOLOS, REFERENCIA

RAIZ = pathlib.Path(__file__).resolve().parents[1]
CASOS = json.loads((RAIZ / "tests" / "modelo_solos" / "casos.json").read_text(encoding="utf-8"))
EVIDENCIAS = REFERENCIA["evidencias"]


def _ferramenta(nome):
    """Módulo da pasta ferramentas/, que não é um pacote."""
    spec = importlib.util.spec_from_file_location(nome, RAIZ / "ferramentas" / f"{nome}.py")
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


TREINO = _ferramenta("modelo_solos")


def _conjunto(horizonte, lugares, niveis):
    """Perfis de mentira no formato do gerador: lugares = (lat, lon, bioma) e um dicionário de níveis por perfil."""
    biomas = MODELO_SOLOS["biomas"]
    return types.SimpleNamespace(
        n=len(lugares), horizonte=horizonte, lat=np.array([li[0] for li in lugares], float),
        lon=np.array([li[1] for li in lugares], float),
        bioma=np.array([biomas.index(li[2]) if li[2] else -1 for li in lugares]),
        nivel={e: np.array([-1 if n.get(e) is None else n[e] for n in niveis]) for e in EVIDENCIAS})


def test_chances_sao_as_do_scikit_learn():
    x = np.array([[math.nan if v is None else v for v in li] for li in CASOS["entradas"]])
    p, esperado = arvores.chances(arvores.abrir(MODELO_SOLOS), x), np.array(CASOS["chances"])
    assert p.shape == esperado.shape == (len(x), len(MODELO_SOLOS["classes"])) and len(x) >= 300
    assert np.isnan(x).sum() > 300
    assert np.abs(p - esperado).max() < 1e-3
    assert np.allclose(p.sum(1), 1, atol=1e-12)


def test_o_app_monta_a_mesma_linha_que_o_treino():
    campo = {"textura": "argilosa", "profundidade_solo": "50_a_100", "drenagem": "imperfeita", "relevo": "plano"}
    casos = [("B", (-15.8, -47.9, "Cerrado"), {**campo, "gradiente": 1.3}), ("A", (-5.18, -40.68, "Caatinga"), {}),
             ("B", (None, None, None), {"estrutura": "blocos", "cerosidade": "nao", "gradiente": 2.6})]
    tudo_visivel = np.ones((1, len(EVIDENCIAS)))
    for h, (lat, lon, bioma), visto in casos:
        for ficha in FICHAS[::29]:
            m = {"notacao": ficha["n"], "h": ficha["h"] or 0, "v": ficha["v"], "c": ficha["c"],
                 "gley": ficha["pg"] == "GLEY"}
            cor = classificacao.coordenadas_cor(m)
            ctx = classificacao.contexto(horizonte=h, sigma=5.0, lat=lat, lon=lon, bioma=bioma, **visto)
            lugar = (math.nan if lat is None else lat, math.nan if lon is None else lon, bioma)
            do_treino = TREINO.entradas(_conjunto(h, [lugar], [ctx["niveis"]]), [cor], 5.0, tudo_visivel,
                                        np.array([True]), EVIDENCIAS)
            np.testing.assert_array_equal([*cor, *ctx["entrada"]], do_treino[0])
    assert MODELO_SOLOS["entradas"] == [*TREINO.ENTRADAS_FIXAS, *EVIDENCIAS]
    # fora do Brasil não há bioma: as coordenadas também ficam de fora
    fora = classificacao.contexto(horizonte="B", sigma=4, lat=40.4, lon=-3.7, bioma=None)["entrada"]
    assert all(math.isnan(v) for v in fora[2:5])


def test_o_que_esta_escondido_nao_chega_ao_treino():
    perfis = _conjunto("B", [(-10.0, -50.0, "Cerrado")] * 2, [{e: 0 for e in EVIDENCIAS}] * 2)
    visivel = np.array([[1, 0, 1, 0, 1, 0, 1], [0, 1, 0, 1, 0, 1, 0]])
    x = TREINO.entradas(perfis, np.ones((2, 3)), np.array([4.0, 7.5]), visivel, np.array([True, False]), EVIDENCIAS)
    assert (np.isnan(x[:, 8:]) == (visivel == 0)).all()
    assert not np.isnan(x[0, :8]).any() and np.isnan(x[1, 5:8]).all() and x[:, 3].tolist() == [4.0, 7.5]


def test_treino_deixa_fora_a_parte_testada_e_as_classes_raras(monkeypatch):
    visto = {}

    def falso(**configuracao):                   # guarda o que receberia o treino, sem treinar
        visto["configuracao"] = configuracao
        return types.SimpleNamespace(fit=lambda x, y: visto.update(x=x, y=y))

    monkeypatch.setattr(TREINO, "HistGradientBoostingClassifier", falso)
    y = np.array([0] * 100 + [1] * 400 + [2] * 20)
    x, parte = np.arange(len(y), dtype=float)[:, None], np.arange(len(y)) % 10
    conjunto = types.SimpleNamespace(classe=y)
    dentro = TREINO.classes_do_modelo([conjunto, conjunto], 3)
    assert dentro.tolist() == [0, 1]             # a classe 2 tem menos de 30 perfis
    TREINO.treinar((x, y, parte), dentro, 3)
    assert set(visto["y"]) == {0, 1} and not (parte[visto["x"][:, 0].astype(int)] == 3).any()
    assert visto["configuracao"] == TREINO.CONFIGURACAO
    assert np.bincount(visto["y"]).tolist() == [90, 360]
    TREINO.treinar((x, y, parte), dentro)
    assert len(visto["y"]) == 500


def test_mistura_guarda_a_soma_e_a_classe_de_fora():
    freq = np.array([[0.5, 0.3, 0.15, 0.05], [0.1, 0.2, 0.3, 0.4]])
    modelo, dentro = np.array([[0.2, 0.7, 0.1], [0.6, 0.3, 0.1]]), np.array([0, 1, 3])
    p, c = arvores.misturar(freq, modelo, dentro)
    assert np.allclose(p.sum(1), 1) and (p[:, 2] == freq[:, 2]).all()
    for i in range(2):
        assert np.allclose(p[i, dentro], c[i] * np.sqrt(freq[i, dentro] * modelo[i]))
    # quando as duas concordam, nada muda
    igual, um = arvores.misturar(freq[0], freq[0, dentro] / freq[0, dentro].sum(), dentro)
    assert np.allclose(igual, freq[0]) and um == pytest.approx(math.sqrt(freq[0, dentro].sum()))


def test_arquivo_gravado_repete_o_scikit_learn_recem_treinado():
    pytest.importorskip("sklearn")
    rng, n = np.random.default_rng(7), 4000
    x = np.column_stack([rng.normal(size=n), rng.integers(0, 4, n).astype(float), rng.uniform(-30, 5, n)])
    x[rng.random((n, 3)) < 0.25] = np.nan
    # a terceira informação só importa por faltar ou não: o treino usa um corte "infinito", que o JSON não aceita
    y = np.where(np.isnan(x[:, 2]), 2, np.where(np.nan_to_num(x[:, 0]) + np.nan_to_num(x[:, 1]) > 1.5, 0, 1))
    y = np.where(rng.random(n) < 0.1, rng.integers(0, 3, n), y)
    modelo = TREINO.treinar((x, y, np.zeros(n)), np.array([0, 1, 2]))
    exportado = json.loads(json.dumps(TREINO.exportar(modelo, ["a", "b", "c"], ["x", "y", "z"]), allow_nan=False))
    assert TREINO.SEM_CORTE in exportado["cortes"][2]
    assert np.abs(arvores.chances(arvores.abrir(exportado), x) - modelo.predict_proba(x)).max() < 1e-3
