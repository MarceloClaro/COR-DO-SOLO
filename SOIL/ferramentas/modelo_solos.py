"""Treino e gravação do modelo da classe do solo (docs/CLASSIFICACAO_ESPEC.md, seção 4a).

Usado por gerar_referencia_solos.py, que lê os perfis, mede a mistura com a conta das frequências e grava os dois
arquivos: dados/referencia_solos.json e dados/modelo_solos.json. A comparação que escolheu este modelo está em
ml_pipeline/PIPELINE.md.
"""
import base64
import hashlib
import os

import numpy as np

os.environ.setdefault("OMP_NUM_THREADS", "1")  # uma linha de execução por treino: o resultado se repete igual
try:
    import sklearn
    from sklearn.ensemble import HistGradientBoostingClassifier
except ImportError:  # só o treino precisa do scikit-learn
    sklearn = HistGradientBoostingClassifier = None

CONFIGURACAO = {"max_iter": 110, "learning_rate": 0.06, "max_leaf_nodes": 8, "min_samples_leaf": 40,
                "l2_regularization": 5, "random_state": 0}
REPETICOES = 3
SIGMAS_TREINO = [2.35, 4.0, 5.5, 7.5, 9.0]
MIN_PERFIS = 30            # classe com menos perfis que isso fica fora do modelo
SEM_CORTE = 1e9            # o nó só separa quem não informou: todo valor informado fica abaixo deste corte
ENTRADAS_FIXAS = ["matiz", "valor", "croma", "erro_cor", "horizonte_b", "lat", "lon", "bioma"]


def entradas(dados, leitura, erro, visivel, lugar, evidencias):
    """Uma linha por perfil: cor lida, erro da cor, horizonte, lugar e respostas; NaN no que não foi informado."""
    sem = ~np.asarray(lugar, bool)
    respostas = [np.where((dados.nivel[e] >= 0) & (visivel[:, i] > 0), dados.nivel[e], np.nan)
                 for i, e in enumerate(evidencias)]
    return np.column_stack([
        leitura, np.broadcast_to(erro, dados.n), np.full(dados.n, float(dados.horizonte == "B")),
        np.where(sem, np.nan, dados.lat), np.where(sem, np.nan, dados.lon),
        np.where(sem | (dados.bioma < 0), np.nan, dados.bioma), *respostas])


def linhas_de_treino(conjuntos, ler_cor, evidencias):
    """Os perfis três vezes: tudo respondido, metade escondida e quase tudo escondido, com o erro de cor sorteado."""
    partes = []
    for rep in range(REPETICOES):
        for dados in conjuntos:
            rng = np.random.default_rng([rep, dados.horizonte == "B"])
            erro, n = rng.choice(SIGMAS_TREINO, dados.n), (dados.n, len(evidencias))
            visivel, lugar = np.ones(n), np.ones(dados.n, bool)
            if rep:
                visivel = (rng.random(n) < (0.5 if rep == 1 else 0.3)) * (rng.random((dados.n, 1)) < 1 / rep)
                lugar = rng.random(dados.n) > 0.12
            x = entradas(dados, ler_cor(dados.cor, dados.neutra, erro, rng), erro, visivel, lugar, evidencias)
            partes.append((x, dados.classe, dados.parte))
    return [np.concatenate(c) for c in zip(*partes)]


def classes_do_modelo(conjuntos, n_classes):
    """Classes com perfis bastantes nos dois horizontes."""
    minimo = np.min([np.bincount(d.classe, minlength=n_classes) for d in conjuntos], axis=0)
    return np.flatnonzero(minimo >= MIN_PERFIS)


def treinar(linhas, dentro, fora_da_parte=None):
    """Ajusta as árvores sem uma das partes da validação (ou com todas). Todo perfil pesa igual: dar mais peso às
    classes raras faria a chance delas passar da frequência real."""
    x, y, parte = linhas
    usar = np.isin(y, dentro) & (parte != fora_da_parte if fora_da_parte is not None else True)
    return HistGradientBoostingClassifier(**CONFIGURACAO).fit(x[usar], y[usar])


def _corte(no):
    """Corte do nó; o scikit-learn usa infinito quando só o dado que falta vai para a direita, e JSON não tem isso."""
    return min(float(no["num_threshold"]), SEM_CORTE)  # sem arredondar: o valor igual ao corte vai para a esquerda


def exportar(modelo, classes, nomes_entradas):
    """Árvores em bytes (formato em geomaker_solo/arvores.py), cortes e valores iniciais."""
    arvores = [p for rodada in modelo._predictors for p in rodada]  # pylint: disable=protected-access
    cortes = [set() for _ in nomes_entradas]
    for a in arvores:
        for no in a.nodes:
            if not no["is_leaf"]:
                cortes[no["feature_idx"]].add(_corte(no))
    cortes = [sorted(c) for c in cortes]
    escala = max(float(np.abs(a.nodes["value"][a.nodes["is_leaf"] == 1]).max()) for a in arvores) / 32767
    nos, folhas, tamanhos = bytearray(), [], bytearray()
    for a in arvores:
        numero, internos, finais = {}, 0, 0
        for i, no in enumerate(a.nodes):
            if no["is_leaf"]:
                numero[i], finais = 8 + finais, finais + 1
                folhas.append(round(float(no["value"]) / escala))
            else:
                numero[i], internos = internos, internos + 1
        for no in a.nodes:
            if not no["is_leaf"]:
                f = int(no["feature_idx"])
                nos += bytes([f | (128 if no["missing_go_to_left"] else 0),
                              cortes[f].index(_corte(no)),
                              numero[int(no["left"])] | numero[int(no["right"])] << 4])
        tamanhos.append(internos)
    em_texto = {"nos": bytes(nos), "folhas": np.array(folhas, "<i2").tobytes(), "tamanhos": bytes(tamanhos)}
    base = modelo._baseline_prediction.ravel()  # pylint: disable=protected-access
    return {"scikit_learn": sklearn.__version__, "configuracao": CONFIGURACAO,
            "classes": [classes[k] for k in modelo.classes_], "entradas": list(nomes_entradas),
            "base": [round(float(b), 6) for b in base], "iteracoes": len(arvores) // len(modelo.classes_),
            "escala": escala, "cortes": cortes,
            **{nome: base64.b64encode(v).decode("ascii") for nome, v in em_texto.items()}}


def sha256(exportado):
    """Impressão das árvores, gravada também na tabela das frequências para mostrar que saíram do mesmo treino."""
    return hashlib.sha256("".join(exportado[c] for c in ("nos", "folhas", "tamanhos")).encode("ascii")).hexdigest()
