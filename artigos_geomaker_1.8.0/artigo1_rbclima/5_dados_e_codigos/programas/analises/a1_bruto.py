"""Artigo 1, passo 1: valores diários das entradas da ET0 nas duas fontes (estação e POWER).

Usa as mesmas funções do projeto (SOIL/ferramentas/gerar_ajuste_et0.py) e guarda, só para os dias que passaram nas
regras de qualidade (ajuste_et0/dias.pkl), tmax, tmin, orvalho, radiação, vento a 2 m e pressão de cada fonte.
"""
from caminhos import ANALISES, DADOS, REPOSITORIO  # noqa: E402
import multiprocessing
import pickle
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_ajuste_et0 as g  # noqa: E402

PASTA = Path(DADOS + '/ajuste_et0')
SAIDA = Path(ANALISES + '/a1_bruto.pkl')


def bruto(tarefa):
    """Entradas das duas fontes, dia a dia, para uma estação."""
    codigo, est, d, npz = tarefa
    z = np.load(npz)
    datas = pd.to_datetime(z['datas'], format='%Y%m%d')
    nasa = pd.DataFrame(z['valores'].T.astype(float), columns=g.DIARIOS, index=datas)
    x = d.set_index('dia').join(nasa, how='inner')
    alt = est['alt'] if est['alt'] is not None else 300.0
    ra = g._radiacao_extraterrestre(est['lat'], x.index.dayofyear.to_numpy())
    ps = x.ps.fillna(101.3 * ((293 - 0.0065 * alt) / 293) ** 5.26)
    r = pd.DataFrame({
        'cod': codigo, 'dia': x.index, 'ra': ra, 'alt_e': alt, 'alt_p': float(z['alt']),
        'tmax_e': x.tmax, 'tmin_e': x.tmin, 'td_e': x.td, 'rs_e': x.rs, 'u_e': x.vento * g.VENTO_2M, 'ps_e': ps,
        'tmax_p': x.T2M_MAX, 'tmin_p': x.T2M_MIN, 'td_p': x.T2MDEW, 'rs_p': x.ALLSKY_SFC_SW_DWN, 'u_p': x.WS2M,
        'ps_p': x.PS})
    return r.reset_index(drop=True)


def main():
    tarefas = []
    for arquivo in sorted((PASTA / 'inmet').glob('*.zip')):
        with zipfile.ZipFile(arquivo) as pacote:
            tarefas += [(arquivo, n) for n in pacote.namelist() if n.upper().endswith('.CSV')]
    with multiprocessing.Pool(4) as fila:
        lidos = fila.map(g.dias_da_estacao, tarefas, chunksize=8)
        estacoes, partes = {}, {}
        for est, d in lidos:
            if est['codigo'] and est['lat'] is not None and est['lon'] is not None:
                estacoes[est['codigo']] = est
                partes.setdefault(est['codigo'], []).append(d)
        prontas = [(c, estacoes[c], pd.concat(p, ignore_index=True), PASTA / 'power' / f'{c}.npz')
                   for c, p in sorted(partes.items()) if (PASTA / 'power' / f'{c}.npz').exists()]
        tudo = pd.concat(fila.map(bruto, prontas, chunksize=8), ignore_index=True)
    dias = pickle.load(open(PASTA / 'dias.pkl', 'rb'))['dias']
    r = dias.merge(tudo, on=['cod', 'dia'], how='left', suffixes=('', '_b'))
    assert len(r) == len(dias) and r.tmax_e.notna().all()
    assert np.allclose(r.u_e, r.u_e_b) and np.allclose(r.u_p, r.u_p_b)
    r = r.drop(columns=['u_e_b', 'u_p_b'])
    pickle.dump({'dias': r, 'estacoes': estacoes}, open(SAIDA, 'wb'))
    print(r.shape, r.dia.min(), r.dia.max())


if __name__ == '__main__':
    main()
