"""Laudo em Markdown com o resultado da análise."""
from datetime import datetime

from .cor import formatar_munsell
from .dados import AUTOR


HORIZONTE = {"A": "A (superficial)", "B": "B (subsuperficial)"}
ROTULO_TEXTURA = {"arenosa": "arenosa", "media": "média", "argilosa": "argilosa", "muito_argilosa": "muito argilosa"}


def _pct(x):
    return f"{100 * x:.0f}%"


def _secoes_territorio(res, territorio):
    """Mineralogia provável (sempre) e, com o levantamento automático do ponto, as camadas, solos, relevo e biomassa."""
    from . import territorio as T
    lev = (territorio or {}).get("lev")
    top = res["classes"][0]["codigo"]
    linhas = []
    mi = T.mineralogia(top, (lev or {}).get("pedologia"), (lev or {}).get("geologia"), res["indice_avermelhamento"]["interpretacao"])
    if mi:
        linhas += ["", "## Mineralogia provável"] + [f"- **{i['base']}:** {i['texto']}" for i in mi["itens"]] + [f"- {mi['nota']}"]
    if not lev or res["entrada"]["lat"] is None:
        return linhas
    mun = lev.get("municipio")
    linhas += ["", "## Levantamento automático do ponto",
               f"*Consulta de {lev['quando']} a serviços públicos (só as coordenadas saíram do computador).*", "",
               (f"- Município: {mun['nome']} – {mun['uf']} (IBGE {mun['ibge']})" if mun else "- Município: não identificado"),
               f"- {T.resumo(lev)}", "", "| Camada | Resultado |", "|---|---|"]
    linhas += [f"| {'**' if r['alerta'] else ''}{r['camada']}{'**' if r['alerta'] else ''} | {r['texto'].replace('|', '/')} |"
               for r in lev["resultados"]]
    cruz = T.cruzar_pedologia(lev.get("pedologia"), top)
    extras = [("Solos", cruz["texto"] if cruz else None), ("SoilGrids", (lev.get("soilgrids") or {}).get("texto")),
              ("Relevo", (territorio.get("terreno") or {}).get("texto")), ("Vegetação e biomassa", (lev.get("biomassa") or {}).get("texto"))]
    linhas += [""] + [f"- **{k}:** {v}" for k, v in extras if v]
    linhas.append("- O levantamento orienta a vistoria e não substitui a certidão de matrícula nem o mapa do ONR (mapa.onr.org.br).")
    return linhas


def gerar_laudo(res, rec=None, nome_amostra="amostra", territorio=None):
    """Laudo em Markdown. territorio: {"lev": territorio.levantar(...), "terreno": territorio.mapas(...)["terreno"]}."""
    e, b, comp, q = res["entrada"], res["bioma"], res["composicao"], res["quimica"]
    dom = res["grupos"][0]
    linhas = [
        f"# Laudo de triagem de solo – {AUTOR['app']}",
        f"*Gerado em {datetime.now():%d/%m/%Y %H:%M} · motor {res['versao_motor']}*",
        "",
        "## Amostra",
        f"- Identificação: {nome_amostra}",
        f"- Coordenadas: {e['lat']}, {e['lon']}" if e["lat"] is not None else "- Coordenadas: não informadas",
        f"- Bioma (IBGE): {b['nome'] or 'não identificado'}",
        f"- Estado da amostra: {'úmida' if e['umidade'] == 'umido' else 'seca'}",
        f"- Textura ao tato: {ROTULO_TEXTURA.get(e['textura'], 'não informada')}",
        f"- Horizonte: {HORIZONTE.get(e.get('horizonte'), 'não informado')}"
        + (f" · profundidade {e['profundidade_cm']:g} cm" if e.get("profundidade_cm") is not None else ""),
        "",
        "## Cor (carta Munsell)",
        f"- Cor predominante medida: **{formatar_munsell(dom['medida']['notacao'])}** ({_pct(dom['prop'])} da área)",
        f"- Cor úmida: {formatar_munsell(dom['umida']['notacao'])} · Cor seca: {formatar_munsell(dom['seca']['notacao'])}",
        f"- Índice de avermelhamento: {res['indice_avermelhamento']['valor']:.1f} – "
        f"{res['indice_avermelhamento']['interpretacao']}",
        "",
        "## Classificação provável (SiBCS)",
    ]
    for c in res["classes"][:3]:
        linhas.append(f"- **{c['nome']} ({c['codigo']})** – {_pct(c['prob'])}")
        linhas += [f"  - {m}" for m in c["motivos"]]
    linhas.append(f"- Confiança: {res['confianca']}")
    inc = res.get("incerteza")
    if inc:
        mu = inc["munsell_umida"]
        linhas.append(f"- Incerteza ({inc['n']} simulações Monte Carlo do erro de cor, σ = {inc['sigma_lab']} por canal "
                      f"CIELAB): estabilidade da classe {_pct(inc['estabilidade'])}; probabilidade "
                      f"{_pct(inc['prob_intervalo'][0])}–{_pct(inc['prob_intervalo'][1])}; cor úmida valor "
                      f"{mu['v'][0]:.1f}–{mu['v'][1]:.1f}, croma {mu['c'][0]:.1f}–{mu['c'][1]:.1f} (90%)")
    linhas += [
        "",
        "## Composição provável",
        f"- Argila: {comp['argila']['est']:.0f}% (faixa {comp['argila']['min']:.0f}–{comp['argila']['max']:.0f}%)",
        f"- Silte: {comp['silte']['est']:.0f}% · Areia: {comp['areia']['est']:.0f}%",
        f"- Grupo textural: {comp['grupo_textural']}",
        f"- Matéria orgânica: {comp['mo']['min']:.1f}–{comp['mo']['max']:.1f}% · {res['materia_organica_cor']}",
        f"- pH (água): {q['ph']['min']:.1f}–{q['ph']['max']:.1f} · V%: {q['v_pct']['est']:.0f}% · "
        f"CTC (T): {q['ctc_t']['est']:.1f} cmolc/dm³",
        "",
        "## Culturas mais aptas",
    ]
    for c in res["culturas"][:8]:
        linhas.append(f"- {c['nome']}: {c['final']}" + (f" ({'; '.join(c['motivos'])})" if c["motivos"] else ""))
    if rec:
        cal = rec["calagem"]
        linhas += ["", f"## Correção para {rec['cultura']}",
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
    linhas += ["", "---",
               "Triagem por imagem: não substitui a descrição do perfil no campo nem a análise de laboratório.",
               f"{AUTOR['app']} · {AUTOR['autor']} · ORCID {AUTOR['orcid']} · WhatsApp {AUTOR['whatsapp']}"]
    return "\n".join(linhas)
