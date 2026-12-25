# Comprovação matemática e estatística dos resultados (1.8.0)

Pedido: "use também caso necessário o Lean 4 e outros para comprovar matematicamente e estatisticamente cada resultado",
"faça o mesmo para comprovar a classificação do solo e as correções" e "e evaporação e evapotranspiração".

## O que cada camada garante

| Camada | Pergunta | Como é respondida |
|---|---|---|
| A. Provas formais | A conta tem as propriedades que o laudo afirma, para **qualquer** solo, clima e cultura? | Teoremas em Lean 4 com a biblioteca Mathlib (`SOIL/provas/`) |
| B. Conta exata | O programa faz a conta que foi provada? | As mesmas definições dos teoremas, executadas com frações exatas, comparadas com o JavaScript do app |
| C. Programas independentes | Quem escreveu outro programa para o mesmo método chega ao mesmo número? | ET0 contra o `pyfao56` (USDA-ARS) e o `RefET` (DRI); estatística contra o SciPy; árvores contra o scikit-learn; paridade com o módulo Python |
| D. Realidade | O método acerta em solos e climas de verdade? | Perfis descritos por pedólogos no BDSolos (Embrapa): classe pela cor, textura, química e água disponível. Estações do INMET: ET0, vento, umidade e chuva |
| E. Este laudo | Os números **deste** laudo conferem? | Conferência na emissão, por outro caminho (`web/verificacao.js`), e memorial de cálculo no apêndice |

Provar a conta não valida o modelo: as provas dizem que o cálculo está certo, não que a tabela da FAO, a reanálise da
NASA ou a foto do celular representem o seu solo. Essa parte é a camada D, com números de erro, e a incerteza de cada
dado continua escrita no laudo.

## A. Teoremas

`theorem` = resultado, com enunciado em português no comentário (os principais começam por um título em negrito);
`lemma` = passo auxiliar. Axiomas aceitos: só `propext`, `Classical.choice` e `Quot.sound`, os da lógica do Lean. Não há
`sorry`, axioma próprio nem `native_decide`; `tests/test_provas.py` recusa.

| Arquivo | O que prova |
|---|---|
| `Basico`, `Reservatorio` | corte entre limites; o passo diário do solo não inverte a ordem dos estados e não afasta dois estados |
| `Faixa` | a faixa de água no solo contém o estado real, é a menor possível e não se alarga; "irrigar" e "aguardar" valem para toda umidade inicial; "medir" só aparece quando há dois estados possíveis com respostas opostas; a evaporação total e o consumo reais estão entre os dois valores do laudo |
| `Balanco` | o balanço da cultura (Eq. 8.5 a 8.7 do FAO-56 de 2025) cumpre o que os teoremas da faixa pedem, para qualquer regra da fração p que fique entre 0 e 1 e não cresça com a demanda: a das tabelas da FAO e a fixa do arroz de sequeiro, que corresponde exatamente a 90% da capacidade de campo |
| `Evaporacao` | o balanço da superfície (Eq. 7.3 a 7.10) também cumpre; o solo nunca evapora mais que a energia disponível |
| `Superficie` | a evaporação do período e a dos últimos 7 dias estão entre os dois totais do laudo para **toda** TEW e REW da textura, qualquer umidade no começo da série e qualquer tempo nos dias sem registro |
| `Manejo` | a conta da água fecha (chuva + irrigação + falta = consumo + drenagem); a irrigação não passa do consumo; a drenagem vem só da chuva |
| `Laminas` | lixiviação, lâmina bruta, rendimento com sal, ano seco, calagem e as duas parcelas da ET0 |
| `Estacoes` | a correção da ET0: o vento, a umidade e o fator usados no ponto ficam entre o menor e o maior das estações, com qualquer número delas e a qualquer distância; quando exatamente mais vento dá mais ET0 (ar seco); e, nesse caso, a ET0 corrigida fica entre a conta com os menores valores das estações e a conta com os maiores |
| `Textura` | cada composição tem uma classe textural, e só uma; a equação da água disponível vale para todo solo |
| `Estatistica` | probabilidades somam 1; média ponderada, correlação e índice de concentração da chuva têm os limites usados no laudo |
| `Classificacao` | o conjunto de 90% contém a classe certa em pelo menos 90% de qualquer grupo de perfis, com o corte tirado dos outros; juntar as frequências com o modelo treinado não cria nem perde chance e mantém a ordem quando os dois concordam; toda cor cai em um grupo do 2º nível, e só em um; a folga da CTC da argila não troca a resposta; o alumínio calculado devolve a saturação informada; a segunda conta do calcário neutraliza todo o alumínio e leva Ca + Mg ao mínimo |

**Por que um arquivo só para a evaporação.** A FAO dá a TEW e a REW de cada textura em faixas, e o laudo não sabe qual é o par do solo da foto. Testar uma grade de pares mostraria que a faixa funciona nos pares testados; o teorema vale para todos. A ideia: chame de W a água que a camada ainda pode perder e de S a que já evaporou. Quem tem S maior e S + W maior num dia continua à frente no dia seguinte, com a mesma chuva ou mais, a mesma demanda ou mais e uma camada que freia menos. Os caminhos do laudo são os extremos dessa ordem.

## B. Conferência exata

`ferramentas/conferir_provas.py` compila os teoremas, lê do próprio Lean os axiomas de cada um (`#print axioms`), roda as
contas no app e no Lean e grava `dados/provas.json`: teoremas, axiomas, número de casos, maior diferença e SHA-256 de cada
arquivo de prova e de cada função do app. Se uma função conferida mudar, o teste falha até a conferência ser refeita.

