"""Modo "Lote e validação" do app Streamlit.

Processa várias fotos de uma vez, gera o registro de pesquisa (CSV e GeoJSON)
e, se a planilha tiver a classificação de referência, calcula as métricas de
validação (acurácia, kappa, matriz de confusão, erros de cor Munsell).
"""
import json
import pathlib

import plotly.graph_objects as go
import streamlit as st

import avaliar as cli
from geomaker_solo.dados import CLASSES
from geomaker_solo.pesquisa import avaliar, para_csv, para_geojson, relatorio_markdown
from graficos import mapa_biomas

MODELO_CSV = (pathlib.Path(__file__).parent / "exemplos" / "metadados_modelo.csv").read_text(encoding="utf-8")
TEXTURAS = {
    "Não sei": None,
    "Arenosa": "arenosa",
    "Média": "media",
    "Argilosa": "argilosa",
    "Muito argilosa": "muito_argilosa",
}
HORIZONTES = {"Não sei": None, "A": "A", "B": "B"}
LUZES = {"Ao ar livre": "ar_livre", "Local fechado": "interior"}
PALETA = ["#9a3f14", "#2e7d32", "#0e7490", "#d4a017", "#5c6bc0", "#c2703d", "#6d4c41", "#ad1457", "#00838f", "#558b2f"]


def _pct(x):
    return "—" if x is None else f"{100 * x:.1f}%".replace(".", ",")


