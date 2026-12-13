"""Laudo em Markdown com o resultado da análise.

Segue, no que cabe a um texto corrido, as mesmas regras do laudo em PDF do aplicativo (web/relatorio.js):
- autoria no topo e no fim: Prof. Marcelo Claro, com ORCID;
- Embrapa: classes do SiBCS em maiúsculas com o símbolo, granulometria e matéria orgânica em g/kg;
- IBGE: coordenadas com hemisfério e sistema geodésico;
- ABNT: citações autor-data (NBR 10520) e referências em ordem alfabética, com o título em destaque (NBR 6023).
"""
from datetime import datetime

from .cor import formatar_munsell
from .dados import AUTOR
from . import territorio as T


HORIZONTE = {"A": "A (superficial)", "B": "B (subsuperficial)"}
ROTULO_TEXTURA = {"arenosa": "arenosa", "media": "média", "argilosa": "argilosa", "muito_argilosa": "muito argilosa"}
MESES_ABNT = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."]

# Referências (ABNT NBR 6023): id → (autoria, título em destaque, restante). O mesmo texto do laudo em PDF do aplicativo
# (REFS em web/relatorio.js); tests/test_apk.py confere letra por letra.
REFS = {
    "claro": (
        "CLARO, M. ",
        "GeoMaker Solo",
        ": triagem de solos por imagem segundo os critérios de cor do SiBCS. Versão {versao}. "
        "GeoMaker, {ano}. Aplicativo para Android. Disponível em: {projeto}. Acesso em: {acesso}.",
    ),
    "ibge2004": (
        "IBGE. ",
        "Mapa de biomas do Brasil",
        ": primeira aproximação. Rio de Janeiro: IBGE, 2004. 1 mapa. Escala 1:5.000.000.",
    ),
    "ibge2015": (
        "IBGE. ",
        "Manual técnico de pedologia",
        ". 3. ed. Rio de Janeiro: IBGE, 2015. (Manuais técnicos em geociências, n. 4).",
    ),
    "munsell": ("MUNSELL COLOR. ", "Munsell soil color charts", ". Grand Rapids: Munsell Color, 2009."),
    "santos2015": (
        "SANTOS, R. D. dos et al. ",
        "Manual de descrição e coleta de solo no campo",
        ". 7. ed. rev. e ampl. Viçosa, MG: SBCS, 2015.",
    ),
    "santos2018": (
        "SANTOS, H. G. dos et al. ",
        "Sistema Brasileiro de Classificação de Solos",
        ". 5. ed. rev. e ampl. Brasília, DF: Embrapa, 2018.",
    ),
    "sousa": (
        "SOUSA, D. M. G. de; LOBATO, E. (ed.). ",
        "Cerrado",
        ": correção do solo e adubação. 2. ed. Brasília, DF: Embrapa Informação Tecnológica, 2004.",
    ),
    "teixeira": (
        "TEIXEIRA, P. C. et al. (ed.). ",
        "Manual de métodos de análise de solo",
        ". 3. ed. rev. e ampl. Brasília, DF: Embrapa, 2017.",
    ),
}


def _pct(x):
    return f"{100 * x:.0f}%"


def _br(x, casas=0):
    """Número com vírgula decimal."""
    return f"{x:.{casas}f}".replace(".", ",")


def _g_kg(p):
    """Percentagem em massa → g/kg, a unidade dos métodos de análise de solo da Embrapa."""
    return f"{10 * p:.0f} g/kg"


def nome_sibcs(c):
    """Classe na grafia do SiBCS: 1º e 2º níveis em maiúsculas, seguidos do símbolo. Ex.: LATOSSOLO VERMELHO (LV)."""
    return f"{c['nome'].upper()} ({c['codigo']})"


def _graus_min_seg(v, pos, neg):
    a = abs(v)
    g = int(a)
    m = int((a - g) * 60)
    s = (a - g - m / 60) * 3600
    if s >= 59.95:
        s, m = 0, m + 1
    if m >= 60:
        m, g = 0, g + 1
    return f"{g}°{m:02d}'{'0' if s < 10 else ''}{_br(s, 1)}\" {neg if v < 0 else pos}"


def coordenadas(lat, lon):
    """Coordenadas como o IBGE apresenta: graus decimais, graus-minutos-segundos com hemisfério e o datum."""
    return (f"{_br(lat, 5)}°, {_br(lon, 5)}° ({_graus_min_seg(lat, 'N', 'S')}, {_graus_min_seg(lon, 'E', 'W')}; "
            "WGS 84, compatível com o SIRGAS 2000 na precisão deste trabalho)")


