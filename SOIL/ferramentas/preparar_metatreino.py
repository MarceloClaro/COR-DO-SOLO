"""Prepara o metatreino do GeoMaker Solo a partir do banco de análises de campo.

Entradas (qualquer combinação, repetidas ou não):
  * JSONL exportado pelo app ("Sobre" → Dados para pesquisa → Exportar banco);
  * JSONL anexado ao e-mail diário das 12 h (servidor/coleta_apps_script.gs);
  * CSV baixado da planilha do Apps Script (Arquivo → Fazer download → CSV).

Saídas (na pasta --saida):
  metatreino.csv            uma linha por análise com rótulo confirmado: grupo, divisão
                            treino/teste e as 23 características de cor que a rede do app usa;
  fila_laboratorio.csv      análises sem rótulo, das mais às menos valiosas para o laboratório;
  RELATORIO_METATREINO.md   resumo, desempenho do app atual, predição conformal e referências;
  resumo.json               os números do relatório, para comparar rodadas;
  conformal.json            α e q̂ para o app: copie para dados/ e rode ferramentas/sincronizar_web.py.

Regras que evitam os erros mais comuns em dados de ciência cidadã:
  * o rótulo é sempre a classe de referência (perfil descrito ou laboratório), nunca a
    previsão do próprio app: treinar com as próprias previsões só reforça os erros;
  * análises repetidas (mesmo id ou a mesma foto, pelo SHA-256) contam uma vez só;
  * a divisão treino/teste é por blocos: análises do mesmo aparelho ou da mesma célula
    espacial ficam sempre do mesmo lado (Roberts et al., 2017). Câmeras diferentes
    registram cores diferentes, e solos vizinhos se parecem; dividir ao acaso
    superestima a acurácia.

    python ferramentas/preparar_metatreino.py banco.jsonl planilha.csv --saida metatreino
"""
import argparse
import csv
import hashlib
import json
import math
import pathlib
import sys
from datetime import datetime, timezone

RAIZ = pathlib.Path(__file__).resolve().parents[1]
if str(RAIZ) not in sys.path:
    sys.path.insert(0, str(RAIZ))

from geomaker_solo.caracteristicas import NOMES  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo.dados import CLASSES  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo.pesquisa import kappa_cohen, wilson  # noqa: E402  # pylint: disable=wrong-import-position

KM_POR_GRAU = 111.32
NIVEL_ORDEM = {"alta": 0, "media": 1, "baixa": 2}

REFERENCIAS = [
    "Roberts, D. R. et al. (2017). Cross-validation strategies for data with temporal, spatial, "
    "hierarchical, or phylogenetic structure. Ecography, 40, 913–929. doi:10.1111/ecog.02881",
    "Huang, Y.-C., Padarian, J., Minasny, B. & McBratney, A. B. (2025). Using Monte Carlo conformal "
    "prediction to evaluate the uncertainty of deep-learning soil spectral models. SOIL, 11, 553–563. "
    "doi:10.5194/soil-11-553-2025",
    "Angelopoulos, A. N. & Bates, S. (2023). Conformal prediction: a gentle introduction. "
    "Foundations and Trends in Machine Learning, 16(4), 494–591. doi:10.1561/2200000101",
    "Settles, B. (2009). Active learning literature survey. Computer Sciences Technical Report 1648, "
    "University of Wisconsin–Madison.",
    "Wilson, E. B. (1927). Probable inference, the law of succession, and statistical inference. "
    "Journal of the American Statistical Association, 22(158), 209–212.",
    "Cohen, J. (1960). A coefficient of agreement for nominal scales. Educational and Psychological "
    "Measurement, 20(1), 37–46.",
]


# ---------------------------------------------------------------- leitura

def _num(v):
    if v is None or (isinstance(v, str) and v.strip() == ""):
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) else x


def _codigo(v):
    if v is None:
        return None
    s = str(v).strip().upper()
    return s or None


