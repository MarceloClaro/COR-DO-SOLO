"""Artigo 4, complementos: erros em comum entre camadas (à moda de Knight e Leveson), número de camadas que viram cada defeito, custo por
defeito e quem viu os defeitos que mudam número. Importa as matrizes de a4_analise. Uso: python3 a4_extra.py [-v]"""
import collections
import itertools
import json
import sys

import numpy as np

args, sys.argv = sys.argv[1:], sys.argv[:1]
import a4_analise as a4  # noqa: E402

X, S, FS, fun, ALTO, EF, U5 = a4.X, a4.S, a4.FS, a4.fun, a4.ALTO, a4.EF, a4.U5
mudo = ~ALTO
R = {}

# ---- perdas em comum: entre os defeitos silenciosos ao alcance das duas camadas, quantos as duas perdem e quantos se esperaria
R['perdas'] = {}
R['perdas_numero'] = {}
for nome, filtro in (('perdas', mudo), ('perdas_numero', mudo & (EF == 'numero'))):
  for a, b in itertools.combinations(a4.CAMADAS, 2):
    q = S[a] & S[b] & filtro
    n = int(q.sum())
    pa, pb = (~X[a] & q), (~X[b] & q)
    obs = int((pa & pb).sum())
    esp = pa.sum() * pb.sum() / n
    dentro = sum((pa & (fun == f)).sum() * (pb & (fun == f)).sum() / (q & (fun == f)).sum() for f in FS if (q & (fun == f)).any())
    raz = []
    for s in a4.sorteio:
        na = nb = no = nn = 0.0
        for f in s:
            m = fun == FS[f]
            na += (pa & m).sum()
            nb += (pb & m).sum()
            no += (pa & pb & m).sum()
            nn += (q & m).sum()
        if na and nb and len(raz) < 1000:
            raz.append(no * nn / (na * nb))
        if len(raz) >= 1000:
            break
    R[nome][a + b] = {'n': n, 'perde_a': int(pa.sum()), 'perde_b': int(pb.sum()), 'as_duas': obs, 'esperado': round(float(esp), 1), 'esperado_dentro_da_funcao': round(float(dentro), 1),
                          'razao': round(float(obs / esp), 2) if esp else None, 'ic_razao': [round(float(x), 2) for x in np.percentile(raz, [2.5, 97.5])] if raz else None}

# ---- quantas camadas viram cada defeito
k = sum(X[c].astype(int) for c in a4.CAMADAS)
R['quantas'] = {str(i): int((k == i).sum()) for i in range(6)}
R['quantas_mudos'] = {str(i): int(((k == i) & mudo).sum()) for i in range(6)}

# ---- defeitos que mudam número no app: quem viu e o que sobra sem cada camada
num = EF == 'numero'
R['numero'] = {'n': int(num.sum()), **{c: int((X[c] & num).sum()) for c in a4.CAMADAS}, 'so_ela': {c: int((X[c] & num & ~np.any([X[o] for o in a4.CAMADAS if o != c], 0)).sum()) for c in a4.CAMADAS},
               'alcance': {c: int((S[c] & num).sum()) for c in a4.CAMADAS}}

# ---- cobertura não basta: funções executadas pela camada e ainda assim defeito perdido
R['executado_e_perdido'] = {c: {'n': int((S[c] & ~X[c]).sum()), 'muda_numero': int((S[c] & ~X[c] & num).sum())} for c in a4.CAMADAS}
R['fora_do_alcance'] = {c: int((~S[c]).sum()) for c in a4.CAMADAS}

# ---- o que só a conta exata e só o programa publicado viram, por função e operador
for c in ('L', 'O', 'U', 'P'):
    so = X[c] & ~np.any([X[o] for o in a4.CAMADAS if o != c], 0)
    R[f'so_{c}'] = {'funcoes': dict(collections.Counter(fun[so].tolist()).most_common()), 'operadores': dict(collections.Counter(a4.ope[so].tolist()).most_common()), 'mudam_numero': int((so & num).sum()),
                    'mudos': int((so & mudo).sum())}
(a4.A / 'a4_extra.json').write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding='utf-8')
if '-v' in args:
    for c, v in R.items():
        print(c, json.dumps(v, ensure_ascii=False))
