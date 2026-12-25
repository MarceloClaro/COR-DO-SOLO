"""Ferramentas para pesquisa: registro com proveniência, exportação e validação.

* registro(): uma linha por amostra com entradas, parâmetros, versão do motor,
  hash da foto e resultados (para CSV, planilha, R, QGIS...).
* para_csv() / para_geojson(): exportação padrão (CSV com vírgula e ponto
  decimal; GeoJSON com WGS 84, pronto para o QGIS).
* avaliar(): compara o resultado do app com a classificação de referência
  (descrição de campo + laboratório) e com a cor Munsell lida na carta:
  acurácia top-1/top-3 com intervalo de Wilson, kappa de Cohen, matriz de
  confusão, precisão/revocação por classe, erros de matiz/valor/croma e ΔE2000.
"""
import csv
import hashlib
import io
import math
import re
import unicodedata
from datetime import datetime, timezone

import numpy as np

from . import cor
from .dados import CALIBRACAO, CLASSES, PERGUNTAS
from .motor import VERSAO_MOTOR

# ------------------------------------------------------------------ registro --
CAMPOS = [
    "amostra", "arquivo", "sha256", "data_hora_utc", "motor_versao",
    "latitude", "longitude", "precisao_gps_m", "bioma", "horizonte", "profundidade_cm",
    "umidade", "textura", "area", "k", "balanco_branco", "modelo_treinado",
    "munsell_medida", "munsell_umida", "munsell_seca", "umida_h", "umida_v", "umida_c",
    "L", "a", "b", "prop_cor_dominante", "indice_avermelhamento", "mosqueado",
    "classe_1", "nome_1", "prob_1", "classe_2", "prob_2", "classe_3", "prob_3",
    "confianca", "estabilidade", "prob_1_p05", "prob_1_p95",
    "umida_h_p05", "umida_h_p95", "umida_v_p05", "umida_v_p95", "umida_c_p05", "umida_c_p95",
    "argila_est", "silte_est", "areia_est", "mo_min", "mo_max", "ph_min", "ph_max",
    "v_pct_est", "ctc_t_est", "pixels_validos", "pixels_total",
    "argila_a", "argila_b", "relacao_textural", "conjunto", "conjunto_tipo", "abstencao",
    "textura_origem", "profundidade_solo", "drenagem", "estrutura", "cerosidade", "relevo",
    "luz", "perfil_cor", "sigma_cor", "ordem_1", "prob_ordem_1", "prob_outras", "acerto_medido",
]


def sha256(dados):
    """Hash SHA-256 dos bytes da foto original (identifica a imagem sem guardá-la)."""
    return hashlib.sha256(dados).hexdigest()


def _chave(texto):
    """Minúsculas, sem acento e com um espaço entre as palavras."""
    sem = unicodedata.normalize("NFD", str(texto or ""))
    return " ".join(re.findall(r"[a-z0-9]+", "".join(c for c in sem if not unicodedata.combining(c)).lower()))


def resposta_de_campo(coluna, texto):
    """Resposta de campo de uma planilha (código ou rótulo) → código do motor; vazio dá None e desconhecida dá erro."""
    t = _chave(texto)
    if not t:
        return None
    if coluna == "luz":
        niveis = [{"id": i, "rotulo": CALIBRACAO["folha"][i]["rotulo"]} for i in ("ar_livre", "interior")]
    else:
        alvo = "profundidade" if coluna == "profundidade_solo" else coluna
        niveis = next(p for p in PERGUNTAS if p["id"] == alvo)["niveis"]
    for n in niveis:
        if t in (_chave(n["id"]), _chave(n["rotulo"])):
            return n["id"]
    raise ValueError(f'{coluna}: "{texto}" não é uma das respostas ({", ".join(n["id"] for n in niveis)})')


def _r(x, casas=4):
    return None if x is None else round(float(x), casas)


