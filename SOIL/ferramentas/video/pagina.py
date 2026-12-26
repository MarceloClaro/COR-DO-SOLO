"""Gera a página do vídeo no site: capítulos, roteiro com as técnicas, comparação, currículo e próximos passos.

    python pagina.py

Grava site/video/index.html e as legendas em VTT, com o texto de narracao_demo.py, os tempos de falas.json e os números
de exemplo.json. O MP4 e o SRT ficam só em docs/ (montar_site.py os copia para o site); o estilo e o script da página,
em site/assets/video.css e video.js.
"""
import html
import json
import re

import legendas as LG
import narracao_demo as N
from demo_base import RAIZ
from demo_graficos import dados

SITE = RAIZ.parent / "site" / "video"
ENDERECO = "https://marceloclaro.github.io/COR-DO-SOLO/video/"
E = html.escape

CRITERIOS = ["Custo", "Tempo", "Especialista", "Incerteza declarada", "Em campo, offline", "Entrega"]
METODOS = [  # nome, detalhe e, por critério, o nível (2 favorável, 1 parcial, 0 desfavorável) e o texto
    ("Perfil + laboratório", "padrão-ouro",
     [(0, "alto"), (0, "dias a semanas"), (0, "pedólogo"), (2, "controle analítico"), (0, "não"), (2, "definitiva")]),
    ("Carta Munsell", "leitura visual",
     [(1, "carta importada"), (2, "minutos"), (1, "treino"), (0, "não declarada"), (2, "sim"), (1, "só a cor")]),
    ("Colorímetro / NIR", "sensores",
     [(0, "equipamento caro"), (2, "minutos"), (1, "calibração"), (2, "modelada"), (1, "parcial"),
      (2, "cor e atributos")]),
    ("Mapas digitais", "SoilGrids, 250\u00a0m",
     [(2, "sem custo"), (2, "imediato"), (2, "não"), (2, "por pixel"), (0, "não"), (1, "pixel, não a amostra")]),
    ("GeoMaker Solo", "triagem por imagem",
     [(1, "créditos no app"), (2, "segundos"), (2, "não"), (2, "Monte Carlo"), (2, "sim"), (1, "triagem")]),
]

BNCC = [  # área, e cada habilidade com o que ela pede e o que a turma faz no app
    ("Ciências Humanas e Sociais Aplicadas", [
        ("EM13CHS103", "hipóteses, evidências e argumentos",
         "A turma formula uma hipótese sobre a classe do solo e a confronta com o resultado e a incerteza do app."),
        ("EM13CHS106", "linguagem cartográfica e tecnologias digitais",
         "Pontos GPS exportados em GeoJSON e abertos no QGIS sobre o mapa de biomas."),
        ("EM13CHS302", "impactos das cadeias agropecuárias",
         "Aptidão por cultura e restrições do solo discutidas como parte da cadeia agropecuária."),
        ("EM13CHS304", "impactos socioambientais e consumo responsável",
         "Calagem e adubação na medida: o custo ambiental e econômico do excesso de corretivos.")]),
    ("Ciências da Natureza", [
        ("EM13CNT301", "hipóteses, medições e representação de dados",
         "Medir a cor em condições controladas (luz, folha branca) e registrar os dados."),
        ("EM13CNT303", "interpretar textos de divulgação científica",
         "Ler o laudo como texto científico: o que significam {prob}% de probabilidade e {estavel}% de "
         "estabilidade?")]),
    ("Matemática", [
        ("EM13MAT202", "pesquisa amostral: tendência central e dispersão",
         "Amostragem da turma no pátio ou na horta; média e dispersão das cores medidas."),
        ("EM13MAT313", "toda medida é acompanhada de erro",
         "O desvio da câmera e as mil simulações de Monte Carlo mostram o tamanho do erro."),
        ("EM13MAT316", "medidas de tendência central e de dispersão",
         "Frequências, estabilidade e intervalos calculados pelo próprio app.")]),
]

LICENCIATURA = [
    ("Pedologia", "morfologia e classificação"), ("Geomorfologia", "relevo e formação do solo"),
    ("Cartografia e geoprocessamento", "pontos, GeoJSON e QGIS"), ("Estatística", "incerteza, kappa e IC 95%"),
    ("Educação ambiental", "DCNEA e PNEA"), ("Estágio supervisionado", "sequências didáticas na escola"),
    ("Extensão universitária", "no mínimo 10% da carga horária"),
]

