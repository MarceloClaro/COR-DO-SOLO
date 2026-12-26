"""Narração em português do vídeo de demonstração (docs/demo.mp4): roteiro, voz, trilha e legendas.

O vídeo tem uma cena por função do app, cada uma com a vantagem pedagógica. A trilha é sintetizada aqui (sem direitos de
terceiros), com efeitos nas transições e legendas embutidas. A ordem dos comandos está no README.md desta pasta.

    python narracao_demo.py --voz pt_BR-faber-medium.onnx --saida voz --conferir
    python narracao_demo.py --roteiro ../../../docs/roteiro_demo.md   # roteiro comentado

A voz é o modelo pt_BR-faber-medium do Piper (repositório rhasspy/piper-voices no Hugging Face). `--conferir` transcreve
cada fala com faster-whisper, compara com o texto e grava de novo a que não foi entendida. Cada cena documenta a técnica
de comportamento da narração e o efeito visual, com o princípio que os explica. Tudo o que a narração afirma é
verificável no app; não há escassez falsa nem depoimento inventado.
"""
import argparse
import difflib
import json
import pathlib
import re
import sys
import wave

import numpy as np
from scipy.signal import butter, resample_poly, sosfilt

import legendas as LG

FALAS_DO_VIDEO = pathlib.Path(__file__).resolve().parent / "falas.json"  # texto e duração de cada fala do vídeo
SR = 48000


def F(texto, fala=None, aula=None):
    """Uma frase: texto da legenda, como a voz deve ler (se diferente) e o selo "Na aula" (opcional)."""
    return {"texto": texto, "fala": fala, "aula": aula}


