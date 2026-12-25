"""Mede quanto a correção por altitude melhora a temperatura média mensal da NASA POWER (docs/HORTALICAS_ESPEC.md).

    python ferramentas/conferir_temperatura.py PASTA

PASTA é a de ferramentas/baixar_estacoes.py: as normais de 1991 a 2020 das estações convencionais do INMET (pasta normais/)
e a série mensal da POWER nos mesmos pontos (pasta power_normais/). O app leva a temperatura da altitude da célula da POWER à
do terreno com 6,5 °C por km, o gradiente da atmosfera padrão; aqui a altitude do terreno é a da estação. O INMET só
confere: nenhum valor das estações entra no app. Os números impressos são os de TEMPERATURA em gerar_hortalicas.py.
"""
import json
import pathlib
import sys

import numpy as np
import openpyxl

from gerar_ajuste_et0 import planilha

GRADIENTE, DESNIVEL = 0.0065, 300


def media_power(serie, mes):
    """Média de 1991 a 2020 de um mês da série da POWER."""
    valores = [serie.get(f"{ano}{mes:02d}", -999) for ano in range(1991, 2021)]
    return float(np.mean([v for v in valores if v > -900]))


def pares(pasta):
    """Linhas (estação, altitude da estação - altitude da célula, temperatura da estação, temperatura da POWER)."""
    tmax, tmin = planilha(pasta / "normais" / "TMAX.xlsx"), planilha(pasta / "normais" / "TMIN.xlsx")
    livro = openpyxl.load_workbook(pasta / "normais" / "ESTAÇÕES.xlsx", read_only=True, data_only=True)
    linhas = livro[livro.sheetnames[0]].iter_rows(min_row=4, values_only=True)
    altitude = {li[1]: li[6] for li in linhas if isinstance(li[1], int) and isinstance(li[6], (int, float))}
    saida = []
    for arquivo in sorted((pasta / "power_normais").glob("*.json")):
        codigo, resposta = int(arquivo.stem), json.loads(arquivo.read_text(encoding="utf-8"))
        if not (codigo in altitude and codigo in tmax and codigo in tmin):
            continue
        serie, dz = resposta["properties"]["parameter"], altitude[codigo] - resposta["geometry"]["coordinates"][2]
        for i in range(12):
            if tmax[codigo][i] is not None and tmin[codigo][i] is not None:
                power = (media_power(serie["T2M_MAX_AVG"], i + 1) + media_power(serie["T2M_MIN_AVG"], i + 1)) / 2
                saida.append((codigo, dz, (tmax[codigo][i] + tmin[codigo][i]) / 2, power))
    return np.array(saida)


def main():
    """Imprime o RMSE antes e depois da correção, em todas as estações e nas de grande desnível."""
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    codigo, dz, estacao, power = pares(pathlib.Path(sys.argv[1])).T
    antes, depois = power - estacao, power - GRADIENTE * dz - estacao
    for rotulo, q in (("todas", np.full(len(dz), True)), (f"desnível acima de {DESNIVEL} m", np.abs(dz) > DESNIVEL)):
        rmse = [np.sqrt(np.mean(x[q] ** 2)) for x in (antes, depois)]
        print(f"{rotulo}: {len(set(codigo[q]))} estações, {q.sum()} meses, RMSE {rmse[0]:.2f} -> {rmse[1]:.2f} °C")


if __name__ == "__main__":
    main()
