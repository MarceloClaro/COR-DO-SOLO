"""Roteiro do vídeo GeoMaker Solo: cenas, falas (legenda) e pronúncia para a voz sintética.

Cada fala: (id, legenda, fala opcional). Se a fala for None, ela é derivada da legenda
pelas substituições de PRONUNCIA (termos técnicos que a voz lê melhor por extenso).
A técnica de persuasão/aprendizagem de cada cena fica em TECNICA (usada no roteiro publicado).
"""

PRONUNCIA = [
    ("GeoMaker", "Geo Mêiker"),
    ("SiBCS", "ésse, i, bê, cê, ésse"),
    ("Munsell", "Mânçel"),
    ("TensorFlow", "Tênsor-flôu"),
    ("QGIS", "quê-gis"),
    ("ΔE2000", "Delta E dois mil"),
    ("ΔE", "Delta E"),
    ("BNCC", "bê-ene-cê-cê"),
    ("SoilGrids", "Sóil Grids"),
    ("Wilson", "Uílson"),
    ("kappa", "capa"),
    ("Gleissolos", "Glêissolos"),
    ("k-médias", "cá-médias"),
]

CENAS = [
    {"id": "gancho", "capitulo": "Abertura", "falas": [
        ("g1", "Olhe bem para este punhado de terra.", None),
        ("g2", "Na cor dele está escrita uma história de milhares de anos: o ferro que oxidou, a água que passou, a "
               "matéria orgânica que ficou.", None),
        ("g3", "Ler essa história sempre exigiu uma carta Munsell importada, um especialista ao lado e semanas de "
               "espera pelo laboratório.", None),
        ("g4", "E se o primeiro passo coubesse no seu bolso?", None),
    ]},
    {"id": "problema", "capitulo": "O problema", "falas": [
        ("p1", "Hoje, quem precisa conhecer o solo esbarra em três barreiras.", None),
        ("p2", "O produtor corrige a terra no escuro: calcário demais é dinheiro enterrado; de menos, é colheita "
               "perdida.", None),
        ("p3", "O professor ensina solos com fotos de livro, porque falta instrumento para levar a turma a "
               "campo.", None),
        ("p4", "E o pesquisador sabe que a leitura visual da cor muda com a luz e com o olhar de quem lê, e quase "
               "nunca vem com uma medida de incerteza.", None),
    ]},
    {"id": "solucao", "capitulo": "A solução", "falas": [
        ("s1", "Conheça o GeoMaker Solo.", None),
        ("s2", "Você fotografa a amostra, marca o ponto no GPS e informa a umidade, a textura ao tato e o horizonte de "
               "coleta.", None),
        ("s3", "Em segundos, o app devolve a cor Munsell, seca e úmida, a classe de solo mais provável segundo o "
               "SiBCS, da Embrapa, a composição esperada e a correção para 22 culturas.",
         "Em segundos, o app devolve a cor Mânçel, seca e úmida, a classe de solo mais provável segundo o ésse, i, bê, "
         "cê, ésse, da Embrapa, a composição esperada e a correção para vinte e duas culturas."),
        ("s4", "Funciona no navegador e em um aplicativo Android que roda inteiro sem internet, no meio do "
               "campo.", None),
        ("s5", "É gratuito, tem código aberto, e cada etapa do método pode ser auditada.", None),
    ]},
    {"id": "pipeline", "capitulo": "Rigor · o método", "falas": [
        ("r1", "Para uma banca, o que importa é o rigor. Então, vamos abrir a caixa.", None),
        ("r2", "A foto é recortada e corrigida pelo papel branco. Reflexos, sombras, vegetação e fundo são descartados "
               "por máscaras.", None),
        ("r3", "As cores restantes são agrupadas por k-médias no espaço Lab e comparadas a 404 fichas da carta de "
               "solos, calculadas a partir da renotação oficial Munsell.",
         "As cores restantes são agrupadas por cá-médias no espaço Lab e comparadas a quatrocentas e quatro fichas da "
         "carta de solos, calculadas a partir da renotação oficial Mânçel."),
        ("r4", "A cor é convertida para o estado úmido, a referência do sistema brasileiro, e os critérios de cor são "
               "aplicados ao horizonte B diagnóstico.",
         "A cor é convertida para o estado úmido, a referência do sistema brasileiro, e os critérios de cor são "
         "aplicados ao horizonte bê diagnóstico."),
        ("r5", "Entram também a textura ao tato, o bioma do ponto, pelos limites oficiais do IBGE, e os mosqueados que "
               "denunciam Plintossolos e Gleissolos.", None),
    ]},
    {"id": "montecarlo", "capitulo": "Rigor · a incerteza", "falas": [
        ("m1", "Agora, o diferencial: o app repete a análise cem vezes, simulando o erro de cor de uma câmera de "
               "celular. É o método de Monte Carlo.", None),
        ("m2", "Quando a mesma classe vence em {N} de cada 100 simulações, a estabilidade é de {N}%.",
         "Quando a mesma classe vence em {N_EXT} de cada cem simulações, a estabilidade é de {N_EXT} por cento."),
        ("m3", "Se a classe oscila, o próprio app rebaixa a confiança e avisa. A incerteza deixa de ser escondida e "
               "passa a ser um dado.", None),
    ]},
    {"id": "validacao", "capitulo": "Rigor · a validação", "falas": [
        ("v1", "Para validar com amostras de referência, o modo lote calcula a acurácia com intervalo de confiança de "
               "Wilson, o coeficiente kappa, a matriz de confusão e a diferença de cor ΔE2000.", None),
        ("v2", "Cada resultado leva a impressão digital da foto, a versão do motor e a data. E 37 testes automáticos "
               "garantem que o site e o aplicativo dão o mesmo resultado.",
         "Cada resultado leva a impressão digital da foto, a versão do motor e a data. E trinta e sete testes "
         "automáticos garantem que o site e o aplicativo dão o mesmo resultado."),
    ]},
    {"id": "comparacao", "capitulo": "Comparação", "falas": [
        ("c1", "Como ele se compara ao que a pedologia já usa?", None),
        ("c2", "A descrição do perfil com análise de laboratório segue como padrão-ouro: é definitiva, mas custa caro, "
               "exige um pedólogo e leva dias ou semanas.", None),
        ("c3", "A carta Munsell é rápida, mas depende do observador e da luz. Colorímetros e espectroscopia no "
               "infravermelho próximo são precisos, mas pedem equipamento caro e calibração.", None),
        ("c4", "Mapas digitais, como o SoilGrids, cobrem o planeta em pixels de 250 metros, mas não falam da amostra "
               "que está na sua mão.",
         "Mapas digitais, como o Sóil Grids, cobrem o planeta em pixels de duzentos e cinquenta metros, mas não falam "
         "da amostra que está na sua mão."),
        ("c5", "O GeoMaker Solo não substitui nenhum deles. Ele ocupa o espaço que faltava: uma triagem gratuita, "
               "imediata e com incerteza declarada, que indica onde vale a pena investir o orçamento do "
               "laboratório.", None),
    ]},
    {"id": "banca", "capitulo": "Educação · a banca", "falas": [
        ("e1", "É na sala de aula que esse impacto se multiplica.", None),
        ("e2", "Na pedologia, o estudante vê na prática a morfologia, a cor como indicador de gênese e a lógica de "
               "classificação do SiBCS.", None),
        ("e3", "Na geografia, cada amostra vira um ponto no mapa, cruzado com os biomas do IBGE e levado ao "
               "QGIS.", None),
        ("e4", "Na educação científica e ambiental, o estudante formula hipóteses, faz medições, quantifica a "
               "incerteza e discute o uso responsável de corretivos e a conservação do solo.", None),
    ]},
    {"id": "escola", "capitulo": "Educação · currículo", "falas": [
        ("e5", "No ensino médio, o app atende habilidades da BNCC em Ciências Humanas, Ciências da Natureza e "
               "Matemática: linguagem cartográfica, impactos da agropecuária, investigação científica e a ideia de que "
               "toda medida tem erro.", None),
        ("e6", "Na licenciatura em Geografia, integra pedologia, geomorfologia, cartografia e geoprocessamento, "
               "estatística, educação ambiental, estágio e extensão universitária.", None),
    ]},
    {"id": "sequencia", "capitulo": "Educação · em sala", "falas": [
        ("e7", "Uma sequência possível em quatro aulas: a turma coleta e fotografa; compara com a carta; leva os "
               "pontos ao mapa; e debate o que a incerteza revela.", None),
    ]},
    {"id": "futuro", "capitulo": "Próximos passos", "falas": [
        ("f1", "E o caminho à frente já está traçado.", None),
        ("f2", "Primeiro, um banco de fotos rotuladas, com descrição de campo e laboratório, pelo menos 30 por classe, "
               "para treinar o modelo TensorFlow e medir a acurácia real.",
         "Primeiro, um banco de fotos rotuladas, com descrição de campo e laboratório, pelo menos trinta por classe, "
         "para treinar o modelo Tênsor-flôu e medir a acurácia real."),
        ("f3", "Segundo, calibração com cartão de cores ou cartão cinza, para reduzir o ΔE e estreitar a "
               "incerteza.", None),
        ("f4", "Terceiro, a análise do perfil com os horizontes A, B e C, que revela o gradiente textural e separa os "
               "Argissolos dos Latossolos.",
         "Terceiro, a análise do perfil com os horizontes á, bê e cê, que revela o gradiente textural e separa os "
         "Argissolos dos Latossolos."),
        ("f5", "E quarto, covariáveis de relevo, geologia e clima, com bases do IBGE, do Serviço Geológico do Brasil e "
               "do SRTM, funcionando sem internet.", None),
        ("f6", "Cada escola e cada laboratório que contribuir com amostras deixa o modelo mais preciso para "
               "todos.", None),
    ]},
    {"id": "convite", "capitulo": "Convite", "falas": [
        ("k1", "O convite é simples: hoje, fotografe um solo. Amanhã, compare com a carta. Na próxima aula, coloque a "
               "turma inteira no mapa.", None),
        ("k2", "O solo que você pisa tem nome. Descubra com o GeoMaker Solo.", None),
        ("k3", "Um projeto do professor Marcelo Claro. O link está na tela.", None),
    ]},
]

