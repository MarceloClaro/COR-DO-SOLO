"""Motor de análise do GeoMaker Solo (espelhado em web/motor.js).

Fluxo: recorte central -> balanço de branco (opcional) -> remoção de pixels que
não são solo -> k-means em CIELAB -> cor Munsell de cada grupo -> cor úmida e
seca -> probabilidade de cada classe do SiBCS (cor x textura x bioma x modelo
treinado opcional) -> composição provável -> aptidão das culturas.
"""
import math

import numpy as np

from . import cor
from .biomas import detectar_bioma
from .dados import CLASSES, CULTURAS, PRIORIS

VERSAO_MOTOR = "1.0.0"
MAX_PONTOS = 12000
SIGMA = {"h": 1.25, "v": 0.6, "c": 1.0}
TEXTURAS = ("arenosa", "media", "argilosa", "muito_argilosa")
ARGILA_TEXTURA = {"arenosa": (2, 15, 8), "media": (15, 35, 25),
                  "argilosa": (35, 60, 47), "muito_argilosa": (60, 85, 70)}
NIVEIS = ["Inapta", "Baixa", "Média", "Alta"]
NIVEL_CLIMA = {"A": 3, "M": 2, "B": 1, "X": 0}


def _arred(x):
    """Arredondamento igual ao Math.round do JavaScript."""
    return int(math.floor(x + 0.5))


# ----------------------------------------------------------------- pixels ---
def preparar_pixels(rgb, area=0.7, ref_branco=None):
    """Recorta o centro da imagem (fração `area` de cada lado) e aplica balanço de branco.

    Retorna (pixels N x 3, largura, altura) do recorte.
    """
    rgb = np.asarray(rgb, dtype=float)
    alt, larg = rgb.shape[:2]
    a = min(max(float(area), 0.2), 1.0)
    cw, ch = max(1, _arred(larg * a)), max(1, _arred(alt * a))
    x0, y0 = (larg - cw) // 2, (alt - ch) // 2
    px = rgb[y0:y0 + ch, x0:x0 + cw, :3].reshape(-1, 3)
    if ref_branco is not None:
        px = cor.balancear_branco(px, ref_branco)
    return px, cw, ch


def mascara_solo(lab):
    """Classifica cada pixel: 0 = solo; 1 reflexo; 2 fundo branco/cinza (papel, azulejo);
    3 sombra; 4 vegetação; 5 objeto azul."""
    L, a, b = lab[:, 0], lab[:, 1], lab[:, 2]
    motivo = np.zeros(len(lab), dtype=int)
    motivo[(b < -6)] = 5
    motivo[(a < -8)] = 4
    motivo[(L < 12)] = 3
    motivo[(L > 78) & (np.hypot(a, b) < 5)] = 2
    motivo[(L > 92)] = 1
    return motivo


def filtrar_solo(px):
    """Remove reflexos, fundo, sombras, vegetação e objetos azuis."""
    lab = cor.rgb_para_lab(px)
    motivo = mascara_solo(lab)
    nomes = ["brilho", "fundo", "sombra", "vegetacao", "azul"]
    excl = {n: int((motivo == i + 1).sum()) for i, n in enumerate(nomes)}
    valido = motivo == 0
    return px[valido], lab[valido], excl


def kmeans(pontos, k, iteracoes=25):
    """K-means determinístico (centros iniciais nos quantis de L*)."""
    n = len(pontos)
    k = max(1, min(k, n))
    ordem = np.argsort(pontos[:, 0], kind="stable")
    centros = np.array([pontos[ordem[min(n - 1, int(math.floor((i + 0.5) * n / k)))]]
                        for i in range(k)], dtype=float)
    rotulos = np.zeros(n, dtype=int)
    for _ in range(iteracoes):
        d = ((pontos[:, None, :] - centros[None, :, :]) ** 2).sum(axis=2)
        rotulos = np.argmin(d, axis=1)
        novos = centros.copy()
        for j in range(k):
            membros = pontos[rotulos == j]
            if len(membros):
                novos[j] = membros.mean(axis=0)
        mudanca = np.abs(novos - centros).max()
        centros = novos
        if mudanca < 1e-3:
            break
    d = ((pontos[:, None, :] - centros[None, :, :]) ** 2).sum(axis=2)
    return centros, np.argmin(d, axis=1)


