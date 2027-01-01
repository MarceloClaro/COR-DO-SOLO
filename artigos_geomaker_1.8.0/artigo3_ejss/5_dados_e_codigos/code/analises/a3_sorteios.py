"""Artigo 3, passo 1b: previsões por perfil, fora da amostra, com vários sorteios do erro da câmera em cada sigma.

O a23_previsoes.py repete a configuração publicada, que usa um sorteio só. Aqui cada sigma tem VEZES sorteios independentes, para o
resultado não depender do acaso da simulação. Nenhum modelo novo: as árvores são as de a23_modelos.pkl (dez partes por levantamento) e os
pesos da Eq. 1 são refeitos em cada sorteio, como na configuração publicada.

Grava a3_sorteios/<sigma>_<v>.pkl (retoma de onde parou) e, no fim, a3_previsoes.pkl com os sorteios empilhados: as linhas 0..n-1 são os
perfis no sorteio 0, n..2n-1 os mesmos perfis no sorteio 1, e assim por diante. 'vezes' diz quantos são.
Uso: python3 a3_sorteios.py bdsolos.csv municipios.csv estados.csv processos
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import multiprocessing
import os
import pickle
import sys
from pathlib import Path

for v in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS'):
    os.environ[v] = '1'
import numpy as np  # noqa: E402

A = Path(ANALISES)
sys.path[:0] = [str(A), REPOSITORIO + '/SOIL/ferramentas', REPOSITORIO + '/SOIL']
import a3_extra as e  # noqa: E402
import gerar_referencia_solos as g  # noqa: E402
import modelo_solos  # noqa: E402

SIGMAS, VEZES, SEMENTE = [2.35, 4.0, 5.5, 7.5, 9.0], 10, 20261229
CASOS = [(True, True, 'cor'), (True, True, 'cor_textura'), (True, True, 'completo'), (True, False, 'cor'), (True, False, 'completo'),
         (False, True, 'cor'), (False, True, 'cor_textura'), (False, True, 'completo')]
PASTA = A / 'a3_sorteios'
G = {}


def abre(caminhos):
    b = e.carregar(caminhos)['B']
    G.update(b=b, modelos=pickle.load(open(A / 'a23_modelos.pkl', 'rb')), logs=g.logs_fora_da_amostra(b, b, g.cores_lidas(b, 4.0)))


def um_sorteio(caso):
    sigma, v = caso
    alvo = PASTA / f'{sigma}_{v}.pkl'
    if alvo.exists():
        return alvo.name
    b = G['b']
    leitura = g.ruido_da_camera(b.cor, b.neutra, sigma, np.random.default_rng([SEMENTE, int(100 * sigma), v]))
    logs = {**G['logs'], 'cor': g.logs_da_cor(b, leitura)}
    pesos = [g.ajustar_pesos(b, logs, np.flatnonzero(b.parte != f)) for f in range(g.PARTES)]
    arv, tudo = {}, {}
    for com_modelo, local, nome in CASOS:
        nomes = g.RESUMOS[nome]
        if com_modelo and (local, nome) not in arv:
            visivel = np.tile([float(x in nomes) for x in g.NOMES_EVIDENCIAS], (b.n, 1))
            x = modelo_solos.entradas(b, leitura, sigma, visivel, np.full(b.n, local), g.NOMES_EVIDENCIAS)
            arv[(local, nome)] = [m.predict_proba(x[b.parte == f]) for f, m in enumerate(G['modelos'])]
        p = np.zeros((b.n, len(g.CLASSES)))
        for f, m in enumerate(G['modelos']):
            te = np.flatnonzero(b.parte == f)
            p[te] = g.posteriori(logs, pesos[f], nomes, te, local)
            if com_modelo:
                p[te] = g.arvores.misturar(p[te], arv[(local, nome)][f], m.classes_)[0]
        tudo[(com_modelo, local, nome)] = p.astype(np.float32)
    # só as árvores, para a comparação dos modelos
    for nome in ('cor', 'cor_textura', 'completo'):
        p = np.zeros((b.n, len(g.CLASSES)))
        for f, m in enumerate(G['modelos']):
            p[np.ix_(np.flatnonzero(b.parte == f), m.classes_)] = arv[(True, nome)][f]
        tudo[('arvores', True, nome)] = p.astype(np.float32)
    parcial = alvo.with_suffix('.parcial')
    pickle.dump({'tudo': tudo, 'pesos': pesos}, open(parcial, 'wb'))
    parcial.rename(alvo)
    return alvo.name


def main():
    PASTA.mkdir(exist_ok=True)
    caminhos, processos = sys.argv[1:4], int(sys.argv[4])
    casos = [(s, v) for v in range(VEZES) for s in SIGMAS]
    with multiprocessing.Pool(processos, abre, (caminhos,)) as grupo:
        for nome in grupo.imap_unordered(um_sorteio, casos):
            print(nome, flush=True)
    D = pickle.load(open(A / 'a23_previsoes.pkl', 'rb'))
    n, V = len(D['classe']), VEZES
    S = {k: D[k] for k in ('biomas', 'classes', 'ordem', 'evidencias')} | {'vezes': V}
    for k in ('classe', 'registrada', 'lat', 'lon', 'bioma', 'parte', 'lev'):
        S[k] = np.tile(D[k], V)
    S['nivel'] = {k: np.tile(x, V) for k, x in D['nivel'].items()}
    S['medidas'] = {}
    for s in SIGMAS:
        partes = [pickle.load(open(PASTA / f'{s}_{v}.pkl', 'rb')) for v in range(V)]
        m = D['medidas'][s]
        S['medidas'][s] = {'tudo': {c: np.vstack([q['tudo'][c] for q in partes]) for c in partes[0]['tudo']}, 'pesos': [w for q in partes for w in q['pesos']],
                           'so_lugar': np.tile(m['so_lugar'], (V, 1)), 'geral': np.tile(m['geral'], (V, 1)), 'completos': np.concatenate([m['completos'] + n * v for v in range(V)])}
    pickle.dump(S, open(A / 'a3_previsoes.pkl', 'wb'))
    print('ok', n, V, {s: len(m['tudo']) for s, m in S['medidas'].items()})


if __name__ == '__main__':
    main()