# Uma entrada por cena do MP4, na ordem (os nomes são os de ROTEIRO_NARRADO em gerar_demo.py).
CENAS = [
    {"cena": "gancho", "titulo": "Abertura", "falas": [
        F("Faça uma pausa e olhe para o chão."),
        F("Esse solo levou milhares de anos para se formar. E quase ninguém sabe o nome dele."),
        F("E se uma foto, o lugar e o que você vê no campo ajudassem a descobrir esse nome?"),
        F("Fique até o fim: vou mostrar como o primeiro código libera 15 análises completas do solo.",
          "Fique até o fim: vou mostrar como o primeiro código libera quinze análises completas do solo."),
     ],
     "tecnica": "Interrupção de padrão e lacuna de curiosidade (Loewenstein, 1994): uma ordem curta (\"olhe para o "
                "chão\") quebra a rolagem automática, e uma pergunta sem resposta cria um vazio de informação que a "
                "pessoa quer fechar. A promessa do que vem no fim abre um ciclo (efeito Zeigarnik, 1927: o que fica "
                "inacabado continua saliente; as replicações são mistas, então o ciclo é fechado de verdade na cena "
                "das 15 análises).",
     "efeito": "Abertura do preto com as faixas de cinema se abrindo sobre a textura do solo em macro, que se aproxima "
               "devagar (Ken Burns). O texto cinético entra junto com a fala: palavra dita e palavra escrita ao mesmo "
               "tempo (princípio da contiguidade temporal, Mayer, 2009)."},
    {"cena": "dor", "titulo": "O problema", "falas": [
        F("Hoje, conhecer um solo custa caro."),
        F("O laboratório leva dias ou semanas. A carta Munsell depende do olho e da luz do momento."),
        F("E cada coleta no lugar errado é tempo, dinheiro e aula perdidos."),
     ],
     "tecnica": "Aversão à perda (Kahneman e Tversky, 1979): perder pesa mais do que ganhar o mesmo tanto. Nomear o "
                "custo de não agir motiva mais do que listar vantagens. Os três custos são reais e verificáveis, sem "
                "exagero.",
     "efeito": "Fundo dessaturado e mais escuro; três cartões entram um por vez, cada um no momento em que é falado "
               "(segmentação, Mayer). A paleta fria contrasta com a paleta quente que volta quando a solução aparece."},
    {"cena": "titulo", "titulo": "O aplicativo", "falas": [
        F("Conheça o GeoMaker Solo."),
        F("A triagem de solos por imagem, com os critérios do SiBCS, na palma da sua mão."),
     ],
     "tecnica": "Estrutura problema e solução: a tensão da cena anterior se resolve no nome do produto. Autoridade por "
                "padrões verificáveis (SiBCS), não por endosso de alguém (Cialdini, 2001).",
     "efeito": "Desfoque que se resolve em foco e título cujo espaçamento entre letras se fecha: o \"clique\" visual "
               "coincide com o nome. Batida grave curta na trilha marca o momento."},
    {"cena": "folha", "titulo": "A folha branca", "falas": [
        F("Primeiro, a luz: cada lugar muda a cor que o celular enxerga."),
        F("Fotografe uma folha de sulfite. A cor dela é conhecida, e o aplicativo corrige a foto do solo por ela."),
        F("Com uma referência de cor na foto, o erro cai quase pela metade. Medir exige um padrão: isso é metrologia.",
          aula="Metrologia: medir exige um padrão conhecido"),
     ],
     "tecnica": "Efeito de contraste e explicação causal: ver a mesma amostra antes e depois da correção mostra por "
                "que o passo existe. Quem entende o motivo de um passo tende a segui-lo sem que ninguém precise "
                "insistir.",
     "efeito": "Ao lado do cartão da folha branca, a mesma amostra aparece em três luzes, com três cores diferentes. "
               "Quando a voz diz \"corrige\", as três viram a mesma cor; a barra do erro encolhe em \"quase pela "
               "metade\"."},
    {"cena": "entrada", "titulo": "Foto, lugar e campo", "falas": [
        F("Depois, a amostra: a foto, o ponto no GPS e se o solo está seco ou úmido."),
        F("Conte também o que você vê no campo: textura, estrutura, drenagem. O que não souber fica em branco."),
        F("Observar, registrar e controlar variáveis: isso já é método científico.",
          aula="Método científico: observar, registrar, controlar"),
     ],
     "tecnica": "Facilidade percebida (modelo de comportamento de Fogg, 2009: a ação acontece quando motivação, "
                "capacidade e gatilho coincidem). \"O que não souber fica em branco\" tira o medo de errar, que é o "
                "maior obstáculo de quem começa.",
     "efeito": "O celular rola o formulário no ritmo da fala e a lupa amplia só o cartão citado: foto, local, condição "
               "e perguntas de campo. Um marca-texto risca o campo de que a voz está falando (princípio da "
               "sinalização, Mayer)."},
    {"cena": "dolly", "titulo": "O resultado", "falas": [
        F("E então, o resultado."),
        F("A cor vira notação Munsell, seca e úmida, e o solo ganha um nome provável no SiBCS."),
     ],
     "tecnica": "Antecipação antes da recompensa: a pausa (\"e então\") aumenta a atenção ao que vem (erro de previsão "
                "de recompensa, Schultz, Dayan e Montague, 1997).",
     "efeito": "Dolly-in: a câmera avança até o cartão do resultado. Aproximar é dizer \"isto importa\"; o fundo perde "
               "ainda mais o foco."},
    {"cena": "classificacao", "titulo": "Classificação provável", "falas": [
        F("Aqui, os três nomes mais prováveis são Argissolos. Mas outras ordens ainda são possíveis."),
        F("Então o aplicativo não chuta: mostra os motivos e diz o que conferir no perfil."),
        F("O estudante não decora a classificação: entende a lógica dela.",
          aula="Pedologia: a lógica do SiBCS, sem decoreba"),
     ],
     "tecnica": "Mensagem bilateral (Allen, 1991): mostrar as alternativas e admitir quando não sabe aumenta a "
                "credibilidade diante de um público crítico, como professores e bancas.",
     "efeito": "Os três nomes saem do celular um a um; depois a lupa amplia o trecho, ligada por um feixe de luz ao "
               "lugar exato da tela. O espectador sabe de onde vem cada informação."},
    {"cena": "acerto", "titulo": "Quanto acerta", "falas": [
        F("E quanto ele acerta? Medimos em milhares de perfis descritos por pedólogos."),
        F("Só com a foto e o lugar, a classe certa vem em primeiro em 31 de cada 100. No chute, seriam 4.",
          "Só com a foto e o lugar, a classe certa vem em primeiro em trinta e uma de cada cem. No chute, seriam "
          "quatro."),
        F("Com as respostas de campo, em 50. E está entre as três primeiras em 80.",
          "Com as respostas de campo, em cinquenta. E está entre as três primeiras em oitenta."),
     ],
     "tecnica": "Frequências naturais com linha de base (Gigerenzer e Hoffrage, 1995): \"50 de cada 100\" só faz "
                "sentido ao lado do acerto no chute. Mostrar também quanto se erra é o que dá peso ao número bom.",
     "efeito": "Três barras crescem na ordem da fala, todas na mesma escala de 0 a 100; a parte clara mostra as três "
               "primeiras classes. A comparação começa pelo chute, que ancora a leitura."},
    {"cena": "montecarlo", "titulo": "A incerteza, visível", "falas": [
        F("Agora, o detalhe que faz toda a diferença: a incerteza."),
        F("Mil simulações variam a cor medida pela câmera e contam quantas vezes cada classe vence."),
        F("Aqui, a primeira venceu em 57 de cada 100. Confiança baixa, e o aplicativo avisa.",
          "Aqui, a primeira venceu em cinquenta e sete de cada cem. Confiança baixa, e o aplicativo avisa."),
     ],
     "tecnica": "Prova pela honestidade: um exemplo em que a resposta é incerta convence mais do que um caso perfeito, "
                "porque mostra o que o aplicativo faz quando não sabe (mensagem bilateral, Allen, 1991).",
     "efeito": "Infográfico animado com as mil simulações do próprio exemplo: cada ponto é uma cor sorteada, pintada "
               "pela classe que venceu, e as barras somam ao vivo. A pessoa vê a incerteza acontecer, em vez de ouvir "
               "falar dela (aprendizagem multimídia, Mayer)."},
    {"cena": "sensibilidade", "titulo": "Índices e sensibilidade", "falas": [
        F("Intervalo de confiança, entropia, diferença de cor: tudo na tela."),
        F("E se você tiver errado a textura? O aplicativo refaz a conta mudando uma entrada por vez."),
        F("Toda medida tem erro. Aqui, a turma vê o tamanho dele.",
          aula="Matemática (BNCC): toda medida tem erro"),
     ],
     "tecnica": "Pergunta na segunda pessoa (\"e se você tiver errado?\"): ativa a autorreferência; o que se liga ao "
                "\"eu\" é mais bem lembrado (efeito de autorreferência, Rogers, Kuiper e Kirker, 1977). A dúvida é "
                "respondida antes de virar objeção.",
     "efeito": "Lupa com rolagem lenta: primeiro a tabela de índices, depois os cenários em que uma entrada muda por "
               "vez."},
    {"cena": "territorio", "titulo": "Território", "falas": [
        F("Com internet, o ponto é conferido em 23 camadas públicas e ganha mapas de solo, relevo e vegetação.",
          "Com internet, o ponto é conferido em vinte e três camadas públicas e ganha mapas de solo, relevo e "
          "vegetação."),
        F("Para isso, só saem do aparelho as coordenadas e a data da coleta."),
        F("É a linguagem dos mapas, da amostra ao território.", aula="Geografia (BNCC): linguagem cartográfica"),
     ],
     "tecnica": "Redução do risco percebido: dizer exatamente o que sai do aparelho (as coordenadas e a data) gera "
                "confiança. O dado ganha um lugar, e o abstrato vira território.",
     "efeito": "Os mapas do laudo passam em 3D, como numa estante (cover flow): solo, relevo e vegetação chegam à "
               "frente quando a voz diz cada um. Ao lado, a lista das camadas e, depois, o que sai do aparelho."},
    {"cena": "agua", "titulo": "Água no solo", "falas": [
        F("E a água? O aplicativo calcula quanto o solo guarda e quanto já falta, dia a dia."),
        F("A evapotranspiração usa dados da NASA, corrigidos por 481 estações do INMET: o erro do mês cai de 20 para "
          "9 por cento.",
          "A evapotranspiração usa dados da NASA, corrigidos por quatrocentas e oitenta e uma estações do INMET: o "
          "erro do mês cai de vinte para nove por cento."),
        F("Aqui, passou do limite: é hora de irrigar, na medida certa, sem desperdício nem sal.",
          aula="Ciências da Natureza: o ciclo da água em números"),
     ],
     "tecnica": "Modelo mental concreto: a água no solo vira um tanque que esvazia e enche. Uma regra visível (a linha "
                "do limite) transforma uma decisão técnica em algo que qualquer pessoa confere com os olhos.",
     "efeito": "O gráfico do exemplo se desenha dia a dia, com a chuva em barras. A água que resta fica abaixo da "
               "linha do limite, a decisão aparece e a curva azul mostra os mesmos dias com a irrigação na medida."},
    {"cena": "imovel", "titulo": "Imóvel e melhor uso", "falas": [
        F("Se o ponto cai num imóvel do CAR ou do SIGEF, o aplicativo desenha a área inteira."),
        F("Mostra o que a lei reserva, o que o relevo permite e onde colher as próximas amostras.",
          aula="Geografia: uso da terra e legislação ambiental"),
        F("É triagem para planejar: não é desmembramento nem georreferenciamento."),
     ],
     "tecnica": "Do ponto ao todo: a pessoa entrega um punhado de solo e recebe a leitura da área inteira. Dizer logo "
                "o que o mapa não é evita o uso errado e protege a confiança.",
     "efeito": "O mapa do exemplo se monta por camadas: o contorno, os cursos d'água, as áreas reservadas, os usos "
               "indicados e, por fim, os pontos de coleta (segmentação, Mayer)."},
    {"cena": "integrada", "titulo": "Análise integrada", "falas": [
        F("Em seguida, ele cruza tudo: solo, chuva, relevo, laboratório e satélite, em até 14 comparações.",
          "Em seguida, ele cruza tudo: solo, chuva, relevo, laboratório e satélite, em até catorze comparações."),
        F("O que favorece, o que pede atenção e o que é alerta, cada um com o que fazer."),
        F("Um dado só não explica um lugar: é preciso ligar as disciplinas.",
          aula="Interdisciplinar: solo, clima, relevo e química"),
     ],
     "tecnica": "Carga cognitiva sob controle (Sweller, 1988): os resultados técnicos viram três grupos com cor, "
                "símbolo e palavra. Quem decide começa pelo alerta, e não por uma tabela.",
     "efeito": "Os cruzamentos do exemplo entram em grupos, do favorável ao alerta, e os alertas ganham no fim o que "
               "fazer."},
    {"cena": "culturas", "titulo": "Culturas e hortaliças", "falas": [
        F("São 22 culturas, com aptidão, calagem, gesso e adubação. Trocar de cultura não gasta crédito.",
          "São vinte e duas culturas, com aptidão, calagem, gesso e adubação. Trocar de cultura não gasta crédito."),
        F("E 48 hortaliças para a horta da escola e a agricultura familiar, com os meses bons para plantar.",
          "E quarenta e oito hortaliças para a horta da escola e a agricultura familiar, com os meses bons para "
          "plantar."),
        F("Na aula, isso abre o debate sobre alimento, corretivos e conservação do solo.",
          aula="Agropecuária, alimento e conservação do solo"),
     ],
     "tecnica": "Remoção de atrito (arquitetura de escolha, Thaler e Sunstein, 2008): responder \"isso gasta "
                "crédito?\" antes da pergunta aparecer tira um obstáculo do caminho.",
     "efeito": "Lupa sobre a cultura escolhida, com a correção, e depois sobre as hortaliças do mês."},
    {"cena": "contas", "titulo": "Contas conferidas", "falas": [
        F("E quem confere as contas? Antes de cada laudo, o aplicativo refaz até 22 delas por outro caminho.",
          "E quem confere as contas? Antes de cada laudo, o aplicativo refaz até vinte e duas delas por outro "
          "caminho."),
        F("As regras têm 70 teoremas provados em Lean, e mais de 517 mil casos foram comparados.",
          "As regras têm setenta teoremas provados em Lin, e mais de quinhentos e dezessete mil casos foram "
          "comparados."),
        F("Se uma conta não bater, o laudo manda não usar aquele número.",
          aula="Pensamento crítico: conferir a própria conta"),
     ],
     "tecnica": "Prova verificável no lugar da promessa (Cialdini, 2001, autoridade): em vez de dizer \"confie\", o "
                "vídeo mostra como cada conta é conferida e o que acontece quando uma falha.",
     "efeito": "A lista das contas do laudo de exemplo passa com os dois valores lado a lado e o sinal de confere; os "
               "números das provas entram grandes, um por vez."},
    {"cena": "laudo", "titulo": "Laudo em PDF", "falas": [
        F("Um toque, e o laudo sai em PDF: aqui, com 78 páginas, na estrutura da ABNT.",
          "Um toque, e o laudo sai em PDF: aqui, com setenta e oito páginas, na estrutura da ABNT."),
        F("Mapas, tabelas, citações e a fonte de cada número."),
        F("Para o estudante, é um modelo de relatório científico.", aula="Modelo de relatório científico (ABNT)"),
     ],
     "tecnica": "Prova tangível: um documento formal materializa o valor do que foi feito, e a lista rápida dá a "
                "sensação de abundância sem exagero (todas as partes existem no laudo).",
     "efeito": "As páginas reais do laudo de exemplo passam em 3D, da capa ao memorial de cálculo. Em \"a fonte de "
               "cada número\", a nota do mapa salta da página e fica legível."},
    {"cena": "desktop", "titulo": "Navegador e lote", "falas": [
        F("No navegador, é o mesmo aplicativo, sem instalar nada. E ele valida lotes inteiros."),
        F("Mostra a acurácia com intervalo de confiança, o kappa e a matriz de confusão. "
          "Aqui, com seis fotos simuladas."),
        F("A turma mede o acerto, como numa pesquisa de verdade.", aula="Iniciação científica: medir o acerto"),
     ],
     "tecnica": "Prova verificável no lugar de depoimento, com transparência sobre o exemplo (\"seis fotos "
                "simuladas\"): quem assiste sabe que as medidas mostram a ferramenta, e não o acerto do app.",
     "efeito": "O navegador entra em perspectiva e fica de frente quando os números aparecem; o marca-texto acompanha "
               "cada medida citada."},
    {"cena": "aparelhos", "titulo": "Offline", "falas": [
        F("No Android, a análise funciona sem internet: no campo, na escola rural, longe do sinal."),
        F("O histórico fica no aparelho e vira estatística, planilha, mapa no QGIS e dossiê para o crédito rural."),
        F("Inclusão de verdade: escola sem sinal também faz ciência.", aula="Inclusão: escola sem sinal faz ciência"),
     ],
     "tecnica": "Identificação e pertencimento: quem trabalha longe do sinal se vê incluído (\"escola rural\").",
     "efeito": "Rack focus entre aparelhos em profundidades diferentes: o foco muda de um para o outro e leva a "
               "atenção junto."},
    {"cena": "escola", "titulo": "Na sala de aula", "falas": [
        F("Agora, imagine a sua turma no pátio, cada estudante com uma amostra na mão."),
        F("O aplicativo trabalha habilidades da BNCC em Ciências Humanas, Ciências da Natureza e Matemática."),
        F("Na licenciatura em Geografia, integra pedologia, cartografia, estatística, educação ambiental e extensão."),
        F("Uma sequência possível em quatro aulas: coletar, comparar com a carta, mapear e debater a incerteza."),
     ],
     "tecnica": "Simulação mental (Escalas, 2004): imaginar-se usando aumenta a intenção de usar. A âncora em "
                "documentos oficiais (BNCC) reduz o esforço de adoção, e o plano em quatro aulas é uma intenção de "
                "implementação (Gollwitzer, 1999): quando, onde e como.",
     "efeito": "Vinte e quatro cores de solo, uma por estudante, aparecem com \"cada estudante com uma amostra\"; "
               "depois, os selos da BNCC e da licenciatura e uma linha do tempo de quatro aulas, no ritmo da fala."},
    {"cena": "oferta", "titulo": "As 15 análises", "falas": [
        F("E agora, a promessa do começo."),
        F("O primeiro código libera 15 análises completas do solo.",
          "O primeiro código libera quinze análises completas do solo."),
        F("Cada uma traz a classe, a estatística, os mapas, a água, as culturas e o laudo."),
        F("Toque no botão Pedir chave no WhatsApp, digite o código e libere. Cada nova chave soma mais 15.",
          "Toque no botão Pedir chave no WhatsApp, digite o código e libere. Cada nova chave soma mais quinze."),
        F("E baixar o laudo ou exportar os dados não gasta crédito."),
     ],
     "tecnica": "Fechamento do ciclo aberto na abertura. Oferta concreta (um número) e passo a passo do que tocar: "
                "intenções de implementação (Gollwitzer, 1999) aumentam a chance de a pessoa agir.",
     "efeito": "Contador de 0 a 15 com impacto grave na trilha; ao lado, o celular mostra a tela real de créditos do "
               "app."},
    {"cena": "convite", "titulo": "Por onde começar", "falas": [
        F("Hoje, fotografe um solo. Amanhã, compare com a carta. Na próxima aula, coloque a turma inteira no mapa."),
        F("É triagem: não substitui o laboratório, mas mostra onde coletar e o que confirmar."),
     ],
     "tecnica": "Pé na porta (Freedman e Fraser, 1966): um primeiro passo pequeno (uma foto hoje) prepara os maiores, "
                "e dizer quando fazer cada passo é uma intenção de implementação. A ressalva honesta vem logo depois: "
                "mensagem bilateral, que protege a confiança.",
     "efeito": "Três degraus (hoje, amanhã, na próxima aula) entram no ritmo da fala; a ressalva aparece num quadro "
               "com ícone de informação, sem pressa."},
    {"cena": "final", "titulo": "Autoria e endereço", "falas": [
        F("Este é o GeoMaker Solo, do professor Marcelo Claro. O solo que você pisa tem nome. Descubra."),
     ],
     "tecnica": "Fecho curto, com autoria e uma ordem simples (\"descubra\"): o que vem por último é o mais lembrado "
                "(efeito de recência).",
     "efeito": "Cartão final com ícone, endereço, versão e autoria; impacto grave e fade para o preto."},
]

