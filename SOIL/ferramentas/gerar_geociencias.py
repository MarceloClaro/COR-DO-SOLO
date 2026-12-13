"""Gera o IGRF-14 embarcado no app e o oráculo dos testes de web/geociencias.js.

1. Lê o arquivo oficial de coeficientes do IGRF-14 (IAGA, igrf14coeffs.txt) e grava em dados/geociencias.json a chave
   "igrf" com os modelos de 2000 a 2025 e a variação secular de 2025 a 2030. O resto do JSON fica como está.
2. Calcula o campo com o pacote ppigrf (implementação independente, que lê o próprio arquivo .shc do IGRF-14) em
   pontos, altitudes e datas variados, e grava tests/geociencias/igrf.json com os valores esperados.

    python ferramentas/gerar_geociencias.py --coeficientes igrf14coeffs.txt

O arquivo oficial está em https://www.ngdc.noaa.gov/IAGA/vmod/coeffs/igrf14coeffs.txt (o script não baixa nada).
"""
import argparse
import json
import math
import pathlib
from datetime import datetime

RAIZ = pathlib.Path(__file__).resolve().parents[1]
DADOS = RAIZ / "dados" / "geociencias.json"
FIXTURE = RAIZ / "tests" / "geociencias" / "igrf.json"
PRIMEIRA_EPOCA = 2000.0
LARGURA = 120

# (rótulo, latitude, longitude, altitude em m, data): Brasil inteiro, altitudes de campo, as duas pontas do intervalo
# embarcado, um dia bissexto e dois pontos fora do Brasil (alta latitude) para pegar erro de sinal ou de normalização.
PONTOS = [
    ("Crateús (CE), dia do teste", -5.26, -40.78, 0.0, "2026-12-13"),
    ("Crateús (CE), início do intervalo", -5.26, -40.78, 0.0, "2000-01-01"),
    ("São Paulo (SP), 760 m", -23.55, -46.63, 760.0, "2010-07-01"),
    ("Brasília (DF), 1100 m, dia bissexto", -15.79, -47.88, 1100.0, "2024-02-29"),
    ("Roraima, perto do equador", 3.0, -60.0, 0.0, "2029-12-31"),
    ("Rio Grande do Sul", -33.7, -53.4, 0.0, "2017-06-15"),
    ("Noruega, 500 m", 60.0, 10.0, 500.0, "2005-01-01"),
    ("Antártida", -80.0, 100.0, 0.0, "2026-06-01"),
]


def formatar(valor, nivel=0):
    """JSON com recuo de 2 espaços, como os outros arquivos de dados/; listas de números e listas curtas de textos
    ficam em linhas corridas de até LARGURA colunas, para os coeficientes do IGRF não ocuparem uma linha cada."""
    if isinstance(valor, dict):
        return _formatar_objeto(valor, nivel)
    if isinstance(valor, list):
        return _formatar_lista(valor, nivel)
    return json.dumps(valor, ensure_ascii=False)


def _formatar_objeto(valor, nivel):
    """Objeto JSON: uma chave por linha."""
    if not valor:
        return "{}"
    recuo, dentro = "  " * nivel, "  " * (nivel + 1)
    itens = [dentro + json.dumps(k, ensure_ascii=False) + ": " + formatar(v, nivel + 1) for k, v in valor.items()]
    return "{\n" + ",\n".join(itens) + "\n" + recuo + "}"


def _formatar_lista(valor, nivel):
    """Lista JSON: curta numa linha só; de números, em linhas corridas; as outras, um item por linha."""
    if not valor:
        return "[]"
    recuo, dentro = "  " * nivel, "  " * (nivel + 1)
    escalares = all(isinstance(x, (int, float, str)) and not isinstance(x, bool) for x in valor)
    partes = [json.dumps(x, ensure_ascii=False) for x in valor] if escalares else []
    if escalares and len(recuo) + len(", ".join(partes)) + 3 <= LARGURA:
        return "[" + ", ".join(partes) + "]"
    if escalares and all(isinstance(x, (int, float)) for x in valor):
        linhas, atual = [], []
        for parte in partes:
            if atual and len(dentro) + len(", ".join(atual + [parte])) + 1 > LARGURA:
                linhas.append(", ".join(atual))
                atual = []
            atual.append(parte)
        linhas.append(", ".join(atual))
        return "[\n" + ",\n".join(dentro + l for l in linhas) + "\n" + recuo + "]"
    return "[\n" + ",\n".join(dentro + formatar(x, nivel + 1) for x in valor) + "\n" + recuo + "]"


