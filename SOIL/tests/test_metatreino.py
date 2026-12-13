"""Testes da preparação do metatreino (ferramentas/preparar_metatreino.py).

    cd SOIL && python -m pytest -q tests/test_metatreino.py

O banco de pesquisa chega em três formatos: o JSONL exportado pelo próprio app
("Sobre" → Exportar banco), o JSONL anexado ao e-mail diário das 12 h e o CSV da
planilha do Apps Script. Os três têm de virar o mesmo conjunto de dados.
"""
import csv
import json
import math
import shutil
import subprocess

import pytest

from ferramentas import preparar_metatreino as MT
from geomaker_solo.caracteristicas import NOMES

COLUNAS_PLANILHA = ["recebido_ms", "id", "criado_em", "aparelho", "app_versao", "origem", "consentimento",
                    "classe", "nome", "ordem", "bioma", "confianca", "prob", "estabilidade", "prioridade_lab",
                    "classe_ref", "rotulo_confirmado", "acerto", "munsell_umida_ref", "munsell_umida", "latitude",
                    "longitude", "amostra", "foto_url", "caracteristicas", "registro_json"]


def reg(sha, classe="LV", probs=(0.7, 0.2, 0.1), outras=("PV", "LA"), lat=-15.78, lon=-47.93,
        estab=0.95, entropia=0.3, ref=None, amostra="a"):
    """Registro de análise de exemplo (campos do CSV do app), com valores ajustáveis."""
    return {
        "amostra": amostra, "arquivo": amostra + ".jpg", "sha256": sha, "data_hora_utc": "2026-12-01T12:00:00Z",
        "latitude": lat, "longitude": lon, "bioma": "Cerrado", "umidade": "umido",
        "classe_1": classe, "nome_1": "Nome " + classe, "prob_1": probs[0],
        "classe_2": outras[0], "prob_2": probs[1], "classe_3": outras[1], "prob_3": probs[2],
        "confianca": "alta", "estabilidade": estab, "entropia": entropia,
        "margem_1_2": round(probs[0] - probs[1], 4), "munsell_umida": "2.5YR 3/6",
        "classe_ref": ref, "munsell_umida_ref": None,
    }


def pacote(id_, aparelho, r, ref=None, prioridade=None, carac=True):
    """Pacote de coleta de exemplo, como o app envia, feito a partir de um registro."""
    return {
        "id": id_, "esquema": 1, "criado_em": r["data_hora_utc"], "origem": "amostra", "aparelho": aparelho,
        "app_versao": "1.2.0",
        "classificacao": {"classe": r["classe_1"], "nome": r["nome_1"], "ordem": "", "bioma": r["bioma"],
                          "confianca": r["confianca"], "prob": r["prob_1"], "estabilidade": r["estabilidade"]},
        "rotulo": {"classe_ref": ref, "munsell_umida_ref": None, "munsell_seca_ref": None,
                   "confirmado": ref is not None, "acerto": None if ref is None else ref == r["classe_1"]},
        "prioridade_lab": prioridade,
        "registro": dict(r, classe_ref=ref),
        "caracteristicas": [float(i) for i in range(23)] if carac else None,
        "foto_miniatura": None, "enviado": False,
    }


def escrever_jsonl(caminho, objetos):
    """Grava os objetos em um arquivo JSON Lines e devolve o caminho."""
    caminho.write_text("".join(json.dumps(o) + "\n" for o in objetos), encoding="utf-8")
    return caminho


def escrever_planilha(caminho, pacotes):
    """Grava os pacotes em CSV, no formato da planilha de coleta."""
    with caminho.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(COLUNAS_PLANILHA)
        for p in pacotes:
            c, rot, r = p["classificacao"], p["rotulo"], p["registro"]
            w.writerow([1765000000000, p["id"], p["criado_em"], p["aparelho"], p["app_versao"], p["origem"],
                        "resultados", c["classe"], c["nome"], c["ordem"], c["bioma"], c["confianca"], c["prob"],
                        c["estabilidade"], "", rot["classe_ref"] or "", "TRUE" if rot["confirmado"] else "FALSE",
                        "", "", r["munsell_umida"], r["latitude"], r["longitude"], r["amostra"], "",
                        json.dumps(p["caracteristicas"]), json.dumps(r)])
    return caminho


