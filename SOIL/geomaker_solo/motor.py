"""Motor de análise do GeoMaker Solo (espelhado em web/motor.js).

Fluxo: recorte central -> correção da luz pela folha branca (opcional) e pelo perfil do aparelho (opcional) ->
remoção de pixels que não são solo -> k-means em CIELAB -> cor Munsell de cada grupo -> cor úmida e seca ->
probabilidade de cada classe do SiBCS medida em perfis reais (classificacao.py: cor x lugar x respostas de campo, junto
com o modelo treinado nos mesmos perfis) -> incerteza por Monte Carlo -> composição medida -> aptidão das culturas.
"""
import math

import numpy as np

from . import classificacao as cls
from . import cor
from .biomas import detectar_bioma
from .dados import CALIBRACAO, CLASSES, CONFORMAL, CULTURAS, PERFIL_TEXTURAL, REFERENCIA

VERSAO_MOTOR = "2.1.0"  # classificação medida em perfis reais: docs/CLASSIFICACAO_ESPEC.md
MAX_PONTOS = 12000
HORIZONTES = ("A", "B")
N_SIMULACOES = 100
SEMENTE = 12345
CHANCE_MOTIVO = 0.2     # chance mínima para um motivo aparecer na aptidão das culturas
TEXTURAS = cor.TEXTURAS
PROFUNDIDADE_CLASSE = {"ate_50": "raso", "50_a_100": "medio", "mais_de_100": "profundo"}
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
def preparar_pixels(rgb, area=0.7, ref_branco=None, luz=None):
    """Recorta o centro da imagem (fração `area` de cada lado) e corrige a luz pela folha branca.

    Retorna (pixels N x 3, largura, altura) do recorte.
    """
    rgb = np.asarray(rgb, dtype=float)
    alt, larg = rgb.shape[:2]
    a = min(max(float(area), 0.2), 1.0)
    cw, ch = max(1, _arred(larg * a)), max(1, _arred(alt * a))
    x0, y0 = (larg - cw) // 2, (alt - ch) // 2
    px = rgb[y0:y0 + ch, x0:x0 + cw, :3].reshape(-1, 3)
    if ref_branco is not None:
        px = cor.balancear_branco(px, ref_branco, luz)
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


def filtrar_solo(px, perfil_cor=None):
    """Remove reflexos, fundo, sombras, vegetação e objetos azuis.

    perfil_cor: calibração do aparelho (cor corrigida = A · cor + b, em CIELAB), ou None.
    """
    lab = cor.rgb_para_lab(px)
    if perfil_cor:
        lab = lab @ np.array(perfil_cor["A"], float).T + np.array(perfil_cor["b"], float)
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


def _mosqueado(grupos):
    vermelho = any(g["prop"] >= 0.1 and g["umida"]["h"] <= 6 and g["umida"]["c"] >= 4 for g in grupos)
    claro = any(g["prop"] >= 0.1 and g["umida"]["c"] <= 2.5 and g["umida"]["v"] >= 4.5 for g in grupos)
    return vermelho and claro


def _grupos_de_cor(px, lab, k, estado, textura, corrigido):
    """Agrupa as cores do solo e lê cada grupo na carta de Munsell, seco e úmido."""
    passo = int(math.ceil(len(px) / MAX_PONTOS))
    px, lab = px[::passo], lab[::passo]
    centros, rotulos = kmeans(lab, k)
    grupos = []
    for j in range(len(centros)):
        membros = rotulos == j
        n = int(membros.sum())
        if n == 0:
            continue
        lab_c = lab[membros].mean(axis=0)
        medida = cor.munsell_de_lab(lab_c)
        grupos.append({"prop": n / len(lab), "lab": lab_c.tolist(),
                       "rgb": (cor.lab_para_rgb(lab_c) if corrigido else px[membros].mean(axis=0)).tolist(),
                       "medida": medida,
                       "umida": medida if estado == "umido" else cor.converter_umidade(medida, "umido", textura),
                       "seca": medida if estado == "seco" else cor.converter_umidade(medida, "seco", textura)})
    return sorted(grupos, key=lambda g: (-g["prop"], g["lab"][0]))


