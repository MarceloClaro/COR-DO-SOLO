# Fichamento 23 — RefET: ASCE standardized reference evapotranspiration functions

MORTON, C. **RefET**: ASCE standardized reference evapotranspiration functions. Versão 0.5.0. [*S. l.*: *s. n.*], 2026. Programa de computador. Disponível em: https://github.com/WSWUP/RefET. Acesso em: 26 dez. 2026.

- **DOI:** a obra não tem. Endereço oficial: https://github.com/WSWUP/RefET
- **Como foi lida:** Consultadas a descrição oficial do pacote e a própria biblioteca, que foi executada no estudo.
- **PDF:** Programa de computador, sem DOI. Página oficial: https://github.com/WSWUP/RefET
- **Nota:** Obra sem DOI: é um programa. Lidas a descrição do pacote e a parte do código usada na conferência (versão 0.5.0).

## Objetivo

Oferecer funções em Python para calcular a evapotranspiração de referência diária e horária.

## Método

Programa aberto, com testes, que segue a equação padronizada da ASCE de 2005.

## Resultados

Cálculo de ET de referência para grama e alfafa a partir de temperatura, umidade, radiação e vento.

## Trechos literais

> NumPy functions for computing daily and hourly reference ET following the ASCE Standardized Reference Evapotranspiration Equations

— Descrição do programa

**Tradução:** Funções em NumPy para calcular a ET de referência diária e horária segundo as equações padronizadas de evapotranspiração de referência da ASCE

**Por que importa:** É um dos dois programas independentes usados para conferir o cálculo da ET0.

## Limites

Programa, não artigo: não passou por revisão de pares como texto. A constante de Stefan-Boltzmann tem arredondamento diferente do adotado pela FAO.

## Onde aparece no artigo 1

- **A1-17** (2.3. Cálculo da evapotranspiração de referência): A função foi conferida com dois programas independentes, o RefET (Morton, 2026) e o pyfao56 (Thorp, 2022), com diferença máxima de 0,002 mm dia−1.

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
