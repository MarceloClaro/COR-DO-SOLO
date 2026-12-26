"""Análise integrada do solo (gêmeo de web/cruzamentos.js; docs/CRUZAMENTOS_ESPEC.md).

Cruza a classe, a cor, as respostas de campo, o laboratório, o clima corrigido, o relevo, os mapas e o satélite em
catorze leituras, com a aptidão agrícola das terras de Ramalho Filho e Beek (1995) no centro. Só números e decisões: o
texto do laudo é do app. O que falta vira uma falta declarada, nunca um valor suposto.
Autor: Prof. Marcelo Claro.
"""
import math

from .dados import CRUZAMENTOS

MANEJOS = ("A", "B", "C")
FATORES = ("f", "h", "o", "e", "m")
CLASSES = ("boa", "regular", "restrita")
RESTRITAS = ("imperfeita", "ma")


def _finito(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _alcanca(x, limites):
    return sum(x >= v for v in limites)


def _passa(x, limites):
    return sum(x > v for v in limites)


def balanco_mensal(chuva, et0, cad):
    """Balanço mensal do perfil (Thornthwaite e Mather), com o ano repetido até o armazenamento fechar."""
    if not _finito(cad) or cad <= 0:
        raise ValueError("água disponível do perfil: informe um valor maior que zero (mm)")
    for v in (chuva, et0):
        if not isinstance(v, (list, tuple)) or len(v) != 12 or not all(_finito(x) and x >= 0 for x in v):
            raise ValueError("balanço mensal: informe os 12 meses de chuva e de ET0 (mm)")
    s, meses, anos = cad, [], 0
    while True:
        antes, meses, anos = s, [], anos + 1
        for m, (p, e) in enumerate(zip(chuva, et0)):
            inicio, eta, excedente = s, e, 0
            if p >= e:
                s = min(cad, inicio + p - e)
                excedente = inicio + p - e - s
            else:
                s = inicio * math.exp((p - e) / cad)
                eta = p + inicio - s
            meses.append({"mes": m + 1, "chuva": p, "et0": e, "eta": eta, "armazenamento": s, "deficit": e - eta,
                          "excedente": excedente, "razao": eta / e if e > 0 else 1})
        if abs(s - antes) <= 1e-9 or anos >= 500:
            break
    maior = max(et0)
    return {"cad": cad, "meses": meses, "sem_agua": [m["mes"] for m in meses if m["razao"] < 0.5],
            "excedente": sum(m["excedente"] for m in meses), "deficit": sum(m["deficit"] for m in meses),
            "dias_de_reserva": cad / (maior / 30.4375) if maior > 0 else None}


def erosividade(chuva, tab=CRUZAMENTOS):
    """R pelo índice de Lombardi Neto e Moldenhauer (1992) e concentração da chuva de Oliver (1980)."""
    total, par = sum(chuva), tab["erosividade"]
    if total <= 0:
        return None
    meses = [par["a"] * (p * p / total) ** par["b"] for p in chuva]
    r, pci = sum(meses), 100 * sum(p * p for p in chuva) / (total * total)
    return {"r": r, "classe": par["classes"][_passa(r, par["limites"])], "meses": meses, "pci": pci,
            "pci_classe": par["pci_classes"][_passa(pci, par["pci"])]}


def grau_agua(n, chuva_anual, tab=CRUZAMENTOS):
    """Deficiência de água: meses sem água no perfil e chuva anual; vale o grau mais severo."""
    lim = tab["chuva_anual"]
    if n <= 3:
        meses = (0, 0.5, 0.5, 1)[n]
    elif n <= 5:
        meses = 2 if chuva_anual < lim[2] else 1
    else:
        meses = 2 if n == 6 else 3 if n <= 9 else 4
    anual = 4 if chuva_anual < lim[0] else 3 if chuva_anual < lim[1] else 2 if chuva_anual < lim[2] else 0
    return {"grau": max(meses, anual), "por_meses": meses, "por_chuva": anual}


def _grau_sais(x, limites, graus):
    if x is None or x < limites[0]:
        return 0
    return graus[_passa(x, limites[1:])]


def grau_fertilidade(q, tab=CRUZAMENTOS):
    """Deficiência de fertilidade por V, soma de bases e alumínio, com sais e sódio à parte."""
    par, s = tab["fertilidade"], q["v"] * q["t"] / 100

    def atende(k):
        return q["v"] > par[k]["v_acima"] and s > par[k]["s_acima"] and q["m"] < par[k]["m_abaixo"]
    nutrientes = 0 if atende("nulo") else 1 if atende("ligeiro") else 3 if q["m"] >= par["forte_m"] else 2
    sais = max(_grau_sais(q.get("cees"), par["cees"], (2, 3, 4)), _grau_sais(q.get("pst"), par["pst"], (2, 3)))
    return {"grau": max(nutrientes, sais), "nutrientes": nutrientes, "sais": sais, "soma_bases": s}


def grau_erosao(declive, abrupta, tab=CRUZAMENTOS):
    """Suscetibilidade à erosão pelo declive; a mudança textural abrupta agrava os declives menores que 8%."""
    lim = tab["declive_erosao"]
    return _alcanca(declive, lim) + (1 if abrupta and declive < lim[1] else 0)


def grau_mecanizacao(x, tab=CRUZAMENTOS):
    """Impedimentos à mecanização: declive, drenagem, profundidade, textura extrema e argila expansiva."""
    graus = [_alcanca(x["declive"], tab["declive_mecanizacao"]), tab["drenagem"][x["drenagem"]]]
    graus.append(2 if x["profundidade"] <= 0.5 else 1 if x["profundidade"] < 1 else 0)
    graus.append(1 if x["argila"] <= 15 or x["argila"] > 60 else 0)
    graus.append(2 if x["codigo"] == "VX" else 0)
    return max(graus)


def _no_manejo(g, nivel):
    """Graus do nível de manejo: A como a terra é; B com as práticas simples; C também com as intensivas."""
    n, e, o = g["nutrientes"], g["e"], g["o"]
    if nivel != "A":
        simples = nivel == "B"
        if n <= 2:
            n = max(0, n - (1 if simples else 1.5))
        elif n <= 3 and g["m"] <= 2:
            n = 2 if simples else 1.5
        if e <= 2:
            e = max(0, e - (1 if simples else 2))
        elif e < 3:
            e = 2
        if 0 < o <= 2:
            o -= 0.5
    return {"f": max(n, g["sais"]), "h": g["h"], "o": o, "e": e, "m": g["m"]}


def _acima(x, limites, i=None):
    return [f for f in FATORES if x[f] > (limites[f] if i is None else limites[f][i])]


def _lavoura(x, i, quadro):
    fora = []
    for k, classe in enumerate(CLASSES):
        fora = _acima(x, quadro["lavoura"][classe], i)
        minimo = quadro["erosao_forte_fertilidade"]
        if classe == "restrita" and i == 0 and minimo is not None and x["e"] >= 3 and x["f"] > minimo:
            fora = ["f"] + [f for f in fora if f != "f"]
        if not fora:
            return classe, _acima(x, quadro["lavoura"][CLASSES[k - 1]], i) if k else []
    return "inapta", fora


def _uso(x, limites):
    return next((c for c in CLASSES if not _acima(x, limites[c])), "inapta")


def _simbolo(grupo, pares):
    letras = {"boa": str.upper, "regular": str, "restrita": lambda t: f"({t})", "inapta": lambda t: ""}
    return (str(grupo) + "".join(letras[classe](t) for classe, t in pares)).replace(")(", "")


def aptidao(g, regiao_do_quadro, tab=CRUZAMENTOS):
    """Classe de aptidão agrícola pelos quadros-guia de Ramalho Filho e Beek (1995), tabelas 9 a 11."""
    quadro = tab["quadro_guia"][regiao_do_quadro]
    graus = {n: _no_manejo(g, n) for n in MANEJOS}
    lav = {n: _lavoura(graus[n], i, quadro) for i, n in enumerate(MANEJOS)}
    classe = {n: v[0] for n, v in lav.items()}
    plantada, silvicultura = _uso(graus["B"], quadro["pastagem_plantada"]), _uso(graus["B"], quadro["silvicultura"])
    natural = _uso(graus["A"], quadro["pastagem_natural"])
    aptas = [CLASSES.index(c) + 1 for c in classe.values() if c != "inapta"]
    if aptas:
        grupo, pares = min(aptas), [(classe[n], n.lower()) for n in MANEJOS]
    elif plantada != "inapta":
        grupo, pares = 4, [(plantada, "p")]
    elif silvicultura != "inapta" or natural != "inapta":
        grupo, pares = 5, [(silvicultura, "s"), (natural, "n")]
    else:
        grupo, pares = 6, []
    return {"regiao": regiao_do_quadro, "tabela": quadro["tabela"], "graus": graus, "lavoura": classe,
            "limitantes": {n: v[1] for n, v in lav.items()}, "pastagem_plantada": plantada,
            "silvicultura": silvicultura, "pastagem_natural": natural, "grupo": grupo,
            "simbolo": _simbolo(grupo, pares)}


def regiao(lat, semiarido, tab=CRUZAMENTOS):
    """Quadro-guia que vale no ponto: o semiárido oficial vence; ao sul do Capricórnio, o subtropical."""
    if semiarido:
        return "semiarido"
    return "subtropical" if _finito(lat) and lat < tab["tropico_capricornio"] else "tropical_umido"


def metodos(usda, declive, tab=CRUZAMENTOS):
    """Infiltração básica da textura e o que ela e o declive decidem na irrigação por superfície."""
    inf, lim = tab["infiltracao"][usda], tab["declive_superficie"]
    motivos = (["infiltracao"] if inf[1] is None else []) + (
        ["declive"] if _finito(declive) and declive > lim[1] else [])
    if motivos:
        superficie = "nao"
    elif not _finito(declive):
        superficie = "sem_declive"
    else:
        superficie = "sulco_reto" if declive <= lim[0] else "sulco_em_contorno"
    return {"infiltracao": list(inf), "motivos": motivos, "superficie": superficie}


def sais_da_agua(ecw, lamina, tab=CRUZAMENTOS):
    """kg/ha de sais que `lamina` mm de água com condutividade `ecw` (dS/m) deixam no solo."""
    return tab["sais"]["mg_l_por_ds_m"] * ecw * lamina * 10 / 1000


def _faixa_da_argila(argila):
    return ("15", "35", "60", "100")[_passa(argila, (15, 35, 60))]


def grupo_textural(argila):
    """Grupo de textura pela argila (%), com a regra do motor: 15% já é média."""
    return ("arenosa", "media", "argilosa", "muito_argilosa")[_alcanca(argila, (15, 35, 60))]


def teor(tabela, argila, x, tab=CRUZAMENTOS):
    """Classe da matéria orgânica (%) ou da CTC (cmolc/dm³) para a argila, tabelas 1 e 2 do Cerrado."""
    lim = tab[tabela][_faixa_da_argila(argila)]
    return tab["classes_teor"][0 if x < lim[0] else 1 + _passa(x, lim[1:])]


def fosforo(argila, p, tab=CRUZAMENTOS):
    """Capacidade tampão, nível crítico e dose corretiva de fósforo pela argila (Mehlich-1, Cerrado)."""
    par = tab["fosforo"]
    c = min(par["argila"][1], max(par["argila"][0], argila))

    def tampao(x):
        return par["ctp_a"] * math.exp(par["ctp_b"] * x)
    ctp, nc = tampao(c), par["nc_a"] - par["nc_b"] * c
    return {"ctp": ctp, "nc": nc, "vezes": ctp / tampao(par["referencia_arenoso"]), "fora_da_faixa": c != argila,
            "classe": None if p is None else par["classes"][_passa(p, par["limites"][_faixa_da_argila(argila)])],
            "dose": None if p is None else max(0, (nc - p) * ctp)}


def potassio(t, k, tab=CRUZAMENTOS):
    """Classe do potássio (Mehlich-1) pela CTC e doses corretivas de K2O, tabela 5 do Cerrado."""
    baixa = t < tab["potassio"]["ctc"]
    lim = tab["potassio"]["menor" if baixa else "maior"]
    if k is None:
        return {"classe": None, "total": None, "gradual": None, "ctc_baixa": baixa}
    i = _passa(k, lim["limites"])
    return {"classe": tab["potassio"]["classes"][i], "total": lim["total"][i], "gradual": lim["gradual"][i],
            "ctc_baixa": baixa}


class _Analise:
    """Uma análise: os itens, as faltas e os números que os cruzamentos dividem."""

    def __init__(self, e, tab):
        self.e, self.tab, self.itens, self.faltas = e, tab, [], []
        classe, terreno = e.get("classe") or {}, e.get("terreno") or {}
        self.q, self.clima, self.argila = e.get("quimica") or {}, e.get("clima"), e.get("argila")
        self.codigo, self.restricoes = classe.get("codigo"), classe.get("restricoes", [])
        self.declive = terreno.get("declive") if _finito(terreno.get("declive")) else None
        self.tpi = terreno.get("tpi") if _finito(terreno.get("tpi")) else None
        self.drenagem = e.get("drenagem") or classe.get("drenagem")
        profundidade = e.get("profundidade_solo") or classe.get("profundidade")
        self.zona = tab["profundidade_m"][profundidade] if profundidade else None
        self.balanco = self.aptidao = None
        self.chuva = erosividade(self.clima["chuva"], tab) if self.clima else None
        if self.clima and _finito(e.get("ad")) and self.zona:
            self.balanco = balanco_mensal(self.clima["chuva"], self.clima["et0"], 100 * e["ad"] * self.zona)

    @property
    def excedente(self):
        """mm por ano que passam das raízes, ou None sem o balanço."""
        return self.balanco["excedente"] if self.balanco else None

    def tem(self, ident, **dados):
        """True quando nada falta; o que falta fica declarado na ordem dos argumentos."""
        falta = [nome for nome, ok in dados.items() if not ok]
        if falta:
            self.faltas.append({"id": ident, "falta": falta})
        return not falta

    def item(self, ident, nivel, valores):
        """Guarda a leitura de um cruzamento."""
        self.itens.append({"id": ident, "nivel": nivel, "valores": valores})

    def medido(self, campo):
        """True quando o valor veio do laboratório."""
        return campo in self.q.get("medidos", [])

    def terra(self):
        """Aptidão agrícola das terras."""
        e, q = self.e, self.q
        ok = {"quimica": all(_finito(q.get(k)) for k in "vtm"), "clima": bool(self.clima),
              "drenagem": bool(self.drenagem), "declive": self.declive is not None, "argila": bool(self.argila),
              "profundidade": bool(self.zona)}
        if self.clima and not _finito(e.get("ad")):
            ok["ad"] = False
        if not self.tem("aptidao", **ok):
            return
        fer = grau_fertilidade({"v": q["v"], "t": q["t"], "m": q["m"], "cees": e.get("cees"), "pst": e.get("pst")},
                               self.tab)
        hid = grau_agua(len(self.balanco["sem_agua"]), sum(self.clima["chuva"]), self.tab)
        mec = grau_mecanizacao({"declive": self.declive, "drenagem": self.drenagem, "profundidade": self.zona,
                                "argila": self.argila["valor"], "codigo": self.codigo}, self.tab)
        g = {"nutrientes": fer["nutrientes"], "sais": fer["sais"], "h": hid["grau"], "m": mec,
             "o": self.tab["drenagem"][self.drenagem],
             "e": grau_erosao(self.declive, bool(e.get("transicao_abrupta")), self.tab)}
        self.aptidao = apt = aptidao(g, regiao(e.get("lat"), self.clima.get("semiarido"), self.tab), self.tab)
        nivel = "favoravel" if apt["grupo"] <= 2 else "alerta" if apt["grupo"] == 6 else "atencao"
        self.item("aptidao", nivel, {"simbolo": apt["simbolo"], "grupo": apt["grupo"], "sais": fer["sais"],
                                     "soma_bases": fer["soma_bases"], "por_meses": hid["por_meses"],
                                     "por_chuva": hid["por_chuva"]})

    def reserva(self):
        """Reserva do perfil contra o clima do ano."""
        if self.tem("reserva", clima=self.clima, ad=_finito(self.e.get("ad")), profundidade=self.zona):
            b = self.balanco
            n = len(b["sem_agua"])
            self.item("reserva", "alerta" if n >= 7 else "atencao" if n >= 3 else "favoravel", {
                "meses": b["sem_agua"], "dias": b["dias_de_reserva"], "cad": b["cad"], "profundidade": self.zona,
                "excedente": b["excedente"], "deficit": b["deficit"], "chuva": sum(self.clima["chuva"]),
                "et0": sum(self.clima["et0"])})

    def agua_parada(self):
        """Cor, resposta de campo, classe e posição na paisagem sobre a drenagem."""
        cor, lim = self.e.get("cor"), self.tab["cor_reduzida"]
        if not self.tem("drenagem", cor=cor, drenagem=self.drenagem):
            return
        restrita, mosqueado = self.drenagem in RESTRITAS, bool(self.e.get("mosqueado"))
        reduzida = (cor["gley"] or (cor["v"] >= lim["valor_min"] and cor["c"] <= lim["croma_max"])) and (
            self.e.get("horizonte") != "A" or mosqueado)
        if reduzida:
            leitura = "cor_e_drenagem" if restrita else "cor_contra_drenagem"
        elif restrita:
            leitura = "viva_contra_drenagem" if cor["c"] >= lim["croma_viva"] and not mosqueado else "restrita"
        else:
            leitura = "baixada" if self.tpi is not None and self.tpi < self.tab["tpi_baixada_m"] else "coerente"
        nivel = {"coerente": "favoravel", "cor_e_drenagem": "alerta"}.get(leitura, "atencao")
        self.item("drenagem", nivel, {"leitura": leitura, "drenagem": self.drenagem, "v": cor["v"], "c": cor["c"],
                                      "origem": "campo" if self.e.get("drenagem") else "classe", "tpi": self.tpi})

    def erosao(self):
        """Chuva erosiva, declive e solo suscetível."""
        if not self.tem("erosao", clima=self.clima and self.chuva):
            return
        c, lim, d = self.chuva, self.tab["erosividade"]["limites"], self.declive or 0
        fraco = "erosao" in self.restricoes or bool(self.e.get("transicao_abrupta"))
        forte = (c["r"] >= lim[1] and (d >= 8 or (fraco and d >= 3))) or (c["r"] >= lim[0] and d >= 20)
        media = d >= 8 or (c["r"] >= lim[0] and (d >= 3 or fraco))
        self.item("erosao", "alerta" if forte else "atencao" if media else "favoravel", {
            "r": c["r"], "classe": c["classe"], "pci": c["pci"], "pci_classe": c["pci_classe"],
            "declive": self.declive, "solo_suscetivel": fraco, "meses": c["meses"]})

    def irrigar(self):
        """Infiltração e declive contra o método de irrigação."""
        usda, metodo = self.e.get("textura_usda"), self.e.get("metodo")
        self.tem("irrigacao_metodo", textura=usda, declive=self.declive is not None)
        if not usda:
            return
        r = metodos(usda, self.declive, self.tab)
        nivel = {"nao": "alerta" if metodo == "Superfície" else "atencao", "sem_declive": "informativo"}
        self.item("irrigacao_metodo", nivel.get(r["superficie"], "favoravel"), {
            "usda": usda, "declive": self.declive, "metodo": metodo, **r})

    def salinizar(self):
        """Sais da água contra a drenagem e a lavagem natural do perfil."""
        e, par, ecw, exc = self.e, self.tab["sais"], self.e.get("ecw"), self.excedente
        self.tem("salinizacao", clima=exc is not None, ecw=_finito(ecw))
        if exc is None and ecw is None:
            return
        preso = self.drenagem in RESTRITAS or (exc is not None and exc < 1)
        cees, pst = e.get("cees") or 0, e.get("pst") or 0
        sodico = "sodicidade" in self.restricoes or pst >= par["pst_solodico"]
        salgada = ecw is not None and ecw >= par["ecw_restricao"]
        grave = cees >= par["cees_salino"] or pst >= par["pst_sodico"] or (
            ecw is not None and ecw > par["ecw_severa"]) or (salgada and preso)
        nivel = "alerta" if grave else "atencao" if preso or sodico or salgada else (
            "informativo" if ecw is None else "favoravel")
        lamina = e.get("lamina_anual")
        self.item("salinizacao", nivel, {
            "ecw": ecw, "excedente": exc, "drenagem": self.drenagem, "sodicidade": sodico, "lamina": lamina,
            "por_100mm": None if ecw is None else sais_da_agua(ecw, 100, self.tab),
            "ano": None if ecw is None or lamina is None else sais_da_agua(ecw, lamina, self.tab)})

    def cobrir(self):
        """Evaporação que a cobertura morta evita."""
        ev = self.e.get("evaporacao")
        if self.tem("cobertura", evaporacao=ev):
            par = self.tab["cobertura"]
            self.item("cobertura", "informativo", {
                "evaporacao": ev["faixa"], "dias": ev["dias"], "coberto": par["coberto"],
                "economia": [x * par["reducao"] for x in ev["faixa"]]})

    def nutrir(self):
        """Fósforo contra a argila, nitrogênio e potássio contra a lixiviação."""
        q, arg, classes = self.q, self.argila, self.tab["fosforo"]["classes"]
        if self.tem("fosforo", argila=arg):
            f = fosforo(arg["valor"], q.get("p"), self.tab)
            if f["classe"] is None:
                nivel = "atencao" if arg["valor"] >= self.tab["fosforo"]["argiloso"] else "informativo"
            else:
                nivel = ("alerta", "alerta", "atencao")[classes.index(f["classe"])] if f["classe"] in classes[:3] \
                    else "favoravel"
            self.item("fosforo", nivel, {**f, "argila": arg["valor"], "p": q.get("p")})
        if self.tem("lixiviacao", argila=arg, quimica=_finito(q.get("t"))):
            k = potassio(q["t"], q.get("k"), self.tab)
            nitrogenio = arg["valor"] < self.tab["nk"]["argila"]
            fraco = nitrogenio or k["ctc_baixa"] or k["classe"] in self.tab["potassio"]["classes"][:2]
            self.item("lixiviacao", "atencao" if fraco else "favoravel", {
                "argila": arg["valor"], "t": q["t"], "t_medida": self.medido("t"), "parcelar_n": nitrogenio,
                "parcelar_k": k["ctc_baixa"], "k": q.get("k"), "k_classe": k["classe"], "k_total": k["total"],
                "k_gradual": k["gradual"], "excedente": self.excedente})

    def enraizar(self):
        """Alumínio contra a profundidade das raízes, e matéria orgânica e CTC contra a argila."""
        q, ad, par, arg = self.q, self.e.get("ad"), self.tab["raiz"], self.argila
        if self.tem("aluminio", quimica=_finito(q.get("m"))):
            # a raiz encontra o alumínio na camada de baixo: medida, ela vale sobre a de cima
            baixo = _finito(q.get("m_b"))
            al, visto = q["m_b"] if baixo else q["m"], baixo or self.medido("m")
            nivel = ("alerta" if al >= par["m_forte"] else "atencao" if al >= par["m"] else
                     "favoravel" if visto else "informativo")
            self.item("aluminio", nivel, {"m": al, "medido": visto, "camada": "baixo" if baixo else "cima" if visto
                                          else None, "agua_10cm": ad * 10 if _finito(ad) else None})
        if self.tem("materia_organica", materia_organica=_finito(q.get("mo")), argila=arg):
            mo = teor("materia_organica", arg["valor"], q["mo"] / 10, self.tab)
            ctc = teor("ctc", arg["valor"], q["t"], self.tab) if self.medido("t") else None
            nivel = {"baixa": "atencao", "média": "informativo"}.get(mo, "favoravel")
            self.item("materia_organica", nivel, {"mo": q["mo"] / 10, "classe": mo, "ctc_classe": ctc,
                                                  "ctc": None if ctc is None else q["t"], "argila": arg["valor"]})

    def conferir(self):
        """Mapa oficial, fontes de textura e NDVI contra a análise."""
        e, mapa, nd = self.e, self.e.get("mapa"), self.e.get("ndvi")
        if self.tem("mapa_oficial", mapa=mapa and mapa != "sem_solo"):
            nivel = {"classe": "favoravel", "componente": "favoravel", "ordem": "informativo"}.get(mapa, "atencao")
            self.item("mapa_oficial", nivel, {"concordancia": mapa})
        dadas = e.get("fontes_argila") or []
        if self.tem("textura", fontes=len(dadas) >= 2):
            fontes = [{"fonte": x["fonte"], "valor": x.get("valor"),
                       "grupo": x["grupo"] if x.get("valor") is None else grupo_textural(x["valor"]),
                       "camada": x.get("camada")} for x in dadas]
            iguais = sum(x["grupo"] == fontes[0]["grupo"] for x in fontes)
            nivel = "favoravel" if iguais == len(fontes) else "informativo" if iguais > 1 else "atencao"
            self.item("textura", nivel, {"fontes": fontes, "concordam": iguais})
        if self.tem("ndvi", ndvi=nd, clima=self.clima):
            mm = sum(self.clima["chuva"][m - 1] for m in nd["meses"]) / len(nd["meses"])
            if nd["media"] >= 0.4:
                leitura = "denso" if nd["media"] >= 0.6 else "intermediario"
            elif mm < 30:
                leitura = "caducifolia" if e.get("bioma") == "Caatinga" else "seca"
            else:
                leitura = "baixo_na_chuva" if mm >= 100 else "baixo"
            nivel = {"denso": "favoravel", "baixo_na_chuva": "atencao"}.get(leitura, "informativo")
            self.item("ndvi", nivel, {"ndvi": nd["media"], "chuva_media": mm, "meses": nd["meses"],
                                      "leitura": leitura})


def analisar(e, tab=CRUZAMENTOS):
    """Catorze cruzamentos da entrada `e` (docs/CRUZAMENTOS_ESPEC.md, seção 3), com o que falta declarado."""
    a = _Analise(e, tab)
    for passo in (a.terra, a.reserva, a.agua_parada, a.erosao, a.irrigar, a.salinizar, a.cobrir, a.nutrir,
                  a.enraizar, a.conferir):
        passo()
    resumo = {"alerta": 0, "atencao": 0, "informativo": 0, "favoravel": 0}
    for x in a.itens:
        resumo[x["nivel"]] += 1
    return {"itens": a.itens, "faltas": a.faltas, "aptidao": a.aptidao, "balanco": a.balanco, "chuva": a.chuva,
            "resumo": resumo}
