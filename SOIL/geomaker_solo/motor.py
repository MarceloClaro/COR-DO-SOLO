"""Motor de análise do GeoMaker Solo (espelhado em web/motor.js).

Fluxo: recorte central -> balanço de branco (opcional) -> remoção de pixels que
não são solo -> k-means em CIELAB -> cor Munsell de cada grupo -> cor úmida e
seca -> probabilidade de cada classe do SiBCS (cor x textura x bioma x modelo
treinado opcional) -> incerteza por Monte Carlo -> composição provável ->
aptidão das culturas.
"""
import math

import numpy as np

from . import cor
from .biomas import detectar_bioma
from .dados import CLASSES, CONFORMAL, CULTURAS, PERFIL_TEXTURAL, PRIORIS

VERSAO_MOTOR = "1.2.0"
MAX_PONTOS = 12000
SIGMA = {"h": 1.25, "v": 0.6, "c": 1.0}
# Horizonte A (superficial): a matéria orgânica escurece a cor (valor e croma menores);
# os critérios de cor do SiBCS valem para o horizonte B, então a cor pesa menos.
SIGMA_HORIZONTE_A = {"h": 1.25, "v": 1.2, "c": 1.6}
HORIZONTES = ("A", "B")
# Incerteza: erro típico da cor medida por celular (desvio por canal CIELAB).
# Com papel branco o erro médio fica perto de ΔE 2,4; sem ele, perto de ΔE 4.
SIGMA_LAB = {"com_branco": 1.5, "sem_branco": 2.5}
N_SIMULACOES = 100
SEMENTE = 12345
ALVO_MC = 0.9  # fração das simulações que o conjunto Monte Carlo (não calibrado) precisa reunir
TEXTURAS = ("arenosa", "media", "argilosa", "muito_argilosa")
ARGILA_TEXTURA = {"arenosa": (2, 15, 8), "media": (15, 35, 25),
                  "argilosa": (35, 60, 47), "muito_argilosa": (60, 85, 70)}
NIVEIS = ["Inapta", "Baixa", "Média", "Alta"]
NIVEL_CLIMA = {"A": 3, "M": 2, "B": 1, "X": 0}


def _arred(x):
    """Arredondamento igual ao Math.round do JavaScript."""
    return int(math.floor(x + 0.5))


