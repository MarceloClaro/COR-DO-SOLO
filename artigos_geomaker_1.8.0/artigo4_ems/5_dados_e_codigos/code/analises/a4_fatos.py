"""Artigo 4: fatos do software e do experimento usados no texto (tamanhos, casos, valores comparados, tempos, histórico do projeto).
Só lê o repositório e as saídas do experimento. Uso: python3 a4_fatos.py"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import pickle
import re
import subprocess
from pathlib import Path

A = Path(ANALISES)
E = A / 'a4'
REP = Path(REPOSITORIO)
SOIL = REP / 'SOIL'
le = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
linhas = lambda *ps: sum(len(Path(p).read_text(encoding='utf-8').splitlines()) for p in ps)
sh = lambda *a: subprocess.run(a, cwd=REP, capture_output=True, text=True, check=True).stdout
F = {}


def folhas(x):
    """Quantos valores (números, textos, lógicos) existem numa resposta."""
    if isinstance(x, dict):
        return sum(folhas(v) for v in x.values())
    if isinstance(x, (list, tuple)):
        return sum(folhas(v) for v in x)
    return 1


# tamanhos
F['js'] = linhas(*SOIL.glob('web/*.js'))
F['js_modulos'] = {n: linhas(SOIL / 'web' / n) for n in ('agua.js', 'agro.js', 'motor.js', 'criterios.js', 'verificacao.js')}
F['python'] = linhas(*SOIL.glob('geomaker_solo/*.py'))
F['testes_js'] = linhas(*SOIL.glob('tests/js/*.test.js'))
F['testes_py'] = linhas(*SOIL.glob('tests/*.py'))
F['lean'] = linhas(*SOIL.glob('provas/GeoMakerProvas/*.lean'), SOIL / 'provas' / 'GeoMakerProvas.lean', SOIL / 'provas' / 'Paridade.lean')
F['prova_apoio'] = {'conferir_provas.py': linhas(SOIL / 'ferramentas' / 'conferir_provas.py'), 'provas_paridade.js': linhas(SOIL / 'tests' / 'provas_paridade.js')}
F['apk_mb'] = round((SOIL / 'dist' / 'geomaker-solo-v1.8.0.apk').stat().st_size / 1e6, 2)
prov = le(SOIL / 'dados' / 'provas.json')
F['provas'] = {k: (len(v) if isinstance(v, (list, dict)) else v) for k, v in prov.items()}
gr = (SOIL / 'android' / 'app' / 'build.gradle')
gr = gr if gr.exists() else SOIL / 'android' / 'app' / 'build.gradle.kts'
F['min_sdk'] = int(re.search(r'minSdk\s*=\s*(\d+)', gr.read_text(encoding='utf-8')).group(1))

# funções sob teste: linhas da primeira à última linha com defeito, por função
M = le(E / 'mutantes_todos.json')
lin = {}
for m in M:
    lin.setdefault(m['funcao'], set()).add(m['linha'])
F['linhas_com_defeito'] = sum(len(v) for v in lin.values())

# casos e valores por camada
F['U'] = {'arquivos': 0, 'testes': 0, 'por_arquivo': {}}
cob = le(E / 'base' / 'cobertura.json')
for n in cob['U']:
    t = (SOIL / 'tests' / 'js' / f'{n}.test.js').read_text(encoding='utf-8')
    q = len(re.findall(r'^\s*test\(', t, flags=re.M))
    F['U']['por_arquivo'][n] = q
    F['U']['arquivos'] += 1
    F['U']['testes'] += q
    F['U']['linhas'] = F['U'].get('linhas', 0) + len(t.splitlines())
F['P'] = {'conjuntos': {}}
for n in cob['P']:
    py = pickle.load(open(E / 'base' / f'{n}.pkl', 'rb'))
    F['P']['conjuntos'][n] = {'valores': folhas(py), 'funcoes': len(cob['P'][n])}
F['P']['valores'] = sum(v['valores'] for v in F['P']['conjuntos'].values() if v['funcoes'])
cl = le(E / 'entradas' / 'climas.json')
F['O'] = {'climas': len(cl) if isinstance(cl, list) else {k: len(v) for k, v in cl.items() if isinstance(v, (list, dict))}}
F['tempo_s'] = {c: round(sum(v for k, v in cob['tempo'].items() if k.startswith(c + ':')), 1) for c in 'UPLOD'}

# histórico
VERSAO = '7410687'


def commits(*resto):
    """Mensagens dos commits até a versão estudada (uma por commit, nunca por linha)."""
    return [c for c in sh('git', 'log', VERSAO, '-z', '--format=%B', *resto).split('\0') if c.strip()]


com = lambda cs: sum(bool(re.search(r'(?im)^co-authored-by:\s*claude', c)) for c in cs)
todos, do_app = commits(), commits('--no-merges', '--', 'SOIL')
assert len(todos) == int(sh('git', 'rev-list', '--count', VERSAO))
F['git'] = {'commits': len(todos), 'com_assistente': com(todos), 'commits_do_app': len(do_app), 'do_app_com_assistente': com(do_app),
            'app_desde': sh('git', 'log', '--reverse', '--format=%ad', '--date=short', '--', 'SOIL/web').splitlines()[0], 'versao': sh('git', 'log', '-1', '--format=%h %ad', '--date=short', VERSAO).strip()}
(A / 'a4_fatos.json').write_text(json.dumps(F, ensure_ascii=False, indent=1), encoding='utf-8')
print(json.dumps(F, ensure_ascii=False, indent=1)[:5200])