def _normalizar(o, origem_arquivo):
    reg = o.get("registro") or {}
    if isinstance(reg, str):
        reg = json.loads(reg)
    rot = o.get("rotulo") or {}
    cl = o.get("classificacao") or {}
    carac = o.get("caracteristicas")
    if isinstance(carac, str):
        carac = json.loads(carac or "null")
    top3 = []
    for k in (1, 2, 3):
        c, p = reg.get(f"classe_{k}"), _num(reg.get(f"prob_{k}"))
        if c and p is not None:
            top3.append((c, p))
    return {
        "id": str(o.get("id") or ""),
        "aparelho": o.get("aparelho") or "",
        "criado_em": o.get("criado_em") or reg.get("data_hora_utc") or "",
        "origem": o.get("origem") or "",
        "consentimento": o.get("consentimento") or "",
        "classe_pred": reg.get("classe_1") or cl.get("classe"),
        "prob_pred": _num(reg.get("prob_1", cl.get("prob"))),
        "classe_ref": _codigo(rot.get("classe_ref") or reg.get("classe_ref")),
        "bioma": reg.get("bioma") or cl.get("bioma") or "sem bioma",
        "latitude": _num(reg.get("latitude")),
        "longitude": _num(reg.get("longitude")),
        "umidade": reg.get("umidade") or "",
        "amostra": reg.get("amostra") or "",
        "caracteristicas": list(carac) if carac else None,
        "prioridade": o.get("prioridade_lab") if isinstance(o.get("prioridade_lab"), dict) else None,
        "foto_url": o.get("foto_url") or "",
        "top3": top3,
        "registro": reg,
        "arquivo_entrada": origem_arquivo,
    }


def _ler_planilha(caminho):
    csv.field_size_limit(min(sys.maxsize, 2**31 - 1))
    with caminho.open(encoding="utf-8-sig", newline="") as f:
        for linha in csv.DictReader(f):
            yield {
                "id": linha.get("id"), "aparelho": linha.get("aparelho"), "criado_em": linha.get("criado_em"),
                "origem": linha.get("origem"), "consentimento": linha.get("consentimento"),
                "rotulo": {"classe_ref": linha.get("classe_ref")},
                "prioridade_lab": {"nivel": linha["prioridade_lab"]} if linha.get("prioridade_lab") else None,
                "caracteristicas": linha.get("caracteristicas") or None,
                "foto_url": linha.get("foto_url"),
                "registro": linha.get("registro_json") or "{}",
            }


def _ler_jsonl(caminho):
    with caminho.open(encoding="utf-8") as f:
        for n, linha in enumerate(f, 1):
            if not linha.strip():
                continue
            try:
                yield json.loads(linha)
            except json.JSONDecodeError as erro:
                raise ValueError(f"{caminho.name}: linha {n} não é JSON válido ({erro.msg})") from None


def ler(caminhos):
    """Lê JSONL (app ou e-mail) e CSV (planilha) e devolve registros num formato só."""
    regs = []
    for caminho in map(pathlib.Path, caminhos):
        fonte = _ler_planilha(caminho) if caminho.suffix.lower() == ".csv" else _ler_jsonl(caminho)
        regs.extend(_normalizar(o, caminho.name) for o in fonte)
    return regs


# ---------------------------------------------------------------- limpeza

def _rotulo_valido(r):
    return r.get("classe_ref") in CLASSES


def deduplicar(regs):
    """Uma análise por id e por foto (SHA-256). Entre repetidas, fica a que tem rótulo confirmado."""
    unicos, por_chave, removidos = [], {}, 0
    for r in regs:
        chaves = ["id:" + r["id"]] if r.get("id") else []
        sha = (r.get("registro") or {}).get("sha256")
        if sha:
            chaves.append("sha:" + sha)
        pos = next((por_chave[c] for c in chaves if c in por_chave), None)
        if pos is None:
            pos = len(unicos)
            unicos.append(r)
        else:
            removidos += 1
            if _rotulo_valido(r) and not _rotulo_valido(unicos[pos]):
                unicos[pos] = r
        for c in chaves:
            por_chave.setdefault(c, pos)
    return unicos, removidos


def separar_rotulados(regs):
    """Rótulo confirmado = classe de referência com código do SiBCS do app."""
    rot = [r for r in regs if _rotulo_valido(r)]
    sem = [r for r in regs if not _rotulo_valido(r)]
    return rot, sem


# ---------------------------------------------------------------- divisão em blocos

def _celula(lat, lon, bloco_km):
    passo_lat = bloco_km / KM_POR_GRAU
    i = math.floor(lat / passo_lat)
    centro = (i + 0.5) * passo_lat
    passo_lon = bloco_km / (KM_POR_GRAU * max(math.cos(math.radians(centro)), 0.01))
    return f"c:{i}:{math.floor(lon / passo_lon)}"