# ---------------------------------------------------------- classificação ---
def _trapezio(x, lo, hi, s):
    if x < lo:
        return math.exp(-0.5 * ((lo - x) / s) ** 2)
    if x > hi:
        return math.exp(-0.5 * ((x - hi) / s) ** 2)
    return 1.0


def pertinencia_cor(perfil, m):
    """Quanto a cor úmida m = {h, v, c} combina com o perfil de cor da classe (0-1)."""
    mv = _trapezio(m["v"], perfil["v"][0], perfil["v"][1], SIGMA["v"])
    mc = _trapezio(m["c"], perfil["c"][0], perfil["c"][1], SIGMA["c"])
    mh = 1.0
    if perfil["h"] is not None:
        mh = _trapezio(m["h"], perfil["h"][0], perfil["h"][1], SIGMA["h"])
        mh = mh ** min(1.0, m["c"] / 2.0)  # matiz pouco confiável em cores acinzentadas
    return mh * mv * mc


def _mosqueado(grupos):
    vermelho = any(g["prop"] >= 0.1 and g["umida"]["h"] <= 6 and g["umida"]["c"] >= 4 for g in grupos)
    claro = any(g["prop"] >= 0.1 and g["umida"]["c"] <= 2.5 and g["umida"]["v"] >= 4.5 for g in grupos)
    return vermelho and claro


def _faixa_ponderada(probs, chave_grupo, chave):
    lo = sum(p * CLASSES[c][chave_grupo][chave][0] for c, p in probs.items())
    hi = sum(p * CLASSES[c][chave_grupo][chave][1] for c, p in probs.items())
    return {"min": lo, "max": hi, "est": (lo + hi) / 2}


def _grupo_textural(argila):
    if argila < 15:
        return "arenosa"
    if argila < 35:
        return "média"
    if argila < 60:
        return "argilosa"
    return "muito argilosa"


def aptidao_cultura(attrs, cult, bioma, textura_usuario=None):
    """Aptidão do solo e do clima (bioma) para uma cultura, com os motivos."""
    pen, motivos = 0, []
    dren, ench = attrs["drenagem"], cult["encharcamento"]
    if ench == "exige":
        p = {"boa": 2, "moderada": 1}.get(dren, 0)
        if p:
            pen -= p
            motivos.append("solo bem drenado: não segura a lâmina d'água")
    elif dren == "ma":
        p = {"sensivel": 2, "neutro": 1}.get(ench, 0)
        if p:
            pen -= p
            motivos.append("solo mal drenado: exige drenagem")
    elif dren == "imperfeita" and ench == "sensivel":
        pen -= 1
        motivos.append("drenagem imperfeita: risco de encharcamento")
    if attrs["profundidade"] == "raso" and cult["raiz"] in ("media", "profunda"):
        pen -= 2 if cult["raiz"] == "profunda" else 1
        motivos.append("solo raso limita as raízes")
    textura = textura_usuario or attrs["textura"]
    if textura == "arenosa" and not cult["tolera_arenoso"]:
        pen -= 1
        motivos.append("textura arenosa: retém pouca água e poucos nutrientes")
    if attrs["fertilidade"] == "baixa" and cult["exigente"]:
        pen -= 1
        motivos.append("fertilidade natural baixa para cultura exigente (corrigível)")
    restr = attrs["restricoes"]
    if "erosao" in restr and cult["ciclo"] == "anual":
        pen -= 1
        motivos.append("alto risco de erosão em cultivo anual")
    if "pedregosidade" in restr and cult["mecanizada"]:
        pen -= 1
        motivos.append("pedregosidade/relevo dificultam a mecanização")
    if "argila_expansiva" in restr and cult["ciclo"] == "perene":
        pen -= 1
        motivos.append("argila expansiva danifica raízes de perenes")
    if ("horizontes_coesos" in restr or "plintita" in restr) and cult["raiz"] == "profunda":
        pen -= 1
        motivos.append("camada coesa ou plintita restringe raízes profundas")
    if "lixiviacao" in restr and cult["exigente"]:
        pen -= 1
        motivos.append("perda de nutrientes por lixiviação")
    if "subsidencia" in restr and cult["mecanizada"]:
        pen -= 1
        motivos.append("solo orgânico afunda com drenagem e tráfego")
    solo = max(0, 3 + pen)
    clima = NIVEL_CLIMA[cult["clima"].get(bioma, "M")] if bioma else None
    if clima is not None and clima < 3:
        motivos.append({2: "clima do bioma com restrições", 1: "clima do bioma pouco favorável",
                        0: "clima do bioma inadequado ou restrição legal"}[clima])
    final = solo if clima is None else min(solo, clima)
    return {"solo": NIVEIS[solo], "clima": None if clima is None else NIVEIS[clima],
            "final": NIVEIS[final], "nota": final * 10 + solo, "motivos": motivos}


