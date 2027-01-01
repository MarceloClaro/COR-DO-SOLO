# Fichamento 17 — Falsify your software: validating scientific code with property-based testing

HATFIELD-DODDS, Z. Falsify your software: validating scientific code with property-based testing. *In*: PYTHON IN SCIENCE CONFERENCE, 19., 2020. **Proceedings** [...]. [*S. l.*]: SciPy, 2020. p. 162-165. DOI: https://doi.org/10.25080/Majora-342d178e-016.

- **DOI:** https://doi.org/10.25080/Majora-342d178e-016 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo guardado nesta pasta. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** na pasta, licença CC BY (primeira página do PDF)

## Objetivo

Propor testes baseados em propriedades para programas científicos.

## Método

Artigo de congresso que apresenta quatro categorias de propriedades úteis em ciência, com exemplos na ferramenta Hypothesis.

## Resultados

Descrever o que deve ser sempre verdade permite que a ferramenta procure sozinha o contraexemplo. O texto mostra erros achados assim no NumPy e no Astropy.

## Trechos literais

> such tests are often easier to work with and routinely find serious bugs that all other techniques have missed

— PDF, p. 1

**Tradução:** esses testes costumam ser mais fáceis de usar e encontram com frequência erros graves que todas as outras técnicas deixaram passar

**Por que importa:** Aponta uma técnica que alcançaria os valores raros que faltaram nos testes do aplicativo.

## Limites

Texto curto, de defesa da técnica. Não traz comparação controlada com outras.

## Onde aparece no artigo 4

- **A4-31** (5.3. Better cases before another layer): It also shows the limit of cases chosen by hand: random inputs did better than chosen ones in half of the functions studied by Gray and Kelly (2010), and tests that generate their own inputs from stated properties are a practical way to reach unusual values (Hatfield-Dodds, 2020).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
