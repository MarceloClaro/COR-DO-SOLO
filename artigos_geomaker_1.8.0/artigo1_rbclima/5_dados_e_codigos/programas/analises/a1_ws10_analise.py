"""Artigo 1, robustez: o erro vem da passagem do vento de 10 m para 2 m ou do próprio vento da reanálise?

Refaz a ET0 da POWER com WS10M x 0,748 (FAO-56, Eq. 47, a mesma conversão usada nas estações) no lugar do WS2M, nos
mesmos dias e estações da validação. Lê a1_bruto.pkl, a1_tabelas.pkl e ws10/. Grava a1_ws10.json.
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
dias = pickle.load(open(A / 'a1_bruto.pkl', 'rb'))['dias']
dias = dias[dias.ano.isin(range(2020, 2026))]
m = pickle.load(open(A / 'a1_tabelas.pkl', 'rb'))['m']
uso = dias.merge(m[['cod', 'mes', 'regiao']], on=['cod', 'mes'])
partes = []
for cod in m.cod.unique():
    z = np.load(A / 'ws10' / f'{cod}.npz')
    partes.append(pd.DataFrame({'cod': cod, 'dia': pd.to_datetime(z['datas'], format='%Y%m%d'), 'w10': z['ws10']}))
uso = uso.merge(pd.concat(partes, ignore_index=True), on=['cod', 'dia'], how='left')
falta = int((uso.w10.isna() | (uso.w10 < 0)).sum())
uso = uso[uso.w10 >= 0]
uso['u10p'] = uso.w10 * g.VENTO_2M
uso['et_10'] = (uso.a + uso.b * uso.u10p) / (uso.c + uso.d * uso.u10p)
uso['w10_e'] = uso.u_e / g.VENTO_2M


def erro(x, y):
    d = x - y
    return {'vies_pct': round(100 * float(d.mean() / y.mean()), 2),
            'rmse_pct': round(100 * float(np.sqrt((d ** 2).mean()) / y.mean()), 2)}


R = {'dias_sem_ws10': falta, 'conversao_fao': round(float(g.VENTO_2M), 4), 'regioes': {}}
for r in [None, *g.REGIOES]:
    q = uso if r is None else uso[uso.regiao == r]
    t = q.groupby(['cod', 'mes'])[['et_e', 'et_p', 'et_10', 'u_e', 'u_p', 'u10p', 'w10', 'w10_e']].mean()
    R['regioes'][r or 'BR'] = {
        'n': len(t), 'ws2m': erro(t.et_p, t.et_e), 'ws10m_x_0748': erro(t.et_10, t.et_e),
        'vento10_estacao': round(float(t.w10_e.mean()), 2), 'vento10_power': round(float(t.w10.mean()), 2),
        'vento2_estacao': round(float(t.u_e.mean()), 2), 'vento2_power': round(float(t.u_p.mean()), 2),
        'razao_ws2_ws10': [round(float(x), 3) for x in np.percentile(t.u_p / t.w10, [5, 50, 95])],
        'razao_power_estacao_10m': [round(float(x), 2) for x in np.percentile(t.w10 / t.w10_e, [5, 50, 95])],
        'razao_power_estacao_2m': [round(float(x), 2) for x in np.percentile(t.u_p / t.u_e, [5, 50, 95])]}
json.dump(R, open(A / 'a1_ws10.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps(R, ensure_ascii=False, indent=0))
