"""Confere a ET0 do app com dois programas independentes, RefET e pyfao56 (docs/PROVAS_ESPEC.md, camada C).

Uso, com refet, pyfao56 e numpy instalados:  python3 ferramentas/conferir_programas.py [--conferir]
Grava dados/programas.json; com --conferir, só compara com o que está gravado. Os três usam a mesma equação (FAO-56)
escrita por pessoas diferentes; a pressão do ar vai pela altitude, porque os dois programas não aceitam a medida.
"""
import datetime
import importlib.metadata
import json
import math
import random
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "dados" / "programas.json"
SERIE = RAIZ / "tests" / "agua" / "power_diario_2026-08-18_12-15.json"
COLUNAS = ("T2M_MAX", "T2M_MIN", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN")
DO_APP = "const A=require('./web/agro.js'),e=JSON.parse(require('fs').readFileSync(0));" \
         "console.log(JSON.stringify(e.map(x=>A.et0Fao56(x).et0)))"


def casos():
    """Os dias completos da série real de Crateús e 400 climas sorteados com semente fixa."""
    lista = []
    dado = json.loads(SERIE.read_text(encoding="utf-8"))
    _, lat, alt = dado["geometry"]["coordinates"]
    param = dado["properties"]["parameter"]
    for dia in sorted(param["T2M_MAX"]):
        v = [param[c].get(dia, -999) for c in COLUNAS]
        if min(v) > -900:
            data = datetime.date(int(dia[:4]), int(dia[4:6]), int(dia[6:]))
            lista.append(dict(zip(("tmax", "tmin", "tdew", "u2", "rs"), v), lat=lat, altitude=alt,
                              dia_ano=data.timetuple().tm_yday, g=0))
    reais = len(lista)
    sorteio = random.Random(20261225)
    for _ in range(400):
        tmin, lat = sorteio.uniform(0, 26), sorteio.uniform(-33, 5)
        dia = sorteio.randint(1, 365)
        topo = 37.6 * (1 + 0.033 * math.cos(2 * math.pi * dia / 365)) * abs(math.cos(math.radians(lat)))
        lista.append({"tmin": tmin, "tmax": tmin + sorteio.uniform(3, 18), "tdew": tmin - sorteio.uniform(0, 8),
                      "u2": sorteio.uniform(0.5, 6), "rs": sorteio.uniform(0.35, 0.6) * topo, "lat": lat,
                      "altitude": sorteio.uniform(0, 1500), "dia_ano": dia, "g": 0})
    return lista, reais


def do_app(lista):
    """ET0 de cada caso no aplicativo (mm/dia)."""
    node = subprocess.run(["node", "-e", DO_APP], input=json.dumps(lista), capture_output=True, text=True, check=True,
                          cwd=RAIZ)
    return json.loads(node.stdout)


def dos_programas(lista):
    """ET0 de cada caso no RefET e no pyfao56 (mm/dia)."""
    import refet  # pylint: disable=import-outside-toplevel,import-error
    from pyfao56 import refet as fao  # pylint: disable=import-outside-toplevel,import-error
    um = [float(refet.Daily(tmin=c["tmin"], tmax=c["tmax"], tdew=c["tdew"], rs=c["rs"], uz=c["u2"], zw=2,
                            elev=c["altitude"], lat=c["lat"], doy=c["dia_ano"], method="asce").eto()[0])
          for c in lista]
    outro = [float(fao.ascedaily("S", c["altitude"], c["lat"], c["dia_ano"], c["rs"], c["tmax"], c["tmin"],
                                 tdew=c["tdew"], wndsp=c["u2"], wndht=2.0)) for c in lista]
    return {"RefET": (importlib.metadata.version("refet"), um),
            "pyfao56": (importlib.metadata.version("pyfao56"), outro)}


def comparar():
    """Número de casos e maior diferença, em mm/dia e em %, de cada programa contra o app."""
    lista, reais = casos()
    app = do_app(lista)
    saida = []
    for nome, (versao, valores) in dos_programas(lista).items():
        dif = [abs(a - b) for a, b in zip(app, valores)]
        saida.append({"programa": nome, "versao": versao, "dias_reais": reais, "climas_sorteados": len(lista) - reais,
                      "maior_diferenca_mm": round(max(dif), 4), "media_mm": round(sum(dif) / len(dif), 5),
                      "maior_diferenca_pct": round(100 * max(d / a for d, a in zip(dif, app)), 3),
                      "media_et0_app": round(sum(app) / len(app), 4),
                      "media_et0_programa": round(sum(valores) / len(valores), 4)})
    return {"_sobre": "ET0 do app contra programas independentes. Gerado por ferramentas/conferir_programas.py.",
            "et0": saida}


if __name__ == "__main__":
    RESULTADO = comparar()
    print(json.dumps(RESULTADO, ensure_ascii=False, indent=1))
    if "--conferir" in sys.argv[1:]:
        if json.loads(SAIDA.read_text(encoding="utf-8")) != RESULTADO:
            sys.exit("dados/programas.json não corresponde ao app: rode sem --conferir")
    else:
        SAIDA.write_text(json.dumps(RESULTADO, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
