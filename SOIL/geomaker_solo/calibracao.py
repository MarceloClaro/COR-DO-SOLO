"""Calibração da cor no celular: folha branca, aparelho e cartela (docs/CALIBRACAO_ESPEC.md).

Mesmas contas de web/calibracao.js. O ajuste do aparelho usa aqui a solução de mínimos quadrados do NumPy, e não a
eliminação escrita no app: as duas contas se conferem em tests/test_calibracao.py.
"""
import math

import numpy as np

from .cor import (
    alvo_folha, ganhos_branco, linear_para_lab, linear_para_srgb, luz_valida, rgb_para_lab, srgb_para_linear)
from .dados import CALIBRACAO

_LUMINANCIA = np.array([0.2126729, 0.7151522, 0.0721750])
_CANAIS = ("vermelho", "verde", "azul")
RAIO_PONTO = 0.012
_MODELOS = (("nenhum", "sem correção"), ("reta", "uma reta por canal"), ("afim", "mistura dos três canais"))


def _n(x, casas):
    texto = f"{x:.{casas}f}"
    if float(texto) == 0:
        texto = f"{0:.{casas}f}"
    return texto.replace("-", "\u2212").replace(".", ",")


def _pct(x, casas=0):
    return _n(100 * x, casas) + "%"


def _arredondar(x):
    return math.floor(x + 0.5)


def _linear(ref):
    return srgb_para_linear(np.asarray(ref, dtype=float) / 255.0)


# ---------------------------------------------------------------- câmera ---
def camera(tags):
    """Tags EXIF (por número) -> aparelho, exposição e se o branco foi travado pela pessoa."""
    tags = tags or {}

    def texto(t):
        v = tags.get(t)
        return v.strip() or None if isinstance(v, str) else None

    marca, modelo = texto(0x010F), texto(0x0110)
    s, f, iso = (tags.get(t) for t in (0x829A, 0x829D, 0x8827))
    repete = bool(marca and modelo and modelo.lower().startswith(marca.lower()))
    return {
        "fabricante": marca, "modelo": modelo,
        "nome": (f"{marca} " if marca and not repete else "") + modelo if modelo else marca,
        "exposicao_s": s, "abertura": f, "iso": iso,
        "ev100": math.log2(f * f / s) - math.log2(iso / 100) if s and f and iso else None,
        "branco_manual": tags[0xA403] == 1 if 0xA403 in tags else None,
        "exposicao_manual": tags[0xA402] == 1 if 0xA402 in tags else None,
        "flash": bool(tags[0x9209] & 1) if 0x9209 in tags else None}


def sugerir_luz(cam, claridade):
    """Ar livre ou local fechado pela luz que chega à folha: o EV da câmera corrigido pela claridade da folha."""
    if not cam or cam["ev100"] is None or not claridade > 0:
        return None
    ev = cam["ev100"] + math.log2(claridade / alvo_folha("ar_livre")[1])
    return {"luz": "ar_livre" if ev >= CALIBRACAO["limites"]["ev_ar_livre"] else "interior", "ev": ev}


# ---------------------------------------------------------- folha branca ---
def _aviso(qual, valor=""):
    return {"id": qual, "texto": CALIBRACAO["textos"][qual].replace("{}", valor)}


