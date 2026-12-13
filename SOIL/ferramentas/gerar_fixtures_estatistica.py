"""Gera os valores esperados dos testes de estatística e de preditores (tests/estatistica/fixtures.json).

Os números saem do SciPy, do scikit-learn e do NumPy, sem usar o código do app (web/estatistica.js e
web/preditores.js). Onde dá, a conta é feita por uma fórmula diferente da do app: a correlação parcial e o
VIF pela inversa da matriz de correlação, e a validação deixa-um-fora da regressão ridge treinando n modelos.
A única exceção é a célula do bloco espacial, que é a mesma função de ferramentas/preparar_metatreino.py
(teste de paridade entre o app e a ferramenta).

    python ferramentas/gerar_fixtures_estatistica.py

Requer numpy, scipy e scikit-learn. O I de Moran daqui foi conferido uma vez com o pacote esda (PySAL).
"""
import itertools
import json
import math
import pathlib
import sys

import numpy as np
import scipy
import sklearn
from scipy import special, stats
from sklearn.datasets import make_friedman1
from sklearn.decomposition import PCA
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import GroupKFold, KFold
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeRegressor

RAIZ = pathlib.Path(__file__).resolve().parents[1]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from ferramentas import preparar_metatreino as MT  # noqa: E402  # pylint: disable=wrong-import-position

SAIDA = RAIZ / "tests" / "estatistica" / "fixtures.json"
SEMENTE = 20261213
RAIO_KM = 6371.0088
Z95 = float(stats.norm.ppf(0.975))


def lista(a):
    """Converte vetores e matrizes do NumPy em listas de float do Python."""
    return np.asarray(a, dtype=float).tolist()


# ------------------------------------------------------------------ distribuições --
def distribuicoes():
    """Pontos de conferência das funções de distribuição."""
    zs = [-7.0, -3.5, -1.959963984540054, -1.0, -0.1, 0.0, 0.5, 1.2815515655446004, 2.5758293035489004, 4.0, 6.5]
    ps = [1e-10, 1e-5, 0.001, 0.025, 0.05, 0.1, 0.3, 0.5, 0.8, 0.9, 0.975, 0.999, 1 - 1e-9]
    ts = [-12.0, -5.0, -2.1, -0.3, 0.0, 0.7, 1.96, 3.3, 9.0]
    gls = [1, 2, 3, 5, 10, 30, 120, 1000]
    xs = [0.01, 0.5, 1.0, 3.841458820694124, 7.814727903251179, 15.0, 40.0, 120.0]
    beta = [(0.5, 0.5, 0.3), (2.0, 3.0, 0.4), (10.0, 0.5, 0.9), (0.5, 15.0, 0.01), (50.0, 60.0, 0.5), (1.0, 1.0, 0.7)]
    return {
        "normal_cdf": [[z, float(stats.norm.cdf(z))] for z in zs],
        "normal_inv": [[p, float(stats.norm.ppf(p))] for p in ps],
        "t_cdf": [[t, g, float(stats.t.cdf(t, g))] for t in ts for g in gls],
        "qui2_cdf": [[x, g, float(stats.chi2.cdf(x, g))] for x in xs for g in (1, 2, 3, 5, 10, 30)],
        "beta_inc": [[a, b, x, float(special.betainc(a, b, x))] for a, b, x in beta],
    }


# ---------------------------------------------------------------------- correlações --
def pares(rng):
    """Pares (x, y) com relações diferentes: linear, monotônica, com empates, amostra pequena e negativa."""
    x1 = rng.normal(40, 12, 25)
    x2 = rng.uniform(0, 3, 18)
    x3 = np.round(rng.normal(5, 2, 30))
    x4 = rng.normal(0, 1, 5)
    x5 = rng.uniform(4, 8, 12)
    x6 = rng.normal(0, 1, 60)
    return [
        ("linear", x1, 0.08 * x1 + rng.normal(0, 0.6, 25)),
        ("monotonica", x2, np.exp(x2) + rng.normal(0, 0.8, 18)),
        ("empates", x3, np.round(0.6 * x3 + rng.normal(0, 1.5, 30))),
        ("pequena", x4, 0.5 * x4 + rng.normal(0, 1, 5)),
        ("negativa", x5, -1.3 * x5 + rng.normal(0, 1.0, 12)),
        ("ruido", x6, rng.normal(0, 1, 60)),
    ]


