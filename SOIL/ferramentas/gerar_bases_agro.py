"""Gera as bases oficiais do dossiê de crédito rural (seção 5.1 de docs/AGROTERRITORIAL_ESPEC.md).

- ``dados/bases_agro.json``: módulo fiscal e fração mínima de parcelamento (INCRA), Semiárido e área de atuação da
  SUDENE (IBGE). Entra em ``window.GEO_DADOS.bases_agro`` pelo ``sincronizar_web.py``.
- ``web/zarc_ce.json``: tábua de risco do ZARC do Ceará (MAPA), lida só quando a calculadora do ZARC precisa dela.

Os arquivos oficiais ficam fora do repositório, numa pasta de trabalho. Primeiro baixe a tábua do ZARC e as listas
do IBGE (a tábua tem centenas de MB e é filtrada pela UF enquanto chega):

    python3 ferramentas/gerar_bases_agro.py baixar PASTA

Para baixar só uma parte, acrescente ``zarc`` ou ``listas`` depois da pasta. Depois gere as bases:

    python3 ferramentas/gerar_bases_agro.py gerar PASTA

A tabela de módulos fiscais (``PASTA/modulo_fiscal_consolidado.csv``) não é baixada: ela foi montada a partir dos
Índices Básicos de 2013 do INCRA (PDF extraído com pdftotext), da planilha das FMP alteradas pela IE INCRA nº 5/2022
e do município incluído pela IE INCRA nº 6/2025. O SHA-256 dos dois arquivos do INCRA e o da tabela consolidada
estão em ``FONTES``; o script recusa uma tabela com outro SHA-256.
"""
import csv
import datetime
import hashlib
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request

RAIZ = pathlib.Path(__file__).resolve().parents[1]
SAIDA_BASES = RAIZ / "dados" / "bases_agro.json"
SAIDA_ZARC = RAIZ / "web" / "zarc_ce.json"
UF = "CE"
AGENTE = "GeoMakerSolo/1.7.0 (Android; +https://github.com/MarceloClaro/COR-DO-SOLO)"

SHA_TABELA_MF = "2269a06807509b0a321c71a97986d38935ea1d43a7b47b30a77770854a0d0378"
WFS_IBGE = "https://geoservicos.ibge.gov.br/geoserver/ows"
TABUA = "https://dados.agricultura.gov.br/dataset/6d3d141c-885e-41a4-ab7f-dc8ff323b96f/resource/"
ZARC = {
    "zarc_safra": {
        "titulo": "Tábua de risco do Zoneamento Agrícola de Risco Climático, safra 2026/2027",
        "url": TABUA + "6cc35512-14cf-4082-8ed1-1bfcbbd11653/download/dados-abertos-tabua-de-risco-safra-2026-2027.csv",
    },
    "zarc_perene": {
        "titulo": "Tábua de risco do Zoneamento Agrícola de Risco Climático: perenes, olerícolas e culturas sem safra",
        "url": TABUA + "a5ab3a47-4acc-430b-b5cb-e2973e80d776/download/"
                       "dados-abertos-tabua-de-risco-safra-perene-olericola-sem-safra.csv",
    },
}
# camada do IBGE, campos pedidos, arquivo na pasta de trabalho e campo que vale "1" para os municípios dentro
LISTAS = {
    "ibge_semiarido_2025": ("CGMAT:qg_2025_080_semiarido", "cd_mun,cd_semiarido", "semiarido.json", "cd_semiarido"),
    "ibge_sudene_2025": ("CGMAT:qg_2025_070_areasudene", "cd_mun,cd_sudene", "sudene.json", "cd_sudene"),
}
FONTES = {
    "incra_indices_2013": {
        "titulo": "Índices Básicos de 2013 por município (módulo fiscal e fração mínima de parcelamento)",
        "orgao": "INCRA",
        "url": "https://www.gov.br/incra/pt-br/acesso-a-informacao/indices_basicos_2013_por_municipio.pdf"
               "/@@display-file/file",
        "sha256": "27a73b9360db24dc5d6eab40f83faf6d9dbccd1afdfe91776fbf431d828dbb0d",
        "conferido_em": "2026-12-13",
        "licenca": "ato oficial (Lei 9.610/1998, art. 8º, IV)",
    },
    "incra_ie_5_2022": {
        "titulo": "Instrução Especial INCRA nº 5/2022: frações mínimas de parcelamento alteradas (planilha)",
        "orgao": "INCRA",
        "url": "https://www.gov.br/incra/pt-br/assuntos/noticias/reclassificacao-de-imoveis-rurais-beneficia-"
               "produtores-de-todo-o-pais/tabela-fmp_alterado.xls/@@download/file",
        "sha256": "048191e59288640b99131f61c0f7bb5f6e05ff79f90f07b6c848958c26addf5c",
        "conferido_em": "2026-12-13",
        "licenca": "ato oficial (Lei 9.610/1998, art. 8º, IV)",
    },
    "incra_ie_5_2022_dou": {
        "titulo": "Instrução Especial INCRA nº 5, de 29/07/2022 (DOU de 01/08/2022): índices básicos cadastrais, "
                  "Anexo IV",
        "orgao": "INCRA",
        "url": "https://in.gov.br/en/web/dou/-/instrucao-especial-n-5-de-29-de-julho-de-2022-418986404",
        "sha256": None,
        "conferido_em": "2026-12-13",
        "licenca": "ato oficial (Lei 9.610/1998, art. 8º, IV)",
    },
    "incra_ie_6_2025": {
        "titulo": "Instrução Especial INCRA nº 6, de 04/07/2025 (DOU de 07/07/2025, ed. 125, seção 1, p. 30): inclui "
                  "Boa Esperança do Norte/MT (módulo fiscal de 90 ha, FMP de 4 ha) e republica o Anexo IV da IE 5/2022",
        "orgao": "INCRA",
        "url": "https://www.in.gov.br/web/dou/-/instrucao-especial-incra-n-6-de-4-de-julho-de-2025-640263739",
        "sha256": None,
        "conferido_em": "2026-12-18",
        "licenca": "ato oficial (Lei 9.610/1998, art. 8º, IV)",
    },
}
CICLOS = {"13": "Perene", "19": "Semiperene", "20": "Grupo I", "21": "Grupo II", "22": "Grupo III",
          "24": "Grupo IV", "25": "Grupo V", "26": "Grupo VI"}