def analisar_pixels(rgb, lat=None, lon=None, umidade="seco", textura=None, area=0.7,
                    k=4, ref_branco=None, modelo_probs=None, peso_modelo=1.0, bioma=None):
    """Analisa uma imagem (array H x W x 3, 0-255) e retorna o resultado completo."""
    textura = textura if textura in TEXTURAS else None
    estado = "umido" if umidade == "umido" else "seco"
    if bioma is None:
        bioma = detectar_bioma(lat, lon)
    alertas = []

    px, _, _ = preparar_pixels(rgb, area, ref_branco)
    total = len(px)
    px_ok, lab_ok, excluidos = filtrar_solo(px)
    if len(px_ok) < 200:
        raise ValueError("Pouco solo visível na área analisada. Aproxime a câmera da amostra, "
                         "evite sombras, reflexos e vegetação.")
    if len(px_ok) < 0.4 * total:
        alertas.append("Mais de 60% da área foi descartada (reflexo, fundo claro, sombra ou vegetação). "
                       "Aproxime a câmera ou reduza a área analisada.")
    passo = int(math.ceil(len(px_ok) / MAX_PONTOS))
    px_k, lab_k = px_ok[::passo], lab_ok[::passo]

    centros, rotulos = kmeans(lab_k, k)
    grupos = []
    for j in range(len(centros)):
        membros = rotulos == j
        n = int(membros.sum())
        if n == 0:
            continue
        lab_c = lab_k[membros].mean(axis=0)
        medida = cor.munsell_de_lab(lab_c)
        umida = medida if estado == "umido" else cor.converter_umidade(medida, "umido", textura)
        seca = medida if estado == "seco" else cor.converter_umidade(medida, "seco", textura)
        grupos.append({"prop": n / len(lab_k), "lab": lab_c.tolist(),
                       "rgb": px_k[membros].mean(axis=0).tolist(),
                       "medida": medida, "umida": umida, "seca": seca})
    grupos.sort(key=lambda g: (-g["prop"], g["lab"][0]))

    mosqueado = _mosqueado(grupos)
    bnome = bioma["nome"]
    prioris = PRIORIS.get(bnome) if bnome else None
    pontos = {}
    for codigo, cl in CLASSES.items():
        l_cor = sum(g["prop"] * pertinencia_cor(cl["cor"], g["umida"]) for g in grupos) + 0.01
        if mosqueado and codigo == "FF":
            l_cor *= 3.0
        elif mosqueado and codigo == "GX":
            l_cor *= 1.5
        l_tex = cl["textura"][textura] if textura else 1.0
        prior = (prioris.get(codigo, 0.3) if prioris else 1.0) ** 0.7
        p = l_cor * l_tex * prior
        if modelo_probs:  # classe fora do treino recebe peso neutro (1/n)
            pm = modelo_probs.get(codigo, 1.0 / len(modelo_probs))
            p *= (pm + 0.01) ** peso_modelo
        pontos[codigo] = {"p": p, "l_cor": l_cor, "prior": prioris.get(codigo, 0.3) if prioris else None}
    soma = sum(v["p"] for v in pontos.values())
    probs = {c: v["p"] / soma for c, v in pontos.items()}
    ranking = sorted(probs, key=lambda c: -probs[c])

    dom = grupos[0]
    classes = []
    for pos, codigo in enumerate(ranking):
        cl = CLASSES[codigo]
        item = {"codigo": codigo, "nome": cl["nome"], "prob": probs[codigo], "motivos": []}
        if pos < 3:
            pc = pertinencia_cor(cl["cor"], dom["umida"])
            item["motivos"].append(
                f"Cor úmida {cor.formatar_munsell(dom['umida']['notacao'])} "
                + ("compatível" if pc >= 0.5 else "parcialmente compatível" if pc >= 0.15 else "pouco compatível")
                + f" com a classe ({cl['criterio_cor']})")
            pr = pontos[codigo]["prior"]
            if pr is not None:
                freq = "frequente" if pr >= 6 else "ocasional" if pr >= 2 else "rara"
                item["motivos"].append(f"Classe {freq} no bioma {bnome}")
            if textura:
                lt = cl["textura"][textura]
                item["motivos"].append(f"Textura ao tato '{textura.replace('_', ' ')}' "
                                       + ("compatível" if lt >= 0.6 else "pouco compatível"))
            if mosqueado and codigo in ("FF", "GX"):
                item["motivos"].append("Cores variegadas (mosqueados) detectadas na imagem")
            if modelo_probs:
                item["motivos"].append(f"Modelo treinado (TensorFlow): {100 * modelo_probs[codigo]:.0f}%"
                                       if codigo in modelo_probs else "Modelo treinado: classe sem fotos de treino")
        classes.append(item)

    p1, p2 = probs[ranking[0]], probs[ranking[1]]
    if p1 >= 0.5 and p1 - p2 >= 0.2:
        confianca = "alta"
    elif p1 >= 0.25 and p1 - p2 >= 0.08:
        confianca = "moderada"
    else:
        confianca = "baixa"

    top = {c: probs[c] for c in ranking[:5]}
    s = sum(top.values())
    top = {c: p / s for c, p in top.items()}
    argila = _faixa_ponderada(top, "composicao", "argila")
    if textura:
        lo, hi, est = ARGILA_TEXTURA[textura]
        argila = {"min": lo, "max": hi, "est": est}
    silte = _faixa_ponderada(top, "composicao", "silte")
    mo = _faixa_ponderada(top, "composicao", "mo")
    areia_est = max(0.0, 100 - argila["est"] - silte["est"])
    composicao = {
        "argila": argila, "silte": silte, "mo": mo,
        "areia": {"min": max(0.0, 100 - argila["max"] - silte["max"]),
                  "max": max(0.0, 100 - argila["min"] - silte["min"]), "est": areia_est},
        "grupo_textural": _grupo_textural(argila["est"]),
    }
    quimica = {ch: _faixa_ponderada(top, "quimica", ch) for ch in ("ph", "ctc_t", "v_pct", "m_pct")}
    rr = cor.indice_avermelhamento(dom["seca"])
    if dom["umida"]["v"] <= 3 and dom["umida"]["c"] <= 3:
        mo_txt = "Cor escura: sugere teor de matéria orgânica mais alto (ou horizonte A)."
    elif dom["umida"]["v"] >= 5.5 and dom["umida"]["c"] <= 3:
        mo_txt = "Cor clara: sugere pouca matéria orgânica e/ou perda de ferro."
    else:
        mo_txt = "Cor intermediária: matéria orgânica provavelmente baixa a média."

    principal = CLASSES[ranking[0]]
    culturas = []
    for nome, cult in CULTURAS.items():
        apt = aptidao_cultura(principal["atributos"], cult, bnome, textura)
        culturas.append({"nome": nome, **apt})
    culturas.sort(key=lambda c: (-c["nota"], c["nome"]))

    if bnome is None:
        alertas.append("Coordenadas fora do Brasil ou não informadas: a classificação usou só a imagem.")
    if confianca == "baixa":
        alertas.append("Confiança baixa: as classes mais prováveis têm cores parecidas. "
                       "Informe a textura ao tato e confirme no campo.")

    return {
        "versao_motor": VERSAO_MOTOR,
        "entrada": {"lat": lat, "lon": lon, "umidade": estado, "textura": textura,
                    "area": area, "k": k, "balanco_branco": ref_branco is not None,
                    "modelo_treinado": bool(modelo_probs)},
        "bioma": bioma,
        "pixels": {"total": total, "validos": int(len(px_ok)), "excluidos": excluidos},
        "grupos": grupos,
        "mosqueado": mosqueado,
        "indice_avermelhamento": rr,
        "materia_organica_cor": mo_txt,
        "classes": classes,
        "confianca": confianca,
        "composicao": composicao,
        "quimica": quimica,
        "culturas": culturas,
        "alertas": alertas,
    }
