"""Artigo 2: as conclusões dependem do sorteio do erro da cor? Repete as 128 combinações de observações com dez sorteios (sigma 4,0).

Mesmos modelos e mesmas partes da análise principal; os pesos são refeitos em cada sorteio. Guarda a2_sorteios/<v>.pkl (retoma de onde parou).
Uso: python3 a2_sorteios.py bdsolos.csv municipios.csv estados.csv processos
"""
from caminhos import ANALISES  # noqa: E402
import multiprocessing
import pickle
import sys
from pathlib import Path

A = Path(ANALISES)
sys.path[:0] = [str(A)]
import a3_sorteios as s3  # noqa: E402  (fixa um núcleo por processo e carrega os dados)
import numpy as np  # noqa: E402

g, modelo_solos, G = s3.g, s3.modelo_solos, s3.G
SIGMA, PASTA = 4.0, A / 'a2_sorteios'


def resumo(p, classe):
    um, pos = np.arange(len(classe)), np.argsort(-p, 1, kind='stable')
    por_ordem = np.stack([p[:, g.CLASSE_ORDEM == j].sum(1) for j in range(len(g.ORDENS))], 1)
    return {'top1': pos[:, 0] == classe, 'top3': (pos[:, :3] == classe[:, None]).any(1), 'ordem': por_ordem.argmax(1) == g.CLASSE_ORDEM[classe], 'p_certa': p[um, classe].astype(np.float32)}


def um(v):
    alvo = PASTA / f'{v}.pkl'
    if alvo.exists():
        return v
    b = G['b']
    leitura = g.ruido_da_camera(b.cor, b.neutra, SIGMA, np.random.default_rng([s3.SEMENTE, int(100 * SIGMA), v]))
    logs = {**G['logs'], 'cor': g.logs_da_cor(b, leitura)}
    pesos = [g.ajustar_pesos(b, logs, np.flatnonzero(b.parte != f)) for f in range(g.PARTES)]
    linhas = np.flatnonzero(np.all([b.nivel[e] >= 0 for e, _ in g.EVIDENCIAS], axis=0))
    partes = [np.flatnonzero(b.parte[linhas] == f) for f in range(g.PARTES)]
    sub = {}
    for bits in range(2 ** len(g.EVIDENCIAS)):
        nomes = [e for i, e in enumerate(g.NOMES_EVIDENCIAS) if bits >> i & 1]
        visivel = np.tile([float(e in nomes) for e in g.NOMES_EVIDENCIAS], (b.n, 1))
        x = modelo_solos.entradas(b, leitura, SIGMA, visivel, np.full(b.n, True), g.NOMES_EVIDENCIAS)[linhas]
        p = np.zeros((len(linhas), len(g.CLASSES)))
        for f, m in enumerate(G['modelos']):
            p[partes[f]] = g.arvores.misturar(g.posteriori(logs, pesos[f], nomes, linhas[partes[f]], True), m.predict_proba(x[partes[f]]), m.classes_)[0]
        sub[(True, True, bits)] = resumo(p, b.classe[linhas])
    parcial = alvo.with_suffix('.parcial')
    pickle.dump(sub, open(parcial, 'wb'))
    parcial.rename(alvo)
    return v


if __name__ == '__main__':
    PASTA.mkdir(exist_ok=True)
    with multiprocessing.Pool(int(sys.argv[4]), s3.abre, (sys.argv[1:4],)) as grupo:
        for v in grupo.imap_unordered(um, range(s3.VEZES), chunksize=1):
            print('feito', v, flush=True)