def test_le_os_tres_formatos_do_banco(tmp_path):
    p1 = pacote("id1", "ap-1", reg("s1"), ref="lv")
    p2 = pacote("id2", "ap-2", reg("s2", classe="PV"), ref=None)
    p3 = pacote("id3", "ap-3", reg("s3", classe="RQ"), ref="RQ")
    # e-mail das 12 h: formato enxuto do resumoDiario (sem "classificacao")
    email = {"id": "id2", "aparelho": "ap-2", "criado_em": p2["criado_em"], "consentimento": "resultados",
             "rotulo": {"classe_ref": None, "confirmado": False}, "caracteristicas": p2["caracteristicas"],
             "foto_url": None, "registro": p2["registro"]}
    regs = MT.ler([escrever_jsonl(tmp_path / "app.jsonl", [p1]),
                   escrever_jsonl(tmp_path / "email.jsonl", [email]),
                   escrever_planilha(tmp_path / "planilha.csv", [p3])])
    assert [r["id"] for r in regs] == ["id1", "id2", "id3"]
    assert [r["classe_pred"] for r in regs] == ["LV", "PV", "RQ"]
    assert [r["classe_ref"] for r in regs] == ["LV", None, "RQ"]  # normaliza para maiúsculas
    assert [r["aparelho"] for r in regs] == ["ap-1", "ap-2", "ap-3"]
    assert all(len(r["caracteristicas"]) == 23 for r in regs)
    assert regs[2]["latitude"] == pytest.approx(-15.78) and regs[2]["registro"]["sha256"] == "s3"
    assert regs[0]["top3"] == [("LV", 0.7), ("PV", 0.2), ("LA", 0.1)]


def test_le_jsonl_ignora_linhas_vazias_e_acusa_linha_invalida(tmp_path):
    arq = tmp_path / "a.jsonl"
    arq.write_text(json.dumps(pacote("x", "ap", reg("s"))) + "\n\n", encoding="utf-8")
    assert len(MT.ler([arq])) == 1
    arq.write_text("{quebrado\n", encoding="utf-8")
    with pytest.raises(ValueError, match="linha 1"):
        MT.ler([arq])


def test_so_rotulos_confirmados_e_sem_duplicatas(tmp_path):
    base = [
        pacote("a", "ap-1", reg("s1"), ref="LV"),
        pacote("a", "ap-1", reg("s1"), ref="LV"),          # mesmo envio repetido
        pacote("b", "ap-9", reg("s1"), ref="LV"),          # mesma foto, app reinstalado
        pacote("c", "ap-1", reg("s2"), ref="XX"),          # código fora do SiBCS do app
        pacote("d", "ap-1", reg("s3"), ref=None),          # sem rótulo
        pacote("e", "ap-2", reg("s4", classe="PV"), ref="pva"),
    ]
    regs = MT.ler([escrever_jsonl(tmp_path / "b.jsonl", base)])
    unicos, removidos = MT.deduplicar(regs)
    assert [r["id"] for r in unicos] == ["a", "c", "d", "e"] and removidos == 2
    rot, sem = MT.separar_rotulados(unicos)
    assert [r["id"] for r in rot] == ["a", "e"]
    assert [r["id"] for r in sem] == ["c", "d"]
    # o rótulo é sempre a referência, nunca a previsão do app
    assert [r["classe_ref"] for r in rot] == ["LV", "PVA"]