PASSOS = [  # passo, o que exige, ganho esperado e situação
    ("Conjunto de fotos rotuladas (descrição de campo + laboratório)",
     "Campanhas de coleta; 30 ou mais fotos por classe",
     "Medir o acerto em fotos de campo, com IC 95%",
     "Em parte: o acerto foi medido em perfis descritos; faltam as fotos com laboratório parceiro."),
    ("Calibração de cor", "Folha branca ou cartão de cores na foto", "Erro de cor menor e incerteza mais estreita",
     "Pronto: folha branca na foto e calibração de cada celular."),
    ("Análise do perfil com vários horizontes", "Fotos de A, B e C do mesmo ponto",
     "Gradiente textural e cor por horizonte, que separam Argissolos de Latossolos",
     "Em parte: a argila dos horizontes A e B entra na conta; falta o fluxo com três fotos."),
    ("Covariáveis ambientais (relevo, geologia, clima)", "Bases do IBGE, da CPRM e do SRTM no aparelho",
     "Conhecimento do lugar mais fino que o do bioma",
     "Em parte: relevo, geologia e clima entram no laudo, com internet."),
]

PERGUNTAS = [
    ("Qual é a acurácia real do app?",
     "Em perfis reais que não entraram no ajuste, com o erro de cor de um celular simulado, a classe mais provável "
     "acertou {cor1}% com cor e lugar e {campo1}% com as sete respostas de campo; entre as três primeiras, {cor3}% e "
     "{campo3}%. Falta repetir a medida com fotos feitas em campo (passo 1): o modo lote já calcula a acurácia com IC "
     "95% de Wilson, o kappa e a matriz de confusão. As medidas do lote que aparecem no vídeo são de fotos simuladas e "
     "só mostram a ferramenta."),
    ("Uma foto de celular é confiável para cor de solo?",
     "Com incerteza declarada, sim, como triagem. O erro medido em celulares (Li et al., 2025) entra no Monte Carlo, "
     "com desvio de {papel} por canal CIELAB quando há folha branca e de {sem_papel} sem ela, e a confiança é "
     "rebaixada quando a classe oscila. A folha branca na foto e a calibração do aparelho estreitam esse erro."),
    ("Por que classificar pela cor, e não pelo espectro?",
     "Pelo acesso: a câmera já está no bolso de estudantes e produtores. Espectroscopia é mais precisa, mas exige "
     "equipamento e calibração; o app indica onde vale gastar com ela."),
    ("O app substitui o pedólogo ou o laboratório?",
     "Não. Ele faz triagem: prioriza pontos, orienta a coleta e ensina a lógica do SiBCS. A classificação final segue "
     "dependendo da descrição do perfil e da análise de laboratório."),
]

REFERENCIAS = [  # as de Psicologia e aprendizagem vêm de narracao_demo.REFERENCIAS
    "SANTOS, H. G. dos et al. *Sistema brasileiro de classificação de solos*. 6. ed. rev. e ampl. Brasília, DF: "
    "Embrapa, 2025.",
    "SANTOS, R. D. et al. *Manual de descrição e coleta de solo no campo*. 7. ed. Viçosa: SBCS, 2015.",
    "EMBRAPA SOLOS. *Dados morfológicos e analíticos de solos do Brasil* (BDSolos). Versão 2. Brasília, DF: Redape, "
    "2026. DOI 10.48432/DDBVFO.",
    "LI, S. et al. Using a reference color plate to correct smartphone-derived soil color measurements with different "
    "smartphones under different lighting conditions. *Soil Systems*, Basel, v. 9, n. 3, art. 93, 2025. "
    "DOI 10.3390/soilsystems9030093.",
    "BRASIL. Ministério da Educação. *Base Nacional Comum Curricular*: Ensino Médio. Brasília, 2018.",
    "BRASIL. CNE/CES. Resolução nº 14, de 13 de março de 2002 (Diretrizes Curriculares Nacionais dos cursos de "
    "Geografia).",
    "BRASIL. CNE/CP. Resolução nº 2, de 15 de junho de 2012 (Diretrizes Curriculares Nacionais para a Educação "
    "Ambiental).",
    "BRASIL. Lei nº 9.795, de 27 de abril de 1999 (Política Nacional de Educação Ambiental).",
    "BRASIL. CNE/CES. Resolução nº 7, de 18 de dezembro de 2018 (Diretrizes para a Extensão na Educação Superior).",
    "DEMATTÊ, J. A. M. et al. The Brazilian Soil Spectral Library (BSSL). *Geoderma*, v. 354, 113793, 2019.",
    "POGGIO, L. et al. SoilGrids 2.0: producing soil information for the globe with quantified spatial uncertainty. "
    "*SOIL*, v. 7, p. 217-240, 2021.",
    "WILSON, E. B. Probable inference, the law of succession, and statistical inference. *JASA*, v. 22, p. 209-212, "
    "1927.",
    "COHEN, J. A coefficient of agreement for nominal scales. *Educational and Psychological Measurement*, v. 20, "
    "n. 1, p. 37-46, 1960.",
]