def registro(res, amostra="", arquivo="", sha="", extra=None):
    """Achata o resultado de analisar_pixels() em um dicionário de colunas."""
    e, d, inc = res["entrada"], res["grupos"][0], res.get("incerteza")
    cls, cp, q = res["classes"], res["composicao"], res["quimica"]
    linha = {
        "amostra": amostra, "arquivo": arquivo, "sha256": sha,
        "data_hora_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "motor_versao": res["versao_motor"],
        "latitude": e["lat"], "longitude": e["lon"], "precisao_gps_m": None,
        "bioma": res["bioma"]["nome"], "horizonte": e.get("horizonte"), "profundidade_cm": e.get("profundidade_cm"),
        "umidade": e["umidade"], "textura": e["textura"], "area": e["area"], "k": e["k"],
        "balanco_branco": e["balanco_branco"], "modelo_treinado": e["modelo_treinado"],
        "munsell_medida": d["medida"]["notacao"], "munsell_umida": d["umida"]["notacao"],
        "munsell_seca": d["seca"]["notacao"],
        "umida_h": _r(d["umida"]["h"], 3), "umida_v": _r(d["umida"]["v"], 3), "umida_c": _r(d["umida"]["c"], 3),
        "L": _r(d["lab"][0], 2), "a": _r(d["lab"][1], 2), "b": _r(d["lab"][2], 2),
        "prop_cor_dominante": _r(d["prop"], 4),
        "indice_avermelhamento": _r(res["indice_avermelhamento"]["valor"], 3), "mosqueado": res["mosqueado"],
        "classe_1": cls[0]["codigo"], "nome_1": cls[0]["nome"], "prob_1": _r(cls[0]["prob"]),
        "classe_2": cls[1]["codigo"], "prob_2": _r(cls[1]["prob"]),
        "classe_3": cls[2]["codigo"], "prob_3": _r(cls[2]["prob"]),
        "confianca": res["confianca"],
        "estabilidade": _r(inc["estabilidade"], 3) if inc else None,
        "prob_1_p05": _r(inc["prob_intervalo"][0]) if inc else None,
        "prob_1_p95": _r(inc["prob_intervalo"][1]) if inc else None,
        "argila_est": _r(cp["argila"]["est"], 1), "silte_est": _r(cp["silte"]["est"], 1),
        "areia_est": _r(cp["areia"]["est"], 1), "mo_min": _r(cp["mo"]["min"], 2), "mo_max": _r(cp["mo"]["max"], 2),
        "ph_min": _r(q["ph"]["min"], 2), "ph_max": _r(q["ph"]["max"], 2),
        "v_pct_est": _r(q["v_pct"]["est"], 1), "ctc_t_est": _r(q["ctc_t"]["est"], 2),
        "pixels_validos": res["pixels"]["validos"], "pixels_total": res["pixels"]["total"],
    }
    perfil, conj = res.get("perfil"), res.get("conjunto")
    linha.update({
        "argila_a": e.get("argila_a"), "argila_b": e.get("argila_b"),
        "relacao_textural": _r(perfil["relacao"], 3) if perfil else None,
        "conjunto": "|".join(conj["classes"]) if conj else None,
        "conjunto_tipo": conj["tipo"] if conj else None,
        "abstencao": conj["abster"] if conj else None,
        **{c: e.get(c) for c in ("textura_origem", "profundidade_solo", "drenagem", "estrutura", "cerosidade", "relevo",
                                 "luz")},
        "perfil_cor": e["perfil_cor"]["id"] if e.get("perfil_cor") else None,
        "sigma_cor": _r(res["erro_cor"]["total"], 2),
        "ordem_1": res["ordens"][0]["ordem"], "prob_ordem_1": _r(res["ordens"][0]["prob"]),
        "prob_outras": _r(res["fora_lista"]), "acerto_medido": _r(res["desempenho"]["top1"], 3),
    })
    for ch in ("h", "v", "c"):
        faixa = inc["munsell_umida"][ch] if inc else (None, None)
        linha[f"umida_{ch}_p05"], linha[f"umida_{ch}_p95"] = _r(faixa[0], 3), _r(faixa[1], 3)
    if extra:
        linha.update({k: v for k, v in extra.items() if k not in linha or linha[k] in (None, "")})
    return linha


