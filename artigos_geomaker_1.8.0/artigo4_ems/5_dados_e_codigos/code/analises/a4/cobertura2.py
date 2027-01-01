"""Artigo 4: cobertura e tempo dos testes de integração (laudo e telas) sobre as 26 funções. Uso: python3 cobertura2.py"""
from caminhos import ANALISES  # noqa: E402
import json
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

A = Path(ANALISES + '/a4')
raiz = A / 'trab' / 'cob' / 'SOIL'
base = json.loads((A / 'base' / 'cobertura.json').read_text())
feitos = set(base['U'])
arquivos = sorted(p.name[:-8] for p in (raiz / 'tests' / 'js').glob('*.test.js') if p.name[:-8] not in feitos)


def medir(nome):
    arq = A / 'cob_tmp' / f'I_{nome}.txt'
    arq.unlink(missing_ok=True)
    env = {**os.environ, 'NODE_OPTIONS': f'--require={A / "trab" / "cob" / "cob.js"}', 'COB': str(arq)}
    t = time.time()
    r = subprocess.run(['node', '--test', f'tests/js/{nome}.test.js'], cwd=raiz, env=env, capture_output=True, text=True, check=False)
    return nome, r.returncode, round(time.time() - t, 1), sorted(set(arq.read_text().split())) if arq.exists() else []


with ThreadPoolExecutor(4) as ex:
    res = list(ex.map(medir, arquivos))
base['I'] = {n: f for n, _, _, f in res}
base['tempo'].update({f'I:{n}': t for n, _, t, _ in res})
(A / 'base' / 'cobertura.json').write_text(json.dumps(base, ensure_ascii=False, indent=1))
for n, e, t, f in res:
    print(n, 'saída', e, t, 's', len(f), 'funções', [x for x in ('recomendar', 'observar', 'probabilidades', 'calagem') if x in f])
