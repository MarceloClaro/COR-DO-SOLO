# Comparação de modelos de aprendizado de máquina

Este documento registra como os modelos foram treinados, com que dados, e por que cada um entrou ou não no GeoMaker Solo. São dois problemas:

1. **ET0:** o aprendizado de máquina corrige a evapotranspiração da NASA POWER melhor que a média das 8 estações do INMET mais próximas?
2. **Classificação do solo:** ele acerta a classe do solo mais vezes que o motor atual do app?

Regras que valem para os dois:
- O modelo só é avaliado em estações ou levantamentos de solo que ele não viu.
- O método simples é a referência. Um modelo só substitui o método atual se ganhar com folga e puder rodar no celular, sem internet.
- O critério de adoção é escrito antes do treino.
- Resultado ruim também é registrado.

## Autorização

Em 25/12/2026, depois de saber que o plugin havia bloqueado o treino, a pessoa responsável pelo projeto escreveu duas vezes: "desbloquei para treinar". O treino foi feito com essa autorização. As etapas de inspeção, análise, limpeza e separação dos dados não foram puladas: estão descritas abaixo. O que ela ainda não viu são o contrato e as figuras: eles foram definidos sem a revisão dela.

- Override: Gate B - user approved training 2026-12-25 - reason: a pessoa responsável escreveu "desbloquei para treinar" ao saber do bloqueio; as etapas 1 a 8 foram feitas, sem a revisão dela do contrato e das figuras

## Problema 1: ET0 mensal

### Contrato

| Item | Definição |
|---|---|
| Alvo | ln(ET0 da estação ÷ ET0 estimada pelas 8 vizinhas), por estação e mês do ano |
| Unidade | Uma estação automática do INMET em um mês do ano (média de 2020 a 2025) |
| Informação disponível no uso | Clima da NASA POWER no ponto, coordenadas, altitude e valores das estações vizinhas |
| Medida principal | RMSE da ET0 do mês, em % da média, nas estações deixadas de fora |
| Medidas de apoio | Viés, erro mediano e erro do percentil 90 |
| Critério de adoção | Baixar o RMSE em pelo menos 1 ponto percentual |
| Restrições | Rodar sem internet, em JavaScript, e poder ser explicado no laudo |

### Etapas

| Etapa | Situação | Resultado |
|---|---|---|
| 1. Inspeção | feita | 4.112 pares de estação e mês, 477 estações, sem valor faltando e sem linha repetida |
| 2. Análise exploratória | feita | O vento é o dado mais errado da NASA |
| 3. Definição do problema | feita | Contrato acima |
| 4. Limpeza | feita | Regras em `docs/AGUA_SOLO_FONTES.md`, seção 2a |
| 5. Tabela | feita | Uma linha por estação e mês (`SOIL/ferramentas/gerar_ajuste_et0.py`) |
| 6. Separação | feita | 10 dobras por estação; 2026 e as estações convencionais ficam para o teste final |
| 7. Variáveis | feita | Clima da NASA, posição, mês do ano, valores das vizinhas e diferenças para elas |
| 8. Preparo | feito | Escala ajustada só com as estações de treino; as vizinhas das estações de treino nunca são as avaliadas |
| 9. Referência | feita | Média das 8 vizinhas: RMSE de 9,3% |
| 10. Treino | feito | Ridge, boosting, árvores extras e krigagem com altitude |
| 11. Ajuste fino | não feito | Configurações fixas, escolhidas antes: com 477 estações, procurar parâmetros traz mais sorte que ganho |
| 12. Avaliação | feita | Tabela abaixo |
| 13. Análise dos erros | feita | Por região e distância, abaixo |
| 14. Teste final | dispensado | Nenhum modelo passou no critério; 2026 e as estações convencionais só conferiram o método do app |

Model rationale:
- traits: regression, 4,112 rows (small), repeated entities (station), no missing values
- baseline: inverse-distance mean of the 8 nearest stations (current method); ridge regression on the residual
- candidates: gradient boosting with small trees; extra trees; ordinary kriging of wind and factor
- ruled out: neural nets (small data); random row split (the same station has up to 12 rows)
- metric: RMSE of monthly ET0 in % of the mean on held-out stations; median and 90th percentile error as support

### Resultado

Erro da ET0 do mês em estações que o modelo não viu (RMSE, em % da média). O intervalo de 95% da diferença vem de 400 reamostragens de estações inteiras.