class Aleatorio:
    """Gerador mulberry32 (32 bits), idêntico ao do web/motor.js: simulações reproduzíveis."""

    def __init__(self, semente):
        self.a = semente & 0xFFFFFFFF

    def __call__(self):
        self.a = (self.a + 0x6D2B79F5) & 0xFFFFFFFF
        t = self.a
        t = ((t ^ (t >> 15)) * (t | 1)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

    def normal(self):
        """Box-Muller (só o cosseno)."""
        u1 = 1.0 - self()
        u2 = self()
        return math.sqrt(-2.0 * math.log(u1)) * math.cos(2.0 * math.pi * u2)


def _percentil(valores, q):
    ordem = sorted(valores)
    pos = q * (len(ordem) - 1)
    i = int(math.floor(pos))
    f = pos - i
    return ordem[i] * (1 - f) + ordem[i + 1] * f if i + 1 < len(ordem) else ordem[i]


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


def pertinencia_cor(perfil, m, sigma=None):
    """Quanto a cor úmida m = {h, v, c} combina com o perfil de cor da classe (0-1)."""
    sigma = sigma or SIGMA
    mv = _trapezio(m["v"], perfil["v"][0], perfil["v"][1], sigma["v"])
    mc = _trapezio(m["c"], perfil["c"][0], perfil["c"][1], sigma["c"])
    mh = 1.0
    if perfil["h"] is not None:
        mh = _trapezio(m["h"], perfil["h"][0], perfil["h"][1], sigma["h"])
        mh = mh ** min(1.0, m["c"] / 2.0)  # matiz pouco confiável em cores acinzentadas
    return mh * mv * mc


def _mosqueado(grupos):
    vermelho = any(g["prop"] >= 0.1 and g["umida"]["h"] <= 6 and g["umida"]["c"] >= 4 for g in grupos)
    claro = any(g["prop"] >= 0.1 and g["umida"]["c"] <= 2.5 and g["umida"]["v"] >= 4.5 for g in grupos)
    return vermelho and claro


def _umida_hvc(m, estado, textura):
    """H/V/C da cor úmida (mesma conta de cor.converter_umidade, sem montar a notação)."""
    if estado == "umido":
        return {"h": m["h"], "v": m["v"], "c": m["c"]}
    dv = cor.DELTA_VALOR.get(textura, 1.5)
    return {"h": m["h"], "v": max(1.5, m["v"] - dv),
            "c": m["c"] + cor.DELTA_CROMA if m["c"] >= 1 else m["c"]}


def _pontuar(grupos_umida, textura, prioris, mosqueado, modelo_probs, peso_modelo, sigma, fator_perfil=None):
    """Pontuação (não normalizada) de cada classe. grupos_umida: lista de (proporção, cor úmida).

    fator_perfil: fatores da relação textural B/A por classe (relacao_textural()), ou None.
    """
    pontos = {}
    for codigo, cl in CLASSES.items():
        l_cor = sum(prop * pertinencia_cor(cl["cor"], um, sigma) for prop, um in grupos_umida) + 0.01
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
        if fator_perfil:
            p *= fator_perfil.get(codigo, 1.0)
        pontos[codigo] = p
    return pontos


def _vencedora(pts):
    """Classe de maior pontuação; no empate, a que vem antes em CLASSES."""
    return max(pts, key=lambda c: (pts[c], -list(CLASSES).index(c)))


def _incerteza(grupos, estado, textura, prioris, mosqueado, modelo_probs, peso_modelo, sigma,
               sigma_lab, topo, n=N_SIMULACOES, semente=SEMENTE, fator_perfil=None):
    """Propaga o erro de medição da cor (ruído gaussiano em CIELAB) até a classificação."""
    rng = Aleatorio(semente)
    vencedoras, prob_topo, hs, vs, cs = {}, [], [], [], []
    for _ in range(n):
        grupos_umida = []
        for g in grupos:
            lab = [g["lab"][j] + sigma_lab * rng.normal() for j in range(3)]
            grupos_umida.append((g["prop"], _umida_hvc(cor.munsell_de_lab(lab), estado, textura)))
        pts = _pontuar(grupos_umida, textura, prioris, mosqueado, modelo_probs, peso_modelo, sigma, fator_perfil)
        soma = sum(pts.values())
        venc = _vencedora(pts)
        vencedoras[venc] = vencedoras.get(venc, 0) + 1
        prob_topo.append(pts[topo] / soma)
        dom = grupos_umida[0][1]
        hs.append(dom["h"])
        vs.append(dom["v"])
        cs.append(dom["c"])
    freq = sorted(((c, k / n) for c, k in vencedoras.items()), key=lambda x: (-x[1], x[0]))

    def faixa(xs):
        return [_percentil(xs, 0.05), _percentil(xs, 0.95)]

    return {"metodo": "Monte Carlo (erro de cor em CIELAB)", "n": n, "semente": semente,
            "sigma_lab": sigma_lab, "estabilidade": vencedoras.get(topo, 0) / n,
            "frequencia": [{"codigo": c, "freq": f} for c, f in freq],
            "prob_intervalo": faixa(prob_topo),
            "munsell_umida": {"h": faixa(hs), "v": faixa(vs), "c": faixa(cs)}}


def _dec(x, casas):
    return f"{x:.{casas}f}".replace(".", ",")


def _numero(x):
    if x is None or isinstance(x, bool):
        return None
    try:
        v = float(str(x).strip().replace(",", "."))
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def relacao_textural(argila_a, argila_b, transicao_abrupta=False, regras=None):
    """Gradiente textural entre os horizontes A e B pelos critérios do SiBCS.

    argila_a, argila_b: teor de argila (%) do A e do B (laboratório ou estimativa ao tato).
    transicao_abrupta: a passagem do A (ou E) para o B ocupa até 7,5 cm.
    Devolve None sem os dois teores; senão a relação B/A, o limite do SiBCS para a argila do A,
    se atende ao B textural, se há mudança textural abrupta e o fator de cada classe.
    """
    regras = regras or PERFIL_TEXTURAL
    a, b = _numero(argila_a), _numero(argila_b)
    if a is None or b is None or not (0 < a <= 100 and 0 < b <= 100):
        return None
    lim = regras["limites"]
    if a > 40:
        limite, faixa = lim["acima_de_40"], "mais de 40%"
    elif a >= 15:
        limite, faixa = lim["de_15_a_40"], "15 a 40%"
    else:
        limite, faixa = lim["abaixo_de_15"], "menos de 15%"
    rt = b / a
    atende = rt > limite
    abrupta = None
    if transicao_abrupta:
        abrupta = b >= 2 * a if a < 20 else b - a >= 20
    fatores = dict(regras["fatores_atende" if atende else "fatores_nao_atende"])
    if abrupta:
        for c, f in regras["fatores_mudanca_abrupta"].items():
            fatores[c] = fatores.get(c, 1.0) * f
    texto = (
        f"Relação textural B/A = {_dec(rt, 2)} (argila {_dec(a, 0)}% no A e {_dec(b, 0)}% no B); o SiBCS pede mais de "
        f"{_dec(limite, 1)} quando o A tem {faixa} de argila: "
        + (
            "atende ao B textural, o que favorece Argissolos, Luvissolos e Planossolos e desfavorece Latossolos e "
            "Nitossolos."
            if atende
            else "não atende ao B textural pelo gradiente, o que favorece Latossolos e Nitossolos (Argissolos ainda "
            "são possíveis se houver cerosidade)."
        )
    )
    if abrupta:
        texto += " Mudança textural abrupta: favorece Planossolos."
    elif abrupta is False:
        texto += " Transição curta, mas sem o salto de argila da mudança textural abrupta."
    return {"argila_a": a, "argila_b": b, "relacao": rt, "limite": limite, "atende_b_textural": atende,
            "mudanca_abrupta": abrupta, "fatores": fatores, "texto": texto}


def conjunto_predicao(classes, incerteza, conformal=None):
    """Conjunto de classes que deve conter a verdadeira, ou a abstenção.

    Calibrado (conformal["qhat"] numérico): split conformal, entram as classes com p ≥ 1 − q̂ e a
    cobertura de 1 − α vale em média (Angelopoulos & Bates, 2023). Sem calibração: as classes que
    mais venceram no Monte Carlo até reunir 90% das simulações, sem garantia de cobertura.
    O app se abstém quando o conjunto fica vazio ou tem mais de duas classes de ordens diferentes.
    """
    conformal = CONFORMAL if conformal is None else conformal
    qhat = conformal.get("qhat")
    if qhat is not None:
        limiar = 1 - qhat
        membros = [c["codigo"] for c in classes if limiar <= 0 or c["prob"] >= limiar]
        tipo, cobertura = "conformal", 1 - conformal["alfa"]
    elif incerteza:
        membros, acumulado = [], 0.0
        for f in incerteza["frequencia"]:
            membros.append(f["codigo"])
            acumulado += f["freq"]
            if acumulado >= ALVO_MC - 1e-9:
                break
        tipo, cobertura = "monte_carlo", ALVO_MC
    else:
        return None
    ordens = sorted({CLASSES[c]["ordem"] for c in membros if c in CLASSES})
    ordem = ordens[0] if len(ordens) == 1 and all(c in CLASSES for c in membros) else None
    if not membros:
        motivo = "nenhuma classe chega ao limiar calibrado (amostra atípica para os dados de calibração)"
    elif len(membros) > 2 and ordem is None:
        motivo = f"o conjunto tem {len(membros)} classes de ordens diferentes"
    else:
        motivo = None
    lista = ", ".join(membros) if membros else "nenhuma classe"
    if tipo == "conformal":
        texto = (f"Conjunto conformal calibrado (cobertura de {_dec(100 * cobertura, 0)}%, "
                 f"n = {conformal.get('n_calibracao', 0)} análises com classe confirmada): {lista}.")
    else:
        texto = (f"Conjunto Monte Carlo (não calibrado): {lista} reúne(m) {_dec(100 * ALVO_MC, 0)}% das simulações; "
                 "sem garantia estatística de cobertura até a calibração com amostras de referência.")
    if motivo:
        texto += (
            f" Abstenção: não identificável só pela imagem com a confiança exigida ({motivo}); "
            "descreva o perfil (horizontes A e B, textura, estrutura, cerosidade) ou envie amostra ao laboratório."
        )
    elif len(membros) == 1:
        texto += " Classe única: identificação firme para esta foto."
    elif ordem:
        texto += f" Todas são {ordem}: a ordem (1º nível do SiBCS) está definida; o 2º nível, não."
    else:
        texto += " Duas classes possíveis: confirme no campo qual delas."
    return {"tipo": tipo, "cobertura_alvo": cobertura, "classes": membros, "ordem_comum": ordem,
            "abster": motivo is not None, "motivo": motivo, "texto": texto,
            "qhat": qhat, "n_calibracao": conformal.get("n_calibracao") if tipo == "conformal" else None}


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
                    k=4, ref_branco=None, modelo_probs=None, peso_modelo=1.0, bioma=None,
                    horizonte=None, profundidade_cm=None, simulacoes=N_SIMULACOES,
                    argila_a=None, argila_b=None, transicao_abrupta=False):
    """Analisa uma imagem (array H x W x 3, 0-255) e retorna o resultado completo.

    horizonte: 'A' (superficial), 'B' (subsuperficial, o usado pelo SiBCS) ou None.
    profundidade_cm: profundidade da coleta (só registro). simulacoes: 0 desliga a incerteza.
    argila_a, argila_b, transicao_abrupta: perfil com dois horizontes (relacao_textural()).
    """
    textura = textura if textura in TEXTURAS else None
    estado = "umido" if umidade == "umido" else "seco"
    horizonte = horizonte if horizonte in HORIZONTES else None
    sigma = SIGMA_HORIZONTE_A if horizonte == "A" else SIGMA
    perfil = relacao_textural(argila_a, argila_b, bool(transicao_abrupta))
    fator_perfil = perfil["fatores"] if perfil else None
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
    pts = _pontuar([(g["prop"], g["umida"]) for g in grupos], textura, prioris, mosqueado,
                   modelo_probs, peso_modelo, sigma, fator_perfil)
    soma = sum(pts.values())
    probs = {c: p / soma for c, p in pts.items()}
    ranking = sorted(probs, key=lambda c: -probs[c])

    dom = grupos[0]
    classes = []
    for pos, codigo in enumerate(ranking):
        cl = CLASSES[codigo]
        item = {"codigo": codigo, "nome": cl["nome"], "prob": probs[codigo], "motivos": []}
        if pos < 3:
            pc = pertinencia_cor(cl["cor"], dom["umida"], sigma)
            item["motivos"].append(
                f"Cor úmida {cor.formatar_munsell(dom['umida']['notacao'])} "
                + ("compatível" if pc >= 0.5 else "parcialmente compatível" if pc >= 0.15 else "pouco compatível")
                + f" com a classe ({cl['criterio_cor']})")
            pr = prioris.get(codigo, 0.3) if prioris else None
            if pr is not None:
                freq = "frequente" if pr >= 6 else "ocasional" if pr >= 2 else "rara"
                item["motivos"].append(f"Classe {freq} no bioma {bnome}")
            if textura:
                lt = cl["textura"][textura]
                item["motivos"].append(f"Textura ao tato '{textura.replace('_', ' ')}' "
                                       + ("compatível" if lt >= 0.6 else "pouco compatível"))
            if mosqueado and codigo in ("FF", "GX"):
                item["motivos"].append("Cores variegadas (mosqueados) detectadas na imagem")
            fp = fator_perfil.get(codigo, 1.0) if fator_perfil else 1.0
            if fp != 1.0:
                item["motivos"].append(
                    f"Relação textural B/A {_dec(perfil['relacao'], 2)} "
                    + ("(gradiente de B textural)" if perfil["atende_b_textural"] else "(sem gradiente de B textural)")
                    + (" e mudança textural abrupta" if perfil["mudanca_abrupta"] else "")
                    + (": favorece a classe" if fp > 1 else ": desfavorece a classe")
                )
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
    incerteza = None
    if simulacoes:
        sigma_lab = SIGMA_LAB["com_branco" if ref_branco is not None else "sem_branco"]
        incerteza = _incerteza(grupos, estado, textura, prioris, mosqueado, modelo_probs, peso_modelo,
                               sigma, sigma_lab, ranking[0], n=simulacoes, fator_perfil=fator_perfil)
        est = incerteza["estabilidade"]
        if est < 0.5:
            confianca = "baixa"
        elif est < 0.8 and confianca == "alta":
            confianca = "moderada"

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

    if horizonte == "A":
        alertas.append("Amostra do horizonte A: a matéria orgânica escurece a cor e os critérios de cor do SiBCS "
                       "valem para o horizonte B. Para classificar, colete também abaixo de 30–50 cm.")
    if incerteza and incerteza["estabilidade"] < 0.6:
        alertas.append(f"Classe sensível à medição da cor: em {100 * (1 - incerteza['estabilidade']):.0f}% das "
                       "simulações de erro de câmera a classe mais provável muda. Use papel branco, luz difusa "
                       "e informe a textura ao tato.")
    if bnome is None:
        alertas.append("Coordenadas fora do Brasil ou não informadas: a classificação usou só a imagem.")
    if confianca == "baixa":
        alertas.append("Confiança baixa: as classes mais prováveis têm cores parecidas. "
                       "Informe a textura ao tato e confirme no campo.")

    return {
        "versao_motor": VERSAO_MOTOR,
        "entrada": {"lat": lat, "lon": lon, "umidade": estado, "textura": textura,
                    "horizonte": horizonte, "profundidade_cm": profundidade_cm,
                    "argila_a": perfil["argila_a"] if perfil else None,
                    "argila_b": perfil["argila_b"] if perfil else None,
                    "transicao_abrupta": bool(transicao_abrupta) if perfil else None,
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
        "incerteza": incerteza,
        "conjunto": conjunto_predicao(classes, incerteza),
        "perfil": perfil,
        "composicao": composicao,
        "quimica": quimica,
        "culturas": culturas,
        "alertas": alertas,
    }
