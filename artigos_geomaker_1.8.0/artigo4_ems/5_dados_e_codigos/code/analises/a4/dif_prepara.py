"""Artigo 4: listas de defeitos para a comparação original × defeituosa. Grava dif/vivos.json (os que nenhuma das cinco camadas pegou)
e dif/todos.json (todos os válidos, em ordem embaralhada com semente fixa, para dividir o trabalho por igual)."""
from caminhos import ANALISES  # noqa: E402
import json
import random
import subprocess
import sys
from pathlib import Path

A = Path(__file__).resolve().parent
(A / 'dif').mkdir(exist_ok=True)
todos = [m['id'] for m in json.load(open(A / 'mutantes_todos.json', encoding='utf-8'))]
I = [json.loads(x) for k in range(3) for x in open(A / 'resultados' / f'i{k}.jsonl', encoding='utf-8')]
saida = subprocess.run([sys.executable, ANALISES + '/a4/ve_mutantes.py', '--ids'], capture_output=True, text=True).stdout
vivos = sorted(json.loads(saida.strip().splitlines()[-1]))
assert {x['id'] for x in I} <= set(vivos), 'a integração só recebeu sobreviventes'
random.Random(20261229).shuffle(todos)
json.dump(vivos, open(A / 'dif' / 'vivos.json', 'w'))
json.dump(todos, open(A / 'dif' / 'todos.json', 'w'))
print(len(vivos), 'sobreviventes;', len(todos), 'defeitos')
