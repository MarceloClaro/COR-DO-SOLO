"""Imóvel, mapa síntese e divisão da área por melhor uso (gêmeo de web/imovel.js; docs/IMOVEL_USO_ESPEC.md).

Escolhe o polígono do CAR (SICAR) ou do SIGEF (INCRA) que contém o ponto, ou usa uma janela de 1 km sem ele; divide a
área numa grade com o declive do Terrain Tiles e a distância à drenagem da BHO e classifica cada célula pela Lei
nº 12.651/2012 (APP, uso restrito, Reserva Legal) e pelas classes de declive de Lepsch et al. (2015). As contas seguem a
mesma ordem do JavaScript, para a paridade (tests/test_imovel.py). Divisão técnica de triagem, não desmembramento.
Autor: Prof. Marcelo Claro.
"""
import math
import re
from collections import deque

from .dados import IMOVEL

RAD = math.pi / 180
MARGEM_DRENAGEM_M = 2000
ROTULO = {"car": "CAR", "sigef": "SIGEF"}


def _finito(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _rotulo(fonte, codigo):
    return ROTULO[fonte] + " " + ("sem código" if codigo is None else str(codigo))


def arred(x):
    """Meio para longe do zero, como no app."""
    return math.floor(x + 0.5) if x >= 0 else -math.floor(-x + 0.5)


def fmt(x, casas):
    """Número com vírgula e ponto de milhar, meio para longe do zero; zeros finais saem."""
    escala = 10 ** casas
    k = math.floor(abs(x) * escala + 0.5)
    inteiro, frac = divmod(k, escala)
    s = f"{inteiro:,}".replace(",", ".")
    if casas and frac:
        s += "," + str(frac).rjust(casas, "0").rstrip("0")
    return ("-" if x < 0 and k else "") + s


# ---------------------------------------------------------------------------------- geometria --
class Elipsoide:
    """O GRS80 do SIRGAS 2000 quando a tabela não traz outro: metros por grau pelos raios de curvatura meridiano (M) e
    normal (N) e a função q da latitude autálica, com sen β = q / qp e Rq² = a² qp / 2 (Snyder, 1987)."""

    def __init__(self, e=None):
        e = e or {}
        self.a = e.get("a") or 6378137
        f = 1 / (e.get("inverso_achatamento") or 298.257222101)
        self.e2 = f * (2 - f)
        self.e = math.sqrt(self.e2)
        self.qp = self.q(1)
        self.rq2 = self.a * self.a * self.qp / 2

    def q(self, s):
        """q(sen φ) da latitude autálica."""
        e2, e = self.e2, self.e
        return (1 - e2) * (s / (1 - e2 * s * s) - math.log((1 - e * s) / (1 + e * s)) / (2 * e))

    def ky(self, lat):
        """Metros por grau de latitude (raio meridiano)."""
        s = math.sin(lat * RAD)
        w = 1 - self.e2 * s * s
        return self.a * (1 - self.e2) / (w * math.sqrt(w)) * RAD

    def kx(self, lat):
        """Metros por grau de longitude (raio normal vezes cos φ)."""
        s = math.sin(lat * RAD)
        return self.a / math.sqrt(1 - self.e2 * s * s) * math.cos(lat * RAD) * RAD


def contem(geometria, lon, lat):
    """Par-ímpar sobre todos os anéis de todas as partes (o buraco fica de fora)."""
    dentro = False
    for poli in geometria:
        for anel in poli:
            n = len(anel)
            for i in range(n):
                j = i - 1 if i else n - 1
                xi, yi = anel[i][0], anel[i][1]
                xj, yj = anel[j][0], anel[j][1]
                if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
                    dentro = not dentro
    return dentro


def _area_anel(anel, el):
    """Área de um anel fechado no elipsoide, em m², com sinal: o método de Chamberlain e Duquette (2007) na esfera
    autálica, que preserva a área (latitude autálica no lugar da geodésica e raio Rq)."""
    n = len(anel) - 1
    if n <= 2:
        return 0
    total = 0
    for i in range(n):
        baixo = anel[i]
        meio = anel[0 if i + 1 == n else i + 1]
        cima = anel[(i + 2) % n if i + 2 >= n else i + 2]
        total += (cima[0] * RAD - baixo[0] * RAD) * (el.q(math.sin(meio[1] * RAD)) / el.qp)
    return total * el.rq2 / 2


def area_ha(geometria, elip=None):
    """Área (ha) de um MultiPolygon no elipsoide: anel externo menos os buracos de cada parte."""
    el, t = Elipsoide(elip), 0
    for poli in geometria:
        for k, anel in enumerate(poli):
            a = abs(_area_anel(anel, el))
            t += a if k == 0 else -a
    return t / 1e4


def _vertices(geometria):
    return sum(len(anel) for poli in geometria for anel in poli)


def _caixa(geometria):
    c = [math.inf, math.inf, -math.inf, -math.inf]
    for poli in geometria:
        for anel in poli:
            for v in anel:
                c[0], c[1] = min(c[0], v[0]), min(c[1], v[1])
                c[2], c[3] = max(c[2], v[0]), max(c[3], v[1])
    return c


def janela(lat, lon, lado_m, elip=None):
    """Quadrado de lado_m metros no elipsoide, centrado no ponto (P5)."""
    el, meia = Elipsoide(elip), lado_m / 2
    dlat, dlon = meia / el.ky(lat), meia / el.kx(lat)
    return [[[[lon - dlon, lat - dlat], [lon + dlon, lat - dlat], [lon + dlon, lat + dlat], [lon - dlon, lat + dlat],
              [lon - dlon, lat - dlat]]]]


# ------------------------------------------------------------------------------------ escolha --
def _prioridade(fonte, situacao, tab):
    p, s = tab["prioridade"], "" if situacao is None else str(situacao)
    if fonte == "car":
        if s in p["excluir"]:
            return None
        return p["car"].get(s, p["car_outros"])
    return None if re.search("cancel", s, re.IGNORECASE) else p["sigef"]


def _candidatos(resultados, lat, lon, tab, alertas):
    """Polígonos das duas fontes que contêm o ponto e o motivo de cada fonte."""
    t, motivos, cand = tab["textos"], {}, []
    for fonte in ("car", "sigef"):
        r = next((x for x in resultados if isinstance(x, dict) and x.get("id") == fonte), None)
        if r is None:
            motivos[fonte] = t["motivo_nao_consultado"]
            continue
        if r.get("situacao") != "ok":
            motivos[fonte] = t["motivo_sem_resposta"]
            continue
        ps = (r.get("dados") or {}).get("poligonos") or []
        if not ps:
            motivos[fonte] = t["motivo_sem_geometria"] if r.get("n") else t["motivo_nenhum"]
            continue
        meus = []
        for p in ps:
            if not contem(p["geometria"], lon, lat):
                continue
            c = {"fonte": fonte, "codigo": p.get("codigo"), "situacao": p.get("situacao"),
                 "area_declarada_ha": p.get("area_declarada_ha") if _finito(p.get("area_declarada_ha")) else None,
                 "modulos_fiscais": p.get("modulos_fiscais") if _finito(p.get("modulos_fiscais")) else None,
                 "geometria": p["geometria"], "area_ha": area_ha(p["geometria"], tab["elipsoide"]),
                 "prioridade": _prioridade(fonte, p.get("situacao"), tab), "motivo": None}
            if c["prioridade"] is None:
                c["motivo"] = t["motivo_cancelado"]
            elif _vertices(c["geometria"]) > tab["max_vertices"] or c["area_ha"] > tab["max_area_ha"]:
                c["prioridade"], c["motivo"] = None, t["motivo_grande"]
                alertas.append(f"O polígono do {_rotulo(fonte, c['codigo'])} passa de {fmt(tab['max_area_ha'], 0)} ha "
                               f"ou de {fmt(tab['max_vertices'], 0)} vértices e não foi dividido.")
            meus.append(c)
            cand.append(c)
        if not meus:
            motivos[fonte] = t["motivo_fora"]
        else:
            motivos[fonte] = None if any(c["prioridade"] is not None for c in meus) else meus[0]["motivo"]
    return cand, motivos


def escolher(lev, lat, lon, tab=None):
    """P3 a P6: o polígono que contém o ponto, ou a janela de 1 km com o motivo de cada fonte."""
    tab = tab or IMOVEL
    alertas = []
    cand, motivos = _candidatos((lev or {}).get("resultados") or [], lat, lon, tab, alertas)
    validos = sorted((c for c in cand if c["prioridade"] is not None),
                     key=lambda c: (c["prioridade"], c["area_ha"], "" if c["codigo"] is None else str(c["codigo"])))
    fora = [c for c in cand if c["prioridade"] is None]
    escolhido = validos[0] if validos else None
    sobrepostos = [{"fonte": c["fonte"], "codigo": c["codigo"], "situacao": c["situacao"], "area_ha": c["area_ha"]}
                   for c in validos[1:] + fora]
    if escolhido and sobrepostos:
        lista = "; ".join(_rotulo(s["fonte"], s["codigo"]) + (f" ({s['situacao']})" if s["situacao"] else "")
                          for s in sobrepostos)
        alertas.append(f"O ponto está em mais de um polígono: {lista}. A divisão usa o "
                       f"{_rotulo(escolhido['fonte'], escolhido['codigo'])}.")
    if escolhido and escolhido["area_declarada_ha"] is not None and escolhido["area_declarada_ha"] > 0:
        dif = abs(escolhido["area_ha"] - escolhido["area_declarada_ha"]) / escolhido["area_declarada_ha"]
        if dif > tab["tolerancia_area"]:
            alertas.append(f"A área calculada ({fmt(escolhido['area_ha'], 1)} ha) difere da declarada "
                           f"({fmt(escolhido['area_declarada_ha'], 1)} ha) em {fmt(100 * dif, 0)}%.")
    if not escolhido:
        g = janela(lat, lon, tab["janela_m"], tab["elipsoide"])
        return {"situacao": "janela", "fonte": "janela", "codigo": None, "situacao_cadastro": None,
                "area_declarada_ha": None,
                "area_ha": area_ha(g, tab["elipsoide"]), "modulos_fiscais": None, "geometria": g,
                "sobrepostos": sobrepostos, "motivos": motivos, "alertas": alertas}
    return {"situacao": "ok", "fonte": escolhido["fonte"], "codigo": escolhido["codigo"],
            "situacao_cadastro": escolhido["situacao"], "area_declarada_ha": escolhido["area_declarada_ha"],
            "area_ha": escolhido["area_ha"], "modulos_fiscais": escolhido["modulos_fiscais"],
            "geometria": escolhido["geometria"], "sobrepostos": sobrepostos, "motivos": motivos, "alertas": alertas}


# ------------------------------------------------------------------------------ reserva legal --
def amazonia_legal(uf, lat, lon, a):
    """Art. 3º, I, da Lei nº 12.651/2012."""
    if not uf:
        return None
    u = str(uf).upper()
    if u in a["ufs"]:
        return True
    if u in a["ao_norte_de_13s"]:
        return lat > -13
    if u in a["a_oeste_de_44w"]:
        return lon < -44
    return False


def reserva_legal(uf, lat, lon, vegetacao, tab=None):
    """Percentual do art. 12 (dentro da Amazônia Legal, pela vegetação do IBGE no ponto)."""
    tab = tab or IMOVEL
    rl, al = tab["reserva_legal"], amazonia_legal(uf, lat, lon, tab["amazonia_legal"])
    if al is None:
        return {"percentual": None, "base": None, "amazonia_legal": None, "motivo": tab["textos"]["motivo_uf"]}
    if not al:
        fora = rl["fora"]
        return {"percentual": fora["percentual"], "base": fora["base"], "amazonia_legal": False, "motivo": None}
    v = str(vegetacao) if vegetacao else ""
    for d in rl["dentro"]:
        if v and re.search(d["padrao"], v, re.IGNORECASE):
            return {"percentual": d["percentual"], "base": d["base"], "amazonia_legal": True, "motivo": None}
    return {"percentual": None, "base": None, "amazonia_legal": True, "motivo": tab["textos"]["sem_vegetacao"]}


# --------------------------------------------------------------------------------- zoneamento --
def _gradiente(g, lado, mpp, i, j):
    """Gradiente de Horn em 3 × 3 (o mesmo de territorio.js), com as bordas repetidas."""
    def z(a, b):
        return g[min(lado - 1, max(0, a)) * lado + min(lado - 1, max(0, b))]
    a, b, c, d, f = z(i - 1, j - 1), z(i - 1, j), z(i - 1, j + 1), z(i, j - 1), z(i, j + 1)
    gg, h, k = z(i + 1, j - 1), z(i + 1, j), z(i + 1, j + 1)
    return [((c + 2 * f + k) - (a + 2 * d + gg)) / (8 * mpp), ((a + 2 * b + c) - (gg + 2 * h + k)) / (8 * mpp)]


def _arestas(geometria):
    """Arestas na ordem do teste par-ímpar: [x atual, y atual, x anterior, y anterior]."""
    out = []
    for poli in geometria:
        for anel in poli:
            n = len(anel)
            for i in range(n):
                j = i - 1 if i else n - 1
                out.append([anel[i][0], anel[i][1], anel[j][0], anel[j][1]])
    return out


def _distancia_segmento(xc, yc, s):
    dx, dy = s[2] - s[0], s[3] - s[1]
    l2 = dx * dx + dy * dy
    t = max(0, min(1, ((xc - s[0]) * dx + (yc - s[1]) * dy) / l2)) if l2 else 0
    px, py = s[0] + t * dx - xc, s[1] + t * dy - yc
    return math.sqrt(px * px + py * py)


def _seis(x):
    return arred(x * 1e6) / 1e6


def _dentro(cx, nx, ny, dlon, dlat, ar):
    """Códigos iniciais (-1 dentro, 0 fora) e a lista das células com centro no polígono."""
    cod, dentro = [0] * (nx * ny), []
    for i in range(ny):
        lat = cx[3] - (i + 0.5) * dlat
        xs = sorted((s[2] - s[0]) * (lat - s[1]) / (s[3] - s[1]) + s[0] for s in ar if (s[1] > lat) != (s[3] > lat))
        p = 0
        for j in range(nx):
            lon = cx[0] + (j + 0.5) * dlon
            while p < len(xs) and xs[p] <= lon:
                p += 1
            k = i * nx + j
            if (len(xs) - p) % 2 == 1:
                cod[k] = -1
                dentro.append(k)
    return cod, dentro


def _segmentos(trechos, cx, kx, ky, largura, altura):
    """Segmentos da BHO perto da caixa (projeção plana local) e os caminhos para o desenho."""
    segs, desenho = [], []
    folga = 0.1 * max(largura, altura)

    def cruza(a, b, m):
        return (max(a[0], b[0]) >= -m and min(a[0], b[0]) <= largura + m and max(a[1], b[1]) >= -m
                and min(a[1], b[1]) <= altura + m)
    for tr in trechos or []:
        for c in tr.get("caminhos") or []:
            if not isinstance(c, list) or not c:
                continue
            pts = [[(v[0] - cx[0]) * kx, (cx[3] - v[1]) * ky] for v in c]
            perto = False
            for q in range(max(1, len(pts) - 1)):
                a, b = pts[q], pts[q + 1] if len(pts) > 1 else pts[q]
                if cruza(a, b, MARGEM_DRENAGEM_M):
                    segs.append([a[0], a[1], b[0], b[1]])
                if cruza(a, b, folga):
                    perto = True
            if perto:
                desenho.append([[_seis(v[0]), _seis(v[1])] for v in c])
    return segs, desenho


def _extensao_drenagem(trechos, geom, cx, kx, ky, lado):
    total = 0
    for tr in trechos:
        for c in tr.get("caminhos") or []:
            if not isinstance(c, list):
                continue
            for q in range(len(c) - 1):
                a, b = c[q], c[q + 1]
                if (max(a[0], b[0]) < cx[0] or min(a[0], b[0]) > cx[2] or max(a[1], b[1]) < cx[1]
                        or min(a[1], b[1]) > cx[3]):
                    continue
                ddx, ddy = (b[0] - a[0]) * kx, (b[1] - a[1]) * ky
                comp = math.sqrt(ddx * ddx + ddy * ddy)
                passos = max(1, math.ceil(comp / (lado / 2)))
                for r in range(passos):
                    u = (r + 0.5) / passos
                    if contem(geom, a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])):
                        total += comp / passos
    return total


