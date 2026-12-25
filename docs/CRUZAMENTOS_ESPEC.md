# Análise integrada do solo (GeoMaker Solo 1.8.0)

Especificação (SDD) do pedido: "melhore a análise do solo trazendo informações cruzadas relevantes e peculiares".

O app já tinha a classe, a cor, as respostas de campo, o laboratório, o clima, o relevo, os mapas e o satélite, cada um
na sua seção. Esta análise lê os dados **juntos**: catorze cruzamentos, com a aptidão agrícola das terras no centro.
Cada um diz o que os dados mostram, por que importa e o que fazer. Um cruzamento só entrou com a fórmula e a fonte
conferidas; os critérios que são do próprio app estão marcados como tal na seção 4.

Módulos: `web/cruzamentos.js` (UMD ES5, `GeoCruza`, só números e decisões) e o gêmeo `geomaker_solo/cruzamentos.py`;
`web/laudo_cruzamentos.js` (frases, quadros e figura do laudo); `web/tela_cruzamentos.js` (cartão do app, com as frases
do laudo). Tabelas em `dados/cruzamentos.json`.

## 1. Fontes conferidas (dezembro de 2026)

| Assunto | Fonte | O que se usa |
| --- | --- | --- |
| Aptidão agrícola das terras | Ramalho Filho e Beek, 1995, 3. ed. rev. (livro digitalizado, lido página a página) | graus das cinco limitações (p. 25 a 34), quadros-guia das Tabelas 9, 10 e 11 (p. 38 a 40), melhoramento (p. 36 a 45), sete exemplos da Tabela 12 (p. 41), símbolos (p. 14 e 15) |
| Balanço mensal da água | Thornthwaite e Mather, 1955 | retirada exponencial do armazenamento |
| Mês de crescimento | FAO, 1996 (Boletim de solos 73) | água disponível de pelo menos metade da evapotranspiração |
| Erosividade da chuva | Lombardi Neto e Moldenhauer, 1992; classes de Lima et al., 2023 (Embrapa Solos) | EI = 68,73 (p²/P)^0,841; limites 2.452, 4.905, 7.357 e 9.810 MJ mm/(ha h ano) |
| Concentração da chuva | Oliver, 1980 | PCI = 100 Σp² / P²; limites 10, 15 e 20% |
| Cor de solo reduzido | USDA-NRCS, 2018 (*Field indicators of hydric soils*, 8.2) | matriz com valor ≥ 4 e croma ≤ 2 |
| Método de irrigação | Brouwer et al., 1985 (FAO, manual 5) | infiltração por textura; sulco reto até 0,5% e em nível até 3% de declive |
| Sais da água | Rhoades, Kandiah e Mashali, 1992 (FAO 48); Ayers e Westcot, 1985 (FAO 29) | 700 mg/L por dS/m; classes de CE da água |
| Cobertura morta | Allen et al., 1998 (FAO 56, cap. 10) | 50% de cobertura reduz a evaporação em cerca de 25% |
| Fósforo | Sousa et al., 2016 (Embrapa Cerrados, Circular 33); Fontana et al., 2021 | dose = (23 − 0,28·argila − P) · 2,43·e^(0,0483·argila); classes por argila |
| Nitrogênio, potássio, matéria orgânica e CTC | Sousa e Lobato, 2004 (*Cerrado: correção do solo e adubação*, p. 180 e 181; Anexo 6) | parcelar N com argila < 15% e K com CTC < 4 cmolc/dm³; classes de K por CTC, de MO e CTC por textura |
| Alumínio e gesso | Sousa, Lobato e Rein, 2005 (Embrapa Cerrados, Circular 32) | m > 20% ou Ca < 0,5 cmolc/dm³ de 20 a 60 cm |
| Caatinga sem folhas na seca | IBGE, 2012 (*Manual técnico da vegetação brasileira*) | caráter caducifólio |

## 2. Aptidão agrícola das terras

Graus de 0 (nulo) a 5 (extremamente forte), com meios graus para "nulo a ligeiro", "ligeiro a moderado" etc.

- **Fertilidade (f).** 0 com V > 80%, S > 6 cmolc/dm³ e m < 0,5%; 1 com V > 50%, S > 3 e m < 30%; 3 com m ≥ 50%
  (critério do app); senão 2. Sais e sódio à parte: CEes ≥ 4 → 2, > 8 → 3, > 15 dS/m → 4; PST ≥ 6 → 2, > 15% → 3.
- **Água (h).** Meses com ETa menor que metade da ET0 no balanço mensal: 0 → 0; 1 e 2 → 0,5; 3 → 1; 4 e 5 → 2 (1 com
  chuva de 1.000 mm ou mais); 6 → 2; 7 a 9 → 3; 10 ou mais → 4. Chuva anual: < 500 mm → 4; < 700 → 3; < 1.000 → 2. Vale
  o maior dos dois.
