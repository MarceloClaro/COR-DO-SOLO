"""Artigo 1: viés e RMSE por região das previsões já salvas dos métodos complexos (média das sementes). Nada é treinado aqui."""
from caminhos import ANALISES, DADOS  # noqa: E402
import json
import pickle
from pathlib import Path

import numpy as np

A = Path(ANALISES)
m = pickle.load(open(A / 'a1_tabelas.pkl', 'rb'))['m']
z = pickle.load(open(DADOS + '/ajuste_et0/previsoes.pkl', 'rb'))
assert (z['m'].cod.to_numpy() == m.cod.to_numpy()).all()
S = {}
for (nome, sem), prev in z['prev'].items():
    p = np.asarray(prev, float)
    p = np.exp(p) * m.corrigida if abs(np.nanmedian(p)) < 0.5 else p
    for r in ('BR', 'N', 'NE', 'CO', 'SE', 'S'):
        q = np.ones(len(m), bool) if r == 'BR' else (m.regiao == r).to_numpy()
        d = np.asarray(p)[q] - m.et_e[q].to_numpy()
        mm = m.et_e[q].mean()
        S.setdefault(nome, {}).setdefault(r, []).append((100 * d.mean() / mm, 100 * float(np.sqrt((d ** 2).mean())) / mm))
F = {k: {r: {'vies_pct': float(np.mean([x[0] for x in v])), 'rmse_pct': float(np.mean([x[1] for x in v])), 'sementes': len(v)} for r, v in y.items()} for k, y in S.items()}
json.dump(F, open(A / 'a1_ml_regiao.json', 'w'), indent=1)
for k, y in F.items():
    print(k, {r: (round(v['vies_pct'], 1), round(v['rmse_pct'], 2), v['sementes']) for r, v in y.items()})
