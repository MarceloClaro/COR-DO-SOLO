"""Artigo 4: testes de integração do repositório só nos defeitos que escaparam das camadas U, P, L, O e D.

Uso: python3 camada_i.py k n   (parte k de n; pode ser interrompido e retomado). Fora: laudo_memorial, tela_memorial e
verificacao, que testam a própria camada D, e os que não executam a função alterada.
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import glob
import json
import subprocess
import sys
import time
from pathlib import Path

A = Path(ANALISES + '/a4')
K, N = int(sys.argv[1]), int(sys.argv[2])
RAIZ = A / 'trab' / f'w{K}' / 'SOIL'
SAIDA = A / 'resultados' / f'i{K}.jsonl'
FORA = {'laudo_memorial', 'tela_memorial', 'verificacao'}
COB = json.loads((A / 'base' / 'cobertura.json').read_text())
TEMPO = COB['tempo']


def sobreviventes():
    nov = {int(k): v for k, v in json.loads((A / 'resultados' / 'lean_novas.json').read_text()).items()}
    out = []
    for f in sorted(glob.glob(str(A / 'resultados' / 'w*.jsonl'))):
        for x in open(f, encoding='utf-8'):
            z = json.loads(x)
            lean = z['L'].get('pego')
            if lean is None and z['id'] in nov:
                lean = nov[z['id']]['pego']
            if not (lean or z['U'].get('pego') or z['P'].get('pego') or z['O'].get('pego') or z['D'].get('pego')):
                out.append(z['id'])
    return sorted(out)


def main():
    todos = {m['id']: m for m in json.loads((A / 'mutantes_todos.json').read_text())}
    lista = sobreviventes()
    feitos = {json.loads(x)['id'] for x in SAIDA.read_text().splitlines()} if SAIDA.exists() else set()
    print(len(lista), 'sobreviventes', flush=True)
    with open(SAIDA, 'a', encoding='utf-8') as fh:
        for i in lista[K::N]:
            if i in feitos:
                continue
            m = todos[i]
            alvo = RAIZ / 'web' / m['arquivo']
            fonte = (Path(REPOSITORIO + '/SOIL/web') / m['arquivo']).read_text(encoding='utf-8')
            assert alvo.read_text(encoding='utf-8') == fonte and fonte[m['ini']:m['fim']] == m['velho'], m
            testes = sorted((n for n, f in COB['I'].items() if m['funcao'] in f and n not in FORA), key=lambda n: TEMPO[f'I:{n}'])
            t, r = time.time(), {'id': i, 'funcao': m['funcao'], 'operador': m['operador'], 'testes': len(testes), 'pego': False}
            try:
                alvo.write_text(fonte[:m['ini']] + m['novo'] + fonte[m['fim']:], encoding='utf-8')
                for nome in testes:
                    try:
                        p = subprocess.run(['node', '--test', f'tests/js/{nome}.test.js'], cwd=RAIZ, capture_output=True, text=True, timeout=5 * TEMPO[f'I:{nome}'] + 30, check=False)
                        ruim, como = p.returncode != 0, 'teste'
                    except subprocess.TimeoutExpired:
                        ruim, como = True, 'tempo'
                    if ruim:
                        r.update(pego=True, por=nome, como=como)
                        break
            finally:
                alvo.write_text(fonte, encoding='utf-8')
            r['s'] = round(time.time() - t, 1)
            fh.write(json.dumps(r, ensure_ascii=False) + '\n')
            fh.flush()
    print('fim', K, flush=True)


if __name__ == '__main__':
    main()
