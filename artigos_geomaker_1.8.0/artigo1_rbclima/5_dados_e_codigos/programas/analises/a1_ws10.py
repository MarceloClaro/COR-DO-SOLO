"""Artigo 1, teste de robustez: vento da POWER a 10 m (WS10M) nas mesmas estações, para refazer a passagem a 2 m
com a Eq. 47 da FAO-56 no lugar do WS2M. Quatro pedidos por vez, como no baixador do projeto."""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import concurrent.futures as cf
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import baixar_estacoes as b  # noqa: E402

A = Path(ANALISES)
D = A / 'ws10'
D.mkdir(exist_ok=True)


def um(t):
    cod, lat, lon = t
    destino = D / f'{cod}.npz'
    if destino.exists():
        return True
    r = b.pedir_power(f'{b.POWER}daily/point?parameters=WS10M&community=AG&longitude={lon:.4f}&latitude={lat:.4f}'
                      '&start=20200101&end=20251231&format=JSON&time-standard=LST')
    if r is None:
        return False
    p = r['properties']['parameter']['WS10M']
    datas = sorted(p)
    np.savez_compressed(destino, datas=np.array(datas), ws10=np.array([p[d] for d in datas], dtype='float32'))
    return True


m = pickle.load(open(A / 'a1_tabelas.pkl', 'rb'))['m'].groupby('cod')[['lat', 'lon']].first()
with cf.ThreadPoolExecutor(4) as fila:
    ok = list(fila.map(um, [(c, r.lat, r.lon) for c, r in m.iterrows()]))
print('baixadas', sum(ok), 'de', len(ok))
