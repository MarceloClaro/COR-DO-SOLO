# Fichamento 16 — A Lean proof of the telescoping catchment water balance and its runoff bound

HART, J. D. A Lean proof of the telescoping catchment water balance and its runoff bound. **Zenodo**, [*S. l.*], 2026. DOI: https://doi.org/10.5281/zenodo.25178645.

- **DOI:** https://doi.org/10.5281/zenodo.25178645 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo guardado nesta pasta. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** na pasta, licença CC BY 4.0 (registro do Zenodo)

## Objetivo

Provar em Lean o balanço de água de uma bacia e os seus limites.

## Método

Demonstração formal, com a biblioteca Mathlib, de um enunciado fixado antes da prova.

## Resultados

O programa confere que a variação do armazenamento é a soma dos fluxos e que, sob certas condições, o escoamento não passa da chuva. São resultados clássicos, não teoremas novos.

## Trechos literais

> The balance is an accounting identity: it estimates no term, and it describes a real catchment only if the catchment is a closed control volume

— Resumo

**Tradução:** O balanço é uma identidade contábil: não estima nenhum termo e só descreve uma bacia real se ela for um volume de controle fechado

**Por que importa:** Mostra que o uso de Lean chegou à hidrologia no mesmo mês e com o mesmo alcance limitado que o artigo reconhece.

## Limites

Documento de trabalho sem revisão por pares, como o próprio texto avisa. Trata de um enunciado geral, sem dados de bacia.

## Onde aparece no artigo 4

- **A4-12** (1. Introduction): In December 2026, proofs in Lean, a proof assistant, reached the catchment water balance (Hart, 2026) and stormwater methods (Pudur Vrushailapathi, 2026).
- **A4-27** (5.1. What each layer is good for): The recent proofs in hydrology have the same scope: the catchment balance, for example, is proved as an accounting identity for a closed control volume (Hart, 2026).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