def ic_fisher(r, erro2):
    """IC 95% pela transformação z de Fisher, com a variância erro2 de atanh(r)."""
    z, e = math.atanh(r), math.sqrt(erro2)
    return [math.tanh(z - Z95 * e), math.tanh(z + Z95 * e)]


def correlacoes(rng):
    """Pearson, Spearman e Kendall de cada par, com p e intervalo de confiança."""
    casos = []
    for nome, x, y in pares(rng):
        n = len(x)
        pe = stats.pearsonr(x, y)
        sp = stats.spearmanr(x, y)
        ke = stats.kendalltau(x, y, method="asymptotic")
        rho = float(sp.statistic)
        casos.append({
            "nome": nome, "x": lista(x), "y": lista(y), "n": n,
            "pearson": {"r": float(pe.statistic), "p": float(pe.pvalue),
                        "ic95": ic_fisher(float(pe.statistic), 1 / (n - 3))},
            # Bonett e Wright (2000): var[atanh(rho)] ~ (1 + rho²/2) / (n - 3)
            "spearman": {"r": rho, "p": float(sp.pvalue), "ic95": ic_fisher(rho, (1 + rho * rho / 2) / (n - 3))},
            "kendall": {"r": float(ke.statistic), "p": float(ke.pvalue)},
        })
    return casos


def tabela(rng, n=40):
    """Tabela de solo simulada só para os testes: relações conhecidas, ruído e uma coluna quase colinear."""
    argila = rng.uniform(8, 65, n)
    declive = rng.gamma(2.0, 4.0, n)
    chuva = rng.gamma(1.5, 12.0, n)
    ndvi = np.clip(0.25 + 0.004 * argila + 0.002 * chuva + rng.normal(0, 0.06, n), 0, 1)
    ph = 4.6 + 0.018 * argila - 0.02 * declive + rng.normal(0, 0.35, n)
    mo = 0.8 + 0.035 * argila + 1.5 * ndvi + rng.normal(0, 0.4, n)
    silte = 100 - argila - rng.uniform(15, 30, n)        # quase colinear com a argila
    return {"argila": lista(np.round(argila, 1)), "declive": lista(np.round(declive, 2)),
            "chuva72": lista(np.round(chuva, 1)), "ndvi": lista(np.round(ndvi, 4)), "ph": lista(np.round(ph, 2)),
            "mo": lista(np.round(mo, 2)), "silte": lista(np.round(silte, 1))}


def parcial(tab, x, y, controles):
    """Correlação parcial pela inversa da matriz de correlação (fórmula diferente da do app)."""
    nomes = [x, y] + controles
    prec = np.linalg.inv(np.corrcoef(np.array([tab[c] for c in nomes])))
    r = float(-prec[0, 1] / math.sqrt(prec[0, 0] * prec[1, 1]))
    n, k = len(tab[x]), len(controles)
    gl = n - 2 - k
    t = r * math.sqrt(gl / (1 - r * r))
    return {"x": x, "y": y, "controles": controles, "n": n, "gl": gl, "r": r,
            "p": float(2 * stats.t.sf(abs(t), gl)), "ic95": ic_fisher(r, 1 / (n - 3 - k))}


def vif(tab, colunas):
    """VIF pela diagonal da inversa da matriz de correlação."""
    prec = np.linalg.inv(np.corrcoef(np.array([tab[c] for c in colunas])))
    return {"colunas": colunas, "vif": {c: float(prec[i, i]) for i, c in enumerate(colunas)}}