def _mais_longe(geometria, lat, lon, kx, ky):
    """Distância (m), no plano local, do ponto ao vértice mais afastado do polígono."""
    m = 0
    for poli in geometria:
        for anel in poli:
            for v in anel:
                x, y = (v[0] - lon) * kx, (v[1] - lat) * ky
                m = max(m, math.sqrt(x * x + y * y))
    return m


def _manchas(cod, nx, ny):
    """Z9: manchas de células da mesma classe (1 a 7) ligadas pelos lados e o rótulo de cada célula."""
    rotulo, lista = [-1] * (nx * ny), []
    for k, c in enumerate(cod):
        if rotulo[k] >= 0 or not 1 <= c <= 7:
            continue
        fila, cel, r = deque([k]), [], len(lista)
        rotulo[k] = r
        while fila:
            a = fila.popleft()
            cel.append(a)
            i, j = divmod(a, nx)
            for b in ((a - nx) if i else -1, (a + nx) if i < ny - 1 else -1, (a - 1) if j else -1,
                      (a + 1) if j < nx - 1 else -1):
                if b < 0 or rotulo[b] >= 0 or cod[b] != c:
                    continue
                rotulo[b] = r
                fila.append(b)
        lista.append({"codigo": c, "celulas": sorted(cel)})
    return rotulo, lista


