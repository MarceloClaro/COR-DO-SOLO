"""Artigos 2 e 3: o que acontece quando quem observa erra.

Repete os ajustes da validação cruzada publicada (mesma configuração, mesmas sementes, 10 partes por levantamento) e
troca, com probabilidade p, o nível observado: por um vizinho (textura, gradiente, profundidade, drenagem, cerosidade e
relevo, que têm ordem) ou por outra forma sorteada pela frequência (estrutura). Cor úmida com sigma 4,0 e lugar conhecido.
Uso: python3 a23_erro_observacao.py bdsolos.csv municipios.csv estados.csv
"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import json
import multiprocessing
import pickle
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, REPOSITORIO + '/SOIL/ferramentas')
sys.path.insert(0, REPOSITORIO + '/SOIL')
import gerar_referencia_solos as g  # noqa: E402
import modelo_solos  # noqa: E402

A = Path(ANALISES)
SIGMA, REPET, TAXAS = 4.0, 12, [0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6]
E = {}


def trocar(nivel, nome, n_niveis, p, rng):
    """Níveis observados com erro: cada resposta é trocada com probabilidade p."""
    x = nivel.copy()
    tem = np.flatnonzero((nivel >= 0) & (rng.random(len(nivel)) < p))
    if nome == 'estrutura':
        f = np.bincount(nivel[nivel >= 0], minlength=n_niveis).astype(float)
        for i in tem:
            q = f.copy()
            q[nivel[i]] = 0
            x[i] = rng.choice(n_niveis, p=q / q.sum())
        return x
    passo = np.where(rng.random(len(tem)) < 0.5, -1, 1)
    novo = nivel[tem] + passo
    novo = np.where(novo < 0, 1, np.where(novo >= n_niveis, n_niveis - 2, novo))
    x[tem] = novo
    return x


def prever(nomes, nivel):
    """Chance de cada classe, fora da amostra, com os níveis dados (perfis completos)."""
    b, linhas, k = E['b'], E['completos'], len(g.CLASSES)
    p = np.zeros((len(linhas), k))
    visivel = np.tile([float(e in nomes) for e in g.NOMES_EVIDENCIAS], (b.n, 1))
    guardado = b.nivel
    b.nivel = {**guardado, **nivel}
    x = modelo_solos.entradas(b, E['leitura'], SIGMA, visivel, np.full(b.n, True), g.NOMES_EVIDENCIAS)[linhas]
    b.nivel = guardado
    for parte, (pesos, modelo) in enumerate(zip(E['pesos'], E['modelos'])):
        nesta = np.flatnonzero(b.parte[linhas] == parte)
        s = pesos['cor'] * E['logs']['cor'][linhas[nesta]] + pesos['local'] * E['logs']['local'][linhas[nesta]]
        for nome in nomes:
            s = s + pesos[nome] * E['tabelas'][parte][nome][:, nivel.get(nome, guardado[nome])[linhas[nesta]]].T
        q = np.exp(s - s.max(1, keepdims=True))
        q /= q.sum(1, keepdims=True)
        p[nesta] = g.arvores.misturar(q, modelo.predict_proba(x[nesta]), modelo.classes_)[0]
    return p


def certo(p):
    c = E['b'].classe[E['completos']]
    ordem = np.stack([p[:, g.CLASSE_ORDEM == j].sum(1) for j in range(len(g.ORDENS))], 1)
    return (ordem.argmax(1) == g.CLASSE_ORDEM[c]), p.argmax(1) == c


def caso(c):
    """(tipo, observação, taxa, repetição) -> acerto da ordem e da classe por perfil."""
    tipo, nome, taxa, rep = c
    rng = np.random.default_rng([20261226, g.NOMES_EVIDENCIAS.index(nome) if nome else 9, int(100 * taxa), rep])
    b, n = E['b'], dict(g.EVIDENCIAS)
    if tipo == 'todas':
        nivel = {e: trocar(b.nivel[e], e, n[e], taxa, rng) for e in g.NOMES_EVIDENCIAS}
        nomes = g.NOMES_EVIDENCIAS
    else:
        nivel = {nome: trocar(b.nivel[nome], nome, n[nome], taxa, rng)}
        nomes = [nome] if tipo == 'sozinha' else g.NOMES_EVIDENCIAS
    o, k = certo(prever(nomes, nivel))
    return c, o.astype(np.int8), k.astype(np.int8)


def main():
    _, perfis = g.ler_perfis(sys.argv[1])
    g.localizar(perfis, sys.argv[2], sys.argv[3])
    for p, parte in zip(perfis, g.repartir([p['trab'] for p in perfis])):
        p['classe'], p['parte'] = g.rotulo(p), int(parte)
    dados = {h: g.montar_conjunto(perfis, h) for h in 'AB'}
    b = dados['B']
    guarda = A / 'a23_modelos.pkl'
    if guarda.exists():
        modelos = pickle.load(open(guarda, 'rb'))
    else:
        linhas = modelo_solos.linhas_de_treino(dados.values(), g.ruido_da_camera, g.NOMES_EVIDENCIAS)
        dentro = modelo_solos.classes_do_modelo(dados.values(), len(g.CLASSES))
        with multiprocessing.Pool(4) as grupo:
            modelos = grupo.starmap(modelo_solos.treinar, [(linhas, dentro, p) for p in range(g.PARTES)], chunksize=1)
        pickle.dump(modelos, open(guarda, 'wb'))
    leitura = g.cores_lidas(b, SIGMA)
    logs = g.logs_fora_da_amostra(b, b, leitura)
    pesos = [g.ajustar_pesos(b, logs, np.flatnonzero(b.parte != parte)) for parte in range(g.PARTES)]
    tabelas = []
    for parte in range(g.PARTES):
        quem = np.flatnonzero(b.parte != parte)
        tabelas.append({e: np.log(g.tabela_evidencia(g.contar(b.classe[quem], b.nivel[e][quem], n))) for e, n in g.EVIDENCIAS})
    completos = np.flatnonzero(np.all([b.nivel[e] >= 0 for e, _ in g.EVIDENCIAS], axis=0))
    E.update(b=b, modelos=modelos, leitura=leitura, logs=logs, pesos=pesos, tabelas=tabelas, completos=completos)
    # a conta sem erro tem de repetir a publicada
    d = pickle.load(open(A / 'a23_previsoes.pkl', 'rb'))['medidas'][SIGMA]['sub']
    for nomes, bits in (([], 0), (g.NOMES_EVIDENCIAS, 127), (['textura'], 1)):
        assert (certo(prever(nomes, {}))[0] == d[(True, True, bits)]['ordem']).all(), nomes
    casos = [('todas', None, t, r) for t in TAXAS for r in range(REPET if t else 1)]
    casos += [(tipo, e, t, r) for tipo in ('sozinha', 'com_as_outras') for e in g.NOMES_EVIDENCIAS for t in TAXAS
              for r in range(REPET if t else 1)]
    with multiprocessing.Pool(4) as grupo:   # os processos herdam E
        feito = grupo.map(caso, casos, chunksize=8)
    levs = {t: i for i, t in enumerate(sorted({p['trab'] for p in b.perfis}))}
    lev = np.array([levs[p['trab']] for p in b.perfis])[completos]
    unidades = np.unique(lev)
    onde = [np.flatnonzero(lev == u) for u in unidades]
    tam = np.array([len(o) for o in onde], float)
    rng = np.random.default_rng(20261226)
    sorteios = [rng.integers(0, len(unidades), len(unidades)) for _ in range(1000)]
    base = d[(True, True, 0)]['ordem'].astype(float)
    sem = {e: d[(True, True, 127 & ~(1 << i))]['ordem'].astype(float) for i, e in enumerate(g.NOMES_EVIDENCIAS)}
    soma = {}
    for (tipo, nome, taxa, _), o, k in feito:
        soma.setdefault((tipo, nome, taxa), []).append((o, k))
    saida = []
    for (tipo, nome, taxa), li in soma.items():
        o = np.mean([x[0] for x in li], 0)
        k = np.mean([x[1] for x in li], 0)
        ref = base if tipo != 'com_as_outras' else sem[nome]
        s = np.array([[o[q].sum(), (o - ref)[q].sum()] for q in onde])
        b_ = np.array([s[q].sum(0) / tam[q].sum() for q in sorteios]) * 100
        ic = np.percentile(b_, [2.5, 97.5], axis=0)
        saida.append({'tipo': tipo, 'observacao': nome, 'taxa': taxa, 'ordem': 100 * o.mean(), 'classe': 100 * k.mean(),
                      'ic_ordem': ic[:, 0].tolist(), 'ganho': 100 * (o - ref).mean(), 'ic_ganho': ic[:, 1].tolist()})
    json.dump(saida, open(A / 'a2_erro_observacao.json', 'w'), ensure_ascii=False, indent=1)
    for x in saida:
        print(x['tipo'], x['observacao'], x['taxa'], round(x['ordem'], 1), round(x['classe'], 1), 'ganho', round(x['ganho'], 1),
              np.round(x['ic_ganho'], 1).tolist())


if __name__ == '__main__':
    main()