def test_divisao_em_blocos_sem_vazamento_de_aparelho_nem_de_local():
    regs = []
    k = 0
    for ap in range(6):
        for j in range(5):
            k += 1
            # cada aparelho trabalha numa região; o aparelho 5 visita a região do aparelho 0
            lat = -3.0 - 2.0 * (ap if ap < 5 else 0) - 0.01 * j
            regs.append({"id": f"r{k}", "aparelho": f"ap-{ap}", "latitude": lat, "longitude": -40.0,
                         "classe_ref": "LV", "registro": {"sha256": f"s{k}"}})
    regs.append({"id": "sem-gps", "aparelho": "ap-3", "latitude": None, "longitude": None,
                 "classe_ref": "LV", "registro": {"sha256": "sx"}})
    grupos = MT.grupos(regs, bloco_km=50)
    assert grupos["r1"] == grupos["r26"]              # mesmo local, aparelhos diferentes
    assert grupos["sem-gps"] == grupos["r16"]         # sem GPS: fica no grupo do aparelho
    assert len(set(grupos.values())) == 5
    div = MT.dividir(regs, grupos, frac_teste=0.3, semente=7)
    assert div == MT.dividir(regs, grupos, frac_teste=0.3, semente=7)  # reprodutível
    for campo in ("aparelho",):
        treino = {r[campo] for r in regs if div[r["id"]] == "treino"}
        teste = {r[campo] for r in regs if div[r["id"]] == "teste"}
        assert not treino & teste
    g_treino = {grupos[i] for i, d in div.items() if d == "treino"}
    g_teste = {grupos[i] for i, d in div.items() if d == "teste"}
    assert g_treino and g_teste and not g_treino & g_teste
    n_teste = sum(d == "teste" for d in div.values())
    assert 0.2 <= n_teste / len(regs) <= 0.5


def test_um_unico_grupo_fica_todo_no_treino():
    regs = [{"id": str(i), "aparelho": "ap", "latitude": None, "longitude": None} for i in range(4)]
    div = MT.dividir(regs, MT.grupos(regs), frac_teste=0.25, semente=1)
    assert set(div.values()) == {"treino"}


def test_prioridade_igual_a_do_app():
    casos = [reg("a", estab=0.5), reg("b", estab=0.95, probs=(0.45, 0.4, 0.15)),
             reg("c", estab=0.8, entropia=0.2), reg("d", estab=0.99, entropia=0.7),
             reg("e", estab=0.99, entropia=0.1), dict(reg("f"), estabilidade=None, margem_1_2=None)]
    py = [MT.prioridade(r) for r in casos]
    assert [p["nivel"] for p in py] == ["alta", "alta", "media", "media", "baixa", "baixa"]
    if not shutil.which("node"):
        pytest.skip("node não instalado")
    codigo = ("const C=require('./web/coleta.js');const casos=JSON.parse(process.argv[1]);"
              "console.log(JSON.stringify(casos.map(C.prioridade)))")
    saida = subprocess.run(["node", "-e", codigo, json.dumps(casos)], capture_output=True, text=True,
                           check=True, cwd=MT.RAIZ).stdout
    assert json.loads(saida) == py


def test_fila_de_laboratorio_so_sem_rotulo_e_por_prioridade():
    sem = [{"id": "baixa", "registro": reg("1", estab=0.99, entropia=0.1), "prioridade": None},
           {"id": "alta", "registro": reg("2", estab=0.3), "prioridade": None},
           {"id": "media", "registro": reg("3", estab=0.8), "prioridade": None}]
    fila = MT.fila_laboratorio(sem, n=2)
    assert [f["id"] for f in fila] == ["alta", "media"]
    assert fila[0]["nivel"] == "alta" and fila[0]["score"] >= fila[1]["score"]