def numeros():
    """Os números citados na página: os do exemplo do vídeo, os do acerto medido e os do erro de cor."""
    exemplo = json.loads((RAIZ / "ferramentas" / "video" / "exemplo.json").read_text(encoding="utf-8"))
    acerto, erro = dados("referencia_solos")["desempenho"]["B"]["resumo"]["4.0"], dados("calibracao")["erro"]
    vence = {k["codigo"]: k["freq"] for k in exemplo["incerteza"]["frequencia"]}
    fracoes = {"prob": exemplo["classes"][0]["prob"], "estavel": vence[exemplo["classes"][0]["codigo"]],
               "cor1": acerto["cor"]["top1"], "cor3": acerto["cor"]["top3"],
               "campo1": acerto["completo"]["top1"], "campo3": acerto["completo"]["top3"]}
    return {"versao": exemplo["versao"], "paginas": exemplo["laudo"]["paginas"],
            **{k: int(100 * v + 0.5) for k, v in fracoes.items()},
            **{k: f"{erro[k]:.1f}".replace(".", ",") for k in ("papel", "sem_papel")}}


def capitulos_html(cenas):
    """Lista de capítulos: botões que saltam para o começo de cada cena."""
    return "".join(f'\n      <li><button class="ir cap" data-t="{ini:.2f}" data-fim="{fim:.2f}">'
                   f'<span class="t">{N.relogio(ini)}</span><span>{E(c["titulo"])}</span></button></li>'
                   for c, (ini, fim) in cenas)


def roteiro_html(cenas):
    """O roteiro: um artigo por cena, com o instante, a fala, o que aparece na tela, a técnica e o uso na aula."""
    out = []
    for i, (c, (ini, _)) in enumerate(cenas, 1):
        itens = [(t, re.sub(r'"([^"]+)"', r"“\1”", c[k])) for t, k in (("Na tela", "efeito"), ("Técnica", "tecnica"))]
        itens += [("Na aula", f["aula"]) for f in c["falas"] if f["aula"]]
        quando = N.relogio(ini)
        out.append(f"""
    <article class="cena" id="cena-{c['cena']}">
      <div class="cena-tempo">
        <button class="ir" data-t="{ini:.2f}" aria-label="Ir para {E(c['titulo'])}, em {quando}">{quando}</button>
        <span class="cena-num">{i:02d}</span>
      </div>
      <div class="cena-corpo">
        <h3>{E(c['titulo'])}</h3>
        <p class="fala">“{E(' '.join(f['texto'] for f in c['falas']))}”</p>
        <dl>{''.join(f'<dt>{t}</dt><dd>{E(d)}</dd>' for t, d in itens)}</dl>
      </div>
    </article>""")
    return "".join(out)


def comparacao_html():
    """Tabela que compara os métodos, critério por critério."""
    nivel = {2: ("bom", "favorável"), 1: ("medio", "parcial"), 0: ("ruim", "desfavorável")}
    linhas = []
    for nome, sub, celulas in METODOS:
        tds = "".join(f'<td><span class="ponto {nivel[n][0]}" title="{nivel[n][1]}"></span>{E(t)}'
                      f'<span class="sr"> ({nivel[n][1]})</span></td>' for n, t in celulas)
        cls = ' class="destaque"' if nome == "GeoMaker Solo" else ""
        linhas.append(f'\n      <tr{cls}><th scope="row">{E(nome)}<small>{E(sub)}</small></th>{tds}</tr>')
    cab = "".join(f'<th scope="col">{E(c)}</th>' for c in CRITERIOS)
    return f"""<div class="rolagem"><table class="comp"><thead><tr><th scope="col">Método</th>{cab}</tr></thead>
      <tbody>{''.join(linhas)}</tbody></table></div>"""


