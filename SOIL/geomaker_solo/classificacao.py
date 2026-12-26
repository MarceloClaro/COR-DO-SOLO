"""Classificação do solo medida em perfis reais (docs/CLASSIFICACAO_ESPEC.md), espelhada em web/motor.js.

Frequências: P(classe) ∝ P(cor | classe)^w · P(classe | lugar)^w · Π P(evidência de campo | classe)^w, com as contagens
de 5.390 perfis do BDSolos (dados/referencia_solos.json) e os pesos ajustados para o erro de cor da foto. A chance final
é a média geométrica dessa conta com a do modelo treinado nos mesmos perfis (arvores.py). Também dá o acerto medido com
as mesmas informações, as faixas de composição e química e os motivos de cada classe.
"""
import math

import numpy as np

from . import arvores, cor
from .dados import CLASSES, MODELO_SOLOS, PERGUNTAS, REFERENCIA

CODIGOS = list(CLASSES)                      # as 22 classes do app; a 23ª da referência é "outras"
GRUPOS = REFERENCIA["classes"]
RAIO_VIZINHANCA = 1.5                        # graus (cerca de 165 km)
LIMITES_TEXTURA = {"arenosa": (0, 15), "media": (15, 35), "argilosa": (35, 60), "muito_argilosa": (60, 100)}
_PERGUNTA = {q["id"]: q for q in PERGUNTAS}
_NOMES = {"textura": "textura", "profundidade": "profundidade_solo", "drenagem": "drenagem", "estrutura": "estrutura",
          "cerosidade": "cerosidade", "relevo": "relevo"}


def _cores_medidas(horizonte):
    """Cores Munsell do levantamento (m x 3) e quantos perfis de cada classe têm cada uma (m x classes)."""
    linhas = REFERENCIA["cores"][horizonte]
    contagem = np.zeros((len(linhas), len(GRUPOS)))
    for i, li in enumerate(linhas):
        contagem[i, li[3::2]] = li[4::2]
    return np.array([li[:3] for li in linhas], float), contagem


_CORES = {h: _cores_medidas(h) for h in ("A", "B")}
_ARVORES = arvores.abrir(MODELO_SOLOS)
_DO_MODELO = np.array([GRUPOS.index(c) for c in MODELO_SOLOS["classes"]])


def interpolar(xs, ys, x):
    """Valor da tabela em x, em linha reta entre os dois pontos medidos vizinhos."""
    x, i = min(max(x, xs[0]), xs[-1]), 0
    while i < len(xs) - 2 and x > xs[i + 1]:
        i += 1
    return ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i])


def coordenadas_cor(m):
    """Posição da cor na tabela do levantamento: as fichas gley vão para o lugar das cores neutras."""
    if m.get("gley"):
        return (12.5, m["v"], 0.0) if m["notacao"].startswith("N") else (20.0, m["v"], 1.0)
    return m["h"], m["v"], m["c"]


def densidade_cor(horizonte, grupos):
    """P(cor | classe): núcleos gaussianos sobre as cores medidas, suavizados pela média geral; e a média geral.

    grupos: lista de (proporção, cor úmida); os grupos de cor da foto somam pela área.
    """
    par, n = REFERENCIA["parametros"], np.array(REFERENCIA["n"][horizonte], float)
    s, a, (cores, contagem) = par["sigma_cor"], par["suavizacao_cor"], _CORES[horizonte]
    classes, geral = np.zeros(len(n)), 0.0
    for prop, m in grupos:
        h, v, c = coordenadas_cor(m)
        p = np.minimum(1, np.minimum(c, cores[:, 2]) / par["croma_matiz"])
        nucleo = np.exp(-0.5 * ((p * (h - cores[:, 0]) / s["h"]) ** 2 + ((v - cores[:, 1]) / s["v"]) ** 2
                                + ((c - cores[:, 2]) / s["c"]) ** 2))
        parcial = nucleo @ contagem
        media = parcial.sum() / n.sum() + 1e-9
        classes += prop * (parcial + a * media) / (n + a)
        geral += prop * media
    return classes, float(geral)