def test_conformal_split_quantil_e_conjuntos():
    # escores 1 - p(classe verdadeira) = 0.1, 0.2, ..., 1.0
    calib = [{"classe_ref": "LV", "top3": [("LV", round(1 - s / 10, 2)), ("PV", 0.0), ("LA", 0.0)]}
             for s in range(1, 10)]
    calib.append({"classe_ref": "RQ", "top3": [("LV", 0.6), ("PV", 0.3), ("LA", 0.1)]})  # fora do top-3
    assert [MT.escore(r) for r in calib] == pytest.approx([i / 10 for i in range(1, 11)])
    q = MT.quantil_conformal([MT.escore(r) for r in calib], alfa=0.2)
    assert q == pytest.approx(0.9)  # ceil((10+1)(1-0.2)) = 9º menor escore
    assert MT.conjunto({"top3": [("LV", 0.55), ("PV", 0.3), ("LA", 0.15)]}, 0.5) == ["LV"]
    assert MT.conjunto({"top3": [("LV", 0.55), ("PV", 0.3), ("LA", 0.15)]}, 0.75) == ["LV", "PV"]
    assert MT.conjunto({"top3": [("LV", 0.55), ("PV", 0.3), ("LA", 0.15)]}, 1.0) is None  # todas as classes
    assert math.isinf(MT.quantil_conformal([0.1, 0.2], alfa=0.1))  # calibração pequena demais


def test_linha_de_comando_gera_conjunto_fila_e_relatorio(tmp_path):
    pacotes = []
    k = 0
    for ap in range(5):
        for j in range(6):
            k += 1
            ref = None if j == 5 else ("LV" if j % 2 else "PV")
            r = reg(f"s{k}", classe="LV", lat=-3 - 2 * ap, lon=-40 - 0.01 * j,
                    estab=0.4 if j == 5 else 0.95, amostra=f"A{k}")
            pacotes.append(pacote(f"id{k}", f"ap-{ap}", r, ref=ref))
    entrada = escrever_jsonl(tmp_path / "banco.jsonl", pacotes + pacotes[:3])
    saida = tmp_path / "saida"
    resumo = MT.main([str(entrada), "--saida", str(saida), "--teste", "0.4", "--alfa", "0.2", "--fila", "3"])
    assert resumo["recebidos"] == 33 and resumo["duplicados"] == 3
    assert resumo["rotulados"] == 25 and resumo["sem_rotulo"] == 5

    with (saida / "metatreino.csv").open(encoding="utf-8") as f:
        linhas = list(csv.DictReader(f))
    assert len(linhas) == 25
    assert {"id", "aparelho", "grupo", "divisao", "classe_ref", "classe_pred", "umidade"} <= set(linhas[0])
    assert all(n in linhas[0] for n in NOMES)
    assert {l["divisao"] for l in linhas} == {"treino", "teste"}
    por_div = {}
    for l in linhas:
        por_div.setdefault(l["aparelho"], set()).add(l["divisao"])
    assert all(len(v) == 1 for v in por_div.values())

    with (saida / "fila_laboratorio.csv").open(encoding="utf-8") as f:
        fila = list(csv.DictReader(f))
    assert len(fila) == 3 and all(l["nivel"] == "alta" for l in fila)

    md = (saida / "RELATORIO_METATREINO.md").read_text(encoding="utf-8")
    for trecho in ("Metatreino", "Divisão em blocos", "Roberts", "Wilson", "kappa", "Por aparelho",
                   "Por bioma", "conformal", "Fila de laboratório", "nunca a previsão"):
        assert trecho in md, trecho
    assert json.loads((saida / "resumo.json").read_text(encoding="utf-8"))["rotulados"] == 25
    # parâmetros para o app (copiar para dados/ e rodar sincronizar_web.py)
    conf = json.loads((saida / "conformal.json").read_text(encoding="utf-8"))
    assert conf["alfa"] == 0.2 and conf["n_calibracao"] == resumo["treino"]
    assert conf["qhat"] is None or 0 <= conf["qhat"] <= 1
    assert "preparar_metatreino" in conf["fonte"]