| Método | Brasil | N | NE | CO | SE | S | Diferença para as 8 vizinhas |
|---|---|---|---|---|---|---|---|
| NASA sem correção | 20,2 | 17,5 | 25,9 | 19,9 | 18,2 | 13,3 | +10,9 (9,8 a 11,9) |
| **8 vizinhas (método do app)** | **9,3** | 8,4 | 9,3 | 9,4 | 10,2 | 7,5 | – |
| Ridge | 8,9 | 8,1 | 8,7 | 9,0 | 9,7 | 7,6 | −0,4 (−0,6 a −0,2) |
| Boosting | 8,9 | 8,2 | 8,7 | 8,9 | 9,6 | 7,8 | −0,4 (−0,7 a −0,1) |
| Boosting sem as vizinhas | 8,8 | 7,7 | 8,5 | 9,0 | 9,4 | 8,1 | −0,5 (−0,9 a −0,1) |
| Árvores extras | 8,7 | 7,9 | 8,6 | 8,8 | 9,4 | 7,3 | −0,6 (−0,8 a −0,4) |
| Krigagem com altitude | 8,6 | 7,7 | 8,5 | 8,4 | 9,3 | 7,9 | −0,7 (−1,1 a −0,4) |
| Krigagem + árvores extras | 8,5 | 7,7 | 8,5 | 8,5 | 9,2 | 7,5 | −0,8 (−1,0 a −0,5) |

**Decisão: fica a média das 8 vizinhas.** O ganho dos modelos é real, mas pequeno: no máximo 0,8 ponto, abaixo do critério de 1 ponto. Em troca, perderíamos uma conta que qualquer pessoa refaz com as 8 estações listadas no laudo e que está provada: o valor corrigido fica sempre entre o menor e o maior das estações usadas.

### Figuras

- Figure 01_cobertura.png: 477 estações e 4112 pares de estação e mês, sem valor faltando. A Amazônia tem poucas estações: ali o erro é medido com menos casos.
- Figure 02_alvo.png: O alvo é o que sobra depois da correção pelas vizinhas: desvio-padrão de 0.094, contra 0.157 sem correção. O vento da NASA quase não acompanha o medido.
- Figure 02_correlacoes.png: A maior correlação com o alvo é de 0.20 (dif_urmin): nenhuma variável repete o alvo, e cada uma explica pouco sozinha.
- Figure 04_limpeza.png: De 599696 dias completos, 460606 passaram nas regras. As regras não olham o erro da NASA: só limites físicos, radiação de céu limpo e anemômetro parado.
- Figure 12_comparacao_et0.png: A média das 8 vizinhas já corta o erro de 20.2% para 9.3%. O melhor modelo (Krigagem + árvores) chega a 8.5%: ganho de 0.8 ponto.

## Problema 2: classe do solo

### Contrato

| Item | Definição |
|---|---|
| Alvo | Classe do solo: as 22 do app e "outras" |
| Unidade | Um perfil do BDSolos (Embrapa), com a amostra a 50 cm |
| Informação disponível no uso | Cor lida pelo celular com a folha branca (erro de 4 unidades CIELAB por canal), coordenada, bioma e as respostas de campo que a pessoa der |
| Medida principal | Log-loss: a qualidade das probabilidades que o app mostra |
| Medidas de apoio | Acerto da 1ª classe, das 3 primeiras e da ordem; tamanho do conjunto que tem a classe certa em 90% dos casos |
| Critério de adoção | Log-loss menor nas três situações (só cor e lugar; com textura; com todas as respostas), com intervalo de 95% que não inclua zero, e ganho de pelo menos 2 pontos no acerto da 1ª classe ou da ordem em uma delas, sem piora nas outras |
| Restrições | Até 300 kB, sem internet, em JavaScript, e com o peso de cada resposta explicado no laudo |

A separação é a mesma do motor atual: 10 dobras, e um levantamento nunca aparece dos dois lados. O ruído de cor também é o mesmo.

Model rationale:
- traits: multiclass (23), about 5,400 rows, repeated entities (survey), many missing field answers, rare classes
- baseline: current engine (weighted naive Bayes with measured tables); most frequent class
- candidates: multinomial logistic on the engine factors; gradient boosting with missing answers; extra trees; blend with the engine
- ruled out: neural nets (small data, 23 classes); random row split (profiles of one survey resemble each other)
- metric: log-loss primary; top-1, top-3, order and size of the 90% set as support

### Primeira comparação

Horizonte B, erro de cor de 4 unidades, perfis de levantamentos que o modelo não viu. Cada célula traz o log-loss e o acerto da 1ª classe.

| Método | Cor e lugar | Com textura | Todas as respostas |
|---|---|---|---|
| Motor atual | 2,224; 29,6% | 2,094; 32,7% | 1,645; 48,5% |
| Regressão logística | 2,218; 29,4% | 2,089; 33,0% | 1,614; 49,1% |
| Boosting | 2,245; 29,0% | 2,125; 32,3% | 1,588; 49,3% |
| Árvores extras | 2,262; 28,9% | 2,173; 32,4% | 1,642; 49,4% |
| **Motor com boosting** | **2,184; 30,8%** | **2,054; 33,9%** | **1,548; 50,4%** |

O boosting sozinho perde do motor quando há poucas respostas. A média geométrica das duas chances ganha nas três situações, mas o ganho vinha das classes comuns: o Planossolo Nátrico caía de 60% para 48% de acerto.

### Modelo final