def referencias(ids, data=None):
    """Referências em Markdown na ABNT NBR 6023: ordem alfabética, título em negrito e "et al." em itálico."""
    data = data or datetime.now()
    campos = {"versao": AUTOR["versao"], "ano": data.year, "projeto": AUTOR["projeto"],
              "acesso": f"{data.day} {MESES_ABNT[data.month - 1]} {data.year}"}
    lista = []
    for i in set(ids):
        autoria, titulo, resto = REFS[i]
        lista.append(f"{autoria}**{titulo}**{resto}".format(**campos).replace("et al.", "*et al.*"))
    return sorted(lista, key=lambda r: r.replace("*", "").upper())


def _secoes_territorio(res, territorio):
    """Mineralogia provável (sempre) e, com o levantamento automático do ponto, as camadas, solos, relevo e biomassa."""
    lev = (territorio or {}).get("lev")
    top = res["classes"][0]["codigo"]
    linhas = []
    mi = T.mineralogia(
        top, (lev or {}).get("pedologia"), (lev or {}).get("geologia"), res["indice_avermelhamento"]["interpretacao"]
    )
    if mi:
        linhas += (
            ["", "## Mineralogia provável"]
            + [f"- **{i['base']}:** {i['texto']}" for i in mi["itens"]]
            + [f"- {mi['nota']}"]
        )
    if not lev or res["entrada"]["lat"] is None:
        return linhas
    mun = lev.get("municipio")
    linhas += [
        "",
        "## Levantamento automático do ponto",
        f"*Consulta de {lev['quando']} a serviços públicos (só as coordenadas saíram do computador).*",
        "",
        (f"- Município: {mun['nome']} – {mun['uf']} (IBGE {mun['ibge']})" if mun else "- Município: não identificado"),
        f"- {T.resumo(lev)}",
        "",
        "| Camada | Resultado |",
        "|---|---|",
    ]
    linhas += [
        f"| {'**' if r['alerta'] else ''}{r['camada']}{'**' if r['alerta'] else ''} | {r['texto'].replace('|', '/')} |"
        for r in lev["resultados"]
    ]
    cruz = T.cruzar_pedologia(lev.get("pedologia"), top)
    extras = [
        ("Solos", cruz["texto"] if cruz else None),
        ("SoilGrids", (lev.get("soilgrids") or {}).get("texto")),
        ("Relevo", (territorio.get("terreno") or {}).get("texto")),
        ("Vegetação e biomassa", (lev.get("biomassa") or {}).get("texto")),
    ]
    linhas += [""] + [f"- **{k}:** {v}" for k, v in extras if v]
    linhas.append(
        "- O levantamento orienta a vistoria e não substitui a certidão de matrícula nem o mapa do ONR "
        "(mapa.onr.org.br)."
    )
    return linhas


