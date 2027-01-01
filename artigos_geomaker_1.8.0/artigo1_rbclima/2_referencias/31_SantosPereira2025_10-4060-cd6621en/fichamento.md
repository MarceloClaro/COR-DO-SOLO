# Fichamento 31 — Crop evapotranspiration: guidelines for computing crop water requirements

SANTOS PEREIRA, L. *et al.* **Crop evapotranspiration**: guidelines for computing crop water requirements. 2. ed. rev. Rome: FAO, 2025. (FAO Irrigation and Drainage Paper, 56 Rev. 1). DOI: https://doi.org/10.4060/cd6621en.

- **DOI:** https://doi.org/10.4060/cd6621en (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Texto completo guardado nesta pasta. Foram consultados o resumo e as partes de onde saíram os trechos, não a obra inteira de ponta a ponta.
- **PDF:** na pasta, licença CC BY 4.0 (página de créditos do PDF)

## Objetivo

Atualizar as diretrizes da FAO para calcular a necessidade de água das culturas.

## Método

Revisão do Boletim 56, de 1998, com novos coeficientes, dados de satélite e de reanálise e orientações para dados faltantes.

## Resultados

Mantém a equação de Penman-Monteith como método de referência e amplia as orientações para climas secos e para o uso de dados em grade.

## Trechos literais

> Where no wind data are available within the region, a value of 2 m s-1 can be used as a temporary estimate.

— PDF, p. 143 (página impressa 105)

**Tradução:** Onde não há dados de vento na região, pode-se usar o valor de 2 m/s como estimativa provisória.

**Por que importa:** É a alternativa mais simples testada no artigo: trocar o vento da NASA POWER por 2 m/s já reduz o RMSE de 20,2% para 16,6%.

> Imported wind speed data can be used when making monthly estimates of evapotranspiration.

— PDF, p. 142 (página impressa 104)

**Tradução:** Dados de vento importados podem ser usados em estimativas mensais da evapotranspiração.

**Por que importa:** Apoia o uso do vento de estações vizinhas em passo mensal, que é o centro da correção proposta.

> can cause overestimation of ETo by as much as 20 to 30 percent when ignoring the influence of conditioning of the equilibrium boundary layer (EBL) by evaporative cooling

— PDF, p. 88 (página impressa 50)

**Tradução:** pode causar superestimação da ETo de até 20 a 30% quando se ignora a influência do resfriamento evaporativo sobre a camada limite de equilíbrio (EBL)

**Por que importa:** Sustenta a limitação sobre estações em ambiente seco, cuja ET0 também pode sair alta.

## Limites

É um manual de orientação, com regras gerais. O valor de 2 m/s é uma média mundial e não representa todo local.

## Onde aparece no artigo 1

- **A1-01** (Introdução): A Organização das Nações Unidas para a Alimentação e a Agricultura (FAO) recomenda calculá-la pela equação de Penman-Monteith, que exige temperatura, umidade, radiação solar e velocidade do vento (Santos Pereira et al., 2025).
- **A1-16** (2.3. Cálculo da evapotranspiração de referência): A ET0 diária (mm dia−1) foi calculada pela equação de Penman-Monteith da FAO (Santos Pereira et al., 2025):
- **A1-26** (2.6. Validação e análise estatística): As simples trocam o vento da NASA POWER pelo valor de 2 m s−1, que a FAO aceita como estimativa provisória onde falta medida (Santos Pereira et al., 2025, p. 105), ou pela média das outras estações do país ou da região no mesmo mês.
- **A1-36** (3.5. Por que poucas estações bastam): A maior parte do ganho, portanto, vem de trocar o vento da reanálise por um vento medido, mesmo longe dali, como a FAO já orienta para estimativas mensais em locais sem anemômetro (Santos Pereira et al., 2025, p. 104).
- **A1-39** (3.6. Aridez, estação do ano e balanço hídrico): Para o milho na fase de maior consumo, com o coeficiente de cultura ajustado ao vento e à umidade mínima (Santos Pereira et al., 2025), o excesso no Nordeste equivale a 13,8 m³ de água por hectare por dia e cai para 0,3.
- **A1-42** (3.9. Limitações): A conversão do vento de 10 para 2 m supõe vegetação baixa e terreno aberto, e estações em entorno seco podem superestimar a ET0 em 20% a 30% (Santos Pereira et al., 2025, p. 50); o viés da NASA POWER em relação à superfície de referência pode, então, ser maior que o relatado.

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
