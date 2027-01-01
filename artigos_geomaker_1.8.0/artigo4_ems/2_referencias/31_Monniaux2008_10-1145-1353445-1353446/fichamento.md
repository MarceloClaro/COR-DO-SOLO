# Fichamento 31 — The pitfalls of verifying floating-point computations

MONNIAUX, D. The pitfalls of verifying floating-point computations. **ACM Transactions on Programming Languages and Systems**, [*S. l.*], v. 30, n. 3, p. 12:1-12:41, 2008. DOI: https://doi.org/10.1145/1353445.1353446.

- **DOI:** https://doi.org/10.1145/1353445.1353446 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo em cópia aberta, que não pode ser distribuída aqui. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** Foi lida uma cópia aberta em https://arxiv.org/pdf/cs/0701192. A licença não permite copiar o arquivo para cá.

## Objetivo

Mostrar armadilhas na verificação de cálculos com ponto flutuante.

## Método

Exemplos concretos, com compiladores, bibliotecas e processadores identificados.

## Resultados

O mesmo programa pode dar resultados diferentes conforme o compilador, a biblioteca e o ambiente, e não só conforme o processador.

## Trechos literais

> it is not the hardware platform that matters in itself, but its combination with the software context, including the compiler, libraries, and possible run-time environment

— PDF, p. 3

**Tradução:** não é a plataforma de hardware que importa em si, mas a sua combinação com o contexto de software, incluindo o compilador, as bibliotecas e o possível ambiente de execução

**Por que importa:** Explica por que o cálculo é conferido também no próprio aparelho, e não só no computador de quem desenvolve.

## Limites

Exemplos de 2008, com C e processadores daquele período.

## Onde aparece no artigo 4

- **A4-25** (5.1. What each layer is good for): The gap between what is written and what floating-point arithmetic computes is well known (Goldberg, 1991), depends on compiler and libraries as well as on the processor (Monniaux, 2008), and can be treated formally with libraries for Coq (Boldo and Melquiond, 2011) and, more recently, for Lean (George et al., 2026).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