# Técnica de comportamento/aprendizagem usada em cada cena (documentada no roteiro publicado).
TECNICA = {
    "gancho": "Lacuna de curiosidade (Loewenstein, 1994) e narrativa que transporta o espectador (Green e Brock, "
              "2000).",
    "problema": "Aversão à perda (Kahneman e Tversky, 1979): o custo de não agir, em três personas com quem a banca se "
                "identifica.",
    "solucao": "Facilidade e gatilho (modelo de Fogg, 2009): três gestos para o resultado. Reciprocidade (Cialdini): "
               "gratuito e aberto.",
    "pipeline": "Autoridade por padrões verificáveis (SiBCS, IBGE, renotação Munsell), não por endosso. Sinalização e "
                "segmentação (Mayer).",
    "montecarlo": "Demonstração concreta: o espectador vê as 100 simulações acontecerem. Transparência sobre o erro "
                  "gera confiança.",
    "validacao": "Prova verificável no lugar de depoimentos: métricas, proveniência e testes que a banca pode "
                 "reproduzir.",
    "comparacao": "Mensagem bilateral (Allen, 1991): mostrar limites e concorrentes aumenta a credibilidade diante de "
                  "especialistas.",
    "banca": "Relevância pessoal: cada membro da banca vê o seu componente curricular no centro do app.",
    "escola": "Ancoragem em documentos oficiais (BNCC, DCN de Geografia, DCNEA, Extensão), que reduz o esforço de "
              "adoção.",
    "sequencia": "Plano de implementação concreto (intenções de implementação, Gollwitzer, 1999): quando, onde e como "
                 "usar.",
    "futuro": "Efeito IKEA (Norton, Mochon e Ariely, 2012): quem contribui com amostras passa a ser coautor do modelo.",
    "convite": "Pé na porta (Freedman e Fraser, 1966): um primeiro passo pequeno e imediato, seguido de passos "
               "maiores.",
}


def pronuncia(texto):
    """Troca siglas e termos pela forma como a voz sintetizada deve lê-los."""
    for a, b in PRONUNCIA:
        texto = texto.replace(a, b)
    return texto
