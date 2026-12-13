# Especificação: estatística e preditores (GeoMaker Solo 1.6.0)

Esta especificação cobre o cruzamento estatístico das variáveis guardadas no banco local e a busca de preditores com validação. Os testes em `SOIL/tests/js/estatistica.test.js` e `SOIL/tests/js/preditores.test.js` seguem esta ordem, e cada regra tem pelo menos um teste. As fontes novas (índices espectrais, bacia hidrográfica e magnetismo) estão em [GEOCIENCIAS_FONTES.md](GEOCIENCIAS_FONTES.md).

Os módulos são `SOIL/web/estatistica.js` (`GeoEstatistica`) e `SOIL/web/preditores.js` (`GeoPreditores`). Os dois são puros: não acessam rede, relógio nem tela. Tudo roda no aparelho, sem internet.

Os valores esperados dos testes foram calculados por `SOIL/ferramentas/gerar_fixtures_estatistica.py` com SciPy, scikit-learn e NumPy, sem usar o código do app. Onde foi possível, o script usa uma fórmula diferente da do app (por exemplo, a correlação parcial pela inversa da matriz de correlação, enquanto o app usa resíduos de regressão). O I de Moran do script foi conferido com o pacote esda (PySAL). Os dados dos testes são simulados.

## 1. Regras que valem para tudo

1. **Lacuna não é zero.** Célula vazia, texto não numérico, `NaN` e infinito ficam fora da conta. Nenhum valor ausente é substituído.
2. **Todo resultado traz o n.** Cada correlação é calculada com os pares em que as duas variáveis existem, e informa quantos foram.
3. **Amostra pequena é dita.** Com n < 4 não há correlação (o intervalo de confiança não existe). Com 4 ≤ n < 10 o resultado sai marcado como `amostra_pequena`.
4. **Variável sem variação não tem correlação.** O resultado é nulo, com o motivo `sem_variacao`. Os outros motivos de resultado nulo são `amostra_insuficiente` e, na correlação parcial, `colinearidade` (os controles explicam um ao outro ou explicam por inteiro uma das variáveis).
5. **Vários testes, um ajuste.** Quando muitas correlações são testadas de uma vez, o p de cada uma é ajustado por Benjamini-Hochberg (taxa de falsas descobertas).
6. **Associação não é causa.** Toda saída destinada a pessoas leva essa frase. `descrever(resultado)` escreve uma correlação em uma frase, com o n, o intervalo, o p e a força da associação pelas faixas de Cohen (1988): desprezível abaixo de 0,1, fraca até 0,3, moderada até 0,5 e forte daí em diante. Quando o p (o ajustado, se houver) é 0,05 ou mais, a frase diz que a associação vista na amostra não tem significância estatística.
7. **Estimativa regional não vira medida.** Variáveis de modelo ou de grade larga (SoilGrids 250 m, MODIS 250 m, anomalia magnética de 2 minutos de arco, chuva estimada) entram como covariáveis com a resolução declarada. Elas nunca são alvo de predição no lugar de análise de laboratório.
8. **Nada depois da coleta.** Só entram variáveis meteorológicas anteriores à hora da coleta.
9. **Reprodutível.** O que usa sorteio (permutação, floresta aleatória) recebe uma semente e dá o mesmo resultado com a mesma semente.

## 2. Funções de distribuição

`normalCDF`, `normalInv`, `tCDF`, `quiQuadradoCDF` e a beta incompleta regularizada. Erro absoluto menor que 1e-9 contra o SciPy nos pontos de teste.

## 3. Descritiva

`resumo(valores)` devolve n, média, desvio padrão (divisor n − 1), mínimo, quartis (interpolação linear, como o padrão do NumPy), mediana e máximo. Com n = 0 tudo é nulo. Com n = 1 o desvio padrão é nulo.

## 4. Correlações

| Função | O que calcula | p | IC 95% |
|---|---|---|---|
| `pearson(x, y)` | r de Pearson | t com n − 2 graus de liberdade | transformação z de Fisher |
| `spearman(x, y)` | ρ de Spearman (postos médios nos empates) | t com n − 2 graus de liberdade | z de Fisher com o erro padrão de Bonett e Wright (2000) |
| `kendall(x, y)` | τ-b de Kendall | aproximação normal com correção de empates | não informado |

- `parcial(x, y, controles)`: correlação entre x e y retirando o efeito linear das variáveis de controle. Usa só as linhas completas. O p vem da t com n − 2 − k graus de liberdade, e o IC, do z de Fisher com n − 3 − k.
- `matriz(linhas, colunas, metodo)`: todas as correlações entre as colunas, cada par com o seu n, mais o p ajustado.
- `ordenar(linhas, alvo, colunas, metodo)`: as correlações de um alvo com as demais variáveis, da mais forte para a mais fraca em valor absoluto, com o p ajustado dentro da lista.
- `benjaminiHochberg(ps)`: p ajustado. Valores nulos continuam nulos e não contam no número de testes.
- `vif(linhas, colunas)`: fator de inflação da variância de cada coluna, nas linhas completas. VIF acima de 10 indica colinearidade forte.

