"""Gera site/video/ (GitHub Pages): vídeo, capítulos, roteiro com técnicas, comparação, currículo e próximos passos.

Copia para lá o MP4 web, a capa e as legendas de saida/ (gerados por montar.py).
"""
import html
import json
import pathlib
import shutil

import roteiro
from cenas import METODOS, CRITERIOS, BNCC, LICENCIATURA, PASSOS

AQUI = pathlib.Path(__file__).resolve().parent
TL = json.loads((AQUI / "timeline.json").read_text())
MC = json.loads((AQUI / "dados_mc.json").read_text())
N = round(100 * MC["incerteza"]["estabilidade"])
# O vídeo traz os números do motor 1.1.0 (dados_mc.json). A página diz o que mudou; tests/test_site.py confere com o motor.
PROB_NO_VIDEO, PROB_AGORA = round(100 * MC["classes"][0]["prob"]), 21
E = html.escape

NA_TELA = {
    "gancho": "Foto real da amostra em movimento lento de câmera; fichas de cor do ferro, da água e da matéria "
              "orgânica; a página 10YR calculada da renotação Munsell; o celular sobe com o app aberto.",
    "problema": "Três cartões (produtor, professor, pesquisador) acendem um a um; a mesma cor de solo aparece sob três "
                "luzes.",
    "solucao": "Revelação da marca com impacto sonoro; o app real rola do formulário ao resultado; navegador e Android "
               "sem internet; selos de gratuito, código aberto e auditável.",
    "pipeline": "Seis estações do método com dados reais do motor: pixels descartados pela máscara, grupos k-médias "
                "(40, 27, 24 e 10%), 10YR 4/1 → 7.5YR 2.5/2, perfil A-B-C e mapa de biomas do IBGE.",
    "montecarlo": f"As 100 simulações reais (semente 12345) no plano a*b*; estabilidade de {N}%; a regra que rebaixa a "
                  "confiança; probabilidade entre 22% e 43% (intervalo de 90%).",
    "validacao": "Tela do modo lote com o selo “exemplo com imagens sintéticas”; Wilson, kappa, matriz de confusão e "
                 "ΔE2000; o SHA-256 real da foto sendo digitado; 37 testes automáticos.",
    "comparacao": "Quadro de 5 métodos × 6 critérios em verde, âmbar e vermelho; a linha do GeoMaker em destaque, com "
                  "a entrega “triagem” em âmbar.",
    "banca": "Diagrama de Venn: pedologia, geografia e educação científica e ambiental, com três aplicações em cada "
             "área.",
    "escola": "Nove habilidades da BNCC do Ensino Médio e sete componentes da licenciatura, com a base legal.",
    "sequencia": "Quatro aulas encadeadas: coletar, comparar, mapear e debater a incerteza.",
    "futuro": "Rota com os quatro próximos passos (o que exige e ganho esperado) e uma rede ilustrativa de escolas e "
              "laboratórios.",
    "convite": "Três passos (hoje, amanhã, próxima aula), a frase-tema e o cartão final com QR do repositório, autor e "
               "aviso de independência.",
}

BNCC_USO = {
    "EM13CHS103": "A turma formula uma hipótese sobre a classe do solo e a confronta com o resultado e a incerteza do "
                  "app.",
    "EM13CHS106": "Pontos GPS exportados em GeoJSON e abertos no QGIS sobre o mapa de biomas.",
    "EM13CHS302": "Aptidão por cultura e restrições do solo discutidas como parte da cadeia agropecuária.",
    "EM13CHS304": "Calagem e adubação na medida: o custo ambiental e econômico do excesso de corretivos.",
    "EM13CNT301": "Medir a cor em condições controladas (luz, papel branco) e registrar os dados.",
    "EM13CNT303": f"Ler o laudo do app como texto científico: o que significam {PROB_AGORA}% de probabilidade e {N}% de "
                  "estabilidade?",
    "EM13MAT202": "Amostragem da turma no pátio ou na horta; média e dispersão das cores medidas.",
    "EM13MAT313": "Toda medida tem erro: o σ da câmera e as 100 simulações de Monte Carlo.",
    "EM13MAT316": "Frequências, estabilidade e intervalos calculados pelo próprio app.",
}