def avaliar_folha(rgb, luz=None):
    """Confere a foto da folha sozinha: luz pareja, sem estourar, nem escura, e branca (80% centrais do quadro)."""
    lim, g = CALIBRACAO["limites"], CALIBRACAO["ganho"]
    alt, larg = rgb.shape[:2]
    x0, y0 = int(larg * 0.1), int(alt * 0.1)
    area = np.asarray(rgb, dtype=float)[y0:alt - y0, x0:larg - x0, :3]
    h, w = area.shape[:2]
    luminancia = _linear(area) @ _LUMINANCIA
    linha, coluna = np.arange(h) * 3 // h, np.arange(w) * 3 // w
    partes = [np.median(luminancia[np.ix_(linha == j, coluna == i)]) for j in range(3) for i in range(3)]
    uniformidade = max(partes) / max(min(partes), 1e-4)
    ref = np.median(area.reshape(-1, 3), axis=0)
    lab, ganhos = rgb_para_lab(ref), ganhos_branco(ref, luz)
    corrigida = linear_para_lab(_linear(ref) * ganhos)
    limite = [c for c, v in zip(_CANAIS, ganhos) if v <= g["min"] or v >= g["max"]]
    estourado = float((area >= lim["nivel_estouro"]).any(axis=2).mean())
    problemas, avisos = [], []
    if estourado > lim["fracao_estouro"]:
        problemas.append(_aviso("estourada", _pct(estourado)))
    if lab[0] < lim["L_min"]:
        problemas.append(_aviso("escura"))
    if uniformidade > lim["uniforme_max"]:
        problemas.append(_aviso("sombra", _pct(uniformidade - 1)))
    elif uniformidade > lim["uniforme"]:
        avisos.append(_aviso("luz_desigual", _pct(uniformidade - 1)))
    if math.hypot(lab[1], lab[2]) > lim["croma_max"]:
        problemas.append(_aviso("cor"))
    if limite:
        avisos.append(_aviso("ganho_limite"))
    return {"ok": not problemas, "problemas": problemas, "avisos": avisos, "ref": ref.tolist(), "lab": lab.tolist(),
            "luz": luz_valida(luz), "claridade": float(_linear(ref)[1]), "uniformidade": float(uniformidade),
            "estourado": estourado, "ganhos": ganhos.tolist(), "ganhos_no_limite": limite,
            "corrigida": corrigida.tolist(),
            "delta_e": float(np.linalg.norm(corrigida - CALIBRACAO["folha"][luz_valida(luz)]["lab"]))}


def _blocos(rgb):
    """Blocos quadrados da foto: cor média em luz linear, variação da claridade e fração de pontos estourados."""
    alt, larg = rgb.shape[:2]
    lado = max(4, _arredondar(max(larg, alt) / CALIBRACAO["busca"]["divisoes"]))
    nx, ny = larg // lado, alt // lado
    x0, y0 = (larg - nx * lado) // 2, (alt - ny * lado) // 2
    area = np.asarray(rgb, dtype=float)[y0:y0 + ny * lado, x0:x0 + nx * lado, :3].reshape(ny, lado, nx, lado, 3)
    cinza, lin = area.mean(axis=4), _linear(area).mean(axis=(1, 3))
    variancia = (cinza ** 2).mean(axis=(1, 3)) - cinza.mean(axis=(1, 3)) ** 2
    lab = linear_para_lab(lin)
    return {"lado": lado, "nx": nx, "ny": ny, "x0": x0, "y0": y0, "larg": larg, "alt": alt, "lin": lin, "lab": lab,
            "croma": np.hypot(lab[..., 1], lab[..., 2]), "desvio": np.sqrt(np.maximum(variancia, 0)) / 2.55,
            "estourado": (area >= CALIBRACAO["limites"]["nivel_estouro"]).any(axis=4).mean(axis=(1, 3))}


def _manchas(g, serve):
    """Junta blocos vizinhos parecidos que passam em `serve`; cada mancha sai na ordem de leitura (linha a linha)."""
    visto, saida = np.zeros(serve.shape, bool), []
    for inicio in map(tuple, np.argwhere(serve)):
        if visto[inicio]:
            continue
        visto[inicio], fila, membros = True, [inicio], []
        while fila:
            j, i = fila.pop()
            membros.append((j, i))
            for q in ((j, i - 1), (j, i + 1), (j - 1, i), (j + 1, i)):
                if not (0 <= q[0] < g["ny"] and 0 <= q[1] < g["nx"]) or visto[q] or not serve[q]:
                    continue
                if np.linalg.norm(g["lab"][q] - g["lab"][j, i]) <= CALIBRACAO["busca"]["vizinho"]:
                    visto[q] = True
                    fila.append(q)
        saida.append(sorted(membros))
    return saida


