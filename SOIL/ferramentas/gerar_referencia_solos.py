"""Mede em perfis reais de solo as tabelas do classificador, treina o modelo de árvores e grava os dois arquivos:
dados/referencia_solos.json e dados/modelo_solos.json (e os casos de teste do modelo, com entradas sorteadas).

Fonte: BDSolos (Embrapa), arquivo "Dados morfológicos e analíticos de solos do Brasil", doi:10.48432/DDBVFO, licença
Embrapa CC BY-NC 4.0. O arquivo fica fora do repositório: aqui só entram contagens, médias e quantis agregados, sem
nome de pessoa, sem número de perfil e sem coordenada de perfil (a vizinhança usa células de 1 grau).

    python3 -I ferramentas/gerar_referencia_solos.py bdsolos.csv municipios.csv estados.csv

Os dois últimos são a tabela de municípios e a de estados do IBGE com o centro de cada município (usada só quando o
perfil não tem coordenada). A especificação está em docs/CLASSIFICACAO_ESPEC.md. Precisa do scikit-learn e leva de
cinco a seis minutos: o modelo é treinado dez vezes sem os levantamentos em que é testado e uma vez com todos.
"""
import collections
import csv
import datetime
import hashlib
import json
import math
import multiprocessing
import pathlib
import re
import sys
import types
import unicodedata

import numpy as np
from scipy.optimize import minimize

RAIZ = pathlib.Path(__file__).resolve().parents[1]
# com -I a pasta do script não entra no caminho; o pacote geomaker_solo fica em SOIL/
sys.path[:0] = [str(RAIZ), str(RAIZ / "ferramentas")]

import modelo_solos  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo import arvores, cor  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo.biomas import detectar_bioma  # noqa: E402  # pylint: disable=wrong-import-position

SAIDA = RAIZ / "dados" / "referencia_solos.json"
MODELO = RAIZ / "dados" / "modelo_solos.json"
CASOS = RAIZ / "tests" / "modelo_solos" / "casos.json"
SEMENTE = 20261224
PARTES = 10          # validação cruzada: 10 partes, e um levantamento nunca aparece dos dois lados

CLASSES = ["LV", "LVA", "LA", "PV", "PVA", "PA", "NV", "NX", "RQ", "RL", "RY", "RR", "CX", "TC", "FF", "GX", "SX",
           "SN", "VX", "M", "E", "O", "outras"]
ORDEM = {"L": "Latossolos", "P": "Argissolos", "N": "Nitossolos", "R": "Neossolos", "C": "Cambissolos",
         "T": "Luvissolos", "F": "Plintossolos", "G": "Gleissolos", "S": "Planossolos", "V": "Vertissolos",
         "M": "Chernossolos", "E": "Espodossolos", "O": "Organossolos", "o": "outras"}
SUBORDENS = {
    "NEOSSOLO QUARTZARENICO": "RQ", "NEOSSOLO LITOLICO": "RL", "NEOSSOLO FLUVICO": "RY",
    "NEOSSOLO REGOLITICO": "RR", "CAMBISSOLO HAPLICO": "CX", "LUVISSOLO CROMICO": "TC", "GLEISSOLO HAPLICO": "GX",
    "PLANOSSOLO HAPLICO": "SX", "PLANOSSOLO NATRICO": "SN", "VERTISSOLO HAPLICO": "VX"}
FORA_DA_LISTA = {
    "CAMBISSOLO HUMICO", "CAMBISSOLO FLUVICO", "LUVISSOLO HAPLICO", "GLEISSOLO MELANICO", "GLEISSOLO SALICO",
    "GLEISSOLO TIOMORFICO", "VERTISSOLO EBANICO", "VERTISSOLO HIDROMORFICO", "LATOSSOLO BRUNO", "NITOSSOLO BRUNO",
    "ARGISSOLO BRUNO ACINZENTADO"}
SO_ORDEM = {"PLINTOSSOLO": "FF", "CHERNOSSOLO": "M", "ESPODOSSOLO": "E", "ORGANOSSOLO": "O"}
PELA_COR = {"LATOSSOLO": {"V": "LV", "VA": "LVA", "A": "LA", "AC": "LA"},
            "ARGISSOLO": {"V": "PV", "VA": "PVA", "A": "PA", "AC": "outras"},
            "NITOSSOLO": {"V": "NV", "VA": "NX", "A": "NX", "AC": "NX"}}

# evidências de campo: nome, número de níveis. A ordem é a dos bits das tabelas de desempenho.
EVIDENCIAS = [("textura", 4), ("gradiente", 5), ("profundidade", 3), ("drenagem", 4), ("estrutura", 5),
              ("cerosidade", 3), ("relevo", 5)]
NIVEIS = {
    "textura": ["arenosa", "media", "argilosa", "muito_argilosa"],
    "gradiente": ["abaixo de 1,2", "1,2 a 1,5", "1,5 a 1,8", "1,8 a 2,5", "2,5 ou mais"],
    "profundidade": ["ate_50", "50_a_100", "mais_de_100"],
    "drenagem": ["boa", "moderada", "imperfeita", "ma"],
    "estrutura": ["graos_soltos", "granular", "blocos", "prismas", "macica"],
    "cerosidade": ["nao", "fraca", "nitida"],
    "relevo": ["plano", "suave_ondulado", "ondulado", "forte_ondulado", "montanhoso"]}
CORTES_GRADIENTE = [1.2, 1.5, 1.8, 2.5]
PARAMETROS = {"sigma_cor": {"h": 1.6, "v": 0.6, "c": 1.0}, "croma_matiz": 2.0, "suavizacao_cor": 5,
              "suavizacao": 5, "raio_graus": 0.8, "suavizacao_local": 20, "suavizacao_bioma": 30}
# erro da cor (desvio por canal CIELAB) em que pesos e desempenho são medidos; de onde vêm os valores do app
# (4,0 com papel, 7,5 sem papel, 2,35 no mínimo) está em docs/CALIBRACAO_ESPEC.md
SIGMAS = [0.0, 2.35, 4.0, 5.5, 7.5, 9.0]
COM_PAPEL = 4.0
QUANTIS = [0.0, 0.05, 0.10, 0.25, 0.50, 0.75, 0.90, 0.95, 1.0]
ALFA = 0.1
LIMITES_CONFIANCA = (0.45, 0.70)           # probabilidade da 1ª classe: baixa, moderada, alta
NOMES_EVIDENCIAS = [e for e, _ in EVIDENCIAS]
RESUMOS = {"cor": [], "cor_textura": ["textura"], "completo": NOMES_EVIDENCIAS}

COL = {"trab": 0, "pa": 8, "npa": 9, "uf": 21, "mun": 22, "lat": 26, "lon": 30, "relevo": 41, "sub": 59, "ordem": 60,
       "dren": 85, "simbolo": 104, "de": 105, "ate": 106, "umida": 110, "seca": 118, "grau": 125, "forma": 131,
       "cero": 138, "varie1": 159, "varie2": 160, "mosq1": 163, "mosq2": 167, "areia": 175, "silte": 176,
       "argila": 177, "ph": 208, "t": 219, "v_pct": 220, "m_pct": 221, "co": 232}
