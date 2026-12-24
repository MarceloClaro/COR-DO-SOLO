"""Água evaporável das três classes texturais que a Tabela 7.5 do FAO-56 (2025) não traz.

A TEW sai duas vezes da Eq. 7.5, TEW = 1000 (θcc - 0,5 θpmp) Ze, com Ze = 0,10 m, por fontes que não dependem uma da
outra:

* Brasil: a AD da IN SPA/MAPA 1/2022 no lugar de θcc - θpmp e a θpmp medida a 1500 kPa nos horizontes do BDSolos
  (Embrapa), o que dá TEW = 10 AD + 50 θpmp, com a AD em mm/cm. Vale o intervalo entre os quartis dos horizontes.
* FAO: θcc e θpmp da Tabela 2.14c do manual do AquaCrop 7.3 (2026).

A faixa da classe vai da menor à maior das duas. A REW é a Eq. 3.9b do mesmo manual,
1000 (θcc - 0,5 θpmp) 0,04 = 0,4 TEW.

O programa também aplica a conta às nove classes que a tabela traz, para mostrar o erro do método.

Uso: python3 ferramentas/conferir_tew.py bdsolos.csv
"""
import collections
import csv
import json
import os
import statistics
import sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, RAIZ)
from geomaker_solo import agro, agua  # noqa: E402  pylint: disable=wrong-import-position

csv.field_size_limit(10 ** 9)
COLUNAS = {"levantamento": 0, "areia": 175, "silte": 176, "argila": 177, "densidade": 181, "u1500": 207}
N_COLUNAS = 275
# Tabela 2.14c do AquaCrop 7.3: capacidade de campo e ponto de murcha, em m³/m³
AQUACROP = {
    "Sand": (0.13, 0.06), "Loamy sand": (0.16, 0.08), "Sandy loam": (0.22, 0.10), "Loam": (0.31, 0.15),
    "Silt loam": (0.33, 0.13), "Silt": (0.33, 0.09), "Sandy clay loam": (0.32, 0.20), "Clay loam": (0.39, 0.23),
    "Silty clay loam": (0.44, 0.23), "Sandy clay": (0.39, 0.27), "Silty clay": (0.50, 0.32), "Clay": (0.54, 0.39)}


def _num(texto):
    try:
        return float(texto.strip().replace(",", "."))
    except ValueError:
        return None


def horizontes(caminho, tab):
    """Horizontes com granulometria, densidade e umidade a 1500 kPa: classe, θpmp (m³/m³) e AD (mm/cm)."""
    saida = []
    with open(caminho, encoding="utf-8-sig", errors="replace", newline="") as arquivo:
        linhas = csv.reader(arquivo, delimiter=";")
        next(linhas)
        for li in linhas:
            if len(li) != N_COLUNAS:
                continue
            v = {k: _num(li[i]) for k, i in COLUNAS.items() if k != "levantamento"}
            if None in v.values():
                continue
            soma = v["areia"] + v["silte"] + v["argila"]
            if abs(soma - 1000) > 20 or not 0.6 < v["densidade"] < 2.0 or not 0 < v["u1500"] < 60:
                continue
            areia, silte = 100 * v["areia"] / soma, 100 * v["silte"] / soma
            argila = 100 - areia - silte
            saida.append({"levantamento": li[COLUNAS["levantamento"]], "ad": agro.zarc_ad(areia, silte, argila)["ad"],
                          "classe": agua.classe_textural(areia, silte, argila, tab)["usda"],
                          "theta_pmp": v["u1500"] * v["densidade"] / 100})
    return saida


def quartis(valores):
    """Primeiro e terceiro quartis, com três casas."""
    q = statistics.quantiles(valores, n=4, method="inclusive")
    return [round(q[0], 3), round(q[2], 3)]


def estimar(horiz, classe):
    """As duas estimativas da classe e a faixa que as contém."""
    da_classe = [h for h in horiz if h["classe"] == classe]
    theta_cc, theta_pmp = AQUACROP[classe]
    r = {"n": len(da_classe), "levantamentos": len({h["levantamento"] for h in da_classe}),
         "aquacrop": {"theta_cc": theta_cc, "theta_pmp": theta_pmp}}
    pontas = [100 * (theta_cc - 0.5 * theta_pmp)]
    if len(da_classe) >= 10:
        r["ad"] = quartis([h["ad"] for h in da_classe])
        r["theta_pmp"] = quartis([h["theta_pmp"] for h in da_classe])
        pontas += [10 * a + 50 * t for a, t in zip(r["ad"], r["theta_pmp"])]
    r["tew"] = [round(min(pontas)), round(max(pontas))]
    r["rew"] = [round(0.4 * min(pontas)), round(0.4 * max(pontas))]
    return r


def main():
    """Mostra as 12 classes, com a tabela da FAO ao lado, e o erro médio do método."""
    with open(os.path.join(RAIZ, "dados", "agua.json"), encoding="utf-8") as arquivo:
        tab = json.load(arquivo)
    horiz = horizontes(sys.argv[1], tab)
    print(len(horiz), "horizontes de", len({h["levantamento"] for h in horiz}), "levantamentos;",
          dict(collections.Counter(h["classe"] for h in horiz)))
    erros = []
    for classe in tab["classes_texturais"]:
        r = estimar(horiz, classe)
        linha = tab["retencao"][tab["classes_texturais"][classe]["retencao"]]
        if linha.get("calculada"):
            print(classe, json.dumps(r, ensure_ascii=False))
            continue
        for k in ("tew", "rew"):
            erros.append((k, abs(sum(r[k]) / 2 - sum(linha[k]) / 2)))
        print(classe, "TEW", r["tew"], "na tabela", linha["tew"], "| REW", r["rew"], "na tabela", linha["rew"], "| n",
              r["n"])
    for k in ("tew", "rew"):
        v = [e for nome, e in erros if nome == k]
        print(f"{k.upper()}: diferença média de {statistics.mean(v):.1f} mm entre os pontos médios, em {len(v)} "
              "classes da tabela")


if __name__ == "__main__":
    main()
