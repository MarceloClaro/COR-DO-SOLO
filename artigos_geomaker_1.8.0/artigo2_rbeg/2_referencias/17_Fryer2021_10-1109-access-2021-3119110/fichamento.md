# Fichamento 17 — Shapley values for feature selection: the good, the bad, and the axioms

FRYER, D.; STRÜMKE, I.; NGUYEN, H. Shapley values for feature selection: the good, the bad, and the axioms. **IEEE Access**, [*S. l.*], v. 9, p. 144352-144360, 2021. DOI: https://doi.org/10.1109/ACCESS.2021.3119110.

- **DOI:** https://doi.org/10.1109/ACCESS.2021.3119110 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo guardado nesta pasta. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** na pasta, licença CC BY-NC-ND 4.0 (registro do arXiv); versão do arXiv (2102.10936v1); a referência é a do artigo publicado
- **Nota:** Foi lida a versão de autor publicada no arXiv (2102.10936, fevereiro de 2021), anterior à da IEEE Access.

## Objetivo

Examinar se o valor de Shapley serve para escolher variáveis em modelos de aprendizado de máquina.

## Método

Análise teórica com contraexemplos simples e simulações.

## Resultados

As propriedades que tornam a partilha justa podem trabalhar contra a escolha de um conjunto de variáveis, em especial quando elas são redundantes.

## Trechos literais

> in feature selection, the high correlation implies that one of the two features is redundant

— PDF, p. 4

**Tradução:** na seleção de variáveis, a correlação alta implica que uma das duas é redundante

**Por que importa:** É o cuidado que levou o artigo a informar também a melhor sequência, e não só a média de Shapley.

## Limites

Trata de modelos em geral. Os exemplos são construídos, não vêm de solos.

## Onde aparece no artigo 2

- **A2-28** (Valor da informação e valor de Shapley): A partilha é justa, mas tem um limite: Fryer, Strümke e Nguyen (2021) mostram que essa média pode enganar quem a usa para escolher um conjunto, porque duas observações redundantes dividem o crédito, embora uma bastasse.

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