def benjamini(rng):
    """p ajustados de Benjamini-Hochberg pelo SciPy."""
    casos = [[0.001, 0.008, 0.039, 0.041, 0.042, 0.06, 0.074, 0.205, 0.212, 0.216, 0.222, 0.251, 0.269, 0.275, 0.34,
              0.341, 0.384, 0.569, 0.594, 0.696, 0.762, 0.94, 0.942, 0.975, 0.986],
             lista(rng.uniform(0, 1, 12)), [0.5], [0.01, 0.01, 0.01], [0.04, 0.03, 0.02, 0.01]]
    return [{"ps": ps, "ajustados": lista(stats.false_discovery_control(ps, method="bh"))} for ps in casos]


def kruskal(rng):
    """Kruskal-Wallis com e sem empates e com grupos de tamanhos diferentes."""
    casos = [
        [rng.normal(5, 1, 8), rng.normal(6, 1, 10), rng.normal(7.5, 1, 7)],
        [np.round(rng.normal(20, 4, 12)), np.round(rng.normal(22, 4, 9))],
        [rng.normal(0, 1, 6), rng.normal(0, 1, 15), rng.normal(0.2, 1, 5), rng.normal(-0.1, 1, 11)],
    ]
    saida = []
    for grupos in casos:
        res = stats.kruskal(*grupos)
        n = sum(len(g) for g in grupos)
        saida.append({"grupos": [lista(g) for g in grupos], "h": float(res.statistic), "gl": len(grupos) - 1,
                      "p": float(res.pvalue), "epsilon2": float(res.statistic / (n - 1)), "n": n})
    return saida


def componentes(tab, colunas):
    """PCA da matriz de correlação: sklearn sobre as variáveis padronizadas (desvio com n − 1)."""
    dados = np.array([tab[c] for c in colunas]).T
    padr = (dados - dados.mean(axis=0)) / dados.std(axis=0, ddof=1)
    modelo = PCA().fit(padr)
    cargas = modelo.components_.copy()
    escores = modelo.transform(padr)
    for i, linha in enumerate(cargas):          # sinal: a maior carga em valor absoluto fica positiva
        if linha[np.argmax(np.abs(linha))] < 0:
            cargas[i] = -linha
            escores[:, i] = -escores[:, i]
    return {"colunas": colunas, "n": len(dados), "autovalores": lista(modelo.explained_variance_),
            "variancia": lista(modelo.explained_variance_ratio_), "cargas": lista(cargas), "escores": lista(escores)}


def resumos(rng):
    """Descritiva e postos médios (com empates), pelo NumPy e pelo SciPy."""
    casos = [rng.normal(50, 10, 17), np.round(rng.normal(5, 2, 10)), np.array([3.5]), np.array([2.0, 8.0])]
    saida = []
    for v in casos:
        q = np.percentile(v, [25, 50, 75])
        saida.append({"valores": lista(v), "n": len(v), "media": float(np.mean(v)),
                      "dp": float(np.std(v, ddof=1)) if len(v) > 1 else None, "min": float(np.min(v)),
                      "q1": float(q[0]), "mediana": float(q[1]), "q3": float(q[2]), "max": float(np.max(v)),
                      "postos": lista(stats.rankdata(v))})
    return saida


def _par(linhas, a, b, metodo):
    """Correlação entre duas colunas só com os pares completos (lacuna não é zero)."""
    pares_ok = [(ln[a], ln[b]) for ln in linhas if ln[a] is not None and ln[b] is not None]
    x, y = [v[0] for v in pares_ok], [v[1] for v in pares_ok]
    res = stats.pearsonr(x, y) if metodo == "pearson" else stats.spearmanr(x, y)
    return {"a": a, "b": b, "n": len(x), "r": float(res.statistic), "p": float(res.pvalue)}


