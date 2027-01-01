"""Artigo 4: estatística final do experimento de defeitos plantados.

Lê os resultados das cinco camadas (a4/resultados/w*.jsonl), as perguntas novas decididas pelo Lean (lean_novas.json), a integração sobre
os sobreviventes (i*.jsonl), a comparação sorteada original × defeituosa (a4/dif/r_todos_*.json e r_vivos_*.json) e a cobertura medida.
Grava a4_resultados.json. Uso: python3 a4_analise.py [-v]"""
from caminhos import ANALISES  # noqa: E402
import collections
import glob
import itertools
import json
import sys
from pathlib import Path

import numpy as np

A = Path(ANALISES)
E = A / 'a4'
CAMADAS = ['U', 'P', 'L', 'O', 'D']
le = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
MUT = {m['id']: m for m in le(E / 'mutantes_todos.json')}
RES = {}
for f in sorted(glob.glob(str(E / 'resultados' / 'w*.jsonl'))):
    for x in open(f, encoding='utf-8'):
        z = json.loads(x)
        RES[z['id']] = z
NOV = {int(k): v for k, v in le(E / 'resultados' / 'lean_novas.json').items()}
COB = le(E / 'base' / 'cobertura.json')
INT = {}
for f in sorted(glob.glob(str(E / 'resultados' / 'i*.jsonl'))):
    for x in open(f, encoding='utf-8'):
        z = json.loads(x)
        INT[z['id']] = z
SEM_FIM = le(E / 'dif' / 'sem_fim.json')
DIF = {x['id']: x for f in glob.glob(str(E / 'dif' / 'r_todos_*.json')) for x in le(f)}
DIFV = {x['id']: x for f in glob.glob(str(E / 'dif' / 'r_vivos_*.json')) for x in le(f)}
assert set(MUT) == set(RES) and len(MUT) == 1099 and set(DIF) | set(SEM_FIM) == set(MUT)
exec_ = {k: {f for v in COB[k].values() for f in v} for k in ('U', 'P', 'L', 'D')}
exec_['O'] = {'et0Fao56'}
exec_['L'] -= {'observar', 'probabilidades'}
ids = sorted(MUT)
fun = np.array([MUT[i]['funcao'] for i in ids])
ope = np.array([MUT[i]['operador'] for i in ids])


def pego(i, c):
    z = RES[i]
    if c == 'L' and z['L'].get('pego') is None:
        return bool(NOV[i]['pego'])
    return bool((z.get(c) or {}).get('pego'))


X = {c: np.array([pego(i, c) for i in ids]) for c in CAMADAS}
S = {c: np.array([f in exec_[c] for f in fun]) for c in CAMADAS}
for c in CAMADAS:
    assert not (X[c] & ~S[c]).any(), (c, set(fun[X[c] & ~S[c]]))


def alto(i):
    """Defeito que se anuncia: alguma camada parou com erro, ou o programa não termina."""
    z = RES[i]
    return i in SEM_FIM or any((z.get(c) or {}).get('como') in ('quebra', 'tempo') for c in ('P', 'L', 'O', 'D'))


ALTO = np.array([alto(i) for i in ids])


def efeito(i, regime='app'):
    if i in SEM_FIM:
        return 'recusa'
    q = (DIFV.get(i) or DIF[i])[regime]
    return 'numero' if q['numero'] else 'recusa' if q['recusa'] else 'texto' if q['texto'] else 'arredondamento' if q['arredondamento'] else 'nada'


EF = np.array([efeito(i) for i in ids])
EFF = np.array([efeito(i, 'funcao') for i in ids])
U5 = np.any([X[c] for c in CAMADAS], 0)
rng = np.random.default_rng(20261229)
FS = sorted(set(fun))
sorteio = [rng.integers(0, len(FS), len(FS)) for _ in range(5000)]


def ic(num, den):
    """IC de 95% da razão de somas, reamostrando funções inteiras."""
    a = np.array([num[fun == f].sum() for f in FS], float)
    b = np.array([den[fun == f].sum() for f in FS], float)
    v = [a[q].sum() / b[q].sum() for q in sorteio if b[q].sum() > 0]
    return [round(100 * float(x), 1) for x in np.percentile(v, [2.5, 97.5])]


pct = lambda a, b: round(100 * a / b, 1)
R = {'n': len(ids), 'funcoes': len(FS), 'operadores': dict(collections.Counter(ope.tolist()).most_common()), 'por_funcao_n': dict(collections.Counter(fun.tolist()).most_common()),
     'arquivos': dict(collections.Counter(MUT[i]['arquivo'] for i in ids)), 'sem_fim': len(SEM_FIM)}
