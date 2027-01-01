"""Artigo 3: acerto fora da amostra nos perfis cuja classe registrada cumpre, ou não, os critérios medidos do SiBCS.

A situação de cada critério vem de web/criterios.js pelo programa do repositório (conferir_criterios.py), só com o que foi medido no horizonte
a 50 cm e no de 10 cm; o acerto vem das probabilidades fora da amostra já guardadas. Grava a3_criterios.json.
Uso: python3 a3_criterios.py bdsolos.csv [previsoes.pkl saida.json]
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import conferir_criterios as cc  # noqa: E402
import gerar_referencia_solos as g  # noqa: E402

A = Path(ANALISES)
ENTRA, SAI = sys.argv[2:4] if len(sys.argv) == 4 else (A / 'a3_previsoes.pkl', A / 'a3_criterios.json')
D = pickle.load(open(ENTRA, 'rb'))
V = D.get('vezes', 1)   # sorteios do erro da cor empilhados; aqui cada perfil conta uma vez, com o acerto médio dos sorteios
n0 = len(D['classe']) // V
y, lev = D['classe'][:n0], D['lev'][:n0]
CO, ORD = g.CLASSE_ORDEM, g.ORDENS
usar = np.flatnonzero(y != g.CLASSES.index('outras'))
casos = cc.ler(sys.argv[1])
assert len(casos) == len(usar) and all(c['classe'] == g.CLASSES[y[i]] for c, i in zip(casos, usar))
lidos = cc.no_app(casos)
contra = np.array([c['classe'] in x['contraditas'] for c, x in zip(casos, lidos)])
# contradição que tira a ordem inteira: nenhuma classe da ordem registrada fica sem critério contrariado
da_ordem = {o: [c for c in g.CLASSES[:-1] if g.ORDEM[c[0]] == o] for o in set(g.ORDEM.values()) if o != 'outras'}
contra_ordem = np.array([all(k in x['contraditas'] for k in da_ordem[g.ORDEM[c['classe'][0]]]) for c, x in zip(casos, lidos)])
grupos = np.unique(lev)
rng = np.random.default_rng(20261226)
sorteios = [rng.integers(0, len(grupos), len(grupos)) for _ in range(2000)]


def ic(x, q):
    """Média em q com intervalo de 95% reamostrando levantamentos."""
    s = np.array([x[(lev[usar] == u) & q].sum() for u in grupos], float)
    t = np.array([((lev[usar] == u) & q).sum() for u in grupos], float)
    v = [s[k].sum() / t[k].sum() for k in sorteios]
    return [float(s.sum() / t.sum()), *np.percentile(v, [2.5, 97.5]).tolist()]


R = {'n': len(usar), 'contraditas_pct': 100 * float(contra.mean()), 'contraditas_n': int(contra.sum()), 'ordem_contradita_pct': 100 * float(contra_ordem.mean()),
     'ordem_contradita_n': int(contra_ordem.sum())}
T = D['medidas'][4.0]['tudo']
for nome, ch in (('cor+lugar', (True, True, 'cor')), ('completo', (True, True, 'completo'))):
    a, b = np.zeros(len(usar)), np.zeros(len(usar))
    for v in range(V):
        p = T[ch][v * n0:(v + 1) * n0].astype(float)[usar]
        po = np.stack([p[:, CO == j].sum(1) for j in range(len(ORD))], 1)
        a += 100.0 * (p.argmax(1) == y[usar]) / V
        b += 100.0 * (po.argmax(1) == CO[y[usar]]) / V
    R[nome] = {'cumpre': {'n': int((~contra).sum()), 'classe': ic(a, ~contra), 'ordem': ic(b, ~contra)},
               'nao_cumpre': {'n': int(contra.sum()), 'classe': ic(a, contra), 'ordem': ic(b, contra)},
               'ordem_cumpre': {'n': int((~contra_ordem).sum()), 'ordem': ic(b, ~contra_ordem)}, 'ordem_nao_cumpre': {'n': int(contra_ordem.sum()), 'ordem': ic(b, contra_ordem)}}
R['por_ordem_pct'] = {o: [int((CO[y[usar]] == j).sum()), 100 * float(contra[CO[y[usar]] == j].mean())] for j, o in enumerate(ORD) if o != 'outras'}
json.dump(R, open(SAI, 'w'), ensure_ascii=False, indent=1)
print(json.dumps(R, ensure_ascii=False, indent=0))
