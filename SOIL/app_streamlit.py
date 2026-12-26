"""GeoMaker Solo – app Streamlit (computador/servidor).

Triagem de solos por foto: cor Munsell, classe provável do SiBCS (Embrapa) pela comparação com
perfis descritos por pedólogos, composição e correção para as principais culturas.
O mesmo motor roda offline no celular (pasta web/ e APK em android/).

    streamlit run app_streamlit.py
"""
import hashlib
import io
import json
from types import SimpleNamespace

import plotly.graph_objects as go
import streamlit as st
from PIL import ImageDraw

from geomaker_solo import AUTOR, VERSAO_MOTOR, analisar_pixels, detectar_bioma, gerar_laudo, recomendar
from geomaker_solo.cor import formatar_munsell
from geomaker_solo.dados import CALIBRACAO, CLASSES, FONTE_BIOMAS, PERGUNTAS, REFERENCIA
from geomaker_solo.calibracao import folha_da_foto
from geomaker_solo.imagem import abrir_imagem, reduzir
from geomaker_solo.pesquisa import para_csv, para_geojson, registro, sha256
from geomaker_solo import modelo_tf
from geomaker_solo import territorio as territorio_auto
from graficos import mapa_biomas
import pagina_lote

HORIZONTES = {"Não sei": None, "A (superfície)": "A", "B (subsuperfície)": "B"}
LUZES = {CALIBRACAO["folha"][i]["rotulo"].capitalize(): i for i in ("ar_livre", "interior")}
CORES_NIVEL = {"Alta": "🟢", "Média": "🟡", "Baixa": "🟠", "Inapta": "🔴"}

ss = st.session_state


def pct(x):
    """Fração como porcentagem inteira (0,42 → "42%")."""
    return f"{100 * x:.0f}%"


def br(x, casas=1):
    """Número com vírgula decimal, no padrão brasileiro."""
    return f"{x:.{casas}f}".replace(".", ",")


def amostra_cor(rgb, titulo, legenda):
    """Quadrado com a cor RGB e, ao lado, o título e a legenda."""
    r, g, b = (int(round(c)) for c in rgb)
    st.markdown(
        f"<div style='display:flex;gap:.75rem;align-items:center;margin:.25rem 0'>"
        f"<div style='width:56px;height:56px;border-radius:10px;background:rgb({r},{g},{b});"
        f"border:1px solid rgba(0,0,0,.15)'></div><div><b>{titulo}</b><br><small>{legenda}</small></div></div>",
        unsafe_allow_html=True)


def campo(rotulo):
    """Campo numérico opcional (aceita vírgula decimal); vazio ou inválido dá None."""
    v = st.text_input(rotulo, "").strip().replace(",", ".")
    try:
        return float(v) if v else None
    except ValueError:
        st.error(f"Valor inválido em '{rotulo}'")
        return None


def milhar(n):
    """Inteiro com ponto de milhar."""
    return f"{n:,}".replace(",", ".")


def perguntas_de_campo():
    """Seletores das perguntas de campo (dados.PERGUNTAS); devolve os argumentos do motor, com None em "Não sei"."""
    respostas = {}
    for p in PERGUNTAS:
        if not p["niveis"]:
            continue
        opcoes = {"Não sei": None, **{n["rotulo"]: n["id"] for n in p["niveis"]}}
        ajuda = "\n\n".join([p["ajuda"]] + [f"**{n['rotulo']}:** {n['ajuda']}" for n in p["niveis"]])
        campo_motor = "profundidade_solo" if p["id"] == "profundidade" else p["id"]
        respostas[campo_motor] = opcoes[st.selectbox(p["rotulo"], list(opcoes), help=ajuda)]
    return respostas