def para_csv(registros):
    """CSV padrão (vírgula como separador, ponto decimal, UTF-8)."""
    if not registros:
        return ""
    campos = CAMPOS + [k for r in registros for k in r if k not in CAMPOS]
    campos = list(dict.fromkeys(campos))
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=campos, extrasaction="ignore")
    w.writeheader()
    for r in registros:
        w.writerow({k: ("" if r.get(k) is None else r.get(k)) for k in campos})
    return buf.getvalue()


def para_geojson(registros):
    """FeatureCollection (WGS 84) com as amostras que têm coordenadas."""
    feats = []
    for r in registros:
        if r.get("latitude") is None or r.get("longitude") is None:
            continue
        props = {k: v for k, v in r.items() if k not in ("latitude", "longitude")}
        feats.append({"type": "Feature", "properties": props,
                      "geometry": {"type": "Point", "coordinates": [float(r["longitude"]), float(r["latitude"])]}})
    return {"type": "FeatureCollection", "features": feats}


# ----------------------------------------------------------- cor de referência --
def matiz_numerico(pagina):
    """Página Munsell -> escala do app (10R = 0, 5YR = 5, 10YR = 10, 5Y = 15); None se fora dela."""
    m = re.fullmatch(r"(\d+(?:\.\d+)?)(R|YR|Y)", pagina.strip().upper())
    if not m:
        return None
    n = float(m.group(1))
    return {"R": n - 10, "YR": n, "Y": 10 + n}[m.group(2)]


def ler_munsell(texto):
    """'5YR 4/6', '5yr 4/6', '2,5YR 3/6' ou 'N 5/' -> {'h', 'v', 'c', 'notacao'} (h None se neutro/gley)."""
    if not texto or not str(texto).strip():
        return None
    t = str(texto).strip().upper().replace(",", ".")
    m = re.fullmatch(r"N\s*(\d+(?:\.\d+)?)\s*/?\s*(0)?", t)
    if m:
        return {"h": None, "v": float(m.group(1)), "c": 0.0, "notacao": f"N{m.group(1)}"}
    m = re.fullmatch(r"(\d+(?:\.\d+)?\s*[A-Z]+)\s+(\d+(?:\.\d+)?)\s*/\s*(\d+(?:\.\d+)?)", t)
    if not m:
        raise ValueError(f"Notação Munsell não reconhecida: {texto!r} (use, por exemplo, '5YR 4/6')")
    pagina = m.group(1).replace(" ", "")
    return {"h": matiz_numerico(pagina), "v": float(m.group(2)), "c": float(m.group(3)),
            "notacao": f"{pagina} {m.group(2)}/{m.group(3)}"}


def delta_e2000(lab1, lab2):
    """Diferença de cor CIEDE2000 (Sharma, Wu e Dalal, 2005)."""
    L1, a1, b1 = (float(x) for x in lab1)
    L2, a2, b2 = (float(x) for x in lab2)
    c1, c2 = math.hypot(a1, b1), math.hypot(a2, b2)
    cm = (c1 + c2) / 2
    g = 0.5 * (1 - math.sqrt(cm ** 7 / (cm ** 7 + 25 ** 7)))
    a1p, a2p = (1 + g) * a1, (1 + g) * a2
    c1p, c2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360 if c1p else 0.0
    h2p = math.degrees(math.atan2(b2, a2p)) % 360 if c2p else 0.0
    dLp, dCp = L2 - L1, c2p - c1p
    if c1p * c2p == 0:
        dhp = 0.0
    elif abs(h2p - h1p) <= 180:
        dhp = h2p - h1p
    else:
        dhp = h2p - h1p - 360 if h2p > h1p else h2p - h1p + 360
    dHp = 2 * math.sqrt(c1p * c2p) * math.sin(math.radians(dhp / 2))
    Lm, cmp_ = (L1 + L2) / 2, (c1p + c2p) / 2
    if c1p * c2p == 0:
        hm = h1p + h2p
    elif abs(h1p - h2p) <= 180:
        hm = (h1p + h2p) / 2
    else:
        hm = (h1p + h2p + 360) / 2 if h1p + h2p < 360 else (h1p + h2p - 360) / 2
    t = (1 - 0.17 * math.cos(math.radians(hm - 30)) + 0.24 * math.cos(math.radians(2 * hm))
         + 0.32 * math.cos(math.radians(3 * hm + 6)) - 0.20 * math.cos(math.radians(4 * hm - 63)))
    sl = 1 + 0.015 * (Lm - 50) ** 2 / math.sqrt(20 + (Lm - 50) ** 2)
    sc, sh = 1 + 0.045 * cmp_, 1 + 0.015 * cmp_ * t
    rt = (-2 * math.sqrt(cmp_ ** 7 / (cmp_ ** 7 + 25 ** 7))
          * math.sin(math.radians(60 * math.exp(-(((hm - 275) / 25) ** 2)))))
    return math.sqrt((dLp / sl) ** 2 + (dCp / sc) ** 2 + (dHp / sh) ** 2 + rt * (dCp / sc) * (dHp / sh))


