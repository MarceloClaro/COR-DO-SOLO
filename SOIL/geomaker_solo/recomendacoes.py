"""Correção do solo e adubação para uma cultura (espelhado em web/motor.js).

Calagem pelo método da saturação por bases: NC (t/ha) = T x (V2 - V1) / PRNT,
para incorporação a 20 cm. Gessagem: 50 x argila (%) kg/ha para culturas anuais
e 75 x argila (%) para perenes (critério usado pela Embrapa Cerrados).
Sem análise de laboratório, V1, T e argila são estimados pela classe de solo
provável, então os valores servem só para planejamento.
"""
from .dados import CLASSES, CULTURAS


def _br(x, casas):
    """Número com vírgula decimal (padrão brasileiro)."""
    return f"{x:.{casas}f}".replace(".", ",")


def _num(x):
    try:
        return None if x is None or x == "" else float(x)
    except (TypeError, ValueError):
        return None


def recomendar(resultado, cultura, analise=None, prnt=80.0, profundidade_cm=20.0):
    """`analise` (opcional): {'ph', 'v_pct', 'ctc_t', 'argila', 'm_pct'} do laudo de laboratório."""
    cult = CULTURAS[cultura]
    analise = {k: _num(v) for k, v in (analise or {}).items()}
    q, comp = resultado["quimica"], resultado["composicao"]
    principal = CLASSES[resultado["classes"][0]["codigo"]]
    prnt = max(_num(prnt) or 80.0, 1.0)
    fator = (_num(profundidade_cm) or 20.0) / 20.0

    tem_lab = analise.get("v_pct") is not None and analise.get("ctc_t") is not None
    v1 = analise["v_pct"] if tem_lab else q["v_pct"]["est"]
    t = analise["ctc_t"] if tem_lab else q["ctc_t"]["est"]
    v2 = cult["v2"]

    def dose(v1_, t_):
        return max(0.0, (v2 - v1_) * t_ / prnt * fator)

    nc = dose(v1, t)
    calagem = {
        "v1": v1, "v2": v2, "ctc_t": t, "prnt": prnt, "profundidade_cm": profundidade_cm,
        "dose_t_ha": nc, "origem": "análise de laboratório" if tem_lab else "estimativa pela classe de solo",
        "formula": "NC (t/ha) = T × (V2 − V1) / PRNT × (profundidade / 20)",
    }
    if not tem_lab:
        calagem["faixa_t_ha"] = [dose(q["v_pct"]["max"], t), dose(q["v_pct"]["min"], t)]
    ph = analise.get("ph")
    if nc <= 0.05 or (ph is not None and ph >= 6.5):
        calagem["texto"] = "Calagem não necessária para esta cultura (V% já atende ou pH ≥ 6,5)."
        calagem["dose_t_ha"] = 0.0
    else:
        calagem["texto"] = (f"Aplicar ≈ {_br(nc, 1)} t/ha de calcário (PRNT {prnt:.0f}%), de preferência "
                            "dolomítico (fornece Ca e Mg), 60 a 90 dias antes do plantio.")

    argila = analise.get("argila") or comp["argila"]["est"]
    m = analise.get("m_pct")
    m_est = m if m is not None else q["m_pct"]["est"]
    gessagem = None
    if cult["encharcamento"] != "exige" and m_est >= 20:
        fator_g = 75 if cult["ciclo"] in ("perene", "semiperene") else 50
        gessagem = {
            "dose_t_ha": fator_g * argila / 1000,
            "texto": (f"Provável subsolo ácido (saturação por Al ≈ {m_est:.0f}%). Se a análise da camada "
                      f"20–40 cm confirmar Ca < 0,5 cmolc/dm³ ou m > 20%, aplicar gesso agrícola: "
                      f"{fator_g} × argila ({argila:.0f}%) ≈ {_br(fator_g * argila / 1000, 1)} t/ha."),
        }

    manejo = list(principal["manejo"])
    attrs = principal["atributos"]
    if attrs["textura"] == "arenosa" or resultado["entrada"]["textura"] == "arenosa":
        manejo.append("Solo arenoso: parcelar N e K e manter palhada/adubação verde.")
    if resultado["classes"][0]["codigo"] in ("LV", "LVA", "LA", "NV", "NX", "PV", "PVA", "PA"):
        manejo.append("Solo com óxidos de ferro: o fósforo fica retido; aplique P no sulco, perto das raízes.")
    if resultado["entrada"]["umidade"] == "umido":
        manejo.append("Amostra úmida: não faça preparo nem tráfego de máquinas com o solo úmido "
                      "(compactação); incorpore o calcário quando o solo estiver friável.")
    else:
        manejo.append("Solo seco: o calcário só reage com umidade; aplique e incorpore antes ou no "
                      "início das chuvas.")

    return {
        "cultura": cultura,
        "ph_ideal": cult["ph"],
        "calagem": calagem,
        "gessagem": gessagem,
        "npk": cult["npk"],
        "micronutrientes": cult["micro"],
        "observacao": cult["obs"],
        "manejo": manejo,
        "aviso": ("Valores para planejamento. A recomendação definitiva exige análise química "
                  "do solo e o boletim de recomendação do seu estado."),
    }