# ------------------------------------------------------------------ entrada --
def barra_lateral():
    """Barra lateral: modo, foto, local, condição da amostra, laboratório e opções; devolve as escolhas.

    No modo de lote a página do lote assume e o script para aqui.
    """
    st.sidebar.title("🌱 GeoMaker Solo")
    st.sidebar.caption("Triagem de solos por imagem · classes do SiBCS (Embrapa)")
    modo = st.sidebar.radio("Modo", ["Amostra", "Lote e validação"], horizontal=True,
                            help="Lote: várias fotos de uma vez, exportação para pesquisa (CSV/GeoJSON) e "
                                 "validação contra a classificação de referência.")
    if modo == "Lote e validação":
        pagina_lote.pagina()
        st.stop()

    e = SimpleNamespace(bx=None, by=None, luz=None, usar_modelo=False, peso_modelo=1.0)
    with st.sidebar:
        st.subheader("1. Foto")
        origem = st.radio("Origem", ["Arquivo", "Câmera"], horizontal=True, label_visibility="collapsed")
        e.arquivo = st.file_uploader("Foto da amostra", type=["jpg", "jpeg", "png", "webp"]) if origem == "Arquivo" \
            else st.camera_input("Foto da amostra")
        st.caption("Fotografe o solo sobre uma folha de sulfite branca, com um pedaço dela visível, sem sombra nem "
                   "flash. A folha tem cor conhecida e corrige a luz do lugar.")
        e.area = st.slider("Área central analisada (%)", 30, 100, 70, 5) / 100
        e.usar_branco = st.checkbox("Corrigir a cor com a folha branca da foto")
        if e.usar_branco:
            c1, c2 = st.columns(2)
            e.bx = c1.slider("Folha branca: posição X (%)", 0, 100, 5) / 100
            e.by = c2.slider("Folha branca: posição Y (%)", 0, 100, 5) / 100
            e.luz = LUZES[st.radio("Luz da foto", list(LUZES), horizontal=True,
                                   help="A folha de sulfite brilha azulada na luz do dia por causa do branqueador do "
                                        "papel; a correção usa a cor dela em cada luz.")]

        st.subheader("2. Local da coleta")
        c1, c2 = st.columns(2)
        e.lat = c1.number_input("Latitude", -90.0, 90.0, -5.18, format="%.5f")
        e.lon = c2.number_input("Longitude", -180.0, 180.0, -40.68, format="%.5f")
        e.bioma = detectar_bioma(e.lat, e.lon)
        if e.bioma["nome"]:
            extra = "" if e.bioma["dentro"] else f" (a {e.bioma['distancia_km']:.0f} km do limite)"
            st.success(f"Bioma: **{e.bioma['nome']}** (IBGE){extra}")
        else:
            st.warning("Fora do Brasil: a análise usará só a imagem.")

        st.subheader("3. Condição da amostra")
        e.umidade = "umido" if st.radio("A amostra está", ["Seca", "Úmida"], horizontal=True) == "Úmida" else "seco"
        e.horizonte = HORIZONTES[st.radio(
            "Horizonte coletado", list(HORIZONTES), horizontal=True,
            help="Os critérios de cor do SiBCS valem para o horizonte B (em geral abaixo de 30–50 cm). "
                 "No horizonte A a matéria orgânica escurece a cor e o app dá menos peso a ela.")]
        st.caption("Responda o que souber: cada resposta aumenta o acerto da classe mais do que a cor sozinha.")
        e.campo = perguntas_de_campo()
        e.profundidade = st.number_input("Profundidade da coleta (cm, opcional)", 0, 500, value=None, step=5)
        with st.expander("Perfil com dois horizontes (opcional)"):
            st.caption(
                "Argila do A e do B (laboratório ou tato: arenosa ≈ 10%, média ≈ 25%, argilosa ≈ 45%, muito argilosa "
                "≈ 70%). A relação textural B/A, com os limites do SiBCS para o B textural, separa Argissolos de "
                "Latossolos."
            )
            e.argila_a = st.number_input("Argila do horizonte A (%)", 0.0, 100.0, value=None, step=1.0)
            e.argila_b = st.number_input("Argila do horizonte B (%)", 0.0, 100.0, value=None, step=1.0)
            e.transicao_abrupta = st.checkbox("A passagem do A para o B ocupa até 7,5 cm (transição abrupta)")

        with st.expander("Análise de laboratório (opcional)"):
            st.caption("Camada de 0 a 20 cm: com V% e CTC, a calagem usa os dados reais do seu solo.")
            e.analise = {"ph": campo("pH (água)"), "v_pct": campo("V% (saturação por bases)"),
                         "ctc_t": campo("CTC (T), cmolc/dm³"), "argila": campo("Argila (%)"),
                         "m_pct": campo("m% (saturação por Al)")}
            st.caption("Camada de 20 a 60 cm: decide o gesso.")
            e.analise.update({"m_b": campo("m% da camada de baixo"),
                              "ca_b": campo("Cálcio da camada de baixo, cmolc/dm³")})
        e.prnt = st.number_input("PRNT do calcário (%)", 40, 140, 80)

        e.disp = modelo_tf.modelos_disponiveis()
        with st.expander("Opções avançadas"):
            e.k = st.slider("Número de cores agrupadas (k-means)", 2, 6, 4)
            if e.disp["mlp"] or e.disp["cnn"]:
                e.usar_modelo = st.checkbox("Usar modelo TensorFlow treinado", True)
                e.peso_modelo = st.slider("Peso do modelo treinado", 0.0, 2.0, 1.0, 0.1)
            else:
                st.caption("Nenhum modelo treinado na pasta modelo/. A classificação compara a amostra com "
                           f"{milhar(REFERENCIA['perfis']['usados'])} perfis descritos por pedólogos (Embrapa). "
                           "Veja `treinar_modelo.py`.")
        e.nome_amostra = st.text_input("Identificação da amostra", "amostra 1")
        e.analisar = st.button("Analisar solo", type="primary", width="stretch", disabled=e.arquivo is None)
    return e