def _resumir(g, membros):
    """Cor média da mancha pelos blocos de dentro (os da borda misturam a cor vizinha) e um ponto dela para mostrar."""
    tem, (cy, cx) = set(membros), np.mean(membros, axis=0)
    dentro = [(j, i) for j, i in membros if {(j - 1, i), (j + 1, i), (j, i - 1), (j, i + 1)} <= tem] or membros
    melhor, menor = dentro[0], math.inf
    for j, i in dentro:
        d = (i - cx) ** 2 + (j - cy) ** 2
        if d < menor - 1e-12:
            melhor, menor = (j, i), d
    lin = np.mean([g["lin"][q] for q in dentro], axis=0)
    return {"x": (g["x0"] + (melhor[1] + 0.5) * g["lado"]) / g["larg"],
            "y": (g["y0"] + (melhor[0] + 0.5) * g["lado"]) / g["alt"],
            "ref": (linear_para_srgb(lin) * 255).tolist(), "lab": linear_para_lab(lin).tolist(),
            "claridade": float(lin[1]), "area": len(membros) / (g["nx"] * g["ny"]),
            "estourado": float(np.mean([g["estourado"][q] for q in dentro]))}


def achar_folha(rgb):
    """Acha a folha na foto do solo: a mancha mais clara e menos colorida, lisa e sem estourar. Sem candidata: None."""
    b, g = CALIBRACAO["busca"], _blocos(rgb)
    serve = ((g["lab"][..., 0] >= b["L_min"]) & (g["croma"] <= b["croma_max"]) & (g["desvio"] <= b["desvio_max"])
             & (g["estourado"] <= CALIBRACAO["limites"]["fracao_estouro"]))
    melhor, nota = None, -math.inf
    for m in _manchas(g, serve):
        if len(m) < b["blocos_min"] or len(m) / serve.size > b["area_max"]:
            continue
        r = _resumir(g, m)
        nova = r["lab"][0] - math.hypot(r["lab"][1], r["lab"][2]) / 2
        if nova > nota + 1e-12:
            melhor, nota = r, nova
    return melhor


def folha_no_ponto(rgb, fx, fy):
    """Folha tocada pela pessoa: a mancha lisa em volta do ponto (fx, fy em frações da foto). Ponto escuro: None."""
    g = _blocos(rgb)
    i = min(max(math.floor((fx * g["larg"] - g["x0"]) / g["lado"]), 0), g["nx"] - 1)
    j = min(max(math.floor((fy * g["alt"] - g["y0"]) / g["lado"]), 0), g["ny"] - 1)
    alvo = g["lab"][j, i]
    if alvo[0] < CALIBRACAO["limites"]["L_min"]:
        return None
    parecidos = np.linalg.norm(g["lab"] - alvo, axis=2) <= CALIBRACAO["busca"]["vizinho"]
    minha = next(m for m in _manchas(g, parecidos) if (j, i) in m)
    return {**_resumir(g, minha), "x": fx, "y": fy}


def folha_da_foto(rgb, ponto=None, procurar=False):
    """Folha de uma foto do lote: no ponto da planilha (x, y de 0 a 1) ou, se pedido, achada sozinha. Sem folha: None.

    Ponto fora da foto, escuro ou estourado é ValueError, com o motivo.
    """
    textos = CALIBRACAO["textos"]
    if ponto is None:
        return achar_folha(rgb) if procurar else None
    if not all(0 <= p <= 1 for p in ponto):
        raise ValueError(textos["ponto_fora"])
    achada = folha_no_ponto(rgb, *ponto)
    if achada is None:
        raise ValueError(textos["ponto_escuro"])
    if achada["estourado"] > CALIBRACAO["limites"]["fracao_estouro"]:
        raise ValueError(textos["ponto_estourado"])
    return achada