- **Excesso de água (o).** Drenagem boa 0, moderada 1, imperfeita 2, má 3.
- **Erosão (e).** Declive de 3, 8, 13, 20 e 45% separa os graus 0 a 5; +1 com mudança textural abrupta e declive < 8%.
- **Mecanização (m).** O maior entre declive (3, 8, 20 e 45%), drenagem, profundidade (≤ 50 cm → 2; < 1 m → 1), argila
  (≤ 15% ou > 60% → 1) e Vertissolo (2). A pedregosidade típica da classe não entra: o texto manda conferir no campo.
- **Melhoramento.** Nutrientes até 2: B tira 1 e C tira 1,5 grau; entre 2 e 3, com mecanização até 2, B leva a 2 e C a
  1,5. Erosão até 2: B tira 1 e C tira 2; entre 2 e 3 vai a 2; de 3 em diante não melhora. Excesso de água até 2: B e C
  tiram 0,5. Água, sais e mecanização não melhoram. A redução de 1,5 (e não 2) no nível C repete os graus publicados
  para o Latossolo e o Argissolo da Tabela 12.
- **Região.** Semiárido oficial (ou, sem o município, chuva ≤ 800 mm na Caatinga) → Tabela 11; latitude ao sul do
  Trópico de Capricórnio → Tabela 9; senão Tabela 10 (critério do app).
- **Classe.** A limitação mais forte decide. Lavouras nos níveis A, B e C; sem lavoura, pastagem plantada e silvicultura
  (graus do nível B) e pastagem natural (nível A); sem nada, grupo 6. Nota das Tabelas 9 e 10: no nível A, erosão forte
  só aceita fertilidade até 1,5 na classe restrita.
- **Limite honesto.** Aplicado ao pé da letra aos graus publicados na Tabela 12, o quadro-guia repete a classe do livro
  em dois dos sete exemplos; em quatro dos outros cinco dá classe mais severa. Os autores ajustavam o resultado com o
  conhecimento da área. O laudo diz isso.
- O método **não conta a irrigação** (os autores a deixam de fora).

## 3. Entrada de `analisar(e, TAB)`

`null` é dado que não existe; nunca zero no lugar.

| Campo | Conteúdo |
| --- | --- |
| `lat`, `bioma`, `horizonte` | latitude (graus), nome do bioma, "A", "B" ou null |
| `classe` | `{codigo, nome, prob, drenagem, profundidade, fertilidade, restricoes[]}` da classe mais provável |
| `cor`, `mosqueado` | `{v, c, gley}` da cor úmida do grupo principal; booleano |
| `drenagem`, `profundidade_solo`, `transicao_abrupta` | respostas de campo, ou null |
| `quimica` | `{v (%), t (cmolc/dm³), m (%), p (mg/dm³), k (mg/dm³), mo (g/dm³), medidos[]}`; laboratório antes da estimativa |
| `cees`, `pst`, `ecw` | CE do extrato (dS/m), sódio trocável (%), CE da água (dS/m) |
| `argila`, `textura_usda`, `ad` | `{valor (%), origem}`, a da camada de cima: laboratório, depois a informada do horizonte A e, sem as duas, a do horizonte da foto; classe textural; água disponível (mm/cm) |
| `clima` | `{chuva[12], et0[12] (mm/mês), anos[2], semiarido, semiarido_origem}` com a ET0 corrigida pelas estações |
| `terreno` | `{declive (%), origem campo ou mapa, tpi (m)}`; a resposta do relevo vale sobre o mapa |
| `evaporacao`, `lamina_anual`, `metodo` | do cartão da água: `{faixa[2], dias}` (mm), mm/ano, método do sistema |
| `mapa`, `fontes_argila`, `ndvi` | concordância com o mapa do IBGE; fontes de textura, todas da mesma camada (`cima` ou `baixo`); `{media, meses[]}` |

`deContexto(x, D)` monta essa entrada com o resultado do motor, o laboratório, o levantamento do território e o
resultado de `GeoAgua.avaliar`. A camada das fontes de textura é a da primeira delas: o laboratório é de 0 a 20 cm e pede
a superfície (SoilGrids de 0 a 30 cm e a primeira parte da textura do mapa); o tato, a argila informada e a estimativa
são do horizonte da foto, e o B, ou a foto sem horizonte, pede o subsolo (SoilGrids de 30 a 100 cm e a segunda parte).

## 4. Os cruzamentos (X1 a X14)

Saída: `{itens[{id, nivel, valores}], faltas[{id, falta[]}], aptidao, balanco, chuva, resumo}`. Níveis: **alerta** pede
ação; **atenção** pede cuidado ou conferência; **informativo** explica; **favorável** confirma.