tudo = np.ones(len(ids), bool)
R['camadas'] = {}
for c in CAMADAS:
    outros = np.any([X[k] for k in CAMADAS if k != c], 0)
    q = S[c]
    sil = ~ALTO
    R['camadas'][c] = {'funcoes': int(sum(f in exec_[c] for f in FS)), 'alcance': int(q.sum()), 'pegos': int(X[c].sum()), 'taxa_total': pct(X[c].sum(), len(ids)), 'taxa_alcance': pct(X[c].sum(), q.sum()),
                       'ic_alcance': ic(X[c], q), 'so_ela': int((X[c] & ~outros).sum()), 'mudos_alcance': int((q & sil).sum()), 'mudos_pegos': int((X[c] & sil).sum()),
                       'taxa_mudos': pct((X[c] & sil).sum(), (q & sil).sum()), 'ic_mudos': ic(X[c] & sil, q & sil),
                       'numero_alcance': int((q & (EF == 'numero') & sil).sum()), 'numero_pegos': int((X[c] & (EF == 'numero') & sil).sum())}
R['uniao'] = {'pegos': int(U5.sum()), 'taxa': pct(U5.sum(), len(ids)), 'ic': ic(U5, tudo), 'vivos': int((~U5).sum()), 'altos': int(ALTO.sum()), 'mudos': int((~ALTO).sum()), 'mudos_pegos': int((U5 & ~ALTO).sum()), 'ic_mudos': ic(U5 & ~ALTO, ~ALTO)}

# ---- combinações: o que resta se faltar uma camada, pares, ordem de entrada e valor de Shapley de cada camada
uni = lambda cs, m=tudo: int((np.any([X[c] for c in cs], 0) & m).sum()) if cs else 0
R['sem_uma'] = {c: uni([k for k in CAMADAS if k != c]) for c in CAMADAS}
R['pares'] = {a + b: uni([a, b]) for a, b in itertools.combinations(CAMADAS, 2)}
R['trios'] = {a + b + c: uni([a, b, c]) for a, b, c in itertools.combinations(CAMADAS, 3)}
R['shapley'] = {}
for c in CAMADAS:
    v = [uni(p[:p.index(c) + 1]) - uni(p[:p.index(c)]) for p in map(list, itertools.permutations(CAMADAS))]
    R['shapley'][c] = round(float(np.mean(v)), 1)
R['cenarios'] = {'gemeo_repete_o_erro': uni(['U', 'L', 'O', 'D']), 'gemeo_e_testes_repetem': uni(['L', 'O', 'D']), 'so_no_aparelho': uni(['D']), 'sem_exata': uni(['U', 'P', 'O', 'D'])}
R['cenarios_mudos'] = {k: uni(v, ~ALTO) for k, v in {'gemeo_repete_o_erro': ['U', 'L', 'O', 'D'], 'gemeo_e_testes_repetem': ['L', 'O', 'D'], 'so_no_aparelho': ['D'], 'sem_exata': ['U', 'P', 'O', 'D']}.items()}
comb = collections.Counter(''.join(c for c in CAMADAS if X[c][k]) or '-' for k in range(len(ids)))
R['combinacoes'] = dict(comb.most_common())

# ---- por operador e por função
R['por_operador'] = {o: {'n': int((ope == o).sum()), 'uniao': int((U5 & (ope == o)).sum()), **{c: [int((X[c] & (ope == o)).sum()), int((S[c] & (ope == o)).sum())] for c in CAMADAS}} for o in R['operadores']}
R['por_funcao'] = {f: {'arquivo': next(MUT[i]['arquivo'] for i in ids if MUT[i]['funcao'] == f), 'n': int((fun == f).sum()), 'uniao': int((U5 & (fun == f)).sum()), 'altos': int((ALTO & (fun == f)).sum()),
                       'numero': int(((EF == 'numero') & (fun == f)).sum()), 'vivos_numero': int((~U5 & (EF == 'numero') & (fun == f)).sum()),
                       **{c: (int((X[c] & (fun == f)).sum()) if f in exec_[c] else None) for c in CAMADAS}} for f in FS}

# ---- efeito para quem usa
R['efeito_app'] = dict(collections.Counter(EF.tolist()))
R['efeito_funcao'] = dict(collections.Counter(EFF.tolist()))
visivel = np.isin(EF, ['numero', 'recusa', 'texto'])
algum = visivel | np.isin(EFF, ['numero', 'recusa', 'texto'])
R['distinguiveis'] = {'app': int(visivel.sum()), 'algum_regime': int(algum.sum()), 'app_pegos': int((U5 & visivel).sum()), 'algum_pegos': int((U5 & algum).sum()), 'sem_efeito_mas_pegos': int((U5 & ~algum).sum())}
num = EF == 'numero'
R['numero'] = {'n': int(num.sum()), 'pegos': int((U5 & num).sum()), 'taxa': pct((U5 & num).sum(), num.sum()), 'ic': ic(U5 & num, num)}
R['numero_mudo'] = {'n': int((num & ~ALTO).sum()), 'pegos': int((U5 & num & ~ALTO).sum()), 'taxa': pct((U5 & num & ~ALTO).sum(), (num & ~ALTO).sum())}
vivos = [i for k, i in enumerate(ids) if not U5[k]]
R['vivos'] = {'n': len(vivos), 'integracao_avaliados': sum(i in INT for i in vivos), 'integracao_pegos': [i for i in vivos if INT.get(i, {}).get('pego')],
              'efeito_app': dict(collections.Counter(efeito(i) for i in vivos)), 'efeito_funcao': dict(collections.Counter(efeito(i, 'funcao') for i in vivos))}