- Textura: todas as 501.501 composições possíveis em g/kg inteiros.
- Balanço e manejo: cada cultura do app, na menor e na maior profundidade de raízes das suas fontes, sobre a série real de Crateús; mais solos e séries sorteados com semente fixa, com dias sem dado.
- Evaporação: as 12 texturas, no ponto médio e na faixa inteira, e 300 faixas sorteadas.
- ET0: 400 climas sorteados.
- Correção da ET0: os 117 dias calculados da série de Crateús e as médias das estações em 100 pontos do país, nos 12 meses.
- Segunda conta do calcário: 400 análises sorteadas, com e sem potássio, em solo arenoso e nos outros.
- O corte do conjunto de 90% (`corte_conformal`, em Python) é conferido em `tests/test_motor.py`: 20 grupos de 10 a 701 perfis, inclusive com
  chances repetidas e todas iguais a zero.
- Diferença aceita: 10⁻⁹ (só o arredondamento do computador).

Resultado gravado em 25/12/2026: 70 teoremas e 33 lemas; 517.388 casos e 575.778 valores, nenhuma divergência e maior diferença de 4,8 × 10⁻¹³.

**Defeito achado por esta conferência**: em 6 das 501.501 composições (por exemplo, 878/66/56 g/kg) a soma binária dava
14,999999999999998 e o app respondia "areia" em vez de "areia franca". Corrigido com teste antes, em JavaScript e Python.

## C. Programas independentes

`ferramentas/conferir_programas.py` (com `refet`, `pyfao56` e `numpy` instalados) calcula a ET0 dos 117 dias completos da série de
Crateús e de 400 climas sorteados no app e nos dois programas, e grava `dados/programas.json`. A pressão do ar vai pela altitude,
porque os dois não aceitam a medida.

| Programa | Equipe | Maior diferença | Diferença média |
|---|---|---|---|
| RefET 0.5.0 | Desert Research Institute | 0,0017 mm/dia (0,035%) | 0,0008 mm/dia |
| pyfao56 1.4.3 | USDA-ARS (Thorp, 2022) | 0,0017 mm/dia (0,035%) | 0,0008 mm/dia |

A diferença que sobra é a constante de Stefan-Boltzmann: 4,903 × 10⁻⁹ no FAO-56 e 4,901 × 10⁻⁹ na norma ASCE. O SciPy confere as
estatísticas (`tests/estatistica/`) e o scikit-learn, as árvores do modelo de solos (`tests/test_modelo_solos.py`).

## E. Este laudo

`web/verificacao.js` refaz as contas do laudo que está na tela sem chamar os módulos que as fizeram; `web/laudo_memorial.js` escreve o
Apêndice A e `web/tela_memorial.js`, a lista "Contas conferidas" do cartão do laudo. Conta que não bate, ou que quebra no meio, sai
como "não confere", em vermelho, com aviso nas considerações finais e no resumo em texto. Conta sem os dados não aparece.

| Conta | Outro caminho | Diferença aceita |
|---|---|---|
| Chance da classe, soma, ordem e conjunto de 90% | produto dos fatores sem logaritmos e contagem direta | 10⁻⁷ |
| Partes da foto; argila + silte + areia | soma | 10⁻⁷ |
| Calcário da cultura e do canteiro | bases que faltam no volume de solo × 50,04 g de CaCO₃ por mol de carga ÷ PRNT | 0,2% |
| Segunda conta do calcário (só com laboratório) | alumínio pela definição da saturação e a mesma química | 0,2% |
| ET0 do último dia | Penman-Monteith com as resistências (208/u₂ e 70 s/m) e a radiação no topo da atmosfera somada a cada minuto | 1,5% |
| Faixa de água que falta | dois baldes seguidos pela água guardada, um cheio e um vazio | 10⁻⁷ |
| Decisão da irrigação | 101 umidades iniciais, nos dois casos dos dias sem registro | igual |
| Irrigação de reposição | balde enchido quando falta a água fácil | 10⁻⁷ |
| Conta da água do manejo | chuva + irrigação + falta = consumo + drenagem | 10⁻⁷ |
| Lâmina bruta; CE com a lixiviação | caminho de volta à líquida; média da CE que entra e da que drena | 10⁻⁷ |
| Evaporação | 25 solos da textura × 3 umidades × 2 casos dos dias sem registro | dentro da faixa |
| Ano seco; chuva do ano; concentração da chuva | soma dos meses; P = ETa + excedente; coeficiente de variação | 10⁻⁷ |
| Área; divisão do imóvel | projeção plana; soma das glebas e dos fragmentos | 0,5%; 10⁻⁷ |

**Se os dados errarem.** A decisão da irrigação é refeita em 27 combinações: a ET0 com o erro medido na média de 7 dias (11,9% com a
correção pelas estações, 21,9% sem ela) para menos e para mais, a água disponível nas duas pontas do solo e a chuva pela metade e 50%
maior. O laudo diz em quantas a resposta se repete.

**Critérios de aceitação** (`tests/js/verificacao.test.js`, `laudo_memorial.test.js`, `tela_memorial.test.js` e
`test_app_no_navegador_hortalicas`): com tudo preenchido, as 21 contas são refeitas e conferem (22 com laboratório); cada número alterado de propósito é
apanhado pela sua conta; dias sem chuva ou sem ET0 não derrubam a conferência; o código da conferência não importa os módulos de cálculo.
