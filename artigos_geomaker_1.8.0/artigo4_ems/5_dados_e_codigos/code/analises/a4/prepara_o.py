"""Artigo 4, camada O: respostas de RefET e pyfao56 para os 517 climas do repositório (rodar com o Python do venv_fao)."""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import sys
from pathlib import Path

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import conferir_programas as c  # noqa: E402

A = Path(ANALISES + '/a4')
(A / 'base').mkdir(exist_ok=True)
lista, reais = c.casos()
prog = {n: {'versao': v, 'et0': x} for n, (v, x) in c.dos_programas(lista).items()}
(A / 'entradas' / 'climas.json').write_text(json.dumps(lista))
(A / 'base' / 'O.json').write_text(json.dumps({'reais': reais, 'programas': prog}))
app = c.do_app(lista)
print(len(lista), {n: max(abs(a - b) for a, b in zip(app, p['et0'])) for n, p in prog.items()})