FALAS = {c["cena"]: c["falas"] for c in CENAS}

# Termos que a voz lê melhor escritos como se falam.
PRONUNCIA = [
    ("GeoMaker", "Geo Mêiker"),
    ("SiBCS", "ésse, i, bê, cê, ésse"),
    ("Munsell", "Mânçel"),
    ("QGIS", "quê-gis"),
    ("BNCC", "bê-ene-cê-cê"),
    ("kappa", "capa"),
    ("PDF", "pê dê éfe"),
    ("ABNT", "á bê ene tê"),
    ("GPS", "gê pê ésse"),
    ("Android", "Ândroid"),
    ("WhatsApp", "Uótsap"),
]

FPS = 24           # quadros por segundo do vídeo: cada cena dura um número inteiro de quadros
MINIMO = 3.0       # s: duração mínima de uma cena
EXTRA = {"final": 1.6}  # s a mais depois da fala (o cartão final escurece com calma)
ENTENDIDA = 0.93   # semelhança mínima entre a legenda e o que o reconhecedor de fala entendeu
INICIO = 0.3       # s entre o começo da cena e a primeira fala
PAUSA = 0.3        # s entre frases da mesma cena
CAUDA = 0.4        # s de respiro depois da última fala da cena


def pronuncia(texto):
    """Texto com siglas e termos técnicos escritos como devem ser falados pela voz sintética."""
    for termo, falado in sorted(PRONUNCIA, key=lambda p: -len(p[0])):
        texto = re.sub(r"(?<![\w-])" + re.escape(termo) + r"(?![\w-])", falado, texto)
    return texto