def gerar_laudo(res, rec=None, nome_amostra="amostra", territorio=None, data=None):
    """Laudo em Markdown. territorio: {"lev": territorio.levantar(...), "terreno": territorio.mapas(...)["terreno"]}.
    data: data e hora do laudo (padrão: agora)."""
    e, b, comp, q = res["entrada"], res["bioma"], res["composicao"], res["quimica"]
    dom = res["grupos"][0]
    data = data or datetime.now()
    citadas = (
        ["santos2018", "munsell", "teixeira", "santos2015"]
        + (["ibge2004"] if b["nome"] else [])
        + (["sousa"] if rec else [])
    )
    linhas = [
        f"# Laudo de triagem de solo – {AUTOR['app']}",
        f"**Autor do método e do aplicativo:** {AUTOR['autor']} · ORCID [{AUTOR['orcid']}]({AUTOR['orcid_url']})",
        f"*Gerado em {data:%d/%m/%Y %H:%M} · {AUTOR['app']} {AUTOR['versao']} · motor {res['versao_motor']}*",
        "",
        "## Amostra",
        f"- Identificação: {nome_amostra}",
        (
            f"- Coordenadas: {coordenadas(e['lat'], e['lon'])}"
            if e["lat"] is not None
            else "- Coordenadas: não informadas"
        ),
        f"- Bioma (IBGE, 2004): {b['nome'] or 'não identificado'}",
        f"- Estado da amostra: {'úmida' if e['umidade'] == 'umido' else 'seca'}",
        f"- Textura ao tato: {ROTULO_TEXTURA.get(e['textura'], 'não informada')}",
        f"- Horizonte: {HORIZONTE.get(e.get('horizonte'), 'não informado')}"
        + (f" · profundidade {e['profundidade_cm']:g} cm" if e.get("profundidade_cm") is not None else ""),
        "",
        "## Cor (Munsell Color, 2009)",
        f"- Cor predominante medida: **{formatar_munsell(dom['medida']['notacao'])}** ({_pct(dom['prop'])} da área)",
        f"- Cor úmida: {formatar_munsell(dom['umida']['notacao'])} · "
        f"Cor seca: {formatar_munsell(dom['seca']['notacao'])}",
        f"- Índice de avermelhamento: {res['indice_avermelhamento']['valor']:.1f} – "
        f"{res['indice_avermelhamento']['interpretacao']}",
        "",
        "## Classificação provável no SiBCS (Santos *et al.*, 2018)",
    ]
    for c in res["classes"][:3]:
        linhas.append(f"- **{nome_sibcs(c)}** – {_pct(c['prob'])}")
        linhas += [f"  - {m}" for m in c["motivos"]]
    linhas.append(f"- Confiança: {res['confianca']}")
    inc = res.get("incerteza")
    if inc:
        mu = inc["munsell_umida"]
        linhas.append(
            f"- Incerteza ({inc['n']} simulações Monte Carlo do erro de cor, σ = {inc['sigma_lab']} por canal "
            f"CIELAB): estabilidade da classe {_pct(inc['estabilidade'])}; probabilidade "
            f"{_pct(inc['prob_intervalo'][0])}–{_pct(inc['prob_intervalo'][1])}; cor úmida valor "
            f"{mu['v'][0]:.1f}–{mu['v'][1]:.1f}, croma {mu['c'][0]:.1f}–{mu['c'][1]:.1f} (90%)"
        )
    linhas += [
        "",
        "## Composição provável",
        f"- Argila: {_g_kg(comp['argila']['est'])} "
        f"(faixa {10 * comp['argila']['min']:.0f}–{_g_kg(comp['argila']['max'])})",
        f"- Silte: {_g_kg(comp['silte']['est'])} · Areia: {_g_kg(comp['areia']['est'])}",
        f"- Grupo textural: {comp['grupo_textural']}",
        f"- Matéria orgânica: {10 * comp['mo']['min']:.0f}–{_g_kg(comp['mo']['max'])} · {res['materia_organica_cor']}",
        f"- pH (água): {q['ph']['min']:.1f}–{q['ph']['max']:.1f} · V%: {q['v_pct']['est']:.0f}% · "
        f"CTC (T): {q['ctc_t']['est']:.1f} cmolc/dm³",
        "- Faixas típicas das classes prováveis, não medições: confirme com análise de laboratório (Teixeira *et al.*, "
        "2017).",
        "",
        "## Culturas mais aptas",
    ]
    for c in res["culturas"][:8]:
        linhas.append(f"- {c['nome']}: {c['final']}" + (f" ({'; '.join(c['motivos'])})" if c["motivos"] else ""))
    if rec:
        cal = rec["calagem"]
        linhas += ["", f"## Correção para {rec['cultura']} (Sousa; Lobato, 2004)",
                   f"- Calagem: {cal['texto']} (V1 {cal['v1']:.0f}% → V2 {cal['v2']}%, T {cal['ctc_t']:.1f}; "
                   f"{cal['origem']})"]
        if rec["gessagem"]:
            linhas.append(f"- Gessagem: {rec['gessagem']['texto']}")
        npk = rec["npk"]
        linhas += [f"- Adubação (kg/ha): N {npk['N']} · P₂O₅ {npk['P2O5']} · K₂O {npk['K2O']}",
                   f"- Micronutrientes: {', '.join(rec['micronutrientes'])}",
                   f"- Observação: {rec['observacao']}"]
        linhas += [f"- {m}" for m in rec["manejo"]]
    linhas += _secoes_territorio(res, territorio)
    if res["alertas"]:
        linhas += ["", "## Alertas"] + [f"- {a}" for a in res["alertas"]]
    linhas += [
        "",
        "## Como citar",
        referencias(["claro"], data)[0],
        "",
        "## Referências",
        "\n\n".join(referencias(citadas, data)),
        "",
        "---",
        "Triagem por imagem: não substitui a descrição do perfil no campo (Santos *et al.*, 2015) nem a análise de "
        "laboratório (Teixeira *et al.*, 2017). Projeto independente, sem vínculo com a Embrapa.",
        f"{AUTOR['app']} · {AUTOR['autor']} · ORCID {AUTOR['orcid']} · WhatsApp {AUTOR['whatsapp']}",
    ]
    return "\n".join(linhas)