sobra = [i for i in vivos if i not in R['vivos']['integracao_pegos']]
R['sobra'] = {'n': len(sobra), 'efeito_app': dict(collections.Counter(efeito(i) for i in sobra)), 'por_funcao_numero': dict(collections.Counter(MUT[i]['funcao'] for i in sobra if efeito(i) == 'numero').most_common())}
frac = lambda i: 100 * DIFV[i]['app']['numero'] / DIFV[i]['app']['n']
R['sobra']['lista'] = [{'id': i, 'funcao': MUT[i]['funcao'], 'linha': MUT[i]['linha'], 'operador': MUT[i]['operador'], 'velho': MUT[i]['velho'], 'novo': MUT[i]['novo'], 'pct_entradas': round(frac(i), 2),
                        'onde': DIFV[i]['app'].get('onde'), 'de': DIFV[i]['app'].get('de'), 'para': DIFV[i]['app'].get('para')} for i in sorted((x for x in sobra if efeito(x) == 'numero'), key=lambda x: -frac(x))]
R['sobra']['acima_1pct'] = sum(x['pct_entradas'] >= 1 for x in R['sobra']['lista'])
R['sobra']['acima_5pct'] = sum(x['pct_entradas'] >= 5 for x in R['sobra']['lista'])

# ---- conta exata: perguntas que o próprio programa muda
R['perguntas_mudadas'] = {'n': len(NOV), 'pegos': sum(bool(v['pego']) for v in NOV.values()), 'nao_pegos': sum(not v['pego'] for v in NOV.values())}
np_ = [i for i, v in NOV.items() if not v['pego']]
R['perguntas_mudadas']['pegos_por_outra'] = sum(any(pego(i, c) for c in CAMADAS if c != 'L') for i in np_)
R['perguntas_mudadas']['mudam_numero'] = sum(efeito(i) == 'numero' for i in np_)

# ---- conferência no aparelho: em quantos dos 12 laudos o defeito aparece
lau = {i: (RES[i]['D'].get('laudos') or 0) for i in ids if pego(i, 'D')}
mud = [i for i in lau if not alto(i)]
sil_alc = [i for k, i in enumerate(ids) if S['D'][k] and not ALTO[k] and EF[k] == 'numero']
R['aparelho'] = {'laudos_por_defeito_pego': round(float(np.mean([lau[i] for i in mud])) / 12 * 100, 1), 'pegos_mudos': len(mud), 'em_todos_os_12': sum(lau[i] == 12 for i in mud),
                 'chance_por_laudo_defeito_mudo_com_numero': round(100 * float(np.mean([lau.get(i, 0) / 12 for i in sil_alc])), 1), 'mudos_com_numero': len(sil_alc), 'mudos_com_numero_pegos': sum(i in lau for i in sil_alc)}
base_n = collections.Counter()
for i in ids:
    n = RES[i]['D'].get('n')
    if n and not pego(i, 'D'):
        base_n[tuple(n)] += 1
normal = np.array(base_n.most_common(1)[0][0])
menos = [i for i in ids if RES[i]['D'].get('n') and not pego(i, 'D') and None not in RES[i]['D']['n'] and (np.array(RES[i]['D']['n']) < normal).any()]
R['aparelho'].update(contas_normais=[int(normal.min()), int(normal.max())], contas_somem_sem_aviso=len(menos), contas_somem_vivos=sum(i in vivos for i in menos))
contas = collections.Counter(c for i in mud for c in (RES[i]['D'].get('contas') or []))
R['aparelho']['contas_que_mais_acusam'] = dict(contas.most_common(12))
(A / 'a4_resultados.json').write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding='utf-8')
if '-v' in sys.argv:
    for k in ('n', 'funcoes', 'arquivos', 'operadores', 'camadas', 'uniao', 'sem_uma', 'pares', 'shapley', 'cenarios', 'cenarios_mudos', 'combinacoes', 'efeito_app', 'efeito_funcao', 'distinguiveis', 'numero', 'numero_mudo', 'perguntas_mudadas', 'aparelho'):
        print(k, json.dumps(R[k], ensure_ascii=False))
    print('vivos', {k: v for k, v in R['vivos'].items()})
    print('sobra', {k: v for k, v in R['sobra'].items() if k != 'lista'})