SITUACAO = ["Em parte na 1.8.0: o acerto foi medido em perfis descritos; faltam as fotos com laboratório parceiro.",
            "Pronto na 1.8.0: folha branca na foto e calibração de cada celular.",
            "Em parte na 1.8.0: a argila dos horizontes A e B entra na conta; falta o fluxo com três fotos.",
            "Em parte na 1.8.0: relevo, geologia e clima entram no laudo, com internet."]

CUSTO_NO_APP = (1, "créditos no app")  # o vídeo dizia "gratuito": as chaves de crédito vieram depois

PERGUNTAS = [
    ("Qual é a acurácia real do app?",
     "Em perfis reais que não entraram no ajuste, com o erro de cor de um celular simulado, a classe mais provável "
     "acertou 31% com cor e lugar e 50% com as sete respostas de campo; entre as três primeiras, 61% e 80%. Falta "
     "repetir a medida com fotos feitas em campo (passo 1): o modo lote já calcula acurácia com IC 95% de Wilson, "
     "kappa e matriz de confusão. A tela de validação do vídeo usa imagens sintéticas e está sinalizada assim."),
    ("Uma foto de celular é confiável para cor de solo?",
     "Com incerteza declarada, sim, como triagem. O erro medido em celulares entra no Monte Carlo (desvio de 4,0 por "
     "canal CIELAB com folha branca e de 7,5 sem ela), e a confiança é rebaixada quando a classe oscila. A folha branca "
     "na foto e a calibração do aparelho (passo 2) estreitam esse erro."),
    ("Por que classificar pela cor, e não pelo espectro?",
     "Pelo acesso: a câmera já está no bolso de alunos e produtores. Espectroscopia é mais precisa, mas exige "
     "equipamento e calibração; o app indica onde vale gastar com ela."),
    ("O app substitui o pedólogo ou o laboratório?",
     "Não. Ele faz triagem: prioriza pontos, orienta a coleta e ensina a lógica do SiBCS. A classificação final segue "
     "dependendo da descrição do perfil e da análise de laboratório."),
]