# -------------------------------------------------------------- incerteza ---
def _umida_simulada(m, estado, textura, rng):
    """Cor úmida de uma simulação: na amostra seca, soma o desvio medido da conversão (em unidades Munsell)."""
    if estado == "umido":
        return m
    u, dp = cor.mudar_umidade(m, "umido", textura), REFERENCIA["umidade"]["umido"]["dp"]
    zh, zv, zc = rng.normal(), rng.normal(), rng.normal()
    return {"gley": m["gley"], "notacao": m["notacao"], "h": min(max(u["h"] + dp["h"] * zh, 0.0), 15.0),
            "v": max(u["v"] + dp["v"] * zv, 1.5), "c": u["c"] if m["gley"] else max(u["c"] + dp["c"] * zc, 0.0)}


def _incerteza(ctx, grupos, estado, textura, sigma_lab, topo, n=N_SIMULACOES):
    """Propaga o erro da câmera (ruído gaussiano em CIELAB) e o da conversão seco -> úmido até a classificação."""
    rng, codigos = Aleatorio(SEMENTE), cls.CODIGOS
    vencedoras, prob_topo, dominantes, desvio = {}, [], [], 0.0
    for _ in range(n):
        grupos_umida = []
        for i, g in enumerate(grupos):
            e = [sigma_lab * rng.normal() for _ in range(3)]
            if i == 0:
                desvio += math.hypot(math.hypot(e[0], e[1]), e[2])
            m = cor.munsell_de_lab([g["lab"][j] + e[j] for j in range(3)])
            grupos_umida.append((g["prop"], _umida_simulada(m, estado, textura, rng)))
        p = cls.probabilidades(ctx, grupos_umida)["p"]
        venc = codigos[int(np.argmax(p[:len(codigos)]))]
        vencedoras[venc] = vencedoras.get(venc, 0) + 1
        prob_topo.append(float(p[topo]))
        dominantes.append(grupos_umida[0][1])
    freq = sorted(((c, q / n) for c, q in vencedoras.items()), key=lambda x: (-x[1], x[0]))

    def faixa(xs):
        return [_percentil(xs, 0.05), _percentil(xs, 0.95)]

    return {"metodo": "Monte Carlo (erro de cor em CIELAB)", "n": n, "semente": SEMENTE,
            "sigma_lab": sigma_lab, "conversao": estado != "umido", "delta_e_medio": desvio / n,
            "estabilidade": vencedoras.get(codigos[topo], 0) / n,
            "frequencia": [{"codigo": c, "freq": f} for c, f in freq],
            "prob_intervalo": faixa(prob_topo),
            "munsell_umida": {ch: faixa([m[ch] for m in dominantes]) for ch in ("h", "v", "c")}}


# ------------------------------------------- perfil e conjunto de predição ---
def _numero(x):
    if x is None or isinstance(x, bool):
        return None
    try:
        v = float(str(x).strip().replace(",", "."))
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def _teor_argila(x):
    """Teor de argila informado, em %, ou None."""
    v = _numero(x)
    return v if v is not None and 0 < v <= 100 else None


def relacao_textural(argila_a, argila_b, transicao_abrupta=False, regras=None):
    """Gradiente textural entre os horizontes A e B pelos critérios do SiBCS.

    argila_a, argila_b: teor de argila (%) do A e do B (laboratório ou estimativa ao tato).
    transicao_abrupta: a passagem do A (ou E) para o B ocupa até 7,5 cm.
    Devolve None sem os dois teores; senão a relação B/A, o limite do SiBCS para a argila do A,
    se atende ao gradiente do B textural e se há mudança textural abrupta.
    """
    regras = regras or PERFIL_TEXTURAL
    a, b = _teor_argila(argila_a), _teor_argila(argila_b)
    if a is None or b is None:
        return None
    lim, dec = regras["limites"], cls.numero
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
    texto = (f"Relação textural B/A = {dec(rt, 2)} (argila {dec(a, 0)}% no A e {dec(b, 0)}% no B); o SiBCS pede mais "
             f"de {dec(limite, 1)} quando o A tem {faixa} de argila: "
             + ("atende ao gradiente do B textural, presente em Argissolos, Luvissolos e Planossolos." if atende else
                "não atende ao gradiente do B textural, como nos Latossolos e Nitossolos (um Argissolo ainda é "
                "possível se houver cerosidade)."))
    if abrupta:
        texto += " Há mudança textural abrupta, comum em Planossolos."
    elif abrupta is False:
        texto += " Transição curta, mas sem o salto de argila da mudança textural abrupta."
    return {"argila_a": a, "argila_b": b, "relacao": rt, "limite": limite, "atende_b_textural": atende,
            "mudanca_abrupta": abrupta, "texto": texto}


