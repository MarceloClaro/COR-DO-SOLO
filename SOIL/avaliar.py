"""Processa um lote de fotos e, havendo referência, valida o GeoMaker Solo.

Uso:
    python avaliar.py --fotos minhas_fotos/ --metadados metadados.csv --saida resultados/

metadados.csv (todas as colunas são opcionais, exceto `arquivo`):
    arquivo, amostra, lat, lon, umidade (seco|umido), textura (arenosa|media|argilosa|muito_argilosa),
    horizonte (A|B), profundidade_cm, argila_a, argila_b (% de argila dos horizontes A e B),
    estrutura (graos_soltos|granular|blocos|prismas|macica), cerosidade (nao|fraca|nitida),
    profundidade_solo (ate_50|50_a_100|mais_de_100), drenagem (boa|moderada|imperfeita|ma),
    relevo (plano|suave_ondulado|ondulado|forte_ondulado|montanhoso),
    ref_branco_x, ref_branco_y (posição da folha branca na foto, de 0 a 1), luz (ar_livre|interior),
    classe_ref (código do SiBCS: LV, PVA...), munsell_umida_ref, munsell_seca_ref (ex.: 5YR 4/6)

Sem metadados, processa todas as fotos da pasta com os valores padrão dos argumentos.
Gera resultados.csv, resultados.geojson e relatorio.md (métricas de validação).
"""

import argparse
import csv
import io
import json
import pathlib
import sys

from geomaker_solo import analisar_pixels
from geomaker_solo.calibracao import folha_da_foto
from geomaker_solo.imagem import abrir_imagem, reduzir
from geomaker_solo.pesquisa import (avaliar, para_csv, para_geojson, registro, relatorio_markdown, resposta_de_campo,
                                    sha256)

EXTENSOES = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff"}
# respostas de campo aceitas na planilha: mais informação, mais acerto (docs/CLASSIFICACAO_ESPEC.md)
RESPOSTAS = ("textura", "estrutura", "cerosidade", "profundidade_solo", "drenagem", "relevo", "luz")


def numero(v):
    """Número decimal de um campo de texto (aceita vírgula); None se vazio."""
    v = (v or "").strip().replace(",", ".")
    return float(v) if v else None


def linhas_csv(texto):
    """Lê o CSV de metadados (separador vírgula, ponto e vírgula ou tabulação)."""
    texto = texto.lstrip("\ufeff")
    dialeto = csv.Sniffer().sniff(texto[:4096], delimiters=",;\t")
    return [
        {(k or "").strip(): (v or "").strip() for k, v in linha.items()}
        for linha in csv.DictReader(io.StringIO(texto), dialect=dialeto)
        if any((v or "").strip() for v in linha.values())
    ]


def ler_metadados(caminho):
    """Lê o arquivo CSV de metadados (UTF-8, com ou sem BOM)."""
    return linhas_csv(pathlib.Path(caminho).read_text(encoding="utf-8-sig"))


def processar(fotos, linhas, padrao, area, k, progresso=None):
    """Analisa cada foto; devolve (registros, erros). Usado também pelo modo lote do app."""
    registros, erros = [], []
    for i, m in enumerate(linhas):
        caminho = fotos / m["arquivo"] if isinstance(fotos, pathlib.Path) else None
        try:
            dados = caminho.read_bytes() if caminho else m["_bytes"]
            img = abrir_imagem(caminho) if caminho else abrir_imagem(io.BytesIO(dados))
            rgb = reduzir(img)
            bx, by = numero(m.get("ref_branco_x")), numero(m.get("ref_branco_y"))
            folha = folha_da_foto(rgb, None if bx is None or by is None else (bx, by), padrao.get("procurar_folha"))
            lat = numero(m.get("lat")) if m.get("lat") else padrao.get("lat")
            lon = numero(m.get("lon")) if m.get("lon") else padrao.get("lon")
            campo = {c: resposta_de_campo(c, m.get(c)) or padrao.get(c) for c in RESPOSTAS}
            res = analisar_pixels(
                rgb, lat, lon, m.get("umidade") or padrao.get("umidade", "seco"), area=area, k=k,
                ref_branco=folha["ref"] if folha else None,
                horizonte=(m.get("horizonte") or padrao.get("horizonte") or "").upper() or None,
                profundidade_cm=numero(m.get("profundidade_cm")),
                argila_a=numero(m.get("argila_a")), argila_b=numero(m.get("argila_b")), **campo)
            extra = {
                c: m.get(c) for c in ("classe_ref", "munsell_umida_ref", "munsell_seca_ref", "observacao") if m.get(c)
            }
            registros.append(registro(res, m.get("amostra") or pathlib.Path(m["arquivo"]).stem, m["arquivo"],
                                      sha256(dados), extra))
        except (OSError, ValueError) as e:
            erros.append((m["arquivo"], str(e)))
        if progresso:
            progresso(i + 1, len(linhas))
    return registros, erros


def main(argv=None):
    """Linha de comando: analisa as fotos e grava resultados.csv, resultados.geojson e relatorio.md."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fotos", required=True, type=pathlib.Path, help="pasta com as fotos")
    ap.add_argument("--metadados", type=pathlib.Path, help="CSV com uma linha por foto")
    ap.add_argument("--saida", type=pathlib.Path, default=pathlib.Path("resultados"))
    ap.add_argument("--lat", type=float)
    ap.add_argument("--lon", type=float)
    ap.add_argument("--umidade", choices=["seco", "umido"], default="seco")
    ap.add_argument("--textura", choices=["arenosa", "media", "argilosa", "muito_argilosa"])
    ap.add_argument("--horizonte", choices=["A", "B"])
    ap.add_argument("--procurar-folha", action="store_true",
                    help="acha sozinho a folha branca nas fotos sem posição na planilha (todas devem ter a folha)")
    ap.add_argument("--luz", choices=["ar_livre", "interior"], help="luz das fotos com a folha (padrão: ar_livre)")
    ap.add_argument("--area", type=float, default=0.7)
    ap.add_argument("-k", type=int, default=4)
    a = ap.parse_args(argv)

    if a.metadados:
        linhas = ler_metadados(a.metadados)
    else:
        linhas = [{"arquivo": p.name} for p in sorted(a.fotos.iterdir()) if p.suffix.lower() in EXTENSOES]
    if not linhas:
        sys.exit("Nenhuma foto encontrada.")
    padrao = {"lat": a.lat, "lon": a.lon, "umidade": a.umidade, "textura": a.textura, "horizonte": a.horizonte,
              "procurar_folha": a.procurar_folha, "luz": a.luz}
    registros, erros = processar(a.fotos, linhas, padrao, a.area, a.k,
                                 lambda i, n: print(f"\r{i}/{n} fotos", end="", file=sys.stderr))
    print(file=sys.stderr)
    a.saida.mkdir(parents=True, exist_ok=True)
    (a.saida / "resultados.csv").write_text(para_csv(registros), encoding="utf-8")
    (a.saida / "resultados.geojson").write_text(
        json.dumps(para_geojson(registros), ensure_ascii=False), encoding="utf-8"
    )
    metricas = avaliar(registros)
    rel = relatorio_markdown(metricas)
    if erros:
        rel += "\n\n## Fotos não processadas\n\n" + "\n".join(f"- {arq}: {msg}" for arq, msg in erros)
    (a.saida / "relatorio.md").write_text(rel, encoding="utf-8")
    print(rel)
    print(f"\nArquivos em {a.saida}/: resultados.csv, resultados.geojson, relatorio.md")


if __name__ == "__main__":
    main()