def grupos(regs, bloco_km=50.0):
    """Grupos independentes: une análises do mesmo aparelho ou da mesma célula de bloco_km."""
    pai = {}

    def achar(x):
        pai.setdefault(x, x)
        while pai[x] != x:
            pai[x] = pai[pai[x]]
            x = pai[x]
        return x

    def unir(a, b):
        pai[achar(a)] = achar(b)

    for r in regs:
        no = "r:" + r["id"]
        achar(no)
        if r.get("aparelho"):
            unir(no, "a:" + r["aparelho"])
        if r.get("latitude") is not None and r.get("longitude") is not None:
            unir(no, _celula(r["latitude"], r["longitude"], bloco_km))
    nomes, saida = {}, {}
    for r in regs:
        raiz = achar("r:" + r["id"])
        nomes.setdefault(raiz, f"g{len(nomes) + 1:03d}")
        saida[r["id"]] = nomes[raiz]
    return saida


def dividir(regs, grupos_por_id, frac_teste=0.2, semente=42):
    """Sorteia grupos inteiros para o teste até chegar perto de frac_teste (reprodutível)."""
    tamanho = {}
    for r in regs:
        g = grupos_por_id[r["id"]]
        tamanho[g] = tamanho.get(g, 0) + 1
    divisao = {r["id"]: "treino" for r in regs}
    if len(tamanho) < 2 or frac_teste <= 0:
        return divisao
    ordem = sorted(tamanho, key=lambda g: hashlib.sha256(f"{semente}:{g}".encode()).hexdigest())
    alvo, n_teste, teste = frac_teste * len(regs), 0, []
    for g in ordem:
        if n_teste >= alvo or len(teste) == len(tamanho) - 1:
            break
        if n_teste + tamanho[g] - alvo <= alvo - n_teste:
            teste.append(g)
            n_teste += tamanho[g]
    if not teste:
        teste = [min(ordem, key=lambda g: tamanho[g])]
    teste = set(teste)
    for r in regs:
        if grupos_por_id[r["id"]] in teste:
            divisao[r["id"]] = "teste"
    return divisao


# ---------------------------------------------------------------- aprendizado ativo

def prioridade(r):
    """Mesma regra de web/coleta.js: instabilidade, entropia e margem pequena pedem laboratório."""
    estab = None if r.get("estabilidade") is None else float(r["estabilidade"])
    ent = 0.0 if r.get("entropia") is None else float(r["entropia"])
    if r.get("margem_1_2") is not None:
        margem = float(r["margem_1_2"])
    elif r.get("prob_1") is not None and r.get("prob_2") is not None:
        margem = r["prob_1"] - r["prob_2"]
    else:
        margem = 1.0
    score = max(0.0 if estab is None else 1 - estab, ent, 1 - min(1.0, margem / 0.5))
    score = math.floor(max(0.0, min(1.0, score)) * 1000 + 0.5) / 1000
    if (estab is not None and estab < 0.6) or margem < 0.1:
        nivel = "alta"
    elif (estab is not None and estab < 0.9) or ent > 0.6 or margem < 0.2:
        nivel = "media"
    else:
        nivel = "baixa"
    return {"score": score, "nivel": nivel}


def fila_laboratorio(sem_rotulo, n=30):
    """Os n registros sem rótulo mais prioritários para o laboratório (nível, escore, id)."""
    itens = []
    for r in sem_rotulo:
        p = prioridade(r.get("registro") or {})
        itens.append(dict(r, nivel=p["nivel"], score=p["score"]))
    itens.sort(key=lambda r: (NIVEL_ORDEM[r["nivel"]], -r["score"], r["id"]))
    return itens[:n]


# ---------------------------------------------------------------- predição conformal

def escore(r):
    """Não conformidade = 1 − p(classe verdadeira); fora do top-3 do app, p = 0 (conservador)."""
    p = next((p for c, p in r["top3"] if c == r["classe_ref"]), 0.0)
    return 1.0 - p


def quantil_conformal(escores, alfa=0.1):
    """Quantil da predição conformal: o ⌈(n + 1)(1 − α)⌉-ésimo menor escore (infinito se n for pequeno)."""
    n = len(escores)
    k = math.ceil((n + 1) * (1 - alfa) - 1e-9)
    if n == 0 or k > n:
        return math.inf
    return sorted(escores)[k - 1]