REFS = [
    "EMBRAPA. <i>Sistema Brasileiro de Classificação de Solos</i>. 5. ed. Brasília, DF: Embrapa, 2018.",
    "SANTOS, R. D. et al. <i>Manual de descrição e coleta de solo no campo</i>. 7. ed. Viçosa: SBCS, 2015.",
    "EMBRAPA SOLOS. <i>Dados morfológicos e analíticos de solos do Brasil</i> (BDSolos). Versão 2. Brasília, DF: Redape, "
    "2026. DOI 10.48432/DDBVFO.",
    "BRASIL. Ministério da Educação. <i>Base Nacional Comum Curricular</i>: Ensino Médio. Brasília, 2018.",
    "BRASIL. CNE/CES. Resolução nº 14, de 13 de março de 2002 (Diretrizes Curriculares Nacionais dos cursos de "
    "Geografia).",
    "BRASIL. CNE/CP. Resolução nº 2, de 15 de junho de 2012 (Diretrizes Curriculares Nacionais para a Educação "
    "Ambiental).",
    "BRASIL. Lei nº 9.795, de 27 de abril de 1999 (Política Nacional de Educação Ambiental).",
    "BRASIL. CNE/CES. Resolução nº 7, de 18 de dezembro de 2018 (Diretrizes para a Extensão na Educação Superior).",
    "DEMATTÊ, J. A. M. et al. The Brazilian Soil Spectral Library (BSSL). <i>Geoderma</i>, v. 354, 113793, 2019.",
    "POGGIO, L. et al. SoilGrids 2.0: producing soil information for the globe with quantified spatial uncertainty. "
    "<i>SOIL</i>, v. 7, p. 217–240, 2021.",
    "SHARMA, G.; WU, W.; DALAL, E. N. The CIEDE2000 color-difference formula. <i>Color Research &amp; Application</i>, "
    "v. 30, n. 1, p. 21–30, 2005.",
    "WILSON, E. B. Probable inference, the law of succession, and statistical inference. <i>JASA</i>, v. 22, p. "
    "209–212, 1927.",
    "COHEN, J. A coefficient of agreement for nominal scales. <i>Educational and Psychological Measurement</i>, v. 20, "
    "n. 1, p. 37–46, 1960.",
    "LOEWENSTEIN, G. The psychology of curiosity. <i>Psychological Bulletin</i>, v. 116, n. 1, p. 75–98, 1994.",
    "GREEN, M. C.; BROCK, T. C. The role of transportation in the persuasiveness of public narratives. <i>Journal of "
    "Personality and Social Psychology</i>, v. 79, n. 5, p. 701–721, 2000.",
    "KAHNEMAN, D.; TVERSKY, A. Prospect theory: an analysis of decision under risk. <i>Econometrica</i>, v. 47, n. 2, "
    "p. 263–291, 1979.",
    "FOGG, B. J. A behavior model for persuasive design. In: <i>Persuasive 2009</i>. ACM, 2009.",
    "CIALDINI, R. B. <i>Influence: science and practice</i>. 5. ed. Boston: Pearson, 2009.",
    "MAYER, R. E. <i>Multimedia learning</i>. 2. ed. Cambridge: Cambridge University Press, 2009.",
    "ALLEN, M. Meta-analysis comparing the persuasiveness of one-sided and two-sided messages. <i>Western Journal of "
    "Speech Communication</i>, v. 55, n. 4, p. 390–404, 1991.",
    "GOLLWITZER, P. M. Implementation intentions: strong effects of simple plans. <i>American Psychologist</i>, v. 54, "
    "n. 7, p. 493–503, 1999.",
    "NORTON, M. I.; MOCHON, D.; ARIELY, D. The IKEA effect: when labor leads to love. <i>Journal of Consumer "
    "Psychology</i>, v. 22, n. 3, p. 453–460, 2012.",
    "FREEDMAN, J. L.; FRASER, S. C. Compliance without pressure: the foot-in-the-door technique. <i>Journal of "
    "Personality and Social Psychology</i>, v. 4, n. 2, p. 195–202, 1966.",
]


def mmss(s):
    """Tempo em segundos no formato m:ss."""
    return f"{int(s // 60)}:{int(s % 60):02d}"


def roteiro_html():
    """HTML do roteiro: um artigo por cena, com tempo, fala, o que aparece na tela e a técnica."""
    falas = {}
    for c in roteiro.CENAS:
        falas[c["id"]] = [l.replace("{N}", str(N)) for _, l, _ in c["falas"]]
    out = []
    for i, c in enumerate(TL["cenas"]):
        texto = " ".join(falas[c["id"]])
        out.append(f"""
      <article class="cena" id="cena-{c['id']}">
        <div class="cena-tempo">
          <button class="ir" data-t="{c['ini']:.2f}" aria-label="Ir para {E(c['capitulo'])} em \
{mmss(c['ini'])}">{mmss(c['ini'])}</button>
          <span class="cena-num">{i:02d}</span>
        </div>
        <div class="cena-corpo">
          <h3>{E(c['capitulo'])}</h3>
          <p class="fala">“{E(texto)}”</p>
          <dl>
            <dt>Na tela</dt><dd>{E(NA_TELA[c['id']])}</dd>
            <dt>Técnica</dt><dd>{E(roteiro.TECNICA[c['id']])}</dd>
          </dl>
        </div>
      </article>""")
    return "".join(out)


def capitulos_html():
    """HTML da lista de capítulos (botões que saltam para o início de cada cena)."""
    return "".join(f'<li><button class="ir cap" data-t="{c["ini"]:.2f}" data-fim="{c["ini"] + c["dur"]:.2f}">'
                   f'<span class="t">{mmss(c["ini"])}</span><span>{E(c["capitulo"])}</span></button></li>'
                   for c in TL["cenas"])


