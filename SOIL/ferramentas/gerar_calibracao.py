"""Gera dados/calibracao.json: cor conhecida da folha branca, cartela de 24 cores e limites da calibração.

    pip install colour-science
    python ferramentas/gerar_calibracao.py

As cores publicadas estão em D50 (folha: bvdm, MediaStandard Print 2018; cartela: X-Rite, 2016, pela biblioteca
colour-science). O app trabalha em sRGB, com branco D65; a passagem usa a adaptação cromática de Bradford.
A origem de cada limite está em docs/CALIBRACAO_ESPEC.md.
"""
import json
import pathlib
import sys

import colour
import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ))

from geomaker_solo.cor import rgb_para_lab  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo.dados import FICHAS  # noqa: E402  # pylint: disable=wrong-import-position

D50 = np.array([0.34570291, 0.3585386])       # branco D50 (CIE 1931, 2 graus) usado nos dados publicados
BRANCO_APP = np.array([0.95047, 1.0, 1.08883])
LONGE_DO_SOLO = 20                            # ΔE até a ficha de solo mais próxima para a cor entrar no ajuste
NOMES = ["pele escura", "pele clara", "azul-céu", "folhagem", "flor azul", "verde-azulado", "laranja", "azul-arroxeado",
         "vermelho moderado", "roxo", "verde-amarelo", "amarelo-alaranjado", "azul", "verde", "vermelho", "amarelo",
         "magenta", "ciano", "branco 9,5", "cinza 8", "cinza 6,5", "cinza 5", "cinza 3,5", "preto 2"]


def para_o_app(lab_d50):
    """CIELAB em D50 -> CIELAB no branco do app (D65), por Bradford."""
    xyz = colour.Lab_to_XYZ(np.array(lab_d50, float), D50)
    xyz = colour.chromatic_adaptation(xyz, colour.xy_to_XYZ(D50), BRANCO_APP, method="Von Kries", transform="Bradford")
    return [round(float(v), 2) for v in colour.XYZ_to_Lab(xyz, colour.XYZ_to_xy(BRANCO_APP))]


def cartela():
    """As 24 cores da ColorChecker Classic, na ordem das linhas, com o uso no ajuste para solos."""
    dados = colour.CCS_COLOURCHECKERS["ColorChecker24 - After November 2014"]
    fichas = rgb_para_lab(np.array([f["rgb"] for f in FICHAS], float))
    saida = []
    for i, (nome, xyy) in enumerate(zip(NOMES, dados.data.values())):
        lab_d50 = [round(float(v), 2) for v in colour.XYZ_to_Lab(colour.xyY_to_XYZ(xyy), dados.illuminant)]
        lab = para_o_app(lab_d50)
        distancia = float(np.sqrt(((fichas - np.array(lab)) ** 2).sum(1)).min())
        saida.append({"nome": nome, "lab_d50": lab_d50, "lab": lab, "usar": i >= 18 or distancia <= LONGE_DO_SOLO})
    return saida


def folha(rotulo, lab_d50, condicao):
    """Uma condição de luz da folha branca."""
    return {"rotulo": rotulo, "lab_d50": lab_d50, "lab": para_o_app(lab_d50), "condicao": condicao}


# O que a pessoa lê quando a foto da folha não serve ou serve com ressalva ({} recebe o número medido).
TEXTOS = {
    "estourada": "A folha saiu clara demais: {} dos pontos bateram no limite da câmera. Vá para a sombra ou toque na "
                 "folha na tela da câmera antes de fotografar.",
    "escura": "A folha saiu escura demais. Fotografe em um lugar mais claro, sem flash.",
    "sombra": "Um lado da folha recebe {} mais luz que o outro. Tire a sombra (sua ou do celular) e refaça a foto.",
    "cor": "Isto não parece uma folha branca. Use uma folha de sulfite limpa, sem brilho, ocupando a foto toda.",
    "luz_desigual": "A luz varia {} de um lado para o outro da folha. Dá para usar, mas luz pareja mede melhor.",
    "ganho_limite": "A luz do lugar é colorida demais para corrigir por completo. Prefira a luz do dia.",
    # ponto da folha escolhido com o dedo ou informado na planilha do lote
    "ponto_fora": "A posição da folha branca vai de 0 a 1: 0 é a borda esquerda ou de cima, e 1, a direita ou de "
                  "baixo.",
    "ponto_escuro": "O ponto escolhido é escuro demais para ser a folha branca.",
    "ponto_estourado": "A folha saiu clara demais neste ponto, e a cor dela não pode ser medida. Escolha outra parte "
                       "da folha ou refaça a foto mais escura.",
}


def main():
    """Grava dados/calibracao.json."""
    saida = {
        "_sobre": "Gerado por ferramentas/gerar_calibracao.py; não editar. A origem de cada número está em "
                  "docs/CALIBRACAO_ESPEC.md.",
        "versao": "1.0.0",
        "folha": {
            "padrao": "ar_livre",
            "ar_livre": folha("ao ar livre", [94, 2, -10], "M1: D50 com ultravioleta, 2°, fundo branco"),
            "interior": folha("em local fechado", [95, 0, -2], "M0: D50 com pouco ultravioleta, 2°"),
            "papel": "papel de escritório branco, não revestido e sem pasta mecânica (tipo sulfite)"},
        "erro": {"papel": 4.0, "sem_papel": 7.5, "minimo": 2.35},
        "ganho": {"min": 0.5, "max": 5.0},
        "limites": {"L_min": 55, "croma_max": 25, "nivel_estouro": 250, "fracao_estouro": 0.02, "uniforme": 1.1,
                    "uniforme_max": 1.25, "ev_ar_livre": 10, "mudanca_branco": 0.5, "delta_folha": 0.5},
        "busca": {"divisoes": 27, "L_min": 60, "croma_max": 20, "desvio_max": 2.5, "vizinho": 6, "blocos_min": 3,
                  "area_max": 0.85},
        "ajuste": {"reta_min": 6, "reta_faixa_L": 20, "afim_min": 12, "fotos_min": 3, "variancia_min": 4},
        "textos": TEXTOS,
        "cartela24": {"nome": "ColorChecker Classic, 24 cores (edição a partir de novembro de 2014)", "linhas": 4,
                      "colunas": 6, "cores": cartela()},
    }
    texto = json.dumps(saida, ensure_ascii=False, indent=1, allow_nan=False)
    (RAIZ / "dados" / "calibracao.json").write_text(texto + "\n", encoding="utf-8")
    print("dados/calibracao.json:", sum(c["usar"] for c in saida["cartela24"]["cores"]), "cores da cartela no ajuste")


if __name__ == "__main__":
    main()
