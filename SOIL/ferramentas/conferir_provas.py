"""Confere as provas formais das contas do laudo e grava o certificado dados/provas.json.

Precisa do Lean 4 com o Mathlib (pasta provas/). Para instalar, com o elan (https://github.com/leanprover/elan):

    cd provas && lake exe cache get && lake build

Depois, da pasta SOIL:

    python ferramentas/conferir_provas.py             # confere tudo e grava dados/provas.json
    python ferramentas/conferir_provas.py --conferir  # confere e compara com o certificado gravado

O que é conferido:
1. todos os teoremas compilam, e dependem só dos axiomas da lógica do Lean;
2. as mesmas definições dos teoremas, executadas com frações exatas, dão os números que o JavaScript do app dá;
3. o SHA-256 das provas e de cada função conferida fica no certificado;
   tests/test_provas.py acusa qualquer mudança que não passou por aqui.
"""
import argparse
import datetime
import hashlib
import json
import random
import re
import subprocess
import sys
import tempfile
from fractions import Fraction
from pathlib import Path

SOIL = Path(__file__).resolve().parents[1]
PROVAS = SOIL / "provas"
CERTIFICADO = SOIL / "dados" / "provas.json"
PERMITIDOS = {"propext", "Classical.choice", "Quot.sound"}
# uma composição (areia, silte e argila, g/kg) de cada classe textural, na ordem da tabela de retenção
COMPOSICOES = [(920, 50, 30), (820, 120, 60), (650, 250, 100), (400, 400, 200), (200, 650, 150), (70, 880, 50),
               (600, 130, 270), (320, 340, 340), (100, 560, 340), (520, 60, 420), (60, 470, 470), (200, 200, 600)]
SEMENTE = 20261224
ESCALA = 10 ** 30
FUNCOES = {
    "agua.js": ["limitar", "extremos", "maiorEt0", "propagarFaixa", "fracaoP", "pDoDia", "pDoLimiar",
                "balancoIntervalo", "decisao", "balancoIrrigado", "evaporacaoIntervalo", "caminhoSuperficie",
                "evaporacaoFaixa", "classeTextural", "brutos", "percentilSeco", "planoMensal", "salinidade",
                "et0Diaria"],
    "agro.js": ["zarcAD", "et0Fao56", "mesDasEstacoes"],
    "motor.js": ["recomendar", "probabilidades"],
    "criterios.js": ["calagem", "observar"],
}


# ------------------------------------------------------------------ fontes --
def arquivos_lean():
    """Arquivos das provas, na ordem em que GeoMakerProvas.lean os importa."""
    raiz = (PROVAS / "GeoMakerProvas.lean").read_text(encoding="utf-8")
    return [PROVAS / "GeoMakerProvas" / f"{n}.lean" for n in re.findall(r"^import GeoMakerProvas\.(\w+)", raiz, re.M)]


def teoremas():
    """Teoremas (`theorem`) com o enunciado em português que os acompanha; `titulo` é a parte em negrito."""
    saida = []
    for arq in arquivos_lean():
        txt = arq.read_text(encoding="utf-8")
        for m in re.finditer(r"(?:/--((?:(?!-/).)*)-/\s*)?^theorem (\w+)", txt, re.M | re.S):
            doc = re.sub(r"\s+", " ", m.group(1) or "").strip()
            neg = re.match(r"\*\*(.+?)\*\*", doc)
            saida.append({"nome": m.group(2), "arquivo": arq.name, "titulo": neg.group(1) if neg else None,
                          "enunciado": doc.replace("**", "").replace("`", "")})
    return saida


def lemas():
    """Quantos lemas auxiliares (`lemma`) sustentam os teoremas."""
    return sum(len(re.findall(r"^lemma ", a.read_text(encoding="utf-8"), re.M)) for a in arquivos_lean())


def _sha(texto):
    return hashlib.sha256(texto).hexdigest()


def sha_das_provas():
    """SHA-256 de cada arquivo do projeto Lean."""
    arqs = [*arquivos_lean(), *(PROVAS / n for n in ("GeoMakerProvas.lean", "Paridade.lean", "lakefile.toml",
                                                     "lake-manifest.json", "lean-toolchain"))]
    return {a.name: _sha(a.read_bytes()) for a in arqs}


