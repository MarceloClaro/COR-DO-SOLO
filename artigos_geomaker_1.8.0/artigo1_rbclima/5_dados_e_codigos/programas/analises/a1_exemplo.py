"""Artigo 1: exemplo de aplicação da correção em uma estação escolhida por regra, sem escolha a dedo.

Regra: estação do Nordeste com doze meses validados cujo RMSE (antes e depois) está mais perto do RMSE da região; mês de
maior viés da região (setembro). Mostra as oito vizinhas, os pesos, o vento, o fator e o resultado.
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
m = pickle.load(open(A / 'a1_tabelas.pkl', 'rb'))['m']
dias = b['dias'][b['dias'].ano.isin(range(2020, 2026))].reset_index(drop=True)
MES = 9
ne = m[m.regiao == 'NE']
rm = lambda x, c: 100 * np.sqrt(((x[c] - x.et_e) ** 2).mean()) / x.et_e.mean()
alvo_a, alvo_d = rm(ne, 'et_p'), rm(ne, 'corrigida')
e = ne.groupby('cod').apply(lambda x: pd.Series({'n': len(x), 'a': rm(x, 'et_p'), 'd': rm(x, 'corrigida')}), include_groups=False)
e = e[e.n == 12]
e['dist'] = np.hypot(e.a - alvo_a, e.d - alvo_d)
cod = e.dist.idxmin()
est = {c: b['estacoes'][c] for c in m.cod.unique()}
al = m[(m.cod == cod) & (m.mes == MES)].iloc[0]
o = m[(m.mes == MES) & (m.cod != cod)].copy()
o['km'] = g.distancia_km(al.lat, al.lon, o.lat.to_numpy(), o.lon.to_numpy())
o = o.sort_values('km', kind='stable').head(8)
o['peso'] = 1 / (o.km + 50) ** 2
o['peso_pct'] = 100 * o.peso / o.peso.sum()
f, u = float((o.peso * o.fator).sum() / o.peso.sum()), float((o.peso * o.u2).sum() / o.peso.sum())
linha = m[(m.cod == cod) & (m.mes == MES)].reset_index(drop=True)
et_u = float(g.com_vento(dias, linha, np.array([u])).iloc[0])
assert abs(et_u * f - al.corrigida) < 1e-6
R = {'cod': cod, 'nome': est[cod].get('nome'), 'uf': al.uf, 'mes': MES, 'alt': al.alt, 'lat': al.lat, 'lon': al.lon, 'dias': int(al.n), 'rmse_antes': float(e.a[cod]), 'rmse_depois': float(e.d[cod]),
     'regiao_antes': float(alvo_a), 'regiao_depois': float(alvo_d), 'u_power': float(al.u_p), 'u_medido': float(al.u_e), 'et_power': float(al.et_p), 'et_medida': float(al.et_e),
     'u_vizinhas': u, 'fator': f, 'et_com_vento': et_u, 'corrigida': float(al.corrigida),
     'vizinhas': [{'cod': x.cod, 'nome': est[x.cod].get('nome'), 'uf': x.uf, 'km': float(x.km), 'peso_pct': float(x.peso_pct), 'u2': float(x.u2), 'fator': float(x.fator)} for x in o.itertuples()]}
json.dump(R, open(A / 'a1_exemplo.json', 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
print(json.dumps(R, ensure_ascii=False, indent=1))
print(e.sort_values('dist').head(5).round(2))