ANALISES = ("areia", "silte", "argila", "ph", "t", "v_pct", "m_pct", "co")


# ------------------------------------------------------------------ leitura --
def numero(txt):
    """Número com vírgula ou ponto; None se vazio ou ilegível."""
    try:
        return float(txt.strip().replace(",", "."))
    except ValueError:
        return None


def simples(txt):
    """Minúsculas, sem acento e só com letras: 'Forte ondulado' vira 'forteondulado'."""
    return "".join(c for c in unicodedata.normalize("NFD", (txt or "").lower()) if c.isalpha())


def maiusculas(txt):
    """Maiúsculas sem acento, com um espaço entre palavras e sem hífen."""
    sem = "".join(c for c in unicodedata.normalize("NFD", txt.upper()) if not unicodedata.combining(c))
    return re.sub(r"[\s-]+", " ", sem).strip()


def ler_cor(matiz, valor, croma):
    """(h, v, c, neutra) na escala do app: 10R = 0, 5YR = 5, 10YR = 10, 5Y = 15; None se não der para ler."""
    txt, v, c = matiz.strip().upper().replace(",", ".").replace(" ", ""), numero(valor), numero(croma)
    if not txt or v is None:
        return None
    if txt[0] == "N":
        return (12.5, v, 0.0, True) if c is not None else None
    achado = re.fullmatch(r"(\d+(?:\.\d+)?)(YR|Y|R|GY|G|BG|B|PB)N?", txt)
    if not achado or c is None or not 0 < float(achado.group(1)) <= 10:
        return None
    h = {"R": -10.0, "YR": 0.0, "Y": 10.0}.get(achado.group(2))
    return (20.0, v, min(c, 1.0), True) if h is None else (float(achado.group(1)) + h, v, c, False)


def nivel_estrutura(txt):
    """Forma da estrutura em cinco níveis; None quando não há descrição ou é outra forma."""
    s = simples(txt)
    for nivel, partes in enumerate((("graossimples", "graosimples"), ("granular", "grumos"), ("bloco",),
                                    ("prism", "colun"), ("maci",))):
        if any(p in s for p in partes):
            return nivel
    return None


def nivel_cerosidade(horizontes):
    """Maior cerosidade descrita entre 25 e 120 cm: 0 nenhuma, 1 fraca, 2 moderada ou forte; None sem descrição."""
    maior = None
    for x in horizontes:
        if x["de"] >= 120 or x["ate"] <= 25 or not (x["forma"] or x["grau"] or x["cero"]):
            continue
        s = simples(x["cero"])
        nivel = 2 if "forte" in s or "moderad" in s else 1 if s and "ausente" not in s and "nao" not in s else 0
        maior = nivel if maior is None else max(maior, nivel)
    return maior


def nivel_drenagem(txt):
    """0 boa a excessiva, 1 moderada, 2 imperfeita, 3 má ou muito má."""
    s = simples(txt)
    if "muitomal" in s or s.startswith("mal"):
        return 3
    if "imperfeit" in s:
        return 2
    if "moderad" in s:
        return 1
    return 0 if any(p in s for p in ("bem", "acentuad", "excessiv", "fortement")) else None


def nivel_relevo(txt):
    """0 plano, 1 suave ondulado, 2 ondulado, 3 forte ondulado, 4 montanhoso ou escarpado."""
    s = simples(txt)
    if "montanh" in s or "escarp" in s:
        return 4
    if "forteondulad" in s:
        return 3
    if s.startswith(("suaveondulad", "planoesuaveondulad", "planoasuave")):
        return 1
    if s.startswith("ondulad") or "suaveonduladoaondulad" in s:
        return 2
    return 0 if s.startswith("plan") or "praticamenteplan" in s else None


def ler_horizonte(linha):
    """Um horizonte com limites, cor úmida e seca, descrição e análises; None sem profundidade."""
    de, ate = numero(linha[COL["de"]]), numero(linha[COL["ate"]])
    if de is None or ate is None:
        return None
    um, se = COL["umida"], COL["seca"]
    x = {"s": re.sub(r"^[IVX2-9]+", "", linha[COL["simbolo"]].strip()).replace("(", "").replace(")", ""),
         "bruto": linha[COL["simbolo"]].strip(), "de": de, "ate": ate,
         "umida": ler_cor(*linha[um:um + 3]), "seca": ler_cor(*linha[se:se + 3]),
         "mosqueado": any(linha[COL[c]].strip() for c in ("mosq1", "mosq2", "varie1", "varie2"))}
    x.update({c: linha[COL[c]].strip() for c in ("grau", "forma", "cero")})
    x.update({c: numero(linha[COL[c]]) for c in ANALISES})
    return x


def coordenada(linha):
    """Latitude e longitude em graus decimais; (None, None) quando faltam."""
    graus = []
    for i, negativo in ((COL["lat"], linha[COL["lat"] + 3].strip().lower().startswith("s")), (COL["lon"], True)):
        g, m, s = (numero(linha[i + j]) for j in range(3))
        if g is None:
            return None, None
        graus.append((-1 if negativo else 1) * (g + (m or 0) / 60 + (s or 0) / 3600))
    return tuple(graus)


def ler_perfis(caminho):
    """Agrupa as linhas do CSV por perfil (levantamento e código do ponto)."""
    csv.field_size_limit(10 ** 9)
    grupos = collections.OrderedDict()
    with open(caminho, encoding="utf-8-sig", errors="replace", newline="") as fh:
        linhas = csv.reader(fh, delimiter=";")
        next(linhas)
        for linha in linhas:
            if len(linha) == 275:
                grupos.setdefault((linha[COL["trab"]], linha[COL["pa"]], linha[COL["npa"]]), []).append(linha)
    perfis = []
    for (trab, _, _), linhas in grupos.items():
        um = linhas[0]
        horizontes = [x for x in (ler_horizonte(li) for li in linhas) if x]
        ordem = maiusculas(um[COL["ordem"]])
        if ordem:
            lat, lon = coordenada(um)
            perfis.append({"trab": trab, "uf": um[COL["uf"]].strip(), "mun": um[COL["mun"]].strip(), "lat": lat,
                           "lon": lon, "ordem": ordem, "subordem": maiusculas(um[COL["sub"]]),
                           "drenagem": nivel_drenagem(um[COL["dren"]]), "relevo": nivel_relevo(um[COL["relevo"]]),
                           "hz": sorted(horizontes, key=lambda x: x["de"])})
    return len(grupos), perfis


