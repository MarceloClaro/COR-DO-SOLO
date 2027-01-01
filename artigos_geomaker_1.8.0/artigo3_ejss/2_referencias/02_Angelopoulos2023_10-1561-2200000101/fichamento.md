# Fichamento 02 — Conformal prediction: a gentle introduction

ANGELOPOULOS, A. N.; BATES, S. Conformal prediction: a gentle introduction. **Foundations and Trends® in Machine Learning**, [*S. l.*], v. 16, n. 4, p. 494-591, 2023. DOI: https://doi.org/10.1561/2200000101.

- **DOI:** https://doi.org/10.1561/2200000101 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo em cópia aberta, que não pode ser distribuída aqui. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** Foi lida uma cópia aberta em https://arxiv.org/pdf/2107.07511. A licença não permite copiar o arquivo para cá.
- **Nota:** Foi lida a versão de autor; a publicada saiu em Foundations and Trends in Machine Learning.

## Objetivo

Explicar a previsão conforme, que transforma a saída de um modelo em um conjunto com garantia de acerto.

## Método

Texto didático, com teoria, exemplos e código.

## Resultados

O conjunto contém a resposta certa na proporção escolhida, por exemplo 90%, em média, sem supor uma distribuição para os dados.

## Trechos literais

> indeed, in the most general case, conditional coverage is impossible to achieve

— PDF, p. 13

**Tradução:** de fato, no caso mais geral, a cobertura condicional é impossível de alcançar

**Por que importa:** É a limitação que o artigo repete ao leitor: os 90% valem em média, não para cada perfil.

## Limites

A garantia supõe que os casos novos se parecem com os de calibração, o que um levantamento de solos nem sempre cumpre.

## Onde aparece no artigo 3

- **A3-11** (1 Introduction): Conformal prediction goes further and turns probabilities into a set of classes that contains the true one with a chosen frequency (Angelopoulos and Bates, 2023).
- **A3-20** (2.6 Prediction sets): Conformal prediction (Angelopoulos and Bates, 2023) turns the probabilities into sets.
- **A3-21** (2.6 Prediction sets): In the last, the threshold of class k comes only from the profiles of class k, which seeks 90% for every class and not only on average (Angelopoulos and Bates, 2023, p. 17).
- **A3-33** (4.3 From a name to an honest shortlist): None of them gives 90% for each individual profile, which is impossible in general (Angelopoulos and Bates, 2023, p. 13).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
