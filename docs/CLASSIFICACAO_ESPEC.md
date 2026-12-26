# Classificação do solo medida em perfis reais (motor 2.1)

Especificação da troca das tabelas escritas à mão por tabelas medidas em perfis descritos no campo. Vale para o
app (`web/motor.js`), para o gêmeo em Python (`geomaker_solo/motor.py`) e para o laudo.

## 1. Por que trocar

O motor 1.2 usava faixas de cor, textura e bioma escolhidas a partir da literatura, sem medir o acerto. Medido em
5.390 perfis reais, com o erro de cor de um celular (seção 5), ele acertava pouco e dizia "identificação firme". O motor
2.0 trocou as faixas por frequências medidas (seção 4) e o 2.1 juntou a elas um modelo treinado (seção 4a).

| Informação usada | Medida | Motor 1.2 | Motor 2.0 | Motor 2.1 |
|---|---|---:|---:|---:|
| Foto com papel branco e lugar | classe | 21,9% | 29,7% | 31,3% |
| | entre as 3 primeiras | 49,9% | 59,2% | 60,6% |
| | ordem | 32,6% | 40,2% | 41,2% |
| + textura | classe | 23,7% | 32,7% | 33,2% |
| | entre as 3 primeiras | 52,2% | 63,3% | 64,5% |
| | ordem | 33,2% | 45,0% | 45,5% |
| + as sete respostas de campo | classe | não havia | 48,2% | 50,1% |
| | entre as 3 primeiras | não havia | 78,1% | 80,1% |
| | ordem | não havia | 60,6% | 63,2% |

São 23 grupos possíveis; o acaso acertaria 4%. A cor de uma amostra não basta para definir a classe: o SiBCS usa o
perfil inteiro. O app passa a dizer isso com números e a perguntar o que mais aumenta o acerto.

## 2. Dados