def localizar(perfis, municipios, estados):
    """Completa a coordenada com o centro do município e acha o bioma."""
    with open(estados, encoding="utf-8-sig") as fh:
        uf = {r["codigo_uf"]: r["uf"] for r in csv.DictReader(fh)}
    with open(municipios, encoding="utf-8-sig") as fh:
        centro = {(uf[r["codigo_uf"]], simples(r["nome"])): (float(r["latitude"]), float(r["longitude"]))
                  for r in csv.DictReader(fh)}
    pelo_municipio = 0
    for p in perfis:
        if p["lat"] is None or not (-34 < p["lat"] < 6 and -75 < p["lon"] < -32):
            p["lat"], p["lon"] = centro.get((p["uf"], simples(p["mun"])), (None, None))
            pelo_municipio += p["lat"] is not None
        p["bioma"] = detectar_bioma(p["lat"], p["lon"])["nome"] if p["lat"] is not None else None
    return pelo_municipio


# ------------------------------------------------------------------ rótulos --
def horizonte_em(perfil, alvo, com_cor=True):
    """O horizonte que contém a profundidade; senão, o último, quando o perfil acaba antes dela."""
    hz = [x for x in perfil["hz"] if x["umida"] or not com_cor]
    for x in hz:
        if x["de"] <= alvo < x["ate"]:
            return x
    fundo = max(hz, key=lambda x: x["ate"], default=None)
    return fundo if fundo and fundo["ate"] <= alvo else None


def cor_da_secao(perfil):
    """V, VA, A ou AC (acinzentado): a cor que ocupa a maior parte dos primeiros 100 cm do horizonte B (BA e BE
    inclusive, BC exclusive), pela regra de matiz do SiBCS (Santos et al., 2025, p. 125-126, 203 e 243)."""
    topo, soma = None, collections.Counter()
    for x in perfil["hz"]:
        if not re.match(r"^B(?!C)", x["s"]):
            continue
        topo = x["de"] if topo is None else topo
        espessura = min(x["ate"], topo + 100) - max(x["de"], topo)
        if espessura <= 0 or not x["umida"]:
            continue
        h, v, c, neutra = x["umida"]
        cinza = not neutra and h >= 7.5 and v >= 5 and c < 4
        soma["AC" if cinza else "A" if h >= 7.5 else "V" if h <= 2.5 else "VA"] += espessura
    return soma.most_common(1)[0][0] if soma else None


def rotulo(perfil):
    """Código da classe: a ordem é a do levantamento; a subordem de Latossolos, Argissolos e Nitossolos sai da cor."""
    if perfil["subordem"] in SUBORDENS:
        return SUBORDENS[perfil["subordem"]]
    if perfil["subordem"] in FORA_DA_LISTA:
        return "outras"
    if perfil["ordem"] in SO_ORDEM:
        return SO_ORDEM[perfil["ordem"]]
    if perfil["ordem"] in PELA_COR:
        pela_cor = cor_da_secao(perfil)
        if pela_cor == "AC" and perfil["ordem"] != "ARGISSOLO":
            pela_cor = "A"
        return PELA_COR[perfil["ordem"]].get(pela_cor)
    return None


def registrada(perfil):
    """Índice da classe com a subordem escrita no levantamento; -1 quando ela não diz a cor."""
    if perfil["ordem"] not in PELA_COR or perfil["classe"] == "outras":
        return CLASSES.index(perfil["classe"])
    nome = perfil["subordem"].replace(perfil["ordem"], "").strip()
    cor_escrita = {"VERMELHO": "V", "VERMELHO AMARELO": "VA", "AMARELO": "A"}.get(nome)
    return CLASSES.index(PELA_COR[perfil["ordem"]][cor_escrita]) if cor_escrita else -1


def grupo_textural(argila):
    """0 arenosa (<150 g/kg de argila), 1 média (<350), 2 argilosa (<600), 3 muito argilosa."""
    return None if argila is None else int(np.searchsorted([150, 350, 600], argila, side="right"))


def nivel_profundidade(perfil):
    """Até 50 cm, de 50 a 100 ou mais de 100 cm até a rocha (ou até o fim do perfil descrito)."""
    rocha = [x["de"] for x in perfil["hz"] if re.match(r"^(II|III|2|3)?(R|CR|Cr|C/R)", x["bruto"])]
    fim = min(rocha) if rocha else max((x["ate"] for x in perfil["hz"]), default=None)
    return None if fim is None else 0 if fim <= 50 else 1 if fim <= 100 else 2


def evidencias(perfil, amostra, topo):
    """Níveis das evidências de campo de um perfil para a amostra dada (a de cima ou a de baixo)."""
    fundo = horizonte_em(perfil, 50)
    argila_a, argila_b = (topo or {}).get("argila"), (fundo or {}).get("argila")
    gradiente = None
    if argila_a and argila_b is not None and topo is not fundo:
        gradiente = int(np.searchsorted(CORTES_GRADIENTE, argila_b / argila_a, side="right"))
    return {"textura": grupo_textural(amostra["argila"]), "gradiente": gradiente,
            "profundidade": nivel_profundidade(perfil), "drenagem": perfil["drenagem"],
            "estrutura": nivel_estrutura(fundo["forma"]) if fundo else None,
            "cerosidade": nivel_cerosidade(perfil["hz"]), "relevo": perfil["relevo"],
            "mosqueado": 1 if amostra["mosqueado"] else 0}


def montar_conjunto(perfis, horizonte):
    """Matrizes de um horizonte ('A' a 5 cm, 'B' a 50 cm): um perfil por linha."""
    biomas = sorted({p["bioma"] for p in perfis if p["bioma"]})
    linhas = []
    for p in perfis:
        amostra = horizonte_em(p, 50 if horizonte == "B" else 5)
        if amostra and p["classe"]:
            topo = horizonte_em(p, 10, com_cor=False)
            argila = topo["argila"] if horizonte == "A" and topo else amostra["argila"]
            linhas.append((p, amostra, evidencias(p, dict(amostra, argila=argila), topo)))
    escolhidos = [li[0] for li in linhas]
    return types.SimpleNamespace(
        horizonte=horizonte, biomas=biomas, perfis=escolhidos, n=len(escolhidos),
        classe=np.array([CLASSES.index(p["classe"]) for p in escolhidos]),
        registrada=np.array([registrada(p) for p in escolhidos]),
        cor=np.array([li[1]["umida"][:3] for li in linhas], float),
        neutra=np.array([li[1]["umida"][3] for li in linhas]),
        seca=[li[1]["seca"] for li in linhas],
        nivel={e: np.array([-1 if li[2][e] is None else li[2][e] for li in linhas]) for e in [*NIVEIS, "mosqueado"]},
        lat=np.array([math.nan if p["lat"] is None else p["lat"] for p in escolhidos]),
        lon=np.array([math.nan if p["lon"] is None else p["lon"] for p in escolhidos]),
        bioma=np.array([biomas.index(p["bioma"]) if p["bioma"] else -1 for p in escolhidos]),
        parte=np.array([p["parte"] for p in escolhidos]))


