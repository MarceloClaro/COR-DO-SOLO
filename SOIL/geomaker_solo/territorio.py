"""Levantamento automático do território pelo ponto da amostra.

O Mapa do Registro de Imóveis (ONR) não tem API: é preciso abrir o mapa e olhar camada por
camada. Este módulo consulta, sozinho e de graça, os serviços públicos que publicam as mesmas
camadas e o meio físico do ponto:

- base cadastral e restrições: CAR, SIGEF, assentamentos, imóveis públicos, terras indígenas,
  quilombolas, unidades de conservação, sítios arqueológicos, cavernas, embargos do IBAMA,
  processos minerários e áreas militares (ANM/SIGMINE, SICAR, IBAMA);
- meio físico: geologia, geomorfologia, solos e vegetação do IBGE (1:250.000), SoilGrids (ISRIC),
  NDVI e produção primária do MODIS (NASA, via ORNL DAAC) e o relevo (Terrain Tiles, AWS);
- mapas para o laudo: solos, geologia e vegetação do IBGE (WMS), NDVI (NASA GIBS), e os mapas
  topográfico e de declive, desenhados aqui a partir do modelo digital de elevação.

A lista de serviços fica em dados/territorio.json e é a mesma do app (web/territorio.js); as
funções sem rede têm teste de paridade com o JavaScript.

Só as coordenadas saem do aparelho. Campos com nome ou CPF de pessoas nunca são pedidos.
O levantamento não substitui a certidão de matrícula, o mapa oficial do ONR nem a vistoria.
"""
import concurrent.futures
import datetime
import io
import json
import math
import re
import ssl
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image, ImageDraw

from .dados import CLASSES, TERRITORIO
from .motor import relacao_textural

FONTES = TERRITORIO["fontes"]
POR_ID = {f["id"]: f for f in FONTES}
MAPAS = TERRITORIO["mapas"]
MINERALOGIA = TERRITORIO["mineralogia"]
BIOMASSA = TERRITORIO["biomassa"]
_SEGURO = "-_.!~*'()"          # o mesmo conjunto que encodeURIComponent não codifica
MAX_ITENS = 5
_LUZ = (-0.5, 0.5, 0.7071067811865476)   # sol a noroeste (azimute 315°), 45° de altura
_SETORES = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"]
_ENTRE_COMPOSICOES = 13        # dias: o menor intervalo entre composições do MODIS, na virada do ano
_SERIE_INTEIRA = 120           # segundos: os pedidos de uma série do MODIS cabem no que o laudo espera pelos mapas
_PASSAGEIRO = re.compile(r"HTTP 50[234]|falha de rede")   # costuma passar logo, nas palavras de motivo_do_erro
_ESPERA_REPETIR = 1.5          # segundos antes do segundo pedido


# ------------------------------------------------------------------ formatação --
def arred(x):
    """Arredonda meio para longe do zero (igual a Math.round no app para positivos)."""
    return math.floor(x + 0.5) if x >= 0 else -math.floor(-x + 0.5)


def fmt(x, casas=1):
    """Número com vírgula e ponto de milhar, arredondado meio para longe do zero; zeros finais saem (82,0 vira "82")."""
    escala = 10 ** casas
    k = math.floor(abs(x) * escala + 0.5)
    inteiro, frac = divmod(k, escala)
    s = ("-" if x < 0 and k else "") + f"{inteiro:,}".replace(",", ".")
    if casas and frac:
        s += "," + str(frac).rjust(casas, "0").rstrip("0")
    return s


def texto_valor(v):
    """Valor em texto para o laudo: travessão se vazio, número com vírgula decimal, texto sem espaços repetidos.
    As cartas trazem "muito fraco : até 50m": sai sem espaço antes da pontuação e com a unidade separada do número."""
    if v is None or isinstance(v, bool):
        return "—"
    if isinstance(v, (int, float)):
        if not math.isfinite(v):
            return "—"
        return str(int(v)) if float(v).is_integer() else fmt(v, 1)
    s = re.sub(r" ([:;,])(?= |$)", r"\1", " ".join(str(v).split()))
    return re.sub(r"( \d+)m(?=[ ,;.)]|$)", r"\1 m", s) or "—"


def _normal(s):
    s = unicodedata.normalize("NFD", str(s or "").upper())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def _maiuscula(s):
    return s[:1].upper() + s[1:] if s else s


def _data_br(iso):
    p = str(iso or "")[:10].split("-")
    return f"{p[2]}/{p[1]}/{p[0]}" if len(p) == 3 else str(iso or "")


# --------------------------------------------------------------------- consultas --
def _q(v):
    return urllib.parse.quote(str(v), safe=_SEGURO)


def _coord(x):
    return f"{float(x):.6f}"


def _montar_url(base, pares):
    return base + ("&" if "?" in base else "?") + "&".join(f"{k}={_q(v)}" for k, v in pares)


def data_modis(d):
    """Data no formato do MODIS: A + ano + dia do ano (A2026305)."""
    return "A" + d.strftime("%Y%j")


def url_fonte(fonte, lat, lon, uf=None, hoje=None):
    """Endereço da consulta de uma fonte no ponto. None quando falta a UF (camada do CAR)."""
    x, y = _coord(lon), _coord(lat)
    tipo = fonte["tipo"]
    if tipo == "arcgis":
        pares = [("geometry", f"{x},{y}"), ("geometryType", "esriGeometryPoint"), ("inSR", "4326"),
                 ("spatialRel", "esriSpatialRelIntersects")]
        if fonte["raio_m"]:
            pares += [("distance", str(fonte["raio_m"])), ("units", "esriSRUnit_Meter")]
        pares += [("outFields", ",".join(fonte["campos"])), ("returnGeometry", "false"), ("f", "json")]
        return _montar_url(fonte["url"] + "/query", pares)
    if tipo == "wfs":
        camada = fonte["camada_wfs"]
        if "{uf}" in camada:
            if not uf:
                return None
            camada = camada.replace("{uf}", str(uf).lower())
        pares = [("service", "WFS"), ("version", "1.0.0"), ("request", "GetFeature"), ("typeName", camada),
                 ("outputFormat", "application/json"), ("srsName", "EPSG:4326"), ("maxFeatures", "20"),
                 ("propertyName", ",".join(fonte["campos"] + ([fonte["geometria"]] if fonte.get("poligono") else []))),
                 ("cql_filter", f"INTERSECTS({fonte['geometria']},POINT({x} {y}))")]
        return _montar_url(fonte["url"], pares)
    if tipo == "soilgrids":
        pares = [("lon", x), ("lat", y)] + [("property", p) for p in fonte["campos"]] + \
                [("depth", d) for d in fonte["profundidades"]] + [("value", "mean")]
        return _montar_url(fonte["url"], pares)
    if tipo == "modis":
        hoje = hoje or datetime.date.today()
        if fonte.get("anos"):
            ini, fim = datetime.date(hoje.year - fonte["anos"], 1, 1), datetime.date(hoje.year, 1, 1)
        else:
            ini, fim = hoje - datetime.timedelta(days=fonte["janela_dias"]), hoje
        pares = [("latitude", y), ("longitude", x), ("band", fonte["banda"]), ("startDate", data_modis(ini)),
                 ("endDate", data_modis(fim)), ("kmAboveBelow", "0"), ("kmLeftRight", "0")]
        return _montar_url(fonte["url"], pares)
    raise ValueError(f"tipo de fonte desconhecido: {tipo}")


