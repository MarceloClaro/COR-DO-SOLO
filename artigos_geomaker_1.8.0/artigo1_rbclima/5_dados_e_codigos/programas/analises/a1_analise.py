"""Artigo 1, passo 2: todas as contas do manuscrito (ET0 da NASA POWER e correção com estações vizinhas).

Entradas: a1_bruto.pkl (dias bons com as entradas das duas fontes) e ajuste_et0/tabela.pkl (tabela mensal).
Saída: a1_resultados.json e as tabelas em CSV do material suplementar. Sem sorteio que não tenha semente.
"""
from caminhos import ANALISES, DADOS, REPOSITORIO  # noqa: E402
import itertools
import json
import math
import pickle
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_ajuste_et0 as g  # noqa: E402

A = Path(ANALISES)
SUP = A / 'a1_suplemento'
SUP.mkdir(exist_ok=True)
SEMENTE, REPET = 20261226, 2000
GRUPOS = {'temperatura': ['tmax', 'tmin'], 'orvalho': ['td'], 'radiacao': ['rs'], 'vento': ['u'],
          'pressao': ['ps', 'alt']}
R = {}


def et0_mista(d, da_estacao):
    """ET0 diária com as entradas de da_estacao vindas da estação e as outras da POWER."""
    x = {}
    for grupo, cols in GRUPOS.items():
        for c in cols:
            x[c] = d[f'{c}_e' if grupo in da_estacao else f'{c}_p']
    t = g.termos(pd.DataFrame({k: x[k] for k in ('tmax', 'tmin', 'td', 'rs', 'ps')}), d.ra, x['alt'])
    return (t.a + t.b * x['u']) / (t.c + t.d * x['u'])


def medidas(est, med):
    """Viés, RMSE, erro mediano, r, índice d de Willmott e eficiência de Nash-Sutcliffe."""
    est, med = np.asarray(est, float), np.asarray(med, float)
    dif, mm = est - med, med.mean()
    rmse = math.sqrt((dif ** 2).mean())
    d = 1 - (dif ** 2).sum() / ((np.abs(est - mm) + np.abs(med - mm)) ** 2).sum()
    return {'n': int(len(dif)), 'media_medida': mm, 'vies': dif.mean(), 'vies_pct': 100 * dif.mean() / mm,
            'rmse': rmse, 'rmse_pct': 100 * rmse / mm, 'mae': np.abs(dif).mean(),
            'mediano_pct': float(np.median(np.abs(100 * dif / med))) if (med != 0).all() else None,
            'p90_pct': float(np.percentile(np.abs(100 * dif / med), 90)) if (med != 0).all() else None,
            'r': float(np.corrcoef(est, med)[0, 1]), 'd': d,
            'nse': 1 - (dif ** 2).sum() / ((med - mm) ** 2).sum()}


def shapley(valor, nomes):
    """Parte de cada nome na queda de valor(nenhum) para valor(todos)."""
    n, parte = len(nomes), {}
    for i in nomes:
        outros, s = [x for x in nomes if x != i], 0.0
        for k in range(n):
            for c in itertools.combinations(outros, k):
                peso = math.factorial(k) * math.factorial(n - k - 1) / math.factorial(n)
                s += peso * (valor[frozenset(c)] - valor[frozenset(c) | {i}])
        parte[i] = s
    return parte


# ------------------------------------------------------------------- dados
b = pickle.load(open(A / 'a1_bruto.pkl', 'rb'))
todos, estacoes = b['dias'], b['estacoes']
dias = todos[todos.ano.isin(range(2020, 2026))].reset_index(drop=True)
tab = g.tabela_mensal(dias, estacoes)
m = tab[g.pelas_vizinhas(tab, tab, []).perto_km <= 250].reset_index(drop=True)
v = g.pelas_vizinhas(m, m, ['fator', 'u2', 'rhmin'])
m['corrigida'] = g.com_vento(dias, m, v.u2) * v.fator
m['so_vento'] = g.com_vento(dias, m, v.u2)
m['so_fator'] = np.nan
m['perto_km'] = v.perto_km
m['regiao'] = m.uf.map(g.REGIAO)
m['alt'] = m.cod.map(lambda c: estacoes[c]['alt'])
chave = pd.MultiIndex.from_frame(m[['cod', 'mes']])
uso = dias.merge(m[['cod', 'mes', 'regiao']], on=['cod', 'mes'])
R['dados'] = {'dias_2020_2025': len(dias), 'dias_nas_medias': len(uso), 'estacoes_tabela': int(tab.cod.nunique()),
              'pares_tabela': len(tab), 'estacoes_validacao': int(m.cod.nunique()), 'pares_validacao': len(m),
              'dias_2026': int((todos.ano == 2026).sum()), 'dias_total': len(todos),
              'media_et0_estacao': m.et_e.mean(), 'fator_p1_p99': np.percentile(m.fator, [1, 50, 99]).tolist(),
              'perto_km_mediana': float(m.groupby('cod').perto_km.min().median()),
              'estacoes_por_regiao': m.groupby('regiao').cod.nunique().to_dict()}

