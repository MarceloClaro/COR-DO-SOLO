"""Hortaliças para horta escolar e agricultura familiar (docs/HORTALICAS_ESPEC.md).

Gêmeo em Python de web/hortalicas.js: cruza cada uma das 48 hortaliças de dados/hortalicas.json com o solo, o relevo, o
clima, a água e a região do local. O pior fator decide: 0 livre, 1 com manejo, 2 impede. tests/test_hortalicas.py
confere que as duas versões dão o mesmo resultado. O que falta vira uma falta declarada, nunca um valor suposto.
"""
import math

from . import agua as A
from .dados import HORTALICAS as TAB

VEREDITOS = ["indicada", "manejo", "nao_indicada"]
DE_VERAO = "de verão"
_LIM = TAB["limites"]


def _finito(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def planta(codigo):
    """Uma hortaliça da tabela pelo código."""
    return next(h for h in TAB["hortalicas"] if h["id"] == codigo)


# ------------------------------------------------------------------- temperatura e época --
def aptidao_termica(t, lim):
    """EcoCrop: 0 nos limites absolutos e fora deles, 1 na faixa ótima, linear entre os dois."""
    if t <= lim[0] or t >= lim[3]:
        return 0
    if t < lim[1]:
        return (t - lim[0]) / (lim[1] - lim[0])
    return (lim[3] - t) / (lim[3] - lim[2]) if t > lim[2] else 1


def meses_do_ciclo(m, dias):
    """Meses em que a planta fica no campo quando o plantio é no mês m."""
    return [(m - 1 + k) % 12 + 1 for k in range(min(12, math.ceil(dias / _LIM["dias_por_mes"])))]


def regiao_de(uf):
    """Região do estado, ou None."""
    return next((r for r, ufs in TAB["regioes"].items() if uf in ufs), None)


def agua_do_ciclo(h, m, dias, e):
    """Água do ciclo plantado no mês m (mm = L/m²), com o Kc do meio do ciclo o tempo todo: o total é teto."""
    if not e.get("clima"):
        return None
    ref = None if h["kc"] and h["zr"] else TAB["referencia"]["agua"]
    a, clima, base = planta(ref) if ref else h, e["clima"], _LIM["dias_por_mes"]
    kc, total, pico, seco = a["kc"][1], 0, 0, True
    for i, k in enumerate(meses_do_ciclo(m, dias)):
        falta = max(0, kc * clima["et0"][k - 1] - clima["chuva"][k - 1])
        total += falta * min(1, (dias - base * i) / base)
        seco = seco and falta <= 0
        pico = max(pico, kc * clima["et0_dia"][k - 1])
    lamina = A.fracao_p(a["p"], 1, pico) * 100 * e["ad"] * a["zr"][0] if _finito(e.get("ad")) else None
    return {"mes": m, "kc": kc, "etc": pico, "total": total, "sequeiro": seco, "lamina": lamina,
            "intervalo": lamina / pico if lamina is not None and pico > 0 else None, "referencia": ref}


def _plantio(h, tipo, m, e):
    """O plantio no mês m com um tipo de cultivar: o pior mês do ciclo dá o nível e o motivo."""
    r = {"nivel": 0, "s": None, "tipo": tipo["tipo"], "motivo": None, "mes_pior": None, "t": None, "rega": None}
    clima, dias = e.get("clima"), tipo["ciclo"][1]
    if clima:
        quentes = 0
        for k in meses_do_ciclo(m, dias):
            t = clima["tmed"][k - 1]
            s = aptidao_termica(t, h["temp"])
            if r["s"] is None or s < r["s"] or (s == r["s"] and t > r["t"]):
                r.update(s=s, mes_pior=k, t=t)
            if h.get("noite_max") and clima["tmin"][k - 1] > h["noite_max"]:
                quentes += 1
        if r["s"] < _LIM["termica_adequada"]:
            r.update(nivel=2 if r["s"] == 0 else 1, motivo="calor" if r["t"] > h["temp"][2] else "frio")
        elif tipo["amena_max"] and r["t"] > tipo["amena_max"]:
            r.update(nivel=1, motivo="calor")
        if h.get("noite_max") and quentes >= h["noite_meses"] and r["nivel"] < 2:
            r.update(nivel=2, motivo="noites")
        r["rega"] = agua_do_ciclo(h, m, dias, e)["total"]
    if r["nivel"] == 0 and h.get("divergencia", {}).get(e["regiao"]):
        r.update(nivel=1, motivo="divergencia")
    return r


def mes_de_plantio(h, m, e):
    """O mês com o melhor tipo de cultivar que a época oficial da região oferece, ou None fora da época."""
    def ordem(r):
        return 10 * r["nivel"] + (0 if (r["tipo"] == DE_VERAO) == (r["t"] is not None and r["t"] > h["temp"][2]) else 1)
    ofertas = [_plantio(h, t, m, e) for t in h["tipos"] if m in t["meses"][e["regiao"]]]
    return min(ofertas, key=ordem) if ofertas else None


def _melhor_mes(meses):
    """Menor nível, depois a temperatura mais perto do ideal, depois a menor rega; no empate, o mês que vem primeiro."""
    validos = [(x["nivel"], -(x["s"] or 0), x["rega"] or 0, i + 1) for i, x in enumerate(meses) if x]
    return min(validos)[3] if validos else None


# --------------------------------------------------------------------------- solo e sais --
def _nivel_textura(h, textura, drenagem):
    argila = textura in ("argilosa", "muito_argilosa")
    grupo = "argilosa" if argila else textura
    if textura == "media" or grupo in h["textura"]["otima"]:
        return 0
    return 2 if argila and grupo not in h["textura"]["aceita"] and drenagem in ("imperfeita", "ma") else 1


def _nivel_drenagem(h, d):
    if h["umido"]:
        return 0 if d in ("ma", "imperfeita") else 1
    return {"boa": 0, "ma": 2}.get(d, 1)


def _nivel_profundidade(h, p):
    if p == "profundo":
        return 0
    if p == "medio":
        return 1 if h["raiz_solo"][0] == "funda" else 0
    return 1 if h["raiz_solo"][1] == "curta" else 2


def rendimento(h, ece):
    """Rendimento esperado (%) com a CE do extrato do solo, pelo menor limiar e a maior perda publicados."""
    ref = None if h["sais"]["limiar"] else TAB["referencia"]["sais"]["MS" if h["sais"]["classe"] == "MS" else "S"]
    s = planta(ref)["sais"] if ref else h["sais"]
    return {"valor": min(100, max(0, 100 - s["b"][1] * (ece - s["limiar"][0]))), "referencia": ref}


# ------------------------------------------------------------------- doses por metro quadrado --
def calcario(h, e):
    """g/m² de calcário para levar V1 a V2 nos primeiros 20 cm, entre o V2 da UFV e o do IAC."""
    if not (_finito(e.get("v")) and _finito(e.get("t")) and _finito(e.get("prnt"))):
        return None
    v = (h["v"]["ufv"] or []) + (h["v"]["iac"] or [])
    v2 = [min(v), max(v)] if v else list(TAB["geral"]["v"])
    alto = _finito(e.get("ph")) and e["ph"] >= (h["ph"] or TAB["geral"]["ph"])[1]
    return {"v2": v2, "ph_alto": alto,
            "dose": [0 if alto else 100 * max(0, x - e["v"]) * e["t"] / e["prnt"] for x in v2]}


def adubo(h):
    """N, P2O5 e K2O de plantio (g/m²) e adubo orgânico (kg/m²); geral = sem linha própria na tabela da Embrapa."""
    a = h["adubo"]
    saida = {k: [x / 10 for x in a[k]] if a[k] else None for k in ("n", "p2o5", "k2o")}
    saida["organico"] = list(a["organico"] or TAB["geral"]["adubo_organico"])
    saida["geral"] = not any(a.values())
    return saida


# ---------------------------------------------------------------------------- avaliação --
def _fatores_do_solo(h, e):
    """(id, nível, motivo, valores) dos fatores que não dependem da época."""
    d, saida = e.get("drenagem"), []
    if e.get("textura"):
        motivo = "arenosa" if e["textura"] == "arenosa" else "argilosa"
        saida.append(("textura", _nivel_textura(h, e["textura"], d), motivo, {}))
    if d:
        motivo = "seco" if h["umido"] else "encharca" if d == "ma" else "lenta"
        saida.append(("drenagem", _nivel_drenagem(h, d), motivo, {}))
    if e.get("profundidade"):
        saida.append(("profundidade", _nivel_profundidade(h, e["profundidade"]), e["profundidade"], {}))
    if h["grupo"] == "raiz" and e.get("pedras"):
        saida.append(("pedras", 1, "pedras", {}))
    if _finito(e.get("declive")):
        saida.append(("declive", sum(e["declive"] > x for x in _LIM["declive"]), "declive", {}))
    if _finito(e.get("ece")):
        y = rendimento(h, e["ece"])
        saida.append(("sais", sum(y["valor"] < x for x in _LIM["rendimento"]), "sais",
                      {"rendimento": y["valor"], "referencia": y["referencia"]}))
    if _finito(e.get("pst")):
        saida.append(("sodio", sum(e["pst"] >= x for x in _LIM["pst"]), "sodio", {}))
    elif e.get("classe_sodica"):
        saida.append(("sodio", 1, "sem_medida", {}))
    return saida


def avaliar(h, e):
    """Uma hortaliça no local: veredito, fatores, os 12 meses de plantio, doses e água. None é dado que não existe."""
    regiao, melhor, lista = e.get("regiao"), None, []
    meses = [mes_de_plantio(h, m, e) if regiao else None for m in range(1, 13)]
    if regiao:
        melhor = _melhor_mes(meses)
        x = meses[melhor - 1] if melhor else {"nivel": 2, "motivo": "regiao"}
        lista.append(("epoca", x["nivel"], x["motivo"], {"mes_pior": x["mes_pior"], "t": x["t"]} if melhor else {}))
        cota = h.get("altitude_min", {}).get(regiao)
        if cota is not None:
            alt = e["altitude"] if _finito(e.get("altitude")) else None
            nivel = 1 if alt is None else 2 if alt < cota else 0
            motivo = "sem_medida" if alt is None else "baixa"
            lista.append(("altitude", nivel, motivo, {"altitude": alt, "minima": cota}))
    lista += _fatores_do_solo(h, e)
    fatores = [{"id": i, "nivel": n, "motivo": m if n else None, **v} for i, n, m, v in lista]
    tipo = meses[melhor - 1]["tipo"] if melhor else None
    ciclo = next((t for t in h["tipos"] if t["tipo"] == tipo), h["tipos"][0])["ciclo"][1]
    return {"id": h["id"], "veredito": VEREDITOS[max((f["nivel"] for f in fatores), default=0)], "fatores": fatores,
            "meses": meses, "melhor": melhor, "calcario": calcario(h, e), "adubo": adubo(h),
            "agua": agua_do_ciclo(h, melhor, ciclo, e) if melhor else None}


def _cuidados_comuns(lista):
    """Cuidados que o local impõe a três em cada quatro das não excluídas, com as que ficam de fora."""
    vale = [a for a in lista if a["veredito"] != "nao_indicada"]
    chaves = list(dict.fromkeys((f["id"], f["motivo"]) for a in vale for f in a["fatores"] if f["nivel"] == 1))
    achados = [{"id": i, "motivo": m, "exceto": [a["id"] for a in vale if not any(
        (f["id"], f["motivo"], f["nivel"]) == (i, m, 1) for f in a["fatores"])]} for i, m in chaves]
    return [c for c in achados if len(vale) - len(c["exceto"]) >= _LIM["comum"] * len(vale)]


def analisar(e):
    """As 48 hortaliças no local, a conta dos vereditos, os cuidados comuns e o que falta."""
    lista = [avaliar(h, e) for h in TAB["hortalicas"]]
    comuns = _cuidados_comuns(lista)
    chaves = {(c["id"], c["motivo"]) for c in comuns}
    for a in lista:
        a["proprio"] = max((f["nivel"] for f in a["fatores"]
                            if f["nivel"] != 1 or (f["id"], f["motivo"]) not in chaves), default=0)
    resumo = {v: sum(a["veredito"] == v for a in lista) for v in VEREDITOS}
    resumo["so_comum"] = sum(a["proprio"] == 0 for a in lista)
    tem = {"regiao": e.get("regiao"), "clima": e.get("clima"), "textura": e.get("textura"),
           "drenagem": e.get("drenagem"), "profundidade": e.get("profundidade"),
           "declive": _finito(e.get("declive")), "sais": _finito(e.get("ece")),
           "quimica": _finito(e.get("v")) and _finito(e.get("t"))}
    return {"lista": lista, "resumo": resumo, "comuns": comuns, "faltas": [k for k, v in tem.items() if not v]}


def do_mes(r, m):
    """O que se planta no mês m, do melhor para o que pede mais cuidado."""
    itens = [(a["id"], a["meses"][m - 1]) for a in r["lista"] if a["veredito"] != "nao_indicada" and a["meses"][m - 1]]
    saida = [{"id": i, **{k: x[k] for k in ("nivel", "s", "tipo", "motivo")}} for i, x in itens if x["nivel"] < 2]
    return sorted(saida, key=lambda x: (x["nivel"], -(x["s"] or 0)))
