"""Artigo 3: quantos perfis têm coordenada fora do contorno do Brasil (malha do IBGE), só para informar no texto."""
from caminhos import ANALISES  # noqa: E402
import json
import pickle
import sys
from pathlib import Path

import numpy as np

from matplotlib.path import Path as MPath  # noqa: E402

A = Path(ANALISES)
D = pickle.load(open(A / 'a23_previsoes.pkl', 'rb'))
lat, lon = np.asarray(D['lat'], float), np.asarray(D['lon'], float)
ok = ~np.isnan(lat)
P = np.c_[lon, lat]
dentro = np.zeros(len(P), bool)
borda = []
for f in json.load(open(A / 'mapa' / 'ufs.json', encoding='utf-8'))['features']:
    g = f['geometry']
    for pol in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
        a = np.array(pol[0], float)
        borda.append(a)
        dentro |= MPath(a).contains_points(P)
B = np.vstack(borda)
fora = ok & ~dentro
km = []
for i in np.where(fora)[0]:
    dy = (B[:, 1] - lat[i]) * 111.32
    dx = (B[:, 0] - lon[i]) * 111.32 * np.cos(np.radians(lat[i]))
    km.append(float(np.hypot(dx, dy).min()))
km = np.array(km)
r = {'com_lugar': int(ok.sum()), 'fora_do_contorno': int(fora.sum()), 'a_mais_de_20_km': int((km > 20).sum()), 'a_mais_de_50_km': int((km > 50).sum()), 'maior_km': float(km.max())}
json.dump(r, open(A / 'a3_fora.json', 'w'), indent=1)
print(r)