# ------------------------------------------------------------------- 1. entradas, dia a dia
R['entradas'] = {}
uso['ur_e'], uso['ur_p'] = uso.h_e, uso.h_p
for nome, (e, p) in {'tmax': ('tmax_e', 'tmax_p'), 'tmin': ('tmin_e', 'tmin_p'), 'orvalho': ('td_e', 'td_p'),
                     'radiacao': ('rs_e', 'rs_p'), 'vento': ('u_e', 'u_p'), 'urmin': ('h_e', 'h_p'),
                     'et0': ('et_e', 'et_p')}.items():
    q = uso[uso[e].notna() & uso[p].notna()]
    dif = q[p] - q[e]
    linha = {}
    for r in [None, *g.REGIOES]:
        z = q if r is None else q[q.regiao == r]
        dz = z[p] - z[e]
        linha[r or 'BR'] = {'n': len(z), 'media_e': z[e].mean(), 'media_p': z[p].mean(), 'vies': dz.mean(),
                            'rmse': math.sqrt((dz ** 2).mean()), 'r': float(np.corrcoef(z[p], z[e])[0, 1])}
    R['entradas'][nome] = linha

# ------------------------------------------------------------------- 2. de onde vem o erro (Shapley)
nomes, media = list(GRUPOS), {}
for k in range(len(nomes) + 1):
    for c in itertools.combinations(nomes, k):
        e = et0_mista(uso, set(c)).groupby([uso.cod, uso.mes]).mean()
        media[frozenset(c)] = e.loc[chave].to_numpy()
assert np.allclose(media[frozenset()], m.et_p, atol=1e-6) and np.allclose(media[frozenset(nomes)], m.et_e, atol=1e-6)
R['shapley'], R['uma_so'] = {}, {}
for r in [None, *g.REGIOES]:
    q = np.ones(len(m), bool) if r is None else (m.regiao == r).to_numpy()
    med = m.et_e[q].to_numpy()
    eqm = {s: float(((x[q] - med) ** 2).mean()) for s, x in media.items()}
    vies = {s: float(100 * (x[q] - med).mean() / med.mean()) for s, x in media.items()}
    pe, pv = shapley(eqm, nomes), shapley(vies, nomes)
    R['shapley'][r or 'BR'] = {
        'eqm_total': eqm[frozenset()], 'eqm': pe, 'eqm_pct': {i: 100 * x / eqm[frozenset()] for i, x in pe.items()},
        'vies_total': vies[frozenset()], 'vies': pv}
    # só uma variável da POWER, as outras da estação: o erro que ela causa sozinha
    R['uma_so'][r or 'BR'] = {i: medidas(media[frozenset(x for x in nomes if x != i)][q], med)['rmse_pct']
                              for i in nomes}

# ------------------------------------------------------------------- 3. erro antes e depois, com intervalo
rng = np.random.default_rng(SEMENTE)
cods, onde = np.unique(m.cod, return_inverse=True)
linhas_da = [np.flatnonzero(onde == i) for i in range(len(cods))]
primeira = m.groupby('cod').first().loc[cods]
bloco2 = (np.floor(primeira.lat / 2).astype(int).astype(str) + '_' +
          np.floor(primeira.lon / 2).astype(int).astype(str)).to_numpy()


def intervalo(coluna, q=None, por_bloco=False):
    """IC de 95% do RMSE (%) e do viés (%), reamostrando estações inteiras (ou blocos de 2 graus)."""
    dif = (m[coluna] - m.et_e).to_numpy()
    med = m.et_e.to_numpy()
    q = np.ones(len(m), bool) if q is None else q
    s = pd.DataFrame({'c': onde[q], 'q': dif[q] ** 2, 'd': dif[q], 'm': med[q], 'n': 1.0}).groupby('c').sum()
    if por_bloco:
        s = s.groupby(bloco2[s.index.to_numpy()]).sum()
    x, saida = s.to_numpy(), []
    for _ in range(REPET):
        t = x[rng.integers(0, len(x), len(x))].sum(0)
        saida.append((100 * math.sqrt(t[0] / t[3]) / (t[2] / t[3]), 100 * t[1] / t[2]))
    p = np.percentile(np.array(saida), [2.5, 97.5], axis=0)
    return {'rmse_pct': p[:, 0].tolist(), 'vies_pct': p[:, 1].tolist(), 'unidades': len(x)}