def frequencia_local(lat, lon, bioma):
    """P(classe | lugar): células de 1 grau em volta, suavizadas pelo bioma e este pelo país; e a do país."""
    par, n = REFERENCIA["parametros"], np.array(REFERENCIA["n"]["B"], float)
    pais = (n + 1) / (n.sum() + len(n))
    valores = pais
    if bioma in REFERENCIA["biomas"]:
        nb, a = np.array(REFERENCIA["biomas"][bioma], float), par["suavizacao_bioma"]
        valores = (nb + a * pais) / (nb.sum() + a)
    if lat is not None and lon is not None:
        perto, a = np.zeros(len(n)), par["suavizacao_local"]
        for y, x, *pares in REFERENCIA["celulas"]:
            d2 = (lat - (y + 0.5)) ** 2 + ((lon - (x + 0.5)) * math.cos(math.radians(lat))) ** 2
            peso = math.exp(-0.5 * d2 / par["raio_graus"] ** 2)
            for k, q in zip(pares[::2], pares[1::2]):
                perto[k] += peso * q
        valores = (perto + a * valores) / (perto.sum() + a)
    return valores, pais


def tabela_evidencia(nome, nivel):
    """P(nível | classe) de uma evidência de campo, suavizada pela distribuição geral; e a geral."""
    t, a = np.array(REFERENCIA["contagens"][nome], float), REFERENCIA["parametros"]["suavizacao"]
    geral = float((t[:, nivel].sum() + 1) / (t.sum() + t.shape[1]))
    return (t[:, nivel] + a * geral) / (t.sum(1) + a), geral


def niveis_informados(op):
    """Nível de cada evidência informada (None = não informada)."""
    saida = {}
    for e in REFERENCIA["evidencias"]:
        if e == "gradiente":
            g = op.get("gradiente")
            saida[e] = None if g is None else sum(g >= c for c in REFERENCIA["cortes_gradiente"])
        else:
            valor = op.get(_NOMES[e])
            saida[e] = REFERENCIA["niveis"][e].index(valor) if valor in REFERENCIA["niveis"][e] else None
    return saida


def _entrada_do_modelo(h, sigma, lugar, niveis):
    """O que o modelo treinado recebe além da cor; NaN no que não foi informado."""
    lat, lon, bioma = lugar
    if bioma not in MODELO_SOLOS["biomas"]:   # fora do Brasil ou sem lugar informado: nem as coordenadas entram
        lat = lon = bioma = None
    else:
        bioma = MODELO_SOLOS["biomas"].index(bioma)
    return [sigma, float(h == "B"), *(math.nan if x is None else x for x in (lat, lon, bioma, *niveis.values()))]


def contexto(**op):
    """Tudo o que não depende da cor: os fatores informados, com o peso ajustado para o erro de cor `sigma`, e o que o
    modelo treinado recebe (modelo=False deixa só as frequências)."""
    h, niveis = "A" if op.get("horizonte") == "A" else "B", niveis_informados(op)

    def peso(nome):
        return interpolar(REFERENCIA["sigmas"], REFERENCIA["pesos"][h][nome], op["sigma"])

    valores, pais = frequencia_local(op.get("lat"), op.get("lon"), op.get("bioma"))
    fatores = [{"id": "lugar", "nivel": None, "peso": peso("local"), "valores": valores, "geral": pais}]
    for e, nivel in niveis.items():
        if nivel is not None:
            t, geral = tabela_evidencia("textura_a" if e == "textura" and h == "A" else e, nivel)
            fatores.append({"id": e, "nivel": nivel, "peso": peso(e), "valores": t, "geral": geral})
    if op.get("mosqueado"):
        t, geral = tabela_evidencia("mosqueado", 1)
        fatores.append({"id": "mosqueado", "nivel": 1, "peso": peso("mosqueado"), "valores": t, "geral": geral})
    modelo = op.get("modelo_probs")
    if modelo:                               # classe fora do treino recebe peso neutro (1/n)
        t = np.array([modelo.get(c, 1.0 / len(modelo)) + 0.01 for c in GRUPOS])
        fatores.append({"id": "modelo", "nivel": None, "peso": op.get("peso_modelo", 1.0), "valores": t, "geral": None})
    logs = sum(f["peso"] * np.log(f["valores"]) for f in fatores)
    lugar = (op.get("lat"), op.get("lon"), op.get("bioma"))
    entrada = None if op.get("modelo") is False else _entrada_do_modelo(h, op["sigma"], lugar, niveis)
    return {"horizonte": h, "sigma": op["sigma"], "peso_cor": peso("cor"), "niveis": niveis, "fatores": fatores,
            "logs": logs, "entrada": entrada}


