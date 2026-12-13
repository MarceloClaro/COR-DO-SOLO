"""Linha do tempo: posição de cada fala e de cada cena, a partir das durações da narração."""
import json

import roteiro

FPS = 25
PAUSA_APOS = {"g1": 0.9, "g3": 0.5, "g4": 1.1, "s1": 1.0, "r1": 0.6, "m2": 0.6, "c1": 0.5, "e1": 0.5,
              "f1": 0.5, "k1": 0.7, "k2": 1.3}
LEAD, GAP, TAIL = 0.6, 0.42, 0.8


def montar():
    """Lê duracoes.json e devolve as cenas e as falas com início, fim e posição absoluta (s)."""
    with open("duracoes.json", encoding="utf-8") as fh:
        dur = json.load(fh)
    t, cenas = 0.0, []
    for i, c in enumerate(roteiro.CENAS):
        ini = t
        t += 1.8 if i == 0 else LEAD
        falas = []
        for k, (fid, _, _) in enumerate(c["falas"]):
            d = dur[fid]["seg"]
            falas.append({"id": fid, "ini": round(t - ini, 3), "fim": round(t - ini + d, 3), "abs": round(t, 3),
                          "legenda": dur[fid]["legenda"]})
            t += d
            if k < len(c["falas"]) - 1:
                t += PAUSA_APOS.get(fid, GAP)
        t += 5.0 if i == len(roteiro.CENAS) - 1 else max(TAIL, PAUSA_APOS.get(c["falas"][-1][0], 0))
        cenas.append(
            {"id": c["id"], "capitulo": c["capitulo"], "ini": round(ini, 3), "dur": round(t - ini, 3), "falas": falas}
        )
    return {"fps": FPS, "total": round(t, 3), "cenas": cenas}


def main():
    """Grava timeline.json e mostra o início e a duração de cada cena."""
    tl = montar()
    with open("timeline.json", "w", encoding="utf-8") as fh:
        json.dump(tl, fh, ensure_ascii=False, indent=1)
    for c in tl["cenas"]:
        print(f"{c['ini']:7.2f}  {c['dur']:6.2f}  {c['id']}")
    print("total", tl["total"], "s =", round(tl["total"] / 60, 2), "min")


if __name__ == "__main__":
    main()
