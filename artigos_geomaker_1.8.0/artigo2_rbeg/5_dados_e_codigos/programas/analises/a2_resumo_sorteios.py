"""Artigo 2: o resultado depende do sorteio do erro de cor? Repete as contas principais nos dez sorteios (a2_sorteios/*.pkl).
Grava a2_sorteios.json. Uso: python3 a2_resumo_sorteios.py"""
from caminhos import ANALISES  # noqa: E402
import json
import math
import pickle
from pathlib import Path

import numpy as np

A = Path(ANALISES)
P = json.loads((A / 'a2_resultados.json').read_text(encoding='utf-8'))
NOMES = P['observacoes']
N = len(NOMES)
TUDO = 2 ** N - 1
PESOS = np.zeros((N, 2 ** N))
for i in range(N):
    for b in range(2 ** N):
        k = bin(b & ~(1 << i)).count('1')
        w = math.factorial(k) * math.factorial(N - k - 1) / math.factorial(N)
        PESOS[i, b] = w if b >> i & 1 else -w


def sequencia(v):
    b, passos = 0, []
    while b != TUDO:
        i = max((j for j in range(N) if not b >> j & 1), key=lambda j: v[b | 1 << j])
        b |= 1 << i
        passos.append((NOMES[i], float(v[b])))
    return passos


linhas = []
for f in sorted((A / 'a2_sorteios').glob('*.pkl')):
    S = pickle.load(open(f, 'rb'))
    d = {'sorteio': f.stem}
    for chave, rot in (('ordem', 'ordem'), ('top1', 'classe'), ('top3', 'tres')):
        v = np.array([100 * np.mean(S[(True, True, b)][chave]) for b in range(2 ** N)])
        d[rot] = {'nenhuma': float(v[0]), 'todas': float(v[TUDO]), 'ganho': float(v[TUDO] - v[0]), 'shapley': dict(zip(NOMES, map(float, PESOS @ v)))}
        if rot == 'ordem':
            s = sequencia(v)
            d['sequencia'] = [a for a, _ in s]
            d['valores'] = [x for _, x in s]
            d['parte3'] = (s[2][1] - v[0]) / (v[TUDO] - v[0]) * 100
    linhas.append(d)

faixa = lambda f: dict(zip(('min', 'media', 'max'), (float(g([f(x) for x in linhas])) for g in (np.min, np.mean, np.max))))
R = {'sorteios': len(linhas), 'linhas': linhas}
for rot in ('ordem', 'classe', 'tres'):
    R[rot] = {k: faixa(lambda x: x[rot][k]) for k in ('nenhuma', 'todas', 'ganho')}
    R[rot]['shapley'] = {o: faixa(lambda x: x[rot]['shapley'][o]) for o in NOMES}
R['parte3'] = faixa(lambda x: x['parte3'])
R['primeiras'] = {}
for x in linhas:
    c = ' > '.join(x['sequencia'][:3])
    R['primeiras'][c] = R['primeiras'].get(c, 0) + 1
R['sequencias'] = {}
for x in linhas:
    c = ' > '.join(x['sequencia'])
    R['sequencias'][c] = R['sequencias'].get(c, 0) + 1
R['quatro_maiores'] = sum(set(sorted(NOMES, key=lambda o: -x['ordem']['shapley'][o])[:4]) == {'gradiente', 'cerosidade', 'drenagem', 'estrutura'} for x in linhas)
R['duas_menores'] = sum(set(sorted(NOMES, key=lambda o: x['ordem']['shapley'][o])[:2]) == {'relevo', 'profundidade'} for x in linhas)
(A / 'a2_sorteios.json').write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding='utf-8')
for rot in ('ordem', 'classe', 'tres'):
    print(rot, {k: {a: round(b, 1) for a, b in R[rot][k].items()} for k in ('nenhuma', 'todas', 'ganho')})
print('shapley da ordem', {o: tuple(round(z, 1) for z in v.values()) for o, v in R['ordem']['shapley'].items()})
print('sequências', R['sequencias'])
print('três primeiras', R['primeiras'], 'parte do ganho', {a: round(b, 1) for a, b in R['parte3'].items()})
print('quatro maiores iguais em', R['quatro_maiores'], '| duas menores iguais em', R['duas_menores'])
m = P['medidas']['ordem']
print('publicado', {k: m[k] for k in list(m)[:3]} if isinstance(m, dict) else m)
