"""Resumo do experimento de defeitos semeados: quantos cada camada pegou e quem sobrou. Uso: python3 -I ve_mutantes.py [-v]"""
from caminhos import ANALISES  # noqa: E402
import collections
import glob
import json
import sys

A = ANALISES + '/a4/'
linhas = {}
for f in sorted(glob.glob(A + 'resultados/w*.jsonl')):
    for x in open(f, encoding='utf-8'):
        z = json.loads(x)
        linhas[z['id']] = z
nov = json.load(open(A + 'resultados/lean_novas.json', encoding='utf-8'))
nov = {int(k): v for k, v in nov.items()}
print(len(linhas), 'mutantes;', len(nov), 'decididos pelo Lean')
exemplo = next(iter(linhas.values()))
print(json.dumps(exemplo, ensure_ascii=False)[:1500])
cont = collections.Counter()
sobra = []
tipos = collections.defaultdict(collections.Counter)
for i, z in linhas.items():
    L = z['L'].get('pego')
    if L is None and i in nov:
        L = nov[i]['pego']
    e = {'U': z['U'].get('pego'), 'P': (z.get('P') or {}).get('pego'), 'L': L, 'O': (z.get('O') or {}).get('pego'), 'D': (z.get('D') or {}).get('pego')}
    for k, v in e.items():
        tipos[k][str(v)] += 1
    if not any(e.values()):
        sobra.append(i)
for k, v in tipos.items():
    print(k, dict(v))
print('sobreviventes', len(sobra))
if '-v' in sys.argv:
    M = {m['id']: m for m in json.load(open(A + 'mutantes_todos.json', encoding='utf-8'))}
    for i in sobra:
        m = M[i]
        print(i, m['funcao'], m['operador'], '|', m['velho'][:50], '->', m['novo'][:50], '|', m['trecho'][:150])

if '--ids' in sys.argv:
    print(json.dumps(sorted(sobra)))