## 5. Comparação entre grupos

`kruskalWallis(grupos)` compara uma variável numérica entre categorias (por exemplo, a classe de solo). Devolve H com correção de empates, graus de liberdade, p (qui-quadrado) e o tamanho de efeito ε² = H / (n − 1). Grupos com menos de 2 valores ficam de fora e são listados. Com menos de 2 grupos válidos não há teste.

## 6. Componentes principais

`pca(linhas, colunas)` usa as linhas completas e a matriz de correlação (variáveis padronizadas). Devolve autovalores, fração da variância explicada, cargas e escores. O sinal de cada componente é fixado para que a maior carga em valor absoluto seja positiva. Exige n maior que o número de colunas e pelo menos 2 colunas com variação.

## 7. Estatística espacial

- `distanciaKm`: distância pelo círculo máximo (haversine, raio médio de 6371,0088 km).
- `moran(valores, pontos, op)`: I de Moran global com pesos dos k vizinhos mais próximos (k = 5 por padrão; no empate de distância, o ponto de menor índice), padronizados por linha. Devolve I, o valor esperado −1/(n − 1), a variância sob aleatorização, z, p bilateral da aproximação normal e p por permutação. O p por permutação é (c + 1)/(999 + 1), em que c conta as permutações em que o índice se afasta do valor esperado pelo menos tanto quanto o observado; as 999 permutações usam uma semente. Exige n ≥ 10.
- `variograma(valores, pontos, op)`: semivariograma empírico de Matheron em classes de distância de mesma largura, até a metade da maior distância entre os pontos. Cada classe informa a distância média, a semivariância e o número de pares. Classes com menos de 30 pares saem marcadas como `poucos_pares`. A variância amostral acompanha o resultado, como referência do patamar. Nenhum modelo é ajustado nesta versão.
- `celula(lat, lon, lado_km)` e `blocos(pontos, lado_km)`: células de lado fixo, as mesmas de `ferramentas/preparar_metatreino.py`, para a validação cruzada espacial.

## 8. Preditores

Um **alvo** é uma variável medida: análise de laboratório (pH, V%, CTC, argila, m%, matéria orgânica, fósforo, potássio) ou produtividade. No banco, os alvos são as colunas `lab_...` e `produtividade`. Estimativas do próprio app (por exemplo `argila_est`) e de modelos regionais não podem ser alvo: a resposta é `alvo_nao_permitido`.

As preditoras são numéricas. Variáveis de categoria (classe de solo, bacia, geologia) entram na comparação entre grupos da seção 5.

### 8.1 Preparação

`preparar(linhas, alvo, candidatas)`:
1. fica só com as linhas em que o alvo existe;
2. descarta candidatas sem variação ou com mais de 20% de lacunas nessas linhas, e diz quais e por quê;
3. descarta as linhas que ainda tenham lacuna em alguma candidata restante, e diz quantas;
4. descarta a candidata que deixou de variar depois do corte de linhas.

Nenhum valor é imputado.

### 8.2 Modelos

| Modelo | Descrição |
|---|---|
| `media` | Linha de base: prevê a média do treino. Todo modelo é comparado com ela. |
| `ridge` | Regressão linear com penalidade L2 sobre variáveis padronizadas no treino (desvio com divisor n). Coluna constante no treino fica com coeficiente zero. O λ é escolhido dentro do treino por validação deixa-um-fora exata, na grade 0,01 · 0,1 · 1 · 10 · 100. |
| `floresta` | Floresta aleatória de regressão (Breiman, 2001): 200 árvores, amostra com reposição, sorteio de max(1, p/3) variáveis por divisão, folhas com pelo menos 5 amostras distintas. |

A árvore de cada floresta é uma CART: em cada nó, a divisão que mais reduz o erro quadrático, no ponto médio entre dois valores vizinhos. Valores iguais de uma variável nunca são separados. Quando as variáveis sorteadas não dão divisão válida, o nó tenta as outras antes de virar folha. Sem sorteio e sem reamostragem, a árvore dá as mesmas previsões da `DecisionTreeRegressor` do scikit-learn (teste número a número). A floresta é comparada com a do scikit-learn pelo erro nas mesmas dobras, porque o sorteio é outro.

### 8.3 Validação