def probabilidades(ctx, grupos):
    """Probabilidade de cada classe da referência (as 22 do app e "outras") para as cores úmidas da foto.

    "frequencias" é a conta dos fatores; "modelo", a chance dada pelas árvores (None na classe que elas não avaliam); e
    "p", a média geométrica das duas, com a "constante" que mantém a soma.
    """
    classes, geral = densidade_cor(ctx["horizonte"], grupos)
    s = ctx["peso_cor"] * np.log(classes) + ctx["logs"]
    f = np.exp(s - s.max())
    f /= f.sum()
    saida = {"p": f, "frequencias": f, "modelo": None, "constante": None, "cor": classes, "cor_geral": geral}
    if ctx["entrada"] is not None:
        linhas = [[*coordenadas_cor(m), *ctx["entrada"]] for _, m in grupos]
        q = np.array([prop for prop, _ in grupos]) @ arvores.chances(_ARVORES, linhas)
        saida["p"], saida["constante"] = arvores.misturar(f, q, _DO_MODELO)
        da_classe = dict(zip(_DO_MODELO.tolist(), q.tolist()))
        saida["modelo"] = [da_classe.get(k) for k in range(len(f))]
    return saida


def desempenho_medido(horizonte, sigma, com_lugar, niveis):
    """Acerto em perfis reais com as mesmas informações, corte do conjunto de 90% e ganho de cada pergunta em aberto."""
    t = REFERENCIA["desempenho"][horizonte]
    tab, xs = t["com_local" if com_lugar else "sem_local"], t["sigmas"]
    evidencias, s = REFERENCIA["evidencias"], min(max(sigma, xs[0]), xs[-1])
    bits = sum(1 << i for i, e in enumerate(evidencias) if niveis[e] is not None)

    def ler(b, coluna):
        return interpolar(xs, [linha[b][coluna] for linha in tab], s) / 1000

    de, ate = max(i for i, x in enumerate(xs) if x <= s), min(i for i, x in enumerate(xs) if x >= s)
    proximas = [{"evidencia": e, "top1": ler(bits + (1 << i), 0), "ordem": ler(bits + (1 << i), 2)}
                for i, e in enumerate(evidencias) if niveis[e] is None]
    return {"n": t["completos"], "com_lugar": com_lugar, "evidencias": [e for e in evidencias if niveis[e] is not None],
            "top1": ler(bits, 0), "top3": ler(bits, 1), "ordem": ler(bits, 2),
            "corte": min(tab[de][bits][3], tab[ate][bits][3]) / 1000,       # o menor entre os dois erros vizinhos
            "proximas": sorted(proximas, key=lambda x: -x["top1"])}


def vizinhanca(lat, lon):
    """Perfis do levantamento com o centro da célula a até 1,5 grau do ponto."""
    if lat is None or lon is None:
        return None
    contagem = [0] * len(GRUPOS)
    for y, x, *pares in REFERENCIA["celulas"]:
        if (lat - (y + 0.5)) ** 2 + ((lon - (x + 0.5)) * math.cos(math.radians(lat))) ** 2 <= RAIO_VIZINHANCA ** 2:
            for k, q in zip(pares[::2], pares[1::2]):
                contagem[k] += q
    classes = sorted(((GRUPOS[k], q) for k, q in enumerate(contagem) if q), key=lambda x: -x[1])
    return {"raio_graus": RAIO_VIZINHANCA, "n": sum(contagem), "classes": [{"codigo": c, "n": q} for c, q in classes]}


