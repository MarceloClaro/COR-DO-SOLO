"""Artigo 4: refaz o defeito real da classe textural na versão anterior à correção (commit pai de 6fc1eb0).
Mede: testes de unidade e de paridade daquela versão; diferenças entre os dois gêmeos nas 501.501 composições; diferenças do app contra a conta exata.
Uso: python3 historico.py"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import pickle
import subprocess
import sys
from pathlib import Path

A = Path(ANALISES + '/a4')
H = A / 'historico'
REPO = REPOSITORIO
R = {}


def sh(cmd, cwd, limite=110):
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=limite, check=False)
    return r.returncode, r.stdout + r.stderr


if not (H / 'SOIL').exists():
    H.mkdir(exist_ok=True)
    tar = subprocess.run(['git', 'archive', '6fc1eb0^', 'SOIL'], cwd=REPO, capture_output=True, check=True).stdout
    subprocess.run(['tar', '-x', '-C', str(H)], input=tar, check=True)
R['versao'] = subprocess.run(['git', 'log', '-1', '--format=%h %ad %s', '--date=iso', '6fc1eb0^'], cwd=REPO, capture_output=True, text=True, check=True).stdout.strip()

cod, txt = sh(['node', '--test', 'tests/js/agua.test.js', 'tests/js/agro.test.js'], H / 'SOIL')
R['unidade'] = {'codigo': cod, 'linhas': [x for x in txt.split('\n') if x.startswith(('# tests', '# pass', '# fail', 'ℹ tests', 'ℹ pass', 'ℹ fail'))]}
testes = sorted(p.name for p in (H / 'SOIL' / 'tests').glob('test_*agua*.py'))
cod, txt = sh([sys.executable, '-B', '-m', 'pytest', '-q', '-p', 'no:cacheprovider', *(f'tests/{t}' for t in testes)], H / 'SOIL')
R['paridade'] = {'arquivos': testes, 'codigo': cod, 'fim': txt.strip().split('\n')[-1]}

# grade completa: JavaScript antigo × Python antigo × conta exata
lean = pickle.load(open(A / 'base' / 'lean.pkl', 'rb'))
prog = H / 'grade.js'
prog.write_text('''"use strict";
const path = require("path"), fs = require("fs");
const Agua = require(path.join(process.argv[2], "SOIL", "web", "agua.js"));
const TAB = JSON.parse(fs.readFileSync(path.join(process.argv[2], "SOIL", "dados", "agua.json"), "utf8"));
const f = [];
for (let a = 0; a <= 1000; a++) for (let s = 0; s <= 1000 - a; s++) f.push(Agua.classeTextural(a / 10, s / 10, (1000 - a - s) / 10, TAB).usda);
console.log(JSON.stringify(f));
''', encoding='utf-8')
velho = json.loads(subprocess.run(['node', str(prog), str(H)], capture_output=True, text=True, check=True).stdout)
novo = json.loads(subprocess.run(['node', str(prog), REPO], capture_output=True, text=True, check=True).stdout)
R['composicoes'] = len(velho)
sys.dont_write_bytecode = True
sys.path.insert(0, str(H / 'SOIL'))
import geomaker_solo.agua as ag  # noqa: E402

assert str(H) in ag.__file__, ag.__file__
TAB = json.loads((H / 'SOIL' / 'dados' / 'agua.json').read_text(encoding='utf-8'))
py, comp = [], []
for a in range(1001):
    for s in range(1001 - a):
        py.append(ag.classe_textural(a / 10, s / 10, (1000 - a - s) / 10, TAB)['usda'])
        comp.append((a, s, 1000 - a - s))
R['js_x_python'] = sum(x != y for x, y in zip(velho, py))
dif = [(c, x, y) for c, x, y in zip(comp, velho, novo) if x != y]
R['js_x_corrigido'] = len(dif)
R['quais'] = [{'areia': c[0], 'silte': c[1], 'argila': c[2], 'antes': x, 'certo': y} for c, x, y in dif]
R['grade_exata'] = {'tipo': type(lean['grade']).__name__, 'n': len(lean['grade']), 'amostra': str(lean['grade'])[:60]}
(A / 'historico.json').write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding='utf-8')
print(json.dumps(R, ensure_ascii=False, indent=1))