def bncc_html(num):
    """As habilidades da BNCC por área, com o que a turma faz em cada uma."""
    return "".join(
        f'\n        <div class="grupo"><h3>{E(area)}</h3><ul class="hab">'
        + "".join(f'<li><b>{cod}</b> <span class="desc">{E(pede)}</span>'
                  f'<span class="uso">{E(faz.format(**num))}</span></li>'
                  for cod, pede, faz in habilidades) + "</ul></div>"
        for area, habilidades in BNCC)


def referencias_html():
    """As referências do vídeo e da página, em ordem alfabética."""
    todas = REFERENCIAS + [lin[2:] for lin in N.REFERENCIAS.splitlines() if lin.startswith("- ")]
    return "".join("\n      <li>" + re.sub(r"\*(.+?)\*", r"<i>\1</i>", E(r, quote=False)) + "</li>"
                   for r in sorted(todas, key=str.casefold))


def montar():
    """O HTML da página."""
    voz = json.loads(N.FALAS_DO_VIDEO.read_text(encoding="utf-8"))
    cenas, num, autor = list(zip(N.CENAS, N.capitulos(voz))), numeros(), dados("autor")
    total = cenas[-1][1][1]
    minutos = round(total / 60)
    titulo = "GeoMaker Solo em vídeo: da foto ao laudo do solo"
    resumo = (f"Vídeo narrado em português ({minutos} min): folha branca, classe provável com a incerteza, mapas, água "
              "no solo, culturas e o laudo em PDF. Com roteiro, comparação com outros métodos e uso em sala de aula.")
    passos = "".join(f'\n      <tr><th scope="row"><span class="n">{i}</span>{E(passo)}</th><td>{E(exige)}</td>'
                     f'<td>{E(ganho)}</td><td class="sit">{E(situacao)}</td></tr>'
                     for i, (passo, exige, ganho, situacao) in enumerate(PASSOS, 1))
    perguntas = "".join(f"\n    <details><summary>{E(q)}</summary><p>{E(r.format(**num))}</p></details>"
                        for q, r in PERGUNTAS)
    licenciatura = "".join(f"<li><b>{E(t)}</b><span>{E(s)}</span></li>" for t, s in LICENCIATURA)
    return f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{titulo}</title>