# ------------------------------------------------------------------- análise --
def foto(e):
    """Lê a foto, roda a análise quando pedida e mostra a prévia com a área analisada e o papel branco."""
    dados_arquivo = e.arquivo.getvalue()
    img = abrir_imagem(io.BytesIO(dados_arquivo))
    rgb = reduzir(img)
    ref = None
    if e.usar_branco:
        try:
            ref = folha_da_foto(rgb, (e.bx, e.by))["ref"]
        except ValueError as erro:
            st.warning(f"{erro} Ajuste a posição da folha branca na barra lateral; por enquanto, a cor sai sem "
                       "correção.")
    chave = hashlib.sha1(dados_arquivo + repr((e.area, ref, e.luz, e.lat, e.lon, e.umidade, sorted(e.campo.items()),
                                               e.horizonte, e.profundidade, e.k, e.usar_modelo, e.peso_modelo,
                                               e.argila_a, e.argila_b, e.transicao_abrupta)).encode()).hexdigest()

    if e.analisar:
        try:
            probs = None
            if e.usar_modelo:
                with st.spinner("Rodando o modelo TensorFlow…"):
                    probs = modelo_tf.probabilidades(rgb, img, e.area, ref, e.umidade,
                                                     usar_cnn=e.disp["tensorflow"])
            res = analisar_pixels(rgb, e.lat, e.lon, e.umidade, area=e.area, k=e.k, ref_branco=ref, luz=e.luz,
                                  modelo_probs=probs, peso_modelo=e.peso_modelo, bioma=e.bioma,
                                  horizonte=e.horizonte, profundidade_cm=e.profundidade, argila_a=e.argila_a,
                                  argila_b=e.argila_b, transicao_abrupta=e.transicao_abrupta, **e.campo)
            ss.resultado, ss.chave, ss.nome = res, chave, e.nome_amostra
            ss.cultura = res["culturas"][0]["nome"]
            ss.historico.insert(0, registro(res, e.nome_amostra, getattr(e.arquivo, "name", "camera.jpg"),
                                            sha256(dados_arquivo)))
        except ValueError as erro:
            ss.pop("resultado", None)
            st.error(str(erro))

    col_img, col_info = st.columns([3, 2])
    with col_img:
        prev = img.copy()
        prev.thumbnail((900, 900))
        w, h = prev.size
        dr = ImageDraw.Draw(prev)
        mw, mh = w * e.area, h * e.area
        dr.rectangle([(w - mw) / 2, (h - mh) / 2, (w + mw) / 2, (h + mh) / 2], outline="white", width=4)
        if e.usar_branco:
            r = max(8, w // 40)
            dr.ellipse([e.bx * w - r, e.by * h - r, e.bx * w + r, e.by * h + r], outline="#1f8a4c", width=5)
        st.image(prev, caption="Retângulo: área analisada · círculo verde: folha branca", width="stretch")
    with col_info:
        if e.usar_branco and ref is not None:
            amostra_cor(ref, "Referência de branco", f"RGB {', '.join(f'{c:.0f}' for c in ref)}")
            if sum(ref) / 3 < 140:
                st.warning("O ponto escolhido é escuro para ser a folha branca. Ajuste X/Y.")
        if "resultado" in ss and ss.get("chave") != chave:
            st.info("Você mudou a foto ou os dados. Clique em **Analisar solo** para atualizar o resultado.")
        elif "resultado" not in ss:
            st.info("Confira a foto e os dados ao lado e clique em **Analisar solo**.")


def como_funciona():
    """Tela inicial, antes da foto: o que fazer e como o app chega ao resultado."""
    st.info("Envie uma foto da amostra de solo na barra lateral para começar.")
    st.markdown("""
**Como funciona**
1. A foto é recortada no centro; fundo branco, reflexos, sombras e vegetação são descartados.
2. A folha branca da foto, que tem cor conhecida, corrige a luz do lugar.
3. As cores do solo são agrupadas (k-means em CIELAB), comparadas às fichas da carta Munsell e convertidas para o
   estado **úmido**, que é a referência dos critérios de cor do SiBCS.
4. A cor, o lugar e as respostas de campo são comparados com perfis descritos por pedólogos (Embrapa) e dão a chance
   de cada classe.
5. Para cada cultura, o app indica a aptidão e a correção (calagem, gessagem, NPK e micronutrientes).
""")


# ------------------------------------------------- levantamento do território --
def mostrar_territorio(lat, lon, codigo_app):
    """Camadas do ponto em serviços públicos (alternativa automática ao mapa do ONR) e mapas do meio físico."""
    st.markdown("#### Levantamento automático das camadas (internet)")
    st.caption(
        "Consulta ANM/SIGMINE, SICAR, IBAMA, IBGE (solos, geologia, geomorfologia e vegetação), SoilGrids, MODIS e o "
        "relevo dos Terrain Tiles. Só as coordenadas saem do computador. Não substitui a certidão nem o mapa do ONR."
    )
    chave = (round(lat, 6), round(lon, 6))
    tl = ss.get("territorio")
    if st.button("Levantar as camadas e os mapas do ponto", type="primary" if not tl else "secondary"):
        with st.spinner(f"Consultando {len(territorio_auto.FONTES)} camadas e montando os mapas…"):
            lev = territorio_auto.levantar(lat, lon)
            mapas = territorio_auto.mapas(lat, lon)
        ss.territorio = tl = {"chave": chave, "lev": lev, "terreno": mapas["terreno"], "imagens": mapas["imagens"]}
    if not tl or tl["chave"] != chave:
        return
    lev = tl["lev"]
    (st.warning if lev["alertas"] else st.success)(territorio_auto.resumo(lev))
    st.dataframe([{"Camada": ("⚠️ " if r["alerta"] else "") + r["camada"], "Resultado": r["texto"], "Fonte": r["fonte"]}
                  for r in lev["resultados"]], hide_index=True, width="stretch")
    cruz = territorio_auto.cruzar_pedologia(lev["pedologia"], codigo_app)
    for rotulo, texto in (
        ("Solos", cruz and cruz["texto"]),
        ("SoilGrids", (lev["soilgrids"] or {}).get("texto")),
        ("Relevo", (tl["terreno"] or {}).get("texto")),
        ("Vegetação e biomassa", (lev["biomassa"] or {}).get("texto")),
    ):
        if texto:
            st.write(f"**{rotulo}:** {texto}")
    ims = tl["imagens"]
    ordem = [k for k in ("pedologia", "geologia", "topografia", "declive", "vegetacao", "ndvi") if k in ims]
    for i in range(0, len(ordem), 3):
        for col, k in zip(st.columns(3), ordem[i:i + 3]):
            with col:
                st.image(ims[k]["mapa"], caption=ims[k]["titulo"], width="stretch")
                if ims[k]["legenda"] is not None:
                    st.image(ims[k]["legenda"])
                st.caption(ims[k]["fonte"])


# ------------------------------------------------------------------ resultado --
def aba_resumo(res):
    """Classe provável com a incerteza, avisos e as cores da amostra (medida, úmida e seca)."""
    dom, top = res["grupos"][0], res["classes"][0]
    c1, c2 = st.columns([3, 2])
    with c1:
        st.subheader(f"{top['nome']} ({top['codigo']})")
        ordem, des = res["ordens"][0], res["desempenho"]
        st.write(f"Chance **{pct(top['prob'])}** · confiança **{res['confianca']}** · ordem mais provável: "
                 f"**{ordem['ordem']}** ({pct(ordem['prob'])})"
                 + (f" · bioma {res['bioma']['nome']}" if res["bioma"]["nome"] else ""))
        st.write(f"Com as mesmas informações, o método acertou a classe em {pct(des['top1'])} e a ordem em "
                 f"{pct(des['ordem'])} de {milhar(des['n'])} perfis de teste.")
        if des["proximas"]:
            pedido = next(p["pedido"] for p in PERGUNTAS if p["id"] == des["proximas"][0]["evidencia"])
            st.write(f"O que mais aumentaria o acerto: informar **{pedido}**.")
        inc = res.get("incerteza")
        if inc:
            mu = inc["munsell_umida"]
            st.write(f"Estabilidade **{pct(inc['estabilidade'])}** em {inc['n']} simulações do erro de cor "
                     f"da câmera · chance entre {pct(inc['prob_intervalo'][0])} e "
                     f"{pct(inc['prob_intervalo'][1])} · valor úmido {br(mu['v'][0])}–{br(mu['v'][1])}, "
                     f"croma {br(mu['c'][0])}–{br(mu['c'][1])} (intervalo de 90%)")
        conj = res.get("conjunto")
        if conj:
            (st.error if conj["abster"] else st.info)(conj["texto"])
        if res.get("perfil"):
            st.write(res["perfil"]["texto"])
        st.write(CLASSES[top["codigo"]]["descricao"])
        for a in res["alertas"]:
            st.warning(a)
    with c2:
        med = "úmida" if res["entrada"]["umidade"] == "umido" else "seca"
        amostra_cor(dom["rgb"], f"Cor predominante {formatar_munsell(dom['medida']['notacao'])}",
                    f"medida ({med}), {pct(dom['prop'])} da área")
        amostra_cor(dom["umida"]["rgb"], f"Úmida {formatar_munsell(dom['umida']['notacao'])}",
                    "referência dos critérios do SiBCS")
        amostra_cor(dom["seca"]["rgb"], f"Seca {formatar_munsell(dom['seca']['notacao'])}", "")
        p = res["pixels"]
        st.caption(f"{p['validos']} de {p['total']} pixels usados · motor {VERSAO_MOTOR}"
                   + (" · com modelo treinado" if res["entrada"]["modelo_treinado"] else ""))


def aba_classificacao(res):
    """As três classes mais prováveis com os motivos, as cores encontradas e o Monte Carlo da incerteza."""
    for c in res["classes"][:3]:
        st.markdown(f"**{c['nome']} ({c['codigo']})** – {pct(c['prob'])}")
        st.progress(min(1.0, c["prob"]))
        for m in c["motivos"]:
            st.markdown(f"- {m}")
    fig = go.Figure(go.Bar(x=[c["prob"] * 100 for c in res["classes"][:8]][::-1],
                           y=[f"{c['nome']} ({c['codigo']})" for c in res["classes"][:8]][::-1],
                           orientation="h", marker_color="#9a3d12",
                           hovertemplate="%{y}: %{x:.1f}%<extra></extra>"))
    fig.update_layout(height=320, margin={"l": 0, "r": 10, "t": 10, "b": 0}, xaxis_title="Chance (%)")
    st.plotly_chart(fig, width="stretch")
    st.markdown("**Cores encontradas na amostra**")
    cols = st.columns(len(res["grupos"]))
    for col, g in zip(cols, res["grupos"]):
        with col:
            amostra_cor(g["rgb"], formatar_munsell(g["medida"]["notacao"]),
                        f"{pct(g['prop'])} · úmida {formatar_munsell(g['umida']['notacao'])}")
    if res["mosqueado"]:
        st.info("Cores variegadas (mosqueados) detectadas: indicam oscilação do lençol freático ou plintita.")
    inc = res.get("incerteza")
    if inc:
        st.markdown("**Incerteza da classificação (Monte Carlo)**")
        st.caption(f"A cor de cada grupo recebeu {inc['n']} perturbações gaussianas em CIELAB (desvio "
                   f"{br(inc['sigma_lab'])} por canal, o erro medido em celulares "
                   f"{'com' if res['entrada']['balanco_branco'] else 'sem'} referência de cor na foto). A estabilidade "
                   "mede só o efeito desse erro. Frequência com que cada classe ficou em 1º lugar:")
        fig = go.Figure(go.Bar(x=[f["freq"] * 100 for f in inc["frequencia"]],
                               y=[f"{CLASSES[f['codigo']]['nome']} ({f['codigo']})" for f in inc["frequencia"]],
                               orientation="h", marker_color="#5b3a24",
                               hovertemplate="%{y}: %{x:.0f}%<extra></extra>"))
        fig.update_layout(height=60 + 34 * len(inc["frequencia"]), margin={"l": 0, "r": 10, "t": 10, "b": 0},
                          xaxis={"title": "Simulações em que a classe venceu (%)", "range": [0, 100]},
                          yaxis={"autorange": "reversed"})
        st.plotly_chart(fig, width="stretch")


def aba_composicao(res):
    """Granulometria e química prováveis, pelos perfis das classes possíveis (não são medições da amostra)."""
    cp, q, rr = res["composicao"], res["quimica"], res["indice_avermelhamento"]
    fig = go.Figure()
    for nome, cor in (("argila", "#8c3b1c"), ("silte", "#8f6a47"), ("areia", "#c9a227")):
        fig.add_trace(go.Bar(y=["Granulometria"], x=[cp[nome]["est"]], name=nome.capitalize(), orientation="h",
                             marker_color=cor, text=f"{nome.capitalize()} {cp[nome]['est']:.0f}%",
                             textposition="inside", hoverinfo="skip"))
    fig.update_layout(barmode="stack", height=130, margin={"l": 0, "r": 0, "t": 0, "b": 0}, showlegend=False,
                      xaxis={"range": [0, 100], "ticksuffix": "%"}, yaxis={"visible": False})
    st.plotly_chart(fig, width="stretch")
    st.table({
        "Atributo": ["Grupo textural", "Argila", "Silte", "Areia", "Matéria orgânica", "pH em água",
                     "Saturação por bases (V%)", "CTC (T), cmolc/dm³", "Saturação por Al (m%)",
                     "Índice de avermelhamento"],
        "Faixa provável": [cp["grupo_textural"],
                           f"{cp['argila']['min']:.0f}–{cp['argila']['max']:.0f}%",
                           f"{cp['silte']['min']:.0f}–{cp['silte']['max']:.0f}%",
                           f"{cp['areia']['min']:.0f}–{cp['areia']['max']:.0f}%",
                           f"{br(cp['mo']['min'])}–{br(cp['mo']['max'])}%",
                           f"{br(q['ph']['min'])}–{br(q['ph']['max'])}",
                           f"{q['v_pct']['min']:.0f}–{q['v_pct']['max']:.0f}%",
                           f"{br(q['ctc_t']['min'])}–{br(q['ctc_t']['max'])}",
                           f"{q['m_pct']['min']:.0f}–{q['m_pct']['max']:.0f}%",
                           br(rr["valor"])]})
    st.write(f"{rr['interpretacao']} {res['materia_organica_cor']}")
    st.caption("Valores de laboratório dos perfis das classes possíveis, ponderados pela chance de cada uma. Não são "
               "medições da amostra: confirme com análise de laboratório.")


def aba_culturas(res, analise, prnt):
    """Aptidão de cada cultura e a correção do solo (calagem, gessagem, NPK) para a cultura escolhida."""
    top = res["classes"][0]
    st.caption(f"Aptidão somada em todas as classes possíveis (a mais provável é {top['nome']})"
               + (f" no bioma {res['bioma']['nome']}" if res["bioma"]["nome"] else "")
               + ": combina drenagem, profundidade, textura e fertilidade do solo com o clima do bioma. A chance é a "
               "de a aptidão ser média ou alta.")
    st.dataframe([{"Cultura": c["nome"], "Aptidão": f"{CORES_NIVEL[c['final']]} {c['final']}",
                   "Chance": pct(c["chance"]), "Solo": c["solo"], "Clima": c["clima"] or "—",
                   "Limitações": "; ".join(c["motivos"])}
                  for c in res["culturas"]], hide_index=True, width="stretch")
    nomes = [c["nome"] for c in res["culturas"]]
    ss.cultura = st.selectbox("Cultura para a recomendação de correção", nomes,
                              index=nomes.index(ss.get("cultura", nomes[0])))
    rec = recomendar(res, ss.cultura, {k: v for k, v in analise.items() if v is not None}, prnt)
    ss.rec = rec
    cal = rec["calagem"]
    c1, c2, c3 = st.columns(3)
    c1.metric("Calcário", f"{br(cal['dose_t_ha'])} t/ha" if cal["dose_t_ha"] > 0 else "Não necessário")
    c2.metric("pH ideal", f"{br(rec['ph_ideal'][0])}–{br(rec['ph_ideal'][1])}")
    c3.metric("V% desejado", f"{cal['v2']}%")
    st.write(f"**Calagem ({cal['origem']}):** {cal['texto']}")
    if cal.get("faixa_t_ha") and cal["dose_t_ha"] > 0:
        st.caption(f"Faixa provável sem análise: {br(cal['faixa_t_ha'][0])}–{br(cal['faixa_t_ha'][1])} t/ha. "
                   f"{cal['formula']} · V1={cal['v1']:.0f}%, T={br(cal['ctc_t'])}, PRNT={cal['prnt']:.0f}%")
    st.write("**Gessagem:** " + (rec["gessagem"]["texto"] if rec["gessagem"] else
                                 f"não indicada: {rec['gessagem_motivo']}."))
    st.table({"Nutriente": ["N (kg/ha)", "P₂O₅ (kg/ha)", "K₂O (kg/ha)", "Micronutrientes"],
              "Recomendação": [rec["npk"]["N"], rec["npk"]["P2O5"], rec["npk"]["K2O"],
                               ", ".join(rec["micronutrientes"])]})
    st.write(rec["observacao"])
    st.markdown("\n".join(f"- {m}" for m in rec["manejo"]))
    st.caption(rec["aviso"])


def aba_mapa(res):
    """Ponto da amostra no mapa dos biomas (offline) e, com internet, o levantamento do território."""
    fig = mapa_biomas()
    e = res["entrada"]
    if e["lat"] is not None:
        fig.add_trace(go.Scatter(x=[e["lon"]], y=[e["lat"]], mode="markers", name="Amostra",
                                 marker={"size": 14, "color": "#d62728", "line": {"width": 2, "color": "white"}},
                                 hovertemplate="Amostra<br>%{y:.4f}, %{x:.4f}<extra></extra>"))
    st.plotly_chart(fig, width="stretch")
    st.caption(f"Limites: {FONTE_BIOMAS}. Funciona sem internet.")
    if e["lat"] is not None:
        mostrar_territorio(e["lat"], e["lon"], res["classes"][0]["codigo"])


def aba_laudo(res):
    """Laudo em Markdown e os registros da sessão para pesquisa (CSV e GeoJSON)."""
    tl = ss.get("territorio")
    ent = res["entrada"]
    tl = (
        tl
        if tl and ent["lat"] is not None and tl["chave"] == (round(ent["lat"], 6), round(ent["lon"], 6))
        else None
    )
    laudo = gerar_laudo(res, ss.get("rec"), ss.get("nome", "amostra"), tl)
    st.download_button("Baixar laudo (Markdown)", laudo, f"laudo_{ss.get('nome', 'amostra')}.md", "text/markdown")
    with st.expander("Ver laudo"):
        st.markdown(laudo)
    st.markdown("**Análises desta sessão** (registro para pesquisa: entradas, parâmetros, versão do motor, "
                "hash SHA-256 da foto, resultados e incerteza)")
    colunas = ["amostra", "classe_1", "prob_1", "confianca", "estabilidade", "munsell_umida", "bioma",
               "horizonte", "profundidade_cm", "latitude", "longitude"]
    st.dataframe([{c: r.get(c) for c in colunas} for r in ss.historico], hide_index=True, width="stretch")
    c1, c2 = st.columns(2)
    c1.download_button("Baixar registros (CSV)", para_csv(ss.historico).encode("utf-8"), "geomaker_registros.csv",
                       "text/csv", width="stretch")
    c2.download_button("Baixar pontos (GeoJSON para QGIS)",
                       json.dumps(para_geojson(ss.historico), ensure_ascii=False).encode("utf-8"),
                       "geomaker_registros.geojson", "application/geo+json", width="stretch")


def resultado(e):
    """O resultado da última análise, em abas."""
    res = ss.resultado
    abas = st.tabs(["Resumo", "Classificação", "Composição", "Culturas e correção", "Mapa", "Laudo e histórico"])
    with abas[0]:
        aba_resumo(res)
    with abas[1]:
        aba_classificacao(res)
    with abas[2]:
        aba_composicao(res)
    with abas[3]:
        aba_culturas(res, e.analise, e.prnt)
    with abas[4]:
        aba_mapa(res)
    with abas[5]:
        aba_laudo(res)


# ------------------------------------------------------------------- rodapé --
def rodape():
    """Autor, versão e contatos, com o aviso de que a triagem não substitui o campo nem o laboratório."""
    st.divider()
    st.markdown(
        f"**{AUTOR['app']} v{AUTOR['versao']}** · {AUTOR['autor']} · "
        f"ORCID [{AUTOR['orcid']}]({AUTOR['orcid_url']}) · "
        f"WhatsApp [{AUTOR['whatsapp']}]({AUTOR['whatsapp_url']}) · [geomaker.org]({AUTOR['site']})")
    st.caption("Triagem por imagem: não substitui a descrição do perfil no campo nem a análise de laboratório. "
               "Classes do Sistema Brasileiro de Classificação de Solos (Embrapa, 6ª ed., 2025); chances medidas nos "
               "perfis da base de solos da Embrapa (BDSolos, 2026).")


def main():
    """Monta a página: entrada na barra lateral, prévia e análise da foto, resultado em abas e rodapé."""
    st.set_page_config(page_title="GeoMaker Solo", page_icon="🌱", layout="wide")
    ss.setdefault("historico", [])
    e = barra_lateral()
    st.title("GeoMaker Solo")
    st.caption(f"Classificação provável de solos (SiBCS), composição e correção por cultura · {AUTOR['autor']}")
    if e.arquivo is not None:
        foto(e)
    else:
        como_funciona()
    if "resultado" in ss:
        resultado(e)
    rodape()


if __name__ == "__main__":
    main()
