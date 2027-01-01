# Fichamento 02 — ETo-Brazil: a daily gridded reference evapotranspiration data set for Brazil (2000–2018)

ALTHOFF, D. *et al.* ETo-Brazil: a daily gridded reference evapotranspiration data set for Brazil (2000-2018). **Water Resources Research**, Washington, DC, v. 56, n. 7, e2020WR027562, 2020. DOI: https://doi.org/10.1029/2020WR027562.

- **DOI:** https://doi.org/10.1029/2020WR027562 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Lido somente o resumo publicado. O texto completo não foi lido.
- **PDF:** Acesso aberto, mas o sítio não aceita cópia automática. Abra o DOI, baixe o PDF e salve nesta pasta com o nome artigo.pdf. Licença: CC BY.

## Objetivo

Criar uma grade diária de evapotranspiração de referência para o Brasil, de 2000 a 2018, no período e na malha da chuva por satélite do GPM.

## Método

ET0 de 849 estações, modelada com aprendizado de máquina a partir do GPM, das médias mensais do WorldClim e de duas variáveis derivadas. O algoritmo Cubist foi escolhido pelo equilíbrio entre desempenho e custo.

## Resultados

RMSE de 0,65 mm por dia, 16% menor que o da grade brasileira anterior, feita por interpolação.

## Trechos literais

> The developed data set presented root mean square error of 0.65 mm day−1, or 16% lower than previous ETo data set developed for Brazil using interpolation techniques.

— Resumo

**Tradução:** O conjunto de dados desenvolvido apresentou raiz do erro quadrático médio de 0,65 mm por dia, 16% menor que a do conjunto anterior de ETo do Brasil, feito por interpolação.

**Por que importa:** Dá uma referência de erro diário para situar o 0,66 mm por dia obtido no artigo com a correção por vizinhas.

## Limites

Período encerrado em 2018. As variáveis de entrada não incluem vento, radiação nem umidade medidos no dia.

## Onde aparece no artigo 1

- **A1-41** (3.7. Outro período, outra rede e outras escalas de tempo): Na escala diária, passa de 1,02 para 0,66 mm dia−1, valor próximo do 0,65 mm dia−1 que Althoff et al. (2020) obtiveram com aprendizado de máquina e 849 estações, embora os períodos e os modos de validar sejam diferentes.

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
