"""Gera dados/munsell_fichas.json: as fichas da carta de solos Munsell em sRGB.

Usa os dados de renotação Munsell (colour-science) para converter cada ficha
(iluminante C) para sRGB (D65). Só precisa ser executado de novo se a lista de
fichas mudar; o JSON gerado é versionado e usado pelo app e pelo APK.

    pip install colour-science
    python ferramentas/gerar_tabela_munsell.py
"""
import json
import pathlib
import warnings

import numpy as np

warnings.filterwarnings("ignore")  # o colour-science avisa muito ao importar e nas conversões
import colour  # noqa: E402  # pylint: disable=wrong-import-position

RAIZ = pathlib.Path(__file__).resolve().parents[1]
SAIDA = RAIZ / "dados" / "munsell_fichas.json"

# Páginas da carta de solos: matiz -> posição numérica (10R = 0 ... 5Y = 15)
PAGINAS = {"10R": 0.0, "2.5YR": 2.5, "5YR": 5.0, "7.5YR": 7.5,
           "10YR": 10.0, "2.5Y": 12.5, "5Y": 15.0}
VALORES = [2, 2.5, 3, 4, 5, 6, 7, 8]
CROMAS = [1, 2, 3, 4, 6, 8]
# Páginas GLEY (solos gleizados): matizes esverdeados/azulados de croma baixo
GLEY = {"10Y": [1, 2], "5GY": [1, 2], "10GY": [1], "5G": [1, 2], "10G": [1],
        "5BG": [1], "10BG": [1], "5B": [1], "10B": [1], "5PB": [1]}
VALORES_GLEY = [2.5, 3, 4, 5, 6, 7, 8]

ILUM_C = colour.CCS_ILLUMINANTS["CIE 1931 2 Degree Standard Observer"]["C"]


def fmt(x):
    """Número como na notação Munsell: 2 em vez de 2.0, mas 2.5 como está."""
    return str(int(x)) if float(x).is_integer() else str(x)


def para_rgb(notacao):
    """sRGB de 8 bits da ficha (iluminante C adaptado a D65 por Bradford) e se ela sai do gamut."""
    xyY = colour.munsell_colour_to_xyY(notacao)
    XYZ = colour.xyY_to_XYZ(xyY)
    rgb = colour.XYZ_to_sRGB(XYZ, illuminant=ILUM_C,
                             chromatic_adaptation_transform="Bradford")
    fora = bool(np.any(rgb < -0.002) or np.any(rgb > 1.002))
    rgb8 = [int(round(float(v) * 255)) for v in np.clip(rgb, 0, 1)]
    return rgb8, fora


def main():
    """Converte todas as fichas da carta de solos e grava as que cabem no gamut sRGB."""
    fichas = []

    def add(notacao, pagina, h, v, c):
        try:
            rgb, fora = para_rgb(notacao)
        except ValueError:
            return  # ficha fora do domínio dos dados de renotação
        fichas.append({"n": notacao, "pg": pagina, "h": h, "v": v, "c": c,
                       "rgb": rgb, "fora": fora})

    for pg, h in PAGINAS.items():
        for v in VALORES:
            for c in CROMAS:
                add(f"{pg} {fmt(v)}/{c}", pg, h, v, c)
    for v in VALORES_GLEY:
        add(f"N{fmt(v)}", "GLEY", None, v, 0)
        for pg, cromas in GLEY.items():
            for c in cromas:
                add(f"{pg} {fmt(v)}/{c}", "GLEY", None, v, c)

    # Remove fichas que saem do gamut sRGB: não são reproduzíveis numa foto
    validas = [f for f in fichas if not f["fora"]]
    for f in validas:
        del f["fora"]
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(validas, ensure_ascii=False, separators=(",", ":")),
                     encoding="utf-8")
    print(f"{len(validas)} fichas válidas ({len(fichas) - len(validas)} fora do gamut) -> {SAIDA}")


if __name__ == "__main__":
    main()