def lab_da_notacao(notacao):
    """Coordenadas CIELAB (lista L, a, b) da ficha Munsell da notação dada."""
    return cor.rgb_para_lab(np.array(cor.rgb_da_notacao(notacao), dtype=float)).tolist()


# ------------------------------------------------------------------ validação --
def wilson(acertos, n, z=1.96):
    """Intervalo de confiança de 95% (Wilson) para uma proporção."""
    if n == 0:
        return (None, None)
    p = acertos / n
    den = 1 + z * z / n
    centro = (p + z * z / (2 * n)) / den
    meia = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, centro - meia), min(1.0, centro + meia))


def kappa_cohen(ref, pred):
    """Kappa de Cohen entre as classes de referência e as previstas (None se não houver amostras)."""
    rotulos = sorted(set(ref) | set(pred))
    n = len(ref)
    if n == 0:
        return None
    po = sum(r == p for r, p in zip(ref, pred)) / n
    pe = sum((ref.count(c) / n) * (pred.count(c) / n) for c in rotulos)
    return 1.0 if pe == 1 else (po - pe) / (1 - pe)


def similaridade(a, b):
    """Similaridade taxonômica pela hierarquia do SiBCS (Rossiter, Zeng & Zhang, 2017; Minasny & McBratney, 2007).

    1 = mesma classe; 0,5 = mesma ordem (1º nível), outra subordem; 0 = ordens diferentes.
    """
    if a == b:
        return 1.0
    ca, cb = CLASSES.get(a), CLASSES.get(b)
    return 0.5 if ca and cb and ca["ordem"] == cb["ordem"] else 0.0


def kappa_ponderado(ref, pred, peso=similaridade):
    """Kappa ponderado por concordância parcial (Cohen, 1968): pesos = similaridade entre as classes."""
    n = len(ref)
    if n == 0:
        return None
    rotulos = sorted(set(ref) | set(pred))
    po = sum(peso(r, p) for r, p in zip(ref, pred)) / n
    fr = {c: ref.count(c) / n for c in rotulos}
    fp = {c: pred.count(c) / n for c in rotulos}
    pe = 0.0
    for a in rotulos:
        for b in rotulos:
            pe += peso(a, b) * fr[a] * fp[b]
    return 1.0 if pe == 1 else (po - pe) / (1 - pe)


def _numero(v):
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    s = str(v).strip().replace(",", ".")
    if not s:
        return None
    try:
        x = float(s)
    except ValueError:
        return None
    return x if math.isfinite(x) else None


def _brier(r, ref):
    """Escore de Brier na partição {1ª, 2ª, 3ª classe, demais}: 0 = perfeito, 2 = pior."""
    ps = [_numero(r.get(f"prob_{i}")) for i in (1, 2, 3)]
    if any(p is None for p in ps):
        return None
    cs = [r.get(f"classe_{i}") for i in (1, 2, 3)]
    resto = max(0.0, 1.0 - (ps[0] + ps[1] + ps[2]))
    b = 0.0
    for p, c in zip(ps, cs):
        b += (p - (1.0 if c == ref else 0.0)) ** 2
    return b + (resto - (0.0 if ref in cs else 1.0)) ** 2