R['mes'] = {}
for r in [None, *g.REGIOES]:
    q = np.ones(len(m), bool) if r is None else (m.regiao == r).to_numpy()
    R['mes'][r or 'BR'] = {
        c: dict(medidas(m[c][q], m.et_e[q]), ic=intervalo(c, q)) for c in ('et_p', 'so_vento', 'corrigida')}
R['mes']['BR']['blocos_2_graus'] = {c: intervalo(c, None, True) for c in ('et_p', 'corrigida')}

# diferença pareada do RMSE por estação
por = pd.DataFrame({'antes': ((m.et_p - m.et_e) ** 2).groupby(m.cod).mean() ** 0.5,
                    'depois': ((m.corrigida - m.et_e) ** 2).groupby(m.cod).mean() ** 0.5,
                    'media': m.et_e.groupby(m.cod).mean(), 'meses': m.groupby('cod').size(),
                    'vies_antes': (m.et_p - m.et_e).groupby(m.cod).mean(),
                    'vies_depois': (m.corrigida - m.et_e).groupby(m.cod).mean()})
por = por.join(m.groupby('cod').agg(lat=('lat', 'first'), lon=('lon', 'first'), uf=('uf', 'first'),
                                    regiao=('regiao', 'first'), alt=('alt', 'first'), u_e=('u_e', 'mean'),
                                    u_p=('u_p', 'mean')))
w = stats.wilcoxon(por.antes, por.depois)
dif = por.antes - por.depois
R['pareado'] = {'n': len(por), 'W': float(w.statistic), 'p': float(w.pvalue), 'melhoraram': int((dif > 0).sum()),
                'melhoraram_pct': 100 * float((dif > 0).mean()), 'ganho_mediano_mm': float(dif.median()),
                'r_posto': float(1 - 2 * w.statistic / (len(por) * (len(por) + 1) / 2)),
                'por_regiao': {r: 100 * float((dif[por.regiao == r] > 0).mean()) for r in g.REGIOES},
                'pares_que_pioraram_pct': 100 * float(((m.corrigida - m.et_e).abs() > (m.et_p - m.et_e).abs()).mean()),
                'pares_acima_20_antes_pct': 100 * float((((m.et_p - m.et_e) / m.et_e).abs() > 0.2).mean()),
                'pares_acima_20_depois_pct': 100 * float((((m.corrigida - m.et_e) / m.et_e).abs() > 0.2).mean())}

# ------------------------------------------------------------------- 4. autocorrelação espacial do erro (Moran)
D = g.distancia_km(por.lat.to_numpy()[:, None], por.lon.to_numpy()[:, None], por.lat.to_numpy()[None],
                   por.lon.to_numpy()[None])
np.fill_diagonal(D, np.inf)
viz = np.argsort(D, axis=1)[:, :8]


def moran(x, repet=999):
    z = (x - x.mean()) / x.std()
    i = float((z * z[viz].mean(1)).mean())
    nulo = []
    for _ in range(repet):
        y = rng.permutation(z)
        nulo.append((y * y[viz].mean(1)).mean())
    return {'I': i, 'p': (1 + sum(n >= i for n in nulo)) / (repet + 1)}


R['moran'] = {'antes': moran((100 * por.vies_antes / por.media).to_numpy()),
              'depois': moran((100 * por.vies_depois / por.media).to_numpy())}


# ------------------------------------------------------------------- 5. rede rala: vizinhas afastadas e rede sorteada
def vizinhas(base, alvo, colunas, raio=0.0, k=8, d0=50.0, expo=2.0):
    """Como g.pelas_vizinhas, mas sem usar nenhuma estação a menos de raio km do alvo."""
    saida = np.full((len(alvo), len(colunas) + 1), np.nan)
    for mes in range(1, 13):
        bm, o = base[base.mes == mes], np.flatnonzero(alvo.mes.to_numpy() == mes)
        if o.size == 0 or len(bm) < 2:
            continue
        a = alvo.iloc[o]
        d = g.distancia_km(a.lat.to_numpy()[:, None], a.lon.to_numpy()[:, None], bm.lat.to_numpy()[None],
                           bm.lon.to_numpy()[None])
        d[a.cod.astype(str).to_numpy()[:, None] == bm.cod.astype(str).to_numpy()[None]] = np.inf
        d[d < raio] = np.inf
        ordem = np.argsort(d, axis=1, kind='stable')[:, :k]
        perto = np.take_along_axis(d, ordem, 1)
        peso = np.where(np.isfinite(perto), 1 / (perto + d0) ** expo, 0.0)
        for j, c in enumerate(colunas):
            saida[o, j] = (peso * bm[c].to_numpy()[ordem]).sum(1) / peso.sum(1)
        saida[o, -1] = perto[:, 0]
    return pd.DataFrame(saida, columns=list(colunas) + ['perto_km'], index=alvo.index)