def repartir(levantamentos):
    """Reparte os levantamentos em PARTES equilibradas (o maior vai sempre para a parte mais leve)."""
    tamanho = collections.Counter(levantamentos)
    carga, destino = [0] * PARTES, {}
    for lev, n in sorted(tamanho.items(), key=lambda x: (-x[1], x[0])):
        menor = carga.index(min(carga))
        destino[lev], carga[menor] = menor, carga[menor] + n
    return np.array([destino[lev] for lev in levantamentos])


# ------------------------------------------------------------------- modelo --
def verossimilhanca_cor(cores, classe, consulta):
    """P(cor | classe) por núcleo gaussiano sobre as cores medidas, suavizada na direção da média geral."""
    s, k = PARAMETROS["sigma_cor"], len(CLASSES)
    peso = np.minimum(1, np.minimum(consulta[:, None, 2], cores[None, :, 2]) / PARAMETROS["croma_matiz"])
    d = consulta[:, None, :] - cores[None, :, :]
    nucleo = np.exp(-0.5 * ((peso * d[:, :, 0] / s["h"]) ** 2 + (d[:, :, 1] / s["v"]) ** 2
                            + (d[:, :, 2] / s["c"]) ** 2))
    soma = np.stack([nucleo[:, classe == j].sum(1) for j in range(k)], 1)
    a, media = PARAMETROS["suavizacao_cor"], nucleo.mean(1, keepdims=True) + 1e-9
    return (soma + a * media) / (np.bincount(classe, minlength=k) + a)


def geral(classe):
    """Frequência de cada classe em todo o conjunto, com um perfil a mais por classe."""
    g = np.bincount(classe, minlength=len(CLASSES)) + 1.0
    return g / g.sum()


def priori_local(base, treino, dados, teste):
    """Frequência das classes na vizinhança (células de 1 grau), suavizada pela do bioma e pela geral."""
    k, g, classe = len(CLASSES), geral(base.classe[treino]), base.classe[treino]
    a, por_bioma = PARAMETROS["suavizacao_bioma"], np.tile(g, (len(base.biomas) + 1, 1))
    for b in range(len(base.biomas)):
        n = np.bincount(classe[base.bioma[treino] == b], minlength=k)
        por_bioma[b] = (n + a * g) / (n.sum() + a)
    lat, lon = np.nan_to_num(dados.lat[teste], nan=99.0), np.nan_to_num(dados.lon[teste], nan=99.0)
    clat, clon = np.floor(base.lat[treino]) + 0.5, np.floor(base.lon[treino]) + 0.5
    d2 = (lat[:, None] - clat[None]) ** 2 + ((lon[:, None] - clon[None]) * np.cos(np.radians(lat))[:, None]) ** 2
    w = np.nan_to_num(np.exp(-0.5 * d2 / PARAMETROS["raio_graus"] ** 2))
    soma, a = np.stack([w[:, classe == j].sum(1) for j in range(k)], 1), PARAMETROS["suavizacao_local"]
    return (soma + a * por_bioma[dados.bioma[teste]]) / (w.sum(1, keepdims=True) + a)


def contar(classe, nivel, n_niveis):
    """Contagem classe x nível (só dos perfis com a evidência descrita)."""
    tabela = np.zeros((len(CLASSES), n_niveis))
    np.add.at(tabela, (classe[nivel >= 0], nivel[nivel >= 0]), 1)
    return tabela


def tabela_evidencia(contagem):
    """P(nível | classe), suavizada na direção da distribuição geral."""
    a, media = PARAMETROS["suavizacao"], contagem.sum(0) + 1
    return (contagem + a * media / media.sum()) / (contagem.sum(1, keepdims=True) + a)


def ficha_mais_parecida(h, v, c, neutra):
    """Notação da carta para uma cor do levantamento (cinzas em N, esverdeadas na página 5GY)."""
    if neutra or c < 0.5:
        return f"N{v:g}" if h == 12.5 or c == 0 else f"5GY {v:g}/1"
    pagina = min(cor.PAGINAS, key=lambda p: abs(p[0] - h))[1]
    return f"{pagina} {v:g}/{max(c, 1):g}"


def coordenadas(m):
    """(h, v, c) de uma cor lida pelo app: fichas gley vão para a mesma posição que as neutras do levantamento."""
    if m["gley"]:
        return (12.5, m["v"], 0.0) if m["notacao"].startswith("N") else (20.0, m["v"], 1.0)
    return m["h"], m["v"], m["c"]


def ruido_da_camera(cores, neutras, sigma, rng, depois=lambda m, i: m):
    """Cores como o app as leria com um erro gaussiano de sigma unidades CIELAB por canal (um só ou um por cor)."""
    if not np.any(sigma):
        return np.array(cores, float)
    sigma, cache, saida = np.broadcast_to(sigma, len(cores)), {}, np.zeros((len(cores), 3))
    for i, (h, v, c) in enumerate(cores):
        ficha = ficha_mais_parecida(h, v, c, neutras[i])
        if ficha not in cache:
            cache[ficha] = cor.rgb_para_lab(np.array(cor.rgb_da_notacao(ficha), float))
        saida[i] = coordenadas(depois(cor.munsell_de_lab(cache[ficha] + rng.normal(0, sigma[i], 3)), i))
    return saida


def cores_lidas(dados, sigma):
    """A cor de cada perfil como o app a leria com esse erro; o sorteio é sempre o mesmo."""
    return ruido_da_camera(dados.cor, dados.neutra, sigma,
                           np.random.default_rng(SEMENTE + int(100 * sigma) + (dados.horizonte == "A")))


def logs_da_cor(dados, consulta):
    """Logaritmo da verossimilhança da cor, com as cores dos outros levantamentos."""
    log = np.zeros((dados.n, len(CLASSES)))
    for parte in range(PARTES):
        teste, treino = np.flatnonzero(dados.parte == parte), np.flatnonzero(dados.parte != parte)
        log[teste] = np.log(verossimilhanca_cor(dados.cor[treino], dados.classe[treino], consulta[teste]))
    return log


def logs_fora_da_amostra(dados, base, leitura):
    """Logaritmo de cada fator, sempre com tabelas feitas sem o levantamento do próprio perfil.

    A cor e a textura vêm do horizonte da amostra; o lugar e as outras evidências, sempre da base do horizonte B,
    que é como o app as guarda.
    """
    logs = {f: np.zeros((dados.n, len(CLASSES))) for f in ["local", "geral", "mosqueado", *NIVEIS]}
    logs["cor"] = logs_da_cor(dados, leitura)
    for parte in range(PARTES):
        teste, treino = np.flatnonzero(dados.parte == parte), np.flatnonzero(base.parte != parte)
        logs["local"][teste] = np.log(priori_local(base, treino, dados, teste))
        logs["geral"][teste] = np.log(geral(base.classe[treino]))
        for nome, niveis in [*EVIDENCIAS, ("mosqueado", 2)]:
            de = dados if nome == "textura" else base
            quem = np.flatnonzero(de.parte != parte)
            tabela = np.log(tabela_evidencia(contar(de.classe[quem], de.nivel[nome][quem], niveis)))
            tem = teste[dados.nivel[nome][teste] >= (1 if nome == "mosqueado" else 0)]
            logs[nome][tem] = tabela[:, dados.nivel[nome][tem]].T
    return logs