def lacunas(rng):
    """Caso de aceite 1: 12 amostras e uma coluna com 3 lacunas; matriz par a par com o p ajustado."""
    n = 12
    argila = np.round(rng.uniform(10, 60, n), 1)
    ph = np.round(4.8 + 0.02 * argila + rng.normal(0, 0.3, n), 2)
    ndvi = np.round(np.clip(0.3 + 0.005 * argila + rng.normal(0, 0.05, n), 0, 1), 3)
    mo = np.round(1 + 0.04 * argila + rng.normal(0, 0.5, n), 2)
    linhas = [{"argila": float(argila[i]), "ph": float(ph[i]), "ndvi": float(ndvi[i]), "mo": float(mo[i])}
              for i in range(n)]
    for i in (2, 7, 10):
        linhas[i]["ph"] = None
    linhas[4]["ndvi"] = None
    colunas = ["argila", "ph", "ndvi", "mo"]
    saida = {"linhas": linhas, "colunas": colunas}
    for metodo in ("pearson", "spearman"):
        pares_m = [_par(linhas, a, b, metodo) for a, b in itertools.combinations(colunas, 2)]
        ajust = stats.false_discovery_control([q["p"] for q in pares_m], method="bh")
        for q, pa in zip(pares_m, ajust):
            q["p_ajustado"] = float(pa)
        saida[metodo] = pares_m
    return saida


def ruido(rng):
    """Caso de aceite 3: vinte variáveis de puro ruído contra um alvo; depois do ajuste nenhuma fica abaixo de 0,05."""
    n, m = 30, 20
    alvo = rng.normal(0, 1, n)
    cols = rng.normal(0, 1, (n, m))
    ps = [float(stats.pearsonr(cols[:, j], alvo).pvalue) for j in range(m)]
    ajust = stats.false_discovery_control(ps, method="bh")
    assert min(ajust) >= 0.05, "troque a semente: o caso de teste não pode ter falso positivo depois do ajuste"
    linhas = [dict({"alvo": float(alvo[i])}, **{f"r{j:02d}": float(cols[i, j]) for j in range(m)}) for i in range(n)]
    return {"linhas": linhas, "colunas": [f"r{j:02d}" for j in range(m)], "p": ps, "p_ajustado": lista(ajust),
            "menor_p": min(ps), "menor_p_ajustado": float(min(ajust))}


# -------------------------------------------------------------------------- espacial --
def haversine(p, q):
    """Distância pelo círculo máximo, em km, entre (lat, lon) em graus."""
    la1, lo1, la2, lo2 = map(math.radians, (p[0], p[1], q[0], q[1]))
    a = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * RAIO_KM * math.asin(math.sqrt(a))


def pesos_knn(pontos, k):
    """Pesos dos k vizinhos mais próximos, padronizados por linha (empate de distância: o menor índice)."""
    n = len(pontos)
    w = np.zeros((n, n))
    for i in range(n):
        ordem = sorted((j for j in range(n) if j != i), key=lambda j, i=i: (haversine(pontos[i], pontos[j]), j))
        for j in ordem[:k]:
            w[i, j] = 1 / k
    return w


def moran(valores, pontos, k=5):
    """I de Moran global e os momentos sob aleatorização (Cliff e Ord, 1981)."""
    x = np.asarray(valores, dtype=float)
    n = len(x)
    w = pesos_knn(pontos, k)
    z = x - x.mean()
    s0 = w.sum()
    s1 = 0.5 * ((w + w.T) ** 2).sum()
    s2 = ((w.sum(axis=1) + w.sum(axis=0)) ** 2).sum()
    ind = float(n / s0 * (z @ w @ z) / (z @ z))
    esp = -1 / (n - 1)
    b2 = n * (z ** 4).sum() / (z @ z) ** 2
    var = ((n * ((n * n - 3 * n + 3) * s1 - n * s2 + 3 * s0 * s0) - b2 * ((n * n - n) * s1 - 2 * n * s2 + 6 * s0 * s0))
           / ((n - 1) * (n - 2) * (n - 3) * s0 * s0) - esp * esp)
    zi = (ind - esp) / math.sqrt(var)
    return {"valores": lista(x), "pontos": lista(pontos), "k": k, "n": n, "i": ind, "esperado": esp,
            "variancia": float(var), "z": float(zi), "p_normal": float(2 * stats.norm.sf(abs(zi)))}


