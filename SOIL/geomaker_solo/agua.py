"""Água no solo, evaporação, irrigação e salinidade (docs/AGUA_SOLO_ESPEC.md, versão 1.8.0).

Lê a série diária e as normais da NASA POWER gravadas na revisão aprovada da consulta meteorológica e confere o
produto: ponto, janela, unidades, lacunas e procedência. Calcula, para o solo, o clima e a cultura da análise:
- a ET0 diária (FAO-56);
- o balanço hídrico em faixa das duas zonas de raízes e a decisão de irrigar;
- o manejo por balanço e o plano mensal com a chuva de ano seco;
- a evaporação do solo exposto;
- a emenda MERRA-2/GEOS-IT da reanálise e a concordância com a umidade da reanálise;
- o contexto climático e a salinidade (FAO-29 e SiBCS).

O teor de água inicial não foi medido. Por isso o balanço acompanha a faixa de todos os estados possíveis e só decide
quando a faixa inteira fica do mesmo lado da RAW. Dado ausente não é zero, e cultura sem linha na fonte fica sem
parâmetro.

Espelho de web/agua.js (GeoAgua), com teste de paridade (tests/test_agua.py). Funções puras: as tabelas
(dados/agua.json) entram por parâmetro. Entradas inválidas levantam ValueError com a mesma mensagem do app.
"""
import calendar
import copy
import datetime
import json
import math
import re

from . import agro as A
from .agro import _dividir, _js_str as _texto_js, _somar, _to_fixed  # os mesmos utilitários do espelho do JS
from .territorio import fmt

PARAMETROS = ["PRECTOTCORR", "T2M_MAX", "T2M_MIN", "T2MDEW", "RH2M", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "GWETTOP",
              "GWETROOT", "GWETPROF", "EVLAND"]
NOMES_PARAMETROS = {"PRECTOTCORR": "Chuva", "T2M_MAX": "Temperatura máxima", "T2M_MIN": "Temperatura mínima",
                    "T2MDEW": "Ponto de orvalho", "RH2M": "Umidade relativa do ar", "WS2M": "Vento a 2 m",
                    "ALLSKY_SFC_SW_DWN": "Radiação solar", "PS": "Pressão do ar",
                    "GWETTOP": "Umidade da superfície do solo", "GWETROOT": "Umidade do solo na zona das raízes",
                    "GWETPROF": "Umidade do perfil do solo", "EVLAND": "Evapotranspiração da reanálise",
                    "T2M_MAX_AVG": "Média das temperaturas máximas", "T2M_MIN_AVG": "Média das temperaturas mínimas"}
# Unidades da resposta da POWER (docs/AGUA_SOLO_FONTES.md, seções 1 e 2).
UNIDADES_DIARIO = {"PRECTOTCORR": "mm/day", "T2M_MAX": "C", "T2M_MIN": "C", "T2MDEW": "C", "RH2M": "%", "WS2M": "m/s",
                   "ALLSKY_SFC_SW_DWN": "MJ/m^2/day", "PS": "kPa", "GWETTOP": "1", "GWETROOT": "1", "GWETPROF": "1",
                   "EVLAND": "mm/day"}
UNIDADES_NORMAIS = {"T2M_MAX_AVG": "C", "T2M_MIN_AVG": "C", "T2MDEW": "C", "WS2M": "m/s",
                    "ALLSKY_SFC_SW_DWN": "MJ/m^2/day", "PS": "kPa", "PRECTOTCORR": "mm/day"}
_GWET = ["GWETTOP", "GWETROOT", "GWETPROF"]
_NAO_NEGATIVOS = ["PRECTOTCORR", "WS2M", "ALLSKY_SFC_SW_DWN"]
_ENTRADAS_ET0 = [("T2M_MAX", "tmax"), ("T2M_MIN", "tmin"), ("T2MDEW", "tdew"), ("WS2M", "u2"),
                 ("ALLSKY_SFC_SW_DWN", "rs"), ("PS", "pressao_kpa")]
FASES = ["inicial", "intermediaria", "final"]
_CHAVE_KC = {"inicial": "ini", "intermediaria": "mid", "final": "end"}
_URL_DIARIA = "https://power.larc.nasa.gov/api/temporal/daily/point"
_PREFIXO_POWER = "https://power.larc.nasa.gov/"
NOME = "Água no solo (NASA POWER)"
AVISO_GEOSIT = ("Parte da série é de baixa latência (GEOS-IT); a NASA substitui esses dias por dados de qualidade "
                "climática em 2 a 3 meses.")
# A janela tem 120 dias e as normais, 25 anos (regras P2 e P3).
DIAS_SERIE = 120
ANOS_NORMAIS = 25
_TOLERANCIA_PONTO = 0.01
_FOLGA = 1e-9
_DIA_MS = 86400000
_MS_POR_GRAU = 240000
_MAX_LISTA = 5
_RE_INSTANTE = re.compile(r"(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?"
                          r"(?:Z|([+-])(\d{2}):(\d{2}))", re.ASCII)
_RE_DIA = re.compile(r"(\d{4})(\d{2})(\d{2})", re.ASCII)
_RE_MES = re.compile(r"(\d{4})(\d{2})", re.ASCII)
_RE_ANO = re.compile(r"\d{4}", re.ASCII)
_EPOCA = datetime.date(1970, 1, 1)
_FRACOES = ["areia", "silte", "argila"]
_ERRO_INSTANTE = "instante inválido: use AAAA-MM-DDThh:mm, com segundos opcionais e o fuso (Z ou ±hh:mm)"
_ERRO_FASE = "fase da cultura: use inicial, intermediaria ou final"
_ERRO_PST = "PST (%): informe um valor de 0 a 100%"


