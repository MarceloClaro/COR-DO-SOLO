"""Modelo treinado da classe do solo (dados/modelo_solos.json), lido sem scikit-learn e espelhado em web/motor.js.

São árvores de decisão com reforço de gradiente (docs/CLASSIFICACAO_ESPEC.md, seção 4a). Cada nó ocupa 3 bytes: a
informação testada, com o bit mais alto ligado quando o dado que falta vai para a esquerda; o número do corte; e os dois
filhos, esquerda nos 4 bits baixos e direita nos altos. De 0 a 7 o filho é outro nó da árvore; de 8 a 15, uma folha.
"""
import base64

import numpy as np


def _bytes(texto, tipo=np.uint8):
    return np.frombuffer(base64.b64decode(texto), tipo)


def abrir(modelo):
    """Árvores em vetores: os nós de todas elas e depois as folhas, que apontam para si mesmas."""
    nos, tamanhos = _bytes(modelo["nos"]).reshape(-1, 3), _bytes(modelo["tamanhos"]).astype(int)
    folhas = _bytes(modelo["folhas"], "<i2") * modelo["escala"]
    n, arvore = len(nos), np.repeat(np.arange(len(tamanhos)), tamanhos)
    primeiro_no = np.cumsum(tamanhos) - tamanhos
    primeira_folha = n + np.cumsum(tamanhos + 1) - (tamanhos + 1)
    lados = []
    for codigo in (nos[:, 2] & 15, nos[:, 2] >> 4):
        codigo = codigo.astype(int)
        destino = np.where(codigo < 8, primeiro_no[arvore] + codigo, primeira_folha[arvore] + codigo - 8)
        lados.append(np.concatenate([destino, np.arange(n, n + len(folhas))]))
    informacao, fim = (nos[:, 0] & 127).astype(int), np.zeros(len(folhas))
    return {"classes": modelo["classes"], "base": np.array(modelo["base"], float), "folhas": folhas, "nos": n,
            "raiz": np.where(tamanhos > 0, primeiro_no, primeira_folha),
            "informacao": np.concatenate([informacao, fim.astype(int)]),
            "corte": np.concatenate([[modelo["cortes"][f][c] for f, c in zip(informacao, nos[:, 1])], fim]),
            "falta": np.concatenate([nos[:, 0] > 127, fim > 0]), "esquerda": lados[0], "direita": lados[1],
            "passos": int(tamanhos.max())}


def chances(arvores, entradas):
    """Chance de cada classe do modelo; uma linha por caso, e NaN no que não foi informado."""
    x = np.atleast_2d(np.asarray(entradas, float))
    linha, no = np.arange(len(x))[:, None], np.tile(arvores["raiz"], (len(x), 1))
    for _ in range(arvores["passos"]):
        if (no >= arvores["nos"]).all():
            break
        v = x[linha, arvores["informacao"][no]]
        vai = np.where(np.isnan(v), arvores["falta"][no], v <= arvores["corte"][no])
        no = np.where(no >= arvores["nos"], no, np.where(vai, arvores["esquerda"][no], arvores["direita"][no]))
    k = len(arvores["base"])
    bruto = arvores["base"] + arvores["folhas"][no - arvores["nos"]].reshape(len(x), -1, k).sum(1)
    p = np.exp(bruto - bruto.max(1, keepdims=True))
    return p / p.sum(1, keepdims=True)


def misturar(frequencias, modelo, dentro):
    """Média geométrica das duas chances nas classes `dentro`, sem mudar a soma delas; e a constante usada."""
    raiz = np.sqrt(frequencias[..., dentro] * modelo)
    constante = frequencias[..., dentro].sum(-1) / raiz.sum(-1)
    p = np.array(frequencias, float)
    p[..., dentro] = constante[..., None] * raiz
    return p, constante
