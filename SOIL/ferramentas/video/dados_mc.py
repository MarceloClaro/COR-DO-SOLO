"""Roda o motor real na foto da demonstração e guarda as 100 simulações de Monte Carlo."""
import json, pathlib, sys
SOIL = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(SOIL))
from geomaker_solo import motor, cor
from geomaker_solo.dados import CLASSES
from geomaker_solo.imagem import abrir_imagem, reduzir

capt = {}
orig = motor._incerteza
def espiao(*a, **k):
    capt["a"], capt["k"] = a, k
    return orig(*a, **k)
motor._incerteza = espiao
rgb = reduzir(abrir_imagem(str(SOIL.parent / "imagens" / "solo3.jpg")))
res = motor.analisar_pixels(rgb, -5.18, -40.68, "seco", "media", horizonte="B", profundidade_cm=80)
grupos, estado, textura, prioris, mosqueado, modelo_probs, peso_modelo, sigma, sigma_lab, topo = capt["a"]
rng = motor.Aleatorio(motor.SEMENTE)
sims = []
for _ in range(motor.N_SIMULACOES):
    gu, labs = [], []
    for g in grupos:
        lab = [g["lab"][j] + sigma_lab * rng.normal() for j in range(3)]
        labs.append(lab)
        gu.append((g["prop"], motor._umida_hvc(cor.munsell_de_lab(lab), estado, textura)))
    pts = motor._pontuar(gu, textura, prioris, mosqueado, modelo_probs, peso_modelo, sigma)
    venc = max(pts, key=lambda c: (pts[c], -list(CLASSES).index(c)))
    sims.append({"lab": labs[0], "venc": venc})
inc = res["incerteza"]
assert sum(s["venc"] == topo for s in sims) / len(sims) == inc["estabilidade"], "simulação diferente do motor"
out = {"topo": topo, "nome": res["classes"][0]["nome"], "prob": res["classes"][0]["prob"], "confianca": res["confianca"],
       "classes": [{"codigo": c["codigo"], "nome": c["nome"], "prob": c["prob"]} for c in res["classes"][:5]],
       "incerteza": inc, "sigma_lab": sigma_lab, "lab0": grupos[0]["lab"],
       "grupos": [{"rgb": g["rgb"], "prop": g["prop"], "medida": g["medida"]["notacao"], "umida": g["umida"]["notacao"]} for g in res["grupos"]],
       "bioma": res["bioma"]["nome"], "sims": sims, "versao": res["versao_motor"]}
json.dump(out, open("dados_mc.json", "w"), ensure_ascii=False, default=float)
print(topo, out["nome"], round(out["prob"], 3), out["confianca"], inc["estabilidade"], inc["frequencia"][:4], inc["prob_intervalo"])
print([ (g["medida"], g["umida"], round(g["prop"],2)) for g in out["grupos"]], out["bioma"])
