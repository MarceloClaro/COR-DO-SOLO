"""Artigo 1, contas complementares: vento padrão de 2 m/s, médias simples do vento e mudança de classe de aridez.

Usa a1_tabelas.pkl e a1_bruto.pkl; saída em a1_extra.json. Nada aqui muda os resultados de a1_resultados.json.
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import pickle
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_ajuste_et0 as g  # noqa: E402

A = Path(ANALISES)
b = pickle.load(open(A / 'a1_bruto.pkl', 'rb'))
T = pickle.load(open(A / 'a1_tabelas.pkl', 'rb'))
m, por = T['m'], T['por']
dias = b['dias'][b['dias'].ano.isin(range(2020, 2026))].reset_index(drop=True)
R = {}


def med(est, q=None):
    e = m.et_e if q is None else m.et_e[q]
    x = np.asarray(est, float) if q is None else np.asarray(est, float)[q]
    d = x - e.to_numpy()
    return {'vies_pct': 100 * d.mean() / e.mean(), 'rmse_pct': 100 * float(np.sqrt((d ** 2).mean())) / e.mean()}


# ---------------------------------------------------------------- A. ventos simples no lugar do vento da POWER
def media_das_outras(por_col=None):
    """Média do vento medido nas outras estações, no mesmo mês (e na mesma região, se pedido)."""
    ch = ['mes'] + ([por_col] if por_col else [])
    s, n = m.groupby(ch).u_e.transform('sum'), m.groupby(ch).u_e.transform('size')
    return (s - m.u_e) / (n - 1)


v = g.pelas_vizinhas(m, m, ['fator', 'u2'])
casos = {'power': m.et_p, 'vento_2': g.com_vento(dias, m, np.full(len(m), 2.0)),
         'vento_medio_pais': g.com_vento(dias, m, media_das_outras()),
         'vento_medio_regiao': g.com_vento(dias, m, media_das_outras('regiao')),
         'vento_vizinhas': g.com_vento(dias, m, v.u2), 'corrigida': m.corrigida}
aux = m.assign(razao=m.et_e / m.et_p)
casos['so_razao'] = m.et_p * g.pelas_vizinhas(aux, aux, ['razao']).razao
R['ventos'] = {k: {r or 'BR': med(x, None if r is None else (m.regiao == r).to_numpy()) for r in [None, *g.REGIOES]} for k, x in casos.items()}
for k, x in R['ventos'].items():
    print(f"{k:20s}", {r: (round(y['vies_pct'], 1), round(y['rmse_pct'], 1)) for r, y in x.items()})

# ---------------------------------------------------------------- B. classe de aridez com cada ET0 (chuva sempre a da estação)
nd = {1: 31, 2: 28.25, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31}
ch = dias.groupby(['cod', 'mes']).ch_e.agg(['mean', 'count']).reset_index()
t = m.merge(ch, on=['cod', 'mes'])
t = t[t['count'] >= 40]
t = t[t.groupby('cod').mes.transform('size') == 12].copy()
t['nd'] = t.mes.map(nd)
a = t.assign(P=t['mean'] * t.nd, E=t.et_e * t.nd, Ep=t.et_p * t.nd, Ec=t.corrigida * t.nd).groupby('cod')[['P', 'E', 'Ep', 'Ec']].sum()
a['regiao'] = a.index.map(por.regiao)
LIM, NOMES = [0.05, 0.20, 0.50, 0.65, 1.00], ['hiperárido', 'árido', 'semiárido', 'subúmido seco', 'subúmido úmido', 'úmido']
for k in ('E', 'Ep', 'Ec'):
    a['ia_' + k] = a.P / a[k]
    a['cl_' + k] = np.searchsorted(LIM, a['ia_' + k], side='right')
R['classe'] = {}
for r in [None, *g.REGIOES]:
    z = a if r is None else a[a.regiao == r]
    if len(z):
        R['classe'][r or 'BR'] = {'n': len(z), 'troca_power': int((z.cl_Ep != z.cl_E).sum()), 'troca_corrigida': int((z.cl_Ec != z.cl_E).sum()),
                                  'mais_seca_power': int((z.cl_Ep < z.cl_E).sum()), 'mais_umida_power': int((z.cl_Ep > z.cl_E).sum()),
                                  'mais_seca_corr': int((z.cl_Ec < z.cl_E).sum()), 'mais_umida_corr': int((z.cl_Ec > z.cl_E).sum())}
R['classe_contagem'] = {k: {NOMES[i]: int((a['cl_' + k] == i).sum()) for i in range(6)} for k in ('E', 'Ep', 'Ec')}
R['ia_vies'] = {k: float(100 * (a['ia_' + k] / a.ia_E - 1).median()) for k in ('Ep', 'Ec')}
ne = a[a.regiao == 'NE']
R['ia_vies_ne'] = {k: float(100 * (ne['ia_' + k] / ne.ia_E - 1).median()) for k in ('Ep', 'Ec')}
print(json.dumps(R['classe'], ensure_ascii=False))
print(json.dumps(R['classe_contagem'], ensure_ascii=False))
print(R['ia_vies'], R['ia_vies_ne'])
json.dump(R, open(A / 'a1_extra.json', 'w'), indent=1, ensure_ascii=False, default=float)
a.round(4).to_csv(A / 'a1_suplemento' / 'S3_aridez_por_estacao.csv')