- **Espacial por blocos.** Os blocos da seção 7 são distribuídos em até 10 dobras, do maior para o menor, sempre na dobra mais leve (o algoritmo do `GroupKFold` do scikit-learn; no empate de tamanho vale a ordem do nome do bloco). Amostras do mesmo bloco nunca ficam ao mesmo tempo no treino e no teste.
- **Tamanho do bloco.** O padrão é o maior lado, entre 50, 20, 10, 5, 2, 1, 0,5, 0,2 e 0,1 km, que dê pelo menos 5 blocos sem que um só bloco tenha mais da metade das amostras. O lado usado é informado.
- **Aleatória.** Roda sempre ao lado da espacial, com a mesma quantidade de dobras. A diferença entre as duas mostra o otimismo causado pela vizinhança (Roberts et al., 2017). Quando o erro (RMSE) do modelo que parece melhor na validação aleatória fica 10% ou mais abaixo do erro dele na espacial, o relatório avisa e manda valer o resultado espacial.
- **Coordenadas.** Amostra sem coordenada fica fora da análise, desde que sobrem 30 com coordenada; a quantidade deixada de fora é informada. Se não sobrarem 30, nenhuma sai e a validação espacial fica indisponível.
- **Métricas**, sempre sobre previsões fora da amostra: R², RMSE, MAE e viés (média de previsto − observado).
- Padronização, escolha do λ e treino acontecem só com os dados de treino de cada dobra.

### 8.4 Quando o app recusa

| Situação | Resposta |
|---|---|
| o alvo não é variável medida | `alvo_nao_permitido` |
| nenhuma candidata sobrou | `sem_preditoras` |
| menos de 30 linhas completas | `amostras_insuficientes`: só correlações, e o relatório diz quantas faltam |
| não dá para formar 5 blocos, ou faltam coordenadas | validação espacial `indisponivel`; a aleatória sai marcada como otimista |
| o melhor modelo reduz o RMSE em menos de 5% em relação à média, na validação espacial | `sem_ganho`: nenhum preditor é recomendado |

O limite de 5% é uma convenção deste app para não recomendar um ganho que pode ser acaso. Os números das duas validações aparecem sempre, para quem lê poder julgar.

### 8.5 Importância e incerteza

- **Importância por permutação**, medida nos dados de teste: a variável é embaralhada dentro de cada dobra de teste, as previsões fora da amostra são refeitas e o RMSE é recalculado. A importância é o aumento do RMSE, na média de 5 repetições. Valor perto de zero ou negativo quer dizer que a variável não ajudou. Ela é calculada para o ridge e para a floresta.
- **Intervalo de predição conformal** com os resíduos fora da amostra do melhor modelo: o quantil ⌈(n + 1)(1 − α)⌉ dos resíduos absolutos, com α = 0,1. A cobertura de 90% vale em média, se as amostras futuras forem parecidas com as do banco.
- **Estimativa para amostras sem a medida** (`estimar`): o melhor modelo, treinado com todas as amostras, dá o valor e o intervalo. A amostra que não tem alguma preditora fica sem estimativa. A amostra com alguma preditora fora da faixa vista no treino sai marcada como `fora_da_faixa`. A estimativa do modelo não é análise de laboratório.
- A importância mede o que o modelo usou. Ela não mede efeito causal.
- `relatar` escreve a análise em frases e `resumir` devolve o que vai para o banco (sem o modelo treinado e sem os resíduos).

## 9. Casos de aceite

1. Tabela com 12 amostras, uma coluna com 3 lacunas: a correlação com essa coluna informa n = 9 e sai marcada como amostra pequena.
2. Coluna constante: correlação nula com o motivo `sem_variacao`.
3. Vinte correlações de puro ruído: depois do ajuste, nenhuma fica abaixo de 0,05 no caso de teste.
4. Alvo que depende de uma variável e não das outras: essa variável fica em primeiro na importância dos dois modelos.
5. Amostras em talhões, com o alvo e as covariáveis mudando de talhão para talhão sem relação entre si: a validação aleatória mostra um acerto que a espacial desmente, o relatório diz isso e nenhum preditor é recomendado.
6. Banco com 12 amostras: o app mostra as correlações e recusa a predição, dizendo quantas amostras faltam.

## Referências

- BENJAMINI, Y.; HOCHBERG, Y. Controlling the false discovery rate. *Journal of the Royal Statistical Society B*, v. 57, p. 289-300, 1995.
- BONETT, D. G.; WRIGHT, T. A. Sample size requirements for estimating Pearson, Kendall and Spearman correlations. *Psychometrika*, v. 65, p. 23-28, 2000.
- BREIMAN, L. Random forests. *Machine Learning*, v. 45, p. 5-32, 2001.
- COHEN, J. *Statistical power analysis for the behavioral sciences*. 2. ed. Hillsdale: Lawrence Erlbaum, 1988.
- CLIFF, A. D.; ORD, J. K. *Spatial processes: models and applications*. London: Pion, 1981.
- HOERL, A. E.; KENNARD, R. W. Ridge regression. *Technometrics*, v. 12, p. 55-67, 1970.
- LEI, J. et al. Distribution-free predictive inference for regression. *Journal of the American Statistical Association*, v. 113, p. 1094-1111, 2018.
- ROBERTS, D. R. et al. Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure. *Ecography*, v. 40, p. 913-929, 2017.