def calibracao(confiancas, acertos, faixas=10):
    """Diagrama de confiabilidade e erro de calibração esperado (ECE; Guo et al., 2017)."""
    caixas = [{"n": 0, "conf": 0.0, "acerto": 0.0} for _ in range(faixas)]
    for c, a in zip(confiancas, acertos):
        c = min(1.0, max(0.0, c))
        cx = caixas[min(int(c * faixas), faixas - 1)]
        cx["n"] += 1
        cx["conf"] += c
        cx["acerto"] += 1.0 if a else 0.0
    n = sum(cx["n"] for cx in caixas)
    out, ece = [], 0.0
    for i, cx in enumerate(caixas):
        conf = cx["conf"] / cx["n"] if cx["n"] else None
        acc = cx["acerto"] / cx["n"] if cx["n"] else None
        if cx["n"]:
            ece += cx["n"] / n * abs(acc - conf)
        out.append({"de": i / faixas, "ate": (i + 1) / faixas, "n": cx["n"], "confianca_media": conf, "acuracia": acc})
    return {"ece": ece if n else None, "faixas": out}


def _media(xs):
    xs = [x for x in xs if x is not None]
    return None if not xs else float(np.mean(xs))


def _mediana(xs):
    xs = [x for x in xs if x is not None]
    return None if not xs else float(np.median(xs))


def avaliar(registros):
    """Métricas de validação. Usa as colunas classe_ref, munsell_umida_ref e munsell_seca_ref."""
    out = {"n_amostras": len(registros)}
    com_ref = [r for r in registros if str(r.get("classe_ref") or "").strip()]
    if com_ref:
        ref = [str(r["classe_ref"]).strip().upper() for r in com_ref]
        pred = [r["classe_1"] for r in com_ref]
        top3 = [rf in (r["classe_1"], r["classe_2"], r["classe_3"]) for rf, r in zip(ref, com_ref)]
        n, a1, a3 = len(ref), sum(p == rf for p, rf in zip(pred, ref)), sum(top3)
        rotulos = [c for c in CLASSES if c in set(ref) | set(pred)]
        rotulos += sorted((set(ref) | set(pred)) - set(rotulos))
        matriz = {r_: {p_: 0 for p_ in rotulos} for r_ in rotulos}
        for rf, p in zip(ref, pred):
            matriz[rf][p] += 1
        por_classe = {}
        for c in rotulos:
            vp = matriz[c][c]
            fp = sum(matriz[o][c] for o in rotulos if o != c)
            fn = sum(matriz[c][o] for o in rotulos if o != c)
            prec = vp / (vp + fp) if vp + fp else None
            rev = vp / (vp + fn) if vp + fn else None
            f1 = 2 * prec * rev / (prec + rev) if prec and rev else (0.0 if prec == 0 or rev == 0 else None)
            por_classe[c] = {"n_ref": vp + fn, "precisao": prec, "revocacao": rev, "f1": f1}
        out["classificacao"] = {
            "n": n,
            "acuracia_top1": a1 / n,
            "ic95_top1": wilson(a1, n),
            "acuracia_top3": a3 / n,
            "ic95_top3": wilson(a3, n),
            "kappa": kappa_cohen(ref, pred),
            "matriz": matriz,
            "rotulos": rotulos,
            "por_classe": por_classe,
            "estabilidade_media_acertos": _media(
                [r.get("estabilidade") for r, rf in zip(com_ref, ref) if r["classe_1"] == rf]
            ),
            "estabilidade_media_erros": _media(
                [r.get("estabilidade") for r, rf in zip(com_ref, ref) if r["classe_1"] != rf]
            ),
        }
        # rigor pedológico: erro entre subordens da mesma ordem pesa menos que erro entre ordens
        sim = [similaridade(rf, p) for rf, p in zip(ref, pred)]
        a_ordem = sum(1 for s in sim if s >= 0.5)
        briers = [b for b in (_brier(r, rf) for r, rf in zip(com_ref, ref)) if b is not None]
        confs = [(_numero(r.get("prob_1")), r["classe_1"] == rf) for r, rf in zip(com_ref, ref)]
        confs = [(c, a) for c, a in confs if c is not None]
        out["classificacao"].update({
            "similaridade": "hierarquia do SiBCS: 1 = mesma classe; 0,5 = mesma ordem; 0 = ordens diferentes",
            "acuracia_ordem": a_ordem / n, "ic95_ordem": wilson(a_ordem, n),
            "acuracia_ponderada": sum(sim) / n,
            "kappa_ponderado": kappa_ponderado(ref, pred),
            "brier": sum(briers) / len(briers) if briers else None, "n_brier": len(briers),
            "calibracao": calibracao([c for c, _ in confs], [a for _, a in confs]),
        })
    cor_out = {}
    for estado, col_ref, col_est in (
        ("umida", "munsell_umida_ref", "munsell_umida"),
        ("seca", "munsell_seca_ref", "munsell_seca"),
    ):
        erros = []
        for r in registros:
            try:
                ref = ler_munsell(r.get(col_ref))
            except ValueError:
                out.setdefault("referencias_invalidas", []).append((r.get("amostra"), col_ref, r.get(col_ref)))
                continue
            if not ref:
                continue
            if estado == "umida":  # H/V/C contínuos da cor úmida estimada
                est_hvc = {"h": r.get("umida_h"), "v": r.get("umida_v"), "c": r.get("umida_c")}
            else:  # cor seca: ficha da carta
                pg, v, c = cor.decompor(r[col_est])
                est_hvc = {"h": None if pg == "N" else matiz_numerico(pg), "v": v, "c": c}
            e = {"dh_paginas": None if ref["h"] is None or est_hvc["h"] is None else abs(est_hvc["h"] - ref["h"]) / 2.5,
                 "dv": abs(est_hvc["v"] - ref["v"]), "dc": abs(est_hvc["c"] - ref["c"]),
                 "pagina_ok": ref["notacao"].split(" ")[0] == r[col_est].split(" ")[0]}
            # ΔE2000 só quando a foto foi tirada no mesmo estado de umidade da referência
            if (r.get("umidade") == "umido") == (estado == "umida") and r.get("L") is not None:
                e["delta_e2000"] = delta_e2000([r["L"], r["a"], r["b"]], lab_da_notacao(ref["notacao"]))
            erros.append(e)
        if erros:
            cor_out[estado] = {
                "n": len(erros),
                "erro_matiz_paginas_medio": _media([e["dh_paginas"] for e in erros]),
                "erro_valor_medio": _media([e["dv"] for e in erros]),
                "erro_croma_medio": _media([e["dc"] for e in erros]),
                "acerto_pagina_matiz": _media([1.0 if e["pagina_ok"] else 0.0 for e in erros]),
                "delta_e2000_medio": _media([e.get("delta_e2000") for e in erros]),
                "delta_e2000_mediano": _mediana([e.get("delta_e2000") for e in erros]),
            }
    if cor_out:
        out["cor"] = cor_out
    return out