# ----------------------------------------------------- composição e química --
def textura_da_argila(argila):
    """Grupo textural pela argila (%)."""
    return next(t for t, (_, ate) in LIMITES_TEXTURA.items() if argila < ate or ate == 100)


def rotulo_nivel(evidencia, nivel):
    """Nome do nível de uma evidência, em minúsculas."""
    return next(n["rotulo"] for n in _PERGUNTA[evidencia]["niveis"] if n["id"] == nivel).lower()


def _acumulada(q, x):
    """Distribuição acumulada, em linha reta entre os quantis medidos (contínua à direita nos empates)."""
    u = REFERENCIA["quantis"]
    if x < q[0]:
        return 0.0
    if x >= q[-1]:
        return 1.0
    i = len(q) - 2
    while q[i] > x:
        i -= 1
    return u[i] + (u[i + 1] - u[i]) * (x - q[i]) / (q[i + 1] - q[i])


def quantil_da_mistura(pesos, quantis, u, limites=None):
    """Menor x em que a mistura das distribuições das classes chega a u.

    Com limites (a, b), cada classe entra só com a parte dela dentro do intervalo; sem nenhuma parte ali, uniforme.
    """
    a, b = limites or (min(q[0] for q in quantis), max(q[-1] for q in quantis))
    cortes = []
    for q in quantis:
        lo = _acumulada(q, limites[0]) if limites else 0.0
        massa = _acumulada(q, limites[1]) - lo if limites else 1.0
        cortes.append((lo, massa) if massa > 1e-9 else None)
    for _ in range(50):
        meio, f = (a + b) / 2, 0.0
        for w, q, corte in zip(pesos, quantis, cortes):
            f += w * ((_acumulada(q, meio) - corte[0]) / corte[1] if corte
                      else (meio - limites[0]) / (limites[1] - limites[0]))
        if f >= u:
            b = meio
        else:
            a = meio
    return b


def faixa_medida(tabela, variavel, probs, limites=None):
    """P10, P50 e P90 medidos, na mistura das classes possíveis."""
    quem = [c for c in tabela if variavel in tabela[c] and probs[c] > 0]
    total, quantis = sum(probs[c] for c in quem), [tabela[c][variavel]["q"] for c in quem]
    pesos = [probs[c] / total for c in quem]
    return {chave: quantil_da_mistura(pesos, quantis, u, limites)
            for chave, u in (("min", .1), ("max", .9), ("est", .5))}


def composicao_medida(horizonte, probs, textura, argila_medida):
    """Argila, silte, areia e matéria orgânica (%) do horizonte da amostra."""
    t = REFERENCIA["faixas"][horizonte]
    if argila_medida is None:
        argila = faixa_medida(t, "argila", probs, LIMITES_TEXTURA[textura] if textura else None)
    else:
        argila = {"min": argila_medida, "max": argila_medida, "est": argila_medida}
    silte, sobra = faixa_medida(t, "silte", probs), 100 - argila["est"]
    silte["est"] = min(silte["est"], sobra)
    silte["min"] = min(silte["min"], silte["est"])
    return {"argila": argila, "silte": silte, "mo": faixa_medida(t, "mo", probs),
            "areia": {"min": max(0, 100 - argila["max"] - silte["max"]),
                      "max": max(0, 100 - argila["min"] - silte["min"]), "est": sobra - silte["est"]},
            "grupo_textural": rotulo_nivel("textura", textura_da_argila(argila["est"]))}


# ------------------------------------------------------------------ textos --
def numero(x, casas):
    """Número com vírgula decimal."""
    return f"{x:.{casas}f}".replace(".", ",")


def enumerar(itens):
    """"a, b e c"."""
    return "".join(itens) if len(itens) < 2 else ", ".join(itens[:-1]) + " e " + itens[-1]


