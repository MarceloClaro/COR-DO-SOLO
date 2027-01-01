# Fichamento 38 — pyfao56: FAO-56 evapotranspiration in Python

THORP, K. R. pyfao56: FAO-56 evapotranspiration in Python. **SoftwareX**, [*S. l.*], v. 19, 101208, 2022. DOI: https://doi.org/10.1016/j.softx.2022.101208.

- **DOI:** https://doi.org/10.1016/j.softx.2022.101208 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Lido somente o resumo publicado. O texto completo não foi lido.
- **PDF:** Acesso aberto, mas o sítio não aceita cópia automática. Abra o DOI, baixe o PDF e salve nesta pasta com o nome artigo.pdf. Licença: CC BY.

## Objetivo

Apresentar o pyfao56, programa em Python que calcula a evapotranspiração pela metodologia da FAO-56.

## Método

Implementação da equação padronizada da ASCE e do coeficiente de cultura dual da FAO, criada para pesquisa de irrigação no Arizona.

## Resultados

Programa modular, aberto e aplicável a estudos de manejo de irrigação em outros lugares.

## Trechos literais

> The pyfao56 software package is a Python-based implementation of (1) the American Society of Civil Engineers (ASCE) Standardized Reference Evapotranspiration Equation and (2) the Food and Agricultural Organization of the United Nations (FAO) Irrigation and Drainage Paper No. 56 (FAO-56) dual crop coefficient methodology.

— Resumo

**Tradução:** O pacote pyfao56 é uma implementação em Python (1) da equação padronizada de evapotranspiração de referência da ASCE e (2) da metodologia de coeficiente de cultura dual do Boletim 56 da FAO.

**Por que importa:** É o segundo programa independente usado para conferir o cálculo da ET0.

## Limites

Lido o resumo e usado o programa (versão 1.4.3). O resumo não traz números de validação.

## Onde aparece no artigo 1

- **A1-17** (2.3. Cálculo da evapotranspiração de referência): A função foi conferida com dois programas independentes, o RefET (Morton, 2026) e o pyfao56 (Thorp, 2022), com diferença máxima de 0,002 mm dia−1.

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
