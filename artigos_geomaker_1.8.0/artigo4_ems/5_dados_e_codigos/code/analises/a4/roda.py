"""Artigo 4: planta um defeito de cada vez numa cópia de trabalho e anota quais camadas percebem.

Camadas: U testes de unidade; P gêmeo em Python; L conta exata (Lean); O programas independentes; D conferência no aparelho.
Cada camada só roda onde a cobertura medida diz que a função é executada. Linhas novas para o Lean ficam em novas/.
Uso: python3 roda.py k   (k de 0 a 3; pode ser interrompido e retomado)
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import math
import pickle
import random
import re
import subprocess
import sys
import time
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import conferir_provas as cp  # noqa: E402

A = Path(ANALISES + '/a4')
K = int(sys.argv[1])
RAIZ = A / 'trab' / f'w{K}' / 'SOIL'
SAIDA = A / 'resultados' / f'w{K}.jsonl'
NOVAS = A / 'novas'
for p in (SAIDA.parent, NOVAS):
    p.mkdir(exist_ok=True)
COB = json.loads((A / 'base' / 'cobertura.json').read_text())
TEMPO = COB['tempo']
LEAN = pickle.load(open(A / 'base' / 'lean.pkl', 'rb'))
O = json.loads((A / 'base' / 'O.json').read_text())
ENT = A / 'entradas'
GEMEO = {}
FOLGA_O = 0.002   # mm/dia; a maior diferença sem defeito é 0,0017


def node(args, limite, entrada=None):
    """(código, saída, segundos); código None = passou do tempo."""
    t = time.time()
    try:
        r = subprocess.run(['node', *args], cwd=RAIZ, input=entrada, capture_output=True, text=True, timeout=limite, check=False)
        return r.returncode, r.stdout, time.time() - t
    except subprocess.TimeoutExpired:
        return None, '', time.time() - t


def cobre(camada, funcao):
    return sorted((n for n, f in COB[camada].items() if funcao in f), key=lambda n: TEMPO[f'{camada}:{n}'])


def camada_u(funcao):
    for nome in cobre('U', funcao):
        cod, _, _ = node(['--test', f'tests/js/{nome}.test.js'], 5 * TEMPO[f'U:{nome}'] + 15)
        if cod != 0:
            return {'pego': True, 'por': nome, 'como': 'tempo' if cod is None else 'teste'}
    return {'pego': False}


def difere(js, py):
    """Como _diferencas dos testes do repositório, mas para na primeira diferença."""
    if isinstance(js, dict) and isinstance(py, dict):
        return js.keys() != py.keys() or any(difere(js[k], py[k]) for k in js)
    if isinstance(js, list) and isinstance(py, list):
        return len(js) != len(py) or any(difere(x, y) for x, y in zip(js, py))
    num = [isinstance(v, (int, float)) and not isinstance(v, bool) for v in (js, py)]
    if all(num):
        return not math.isclose(js, py, rel_tol=1e-9, abs_tol=1e-9)
    if js is None and num[1]:
        return math.isfinite(py)
    return not (type(js) is type(py) and js == py)


def difere_motor(py, js, tol=1e-6):
    """Como _comparar de tests/test_motor.py."""
    if isinstance(py, dict):
        return not isinstance(js, dict) or set(py) != set(js) or any(difere_motor(py[k], js[k]) for k in py)
    if isinstance(py, (list, tuple)):
        return not isinstance(js, list) or len(py) != len(js) or any(difere_motor(a, b) for a, b in zip(py, js))
    if py is None or isinstance(py, (bool, str)):
        return not (py == js and type(py) is type(js))
    return not isinstance(js, (int, float)) or abs(py - js) > max(tol, tol * abs(js))


def camada_p(funcao):
    for nome in cobre('P', funcao):
        if nome not in GEMEO:
            GEMEO[nome] = pickle.load(open(A / 'base' / f'{nome}.pkl', 'rb'))
        cod, txt, _ = node([f'tests/{nome}.js', str(ENT / f'{nome}.json')], 5 * TEMPO[f'P:{nome}'] + 15)
        if cod != 0:
            return {'pego': True, 'por': nome, 'como': 'tempo' if cod is None else 'quebra'}
        if txt == GEMEO[nome]['js']:
            continue
        js = json.loads(txt)
        if nome == 'paridade':
            ruim = any(difere_motor(e['res'], j['res']) or difere_motor(e['rec'], j['rec']) for e, j in zip(GEMEO[nome]['py'], js))
        else:
            ruim = difere(js, GEMEO[nome]['py'])
        if ruim:
            return {'pego': True, 'por': nome, 'como': 'valor'}
    return {'pego': False}


def vazio(valor):
    """Resposta sem número: o conferidor do repositório para com erro, e isso conta como defeito percebido."""
    lista = valor if isinstance(valor, list) else [valor]
    return any(v is None or isinstance(v, str) for v in lista)


def julgar(linha, valor, lean):
    """O mesmo critério de conferir_provas.comparar: True quando diverge."""
    if isinstance(valor, str):
        return valor != lean
    if vazio(valor):
        return True
    exatos = [Fraction(int(x), cp.ESCALA) for x in re.split('[,:]', lean)]
    conta = linha.split(';', 1)[0]
    if conta == 'baseAD':   # aqui o valor do app é um número, e não uma lista
        return not (exatos[0] > 0 and int(float(exatos[0]) ** 2.78474 * 1000 + 0.5) / 100 == valor)
    if conta == 'calagem' and valor == [0]:
        return exatos[0] > Fraction(5, 100)
    return len(exatos) != len(valor) or max(abs(Fraction(v) - e) for v, e in zip(valor, exatos)) > Fraction(1, 10 ** 9)


def camada_l(funcao, ident):
    contas = cobre('L', funcao)
    if not contas:
        return {'fora': True, 'pego': False}
    casos = [(c, r) for c, r in zip(LEAN['lista'], LEAN['js']) if c['conta'] in contas]
    entrada = [c for c, _ in casos] + ([{'conta': 'grade'}] if 'grade' in contas else [])
    cod, txt, _ = node(['tests/provas_paridade.js'], 60, json.dumps(entrada))
    if cod != 0:
        return {'pego': True, 'como': 'tempo' if cod is None else 'quebra'}
    js = json.loads(txt)
    if 'grade' in contas:
        g = js.pop()
        if g != LEAN['grade']:
            n = sum(a != b for a, b in zip(g, LEAN['grade'])) if len(g) == len(LEAN['grade']) else len(LEAN['grade'])
            return {'pego': True, 'como': 'valor', 'por': 'grade', 'texturas': n}
    novas = []
    for (c, antes), depois in zip(casos, js):
        if antes == depois:
            continue
        try:
            pares = cp.PARES[c['conta']](c, depois)
        except (TypeError, ValueError, KeyError, IndexError, OverflowError):
            return {'pego': True, 'como': 'quebra', 'por': c['conta']}
        for linha, valor in pares:
            if linha in LEAN['respostas']:
                if julgar(linha, valor, LEAN['respostas'][linha]):
                    return {'pego': True, 'como': 'valor', 'por': c['conta']}
            elif not isinstance(valor, str) and vazio(valor):
                return {'pego': True, 'como': 'quebra', 'por': c['conta']}
            else:
                novas.append((linha, valor))
    if novas:
        pickle.dump(novas, open(NOVAS / f'{ident}.pkl', 'wb'))
    return {'pego': None if novas else False, 'novas': len(novas)}


def camada_o(funcao):
    if funcao != 'et0Fao56':
        return {'fora': True, 'pego': False}
    cod, txt, _ = node(['tests/js/_camada_o.js', str(ENT / 'climas.json')], 20)
    if cod != 0:
        return {'pego': True, 'como': 'tempo' if cod is None else 'quebra'}
    app = json.loads(txt)
    if any(v is None for v in app):
        return {'pego': True, 'como': 'quebra'}
    maior = max(abs(a - b) for p in O['programas'].values() for a, b in zip(app, p['et0']))
    return {'pego': maior > FOLGA_O, 'maior': round(maior, 5)}


def camada_d(funcao):
    if not cobre('D', funcao):
        return {'fora': True, 'pego': False}
    cod, txt, _ = node(['tests/js/_camada_d.js'], 40)
    if cod != 0:
        return {'pego': True, 'como': 'tempo' if cod is None else 'quebra', 'laudos': 12}
    r = json.loads(txt)
    quebra, falha = [x for x in r if 'erro' in x], [x for x in r if x.get('falhas')]
    ids = sorted({i for x in falha for i in x['falhas']})
    return {'pego': bool(quebra or falha), 'como': 'quebra' if quebra and not falha else 'valor', 'laudos': len(quebra) + len(falha),
            'quebras': len(quebra), 'contas': ids, 'n': [x.get('n') for x in r], 'situacao': [x.get('situacao') for x in r]}


def main():
    todos = json.loads((A / 'mutantes_todos.json').read_text())
    random.Random(20261226).shuffle(todos)
    feitos = {json.loads(x)['id'] for x in SAIDA.read_text().splitlines()} if SAIDA.exists() else set()
    originais = {a: (RAIZ / 'web' / a).read_text(encoding='utf-8') for a in {m['arquivo'] for m in todos}}
    for a, txt in originais.items():   # a cópia tem de estar limpa antes de começar
        assert txt == (Path(REPOSITORIO + '/SOIL/web') / a).read_text(encoding='utf-8'), a
    with open(SAIDA, 'a', encoding='utf-8') as fh:
        for m in todos[K::4]:
            if m['id'] in feitos:
                continue
            fonte, alvo = originais[m['arquivo']], RAIZ / 'web' / m['arquivo']
            assert fonte[m['ini']:m['fim']] == m['velho'], m
            t = time.time()
            try:
                alvo.write_text(fonte[:m['ini']] + m['novo'] + fonte[m['fim']:], encoding='utf-8')
                r = {'id': m['id'], 'funcao': m['funcao'], 'operador': m['operador'], 'L': camada_l(m['funcao'], m['id']), 'P': camada_p(m['funcao']),
                     'O': camada_o(m['funcao']), 'D': camada_d(m['funcao']), 'U': camada_u(m['funcao'])}
            finally:
                alvo.write_text(fonte, encoding='utf-8')
            r['s'] = round(time.time() - t, 1)
            fh.write(json.dumps(r, ensure_ascii=False) + '\n')
            fh.flush()


if __name__ == '__main__':
    main()
