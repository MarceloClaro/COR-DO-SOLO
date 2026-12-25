"""Oráculo independente da água no solo (versão 1.8.0).

Recalcula, a partir das fixtures da NASA POWER em tests/agua/, os valores que os testes do GeoAgua conferem. Não importa
geomaker_solo.agua: o balanço em faixa sai por força bruta (grade densa de estados propagada dia a dia, sem as dobras
que o módulo usa), a correlação sai do scipy.stats.spearmanr e o percentil de ano seco do numpy (método "weibull").
Usa de geomaker_solo.agro só o que a 1.7.0 já validou contra fontes publicadas: et0_fao56, zarc_ad, clima_power e
et0_mensal.

Uso (da pasta SOIL):  python3 -I tests/oraculo_agua.py   →  grava tests/agua/oraculo.json
"""
import datetime
import json
import math
import sys
from pathlib import Path

import numpy as np
from scipy import stats

SOIL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SOIL))
from geomaker_solo import agro  # noqa: E402  pylint: disable=wrong-import-position

FIX = SOIL / "tests" / "agua"
N = 20001          # pontos da grade de estados
NC = 201           # valores de ET0 testados nos dias sem ET0
FOLGA = 1e-9

# Caso de teste: milho, fase intermediária, solo 40/40/20 (franco), classe PV (sem restrição à profundidade das raízes).
# As duas zonas do milho têm a mesma Zr; a zona funda, de 1,7 m, confere o balanço em faixa com outra TAW.
KC_MID, H_MILHO, P_MILHO, ZR_MILHO, ZR_FUNDA = 1.20, 3.0, 0.50, (0.60, 0.60), 1.7
GRAN = (40, 40, 20)
TEW, REW, KCB, KC_MAX, FEW = 19.0, 9.0, 0.15, 1.2, 1.0     # Tabela 7.5, linha Loam (pontos médios), solo exposto
COD_CRATEUS = 2304103


def e0(t):
    """Pressão de saturação do vapor (kPa), Eq. 11 do FAO-56."""
    return 0.6108 * math.exp(17.27 * t / (t + 237.3))


def ler_diario():
    """Série diária da fixture: datas, ponto, fontes e um vetor por parâmetro (−999 vira None)."""
    r = json.loads((FIX / "power_diario_2026-08-18_12-15.json").read_text(encoding="utf-8"))
    par = r["properties"]["parameter"]
    fill = r["header"]["fill_value"]
    chaves = sorted(par["PRECTOTCORR"])
    lon, lat, alt = r["geometry"]["coordinates"]

    def serie(k):
        return [None if par[k][d] == fill else float(par[k][d]) for d in chaves]
    datas = [f"{d[:4]}-{d[4:6]}-{d[6:]}" for d in chaves]
    return {"datas": datas, "lat": lat, "lon": lon, "alt": alt, "fontes": r["header"]["sources"],
            **{k: serie(k) for k in par}}


