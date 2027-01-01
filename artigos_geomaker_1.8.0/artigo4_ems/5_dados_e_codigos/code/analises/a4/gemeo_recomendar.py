"""Artigo 4: o gêmeo em Python teria acusado os defeitos da recomendação, se tivesse recebido os casos certos?
Compara recomendar() em Python com o original em JavaScript nas entradas sorteadas do regime do app. Grava gemeo_recomendar.json."""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import os
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, REPOSITORIO + '/SOIL')
from geomaker_solo.recomendacoes import recomendar  # noqa: E402

E = Path(ANALISES + '/a4')
N = 5000
subprocess.run(['node', 'ferr/dif_vivos.js', REPOSITORIO, 'mutantes_todos.json', 'dif/gap.json', 'dif/dump_rec.json', '0', '1', str(N)], cwd=E, env=dict(os.environ, DUMP='1'), check=True)
V = json.loads((E / 'dif' / 'dump_rec.json').read_text(encoding='utf-8'))


def difere(py, js, tol=1e-6):
    if isinstance(py, dict):
        return not isinstance(js, dict) or set(py) != set(js) or any(difere(py[k], js[k]) for k in py)
    if isinstance(py, (list, tuple)):
        return not isinstance(js, list) or len(py) != len(js) or any(difere(a, b) for a, b in zip(py, js))
    if py is None or isinstance(py, (bool, str)):
        return not (py == js and type(py) is type(js))
    return not isinstance(js, (int, float)) or abs(py - js) > max(tol, tol * abs(js))


ruins, falhas = [], []
for k, x in enumerate(V):
    try:
        y = recomendar(x['r'], x['c'], x['n'], x['p'], x['h'])
    except (KeyError, TypeError) as e:
        falhas.append((k, repr(e)))
        continue
    if difere(y, x['saida']):
        ruins.append(k)
def folhas(x, caminho=''):
    """(caminho, valor) de cada folha da resposta."""
    if isinstance(x, dict):
        for k, v in x.items():
            yield from folhas(v, f'{caminho}.{k}')
    elif isinstance(x, (list, tuple)):
        for i, v in enumerate(x):
            yield from folhas(v, f'{caminho}[{i}]')
    else:
        yield caminho, x


numero, metade = 0, 0
for k in ruins:
    py = dict(folhas(recomendar(V[k]['r'], V[k]['c'], V[k]['n'], V[k]['p'], V[k]['h'])))
    js = dict(folhas(V[k]['saida']))
    dif = [c for c in py if difere(py[c], js.get(c))]
    if any(not isinstance(py[c], str) for c in dif):
        numero += 1
    d = (V[k]['saida'].get('gessagem') or V[k]['saida']['calagem'])['dose_t_ha']
    metade += abs(d * 20 % 1) < 1e-9 and round(d * 20) % 2 == 1
S = {'entradas': N, 'divergentes': len(ruins), 'falhas': len(falhas), 'com_numero_diferente': numero, 'texto_com_metade_exata': metade}
(E / 'gemeo_recomendar.json').write_text(json.dumps(S))
print(S, falhas[:3])
for k in ruins[:3]:
    y = recomendar(V[k]['r'], V[k]['c'], V[k]['n'], V[k]['p'], V[k]['h'])
    print(k, {c: (y[c], V[k]['saida'][c]) for c in y if difere(y[c], V[k]['saida'].get(c))})
