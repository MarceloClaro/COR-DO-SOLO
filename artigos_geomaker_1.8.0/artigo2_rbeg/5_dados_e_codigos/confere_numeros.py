"""Refaz os principais números do artigo só com a tabela da pasta dados/, sem o repositório e sem internet.

A tabela tem uma linha por perfil completo e, para cada uma das 128 combinações das sete observações, se a ordem mais provável era a certa.
Uso: python3 confere_numeros.py        (precisa de numpy e pandas)
"""
import itertools
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

D = Path(__file__).resolve().parent / 'dados'
t = pd.read_csv(D / 'perfis_e_combinacoes.csv.gz')
OBS = ['textura', 'gradiente', 'profundidade', 'drenagem', 'estrutura', 'cerosidade', 'relevo']
v = np.array([100 * t[f'ordem_certa_{b:07b}'].mean() for b in range(128)])   # o dígito da direita é a textura; o da esquerda, o relevo
falhas = 0


def confere(nome, valor, esperado, casas=1):
    global falhas
    ok = abs(round(valor, casas) - esperado) < 1e-9
    falhas += not ok
    print(f"{'confere ' if ok else 'NÃO BATE'}  {nome}: {valor:.{casas}f} (no artigo: {esperado:.{casas}f})")


bit = {o: 1 << i for i, o in enumerate(OBS)}
confere('perfis completos', len(t), 3021, 0)
confere('levantamentos', t.levantamento.nunique(), 180, 0)
confere('dizer sempre Latossolo (%)', 100 * (t.ordem == 'Latossolos').mean(), 28.5)
confere('só cor e lugar (%)', v[0], 41.4)
confere('com as sete observações (%)', v[127], 63.2)
# valor de Shapley: média do ganho de cada observação em todas as ordens de entrada
shap = {}
for o, b in bit.items():
    s = 0.0
    for k in range(7):
        for c in itertools.combinations([x for x in OBS if x != o], k):
            m = sum(bit[x] for x in c)
            s += math.factorial(k) * math.factorial(6 - k) / math.factorial(7) * (v[m | b] - v[m])
    shap[o] = s
for o, e in (('gradiente', 4.2), ('cerosidade', 4.1), ('drenagem', 4.1), ('estrutura', 3.6), ('textura', 3.3), ('profundidade', 1.6), ('relevo', 0.8)):
    confere(f'parte de {o} (pontos)', shap[o], e)
# a cada passo, a observação que mais acrescenta
m, ordem = 0, []
while m != 127:
    o = max((x for x in OBS if not m & bit[x]), key=lambda x: v[m | bit[x]])
    m |= bit[o]
    ordem.append(o)
    confere(f'passo {len(ordem)}: {o} (%)', v[m], (47.9, 52.8, 56.5, 59.3, 61.5, 62.6, 63.2)[len(ordem) - 1])
if ordem != ['gradiente', 'estrutura', 'drenagem', 'cerosidade', 'textura', 'relevo', 'profundidade']:
    falhas += 1
    print('NÃO BATE  sequência:', ordem)
# o jogo da sequência didática: três observações, seis ordens de entrada
tres = ('gradiente', 'estrutura', 'drenagem')
tabela = np.round(v, 1)   # a turma calcula com a tabela impressa, de uma casa decimal
for o, e in zip(tres, (5.6, 5.5, 4.0)):
    g = []
    for p in itertools.permutations(tres):
        antes = sum(bit[x] for x in p[:p.index(o)])
        g.append(tabela[antes | bit[o]] - tabela[antes])
    confere(f'no jogo, média de {o} (pontos)', float(np.mean(g)), e)
print('tudo confere' if not falhas else f'{falhas} números não batem')
sys.exit(1 if falhas else 0)