def corpo(js, nome):
    """Texto de uma função do módulo (declarada com dois espaços de recuo)."""
    linhas = js.split("\n")
    ini = [i for i, x in enumerate(linhas) if x.startswith(f"  function {nome}(")]
    if len(ini) != 1:
        raise ValueError(f"função {nome}: {len(ini)} declarações")
    i = ini[0]
    if linhas[i].count("{") == linhas[i].count("}"):
        return linhas[i]
    fim = next(j for j in range(i + 1, len(linhas)) if linhas[j] == "  }")
    return "\n".join(linhas[i:fim + 1])


def sha_das_funcoes():
    """SHA-256 de cada função do app comparada com a conta exata."""
    saida = {}
    for arq, nomes in FUNCOES.items():
        js = (SOIL / "web" / arq).read_text(encoding="utf-8")
        saida[arq] = {n: _sha(corpo(js, n).encode("utf-8")) for n in nomes}
    return saida


# ------------------------------------------------------------------- Lean --
def _lake(*args, entrada=None):
    r = subprocess.run(["lake", *args], cwd=PROVAS, input=entrada, capture_output=True, text=True, check=False)
    if r.returncode:
        raise RuntimeError(f"lake {' '.join(args)}:\n{(r.stdout + r.stderr)[-3000:]}")
    return r.stdout


def compilar():
    """Compila todos os teoremas; `sorry` (prova pela metade) é erro."""
    if "sorry" in _lake("build"):
        raise RuntimeError("há prova pela metade (sorry)")


def axiomas(nomes):
    """Axiomas de que cada teorema depende, lidos do próprio Lean (`#print axioms`)."""
    fonte = "import GeoMakerProvas\n" + "".join(f"#print axioms GeoMaker.{n}\n" for n in nomes)
    with tempfile.NamedTemporaryFile("w", suffix=".lean", encoding="utf-8") as f:
        f.write(fonte)
        f.flush()
        txt = re.sub(r"\s+", " ", _lake("env", "lean", f.name))
    saida = {}
    for n in nomes:
        m = re.search(rf"'GeoMaker\.{n}' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)", txt)
        if not m:
            raise RuntimeError(f"sem a lista de axiomas de {n}")
        saida[n] = sorted(x.strip() for x in (m.group(1) or "").split(",") if x.strip())
        if not set(saida[n]) <= PERMITIDOS:
            raise RuntimeError(f"{n} depende de {saida[n]}")
    return saida


# -------------------------------------------------------------- casos ----------
def _f(x):
    """Fração exata do número que o JavaScript recebe."""
    if x is None:
        return "-"
    q = Fraction(x)
    return f"{q.numerator}/{q.denominator}"


def _dias(v):
    return ",".join(f"{_f(p)}:{_f(e)}" for p, e in v)


def _serie(rng, n, lacunas):
    v = []
    for _ in range(n):
        p = round(rng.expovariate(1 / 12), 2) if rng.random() < 0.3 else 0
        e = round(rng.uniform(1, 11), 3)
        v.append([None if rng.random() < lacunas else p, None if rng.random() < lacunas else e])
    return v


def _emax(dias):
    return max(e for _, e in dias if e is not None)


def _manejos(serie, tab, limiares):
    """Cada cultura com balanço, da menor à maior profundidade de raízes das fontes: (nome, opções da conta).

    A fração p é a da tabela ou, no arroz de sequeiro, a fixa de cada textura (`p_tab` vazio e o valor em `fator`).
    """
    saida = []
    for nome, cult in tab["culturas"].items():
        if cult.get("p_saturacao"):   # arroz irrigado: solo com lâmina de água, sem balanço
            continue
        kc = cult["kc"]["mid"]
        kc = sum(kc) / 2 if isinstance(kc, list) else kc
        zrs = [x for x in (cult["zr"].get("zarc"), cult["zr"].get("pesquisa"), *(cult["zr"].get("fao") or [])) if x]
        for p in ([cult["p"]] if cult["p"] else limiares):
            regra = {"p_tab": p, "fator": 1} if cult["p"] else {"p_tab": None, "fator": p}
            for zr in sorted({min(zrs), max(zrs)}):
                saida.append((nome, {"taw": round(100 * 1.33 * zr, 1), "kc": kc, "emax": _emax(serie), **regra}))
    return saida