def consultas(lat, lon, uf=None, hoje=None):
    """URL de consulta de cada fonte para o ponto: lista de {id, url}."""
    return [{"id": f["id"], "url": url_fonte(f, lat, lon, uf, hoje)} for f in FONTES]


# ------------------------------------------------------------------ interpretação --
def _base(f):
    return {"id": f["id"], "camada": f["camada"], "grupo": f["grupo"], "fonte": f["fonte"], "raio_m": f["raio_m"]}


def motivo_do_erro(e):
    """Erro da consulta em palavras: o nome técnico (TimeoutError, HTTPError) não diz nada a quem lê o laudo."""
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    if isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError):
        return "tempo esgotado"
    if isinstance(e, OSError):
        return "falha de rede"
    return "resposta que não se lê" if isinstance(e, (ValueError, KeyError, TypeError)) else "erro na consulta"


def _saida_da_falha(grupo):
    """O mapa do ONR não tem NDVI, SoilGrids nem as cartas do IBGE: para essas camadas, a saída é consultar de novo."""
    if grupo in ("Meio físico", "Vegetação e biomassa"):
        return "Consulte de novo mais tarde."
    return "Confira no mapa do ONR."


def falha(fonte_id, motivo):
    """Resultado de uma fonte que não respondeu (situação "falhou", com o motivo no texto)."""
    r = _base(POR_ID[fonte_id])
    r.update(
        {
            "situacao": "falhou",
            "n": None,
            "itens": [],
            "alerta": False,
            "texto": "Sem resposta do serviço ("
            + (" ".join(str(motivo).split()) or "erro")
            + "). "
            + _saida_da_falha(r["grupo"]),
        }
    )
    return r


def _rotulo(fonte, attrs):
    """Preenche o modelo do rótulo com os atributos; códigos com tradução em "valores" viram texto."""
    valores = fonte.get("valores") or {}

    def campo(m):
        v = attrs.get(m.group(1))
        return texto_valor((valores.get(m.group(1)) or {}).get(str(v), v))
    return re.sub(": —$", "", re.sub(r"\{(\w+)\}", campo, fonte["rotulo"]))


def _fase(v):
    """Fase do processo: texto aparado e sem espaços repetidos; ausente, vazia ou que não é texto vira nula."""
    return (" ".join(v.split()) or None) if isinstance(v, str) else None


def _feicoes_com_fase(fonte, attrs):
    """Rótulo e fase de cada feição de uma camada com fase, sem repetir rótulo e sem cortar em cinco."""
    vistos, lista = set(), []
    for a in attrs:
        t = _rotulo(fonte, a)
        if t not in vistos:
            vistos.add(t)
            lista.append({"rotulo": t, "fase": _fase(a.get(fonte["fase"]))})
    return lista


def _texto_lista(raio_m, itens, n):
    lista = "; ".join(itens[:MAX_ITENS]) + (f" e mais {n - MAX_ITENS}" if n > MAX_ITENS else "")
    if raio_m:
        km = texto_valor(raio_m / 1000)
        return f"{n} num raio de {km} km: {lista}." if n else f"Nada num raio de {km} km."
    return f"No ponto: {lista}." if n else "Nada no ponto."


def _codigo_por_simbolo(simbolo):
    m = re.match(r"[A-Z]+", simbolo or "")
    letras = m.group(0) if m else ""
    for k in range(len(letras), 0, -1):
        if letras[:k] in CLASSES:
            return letras[:k]
    return None


def _codigo_por_nome(parte):
    p = _normal(re.sub(r"^[A-Z]\s+", "", " ".join(str(parte).split())))
    melhor, tam = None, 0
    for cod, cl in CLASSES.items():
        nome = _normal(cl["nome"])
        if p.startswith(nome) and len(nome) > tam:
            melhor, tam = cod, len(nome)
    return melhor


def _ordem_app(codigo):
    cl = CLASSES.get(codigo)
    return _normal(cl["ordem"]).rstrip("S") if cl else None


def unidade_pedologica(attrs):
    """Unidade do mapa de solos do IBGE: legenda, símbolo, código do app, componentes, ordem, textura e relevo."""
    legenda = " ".join(str(attrs.get("legenda") or "").split())
    comp = " ".join(
        "".join(str(attrs.get(k) or "") for k in ("componente", "component1", "component2", "component3")).split()
    )
    simbolo = legenda.split(" - ", maxsplit=1)[0].strip() if " - " in legenda else ""
    componentes = []
    for parte in comp.split(" + ") if comp else []:
        c = _codigo_por_nome(parte)
        if c and c not in componentes:
            componentes.append(c)
    return {"legenda": legenda, "simbolo": simbolo, "codigo": _codigo_por_simbolo(simbolo), "componentes": componentes,
            "ordem": _normal(attrs.get("ordem")).strip() or None,
            "textura": texto_valor(attrs.get("textura")), "relevo": texto_valor(attrs.get("relevo"))}


def _soma(xs):
    """Soma da esquerda para a direita, como no JavaScript (o sum() do Python 3.12+ compensa o arredondamento)."""
    t = 0.0
    for x in xs:
        t += x
    return t


def _media_camadas(valores, espessuras):
    if any(v is None for v in valores):
        return None
    return _soma(v * e for v, e in zip(valores, espessuras)) / _soma(espessuras)


