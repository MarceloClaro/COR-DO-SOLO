"""Artigo 2: quanto cada observação de campo ensina sobre o solo.

Lê a23_previsoes.pkl (previsões fora da amostra, por perfil, para as 128 combinações das sete observações, com a cor
medida com a folha branca, sigma = 4,0 por canal CIELAB, e o lugar conhecido) e calcula:
1. valor de Shapley de cada observação na chance de acertar a ordem, a classe e as três primeiras classes e na
   informação (bits) que a observação acrescenta sobre a classe certa;
2. ganho de cada observação sozinha e ganho perdido quando só ela falta;
3. a sequência que mais ensina a cada passo e o rendimento decrescente;
4. diferenças entre biomas; 5. intervalos de 95% reamostrando levantamentos inteiros.
Grava a2_resultados.json. Uso: python3 a2_analise.py
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import itertools
import json
import math
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_referencia_solos as g  # noqa: E402

A = Path(ANALISES)
D = pickle.load(open(A / 'a23_previsoes.pkl', 'rb'))
NOMES, SIGMA = D['evidencias'], 4.0
N, REPET, SEMENTE = len(NOMES), 2000, 20261226
med = D['medidas'][SIGMA]
comp = med['completos']
lev, bioma = D['lev'][comp], np.array(D['bioma'])[comp]
R = {'n': int(len(comp)), 'levantamentos': int(len(np.unique(lev))), 'sigma': SIGMA, 'observacoes': NOMES}


def matriz(chave, sigma=SIGMA, modelo=True, local=True):
    """perfis x 128 combinações, com 0/1 (acerto) ou log2 da chance dada à classe certa."""
    s = D['medidas'][sigma]['sub']
    x = np.stack([s[(modelo, local, b)][chave] for b in range(2 ** N)], 1).astype(float)
    return np.log2(np.maximum(x, 1e-6)) if chave == 'p_certa' else x


PESOS = np.zeros((N, 2 ** N))
for i in range(N):
    for b in range(2 ** N):
        k = bin(b & ~(1 << i)).count('1')
        w = math.factorial(k) * math.factorial(N - k - 1) / math.factorial(N)
        PESOS[i, b] = w if b >> i & 1 else -w
TUDO = 2 ** N - 1


def sequencia(v):
    """A cada passo, a observação que mais aumenta v (v: valor de cada combinação)."""
    b, passos = 0, []
    while b != TUDO:
        i = max((j for j in range(N) if not b >> j & 1), key=lambda j: v[b | 1 << j])
        b |= 1 << i
        passos.append((NOMES[i], float(v[b])))
    return passos


rng = np.random.default_rng(SEMENTE)
unidades = np.unique(lev)
onde = [np.flatnonzero(lev == u) for u in unidades]
soma_por = lambda x: np.stack([x[o].sum(0) for o in onde])
tam = np.array([len(o) for o in onde], float)
sorteios = [rng.integers(0, len(unidades), len(unidades)) for _ in range(REPET)]


def reamostra(x, f):
    """IC de 95% de f(média por combinação), reamostrando levantamentos."""
    s = soma_por(x)
    vals = np.array([f(s[q].sum(0) / tam[q].sum()) for q in sorteios])
    return np.percentile(vals, [2.5, 97.5], axis=0)


R['medidas'] = {}
for chave, rot in (('ordem', 'ordem'), ('top1', 'classe'), ('top3', 'tres_primeiras'), ('p_certa', 'informacao_bits')):
    x = matriz(chave)
    esc = 1 if chave == 'p_certa' else 100
    v = esc * x.mean(0)
    shap = PESOS @ v
    ic = reamostra(esc * x, lambda m: PESOS @ m)
    soz = np.array([v[1 << i] - v[0] for i in range(N)])
    ult = np.array([v[TUDO] - v[TUDO & ~(1 << i)] for i in range(N)])
    ic_s = reamostra(esc * x, lambda m: np.array([m[1 << i] - m[0] for i in range(N)]))
    ic_u = reamostra(esc * x, lambda m: np.array([m[TUDO] - m[TUDO & ~(1 << i)] for i in range(N)]))
    ic_v = reamostra(esc * x, lambda m: np.array([m[0], m[TUDO], m[TUDO] - m[0]]))
    # intervalo do valor de cada passo da melhor sequência (a sequência fica fixa)
    seq, b, icp = sequencia(v), 0, []
    ordem = []
    for nome, _ in seq:
        b |= 1 << NOMES.index(nome)
        ordem.append(b)
    ics = reamostra(esc * x, lambda m: m[ordem])
    # quantas vezes, nas reamostras, cada observação sai em primeiro lugar no Shapley
    s = soma_por(esc * x)
    prim = np.zeros((N, N))
    for q in sorteios:
        r = np.argsort(-(PESOS @ (s[q].sum(0) / tam[q].sum())))
        prim[r, np.arange(N)] += 1
    R['medidas'][rot] = {
        'vazio': v[0], 'tudo': v[TUDO], 'ganho': v[TUDO] - v[0], 'ic_vazio': ic_v[:, 0].tolist(),
        'ic_tudo': ic_v[:, 1].tolist(), 'ic_ganho': ic_v[:, 2].tolist(),
        'shapley': {n: {'valor': shap[i], 'ic': ic[:, i].tolist(), 'parte_pct': 100 * shap[i] / shap.sum(),
                        'sozinha': soz[i], 'ic_sozinha': ic_s[:, i].tolist(), 'por_ultimo': ult[i],
                        'ic_por_ultimo': ic_u[:, i].tolist(),
                        'posicao_nas_reamostras': (100 * prim[i] / REPET).round(1).tolist()} for i, n in enumerate(NOMES)},
        'sequencia': [{'passo': k + 1, 'observacao': n, 'valor': y, 'ganho': y - (seq[k - 1][1] if k else v[0]),
                       'ic': ics[:, k].tolist()} for k, (n, y) in enumerate(seq)],
        'melhor_por_tamanho': [{'k': k, 'valor': float(max(v[b] for b in range(128) if bin(b).count('1') == k)),
                                'quais': [NOMES[i] for i in range(N) if max(
                                    (b for b in range(128) if bin(b).count('1') == k), key=lambda b: v[b]) >> i & 1]}
                               for k in range(N + 1)]}
    assert abs(shap.sum() - (v[TUDO] - v[0])) < 1e-9

# interação aos pares na ordem: vale mais junto (positivo) ou uma repete a outra (negativo)
v = 100 * matriz('ordem').mean(0)
par = np.zeros((N, N))
for i, j in itertools.combinations(range(N), 2):
    outros = [k for k in range(N) if k not in (i, j)]
    s = 0
    for r in range(len(outros) + 1):
        for c in itertools.combinations(outros, r):
            b = sum(1 << k for k in c)
            w = math.factorial(r) * math.factorial(N - r - 2) / math.factorial(N - 1)
            s += w * (v[b | 1 << i | 1 << j] - v[b | 1 << i] - v[b | 1 << j] + v[b])
    par[i, j] = par[j, i] = s
R['interacao_ordem'] = {NOMES[i]: {NOMES[j]: par[i, j] for j in range(N) if j != i} for i in range(N)}

# biomas
R['biomas'] = {}
x = matriz('ordem')
xi = matriz('p_certa')
for b in sorted(set(bioma)):
    q = bioma == b
    if q.sum() < 80:
        continue
    vb, vi = 100 * x[q].mean(0), xi[q].mean(0)
    s, si = PESOS @ vb, PESOS @ vi
    R['biomas'][D['biomas'][b]] = {'n': int(q.sum()), 'levantamentos': int(len(np.unique(lev[q]))), 'vazio': vb[0], 'tudo': vb[TUDO],
                           'shapley': dict(zip(NOMES, s.tolist())), 'shapley_bits': dict(zip(NOMES, si.tolist())),
                           'primeira': NOMES[int(np.argmax(s))], 'primeira_sozinha': NOMES[int(np.argmax([vb[1 << i] for i in range(N)]))],
                           'sequencia': [n for n, _ in sequencia(vb)]}

# por ordem de solo: que observação mais ajuda a reconhecer cada ordem
from collections import Counter
assert list(D['classes']) == list(g.CLASSES)
ordem_do_perfil = np.array(g.ORDENS)[g.CLASSE_ORDEM][D['classe'][comp]]
R['ordens'] = {}
for o, n in Counter(ordem_do_perfil.tolist()).most_common():
    q = ordem_do_perfil == o
    vb = 100 * x[q].mean(0)
    s = PESOS @ vb
    R['ordens'][str(o)] = {'n': n, 'vazio': vb[0], 'tudo': vb[TUDO], 'shapley': dict(zip(NOMES, s.tolist())),
                           'primeira': NOMES[int(np.argmax(s))]}

# sensibilidade: outro erro de cor, sem o lugar e sem o modelo de árvores
R['sensibilidade'] = {}
for nome, kw in {'cor com sigma 2,35': {'sigma': 2.35}, 'cor com sigma 7,5': {'sigma': 7.5}, 'sem o lugar': {'local': False},
                 'sem o modelo de árvores': {'modelo': False}}.items():
    s = PESOS @ (100 * matriz('ordem', **kw).mean(0))
    R['sensibilidade'][nome] = {'shapley': dict(zip(NOMES, s.tolist())), 'ordem_de_importancia': [NOMES[i] for i in np.argsort(-s)]}


def limpo(o):
    if isinstance(o, dict):
        return {str(k): limpo(z) for k, z in o.items()}
    if isinstance(o, (list, tuple)):
        return [limpo(z) for z in o]
    if isinstance(o, (float, np.floating)):
        return round(float(o), 4)
    if isinstance(o, np.integer):
        return int(o)
    return o


json.dump(limpo(R), open(A / 'a2_resultados.json', 'w'), ensure_ascii=False, indent=1)
f = lambda z: f'{z:.1f}'
print(R['n'], 'perfis;', R['levantamentos'], 'levantamentos')
for rot, m in R['medidas'].items():
    c = 2 if rot == 'informacao_bits' else 1
    print(f"\n== {rot}: {m['vazio']:.{c}f} -> {m['tudo']:.{c}f}  IC ganho {np.round(m['ic_ganho'], c)}")
    for n, s in sorted(m['shapley'].items(), key=lambda z: -z[1]['valor']):
        print(f"  {n:16} {s['valor']:.{c}f} [{s['ic'][0]:.{c}f}; {s['ic'][1]:.{c}f}] {s['parte_pct']:.0f}%  sozinha {s['sozinha']:.{c}f} [{s['ic_sozinha'][0]:.{c}f}; {s['ic_sozinha'][1]:.{c}f}]  por último {s['por_ultimo']:.{c}f} [{s['ic_por_ultimo'][0]:.{c}f}; {s['ic_por_ultimo'][1]:.{c}f}]  1º em {s['posicao_nas_reamostras'][0]}%")
    print('  seq', [(p['observacao'], round(p['valor'], c), round(p['ganho'], c), np.round(p['ic'], c).tolist()) for p in m['sequencia']])
print('\ninteração', {a: {b: round(z, 2) for b, z in l.items()} for a, l in R['interacao_ordem'].items()})
print()
for b, z in R['biomas'].items():
    print(b, z['n'], z['levantamentos'], f(z['vazio']), f(z['tudo']), {k: round(y, 1) for k, y in z['shapley'].items()}, z['sequencia'])
print()
for o, z in R['ordens'].items():
    print(o, z['n'], f(z['vazio']), f(z['tudo']), {k: round(y, 1) for k, y in z['shapley'].items()})
print()
for k, z in R['sensibilidade'].items():
    print(k, {a: round(y, 1) for a, y in z['shapley'].items()}, z['ordem_de_importancia'])