def et0_serie(d):
    """ET0 FAO-56 de cada dia (None quando falta alguma entrada ou Tmín > Tmáx)."""
    dias = []
    for i, data in enumerate(d["datas"]):
        v = {k: d[k][i] for k in ("T2M_MAX", "T2M_MIN", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS")}
        if any(x is None for x in v.values()) or v["T2M_MIN"] > v["T2M_MAX"]:
            dias.append(None)
            continue
        doy = datetime.date.fromisoformat(data).timetuple().tm_yday
        r = agro.et0_fao56({"tmax": v["T2M_MAX"], "tmin": v["T2M_MIN"], "tdew": v["T2MDEW"], "u2": v["WS2M"],
                            "rs": v["ALLSKY_SFC_SW_DWN"], "lat": d["lat"], "dia_ano": doy, "altitude": d["alt"],
                            "pressao_kpa": v["PS"], "g": 0})
        rad = 0.408 * r["delta"] * (r["rn"] - r["g"]) / (r["delta"] + r["gama"] * (1 + 0.34 * v["WS2M"]))
        dias.append({"et0": r["et0"], "frac_rad": rad / r["et0"], "rs_rso": v["ALLSKY_SFC_SW_DWN"] / r["rso"]})
    return dias


def media(xs):
    """Média dos valores presentes, ou None sem nenhum."""
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else None


def kc_eq62(kc, h, u2, rh):
    """Kc ajustado ao clima pela Eq. 6.16 do FAO-56 (2025), com u2 e RHmin nos limites da equação."""
    u = min(max(u2, 1.0), 6.0)
    r = min(max(rh, 20.0), 80.0)
    return kc + (0.04 * (u - 2) - 0.004 * (r - 45)) * (h / 3) ** 0.3


def p_ajustado(p_tab, fator, etc):
    """Fração p da Tabela 8.2 ajustada à ETc e à textura, limitada a 0,1–0,8."""
    return min(max(p_tab * fator + 0.04 * (5 - etc), 0.1), 0.8)


def passo_raiz(d1, c, taw, p):
    """Estado no fim do dia (vetor), a partir do estado depois da chuva."""
    raw = p * taw
    ks = np.where(d1 <= raw, 1.0, (taw - d1) / ((1 - p) * taw))
    return np.minimum(taw, d1 + c * ks)


def faixa_bruta(chuva, et0, taw, passo, kc, et0_max):
    """Propaga uma grade densa de estados; nos dias sem ET0 testa NC valores de 0 à maior ET0 da série."""
    estados = np.linspace(0.0, taw, N)
    saida = []
    for p_dia, e_dia in zip(chuva, et0):
        d1 = np.linspace(0.0, estados.max(), N) if p_dia is None else np.maximum(estados - p_dia, 0.0)
        if e_dia is None:
            fins = np.concatenate([passo(d1, kc * e) for e in np.linspace(0.0, et0_max, NC)])
            perdas = np.concatenate([passo(d1, kc * e) - d1 for e in np.linspace(0.0, et0_max, NC)])
        else:
            fins = passo(d1, kc * e_dia)
            perdas = fins - d1
        lo, hi = float(fins.min()), float(fins.max())
        saida.append({"lo": lo, "hi": hi, "eta": [float(perdas.min()), float(perdas.max())],
                      "convergiu": hi - lo <= 0.05 * taw + FOLGA})
        estados = np.linspace(lo, hi, N)
    return saida


def balanco_irrigado(datas, chuva, et0, kc, taw):
    """Manejo por balanço no trecho mais recente com 7 dias ou mais seguidos de ET0 e chuva (regra C8)."""
    fim, inicio = None, None
    i = len(datas) - 1
    while i >= 0:
        if chuva[i] is not None and et0[i] is not None:
            j = i
            while j - 1 >= 0 and chuva[j - 1] is not None and et0[j - 1] is not None:
                j -= 1
            if i - j + 1 >= 7:
                inicio, fim = j, i
                break
            i = j - 1
        else:
            i -= 1
    d, eventos, perc, etc_t, eta_t, chuva_t = 0.0, [], 0.0, 0.0, 0.0, 0.0
    for k in range(inicio, fim + 1):
        c = kc * et0[k]
        raw = p_ajustado(P_MILHO, 1.0, c) * taw
        d1 = d - chuva[k]
        if d1 >= raw:
            eventos.append({"data": datas[k], "indice": k, "lamina": d1})
            d1 = 0.0
        elif d1 < 0:
            perc += -d1
            d1 = 0.0
        eta = min(c, taw - d1)
        d = d1 + eta
        etc_t += c
        eta_t += eta
        chuva_t += chuva[k]
    total = sum(e["lamina"] for e in eventos)
    intervalos = [b["indice"] - a["indice"] for a, b in zip(eventos, eventos[1:])]
    return {"inicio": datas[inicio], "fim": datas[fim], "dias": fim - inicio + 1, "n": len(eventos),
            "eventos": [{"data": e["data"], "lamina": e["lamina"]} for e in eventos], "total_liquido": total,
            "lamina_media": total / len(eventos) if eventos else None,
            "intervalo_medio": sum(intervalos) / len(intervalos) if intervalos else None,
            "total_etc": etc_t, "total_eta": eta_t, "total_chuva": chuva_t, "percolacao": perc}


def passo_superficie(e_dia):
    """Um dia da evaporação do solo exposto (Eq. 7.3 a 7.10) para uma grade de estados."""
    def f(d1, _c=None):
        kr = np.where(d1 <= REW, 1.0, (TEW - d1) / (TEW - REW))
        ke = np.minimum(kr * (KC_MAX - KCB), FEW * KC_MAX)
        return np.minimum(TEW, d1 + ke * e_dia)
    return f


def faixa_superficie(chuva, et0, et0_max):
    """Faixa da depleção da camada evaporante por força bruta na grade."""
    estados = np.linspace(0.0, TEW, N)
    saida = []
    for p_dia, e_dia in zip(chuva, et0):
        d1 = np.linspace(0.0, estados.max(), N) if p_dia is None else np.maximum(estados - p_dia, 0.0)
        valores = [e_dia] if e_dia is not None else list(np.linspace(0.0, et0_max, NC))
        fins = np.concatenate([passo_superficie(e)(d1) for e in valores])
        perdas = np.concatenate([passo_superficie(e)(d1) - d1 for e in valores])
        lo, hi = float(fins.min()), float(fins.max())
        saida.append({"lo": lo, "hi": hi, "e": [float(perdas.min()), float(perdas.max())],
                      "convergiu": hi - lo <= 0.05 * TEW + FOLGA})
        estados = np.linspace(lo, hi, N)
    return saida


def emenda(d):
    """Primeiro dia de mês mais recente com salto de umidade e sem chuva (emenda MERRA-2/GEOS-IT)."""
    if not ("MERRA2" in d["fontes"] and "GEOSIT" in d["fontes"]):
        return None
    for i in range(len(d["datas"]) - 1, 0, -1):
        if d["datas"][i][8:] != "01":
            continue
        a, b = d["GWETPROF"], d["GWETROOT"]
        if None in (a[i], a[i - 1], b[i], b[i - 1], d["PRECTOTCORR"][i], d["PRECTOTCORR"][i - 1]):
            continue
        delta = max(abs(a[i] - a[i - 1]), abs(b[i] - b[i - 1]))
        if delta >= 0.03 - FOLGA and d["PRECTOTCORR"][i] < 1 and d["PRECTOTCORR"][i - 1] < 1:
            return {"indice": i, "data": d["datas"][i], "delta": delta}
    return None


def concordancia(x, y, ok, trechos):
    """Spearman (scipy) no trecho com mais pares; empate fica com o mais recente."""
    melhor = None
    for t in trechos:
        idx = [i for i in range(t[0], t[1] + 1) if ok[i] and x[i] is not None]
        if melhor is None or len(idx) >= len(melhor[1]):
            melhor = (t, idx)
    t, idx = melhor
    if len(idx) < 10:
        return {"calculada": False, "n": len(idx)}
    rho = stats.spearmanr([x[i] for i in idx], [y[i] for i in idx]).statistic
    return {"calculada": True, "rho": float(rho), "n": len(idx), "trecho": list(t)}


def dias_no_mes(ano, mes):
    """Dias do mês no calendário gregoriano."""
    return (datetime.date(ano + (mes == 12), mes % 12 + 1, 1) - datetime.date(ano, mes, 1)).days


def plano(taw_irr):
    """Plano mensal de ano seco (percentil 20 de Weibull) com as normais da fixture."""
    r = json.loads((FIX / "power_mensal_2001_2025.json").read_text(encoding="utf-8"))
    clima = agro.clima_power(r)
    et0m = agro.et0_mensal(clima)
    serie = r["properties"]["parameter"]["PRECTOTCORR"]
    anos = sorted({int(k[:4]) for k in serie})
    meses = []
    for i in range(12):
        m = clima["meses"][i]
        rh = min(100.0, 100 * e0(m["tdew"]) / e0(m["tmax"]))
        kc = kc_eq62(KC_MID, H_MILHO, m["u2"], rh)
        etc_dia = kc * et0m["meses"][i]["et0_mm_dia"]
        etc_mm = etc_dia * agro.DIAS_MES[i]
        totais = [serie[f"{a}{i + 1:02d}"] * dias_no_mes(a, i + 1) for a in anos]
        p80 = float(np.percentile(totais, 20, method="weibull"))
        nec = max(0.0, etc_mm - p80)
        raw = p_ajustado(P_MILHO, 1.0, etc_dia) * taw_irr
        meses.append({"mes": i + 1, "kc": kc, "rhmin": rh, "et0_mm": et0m["meses"][i]["et0_mm"], "etc_mm": etc_mm,
                      "chuva_normal": m["chuva_mm"], "p80": p80, "necessidade": nec,
                      "lamina": raw if nec > 0 else None, "intervalo": raw / etc_dia if nec > 0 else None,
                      "lixiviacao_natural": m["chuva_mm"] > etc_mm})
    critico = max(range(12), key=lambda k: (meses[k]["necessidade"], -k))
    return {"anos": [anos[0], anos[-1]], "meses": meses, "mes_critico": critico + 1,
            "total_liquido": sum(m["necessidade"] for m in meses),
            "meses_lixiviacao": [m["mes"] for m in meses if m["lixiviacao_natural"]],
            "chuva_anual": et0m["total_chuva_mm"], "et0_anual": et0m["total_et0_mm"]}


def main():
    """Recalcula tudo e grava tests/agua/oraculo.json."""
    d = ler_diario()
    n = len(d["datas"])
    dias = et0_serie(d)
    et0 = [x["et0"] if x else None for x in dias]
    chuva = d["PRECTOTCORR"]
    et0_max = max(e for e in et0 if e is not None)
    u2m = media(d["WS2M"])
    rhs = [min(100.0, 100 * e0(td) / e0(tx)) if tx is not None and td is not None else None
           for tx, td in zip(d["T2M_MAX"], d["T2MDEW"])]
    rhm = media(rhs)
    kc = kc_eq62(KC_MID, H_MILHO, u2m, rhm)
    ad = agro.zarc_ad(*GRAN)["ad"]
    taw_irr, taw_seq, taw_funda = 100 * ad * ZR_MILHO[0], 100 * ad * ZR_MILHO[1], 100 * ad * ZR_FUNDA

    def passo_para(taw):
        return lambda d1, c: passo_raiz(d1, c, taw, p_ajustado(P_MILHO, 1.0, c))
    seq = faixa_bruta(chuva, et0, taw_seq, passo_para(taw_seq), kc, et0_max)
    irr = faixa_bruta(chuva, et0, taw_irr, passo_para(taw_irr), kc, et0_max)
    funda = faixa_bruta(chuva, et0, taw_funda, passo_para(taw_funda), kc, et0_max)

    ult = [e for e in et0[n - 7:] if e is not None]
    etc_ref = kc * sum(ult) / len(ult)
    raw_ref = p_ajustado(P_MILHO, 1.0, etc_ref) * taw_irr
    lo, hi = irr[-1]["lo"], irr[-1]["hi"]
    acao = "irrigar" if lo >= raw_ref else ("aguardar" if hi < raw_ref else "medir")

    sup = faixa_superficie(chuva, et0, et0_max)
    em = emenda(d)
    trechos = [(0, em["indice"] - 1), (em["indice"], n - 1)] if em else [(0, n - 1)]
    evland = []
    for a, b in trechos:
        vals = [v for v in d["EVLAND"][a:b + 1] if v is not None]
        conv = [i for i in range(a, b + 1) if seq[i]["convergiu"] and d["EVLAND"][i] is not None]
        evland.append({"inicio": d["datas"][a], "fim": d["datas"][b], "dias": len(vals), "total": sum(vals),
                       "media": sum(vals) / len(vals),
                       "comparacao": {"dias": len(conv), "evland": sum(d["EVLAND"][i] for i in conv),
                                      "eta_seq": [sum(seq[i]["eta"][0] for i in conv),
                                                  sum(seq[i]["eta"][1] for i in conv)]}})
    raiz = concordancia(d["GWETROOT"], [1 - (x["lo"] + x["hi"]) / 2 / taw_seq for x in seq],
                        [x["convergiu"] for x in seq], trechos)
    topo = concordancia(d["GWETTOP"], [1 - (x["lo"] + x["hi"]) / 2 / TEW for x in sup],
                        [x["convergiu"] for x in sup], trechos)
    misturado = None
    idx = [i for i in range(n) if seq[i]["convergiu"]]
    if len(idx) >= 10:
        misturado = float(stats.spearmanr([d["GWETROOT"][i] for i in idx],
                                          [1 - (seq[i]["lo"] + seq[i]["hi"]) / 2 / taw_seq for i in idx]).statistic)
    bases = json.loads((SOIL / "dados" / "bases_agro.json").read_text(encoding="utf-8"))
    alvo = 1.7 + 10 / 12
    lr = 1.2 / (5 * alvo - 1.2)
    saida = {
        "_sobre": "Gerado por tests/oraculo_agua.py (independente de geomaker_solo.agua). Não edite à mão.",
        "caso": {"cultura": "Milho", "fase": "intermediaria", "granulometria_pct": list(GRAN), "classe": "PV",
                 "ad": ad, "taw_irr": taw_irr, "taw_seq": taw_seq, "taw_funda": taw_funda, "tew": TEW, "rew": REW},
        "et0": {"dias": n, "com_et0": sum(e is not None for e in et0),
                "lacunas": [d["datas"][i] for i in range(n) if et0[i] is None],
                "total": sum(e for e in et0 if e is not None), "media": media(et0), "maxima": et0_max,
                "frac_rad_media": media([x["frac_rad"] if x else None for x in dias]),
                "rs_rso_media": media([x["rs_rso"] if x else None for x in dias]),
                "chuva_total": sum(c for c in chuva if c is not None), "u2_media": u2m, "rhmin_media": rhm,
                "primeiro": et0[0], "ultimo_com_valor": [e for e in et0 if e is not None][-1]},
        "kc": kc,
        "sequeiro": {"final": [seq[-1]["lo"], seq[-1]["hi"]], "convergidos": sum(x["convergiu"] for x in seq),
                     "primeiro_convergido": next(d["datas"][i] for i in range(n) if seq[i]["convergiu"]),
                     "dias": [[x["lo"], x["hi"]] for x in seq]},
        "funda": {"final": [funda[-1]["lo"], funda[-1]["hi"]], "convergidos": sum(x["convergiu"] for x in funda),
                  "primeiro_convergido": next(d["datas"][i] for i in range(n) if funda[i]["convergiu"]),
                  "dias": [[x["lo"], x["hi"]] for x in funda]},
        "irrigacao": {"final": [lo, hi], "convergidos": sum(x["convergiu"] for x in irr),
                      "dias": [[x["lo"], x["hi"]] for x in irr], "eta": [x["eta"] for x in irr]},
        "decisao": {"acao": acao, "etc_ref": etc_ref, "raw_ref": raw_ref},
        "manejo": balanco_irrigado(d["datas"], chuva, et0, kc, taw_irr),
        "evaporacao": {"final": [sup[-1]["lo"], sup[-1]["hi"]],
                       "total": [sum(x["e"][0] for x in sup), sum(x["e"][1] for x in sup)],
                       "ultimos7": [sum(x["e"][0] for x in sup[-7:]), sum(x["e"][1] for x in sup[-7:])],
                       "dias": [[x["lo"], x["hi"]] for x in sup]},
        "emenda": em,
        "evland": evland,
        "concordancia": {"raiz": raiz, "superficie": topo, "misturado_raiz": misturado},
        "plano": plano(taw_irr),
        "semiarido_crateus": str(COD_CRATEUS) in bases["semiarido"]["municipios"],
        "salinidade_milho": {"ecw": 1.2, "alvo": alvo, "lr": lr, "aw_800": 800 / (1 - lr)},
    }
    (FIX / "oraculo.json").write_text(json.dumps(saida, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    resumo = {k: saida[k] for k in ("kc", "decisao", "emenda")}
    print(json.dumps(resumo, ensure_ascii=False))
    print("sequeiro final", saida["sequeiro"]["final"], "irrigação final", saida["irrigacao"]["final"])
    print("manejo", {k: saida["manejo"][k] for k in ("inicio", "fim", "n", "total_liquido", "percolacao")})
    print("concordância", saida["concordancia"])
    print("plano crítico", saida["plano"]["mes_critico"], "total", saida["plano"]["total_liquido"])


if __name__ == "__main__":
    main()