def conjunto(r, q):
    """Classes com p ≥ 1 − q̂. None = não dá para fechar o conjunto só com o top-3 (todas as classes)."""
    limiar = 1 - q
    if not r["top3"] or limiar <= min(p for _, p in r["top3"]):
        return None
    return [c for c, p in r["top3"] if p >= limiar]


# ---------------------------------------------------------------- relatório

def _pct(x):
    return "—" if x is None else f"{100 * x:.1f}%".replace(".", ",")


def _dec(x, casas=3):
    if x is None:
        return "—"
    if isinstance(x, float) and math.isinf(x):
        return "∞"
    return f"{x:.{casas}f}".replace(".", ",")


def _desempenho(regs):
    ref = [r["classe_ref"] for r in regs]
    pred = [r["classe_pred"] for r in regs]
    acertos = sum(a == b for a, b in zip(ref, pred))
    n = len(regs)
    ic = wilson(acertos, n)
    return {"n": n, "acertos": acertos, "acuracia": acertos / n if n else None, "ic95": list(ic),
            "kappa": kappa_cohen(ref, pred) if n else None}


def _tabela_por(regs, chave, titulo):
    grupos_ = {}
    for r in regs:
        grupos_.setdefault(r.get(chave) or "—", []).append(r)
    linhas = [f"### {titulo}", "", f"| {titulo.split()[-1].capitalize()} | n | Acurácia | IC 95% (Wilson) |",
              "|---|---:|---:|---|"]
    for k in sorted(grupos_, key=lambda k: (-len(grupos_[k]), k)):
        d = _desempenho(grupos_[k])
        linhas.append(f"| {k} | {d['n']} | {_pct(d['acuracia'])} | {_pct(d['ic95'][0])} – {_pct(d['ic95'][1])} |")
    return linhas