def conjunto_predicao(classes, desempenho, conformal=None, fora_lista=None):
    """Classes que passam do corte: o conjunto que deve conter a verdadeira em 90% dos casos.

    Com conformal["qhat"] numérico, vale o corte 1 - q̂ das amostras confirmadas de quem usa o app; senão, o corte
    medido nos perfis reais com as mesmas informações (Angelopoulos & Bates, 2023). O app diz que as informações não
    bastam quando o conjunto fica vazio ou tem mais de duas classes sem uma ordem em comum.
    """
    conformal = CONFORMAL if conformal is None else conformal
    qhat = conformal.get("qhat")
    calibrado, dec = qhat is not None, cls.numero
    if not calibrado and not desempenho:
        return None
    corte = 1 - qhat if calibrado else desempenho["corte"]
    cobertura = 1 - (conformal["alfa"] if calibrado else REFERENCIA["alfa"])
    membros = [c["codigo"] for c in classes if corte <= 0 or c["prob"] >= corte]
    outras, n = fora_lista is not None and fora_lista >= corte, len(membros)
    ordens = sorted({CLASSES[c]["ordem"] for c in membros})
    ordem, motivo = ordens[0] if len(ordens) == 1 and not outras else None, None
    if not n:
        motivo = "nenhuma classe chega ao corte: amostra atípica para os dados medidos"
    elif n + outras > 2 and ordem is None:
        motivo = (f"o conjunto tem {n}" + (" classes" if n > 1 else " classe")
                  + (" de ordens diferentes" if len(ordens) > 1 else "") + (", e pode ser outra" if outras else ""))
    texto = f"Conjunto de {dec(100 * cobertura, 0)}%: {cls.enumerar(membros) if n else 'nenhuma classe'}. "
    if calibrado:
        texto += f"Corte calibrado com amostras de classe confirmada (n = {conformal.get('n_calibracao') or 0})."
    else:
        texto += (f"O corte foi medido em {desempenho['n']:,} perfis".replace(",", ".")
                  + " descritos por pedólogos, com as mesmas informações.")
    if outras:
        texto += " Também pode ser uma classe que o app não traz."
    if motivo:
        pedir = [cls.pedido_de(x["evidencia"]) for x in (desempenho or {}).get("proximas", [])[:2]]
        texto += (f" As informações não bastam para apontar uma classe ({motivo}): "
                  + (f"informe {cls.enumerar(pedir)}" if pedir else "informe o perfil completo a um profissional")
                  + (", ou" if pedir else " ou") + " envie amostra ao laboratório.")
    elif n == 1:
        texto += " Só uma classe do app passa do corte: confirme no campo antes de decidir."
    elif ordem:
        texto += f" Todas são {ordem}: a ordem (1º nível do SiBCS) fica indicada; o 2º nível, não."
    else:
        texto += " Duas classes possíveis: confirme no campo qual delas."
    return {"tipo": "conformal" if calibrado else "perfis", "cobertura_alvo": cobertura, "corte": corte,
            "classes": membros, "outras": outras, "ordem_comum": ordem, "abster": motivo is not None, "motivo": motivo,
            "texto": texto, "qhat": qhat,
            "n_calibracao": conformal.get("n_calibracao") if calibrado else desempenho["n"]}