SOLOS = {"1": "Tipo 1 (arenoso)", "2": "Tipo 2 (textura média)", "3": "Tipo 3 (argiloso)",
         "11": "AD1", "12": "AD2", "13": "AD3", "14": "AD4", "15": "AD5", "16": "AD6"}
RISCO = {"0": ".", "20": "2", "30": "3", "40": "4"}
DECENDIOS = [f"dec{i}" for i in range(1, 37)]
LISTAS_CLI = ("zarc", "listas")


def sha256_arquivo(caminho):
    """SHA-256 de um arquivo, em hexadecimal."""
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest()


def limpo(texto):
    """Texto aparado e sem espaços repetidos (inclui o espaço não separável)."""
    return " ".join(str(texto).split())


def abrir(url):
    """Abre uma URL com o User-Agent do projeto."""
    pedido = urllib.request.Request(url, headers={"User-Agent": AGENTE})
    return urllib.request.urlopen(pedido, timeout=600)  # noqa: S310 (só endereços oficiais fixos)


# ------------------------------------------------------------------ baixar --
def filtrar_tabua(fluxo, uf, saida):
    """Lê a tábua (bytes, separador ';') e grava só as linhas da UF. Devolve SHA-256 do arquivo inteiro e contagens."""
    h = hashlib.sha256()
    total = mantidas = 0
    cabecalho, resto, idx = None, b"", None
    with open(saida, "w", encoding="utf-8", newline="") as out:
        while True:
            bloco = fluxo.read(1 << 20)
            if not bloco:
                break
            h.update(bloco)
            linhas = (resto + bloco).split(b"\n")
            resto = linhas.pop()
            for bruta in linhas:
                linha = bruta.rstrip(b"\r").decode("utf-8-sig" if cabecalho is None else "utf-8")
                if cabecalho is None:
                    cabecalho = linha.split(";")
                    idx = cabecalho.index("UF")
                    out.write(linha + "\n")
                elif linha:
                    total += 1
                    if linha.split(";")[idx].strip() == uf:
                        mantidas += 1
                        out.write(linha + "\n")
        if resto.strip():
            linha = resto.rstrip(b"\r").decode("utf-8")
            total += 1
            if linha.split(";")[idx].strip() == uf:
                mantidas += 1
                out.write(linha + "\n")
    return {"sha256": h.hexdigest(), "linhas": total, "linhas_uf": mantidas}


