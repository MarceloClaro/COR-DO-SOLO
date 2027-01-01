"""Artigo 2, complementos: respostas típicas de cada ordem, exercício de sala com três observações e parte do ganho a cada passo.

Usa as mesmas previsões fora da amostra de a23_previsoes.pkl. Grava a2_extra.json. Uso: python3 a2_extra.py
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import itertools
import json
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_referencia_solos as g  # noqa: E402

A = Path(ANALISES)
D = pickle.load(open(A / 'a23_previsoes.pkl', 'rb'))
R2 = json.load(open(A / 'a2_resultados.json', encoding='utf-8'))
REF = json.load(open(REPOSITORIO + '/SOIL/dados/referencia_solos.json', encoding='utf-8'))
NOMES = D['evidencias']
med = D['medidas'][4.0]
comp = med['completos']
R = {}

# 1. respostas típicas: em cada ordem, quantos perfis dão cada resposta (todos os perfis com a resposta anotada)
ordem = np.array(g.ORDENS)[g.CLASSE_ORDEM][D['classe']]
niveis = REF['niveis']
R['respostas'] = {}
for e in NOMES:
    v = D['nivel'][e]
    R['respostas'][e] = {'todas': {'n': int((v >= 0).sum()), 'pct': [round(100 * float((v[v >= 0] == k).mean()), 1) for k in range(len(niveis[e]))]}}
    for o in g.ORDENS:
        q = (ordem == o) & (v >= 0)
        if q.sum() >= 30:
            R['respostas'][e][o] = {'n': int(q.sum()), 'pct': [round(100 * float((v[q] == k).mean()), 1) for k in range(len(niveis[e]))]}
R['niveis'] = niveis

# 2. exercício de sala: as oito combinações das três primeiras observações da melhor sequência
sub = med['sub']
acerto = {b: 100 * float(np.mean(sub[(True, True, b)]['ordem'])) for b in range(128)}
tres = [p['observacao'] for p in R2['medidas']['ordem']['sequencia'][:3]]
bit = {n: 1 << i for i, n in enumerate(NOMES)}
jogo = {}
for r in range(4):
    for c in itertools.combinations(tres, r):
        jogo['+'.join(c) or 'nenhuma'] = round(acerto[sum(bit[x] for x in c)], 1)
R['jogo'] = {'tres': tres, 'acertos': jogo}
ordens = []
for p in itertools.permutations(tres):
    b, passos = 0, {}
    for x in p:
        antes = round(acerto[b], 1)
        b |= bit[x]
        passos[x] = round(round(acerto[b], 1) - antes, 1)
    ordens.append({'ordem': list(p), 'ganhos': passos})
R['jogo']['ordens'] = ordens
R['jogo']['media'] = {x: round(sum(o['ganhos'][x] for o in ordens) / 6, 2) for x in tres}

# 3. parte do ganho a cada passo e melhor conjunto por tamanho
m = R2['medidas']['ordem']
R['parte_do_ganho'] = [round(100 * (p['valor'] - m['vazio']) / m['ganho'], 1) for p in m['sequencia']]
R['melhor_por_tamanho'] = [{'k': z['k'], 'valor': z['valor'], 'quais': z['quais'], 'parte': round(100 * (z['valor'] - m['vazio']) / m['ganho'], 1)} for z in m['melhor_por_tamanho']]

# 4. referência ingênua: dizer sempre a ordem mais comum
oc = ordem[comp]
nomes, n = np.unique(oc, return_counts=True)
R['mais_comum'] = {'ordem': str(nomes[n.argmax()]), 'pct': round(100 * float(n.max()) / float(n.sum()), 1)}
R['ordens_n'] = {str(a): int(b) for a, b in zip(nomes, n)}
# 5. pergunta-chave de cada ordem: a observação de maior valor e a resposta típica, na ordem e em todos os perfis
CHAVES = {'Latossolos': ('cerosidade', [0]), 'Argissolos': ('gradiente', [2, 3, 4]), 'Neossolos': ('textura', [0]), 'Cambissolos': ('gradiente', [0]), 'Nitossolos': ('cerosidade', [2]),
          'Plintossolos': ('drenagem', [2, 3]), 'Planossolos': ('drenagem', [2, 3]), 'Luvissolos': ('estrutura', [3]), 'Gleissolos': ('drenagem', [3]), 'Espodossolos': ('estrutura', [0])}
R['chaves'] = {}
for o, (e, ks) in CHAVES.items():
    v = D['nivel'][e]
    maior = max(R2['ordens'][o]['shapley'], key=lambda k, o=o: R2['ordens'][o]['shapley'][k])
    assert maior == e, (o, maior, e)
    q = (ordem == o) & (v >= 0)
    R['chaves'][o] = {'observacao': e, 'niveis': [niveis[e][k] for k in ks], 'na_ordem': 100 * float(np.isin(v[q], ks).mean()),
                      'em_todas': 100 * float(np.isin(v[v >= 0], ks).mean()), 'pontos': R2['ordens'][o]['shapley'][e]}

# 6. redundância entre textura e estrutura; sem a cerosidade; composição por bioma; voto de três pessoas; custo do erro
t, s_ = D['nivel']['textura'], D['nivel']['estrutura']
q = (t >= 0) & (s_ >= 0)
R['redundancia'] = {'soltos_na_arenosa': 100 * float((s_[q & (t == 0)] == 0).mean()), 'arenosa_nos_soltos': 100 * float((t[q & (s_ == 0)] == 0).mean()),
                    'soltos_no_resto': 100 * float((s_[q & (t > 0)] == 0).mean())}
R['sem_cerosidade'] = acerto[127 & ~bit['cerosidade']]
bio = np.array(D['bioma'])[comp]
R['biomas'] = {}
for i, b in enumerate(D['biomas']):
    m_ = bio == i
    nomes_, c_ = np.unique(oc[m_], return_counts=True)
    R['biomas'][b] = {'n': int(m_.sum()), 'ordens_pct': {str(a): round(100 * float(x) / m_.sum(), 1) for a, x in sorted(zip(nomes_, c_), key=lambda z: -z[1])}}
R['voto_de_tres'] = 100 * (3 * 0.3 ** 2 * 0.7 + 0.3 ** 3)
tt = {z['taxa']: z['ordem'] for z in json.load(open(A / 'a2_erro_observacao.json', encoding='utf-8')) if z['tipo'] == 'todas'}
R['por_10_pontos_de_erro'] = (tt[0.0] - tt[0.6]) / 6
print('chaves')
for o, z in R['chaves'].items():
    print('  ', o, z)
print({k: R[k] for k in ('redundancia', 'sem_cerosidade', 'voto_de_tres', 'por_10_pontos_de_erro')})
for b, z in R['biomas'].items():
    print(b, z)
json.dump(R, open(A / 'a2_extra.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

print('jogo', json.dumps(R['jogo'], ensure_ascii=False))
print('parte do ganho', R['parte_do_ganho'])
for z in R['melhor_por_tamanho']:
    print(z)
print('mais comum', R['mais_comum'])
for e in NOMES:
    print('==', e, niveis[e])
    for o, z in R['respostas'][e].items():
        print(f"   {o:14} {z['n']:5} ", ' '.join(f'{x:5.1f}' for x in z['pct']))
