# Fichamento 22 — Predicting good probabilities with supervised learning

NICULESCU-MIZIL, A.; CARUANA, R. Predicting good probabilities with supervised learning. *In*: INTERNATIONAL CONFERENCE ON MACHINE LEARNING, 22., 2005, BONN. **Proceedings** [...]. [*S. l.*]: ACM, 2005. p. 625-632. DOI: https://doi.org/10.1145/1102351.1102430.

- **DOI:** https://doi.org/10.1145/1102351.1102430 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Lido somente o resumo publicado. O texto completo não foi lido.
- **PDF:** Acesso por assinatura. Caminhos legais: Portal de Periódicos da CAPES (acesso CAFe), biblioteca da instituição, comutação bibliográfica (COMUT) ou pedido aos autores.

## Objetivo

Examinar se diferentes algoritmos dão probabilidades confiáveis e como corrigi-las.

## Método

Comparação de algoritmos de aprendizado e de duas correções, a de Platt e a regressão isotônica.

## Resultados

Árvores com reforço empurram as probabilidades para longe de 0 e 1. Modelos que supõem independência fazem o contrário. Corrigidas, as árvores estão entre as melhores.

## Trechos literais

> Models such as Naive Bayes, which make unrealistic independence assumptions, push probabilities toward 0 and 1.

— Resumo

**Tradução:** Modelos como o Naive Bayes, que fazem suposições irreais de independência, empurram as probabilidades para 0 e 1.

**Por que importa:** Explica por que o artigo combina dois modelos com defeitos opostos.

## Limites

Lido só o resumo. Os testes não envolvem solos.

## Onde aparece no artigo 3

- **A3-10** (1 Introduction): A probability is calibrated when, among the cases given 70%, the stated class is right in 70% (Niculescu-Mizil and Caruana, 2005); the same idea is used to assess maps of continuous soil properties (Schmidinger and Heuvelink, 2023).
- **A3-18** (2.5 Class probabilities): Models that assume independence tend to push probabilities towards 0 and 1, and boosted trees tend to push them away from 0 and 1 (Niculescu-Mizil and Caruana, 2005).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
