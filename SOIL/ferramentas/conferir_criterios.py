"""Confere os critérios do SiBCS do app em perfis classificados por pedólogos (docs/CRITERIOS_ESPEC.md, seção 4).

    python -I ferramentas/conferir_criterios.py bdsolos.csv

Lê o horizonte a 50 cm de cada perfil do BDSolos (cor, argila, T, V, m e respostas de campo) e o de 10 cm (argila, pH,
T, V, m e carbono), passa pelo web/criterios.js e grava dados/criterios_validacao.json: quanto a classe do pedólogo
atende aos próprios critérios, quantas das 22 classes o que foi medido descarta e quanto o acerto do motor muda quando
o laboratório cai fora da faixa provável. O motor viu estes perfis no ajuste, o que favorece a 1ª classe dele.
"""
import collections
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gerar_referencia_solos as ger  # pylint: disable=wrong-import-position

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "dados" / "criterios_validacao.json"
PAGINAS = {0: "10R", 2.5: "2.5YR", 5: "5YR", 7.5: "7.5YR", 10: "10YR", 12.5: "2.5Y", 15: "5Y"}


def nivel(nome, indice):
    """Resposta de campo pelo índice das tabelas; None quando o perfil não a traz."""
    return None if indice is None else ger.NIVEIS[nome][indice]


def pct(gkg):
    """g/kg para %."""
    return None if gkg is None else gkg / 10


def ler(caminho):
    """Um caso por perfil com classe do app e cor úmida a 50 cm."""
    casos = []
    for p in ger.ler_perfis(caminho)[1]:
        p["classe"] = ger.rotulo(p)
        x = ger.horizonte_em(p, 50)
        if not x or p["classe"] in (None, "outras"):
            continue
        topo = ger.horizonte_em(p, 10, com_cor=False) or {}
        h, v, c, neutra = x["umida"]
        pagina = PAGINAS[min(PAGINAS, key=lambda q, alvo=h: abs(q - alvo))]
        casos.append({
            "classe": p["classe"], "notacao": f"N{v:g}" if neutra else f"{pagina} {v:g}/{c:g}", "lat": p["lat"],
            "lon": p["lon"], "argila_a": pct(topo.get("argila")) if topo is not x else None, "argila": pct(x["argila"]),
            "t": x["t"], "v_pct": x["v_pct"], "m_pct": x["m_pct"], "ph": topo.get("ph"), "v_cima": topo.get("v_pct"),
            "t_cima": topo.get("t"), "m_cima": topo.get("m_pct"),
            "mo": None if topo.get("co") is None else topo["co"] * 1.724,
            "profundidade": nivel("profundidade", ger.nivel_profundidade(p)), "relevo": nivel("relevo", p["relevo"]),
            "drenagem": nivel("drenagem", p["drenagem"]),
            "cerosidade": nivel("cerosidade", ger.nivel_cerosidade(p["hz"])),
            "estrutura": nivel("estrutura", ger.nivel_estrutura(x["forma"]))})
    return casos


def no_app(casos, *opcoes):
    """Situação de cada critério no web/criterios.js."""
    lote = RAIZ / "ferramentas" / "criterios_lote.js"
    node = subprocess.run(["node", str(lote), *opcoes], input=json.dumps(casos), capture_output=True, text=True,
                          check=True)
    return json.loads(node.stdout)


def resumir(casos, lidos):
    """Por critério da classe do pedólogo: perfis em que dá para dizer, e a parte que atende e que não atende."""
    conta, classe = collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter)
    propria = fora = 0
    for caso, x in zip(casos, lidos):
        for item, situacao in x["propria"]:
            conta[item][situacao] += 1
        contra = caso["classe"] in x["contraditas"]
        propria += contra
        classe[caso["classe"]][contra] += 1
        fora += len(x["contraditas"])
    por_criterio = {}
    for item, c in sorted(conta.items()):
        n = c["atende"] + c["nao_atende"] + c["incerto"]
        if n >= 30:
            por_criterio[item] = {"n": n, "atende": round(c["atende"] / n, 3),
                                  "nao_atende": round(c["nao_atende"] / n, 3)}
    return {"perfis": len(casos), "propria_contradita": round(propria / len(casos), 4),
            "descartadas_media": round(fora / len(casos), 2), "por_criterio": por_criterio,
            "por_classe": {k: round(v[True] / (v[True] + v[False]), 3) for k, v in sorted(classe.items())}}


def com_o_motor(casos, lidos):
    """1ª classe do motor e 1ª que o medido não contradiz, nos perfis com argila, T e V medidos."""
    pares = [(c, x) for c, x in zip(casos, lidos) if x]
    certa = sum(c["classe"] == x["primeira"] for c, x in pares)
    depois = sum(c["classe"] == x["compativel"] for c, x in pares)
    trocas = [(c, x) for c, x in pares if x["primeira"] != x["compativel"]]
    faixa = {"dentro": [], "fora": []}   # pH, V, T e m da camada de cima, os quatro medidos: todos na faixa, ou algum fora
    for c, x in pares:
        if len(x["estimativas"]) == 4:
            faixa["dentro" if set(x["estimativas"]) == {"dentro"} else "fora"].append(c["classe"] == x["primeira"])
    return {"perfis": len(pares), "acerto_primeira": round(certa / len(pares), 4),
            "acerto_compativel": round(depois / len(pares), 4), "trocas": len(trocas),
            "trocas_que_acertam": sum(c["classe"] == x["compativel"] for c, x in trocas),
            "trocas_que_perdem": sum(c["classe"] == x["primeira"] for c, x in trocas),
            "medidas_na_faixa": {k: [len(v), round(sum(v) / len(v), 3)] for k, v in faixa.items()}}


if __name__ == "__main__":
    TODOS = ler(sys.argv[1])
    RESUMO = resumir(TODOS, no_app(TODOS))
    COMPLETOS = [c for c in TODOS if None not in (c["argila"], c["t"], c["v_pct"], c["lat"])]
    RESUMO["com_o_motor"] = com_o_motor(COMPLETOS, no_app(COMPLETOS, "--motor"))
    RESUMO["_sobre"] = "Perfis do BDSolos (Embrapa). Gerado por ferramentas/conferir_criterios.py."
    SAIDA.write_text(json.dumps(RESUMO, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(RESUMO, ensure_ascii=False, indent=1))