# ------------------------------------------------------------------- utilidades --
def _finito(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _numero_js(x):
    """typeof x === "number" (inclui NaN e infinito)."""
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def _verdadeiro(x):
    """Verdade do JavaScript: listas e objetos vazios contam como verdadeiros."""
    if x is None or x is False:
        return False
    if _numero_js(x):
        return x != 0 and not math.isnan(x)
    if isinstance(x, str):
        return x != ""
    return True


def _ou(x, padrao):
    """Texto de `x || padrao` no JavaScript."""
    return _texto_js(x) if _verdadeiro(x) else padrao


def _objeto(x):
    return x if isinstance(x, dict) else {}


def _lista(x):
    return x if isinstance(x, list) else []


def _copia(x):
    return None if x is None else json.loads(json.dumps(x))


def _media(v):
    return _somar(v) / len(v) if v else None


def _limitar(x, a, b):
    return min(max(x, a), b)


def _validos(v):
    return [x for x in v if _finito(x)]


def _medio(x):
    """Ponto médio de uma faixa da fonte ([mín., máx.]); um número fica como está."""
    return (x[0] + x[1]) / 2 if isinstance(x, list) else x


def _data_br(iso):
    return f"{iso[8:10]}/{iso[5:7]}/{iso[:4]}" if A.data_valida(iso) else "—"


def _dia(iso):
    return datetime.date.fromisoformat(iso)


def _data_de(ms):
    return (_EPOCA + datetime.timedelta(days=ms // _DIA_MS)).isoformat()


def _somar_dias(iso, n):
    return (_dia(iso) + datetime.timedelta(days=n)).isoformat()


def _dia_do_ano(iso):
    return _dia(iso).timetuple().tm_yday


def _dias_no_mes(ano, mes):
    """Dias do mês como no Date.UTC do JavaScript, que lê os anos de 0 a 99 como 1900 a 1999."""
    if 0 <= ano <= 99:
        ano += 1900
    bissexto = (ano % 4 == 0 and ano % 100 != 0) or ano % 400 == 0
    return [31, 29 if bissexto else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1]


def _lista_curta(v, n):
    return ", ".join(v[:n]) + (f" e mais {len(v) - n}" if len(v) > n else "")


def _latitude(lat):
    if not _finito(lat) or lat < -90 or lat > 90:
        raise ValueError("latitude: informe um valor de -90 a 90")
    return lat


def _longitude(lon):
    if not _finito(lon) or lon < -180 or lon > 180:
        raise ValueError("longitude: informe um valor de -180 a 180")
    return lon


def _relogio_valido(m):
    """Hora, minuto, segundo e fuso dentro dos limites."""
    segundo_ok = m[6] is None or int(m[6]) <= 59
    fuso_ok = m[8] is None or (int(m[9]) <= 23 and int(m[10]) <= 59)
    return int(m[4]) <= 23 and int(m[5]) <= 59 and segundo_ok and fuso_ok


def _instante(t):
    """Milissegundos UTC de um instante ISO com fuso (Z ou ±hh:mm)."""
    m = _RE_INSTANTE.fullmatch(t) if isinstance(t, str) else None
    if m and A.data_valida(t[:10]) and _relogio_valido(m):
        segundos = calendar.timegm((int(m[1]), int(m[2]), int(m[3]), int(m[4]), int(m[5]),
                                    0 if m[6] is None else int(m[6])))
        ms = segundos * 1000 + (0 if m[7] is None else int((m[7] + "00")[:3]))
        if m[8] is not None:
            ms -= (-1 if m[8] == "-" else 1) * (int(m[9]) * 60 + int(m[10])) * 60000
        return ms
    raise ValueError(_ERRO_INSTANTE)


def _instante_ou_nulo(t):
    try:
        return _instante(t)
    except ValueError:
        return None


# ------------------------------------------------------------ Parte B: consultas --
def janela_diaria(t, lon):
    """P2: o último dia é o dia solar local anterior a T; o dia solar é a data UTC de T + lon/15 h."""
    ms = _instante(t)
    _longitude(lon)
    solar = _data_de(math.floor((ms + lon * _MS_POR_GRAU) / _DIA_MS) * _DIA_MS)
    fim = _somar_dias(solar, -1)
    return {"inicio": _somar_dias(fim, 1 - DIAS_SERIE), "fim": fim, "dias": DIAS_SERIE, "dia_solar": solar}


def anos_normais(t, lon):
    """P3: de (ano do dia solar − 25) a (ano do dia solar − 1)."""
    ano = int(janela_diaria(t, lon)["dia_solar"][:4])
    return {"inicio": ano - ANOS_NORMAIS, "fim": ano - 1}


def url_power_diario(lat, lon, j):
    """Endereço da série diária da POWER (comunidade AG, dia solar local)."""
    _latitude(lat)
    _longitude(lon)
    if (not isinstance(j, dict) or not A.data_valida(j.get("inicio")) or not A.data_valida(j.get("fim"))
            or j["inicio"] > j["fim"]):
        raise ValueError("janela da série diária inválida")
    return (f"{_URL_DIARIA}?parameters={','.join(PARAMETROS)}&community=AG&longitude={_to_fixed(lon, 4)}"
            f"&latitude={_to_fixed(lat, 4)}&start={j['inicio'].replace('-', '')}&end={j['fim'].replace('-', '')}"
            "&format=JSON&time-standard=LST")


def url_normais(lat, lon, t):
    """Endereço das normais mensais dos 25 anos completos antes do ano do dia solar de T."""
    j = janela_diaria(t, lon)
    ano = int(j["dia_solar"][:4])
    return A.url_power_mensal(lat, lon, ano - ANOS_NORMAIS, ano - 1, j["dia_solar"])


# ------------------------------------------------------------ Parte B: leitura --
def _recusar_constante(_):
    raise ValueError("constante fora do JSON")


def _ler_json(resposta):
    if not isinstance(resposta, str):
        return resposta
    try:
        return json.loads(resposta, parse_constant=_recusar_constante)
    except ValueError:
        raise ValueError("resposta da POWER inválida: o texto não é JSON") from None


def _cabecalho(r):
    """Metadados comuns das respostas da POWER: preenchimento, versão, fontes, padrão de tempo e ponto."""
    cab = _objeto(r.get("header"))
    api = _objeto(cab.get("api"))
    geo = _objeto(r.get("geometry"))
    c = _lista(geo.get("coordinates"))

    def coordenada(i):
        return c[i] if len(c) > i and _finito(c[i]) else None
    versao = api.get("version")
    return {"fill": cab["fill_value"] if _finito(cab.get("fill_value")) else -999,
            "versao_api": versao if isinstance(versao, str) and versao else None,
            "fontes_dados": [s for s in _lista(cab.get("sources")) if isinstance(s, str)],
            "time_standard": cab["time_standard"] if isinstance(cab.get("time_standard"), str) else None,
            "ponto_fonte": {"lat": coordenada(1), "lon": coordenada(0), "alt": coordenada(2)}}


def _unidade(r, k):
    par = _objeto(r.get("parameters"))
    return par[k]["units"] if isinstance(par.get(k), dict) and isinstance(par[k].get("units"), str) else None


def ler_power_diario(resposta):
    """P4: série compacta; −999 vira None. Resposta malformada ou parâmetro ausente levanta ValueError."""
    r = _ler_json(resposta)
    props = r.get("properties") if isinstance(r, dict) else None
    par = props.get("parameter") if isinstance(props, dict) else None
    if not isinstance(par, dict):
        raise ValueError("resposta da POWER inválida: sem properties.parameter")
    for k in PARAMETROS:
        if not isinstance(par.get(k), dict):
            raise ValueError("parâmetro ausente na resposta da POWER: " + k)
    cab = _cabecalho(r)
    chaves = sorted(par["PRECTOTCORR"])
    datas = []
    if not chaves:
        raise ValueError("série da POWER sem datas")
    for i, k in enumerate(chaves):
        m = _RE_DIA.fullmatch(k)
        iso = f"{m[1]}-{m[2]}-{m[3]}" if m else ""
        if not A.data_valida(iso) or (i > 0 and _somar_dias(datas[i - 1], 1) != iso):
            raise ValueError("datas da série da POWER com falha ou fora de ordem (" + k + ")")
        datas.append(iso)
    valores, unidades = {}, {}
    for p in PARAMETROS:
        s = par[p]
        if len(s) != len(chaves):
            raise ValueError("datas da série da POWER diferentes entre os parâmetros: " + p)
        lista = []
        for k in chaves:
            if k not in s:
                raise ValueError("datas da série da POWER diferentes entre os parâmetros: " + p)
            if not _finito(s[k]):
                raise ValueError("valor inválido na série da POWER: " + p + " em " + k)
            lista.append(None if s[k] == cab["fill"] else s[k])
        valores[p] = lista
        unidades[p] = _unidade(r, p)
    return {"versao_api": cab["versao_api"], "fontes_dados": cab["fontes_dados"], "time_standard": cab["time_standard"],
            "ponto_fonte": cab["ponto_fonte"], "unidades": unidades, "inicio": datas[0], "fim": datas[-1],
            "datas": datas, "valores": valores}


def ler_normais(resposta):
    """Normais mensais (agro.clima_power) e a chuva de cada ano e mês, em mm, com os dias reais do mês (C12)."""
    r = _ler_json(resposta)
    c = A.clima_power(r)
    if c["situacao"] != "ok":
        raise ValueError("normais da POWER: " + c["motivo"])
    cab = _cabecalho(r)
    chuva = r["properties"]["parameter"]["PRECTOTCORR"]
    vistos = set()
    for k in chuva:
        m = _RE_MES.fullmatch(k)
        if m and 1 <= int(m[2]) <= 12:
            vistos.add(m[1])
    anos = sorted(vistos)
    if not anos:
        raise ValueError("normais da POWER sem anos")
    chuva_anos = {}
    for a in anos:
        meses = []
        for mes in range(1, 13):
            v = chuva.get(f"{a}{mes:02d}")
            meses.append(v * _dias_no_mes(int(a), mes) if _finito(v) and v != cab["fill"] else None)
        chuva_anos[a] = meses
    return {"situacao": "ok", "ano_inicio": int(anos[0]), "ano_fim": int(anos[-1]), "lat": c["lat"], "lon": c["lon"],
            "altitude_m": c["altitude_m"], "inicio": c["inicio"], "fim": c["fim"], "meses": c["meses"],
            "chuva_anos": chuva_anos, "ponto_fonte": cab["ponto_fonte"],
            "unidades": {p: _unidade(r, p) for p in A.PARAMETROS_POWER}, "versao_api": cab["versao_api"],
            "fontes_dados": cab["fontes_dados"]}


# ---------------------------------------------------------- Parte B: auditoria --
def _serie_completa(d):
    datas, valores = d.get("datas"), d.get("valores")
    return isinstance(datas, list) and isinstance(valores, dict) and all(
        isinstance(valores.get(k), list) and len(valores[k]) == len(datas) for k in PARAMETROS)


def _texto_ponto(p):
    if isinstance(p, dict) and _finito(p.get("lat")) and _finito(p.get("lon")):
        return fmt(p["lat"], 4) + "; " + fmt(p["lon"], 4)
    return "sem ponto"


def _ano_final(n):
    """Último ano das normais, pelo campo e pelas chaves da chuva por ano."""
    anos = [n["ano_fim"]] if _finito(n.get("ano_fim")) else []
    if isinstance(n.get("chuva_anos"), dict):
        anos += [int(a) for a in n["chuva_anos"] if _RE_ANO.fullmatch(a)]
    return max(anos) if anos else None


def _nome_parametro(k):
    """Nome em palavras, com a sigla da NASA entre parênteses, para quem lê a auditoria."""
    return f"{NOMES_PARAMETROS[k]} ({k})"


def _diferencas_unidade(unidades, esperadas, ordem):
    dif = []
    for k in ordem:
        u = unidades.get(k) if isinstance(unidades, dict) else None
        if u != esperadas[k]:
            dif.append(_nome_parametro(k) + " em " + ("unidade não informada" if u is None else _texto_js(u)) +
                       " (esperada " + esperadas[k] + ")")
    return dif


def _ano_incompleto(v):
    return not isinstance(v, list) or len(v) != 12 or any(x is None for x in v)


def _cronologia(item, po, c, tem_c, d, n):
    coleta_modo = po.get("modo") != "agora"
    if coleta_modo:
        t_p = _instante_ou_nulo(po.get("T"))
        mesmo = t_p is not None and t_p == (_instante_ou_nulo(c.get("data_hora_utc")) if tem_c else None)
        item("cronologia", "ok" if mesmo else "bloqueio",
             "O produto usou o instante da coleta." if mesmo else "O produto usou outro instante de referência.")
    try:
        j = janela_diaria((c.get("data_hora_utc") if tem_c else None) if coleta_modo else po.get("T"),
                          c.get("lon") if tem_c else None)
    except ValueError:
        j = None
    if j is None:
        item("cronologia", "bloqueio",
             "Sem instante ou longitude de referência válidos: a janela da série não pode ser conferida.")
        return
    datas = d.get("datas")
    ok_j = (d.get("inicio") == j["inicio"] and d.get("fim") == j["fim"] and isinstance(datas, list) and
            len(datas) == DIAS_SERIE and datas[0] == j["inicio"] and datas[DIAS_SERIE - 1] == j["fim"])
    item("cronologia", "ok" if ok_j else "bloqueio",
         f"A série diária vai de {_data_br(j['inicio'])} a {_data_br(j['fim'])}, até o dia solar anterior à coleta."
         if ok_j else f"A série diária (de {_data_br(d.get('inicio'))} a {_data_br(d.get('fim'))}) não é a janela de "
                      f"{_data_br(j['inicio'])} a {_data_br(j['fim'])}.")
    ano = int(j["dia_solar"][:4])
    ultimo = _ano_final(n)
    ok_n = ultimo is not None and ultimo < ano
    item("cronologia", "ok" if ok_n else "bloqueio",
         f"As normais terminam em {_texto_js(ultimo)}, antes do ano da coleta." if ok_n else
         "As normais " + ("não dizem o último ano" if ultimo is None else "vão até " + _texto_js(ultimo)) +
         f": nenhum ano a partir de {ano} pode entrar.")
    if ok_n and (n.get("ano_inicio") != ano - ANOS_NORMAIS or n.get("ano_fim") != ano - 1):
        item("cronologia", "alerta", f"As normais são de {_texto_js(n.get('ano_inicio'))} a "
                                     f"{_texto_js(n.get('ano_fim'))}, não de {ano - ANOS_NORMAIS} a {ano - 1} "
                                     "(regra P3).")


def _unidades_e_cobertura(item, d, n):
    dif = _diferencas_unidade(d.get("unidades"), UNIDADES_DIARIO, PARAMETROS)
    item("unidade", "bloqueio" if dif else "ok", "Unidade fora da regra na série diária: " + "; ".join(dif) + "."
         if dif else "Unidades da série diária conferidas.")
    lst = d.get("time_standard") == "LST"
    item("unidade", "ok" if lst else "bloqueio", "Série diária no dia solar local (LST)." if lst else
         "Série diária fora do dia solar local (" + _ou(d.get("time_standard"), "padrão não informado") + ").")
    dif = _diferencas_unidade(n.get("unidades"), UNIDADES_NORMAIS, A.PARAMETROS_POWER)
    item("unidade", "bloqueio" if dif else "ok", "Unidade fora da regra nas normais: " + "; ".join(dif) + "."
         if dif else "Unidades das normais conferidas.")
    completa = _serie_completa(d)
    if completa:
        fora = [_nome_parametro(k) + " com valor negativo" for k in _NAO_NEGATIVOS
                if any(_numero_js(v) and v < 0 for v in d["valores"][k])]
        fora += [_nome_parametro(k) + " fora de 0 a 1" for k in _GWET
                 if any(_numero_js(v) and (v < 0 or v > 1) for v in d["valores"][k])]
        item("unidade", "bloqueio" if fora else "ok", "Valores fisicamente impossíveis na série diária: " +
             "; ".join(fora) + "." if fora else "Valores da série diária dentro dos limites físicos.")
        com_lacuna = 0
        for k in PARAMETROS:
            faltam = [_data_br(d["datas"][i]) for i, v in enumerate(d["valores"][k]) if v is None]
            if not faltam:
                continue
            com_lacuna += 1
            item("cobertura", "alerta", _nome_parametro(k) + f" sem valor em {len(faltam)} " +
                 ("dia: " if len(faltam) == 1 else "dias: ") + _lista_curta(faltam, _MAX_LISTA) +
                 ". O app não preenche lacunas.")
        if not com_lacuna:
            item("cobertura", "ok", f"Série diária sem lacunas nos {len(PARAMETROS)} parâmetros.")
    if "GEOSIT" in _lista(d.get("fontes_dados")):
        item("cobertura", "alerta", AVISO_GEOSIT)
    if isinstance(n.get("chuva_anos"), dict):
        anos_sem = [a for a in sorted(n["chuva_anos"]) if _ano_incompleto(n["chuva_anos"][a])]
        if anos_sem:
            item("cobertura", "alerta", "Normais sem a chuva de algum mês em " + str(len(anos_sem)) +
                 (" ano: " if len(anos_sem) == 1 else " anos: ") + _lista_curta(anos_sem, _MAX_LISTA) + ".")
    return completa


def conferir_produto(p, c):
    """P5: as cinco verificações da auditoria meteorológica, para o produto agua_solo."""
    itens = []

    def item(verificacao, resultado, mensagem):
        itens.append({"verificacao": verificacao, "produto": "agua_solo", "resultado": resultado, "mensagem": mensagem})
    if not _verdadeiro(p):
        return itens
    po = _objeto(p)
    if po.get("estado") == "indisponivel":
        item("procedencia", "alerta", NOME + ": fonte indisponível (" + _ou(po.get("motivo"), "sem motivo") + ").")
        return itens
    if po.get("estado") != "ok":
        item("procedencia", "bloqueio", NOME + ": estado do produto desconhecido.")
        return itens
    d, n = _objeto(po.get("diario")), _objeto(po.get("normais"))
    tem_c = isinstance(c, dict) and _finito(c.get("lat")) and _finito(c.get("lon"))
    partes = [("série diária", d), ("normais", n)]
    for nome, x in partes:
        pf = _objeto(x.get("ponto_fonte"))
        ok = (tem_c and _finito(pf.get("lat")) and _finito(pf.get("lon")) and
              abs(pf["lat"] - c["lat"]) <= _TOLERANCIA_PONTO + _FOLGA and
              abs(pf["lon"] - c["lon"]) <= _TOLERANCIA_PONTO + _FOLGA)
        item("localizacao", "ok" if ok else "bloqueio", f"A NASA POWER respondeu para o ponto da coleta ({nome})."
             if ok else f"A NASA POWER respondeu para outro ponto ({nome}: {_texto_ponto(pf)}; coleta: "
                        f"{_texto_ponto(c) if tem_c else 'sem coordenadas'}).")
    _cronologia(item, po, c, tem_c, d, n)
    completa = _unidades_e_cobertura(item, d, n)
    for nome, o in partes:
        falta = []
        if not (isinstance(o.get("url"), str) and o["url"].startswith(_PREFIXO_POWER)):
            falta.append("endereço da consulta")
        if not (isinstance(o.get("versao_api"), str) and o["versao_api"]):
            falta.append("versão da API")
        if not (isinstance(o.get("fontes_dados"), list) and o["fontes_dados"]):
            falta.append("fontes de dados")
        item("procedencia", "bloqueio" if falta else "ok", f"{NOME}, {nome}: sem {', '.join(falta)}." if falta else
             f"{NOME}, {nome}: endereço, versão da API e fontes de dados registrados.")
    if not completa:
        item("procedencia", "bloqueio", NOME + ", série diária: datas ou valores incompletos.")
    if not (n.get("situacao") == "ok" and isinstance(n.get("meses"), list) and len(n["meses"]) == 12 and
            isinstance(n.get("chuva_anos"), dict)):
        item("procedencia", "bloqueio", NOME + ", normais: meses ou chuva por ano incompletos.")
    return itens


# ------------------------------------------------------------ Parte C: solo --
def classe_textural(areia, silte, argila, tab):
    """C1: classe textural do USDA (AGUA_SOLO_FONTES, seção 7), o nome da SBCS, o grupo e a retenção de água."""
    for x, nome in ((areia, "areia"), (silte, "silte"), (argila, "argila")):
        if not _finito(x) or x < 0 or x > 100:
            raise ValueError(nome + ": informe um valor de 0 a 100%")
    soma = areia + silte + argila
    if abs(soma - 100) > _FOLGA:
        raise ValueError("areia, silte e argila precisam somar 100% (a soma é " + fmt(soma, 2) + "%)")
    a, s, c = areia, silte, argila
    # a folga evita que 6,6 + 1,5 × 5,6 = 14,999999999999998 passe por menor que 15
    if s + 1.5 * c < 15 - _FOLGA:
        usda = "Sand"
    elif s + 2 * c < 30 - _FOLGA:
        usda = "Loamy sand"
    elif c >= 40:
        usda = "Sandy clay" if a > 45 else ("Silty clay" if s >= 40 else "Clay")
    elif c >= 35 and a > 45:
        usda = "Sandy clay"
    elif c >= 27:
        usda = "Silty clay loam" if a <= 20 else ("Clay loam" if a <= 45 else "Sandy clay loam")
    elif c >= 20 and s < 28 and a > 45:
        usda = "Sandy clay loam"
    elif s >= 80 and c < 12:
        usda = "Silt"
    elif s >= 50:
        usda = "Silt loam"
    elif c >= 7 and s >= 28 and a <= 52:
        usda = "Loam"
    else:
        usda = "Sandy loam"
    cl = tab["classes_texturais"][usda]
    t = tab["retencao"][cl["retencao"]]
    muito_argilosa = "argila_muito_argilosa" in cl and c > cl["argila_muito_argilosa"]
    sbcs = cl["sbcs_muito_argilosa"] if muito_argilosa else cl["sbcs"]
    return {"usda": usda, "sbcs": sbcs, "grupo": cl["grupo"],
            "retencao": {"linha": cl["retencao"], "theta_cc": list(t["theta_cc"]), "theta_pmp": list(t["theta_pmp"]),
                         "rew": list(t["rew"]), "tew": list(t["tew"]), "calculada": "calculada" in t}}


def _ad_zarc(t):
    r = A.zarc_ad(t["areia"], t["silte"], t["argila"])
    if r["ad"] is None:
        raise ValueError(r["motivo"])
    return r["ad"]


def agua_disponivel(gran, comp):
    """C2: AD do laboratório (g/kg somando 1000) ou da composição estimada, com a faixa dos cantos."""
    dadas = [k for k in _FRACOES if gran.get(k) is not None] if isinstance(gran, dict) else []
    for k in dadas:
        if not _finito(gran[k]) or gran[k] < 0 or gran[k] > 1000:
            raise ValueError(k + ": informe um valor de 0 a 1000 g/kg")
    if len(dadas) == 3:
        soma = gran["areia"] + gran["silte"] + gran["argila"]
        if abs(soma - 1000) > _FOLGA:
            raise ValueError("areia, silte e argila precisam somar 1000 g/kg (a soma é " + fmt(soma, 1) +
                             " g/kg); o app não renormaliza")
        tl = {"areia": gran["areia"] / 10, "silte": gran["silte"] / 10, "argila": gran["argila"] / 10}
        adl = _ad_zarc(tl)
        return {"ad": adl, "faixa": [adl, adl], "origem": "laboratorio", "textura": tl, "aviso": None}
    if not isinstance(comp, dict):
        raise ValueError("granulometria do laboratório incompleta e sem a composição estimada pelo motor" if dadas
                         else "informe a granulometria do laboratório (areia, silte e argila em g/kg) ou a composição "
                              "estimada")
    for k in _FRACOES:
        f = comp.get(k)
        if not isinstance(f, dict) or any(not _finito(f.get(q)) or f[q] < 0 or f[q] > 100
                                          for q in ("min", "max", "est")):
            raise ValueError("composição estimada inválida: " + k)
    medida = gran["argila"] / 10 if "argila" in dadas else None
    t = _com_argila({k: comp[k]["est"] for k in _FRACOES}, medida)
    ad = _ad_zarc(t)
    valores = [ad]
    for c in (comp["argila"]["min"], comp["argila"]["max"]):
        for s in (comp["silte"]["min"], comp["silte"]["max"]):
            if 100 - c - s < 0:
                continue
            p = _com_argila({"areia": 100 - c - s, "silte": s, "argila": c}, medida)
            r = A.zarc_ad(p["areia"], p["silte"], p["argila"])
            if r["ad"] is not None:
                valores.append(r["ad"])
    aviso = None
    if medida is not None:
        aviso = ("Granulometria do laboratório incompleta: o app usou a argila medida e o silte estimado pela imagem; "
                 "a areia é o que falta para 100%.")
    elif dadas:
        aviso = "Granulometria do laboratório incompleta: o app usou a composição estimada pela imagem."
    return {"ad": ad, "faixa": [min(valores), max(valores)], "textura": t, "aviso": aviso,
            "origem": "estimativa" if medida is None else "argila_medida"}


def _com_argila(p, medida):
    """Com a argila medida, o silte continua o do ponto, até onde couber, e a areia é o que falta para 100%."""
    if medida is None:
        return p
    silte = min(p["silte"], 100 - medida)
    return {"areia": 100 - medida - silte, "silte": silte, "argila": medida}


def _zr_informada(z, tab):
    if z is None:
        return None
    f = tab["constantes"]["zr_informada"]
    if not _finito(z) or z < f[0] or z > f[1]:
        raise ValueError("Zr informada: use de " + fmt(f[0], 1) + " a " + fmt(f[1], 1) + " m")
    return z


def _atributos(solos, k):
    cl = (solos[k["codigo"]] if isinstance(solos, dict) and isinstance(k, dict) and isinstance(k.get("codigo"), str)
          and k["codigo"] in solos else None)
    return cl["atributos"] if isinstance(cl, dict) and isinstance(cl.get("atributos"), dict) else None


def _respostas_de_campo(campo, tab):
    """Respostas de campo sobre a rocha e a drenagem: o que foi visto vale sobre o típico da classe."""
    x, niveis, saida = _objeto(campo), tab["respostas_de_campo"], {}
    for k in ("profundidade", "drenagem"):
        v = x.get(k)
        if v is not None and v != "" and not (isinstance(v, str) and v in niveis[k]):
            raise ValueError(f"resposta de campo ({k}): use {', '.join(niveis[k])}")
        saida[k] = v or None
    saida["drenagem_restritiva"] = saida["drenagem"] in tab["drenagem_restritiva"]
    saida["sem_encharcar"] = saida["drenagem"] is not None and not saida["drenagem_restritiva"]
    return saida


def _zr_das_fontes(z):
    """C3: para irrigar, a menor das fontes; no sequeiro, a do zoneamento, a da pesquisa ou a maior da FAO."""
    fao, zarc, pesquisa = z.get("fao"), z.get("zarc"), z.get("pesquisa")
    sequeiro = zarc if zarc is not None else (pesquisa if pesquisa is not None else fao[1])
    return [min(_validos([zarc, pesquisa, fao[0] if fao else None])), sequeiro]


def profundidade_raizes(param, classes, solos, zr, tab, campo=None):
    """C3: Zr das fontes oficiais cruzada com os atributos das classes de solo e com as respostas de campo."""
    tabela, restricoes, teto = _zr_das_fontes(param["zr"]), [], math.inf
    z, visto, c = _zr_informada(zr, tab), _respostas_de_campo(campo, tab), tab["constantes"]
    for k in _lista(classes):
        at = _atributos(solos, k)
        if at is None:
            continue
        motivos = [m for m in _lista(at.get("restricoes"))
                   if m in tab["restricoes_zr"] and not (visto["sem_encharcar"] and m == "encharcamento")]
        if visto["drenagem"] is None and at.get("drenagem") in tab["drenagem_restritiva"]:
            motivos.append("drenagem " + at["drenagem"])
        if visto["profundidade"] is None and at.get("profundidade") == "raso":
            motivos.append("raso")
            teto = c["zr_raso_m"]
        restricoes += [{"codigo": k["codigo"], "fonte": k.get("fonte"), "motivo": m} for m in motivos]
    if visto["drenagem_restritiva"]:
        restricoes.append({"codigo": None, "fonte": "campo", "motivo": "drenagem " + visto["drenagem"]})
    if visto["profundidade"] == "ate_50":
        restricoes.append({"codigo": None, "fonte": "campo", "motivo": "raso"})
        teto = c["zr_raso_m"]
    r = {"zr_irrigacao": tabela[0], "zr_sequeiro": tabela[0] if restricoes else tabela[1], "tabela": tabela,
         "origem": "tabela", "restricoes": restricoes, "fontes": copy.deepcopy(param["zr"])}
    if visto["profundidade"] == "50_a_100" and r["zr_sequeiro"] > c["zr_pouco_profundo_m"]:
        restricoes.append({"codigo": None, "fonte": "campo", "motivo": "pouco profundo"})
        teto = c["zr_pouco_profundo_m"]
    r["zr_irrigacao"] = min(r["zr_irrigacao"], teto)
    r["zr_sequeiro"] = min(r["zr_sequeiro"], teto)
    if z is not None:
        r.update(zr_irrigacao=z, zr_sequeiro=z, origem="informada")
    return r


def fracao_p(p_tab, fator, etc):
    """C4: p = limite(p_tab × f + 0,04 × (5 − ETc), 0,1, 0,8)."""
    return _limitar(p_tab * fator + 0.04 * (5 - etc), 0.1, 0.8)


def _p_do_dia(op, etc):
    return fracao_p(op["p_tab"], op["fator"], etc) if op.get("p_fixo") is None else op["p_fixo"]


def _p_do_limiar(param, ret):
    """C4: no arroz de sequeiro o limite é uma fração da capacidade de campo (Tabela 8.2)."""
    if param.get("p_limiar_cc") is None:
        return None
    cc = _medio(ret["theta_cc"])
    return _limitar((1 - param["p_limiar_cc"]) * cc / (cc - _medio(ret["theta_pmp"])), 0.1, 0.8)


# ------------------------------------------------- Parte C: clima e cultura --
def ur_minima(tmax, tdew):
    """Eq. 6.17 do FAO-56 (2025): RHmin = 100 · e°(Tdew)/e°(Tmax), até 100%."""
    return min(100, 100 * A.pressao_vapor(tdew) / A.pressao_vapor(tmax))


def kc_fase(param, fase, u2, rhmin):
    """C5: Kc da fase pelas Tabelas 6.1 a 6.4 (ponto médio das faixas) e pelas Eq. 6.16 e 6.19."""
    if fase not in FASES:
        raise ValueError(_ERRO_FASE)
    tab, h = _medio(param["kc"][_CHAVE_KC[fase]]), _medio(param["h"])
    r = {"fase": fase, "kc": tab, "kc_tab": tab, "ajustado": False, "h": h, "u2": None, "rhmin": None}
    fase_ajustavel = fase != "inicial" and (fase == "intermediaria" or tab > 0.45)
    if fase_ajustavel and _finito(u2) and _finito(rhmin) and h > 0.1:
        u, rh = _limitar(u2, 1, 6), _limitar(rhmin, 20, 80)
        r.update(kc=tab + (0.04 * (u - 2) - 0.004 * (rh - 45)) * math.pow(h / 3, 0.3), ajustado=True, u2=u, rhmin=rh)
    return r


def _et0_do_dia(e, aj):
    """ET0 do dia, com o vento e o fator das estações (aj) e só com a POWER, e as frações que o laudo mostra; ou o
    motivo de não haver ET0."""
    try:
        r = A.et0_fao56(e)
        nasa, u2, fator = r["et0"], e["u2"], 1
        if aj:
            u2, fator = aj["u2"], aj["fator"]
            r = A.et0_fao56({**e, "u2": u2})
    except ValueError as erro:
        return {"motivo": str(erro)}
    frac = (0.408 * r["delta"] * (r["rn"] - r["g"]) / (r["delta"] + r["gama"] * (1 + 0.34 * u2)) / r["et0"]
            if r["et0"] > 0 else None)
    return {"et0": r["et0"] * fator, "et0_nasa": nasa, "frac_rad": frac,
            "rs_rso": e["rs"] / r["rso"] if r["rso"] > 0 else None}


def _valores_da_serie(et0s, u2, rhmin):
    """Total, média e máxima da ET0 e médias do vento e da URmín."""
    return {"et0_total": _somar(et0s) if et0s else None, "et0_media": _media(et0s),
            "et0_max": max(et0s) if et0s else None, "u2_media": _media(_validos(u2)),
            "rhmin_media": _media(_validos(rhmin))}


def et0_diaria(s, ajuste=None):
    """C6 e C6a: ET0 de cada dia da série. Com o ajuste (agro.ajuste_inmet), a conta usa o vento das estações no mês e
    multiplica pelo fator; et0_nasa guarda a ET0 só com a POWER. Dia sem alguma entrada fica sem ET0, com o motivo."""
    pf, valores, dias = _objeto(s.get("ponto_fonte")), s["valores"], []
    ventos, umidades = [], []
    for i, data in enumerate(s["datas"]):
        faltam, aj = [], ajuste["meses"][int(data[5:7]) - 1] if ajuste else None
        e = {"lat": pf.get("lat"), "dia_ano": _dia_do_ano(data),
             "altitude": pf["alt"] if _finito(pf.get("alt")) else None, "g": 0}
        for k, campo in _ENTRADAS_ET0:
            v = valores[k][i]
            if v is None:
                faltam.append(k)
            e[campo] = v
        tmax, tdew = valores["T2M_MAX"][i], valores["T2MDEW"][i]
        ventos.append(valores["WS2M"][i])
        umidades.append(ur_minima(tmax, tdew) if tmax is not None and tdew is not None else None)
        d = {"data": data, "chuva": valores["PRECTOTCORR"][i], "et0": None, "et0_nasa": None,
             "fator": aj["fator"] if aj else None, "frac_rad": None, "rs_rso": None,
             "rhmin": aj["rhmin"] if aj else umidades[i], "u2": aj["u2"] if aj else ventos[i], "motivo": None}
        if faltam:
            d["motivo"] = "sem " + ", ".join(faltam)
        elif e["tmin"] > e["tmax"]:
            d["motivo"] = "temperatura mínima maior que a máxima"
        else:
            d.update(_et0_do_dia(e, aj))
        dias.append(d)
    com = [d for d in dias if d["et0"] is not None]

    def de(v, k):
        return _validos([d[k] for d in v])
    chuvas = de(dias, "chuva")
    return {"dias": dias, "resumo": {
        "dias": len(dias), "com_et0": len(com), "lacunas": [d["data"] for d in dias if d["et0"] is None],
        "dias_corrigidos": sum(d["fator"] is not None for d in com),
        "frac_rad_media": _media(de(com, "frac_rad")), "rs_rso_media": _media(de(com, "rs_rso")),
        "chuva_total": _somar(chuvas) if chuvas else None, "chuva_dias": len(chuvas),
        "nasa": _valores_da_serie(de(com, "et0_nasa"), ventos, umidades),
        "aviso": ajuste["aviso"] if ajuste else A.AVISO_POWER,
        **_valores_da_serie(de(com, "et0"), de(dias, "u2"), de(dias, "rhmin"))}}


# ------------------------------------------------------- Parte C: balanço --
def _extremos(f, lo, hi, dobras):
    """Mínimo e máximo de uma função linear por partes no intervalo [lo, hi]: pontas e dobras internas."""
    v = [f(x) for x in [lo, hi] + [x for x in dobras if lo < x < hi]]
    return [min(v), max(v)]


def _maior_et0(dias, op):
    if op.get("et0_max") is not None:
        return op["et0_max"]
    v = _validos([d.get("et0") for d in dias])
    if not v:
        raise ValueError("série sem nenhum dia com ET0: o balanço não pode ser calculado")
    return max(v)


def _nada(*_):
    return None


def _propagar_faixa(dias, inicio, limite, emax, conv, passo):
    """Faixa [lo, hi] propagada dia a dia por uma função do dia (passo) com dobras conhecidas (C7 e C9)."""
    lo, hi = inicio[0], inicio[1]
    saida, convergidos, primeiro = [], 0, None
    for d in dias:
        sem_chuva = d.get("chuva") is None
        l1 = 0 if sem_chuva else max(lo - d["chuva"], 0)
        h1 = hi if sem_chuva else max(hi - d["chuva"], 0)
        gap = d.get("et0") is None
        p = passo(emax if gap else d["et0"])
        fx = _extremos(p["f"], l1, h1, p["dobras"])
        perda = _extremos(p["perda"], l1, h1, p["dobras"])
        lo = _limitar(l1 if gap else fx[0], 0, limite)
        hi = _limitar(fx[1], 0, limite)
        x = {"data": d.get("data"), "chuva": d.get("chuva"), "et0": d.get("et0"), "lo": lo, "hi": hi,
             "perda": [0 if gap else perda[0], perda[1]], "convergiu": hi - lo <= conv * limite + _FOLGA}
        if x["convergiu"]:
            convergidos += 1
            if primeiro is None:
                primeiro = d.get("data")
        p["extra"](x, gap, l1, h1)
        saida.append(x)
    return {"dias": saida, "final": {"lo": lo, "hi": hi}, "convergidos": convergidos, "primeiro_convergido": primeiro}


def _passo_raizes(taw, kc, op):
    def passo(et0):
        c = kc * et0
        p = _p_do_dia(op, c)
        raw = p * taw

        def ks(dr):
            return 1 if dr <= raw else (taw - dr) / ((1 - p) * taw)

        def f(dr):
            return min(taw, dr + c * ks(dr))

        def extra(x, gap, l1, h1):
            x.update(etc=None if gap else c, p=None if gap else p, raw=None if gap else raw,
                     ks=None if gap else [ks(h1), ks(l1)])
        return {"f": f, "perda": lambda dr: f(dr) - dr, "dobras": [raw, taw - c], "extra": extra}
    return passo


def balanco_intervalo(dias, op):
    """C7: balanço em faixa da zona de raízes (Eq. 8.6 e 8.7), com p do dia (C4) ou fixo."""
    taw, kc = op.get("taw"), op.get("kc")
    if not _finito(taw) or taw <= 0:
        raise ValueError("TAW: informe um número maior que zero")
    emax = _maior_et0(dias, op)
    conv = 0.05 if op.get("convergencia") is None else op["convergencia"]
    dr0 = op.get("dr0")
    r = _propagar_faixa(dias, [dr0[0], dr0[1]] if _verdadeiro(dr0) else [0, taw], taw, emax, conv,
                        _passo_raizes(taw, kc, op))
    for x in r["dias"]:
        x["eta"] = x.pop("perda")
    return r


def decisao(bal, op):
    """C7: decisão no dia anterior à coleta, com a RAW da ETc média dos últimos dias com ET0."""
    n = 7 if op.get("dias_referencia") is None else op["dias_referencia"]
    ultimos = bal["dias"][max(0, len(bal["dias"]) - n):]
    e0 = _validos([d.get("et0") for d in ultimos])
    lo, hi = bal["final"]["lo"], bal["final"]["hi"]
    r = {"acao": None, "dr": [lo, hi], "etc_ref": None, "p_ref": None, "raw_ref": None, "lamina": None, "dias": None}
    if not e0:
        r["acao"] = "indeterminada"
        return r
    etc = op["kc"] * _media(e0)
    p = _p_do_dia(op, etc)
    raw = p * op["taw"]
    r.update(etc_ref=etc, p_ref=p, raw_ref=raw)
    if lo >= raw:
        r.update(acao="irrigar", lamina=[lo, hi])
    elif hi < raw:
        r.update(acao="aguardar", dias=[(raw - hi) / etc, (raw - lo) / etc] if etc > 0 else None)
    else:
        r["acao"] = "medir"
    return r


def _trecho_completo(dias, minimo):
    """Índices do trecho mais recente com ET0 e chuva em todos os dias e ao menos `minimo` dias, ou (None, None)."""
    def completo(d):
        return d.get("chuva") is not None and d.get("et0") is not None
    i = len(dias) - 1
    while i >= 0:
        if completo(dias[i]):
            j = i
            while j - 1 >= 0 and completo(dias[j - 1]):
                j -= 1
            if i - j + 1 >= minimo:
                return j, i
            i = j - 1
        else:
            i -= 1
    return None, None


def balanco_irrigado(dias, op):
    """C8: manejo por balanço no trecho mais recente com ET0 e chuva em todos os dias, a partir da capacidade de
    campo."""
    ini, fim = _trecho_completo(dias, 7 if op.get("trecho_minimo") is None else op["trecho_minimo"])
    if ini is None:
        return {"situacao": "sem_trecho", "inicio": None, "fim": None, "dias": 0, "eventos": [], "n": 0,
                "total_liquido": None, "total_etc": None, "total_eta": None, "total_chuva": None, "percolacao": None,
                "falta_final": None, "lamina_media": None, "intervalo_medio": None}
    dr, eventos, indices, perc, etc_t, eta_t, chuva_t = 0, [], [], 0, 0, 0, 0
    for k in range(ini, fim + 1):
        d = dias[k]
        c = op["kc"] * d["et0"]
        raw = _p_do_dia(op, c) * op["taw"]
        d1 = dr - d["chuva"]
        if d1 >= raw:
            eventos.append({"data": d.get("data"), "lamina": d1})
            indices.append(k)
            d1 = 0
        elif d1 < 0:
            perc += -d1
            d1 = 0
        eta = min(c, op["taw"] - d1)
        dr = d1 + eta
        etc_t += c
        eta_t += eta
        chuva_t += d["chuva"]
    total = _somar([e["lamina"] for e in eventos])
    intervalos = [indices[k] - indices[k - 1] for k in range(1, len(indices))]
    return {"situacao": "ok", "inicio": dias[ini].get("data"), "fim": dias[fim].get("data"), "dias": fim - ini + 1,
            "eventos": eventos, "n": len(eventos), "total_liquido": total, "total_etc": etc_t, "total_eta": eta_t,
            "total_chuva": chuva_t, "percolacao": perc, "falta_final": dr,
            "lamina_media": total / len(eventos) if eventos else None,
            "intervalo_medio": _media(intervalos) if intervalos else None}


def evaporacao_intervalo(dias, op):
    """C9: evaporação do solo exposto em faixa (Eq. 7.3 a 7.10 do FAO-56 de 2025, com Kcb = 0,15 e few = 1)."""
    tew, rew, kcb, kcmax, few = op.get("tew"), op.get("rew"), op.get("kcb"), op.get("kc_max"), op.get("few")
    if not _finito(tew) or not _finito(rew) or tew <= rew or rew < 0:
        raise ValueError("TEW e REW: informe 0 ≤ REW < TEW")
    emax = _maior_et0(dias, op)
    conv = 0.05 if op.get("convergencia") is None else op["convergencia"]
    ke_max = min(kcmax - kcb, few * kcmax)
    kr_teto = _dividir(few * kcmax, kcmax - kcb)
    d_teto = tew - kr_teto * (tew - rew) if kr_teto < 1 else None

    def passo(et0):
        def kr(de):
            return 1 if de <= rew else (tew - de) / (tew - rew)

        def g(de):
            return min(tew, de + min(kr(de) * (kcmax - kcb), few * kcmax) * et0)
        dobras = [rew, tew - ke_max * et0] + ([] if d_teto is None else [d_teto])
        return {"f": g, "perda": lambda de: g(de) - de, "dobras": dobras, "extra": _nada}
    de0 = op.get("de0")
    r = _propagar_faixa(dias, [de0[0], de0[1]] if _verdadeiro(de0) else [0, tew], tew, emax, conv, passo)
    for x in r["dias"]:
        x["e"] = x.pop("perda")
    ult = r["dias"][max(0, len(r["dias"]) - 7):]

    def soma(v, q):
        return _somar([x["e"][q] for x in v])
    r["total"] = [soma(r["dias"], 0), soma(r["dias"], 1)]
    r["ultimos7"] = [soma(ult, 0), soma(ult, 1)]
    return r


def _caminho_superficie(dias, w, cap, queda, op, alta):
    """C9: um caminho da água que ainda pode evaporar (w = TEW − De); `cap` é a TEW e `queda`, TEW − REW.

    `alta` diz o caso dos dias sem dado: se a chuva enche a camada e qual é a ET0. Devolve a água no fim e a soma
    evaporada.
    """
    total, ke, teto = 0, op["kc_max"] - op["kcb"], op["few"] * op["kc_max"]
    for d in dias:
        if d.get("chuva") is None:
            w = cap if alta["chuva"] else w
        else:
            w = min(cap, w + d["chuva"])
        et0 = alta["et0"] if d.get("et0") is None else d["et0"]
        e = min(w, min((min(1, w / queda) if queda > 0 else 1) * ke, teto) * et0)
        w -= e
        total += e
    return w, total


def _eh_faixa(x):
    return isinstance(x, list) and len(x) > 1 and _finito(x[0]) and _finito(x[1]) and x[0] <= x[1]


def evaporacao_faixa(dias, op):
    """C9: evaporação total e dos últimos 7 dias, garantida para todo par REW e TEW da textura e toda umidade inicial.

    A evaporação cresce com a TEW, com a REW e com a água de partida (teoremas em provas/).
    """
    tew, rew = op.get("tew"), op.get("rew")
    if not _eh_faixa(tew) or not _eh_faixa(rew) or rew[0] < 0 or tew[0] <= 0 or rew[1] >= tew[1]:
        raise ValueError("TEW e REW: informe as faixas, com 0 ≤ REW < TEW")
    emax, corte = _maior_et0(dias, op), max(0, len(dias) - 7)
    ult = dias[corte:]

    def seco(v):
        return _caminho_superficie(v, 0, tew[0], tew[1] - rew[0], op, {"chuva": False, "et0": 0})[1]
    cheio = _caminho_superficie(dias[:corte], tew[1], tew[1], tew[1] - rew[0], op, {"chuva": True, "et0": 0})[0]
    alta = {"chuva": True, "et0": emax}
    return {"total": [seco(dias), _caminho_superficie(dias, tew[1], tew[1], tew[1] - rew[1], op, alta)[1]],
            "ultimos7": [seco(ult), _caminho_superficie(ult, cheio, tew[1], tew[0] - rew[1], op, alta)[1]]}


# ------------------------------------------------------ Parte C: reanálise --
def emenda(s, constantes):
    """C10: emenda MERRA-2/GEOS-IT no primeiro dia de mês mais recente com salto de umidade e sem chuva."""
    f = _lista(s.get("fontes_dados"))
    m2, gi = "MERRA2" in f, "GEOSIT" in f
    if not (m2 and gi):
        return {"tipo": "unico", "rotulo": "GEOS-IT" if gi else "MERRA-2", "data": None, "indice": None, "delta": None}
    a, b, ch = s["valores"]["GWETPROF"], s["valores"]["GWETROOT"], s["valores"]["PRECTOTCORR"]
    for i in range(len(s["datas"]) - 1, 0, -1):
        if s["datas"][i][8:] != "01" or any(v is None for v in (a[i], a[i - 1], b[i], b[i - 1], ch[i], ch[i - 1])):
            continue
        delta = max(abs(a[i] - a[i - 1]), abs(b[i] - b[i - 1]))
        if (delta >= constantes["emenda_delta"] - _FOLGA and ch[i] < constantes["emenda_chuva_mm"] and
                ch[i - 1] < constantes["emenda_chuva_mm"]):
            return {"tipo": "emenda", "rotulo": None, "data": s["datas"][i], "indice": i, "delta": delta}
    return {"tipo": "indeterminado", "rotulo": None, "data": None, "indice": None, "delta": None}


def trechos(s, em):
    """Trechos de uma só reanálise: dois com emenda, um com fonte única, nenhum quando a emenda não aparece."""
    n = len(s["datas"])
    if em["tipo"] == "emenda":
        i = em["indice"]
        return [{"rotulo": "MERRA-2", "inicio": s["datas"][0], "fim": s["datas"][i - 1], "i0": 0, "i1": i - 1},
                {"rotulo": "GEOS-IT", "inicio": s["datas"][i], "fim": s["datas"][n - 1], "i0": i, "i1": n - 1}]
    if em["tipo"] == "unico":
        return [{"rotulo": em["rotulo"], "inicio": s["datas"][0], "fim": s["datas"][n - 1], "i0": 0, "i1": n - 1}]
    return []


def _varia(v):
    """Espelho de estatistica.js: diferenças na casa do arredondamento não contam como variação."""
    if len(v) < 2:
        return False
    mn = mx = v[0]
    maior = abs(v[0])
    for x in v[1:]:
        mn, mx, maior = min(mn, x), max(mx, x), max(maior, abs(x))
    return mx - mn > 1e-12 * max(maior, 1e-300)


def _postos(v):
    """Postos de 1 a n; valores empatados recebem a média dos postos que ocupariam."""
    n, ordem, r, i = len(v), sorted(range(len(v)), key=lambda k: v[k]), [0.0] * len(v), 0
    while i < n:
        j = i
        while j + 1 < n and v[ordem[j + 1]] == v[ordem[i]]:
            j += 1
        for t in range(i, j + 1):
            r[ordem[t]] = (i + j) / 2 + 1
        i = j + 1
    return r


def _r_bruto(x, y):
    mx, my = _media(x), _media(y)
    sxy = sxx = syy = 0.0
    for a, b in zip(x, y):
        dx, dy = a - mx, b - my
        sxy += dx * dy
        sxx += dx * dx
        syy += dy * dy
    return max(-1, min(1, sxy / math.sqrt(sxx * syy)))


def _spearman(x, y):
    """ρ de Spearman como em estatistica.js (pares completos), ou None com menos de 4 pares ou sem variação."""
    if len(x) < 4 or not _varia(x) or not _varia(y):
        return None
    return _r_bruto(_postos(x), _postos(y))


def concordancia(x, y, ok, tr, minimo_pares):
    """C11: Spearman dentro do trecho com mais pares (empate: o mais recente), sem valor-p."""
    if not tr:
        return {"calculada": False, "motivo": "trechos da reanálise indeterminados: a emenda entre MERRA-2 e GEOS-IT "
                                              "não foi identificada", "n": 0, "trecho": None}
    melhor = None
    for t in tr:
        idx = [i for i in range(t["i0"], t["i1"] + 1) if ok[i] and _finito(x[i]) and _finito(y[i])]
        if melhor is None or len(idx) >= len(melhor[1]):
            melhor = (t, idx)
    t, idx = melhor
    n, trecho = len(idx), {k: t[k] for k in ("rotulo", "inicio", "fim", "i0", "i1")}
    if n < minimo_pares:
        return {"calculada": False, "motivo": f"menos de {_texto_js(minimo_pares)} pares no trecho {trecho['rotulo']} "
                                              f"({n})", "n": n, "trecho": trecho}
    rho = _spearman([x[i] for i in idx], [y[i] for i in idx])
    if rho is None:
        return {"calculada": False, "motivo": "sem variação nos pares do trecho " + trecho["rotulo"], "n": n,
                "trecho": trecho}
    return {"calculada": True, "rho": rho, "n": n, "trecho": trecho}


def _gwet(s, n):
    saida = {}
    for k in _GWET:
        v, ultimo, data = s["valores"][k], None, None
        for i in range(len(v) - 1, -1, -1):
            if v[i] is not None:
                ultimo, data = v[i], s["datas"][i]
                break
        saida[k] = {"ultimo": ultimo, "data": data, "media7": _media(_validos(v[max(0, len(v) - n):]))}
    return saida


def _evland_trechos(s, tr, seq):
    """C10: EVLAND por trecho; a comparação com a ETa de sequeiro usa só os dias convergidos do balanço."""
    ev, saida = s["valores"]["EVLAND"], []
    for t in tr:
        vals, conv = [], []
        for i in range(t["i0"], t["i1"] + 1):
            if ev[i] is None:
                continue
            vals.append(ev[i])
            if seq is not None and seq["dias"][i]["convergiu"]:
                conv.append(i)
        total = _somar(vals) if vals else None
        comparacao = None if seq is None else {
            "dias": len(conv), "evland": _somar([ev[i] for i in conv]),
            "eta_seq": [_somar([seq["dias"][i]["eta"][0] for i in conv]),
                        _somar([seq["dias"][i]["eta"][1] for i in conv])]}
        saida.append({"rotulo": t["rotulo"], "inicio": t["inicio"], "fim": t["fim"], "dias": len(vals), "total": total,
                      "media": total / len(vals) if vals else None, "comparacao": comparacao})
    return saida


# ------------------------------------------ Parte C: plano, clima e salinidade --
def percentil_seco(vals, q):
    """C12: percentil de ano seco na posição q (N + 1), interpolado; fora da série, o extremo."""
    v = sorted(_validos(vals))
    n = len(v)
    if not n:
        return None
    pos = q * (n + 1)
    if pos <= 1:
        return v[0]
    if pos >= n:
        return v[n - 1]
    k = math.floor(pos)
    return v[k - 1] + (pos - k) * (v[k] - v[k - 1])


def _sistema(ident, tab):
    for s in tab["sistemas"]:
        if s["id"] == ident:
            return s
    raise ValueError("sistema de irrigação desconhecido: " + _texto_js(ident))


def _brutos(total, lr, sistema_id, tab, m3):
    """Lâmina com lixiviação e bruta por sistema (todos, ou só o escolhido)."""
    total_lr = None if total is None else total / (1 - lr)
    escolhidos = tab["sistemas"] if sistema_id is None else [_sistema(sistema_id, tab)]
    sistemas = []
    for s in escolhidos:
        b = None if total_lr is None else total_lr / s["eficiencia"]
        r = {"id": s["id"], "metodo": s["metodo"], "nome": s["nome"], "eficiencia": s["eficiencia"], "total_bruto": b,
             "perda": None if b is None else b - total_lr}
        if _verdadeiro(m3):
            r["m3_ha"] = None if b is None else b * m3
        sistemas.append(r)
    return {"total_lr": total_lr, "sistemas": sistemas}


def _ano_numero(a):
    return int(a) if _RE_ANO.fullmatch(a) else None


def _chuva_do_mes(v, i):
    return v[i] if isinstance(v, list) and i < len(v) else None


def _mes_do_plano(i, m, e, p80, param, fase, op):
    r = {"mes": i + 1, "u2": None, "rhmin": None, "kc": None, "et0_mm_dia": None, "et0_mm": None, "etc_mm_dia": None,
         "etc_mm": None, "chuva_normal": m["chuva_mm"] if isinstance(m, dict) and _finito(m.get("chuva_mm")) else None,
         "p80": p80, "necessidade": None, "lamina": None, "intervalo": None, "lixiviacao_natural": None}
    if isinstance(m, dict) and isinstance(e, dict) and _finito(e.get("et0_mm_dia")):
        aj = op["ajuste"]["meses"][i] if op.get("ajuste") else None
        rh = aj["rhmin"] if aj else ur_minima(m["tmax"], m["tdew"])
        k = kc_fase(param, fase, e["u2"], rh)
        r.update(u2=e["u2"], rhmin=rh, kc=k["kc"], et0_mm_dia=e["et0_mm_dia"], et0_mm=e["et0_mm"],
                 etc_mm_dia=k["kc"] * e["et0_mm_dia"])
        r["etc_mm"] = r["etc_mm_dia"] * A.DIAS_MES[i]
        if p80 is not None:
            r["necessidade"] = max(0, r["etc_mm"] - p80)
        if r["necessidade"] is not None and r["necessidade"] > 0:
            raw = _p_do_dia(op, r["etc_mm_dia"]) * op["taw"]
            r.update(lamina=raw, intervalo=raw / r["etc_mm_dia"])
        if r["chuva_normal"] is not None:
            r["lixiviacao_natural"] = r["chuva_normal"] > r["etc_mm"]
    return r


def plano_mensal(normais, param, fase, op):
    """C12: necessidade mensal de ano seco com as normais (Kc da fase com o clima de cada mês; op["ajuste"] = estações
    do INMET, C6a)."""
    et0m = A.et0_mensal(normais, op.get("ajuste"))
    anos = sorted(normais["chuva_anos"])
    meses = [_mes_do_plano(i, normais["meses"][i], et0m["meses"][i],
                           percentil_seco([_chuva_do_mes(normais["chuva_anos"][a], i) for a in anos], op["percentil"]),
                           param, fase, op) for i in range(12)]
    nec = [x["necessidade"] for x in meses]
    com_valor = _validos(nec)
    critico = None
    if com_valor and max(com_valor) > 0:
        critico = nec.index(max(com_valor)) + 1
    total = _somar(com_valor) if len(com_valor) == 12 else None
    b = _brutos(total, op["lr"], op.get("sistema"), op["TAB"], op.get("m3_por_mm_ha"))
    return {"anos": [_ano_numero(anos[0]), _ano_numero(anos[-1])] if anos else None, "meses": meses,
            "mes_critico": critico, "total_liquido": total, "total_lr": b["total_lr"], "lr": op["lr"],
            "nota_lr": op.get("nota_lr"), "brutos": b["sistemas"],
            "meses_lixiviacao": [x["mes"] for x in meses if x["lixiviacao_natural"] is True]}


def contexto_clima(normais, cod, bases, tab, ajuste=None):
    """C13: Semiárido oficial pelo código IBGE e indicadores das normais, com a ET0 corrigida pelas estações
    (ajuste)."""
    oficial = None
    if cod is not None:
        ctx = A.contexto_municipio(cod, bases)
        oficial = {"cod_ibge": ctx["cod_ibge"], "semiarido": ctx["semiarido"],
                   "fontes": list(ctx["fontes"]["semiarido"]), "base_gerada_em": ctx["base_gerada_em"]}
    e = A.et0_mensal(normais, ajuste)
    chuva, et0 = e["total_chuva_mm"], e["total_et0_mm"]
    indicador = chuva <= tab["constantes"]["chuva_semiarido_mm"] if _finito(chuva) else None
    hipotese = oficial["semiarido"] if oficial else indicador
    return {"oficial": oficial, "anos": [e["inicio"], e["fim"]], "altitude_m": e["altitude_m"], "chuva_anual": chuva,
            "et0_anual": et0, "et0_nasa_anual": e["total_et0_nasa_mm"], "meses": e["meses"],
            "razao": chuva / et0 if _finito(chuva) and _finito(et0) and et0 > 0 else None,
            "rotulo_razao": tab["textos"]["rotulo_razao"], "indicador_800": indicador,
            "rotulo_800": tab["textos"]["rotulo_800"], "hipotese_fao29": hipotese,
            "nota": tab["textos"]["salinidade"]["clima_umido"] if hipotese is False else None}


def _medida(x, nome):
    if x is None:
        return None
    if not _finito(x) or x < 0:
        raise ValueError(nome + ": informe um número maior ou igual a zero")
    return x


def classes_agua(a, tab):
    """C14: classes da água pela Tabela 1 da FAO-29."""
    f29 = tab["fao29"]
    ecw, ras, inf = _medida(a.get("ecw"), "CE da água (dS/m)"), _medida(a.get("ras"), "RAS da água"), None
    if ecw is not None and ras is not None:
        linha = f29["infiltracao"][-1]
        if ras > linha["ras_ate"]:
            inf = "fora da tabela"
        else:
            linha = next((x for x in f29["infiltracao"] if ras < x["ras_ate"]), linha)
            inf = "nenhuma" if ecw > linha["nenhuma"] else ("severa" if ecw < linha["severa"] else "leve a moderada")
    sal, sod = f29["salinidade"], f29["sodio_raizes"]
    return {"salinidade": None if ecw is None else ("nenhuma" if ecw < sal[0] else
                                                    ("leve a moderada" if ecw <= sal[1] else "severa")),
            "infiltracao": inf,
            "sodio_raizes": None if ras is None else ("nenhuma" if ras < sod[0] else
                                                      ("leve a moderada" if ras <= sod[1] else "severa"))}


def _lixiviacao(ecw, tol, f29, textos):
    alvo = tol["limiar"] if ecw > f29["ecw_limiar_100"] else tol["limiar"] + 10 / tol["b"]
    den = 5 * alvo - ecw
    lr = ecw / den if den > 0 else None
    viavel = lr is not None and lr < 1
    return {"ecw": ecw, "alvo": alvo, "lr": lr if viavel else None, "viavel": viavel,
            "texto": None if viavel else textos["inviavel"]}


def _tolerancia(cult):
    """Tolerância da cultura (Tabelas 8.8 a 8.11): faixa da fonte pelo ponto médio; sem limiar, fica só a classe."""
    s = cult.get("salinidade") if _verdadeiro(cult) else None
    if not _verdadeiro(s):
        return None
    limiar, b, sem = s["limiar"], s["b"], s["limiar"] is None
    em_faixa = isinstance(limiar, list) or isinstance(b, list)
    return {"linha": s["linha"], "limiar": None if sem else _medio(limiar), "b": None if sem else _medio(b),
            "classe": s["tolerancia"],
            "faixa": {"limiar": copy.deepcopy(limiar), "b": copy.deepcopy(b)} if em_faixa else None}


def salinidade(e, cult, sistema_id, tab, rhmin):
    """C14: água (FAO-29), ECe e rendimento (FAO-56), lixiviação (FAO-29) e caracteres do solo (SiBCS)."""
    f29, textos, sibcs, medir_txt = tab["fao29"], tab["textos"]["salinidade"], tab["sibcs"], tab["textos"]["medir"]
    classes = classes_agua(e, tab)
    ecw, ras = e.get("ecw"), e.get("ras")
    cees, pst = _medida(e.get("cees"), "CE do extrato de saturação (dS/m)"), _medida(e.get("pst"), "PST (%)")
    if pst is not None and pst > 100:
        raise ValueError(_ERRO_PST)
    sis = None if sistema_id is None else _sistema(sistema_id, tab)
    linha_tol = _tolerancia(cult)
    tol = linha_tol if linha_tol and linha_tol["limiar"] is not None else None
    lix = _lixiviacao(ecw, tol, f29, textos) if ecw is not None and tol else None
    esperada = None if ecw is None else f29["ece_por_ecw"] * ecw
    usada = cees if cees is not None else esperada
    medir = [medir_txt[k] for k, v in (("ecw", ecw), ("ras", ras), ("cees", cees), ("pst", pst)) if v is None]
    aspersao = sis is None or sis["metodo"] == "Aspersão"
    folhas = (textos["folhas_ur_baixa"] if _finito(rhmin) and rhmin < f29["ur_folhas"] else textos["folhas"]) \
        if aspersao else None
    return {
        "agua": {"ecw": ecw, "ras": ras, "salinidade": classes["salinidade"], "infiltracao": classes["infiltracao"],
                 "sodio_raizes": classes["sodio_raizes"], "nota_sodio": textos["sodio_raizes"], "folhas": folhas},
        "tolerancia": linha_tol,
        "ece": {"esperada": esperada, "usada": usada,
                "origem": "medida" if cees is not None else ("esperada" if esperada is not None else None)},
        "rendimento": _limitar(100 - tol["b"] * (usada - tol["limiar"]), 0, 100) if tol and usada is not None else None,
        "lixiviacao": lix,
        "solo": {"cees": cees, "pst": pst,
                 "salinidade": None if cees is None else ("sálico" if cees >= sibcs["salico"] else
                                                          ("salino" if cees >= sibcs["salino"] else "não salino")),
                 "sodicidade": None if pst is None else ("sódico" if pst >= sibcs["sodico"] else
                                                         ("solódico" if pst >= sibcs["solodico"] else "não sódico"))},
        "medir": medir,
        "nota_tolerancia": None if tol else textos["sem_tolerancia"],
        "localizada": textos["localizada"] if sis is not None and sis["metodo"] == "Localizado" else None}


# ------------------------------------------- Parte C: cruzamentos e resultado --
def cruzamentos(e, tabelas):
    """C15: alertas do bioma, das classes de solo (sem repetir o tema) e do relevo."""
    tab = tabelas["agua"]
    txt, visto = tab["textos"]["alertas"], _respostas_de_campo(e.get("campo"), tab)
    saida, vistos = [], set()

    def alerta(tema, texto, fonte):
        if tema in vistos:
            return
        vistos.add(tema)
        saida.append({"tema": tema, "texto": texto, "fonte": fonte})
    culturas, nome, bioma = tabelas.get("culturas"), e.get("cultura"), e.get("bioma")
    cult = culturas[nome] if isinstance(culturas, dict) and isinstance(nome, str) and nome in culturas else None
    clima = cult.get("clima") if isinstance(cult, dict) else None
    apt = clima[bioma] if isinstance(clima, dict) and isinstance(bioma, str) and bioma in clima else None
    if apt in ("B", "X"):
        alerta("bioma", txt["bioma_" + apt], f"aptidão climática {apt} de {nome} no bioma {bioma} (culturas.json)")
    for k in _lista(e.get("classes")):
        at = _atributos(tabelas.get("solos"), k)
        if at is None:
            continue
        fonte = "classe " + k["codigo"] + " (" + _texto_js(k.get("fonte")) + ")"
        for m in _lista(at.get("restricoes")):
            if m in tab["restricoes_alerta"] and not (visto["sem_encharcar"] and m == "encharcamento"):
                alerta(m, txt[m], fonte)
        if visto["profundidade"] is None and at.get("profundidade") == "raso":
            alerta("raso", txt["raso"], fonte)
        if visto["drenagem"] is None and at.get("drenagem") in tab["drenagem_restritiva"]:
            alerta("drenagem", txt["drenagem"], fonte + ", drenagem " + at["drenagem"])
    if visto["profundidade"] == "ate_50":
        alerta("raso", txt["raso"], "resposta de campo")
    if visto["drenagem_restritiva"]:
        alerta("drenagem", txt["drenagem"], "resposta de campo, drenagem " + visto["drenagem"])
    relevo = e.get("relevo")
    if isinstance(relevo, str) and relevo in tab["relevo_escoamento"]:
        alerta("relevo", txt["relevo"], "relevo " + relevo)
    return saida


def _eco(e):
    return {"cultura": e.get("cultura"), "fase": e.get("fase"), "bioma": e.get("bioma"),
            "classes": _copia(e.get("classes")), "granulometria": _copia(e.get("granulometria")),
            "composicao": _copia(e.get("composicao")), "sistema": e.get("sistema"), "agua": _copia(e.get("agua")),
            "solo_quimica": _copia(e.get("solo_quimica")), "zr_informada": e.get("zr_informada"),
            "municipio_ibge": e.get("municipio_ibge"), "relevo": e.get("relevo"), "campo": _copia(e.get("campo"))}


def _entrada_solo(e, fase, param, tabelas):
    """Entradas do cartão validadas antes do cálculo; um erro aqui vira "entrada_invalida"."""
    tab = tabelas["agua"]
    agua, quim = _objeto(e.get("agua")), _objeto(e.get("solo_quimica"))
    if fase not in FASES:
        raise ValueError(_ERRO_FASE)
    if e.get("sistema") is not None:
        _sistema(e["sistema"], tab)
    ad = agua_disponivel(e.get("granulometria"), e.get("composicao"))
    tex = classe_textural(ad["textura"]["areia"], ad["textura"]["silte"], ad["textura"]["argila"], tab)
    zr = None
    _respostas_de_campo(e.get("campo"), tab)
    if param is not None:
        zr = profundidade_raizes(param, e.get("classes"), tabelas.get("solos"), e.get("zr_informada"), tab,
                                 e.get("campo"))
    else:
        _zr_informada(e.get("zr_informada"), tab)
    classes_agua(agua, tab)
    _medida(quim.get("cees"), "CE do extrato de saturação (dS/m)")
    pst = _medida(quim.get("pst"), "PST (%)")
    if pst is not None and pst > 100:
        raise ValueError(_ERRO_PST)
    if e.get("municipio_ibge") is not None:
        A.contexto_municipio(e["municipio_ibge"], tabelas.get("bases"))
    return {"ad": ad, "tex": tex, "zr": zr, "agua": agua, "quim": quim}


def conferir_entrada(e, tabelas):
    """Mensagem do primeiro dado inválido do cartão, ou None: serve antes de haver consulta (I3)."""
    nome, culturas = e.get("cultura"), tabelas["agua"]["culturas"]
    param = culturas.get(nome) if isinstance(nome, str) else None
    try:
        _entrada_solo(e, "intermediaria" if e.get("fase") is None else e["fase"], param, tabelas)
    except ValueError as erro:
        return str(erro)
    return None


def _evaporacao(dias, tex, tab):
    """Evaporação do solo exposto: os dias pelos pontos médios de REW e TEW; os totais, pela faixa garantida."""
    c, ret = tab["constantes"], tex["retencao"]
    solo = {"kcb": c["kcb_solo"], "kc_max": c["kc_max_solo"], "few": c["few"]}
    tew, rew = _medio(ret["tew"]), _medio(ret["rew"])
    r = {"situacao": "ok", "linha": ret["linha"], "calculada": ret["calculada"], "tew": list(ret["tew"]),
         "rew": list(ret["rew"]), "tew_medio": tew, "rew_medio": rew, "ze_m": c["ze_m"], **solo}
    r.update(evaporacao_intervalo(dias, {"tew": tew, "rew": rew, "convergencia": c["convergencia"], **solo}))
    r.update(evaporacao_faixa(dias, {"tew": ret["tew"], "rew": ret["rew"], **solo}))
    return r


def _cultura(r, e, param, base, dias, fase, lr, nota_lr, normais, tab):
    """Kc, ETc, Zr, balanços, decisão, manejo e plano da cultura; devolve o balanço de sequeiro e a TAW dele."""
    c, txt = tab["constantes"], tab["textos"]["alertas"]
    r["kc"] = kc_fase(param, fase, r["et0"]["u2_media"], r["et0"]["rhmin_media"])
    kc = r["kc"]["kc"]
    etc_dias = [{"data": d["data"], "etc": None if d["et0"] is None else kc * d["et0"]} for d in dias]
    etcs = _validos([d["etc"] for d in etc_dias])
    r["etc"] = {"dias": etc_dias, "com_etc": len(etcs), "total": _somar(etcs), "media": _media(etcs)}
    r["zr"] = base["zr"]
    if _verdadeiro(param.get("p_saturacao")):
        r["alertas"].append({"tema": "arroz", "texto": txt["arroz"], "fonte": "FAO-56 (2025), Tabela " +
                             param["tabela_p"] + ", linha “" + param["linha"] + "”"})
        return None, None
    ad = base["ad"]
    esgota = {"p_tab": param.get("p"), "p_fixo": _p_do_limiar(param, base["tex"]["retencao"]),
              "fator": c["p_textura"][base["tex"]["grupo"]]}

    def zona(zr):
        return {"zr": zr, "taw": 100 * ad["ad"] * zr,
                "taw_faixa": [100 * ad["faixa"][0] * zr, 100 * ad["faixa"][1] * zr], **esgota}
    zs, zi = zona(base["zr"]["zr_sequeiro"]), zona(base["zr"]["zr_irrigacao"])
    op = {"kc": kc, **esgota}
    seq = balanco_intervalo(dias, dict(op, taw=zs["taw"], convergencia=c["convergencia"]))
    r["sequeiro"] = dict(zs, **seq)
    op["taw"] = zi["taw"]
    irr = balanco_intervalo(dias, dict(op, convergencia=c["convergencia"]))
    dec = decisao(irr, dict(op, dias_referencia=c["dias_referencia"]))
    dec["texto"] = tab["textos"]["decisao"][dec["acao"]]
    r["irrigacao_zona"] = dict(zi, **irr, decisao=dec)
    m = balanco_irrigado(dias, dict(op, trecho_minimo=c["trecho_minimo"]))
    b = _brutos(m["total_liquido"], lr, e.get("sistema"), tab, None)
    r["manejo"] = dict(m, lr=lr, total_lr=b["total_lr"], nota_lr=nota_lr, sistemas=b["sistemas"])
    r["plano"] = plano_mensal(normais, param, fase,
                              dict(op, ajuste=r["ajuste"], lr=lr, nota_lr=nota_lr, sistema=e.get("sistema"), TAB=tab,
                                   percentil=c["percentil_seco"], m3_por_mm_ha=c["m3_por_mm_ha"]))
    return seq, zs["taw"]


def _concordancias(serie, seq, taw_seq, ev, tr, tab):
    minimo = tab["constantes"]["pares_minimos"]
    if seq is not None:
        raiz = concordancia(serie["valores"]["GWETROOT"], [1 - (d["lo"] + d["hi"]) / 2 / taw_seq for d in seq["dias"]],
                            [d["convergiu"] for d in seq["dias"]], tr, minimo)
    else:
        raiz = {"calculada": False, "motivo": "sem balanço de depleção da cultura", "n": 0, "trecho": None}
    sup = concordancia(serie["valores"]["GWETTOP"],
                       [1 - (d["lo"] + d["hi"]) / 2 / ev["tew_medio"] for d in ev["dias"]],
                       [d["convergiu"] for d in ev["dias"]], tr, minimo)
    raiz["nota"] = sup["nota"] = tab["textos"]["rotulo_concordancia"]
    return {"raiz": raiz, "superficie": sup}


def avaliar(e, tabelas):
    """C18: junta tudo para a cultura, o solo e o produto da revisão aprovada."""
    tab = tabelas["agua"]
    txt, nome = tab["textos"]["alertas"], e.get("cultura")
    param = tab["culturas"][nome] if isinstance(nome, str) and nome in tab["culturas"] else None
    sem_param = param is None and nome in tab["sem_parametro"]
    if param is None and not sem_param:
        raise ValueError("cultura sem tabela da água no solo: " + _texto_js(nome))
    r = {"situacao": None, "motivo": None, "entrada": _eco(e),
         "referencia": {k: param.get(k) for k in ("linha", "condicao", "tabela_kc", "tabela_p")} if param else None,
         "ajuste": None, "textura": None, "ad": None, "zr": None, "kc": None,
         "et0": None, "etc": None, "sequeiro": None, "irrigacao_zona": None, "manejo": None, "evaporacao": None,
         "reanalise": None, "concordancia": None, "plano": None, "clima": None, "salinidade": None, "alertas": [],
         "limitacoes": list(tab["textos"]["limitacoes"]), "auditoria": []}

    def fim(situacao, motivo):
        r["situacao"], r["motivo"] = situacao, motivo
        return r
    p = e.get("produto")
    if not _verdadeiro(p):
        return fim("sem_produto", tab["textos"]["revisao_antiga"] if _verdadeiro(e.get("revisao_aprovada"))
                   else tab["textos"]["sem_revisao"])
    po = _objeto(p)
    if po.get("estado") == "indisponivel":
        return fim("indisponivel", NOME + " indisponível: " + _ou(po.get("motivo"), "sem motivo") + ".")
    r["auditoria"] = conferir_produto(p, e.get("coleta"))
    bloqueios = [x["mensagem"] for x in r["auditoria"] if x["resultado"] == "bloqueio"]
    if bloqueios:
        return fim("bloqueado", " ".join(bloqueios))
    fase = "intermediaria" if e.get("fase") is None else e["fase"]
    try:
        base = _entrada_solo(e, fase, param, tabelas)
    except ValueError as erro:
        return fim("entrada_invalida", str(erro))
    # C6a: um só ajuste, no ponto da coleta, vale para a série e para as normais
    r["ajuste"] = A.ajuste_inmet(e["coleta"]["lat"], e["coleta"]["lon"], tabelas.get("ajuste"))
    serie = po["diario"]
    et = et0_diaria(serie, r["ajuste"])
    r["et0"] = dict(et["resumo"], serie=et["dias"])
    r["textura"], r["ad"] = base["tex"], base["ad"]
    r["clima"] = contexto_clima(po["normais"], e.get("municipio_ibge"), tabelas.get("bases"), tab, r["ajuste"])
    sal = salinidade({"ecw": base["agua"].get("ecw"), "ras": base["agua"].get("ras"),
                      "cees": base["quim"].get("cees"), "pst": base["quim"].get("pst")}, param, e.get("sistema"), tab,
                     et["resumo"]["rhmin_media"])
    r["salinidade"] = sal
    r["alertas"] = cruzamentos({"cultura": nome, "bioma": e.get("bioma"), "classes": e.get("classes"),
                                "relevo": e.get("relevo"), "campo": e.get("campo")}, tabelas)
    if not et["resumo"]["com_et0"]:
        return fim("indisponivel", "A série da POWER não tem nenhum dia com ET0: o balanço não pode ser calculado.")
    dias = [{"data": d["data"], "chuva": d["chuva"], "et0": d["et0"]} for d in et["dias"]]
    r["evaporacao"] = _evaporacao(dias, base["tex"], tab)
    em = emenda(serie, tab["constantes"])
    tr = trechos(serie, em)
    lix, textos = sal["lixiviacao"], tab["textos"]["salinidade"]
    lr = lix["lr"] if lix and lix["viavel"] else 0
    if base["agua"].get("ecw") is None:
        nota_lr = textos["sem_lr"]
    elif not lix:
        nota_lr = textos["sem_tolerancia"]
    else:
        nota_lr = None if lix["viavel"] else textos["inviavel"]
    seq, taw_seq = None, None
    if param is not None:
        seq, taw_seq = _cultura(r, e, param, base, dias, fase, lr, nota_lr, po["normais"], tab)
    else:
        r["alertas"].append({"tema": "sem_parametro", "texto": txt["sem_parametro"],
                             "fonte": "FAO-56 (2025), Tabelas 6.1 a 6.4 e 8.1 a 8.4"})
    r["reanalise"] = {"emenda": em, "trechos": tr, "evland": _evland_trechos(serie, tr, seq),
                      "gwet": _gwet(serie, tab["constantes"]["dias_referencia"])}
    r["concordancia"] = _concordancias(serie, seq, taw_seq, r["evaporacao"], tr, tab)
    return fim("sem_parametro", txt["sem_parametro"]) if sem_param else fim("ok", None)
