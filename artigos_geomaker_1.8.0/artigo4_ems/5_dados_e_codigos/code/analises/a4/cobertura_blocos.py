"""Artigo 4: cobertura por bloco (V8) de cada camada nos pontos em que os 1.099 defeitos foram plantados.

Responde: o trecho de cada defeito é executado pela camada, ou só a função? Nada é alterado; roda na cópia limpa w0.
Uso: python3 cobertura_blocos.py → blocos.json
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import os
import pickle
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

A = Path(ANALISES + '/a4')
RAIZ = A / 'trab' / 'w0' / 'SOIL'
TMP = A / 'cob_v8'
MODS = ('agua.js', 'agro.js', 'motor.js', 'criterios.js')
COB = json.loads((A / 'base' / 'cobertura.json').read_text())
MUT = json.loads((A / 'mutantes_todos.json').read_text())
for m in MODS:   # a cópia tem de estar limpa
    assert (RAIZ / 'web' / m).read_bytes() == (Path(REPOSITORIO + '/SOIL/web') / m).read_bytes(), m
if TMP.exists():
    shutil.rmtree(TMP)

tarefas = [('U', n, ['--test', f'tests/js/{n}.test.js'], None) for n in COB['U']]
tarefas += [('P', n, [f'tests/{n}.js', str(A / 'entradas' / f'{n}.json')], None) for n, f in COB['P'].items() if f]
lean = pickle.load(open(A / 'base' / 'lean.pkl', 'rb'))
tarefas.append(('L', 'provas', ['tests/provas_paridade.js'], json.dumps(lean['lista'] + [{'conta': 'grade'}])))
tarefas.append(('O', 'programas', ['tests/js/_camada_o.js', str(A / 'entradas' / 'climas.json')], None))
tarefas.append(('D', 'laudos', ['tests/js/_camada_d.js'], None))


def roda(t):
    camada, nome, args, entrada = t
    pasta = TMP / camada / nome
    pasta.mkdir(parents=True)
    r = subprocess.run(['node', *args], cwd=RAIZ, env={**os.environ, 'NODE_V8_COVERAGE': str(pasta)}, input=entrada, capture_output=True, text=True, check=False)
    return camada, nome, r.returncode


with ThreadPoolExecutor(4) as ex:
    for c, n, cod in ex.map(roda, tarefas):
        assert cod == 0, (c, n, cod)


def contagens(pasta, modulo):
    """Para cada processo, a lista de intervalos (ini, fim, vezes) do módulo."""
    for arq in Path(pasta).rglob('*.json'):
        d = json.loads(arq.read_text())
        for s in d.get('result', []):
            if s['url'].endswith('/SOIL/web/' + modulo):
                yield [(r['startOffset'], r['endOffset'], r['count']) for f in s['functions'] for r in f['ranges']]


def executado(ints, pos):
    """Contagem do intervalo mais estreito que contém a posição."""
    dentro = [(f - i, c) for i, f, c in ints if i <= pos < f]
    return bool(dentro) and min(dentro)[1] > 0


R = {m['id']: '' for m in MUT}
for camada in 'UPLOD':
    for mod in MODS:
        cs = list(contagens(TMP / camada, mod))
        for m in MUT:
            if m['arquivo'] == mod and any(executado(c, m['ini']) for c in cs):
                R[m['id']] += camada
(A / 'blocos.json').write_text(json.dumps(R, ensure_ascii=False))
shutil.rmtree(TMP)
print('defeitos em trecho executado por camada:', {c: sum(c in v for v in R.values()) for c in 'UPLOD'}, '| por nenhuma:', sum(not v for v in R.values()))