def variograma(valores, pontos, classes=6):
    """Semivariograma empírico de Matheron até a metade da maior distância."""
    x = np.asarray(valores, dtype=float)
    n = len(x)
    dist = [(haversine(pontos[i], pontos[j]), i, j) for i in range(n) for j in range(i + 1, n)]
    max_km = max(d for d, _, _ in dist) / 2
    largura = max_km / classes
    soma_h, soma_g, cont = [0.0] * classes, [0.0] * classes, [0] * classes
    for d, i, j in dist:
        if d < max_km:
            c = int(math.floor(d / largura))
            soma_h[c] += d
            soma_g[c] += (x[i] - x[j]) ** 2
            cont[c] += 1
    lags = [{"h": soma_h[c] / cont[c], "gama": soma_g[c] / (2 * cont[c]), "pares": cont[c]}
            for c in range(classes) if cont[c]]
    return {"valores": lista(x), "pontos": lista(pontos), "classes": classes, "max_km": max_km, "lags": lags}


def espacial(rng):
    """Pontos numa região de uns 20 km: um alvo com gradiente espacial e outro sem estrutura."""
    n = 40
    pontos = np.column_stack([-5.2 + rng.uniform(-0.09, 0.09, n), -40.7 + rng.uniform(-0.09, 0.09, n)])
    gradiente = 30 + 120 * (pontos[:, 0] + 5.2) + 80 * (pontos[:, 1] + 40.7) + rng.normal(0, 2.0, n)
    sem_estrutura = rng.normal(0, 1, n)
    celulas = []
    for lat, lon, lado in [(-5.18, -40.68, 50.0), (-5.18, -40.68, 1.0), (-23.55, -46.63, 10.0), (2.82, -60.67, 5.0),
                           (-33.69, -53.45, 0.5), (0.0, -50.0, 20.0), (-15.78, -47.93, 0.1)]:
        celulas.append({"lat": lat, "lon": lon, "lado_km": lado,
                        "celula": MT._celula(lat, lon, lado)})  # pylint: disable=protected-access  # paridade
    trechos = [((-5.18, -40.68), (-5.1789, -40.6783)), ((-5.18, -40.68), (-23.55, -46.63)),
               ((10.0, 170.0), (-10.0, -170.0)), ((-5.18, -40.68), (-5.18, -40.68))]
    return {"moran": [moran(gradiente, pontos), moran(sem_estrutura, pontos), moran(gradiente, pontos, k=3)],
            "variograma": [variograma(gradiente, pontos), variograma(sem_estrutura, pontos, classes=4)],
            "distancias": [{"a": list(a), "b": list(b), "km": haversine(a, b)} for a, b in trechos],
            "celulas": celulas}


# ------------------------------------------------------------------------- preditores --
def ridge(rng):
    """Ridge sobre variáveis padronizadas (desvio com divisor n) e a validação deixa-um-fora treinando n modelos."""
    n = 30
    x = np.column_stack([rng.normal(30, 10, n), rng.normal(5, 2, n), rng.uniform(0, 1, n), rng.normal(100, 30, n)])
    y = 5 + 0.05 * x[:, 0] - 0.3 * x[:, 1] + 2.0 * x[:, 2] + rng.normal(0, 0.4, n)
    novo = np.column_stack([rng.normal(30, 10, 6), rng.normal(5, 2, 6), rng.uniform(0, 1, 6),
                            rng.normal(100, 30, 6)])
    escala = StandardScaler().fit(x)
    xp, novop = escala.transform(x), escala.transform(novo)
    grade = [0.01, 0.1, 1.0, 10.0, 100.0]
    ajustes, erros = [], []
    for lam in grade:
        m = Ridge(alpha=lam).fit(xp, y)
        ajustes.append({"lambda": lam, "coef": lista(m.coef_), "intercepto": float(m.intercept_),
                        "previsoes": lista(m.predict(novop))})
        res = []
        for i in range(n):
            fica = np.arange(n) != i
            res.append(y[i] - Ridge(alpha=lam).fit(xp[fica], y[fica]).predict(xp[i:i + 1])[0])
        erros.append(float(np.mean(np.square(res))))
    return {"x": lista(x), "y": lista(y), "novo": lista(novo), "media": lista(escala.mean_),
            "desvio": lista(escala.scale_), "grade": grade, "ajustes": ajustes, "mse_deixa_um_fora": erros,
            "lambda_escolhido": grade[int(np.argmin(erros))]}