def ler_coeficientes(caminho):
    """Lê igrf14coeffs.txt e devolve (épocas, {época: [valores]}, variação secular) na ordem das linhas do arquivo."""
    linhas = [l.split() for l in pathlib.Path(caminho).read_text(encoding="utf-8").splitlines()]
    cabecalho = next(l for l in linhas if l and l[0] == "g/h")
    epocas = [float(x) for x in cabecalho[3:-1]]
    if cabecalho[-1] != "2025-30":
        raise ValueError("coluna de variação secular inesperada: " + cabecalho[-1])
    dados = [l for l in linhas if l and l[0] in ("g", "h")]
    colunas = {e: [] for e in epocas if e >= PRIMEIRA_EPOCA}
    secular = []
    for l in dados:
        valores = [float(x) for x in l[3:]]
        for i, e in enumerate(epocas):
            if e >= PRIMEIRA_EPOCA:
                colunas[e].append(valores[i])
        secular.append(valores[-1])
    ordem = [[l[0], int(l[1]), int(l[2])] for l in dados]
    esperada = []
    for n in range(1, 14):
        esperada.append(["g", n, 0])
        for m in range(1, n + 1):
            esperada += [["g", n, m], ["h", n, m]]
    if ordem != esperada:
        raise ValueError("ordem dos coeficientes diferente da esperada (g n 0, g n m, h n m...)")
    return sorted(colunas), colunas, secular


def gravar_igrf(caminho_coef):
    """Grava a chave "igrf" de dados/geociencias.json com os coeficientes oficiais."""
    epocas, colunas, secular = ler_coeficientes(caminho_coef)
    dados = json.loads(DADOS.read_text(encoding="utf-8"))
    dados["igrf"] = {
        "modelo": "IGRF-14",
        "fonte": ("IAGA, Working Group V-MOD. International Geomagnetic Reference Field, 14ª geração (IGRF-14). "
                  "Coeficientes de igrf14coeffs.txt; descrição em doi:10.5281/zenodo.14012302"),
        "grau": 13,
        "raio_km": 6371.2,
        "elipsoide": {"nome": "WGS84", "a_km": 6378.137, "b_km": 6356.752314245},
        "_ordem": "Cada lista segue as linhas do arquivo oficial: para n de 1 a 13, g(n,0) e depois g(n,m), h(n,m) "
                  "para m de 1 a n. Valores em nT; a variação secular, em nT/ano, vale de 2025 a 2030.",
        "epocas": [int(e) for e in epocas],
        "coeficientes": [colunas[e] for e in epocas],
        "variacao_secular": secular,
        "valido_de": int(epocas[0]),
        "valido_ate": 2030,
    }
    DADOS.write_text(formatar(dados) + "\n", encoding="utf-8")
    print(f"{DADOS.relative_to(RAIZ)}: IGRF-14 com épocas {int(epocas[0])}-{int(epocas[-1])} e variação secular")


def gravar_oraculo():
    """Valores esperados pelo ppigrf (componentes geodésicas X norte, Y leste, Z para baixo, em nT)."""
    import ppigrf  # pylint: disable=import-outside-toplevel
    casos = []
    for rotulo, lat, lon, alt_m, data in PONTOS:
        quando = datetime.strptime(data, "%Y-%m-%d")
        leste, norte, cima = ppigrf.igrf(lon, lat, alt_m / 1000.0, quando)
        x, y, z = float(norte.item()), float(leste.item()), -float(cima.item())
        h = math.hypot(x, y)
        casos.append({"rotulo": rotulo, "lat": lat, "lon": lon, "altitude_m": alt_m, "data": data,
                      "x": x, "y": y, "z": z, "h": h, "f": math.hypot(h, z),
                      "declinacao": math.degrees(math.atan2(y, x)), "inclinacao": math.degrees(math.atan2(z, h))})
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(formatar({
        "_sobre": "Valores esperados calculados com o pacote ppigrf (IGRF-14), independente do código do app. "
                  "Componentes geodésicas em nT: x para o norte, y para o leste, z para baixo; ângulos em graus.",
        "versao_ppigrf": getattr(ppigrf, "__version__", "2.2.0"),
        "casos": casos}) + "\n", encoding="utf-8")
    print(f"{FIXTURE.relative_to(RAIZ)}: {len(casos)} casos")


def main():
    """Lê os argumentos e grava os dois arquivos."""
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument("--coeficientes", required=True, help="caminho do igrf14coeffs.txt oficial")
    a = p.parse_args()
    gravar_igrf(a.coeficientes)
    gravar_oraculo()


if __name__ == "__main__":
    main()
