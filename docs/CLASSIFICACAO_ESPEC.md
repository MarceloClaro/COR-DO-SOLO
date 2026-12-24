# Classificação do solo medida em perfis reais (motor 2.0)

Especificação da troca das tabelas escritas à mão por tabelas medidas em perfis descritos no campo. Vale para o
app (`web/motor.js`), para o gêmeo em Python (`geomaker_solo/motor.py`) e para o laudo.

## 1. Por que trocar

O motor 1.2 usava faixas de cor, textura e bioma escolhidas a partir da literatura, sem medir o acerto. Medido em
5.390 perfis reais, com o erro de cor de um celular (seção 5), ele acertava pouco e dizia "identificação firme".

| Informação usada | Motor 1.2: classe | 3 primeiras | ordem | Motor 2.0: classe | 3 primeiras | ordem |
|---|---:|---:|---:|---:|---:|---:|
| Foto com papel branco e lugar | 21,9% | 49,9% | 32,6% | 29,7% | 59,2% | 40,2% |
| + textura | 23,7% | 52,2% | 33,2% | 32,7% | 63,3% | 45,0% |
| + argila de cima e de baixo | 28,9% | 53,5% | 40,9% | – | – | – |
| + as sete respostas de campo | não havia | não havia | não havia | 48,2% | 78,1% | 60,6% |

São 23 grupos possíveis; o acaso acertaria 4%. A cor de uma amostra não basta para definir a classe: o SiBCS usa o
perfil inteiro. O app passa a dizer isso com números e a perguntar o que mais aumenta o acerto.

## 2. Dados

- **BDSolos/Redape**: EMBRAPA SOLOS. *Dados morfológicos e analíticos de solos do Brasil*. Versão 2. Brasília, DF:
  Redape, 2026. DOI [10.48432/DDBVFO](https://doi.org/10.48432/DDBVFO). Licença Embrapa CC BY-NC 4.0: atribuição e uso
  **não comercial**. O repositório guarda só contagens, médias e quantis; o arquivo original, com nomes de pessoas,
  fica fora. Uso comercial do app exige autorização da Embrapa.
- 8.923 perfis; 8.426 com classe; **5.390** com cor úmida a 50 cm e classe utilizável, de 199 levantamentos; 5.981
  com cor úmida do horizonte de cima. Sem coordenada, vale o centro do município (4.484 perfis).
- `ferramentas/gerar_referencia_solos.py` lê o CSV e grava `dados/referencia_solos.json` (108 KB) em 45 s.

## 3. Rótulo de cada perfil

- A **ordem** é a do levantamento.
- A **subordem** de Latossolos, Argissolos e Nitossolos é refeita pela regra vigente (SANTOS et al., 2025, p. 125-126,
  203 e 243): matiz que ocupa a maior parte dos primeiros 100 cm do horizonte B; 2,5YR ou mais vermelho = Vermelho;
  7,5YR ou mais amarelo = Amarelo; entre os dois = Vermelho-Amarelo. Muitos levantamentos são anteriores ao SiBCS.
- **Limitação declarada.** Como a cor entra no rótulo e na entrada, o acerto da subordem é em parte construído. Por
  isso o número principal é o da ordem, e o acerto com a subordem escrita no levantamento também é medido: 25,9%
  (foto), 28,3% (+ textura) e 43,1% (tudo), contra 29,7%, 32,7% e 48,2%.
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
- **Pesos** ajustados por máxima verossimilhança escondendo ao acaso metade das evidências. Só o peso da cor depende
  do erro de cor; a tabela vai de 1,09 (cor lida na carta) a 0,34 (erro 9,0) e o app interpola em linha reta.
- `outras` participa da conta e aparece como `fora_lista`; as probabilidades das 22 classes somam 1 − `fora_lista`.

Um modelo de árvores com reforço (gradiente) ficou de 1 a 3 pontos acima; a conta aberta foi preferida porque cada
fator pode ser mostrado e conferido no laudo.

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
  89% a 92%. Com `conformal.json` calibrado por amostras confirmadas do próprio usuário, vale o corte dele.
- **Confiança**: probabilidade da primeira classe, que é calibrada (erro médio de calibração de 2 a 4 pontos). Baixa
  abaixo de 0,45 (acerto medido de 27% a 34%), moderada de 0,45 a 0,70 (53% a 57%) e alta a partir de 0,70 (75%).
  Classe pouco estável no Monte Carlo (menos de 50% das simulações) nunca passa de baixa.
- `desempenho`: acerto medido em perfis reais com as mesmas evidências e, para cada pergunta em aberto, quantos pontos
  ela acrescenta. O app mostra a mais útil primeiro.

## 7. Composição, química e culturas

- Faixas de argila, silte, matéria orgânica, pH, T, V% e m% saem dos quantis medidos por classe (P10, P50 e P90 da
  mistura das classes, ponderada pela probabilidade), no lugar das "faixas típicas de literatura". Contraprova: o valor
  do laboratório caiu dentro da faixa em 82% (argila, silte, T e V%), 85% (pH), 86% (matéria orgânica) e 93% (m%) dos
  perfis deixados de fora; o esperado é 80%.
- Drenagem, profundidade, textura de cima e fertilidade de cada classe passam a ser a mediana medida. Mudaram, entre
  outras: Latossolo Vermelho-Amarelo é argiloso em cima (não médio) e Argissolos são profundos (não médios).
- A aptidão de cada cultura deixa de olhar só a classe mais provável: soma as chances de cada limitação em todas as
  classes. O que foi observado no campo vale no lugar do típico. O resultado traz o nível mediano, a chance de aptidão
  média ou alta e a chance de cada motivo.

## 8. Critérios de aceite

1. JS e Python dão as mesmas probabilidades (diferença ≤ 1e-9 na pontuação; ≤ 1e-6 na análise completa).
2. As probabilidades das classes mais `fora_lista` somam 1; nenhuma é negativa.
3. A pontuação do app repete a conta do gerador para perfis de exemplo refeitos por um terceiro caminho no teste.
4. Informar uma evidência que aparece em proporções iguais em todas as classes não muda o resultado.
5. Cor vermelha em lugar de Latossolos favorece LV; areia clara, RQ; cor cinza, pouca drenagem, GX (casos típicos).
6. O conjunto contém a primeira classe, diminui ou fica igual quando o corte sobe e nunca vem com texto de certeza.
7. `composicao` e `quimica` têm min ≤ est ≤ max; argila respeita a textura informada; areia + silte + argila = 100.
8. Umedecer nunca clareia, secar nunca escurece, e o matiz não muda.
9. Cada classe de `solos_sibcs.json` tem os atributos iguais à mediana medida.
10. Nenhum texto do app ou do laudo afirma identificação firme ou definitiva.

## 9. Limites que o app declara

- A avaliação usou a argila do laboratório e descrições de pedólogos; a textura ao tato e as respostas de quem não é da
  área erram mais.
- Os perfis não são amostra aleatória do Brasil: há mais Mata Atlântica e Amazônia que Pampa (80 perfis) e Pantanal (55).
- O erro da câmera foi simulado; a validação com fotos de celular e classe confirmada continua dependendo do metatreino
  (`docs/COLETA_E_METATREINO.md`).
