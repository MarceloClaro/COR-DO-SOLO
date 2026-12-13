"""Gera dados/biomas_ibge.json com os limites simplificados dos biomas (IBGE).

Fonte: IBGE – Biomas do Brasil, escala 1:5.000.000 (SIRGAS 2000),
https://geoftp.ibge.gov.br/informacoes_ambientais/estudos_ambientais/biomas/vetores/Biomas_5000mil.zip

    pip install pyshp shapely
    python ferramentas/gerar_biomas.py caminho/para/Biomas5000.shp
"""
import json
import pathlib
import sys

import shapefile
from shapely.geometry import MultiPolygon, Polygon, mapping, shape

RAIZ = pathlib.Path(__file__).resolve().parents[1]
SAIDA = RAIZ / "dados" / "biomas_ibge.json"

BIOMAS = {"AMZ": "Amazônia", "CER": "Cerrado", "CAAT": "Caatinga",
          "MAT": "Mata Atlântica", "PMP": "Pampa", "PTN": "Pantanal"}
TOLERANCIA = 0.02     # graus (~2 km): simplificação das bordas
AREA_MINIMA = 0.004   # graus²: descarta ilhas muito pequenas


def arredondar(anel):
    """Arredonda as coordenadas do anel para 3 casas decimais."""
    return [[round(x, 3), round(y, 3)] for x, y in anel]


def main(caminho_shp):
    """Lê o shapefile de biomas do IBGE, simplifica os polígonos e grava dados/biomas_ibge.json."""
    leitor = shapefile.Reader(caminho_shp, encoding="latin1")
    saida = {}
    for sr in leitor.shapeRecords():
        codigo = sr.record["COD_BIOMA"]
        if codigo not in BIOMAS:
            continue  # mar territorial, ZEE, massas d'água
        geom = shape(sr.shape.__geo_interface__).buffer(0)
        geom = geom.simplify(TOLERANCIA, preserve_topology=True)
        partes = list(geom.geoms) if isinstance(geom, MultiPolygon) else [geom]
        poligonos = []
        for p in partes:
            if not isinstance(p, Polygon) or p.area < AREA_MINIMA:
                continue
            aneis = mapping(p)["coordinates"]
            poligonos.append([arredondar(a) for a in aneis
                              if Polygon(a).area >= AREA_MINIMA or a is aneis[0]])
        saida[BIOMAS[codigo]] = poligonos
    dados = {"fonte": "IBGE - Biomas do Brasil 1:5.000.000 (simplificado, tolerância "
                      f"{TOLERANCIA}°)", "biomas": saida}
    SAIDA.write_text(json.dumps(dados, ensure_ascii=False, separators=(",", ":")),
                     encoding="utf-8")
    n = sum(len(a) for b in saida.values() for p in b for a in p)
    print(f"{len(saida)} biomas, {n} vértices, {SAIDA.stat().st_size // 1024} KB -> {SAIDA}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "Biomas5000.shp")