def posteriori(logs, pesos, nomes, linhas=slice(None), local=True):
    """Probabilidade de cada classe com os fatores dados."""
    s = pesos["cor"] * logs["cor"][linhas] + pesos["local"] * logs["local" if local else "geral"][linhas]
    for nome in nomes:
        s = s + pesos[nome] * logs[nome][linhas]
    p = np.exp(s - s.max(1, keepdims=True))
    return p / p.sum(1, keepdims=True)


def ajustar_pesos(dados, logs, linhas):
    """Pesos que maximizam a verossimilhança, escondendo ao acaso metade das evidências (elas são opcionais)."""
    nomes = ["cor", "local", "mosqueado", *NIVEIS]
    blocos, classe = [logs[f][linhas] for f in nomes], dados.classe[linhas]
    rng, um = np.random.default_rng(SEMENTE), np.arange(len(linhas))
    mascaras = [[np.ones(len(linhas)) if j < 3 else (rng.random(len(linhas)) < 0.5).astype(float)
                 for j in range(len(nomes))] for _ in range(3)]

    def custo(w):
        valor, grad = 0.0, np.zeros(len(w))
        for m in mascaras:
            s = sum(w[j] * blocos[j] * m[j][:, None] for j in range(len(w)))
            p = np.exp(s - s.max(1, keepdims=True))
            p /= p.sum(1, keepdims=True)
            valor -= np.log(p[um, classe] + 1e-300).mean()
            for j, bloco in enumerate(blocos):
                grad[j] -= (m[j] * (bloco[um, classe] - (p * bloco).sum(1))).mean()
        return valor / len(mascaras), grad / len(mascaras)

    otimo = minimize(custo, np.ones(len(nomes)), jac=True, method="L-BFGS-B", bounds=[(0, 2)] * len(nomes))
    return dict(zip(nomes, (float(x) for x in otimo.x)))


# ---------------------------------------------------------------- avaliação --
ORDENS = sorted({ORDEM[c[0]] for c in CLASSES})
CLASSE_ORDEM = np.array([ORDENS.index(ORDEM[c[0]]) for c in CLASSES])


def acertos(p, classe):
    """Acerto da 1ª classe, das 3 primeiras e da ordem, probabilidade dada à classe certa e erro de calibração."""
    um, posicao = np.arange(len(classe)), np.argsort(-p, 1, kind="stable")
    por_ordem = np.stack([p[:, CLASSE_ORDEM == j].sum(1) for j in range(len(ORDENS))], 1)
    certo, maior = posicao[:, 0] == classe, p.max(1)
    faixas = np.array_split(np.argsort(maior, kind="stable"), 10)
    ece = sum(len(f) / len(classe) * abs(maior[f].mean() - certo[f].mean()) for f in faixas)
    return {"top1": certo.mean(), "top3": (posicao[:, :3] == classe[:, None]).any(1).mean(),
            "ordem": (por_ordem.argmax(1) == CLASSE_ORDEM[classe]).mean(),
            "logloss": -np.log(p[um, classe]).mean(), "ece": ece, "p_certa": p[um, classe]}


def corte_conformal(p_certa):
    """Maior limiar que ainda deixa dentro do conjunto a classe certa em pelo menos 1 - ALFA dos perfis."""
    n = len(p_certa)
    return float(np.sort(p_certa)[max(0, math.floor(ALFA * (n + 1)) - 1)])


def cobertura_em_metades(dados, linhas, p):
    """Corte feito com metade dos levantamentos e cobertura medida na outra metade, nos dois sentidos."""
    metade, certas = dados.parte[linhas] % 2 == 0, p[np.arange(len(linhas)), dados.classe[linhas]]
    return [round(float((certas[b] >= corte_conformal(certas[a])).mean()), 3)
            for a, b in ((metade, ~metade), (~metade, metade))]


def resumir(dados, p):
    """Acertos de todos os perfis do horizonte, por faixa de probabilidade e com a subordem do levantamento."""
    m, maior = acertos(p, dados.classe), p.max(1)
    certo, com_registro = p.argmax(1) == dados.classe, dados.registrada >= 0
    saida = {c: round(float(m[c]), 3) for c in ("top1", "top3", "ordem", "logloss", "ece")}
    # pontos percentuais entre a chance média das classes e a frequência real delas (0 = nenhuma classe exagerada)
    real = np.bincount(dados.classe, minlength=len(CLASSES)) / dados.n
    saida["desvio"] = round(float(50 * np.abs(p.mean(0) - real).sum()), 1)
    saida["top1_registrada"] = round(float((p.argmax(1) == dados.registrada)[com_registro].mean()), 3)
    saida["cobertura"] = cobertura_em_metades(dados, np.arange(dados.n), p)
    corte = corte_conformal(m["p_certa"])
    saida["tamanho_conjunto"] = round(float((p >= corte).sum(1).mean()), 1)
    saida["confianca"] = []
    for a, b in ((0, LIMITES_CONFIANCA[0]), LIMITES_CONFIANCA, (LIMITES_CONFIANCA[1], 2)):
        faixa = (maior >= a) & (maior < b)
        saida["confianca"].append([int(faixa.sum()), round(float(certo[faixa].mean()), 3) if faixa.any() else None])
    return saida


def medir(caso):
    """Pesos e desempenho de um horizonte num erro de cor, com a mistura das frequências e do modelo treinado. Os pesos
    e o modelo de cada parte são ajustados sem ela."""
    dados, base, sigma, modelos = caso
    leitura = cores_lidas(dados, sigma)
    logs, tudo = logs_fora_da_amostra(dados, base, leitura), np.arange(dados.n)
    saida = {"pesos": ajustar_pesos(dados, logs, tudo)}
    if not sigma:
        return saida
    por_parte = [ajustar_pesos(dados, logs, np.flatnonzero(dados.parte != parte)) for parte in range(PARTES)]
    completos = np.flatnonzero(np.all([dados.nivel[e] >= 0 for e, _ in EVIDENCIAS], axis=0))
    saida["n"], saida["completos"] = dados.n, len(completos)

    def prever(nomes, linhas, local=True, com_modelo=True):
        p = np.zeros((len(linhas), len(CLASSES)))
        visivel = np.tile([float(e in nomes) for e in NOMES_EVIDENCIAS], (dados.n, 1))
        x = modelo_solos.entradas(dados, leitura, sigma, visivel, np.full(dados.n, local), NOMES_EVIDENCIAS)[linhas]
        for parte, (pesos, modelo) in enumerate(zip(por_parte, modelos)):
            nesta = np.flatnonzero(dados.parte[linhas] == parte)
            p[nesta] = posteriori(logs, pesos, nomes, linhas[nesta], local)
            if com_modelo and len(nesta):
                p[nesta] = arvores.misturar(p[nesta], modelo.predict_proba(x[nesta]), modelo.classes_)[0]
        return p

    for rotulo_local, local in (("com_local", True), ("sem_local", False)):
        tabela = []
        for bits in range(2 ** len(EVIDENCIAS)):
            nomes = [e for i, e in enumerate(NOMES_EVIDENCIAS) if bits >> i & 1]
            m = acertos(prever(nomes, completos, local), dados.classe[completos])
            tabela.append([round(1000 * m["top1"]), round(1000 * m["top3"]), round(1000 * m["ordem"]),
                           math.floor(1000 * corte_conformal(m["p_certa"]))])
        saida[rotulo_local] = tabela
    saida["resumo"] = {nome: resumir(dados, prever(nomes, tudo)) for nome, nomes in RESUMOS.items()}
    saida["sem_modelo"] = {nome: {c: v for c, v in resumir(dados, prever(nomes, tudo, com_modelo=False)).items()
                                  if c not in ("confianca", "top1_registrada")} for nome, nomes in RESUMOS.items()}
    if sigma == COM_PAPEL and dados.horizonte == "B":
        saida["faixas"] = cobertura_das_faixas(dados, prever([], tudo), prever(["textura"], tudo))
    return saida