R['raio'] = []
for raio in (0, 50, 100, 150, 200, 250, 300, 400, 500):
    z = vizinhas(m, m, ['fator', 'u2'], raio)
    c = g.com_vento(dias, m, z.u2) * z.fator
    x = medidas(c, m.et_e)
    R['raio'].append({'raio_km': raio, 'perto_mediana_km': float(z.perto_km.median()), 'rmse_pct': x['rmse_pct'],
                      'vies_pct': x['vies_pct'], 'mediano_pct': x['mediano_pct']})
R['rede'] = []
for fracao in (1.0, 0.5, 0.25, 0.10, 0.05):
    rm = []
    for rep in range(1 if fracao == 1 else 10):
        fica = set(rng.choice(cods, max(12, int(round(fracao * len(cods)))), replace=False))
        z = vizinhas(m[m.cod.isin(fica)], m, ['fator', 'u2'])
        bom = z.fator.notna()
        c = g.com_vento(dias, m[bom].reset_index(drop=True), z.u2[bom].to_numpy()) * z.fator[bom].to_numpy()
        rm.append(medidas(c, m.et_e[bom])['rmse_pct'])
    R['rede'].append({'fracao': fracao, 'estacoes': int(round(fracao * len(cods))), 'rmse_pct': float(np.mean(rm)),
                      'min': float(np.min(rm)), 'max': float(np.max(rm))})
R['variantes'] = {}
for nome, kw in {'1 vizinha': {'k': 1}, '3 vizinhas': {'k': 3}, '5 vizinhas': {'k': 5}, '8 vizinhas': {},
                 '12 vizinhas': {'k': 12}, '8, sem d0': {'d0': 1.0}, '8, expoente 1': {'expo': 1.0},
                 '8, média simples': {'expo': 0.0}}.items():
    z = vizinhas(m, m, ['fator', 'u2'], **kw)
    R['variantes'][nome] = medidas(g.com_vento(dias, m, z.u2) * z.fator, m.et_e)['rmse_pct']
    if nome == '8 vizinhas':
        assert np.allclose(g.com_vento(dias, m, z.u2) * z.fator, m.corrigida)

# ------------------------------------------------------------------- 6. aridez, vento e estação do ano
dd = dias.groupby(['cod', 'mes']).agg(ch=('ch_e', 'mean'), et=('et_e', 'mean'), n=('et_e', 'size')).reset_index()
dd = dd[dd.n >= 40]
nd = {1: 31, 2: 28.25, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31}
dd['nd'] = dd.mes.map(nd)
ano = dd.assign(P=dd.ch * dd.nd, E=dd.et * dd.nd).groupby('cod').agg(P=('P', 'sum'), E=('E', 'sum'), k=('mes', 'size'))
ano = ano[ano.k == 12]
por['ia'] = (ano.P / ano.E).reindex(por.index)
CL = [(0, 0.5, 'árido e semiárido (IA < 0,50)'), (0.5, 0.65, 'subúmido seco (0,50 a 0,65)'),
      (0.65, 1.0, 'subúmido úmido (0,65 a 1,00)'), (1.0, 99, 'úmido (IA ≥ 1,00)')]
m['ia'] = m.cod.map(por.ia)
R['aridez'] = []
for lo, hi, nome in CL:
    q = ((m.ia >= lo) & (m.ia < hi)).to_numpy()
    R['aridez'].append({'classe': nome, 'estacoes': int(m.cod[q].nunique()), 'antes': medidas(m.et_p[q], m.et_e[q]),
                        'depois': medidas(m.corrigida[q], m.et_e[q]), 'u_e': float(m.u_e[q].mean()),
                        'u_p': float(m.u_p[q].mean()), 'ic_antes': intervalo('et_p', q),
                        'ic_depois': intervalo('corrigida', q)})
s = por[por.ia.notna()]
R['correlacoes'] = {
    'vies_x_razao_vento': [float(x) for x in stats.spearmanr(por.vies_antes / por.media, por.u_p / por.u_e)],
    'vies_x_dif_vento': [float(x) for x in stats.spearmanr(por.vies_antes / por.media, por.u_p - por.u_e)],
    'vies_x_ia': [float(x) for x in stats.spearmanr(s.vies_antes / s.media, s.ia)],
    'n_ia': len(s)}