def _evaporacoes(rng, serie, tab):
    """Solo exposto: o ponto médio e a faixa inteira de REW e TEW de cada textura, e faixas sorteadas."""
    fixo = {"kcb": 0.15, "kc_max": 1.2}
    lista = []
    for val in tab["retencao"].values():
        for few in (1, 0.4):
            for dias in (serie, _serie(rng, 60, 0.08)):
                op = {"dias": dias, "emax": _emax(dias), "few": few, **fixo}
                lista.append({"conta": "evaporacao", "tew": sum(val["tew"]) / 2, "rew": sum(val["rew"]) / 2, **op})
                lista.append({"conta": "evaporacao_faixa", "tew": val["tew"], "rew": val["rew"], **op})
    for _ in range(300):
        dias = _serie(rng, rng.randint(1, 45), rng.choice([0, 0.05, 0.3]))
        if all(e is None for _, e in dias):
            continue
        tew = sorted(round(rng.uniform(4, 32), 1) for _ in range(2))
        rew = sorted(round(rng.uniform(0, 0.9 * tew[1]), 1) for _ in range(2))
        lista.append({"conta": "evaporacao_faixa", "dias": dias, "emax": _emax(dias), "tew": tew, "rew": rew,
                      "few": rng.choice([1, 0.4]), **fixo})
    return lista


def casos(serie, tab, limiares):
    """Casos de cada conta: as tabelas do app sobre a série real de Crateús e sorteios com semente fixa."""
    rng = random.Random(SEMENTE)
    fatores = list(tab["constantes"]["p_textura"].values())
    lista = []

    def solo():
        return {"taw": round(rng.uniform(15, 320), 1), "kc": round(rng.uniform(0.25, 1.3), 3),
                "p_tab": round(rng.uniform(0.2, 0.65), 2), "fator": rng.choice(fatores)}
    for _ in range(1200):
        lista.append({"conta": "fracaoP", "p_tab": round(rng.uniform(0.2, 0.7), 2), "fator": rng.choice(fatores),
                      "etc": round(rng.uniform(0, 16), 3)})
    completos = [d for d in serie if None not in d]
    manejos = _manejos(serie, tab, limiares)
    for _, op in manejos:
        lista.append({"conta": "balanco", "dias": serie, **op})
        lista.append({"conta": "manejo", "dias": completos, **op})
    for _ in range(60):
        dias = _serie(rng, rng.randint(20, 60), rng.choice([0, 0, 0.1]))
        lista.append({"conta": "balanco", "dias": dias, "emax": _emax(dias), **solo()})
        lista.append({"conta": "manejo", "dias": _serie(rng, rng.randint(20, 90), 0), **solo()})
    lista += [{"conta": "limiar", "composicao": c} for c in COMPOSICOES] + _evaporacoes(rng, serie, tab)
    for _ in range(400):
        op = solo()
        lo = round(rng.uniform(0, op["taw"]), 2)
        lista.append({"conta": "decisao", "lo": lo, "hi": round(rng.uniform(lo, op["taw"]), 2),
                      "ultimos": _serie(rng, 7, 0), **op})
    for a in range(101):
        for s in range(101 - a):
            lista.append({"conta": "ad", "areia": a, "silte": s, "argila": 100 - a - s})
    for _ in range(500):
        limiar = round(rng.uniform(0.7, 8), 1)
        lista.append({"conta": "sais", "limiar": limiar, "b": round(rng.uniform(3, 33), 1),
                      "ecw": round(rng.uniform(0.1, 2.4 * limiar), 2)})
    for cult, op in manejos:
        lista += [{"conta": "plano", "cultura": cult, "lr": lr, **op} for lr in (0, 0.105, 0.4)]
    for _ in range(300):
        lista.append({"conta": "calagem", "cultura": rng.choice(["Milho", "Soja", "Café", "Feijão"]),
                      "v1": round(rng.uniform(1, 95), 1), "t": round(rng.uniform(1, 25), 1),
                      "prnt": rng.randint(50, 100), "camada": rng.choice([10, 20, 40])})
    for _ in range(400):
        tmin = round(rng.uniform(5, 26), 1)
        lista.append({"conta": "et0", "clima": {
            "tmin": tmin, "tmax": round(tmin + rng.uniform(2, 18), 1), "tdew": round(tmin - rng.uniform(0, 8), 1),
            "u2": round(rng.uniform(0, 7), 1), "rs": round(rng.uniform(5, 29), 1), "lat": round(rng.uniform(-33, 5), 2),
            "altitude": rng.randint(0, 1200), "dia_ano": rng.randint(1, 365), "g": 0}})
    # correção da ET0: a série de Crateús e uma grade de pontos do país
    lista.append({"conta": "corrigida"})
    lista += [{"conta": "estacoes", "lat": la + 0.31, "lon": lo + 0.17} for la in range(-33, 6, 4)
              for lo in range(-73, -34, 4)]
    for _ in range(400):
        lista.append({"conta": "calagem_al", "prnt": rng.randint(50, 100), "analise": {
            "v_pct": round(rng.uniform(1, 95), 1), "ctc_t": round(rng.uniform(1, 25), 1), "argila": rng.randint(3, 70),
            "m_pct": round(rng.uniform(0, 90), 1), "k": rng.choice([None, rng.randint(5, 300)])}})
    return lista


