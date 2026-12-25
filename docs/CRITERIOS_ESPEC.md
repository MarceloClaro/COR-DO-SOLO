# Critérios do SiBCS conferidos na amostra e contraprova da calagem (1.8.0)

Atende ao pedido "faça o mesmo para comprovar a classificação do solo e as correções". A classe do motor vem de frequências e de um
modelo treinado em perfis reais (`CLASSIFICACAO_ESPEC.md`). Esta conferência é outro caminho: lê o que o livro do SiBCS exige de cada
classe e compara com o que esta amostra mostra. Ela **informa e não troca a classe**, porque a medição da seção 4 mostrou que trocar
piora o acerto.

## 1. O que se confere

`dados/criterios_sibcs.json` traz, para as 22 classes do app, os critérios que dependem da cor, das respostas de campo ou do
laboratório, com a página impressa da 6ª edição (Santos et al., 2025), e o que só o perfil mostra (`perfil`). As 35 páginas citadas
foram conferidas com o texto do livro.

| Critério | Limite | Página |
|---|---|---|
| Matiz do B em Latossolos, Argissolos e Nitossolos | 2,5YR ou mais vermelho; 7,5YR ou mais amarelo; entre os dois | 126, 203, 204, 243 |
| B textural | razão da argila B/A acima do limite, mudança abrupta, ou blocos/prismas com cerosidade | 65 |
| Argila pouco ativa (Latossolo) | CTC < 17 cmolc/kg de argila | 69 |
| Argila muito ativa (Luvissolo, Chernossolo) | CTC ≥ 27 cmolc/kg de argila e V ≥ 50% | 123 |
| B nítico | argila ≥ 35%, B/A ≤ 1,5, blocos ou prismas com cerosidade | 71, 72, 123 |
| Contato com a rocha | dentro ou fora de 50 cm | 227, 228 |
| Glei, plânico, sódico, vértico, chernozêmico, orgânico | ver o arquivo | 35, 60, 75, 80, 122, 259 |

## 2. Situação de cada critério (`web/criterios.js`)

- **C1** `atende`, `nao_atende`, `incerto` (no limite) ou `falta` (falta dado), com o que se viu na amostra e a fonte: `foto`,
  `laboratorio`, `campo` ou `estimativa`.
- **C2** A cor é conferida com 400 sorteios do erro de cor desta foto, os mesmos do Monte Carlo do motor. Com 80% ou mais, atende; com
  20% ou menos, não atende; entre os dois, no limite.
- **C3** A atividade da argila divide a CTC (T) do laboratório pela argila. O laboratório mede por dm³ e o SiBCS por kg, então entra uma
  folga de 25%: só é "atende" ou "não atende" quando a faixa toda fica de um lado do limite. Abaixo de 15% de argila, a regra não vale.
- **C4** O alumínio trocável sai de V, T e m: `S = V·T/100` e `Al = m·S/(100 − m)`, a inversão exata de `m = 100·Al/(S + Al)`.
- **C5** Uma classe fica **contradita** só quando algo medido no laboratório ou visto no campo não atende. A cor da foto e a faixa
  provável de argila são apoio.
- **C6** Amostra do horizonte A não serve para critério do B: a situação é `falta`.

## 3. Contraprova da calagem

Só com V, T, m e argila do laboratório. O método do alumínio, cálcio e magnésio trocáveis (Sousa; Lobato, 2004, p. 82-83):

- argila ≥ 15% e Ca + Mg ≥ 2: `NC = 2·Al·f`; com Ca + Mg < 2, `NC = [2·Al + 2 − (Ca + Mg)]·f`; `f = 100/PRNT`;
- argila < 15%: a maior entre `2·Al·f` e `[2 − (Ca + Mg)]·f`.

`Ca + Mg = S − K`. O laudo compara as duas doses, diz a que V cada uma leva e mantém a da saturação por bases, que mira o V pedido pela
cultura. O livro avisa que o método do alumínio leva o V, em média, a 49%, indica calcário a mais com CTC < 4 e a menos com CTC > 12.

## 4. O que a medição mostrou (`ferramentas/conferir_criterios.py`)

Em 5.132 perfis do BDSolos (Embrapa):

- a classe dada por pedólogos deixa de atender a algum critério medido em **17,8%** (Latossolos Vermelhos 7%, Luvissolos 27%,
  Planossolos Háplicos 44%, Nitossolos Háplicos 60%): um horizonte não é o perfil inteiro, e os limites têm exceções no livro;
- as medidas descartam, em média, 11,6 das 22 classes;
- em 2.093 perfis que o método já conhecia, trocar a classe apontada pela primeira sem critério contrariado baixa o acerto de **68,1%
  para 60,9%**: de 365 trocas, 68 acertam e 220 perdem uma classe certa. Nenhum subconjunto de critérios melhorou o acerto de forma
  relevante (o melhor, só a CTC da argila, foi a 68,2%).

Por isso o laudo mostra o critério não atendido como sinal para conferir no perfil, com esses números ao lado.

## 5. Laudo (`web/laudo_criterios.js`) e app (`web/tela_criterios.js`)

- **L1** Subseção "Critérios do SiBCS conferidos nesta amostra", depois da classificação: um quadro com as três classes mais prováveis
  (critério e página, o que se viu, situação) e, em cada uma, o que só o perfil mostra.
- **L2** Texto: o placar da classe mais provável, o critério medido que ela não atende, o peso desse sinal, a primeira classe sem
  critério contrariado e o que falta medir.
- **L3** "Contraprova da calagem" na seção 5, com as duas doses e a explicação da diferença.
- **L4** Uma frase nas considerações finais e uma linha no resumo em texto.
- **A1** No app, "Critérios do SiBCS" dentro do cartão da classificação e a contraprova no cartão da correção, com as mesmas frases.
  Os dois se atualizam quando o laboratório ou o cartão da água mudam.

## 6. Testes

`tests/js/criterios.test.js` (limites dos dois lados), `tests/js/laudo_criterios.test.js` (texto lido do PDF e varredura das frases) e
`tests/js/tela_criterios.test.js`.