# ------------------------------------------------------- faixas e umidade --
def acumulada(q, x):
    """Função de distribuição linear por partes que passa pelos quantis medidos (contínua à direita nos empates)."""
    if x < q[0]:
        return 0.0
    if x >= q[-1]:
        return 1.0
    i = max(j for j, v in enumerate(q) if v <= x)
    return QUANTIS[i] + (QUANTIS[i + 1] - QUANTIS[i]) * (x - q[i]) / (q[i + 1] - q[i])


def quantil_da_mistura(pesos, quantis, u):
    """Menor x em que a mistura das distribuições das classes chega a u (bissecção)."""
    a, b = min(q[0] for q in quantis), max(q[-1] for q in quantis)
    for _ in range(50):
        meio = (a + b) / 2
        if sum(w * acumulada(q, meio) for w, q in zip(pesos, quantis)) >= u:
            b = meio
        else:
            a = meio
    return b


VARIAVEIS = {"argila": ("argila", .1), "silte": ("silte", .1), "areia": ("areia", .1), "mo": ("co", .1724),
             "ph": ("ph", 1), "ctc_t": ("t", 1), "v_pct": ("v_pct", 1), "m_pct": ("m_pct", 1)}


def valor_medido(perfil, profundidade, variavel):
    """Valor de laboratório do horizonte que contém a profundidade, na unidade do app; None se falta ou é absurdo."""
    x, (coluna, fator) = horizonte_em(perfil, profundidade, com_cor=False), VARIAVEIS[variavel]
    v = x[coluna] if x else None
    if v is None or v < 0 or (variavel in ("v_pct", "m_pct") and v > 100):
        return None
    return v * fator


def cobertura_das_faixas(dados, p_cor, p_textura):
    """Em quantos perfis o valor do laboratório ficou entre o P10 e o P90 que o app daria, com as faixas das classes
    medidas sem o levantamento do próprio perfil: [perfis, fração dentro, largura média]."""
    saida, k = {}, len(CLASSES) - 1
    for variavel in ("argila", "silte", "mo", "ph", "ctc_t", "v_pct", "m_pct"):
        profundidade = 50 if variavel in ("argila", "silte", "mo") else 10
        p = p_cor if variavel == "argila" else p_textura
        valores = np.array([np.nan if v is None else v
                            for v in (valor_medido(q, profundidade, variavel) for q in dados.perfis)])
        dentro, largura = [], []
        for parte in range(PARTES):
            treino = (dados.parte != parte) & ~np.isnan(valores)
            faixas = {j: np.quantile(valores[treino & (dados.classe == j)], QUANTIS).tolist() for j in range(k)
                      if (treino & (dados.classe == j)).sum() >= 10}
            for i in np.flatnonzero((dados.parte == parte) & ~np.isnan(valores))[::5]:
                quem = [j for j in faixas if p[i, j] > 1e-3]
                pesos = p[i, quem] / p[i, quem].sum()
                lo, hi = (quantil_da_mistura(pesos, [faixas[j] for j in quem], u) for u in (.1, .9))
                dentro.append(lo - 1e-6 <= valores[i] <= hi + 1e-6)
                largura.append(hi - lo)
        saida[variavel] = [len(dentro), round(float(np.mean(dentro)), 3), float(f"{np.mean(largura):.3g}")]
    return saida


def aplicar_umidade(regras, m, para, textura):
    """Cor no outro estado de umidade pela regressão medida; o matiz não muda (igual a cor.converter_umidade)."""
    r = regras[para]
    v, c = ((r["com_textura"][canal][textura] if textura is not None else r["sem_textura"][canal][0])
            + r["com_textura" if textura is not None else "sem_textura"][canal][-2] * m["v"]
            + r["com_textura" if textura is not None else "sem_textura"][canal][-1] * m["c"] for canal in ("v", "c"))
    v = min(max(v, 1.5), m["v"]) if para == "umido" else max(min(v, 9.0), m["v"])
    return {**m, "v": v, "c": m["c"] if m["gley"] else max(c, 0.0)}


def erro_da_conversao(base, regras):
    """Quanto a conversão de seco para úmido custa, em unidades de erro de cor.

    Nos perfis com as duas leituras, acha o erro de câmera em que a cor úmida lida direto informa tanto quanto a cor
    seca convertida e lida com o erro do papel branco; a diferença em quadratura é o erro da conversão.
    """
    tem = [i for i, s in enumerate(base.seca) if s and not s[3] and not base.neutra[i]]
    classe, tex = base.classe[tem], base.nivel["textura"]
    um, saida = np.arange(len(tem)), []

    def informacao(consulta):
        completo = base.cor.copy()
        completo[tem] = consulta
        log = logs_da_cor(base, completo)[tem]

        def custo(w):
            z = w[0] * log + local
            z = z - z.max(1, keepdims=True)
            return -(z[um, classe] - np.log(np.exp(z).sum(1))).mean()

        return float(minimize(custo, [0.7], method="L-BFGS-B", bounds=[(0, 2)]).fun)

    local = np.zeros((base.n, len(CLASSES)))
    for parte in range(PARTES):
        teste, treino = np.flatnonzero(base.parte == parte), np.flatnonzero(base.parte != parte)
        local[teste] = np.log(priori_local(base, treino, base, teste))
    local = 0.85 * local[tem]
    seca, neutra = [base.seca[i][:3] for i in tem], [False] * len(tem)
    grade = np.array([2.35, 4.0, 5.5, 7.5, 9.0])
    for repeticao in range(4):
        rng = np.random.default_rng(SEMENTE + repeticao)
        curva = [informacao(ruido_da_camera(base.cor[tem], neutra, s, rng)) for s in grade]
        textura = [None if tex[i] < 0 else int(tex[i]) for i in tem]
        da_seca = informacao(ruido_da_camera(seca, neutra, COM_PAPEL, rng,
                                             lambda m, i, t=textura: aplicar_umidade(regras, m, "umido", t[i])))
        saida.append(float(np.interp(da_seca, np.maximum.accumulate(curva), grade)))
    total = float(np.mean(saida))
    return {"perfis": len(tem), "erro_total": round(total, 2),
            "erro_conversao": round(math.sqrt(max(total ** 2 - COM_PAPEL ** 2, 0)), 1),
            "repeticoes": [round(x, 2) for x in saida]}