def resumo_soilgrids(resposta):
    """Argila em 0–30 e 30–100 cm, relação B/A, pH e carbono do SoilGrids (média do pixel de 250 m)."""
    try:
        camadas = resposta["properties"]["layers"]
    except (KeyError, TypeError):
        return None
    val = {}
    for c in camadas:
        fator = (c.get("unit_measure") or {}).get("d_factor") or 1
        val[c.get("name")] = {d["label"]: (None if d["values"].get("mean") is None else d["values"]["mean"] / fator)
                              for d in c.get("depths", [])}

    def media(prop, faixas, esp):
        v = val.get(prop) or {}
        return _media_camadas([v.get(f) for f in faixas], esp)

    sup, esp_sup = ["0-5cm", "5-15cm", "15-30cm"], [5, 10, 15]
    a = media("clay", sup, esp_sup)
    b = media("clay", ["30-60cm", "60-100cm"], [30, 40])
    ph = media("phh2o", sup, esp_sup)
    co = media("soc", sup, esp_sup)
    if a is None and b is None and ph is None and co is None:
        return None
    partes, rt, atende = [], None, None
    if a is not None and b is not None and a > 0:
        rt = b / a
        regra = relacao_textural(a, b)
        atende = regra["atende_b_textural"] if regra else None
        partes.append(
            f"argila ≈ {fmt(a, 0)}% em 0–30 cm e ≈ {fmt(b, 0)}% em 30–100 cm (relação B/A ≈ {fmt(rt, 2)}"
            + ("; pela regra do SiBCS, sugere B textural)" if atende else "; não sugere B textural pelo gradiente)")
        )
    if ph is not None:
        partes.append(f"pH em água ≈ {fmt(ph, 1)}")
    if co is not None:
        partes.append(f"carbono orgânico ≈ {fmt(co, 0)} g/kg em 0–30 cm")
    texto = "SoilGrids (ISRIC, pixel de 250 m; estimativa de mapa global, não medição): " + "; ".join(partes) + "."
    return {"argila_a": a, "argila_b": b, "relacao": rt, "atende_b_textural": atende, "ph": ph, "carbono_g_kg": co,
            "texto": texto}


def _classe_ndvi(v):
    for c in BIOMASSA["ndvi"]:
        if c["ate"] is None or v < c["ate"]:
            return c["texto"]
    return ""


def resumo_modis(fonte, resposta):
    """Série do MODIS no pixel: NDVI (média, mínimo, máximo) ou produção primária anual."""
    serie = resposta.get("subset") if isinstance(resposta, dict) else None
    if not isinstance(serie, list):
        return None
    lo, hi = fonte["validos"]
    pontos = []
    for s in serie:
        dados = s.get("data") or []
        v = dados[0] if dados else None
        if isinstance(v, (int, float)) and not isinstance(v, bool) and lo <= v <= hi:
            pontos.append((str(s.get("calendar_date", "")), v * fonte["escala"]))
    if not pontos:
        return None
    vals = [v for _, v in pontos]
    media = _soma(vals) / len(vals)
    if fonte["id"] == "ndvi":
        texto = (
            f"NDVI médio {fmt(media, 2)} (mínimo {fmt(min(vals), 2)}, máximo {fmt(max(vals), 2)}) em {len(vals)} "
            f"composições de 16 dias, de {_data_br(pontos[0][0])} a {_data_br(pontos[-1][0])}: {_classe_ndvi(media)}."
        )
        return {"media": media, "min": min(vals), "max": max(vals), "n": len(vals), "de": pontos[0][0],
                "ate": pontos[-1][0], "ultimo": vals[-1], "classe": _classe_ndvi(media), "texto": texto}
    fc = BIOMASSA["fracao_carbono"]
    ms = media * 10 / fc
    anos = [p[0][:4] for p in pontos]
    periodo = anos[0] if len(anos) == 1 else f"{anos[0]}–{anos[-1]}"
    texto = (
        f"Produção primária líquida média de {fmt(media, 2)} kg C/m² por ano ({periodo}) ≈ {fmt(ms, 1)} t de matéria "
        f"seca/ha por ano (fração de carbono {fmt(fc, 2)}). É a biomassa produzida a cada ano, não o estoque em pé."
    )
    return {"media_kgc_m2": media, "ms_t_ha_ano": ms, "anos": anos, "texto": texto}


def lacunas(resposta, anual=False):
    """O que o serviço não entregou de uma série do MODIS (buscar_serie), em frase para o fim do texto."""
    itens = [f"ano de {d[:4]}" if anual else f"composição de {_data_br(d)}" for d in resposta.get("puladas", [])]
    itens += [f"período de {_data_br(de)} a {_data_br(ate)}" for de, ate in resposta.get("sem_resposta", [])]
    return " Ficou de fora, por falha do serviço: " + "; ".join(itens) + "." if itens else ""


def _sem_valor(f, resposta):
    """O serviço respondeu, mas o pixel não tem valor (água, área urbana, solo exposto) ou o período não tem composição
    do satélite: não é falha, e o texto traz o motivo que a fonte informa. Sem leitura nenhuma, devolve None."""
    lidas, classe = 0, None
    if f["tipo"] == "soilgrids":
        camadas = (resposta.get("properties") or {}).get("layers")
        lidas = len(camadas) if isinstance(camadas, list) else 0
    elif isinstance(resposta.get("subset"), list):
        for s in resposta["subset"]:
            v = (s.get("data") or [None])[0]
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                continue
            lidas += 1
            classe = f.get("classes_sem_valor", {}).get(str(v)) or classe
    if not lidas and not resposta.get("sem_composicao"):
        return None
    motivo = f"a NASA o classifica como {classe} e não calcula a produção primária ali" if classe else f["sem_valor"]
    falta = f"valor neste pixel: {motivo}" if lidas else "composição do satélite no período consultado"
    r = _base(f)
    r.update({"situacao": "sem_dados", "n": 0, "itens": [], "alerta": False,
              "texto": f"O serviço respondeu, mas não há {falta}." + lacunas(resposta, f.get("anos"))})
    return r