def comparacao_html():
    """HTML da tabela que compara os métodos por critério (favorável, parcial, desfavorável)."""
    nivel = {2: ("bom", "favorável"), 1: ("medio", "parcial"), 0: ("ruim", "desfavorável")}
    cab = "".join(f"<th scope='col'>{E(c)}</th>" for c in CRITERIOS)
    linhas = []
    for nome, sub, cel in METODOS:
        cel = [CUSTO_NO_APP] + cel[1:] if nome == "GeoMaker Solo" else cel
        tds = "".join(f'<td><span class="ponto {nivel[n][0]}" title="{nivel[n][1]}"></span>{E(t)}'
                      f'<span class="sr"> ({nivel[n][1]})</span></td>' for n, t in cel)
        cls = ' class="destaque"' if nome == "GeoMaker Solo" else ""
        linhas.append(f"<tr{cls}><th scope='row'>{E(nome)}<small>{E(sub)}</small></th>{tds}</tr>")
    return f"""<div class="rolagem"><table class="comp"><thead><tr><th scope="col">Método</th>{cab}</tr></thead>
      <tbody>{''.join(linhas)}</tbody></table></div>"""


def bncc_html():
    """HTML das habilidades da BNCC por grupo, com o uso de cada uma."""
    out = []
    for grupo, hab in BNCC:
        itens = "".join(f"<li><b>{c}</b> <span class='desc'>{E(d)}</span><span class='uso'>{E(BNCC_USO[c])}</span></li>"
                        for c, d, _ in hab)
        out.append(f"<div class='grupo'><h4>{E(grupo)}</h4><ul class='hab'>{itens}</ul></div>")
    return "".join(out)


def licenciatura_html():
    """HTML da lista de disciplinas da licenciatura."""
    return "".join(f"<li><b>{E(t)}</b><span>{E(s)}</span></li>" for _, t, s, _ in LICENCIATURA)


def passos_html():
    """HTML das linhas da tabela de próximos passos, com a situação de cada um."""
    return "".join(
        f"<tr><th scope='row'><span class='n'>{i + 1}</span>{E(p[2])}</th><td>{E(p[3])}</td><td>{E(p[4])}</td>"
        f"<td class='sit'>{E(SITUACAO[i])}</td></tr>"
        for i, p in enumerate(PASSOS)
    )


def perguntas_html():
    """HTML das perguntas e respostas (um bloco recolhível por pergunta)."""
    return "".join(f"<details><summary>{E(q)}</summary><p>{E(r)}</p></details>" for q, r in PERGUNTAS)


