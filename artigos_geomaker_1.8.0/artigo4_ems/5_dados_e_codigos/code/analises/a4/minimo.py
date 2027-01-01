"""Artigo 4: menor conjunto (guloso) de entradas sorteadas do regime do app que revela todos os defeitos sobreviventes que mudam um número ou uma recusa.
Uso: python3 minimo.py  (roda dif_vivos.js com MATRIZ=1 sobre os sobreviventes) → minimo.json"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import collections
import json
import os
import subprocess
from pathlib import Path

E = Path(ANALISES + '/a4')
R = json.loads((E.parent / 'a4_resultados.json').read_text(encoding='utf-8'))
MUT = {m['id']: m for m in json.loads((E / 'mutantes_todos.json').read_text(encoding='utf-8'))}
alvo = [x['id'] for x in R['sobra']['lista']] + [714]
(E / 'dif' / 'gap.json').write_text(json.dumps(alvo))
amb = dict(os.environ, MATRIZ='1')
subprocess.run(['node', 'ferr/dif_vivos.js', REPOSITORIO, 'mutantes_todos.json', 'dif/gap.json', 'dif/gap_r.json', '0', '1', '5000'], cwd=E, env=amb, check=True, timeout=110)
D = {x['id']: x for x in json.loads((E / 'dif' / 'gap_r.json').read_text())}
por = collections.defaultdict(set)
for i in alvo:
    for s in D[i].get('sementes', []):
        por[s].add(i)
falta, escolhidas = set(alvo), []
while falta:
    s = max(por, key=lambda k: (len(por[k] & falta), -int(k.split(':')[1])))
    ganho = por[s] & falta
    if not ganho:
        break
    escolhidas.append({'entrada': s, 'revela': sorted(ganho)})
    falta -= ganho
cont = collections.Counter(x['entrada'].split(':')[0] for x in escolhidas)
S = {'alvo': len(alvo), 'entradas': len(escolhidas), 'por_funcao': dict(cont), 'sem_revelar': sorted(falta), 'conjunto': escolhidas,
     'chance': {str(i): len(D[i].get('sementes', [])) / D[i]['app']['n'] for i in alvo}}
# quantas entradas sorteadas, sem escolher, para revelar cada defeito com 95% de chance: ln(0,05)/ln(1 - p)
(E / 'minimo.json').write_text(json.dumps(S, ensure_ascii=False, indent=1), encoding='utf-8')
print({k: v for k, v in S.items() if k not in ('conjunto', 'chance')})
for x in escolhidas:
    print(x['entrada'], [(i, MUT[i]['linha']) for i in x['revela']])
