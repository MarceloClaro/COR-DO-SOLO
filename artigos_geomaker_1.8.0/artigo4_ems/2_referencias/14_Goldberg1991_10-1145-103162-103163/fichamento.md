# Fichamento 14 — What every computer scientist should know about floating-point arithmetic

GOLDBERG, D. What every computer scientist should know about floating-point arithmetic. **ACM Computing Surveys**, [*S. l.*], v. 23, n. 1, p. 5-48, 1991. DOI: https://doi.org/10.1145/103162.103163.

- **DOI:** https://doi.org/10.1145/103162.103163 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Lido somente o resumo publicado. O texto completo não foi lido.
- **PDF:** Acesso por assinatura. Caminhos legais: Portal de Periódicos da CAPES (acesso CAFe), biblioteca da instituição, comutação bibliográfica (COMUT) ou pedido aos autores.

## Objetivo

Ensinar o que é preciso saber sobre números de ponto flutuante.

## Método

Tutorial que vai do erro de arredondamento ao padrão IEEE e ao projeto de sistemas.

## Resultados

Mostra que quase todo computador faz contas com arredondamento e que isso afeta quem projeta linguagens e programas.

## Trechos literais

> Floating-point arithmetic is considered as esoteric subject by many people. This is rather surprising, because floating-point is ubiquitous in computer systems

— Resumo

**Tradução:** A aritmética de ponto flutuante é vista por muita gente como assunto esotérico. Isso é bem surpreendente, porque ela está em toda parte nos sistemas de computação

**Por que importa:** Dá a base para explicar o erro real do aplicativo, em que uma soma igual a 15 foi calculada como 14,999999999999998.

## Limites

Lido só o resumo. O texto completo é longo e técnico.

## Onde aparece no artigo 4

- **A4-25** (5.1. What each layer is good for): The gap between what is written and what floating-point arithmetic computes is well known (Goldberg, 1991), depends on compiler and libraries as well as on the processor (Monniaux, 2008), and can be treated formally with libraries for Coq (Boldo and Melquiond, 2011) and, more recently, for Lean (George et al., 2026).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