def relatorio(info):
    """Relatório do metatreino em Markdown: resumo, divisão em blocos, desempenho e predição conformal."""
    d, c = info["desempenho"], info["conformal"]
    L = [
        "# Metatreino do GeoMaker Solo – conjunto de dados",
        "",
        f"Gerado em {info['gerado_em']} a partir de: {', '.join(info['entradas'])}.",
        "",
        "## Resumo",
        "",
        "| Item | Valor |", "|---|---:|",
        f"| Análises recebidas | {info['recebidos']} |",
        f"| Repetidas removidas (mesmo id ou mesma foto) | {info['duplicados']} |",
        f"| Com rótulo confirmado (entram no metatreino) | {info['rotulados']} |",
        f"| Sem rótulo (candidatas ao laboratório) | {info['sem_rotulo']} |",
        f"| Rotuladas sem as 23 características (não treinam a rede) | {info['sem_caracteristicas']} |",
        f"| Aparelhos | {info['aparelhos']} |",
        f"| Grupos independentes | {info['grupos']} |",
        f"| Treino / teste | {info['treino']} / {info['teste']} |",
        "",
        "Regra de ouro: o rótulo é a classe de referência (perfil descrito ou laboratório), "
        "nunca a previsão do próprio app. Análises sem referência não entram no treino.",
        "",
        "## Divisão em blocos",
        "",
        f"Análises do mesmo aparelho ou da mesma célula de {_dec(info['bloco_km'], 0)} km ficam no mesmo grupo, "
        "e cada grupo vai inteiro para o treino ou para o teste (validação cruzada em blocos, Roberts et al., 2017). "
        "Assim o teste mede o que importa no campo: um celular novo, num lugar novo. "
        f"Fração pedida para o teste: {_pct(info['frac_teste'])}; semente {info['semente']}.",
        "",
        "## Desempenho do app atual nos rótulos confirmados",
        "",
        "O modelo que está no app não viu estas análises, então todas servem para avaliá-lo.",
        "",
        f"- Acurácia: **{_pct(d['acuracia'])}** ({d['acertos']} de {d['n']}), "
        f"IC 95% de Wilson {_pct(d['ic95'][0])} – {_pct(d['ic95'][1])}",
        f"- kappa de Cohen: {_dec(d['kappa'])}",
        "",
        *_tabela_por(info["_rotulados"], "aparelho", "Por aparelho"),
        "",
        "Diferenças grandes entre aparelhos indicam efeito da câmera: peça fotos com cartão de referência "
        "branco/cinza e use o balanço de branco do app.",
        "",
        *_tabela_por(info["_rotulados"], "bioma", "Por bioma"),
        "",
        "## Predição conformal",
        "",
        "Conjunto de classes com cobertura garantida (split conformal; Angelopoulos & Bates, 2023; "
        "em solos, Huang et al., 2025). Escore de não conformidade = 1 − p(classe verdadeira), com as "
        "probabilidades do top-3 do app; calibrado no grupo de treino e conferido no de teste.",
        "",
        f"- α = {_dec(c['alfa'], 2)} (cobertura desejada {_pct(1 - c['alfa'])}); calibração n = {c['n_calibracao']}",
        f"- q̂ = {_dec(c['qhat'])} → entram no conjunto as classes com p ≥ {_dec(max(0.0, 1 - c['qhat']))}",
        f"- Cobertura no teste: {_pct(c['cobertura'])} (n = {c['n_teste']}); tamanho médio do conjunto: "
        f"{_dec(c['tamanho_medio'], 2)}; conjuntos que precisariam de classes fora do top-3: {c['indeterminados']}",
        "",
        ("Com poucas análises de calibração q̂ fica infinito (o conjunto vira todas as classes): é o método "
         "avisando que ainda não há dados para garantir a cobertura."
         if math.isinf(c["qhat"]) else
         "A garantia de cobertura vale em média; com poucas análises de teste a cobertura observada oscila."),
        "",
        "## Fila de laboratório",
        "",
        "Aprendizado ativo (Settles, 2009): as análises sem rótulo em que o app está mais inseguro são as "
        "que mais ensinam ao modelo quando recebem análise de laboratório. Lista completa em "
        "`fila_laboratorio.csv`.",
        "",
        "| # | Amostra | Aparelho | Previsão | Prioridade | Escore |",
        "|---:|---|---|---|---|---:|",
    ]
    for i, f in enumerate(info["_fila"][:15], 1):
        L.append(f"| {i} | {f.get('amostra') or f['id']} | {f.get('aparelho', '')} | {f.get('classe_pred') or '—'} | "
                 f"{f['nivel']} | {_dec(f['score'])} |")
    L += [
        "",
        "## Próximos passos",
        "",
        "1. Treine com as linhas `divisao = treino` de `metatreino.csv` (as colunas de características são as "
        "mesmas que a rede MLP do app usa) e avalie só nas linhas `teste`.",
        "2. Recalibre o conformal com um conjunto que o novo modelo não viu.",
        "3. Leve o modelo ao app (`ferramentas/sincronizar_web.py`) e gere o APK de novo.",
        "4. Copie `conformal.json` para `SOIL/dados/` e rode `ferramentas/sincronizar_web.py`: o laudo passa a mostrar "
        "o conjunto conformal calibrado, com cobertura garantida, no lugar do conjunto Monte Carlo.",
        "",
        "## Referências",
        "",
        *[f"- {ref}" for ref in REFERENCIAS],
        "",
    ]
    return "\n".join(L)


# ---------------------------------------------------------------- linha de comando

def _finito(x):
    """JSON não tem infinito: q̂ infinito vira null."""
    if isinstance(x, dict):
        return {k: _finito(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_finito(v) for v in x]
    return None if isinstance(x, float) and math.isinf(x) else x


def _escrever_csv(caminho, campos, linhas):
    with caminho.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=campos, extrasaction="ignore")
        w.writeheader()
        w.writerows(linhas)


