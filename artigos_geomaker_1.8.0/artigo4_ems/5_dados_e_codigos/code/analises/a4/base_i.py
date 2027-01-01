"""Linha de base da camada de integração: cada teste precisa passar na cópia sem defeito."""
from caminhos import ANALISES  # noqa: E402
import json
import subprocess
from pathlib import Path

A = Path(ANALISES + '/a4')
RAIZ = A / 'trab' / 'w3' / 'SOIL'
COB = json.loads((A / 'base' / 'cobertura.json').read_text())
r = {}
for nome in sorted(COB['I'], key=lambda n: COB['tempo'][f'I:{n}']):
    if COB['I'][nome]:
        r[nome] = subprocess.run(['node', '--test', f'tests/js/{nome}.test.js'], cwd=RAIZ, capture_output=True, text=True, timeout=300, check=False).returncode
(A / 'base' / 'i_base.json').write_text(json.dumps(r))
print('falham sem defeito:', [k for k, v in r.items() if v], 'de', len(r))
