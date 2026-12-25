"""Baixa os dados que calibram a ET0 da NASA POWER: estações do INMET e a série da POWER no mesmo ponto.

Uso (da pasta SOIL):  python3 -I ferramentas/baixar_estacoes.py PASTA

Grava em PASTA, sem baixar de novo o que já está lá (cerca de 900 MB; 10 minutos em rede boa):

* inmet/AAAA.zip          dados horários das estações automáticas (https://portal.inmet.gov.br/dadoshistoricos);
* power/CODIGO.npz        série diária da POWER no ponto de cada estação, com os parâmetros que o app usa na ET0;
* normais/VAR.xlsx        normais climatológicas de 1991 a 2020 (https://portal.inmet.gov.br/normais);
* power_normais/CODIGO.json  série mensal da POWER de 1991 a 2020 nas estações das normais.

As duas fontes são públicas e sem login. Quatro pedidos por vez, com pausa crescente depois de uma falha.
"""
import concurrent.futures
import io
import json
import subprocess
import sys
import time
import zipfile
from pathlib import Path
from urllib.parse import quote

import numpy as np
import openpyxl

AGENTE = "GeoMakerSolo/1.8.0 (+https://github.com/MarceloClaro/COR-DO-SOLO)"
INMET = "https://portal.inmet.gov.br/uploads/"
POWER = "https://power.larc.nasa.gov/api/temporal/"
ANOS = range(2020, 2027)
FIM = "20261130"                     # último dia do arquivo de 2026 na data da consulta
DIARIOS = ["T2M_MAX", "T2M_MIN", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "PRECTOTCORR"]
MENSAIS = ["T2M_MAX_AVG", "T2M_MIN_AVG", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "PRECTOTCORR"]
NORMAIS = ["ESTAÇÕES", "TMAX", "TMIN", "TORV", "VENTIN", "INSO", "PEST", "PREC"]


def curl(url, destino=None, limite=600):
    """Baixa uma URL: grava em destino (e só o deixa no lugar se terminou) ou devolve os bytes."""
    comando = ["curl", "-sS", "--fail", "--retry", "3", "--max-time", str(limite), "-A", AGENTE, url]
    if destino is None:
        return subprocess.run(comando, capture_output=True, check=False).stdout
    parcial = destino.with_suffix(".parcial")
    subprocess.run(comando + ["-o", str(parcial)], check=True)
    parcial.rename(destino)
    return b""


def cabecalho(linhas):
    """Cabeçalho do arquivo de uma estação automática: {codigo, nome, uf, lat, lon, alt} (número ausente = None)."""
    campos = [li.strip().split(";") for li in linhas]
    valores = {c[0].split(":")[0].strip().upper()[:4]: c[1].strip() for c in campos if len(c) > 1}

    def numero(chave):
        try:
            return float(valores[chave].replace(",", "."))
        except (KeyError, ValueError):
            return None
    return {"codigo": valores.get("CODI"), "nome": valores.get("ESTA"), "uf": valores.get("UF"),
            "lat": numero("LATI"), "lon": numero("LONG"), "alt": numero("ALTI")}


def estacoes_automaticas(pasta):
    """{código: cabeçalho} de todas as estações dos arquivos anuais; vale o cabeçalho do ano mais recente."""
    achadas = {}
    for arquivo in sorted(pasta.glob("*.zip")):
        with zipfile.ZipFile(arquivo) as pacote:
            for nome in pacote.namelist():
                if nome.upper().endswith(".CSV"):
                    with pacote.open(nome) as f:
                        est = cabecalho([f.readline().decode("latin-1") for _ in range(8)])
                    if est["codigo"] and est["lat"] is not None and est["lon"] is not None:
                        achadas[est["codigo"]] = est
    return achadas


def estacoes_convencionais(planilha):
    """{código: (lat, lon)} da planilha de estações das normais."""
    livro = openpyxl.load_workbook(io.BytesIO(planilha.read_bytes()), read_only=True, data_only=True)
    linhas = livro[livro.sheetnames[0]].iter_rows(min_row=4, values_only=True)
    return {li[1]: (li[4], li[5]) for li in linhas if isinstance(li[1], int)}


def pedir_power(url):
    """Resposta da POWER em JSON, com cinco tentativas."""
    for tentativa in range(5):
        try:
            resposta = json.loads(curl(url, limite=120))
            if "properties" in resposta:
                return resposta
        except ValueError:
            pass
        time.sleep(2 ** tentativa)
    return None


def serie_diaria(tarefa):
    """Série diária da POWER no ponto da estação, em hora solar local, como o app pede."""
    destino, lat, lon = tarefa
    if destino.exists():
        return True
    r = pedir_power(f"{POWER}daily/point?parameters={','.join(DIARIOS)}&community=AG&longitude={lon:.4f}"
                    f"&latitude={lat:.4f}&start={ANOS[0]}0101&end={FIM}&format=JSON&time-standard=LST")
    if r is None:
        return False
    par = r["properties"]["parameter"]
    datas = sorted(par[DIARIOS[0]])
    valores = np.array([[par[p][d] for d in datas] for p in DIARIOS], dtype="float32")
    valores[valores < -900] = np.nan
    np.savez_compressed(destino, datas=np.array(datas), valores=valores, alt=r["geometry"]["coordinates"][2])
    return True


def serie_mensal(tarefa):
    """Série mensal da POWER de 1991 a 2020 no ponto da estação das normais."""
    destino, lat, lon = tarefa
    if destino.exists():
        return True
    r = pedir_power(f"{POWER}monthly/point?parameters={','.join(MENSAIS)}&community=AG&longitude={lon:.4f}"
                    f"&latitude={lat:.4f}&start=1991&end=2020&format=JSON")
    if r is None:
        return False
    destino.write_text(json.dumps(r), encoding="utf-8")
    return True


def em_paralelo(funcao, tarefas):
    """Quatro pedidos por vez; devolve quantos deram certo."""
    with concurrent.futures.ThreadPoolExecutor(4) as fila:
        return sum(fila.map(funcao, tarefas))


def main():
    """Baixa as quatro partes em ordem."""
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    pasta = Path(sys.argv[1])
    for nome in ("inmet", "power", "normais", "power_normais"):
        (pasta / nome).mkdir(parents=True, exist_ok=True)
    anuais = [(ano, pasta / "inmet" / f"{ano}.zip") for ano in ANOS]
    em_paralelo(lambda t: t[1].exists() or curl(f"{INMET}dadoshistoricos/{t[0]}.zip", t[1]) == b"", anuais)
    planilhas = [(v, pasta / "normais" / f"{v}.xlsx") for v in NORMAIS]
    em_paralelo(lambda t: t[1].exists() or curl(f"{INMET}normais/Normal-Climatologica-{quote(t[0])}.xlsx", t[1]) == b"",
                planilhas)
    automaticas = estacoes_automaticas(pasta / "inmet")
    ok = em_paralelo(serie_diaria, [(pasta / "power" / f"{c}.npz", e["lat"], e["lon"]) for c, e in automaticas.items()])
    print(f"estações automáticas: {len(automaticas)}; séries diárias da POWER: {ok}")
    antigas = estacoes_convencionais(pasta / "normais" / "ESTAÇÕES.xlsx")
    ok = em_paralelo(serie_mensal, [(pasta / "power_normais" / f"{c}.json", *p) for c, p in antigas.items()])
    print(f"estações das normais: {len(antigas)}; séries mensais da POWER: {ok}")


if __name__ == "__main__":
    main()