def interpretar(fonte_id, resposta):
    """Resumo de uma camada: quantas feições, até 5 rótulos e um texto pronto para o laudo."""
    f = POR_ID[fonte_id]
    if not isinstance(resposta, dict):
        return falha(fonte_id, "resposta inválida")
    if "error" in resposta:
        erro = resposta["error"]
        return falha(fonte_id, erro.get("message") if isinstance(erro, dict) else erro)
    r = _base(f)
    if f["tipo"] in ("soilgrids", "modis"):
        s = resumo_soilgrids(resposta) if f["tipo"] == "soilgrids" else resumo_modis(f, resposta)
        if not s:
            return _sem_valor(f, resposta) or falha(fonte_id, "sem dados no pixel")
        s.update({k: resposta[k] for k in ("puladas", "sem_resposta") if resposta.get(k)})
        r.update({"situacao": "ok", "n": 1, "itens": [], "alerta": False,
                  "texto": s["texto"] + lacunas(resposta, f.get("anos")), "dados": s})
        return r
    feicoes = resposta.get("features")
    if not isinstance(feicoes, list):
        return falha(fonte_id, "resposta inválida")
    chave = "attributes" if f["tipo"] == "arcgis" else "properties"
    attrs = [(x.get(chave) if isinstance(x, dict) else None) or {} for x in feicoes]
    itens = []
    for a in attrs:
        t = _rotulo(f, a)
        if t not in itens:
            itens.append(t)
    n = len(itens)
    r.update({"situacao": "ok", "n": n, "itens": itens[:MAX_ITENS], "alerta": bool(f["atencao"] and n),
              "texto": _texto_lista(f["raio_m"], itens, n)})
    if attrs:
        a = attrs[0]
        if fonte_id == "municipio":
            r["dados"] = {"nome": texto_valor(a.get("NMMunicipio")), "uf": texto_valor(a.get("SGEstado")),
                          "ibge": texto_valor(a.get("CDMunicipio"))}
        elif fonte_id == "pedologia":
            r["dados"] = unidade_pedologica(a)
        elif fonte_id == "geologia":
            litos = [" ".join(str(a.get(k)).split()) for k in ("nm_lito1", "nm_lito2", "nm_lito3", "nm_lito4")
                     if a.get(k) and str(a.get(k)).strip()]
            r["dados"] = {"unidade": texto_valor(a.get("nm_unidade")), "sigla": texto_valor(a.get("letra_simb")),
                          "litos": litos, "tempo": texto_valor(a.get("nm_tempo_g"))}
        elif fonte_id == "vegetacao":
            r["dados"] = {"legenda": texto_valor(a.get("legenda")), "original": texto_valor(a.get("nm_pretet"))}
        elif fonte_id == "geomorfologia":
            r["dados"] = {"unidade": texto_valor(a.get("nm_unidade")), "regiao": texto_valor(a.get("nm_regiao"))}
    if fonte_id == "car":
        r["dados"] = {"imoveis": imoveis_car(attrs)}
    if f.get("poligono"):
        r["dados"] = {**(r.get("dados") or {}), "poligonos": _poligonos_de(fonte_id, feicoes)}
    if f.get("fase"):
        r["dados"] = {"feicoes": _feicoes_com_fase(f, attrs)}
    return r


def _geometria_multi(g):
    """Coordenadas de um Polygon ou MultiPolygon no formato de um MultiPolygon, a 6 casas e com os anéis fechados;
    None se a geometria não for válida (IMOVEL_USO_ESPEC, P2)."""
    if not isinstance(g, dict):
        return None
    tipo = g.get("type")
    partes = [g.get("coordinates")] if tipo == "Polygon" else g.get("coordinates") if tipo == "MultiPolygon" else None
    if not isinstance(partes, list) or not partes:
        return None
    out = []
    for poli in partes:
        if not isinstance(poli, list) or not poli:
            return None
        aneis = []
        for a in poli:
            if not isinstance(a, list) or len(a) < 4:
                return None
            anel = []
            for v in a:
                if not isinstance(v, list) or len(v) < 2 or None in (_numero_ou_nulo(v[0]), _numero_ou_nulo(v[1])):
                    return None
                anel.append([arred(v[0] * 1e6) / 1e6, arred(v[1] * 1e6) / 1e6])
            if anel[-1][0] != anel[0][0] or anel[-1][1] != anel[0][1]:
                anel.append(list(anel[0]))
            aneis.append(anel)
        out.append(aneis)
    return out


def _poligonos_de(fonte_id, feicoes):
    """Polígonos do CAR e do SIGEF com o código, a situação, a área declarada e os módulos fiscais (só no CAR)."""
    lista = []
    for x in feicoes:
        g = _geometria_multi(x.get("geometry")) if isinstance(x, dict) else None
        if g is None:
            continue
        a, car = x.get("properties") or {}, fonte_id == "car"
        lista.append({"codigo": _limpo_ou_nulo(a.get("cod_imovel") if car else a.get("parcela_codigo")),
                      "situacao": _limpo_ou_nulo(a.get("status_imovel") if car else a.get("status")),
                      "area_declarada_ha": _numero_ou_nulo(a.get("area") if car else a.get("area_hectares")),
                      "modulos_fiscais": _numero_ou_nulo(a.get("m_fiscal")) if car else None, "geometria": g})
    return lista


def _numero_ou_nulo(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) else None


def _limpo_ou_nulo(v):
    return None if v is None else " ".join(str(v).split()) or None


def imoveis_car(attrs):
    """Cadastros do CAR no ponto, sem repetir código.

    A triagem do crédito rural (agro.py) usa a situação, o tipo (AST e PCT são coletivos) e os módulos fiscais.
    """
    vistos, lista = set(), []
    for a in attrs:
        codigo = _limpo_ou_nulo(a.get("cod_imovel"))
        if not codigo or codigo in vistos:
            continue
        vistos.add(codigo)
        criacao = a.get("dat_criacao")
        criado = criacao[:10] if isinstance(criacao, str) and re.match(r"\d{4}-\d{2}-\d{2}", criacao) else None
        lista.append({"codigo": codigo, "situacao": _limpo_ou_nulo(a.get("status_imovel")),
                      "tipo": _limpo_ou_nulo(a.get("tipo_imovel")), "area_ha": _numero_ou_nulo(a.get("area")),
                      "modulos_fiscais": _numero_ou_nulo(a.get("m_fiscal")), "criado_em": criado})
    return lista


# ----------------------------------------------------------- cruzamento com o app --
def cruzar_pedologia(unidade, codigo_app):
    """Compara a classe do app com a unidade do mapa de solos do IBGE no ponto."""
    if not unidade:
        return None
    nome_app = CLASSES[codigo_app]["nome"] if codigo_app in CLASSES else str(codigo_app)
    texto = "Mapa de solos do IBGE (1:250.000) no ponto: " + (unidade["legenda"] or "sem legenda")
    comps = unidade["componentes"]
    principal = comps[0] if comps else unidade["codigo"]
    outros = [c for c in comps if c != principal]
    if outros:
        texto += " (associação com " + ", ".join(outros) + ")"
    texto += ". "
    if not principal and not unidade["ordem"]:
        return {
            "concordancia": "sem_solo",
            "texto": texto + "A unidade não tem classe de solo (área urbana, água ou rocha).",
        }
    app = f"O app indicou {nome_app} ({codigo_app})"
    ordem_mapa = _ordem_app(principal) if principal else unidade["ordem"]
    if codigo_app in (principal, unidade["codigo"]):
        c, t = "classe", app + ", a mesma classe do componente principal da unidade."
    elif codigo_app in comps:
        c, t = "componente", app + ", que aparece como componente secundário da unidade."
    elif _ordem_app(codigo_app) and _ordem_app(codigo_app) == ordem_mapa:
        c, t = "ordem", app + f": mesma ordem ({CLASSES[codigo_app]['ordem']}) do mapa, com outra subordem."
    else:
        c, t = "diverge", (app + ", que não consta da unidade mapeada. Na escala 1:250.000 cabem inclusões que o mapa "
                           "não separa: confira o perfil.")
    return {"concordancia": c, "texto": texto + t}


