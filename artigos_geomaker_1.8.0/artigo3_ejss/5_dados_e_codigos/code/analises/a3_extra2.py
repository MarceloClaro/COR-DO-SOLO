"""Artigo 3, contas pedidas pela discussão, todas com as probabilidades fora da amostra já guardadas (nenhum modelo novo).

1. Conjuntos conformais com um limiar por classe (condicionais ao rótulo): cobertura por ordem e tamanho.
2. Erro de calibração das frequências sozinhas e da mistura.
3. Erro da cor: de onde saem 2,35, 4,0 e 7,5, e quanto seria com o viés que sobra depois da correção.
Grava a3_extra2.json. Uso: python3 a3_extra2.py
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import itertools
import json
import math
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_referencia_solos as g  # noqa: E402

A = Path(ANALISES)
D = pickle.load(open(sys.argv[1] if len(sys.argv) == 3 else A / 'a3_previsoes.pkl', 'rb'))   # um ou mais sorteios do erro da cor, empilhados
y, parte, lev = D['classe'], D['parte'], D['lev']
n, K = len(y), len(g.CLASSES)
CO, ORD = g.CLASSE_ORDEM, g.ORDENS
yo, um = CO[y], np.arange(n)
Vz = D.get('vezes', 1)
n0 = n // Vz
sorteio = um // n0   # o limiar é calibrado dentro de cada sorteio do erro da cor: cópias de um perfil não são perfis novos
bioma = np.array([D['biomas'][b] if b >= 0 else 'sem lugar' for b in D['bioma']])
T = D['medidas'][4.0]['tudo']
R = {}


def corte(v, alfa):
    v = np.sort(v)
    return v[max(0, math.floor(alfa * (len(v) + 1)) - 1)]


def por_classe(p, alfa=0.1):
    """Limiar de cada classe pela probabilidade dada a ela nos perfis dessa classe das outras nove partes."""
    membro = np.zeros_like(p, bool)
    for f, v in itertools.product(range(g.PARTES), range(Vz)):
        tr, te = (parte != f) & (sorteio == v), np.flatnonzero((parte == f) & (sorteio == v))
        for k in range(K):
            membro[te, k] = p[te, k] >= corte(p[tr & (y == k), k], alfa)
    return membro


def resumo(membro):
    dentro, tam = membro[um, y], membro.sum(1)
    ordens = np.stack([membro[:, CO == j].any(1) for j in range(len(ORD))], 1).sum(1)
    return {'cobertura': 100 * float(dentro.mean()), 'tamanho': float(tam.mean()), 'mediana': float(np.median(tam)), 'ordens_no_conjunto': float(ordens.mean()),
            'ate_3_classes_pct': 100 * float((tam <= 3).mean()), 'vazios_pct': 100 * float((tam == 0).mean()),
            'por_ordem': {o: 100 * float(dentro[yo == j].mean()) for j, o in enumerate(ORD) if (yo == j).sum() >= 30 * Vz},
            'por_bioma': {b: 100 * float(dentro[bioma == b].mean()) for b in ('Amazônia', 'Caatinga', 'Cerrado', 'Mata Atlântica')}}


R['por_classe'] = {}
for nome, ch in (('cor+lugar', (True, True, 'cor')), ('completo', (True, True, 'completo'))):
    R['por_classe'][nome] = resumo(por_classe(T[ch].astype(float)))


def ece(conf, certo, k=10):
    f = np.array_split(np.argsort(conf, kind='stable'), k)
    return 100 * float(sum(len(q) / len(conf) * abs(conf[q].mean() - certo[q].mean()) for q in f))


def dif(conf, certo):
    """Probabilidade média menos acerto (positivo: promete mais do que cumpre)."""
    return 100 * float(conf.mean() - certo.mean())


R['calibracao'] = {}
for nome in ('cor', 'cor_textura', 'completo'):
    R['calibracao'][nome] = {}
    for rot, com in (('frequencias', False), ('mistura', True)):
        p = T[(com, True, nome)].astype(float)
        po = np.stack([p[:, CO == j].sum(1) for j in range(len(ORD))], 1)
        R['calibracao'][nome][rot] = {'ece_classe': ece(p.max(1), p.argmax(1) == y), 'ece_ordem': ece(po.max(1), po.argmax(1) == yo),
                                      'excesso_classe': dif(p.max(1), p.argmax(1) == y), 'excesso_ordem': dif(po.max(1), po.argmax(1) == yo)}

# erro da cor: Li et al. (2025), Tabela 3, 30 amostras de solo, quatro aparelhos, seis luzes (média do erro e desvio do erro)
V = {'antes': ([-0.93, -1.08, -0.23, -0.04], [0.59, 0.89, 0.71, 0.74]), 'depois': ([-0.55, -0.40, -0.40, -0.32], [0.32, 0.29, 0.42, 0.41])}
C = {'antes': ([-0.43, -0.67, -0.45, -0.62], [1.01, 0.85, 1.10, 0.94]), 'depois': ([-0.54, -0.46, -0.39, -0.49], [1.00, 0.66, 0.89, 0.80])}
UV, UC = 10.09, 6.05       # uma unidade de valor e uma de croma, em CIELAB, medidas nas fichas da carta
rq = lambda x: math.sqrt(float(np.mean(np.square(x))))
ev = {'depois_sem_vies': rq(V['depois'][1]), 'depois_com_vies': math.hypot(rq(V['depois'][1]), rq(V['depois'][0])), 'antes_com_vies': math.hypot(rq(V['antes'][1]), rq(V['antes'][0]))}
ec = {'depois_sem_vies': rq(C['depois'][1]), 'depois_com_vies': math.hypot(rq(C['depois'][1]), rq(C['depois'][0])), 'antes_com_vies': math.hypot(rq(C['antes'][1]), rq(C['antes'][0]))}
eh = {'depois_sem_vies': 3.0, 'depois_com_vies': 3.0, 'antes_com_vies': 4.0}
R['erro_da_cor'] = {k: {'valor': ev[k], 'croma': ec[k], 'matiz_cielab': eh[k], 'sigma': math.sqrt(((UV * ev[k]) ** 2 + (UC * ec[k]) ** 2 + eh[k] ** 2) / 3)} for k in ev}
R['erro_da_cor']['luz_controlada'] = {'delta_e_medio': 3.75, 'sigma': 3.75 / math.sqrt(8 / math.pi)}
# diferenças pareadas entre erros de cor, com intervalo de 95% reamostrando levantamentos
unidades = np.unique(lev)
onde = [np.flatnonzero(lev == u) for u in unidades]
rng = np.random.default_rng(20261226)
sorteios = [rng.integers(0, len(unidades), len(unidades)) for _ in range(2000)]


def ic(x):
    s, t = np.array([x[o].sum() for o in onde]), np.array([len(o) for o in onde], float)
    v = [s[k].sum() / t[k].sum() for k in sorteios]
    return [float(x.mean()), *np.percentile(v, [2.5, 97.5]).tolist()]


def certos(sigma, nome):
    p = D['medidas'][sigma]['tudo'][(True, True, nome)].astype(float)
    po = np.stack([p[:, CO == j].sum(1) for j in range(len(ORD))], 1)
    return {'classe': 100.0 * (p.argmax(1) == y), 'ordem': 100.0 * (po.argmax(1) == yo)}


R['ganho_da_cor'] = {}
for a, b in ((2.35, 7.5), (4.0, 7.5), (2.35, 4.0)):
    R['ganho_da_cor'][f'{a} - {b}'] = {nome: {m: ic(certos(a, nome)[m] - certos(b, nome)[m]) for m in ('classe', 'ordem')} for nome in ('cor', 'cor_textura', 'completo')}


def um_limiar(p, alfa=0.1, grupo=None):
    """Um limiar para todos ou um por grupo, sempre com as outras nove partes."""
    certa, membro = p[um, y], np.zeros_like(p, bool)
    for f, v in itertools.product(range(g.PARTES), range(Vz)):
        for gr in ([None] if grupo is None else np.unique(grupo)):
            tr = (parte != f) & (sorteio == v) & (True if gr is None else grupo == gr)
            te = np.flatnonzero((parte == f) & (sorteio == v) & (True if gr is None else grupo == gr))
            if len(te):
                membro[te] = p[te] >= corte(certa[tr], alfa)
    return membro


M4 = D['medidas'][4.0]
INFO = {'frequencia': M4['geral'], 'lugar': M4['so_lugar'], 'cor+lugar': T[(True, True, 'cor')], 'cor+lugar+textura': T[(True, True, 'cor_textura')], 'completo': T[(True, True, 'completo')]}
INFO = {k: v.astype(float) for k, v in INFO.items()}
R['variantes'] = {'um': {k: resumo(um_limiar(v)) for k, v in INFO.items()}, 'bioma': {k: resumo(um_limiar(INFO[k], grupo=bioma)) for k in ('cor+lugar', 'completo')},
                  'classe': {k: resumo(por_classe(INFO[k])) for k in ('cor+lugar', 'cor+lugar+textura', 'completo')}, 'um_80': {k: resumo(um_limiar(INFO[k], 0.2)) for k in ('cor+lugar', 'completo')}}
R['tamanho_por_bioma'] = {k: {b: float(m.sum(1)[bioma == b].mean()) for b in ('Amazônia', 'Caatinga', 'Cerrado', 'Mata Atlântica')}
                          for k, m in (('um', um_limiar(INFO['completo'])), ('bioma', um_limiar(INFO['completo'], grupo=bioma)), ('classe', por_classe(INFO['completo'])))}
# variação entre os sorteios do erro da cor (sigma 4,0): menor, média e maior valor
R['por_sorteio'] = {}
for nome in ('cor', 'cor_textura', 'completo'):
    p = T[(True, True, nome)].astype(float)
    po = np.stack([p[:, CO == j].sum(1) for j in range(len(ORD))], 1)
    por = {'classe': 100.0 * (p.argmax(1) == y), 'tres': 100.0 * (np.argsort(-p, 1, kind='stable')[:, :3] == y[:, None]).any(1), 'ordem': 100.0 * (po.argmax(1) == yo),
           'log': -np.log(np.maximum(p[um, y], 1e-12)), 'cobertura': 100.0 * um_limiar(p)[um, y], 'tamanho': um_limiar(p).sum(1).astype(float)}
    R['por_sorteio'][nome] = {m: [f(x.reshape(Vz, n0).mean(1)) for f in (np.min, np.mean, np.max)] for m, x in por.items()}
R['por_sorteio'] = json.loads(json.dumps(R['por_sorteio'], default=float))
R['pesos'] = {str(s): {k: float(np.mean([w[k] for w in m['pesos']])) for k in m['pesos'][0]} for s, m in D['medidas'].items()}
json.dump(R, open(sys.argv[2] if len(sys.argv) == 3 else A / 'a3_extra2.json', 'w'), ensure_ascii=False, indent=1)
for a, v in R['variantes'].items():
    for k, x in v.items():
        print(a, k, {i: round(z, 1) if isinstance(z, float) else {o: round(q, 1) for o, q in z.items()} for i, z in x.items()})
print(R['tamanho_por_bioma'])
print(R['ganho_da_cor'])