def main(argv=None):
    """Linha de comando: lê as entradas e grava metatreino.csv, fila_laboratorio.csv, o relatório e resumo.json."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("entradas", nargs="+", help="arquivos .jsonl (app ou e-mail) e .csv (planilha)")
    ap.add_argument("--saida", default="metatreino", help="pasta de saída (padrão: metatreino)")
    ap.add_argument("--bloco-km", type=float, default=50.0, help="lado da célula espacial em km (padrão 50)")
    ap.add_argument("--teste", type=float, default=0.2, help="fração das análises rotuladas no teste (padrão 0,2)")
    ap.add_argument("--semente", type=int, default=42)
    ap.add_argument("--alfa", type=float, default=0.1, help="erro tolerado na predição conformal (padrão 0,1)")
    ap.add_argument("--fila", type=int, default=30, help="tamanho da fila de laboratório (padrão 30)")
    args = ap.parse_args(argv)

    todos = ler(args.entradas)
    unicos, duplicados = deduplicar(todos)
    rot, sem = separar_rotulados(unicos)
    g = grupos(rot, args.bloco_km)
    div = dividir(rot, g, args.teste, args.semente)
    treino = [r for r in rot if div[r["id"]] == "treino"]
    teste = [r for r in rot if div[r["id"]] == "teste"]

    qhat = quantil_conformal([escore(r) for r in treino], args.alfa)
    conjuntos = [conjunto(r, qhat) if not math.isinf(qhat) else None for r in teste]
    cobertos = [c is None or r["classe_ref"] in c for r, c in zip(teste, conjuntos)]
    tamanhos = [len(CLASSES) if c is None else len(c) for c in conjuntos]
    fila = fila_laboratorio(sem, args.fila)

    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)
    campos = ["id", "aparelho", "grupo", "divisao", "classe_ref", "classe_pred", "prob_pred", "umidade", "bioma",
              "latitude", "longitude", "criado_em", "amostra", "sha256", *NOMES]
    linhas = []
    for r in rot:
        linha = {k: r.get(k) for k in campos}
        linha.update(grupo=g[r["id"]], divisao=div[r["id"]], sha256=r["registro"].get("sha256", ""))
        for nome, v in zip(NOMES, r["caracteristicas"] or []):
            linha[nome] = v
        linhas.append(linha)
    _escrever_csv(saida / "metatreino.csv", campos, linhas)
    _escrever_csv(saida / "fila_laboratorio.csv",
                  ["posicao", "id", "aparelho", "amostra", "classe_pred", "prob_pred", "nivel", "score", "bioma",
                   "latitude", "longitude", "criado_em", "foto_url"],
                  [dict(f, posicao=i) for i, f in enumerate(fila, 1)])

    desempenho = _desempenho(rot)
    resumo = {
        "gerado_em": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "entradas": [pathlib.Path(e).name for e in args.entradas],
        "recebidos": len(todos), "duplicados": duplicados, "unicos": len(unicos),
        "rotulados": len(rot), "sem_rotulo": len(sem),
        "sem_caracteristicas": sum(1 for r in rot if not r["caracteristicas"]),
        "aparelhos": len({r["aparelho"] for r in unicos if r["aparelho"]}),
        "grupos": len(set(g.values())), "treino": len(treino), "teste": len(teste),
        "bloco_km": args.bloco_km, "frac_teste": args.teste, "semente": args.semente,
        "desempenho": desempenho,
        "conformal": {"alfa": args.alfa, "n_calibracao": len(treino), "qhat": qhat, "n_teste": len(teste),
                      "cobertura": sum(cobertos) / len(teste) if teste else None,
                      "tamanho_medio": sum(tamanhos) / len(teste) if teste else None,
                      "indeterminados": sum(c is None for c in conjuntos)},
    }
    (saida / "RELATORIO_METATREINO.md").write_text(
        relatorio(dict(resumo, _rotulados=rot, _fila=fila)), encoding="utf-8")
    (saida / "resumo.json").write_text(json.dumps(_finito(resumo), ensure_ascii=False, indent=2), encoding="utf-8")
    c = resumo["conformal"]
    conformal = {
        "_sobre": "Predição conformal do GeoMaker Solo. Copie para SOIL/dados/conformal.json e rode "
                  "ferramentas/sincronizar_web.py; qhat = null mantém o conjunto Monte Carlo (não calibrado).",
        "alfa": args.alfa,
        "qhat": None if math.isinf(qhat) else qhat,
        "n_calibracao": len(treino),
        "fonte": (f"preparar_metatreino.py · {len(treino)} análises de calibração, "
                  f"{len({r['aparelho'] for r in treino if r['aparelho']})} aparelho(s) · cobertura no teste "
                  + ("—" if c["cobertura"] is None else f"{100 * c['cobertura']:.1f}%".replace(".", ","))
                  + f" (n = {len(teste)})"),
        "gerado_em": resumo["gerado_em"],
    }
    (saida / "conformal.json").write_text(json.dumps(conformal, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(rot)} análises rotuladas ({len(treino)} treino / {len(teste)} teste), "
          f"{len(sem)} sem rótulo. Relatório: {saida / 'RELATORIO_METATREINO.md'}")
    return resumo


if __name__ == "__main__":
    main()