# --------------------------------------------------------------- culturas ---
def aptidao_cultura(attrs, cult, bioma):
    """Aptidão do solo e do clima (bioma) para uma cultura, com os motivos. Níveis de 0 (inapta) a 3 (alta)."""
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
    if attrs["textura"] == "arenosa" and not cult["tolera_arenoso"]:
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
    return {"solo": solo, "clima": clima, "final": solo if clima is None else min(solo, clima), "motivos": motivos}


def _nivel_mediano(pesos):
    """Maior nível que tem pelo menos metade da probabilidade nele ou acima dele."""
    acima = 0.0
    for i in range(len(pesos) - 1, 0, -1):
        acima += pesos[i]
        if acima >= 0.5 - 1e-12:
            return i
    return 0


def _aptidao_nas_classes(nome, probs, bioma, visto):
    """Aptidão ponderada pelas classes possíveis; o observado no campo vale no lugar do típico da classe."""
    finais, solos, peso_motivo, clima = [0.0] * 4, [0.0] * 4, {}, None
    total = sum(probs[c] for c in CLASSES)
    for codigo, cl in CLASSES.items():
        attrs = {**cl["atributos"], **{k: v for k, v in visto.items() if v}}
        w, a = probs[codigo] / total, aptidao_cultura(attrs, CULTURAS[nome], bioma)
        finais[a["final"]] += w
        solos[a["solo"]] += w
        clima = a["clima"]
        for m in a["motivos"]:
            peso_motivo[m] = peso_motivo.get(m, 0.0) + w
    chance, final, solo = min(1, finais[2] + finais[3]), _nivel_mediano(finais), _nivel_mediano(solos)
    motivos = sorted((m for m, w in peso_motivo.items() if w >= CHANCE_MOTIVO),
                     key=lambda m: (-cor.nove_casas(peso_motivo[m]), m))
    return {"nome": nome, "solo": NIVEIS[solo], "clima": None if clima is None else NIVEIS[clima],
            "final": NIVEIS[final], "chance": chance, "nota": cor.nove_casas(final + chance),
            "motivos": [m if peso_motivo[m] >= 0.995 else f"{m} (chance de {_arred(100 * peso_motivo[m])}%)"
                        for m in motivos]}