Três ajustes, escolhidos nas mesmas dobras:
- **Um só modelo** para os horizontes A e B e para os cinco erros de cor. O erro de cor entra como variável.
- **Todos os perfis com o mesmo peso.** A primeira versão pesava mais as classes raras, por 1/√(perfis da classe). Elas saíam mais vezes em primeiro, mas a chance mostrada passava da frequência real.
- **Classe com menos de 30 perfis fica fora do modelo** (Vertissolo, com 17) e guarda a chance do motor.

Configuração: 110 árvores por classe, até 8 folhas, passo de 0,06, pelo menos 40 perfis por folha.

As quatro formas de dar peso, na média de 24 casos (dois horizontes, três erros de cor e quatro situações). O desvio é a diferença entre a chance média das classes e a frequência real delas:

| Mistura do motor com o modelo | Log-loss | 1ª classe | Ordem | Média entre as classes | Desvio das frequências |
|---|---|---|---|---|---|
| Motor, sem modelo | 2,026 | 36,0% | 49,8% | 29,9% | 4,8 pontos |
| Treino com peso para as raras | 1,988 | 37,0% | 50,6% | 32,6% | 6,4 |
| O mesmo, com a chance corrigida depois | 1,978 | 37,4% | 50,8% | 30,6% | 2,7 |
| **Treino sem peso (adotado)** | **1,977** | **37,3%** | **50,9%** | **30,6%** | **2,8** |

O app mostra uma chance, então ela precisa valer como chance. O treino sem peso empata com o corrigido e é mais simples.

Medida final, feita por `ferramentas/gerar_referencia_solos.py` com o modelo que vai no app (horizonte B, erro de cor 4):

| Situação | Log-loss | Diferença (95%) | 1ª classe | Ordem | Conjunto de 90% |
|---|---|---|---|---|---|
| Cor e lugar | 2,223 → 2,193 | −0,047 a −0,014 | 29,7 → 31,3% | 40,2 → 41,2% | 9,0 → 8,8 classes |
| Cor, lugar e textura | 2,094 → 2,066 | −0,044 a −0,011 | 32,7 → 33,2% | 45,0 → 45,5% | 7,8 → 7,4 |
| Todas as respostas | 1,646 → 1,559 | −0,106 a −0,074 | 48,2 → 50,1% | 60,6 → 63,2% | 5,1 → 4,7 |

O intervalo vem de 300 reamostragens de levantamentos inteiros, na comparação. Nos 30 casos da medida final (dois horizontes, cinco erros de cor e três situações), o log-loss caiu em todos e o acerto da 1ª classe não caiu em nenhum.

**Decisão: o modelo entra no motor, junto com a conta atual.** Ele atende ao critério: log-loss menor nas três situações, com intervalo que não inclui zero, e 2,6 pontos a mais na ordem com todas as respostas.

Limites desse ganho:
- Só com a cor, ou com cor e textura, o ganho é de 1 a 2 pontos. Com o celular calibrado (erro de cor 2,35), nessas duas situações, o intervalo inclui zero.
- Seis classes raras perdem de 2 a 8 pontos na primeira posição com todas as respostas: o Planossolo Nátrico vai de 60% para 54% e o Espodossolo de 69% para 62%. Elas seguem no conjunto de 90% quase com a mesma frequência.
- O Nitossolo Háplico entra menos vezes no conjunto de 90%: cai de 45% para 30% com todas as respostas. Ele já era a classe com pior cobertura.
- As variantes foram comparadas nas mesmas dobras em que o resultado é medido, sem um conjunto final separado. O ganho publicado pode estar um pouco otimista.
- Onde há poucos perfis parecidos, a chance é incerta. No litoral sul do Rio Grande do Sul, um solo cinza, plano e mal drenado sai empatado entre Gleissolo e Organossolo, porque os perfis descritos ali são dos dois tipos. No país, nesse grupo, o modelo dá 5% ao Organossolo e a frequência real é 3%.

### Figuras
- Figure 01_faltantes_solos.png: 5390 perfis de 199 levantamentos. A resposta que mais falta é relevo (21%): o modelo precisa funcionar sem parte das respostas, como no app.
- Figure 02_classes_solos.png: A classe mais comum (LA) tem 12% dos perfis e a mais rara (VX), 17. Chutar sempre a mais comum acertaria 12%.
- Figure 02_cor_por_classe.png: As classes se sobrepõem na cor: Latossolos e Argissolos ocupam a mesma faixa de matiz e croma. Só a cor não separa a classe, e as respostas de campo precisam ajudar.
- Figure 04_limpeza_solos.png: De 8923 perfis, 5390 têm classe e cor úmida lida a 50 cm. Nenhum valor foi preenchido: a informação que falta continua faltando.
- Figure 12_comparacao_solo.png: Com todas as respostas, o modelo treinado leva a ordem de 60.6% para 62.9% e a 1ª classe de 48.2% para 49.8%, e o conjunto de 90% cai de 5.1 para 4.6 classes. Só com a cor e o lugar, o ganho é menor.