def _linha(nome, *valores):
    return ";".join([nome, *(x if isinstance(x, str) else _f(x) for x in valores)])


def _serie_diaria(nome, *campos):
    """Conta sobre uma série de dias: o Lean responde os limites de cada dia, na ordem do app."""
    return lambda c, js: [(_linha(nome, *(c[x] for x in campos), _dias(c["dias"])),
                           [x for d in js for x in (d if isinstance(d, list) else [d])])]


def _pares_sais(c, js):
    alvo, lr, ece, rend = js
    return [(_linha("lixiviacao", c["ecw"], alvo), [lr]), (_linha("rendimento", c["b"], c["limiar"], ece), [rend])]


def _pares_plano(c, js):
    meses = [(_linha("necessidade", etc, p80), [nec]) for etc, p80, nec in js["meses"]]
    sistemas = [(_linha("bruta", js["total_lr"], ef), [b]) for ef, b in js["sistemas"]]
    return [*meses, (_linha("comLixiviacao", js["total"], c["lr"]), [js["total_lr"]]), *sistemas]


def _par_calagem_al(c, js):
    a, (areia, por_mg, alvo, *resposta) = c["analise"], js
    return [(_linha("calagemAluminio", str(int(areia)), a["v_pct"], a["ctc_t"], a["m_pct"], a["k"] or 0, por_mg, alvo,
                    c["prnt"]), resposta)]


# conta -> linhas para o Lean e o número do app que cada campo da resposta tem de reproduzir
PARES = {
    "fracaoP": lambda c, js: [(_linha("fracaoP", c["p_tab"], c["fator"], c["etc"]), [js])],
    "balanco": _serie_diaria("balanco", "taw", "kc", "p_tab", "fator", "emax"),
    "limiar": lambda c, js: [(_linha("pDoLimiar", *js[:3]), [js[3]])],
    "evaporacao": _serie_diaria("evaporacao", "tew", "rew", "kcb", "kc_max", "few", "emax"),
    "evaporacao_faixa": lambda c, js: [(_linha("evaporacaoFaixa", *c["tew"], *c["rew"], c["kcb"], c["kc_max"],
                                               c["few"], c["emax"], _dias(c["dias"])), js)],
    "manejo": _serie_diaria("manejo", "taw", "kc", "p_tab", "fator"),
    "decisao": lambda c, js: [(_linha("decisao", js[0], c["lo"], c["hi"]), js[1])],
    "sais": _pares_sais,
    "plano": _pares_plano,
    "calagem": lambda c, js: [(_linha("calagem", c["t"], c["v1"], js[0], c["prnt"], c["camada"]), [js[1]])],
    "calagem_al": _par_calagem_al,
    "et0": lambda c, js: [(_linha("et0", *js[:8]), [js[8]])],
    "corrigida": lambda c, js: [(_linha("et0Corrigida", *d[:9]), [d[9]]) for d in js],
    "estacoes": lambda c, js: [(_linha("mediaEstacoes", 50, _dias(v)), [media]) for v, media in js],
    "ad": lambda c, js: [(_linha("baseAD", c["areia"], c["silte"], c["argila"]), js)],
}


# --------------------------------------------------------------- comparação --
def _node(lista):
    r = subprocess.run(["node", str(SOIL / "tests" / "provas_paridade.js")], input=json.dumps(lista),
                       capture_output=True, text=True, check=False)
    if r.returncode:
        raise RuntimeError(r.stderr[-3000:])
    return json.loads(r.stdout)


def _grade_textura():
    """Toda composição possível em g/kg inteiros (501.501), no app e no Lean."""
    grade = [{"conta": "grade"}]
    return _node(grade)[0], _lake("env", "lean", "--run", "Paridade.lean", entrada="grade;1000\n").strip()