def cor_no_ponto(rgb, fx, fy, ganhos=(1, 1, 1), raio=RAIO_PONTO):
    """Cor em volta de um ponto da foto, já corrigida pelos ganhos da folha: lê uma ficha da carta ou o solo ao lado."""
    alt, larg = rgb.shape[:2]
    r = max(1, _arredondar(raio * max(larg, alt)))
    x, y = min(larg - 1, max(0, math.floor(fx * larg))), min(alt - 1, max(0, math.floor(fy * alt)))
    janela = np.asarray(rgb, dtype=float)[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1, :3]
    lin, cinza = _linear(janela).mean(axis=(0, 1)) * np.asarray(ganhos, dtype=float), janela.mean(axis=2)
    return {"lab": linear_para_lab(lin).tolist(), "rgb": (linear_para_srgb(np.minimum(lin, 1)) * 255).tolist(),
            "desvio": math.sqrt(max((cinza ** 2).mean() - cinza.mean() ** 2, 0)) / 2.55}


def _sinal(x, casas, unidade):
    """Número com sinal; o que arredonda para zero sai sem ele."""
    t = _n(abs(x), casas)
    return ("" if not t.strip("0,") else "\u2212" if x < 0 else "+") + t + unidade


def comparar_folhas(so, no_solo, cam1=None, cam2=None):
    """A mesma folha nas duas fotos: quanto o celular mudou o branco (R/G e B/G) e a exposição, e se a luz mudou."""
    a, b = _linear(so["ref"]), _linear(no_solo["ref"])
    rg, bg, ev = (b[0] / b[1]) / (a[0] / a[1]) - 1, (b[2] / b[1]) / (a[2] / a[1]) - 1, math.log2(b[1] / a[1])
    tem_ev = bool(cam1 and cam2) and cam1["ev100"] is not None and cam2["ev100"] is not None
    luz, maior = ev - (cam1["ev100"] - cam2["ev100"]) if tem_ev else None, max(abs(rg), abs(bg))
    mesma = bool(maior <= CALIBRACAO["limites"]["mudanca_branco"])
    if mesma:
        texto = ("entre a foto da folha e a do solo, o celular mudou o branco em "
                 f"{_sinal(100 * rg, 0, '%')} (vermelho) e {_sinal(100 * bg, 0, '%')} (azul) e a exposição em "
                 f"{_sinal(ev, 1, ' EV')}")
        if luz is not None:
            texto += f"; descontados os ajustes da câmera, a luz do lugar mudou {_sinal(luz, 1, ' EV')}"
        texto += ": por isso vale a folha da própria foto do solo"
    else:
        texto = (f"a folha das duas fotos não combina (o branco mudou {_pct(maior)}): a luz mudou ou o ponto marcado "
                 "não é a folha; refaça as duas fotos")
    return {"rg": rg, "bg": bg, "mudou_branco": maior, "mudou_exposicao_ev": ev, "mudou_luz_ev": luz,
            "mesma_folha": mesma, "texto": texto}


# ---------------------------------------------------- calibração do aparelho ---
def aplicar(perfil, lab):
    """Cor corrigida pelo perfil do aparelho: A x cor + b, em CIELAB."""
    return np.asarray(perfil["A"]) @ np.asarray(lab, dtype=float) + np.asarray(perfil["b"])


def _ajuste(modelo, x, y):
    """Coeficientes (A, b) do modelo por mínimos quadrados; None quando as cores não separam os três canais."""
    minima, mx, my = CALIBRACAO["ajuste"]["variancia_min"], x.mean(0), y.mean(0)
    if modelo == "nenhum":
        return np.eye(3), np.zeros(3)
    if modelo == "reta":
        var = ((x - mx) ** 2).mean(0)
        a = np.diag([((x - mx) * (y - my)).mean(0)[c] / var[c] if var[c] >= minima else 1.0 for c in range(3)])
    else:
        cov = (x - mx).T @ (x - mx) / len(x)
        if np.linalg.matrix_rank(cov) < 3 or (1 / np.diag(np.linalg.inv(cov)) < minima).any():
            return None
        a = np.linalg.lstsq(x - mx, y - my, rcond=None)[0].T
    return a, my - a @ mx