def main():
    """Grava site/video/index.html e copia para lá o vídeo, a capa e as legendas que existirem."""
    dur = TL["total"]
    pagina = f"""<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>GeoMaker Solo na banca</title>
<meta name="description" content="Vídeo narrado em português (6 min) e roteiro: rigor do método, comparação com outros \
meios de classificação, uso na educação e próximos passos do GeoMaker Solo.">
<meta name="claude:search" content="GeoMaker Solo vídeo banca pedologia geografia educação ambiental SiBCS Munsell \
Monte Carlo BNCC licenciatura roteiro">
<link rel="icon" href="../app/icone.png">
<style>
@font-face {{
  font-family: Geist; src: url("../assets/fontes/geist.woff2") format("woff2");
  font-weight: 100 900; font-display: swap;
}}
:root {{
  color-scheme: light;
  --bg: #f8f3ed; --sup: #fffdfa; --sup2: #f1e9e0; --tinta: #241a14; --suave: #66574b; --linha: #e3d7ca;
  --acento: #a84e1c; --acento-sup: #f6e3d6; --bom: #3d7a37; --medio: #a7760c; --ruim: #b3412c;
  --sombra: 0 1px 2px rgb(60 30 10 / .06), 0 8px 24px rgb(60 30 10 / .06);
}}
@media (prefers-color-scheme: dark) {{
  :root:not([data-theme="light"]) {{
    color-scheme: dark;
    --bg: #14100d; --sup: #1d1714; --sup2: #271f1a; --tinta: #f4ece3; --suave: #b4a597; --linha: #3a2f28;
    --acento: #ea9562; --acento-sup: #3a2418; --bom: #8cc16e; --medio: #e3b04b; --ruim: #ec7a63;
    --sombra: 0 1px 2px rgb(0 0 0 / .3), 0 8px 24px rgb(0 0 0 / .25);
  }}
}}
:root[data-theme="dark"] {{
  color-scheme: dark;
  --bg: #14100d; --sup: #1d1714; --sup2: #271f1a; --tinta: #f4ece3; --suave: #b4a597; --linha: #3a2f28;
  --acento: #ea9562; --acento-sup: #3a2418; --bom: #8cc16e; --medio: #e3b04b; --ruim: #ec7a63;
  --sombra: 0 1px 2px rgb(0 0 0 / .3), 0 8px 24px rgb(0 0 0 / .25);
}}
* {{ box-sizing: border-box; }}
html {{ -webkit-text-size-adjust: 100%; }}
body {{ margin: 0; background: var(--bg); color: var(--tinta); font: 400 17px/1.6 Geist, system-ui, sans-serif; }}
a {{ color: var(--acento); text-underline-offset: 3px; }}
.casca {{ max-width: 1040px; margin: 0 auto; padding: 0 16px; }}
header.topo {{ padding: 48px 0 24px; }}
.chapeu {{ font-size: 13px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: var(--acento); \
margin: 0 0 12px; }}
h1 {{ font-size: clamp(30px, 5vw, 46px); line-height: 1.1; letter-spacing: -.02em; margin: 0 0 16px; font-weight: 800; \
text-wrap: balance; }}
.lead {{ font-size: 19px; color: var(--suave); max-width: 760px; margin: 0; }}
.video {{ margin: 28px 0 0; background: #000; border-radius: 16px; overflow: hidden; box-shadow: var(--sombra); \
aspect-ratio: 16 / 9; }}
.video video {{ display: block; width: 100%; height: 100%; }}
.meta-video {{ display: flex; flex-wrap: wrap; gap: 8px 20px; margin: 14px 0 0; font-size: 14px; color: var(--suave); }}
.meta-video a {{ font-weight: 600; }}
.caps {{ list-style: none; padding: 0; margin: 22px 0 0; display: grid; grid-template-columns: repeat(auto-fill, \
minmax(176px, 1fr)); gap: 8px; }}
button.ir {{ font: inherit; cursor: pointer; border: 1px solid var(--linha); background: var(--sup); color: \
var(--tinta); border-radius: 10px; }}
button.ir:hover {{ border-color: var(--acento); }}
button.ir:focus-visible {{ outline: 2px solid var(--acento); outline-offset: 2px; }}
.cap {{ width: 100%; display: flex; gap: 10px; align-items: baseline; padding: 9px 12px; text-align: left; font-size: \
15px; }}
.cap .t {{ font-variant-numeric: tabular-nums; color: var(--acento); font-weight: 600; min-width: 34px; }}
.cap.atual {{ background: var(--acento-sup); border-color: var(--acento); }}
section {{ padding: 56px 0 8px; }}
h2 {{ font-size: clamp(24px, 3.4vw, 32px); letter-spacing: -.015em; line-height: 1.2; margin: 0 0 10px; }}
.intro {{ color: var(--suave); max-width: 760px; margin: 0 0 24px; }}
.cena {{ display: grid; grid-template-columns: 84px 1fr; gap: 16px; padding: 22px 0; border-top: 1px solid \
var(--linha); }}
.cena-tempo {{ display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }}
.cena-tempo .ir {{ padding: 4px 10px; font-size: 14px; font-weight: 600; color: var(--acento); font-variant-numeric: \
tabular-nums; }}
.cena-num {{ font-size: 13px; color: var(--suave); padding-left: 2px; }}
.cena h3 {{ margin: 0 0 6px; font-size: 19px; }}
.fala {{ margin: 0 0 12px; font-size: 17px; }}
.cena dl {{ display: grid; grid-template-columns: 92px 1fr; gap: 6px 14px; margin: 0; font-size: 15px; }}
.cena dt {{ color: var(--suave); font-weight: 600; }}
.cena dd {{ margin: 0; color: var(--suave); }}
.rolagem {{ position: relative; overflow-x: auto; border: 1px solid var(--linha); border-radius: 14px; background: \
var(--sup); }}
table {{ border-collapse: collapse; width: 100%; font-size: 15px; }}
.comp {{ min-width: 820px; }}
th, td {{ padding: 12px 14px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--linha); }}
thead th {{ font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: var(--suave); font-weight: 600; \
background: var(--sup2); }}
tbody tr:last-child th, tbody tr:last-child td {{ border-bottom: 0; }}
tbody th {{ font-weight: 600; }}
tbody th small {{ display: block; font-weight: 400; color: var(--suave); font-size: 13px; }}
.comp td {{ white-space: nowrap; }}
.ponto {{ display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 8px; vertical-align: \
1px; }}
.ponto.bom {{ background: var(--bom); }} .ponto.medio {{ background: var(--medio); }} .ponto.ruim {{ background: \
var(--ruim); }}
tr.destaque {{ background: var(--acento-sup); }}
tr.destaque th {{ color: var(--acento); }}
.legenda {{ display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 14px; color: var(--suave); margin: 12px 0 0; }}
.nota {{ margin: 16px 0 0; padding: 14px 16px; border-left: 3px solid var(--acento); background: var(--sup); \
border-radius: 0 10px 10px 0; font-size: 15px; }}
.sr {{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }}
.colunas {{ display: grid; grid-template-columns: 1.4fr 1fr; gap: 28px; align-items: start; }}
.grupo h4, .lic h4 {{ margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: \
var(--suave); }}
.grupo + .grupo {{ margin-top: 22px; }}
ul.hab {{ list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }}
ul.hab li {{ background: var(--sup); border: 1px solid var(--linha); border-radius: 12px; padding: 12px 14px; }}
ul.hab b {{ color: var(--acento); font-variant-numeric: tabular-nums; }}
ul.hab .desc {{ font-weight: 600; }}
ul.hab .uso {{ display: block; color: var(--suave); font-size: 15px; margin-top: 2px; }}
.lic ul {{ list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }}
.lic li {{ background: var(--sup); border: 1px solid var(--linha); border-radius: 12px; padding: 10px 14px; }}
.lic li b {{ display: block; }}
.lic li span {{ color: var(--suave); font-size: 15px; }}
.base {{ font-size: 14px; color: var(--suave); margin: 14px 0 0; }}
.passos th .n {{ display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; background: \
var(--acento); color: var(--sup); font-size: 13px; margin-right: 10px; }}
.passos {{ min-width: 760px; }}
.passos .sit {{ color: var(--suave); }}
details {{ border-top: 1px solid var(--linha); padding: 14px 0; }}
details:last-child {{ border-bottom: 1px solid var(--linha); }}
summary {{ cursor: pointer; font-weight: 600; }}
details p {{ margin: 8px 0 0; color: var(--suave); }}
ol.refs {{ font-size: 14px; color: var(--suave); padding-left: 20px; }}
ol.refs li {{ margin: 0 0 6px; }}
footer {{ margin: 56px 0 0; padding: 28px 0 48px; border-top: 1px solid var(--linha); font-size: 14px; color: \
var(--suave); overflow-wrap: anywhere; }}
footer p {{ margin: 0 0 6px; }}
.nav {{ display: flex; flex-wrap: wrap; gap: 6px 20px; padding: 20px 0 0; font-size: 15px; font-weight: 600; }}
.nav a {{ text-decoration: none; }}
.nav a:hover {{ text-decoration: underline; }}
@media (max-width: 760px) {{
  .colunas {{ grid-template-columns: 1fr; }}
  .cena {{ grid-template-columns: 1fr; gap: 8px; }}
  .cena-tempo {{ flex-direction: row; align-items: center; }}
  .cena dl {{ grid-template-columns: 1fr; gap: 2px; }}
  .cena dd {{ margin-bottom: 8px; }}
  .video {{ border-radius: 10px; }}
  .cap {{ font-size: 14px; padding: 8px 10px; gap: 8px; }}
  .caps {{ grid-template-columns: repeat(2, minmax(0, 1fr)); }}
}}
</style>
</head>
<body>
<div class="casca">
  <nav class="nav"><a href="../">← GeoMaker Solo</a><a href="../app/">Abrir o app</a>
    <a href="https://github.com/MarceloClaro/COR-DO-SOLO">GitHub</a></nav>
  <header class="topo">
    <p class="chapeu">Vídeo · {int(dur // 60)} min · narração em português do Brasil</p>
    <h1>GeoMaker Solo: rigor, comparação e sala de aula</h1>
    <p class="lead">Apresentação para uma banca de pedologia, geografia e educação científica e ambiental: o que o app \
faz,
      como mede a própria incerteza, onde se encaixa entre os métodos atuais e como entra no ensino médio e na \
licenciatura.</p>
    <div class="video">
      <video id="video" controls playsinline preload="metadata" poster="capa.jpg">
        <source src="geomaker-solo-banca.mp4" type="video/mp4">
        <track kind="subtitles" src="legendas_pt-BR.vtt" srclang="pt-BR" label="Português (Brasil)" default>
      </video>
    </div>
    <p class="meta-video"><span>{mmss(dur)} · 1280×720 · legendas em português</span>
      <a href="geomaker-solo-banca.mp4" download>Baixar o vídeo (MP4)</a>
      <a href="legendas_pt-BR.srt" download>Legendas (SRT)</a></p>
    <p class="nota">O vídeo foi gravado com a versão 1.1.0. Na 1.8.0, a classificação passou a usar 5.390 perfis descritos
      por pedólogos: na mesma amostra, a probabilidade da classe é de {PROB_AGORA}% (era {PROB_NO_VIDEO}%), e o
      <a href="../#exemplo">exemplo da página inicial</a> traz os números de agora. No app do navegador e no Android, cada
      análise passou a usar um crédito.</p>
    <ol class="caps" aria-label="Capítulos">{capitulos_html()}</ol>
  </header>

  <section id="roteiro">
    <h2>Roteiro, cena a cena</h2>
    <p class="intro">Cada cena usa uma técnica de psicologia do comportamento ou de aprendizagem multimídia, sem
      depoimentos inventados nem promessas sem prova: a persuasão vem de dados verificáveis e de limites declarados.</p>
    {roteiro_html()}
  </section>

  <section id="comparacao">
    <h2>Comparação com outros meios de classificação</h2>
    <p class="intro">Os mesmos critérios do vídeo. O GeoMaker Solo não substitui nenhum método: ocupa o espaço da
      triagem imediata, no próprio lugar e com incerteza declarada.</p>
    {comparacao_html()}
    <p class="legenda"><span><span class="ponto bom"></span>favorável</span><span><span class="ponto \
medio"></span>parcial</span>
      <span><span class="ponto ruim"></span>desfavorável</span></p>
    <p class="nota">Uso recomendado: triar muitos pontos com o app e enviar ao laboratório os que mudam a decisão
      (classe instável, confiança baixa ou conflito com o relevo).</p>
  </section>

  <section id="curriculo">
    <h2>Formação: ensino médio e licenciatura em Geografia</h2>
    <p class="intro">Habilidades da BNCC que o app ajuda a trabalhar e componentes da licenciatura que ele integra.</p>
    <div class="colunas">
      <div>{bncc_html()}</div>
      <div class="lic"><h4>Licenciatura em Geografia</h4><ul>{licenciatura_html()}</ul>
        <p class="base">BNCC (MEC, 2018) · DCN de Geografia: Res. CNE/CES 14/2002 · DCNEA: Res. CNE/CP 2/2012 ·
          PNEA: Lei 9.795/1999 · Extensão: Res. CNE/CES 7/2018 (no mínimo 10% da carga horária).</p>
        <p class="nota">Sequência de quatro aulas: coletar e fotografar; comparar com a carta; levar os pontos ao mapa;
          debater o que a incerteza revela.</p>
      </div>
    </div>
  </section>

  <section id="proximos">
    <h2>Próximos passos</h2>
    <p class="intro">O roteiro técnico apresentado no vídeo, com o que cada passo exige, o que ele entrega e o que já foi
      feito.</p>
    <div class="rolagem"><table class="passos"><thead><tr><th scope="col">Passo</th><th scope="col">O que exige</th>
      <th scope="col">Ganho esperado</th><th \
scope="col">Situação</th></tr></thead><tbody>{passos_html()}</tbody></table></div>
  </section>

  <section id="perguntas">
    <h2>Perguntas prováveis da banca</h2>
    {perguntas_html()}
  </section>

  <section id="producao">
    <h2>Como o vídeo foi feito</h2>
    <p class="intro">Animações geradas por código a partir de dados reais do motor 1.1.0 (simulações de Monte Carlo,
      máscara de pixels, fichas Munsell, biomas do IBGE) e de capturas do app. Narração com voz sintética em português
      do Brasil, conferida por transcrição automática; trilha sonora original sintetizada. A tela de validação usa
      imagens sintéticas e está sinalizada no vídeo. Os scripts que geram o vídeo e esta página estão em
      <a \
href="https://github.com/MarceloClaro/COR-DO-SOLO/tree/master/SOIL/ferramentas/video">SOIL/ferramentas/video</a>.</p>
    <ol class="refs">{''.join(f'<li>{r}</li>' for r in REFS)}</ol>
  </section>

  <footer>
    <p><b>GeoMaker Solo</b> · Prof. Marcelo Claro · ORCID <a \
href="https://orcid.org/0000-0001-8996-2887">0000-0001-8996-2887</a>
      · WhatsApp (88) 98158-7145</p>
    <p>App no navegador (funciona offline depois de aberto): <a href="../app/">abrir o GeoMaker Solo</a> ·
      Código, APK e documentação: <a \
href="https://github.com/MarceloClaro/COR-DO-SOLO">github.com/MarceloClaro/COR-DO-SOLO</a></p>
    <p>Projeto independente, sem vínculo com a Embrapa. Triagem por imagem: não substitui a descrição de campo nem a \
análise de laboratório.</p>
  </footer>
</div>
<script>
(function () {{
  var v = document.getElementById('video');
  var caps = Array.prototype.slice.call(document.querySelectorAll('.cap'));
  document.addEventListener('click', function (e) {{
    var b = e.target.closest('button.ir');
    if (!b || !v) return;
    v.currentTime = parseFloat(b.dataset.t) + 0.01;
    v.scrollIntoView({{behavior: 'smooth', block: 'center'}});
    var p = v.play(); if (p && p.catch) p.catch(function () {{}});
  }});
  if (v) v.addEventListener('timeupdate', function () {{
    var t = v.currentTime;
    caps.forEach(function (c) {{
      c.classList.toggle('atual', t >= parseFloat(c.dataset.t) && t < parseFloat(c.dataset.fim));
    }});
  }});
}})();
</script>
</body>
</html>
"""
    d = AQUI.parents[2] / "site" / "video"
    d.mkdir(parents=True, exist_ok=True)
    (d / "index.html").write_text(pagina)
    saida = AQUI / "saida"
    for origem, destino in (("GeoMaker_Solo_banca_web.mp4", "geomaker-solo-banca.mp4"), ("capa.jpg", "capa.jpg"),
                            ("legendas_pt-BR.vtt", "legendas_pt-BR.vtt"), ("legendas_pt-BR.srt", "legendas_pt-BR.srt")):
        if (saida / origem).exists():
            shutil.copyfile(saida / origem, d / destino)
    print(d / "index.html", len(pagina))


if __name__ == "__main__":
    main()
