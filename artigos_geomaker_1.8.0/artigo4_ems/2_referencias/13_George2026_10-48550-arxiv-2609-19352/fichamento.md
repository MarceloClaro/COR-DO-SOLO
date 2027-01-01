# Fichamento 13 — FloatLib: verified floating-point arithmetic and numerical computation in Lean

GEORGE, R. J.; ADKISSON, W.; ANANDKUMAR, A. FloatLib: verified floating-point arithmetic and numerical computation in Lean. **arXiv**, [*S. l.*], 2026. DOI: https://doi.org/10.48550/arXiv.2609.19352.

- **DOI:** https://doi.org/10.48550/arXiv.2609.19352 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo guardado nesta pasta. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** na pasta, licença CC BY 4.0 (registro do arXiv); segunda versão no arXiv (4 dez. 2026)
- **Nota:** Foi lida a segunda versão no arXiv, de 4 de dezembro de 2026.

## Objetivo

Oferecer, em Lean 4, aritmética de ponto flutuante verificada e executável.

## Método

Biblioteca FloatLib, com vários formatos numéricos, implementações provadas equivalentes a uma referência e ferramentas para limites de erro.

## Resultados

A biblioteca cobre os formatos usuais e funções especiais, com garantias de arredondamento e de erro.

## Trechos literais

> Certified implementations for compiled execution and kernel reduction are proved equivalent to a common reference specification.

— PDF, p. 1

**Tradução:** As implementações certificadas, para execução compilada e para redução no núcleo, são provadas equivalentes a uma especificação de referência comum.

**Por que importa:** Indica o caminho para, no futuro, provar também o arredondamento das contas do aplicativo.

## Limites

Trabalho recente, em arquivo de pré-publicação. O funcionamento da biblioteca não foi avaliado aqui.

## Onde aparece no artigo 4

- **A4-25** (5.1. What each layer is good for): The gap between what is written and what floating-point arithmetic computes is well known (Goldberg, 1991), depends on compiler and libraries as well as on the processor (Monniaux, 2008), and can be treated formally with libraries for Coq (Boldo and Melquiond, 2011) and, more recently, for Lean (George et al., 2026).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