| Id | Cruza | Nível |
| --- | --- | --- |
| X1 `aptidao` | química, clima, reserva, drenagem, relevo e textura | favorável até o grupo 2; alerta no 6; senão atenção |
| X2 `reserva` | água disponível × profundidade × clima do ano | alerta com 7 meses sem água; atenção com 3 |
| X3 `drenagem` | cor úmida × drenagem × posição no relevo | alerta com cor reduzida e drenagem ruim; atenção se os sinais divergem |
| X4 `erosao` | erosividade × declive × solo suscetível | alerta com R ≥ 4.905 e declive ≥ 8% (≥ 3% em solo suscetível), ou R ≥ 2.452 e declive ≥ 20% (critério do app) |
| X5 `irrigacao_metodo` | infiltração da textura × declive × sistema escolhido | alerta se o sistema é de superfície e o terreno não aceita |
| X6 `salinizacao` | CE da água × chuva que percola × drenagem × sódio | alerta com CEes ≥ 4, PST ≥ 15, CE > 3, ou CE ≥ 0,7 sem saída de água |
| X7 `cobertura` | evaporação calculada × efeito da palha | informativo |
| X8 `fosforo` | argila × P Mehlich-1 | alerta nas classes muito baixa e baixa; atenção na média; sem P, atenção com argila ≥ 35% |
| X9 `lixiviacao` | textura × CTC × K | atenção se N ou K pedem parcelamento ou o K é baixo ou médio |
| X10 `aluminio` | m% × água por 10 cm de raiz | alerta com 50%; atenção com 20%; vale a m% da camada de baixo, depois a de 0 a 20 cm e, sem as duas, a estimada |
| X11 `materia_organica` | MO e CTC × argila | atenção na classe baixa |
| X12 `mapa_oficial` | classe do app × mapa do IBGE 1:250.000 | favorável na mesma classe; atenção se diverge |
| X13 `textura` | laboratório, tato ou estimativa × SoilGrids × mapa do IBGE, na mesma camada | atenção se nenhuma concorda com a primeira |
| X14 `ndvi` | NDVI × chuva dos mesmos meses × bioma | atenção com NDVI < 0,4 e 100 mm/mês ou mais (limites do app) |

A infiltração das três classes texturais que o manual da FAO não lista é aproximação do app. As tabelas de P, K, MO e
CTC são do Cerrado, para culturas anuais: em outro bioma o texto as chama de referência.

## 5. Laudo e app

- **L1.** Seção "Análise integrada do solo", depois do imóvel e antes das considerações finais: quadro-resumo com todos os
  cruzamentos feitos, a aptidão (graus, de onde veio cada dado, classe, limites), a figura do ano no perfil (chuva e ET0
  num painel, erosividade no outro, meses sem água em cinza), a explicação de cada item com a citação e o que faltou.
- **L2.** As frases vêm de uma função só (`textos`): o quadro, os parágrafos, o laudo em texto e o cartão dizem o mesmo.
- **L3.** As referências do módulo entram na lista só quando citadas.
- **L4.** Com laboratório, saem a classe e a dose de P e K, o m% medido, a MO e a CTC pela textura.
- **L5.** O que falta não vira número: o item não sai, e a falta é dita com o lugar onde se resolve.
- **L6.** Resumo, considerações finais e laudo em texto trazem a classe e o que pede ação.
- **A1.** Cartão "Análise integrada do solo", com atalho: a classe em destaque e um quadro por cruzamento, do mais grave
  ao mais tranquilo, com os alertas abertos.
- **A2.** Os graus das cinco limitações numa tabela, com o que decide a classe em destaque.
- **A3.** O que falta, com o botão do cartão que resolve (meteorologia, levantamento ou água).
- **A4.** O cartão refaz a conta quando chega o território, a revisão do clima ou um dado digitado no cartão da água, e
  só reescreve a tela se algo mudou. Reabre igual, sem internet.

## 6. Testes

- `tests/js/cruzamentos.test.js`: quadros-guia monótonos, ano fechado (chuva = ETa + excedente), limites de cada grau, os
  sete exemplos do livro, grau pior nunca melhora a classe (mais de 50 mil combinações), níveis, faltas e o caso de
  Crateús.
- `tests/test_cruzamentos.py`: Tabela 11 redigitada do livro, balanço conferido por integração numérica (Runge-Kutta) e
  paridade JavaScript × Python em 2.500 entradas sorteadas.
- `tests/js/laudo_cruzamentos.test.js`: L1 a L6 lidos do PDF e as frases de 6.000 combinações sorteadas, sem lacuna e com
  fonte existente.
- `tests/js/tela_cruzamentos.test.js` e `tests/integrada_navegador.js` (Chromium, 360 px): A1 a A4.