def baixar(pasta, partes=("zarc", "listas")):
    """Baixa a tábua do ZARC (filtrada pela UF) e as listas do IBGE para a pasta de trabalho."""
    pasta.mkdir(parents=True, exist_ok=True)
    hoje = datetime.date.today().isoformat()
    for ident, fonte in ZARC.items() if "zarc" in partes else ():
        with abrir(fonte["url"]) as resp:
            meta = filtrar_tabua(resp, UF, pasta / f"{ident}_{UF}.csv")
            meta.update({"url": fonte["url"], "etag": resp.headers.get("ETag"),
                         "ultima_modificacao": resp.headers.get("Last-Modified"), "baixado_em": hoje})
        (pasta / f"{ident}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
        print(ident, meta["linhas"], "linhas,", meta["linhas_uf"], "da UF")
    for camada, campos, arquivo, _ in LISTAS.values() if "listas" in partes else ():
        pares = [("service", "WFS"), ("version", "2.0.0"), ("request", "GetFeature"), ("typeNames", camada),
                 ("outputFormat", "application/json"), ("propertyName", campos)]
        with abrir(WFS_IBGE + "?" + urllib.parse.urlencode(pares)) as resp:
            (pasta / arquivo).write_bytes(resp.read())
        print(arquivo, "baixado")


# ------------------------------------------------------------------- gerar --
def tabela_mf(pasta):
    """Lê a tabela consolidada de módulo fiscal e FMP: {código IBGE: [mf_ha, fmp_ha]}, só municípios com módulo."""
    caminho = pasta / "modulo_fiscal_consolidado.csv"
    sha = sha256_arquivo(caminho)
    if sha != SHA_TABELA_MF:
        raise SystemExit(f"tabela de módulo fiscal com SHA-256 inesperado: {sha}")
    municipios = {}
    with open(caminho, encoding="utf-8") as f:
        for linha in csv.DictReader(f):
            if linha["mf_ha"]:
                mf, fmp = float(linha["mf_ha"]), float(linha["fmp_ha"])
                municipios[linha["cd_mun"]] = [int(x) if x.is_integer() else x for x in (mf, fmp)]
    return dict(sorted(municipios.items())), sha


def lista_ibge(pasta, ident):
    """Códigos dos municípios dentro de uma camada do IBGE: a camada traz todos, com o campo de pertença igual a "1"."""
    _, _, arquivo, campo = LISTAS[ident]
    caminho = pasta / arquivo
    dados = json.loads(caminho.read_text(encoding="utf-8"))
    codigos = {str(f["properties"]["cd_mun"]) for f in dados["features"] if str(f["properties"].get(campo)) == "1"}
    return sorted(codigos), sha256_arquivo(caminho)


def gerar_bases(pasta, hoje):
    """Monta o conteúdo de dados/bases_agro.json."""
    mf, sha_mf = tabela_mf(pasta)
    semiarido, sha_sa = lista_ibge(pasta, "ibge_semiarido_2025")
    sudene, sha_su = lista_ibge(pasta, "ibge_sudene_2025")
    fontes = dict(FONTES)
    for ident, sha, titulo in (("ibge_semiarido_2025", sha_sa, "Semiárido 2025 (delimitação da SUDENE)"),
                               ("ibge_sudene_2025", sha_su, "Área de atuação da SUDENE 2025")):
        camada = LISTAS[ident][0]
        fontes[ident] = {"titulo": f"{titulo}, Quadro Geográfico de Referência 2025, camada {camada}", "orgao": "IBGE",
                         "url": WFS_IBGE, "sha256": sha, "conferido_em": hoje, "licenca": "dados públicos do IBGE"}
    return {
        "versao": 1,
        "gerado_em": hoje,
        "aviso": "Tabelas oficiais copiadas para uso offline. Confira a versão vigente na fonte antes de encaminhar.",
        "fontes": fontes,
        "modulo_fiscal": {"fontes": ["incra_indices_2013", "incra_ie_5_2022", "incra_ie_5_2022_dou", "incra_ie_6_2025"],
                          "tabela_sha256": sha_mf,
                          "campos": ["mf_ha", "fmp_ha"], "municipios": mf},
        "semiarido": {"fontes": ["ibge_semiarido_2025"], "municipios": semiarido},
        "sudene": {"fontes": ["ibge_sudene_2025"], "municipios": sudene},
    }


def ler_tabua(pasta, ident):
    """Linhas da tábua filtrada e os metadados do download."""
    meta = json.loads((pasta / f"{ident}.json").read_text(encoding="utf-8"))
    caminho = pasta / f"{ident}_{UF}.csv"
    with open(caminho, encoding="utf-8") as f:
        linhas = list(csv.DictReader(f, delimiter=";"))
    if len(linhas) != meta["linhas_uf"]:
        raise SystemExit(f"{caminho.name}: {len(linhas)} linhas, o download registrou {meta['linhas_uf']}")
    return linhas, meta


def _indice(tabela, lista, chave):
    """Posição de uma chave numa lista de valores únicos, acrescentando se for nova."""
    if chave not in tabela:
        tabela[chave] = len(lista)
        lista.append(chave)
    return tabela[chave]


def gerar_zarc(pasta, hoje):
    """Monta o conteúdo de web/zarc_ce.json (matriz combinação × município)."""
    fontes, linhas = {}, []
    for ident, fonte in ZARC.items():
        dados, meta = ler_tabua(pasta, ident)
        fontes[ident] = {"titulo": fonte["titulo"], "orgao": "MAPA", "url": meta["url"], "etag": meta["etag"],
                         "ultima_modificacao": meta["ultima_modificacao"], "sha256": meta["sha256"],
                         "linhas": meta["linhas"], "linhas_uf": meta["linhas_uf"], "licenca": "CC-BY",
                         "baixado_em": meta["baixado_em"]}
        for d in dados:
            d["_safra"] = f"{d['SafraIni']}/{d['SafraFin']}" if d["SafraIni"] else limpo(d["SafraFin"]).lower()
        linhas += dados
    culturas, idx_cultura = [], {}
    portarias, idx_portaria = [], {}
    combos, idx_combo = [], {}
    riscos, idx_risco = [], {}
    manejos, climas, celulas = {}, {}, {}
    for d in linhas:
        cultura = _indice(idx_cultura, culturas, (d["Cod_Cultura"], limpo(d["Nome_cultura"]), d["_safra"]))
        portaria = _indice(idx_portaria, portarias, limpo(d["Portaria"]))
        combo = _indice(idx_combo, combos, (cultura, int(d["Cod_Ciclo"]), int(d["Cod_Solo"]),
                                             int(d["Cod_Outros_Manejos"]), int(d["Cod_Clima"]), portaria))
        risco = _indice(idx_risco, riscos, "".join(RISCO[d[k].strip()] for k in DECENDIOS))
        manejos[d["Cod_Outros_Manejos"]] = limpo(d["Nome_Outros_Manejos"])
        climas[d["Cod_Clima"]] = limpo(d["Nome_Clima"])
        chave = (combo, d["geocodigo"])
        if chave in celulas:
            raise SystemExit(f"linha repetida na tábua: {chave}")
        celulas[chave] = risco
    municipios = sorted({d["geocodigo"] for d in linhas})
    posicao = {m: i for i, m in enumerate(municipios)}
    matriz = [[-1] * len(municipios) for _ in combos]
    for (combo, geo), risco in celulas.items():
        matriz[combo][posicao[geo]] = risco
    usados = {str(c[1]) for c in combos}, {str(c[2]) for c in combos}
    return {
        "versao": 1,
        "uf": UF,
        "gerado_em": hoje,
        "aviso": "Cópia da tábua de risco do ZARC para uso offline. Confira a portaria vigente e as cultivares "
                 "indicadas antes de encaminhar: portarias são retificadas durante a safra.",
        "fontes": fontes,
        "culturas": [list(c) for c in culturas],
        "ciclos": {k: v for k, v in CICLOS.items() if k in usados[0]},
        "solos": {k: v for k, v in SOLOS.items() if k in usados[1]},
        "manejos": dict(sorted(manejos.items(), key=lambda x: int(x[0]))),
        "climas": dict(sorted(climas.items(), key=lambda x: int(x[0]))),
        "portarias": portarias,
        "combos": [list(c) for c in combos],
        "municipios": municipios,
        "riscos": riscos,
        "matriz": matriz,
    }


def legivel(conteudo):
    """JSON indentado, com as listas de números numa linha só (uma linha por município)."""
    texto = json.dumps(conteudo, ensure_ascii=False, indent=1)
    return re.sub(r"\[\s*(-?[\d.]+(?:,\s*-?[\d.]+)*)\s*\]",
                  lambda m: "[" + ", ".join(x.strip() for x in m.group(1).split(",")) + "]", texto)


def gravar(caminho, conteudo, compacto):
    """Grava JSON em UTF-8 (compacto para a tábua do ZARC)."""
    texto = json.dumps(conteudo, ensure_ascii=False, separators=(",", ":")) if compacto else legivel(conteudo)
    if json.loads(texto) != conteudo:
        raise SystemExit(f"{caminho.name}: a gravação mudou o conteúdo")
    caminho.write_text(texto + "\n", encoding="utf-8")
    print(f"{caminho.relative_to(RAIZ)}: {len(texto.encode('utf-8')) // 1024} KB")


def main(argv):
    """Linha de comando: baixar PASTA [zarc|listas] | gerar PASTA."""
    if len(argv) not in (3, 4) or argv[1] not in ("baixar", "gerar") or (len(argv) == 4 and argv[3] not in LISTAS_CLI):
        raise SystemExit(__doc__)
    pasta = pathlib.Path(argv[2])
    if argv[1] == "baixar":
        baixar(pasta, (argv[3],) if len(argv) == 4 else ("zarc", "listas"))
        return
    hoje = datetime.date.today().isoformat()
    gravar(SAIDA_BASES, gerar_bases(pasta, hoje), False)
    gravar(SAIDA_ZARC, gerar_zarc(pasta, hoje), True)


if __name__ == "__main__":
    main(sys.argv)
