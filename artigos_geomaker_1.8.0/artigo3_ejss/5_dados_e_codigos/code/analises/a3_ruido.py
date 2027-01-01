"""Artigo 3: o resultado depende do sorteio do erro da câmera? Repete a leitura simulada (sigma 4,0) com dez sementes novas.

Usa os modelos já guardados (nenhum treino novo); os pesos da Eq. 1 são refeitos em cada sorteio, como no original.
Uso: python3 a3_ruido.py bdsolos.csv municipios.csv estados.csv   -> a3_ruido.json
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import pickle
import sys
from pathlib import Path

import numpy as np

A = Path(ANALISES)
sys.path[:0] = [str(A), REPOSITORIO + '/SOIL/ferramentas', REPOSITORIO + '/SOIL']
import a3_extra as e  # noqa: E402
import gerar_referencia_solos as g  # noqa: E402
import modelo_solos  # noqa: E402

SIGMA, SEMENTES = 4.0, range(101, 111)


def prever(b, modelos, leitura, logs):
    pesos = [g.ajustar_pesos(b, logs, np.flatnonzero(b.parte != f)) for f in range(g.PARTES)]
    saida = {}
    for nome in ('cor', 'cor_textura', 'completo'):
        nomes = g.RESUMOS[nome]
        visivel = np.tile([float(x in nomes) for x in g.NOMES_EVIDENCIAS], (b.n, 1))
        x = modelo_solos.entradas(b, leitura, SIGMA, visivel, np.full(b.n, True), g.NOMES_EVIDENCIAS)
        p = np.zeros((b.n, len(g.CLASSES)))
        for f, m in enumerate(modelos):
            te = np.flatnonzero(b.parte == f)
            q = g.posteriori(logs, pesos[f], nomes, te, True)
            p[te] = g.arvores.misturar(q, m.predict_proba(x[te]), m.classes_)[0]
        saida[nome] = e.medidas(p, b.classe, b.parte)
    return saida


def main():
    b = e.carregar(sys.argv[1:4])['B']
    modelos = pickle.load(open(A / 'a23_modelos.pkl', 'rb'))
    leitura = g.cores_lidas(b, SIGMA)
    logs = g.logs_fora_da_amostra(b, b, leitura)
    base = prever(b, modelos, leitura, logs)
    ref = json.load(open(A / 'a3_resultados.json', encoding='utf-8'))['desempenho']
    for nome, k in (('cor', 'cor+lugar'), ('cor_textura', 'cor+lugar+textura'), ('completo', 'completo')):
        assert abs(base[nome]['ordem'] - ref[k]['ordem'][0]) < 2e-3 and abs(base[nome]['log'] - ref[k]['log'][0]) < 2e-4, nome
    vezes = []
    for s in SEMENTES:
        leitura = g.ruido_da_camera(b.cor, b.neutra, SIGMA, np.random.default_rng(s))
        logs['cor'] = g.logs_da_cor(b, leitura)
        vezes.append(prever(b, modelos, leitura, logs))
        print(s, {n: {m: round(v[m], 2) for m in ('classe', 'ordem', 'log', 'cobertura', 'tamanho')} for n, v in vezes[-1].items()}, flush=True)
    R = {'publicado': base, 'sorteios': len(vezes),
         'faixa': {n: {m: [min(z), sum(z) / len(z), max(z)] for m in base[n] for z in [[v[n][m] for v in vezes]]} for n in base}}
    json.dump(R, open(A / 'a3_ruido.json', 'w'), ensure_ascii=False, indent=1)
    for n in base:
        print(n, {m: (round(base[n][m], 2), [round(x, 2) for x in R['faixa'][n][m]]) for m in ('classe', 'tres', 'ordem', 'log', 'cobertura', 'tamanho')})


if __name__ == '__main__':
    main()
