"""Artigos 2 e 3, passo 1: previsões por perfil, fora da amostra, com a configuração publicada no repositório.

Repete a validação cruzada de SOIL/ferramentas/gerar_referencia_solos.py (10 partes, por levantamento, mesmas sementes)
e guarda, por perfil, o que o gerador só publica somado. Confere que os totais batem com dados/referencia_solos.json.
Uso: python3 a23_previsoes.py bdsolos.csv municipios.csv estados.csv saida.pkl
"""
from caminhos import REPOSITORIO  # noqa: E402
import json
import multiprocessing
import pickle
import sys

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
sys.path.insert(0, REPOSITORIO + '/SOIL')
import gerar_referencia_solos as g  # noqa: E402
import modelo_solos  # noqa: E402

REF = json.load(open(REPOSITORIO + '/SOIL/dados/referencia_solos.json', encoding='utf-8'))


def resumo(p, classe):
    """Por perfil: acerto da 1a classe, das 3 primeiras e da ordem, probabilidade da certa e da maior."""
    um, pos = np.arange(len(classe)), np.argsort(-p, 1, kind='stable')
    por_ordem = np.stack([p[:, g.CLASSE_ORDEM == j].sum(1) for j in range(len(g.ORDENS))], 1)
    return {'top1': pos[:, 0] == classe, 'top3': (pos[:, :3] == classe[:, None]).any(1),
            'ordem': por_ordem.argmax(1) == g.CLASSE_ORDEM[classe], 'p_certa': p[um, classe].astype(np.float32),
            'p_max': p.max(1).astype(np.float32)}


def medir(caso):
    dados, base, sigma, modelos = caso
    leitura = g.cores_lidas(dados, sigma)
    logs, tudo = g.logs_fora_da_amostra(dados, base, leitura), np.arange(dados.n)
    por_parte = [g.ajustar_pesos(dados, logs, np.flatnonzero(dados.parte != parte)) for parte in range(g.PARTES)]
    completos = np.flatnonzero(np.all([dados.nivel[e] >= 0 for e, _ in g.EVIDENCIAS], axis=0))

    def prever(nomes, linhas, local, com_modelo):
        p = np.zeros((len(linhas), len(g.CLASSES)))
        visivel = np.tile([float(e in nomes) for e in g.NOMES_EVIDENCIAS], (dados.n, 1))
        x = modelo_solos.entradas(dados, leitura, sigma, visivel, np.full(dados.n, local), g.NOMES_EVIDENCIAS)[linhas]
        for parte, (pesos, modelo) in enumerate(zip(por_parte, modelos)):
            nesta = np.flatnonzero(dados.parte[linhas] == parte)
            p[nesta] = g.posteriori(logs, pesos, nomes, linhas[nesta], local)
            if com_modelo and len(nesta):
                p[nesta] = g.arvores.misturar(p[nesta], modelo.predict_proba(x[nesta]), modelo.classes_)[0]
        return p

    r = {'completos': completos, 'pesos': por_parte, 'leitura': leitura, 'sub': {}, 'tudo': {}}
    for com_modelo in (True, False):
        for local in (True, False):
            for bits in range(2 ** len(g.EVIDENCIAS)):
                nomes = [e for i, e in enumerate(g.NOMES_EVIDENCIAS) if bits >> i & 1]
                r['sub'][(com_modelo, local, bits)] = resumo(prever(nomes, completos, local, com_modelo),
                                                             dados.classe[completos])
            for nome, nomes in g.RESUMOS.items():
                r['tudo'][(com_modelo, local, nome)] = prever(nomes, tudo, local, com_modelo).astype(np.float32)
    # só a cor (sem lugar) e só o lugar (sem cor): referências simples
    so_lugar = np.exp(logs['local'] - logs['local'].max(1, keepdims=True))
    r['so_lugar'] = (so_lugar / so_lugar.sum(1, keepdims=True)).astype(np.float32)
    g0 = np.exp(logs['geral'] - logs['geral'].max(1, keepdims=True))
    r['geral'] = (g0 / g0.sum(1, keepdims=True)).astype(np.float32)
    return r


def main():
    bdsolos, municipios, estados, saida = sys.argv[1:5]
    _, perfis = g.ler_perfis(bdsolos)
    g.localizar(perfis, municipios, estados)
    for p, parte in zip(perfis, g.repartir([p['trab'] for p in perfis])):
        p['classe'], p['parte'] = g.rotulo(p), int(parte)
    dados = {h: g.montar_conjunto(perfis, h) for h in 'AB'}
    b = dados['B']
    linhas = modelo_solos.linhas_de_treino(dados.values(), g.ruido_da_camera, g.NOMES_EVIDENCIAS)
    dentro = modelo_solos.classes_do_modelo(dados.values(), len(g.CLASSES))
    with multiprocessing.Pool(4) as grupo:
        modelos = grupo.starmap(modelo_solos.treinar, [(linhas, dentro, p) for p in range(g.PARTES)], chunksize=1)
        casos = [2.35, 4.0, 5.5, 7.5, 9.0]
        medidas = dict(zip(casos, grupo.map(medir, [(b, b, s, modelos) for s in casos], chunksize=1)))
    levs = {t: i for i, t in enumerate(sorted({p['trab'] for p in b.perfis}))}
    guardar = {
        'classe': b.classe, 'registrada': b.registrada, 'cor': b.cor, 'neutra': b.neutra, 'nivel': b.nivel,
        'lat': b.lat, 'lon': b.lon, 'bioma': b.bioma, 'biomas': b.biomas, 'parte': b.parte,
        'lev': np.array([levs[p['trab']] for p in b.perfis]), 'classes': g.CLASSES, 'ordem': g.ORDEM,
        'evidencias': g.NOMES_EVIDENCIAS, 'medidas': medidas}
    for i, s in enumerate(casos):
        r, ref = medidas[s], REF['desempenho']['B']
        for local, tab in ((True, 'com_local'), (False, 'sem_local')):
            for bits in range(128):
                m = r['sub'][(True, local, bits)]
                feito = [round(1000 * float(m[k].mean())) for k in ('top1', 'top3', 'ordem')]
                assert feito == ref[tab][i][bits][:3], (s, local, bits, feito, ref[tab][i][bits])
        for nome in g.RESUMOS:
            m = g.acertos(r['tudo'][(True, True, nome)].astype(float), b.classe)
            assert abs(m['top1'] - ref['resumo'][str(s)][nome]['top1']) < 6e-4, (s, nome, m['top1'])
    pickle.dump(guardar, open(saida, 'wb'))
    print('ok: 1.280 combinações e 15 resumos iguais aos publicados', b.n, len(medidas[4.0]['completos']))


if __name__ == '__main__':
    main()