def mineralogia(codigo_app, pedologia=None, geologia=None, cor=None):
    """Mineralogia provável pela cor da amostra, pela classe de solo e pela rocha de origem."""
    tab = MINERALOGIA["classes"]
    itens = []
    if cor:
        itens.append({"base": "Cor da amostra (índice de avermelhamento)", "texto": cor})
    if codigo_app in tab:
        itens.append({"base": f"Classe indicada pelo app ({codigo_app})", "texto": _maiuscula(tab[codigo_app]) + "."})
    cod_mapa = (pedologia or {}).get("codigo")
    if cod_mapa and cod_mapa != codigo_app and cod_mapa in tab:
        itens.append(
            {
                "base": f"Unidade do mapa do IBGE ({pedologia['simbolo'] or cod_mapa})",
                "texto": _maiuscula(tab[cod_mapa]) + ".",
            }
        )
    litos = (geologia or {}).get("litos") or []
    if litos:
        alvo = _normal(" ".join(litos))
        regra = next((r for r in MINERALOGIA["rochas"] if re.search(r["padrao"], alvo)), None)
        base = "Rocha de origem: " + ", ".join(litos[:3])
        if regra:
            itens.append({"base": base, "texto": f"Minerais da rocha: {regra['minerais']}. No solo: {regra['solo']}."})
        else:
            itens.append(
                {
                    "base": base,
                    "texto": "O app não tem regra de mineralogia para esta rocha; veja a descrição da unidade "
                             "geológica.",
                }
            )
    if not itens:
        return None
    return {"itens": itens,
            "nota": ("Mineralogia provável, inferida. A confirmação exige difratometria de raios X da fração argila e "
                     "análise química (ataque sulfúrico, índices Ki e Kr).")}


def biomassa(lev):
    """Resumo da cobertura vegetal (vegetação do IBGE, NDVI e NPP); None se nenhuma dessas fontes respondeu."""
    por = {r["id"]: r for r in lev["resultados"]}
    partes = []
    veg = por.get("vegetacao")
    if veg and veg["situacao"] == "ok" and veg["itens"]:
        partes.append("Mapa de vegetação do IBGE no ponto: " + veg["itens"][0] + ".")
    for k in ("ndvi", "npp"):
        r = por.get(k)
        if r and r["situacao"] == "ok":
            partes.append(r["texto"])
    if not partes:
        return None
    return {
        "texto": " ".join(partes),
        "ndvi": (por.get("ndvi") or {}).get("dados"),
        "npp": (por.get("npp") or {}).get("dados"),
    }


def montar(lat, lon, resultados, quando):
    """Reúne os resultados das fontes no levantamento do ponto (dados principais, alertas, falhas e biomassa)."""
    por = {r["id"]: r for r in resultados}
    lev = {"quando": quando, "lat": lat, "lon": lon,
           "municipio": (por.get("municipio") or {}).get("dados"),
           "pedologia": (por.get("pedologia") or {}).get("dados"),
           "geologia": (por.get("geologia") or {}).get("dados"),
           "soilgrids": (por.get("soilgrids") or {}).get("dados"),
           "alertas": sum(1 for r in resultados if r["alerta"]),
           "falhas": sum(1 for r in resultados if r["situacao"] == "falhou"),
           "resultados": resultados}
    lev["biomassa"] = biomassa(lev)
    return lev


def resumo(lev):
    """Uma linha para o laudo em texto e para o WhatsApp."""
    atencao = [r for r in lev["resultados"] if r["alerta"]]
    partes = [f"{r['camada']} ({r['n']})" for r in atencao]
    t = ("Atenção: " + "; ".join(partes) + "." if partes else "Nenhuma restrição encontrada nas camadas consultadas.")
    if lev["falhas"]:
        t += f" {lev['falhas']} serviço{'' if lev['falhas'] == 1 else 's'} sem resposta: consulte de novo mais tarde."
    return t


# -------------------------------------------------------------------------- mapas --
def janela(lat, lon):
    """Caixa de lon/lat em torno do ponto, quadrada no terreno (cerca de 22 × 22 km)."""
    w = MAPAS["janela_graus"]
    wl = w / math.cos(math.radians(lat))
    return [lon - wl, lat - w, lon + wl, lat + w]


def _bbox(lat, lon):
    return ",".join(f"{v:.6f}" for v in janela(lat, lon))


def url_mapa(mapa, lat, lon):
    """URL WMS (GetMap) do recorte do mapa em torno do ponto."""
    t = str(MAPAS["tamanho_px"])
    pares = [
        ("SERVICE", "WMS"),
        ("VERSION", "1.1.1"),
        ("REQUEST", "GetMap"),
        ("LAYERS", mapa["camada"]),
        ("STYLES", ""),
        ("SRS", "EPSG:4326"),
        ("BBOX", _bbox(lat, lon)),
        ("WIDTH", t),
        ("HEIGHT", t),
        ("FORMAT", "image/png"),
    ]
    return _montar_url(mapa["url"], pares)


def url_legenda(mapa, lat, lon):
    """URL WMS (GetLegendGraphic) da legenda só com as classes presentes no recorte."""
    t = str(MAPAS["tamanho_px"])
    pares = [("SERVICE", "WMS"), ("VERSION", "1.1.1"), ("REQUEST", "GetLegendGraphic"), ("LAYER", mapa["camada"]),
             ("FORMAT", "image/png"), ("WIDTH", "14"), ("HEIGHT", "14"),
             ("LEGEND_OPTIONS", "hideEmptyRules:true;fontAntiAliasing:true;fontSize:10"),
             ("SRS", "EPSG:4326"), ("BBOX", _bbox(lat, lon)), ("SRCWIDTH", t), ("SRCHEIGHT", t)]
    return _montar_url(mapa["url"], pares)


def _branco(px, larg, x, y):
    i = (y * larg + x) * 4
    return px[i + 3] < 10 or min(px[i], px[i + 1], px[i + 2]) > 245


def inicio_ultima_secao(px, larg, alt):
    """Linha onde começa a última seção da legenda do GeoServer (só as classes presentes na janela).

    A seção começa com um quadradinho vazio (contorno, miolo branco) de 9 px; devolve a linha logo
    abaixo dele, ou -1 quando o padrão não aparece.
    """
    if larg < 12:
        return -1
    for y in range(alt - 9, -1, -1):
        if all(not _branco(px, larg, x, y) for x in range(2, 11)) and \
           all(not _branco(px, larg, x, y + 8) for x in range(2, 11)) and \
           all(not _branco(px, larg, 2, y + k) and not _branco(px, larg, 10, y + k) for k in range(9)) and \
           all(_branco(px, larg, 6, y + k) for k in range(1, 8)):
            return y + 11
    return -1


def largura_util(px, larg, alt, y0):
    """Última coluna com tinta a partir da linha y0, mais uma folga de 4 px."""
    ultimo = 0
    for y in range(max(0, y0), alt):
        for x in range(larg - 1, ultimo, -1):
            if not _branco(px, larg, x, y):
                ultimo = x
                break
    return min(larg, ultimo + 4)