def _profundidade(rotulo, nx, ny):
    """Distância de Chebyshev (em células) até a primeira célula que não é da mesma mancha, por busca em largura."""
    def vizinhos(k):
        i, j = divmod(k, nx)
        for a in (i - 1, i, i + 1):
            for b in (j - 1, j, j + 1):
                yield a * nx + b if 0 <= a < ny and 0 <= b < nx else -1
    d = [1 if r >= 0 and any(v < 0 or rotulo[v] != r for v in vizinhos(k)) else 0 for k, r in enumerate(rotulo)]
    fila = deque(k for k, v in enumerate(d) if v)
    while fila:
        k = fila.popleft()
        for v in vizinhos(k):
            if v >= 0 and not d[v] and rotulo[v] == rotulo[k]:
                d[v] = d[k] + 1
                fila.append(v)
    return d


def _glebas(cod, nx, ny, g, decl, tab):  # pylint: disable=too-many-arguments,too-many-positional-arguments
    """Z9. g = {lado, lon0, lat0, dlon, dlat, total (células do imóvel), ponto (célula da amostra ou -1)}."""
    regra, cel_ha = tab["glebas"], g["lado"] * g["lado"] / 1e4
    rotulo, manchas = _manchas(cod, nx, ny)
    fundos = _profundidade(rotulo, nx, ny)
    minimo = min(regra["minimo_ha"], regra["minimo_fracao"] * g["total"] * cel_ha)
    lista, demais, celulas = [], 0, 0
    for m in sorted(manchas, key=lambda m: (-len(m["celulas"]), m["celulas"][0])):
        cel = m["celulas"]
        n = len(cel)
        ha = n * cel_ha
        if ha < minimo - 1e-9 or len(lista) >= regra["maximo"]:
            demais, celulas = demais + 1, celulas + n
            continue
        ci, cj = sum(k // nx for k in cel) / n, sum(k % nx for k in cel) / n
        soma, com = 0, 0
        for k in cel:
            if decl[k] is not None:
                soma, com = soma + decl[k], com + 1
        fundo = max(fundos[k] for k in cel)
        # a célula mais interna; no empate, a mais perto do centroide e depois a primeira da grade
        melhor = min((k for k in cel if fundos[k] == fundo),
                     key=lambda k, a=ci, b=cj: ((k // nx - a) * (k // nx - a) + (k % nx - b) * (k % nx - b), k))
        lista.append({
            "n": len(lista) + 1, "codigo": m["codigo"], "celulas": n, "ha": ha, "pct": 100 * n / g["total"],
            "lat": _seis(g["lat0"] - (melhor // nx + 0.5) * g["dlat"]),
            "lon": _seis(g["lon0"] + (melhor % nx + 0.5) * g["dlon"]),
            "folga_m": (fundo - 0.5) * g["lado"], "declive_medio_pct": soma / com if com else None,
            "amostras": math.ceil(ha / regra["amostra_max_ha"] - 1e-9) if m["codigo"] in regra["amostrar"] else None,
            "com_ponto": g["ponto"] >= 0 and rotulo[g["ponto"]] == rotulo[cel[0]]})
    return {"minimo_ha": minimo, "lista": lista, "demais": {"n": demais, "ha": celulas * cel_ha}}


def _corridas(cod, nx, ny):
    linhas = []
    for i in range(ny):
        lin, atual, cont = [], None, 0
        for j in range(nx):
            v = cod[i * nx + j]
            if v == atual:
                cont += 1
            else:
                if atual is not None:
                    lin.append([atual, cont])
                atual, cont = v, 1
        lin.append([atual, cont])
        linhas.append(lin)
    return linhas


class _Relevo:
    """Declive (cacheado por pixel) e altitude do modelo de elevação na grade do app."""

    def __init__(self, terreno):
        ok = terreno and terreno.get("geo") is not None and terreno.get("alturas") is not None
        self.t = terreno if ok else None
        self.geo = self.t["geo"] if self.t else None
        self.n2 = 2 ** self.geo["z"] if self.geo else 0
        self.cache = {}

    def pixel(self, lon, lat):
        """Índice do pixel da janela do relevo (Web Mercator) que contém o ponto, ou -1 fora dela."""
        if not self.geo:
            return -1
        g, la = self.geo, lat * RAD
        px = (lon + 180) / 360 * 256 * self.n2
        py = (1 - math.log(math.tan(la) + 1 / math.cos(la)) / math.pi) / 2 * 256 * self.n2
        jj, ii = math.floor(px) - g["x0"], math.floor(py) - g["y0"]
        return ii * g["lado"] + jj if 0 <= ii < g["lado"] and 0 <= jj < g["lado"] else -1

    def declive(self, q):
        """Declive (%) do pixel pelo gradiente de Horn, calculado uma vez por pixel."""
        if q not in self.cache:
            g = self.geo
            gr = _gradiente(self.t["alturas"], g["lado"], g["mpp"], q // g["lado"], q % g["lado"])
            self.cache[q] = 100 * math.sqrt(gr[0] * gr[0] + gr[1] * gr[1])
        return self.cache[q]

    def altitude(self, q):
        """Altitude (m) do pixel."""
        return self.t["alturas"][q]


def _classe(d, s, tab):
    if d <= tab["app_hidrica_m"]:
        return 1
    if s is None:
        return 8
    if s > tab["declive_app_pct"]:
        return 2
    if s >= tab["declive_restrito_pct"]:
        return 3
    if s >= 15:
        return 4
    return 5 if s >= 5 else 6


def _reserva(cod, dentro, dist, rl, area, lado, tab):
    """Z5: exigida, células sugeridas (fragilidade, distância à drenagem, ordem da grade) e de onde saíram."""
    exigida = None if rl["percentual"] is None else rl["percentual"] / 100 * area
    origem, n, cel_ha = {}, 0, lado * lado / 1e4
    if exigida is not None:
        frag = tab["fragilidade"]
        candidatos = sorted((k for k in dentro if cod[k] in frag), key=lambda k: (frag.index(cod[k]), dist[k], k))
        n = min(len(candidatos), math.ceil(exigida * 1e4 / (lado * lado) - 1e-9))
        for k in candidatos[:n]:
            c0 = str(cod[k])
            origem[c0] = origem.get(c0, 0) + cel_ha
            cod[k] = 7
    return exigida, origem, n


def _consolidada(im, trechos, dentro, dist, cel_ha, tab):
    mf = im.get("modulos_fiscais")
    if im.get("fonte") != "car" or not _finito(mf):
        return None
    linha = next(x for x in tab["consolidada"] if x["ate_mf"] is None or mf <= x["ate_mf"])
    ha = None
    if linha["faixa_m"] is not None and trechos is not None:
        ha = sum(1 for k in dentro if dist[k] <= linha["faixa_m"]) * cel_ha
    return {"faixa_m": linha["faixa_m"], "texto": linha["texto"], "ha": ha}


def zonear(e, tab=None):  # pylint: disable=too-many-locals,too-many-statements
    """Z1 a Z9. e = {imovel (resultado de escolher), lat, lon, terreno: {geo, alturas} ou None, trechos ou None,
    raio_drenagem_m, uf, semiarido, vegetacao}."""
    tab = tab or IMOVEL
    im, t = e["imovel"], tab["textos"]
    lim, el, geom = t["limitacoes"], Elipsoide(tab["elipsoide"]), im["geometria"]
    cx = _caixa(geom)
    # projeção plana local: metros por grau no centro da caixa, pelos raios de curvatura do elipsoide
    lat0 = (cx[1] + cx[3]) / 2
    kx, ky = el.kx(lat0), el.ky(lat0)
    area = im["area_ha"] if _finito(im.get("area_ha")) else area_ha(geom, tab["elipsoide"])
    lado = max(tab["celula_min_m"], math.ceil(math.sqrt(area * 1e4 / tab["max_celulas"]) - 1e-9))
    largura, altura = (cx[2] - cx[0]) * kx, (cx[3] - cx[1]) * ky
    nx, ny = max(1, math.ceil(largura / lado - 1e-9)), max(1, math.ceil(altura / lado - 1e-9))
    dlon, dlat, cel_ha = lado / kx, lado / ky, lado * lado / 1e4
    cod, dentro = _dentro(cx, nx, ny, dlon, dlat, _arestas(geom))
    if not dentro:
        return {"situacao": "sem_celulas", "fonte": im["fonte"], "celula_m": lado, "area_ha": area,
                "alertas": list(im["alertas"]), "limitacoes": [lim["parcelamento"]]}
    relevo, trechos = _Relevo(e.get("terreno")), e.get("trechos")
    segs, desenho_tr = _segmentos(trechos, cx, kx, ky, largura, altura) if trechos else ([], [])
    dist, decl = [None] * (nx * ny), [None] * (nx * ny)
    com_relevo, soma_d, max_d, min_a, max_a = 0, 0, None, None, None
    for k in dentro:
        ii, jj = k // nx, k % nx
        xc, yc = (jj + 0.5) * lado, (ii + 0.5) * lado
        d = min((_distancia_segmento(xc, yc, s) for s in segs), default=math.inf)
        dist[k] = d
        q = relevo.pixel(cx[0] + (jj + 0.5) * dlon, cx[3] - (ii + 0.5) * dlat)
        s = None
        if q >= 0:
            s = relevo.declive(q)
            com_relevo += 1
            soma_d += s
            max_d = s if max_d is None or s > max_d else max_d
            alt = relevo.altitude(q)
            min_a = alt if min_a is None or alt < min_a else min_a
            max_a = alt if max_a is None or alt > max_a else max_a
        decl[k] = s
        cod[k] = _classe(d, s, tab)
    rl = reserva_legal(e.get("uf"), e.get("lat"), e.get("lon"), e.get("vegetacao"), tab)
    app_ha = sum(1 for k in dentro if cod[k] in (1, 2)) * cel_ha
    exigida, origem, n = _reserva(cod, dentro, dist, rl, area, lado, tab)
    mf = im.get("modulos_fiscais")
    art67 = im.get("fonte") == "car" and _finito(mf) and mf <= tab["reserva_legal"]["art67_mf"]
    rl_out = {"percentual": rl["percentual"], "base": rl["base"], "motivo": rl["motivo"],
              "amazonia_legal": rl["amazonia_legal"],
              "exigida_ha": exigida, "sugerida_ha": None if exigida is None else n * cel_ha, "origem": origem,
              "falta_art15_ha": None if exigida is None else max(0, exigida - app_ha), "art67": art67,
              "texto_art67": t["art67"] if art67 else None, "texto_art15": None if exigida is None else t["art15"]}
    total = len(dentro)
    conta = {}
    for k in dentro:
        conta[cod[k]] = conta.get(cod[k], 0) + 1
    classes = []
    for c in tab["classes"]:
        nn = conta.get(c["codigo"], 0)
        uso = c["uso"] + (t["semiarido"] if e.get("semiarido") is True and c["codigo"] in (5, 6) else "")
        classes.append({"codigo": c["codigo"], "nome": c["nome"], "artigo": c["artigo"], "uso": uso,
                        "cor": list(c["cor"]),
                        "celulas": nn, "ha": nn * cel_ha, "pct": 100 * nn / total})
    alertas, cobertura = list(im["alertas"]), 100 * com_relevo / total
    if cobertura < 100:
        alertas.append(f"O modelo de elevação cobre {fmt(cobertura, 0)}% da área; as células fora dele ficaram sem "
                       "classe de declive.")
    raio = e.get("raio_drenagem_m")
    if trechos is not None and _finito(raio) and _mais_longe(geom, e["lat"], e["lon"], kx, ky) > raio:
        alertas.append(f"A drenagem foi consultada num raio de {fmt(raio / 1000, 1)} km do ponto; a parte do imóvel "
                       "além dele pode ter cursos d'água que não estão no mapa.")
    # célula do ponto da amostra (a do centro fora do polígono não tem classe)
    jp, ip = math.floor((e["lon"] - cx[0]) / dlon), math.floor((cx[3] - e["lat"]) / dlat)
    kp = ip * nx + jp if 0 <= jp < nx and 0 <= ip < ny else -1
    limitacoes = [lim["janela"] if im["fonte"] == "janela" else lim["cadastro"], lim["relevo"],
                  lim["drenagem"] if trechos is not None else lim["sem_drenagem"], lim["classes"]]
    if exigida is not None:
        limitacoes.append(lim["reserva"])
    limitacoes.append(lim["parcelamento"])
    return {
        "situacao": "ok", "fonte": im["fonte"],
        "imovel": {"fonte": im["fonte"], "codigo": im["codigo"], "situacao_cadastro": im["situacao_cadastro"],
                   "area_declarada_ha": im["area_declarada_ha"], "area_ha": area,
                   "modulos_fiscais": im["modulos_fiscais"],
                   "sobrepostos": im["sobrepostos"], "motivos": im["motivos"]},
        "geometria": geom, "ponto": [e.get("lon"), e.get("lat")], "celula_m": lado,
        "grade": {"nx": nx, "ny": ny, "lon0": cx[0], "lat0": cx[3], "dlon": dlon, "dlat": dlat,
                  "linhas": _corridas(cod, nx, ny)},
        "classes": classes, "ponto_classe": cod[kp] if kp >= 0 and cod[kp] else None,
        "glebas": _glebas(cod, nx, ny, {"lado": lado, "lon0": cx[0], "lat0": cx[3], "dlon": dlon, "dlat": dlat,
                                        "total": total, "ponto": kp}, decl, tab),
        "area_ha": area, "area_celulas_ha": total * cel_ha, "cobertura_relevo_pct": cobertura,
        "drenagem_disponivel": trechos is not None,
        "drenagem_m": _extensao_drenagem(trechos, geom, cx, kx, ky, lado) if trechos is not None else None,
        "trechos_desenho": desenho_tr,
        "declive": {"medio_pct": soma_d / com_relevo, "max_pct": max_d} if com_relevo else None,
        "altitude": {"min_m": min_a, "max_m": max_a} if com_relevo else None,
        "rl": rl_out, "consolidada": _consolidada(im, trechos, dentro, dist, cel_ha, tab),
        "alertas": alertas, "limitacoes": limitacoes,
    }