R['sazonal'] = {r: {c: [float(100 * (m[c] - m.et_e)[(m.regiao == r) & (m.mes == k)].sum() /
                              m.et_e[(m.regiao == r) & (m.mes == k)].sum()) for k in range(1, 13)]
                    for c in ('et_p', 'corrigida')} for r in g.REGIOES}

# ------------------------------------------------------------------- 7. o que isso muda na água
c12 = m[m.cod.isin(m.cod.value_counts()[lambda x: x == 12].index)].copy()
c12['nd'] = c12.mes.map(nd)
an = c12.assign(e=c12.et_e * c12.nd, p=c12.et_p * c12.nd, c=c12.corrigida * c12.nd).groupby('cod')[['e', 'p', 'c']].sum()
an['regiao'] = an.index.map(por.regiao)
R['anual'] = {r or 'BR': {'n': len(z), 'estacao': z.e.mean(), 'vies_antes_mm': (z.p - z.e).mean(),
                          'vies_depois_mm': (z.c - z.e).mean(), 'rmse_antes_mm': math.sqrt(((z.p - z.e) ** 2).mean()),
                          'rmse_depois_mm': math.sqrt(((z.c - z.e) ** 2).mean())}
              for r in [None, *g.REGIOES] for z in [an if r is None else an[an.regiao == r]]}
etc_e = g.kc_milho(m.u_e, m.h_e) * m.et_e
etc_p = g.kc_milho(m.u_p, m.h_p) * m.et_p
etc_c = g.kc_milho(v.u2, v.rhmin) * m.corrigida
R['milho'] = {}
for r in [None, *g.REGIOES]:
    q = np.ones(len(m), bool) if r is None else (m.regiao == r).to_numpy()
    R['milho'][r or 'BR'] = {'etc': etc_e[q].mean(), 'antes': medidas(etc_p[q], etc_e[q]),
                             'depois': medidas(etc_c[q], etc_e[q]),
                             'm3_ha_dia_antes': 10 * float((etc_p - etc_e)[q].mean()),
                             'm3_ha_dia_depois': 10 * float((etc_c - etc_e)[q].mean())}

# ------------------------------------------------------------------- 8. ano novo, normais, dia e semana
ref = json.load(open(REPOSITORIO + '/SOIL/dados/ajuste_et0.json', encoding='utf-8'))['validacao']
R['publicado'] = ref
for a, b_ in ((R['mes']['BR']['et_p'], ref['mes']['sem']), (R['mes']['BR']['corrigida'], ref['mes']['com'])):
    assert round(a['rmse_pct'], 1) == b_['rmse_pct'] and round(a['vies_pct'], 1) == b_['vies_pct']
z = pickle.load(open(DADOS + '/ajuste_et0/previsoes.pkl', 'rb'))
base = z['m']
assert (base.cod.to_numpy() == m.cod.to_numpy()).all() and (base.mes.to_numpy() == m.mes.to_numpy()).all()
R['aprendizado'] = {}
for (nome, sem), prev in z['prev'].items():
    p = np.asarray(prev, float)
    p = np.exp(p) * m.corrigida if abs(np.nanmedian(p)) < 0.5 else p
    R['aprendizado'].setdefault(nome, []).append(medidas(p, m.et_e)['rmse_pct'])

por.round(4).to_csv(SUP / 'S1_erro_por_estacao.csv')
m[['cod', 'mes', 'uf', 'regiao', 'lat', 'lon', 'alt', 'n', 'anos', 'et_e', 'et_p', 'so_vento', 'corrigida', 'u_e', 'u_p',
   'h_e', 'h_p', 'fator', 'perto_km', 'ia']].round(4).to_csv(SUP / 'S2_estacao_mes.csv', index=False)
pickle.dump({'m': m, 'por': por, 'v': v, 'anual': an}, open(A / 'a1_tabelas.pkl', 'wb'))


def limpo(o):
    if isinstance(o, dict):
        return {str(k): limpo(x) for k, x in o.items()}
    if isinstance(o, (list, tuple)):
        return [limpo(x) for x in o]
    if isinstance(o, (np.floating, float)):
        return None if o != o else round(float(o), 5)
    if isinstance(o, np.integer):
        return int(o)
    return o


json.dump(limpo(R), open(A / 'a1_resultados.json', 'w'), ensure_ascii=False, indent=1)
print('ok', len(m))