- **BDSolos/Redape**: EMBRAPA SOLOS. *Dados morfológicos e analíticos de solos do Brasil*. Versão 2. Brasília, DF:
  Redape, 2026. DOI [10.48432/DDBVFO](https://doi.org/10.48432/DDBVFO). Licença Embrapa CC BY-NC 4.0: atribuição e uso
  **não comercial**. O repositório guarda só contagens, médias e quantis; o arquivo original, com nomes de pessoas,
  fica fora. Uso comercial do app exige autorização da Embrapa.
- 8.923 perfis; 8.426 com classe; **5.390** com cor úmida a 50 cm e classe utilizável, de 199 levantamentos; 5.981
  com cor úmida do horizonte de cima. Sem coordenada, vale o centro do município (4.484 perfis).
- `ferramentas/gerar_referencia_solos.py` lê o CSV, treina o modelo da seção 4a e grava `dados/referencia_solos.json`
  (113 KB), `dados/modelo_solos.json` (131 KB) e os casos de teste em 5 a 6 minutos, em quatro processos. O treino usa uma
  linha de execução e semente fixa: repetir dá os mesmos arquivos.

## 3. Rótulo de cada perfil

- A **ordem** é a do levantamento.
- A **subordem** de Latossolos, Argissolos e Nitossolos é refeita pela regra vigente (SANTOS et al., 2025, p. 125-126,
  203 e 243): matiz que ocupa a maior parte dos primeiros 100 cm do horizonte B; 2,5YR ou mais vermelho = Vermelho;
  7,5YR ou mais amarelo = Amarelo; entre os dois = Vermelho-Amarelo. Muitos levantamentos são anteriores ao SiBCS.
- **Limitação declarada.** Como a cor entra no rótulo e na entrada, o acerto da subordem é em parte construído. Por
  isso o número principal é o da ordem, e o acerto com a subordem escrita no levantamento também é medido: 26,5%
  (foto), 28,2% (+ textura) e 44,2% (tudo), contra 31,3%, 33,2% e 50,1%.
- Uma amostra a 50 cm dá a mesma subordem do B inteiro em 93% dos Latossolos, 91% dos Argissolos e 95% dos Nitossolos.
- 22 classes mais "outras" (258 perfis: Cambissolos Húmicos e Flúvicos, Gleissolos Melânicos, Latossolos Brunos…).
  Entram quatro classes que faltavam no app: Neossolo Flúvico (RY), Neossolo Regolítico (RR), Planossolo Nátrico (SN)
  e Nitossolo Háplico (NX). A cobertura sobe de 87% para 95% dos perfis.

## 4. Conta

Para cada classe *k*:

```
ponto(k) = P(cor | k)^w_cor · P(k | lugar)^w_lugar · Π P(evidência | k)^w_evidência
P(k)     = ponto(k) / Σ ponto
```

- **Cor**: média de núcleos gaussianos sobre as cores Munsell medidas da classe (desvios 1,6 no matiz, 0,6 no valor e
  1,0 no croma), suavizada com 5 perfis da distribuição geral. O matiz pesa menos quando o croma é menor que 2. Com
  vários grupos de cor na foto, soma-se cada um pela área.
- **Lugar**: frequência das classes nas células de 1° em volta (núcleo de 0,8°), suavizada com 20 perfis do bioma, e
  esta com 30 perfis do país. Sem coordenada, vale o bioma; sem bioma, o país.
- **Evidências de campo**, todas opcionais: textura, relação de argila entre baixo e cima, profundidade até a rocha,
  drenagem, estrutura do torrão, cerosidade e relevo. Mosqueado entra quando a foto o mostra. Tabelas classe × nível
  suavizadas com 5 perfis da distribuição geral. O que não foi informado não entra na conta.
- **Textura**: vale a do tato. Sem ela, a classe sai da argila medida no horizonte da foto, mesmo sem a do outro horizonte:
  menos de 15% é arenosa, de 15% a menos de 35% média, de 35% a menos de 60% argilosa e, daí em diante, muito argilosa.
  `entrada.textura_origem` diz de onde ela veio (`tato` ou `argila`). Com a argila dos dois horizontes entra também a relação
  entre baixo e cima.
- **Pesos** ajustados por máxima verossimilhança escondendo ao acaso metade das evidências. Só o peso da cor depende
  do erro de cor; a tabela vai de 1,09 (cor lida na carta) a 0,34 (erro 9,0) e o app interpola em linha reta.
- `outras` participa da conta e aparece como `fora_lista`; as probabilidades das 22 classes somam 1 − `fora_lista`.

## 4a. Modelo treinado (motor 2.1)

A conta da seção 4 trata as informações como independentes. Um modelo de árvores aprende o que ela não vê, como a
drenagem ruim pesar de um jeito no relevo plano e de outro na encosta. O app usa os dois juntos. A comparação que levou
a isso, com as variantes testadas, está em `ml_pipeline/PIPELINE.md` (problema 2).

- **Modelo**: árvores de decisão com reforço de gradiente (FRIEDMAN, 2001), do scikit-learn (PEDREGOSA et al., 2011):
  110 árvores por classe, até 8 folhas, passo de 0,06, ao menos 40 perfis por folha.
- **Entradas**, nesta ordem: matiz, valor e croma da cor úmida; erro de cor total; horizonte B (1) ou A (0); latitude;
  longitude; bioma; e os níveis de textura, gradiente, profundidade, drenagem, estrutura, cerosidade e relevo. O que não
  foi informado fica vazio: cada nó diz para que lado vai o dado que falta. Nada é preenchido.
- **Treino**: os perfis dos dois horizontes, três vezes: com todas as respostas, com metade delas escondida e com quase
  todas escondidas. Cada linha tem um erro de cor sorteado entre 2,35 e 9. Todos os perfis pesam igual: dar mais peso às
  classes raras fazia a chance delas passar da frequência real (desvio médio de 6,4 pontos, contra 2,8 sem peso).
- **Classe com menos de 30 perfis** (Vertissolo Háplico, 17) fica fora do modelo.
- **Vários grupos de cor na foto**: a chance do modelo é a média das chances de cada cor, pesada pela área.
- **Mistura**: para as classes do modelo, a chance final é a média geométrica das duas (GENEST; ZIDEK, 1986), refeita
  para que a soma dessas classes não mude. A classe de fora guarda a chance das frequências:

```
P(k) = C · raiz( Pf(k) · Pm(k) )      k no modelo;  C = Σ Pf(j) / Σ raiz(Pf(j) · Pm(j)), j no modelo
P(k) = Pf(k)                          k fora do modelo
```

  `Pf` é a chance da seção 4 (frequências) e `Pm` a do modelo treinado. O resultado traz as duas e `C` em
  `conta.modelo`, e o laudo as imprime, para que a chance possa ser refeita à mão.
- **Arquivo** `dados/modelo_solos.json`, até 300 kB, lido em JavaScript e em Python sem biblioteca. Cada nó ocupa 3
  bytes: informação testada (e o lado do dado que falta), corte e os dois filhos; cada folha, 16 bits.
- **Medida sem viés**: o acerto, o corte do conjunto de 90% e a cobertura das faixas são da mistura, com o modelo
  treinado dez vezes, sempre sem os levantamentos em que é testado. As tabelas guardam também o acerto só das
  frequências (`sem_modelo`), igual ao do motor 2.0, para o laudo mostrar o ganho.
- **Desvio** (`desvio`): metade da soma, nas 23 classes, da diferença entre a chance média e a frequência real, em
  pontos percentuais. A mistura fica em 2,8 em média e as frequências sozinhas em 5,0.
- **O que muda pouco**: só com a foto, o ganho é de 1 a 2 pontos. **O que piora**: seis classes raras perdem de 2 a 8
  pontos na primeira posição com todas as respostas (o Planossolo Nátrico vai de 60% para 54% e o Espodossolo de 69% para
  62%), mas seguem no conjunto de 90% quase com a mesma frequência. O Nitossolo Háplico entra menos no conjunto: de 45%
  para 30%.

Referências: FRIEDMAN, J. H. Greedy function approximation: a gradient boosting machine. *The Annals of Statistics*, v. 29,
n. 5, p. 1189-1232, 2001, https://doi.org/10.1214/aos/1013203451. PEDREGOSA, F. et al. Scikit-learn: machine learning in
Python. *Journal of Machine Learning Research*, v. 12, p. 2825-2830, 2011, https://jmlr.org/papers/v12/pedregosa11a.html.
GENEST, C.; ZIDEK, J. V. Combining probability distributions: a critique and an annotated bibliography. *Statistical
Science*, v. 1, n. 1, p. 114-135, 1986, https://doi.org/10.1214/ss/1177013825.

## 5. Erro de cor

`erro_cor.total = raiz(câmera² + conversão²)`, em desvio por canal CIELAB. A câmera vale 4,0 com papel branco, 7,5 sem
papel e o erro medido do aparelho, nunca abaixo de 2,35, depois da calibração (`docs/CALIBRACAO_ESPEC.md`). Amostra
seca soma 3,0 pela conversão para a cor úmida: nos 786 perfis com as duas leituras, a cor seca convertida informa tanto
quanto a cor úmida lida com erro de 5,0.

**Seco e úmido.** A regra antiga (valor −1 a −2 e croma +0,5) errava o sentido do croma. A nova é uma regressão em 4.805
horizontes com as duas leituras na carta: ao umedecer, o valor cai (1,4 nos arenosos a 0,6 nos muito argilosos) e o
croma cai pouco. O matiz não muda. Erro médio fora da amostra: 0,49 de valor e 0,76 de croma (antes 0,66 e 1,05).

## 6. Conjunto de classes e confiança

- **Conjunto**: entram as classes com P ≥ corte. O corte é o quantil de 10% da probabilidade dada à classe certa,
  medido para cada combinação de evidências, horizonte, lugar e erro de cor (predição conformal; ANGELOPOULOS; BATES,
  2023). Entre dois erros da tabela vale o menor corte. Cobertura medida em metades independentes dos levantamentos:
  87% a 93%. Com `conformal.json` calibrado por amostras confirmadas do próprio usuário, vale o corte dele.
- **Confiança**: probabilidade da primeira classe, que é calibrada (erro médio de calibração de 2 a 4 pontos). Baixa
  abaixo de 0,45 (acerto medido de 22% a 38%), moderada de 0,45 a 0,70 (47% a 63%) e alta a partir de 0,70 (76% a 79%
  com todas as respostas; só com a foto quase nunca acontece).
  Classe pouco estável no Monte Carlo (menos de 50% das simulações) nunca passa de baixa.
- `desempenho`: acerto medido em perfis reais com as mesmas evidências e, em `proximas`, o acerto que se teria com cada
  pergunta em aberto. O app mostra a mais útil primeiro; no empate, vale a ordem da lista `evidencias` de
  `dados/referencia_solos.json`. As perguntas, o modo de responder e os níveis estão em `perguntas`, de
  `dados/solos_sibcs.json`, e servem ao app, ao laudo e à validação das respostas: código que não está ali é tratado
  como não informado.

## 7. Composição, química e culturas

- Faixas de argila, silte, matéria orgânica, pH, T, V% e m% saem dos quantis medidos por classe (P10, P50 e P90 da
  mistura das classes, ponderada pela probabilidade), no lugar das "faixas típicas de literatura". Contraprova: o valor
  do laboratório caiu dentro da faixa em 81% a 82% (argila, silte, T e V%), 84% (pH), 86% (matéria orgânica) e 93% (m%) dos
  perfis deixados de fora; o esperado é 80%.
- Drenagem, profundidade, textura de cima e fertilidade de cada classe passam a ser a mediana medida. Mudaram, entre
  outras: Latossolo Vermelho-Amarelo é argiloso em cima (não médio) e Argissolos são profundos (não médios).
- A **fertilidade** típica vem da saturação por bases (V) dos perfis da classe: alta quando três em cada quatro perfis têm V de
  50% ou mais (P25 ≥ 50%), baixa quando mais da metade fica abaixo de 50% (mediana < 50%) e média nos outros casos.
- A aptidão de cada cultura deixa de olhar só a classe mais provável: soma as chances de cada limitação em todas as
  classes. O que foi observado no campo vale no lugar do típico. O resultado traz o nível mediano, a chance de aptidão
  média ou alta e a chance de cada motivo.

## 7a. Conferência com o livro do SiBCS

A classe sai de frequências e de um modelo, e não dos critérios escritos. Por isso o laudo e o app fazem uma segunda leitura: o que o
livro exige das três classes mais prováveis, o que esta amostra mostra e o que falta medir. A regra completa está em
`docs/CRITERIOS_ESPEC.md`. Ela **informa e não troca a classe**: trocar pela primeira sem critério contrariado baixaria o acerto de
68,1% para 60,7%.

## 8. Critérios de aceite

1. JS e Python dão as mesmas probabilidades (diferença ≤ 1e-9 na pontuação; ≤ 1e-6 na análise completa). O que é comparado com um
   limite ou posto em ordem é arredondado antes a 9 casas (matiz, valor e croma da ficha; nota das culturas): a média de quatro fichas
   de valor 3 dava 3,0000000000000004, e isso bastava para o app e o Python escolherem lados diferentes.
2. As probabilidades das classes mais `fora_lista` somam 1; nenhuma é negativa.
3. A pontuação do app repete a conta do gerador para perfis de exemplo refeitos por um terceiro caminho no teste.
4. Informar uma evidência que aparece em proporções iguais em todas as classes não muda o resultado.
5. Cor vermelha em lugar de Latossolos favorece LV; areia clara, RQ; cor cinza, pouca drenagem, GX (casos típicos). Com cor
   cinza-esverdeada, má drenagem e relevo plano, o GX sai em primeiro em mais de 85% do país (um ponto por grau) e entre os
   três primeiros em mais de 92%.
6. O conjunto contém a primeira classe, diminui ou fica igual quando o corte sobe e nunca vem com texto de certeza.
7. `composicao` e `quimica` têm min ≤ est ≤ max; argila respeita a textura informada; areia + silte + argila = 100.
8. Umedecer nunca clareia, secar nunca escurece, e o matiz não muda.
9. Cada classe de `solos_sibcs.json` tem a drenagem, a profundidade e a textura iguais à mediana medida e a fertilidade pela regra
   da seção 7.
10. Nenhum texto do app ou do laudo afirma identificação firme ou definitiva.
11. As árvores lidas do arquivo dão as chances do scikit-learn em 400 entradas sorteadas, com dados em falta (diferença
    máxima de 0,001; medida, 0,00005), e o app monta a mesma linha de entrada que o treino usou.
12. O modelo e as tabelas medidas são do mesmo treino (`modelo_sha256`).
13. Em todos os erros de cor, horizontes e situações medidas, a mistura não piora a perda logarítmica das frequências, a
    cobertura do conjunto fica entre 87% e 94% e o desvio não aumenta.
14. A mistura soma 1 com `fora_lista`, a classe fora do modelo guarda a chance das frequências e o laudo permite refazer a
    chance à mão.

## 9. Limites que o app declara

- A avaliação usou a argila do laboratório e descrições de pedólogos; a textura ao tato e as respostas de quem não é da
  área erram mais.
- Os perfis não são amostra aleatória do Brasil: há mais Mata Atlântica e Amazônia que Pampa (80 perfis) e Pantanal (55).
- O erro da câmera foi simulado; a validação com fotos de celular e classe confirmada continua dependendo do metatreino
  (`docs/COLETA_E_METATREINO.md`).
