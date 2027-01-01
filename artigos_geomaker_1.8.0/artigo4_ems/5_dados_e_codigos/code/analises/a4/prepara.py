"""Artigo 4: prepara o experimento dos defeitos plantados, sem tocar no repositório.

1. quatro cópias de trabalho e uma instrumentada (cobertura) de SOIL/{web,dados,tests};
2. as entradas fixas de cada camada e as respostas certas: L (Lean), P (gêmeo em Python), O (RefET e pyfao56);
3. quais testes, contas e cenários executam cada uma das 26 funções (cobertura medida, não suposta).
Uso: python3 prepara.py [copias|lean|gemeo|cobertura]
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import os
import pickle
import re
import shutil
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SOIL = Path(REPOSITORIO + '/SOIL')
A = Path(ANALISES + '/a4')
TRAB, BASE, ENT = A / 'trab', A / 'base', A / 'entradas'
FUNCOES = json.loads((A / 'ferr' / 'funcoes.json').read_text())
UNITARIOS = ['agua', 'agro', 'ajuste_et0', 'criterios', 'motor', 'modelo_solos', 'cruzamentos', 'agro_bases', 'calibracao',
             'hortalicas', 'classificacao']
GEMEOS = ['agua_paridade', 'agro_paridade', 'cruzamentos_paridade', 'hortalicas_paridade', 'paridade']
sys.path[:0] = [str(SOIL / 'ferramentas'), str(SOIL), str(SOIL / 'tests')]


def copias():
    for nome in ['w0', 'w1', 'w2', 'w3', 'cob']:
        raiz = TRAB / nome / 'SOIL'
        if raiz.exists():
            shutil.rmtree(raiz)
        for pasta in ('web', 'dados', 'tests'):
            shutil.copytree(SOIL / pasta, raiz / pasta, ignore=shutil.ignore_patterns('__pycache__'))
        shutil.copy(A / 'camada_d.js', raiz / 'tests' / 'js' / '_camada_d.js')
        shutil.copy(A / 'camada_o.js', raiz / 'tests' / 'js' / '_camada_o.js')
    # cópia instrumentada: cada função avisa quando é executada
    web = TRAB / 'cob' / 'SOIL' / 'web'
    for arq, nomes in FUNCOES.items():
        txt = (web / arq).read_text(encoding='utf-8')
        for n in nomes:
            txt, k = re.subn(rf'^(  function {n}\([^)]*\) \{{)', rf'\1 (globalThis.__cob = globalThis.__cob || new Set()).add("{n}");', txt, flags=re.M)
            assert k == 1, (arq, n, k)
        (web / arq).write_text(txt, encoding='utf-8')
    (TRAB / 'cob' / 'cob.js').write_text(
        'process.on("exit", () => { if (globalThis.__cob && process.env.COB) require("fs").appendFileSync(process.env.COB, [...globalThis.__cob].join("\\n") + "\\n"); });\n')
    print('copias prontas')


def lean():
    import conferir_provas as cp
    BASE.mkdir(exist_ok=True)
    tab = json.loads((SOIL / 'dados' / 'agua.json').read_text(encoding='utf-8'))
    serie, *limiares = cp._node([{'conta': 'serie'}, *({'conta': 'limiar', 'composicao': c} for c in cp.COMPOSICOES)])
    lista = cp.casos(serie, tab, [x[3] for x in limiares])
    (ENT / 'lean.json').write_text(json.dumps(lista))
    t = time.time()
    js = cp._node(lista)
    grade = cp._node([{'conta': 'grade'}])[0]
    t_js = time.time() - t
    linhas = [linha for c, r in zip(lista, js) for linha, _ in cp.PARES[c['conta']](c, r)]
    unicas = sorted(set(linhas))
    partes = [unicas[i::4] for i in range(4)]
    t = time.time()
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(lambda p: cp._lake('env', 'lean', '--run', 'Paridade.lean', entrada='\n'.join(p) + '\n').split('\n'), partes))
    respostas = {l: r for p, rr in zip(partes, res) for l, r in zip(p, rr)}
    t_lean = time.time() - t
    grade_lean = cp._lake('env', 'lean', '--run', 'Paridade.lean', entrada='grade;1000\n').strip()
    assert grade == grade_lean and len(grade) == 501501
    pickle.dump({'lista': lista, 'js': js, 'grade': grade, 'respostas': respostas}, open(BASE / 'lean.pkl', 'wb'))
    print('lean', len(linhas), 'linhas,', len(unicas), 'únicas; JS', round(t_js, 1), 's; Lean (4 processos)', round(t_lean, 1), 's')


def gemeo():
    """Respostas do gêmeo em Python para as entradas gravadas (as mesmas do teste do repositório)."""
    import numpy as np
    import test_agro
    import test_agua
    import test_cruzamentos
    import test_hortalicas
    import test_motor
    BASE.mkdir(exist_ok=True)
    mods = {'agua_paridade': test_agua, 'agro_paridade': test_agro, 'cruzamentos_paridade': test_cruzamentos, 'hortalicas_paridade': test_hortalicas}
    for nome, m in mods.items():
        entrada = json.loads((ENT / f'{nome}.json').read_text(encoding='utf-8'))
        py = json.loads(json.dumps(m._python(entrada), ensure_ascii=False))
        r = subprocess.run(['node', f'tests/{nome}.js', str(ENT / f'{nome}.json')], cwd=SOIL, capture_output=True, text=True, check=True)
        dif = test_agro._diferencas(json.loads(r.stdout), py)
        assert not dif, dif[:3]
        pickle.dump({'py': py, 'js': r.stdout}, open(BASE / f'{nome}.pkl', 'wb'))
        print(nome, 'igual ao gêmeo;', len(r.stdout), 'bytes')
    modelo, esperado = test_motor._modelo_aleatorio(), []
    for c in test_motor._casos():
        op = c['opcoes']
        res = test_motor.analisar_pixels(c['img'], **op)
        rec = test_motor.recomendar(res, c['cultura'], c.get('analise'))
        x = test_motor.extrair_caracteristicas(c['img'], op['area'], op.get('ref_branco'), op['umidade'], op.get('luz'))
        esperado.append({'res': res, 'rec': rec, 'caracteristicas': [float(v) for v in np.asarray(x).ravel()], 'mlp': test_motor.prever_mlp(modelo, x)})
    r = subprocess.run(['node', 'tests/paridade.js', str(ENT / 'paridade.json')], cwd=SOIL, capture_output=True, text=True, check=True)
    for e, js in zip(esperado, json.loads(r.stdout)):
        test_motor._comparar(e['res'], js['res'], 'res', 1e-6)
        test_motor._comparar(e['rec'], js['rec'], 'rec', 1e-6)
    pickle.dump({'py': esperado, 'js': r.stdout}, open(BASE / 'paridade.pkl', 'wb'))
    print('motor igual ao gêmeo')


def cobertura():
    raiz = TRAB / 'cob' / 'SOIL'
    lista = pickle.load(open(BASE / 'lean.pkl', 'rb'))['lista']
    saida = {'U': {}, 'P': {}, 'L': {}, 'D': {}, 'tempo': {}}

    def medir(rot, cmd, entrada=None):
        arq = A / 'cob_tmp' / f'{rot}.txt'
        arq.parent.mkdir(exist_ok=True)
        arq.unlink(missing_ok=True)
        env = {**os.environ, 'NODE_OPTIONS': f'--require={TRAB / "cob" / "cob.js"}', 'COB': str(arq)}
        t = time.time()
        r = subprocess.run(cmd, cwd=raiz, env=env, input=entrada, capture_output=True, text=True, check=False)
        assert r.returncode == 0, (rot, r.stderr[-800:], r.stdout[-800:])
        return sorted(set(arq.read_text().split())) if arq.exists() else [], round(time.time() - t, 2)
    tarefas = [('U', f, ['node', '--test', f'tests/js/{f}.test.js'], None) for f in UNITARIOS]
    tarefas += [('P', f, ['node', f'tests/{f}.js', str(ENT / f'{f}.json')], None) for f in GEMEOS]
    contas = sorted({c['conta'] for c in lista})
    tarefas += [('L', c, ['node', 'tests/provas_paridade.js'], json.dumps([x for x in lista if x['conta'] == c])) for c in contas]
    tarefas += [('L', 'grade', ['node', 'tests/provas_paridade.js'], '[{"conta":"grade"}]'), ('D', 'cenarios', ['node', 'tests/js/_camada_d.js'], None)]
    with ThreadPoolExecutor(4) as ex:
        for (camada, nome, *_), (fs, t) in zip(tarefas, ex.map(lambda x: medir(f'{x[0]}_{x[1]}', x[2], x[3]), tarefas)):
            saida[camada][nome] = fs
            saida['tempo'][f'{camada}:{nome}'] = t
    (BASE / 'cobertura.json').write_text(json.dumps(saida, ensure_ascii=False, indent=1))
    todas = [f for v in FUNCOES.values() for f in v]
    for camada in 'UPLD':
        print(camada, 'sem cobertura:', [f for f in todas if not any(f in v for v in saida[camada].values())])
    print(saida['tempo'])


if __name__ == '__main__':
    for passo in sys.argv[1:] or ['copias', 'lean', 'gemeo', 'cobertura']:
        globals()[passo]()