def analisar_pixels(rgb, lat=None, lon=None, umidade="seco", textura=None, area=0.7,
                    k=4, ref_branco=None, modelo_probs=None, peso_modelo=1.0, bioma=None,
                    horizonte=None, profundidade_cm=None, simulacoes=N_SIMULACOES,
                    argila_a=None, argila_b=None, transicao_abrupta=False, luz=None, perfil_cor=None, modelo=True,
                    profundidade_solo=None, drenagem=None, estrutura=None, cerosidade=None, relevo=None):
    """Analisa uma imagem (array H x W x 3, 0-255) e retorna o resultado completo.

    horizonte: 'A' (superficial), 'B' (subsuperficial, o usado pelo SiBCS) ou None.
    profundidade_cm: profundidade da coleta (só registro). simulacoes: 0 desliga a incerteza.
    argila_a, argila_b, transicao_abrupta: perfil com dois horizontes (relacao_textural()).
    ref_branco, luz: cor da folha branca na foto e a luz do local ('ar_livre' ou 'interior').
    perfil_cor: calibração do aparelho ({id, A, b, sigma}); só vale com a folha branca.
    modelo_probs, peso_modelo: chances de um modelo de fotos (TensorFlow). modelo: False deixa de fora o modelo
    treinado em perfis (só as frequências).
    profundidade_solo, drenagem, estrutura, cerosidade, relevo: respostas de campo (códigos de dados.PERGUNTAS).
    """
    niveis = REFERENCIA["niveis"]

    def escolha(evidencia, valor):
        return valor if valor in niveis[evidencia] else None

    estado, horizonte = "umido" if umidade == "umido" else "seco", horizonte if horizonte in HORIZONTES else None
    h, bioma = "A" if horizonte == "A" else "B", detectar_bioma(lat, lon) if bioma is None else bioma
    bnome, alertas, tato = bioma["nome"], [], escolha("textura", textura)
    perfil = relacao_textural(argila_a, argila_b, bool(transicao_abrupta))
    argila_a, argila_b = _teor_argila(argila_a), _teor_argila(argila_b)
    argila_medida = argila_a if h == "A" else argila_b   # a do horizonte da foto vale mesmo sem a do outro
    textura = tato or (None if argila_medida is None else cls.textura_da_argila(argila_medida))
    visto = {"profundidade_solo": escolha("profundidade", profundidade_solo), "drenagem": escolha("drenagem", drenagem),
             "estrutura": escolha("estrutura", estrutura), "cerosidade": escolha("cerosidade", cerosidade),
             "relevo": escolha("relevo", relevo)}
    com_folha = ref_branco is not None
    if perfil_cor and not com_folha:
        alertas.append("A calibração do aparelho não foi usada: ela só vale com a folha branca na foto.")
    perfil_cor, luz = perfil_cor if com_folha and perfil_cor else None, cor.luz_valida(luz) if com_folha else None
    erro = CALIBRACAO["erro"]
    camera = (max(erro["minimo"], perfil_cor["sigma"]) if perfil_cor else erro["papel" if com_folha else "sem_papel"])
    conversao = REFERENCIA["umidade"]["conversao"]["erro_conversao"] if estado == "seco" else 0
    erro = {"camera": camera, "conversao": conversao, "total": math.hypot(camera, conversao)}

    px, _, _ = preparar_pixels(rgb, area, ref_branco, luz)
    total = len(px)
    px_ok, lab_ok, excluidos = filtrar_solo(px, perfil_cor)
    if len(px_ok) < 200:
        raise ValueError("Pouco solo visível na área analisada. Aproxime a câmera da amostra, "
                         "evite sombras, reflexos e vegetação.")
    if len(px_ok) < 0.4 * total:
        alertas.append("Mais de 60% da área foi descartada (reflexo, fundo claro, sombra ou vegetação). "
                       "Aproxime a câmera ou reduza a área analisada.")
    grupos = _grupos_de_cor(px_ok, lab_ok, k, estado, textura, bool(perfil_cor))
    dom, mosqueado = grupos[0], _mosqueado(grupos)

    pedido = {"horizonte": h, "sigma": erro["total"], "lat": lat, "lon": lon, "bioma": bnome, "textura": textura,
              "gradiente": perfil["relacao"] if perfil else None, **visto, "mosqueado": mosqueado,
              "modelo_probs": modelo_probs, "peso_modelo": peso_modelo, "modelo": modelo}
    ctx = cls.contexto(**pedido)
    pr = cls.probabilidades(ctx, [(g["prop"], g["umida"]) for g in grupos])
    probs, fora_lista = dict(zip(cls.CODIGOS, (float(x) for x in pr["p"]))), float(pr["p"][-1])
    ranking = sorted(cls.CODIGOS, key=lambda c: -probs[c])
    classes = [{"codigo": c, "nome": CLASSES[c]["nome"], "prob": probs[c],
                "motivos": cls.motivos_da_classe(cls.CODIGOS.index(c), dom["umida"]["notacao"], pr, ctx, pedido)
                if pos < 3 else []} for pos, c in enumerate(ranking)]
    por_ordem = {}
    for c, cl in CLASSES.items():
        por_ordem[cl["ordem"]] = por_ordem.get(cl["ordem"], 0.0) + probs[c]

    desempenho = cls.desempenho_medido(h, erro["total"], bnome is not None, ctx["niveis"])
    baixa, alta = REFERENCIA["limites_confianca"]
    p1 = probs[ranking[0]]
    confianca, incerteza = "alta" if p1 >= alta else "moderada" if p1 >= baixa else "baixa", None
    if simulacoes:
        incerteza = _incerteza(ctx, grupos, estado, textura, camera, cls.CODIGOS.index(ranking[0]), simulacoes)
        if incerteza["estabilidade"] < 0.5:
            confianca = "baixa"
        elif incerteza["estabilidade"] < 0.8 and confianca == "alta":
            confianca = "moderada"

    quimica = {ch: cls.faixa_medida(REFERENCIA["faixas"]["quimica"], ch, probs)
               for ch in ("ph", "ctc_t", "v_pct", "m_pct")}
    if dom["umida"]["v"] <= 3 and dom["umida"]["c"] <= 3:
        mo_txt = "Cor escura: sugere teor de matéria orgânica mais alto (ou horizonte A)."
    elif dom["umida"]["v"] >= 5.5 and dom["umida"]["c"] <= 3:
        mo_txt = "Cor clara: sugere pouca matéria orgânica e/ou perda de ferro."
    else:
        mo_txt = "Cor intermediária: matéria orgânica provavelmente baixa a média."
    campo = {"drenagem": visto["drenagem"], "profundidade": PROFUNDIDADE_CLASSE.get(visto["profundidade_solo"]),
             "textura": textura}
    culturas = [_aptidao_nas_classes(nome, probs, bnome, campo) for nome in CULTURAS]
    culturas.sort(key=lambda c: (-c["nota"], -NIVEIS.index(c["solo"]), c["nome"]))

    if horizonte == "A":
        alertas.append("Amostra do horizonte A: a matéria orgânica escurece a cor e os critérios de cor do SiBCS "
                       "valem para o horizonte B. Para classificar, colete também abaixo de 30–50 cm.")
    if incerteza and incerteza["estabilidade"] < 0.6:
        alertas.append(f"Classe sensível à medição da cor: em {_arred(100 * (1 - incerteza['estabilidade']))}% das "
                       "simulações de erro de câmera a classe mais provável muda. Use a folha branca e luz difusa "
                       "e responda às perguntas de campo.")
    if bnome is None:
        alertas.append("Coordenadas fora do Brasil ou não informadas: a classificação não usou o lugar.")
    if confianca == "baixa":
        falta = desempenho["proximas"]
        alertas.append("Confiança baixa: com o que foi informado, várias classes são possíveis."
                       + (f" A informação que mais ajuda agora é {cls.pedido_de(falta[0]['evidencia'])}." if falta
                          else " Confirme no campo com um profissional."))

    return {
        "versao_motor": VERSAO_MOTOR,
        "entrada": {"lat": lat, "lon": lon, "umidade": estado, "textura": textura,
                    "textura_origem": "tato" if tato else "argila" if textura else None,
                    "horizonte": horizonte, "profundidade_cm": profundidade_cm,
                    "argila_a": argila_a, "argila_b": argila_b,
                    "transicao_abrupta": bool(transicao_abrupta) if perfil else None, **visto,
                    "area": area, "k": k, "balanco_branco": com_folha,
                    "ref_branco": [float(v) for v in ref_branco[:3]] if com_folha else None, "luz": luz,
                    "ganhos": cor.ganhos_branco(ref_branco, luz).tolist() if com_folha else None,
                    "perfil_cor": perfil_cor, "modelo_treinado": bool(modelo_probs)},
        "bioma": bioma,
        "pixels": {"total": total, "validos": int(len(px_ok)), "excluidos": excluidos},
        "grupos": grupos,
        "mosqueado": mosqueado,
        "indice_avermelhamento": cor.indice_avermelhamento(dom["seca"]),
        "materia_organica_cor": mo_txt,
        "classes": classes,
        "fora_lista": fora_lista,
        "ordens": [{"ordem": o, "prob": p} for o, p in sorted(por_ordem.items(), key=lambda x: -x[1])],
        "erro_cor": erro,
        "desempenho": desempenho,
        "vizinhanca": cls.vizinhanca(lat, lon),
        "confianca": confianca,
        "incerteza": incerteza,
        "conjunto": conjunto_predicao(classes, desempenho, None, fora_lista),
        "perfil": perfil,
        "composicao": cls.composicao_medida(h, probs, textura, argila_medida),
        "quimica": quimica,
        "culturas": culturas,
        "conta": cls.conta_da_classificacao(ctx, pr),
        "alertas": alertas,
    }
