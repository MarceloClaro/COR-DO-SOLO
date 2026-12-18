"""Extrai o oráculo da água disponível (AD) do ZARC: tests/agro/zarc_ad_mapa.json.

A calculadora oficial do MAPA (ClculodeAD_s2.xlsx) tem a planilha "AD PREDITOS" com as 5.151 combinações
inteiras de areia, silte e argila que somam 100%, cada uma com a AD (mm/cm) e a classe (IN SPA/MAPA 1/2022)
calculadas pelo próprio Excel. Este script lê os valores gravados na planilha, sem recalcular nada, e grava a
tabela que os testes comparam com web/agro.js e geomaker_solo/agro.py.

    python ferramentas/gerar_fixtures_agro.py caminho/para/ClculodeAD_s2.xlsx

Baixe a planilha do endereço em URL. O script confere o SHA-256 do arquivo e recusa outra versão, a não ser
com --aceitar-outra-versao (e então o hash novo vai para o JSON). Só a biblioteca padrão é usada.
"""
import argparse
import hashlib
import json
import pathlib
import re
import sys
import zipfile
from xml.etree import ElementTree

RAIZ = pathlib.Path(__file__).resolve().parents[1]
SAIDA = RAIZ / "tests" / "agro" / "zarc_ad_mapa.json"
URL = ("https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-"
       "risco-climatico/documentos/ClculodeAD_s2.xlsx")
SHA256 = "a72f2e0da3b7e08cf747f2bac4c923431e66e102cb53b410c3d45063a3a28079"
PLANILHA = "AD PREDITOS"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "rel": "http://schemas.openxmlformats.org/package/2006/relationships"}
CELULA = re.compile(r"^([A-Z]+)(\d+)$")


def ler_xml(pacote, nome):
    """Lê uma parte XML do pacote .xlsx."""
    return ElementTree.fromstring(pacote.read(nome))


def textos_compartilhados(pacote):
    """Tabela de textos compartilhados (células do tipo "s")."""
    if "xl/sharedStrings.xml" not in pacote.namelist():
        return []
    raiz = ler_xml(pacote, "xl/sharedStrings.xml")
    return ["".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])) for si in raiz.findall("m:si", NS)]


def caminho_da_planilha(pacote, nome):
    """Arquivo XML da planilha pelo nome visível (workbook.xml + relações)."""
    livro = ler_xml(pacote, "xl/workbook.xml")
    rels = ler_xml(pacote, "xl/_rels/workbook.xml.rels")
    alvo = {r.get("Id"): r.get("Target") for r in rels.findall("rel:Relationship", NS)}
    for folha in livro.find("m:sheets", NS):
        if folha.get("name") == nome:
            destino = alvo[folha.get("{%s}id" % NS["r"])].lstrip("/")
            return destino if destino.startswith("xl/") else "xl/" + destino
    raise SystemExit(f"planilha {nome!r} não encontrada")


def valores(pacote, arquivo, textos):
    """{linha: {coluna: valor}} com os valores gravados nas células (texto ou número)."""
    linhas = {}
    for c in ler_xml(pacote, arquivo).iter("{%s}c" % NS["m"]):
        v = c.find("m:v", NS)
        if v is None or v.text is None:
            continue
        col, lin = CELULA.match(c.get("r")).groups()
        valor = textos[int(v.text)] if c.get("t") == "s" else v.text
        linhas.setdefault(int(lin), {})[col] = valor
    return linhas


def extrair(caminho):
    """Lê a tabela AD PREDITOS e as faixas de classe (colunas AA a AC)."""
    with zipfile.ZipFile(caminho) as pacote:
        textos = textos_compartilhados(pacote)
        celulas = valores(pacote, caminho_da_planilha(pacote, PLANILHA), textos)
    tabela, faixas = [], []
    for lin in sorted(celulas):
        c = celulas[lin]
        if lin >= 3 and all(k in c for k in "ABCDE"):
            areia, silte, argila = (int(float(c[k])) for k in "ABC")
            tabela.append([areia, silte, argila, float(c["D"]), c["E"]])
        if lin >= 3 and "AA" in c and "AC" in c:
            faixas.append([float(c["AA"]), c["AC"]])
    return tabela, faixas


def main(argv=None):
    """Confere o arquivo, extrai a tabela e grava o JSON do oráculo."""
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("xlsx", type=pathlib.Path)
    p.add_argument("--aceitar-outra-versao", action="store_true")
    a = p.parse_args(argv)
    sha = hashlib.sha256(a.xlsx.read_bytes()).hexdigest()
    if sha != SHA256 and not a.aceitar_outra_versao:
        raise SystemExit(f"SHA-256 {sha} diferente do conferido ({SHA256}); use --aceitar-outra-versao")
    tabela, faixas = extrair(a.xlsx)
    if len(tabela) != 5151 or any(r[0] + r[1] + r[2] != 100 for r in tabela):
        raise SystemExit(f"tabela inesperada: {len(tabela)} linhas")
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    corpo = {
        "_sobre": "Oráculo da AD do ZARC: valores gravados pelo Excel na planilha AD PREDITOS da calculadora oficial "
                  "do MAPA (gerado por ferramentas/gerar_fixtures_agro.py; não editar).",
        "fonte": URL, "sha256": sha, "planilha": PLANILHA,
        "colunas": ["areia_pct", "silte_pct", "argila_pct", "ad_mm_cm", "classe"],
        "faixas": faixas, "linhas": tabela,
    }
    txt = json.dumps(corpo, ensure_ascii=False, separators=(",", ":"))
    SAIDA.write_text(txt.replace('],[', '],\n['), encoding="utf-8")
    print(f"{SAIDA.relative_to(RAIZ)}: {len(tabela)} linhas, faixas {faixas}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
