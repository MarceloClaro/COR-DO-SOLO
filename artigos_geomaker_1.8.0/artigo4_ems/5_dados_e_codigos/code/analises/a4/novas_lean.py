"""Artigo 4: responde com o Lean as linhas que os defeitos mudaram e decide se a conta exata percebe cada um.

Primeiro 60 linhas sorteadas por defeito (basta uma divergência); quem não divergir recebe todas as linhas.
Uso: python3 novas_lean.py [amostra|resto]
"""
from caminhos import ANALISES  # noqa: E402
import json
import pickle
import random
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

MODO = sys.argv[1] if len(sys.argv) > 1 else 'amostra'
sys.argv = ['roda.py', '0']
A = Path(ANALISES + '/a4')
sys.path.insert(0, str(A))
import roda  # noqa: E402

cp = roda.cp
ARQ, RES = A / 'base' / 'novas_respostas.pkl', A / 'resultados' / 'lean_novas.json'
resp = pickle.load(open(ARQ, 'rb')) if ARQ.exists() else {}
dec = json.loads(RES.read_text()) if RES.exists() else {}
novas = {f.stem: pickle.load(open(f, 'rb')) for f in sorted((A / 'novas').glob('*.pkl'))}
print('defeitos com linhas novas:', len(novas), '| linhas:', sum(map(len, novas.values())), '| únicas:', len({l for v in novas.values() for l, _ in v}))


def julga():
    for k, v in novas.items():
        vis = [(l, x) for l, x in v if l in resp]
        ruim = next((l for l, x in vis if roda.julgar(l, x, resp[l])), None)
        if ruim:
            dec[k] = {'pego': True, 'por': ruim.split(';')[0], 'linha': ruim[:120], 'vistas': len(vis), 'novas': len(v)}
        elif len(vis) == len(v):
            dec[k] = {'pego': False, 'vistas': len(vis), 'novas': len(v)}


julga()
falta = {k: v for k, v in novas.items() if k not in dec}
rnd = random.Random(20261229)
pedir = set()
for k, v in falta.items():
    ls = [l for l, _ in v if l not in resp]
    pedir.update(ls if MODO == 'resto' else rnd.sample(ls, min(60, len(ls))))
pedir = sorted(pedir)
print('a decidir:', len(falta), '| linhas a pedir ao Lean:', len(pedir), flush=True)
t = time.time()
LOTE = 2400
for i in range(0, len(pedir), LOTE):
    bloco = pedir[i:i + LOTE]
    partes = [p for p in (bloco[j::4] for j in range(4)) if p]
    with ThreadPoolExecutor(4) as ex:
        rs = list(ex.map(lambda p: cp._lake('env', 'lean', '--run', 'Paridade.lean', entrada='\n'.join(p) + '\n').split('\n'), partes))
    for p, r in zip(partes, rs):
        assert len(r) >= len(p), (len(r), len(p))
        resp.update(zip(p, r))
    pickle.dump(resp, open(ARQ, 'wb'))
    julga()
    RES.write_text(json.dumps(dec, ensure_ascii=False, indent=1))
    print(f'{min(i + LOTE, len(pedir))}/{len(pedir)} linhas em {time.time() - t:.0f} s | decididos {len(dec)} | pegos {sum(d["pego"] for d in dec.values())}', flush=True)
RES.write_text(json.dumps(dec, ensure_ascii=False, indent=1))
print('decididos', len(dec), 'de', len(novas), '| pegos', sum(d['pego'] for d in dec.values()))