def pedido_de(evidencia):
    """Como pedir a evidência a quem está no campo."""
    return _PERGUNTA[evidencia]["pedido"]


def _vezes(r, igual, diferente):
    """"2,4 vezes mais comum" a partir da razão entre a frequência na classe e a de referência."""
    if 0.87 <= r <= 1.15:
        return "tão comum " + igual
    x = r if r > 1 else 1 / r
    return (numero(x, 0 if x >= 9.95 else 1) + (" vez" if x < 1.95 else " vezes") + (" mais" if r > 1 else " menos")
            + " comum " + diferente)


def _em_porcento(x):
    return "menos de 1%" if x < 0.005 else f"{math.floor(100 * x + 0.5)}%"


def motivos_da_classe(k, notacao, pr, ctx, op):
    """Por que a classe k recebeu essa probabilidade: cada fator comparado com a média dos perfis medidos."""
    na_classe = ("nesta classe quanto na média dos perfis", "nesta classe que na média dos perfis")
    cod, modelo = GRUPOS[k], op.get("modelo_probs")
    saida = [f"Cor úmida {cor.formatar_munsell(notacao)}: {_vezes(pr['cor'][k] / pr['cor_geral'], *na_classe)}",
             f"Critério do SiBCS: {CLASSES[cod]['criterio_cor']}"]
    for f in ctx["fatores"]:
        if f["id"] == "lugar":
            if op["bioma"]:
                onde = "Em volta do ponto" if op["lat"] is not None else f"No bioma {op['bioma']}"
                saida.append(f"{onde}, esta classe é "
                             + _vezes(f["valores"][k] / f["geral"][k], "quanto no país", "que no país"))
        elif f["id"] == "modelo":
            saida.append("Modelo treinado com fotos (TensorFlow): "
                         + (_em_porcento(modelo[cod]) if cod in modelo else "classe sem fotos de treino"))
        else:
            if f["id"] == "mosqueado":
                nome = "Mosqueado na foto"
            else:
                nivel = (numero(op["gradiente"], 2) if f["id"] == "gradiente"
                         else rotulo_nivel(f["id"], REFERENCIA["niveis"][f["id"]][f["nivel"]]))
                nome = f"{_PERGUNTA[f['id']]['rotulo']} ({nivel})"
            saida.append(f"{nome}: {_vezes(f['valores'][k] / f['geral'], *na_classe)}")
    if pr["modelo"]:
        chance = pr["modelo"][k]
        saida.append("Modelo treinado em perfis: "
                     + ("não avalia esta classe, que tem poucos perfis medidos" if chance is None
                        else f"sozinho daria {_em_porcento(chance)} a esta classe; as frequências, "
                             f"{_em_porcento(pr['frequencias'][k])}"))
    return saida


def conta_da_classificacao(ctx, pr):
    """Os fatores e pesos usados, para o laudo refazer a conta: frequências(k) = Π fator(k)^peso ÷ Σ; e, com o modelo
    treinado, P(k) = constante · √(frequências(k) · modelo(k))."""
    def por_classe(xs):
        return dict(zip(GRUPOS, (float(x) for x in xs)))

    fatores = [{"id": "cor", "nivel": None, "peso": ctx["peso_cor"], "valores": por_classe(pr["cor"])}]
    for f in ctx["fatores"]:
        niveis = REFERENCIA["niveis"].get(f["id"])
        fatores.append({"id": f["id"], "nivel": niveis[f["nivel"]] if niveis else None, "peso": f["peso"],
                        "valores": por_classe(f["valores"])})
    modelo = pr["modelo"] and {"constante": float(pr["constante"]), "frequencias": por_classe(pr["frequencias"]),
                               "chance": dict(zip(GRUPOS, pr["modelo"]))}
    return {"classes": list(GRUPOS), "horizonte": ctx["horizonte"], "erro_cor": ctx["sigma"], "fatores": fatores,
            "modelo": modelo}