# ---------------------------------------------------------- tabelas do app --
def tabela_de_cores(dados):
    """[h, v, c, classe, n, classe, n, ...] para cada cor distinta."""
    cont = collections.defaultdict(collections.Counter)
    for q, k in zip(dados.cor, dados.classe):
        cont[tuple(float(x) for x in q)][int(k)] += 1
    return [[*(int(x) if x == int(x) else x for x in q), *(v for par in sorted(c.items()) for v in par)]
            for q, c in sorted(cont.items())]


def tabela_de_celulas(dados):
    """[lat, lon, classe, n, ...] pelo canto sudoeste da célula de 1 grau."""
    cont = collections.defaultdict(collections.Counter)
    for lat, lon, k in zip(dados.lat, dados.lon, dados.classe):
        if not math.isnan(lat):
            cont[(math.floor(lat), math.floor(lon))][int(k)] += 1
    return [[*q, *(v for par in sorted(c.items()) for v in par)] for q, c in sorted(cont.items())]


def faixas_medidas(perfis):
    """Quantis das análises de laboratório por classe: composição da amostra do B (50 cm) e do A (10 cm) e química da
    camada de cima (10 cm)."""
    alvos = {"B": (50, ("argila", "silte", "areia", "mo")), "A": (10, ("argila", "silte", "areia", "mo")),
             "quimica": (10, ("ph", "ctc_t", "v_pct", "m_pct"))}
    saida = {}
    for nome, (profundidade, variaveis) in alvos.items():
        saida[nome] = {}
        for c in CLASSES[:-1]:
            saida[nome][c] = {}
            for v in variaveis:
                xs = [valor_medido(p, profundidade, v) for p in perfis if p["classe"] == c]
                xs = [x for x in xs if x is not None]
                if len(xs) >= 10:
                    saida[nome][c][v] = {"n": len(xs), "q": [float(f"{q:.3g}") for q in np.quantile(xs, QUANTIS)]}
    return saida


def regressao_umidade(perfis):
    """Cor úmida a partir da seca e a seca a partir da úmida, em horizontes com as duas leituras na carta."""
    x = [(h["seca"][:3], h["umida"][:3], grupo_textural(h["argila"]), p["trab"], p["parte"])
         for p in perfis for h in p["hz"]
         if h["seca"] and h["umida"] and not h["seca"][3] and not h["umida"][3] and h["argila"] is not None]
    seca, umida = np.array([q[0] for q in x], float), np.array([q[1] for q in x], float)
    tex, parte = np.eye(4)[[q[2] for q in x]], np.array([q[4] for q in x])
    saida = {"n": len(x), "levantamentos": len({q[3] for q in x})}
    for nome, de, para in (("umido", seca, umida), ("seco", umida, seca)):
        com, sem = np.hstack([tex, de[:, 1:]]), np.hstack([np.ones((len(x), 1)), de[:, 1:]])
        bloco = {"erro_medio": {}, "dp": {}, "com_textura": {}, "sem_textura": {}}
        for j, canal in ((1, "v"), (2, "c")):
            previsto = np.zeros(len(x))
            for f in range(PARTES):
                w = np.linalg.lstsq(com[parte != f], para[parte != f, j], rcond=None)[0]
                previsto[parte == f] = com[parte == f] @ w
            erro = previsto - para[:, j]
            bloco["erro_medio"][canal], bloco["dp"][canal] = round(np.abs(erro).mean(), 3), round(erro.std(), 3)
            w = np.linalg.lstsq(com, para[:, j], rcond=None)[0]
            bloco["com_textura"][canal] = [round(float(a), 4) for a in w]
            bloco["sem_textura"][canal] = [round(float(a), 4) for a in np.linalg.lstsq(sem, para[:, j], rcond=None)[0]]
        dh = para[:, 0] - de[:, 0]
        bloco["erro_medio"]["h"], bloco["dp"]["h"] = round(np.abs(dh).mean(), 3), round(dh.std(), 3)
        saida[nome] = bloco
    return saida


def concordancia_do_rotulo(perfis):
    """Quanto a subordem do levantamento coincide com a da regra de cor vigente e quanto uma amostra a 50 cm basta."""
    saida = {}
    for ordem, codigos in PELA_COR.items():
        com_nome = iguais = uma = n_uma = 0
        for p in perfis:
            if p["ordem"] != ordem or not p["classe"] or p["classe"] == "outras":
                continue
            subordem = p["subordem"].replace(ordem, "").strip()
            nome = {"VERMELHO": "V", "VERMELHO AMARELO": "VA", "AMARELO": "A"}.get(subordem)
            if nome:
                com_nome += 1
                iguais += codigos[nome] == p["classe"]
            x = horizonte_em(p, 50)
            if x and re.match(r"^B(?!C)", x["s"]):
                h, n_uma = x["umida"][0], n_uma + 1
                uma += codigos["A" if h >= 7.5 else "V" if h <= 2.5 else "VA"] == p["classe"]
        saida[ORDEM[codigos["V"][0]]] = {"registradas": com_nome, "iguais": iguais, "amostras_50cm": n_uma,
                                         "amostra_basta": uma}
    return saida


def casos_do_modelo(modelo, biomas):
    """Entradas sorteadas (nenhuma é de um perfil real) e as chances que o scikit-learn dá, para testar o app."""
    rng, n = np.random.default_rng(SEMENTE), 400
    x = np.column_stack([rng.uniform(0, 15, n), rng.uniform(1.5, 8.5, n), rng.uniform(0, 8, n), rng.uniform(2, 10, n),
                         rng.integers(0, 2, n), rng.uniform(-33, 5, n), rng.uniform(-73, -35, n),
                         rng.integers(0, len(biomas), n), *(rng.integers(0, k, n) for _, k in EVIDENCIAS)]).round(4)
    x[rng.random(n) < 0.15, 5:8] = np.nan                  # sem o lugar
    x[:, 8:][rng.random((n, len(EVIDENCIAS))) < 0.4] = np.nan
    return x, modelo.predict_proba(x)


