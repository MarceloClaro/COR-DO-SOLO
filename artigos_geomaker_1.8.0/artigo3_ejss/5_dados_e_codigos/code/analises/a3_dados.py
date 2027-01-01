"""Artigo 3: contagens que descrevem a amostra (funil, coordenada própria ou do município, estados, horizontes, segunda cor).

Uso: python3 a3_dados.py bdsolos.csv municipios.csv estados.csv
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import collections
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
import gerar_referencia_solos as g  # noqa: E402

A = Path(ANALISES)
bdsolos, municipios, estados = sys.argv[1:4]
saida = g.ler_perfis(bdsolos)
total, perfis = saida
R = {'ler_perfis': total if isinstance(total, (int, float)) else str(total)[:200], 'perfis_lidos': len(perfis)}
propria = [p['lat'] is not None for p in perfis]
g.localizar(perfis, municipios, estados)
for p, q in zip(perfis, propria):
    p['classe'], p['parte'], p['propria'] = g.rotulo(p), 0, q
R['com_ordem'] = sum(bool(p['ordem']) for p in perfis)
R['com_classe'] = sum(bool(p['classe']) for p in perfis)
R['com_cor_umida_50'] = sum(bool(g.horizonte_em(p, 50)) for p in perfis)
b = g.montar_conjunto(perfis, 'B')
esc = b.perfis
R['usados'] = b.n
R['coordenada_propria'] = sum(p['propria'] for p in esc)
R['pelo_municipio'] = sum((not p['propria']) and p['lat'] is not None for p in esc)
R['sem_lugar'] = sum(p['lat'] is None for p in esc)
R['levantamentos'] = len({p['trab'] for p in esc})
R['campos_do_perfil'] = sorted(esc[0])
uf = collections.Counter(p.get('uf') for p in esc)
R['estados'] = len([u for u in uf if u])
R['por_estado'] = dict(uf.most_common())
fund = [g.horizonte_em(p, 50) for p in esc]
R['amostra_contem_50cm'] = sum(x['de'] <= 50 < x['ate'] for x in fund)
R['com_todas_as_respostas'] = int(np.all([b.nivel[e] >= 0 for e, _ in g.EVIDENCIAS], axis=0).sum())
R['cores_distintas'] = len({tuple(c) for c in b.cor.tolist()})
R['cor_media_hvc'] = b.cor.mean(0).round(2).tolist()
R['matiz_pct'] = {'2.5YR ou mais vermelho': 100 * float((b.cor[:, 0] <= 2.5).mean()), '7.5YR ou mais amarelo': 100 * float((b.cor[:, 0] >= 7.5).mean())}
R['niveis'] = {e: np.bincount(b.nivel[e][b.nivel[e] >= 0], minlength=k).tolist() for e, k in g.EVIDENCIAS}
R['nomes_dos_niveis'] = {e: g.NIVEIS.get(e) for e, _ in g.EVIDENCIAS} if isinstance(g.NIVEIS, dict) else None
json.dump(R, open(A / 'a3_dados.json', 'w'), ensure_ascii=False, indent=1, default=str)
print(json.dumps({k: v for k, v in R.items() if k not in ('por_estado',)}, ensure_ascii=False, indent=0, default=str)[:3500])
print(list(uf.most_common())[:30])
