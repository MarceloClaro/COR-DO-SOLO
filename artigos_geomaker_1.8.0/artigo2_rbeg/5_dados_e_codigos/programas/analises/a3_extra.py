"""Artigo 3, análises complementares com a configuração já adotada (nenhuma escolha nova de modelo).

(a) partes sorteadas por perfil contra partes por levantamento: quanto a validação aleatória exagera o acerto;
(b) frequências, árvores e mistura nas mesmas partes por levantamento;
(c) capa de Cohen, para comparar com outros estudos; (d) acerto por faixa de probabilidade.
Cada medida é a média de dez sorteios do erro da cor (a3_previsoes.pkl nas partes por levantamento; as mesmas sementes nas partes ao acaso).
Uso: python3 a3_extra.py bdsolos.csv municipios.csv estados.csv processos
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import itertools
import json
import math
import multiprocessing
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
sys.path.insert(0, REPOSITORIO + '/SOIL')
import gerar_referencia_solos as g  # noqa: E402
import modelo_solos  # noqa: E402

A = Path(ANALISES)
SIGMA = 4.0
CASOS = {'cor+lugar': [], 'cor+lugar+textura': ['textura'], 'completo': g.NOMES_EVIDENCIAS}
SORTEIOS = 3    # três repartições ao acaso, para o resultado não depender de um sorteio só


def carregar(caminhos, sorteio=None):
    """Perfis com a parte por levantamento (sorteio=None) ou sorteada por perfil."""
    bdsolos, municipios, estados = caminhos
    _, perfis = g.ler_perfis(bdsolos)
    g.localizar(perfis, municipios, estados)
    partes = g.repartir([p['trab'] for p in perfis])
    if sorteio is not None:
        rng = np.random.default_rng([g.SEMENTE, sorteio])
        partes = rng.permutation(np.arange(len(perfis)) % g.PARTES)
    for p, parte in zip(perfis, partes):
        p['classe'], p['parte'] = g.rotulo(p), int(parte)
    return {h: g.montar_conjunto(perfis, h) for h in 'AB'}


def prever(dados, modelos, sorteio=None, logs=None):
    """Probabilidades fora da amostra: frequências, árvores e mistura, em cada caso, com um sorteio do erro da cor."""
    leitura = g.cores_lidas(dados, SIGMA) if sorteio is None else g.ruido_da_camera(dados.cor, dados.neutra, SIGMA, np.random.default_rng([20261229, 400, sorteio]))
    logs = g.logs_fora_da_amostra(dados, dados, leitura) if logs is None else {**logs, 'cor': g.logs_da_cor(dados, leitura)}
    pesos = [g.ajustar_pesos(dados, logs, np.flatnonzero(dados.parte != f)) for f in range(g.PARTES)]
    saida = {}
    for caso, nomes in CASOS.items():
        visivel = np.tile([float(e in nomes) for e in g.NOMES_EVIDENCIAS], (dados.n, 1))
        x = modelo_solos.entradas(dados, leitura, SIGMA, visivel, np.ones(dados.n, bool), g.NOMES_EVIDENCIAS)
        p = {k: np.zeros((dados.n, len(g.CLASSES))) for k in ('frequencias', 'arvores', 'mistura')}
        for f in range(g.PARTES):
            q = np.flatnonzero(dados.parte == f)
            p['frequencias'][q] = g.posteriori(logs, pesos[f], nomes, q, True)
            m = modelos[f].predict_proba(x[q])
            p['arvores'][np.ix_(q, modelos[f].classes_)] = m
            p['mistura'][q] = g.arvores.misturar(p['frequencias'][q], m, modelos[f].classes_)[0]
        saida[caso] = p
    lugar = np.exp(logs['local'] - logs['local'].max(1, keepdims=True))
    saida['lugar'] = {'frequencias': lugar / lugar.sum(1, keepdims=True)}
    return saida


CO = g.CLASSE_ORDEM


def ordens(p):
    return np.stack([p[:, CO == j].sum(1) for j in range(len(g.ORDENS))], 1)


def capa(a, b, k):
    t = np.zeros((k, k))
    np.add.at(t, (a, b), 1)
    t /= t.sum()
    esp = float((t.sum(0) * t.sum(1)).sum())
    return float((np.trace(t) - esp) / (1 - esp))


def medidas(p, y, parte, vezes=1):
    """Medidas de um caso; com vários sorteios empilhados, o limiar é calibrado dentro de cada um."""
    um = np.arange(len(y))
    sorteio = um // (len(y) // vezes)
    pos, po = np.argsort(-p, 1, kind='stable'), ordens(p)
    certa = p[um, y]
    r = {'classe': 100 * float((pos[:, 0] == y).mean()), 'tres': 100 * float((pos[:, :3] == y[:, None]).any(1).mean()),
         'ordem': 100 * float((po.argmax(1) == CO[y]).mean()), 'log': float(-np.log(np.maximum(certa, 1e-12)).mean()),
         'capa_classe': capa(y, pos[:, 0], len(g.CLASSES)), 'capa_ordem': capa(CO[y], po.argmax(1), len(g.ORDENS))}
    dentro, tam = np.zeros(len(y), bool), np.zeros(len(y))
    for f, v in itertools.product(range(g.PARTES), range(vezes)):
        tr, te = (parte != f) & (sorteio == v), np.flatnonzero((parte == f) & (sorteio == v))
        c = np.sort(certa[tr])[max(0, math.floor(g.ALFA * (tr.sum() + 1)) - 1)]
        dentro[te], tam[te] = certa[te] >= c, (p[te] >= c).sum(1)
    return r | {'cobertura': 100 * float(dentro.mean()), 'tamanho': float(tam.mean())}


G = {}


def treina(caso):
    """Uma parte de uma repartição ao acaso; guarda o modelo para não treinar duas vezes."""
    s, f = caso
    alvo = A / 'a3_aleatorio' / f'{s}_{f}.pkl'
    if not alvo.exists():
        if s not in G:
            d = carregar(G['caminhos'], s)
            G[s] = (modelo_solos.linhas_de_treino(d.values(), g.ruido_da_camera, g.NOMES_EVIDENCIAS), modelo_solos.classes_do_modelo(d.values(), len(g.CLASSES)))
        parcial = alvo.with_suffix('.parcial')
        pickle.dump(modelo_solos.treinar(*G[s], f), open(parcial, 'wb'))
        parcial.rename(alvo)
    return s, f


def preve(caso):
    """Um sorteio do erro da cor em uma repartição ao acaso."""
    s, v = caso
    if ('b', s) not in G:
        d = carregar(G['caminhos'], s)['B']
        G[('b', s)] = (d, [pickle.load(open(A / 'a3_aleatorio' / f'{s}_{f}.pkl', 'rb')) for f in range(g.PARTES)], g.logs_fora_da_amostra(d, d, g.cores_lidas(d, SIGMA)))
    d, modelos, logs = G[('b', s)]
    r = prever(d, modelos, v, logs)
    return s, v, {c: {k: p.astype(np.float32) for k, p in w.items()} for c, w in r.items()}


def inicia(caminhos):
    G['caminhos'] = caminhos


def main():
    caminhos, processos = sys.argv[1:4], int(sys.argv[4])
    (A / 'a3_aleatorio').mkdir(exist_ok=True)
    R = {}
    D = pickle.load(open(A / 'a3_previsoes.pkl', 'rb'))
    y, parte, V, T = D['classe'], D['parte'], D['vezes'], D['medidas'][SIGMA]['tudo']
    nomes = {'cor+lugar': 'cor', 'cor+lugar+textura': 'cor_textura', 'completo': 'completo'}
    base = {c: {'frequencias': T[(False, True, k)].astype(float), 'arvores': T[('arvores', True, k)].astype(float), 'mistura': T[(True, True, k)].astype(float)} for c, k in nomes.items()}
    base['lugar'] = {'frequencias': D['medidas'][SIGMA]['so_lugar'].astype(float)}
    R['levantamento'] = {c: {k: medidas(p, y, parte, V) for k, p in v.items()} for c, v in base.items()}
    ref = json.load(open(A / 'a3_resultados.json', encoding='utf-8'))
    for c in CASOS:   # tem de repetir a análise principal
        assert abs(R['levantamento'][c]['mistura']['log'] - ref['desempenho'][c]['log'][0]) < 2e-4, c
        assert abs(R['levantamento'][c]['mistura']['ordem'] - ref['desempenho'][c]['ordem'][0]) < 2e-3, c
    p = base['completo']['mistura']
    conf, certo = p.max(1), p.argmax(1) == y
    po = ordens(p)
    co, oc = po.max(1), po.argmax(1) == CO[y]
    R['por_probabilidade'] = {
        'classe': [{'de': a, 'ate': z, 'pct_perfis': 100 * float(((conf >= a) & (conf < z)).mean()),
                    'acerto': 100 * float(certo[(conf >= a) & (conf < z)].mean())} for a, z in ((0, .45), (.45, .7), (.7, 1.01))],
        'ordem': [{'de': a, 'pct_perfis': 100 * float((co >= a).mean()), 'acerto': 100 * float(oc[co >= a].mean())} for a in (.5, .6, .7, .8, .9)]}
    with multiprocessing.Pool(processos, inicia, (caminhos,)) as grupo:
        for feito in grupo.imap_unordered(treina, [(s, f) for s in range(SORTEIOS) for f in range(g.PARTES)], chunksize=1):
            print('treinado', feito, flush=True)
    juntos = {}
    with multiprocessing.Pool(processos, inicia, (caminhos,)) as grupo:
        for s, v, r in grupo.imap_unordered(preve, [(s, v) for s in range(SORTEIOS) for v in range(V)], chunksize=V // 2):
            juntos[(s, v)] = r
            print('previsto', s, v, flush=True)
    aleatorio = []
    for s in range(SORTEIOS):
        d = carregar(caminhos, s)['B']
        q, w = np.tile(d.classe, V), np.tile(d.parte, V)
        aleatorio.append({c: {k: medidas(np.vstack([juntos[(s, v)][c][k] for v in range(V)]).astype(float), q, w, V) for k in juntos[(s, 0)][c]} for c in juntos[(s, 0)]})
    R['aleatorio'] = {c: {k: {m: [min(z), sum(z) / len(z), max(z)] for m in aleatorio[0][c][k]
                              for z in [[a[c][k][m] for a in aleatorio]]} for k in aleatorio[0][c]} for c in aleatorio[0]}
    json.dump(R, open(A / 'a3_extra.json', 'w'), ensure_ascii=False, indent=1)
    for c in ('lugar', *CASOS):
        for k in R['levantamento'][c]:
            x, z = R['levantamento'][c][k], R['aleatorio'][c][k]
            print(c, k, {m: (round(x[m], 2), round(z[m][1], 2)) for m in ('classe', 'tres', 'ordem', 'log', 'capa_classe', 'capa_ordem', 'cobertura', 'tamanho')})
    print(R['por_probabilidade'])


if __name__ == '__main__':
    main()