def locutor(voz_modelo):
    """Função que fala um texto com o Piper, grava o WAV e devolve a duração, em segundos."""
    # O Piper é opcional (só para regravar a voz) e mudou de nome: piper_tts nas versões novas, piper nas antigas.
    # pylint: disable=import-outside-toplevel
    try:
        from piper_tts import PiperVoice, SynthesisConfig
    except ImportError:
        from piper import PiperVoice, SynthesisConfig
    voz = PiperVoice.load(str(voz_modelo))
    cfg = SynthesisConfig(length_scale=0.93, noise_scale=0.62, noise_w_scale=0.8, sentence_silence=0.2)

    def falar(texto, arq):
        with wave.open(str(arq), "wb") as w:
            voz.synthesize_wav(texto, w, syn_config=cfg)
        with wave.open(str(arq)) as w:
            return round(w.getnframes() / w.getframerate(), 3)

    return falar


def sintetizar(falar, saida):
    """Gera um WAV por frase e grava falas.json com o texto, a fala e a duração de cada uma."""
    saida.mkdir(parents=True, exist_ok=True)
    for velho in saida.glob("*.wav"):
        velho.unlink()
    info = {}
    for cena, frases in FALAS.items():
        info[cena] = []
        for i, f in enumerate(frases):
            arq = saida / f"{cena}_{i}.wav"
            falado = pronuncia(f["fala"] or f["texto"])
            info[cena].append({"arquivo": arq.name, "legenda": f["texto"], "fala": falado, "aula": f["aula"],
                               "seg": falar(falado, arq)})
            print(f"{cena}_{i}: {info[cena][-1]['seg']:.2f} s", file=sys.stderr)
    (saida / "falas.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(f["seg"] for fs in info.values() for f in fs)
    print(f"fala total: {total:.1f} s")


def conferir(saida, falar=None):
    """Transcreve cada fala e compara com a legenda; com `falar`, regrava até seis vezes a que não foi entendida."""
    from faster_whisper import WhisperModel  # pylint: disable=import-outside-toplevel  # opcional: só para conferir
    m = WhisperModel("small", device="cpu", compute_type="int8")
    info = json.loads((saida / "falas.json").read_text(encoding="utf-8"))

    def ouvir(arq, legenda):
        segs, _ = m.transcribe(resample_poly(_ler(arq), 16000, SR).astype(np.float32), language="pt", beam_size=5)
        txt = " ".join(s.text.strip() for s in segs)
        a, b = (re.sub(r"[^a-z0-9à-ú ]", "", s.lower()) for s in (txt, legenda))
        return difflib.SequenceMatcher(None, a, b).ratio(), txt

    piores = []
    for f in (f for fs in info.values() for f in fs):
        arq, nova = saida / f["arquivo"], saida / "nova.wav"
        r, txt = ouvir(arq, f["legenda"])
        for _ in range(6 if falar else 0):
            if r >= ENTENDIDA:
                break
            seg = falar(f["fala"], nova)
            outra = ouvir(nova, f["legenda"])
            if outra[0] > r:
                (r, txt), f["seg"] = outra, seg
                nova.replace(arq)
        nova.unlink(missing_ok=True)
        piores.append(r)
        print(f"{f['arquivo']:<18} {r:.2f}{'  <<<' if r < ENTENDIDA else ''} | {txt}", flush=True)
    (saida / "falas.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    return min(piores)


def tempos(info, cena):
    """Início e fim de cada frase, em segundos desde o começo da cena, com o selo "Na aula" de cada uma."""
    out, t = [], INICIO
    roteiro = FALAS.get(cena, [])
    for i, f in enumerate(info.get(cena, [])):
        aula = roteiro[i]["aula"] if i < len(roteiro) else f.get("aula")  # o selo segue o roteiro atual
        out.append({"ini": t, "fim": t + f["seg"], "aula": aula})
        t += f["seg"] + PAUSA
    return out


def duracao_cena(info, cena):
    """Duração da cena, em quadros inteiros: o tempo da fala (mais o EXTRA) ou o MINIMO, o que for maior."""
    fala = tempos(info, cena)[-1]["fim"] + CAUDA + EXTRA.get(cena, 0.0)
    return round(max(MINIMO, fala) * FPS) / FPS


def capitulos(info):
    """Começo e fim de cada cena do vídeo, em segundos, na ordem de CENAS."""
    saida, t = [], 0.0
    for c in CENAS:
        fim = t + duracao_cena(info, c["cena"])
        saida.append((t, fim))
        t = fim
    return saida


def legendas(info):
    """Legendas do vídeo inteiro: (início, fim, texto de até duas linhas)."""
    return [cue for c, (t0, _) in zip(CENAS, capitulos(info)) for f, t in zip(info[c["cena"]], tempos(info, c["cena"]))
            for cue in LG.cues_da_fala(t0 + t["ini"], t0 + t["fim"], f["legenda"])]


# --------------------------------------------------------------- áudio ---
def _ler(arq):
    with wave.open(str(arq)) as w:
        sr = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768
    if sr != SR:
        g = np.gcd(SR, sr)
        a = resample_poly(a, SR // g, sr // g)
    return a


def _lp(x, f):
    return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)


def _hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def _env(n, ataque, solta):
    e = np.ones(n)
    a, r = min(n, int(ataque * SR)), min(n, int(solta * SR))
    if a:
        e[:a] = np.linspace(0, 1, a)
    if r:
        e[n - r:] *= np.linspace(1, 0, r)
    return e


def _faixas_ganho(n, trechos, rampa=1.0):
    """Curva de ganho 0..g a partir de trechos [(t0, t1, g)], com rampas suaves nas bordas."""
    g = np.zeros(n)
    for t0, t1, ganho in trechos:
        i0, i1 = max(0, int(t0 * SR)), min(n, int(t1 * SR))
        if i1 <= i0:
            continue
        g[i0:i1] = np.maximum(g[i0:i1], ganho * _env(i1 - i0, rampa, rampa))
    return g


def trilha(total, cortes, camadas=None, rng=None):
    """Trilha original em estéreo, em Lá menor a 100 bpm: pad quente, baixo, arpejo dedilhado e,
    se `camadas` pedir, pulso grave nas batidas e brilho uma oitava acima (crescendo da oferta).

    camadas: {"arpejo": [(t0, t1, ganho)], "pulso": [...], "brilho": [...]}; sem ela, arpejo o tempo todo.
    """
    rng = rng or np.random.default_rng(11)
    n = int(total * SR) + SR
    L, R = np.zeros(n), np.zeros(n)
    camadas = camadas or {"arpejo": [(0, total + 1, 1.0)]}
    g_arp = _faixas_ganho(n, camadas.get("arpejo", []))
    g_pul = _faixas_ganho(n, camadas.get("pulso", []))
    g_bri = _faixas_ganho(n, camadas.get("brilho", []))
    batida = 60 / 100
    acordes = [(57, 60, 64, 69), (53, 57, 60, 65), (48, 55, 60, 64), (55, 59, 62, 67)]  # Am F C G
    compasso = 4 * batida
    t, k = 0.0, 0
    while t < total:
        notas = acordes[k % 4]
        i0, m = int(t * SR), int(compasso * SR)
        tt = np.arange(m) / SR
        pad = sum(np.sin(2 * np.pi * _hz(x) * tt * (1 + d)) for x in notas for d in (-0.0025, 0.0025)) / 8
        pad = _lp(pad * _env(m, 0.6, 0.7) * 0.05, 1800)
        fim = min(n, i0 + m)
        L[i0:fim] += pad[:fim - i0]
        R[i0:fim] += pad[:fim - i0]
        bx = np.sin(2 * np.pi * _hz(notas[0] - 12) * tt) * _env(m, 0.02, 0.5) * 0.06
        L[i0:fim] += bx[:fim - i0]
        R[i0:fim] += bx[:fim - i0]
        for j in range(8):  # arpejo em colcheias, alternando os lados
            t0 = t + j * batida / 2
            if t0 >= total:
                break
            a0 = int(t0 * SR)
            mm = int(0.9 * SR)
            a1 = min(n, a0 + mm)
            tp = np.arange(mm) / SR
            for nota, base, ganho in ((notas[(j * 3) % 4] + 12, 0.028, g_arp[a0]),
                                      (notas[(j * 5 + 1) % 4] + 24, 0.012, g_bri[a0])):
                if ganho <= 0.001:
                    continue
                onda = np.sin(2 * np.pi * _hz(nota) * tp) + 0.35 * np.sin(4 * np.pi * _hz(nota) * tp)
                p = onda * np.exp(-tp / 0.32) * base * ganho
                lado = 0.3 if j % 2 else 0.7
                L[a0:a1] += p[:a1 - a0] * (1 - lado) * 2
                R[a0:a1] += p[:a1 - a0] * lado * 2
        for j in range(4):  # pulso grave em cada batida (quando pedido)
            t0 = t + j * batida
            a0 = int(t0 * SR)
            if t0 >= total or g_pul[a0] <= 0.001:
                continue
            mm = int(0.35 * SR)
            tp = np.arange(mm) / SR
            f = 52 + 38 * np.exp(-tp / 0.04)  # queda de afinação: "bumbo" macio
            p = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tp / 0.12) * 0.11 * g_pul[a0]
            a1 = min(n, a0 + mm)
            L[a0:a1] += p[:a1 - a0]
            R[a0:a1] += p[:a1 - a0]
        t += compasso
        k += 1
    # efeitos: "whoosh" nas trocas rápidas de cena e impacto grave nos momentos-chave
    for tc, tipo in cortes:
        if tipo == "whoosh":
            m = int(0.8 * SR)
            env = np.sin(np.linspace(0, np.pi, m)) ** 2
            w = _lp(rng.standard_normal(m) * env, 2500) * 0.09
            a0 = max(0, int((tc - 0.4) * SR))
            L[a0:a0 + m] += w[:len(L[a0:a0 + m])]
            R[a0:a0 + m] += w[:len(R[a0:a0 + m])] * 0.8
        elif tipo == "impacto":
            m = int(1.4 * SR)
            tp = np.arange(m) / SR
            imp = np.sin(2 * np.pi * 55 * tp) * np.exp(-tp / 0.35) * 0.16
            a0 = int(tc * SR)
            L[a0:a0 + m] += imp[:len(L[a0:a0 + m])]
            R[a0:a0 + m] += imp[:len(R[a0:a0 + m])]
    e = _env(n, 1.2, 2.2)  # entrada e saída suaves
    return L * e, R * e


def mixar(info, cortes, pasta, camadas=None):
    """Voz no centro sobre a trilha, que abaixa (ducking) enquanto a voz fala. Grava mix.wav."""
    total = capitulos(info)[-1][1]
    n = int(total * SR) + SR
    voz = np.zeros(n)
    for c, (t0, _) in zip(CENAS, capitulos(info)):
        for f, tf in zip(info[c["cena"]], tempos(info, c["cena"])):
            a = _ler(pasta / f["arquivo"])
            i0 = int((t0 + tf["ini"]) * SR)
            voz[i0:i0 + len(a)] += a[:n - i0]
    L, R = trilha(total, cortes, camadas)
    # ducking: envelope da voz suavizado, a trilha cai ~9 dB enquanto há fala
    env = np.abs(voz)
    jan = int(0.25 * SR)
    env = np.convolve(env, np.ones(jan) / jan, mode="same")
    duck = 1 - 0.65 * np.clip(env / (env.max() * 0.15 + 1e-9), 0, 1)
    duck = np.convolve(duck, np.ones(jan) / jan, mode="same")
    voz = voz * 0.9
    mix = np.stack([voz + L * duck, voz + R * duck], axis=1)[: int(total * SR)]
    mix /= max(1e-9, np.abs(mix).max()) / 0.89
    arq = pasta / "mix.wav"
    # O pylint deduz Wave_read para wave.open(); no modo "wb" o objeto é um Wave_write.
    # pylint: disable=no-member
    with wave.open(str(arq), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
    return arq


# ------------------------------------------------------ roteiro comentado ---
INTRO = """# Roteiro comentado do vídeo de demonstração

Este é o roteiro do vídeo narrado do GeoMaker Solo ([`demo.mp4`](demo.mp4), legendas em [`demo.srt`](demo.srt)).
Ele serve a dois públicos: a quem vai **usar** o app (professor, estudante, técnico de campo) e a quem quer
**entender como um vídeo persuasivo é construído** (por exemplo, estudantes de Psicologia).

Cada cena tem três camadas:

- **Narração**: o que a voz diz, frase por frase.
- **Técnica (comportamento)**: o princípio de Psicologia que a narração usa, com a referência, explicado de forma \
simples.
- **Efeito visual**: o que a imagem faz e por que isso ajuda a prestar atenção e a aprender.

## Como ler as técnicas (para quem estuda Psicologia)

Persuasão não é truque: é organizar a informação para que a atenção, a memória e a decisão trabalhem a favor
de quem assiste. Três fontes sustentam o roteiro:

1. **Economia comportamental** (Kahneman e Tversky; Thaler e Sunstein): como as pessoas pesam ganhos e
   perdas e como pequenos obstáculos mudam decisões.
2. **Psicologia social da influência** (Cialdini; Allen; Freedman e Fraser): autoridade, mensagem bilateral,
   pé na porta.
3. **Aprendizagem multimídia** (Mayer): palavra e imagem juntas, no mesmo momento, sinalizando o que importa,
   em partes pequenas.

Do mentalismo de palco, o vídeo usa três recursos de forma aberta e ética: o **comando embutido** ("olhe para o
chão"), a **pressuposição** ("na próxima aula, coloque a turma inteira no mapa": fala do uso como algo que já vai
acontecer) e a **direção do olhar**: o efeito visual leva o olho exatamente para onde a voz está falando.
Não há leitura fria, escassez inventada nem depoimento falso.

## O que faz a diferença

- **No app**: uma folha de papel branca corrige a cor da foto; a incerteza aparece na tela (mil simulações, intervalo
  de confiança, sensibilidade); a análise funciona sem internet e, com ela, o ponto ganha mapas, conta da água no solo
  e a leitura do imóvel; o laudo sai em PDF na estrutura da ABNT, com as contas refeitas por outro caminho; e cada
  função se liga a um conteúdo do currículo.
- **No vídeo**: abrir um ciclo e fechá-lo de verdade, nomear o custo de não agir, mostrar (não só dizer) a incerteza
  com frequências naturais, uma vantagem pedagógica por função e terminar com um primeiro passo pequeno e concreto.
- **Na ética**: tudo o que a voz afirma pode ser conferido no app ou no laudo de exemplo; a ressalva "é triagem,
  não substitui o laboratório" fica no fim, onde é mais lembrada.

## Cenas
"""

REFERENCIAS = """
## Referências

- ALLEN, M. Meta-analysis comparing the persuasiveness of one-sided and two-sided messages. *Western Journal of Speech \
Communication*, v. 55, n. 4, p. 390-404, 1991.
- CIALDINI, R. B. *Influence: science and practice*. 4. ed. Boston: Allyn & Bacon, 2001.
- ESCALAS, J. E. Imagine yourself in the product: mental simulation, narrative transportation, and persuasion. \
*Journal of Advertising*, v. 33, n. 2, p. 37-48, 2004.
- FOGG, B. J. A behavior model for persuasive design. In: PERSUASIVE TECHNOLOGY CONFERENCE, 4., 2009, Claremont. \
*Proceedings*. New York: ACM, 2009.
- FREEDMAN, J. L.; FRASER, S. C. Compliance without pressure: the foot-in-the-door technique. *Journal of Personality \
and Social Psychology*, v. 4, n. 2, p. 195-202, 1966.
- GIGERENZER, G.; HOFFRAGE, U. How to improve Bayesian reasoning without instruction: frequency formats. \
*Psychological Review*, v. 102, n. 4, p. 684-704, 1995.
- GOLLWITZER, P. M. Implementation intentions: strong effects of simple plans. *American Psychologist*, v. 54, n. 7, \
p. 493-503, 1999.
- KAHNEMAN, D.; TVERSKY, A. Prospect theory: an analysis of decision under risk. *Econometrica*, v. 47, n. 2, p. \
263-291, 1979.
- LOEWENSTEIN, G. The psychology of curiosity: a review and reinterpretation. *Psychological Bulletin*, v. 116, n. 1, \
p. 75-98, 1994.
- MAYER, R. E. *Multimedia learning*. 2. ed. Cambridge: Cambridge University Press, 2009.
- ROGERS, T. B.; KUIPER, N. A.; KIRKER, W. S. Self-reference and the encoding of personal information. *Journal of \
Personality and Social Psychology*, v. 35, n. 9, p. 677-688, 1977.
- SCHULTZ, W.; DAYAN, P.; MONTAGUE, P. R. A neural substrate of prediction and reward. *Science*, v. 275, n. 5306, p. \
1593-1599, 1997.
- SWELLER, J. Cognitive load during problem solving: effects on learning. *Cognitive Science*, v. 12, n. 2, p. \
257-285, 1988.
- THALER, R. H.; SUNSTEIN, C. R. *Nudge: improving decisions about health, wealth, and happiness*. New Haven: Yale \
University Press, 2008.
- ZEIGARNIK, B. Das Behalten erledigter und unerledigter Handlungen. *Psychologische Forschung*, v. 9, p. 1-85, 1927.
"""


def relogio(seg):
    """Tempo em segundos no formato m:ss."""
    return f"{int(seg) // 60}:{int(seg) % 60:02d}"


def roteiro_md(info):
    """Roteiro comentado em Markdown; cada cena traz o instante em que começa, pelas durações de `info` (falas.json)."""
    partes = [INTRO]
    for i, (c, (ini, _)) in enumerate(zip(CENAS, capitulos(info)), 1):
        partes.append(f"\n### {i}. {c['titulo']} · {relogio(ini)}\n")
        partes.append("**Narração**\n")
        for f in c["falas"]:
            selo = f" *(selo na tela: Na aula · {f['aula']})*" if f["aula"] else ""
            partes.append(f"> {f['texto']}{selo}\n>")
        partes[-1] = partes[-1].rstrip(">").rstrip()
        partes.append(f"\n**Técnica (comportamento).** {c['tecnica']}\n")
        partes.append(f"**Efeito visual.** {c['efeito']}\n")
    partes.append(REFERENCIAS)
    return "\n".join(partes)


def main():
    """Sintetiza as falas, confere a pronúncia e/ou grava o roteiro comentado, conforme as opções."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--voz", type=pathlib.Path, help="modelo Piper pt_BR-faber-medium.onnx (com o .json ao lado)")
    ap.add_argument("--saida", type=pathlib.Path, help="pasta das falas (wav + falas.json)")
    ap.add_argument("--conferir", action="store_true", help="transcreve as falas e compara com o texto")
    ap.add_argument("--roteiro", type=pathlib.Path, help="grava o roteiro comentado em Markdown")
    a = ap.parse_args()
    falar = locutor(a.voz) if a.voz else None
    if falar:
        sintetizar(falar, a.saida)
    if a.conferir:
        print(f"pior semelhança: {conferir(a.saida, falar):.2f}")
    if a.roteiro:
        a.roteiro.write_text(roteiro_md(json.loads(FALAS_DO_VIDEO.read_text(encoding="utf-8"))), encoding="utf-8")
        print(f"roteiro comentado: {a.roteiro}")


if __name__ == "__main__":
    main()
