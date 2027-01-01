"""Artigo 3 (EJSS): desempenho, calibração e conjuntos conformais do classificador, sempre fora da amostra.

Lê a3_previsoes.pkl, em que cada perfil aparece uma vez por sorteio do erro da cor: as médias são dos sorteios e as contagens, dos perfis.
Intervalos de 95% reamostrando levantamentos inteiros (2.000 sorteios, semente fixa).
Grava a3_resultados.json, a3_tabelas.pkl e os CSV do suplemento. Uso: python3 a3_analise.py [previsoes.pkl resultados.json tabelas.pkl]
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import itertools
import json
import math
import pickle
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_referencia_solos as g  # noqa: E402

A = Path(ANALISES)
SUP = A / 'a3_suplemento'
SUP.mkdir(exist_ok=True)
ENTRA, SAI, TAB = sys.argv[1:4] if len(sys.argv) == 4 else (A / 'a3_previsoes.pkl', A / 'a3_resultados.json', A / 'a3_tabelas.pkl')
D = pickle.load(open(ENTRA, 'rb'))
V = D.get('vezes', 1)   # sorteios do erro da cor empilhados
SIGMA, REPET, SEMENTE, ALFA = 4.0, 2000, 20261226, 0.1
y, lev, parte = D['classe'], D['lev'], D['parte']
bioma = np.array([D['biomas'][b] if b >= 0 else 'sem lugar' for b in D['bioma']])
n, K = len(y), len(g.CLASSES)
CO, ORD = g.CLASSE_ORDEM, g.ORDENS
yo = CO[y]
um = np.arange(n)
conta = lambda m: int(np.sum(m)) // V   # perfis, e não linhas
R = {'n': n // V, 'sorteios_da_cor': V, 'levantamentos': int(len(np.unique(lev))), 'classes': {}, 'sigma': SIGMA}
unidades = np.unique(lev)
onde = [np.flatnonzero(lev == u) for u in unidades]
rng = np.random.default_rng(SEMENTE)
sorteios = [rng.integers(0, len(unidades), len(unidades)) for _ in range(REPET)]
completos = D['medidas'][SIGMA]['completos']
R['tamanho_levantamento'] = {'mediana': float(np.median([len(o) // V for o in onde])), 'max': int(max(len(o) // V for o in onde))}
for i, c in enumerate(g.CLASSES):
    R['classes'][c] = conta(y == i)
R['ordens'] = {o: conta(yo == i) for i, o in enumerate(ORD)}
R['biomas'] = {b: conta(bioma == b) for b in sorted(set(bioma))}
R['com_lugar'] = conta(~np.isnan(D['lat']))
R['respondidas'] = {e: conta(D['nivel'][e] >= 0) for e in D['evidencias']}


def ordens(p):
    return np.stack([p[:, CO == j].sum(1) for j in range(len(ORD))], 1)


def por_perfil(p):
    """Acertos, perda logarítmica (nats) e de Brier de cada perfil."""
    pos, po = np.argsort(-p, 1, kind='stable'), ordens(p)
    alvo = np.zeros_like(p)
    alvo[um[:len(p)], ALVO] = 1
    return {'classe': 100.0 * (pos[:, 0] == ALVO), 'tres': 100.0 * (pos[:, :3] == ALVO[:, None]).any(1),
            'ordem': 100.0 * (po.argmax(1) == CO[ALVO]), 'log': -np.log(np.maximum(p[um[:len(p)], ALVO], 1e-12)),
            'brier': ((p - alvo) ** 2).sum(1), 'log_ordem': -np.log(np.maximum(po[um[:len(p)], CO[ALVO]], 1e-12))}


def ic(x, quem=None):
    """Média e intervalo de 95% por reamostragem de levantamentos."""
    q = np.ones(n, bool) if quem is None else quem
    s = np.array([x[o[q[o]]].sum() for o in onde])
    t = np.array([q[o].sum() for o in onde], float)
    v = np.array([s[k].sum() / max(t[k].sum(), 1) for k in sorteios])
    return [float(s.sum() / t.sum()), *np.percentile(v, [2.5, 97.5]).tolist()]


ALVO = y
prev = {}
M = D['medidas'][SIGMA]
prev['frequencia'] = M['geral'].astype(float)
prev['lugar'] = M['so_lugar'].astype(float)
prev['cor'] = M['tudo'][(True, False, 'cor')].astype(float)
prev['cor+lugar'] = M['tudo'][(True, True, 'cor')].astype(float)
prev['cor+lugar+textura'] = M['tudo'][(True, True, 'cor_textura')].astype(float)
prev['completo'] = M['tudo'][(True, True, 'completo')].astype(float)
prev['completo sem lugar'] = M['tudo'][(True, False, 'completo')].astype(float)
for k, p in prev.items():
    assert np.allclose(p.sum(1), 1, atol=1e-4), k
pp = {k: por_perfil(p) for k, p in prev.items()}
R['desempenho'] = {k: {m: ic(x) for m, x in v.items()} for k, v in pp.items()}
q3 = np.zeros(n, bool)
q3[completos] = True
R['desempenho_completos'] = {k: {m: ic(x, q3) for m, x in v.items()} for k, v in pp.items()}
dif = lambda a, b, m: ic(pp[a][m] - pp[b][m])
R['ganhos'] = {f'{a} - {b}': {m: dif(a, b, m) for m in ('classe', 'tres', 'ordem', 'log')} for a, b in
               (('lugar', 'frequencia'), ('cor+lugar', 'lugar'), ('cor+lugar+textura', 'cor+lugar'),
                ('completo', 'cor+lugar+textura'), ('completo', 'cor+lugar'), ('completo', 'completo sem lugar'), ('cor', 'frequencia'))}

# frequências sozinhas contra a mistura com as árvores
R['mistura'] = {}
for nome in ('cor', 'cor_textura', 'completo'):
    a, b = por_perfil(M['tudo'][(True, True, nome)].astype(float)), por_perfil(M['tudo'][(False, True, nome)].astype(float))
    R['mistura'][nome] = {m: {'frequencias': ic(b[m]), 'mistura': ic(a[m]), 'dif': ic(a[m] - b[m])}
                          for m in ('classe', 'tres', 'ordem', 'log', 'brier')}

# erro da cor
R['erro_da_cor'] = {}
for s in sorted(D['medidas']):
    t = D['medidas'][s]['tudo']
    R['erro_da_cor'][str(s)] = {nome: {m: ic(x) for m, x in por_perfil(t[(True, True, nome)].astype(float)).items() if m != 'brier'}
                                for nome in ('cor', 'cor_textura', 'completo')}
    R['erro_da_cor'][str(s)]['cor_sem_lugar'] = {m: ic(x) for m, x in por_perfil(t[(True, False, 'cor')].astype(float)).items() if m != 'brier'}


# calibração: 10 faixas com o mesmo número de perfis
def faixas(conf, certo, k=10):
    f = np.array_split(np.argsort(conf, kind='stable'), k)
    return [{'n': len(q) // V, 'chance': float(conf[q].mean()), 'acerto': float(certo[q].mean()),
             'ic': (np.array(ic(certo.astype(float), np.isin(um, q))[1:])).tolist()} for q in f]


def ece(conf, certo, k=10):
    f = np.array_split(np.argsort(conf, kind='stable'), k)
    return 100 * float(sum(len(q) / len(conf) * abs(conf[q].mean() - certo[q].mean()) for q in f))


R['calibracao'] = {}
for nome in ('cor+lugar', 'cor+lugar+textura', 'completo'):
    p, po = prev[nome], ordens(prev[nome])
    a, b = p.argmax(1) == y, po.argmax(1) == yo
    ca, cb = p.max(1), po.max(1)
    ream = []
    for s in sorteios[:500]:
        idx = np.concatenate([onde[i] for i in s])
        ream.append((ece(ca[idx], a[idx]), ece(cb[idx], b[idx])))
    lim = np.percentile(np.array(ream), [2.5, 97.5], axis=0)
    freq = np.bincount(y, minlength=K) / n
    R['calibracao'][nome] = {'classe': faixas(ca, a), 'ordem': faixas(cb, b), 'ece_classe': [ece(ca, a), *lim[:, 0].tolist()],
                             'ece_ordem': [ece(cb, b), *lim[:, 1].tolist()],
                             'desvio_total': 50 * float(np.abs(p.mean(0) - freq).sum())}


# conjuntos conformais: o corte de cada parte sai das outras nove (levantamentos separados), no mesmo sorteio do erro da cor,
# porque as cópias de um perfil nos outros sorteios não são perfis novos
sorteio = np.arange(n) // (n // V)


def conjuntos(p, alfa=ALFA, grupo=None):
    certa, dentro, tam, corte = p[um, y], np.zeros(n, bool), np.zeros(n), np.zeros(n)
    membro = np.zeros_like(p, bool)
    for f, v in itertools.product(range(g.PARTES), range(V)):
        for gr in ([None] if grupo is None else np.unique(grupo)):
            tr = (parte != f) & (sorteio == v) & (True if gr is None else grupo == gr)
            te = np.flatnonzero((parte == f) & (sorteio == v) & (True if gr is None else grupo == gr))
            if not len(te):
                continue
            m = tr.sum()
            c = np.sort(certa[tr])[max(0, math.floor(alfa * (m + 1)) - 1)]
            membro[te] = p[te] >= c
            corte[te] = c
    dentro = membro[um, y]
    return membro, dentro, membro.sum(1), corte


R['conformal'] = {}
for nome in ('frequencia', 'lugar', 'cor+lugar', 'cor+lugar+textura', 'completo'):
    membro, dentro, tam, corte = conjuntos(prev[nome])
    no = np.stack([membro[:, CO == j].any(1) for j in range(len(ORD))], 1).sum(1)
    R['conformal'][nome] = {
        'cobertura': [100 * z for z in ic(dentro.astype(float))], 'tamanho': ic(tam.astype(float)),
        'ordens_no_conjunto': float(no.mean()), 'tamanho_mediano': float(np.median(tam)),
        'cortes': [float(corte.min()), float(corte.max())],
        'ate_3_classes_pct': 100 * float((tam <= 3).mean()),
        'por_bioma': {b: {'n': conta(bioma == b), 'cobertura': [100 * z for z in ic(dentro.astype(float), bioma == b)],
                          'tamanho': float(tam[bioma == b].mean())} for b in sorted(set(bioma)) if conta(bioma == b) >= 100},
        'por_ordem': {o: {'n': conta(yo == j), 'cobertura': [100 * z for z in ic(dentro.astype(float), yo == j)]}
                      for j, o in enumerate(ORD) if conta(yo == j) >= 30},
        'por_parte': [100 * float(dentro[parte == f].mean()) for f in range(g.PARTES)]}
    if nome == 'completo':
        guardado = (membro, dentro, tam)
mb, db, tb, _ = conjuntos(prev['completo'], grupo=bioma)
R['conformal_por_bioma'] = {'cobertura': 100 * float(db.mean()), 'tamanho': float(tb.mean()),
                            'por_bioma': {b: [100 * float(db[bioma == b].mean()), float(tb[bioma == b].mean())]
                                          for b in sorted(set(bioma)) if conta(bioma == b) >= 100}}
R['conformal_80'] = {}
for nome in ('cor+lugar', 'completo'):
    _, d8, t8, _ = conjuntos(prev[nome], 0.2)
    R['conformal_80'][nome] = {'cobertura': [100 * z for z in ic(d8.astype(float))], 'tamanho': float(t8.mean())}

# por classe e por ordem
p = prev['completo']
pred, predo = p.argmax(1), ordens(p).argmax(1)
R['por_classe'] = {c: {'n': conta(y == i), 'recuperacao': 100 * float((pred[y == i] == i).mean()),
                       'precisao': 100 * float((y[pred == i] == i).mean()) if (pred == i).any() else None,
                       'nas_tres': 100 * float(pp['completo']['tres'][y == i].mean() / 100),
                       'chance_media': 100 * float(p[y == i, i].mean())} for i, c in enumerate(g.CLASSES)}
conf = np.zeros((len(ORD), len(ORD)))
np.add.at(conf, (yo, predo), 1)
conf /= V
R['confusao'] = {'ordens': ORD, 'contagem': conf.tolist()}
R['por_ordem'] = {o: {'n': conta(yo == j), 'recuperacao': 100 * float((predo[yo == j] == j).mean()),
                      'precisao': 100 * float((yo[predo == j] == j).mean()) if (predo == j).any() else None}
                  for j, o in enumerate(ORD)}
R['por_bioma'] = {b: {k: ic(pp[k]['ordem'], bioma == b) for k in ('lugar', 'cor+lugar', 'completo')} | {'n': conta(bioma == b)}
                  for b in sorted(set(bioma)) if conta(bioma == b) >= 100}

# distância até o levantamento mais próximo usado no ajuste
lat, lon = np.radians(D['lat'][:n // V]), np.radians(D['lon'][:n // V])   # a distância é do perfil: basta um sorteio
tem, parte1 = ~np.isnan(lat), parte[:n // V]
dist = np.full(n // V, np.nan)
for f in range(g.PARTES):
    te, tr = np.flatnonzero((parte1 == f) & tem), np.flatnonzero((parte1 != f) & tem)
    a = np.sin((lat[te][:, None] - lat[tr][None]) / 2) ** 2 + np.cos(lat[te])[:, None] * np.cos(lat[tr])[None] * np.sin((lon[te][:, None] - lon[tr][None]) / 2) ** 2
    dist[te] = (2 * 6371 * np.arcsin(np.sqrt(a))).min(1)
dist = np.tile(dist, V)
R['distancia'] = {'mediana_km': float(np.nanmedian(dist)), 'p90_km': float(np.nanpercentile(dist, 90)), 'faixas': []}
for a, b in ((0, 5), (5, 15), (15, 30), (30, 60), (60, 2000)):
    q = (dist >= a) & (dist < b)
    R['distancia']['faixas'].append({'de': a, 'ate': b, 'n': conta(q), **{k: ic(pp[k]['ordem'], q) for k in ('lugar', 'cor+lugar', 'completo')},
                                     'cobertura': [100 * z for z in ic(guardado[1].astype(float), q)]})
q = np.isnan(dist)
if q.sum():
    R['distancia']['sem_lugar'] = {'n': conta(q), **{k: ic(pp[k]['ordem'], q) for k in ('cor+lugar', 'completo')}}

# quantas perguntas foram respondidas nos 5.390 perfis e o acerto
nr = np.sum([D['nivel'][e] >= 0 for e in D['evidencias']], axis=0)
R['por_numero_de_respostas'] = [{'k': int(k), 'n': conta(nr == k), 'ordem': ic(pp['completo']['ordem'], nr == k)}
                                for k in sorted(set(nr)) if conta(nr == k) >= 50]
# rótulo: subordem escrita no levantamento
reg = D['registrada']
R['rotulo'] = {'com_registro': conta(reg >= 0), 'iguais_pct': 100 * float((reg == y)[reg >= 0].mean()),
               'acerto_registrada': {k: 100 * float((prev[k].argmax(1) == reg)[reg >= 0].mean()) for k in ('cor+lugar', 'cor+lugar+textura', 'completo')},
               'acerto_pela_cor': {k: 100 * float((prev[k].argmax(1) == y)[reg >= 0].mean()) for k in ('cor+lugar', 'cor+lugar+textura', 'completo')}}

pd.DataFrame({'class': g.CLASSES, **{k: [R['por_classe'][c][k] for c in g.CLASSES] for k in ('n', 'recuperacao', 'precisao', 'nas_tres', 'chance_media')}}
             ).round(1).to_csv(SUP / 'S1_per_class.csv', index=False)
pd.DataFrame(conf.round(1), index=ORD, columns=ORD).to_csv(SUP / 'S2_order_confusion.csv')
pickle.dump({'prev': prev, 'dist': dist, 'bioma': bioma, 'membro': guardado[0], 'tam': guardado[2], 'vezes': V}, open(TAB, 'wb'))


def limpo(o):
    if isinstance(o, dict):
        return {str(k): limpo(z) for k, z in o.items()}
    if isinstance(o, (list, tuple)):
        return [limpo(z) for z in o]
    if isinstance(o, (float, np.floating)):
        return None if o != o else round(float(o), 4)
    if isinstance(o, np.integer):
        return int(o)
    return o


json.dump(limpo(R), open(SAI, 'w'), ensure_ascii=False, indent=1)
r1 = lambda v, c=1: f'{v[0]:.{c}f} [{v[1]:.{c}f}; {v[2]:.{c}f}]'
print({k: R[k] for k in ('n', 'levantamentos', 'com_lugar', 'tamanho_levantamento', 'biomas', 'respondidas')})
print(R['ordens'])
print('DESEMPENHO')
for k, v in R['desempenho'].items():
    print(' ', k, {m: r1(x, 3 if 'log' in m or m == 'brier' else 1) for m, x in v.items()})
print('COMPLETOS')
for k, v in R['desempenho_completos'].items():
    print(' ', k, {m: r1(x, 3 if 'log' in m or m == 'brier' else 1) for m, x in v.items()})
print('GANHOS')
for k, v in R['ganhos'].items():
    print(' ', k, {m: r1(x, 3 if m == 'log' else 1) for m, x in v.items()})
print('MISTURA')
for k, v in R['mistura'].items():
    print(' ', k, {m: r1(x['dif'], 3 if m in ('log', 'brier') else 1) for m, x in v.items()})
print('COR')
for s, v in R['erro_da_cor'].items():
    print(' ', s, {k: {m: r1(z, 3 if 'log' in m else 1) for m, z in x.items() if m in ('ordem', 'log')} for k, x in v.items()})
print('CALIBRACAO')
for k, v in R['calibracao'].items():
    print(' ', k, 'ECE classe', r1(v['ece_classe']), 'ordem', r1(v['ece_ordem']), 'desvio', round(v['desvio_total'], 1))
    print('    classe', [(round(100 * f['chance']), round(100 * f['acerto'])) for f in v['classe']], 'ordem', [(round(100 * f['chance']), round(100 * f['acerto'])) for f in v['ordem']])
print('CONFORMAL')
for k, v in R['conformal'].items():
    print(' ', k, 'cob', r1(v['cobertura']), 'tam', r1(v['tamanho']), 'med', v['tamanho_mediano'], '<=3', round(v['ate_3_classes_pct'], 1), 'ordens', round(v['ordens_no_conjunto'], 1), 'cortes', np.round(v['cortes'], 3).tolist())
print('  bioma', {b: (r1(x['cobertura']), round(x['tamanho'], 1)) for b, x in R['conformal']['completo']['por_bioma'].items()})
print('  ordem', {b: (x['n'], r1(x['cobertura'])) for b, x in R['conformal']['completo']['por_ordem'].items()})
print('  mondrian', R['conformal_por_bioma'])
print('  80%', R['conformal_80'])
print('CLASSE', {c: (v['n'], round(v['recuperacao']), None if v['precisao'] is None else round(v['precisao']), round(v['nas_tres'])) for c, v in R['por_classe'].items()})
print('ORDEM', {c: (v['n'], round(v['recuperacao']), None if v['precisao'] is None else round(v['precisao'])) for c, v in R['por_ordem'].items()})
print('BIOMA', {b: {k: r1(x) for k, x in v.items() if k != 'n'} for b, v in R['por_bioma'].items()})
print('DIST', R['distancia']['mediana_km'], R['distancia']['p90_km'])
for f in R['distancia']['faixas']:
    print('  ', f['de'], f['ate'], f['n'], {k: r1(f[k]) for k in ('lugar', 'cor+lugar', 'completo', 'cobertura')})
print(R['distancia'].get('sem_lugar'))
print('RESPOSTAS', [(x['k'], x['n'], r1(x['ordem'])) for x in R['por_numero_de_respostas']])
print('ROTULO', R['rotulo'])