def gravar_modelo(modelo, conjuntos, fonte):
    """dados/modelo_solos.json e os casos de teste; confere se o arquivo dá as chances do scikit-learn."""
    b = conjuntos["B"]
    exportado = modelo_solos.exportar(modelo, CLASSES, [*modelo_solos.ENTRADAS_FIXAS, *NOMES_EVIDENCIAS])
    n = np.min([np.bincount(d.classe, minlength=len(CLASSES)) for d in conjuntos.values()], axis=0)
    saida = {"_sobre": "Gerado por ferramentas/gerar_referencia_solos.py; não editar. Árvores de decisão, sem dado de "
                       "perfil.", "fonte": fonte, "gerado_em": datetime.date.today().isoformat(),
             "fora": [{"codigo": c, "perfis": int(n[k])} for k, c in enumerate(CLASSES)
                      if c not in exportado["classes"]],
             "biomas": b.biomas, **exportado}
    x, p = casos_do_modelo(modelo, b.biomas)
    diferenca = float(np.abs(arvores.chances(arvores.abrir(saida), x) - p).max())
    if diferenca > 1e-3:
        raise ValueError(f"o arquivo do modelo não repete o scikit-learn: {diferenca}")
    texto = json.dumps(saida, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    MODELO.write_text(re.sub(r',(?="[a-z_]+":)', ",\n", texto) + "\n", encoding="utf-8")
    CASOS.parent.mkdir(exist_ok=True)
    casos = {"_sobre": "Entradas sorteadas e chances do scikit-learn; gerado por ferramentas/gerar_referencia_solos.py",
             "entradas": [[None if math.isnan(v) else v for v in li] for li in x.tolist()],
             "chances": p.round(6).tolist()}
    CASOS.write_text(json.dumps(casos, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{MODELO.name}: {MODELO.stat().st_size // 1024} KB; maior diferença para o scikit-learn {diferenca:.1e}")
    return modelo_solos.sha256(exportado)


def main():
    """Lê a base, treina, mede tudo e grava os arquivos."""
    bdsolos, municipios, estados = sys.argv[1:4]
    total, perfis = ler_perfis(bdsolos)
    pelo_municipio = localizar(perfis, municipios, estados)
    for p, parte in zip(perfis, repartir([p["trab"] for p in perfis])):
        p["classe"], p["parte"] = rotulo(p), int(parte)
    dados = {h: montar_conjunto(perfis, h) for h in "AB"}
    b, umidade = dados["B"], regressao_umidade(perfis)
    casos = [(h, s) for h in "BA" for s in SIGMAS]
    fonte = {"citacao": "EMBRAPA SOLOS. Dados morfológicos e analíticos de solos do Brasil. Versão 2. Brasília, DF: "
                        "Redape, 2026.", "doi": "10.48432/DDBVFO", "url": "https://doi.org/10.48432/DDBVFO",
             "licenca": "Embrapa CC BY-NC 4.0 (atribuição, uso não comercial)",
             "md5": hashlib.md5(pathlib.Path(bdsolos).read_bytes()).hexdigest()}
    linhas = modelo_solos.linhas_de_treino(dados.values(), ruido_da_camera, NOMES_EVIDENCIAS)
    dentro = modelo_solos.classes_do_modelo(dados.values(), len(CLASSES))
    with multiprocessing.Pool(min(4, multiprocessing.cpu_count())) as grupo:
        conversao = grupo.apply_async(erro_da_conversao, (b, umidade))
        partes = [(linhas, dentro, p) for p in [*range(PARTES), None]]
        modelos = grupo.starmap(modelo_solos.treinar, partes, chunksize=1)
        impressao = gravar_modelo(modelos.pop(), dados, fonte)  # antes da medição: um erro de gravação aparece logo
        medidas = dict(zip(casos, grupo.map(medir, [(dados[h], b, s, modelos) for h, s in casos], chunksize=1)))
        umidade["conversao"] = conversao.get()
    contagens = {e: contar(b.classe, b.nivel[e], n).astype(int).tolist() for e, n in [*EVIDENCIAS, ("mosqueado", 2)]}
    contagens["textura_a"] = contar(dados["A"].classe, dados["A"].nivel["textura"], 4).astype(int).tolist()
    com_erro = SIGMAS[1:]
    saida = {
        "_sobre": "Gerado por ferramentas/gerar_referencia_solos.py; não editar. Só contagens e quantis agregados.",
        "fonte": fonte, "gerado_em": datetime.date.today().isoformat(),
        "modelo_sha256": impressao,
        "perfis": {"na_base": total, "classificados": len(perfis), "usados": b.n, "usados_a": dados["A"].n,
                   "levantamentos": len({p["trab"] for p in b.perfis}), "coordenada_do_municipio": pelo_municipio},
        "classes": CLASSES, "ordens": {c: ORDEM[c[0]] for c in CLASSES},
        "n": {h: np.bincount(d.classe, minlength=len(CLASSES)).tolist() for h, d in dados.items()},
        "parametros": PARAMETROS, "evidencias": NOMES_EVIDENCIAS, "niveis": NIVEIS,
        "cortes_gradiente": CORTES_GRADIENTE, "alfa": ALFA, "limites_confianca": LIMITES_CONFIANCA,
        "cores": {h: tabela_de_cores(d) for h, d in dados.items()},
        "biomas": {n: np.bincount(b.classe[b.bioma == i], minlength=len(CLASSES)).tolist()
                   for i, n in enumerate(b.biomas)},
        "celulas": tabela_de_celulas(b), "contagens": contagens, "sigmas": SIGMAS,
        "pesos": {h: {f: [round(medidas[(h, s)]["pesos"][f], 3) for s in SIGMAS]
                      for f in ["cor", "local", "mosqueado", *NIVEIS]} for h in "AB"},
        "desempenho": {h: {"n": medidas[(h, COM_PAPEL)]["n"], "completos": medidas[(h, COM_PAPEL)]["completos"],
                           "sigmas": com_erro,
                           **{q: [medidas[(h, s)][q] for s in com_erro] for q in ("com_local", "sem_local")},
                           **{q: {str(s): medidas[(h, s)][q] for s in com_erro} for q in ("resumo", "sem_modelo")}}
                       for h in "AB"},
        "rotulos": concordancia_do_rotulo(perfis),
        "quantis": QUANTIS, "faixas": faixas_medidas(perfis),
        "faixas_cobertura": medidas[("B", COM_PAPEL)]["faixas"], "umidade": umidade,
    }
    texto = json.dumps(saida, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    SAIDA.write_text(re.sub(r'(?<=[}\]]),(?="[a-z_]+":)', ",\n", texto) + "\n", encoding="utf-8")
    print(f"{SAIDA.name}: {SAIDA.stat().st_size // 1024} KB, {saida['perfis']}")
    print("conversão de umidade", umidade["conversao"], "\nfaixas", saida["faixas_cobertura"])
    for h in "BA":
        print(h, "pesos", saida["pesos"][h])
        for s, r in saida["desempenho"][h]["resumo"].items():
            print(h, "erro de cor", s, json.dumps(r))


if __name__ == "__main__":
    main()