def _pct(x):
    return "—" if x is None else f"{100 * x:.1f}%"


def _num(x, casas=2):
    return "—" if x is None else f"{x:.{casas}f}"


def relatorio_markdown(metricas, titulo="Validação do GeoMaker Solo"):
    """Relatório de validação em Markdown (para anexar a artigo, TCC ou relatório técnico)."""
    L = [
        f"# {titulo}",
        "",
        f"Motor {VERSAO_MOTOR} · {datetime.now():%d/%m/%Y %H:%M} · {metricas['n_amostras']} amostras",
        "",
    ]
    c = metricas.get("classificacao")
    if c:
        lo1, hi1 = c["ic95_top1"]
        lo3, hi3 = c["ic95_top3"]
        L += [
            "## Classificação (SiBCS, 2º nível)",
            "",
            f"- Amostras com classe de referência: **{c['n']}**",
            f"- Acurácia top-1: **{_pct(c['acuracia_top1'])}** (IC 95% Wilson: {_pct(lo1)}–{_pct(hi1)})",
            f"- Acurácia top-3: **{_pct(c['acuracia_top3'])}** (IC 95%: {_pct(lo3)}–{_pct(hi3)})",
            f"- Kappa de Cohen: **{_num(c['kappa'], 3)}**",
            f"- Acurácia no 1º nível (ordem): **{_pct(c['acuracia_ordem'])}** "
            f"(IC 95%: {_pct(c['ic95_ordem'][0])}–{_pct(c['ic95_ordem'][1])})",
            f"- Acurácia ponderada pela distância taxonômica: **{_pct(c['acuracia_ponderada'])}**; "
            f"Kappa ponderado: **{_num(c['kappa_ponderado'], 3)}** "
            "(similaridade pela hierarquia do SiBCS: 1 mesma classe, "
            "0,5 mesma ordem, 0 ordens diferentes; Rossiter, Zeng & Zhang, 2017)",
            f"- Escore de Brier (1ª, 2ª, 3ª classe e demais; 0 = perfeito, 2 = pior): **{_num(c['brier'], 3)}** "
            f"(n = {c['n_brier']})",
            f"- Erro de calibração esperado (ECE, 10 faixas de confiança): **{_num(c['calibracao']['ece'], 3)}**",
            f"- Estabilidade média (Monte Carlo) nos acertos: {_pct(c['estabilidade_media_acertos'])}; "
            f"nos erros: {_pct(c['estabilidade_media_erros'])}",
            "",
            "### Matriz de confusão (linhas = referência, colunas = app)",
            "",
        ]
        rot = c["rotulos"]
        L.append("| ref \\ app | " + " | ".join(rot) + " |")
        L.append("|---|" + "---|" * len(rot))
        for r in rot:
            L.append(f"| **{r}** | " + " | ".join(str(c["matriz"][r][p]) for p in rot) + " |")
        L += ["", "### Por classe", "",
              "| Classe | n (ref.) | Exatidão do usuário (precisão) | Exatidão do produtor (revocação) | F1 |",
              "|---|---|---|---|---|"]
        for r in rot:
            pc = c["por_classe"][r]
            L.append(
                f"| {r} | {pc['n_ref']} | {_pct(pc['precisao'])} | {_pct(pc['revocacao'])} | {_num(pc['f1'], 2)} |"
            )
        faixas = [f for f in c["calibracao"]["faixas"] if f["n"]]
        if faixas:
            L += [
                "",
                "### Calibração (confiabilidade)",
                "",
                "Em cada faixa de probabilidade da 1ª classe, a acurácia observada deveria ser parecida com a "
                "confiança média.",
                "",
                "| Faixa de confiança | n | Confiança média | Acurácia |",
                "|---|---|---|---|",
            ]
            for f in faixas:
                L.append(
                    f"| {_pct(f['de'])}–{_pct(f['ate'])} | {f['n']} | "
                    f"{_pct(f['confianca_media'])} | {_pct(f['acuracia'])} |"
                )
        L += [
            "",
            "Exatidão do usuário: das amostras que o app chamou de X, quantas são X (erro de comissão = 1 − ela). "
            "Exatidão do produtor: das amostras X de referência, quantas o app acertou (erro de omissão = 1 − ela). "
            "Para estimar a acurácia sem viés, a validação deve usar amostragem probabilística, de preferência "
            "aleatória estratificada (Brus, Kempen & Heuvelink, 2011).",
            "",
        ]
    for estado, m in (metricas.get("cor") or {}).items():
        L += [f"## Cor Munsell ({'úmida' if estado == 'umida' else 'seca'}) × carta", "",
              f"- Amostras: {m['n']}",
              f"- Acerto da página de matiz: **{_pct(m['acerto_pagina_matiz'])}**",
              f"- Erro médio: matiz {_num(m['erro_matiz_paginas_medio'])} "
              f"página{'s' if (m['erro_matiz_paginas_medio'] or 0) >= 2 else ''} de 2,5; "
              f"valor {_num(m['erro_valor_medio'])}; croma {_num(m['erro_croma_medio'])}",
              f"- ΔE2000 (cor medida × ficha de referência): média {_num(m['delta_e2000_medio'])}, "
              f"mediana {_num(m['delta_e2000_mediano'])}", ""]
    if metricas.get("referencias_invalidas"):
        L += ["## Referências Munsell não reconhecidas", ""] + [
            f"- {a or '(sem nome)'} · {col}: `{v}`" for a, col, v in metricas["referencias_invalidas"]] + [""]
    if not c and not metricas.get("cor"):
        L.append(
            "Sem colunas de referência (classe_ref, munsell_umida_ref, munsell_seca_ref): só os resultados foram "
            "gerados."
        )
    return "\n".join(L)
