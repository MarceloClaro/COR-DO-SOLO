"""Roda o motor real na foto da demonstração e guarda as simulações do erro de cor (Monte Carlo).

Para desenhar as amostras no vídeo, captura os argumentos com que o motor chama o seu Monte Carlo interno
(motor._incerteza) e refaz as simulações com as mesmas funções internas, conferindo que dão a mesma estabilidade.
"""
import json
import pathlib
import sys

SOIL = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(SOIL))  # roda de ferramentas/video; o pacote geomaker_solo fica em SOIL/

from geomaker_solo import classificacao, cor, motor  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo.imagem import abrir_imagem, reduzir  # noqa: E402  # pylint: disable=wrong-import-position


def capturar_incerteza(rgb):
    """Roda o motor e devolve o resultado e os argumentos com que ele chamou o Monte Carlo interno."""
    # pylint: disable=protected-access  # de propósito: o Monte Carlo interno do motor é a fonte das simulações
    capt = {}
    orig = motor._incerteza

    def espiao(*a, **k):
        capt["a"] = a
        return orig(*a, **k)

    motor._incerteza = espiao
    try:
        res = motor.analisar_pixels(rgb, -5.18, -40.68, "seco", "media", horizonte="B", profundidade_cm=80)
    finally:
        motor._incerteza = orig
    return res, capt["a"]


def simular(ctx, grupos, estado, textura, sigma_lab, n):
    """Refaz as simulações do motor (mesma semente): cor Lab do grupo dominante e a classe vencedora em cada uma."""
    # pylint: disable=protected-access  # a mesma função interna que o motor usa em cada simulação
    rng, codigos = motor.Aleatorio(motor.SEMENTE), classificacao.CODIGOS
    sims = []
    for _ in range(n):
        umidas, labs = [], []
        for g in grupos:
            lab = [g["lab"][j] + sigma_lab * rng.normal() for j in range(3)]
            labs.append(lab)
            umidas.append((g["prop"], motor._umida_simulada(cor.munsell_de_lab(lab), estado, textura, rng)))
        p = list(classificacao.probabilidades(ctx, umidas)["p"][:len(codigos)])
        sims.append({"lab": labs[0], "venc": codigos[p.index(max(p))]})
    return sims


def main():
    """Grava dados_mc.json (na pasta atual) com a classificação, a incerteza e as simulações."""
    rgb = reduzir(abrir_imagem(str(SOIL.parent / "imagens" / "solo3.jpg")))
    res, (ctx, grupos, estado, textura, sigma_lab, indice, n) = capturar_incerteza(rgb)
    topo = classificacao.CODIGOS[indice]
    sims = simular(ctx, grupos, estado, textura, sigma_lab, n)
    inc = res["incerteza"]
    assert sum(s["venc"] == topo for s in sims) / len(sims) == inc["estabilidade"], "simulação diferente do motor"
    out = {
        "topo": topo,
        "nome": res["classes"][0]["nome"],
        "prob": res["classes"][0]["prob"],
        "confianca": res["confianca"],
        "classes": [{"codigo": c["codigo"], "nome": c["nome"], "prob": c["prob"]} for c in res["classes"][:5]],
        "incerteza": inc,
        "sigma_lab": sigma_lab,
        "lab0": grupos[0]["lab"],
        "grupos": [
            {"rgb": g["rgb"], "prop": g["prop"], "medida": g["medida"]["notacao"], "umida": g["umida"]["notacao"]}
            for g in res["grupos"]
        ],
        "bioma": res["bioma"]["nome"],
        "sims": sims,
        "versao": res["versao_motor"],
    }
    with open("dados_mc.json", "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, default=float)
    print(topo, out["nome"], round(out["prob"], 3), out["confianca"], inc["estabilidade"], inc["frequencia"][:4],
          inc["prob_intervalo"])
    print([(g["medida"], g["umida"], round(g["prop"], 2)) for g in out["grupos"]], out["bioma"])


if __name__ == "__main__":
    main()