<meta name="description" content="{resumo}">
<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:title" content="{titulo}">
<meta property="og:description" content="{resumo}">
<meta property="og:url" content="{ENDERECO}">
<meta property="og:image" content="{ENDERECO}capa.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="../app/icone.png">
<link rel="stylesheet" href="../assets/video.css">
</head>
<body>
<div class="casca">
  <nav class="nav"><a href="../">← GeoMaker Solo</a><a href="../app/">Abrir o app</a>
    <a href="{autor['projeto']}">GitHub</a></nav>
  <header class="topo">
    <p class="chapeu">Vídeo · {minutos} min · narração em português do Brasil</p>
    <h1>Da foto ao laudo do solo, em {minutos} minutos</h1>
    <p class="lead">Uma análise completa no aplicativo: a folha branca, a classe provável com a incerteza, os mapas, a
      água, o imóvel, as culturas e o laudo de {num['paginas']} páginas. Depois, como levar isso para a sala de
      aula.</p>
    <div class="video">
      <video id="video" controls playsinline preload="metadata" poster="capa.jpg">
        <source src="geomaker-solo.mp4" type="video/mp4">
        <track kind="subtitles" src="legendas_pt-BR.vtt" srclang="pt-BR" label="Português (Brasil)" default>
      </video>
    </div>
    <p class="meta-video"><span>{N.relogio(total)} · 1280×720 · legendas em português</span>
      <a href="geomaker-solo.mp4" download>Baixar o vídeo (MP4)</a>
      <a href="legendas_pt-BR.srt" download>Legendas (SRT)</a></p>
    <p class="nota">A análise foi feita na versão {num['versao']}, com as fontes públicas consultadas de verdade: as que
      não responderam no dia aparecem assim no laudo. A foto da amostra é a de exemplo do projeto. A folha branca, as
      respostas de campo e os resultados de laboratório são de demonstração, e as seis fotos do lote são simuladas.
      O ponto fica numa gleba pública de Teresina (PI), e o resultado não descreve o solo real dela.</p>
    <ol class="caps" aria-label="Capítulos">{capitulos_html(cenas)}
    </ol>
  </header>

  <section id="roteiro">
    <h2>Roteiro, cena a cena</h2>
    <p class="intro">Cada cena usa uma técnica de psicologia do comportamento ou de aprendizagem multimídia, sem
      depoimentos inventados nem promessas sem prova: a persuasão vem de dados verificáveis e de limites
      declarados.</p>{roteiro_html(cenas)}
  </section>

  <section id="comparacao">
    <h2>Comparação com outros meios de classificação</h2>
    <p class="intro">Seis critérios práticos. O GeoMaker Solo não substitui nenhum método: ocupa o espaço da triagem
      imediata, no próprio lugar e com a incerteza declarada.</p>
    {comparacao_html()}
    <p class="legenda"><span><span class="ponto bom"></span>favorável</span>
      <span><span class="ponto medio"></span>parcial</span>
      <span><span class="ponto ruim"></span>desfavorável</span></p>
    <p class="nota">Uso recomendado: triar muitos pontos com o app e enviar ao laboratório os que mudam a decisão
      (classe instável, confiança baixa ou conflito com o relevo).</p>
  </section>

  <section id="curriculo">
    <h2>Formação: ensino médio e licenciatura em Geografia</h2>
    <p class="intro">Habilidades da BNCC que o app ajuda a trabalhar e componentes da licenciatura que ele integra.</p>
    <div class="colunas">
      <div>{bncc_html(num)}
      </div>
      <div class="lic"><h3>Licenciatura em Geografia</h3><ul>{licenciatura}</ul>
        <p class="base">BNCC (MEC, 2018) · DCN de Geografia: Res. CNE/CES 14/2002 · DCNEA: Res. CNE/CP 2/2012 · PNEA:
          Lei 9.795/1999 · Extensão: Res. CNE/CES 7/2018 (no mínimo 10% da carga horária).</p>
        <p class="nota">Sequência de quatro aulas: coletar e fotografar; comparar com a carta; levar os pontos ao mapa;
          debater o que a incerteza revela.</p>
      </div>
    </div>
  </section>

  <section id="proximos">
    <h2>Próximos passos</h2>
    <p class="intro">O que cada passo exige, o que ele entrega e o que já foi feito na versão {num['versao']}.</p>
    <div class="rolagem"><table class="passos"><thead><tr><th scope="col">Passo</th><th scope="col">O que exige</th>
      <th scope="col">Ganho esperado</th><th scope="col">Situação</th></tr></thead><tbody>{passos}
      </tbody></table></div>
  </section>

  <section id="perguntas">
    <h2>Perguntas frequentes</h2>{perguntas}
  </section>

  <section id="producao">
    <h2>Como o vídeo foi feito</h2>
    <p class="intro">As telas são do aplicativo e as páginas são do laudo em PDF, gravadas numa visita de demonstração.
      Os gráficos são desenhados por código com os números dessa mesma visita. A narração usa voz sintética em português
      do Brasil, conferida por transcrição automática; a trilha é original, também sintetizada. Os scripts estão em
      <a href="{autor['projeto']}/tree/master/SOIL/ferramentas/video">SOIL/ferramentas/video</a>.</p>
    <h3>Referências</h3>
    <ol class="refs">{referencias_html()}
    </ol>
  </section>

  <footer>
    <p><b>GeoMaker Solo</b> · {autor['autor']} · ORCID <a href="{autor['orcid_url']}">{autor['orcid']}</a>
      · WhatsApp <a href="{autor['whatsapp_url']}">{autor['whatsapp']}</a></p>
    <p>App no navegador: <a href="../app/">abrir o GeoMaker Solo</a> · Código, APK e documentação:
      <a href="{autor['projeto']}">github.com/MarceloClaro/COR-DO-SOLO</a></p>
    <p>Projeto independente, sem vínculo com a Embrapa. Triagem por imagem: não substitui a descrição de campo nem a
      análise de laboratório.</p>
  </footer>
</div>
<script src="../assets/video.js"></script>
</body>
</html>
"""


def main():
    """Grava a página e as legendas em VTT."""
    voz = json.loads(N.FALAS_DO_VIDEO.read_text(encoding="utf-8"))
    (SITE / "index.html").write_text(montar(), encoding="utf-8")
    (SITE / "legendas_pt-BR.vtt").write_text(LG.vtt(N.legendas(voz)), encoding="utf-8")
    print(SITE / "index.html")


if __name__ == "__main__":
    main()