def comparar():
    """Roda as contas no app e no Lean e devolve o resumo por conta."""
    tab = json.loads((SOIL / "dados" / "agua.json").read_text(encoding="utf-8"))
    serie, *limiares = _node([{"conta": "serie"}, *({"conta": "limiar", "composicao": c} for c in COMPOSICOES)])
    lista = casos(serie, tab, [x[3] for x in limiares])
    linhas, esperado = [], []
    for caso, js in zip(lista, _node(lista)):
        for linha, valor in PARES[caso["conta"]](caso, js):
            linhas.append(linha)
            esperado.append(valor)
    saida = _lake("env", "lean", "--run", "Paridade.lean", entrada="\n".join(linhas) + "\n").split("\n")
    resumo = {}

    def conta(nome):
        zero = {"conta": nome, "casos": 0, "valores": 0, "divergencias": 0, "maior_diferenca": 0.0}
        return resumo.setdefault(nome, zero)
    for linha, valor, lean in zip(linhas, esperado, saida):
        r = conta(linha.split(";", 1)[0])
        r["casos"] += 1
        if isinstance(valor, str):
            r["valores"] += 1
            r["divergencias"] += valor != lean
            continue
        exatos = [Fraction(int(x), ESCALA) for x in re.split("[,:]", lean)]
        if r["conta"] == "baseAD":   # a potência da norma não é racional: sai da base exata, com o mesmo arredondamento
            r["valores"] += 1
            r["divergencias"] += not (exatos[0] > 0 and int(float(exatos[0]) ** 2.78474 * 1000 + 0.5) / 100 == valor)
            continue
        if r["conta"] == "calagem" and valor == [0]:   # o app zera doses de até 0,05 t/ha
            r["valores"] += 1
            r["divergencias"] += exatos[0] > Fraction(5, 100)
            continue
        if len(exatos) != len(valor):
            raise RuntimeError(f"resposta incompleta: {linha[:80]}")
        r["valores"] += len(valor)
        maior = max(abs(Fraction(v) - e) for v, e in zip(valor, exatos))
        r["maior_diferenca"] = max(r["maior_diferenca"], float(maior))
        r["divergencias"] += maior > Fraction(1, 10 ** 9)
    app, lean = _grade_textura()
    if len(app) != 501501 or len(lean) != 501501:
        raise RuntimeError("grade da textura incompleta")
    tex = conta("textura")
    tex["casos"] = tex["valores"] = len(app)
    tex["divergencias"] = sum(a != b for a, b in zip(app, lean))
    por_conta = sorted(resumo.values(), key=lambda x: x["conta"])
    return {"casos": sum(x["casos"] for x in por_conta), "valores": sum(x["valores"] for x in por_conta),
            "maior_diferenca": max(x["maior_diferenca"] for x in por_conta), "por_conta": por_conta}


def conferir():
    """Faz a conferência inteira e devolve o certificado (sem a data)."""
    compilar()
    teos = teoremas()
    axs = axiomas([t["nome"] for t in teos])
    versao = re.search(r"version ([\d.]+)", _lake("env", "lean", "--version")).group(1)
    manifesto = json.loads((PROVAS / "lake-manifest.json").read_text(encoding="utf-8"))
    mathlib = next(p for p in manifesto["packages"] if p["name"] == "mathlib")
    return {"lean": versao, "mathlib": mathlib["inputRev"], "mathlib_commit": mathlib["rev"],
            "teoremas": [{**t, "axiomas": axs[t["nome"]]} for t in teos], "lemas": lemas(), "paridade": comparar(),
            "fontes": sha_das_provas(), "funcoes": sha_das_funcoes()}


def main():
    """Linha de comando."""
    ap = argparse.ArgumentParser(description=__doc__.split("\n", maxsplit=1)[0])
    ap.add_argument("--conferir", action="store_true", help="não grava: compara com o certificado gravado")
    args = ap.parse_args()
    novo = conferir()
    par = novo["paridade"]
    for c in par["por_conta"]:
        print(f"{c['conta']:>14}: {c['casos']:>7} casos, {c['valores']:>7} valores, {c['divergencias']} divergências, "
              f"maior diferença {c['maior_diferenca']:.1e}")
    print(f"{len(novo['teoremas'])} teoremas e {novo['lemas']} lemas provados "
          f"(Lean {novo['lean']}, Mathlib {novo['mathlib']})")
    if any(c["divergencias"] for c in par["por_conta"]):
        sys.exit("há divergência entre o app e a conta exata: o certificado não foi gravado")
    if args.conferir:
        velho = json.loads(CERTIFICADO.read_text(encoding="utf-8"))
        velho.pop("gerado_em")
        sys.exit(0 if velho == novo else "o certificado gravado é outro: rode sem --conferir")
    novo = {"gerado_em": datetime.date.today().isoformat(), **novo}
    CERTIFICADO.write_text(json.dumps(novo, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"gravado {CERTIFICADO.relative_to(SOIL)}")


if __name__ == "__main__":
    main()