# ------------------------------------------------------------------------ terreno --
def tiles_terreno(lat, lon):
    """Geometria da janela de relevo (pixels globais do zoom z) e os tiles Terrarium que a cobrem."""
    cfg = MAPAS["terreno"]
    z = cfg["z"]
    n = 2 ** z
    la = math.radians(lat)
    px = (lon + 180) / 360 * 256 * n
    py = (1 - math.log(math.tan(la) + 1 / math.cos(la)) / math.pi) / 2 * 256 * n
    mpp = 156543.03392804097 * math.cos(la) / n
    r = math.ceil(cfg["raio_m"] / mpp)
    x0, y0 = math.floor(px) - r, math.floor(py) - r
    lado = 2 * r + 1
    tiles = []
    for ty in range(y0 // 256, (y0 + lado - 1) // 256 + 1):
        for tx in range(x0 // 256, (x0 + lado - 1) // 256 + 1):
            tiles.append(
                {
                    "x": tx,
                    "y": ty,
                    "url": cfg["url"].replace("{z}", str(z)).replace("{x}", str(tx)).replace("{y}", str(ty)),
                }
            )
    return {"z": z, "mpp": mpp, "x0": x0, "y0": y0, "lado": lado, "c": r, "tiles": tiles}


def grade_terreno(geo, tiles):
    """Altitudes (m) da janela a partir dos tiles Terrarium em RGBA: {"x/y": bytes de 256 × 256 × 4}."""
    lado, out = geo["lado"], []
    for gy in range(geo["y0"], geo["y0"] + lado):
        for gx in range(geo["x0"], geo["x0"] + lado):
            t = tiles.get(f"{gx // 256}/{gy // 256}")
            if t is None:
                return None
            i = ((gy % 256) * 256 + gx % 256) * 4
            out.append(t[i] * 256 + t[i + 1] + t[i + 2] / 256 - 32768)
    return out


def _quantil(v, q):
    """Quantil de uma lista já em ordem crescente, com interpolação linear."""
    p = (len(v) - 1) * q
    i = math.floor(p)
    return v[i] + (v[i + 1] - v[i]) * (p - i) if i + 1 < len(v) else v[i]


def corrigir_relevo(grade, lado):
    """Tira os poços e picos do radar do relevo público e os refaz pelas vizinhas; o fundo do mar entra como 0 m.

    Regra do acabamento do SRTM (Slater et al., 2006): sai a célula a mais de 100 m das oito vizinhas. Aqui conta a
    mediana das oito, e a célula só sai se nenhuma vizinha boa chega perto dela: num paredão de verdade, alguma chega.
    Saem junto as células em volta que a falha contaminou. Devolve {"alturas", "trocadas"}, como web/territorio.js.
    """
    par = MAPAS["terreno"]["falhas"]
    ruim, trocadas = set(), []

    def vizinhas(c, r):
        i, j = divmod(c, lado)
        for a in range(max(0, i - r), min(lado - 1, i + r) + 1):
            for b in range(max(0, j - r), min(lado - 1, j + r) + 1):
                if (a, b) != (i, j):
                    yield a * lado + b, (a - i) ** 2 + (b - j) ** 2

    def saltou(c):
        v = [grade[q] for q, _ in vizinhas(c, 1)]
        return (any(abs(x - grade[c]) > par["salto_m"] for x in v)
                and abs(grade[c] - _quantil(sorted(v), 0.5)) > par["salto_m"])

    def contaminada(c):
        v = sorted(grade[q] for q, _ in vizinhas(c, par["raio"]) if q not in ruim)
        if len(v) < par["minimo"]:
            return False
        folga = par["halo_iq"] * (_quantil(v, 0.75) - _quantil(v, 0.25))
        return abs(grade[c] - _quantil(v, 0.5)) > max(par["halo_m"], folga)

    salto = [saltou(c) for c in range(lado * lado)]
    novas = [c for c, s in enumerate(salto) if s and all(
        salto[q] or abs(grade[q] - grade[c]) >= par["perto_m"] for q, _ in vizinhas(c, 1))]
    volta = 0
    while novas:
        ruim.update(novas)
        trocadas += novas
        novas = []
        if volta < par["voltas"]:
            for c in trocadas:
                novas += [q for q, _ in vizinhas(c, 1) if q not in ruim and q not in novas and contaminada(q)]
        volta += 1
    alturas = list(grade)
    for c in trocadas:
        r, boas = par["raio"], []
        while len(boas) < par["minimo"] and r < max(lado, par["raio"] + 1):
            boas = [(grade[q], d2) for q, d2 in vizinhas(c, r) if q not in ruim]
            r += 1
        soma = peso = 0
        for h, d2 in boas:
            soma += h / d2
            peso += 1 / d2
        if boas:
            alturas[c] = soma / peso
    return {"alturas": [0 if h < 0 else h for h in alturas], "trocadas": len(trocadas)}


def _gradiente(g, lado, mpp, i, j):
    """Gradiente de Horn (leste, norte) com as bordas repetidas."""
    def z(a, b):
        return g[min(lado - 1, max(0, a)) * lado + min(lado - 1, max(0, b))]
    a, b, c = z(i - 1, j - 1), z(i - 1, j), z(i - 1, j + 1)
    d, f = z(i, j - 1), z(i, j + 1)
    gg, h, k = z(i + 1, j - 1), z(i + 1, j), z(i + 1, j + 1)
    gx = ((c + 2 * f + k) - (a + 2 * d + gg)) / (8 * mpp)
    gy = ((a + 2 * b + c) - (gg + 2 * h + k)) / (8 * mpp)
    return gx, gy


def classe_relevo(declive):
    """Classe de relevo do SiBCS para o declive em %."""
    for c in MAPAS["relevo"]:
        if c["ate"] is None or declive < c["ate"]:
            return c
    return MAPAS["relevo"][-1]


def intervalo_curvas(amplitude):
    """Equidistância das curvas de nível: o menor valor redondo que dá até 12 curvas na amplitude."""
    for v in (1, 2, 5, 10, 20, 25, 50, 100, 200):
        if amplitude / v <= 12:
            return v
    return 500


def terreno(grade, geo, trocadas=0):
    """Altitude, declive no ponto e médio, classe de relevo do SiBCS, orientação e posição na paisagem.

    trocadas: quantas células corrigir_relevo refez (o texto conta).
    """
    lado, mpp, c = geo["lado"], geo["mpp"], geo["c"]
    q = MAPAS["terreno"]["raio_media_m"] / mpp
    r2 = q * q
    soma_d = soma_e = 0.0
    n = 0
    for i in range(lado):
        for j in range(lado):
            if (i - c) ** 2 + (j - c) ** 2 <= r2:
                gx, gy = _gradiente(grade, lado, mpp, i, j)
                soma_d += 100 * math.sqrt(gx * gx + gy * gy)
                soma_e += grade[i * lado + j]
                n += 1
    alt = grade[c * lado + c]
    gx, gy = _gradiente(grade, lado, mpp, c, c)
    d_ponto = 100 * math.sqrt(gx * gx + gy * gy)
    d_medio, e_medio = soma_d / n, soma_e / n
    tpi = alt - e_medio
    emin, emax = min(grade), max(grade)
    amp = emax - emin
    cl = classe_relevo(d_medio)
    if d_ponto < 1:
        orient = "sem orientação definida (plano)"
    else:
        az = math.degrees(math.atan2(-gx, -gy)) % 360
        orient = "vertente voltada para " + _SETORES[int(math.floor((az + 22.5) / 45)) % 8]
    if tpi > 5:
        pos = "topo ou interflúvio: posição de solos mais drenados e mais intemperizados"
    elif tpi < -5:
        pos = ("baixada ou fundo de vale: acúmulo de água e sedimentos (atenção a Gleissolos, Planossolos e "
               "Neossolos Flúvicos)")
    elif d_medio < 3:
        pos = "área plana"
    else:
        pos = "encosta"
    km = fmt(2 * MAPAS["terreno"]["raio_m"] / 1000, 0)
    intv = intervalo_curvas(amp)
    texto = (
        f"Altitude de {fmt(alt, 0)} m. Declive de {fmt(d_ponto, 1)}% no ponto e {fmt(d_medio, 1)}% em média num raio "
        f"de {fmt(MAPAS['terreno']['raio_media_m'], 0)} m: relevo {cl['classe']}. {_maiuscula(orient)}. Posição na "
        f"paisagem: {pos} (índice de posição topográfica {fmt(tpi, 1)} m). Amplitude de {fmt(amp, 0)} m na janela de "
        f"{km} × {km} km; curvas de nível a cada {intv} m."
    )
    if trocadas == 1:
        texto += (" 1 célula do modelo de relevo tinha altitude impossível, falha do radar, e foi refeita pelas "
                  "vizinhas.")
    elif trocadas:
        texto += (f" {trocadas} células do modelo de relevo tinham altitude impossível, falha do radar, e foram "
                  "refeitas pelas vizinhas.")
    return {
        "altitude_m": alt,
        "declive_ponto_pct": d_ponto,
        "declive_medio_pct": d_medio,
        "classe_relevo": cl["classe"],
        "orientacao": orient,
        "tpi_m": tpi,
        "posicao": pos,
        "min_m": emin,
        "max_m": emax,
        "amplitude_m": amp,
        "intervalo_curvas_m": intv,
        "texto": texto,
        "celulas_trocadas": trocadas,
    }


def _hipso(t):
    stops = MAPAS["hipsometria"]
    for k in range(1, len(stops)):
        if t <= stops[k][0] or k == len(stops) - 1:
            t0, c0 = stops[k - 1]
            t1, c1 = stops[k]
            u = 0 if t1 == t0 else min(1.0, max(0.0, (t - t0) / (t1 - t0)))
            return [c0[m] + (c1[m] - c0[m]) * u for m in range(3)]
    return list(stops[-1][1])


def imagem_terreno(grade, geo, modo="topografia"):
    """RGBA (lado × lado × 4) do mapa topográfico (hipsometria, sombreamento e curvas) ou de declive."""
    lado, mpp, c = geo["lado"], geo["mpp"], geo["c"]
    emin, emax = min(grade), max(grade)
    amp = emax - emin
    intv = intervalo_curvas(amp)
    lx, ly, lz = _LUZ
    out = [0] * (lado * lado * 4)
    for i in range(lado):
        for j in range(lado):
            gx, gy = _gradiente(grade, lado, mpp, i, j)
            e = grade[i * lado + j]
            if modo == "declive":
                cor = classe_relevo(100 * math.sqrt(gx * gx + gy * gy))["cor"]
            else:
                sombra = max(0.0, (-gx * lx - gy * ly + lz) / math.sqrt(gx * gx + gy * gy + 1))
                base = _hipso(0.5 if amp == 0 else (e - emin) / amp)
                cor = [arred(v * (0.45 + 0.55 * sombra)) for v in base]
                nivel = math.floor(e / intv)
                dir_ = grade[i * lado + j + 1] if j + 1 < lado else e
                baixo = grade[(i + 1) * lado + j] if i + 1 < lado else e
                if math.floor(dir_ / intv) != nivel or math.floor(baixo / intv) != nivel:
                    cor = [90, 60, 40]
            di, dj = i - c, j - c
            if (di == 0 and abs(dj) <= 4) or (dj == 0 and abs(di) <= 4):
                cor = [200, 0, 0]
            k = (i * lado + j) * 4
            out[k], out[k + 1], out[k + 2], out[k + 3] = int(cor[0]), int(cor[1]), int(cor[2]), 255
    return out


# ---------------------------------------------------------------------- consulta --
def _abrir(url, tempo_limite, accept="*/*"):
    """O corpo da resposta. Servidor sobrecarregado e falha de rede ganham um segundo pedido, dentro do mesmo
    tempo-limite (docs/AGUA_SOLO_ESPEC.md, M10)."""
    req = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": "GeoMakerSolo"})
    comeco = time.monotonic()
    try:
        return _pedir(req, tempo_limite)
    except OSError as e:
        resta = tempo_limite - (time.monotonic() - comeco) - _ESPERA_REPETIR
        if not _PASSAGEIRO.fullmatch(motivo_do_erro(e)) or resta <= 0:
            raise
    time.sleep(_ESPERA_REPETIR)
    return _pedir(req, resta)


def _pedir(req, tempo_limite):
    try:
        with urllib.request.urlopen(req, timeout=tempo_limite) as resp:
            return resp.read()
    except urllib.error.URLError as e:
        if not isinstance(e.reason, ssl.SSLError):
            raise
        # O servidor do SICAR só negocia troca de chaves RSA, que o Python deixa de fora por padrão.
        ctx = ssl.create_default_context()
        ctx.set_ciphers("DEFAULT")
        with urllib.request.urlopen(req, timeout=tempo_limite, context=ctx) as resp:
            return resp.read()


def _buscar_http(url, tempo_limite):
    return json.loads(_abrir(url, tempo_limite, "application/json").decode("utf-8"))


def _baixar(url, tempo_limite=30):
    return _abrir(url, tempo_limite)


def _dia_do_modis(s):
    """A2026329 é 25/11/2026: ano e dia do ano."""
    return datetime.datetime.strptime(s, "A%Y%j").date()


def buscar_serie(buscar, url, limite):
    """Série do MODIS no serviço do ORNL (docs/GEOCIENCIAS_FONTES.md, seção 4).

    Uma composição com defeito derruba todo pedido cuja janela a inclui (HTTP 400, com a data no corpo): o pedido é
    refeito sem ela, antes e depois da data, em até três datas seguidas e só dentro do primeiro tempo-limite. O que
    ficou de fora vai em "puladas" (datas) e "sem_resposta" (períodos). Período sem composição nenhuma é resposta, não
    falha ("sem_composicao")."""
    comeco, puladas, mudos, erros = time.monotonic(), [], [], []

    def pedir(a, b, vez):
        u = re.sub(r"startDate=A\d{7}", "startDate=" + data_modis(a), url)
        resta = max(1, min(limite, _SERIE_INTEIRA - (time.monotonic() - comeco)))
        try:
            return buscar(re.sub(r"endDate=A\d{7}", "endDate=" + data_modis(b), u), resta)
        except urllib.error.HTTPError as e:
            corpo = e.fp.read(1000).decode("utf-8", "replace") if e.fp else ""
            if "No data available" in corpo:
                return {"subset": [], "sem_composicao": True}
            m = re.search(r"modis_date=(A\d{7})", corpo)
            ruim = _dia_do_modis(m.group(1)) if m else None
            if ruim is None or not a <= ruim <= b or vez == 3 or time.monotonic() - comeco > limite:
                raise
        puladas.append(ruim.isoformat())
        partes, subset, um_dia = [], [], datetime.timedelta(days=1)
        if ruim > a:
            partes.append((a, ruim - um_dia))
        if (b - ruim).days >= _ENTRE_COMPOSICOES:
            partes.append((ruim + um_dia, b))
        for de, ate in partes:
            try:
                subset += pedir(de, ate, vez + 1)["subset"]
            except Exception as e:  # pylint: disable=broad-exception-caught  # a parte sem resposta fica declarada
                mudos.append([de.isoformat(), ate.isoformat()])
                erros.append(e)
        return {"subset": subset}

    resposta = pedir(*(_dia_do_modis(re.search(k + r"=(A\d{7})", url).group(1)) for k in ("startDate", "endDate")), 0)
    if not puladas:
        return resposta
    if not resposta["subset"] and erros:
        raise erros[0]
    return {"subset": resposta["subset"], "sem_composicao": not resposta["subset"], "puladas": sorted(puladas),
            "sem_resposta": mudos}


def levantar(lat, lon, buscar=None, tempo_limite=None, hoje=None):
    """Consulta todas as camadas no ponto. Nunca lança erro: cada serviço que falha vira uma linha "falhou"."""
    buscar = buscar or _buscar_http
    hoje = hoje or datetime.date.today()

    def uma(fonte, uf=None):
        url = url_fonte(fonte, lat, lon, uf, hoje)
        if url is None:
            return falha(fonte["id"], "UF do ponto desconhecida")
        try:
            limite = tempo_limite or fonte.get("tempo_limite_s") or TERRITORIO["tempo_limite_s"]
            resposta = buscar_serie(buscar, url, limite) if fonte["tipo"] == "modis" else buscar(url, limite)
            return interpretar(fonte["id"], resposta)
        except Exception as e:  # pylint: disable=broad-exception-caught  # rede, tempo, JSON: vira linha "falhou"
            return falha(fonte["id"], motivo_do_erro(e))

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        futuros = {f["id"]: ex.submit(uma, f) for f in FONTES if f["id"] != "car"}
        uf = (futuros["municipio"].result().get("dados") or {}).get("uf")
        futuros["car"] = ex.submit(uma, POR_ID["car"], uf if uf and uf != "—" else None)
        resultados = [futuros[f["id"]].result() for f in FONTES]
    quando = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return montar(lat, lon, resultados, quando)


def mapas(lat, lon, baixar=None):
    """Mapas para o laudo (imagens PIL): solos, geologia, vegetação, NDVI, topografia e declive.

    Devolve {"terreno": estatísticas ou None, "imagens": {id: {"mapa": Image, "legenda": Image ou None,
    "titulo": str, "fonte": str}}}. Cada mapa que falha fica de fora; nunca lança erro.
    """
    baixar = baixar or _baixar
    imagens, est = {}, None

    def marcar(im):
        d = ImageDraw.Draw(im)
        c = im.size[0] // 2
        d.ellipse([c - 7, c - 7, c + 7, c + 7], outline=(255, 255, 255), width=3)
        d.ellipse([c - 6, c - 6, c + 6, c + 6], outline=(200, 0, 0), width=2)
        return im

    for m in MAPAS["wms"]:
        try:
            im = marcar(Image.open(io.BytesIO(baixar(url_mapa(m, lat, lon)))).convert("RGB"))
            leg = None
            if m["legenda"]:
                lg = Image.open(io.BytesIO(baixar(url_legenda(m, lat, lon)))).convert("RGBA")
                px, (lw, lh) = list(lg.tobytes()), lg.size
                y0 = inicio_ultima_secao(px, lw, lh)
                if y0 >= 0:
                    fundo = Image.new("RGBA", lg.size, (255, 255, 255, 255))
                    leg = (
                        Image.alpha_composite(fundo, lg).convert("RGB").crop((0, y0, largura_util(px, lw, lh, y0), lh))
                    )
            imagens[m["id"]] = {"mapa": im, "legenda": leg, "titulo": m["titulo"], "fonte": m["fonte"]}
        except Exception:  # pylint: disable=broad-exception-caught  # o mapa que falha fica de fora (docstring)
            continue
    try:
        geo = tiles_terreno(lat, lon)
        tiles = {
            f"{t['x']}/{t['y']}": Image.open(io.BytesIO(baixar(t["url"]))).convert("RGBA").tobytes()
            for t in geo["tiles"]
        }
        grade = grade_terreno(geo, tiles)
        if grade:
            certo = corrigir_relevo(grade, geo["lado"])
            grade = certo["alturas"]
            est = terreno(grade, geo, certo["trocadas"])
            fonte = MAPAS["terreno"]["fonte"]
            for modo, titulo in (("topografia", "Mapa topográfico"), ("declive", "Mapa de declive")):
                im = Image.frombytes("RGBA", (geo["lado"], geo["lado"]), bytes(imagem_terreno(grade, geo, modo)))
                imagens[modo] = {
                    "mapa": im.convert("RGB").resize(
                        (480, 480), Image.NEAREST if modo == "declive" else Image.BILINEAR
                    ),
                    "legenda": None,
                    "titulo": titulo,
                    "fonte": fonte,
                }
    except Exception:  # pylint: disable=broad-exception-caught  # sem relevo, os demais mapas seguem
        pass
    return {"terreno": est, "imagens": imagens}
