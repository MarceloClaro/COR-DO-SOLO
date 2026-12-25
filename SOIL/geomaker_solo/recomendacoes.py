"""Correção do solo e adubação para uma cultura (espelhado em web/motor.js).

Calagem pelo método da saturação por bases: NC (t/ha) = T x (V2 - V1) / PRNT,
para incorporação a 20 cm. Gessagem: 50 x argila (%) kg/ha para culturas anuais
e 75 x argila (%) para perenes, quando a camada de 20 a 60 cm tem saturação por
alumínio acima de 20% ou cálcio abaixo de 0,5 cmolc/dm³ (Embrapa Cerrados).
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


def gesso(cult, argila, m_cima, m_baixo, ca_baixo):
    """Gessagem e, quando ela não é indicada, o motivo. Quem decide é a camada de 20 a 60 cm; sem a análise dela, fica
    só a suspeita, com a saturação por alumínio de cima ou a da classe."""
    if cult["encharcamento"] == "exige":
        return None, "o cultivo é em solo alagado"
    fator = 75 if cult["ciclo"] in ("perene", "semiperene") else 50
    dose, sinais = fator * argila / 1000, []
    conta = f"{fator} × argila ({argila:.0f}%) ≈ {_br(dose, 1)} t/ha."
    if m_baixo is not None and m_baixo > 20:
        sinais.append(f"saturação por Al de {m_baixo:.0f}%")
    if ca_baixo is not None and ca_baixo < 0.5:
        sinais.append(f"cálcio de {_br(ca_baixo, 1)} cmolc/dm³")
    if sinais:
        return {"dose_t_ha": dose, "medida": True,
                "texto": ("Subsolo pobre, medido na camada de baixo: " + " e ".join(sinais) +
                          f". Aplicar gesso agrícola: {conta}")}, None
    if m_baixo is not None:
        calcio = "; falta medir o cálcio dela" if ca_baixo is None else f" e cálcio de {_br(ca_baixo, 1)} cmolc/dm³"
        return None, f"a camada de baixo tem saturação por Al de {m_baixo:.0f}%{calcio}"
    if m_cima >= 20:
        return {"dose_t_ha": dose, "medida": False,
                "texto": (f"Provável subsolo ácido (saturação por Al ≈ {m_cima:.0f}%). Se a análise de 20 a 60 cm "
                          f"confirmar Ca < 0,5 cmolc/dm³ ou m > 20%, aplicar gesso agrícola: {conta}")}, None
    return None, "sem sinal de subsolo ácido com alumínio"


def recomendar(resultado, cultura, analise=None, prnt=80.0, profundidade_cm=20.0):
    """`analise` (opcional), do laboratório: {'ph', 'v_pct', 'ctc_t', 'argila', 'm_pct'} da camada de 0 a 20 cm e
    {'m_b', 'ca_b'} da de 20 a 60 cm, que decidem o gesso."""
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

    argila = _num(resultado["entrada"].get("argila_b")) or analise.get("argila") or comp["argila"]["est"]
    m = analise.get("m_pct")
    gessagem, sem_gesso = gesso(cult, argila, m if m is not None else q["m_pct"]["est"], analise.get("m_b"),
                                analise.get("ca_b"))

    manejo = list(principal["manejo"])
    attrs = principal["atributos"]
    if attrs["textura"] == "arenosa" or resultado["entrada"]["textura"] == "arenosa":
        manejo.append("Solo arenoso: parcelar N e K e manter palhada/adubação verde.")
    if resultado["classes"][0]["codigo"] in ("LVA", "LA", "NV", "NX", "PV", "PVA", "PA"):  # o do LV vem com a classe
        manejo.append("Os óxidos de ferro e de alumínio da argila prendem o fósforo: aplique P no sulco, "
                      "perto das raízes.")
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
        "gessagem_motivo": sem_gesso,
        "npk": cult["npk"],
        "micronutrientes": cult["micro"],
        "observacao": cult["obs"],
        "manejo": manejo,
        "aviso": ("Valores para planejamento. A recomendação definitiva exige análise química "
                  "do solo e o boletim de recomendação do seu estado."),
    }