def _candidato(modelo, nome, dados, turnos, faixa):
    """Erro do modelo nas cores deixadas de fora do ajuste, ou o motivo de não poder ser usado."""
    k, (x, y) = CALIBRACAO["ajuste"], dados
    saida = {"modelo": modelo, "nome": nome, "possivel": False, "erro": None, "delta_e": None, "motivo": ""}
    if modelo == "reta" and faixa < k["reta_faixa_L"]:
        return {**saida, "motivo": "as cores têm claridade parecida demais: junte uma cor clara e uma escura"}
    if modelo == "afim" and len(x) < k["afim_min"]:
        return {**saida, "motivo": f"precisa de {k['afim_min']} cores; há {len(x)}"}
    distancias = []
    for fora in turnos:
        ajuste = _ajuste(modelo, x[~fora], y[~fora]) if (~fora).any() else None
        if ajuste is None:
            return {**saida, "motivo": "as cores são parecidas demais para separar os três canais"}
        distancias.extend(np.linalg.norm(x[fora] @ ajuste[0].T + ajuste[1] - y[fora], axis=1))
    q = np.square(distancias) / 3
    return {**saida, "possivel": True, "erro": float(math.sqrt(q.mean())), "delta_e": float(np.mean(distancias)),
            "quadrado": q.mean(), "margem": math.sqrt(q.var(ddof=1) / len(q))}


def ajustar(pares):
    """Escolhe a correção do aparelho pelo erro das cores deixadas de fora do ajuste.

    pares: [{"medida": [L, a, b], "conhecida": [L, a, b], "foto": id ou None}], com a medida já corrigida pela folha.
    """
    k, fotos = CALIBRACAO["ajuste"], list(dict.fromkeys(p["foto"] for p in pares if p.get("foto") is not None))
    x = np.array([p["medida"] for p in pares], dtype=float).reshape(-1, 3)
    y = np.array([p["conhecida"] for p in pares], dtype=float).reshape(-1, 3)
    por_foto, faixa = len(fotos) >= k["fotos_min"], float(np.ptp(x[:, 0])) if pares else 0
    base = {"n": len(pares), "n_fotos": len(fotos), "deixados": "foto" if por_foto else "par", "faixa_L": faixa}
    if len(pares) < k["reta_min"]:
        motivo = f"São necessárias pelo menos {k['reta_min']} cores conhecidas; há {len(pares)}."
        return {"ok": False, "motivo": motivo, **base}
    turnos = list(np.eye(len(pares), dtype=bool))
    if por_foto:
        turnos = [np.array([p.get("foto") == f for p in pares]) for f in fotos]
    candidatos = [_candidato(m, nome, (x, y), turnos, faixa) for m, nome in _MODELOS]
    bons = [c for c in candidatos if c["possivel"]]
    melhor = min(bons, key=lambda c: c["quadrado"])
    # o mais simples dentro de um erro padrão do melhor: não troca de modelo por uma diferença que é acaso
    escolhido = next(c for c in bons if c["quadrado"] <= melhor["quadrado"] + melhor["margem"])
    a, b = _ajuste(escolhido["modelo"], x, y)
    antes = candidatos[0]
    if escolhido["modelo"] == "nenhum":
        motivo = ("Nenhuma correção melhora de forma clara as cores deixadas de fora: o app guarda só o erro medido, "
                  f"{_n(escolhido['erro'], 1)} por canal.")
    else:
        motivo = (f"Nas cores deixadas de fora do ajuste, o erro por canal caiu de {_n(antes['erro'], 1)} para "
                  f"{_n(escolhido['erro'], 1)}.")
    return {"ok": True, "modelo": escolhido["modelo"], "nome": escolhido["nome"], "A": a.tolist(), "b": b.tolist(),
            "sigma": max(CALIBRACAO["erro"]["minimo"], escolhido["erro"]),
            "erro_antes": antes["erro"], "erro_depois": escolhido["erro"],
            "delta_e_antes": antes["delta_e"], "delta_e_depois": escolhido["delta_e"],
            "candidatos": [{c: v for c, v in cand.items() if c not in ("quadrado", "margem")} for cand in candidatos],
            "motivo": motivo, **base}