def arvore(rng):
    """Árvore de regressão do scikit-learn (CART, folhas com pelo menos 5 amostras), sem sorteio de variáveis."""
    n = 80
    x = rng.uniform(0, 10, (n, 3))
    y = np.where(x[:, 0] > 5, 4.0, 1.0) + 0.3 * x[:, 1] + rng.normal(0, 0.3, n)
    novo = rng.uniform(0, 10, (25, 3))
    m = DecisionTreeRegressor(min_samples_leaf=5, random_state=0).fit(x, y)
    return {"x": lista(x), "y": lista(y), "novo": lista(novo), "min_folha": 5, "previsoes": lista(m.predict(novo)),
            "previsoes_treino": lista(m.predict(x)), "folhas": int(m.get_n_leaves())}


def dobras():
    """GroupKFold do scikit-learn com grupos de tamanhos todos diferentes (sem empate de tamanho)."""
    tamanhos = {"c:1:1": 9, "c:1:2": 7, "c:2:1": 6, "c:2:2": 5, "c:3:1": 4, "c:3:2": 3, "c:4:1": 2, "c:4:4": 1}
    grupos = [g for g, t in tamanhos.items() for _ in range(t)]
    ordem = np.random.default_rng(7).permutation(len(grupos))
    grupos = [grupos[i] for i in ordem]
    casos = []
    for k in (3, 5):
        teste = [lista(te) for _, te in GroupKFold(n_splits=k).split(np.zeros(len(grupos)), groups=grupos)]
        casos.append({"grupos": grupos, "dobras": k, "teste": [[int(i) for i in t] for t in teste]})
    return casos


def metricas(rng):
    """R², RMSE, MAE e viés pelo scikit-learn."""
    obs = rng.normal(5.5, 0.8, 35)
    prev = obs + rng.normal(0.1, 0.4, 35)
    return {"obs": lista(obs), "prev": lista(prev), "r2": float(r2_score(obs, prev)),
            "rmse": float(math.sqrt(mean_squared_error(obs, prev))), "mae": float(mean_absolute_error(obs, prev)),
            "vies": float(np.mean(prev - obs))}


def floresta():
    """Friedman 1 (5 variáveis úteis e 1 de ruído): RMSE da floresta do scikit-learn em 5 dobras fixas."""
    x, y = make_friedman1(n_samples=150, n_features=6, noise=1.0, random_state=SEMENTE)
    teste = [te for _, te in KFold(n_splits=5, shuffle=True, random_state=SEMENTE).split(x)]
    prev, base = np.zeros(len(y)), np.zeros(len(y))
    for te in teste:
        tr = np.setdiff1d(np.arange(len(y)), te)
        m = RandomForestRegressor(n_estimators=200, min_samples_leaf=5, max_features=2, random_state=SEMENTE)
        prev[te] = m.fit(x[tr], y[tr]).predict(x[te])
        base[te] = y[tr].mean()
    return {"x": lista(x), "y": lista(y), "teste": [[int(i) for i in te] for te in teste],
            "rmse_sklearn": float(math.sqrt(mean_squared_error(y, prev))),
            "rmse_media": float(math.sqrt(mean_squared_error(y, base)))}


LADOS_KM = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1]