def pagina():
    """Página "lote e validação" do app: várias fotos, metadados, validação, cor contra a carta e mapa."""
    ss = st.session_state
    with st.sidebar:
        st.subheader("1. Fotos")
        fotos = st.file_uploader("Fotos das amostras", type=["jpg", "jpeg", "png", "webp", "tif", "tiff"],
                                 accept_multiple_files=True)
        st.subheader("2. Metadados (opcional)")
        meta = st.file_uploader("Planilha CSV, uma linha por foto", type=["csv", "txt"])
        st.download_button("Baixar modelo de planilha", MODELO_CSV.encode("utf-8"), "metadados_modelo.csv", "text/csv")
        st.caption("Colunas: arquivo, amostra, lat, lon, umidade, textura, horizonte, profundidade_cm, argila_a, "
                   "argila_b, estrutura, cerosidade, profundidade_solo, drenagem, relevo, ref_branco_x, ref_branco_y, "
                   "luz, classe_ref, munsell_umida_ref, munsell_seca_ref. Só `arquivo` é obrigatória; as respostas de "
                   "campo aumentam o acerto da classe.")
        st.subheader("3. Valores padrão")
        st.caption("Usados quando a planilha não informa o valor.")
        c1, c2 = st.columns(2)
        lat = c1.number_input("Latitude", -90.0, 90.0, value=None, format="%.5f")
        lon = c2.number_input("Longitude", -180.0, 180.0, value=None, format="%.5f")
        umidade = "umido" if st.radio("Amostras", ["Secas", "Úmidas"], horizontal=True) == "Úmidas" else "seco"
        textura = TEXTURAS[st.selectbox("Textura ao tato", list(TEXTURAS))]
        horizonte = HORIZONTES[st.radio("Horizonte", list(HORIZONTES), horizontal=True)]
        procurar = st.checkbox("Procurar a folha branca em cada foto",
                               help="Marque só se todas as fotos têm a folha de sulfite ao lado do solo. Sem isso, "
                                    "vale a posição informada na planilha (ref_branco_x e ref_branco_y, de 0 a 1).")
        luz = LUZES[st.radio("Luz das fotos com a folha", list(LUZES), horizontal=True)]
        area = st.slider("Área central analisada (%)", 30, 100, 70, 5) / 100
        k = st.slider("Cores agrupadas (k-means)", 2, 6, 4)
        rodar = st.button("Processar lote", type="primary", width="stretch", disabled=not fotos)

    st.title("GeoMaker Solo · lote e validação")
    st.caption("Processamento em série para levantamentos de campo e pesquisa: registro com proveniência "
               "(versão do motor, parâmetros, hash SHA-256 da foto), acerto medido em perfis reais, exportação para "
               "planilha/R/QGIS e validação contra a classificação de referência.")

    if rodar:
        por_nome = {f.name: f.getvalue() for f in fotos}
        if meta is not None:
            linhas = cli.linhas_csv(meta.getvalue().decode("utf-8-sig", errors="replace"))
            faltando = [m["arquivo"] for m in linhas if m.get("arquivo") not in por_nome]
            if faltando:
                st.warning(f"{len(faltando)} linha(s) da planilha sem foto enviada: {', '.join(faltando[:8])}"
                           + ("…" if len(faltando) > 8 else ""))
            linhas = [m for m in linhas if m.get("arquivo") in por_nome]
            na_planilha = {m["arquivo"] for m in linhas}
            linhas += [{"arquivo": n} for n in por_nome if n not in na_planilha]
        else:
            linhas = [{"arquivo": n} for n in por_nome]
        for m in linhas:
            m["_bytes"] = por_nome[m["arquivo"]]
        barra = st.progress(0.0, text="Analisando…")
        padrao = {"lat": lat, "lon": lon, "umidade": umidade, "textura": textura, "horizonte": horizonte,
                  "procurar_folha": procurar, "luz": luz}
        registros, erros = cli.processar(None, linhas, padrao, area, k,
                                         lambda i, n: barra.progress(i / n, text=f"{i}/{n} fotos"))
        barra.empty()
        ss.lote = {"registros": registros, "erros": erros, "metricas": avaliar(registros)}

    if "lote" not in ss:
        st.info(
            "Envie as fotos (e, se tiver, a planilha de metadados) na barra lateral e clique em **Processar lote**."
        )
        st.markdown("""
**Para validar o app com seus dados**, preencha na planilha a classificação de referência de cada amostra
(`classe_ref`, código do SiBCS até o 2º nível, como LV, PVA, RQ), obtida com descrição do perfil e análise de
laboratório, e a cor Munsell lida na carta (`munsell_umida_ref` e/ou `munsell_seca_ref`).
O relatório traz acurácia com intervalo de confiança de 95% (Wilson), kappa de Cohen, matriz de confusão,
precisão e revocação por classe, acerto da página de matiz e ΔE2000 entre a cor medida e a ficha de referência.

O mesmo processamento roda no terminal: `python avaliar.py --fotos pasta/ --metadados metadados.csv`.
""")
        return

    lote = ss.lote
    regs, met = lote["registros"], lote["metricas"]
    st.success(f"{len(regs)} foto(s) processada(s)" + (f", {len(lote['erros'])} com erro" if lote["erros"] else ""))
    for arq, msg in lote["erros"]:
        st.warning(f"{arq}: {msg}")
    if not regs:
        return

    colunas = ["amostra", "classe_1", "prob_1", "confianca", "estabilidade", "munsell_medida", "munsell_umida",
               "horizonte", "profundidade_cm", "bioma", "classe_ref", "munsell_umida_ref"]
    st.dataframe([{c: r.get(c) for c in colunas} for r in regs], hide_index=True, width="stretch")

    c1, c2, c3 = st.columns(3)
    c1.download_button(
        "Registros (CSV)", para_csv(regs).encode("utf-8"), "geomaker_lote.csv", "text/csv", width="stretch"
    )
    c2.download_button("Pontos (GeoJSON)", json.dumps(para_geojson(regs), ensure_ascii=False).encode("utf-8"),
                       "geomaker_lote.geojson", "application/geo+json", width="stretch")
    rel = relatorio_markdown(met)
    c3.download_button("Relatório de validação (Markdown)", rel.encode("utf-8"), "relatorio_validacao.md",
                       "text/markdown", width="stretch")

    cls = met.get("classificacao")
    if cls:
        st.subheader("Validação da classificação")
        m1, m2, m3, m4 = st.columns(4)
        m1.metric("Amostras com referência", cls["n"])
        m2.metric("Acurácia top-1", _pct(cls["acuracia_top1"]),
                  help=f"IC 95% (Wilson): {_pct(cls['ic95_top1'][0])}–{_pct(cls['ic95_top1'][1])}")
        m3.metric("Acurácia top-3", _pct(cls["acuracia_top3"]),
                  help=f"IC 95% (Wilson): {_pct(cls['ic95_top3'][0])}–{_pct(cls['ic95_top3'][1])}")
        m4.metric("Kappa de Cohen", "—" if cls["kappa"] is None else f"{cls['kappa']:.3f}".replace(".", ","))
        n1, n2, n3, n4 = st.columns(4)
        n1.metric("Acurácia na ordem (1º nível)", _pct(cls["acuracia_ordem"]),
                  help=f"IC 95% (Wilson): {_pct(cls['ic95_ordem'][0])}–{_pct(cls['ic95_ordem'][1])}")
        n2.metric(
            "Kappa ponderado",
            "—" if cls["kappa_ponderado"] is None else f"{cls['kappa_ponderado']:.3f}".replace(".", ","),
            help="Crédito parcial ao erro dentro da mesma ordem do SiBCS (Rossiter, Zeng & Zhang, 2017).",
        )
        n3.metric("Escore de Brier", "—" if cls["brier"] is None else f"{cls['brier']:.3f}".replace(".", ","),
                  help="1ª, 2ª, 3ª classe e demais: 0 = perfeito, 2 = pior.")
        n4.metric(
            "ECE (calibração)",
            "—" if cls["calibracao"]["ece"] is None else f"{cls['calibracao']['ece']:.3f}".replace(".", ","),
            help="Diferença média entre a probabilidade dada pelo app e a acurácia observada (10 faixas).",
        )
        rot = cls["rotulos"]
        z = [[cls["matriz"][r][p] for p in rot] for r in rot]
        fig = go.Figure(go.Heatmap(z=z, x=rot, y=rot, colorscale=[[0, "#faf7f2"], [1, "#9a3f14"]], showscale=False,
                                   text=z, texttemplate="%{text}",
                                   hovertemplate="referência %{y} · app %{x}: %{z}<extra></extra>"))
        fig.update_layout(
            height=120 + 36 * len(rot),
            margin={"l": 0, "r": 0, "t": 30, "b": 0},
            xaxis={"title": "Classe do app", "side": "top"},
            yaxis={"title": "Referência", "autorange": "reversed"},
        )
        st.plotly_chart(fig, width="stretch")
        st.dataframe([{"Classe": c, "Nome": CLASSES.get(c, {}).get("nome", c), "n (ref.)": v["n_ref"],
                       "Precisão (exatidão do usuário)": _pct(v["precisao"]),
                       "Revocação (exatidão do produtor)": _pct(v["revocacao"]),
                       "F1": "—" if v["f1"] is None else f"{v['f1']:.2f}"}
                      for c, v in cls["por_classe"].items()], hide_index=True, width="stretch")
    for estado, m in (met.get("cor") or {}).items():
        st.subheader(f"Cor Munsell {'úmida' if estado == 'umida' else 'seca'} × carta")
        m1, m2, m3, m4 = st.columns(4)
        m1.metric("Acerto da página de matiz", _pct(m["acerto_pagina_matiz"]))
        m2.metric("Erro de valor (médio)", "—" if m["erro_valor_medio"] is None else f"{m['erro_valor_medio']:.2f}")
        m3.metric("Erro de croma (médio)", "—" if m["erro_croma_medio"] is None else f"{m['erro_croma_medio']:.2f}")
        m4.metric("ΔE2000 mediano", "—" if m["delta_e2000_mediano"] is None else f"{m['delta_e2000_mediano']:.2f}")

    com_coord = [r for r in regs if r.get("latitude") is not None and r.get("longitude") is not None]
    if com_coord:
        st.subheader("Mapa das amostras")
        fig = mapa_biomas(520)
        for i, cod in enumerate(sorted({r["classe_1"] for r in com_coord})):
            pts = [r for r in com_coord if r["classe_1"] == cod]
            fig.add_trace(
                go.Scatter(
                    x=[r["longitude"] for r in pts],
                    y=[r["latitude"] for r in pts],
                    mode="markers",
                    name=f"{cod} – {CLASSES[cod]['nome']}",
                    text=[r["amostra"] for r in pts],
                    marker={"size": 11, "color": PALETA[i % len(PALETA)], "line": {"width": 1.5, "color": "white"}},
                    hovertemplate="%{text}<br>%{y:.4f}, %{x:.4f}<extra>" + cod + "</extra>",
                )
            )
        st.plotly_chart(fig, width="stretch")