# --------------------------------------------------------- cartela de cores ---
def _projecao(cantos):
    """Projeção (homografia) que leva a grade da cartela, de (0, 0) a (1, 1), aos quatro cantos tocados."""
    linhas, lados = [], []
    for (u, v), (x, y) in zip(((0, 0), (1, 0), (1, 1), (0, 1)), cantos):
        linhas += [[u, v, 1, 0, 0, 0, -u * x, -v * x], [0, 0, 0, u, v, 1, -u * y, -v * y]]
        lados += [x, y]
    try:
        h = np.append(np.linalg.solve(np.array(linhas, float), np.array(lados, float)), 1).reshape(3, 3)
    except np.linalg.LinAlgError:
        return None

    def onde(u, v):
        x, y, d = h @ (u, v, 1)
        return np.array([x / d, y / d])
    return onde


def _ler_quadros(lin, cantos, ganhos):
    """Cor média de cada quadro da cartela, com o ganho da folha, para uma posição dos cantos."""
    k, (alt, larg), onde = CALIBRACAO["cartela24"], lin.shape[:2], _projecao(cantos)
    if onde is None:
        return None
    c1, l1, tamanho, medidas = k["colunas"] - 1, k["linhas"] - 1, np.array([larg, alt]), []
    for q in range(len(k["cores"])):
        c, li = q % k["colunas"], q // k["colunas"]
        p = onde(c / c1, li / l1) * tamanho
        lado = onde((c - 1 if c else 1) / c1, li / l1) * tamanho
        cima = onde(c / c1, (li - 1 if li else 1) / l1) * tamanho
        raio = 0.15 * min(np.linalg.norm(p - lado), np.linalg.norm(p - cima))
        (x0, y0), (x1, y1) = (np.floor(p - raio + 0.5).astype(int), np.floor(p + raio + 0.5).astype(int))
        area = lin[max(0, y0):min(alt - 1, y1) + 1, max(0, x0):min(larg - 1, x1) + 1].reshape(-1, 3)
        medidas.append(linear_para_lab(area.mean(0) * ganhos) if len(area) else np.zeros(3))
    return np.array(medidas)


def _semelhanca(medidas, publicadas):
    """Menor correlação, entre os três canais, das cores lidas com as publicadas."""
    return min(np.corrcoef(m, p)[0, 1] if m.std() > 0 else 0 for m, p in zip(medidas.T, publicadas.T))


def ler_cartela(rgb, cantos, ganhos):
    """Lê a cartela de 24 cores pelos centros das quatro cores dos cantos, em qualquer ordem de toque.

    A posição certa é a que mais se parece com as cores publicadas.
    """
    lin, ganhos = _linear(np.asarray(rgb)[..., :3]), np.asarray(ganhos, dtype=float)
    cores = CALIBRACAO["cartela24"]["cores"]
    publicadas, (cx, cy) = np.array([c["lab"] for c in cores]), np.mean(cantos, axis=0)
    volta = sorted(cantos, key=lambda p: math.atan2(p[1] - cy, p[0] - cx))
    melhor, menor = None, math.inf
    for giro in range(4):
        a = volta[giro:] + volta[:giro]
        for ordem in (a, [a[0], a[3], a[2], a[1]]):
            medidas = _ler_quadros(lin, ordem, ganhos)
            erro = math.inf if medidas is None else float(np.linalg.norm(medidas - publicadas, axis=1).mean())
            if erro < menor:
                melhor, menor = medidas, erro
    if melhor is None or _semelhanca(melhor, publicadas) < 0.8:
        return {"ok": False, "pares": [], "erro": None if melhor is None else menor,
                "motivo": "As cores lidas não batem com as da cartela. Toque de novo no centro das quatro cores dos "
                          "cantos."}
    return {"ok": True, "erro": menor, "motivo": "", "pares": [
        {"nome": c["nome"], "medida": m.tolist(), "conhecida": c["lab"], "usar": c["usar"], "foto": None}
        for c, m in zip(cores, melhor) if c["usar"]]}