def lado_do_bloco(pontos):
    """Maior lado que dá pelo menos 5 blocos sem que um bloco tenha mais da metade das amostras."""
    for lado in LADOS_KM:
        cont = {}
        for lat, lon in pontos:
            c = MT._celula(lat, lon, lado)  # pylint: disable=protected-access  # paridade com a ferramenta
            cont[c] = cont.get(c, 0) + 1
        if len(cont) >= 5 and max(cont.values()) <= len(pontos) / 2:
            return {"lado_km": lado, "blocos": len(cont), "maior": max(cont.values())}
    return None


def talhoes(rng, grupos=8, por_grupo=8):
    """Amostras em talhões separados por alguns quilômetros (os pontos de um talhão ficam a até uns 300 m)."""
    centros = np.column_stack([-5.2 + rng.uniform(-0.25, 0.25, grupos), -40.7 + rng.uniform(-0.25, 0.25, grupos)])
    pontos, grupo = [], []
    for g, (lat, lon) in enumerate(centros):
        for _ in range(por_grupo):
            pontos.append([float(lat + rng.uniform(-0.002, 0.002)), float(lon + rng.uniform(-0.002, 0.002))])
            grupo.append(g)
    return np.array(pontos), np.array(grupo)


def _cv(modelo, x, y, dobras_teste):
    """Previsões fora da amostra com as dobras dadas."""
    prev = np.zeros(len(y))
    for te in dobras_teste:
        tr = np.setdiff1d(np.arange(len(y)), te)
        prev[te] = modelo.fit(x[tr], y[tr]).predict(x[te])
    return prev


def _floresta(p):
    """A floresta da especificação no scikit-learn (200 árvores, folhas de 5, max(1, p/3) variáveis por divisão)."""
    return RandomForestRegressor(n_estimators=200, min_samples_leaf=5, max_features=max(1, p // 3),
                                 random_state=SEMENTE)


def otimismo(rng):
    """Caso de aceite 5: o alvo e as covariáveis mudam de talhão para talhão, sem relação entre si.

    A validação aleatória acerta porque a floresta reconhece o talhão pelas covariáveis; a validação por blocos
    espaciais mostra que não há o que prever fora dos talhões conhecidos.
    """
    talhoes_n, por_talhao = 12, 10
    pontos, grupo = talhoes(rng, talhoes_n, por_talhao)
    nivel_alvo = rng.normal(5.5, 0.8, talhoes_n)
    y = nivel_alvo[grupo] + rng.normal(0, 0.1, len(grupo))
    x = np.column_stack([rng.normal(40, 12, talhoes_n)[grupo] + rng.normal(0, 0.5, len(grupo)),
                         rng.normal(600, 150, talhoes_n)[grupo] + rng.normal(0, 5, len(grupo))])
    lado = lado_do_bloco(pontos.tolist())
    blocos = [MT._celula(lat, lon, lado["lado_km"]) for lat, lon in pontos]  # pylint: disable=protected-access
    k = min(10, len(set(blocos)))
    esp = [te for _, te in GroupKFold(n_splits=k).split(x, groups=blocos)]
    ale = [te for _, te in KFold(n_splits=k, shuffle=True, random_state=SEMENTE).split(x)]
    r2_esp = float(r2_score(y, _cv(_floresta(2), x, y, esp)))
    r2_ale = float(r2_score(y, _cv(_floresta(2), x, y, ale)))
    return {"pontos": lista(pontos), "x": lista(x), "y": lista(y), "colunas": ["argila_regional", "altitude"],
            "lado": lado, "dobras": k, "sklearn": {"r2_espacial": r2_esp, "r2_aleatoria": r2_ale}}


def dependencia(rng):
    """Caso de aceite 4: o alvo depende de uma variável (a segunda) e não das outras."""
    n = 90
    pontos = np.column_stack([-5.2 + rng.uniform(-0.2, 0.2, n), -40.7 + rng.uniform(-0.2, 0.2, n)])
    x = np.column_stack([rng.normal(0, 1, n), rng.uniform(10, 60, n), rng.normal(5, 2, n), rng.uniform(0, 1, n)])
    y = 4.5 + 0.03 * x[:, 1] + rng.normal(0, 0.15, n)
    return {"pontos": lista(pontos), "x": lista(x), "y": lista(y), "util": "argila",
            "colunas": ["ruido_a", "argila", "ruido_b", "ruido_c"], "lado": lado_do_bloco(pontos.tolist())}


def lados(rng):
    """Escolha do lado do bloco em três desenhos de amostragem."""
    espalhado = np.column_stack([-5.2 + rng.uniform(-0.3, 0.3, 60), -40.7 + rng.uniform(-0.3, 0.3, 60)])
    fazenda = np.column_stack([-12.5 + rng.uniform(-0.01, 0.01, 40), -55.7 + rng.uniform(-0.01, 0.01, 40)])
    um_ponto = np.column_stack([np.full(20, -5.2) + rng.uniform(-1e-5, 1e-5, 20), np.full(20, -40.7)])
    # 24 de 40 amostras numa área de 3 km: nos lados grandes um bloco só teria mais da metade delas
    concentrado = np.vstack([
        np.column_stack([-5.2 + rng.uniform(-0.013, 0.013, 24), -40.7 + rng.uniform(-0.013, 0.013, 24)]),
        np.column_stack([-5.2 + rng.uniform(-1.0, 1.0, 16), -40.7 + rng.uniform(-1.0, 1.0, 16)])])
    casos = (("espalhado", espalhado), ("fazenda", fazenda), ("um_ponto", um_ponto), ("concentrado", concentrado))
    return [{"nome": nome, "pontos": lista(pts), "esperado": lado_do_bloco(pts.tolist())} for nome, pts in casos]


def conformal(rng):
    """Quantil conformal: o ⌈(n + 1)(1 − α)⌉-ésimo menor resíduo absoluto (infinito se n for pequeno)."""
    casos = []
    for n, alfa in ((35, 0.1), (9, 0.1), (8, 0.1), (20, 0.2), (100, 0.05)):
        res = np.abs(rng.normal(0, 1, n))
        k = math.ceil((n + 1) * (1 - alfa) - 1e-9)
        casos.append({"residuos": lista(res), "alfa": alfa, "quantil": None if k > n else float(np.sort(res)[k - 1])})
    return casos


def main():
    """Grava tests/estatistica/fixtures.json."""
    rng = np.random.default_rng(SEMENTE)
    tab = tabela(rng)
    colunas = ["argila", "declive", "chuva72", "ndvi", "ph", "mo"]
    dados = {
        "_sobre": "Valores esperados calculados por ferramentas/gerar_fixtures_estatistica.py (SciPy, scikit-learn e "
                  "NumPy), sem usar o código do app. Os dados são simulados e servem só para os testes.",
        "versoes": {"numpy": np.__version__, "scipy": scipy.__version__, "sklearn": sklearn.__version__},
        "semente": SEMENTE,
        "distribuicoes": distribuicoes(),
        "correlacoes": correlacoes(rng),
        "resumos": resumos(rng),
        "tabela": tab,
        "lacunas": lacunas(rng),
        "ruido": ruido(rng),
        "parcial": [parcial(tab, "ph", "ndvi", ["argila"]), parcial(tab, "mo", "ndvi", ["argila", "chuva72"]),
                    parcial(tab, "ph", "declive", ["argila", "ndvi", "chuva72"])],
        "vif": [vif(tab, colunas), vif(tab, ["argila", "silte", "declive", "ndvi"])],
        "benjamini": benjamini(rng),
        "kruskal": kruskal(rng),
        "pca": [componentes(tab, colunas), componentes(tab, ["argila", "ph", "mo"])],
        "espacial": espacial(rng),
        "ridge": ridge(rng),
        "arvore": arvore(rng),
        "dobras": dobras(),
        "metricas": metricas(rng),
        "floresta": floresta(),
        "conformal": conformal(rng),
        "lados": lados(rng),
        "otimismo": otimismo(rng),
        "dependencia": dependencia(rng),
    }
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{SAIDA}: {SAIDA.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
