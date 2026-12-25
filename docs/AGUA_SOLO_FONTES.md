# Água no solo, evaporação, irrigação e salinidade: fontes verificadas

As fontes abaixo foram conferidas em 18/12/2026, antes de qualquer linha de código da versão 1.8.0; as da edição de 2025 do Boletim 56, do zoneamento agrícola e do AquaCrop, em 23 e 24/12/2026. Cada valor usado pelo app (tabelas em `SOIL/dados/agua.json`) vem de uma delas. Se um valor não está na fonte, o app não o inventa: ou calcula por um método descrito aqui, com a contraprova, ou deixa a cultura **sem parâmetro**, e o laudo diz isso.

O ponto de teste é Crateús (CE), −5,178° e −40,678°. A visita de teste é uma coleta em **16/12/2026**.

| Fonte | O que o app usa | Onde entra |
|---|---|---|
| NASA POWER, API diária por ponto (v2.10.6) | Chuva, temperaturas, orvalho, umidade, vento, radiação, pressão, umidade do solo (GWETTOP, GWETROOT, GWETPROF) e evaporação da superfície (EVLAND) | Produto `agua_solo` da consulta "Na coleta" |
| NASA POWER, API mensal por ponto (v2.10.1) | Normais de 25 anos (temperaturas médias, orvalho, vento, radiação, pressão e chuva) | Planejamento mensal da irrigação |
| FAO-56, segunda edição, revisada em 2025 (Santos Pereira et al.) | Kc, altura, Zr, fração p, retenção, REW e TEW, tolerância aos sais; equações do balanço, da evaporação do solo e do rendimento | Todos os cálculos de água |
| FAO-56, primeira edição (Allen et al., 1998) | ET0 (Eq. 6) e Zr de árvores, palmeiras e pasto (Tabela 22) | ET0 e raízes que a edição nova não traz |
| MAPA, portarias do Zoneamento Agrícola de Risco Climático (2019 a 2026) | Profundidade efetiva das raízes de 17 culturas | Zr (regra C3) |
| Embrapa, FAO e ICARDA (2003, 2013, 2017 e 2025) | Raízes efetivas de caju, coco, açaí e palma forrageira | Zr para irrigar |
| FAO, manual do AquaCrop 7.3 (2026) | Retenção por textura (Tabela 2.14c) e REW (Eq. 3.9b) | Evaporação nas três texturas que o FAO-56 não traz |
| Embrapa, BDSolos no Redape (CC BY-NC 4.0) | Ponto de murcha medido em 1.073 horizontes brasileiros | As mesmas três texturas e a contraprova |
| FAO-29 (Ayers e Westcot, 1985) | Classes da água de irrigação, fração de lixiviação, lâmina com lixiviação | Salinidade e sodicidade |
| SiBCS, 6ª edição (Embrapa, 2025) | Caráter salino, sálico, sódico e solódico | Salinidade do solo |
| ANA, Atlas Irrigação (2017 e 2021) | Eficiência de referência de cada sistema de irrigação | Lâmina bruta |
| MAPA, IN SPA 1/2022 (já usada na 1.7.0) | Água disponível (AD, mm/cm) a partir da granulometria | Capacidade de água do solo |
| USDA, Soil Survey Manual (2017), cap. 3 | Classes texturais (as mesmas faixas de areia, silte e argila da SBCS) | Escolha da linha de retenção de água (seção 3.4) |

## 1. NASA POWER, série diária

**Pedido testado** (HTTP 200, 24.921 bytes):

```
https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M_MAX,T2M_MIN,T2MDEW,RH2M,WS2M,ALLSKY_SFC_SW_DWN,PS,GWETTOP,GWETROOT,GWETPROF,EVLAND&community=AG&longitude=-40.6780&latitude=-5.1780&start=20260818&end=20261215&format=JSON&time-standard=LST
```

A resposta foi guardada como `SOIL/tests/agua/power_diario_2026-08-18_12-15.json`, para os testes.

**Cabeçalho da resposta:**
- API v2.10.6;
- fontes: MERRA2, GEOSIT, SYN1DEG, FLASHFLUX e POWER;
- valor de preenchimento (`fill_value`): −999;
- `time_standard`: LST, o dia solar local;
- ponto da célula: −40,678° e −5,178°, a 389,89 m de altitude.

| Parâmetro | Unidade na resposta | Definição oficial (POWER Parameter Manager) |
|---|---|---|
| PRECTOTCORR | mm/day | Chuva corrigida |
| T2M_MAX, T2M_MIN | C | Temperatura máxima e mínima a 2 m |
| T2MDEW | C | Ponto de orvalho a 2 m |
| RH2M | % | Umidade relativa a 2 m |
| WS2M | m/s | Vento a 2 m |
| ALLSKY_SFC_SW_DWN | MJ/m^2/day | Radiação solar na superfície |
| PS | kPa | Pressão na superfície |
| GWETTOP | 1 (fração) | "upper 5 cm of soil … 0 for completely dry conditions to 1 for completely saturated soil" |
| GWETROOT | 1 (fração) | "root zone, generally considered to be the upper 1 m of soil" |
| GWETPROF | 1 (fração) | "from the surface down to the bedrock" |
| EVLAND | mm/day | "The evaporation over land at the surface of the earth" |

**Lacunas observadas na resposta.** Dos 120 dias, a radiação (ALLSKY_SFC_SW_DWN) veio como −999 em três:
- 05/11/2026, no meio da série;
- 14/12 e 15/12/2026, por atraso de publicação.

Os outros 11 parâmetros vieram completos. O app não preenche lacuna: sem radiação não há ET0 no dia. O balanço atravessa a lacuna em faixa (regra C7 de `AGUA_SOLO_ESPEC.md`): no dia sem ET0, a depleção mínima não cresce e a máxima usa a maior ET0 da série.

**Resolução.** A célula da reanálise tem 0,5° × 0,625°, a mesma da chuva estimada da 1.5.0. GWET e EVLAND descrevem a célula, não o talhão.

**O que é a EVLAND.** A especificação de arquivos do MERRA-2 (Bosilovich et al., GMAO Office Note 9, 2015/2016, coleção `tavg1_2d_lnd_Nx`) define:
- "EVLAND = (EVPTRNS + EVPSOIL + EVPINTR) + EVPSBLN": transpiração, evaporação do solo exposto, perda por interceptação e sublimação;
- no balanço de água da superfície, EVLAND é a evapotranspiração total da célula (`WCHANGE = PRECTOTLAND – EVLAND – RUNOFF – BASEFLOW + SPWATR`).

Por isso o app compara a EVLAND com a evapotranspiração real do balanço de sequeiro, e não com a evaporação do solo exposto. Fonte: https://gmao.gsfc.nasa.gov/pubs/docs/Bosilovich785.pdf. Acesso em: 19 dez. 2026.

**Dois produtos na mesma série.** A página de fontes meteorológicas da POWER (https://power.larc.nasa.gov/docs/methodology/data/sources_meteorology/) explica a emenda:
- "The POWER team processes GEOS-IT data on a daily basis, and it is appended to the end of the MERRA-2 daily time series to provide low latency products, which are generally ready within about two days of real-time."
- O MERRA-2 vai de 1/1/1981 até cerca de um mês antes do tempo real e é publicado por mês. O GEOS-IT cobre o resto, até cerca de 2 dias antes do tempo real, com a mesma grade e a mesma física do modelo, "less selected observations and surface rain gauge normalized precipitation".
- A própria página recomenda terminar análises de tendência 2 meses antes do tempo real.
- A página de serviços diz que, em 2 a 3 meses, os dados de baixa latência são trocados por dados de qualidade climática.

**A emenda na fixture.** Em 01/12/2026, com só 0,14 mm de chuva, a umidade da reanálise salta. Nos outros primeiros dias de mês da série (01/09, 01/10 e 01/11), a variação de GWETPROF foi 0,00.

| Variável | 30/11 | 01/12 |
|---|---|---|
| GWETROOT | 0,51 | 0,37 |
| GWETPROF | 0,52 | 0,43 |
| EVLAND (mm/dia) | 0,17 | 0,84 |

O app localiza a emenda (regra C10) e nunca soma nem correlaciona os dois trechos juntos.

## 2. NASA POWER, normais mensais

**Pedido testado** (HTTP 200, 34.281 bytes). É o mesmo endereço que `GeoAgro.urlPowerMensal` monta desde a 1.7.0:

```
https://power.larc.nasa.gov/api/temporal/monthly/point?parameters=T2M_MAX_AVG,T2M_MIN_AVG,T2MDEW,WS2M,ALLSKY_SFC_SW_DWN,PS,PRECTOTCORR&community=AG&longitude=-40.678000&latitude=-5.178000&start=2001&end=2025&format=JSON
```

A resposta foi guardada como `SOIL/tests/agua/power_mensal_2001_2025.json`.
- API v2.10.1, fontes MERRA2, SYN1DEG e POWER.
- 325 valores por parâmetro: 25 anos × (12 meses + o ano).
- Mesmo ponto da série diária: −40,678°, −5,178°, 389,89 m.

O app usa os 25 anos completos anteriores ao ano da coleta. Nenhum mês posterior à coleta entra na normal.

## 2a. Estações do INMET: a correção da ET0 e o vento do Kc

**O problema.** Em Crateús, a ET0 da POWER chegou a 9 mm/dia na série de agosto a dezembro de 2026, e a ETc do milho, a 12 mm/dia. A causa principal é o vento: a POWER dá 4,0 m/s a 2 m, e a estação da cidade mede 1,1 a 1,9 m/s.

**O que dizem as fontes:**
- **FAO-56 (2025), p. 47:** a ET0 de grades meteorológicas superou a de 100 estações agrícolas de referência dos Estados Unidos em 10 a 30% no verão.
- **FAO-56 (2025), p. 35:** a razão entre a ET0 de dados completos e a de dados estimados deve ficar perto de um; quando se afasta, "a razão pode ser usada como fator de correção". A conferência deve ser feita mês a mês, e um erro acima de 20% da ET0 média pede análise das causas.
- **Rosa, Souza e Santos (2023):** em 21 estações, o vento foi a variável com maior desvio na NASA POWER, e ela o superestima nos climas BSh (o semiárido quente), BWh, Cfa e Cfb. ROSA, S. L. K.; SOUZA, J. L. M. de; SANTOS, A. A. dos. Data from NASA Power and surface weather stations under different climates on reference evapotranspiration estimation. *Pesquisa Agropecuária Brasileira*, v. 58, e03261, 2023. https://doi.org/10.1590/S1678-3921.pab2023.v58.03261.

**Dados.** Os arquivos anuais das estações automáticas do INMET (https://portal.inmet.gov.br/dadoshistoricos, baixados em 25/12/2026, sem login) e a série diária da POWER no ponto de cada estação, com os mesmos parâmetros e a mesma hora solar que o app usa. A página do INMET não traz termo de uso; o app publica só as médias calculadas, com a fonte.

**Dias aceitos.** O dia é o do fuso da estação. Entram os dias com as 24 leituras de temperatura, orvalho e vento e ao menos 12 das 13 horas de sol. Nada é preenchido. Saem:
- os dias fora dos limites físicos (Rs de 0,03 Ra a 1,12 Rso, Tmín < Tmáx, orvalho até a Tmáx, vento até 20 m/s, algum vento no dia);
- os bimestres em que os dias limpos da estação e do satélite diferem mais de 10% na radiação (sensor sujo ou descalibrado);
- os meses com 20 horas ou mais de calma em 30% dos dias (anemômetro parado) ou com menos de 15 dias bons.

**Valores de cada estação.** Para cada estação e mês do ano, com ao menos 2 anos e 40 dias bons de 2020 a 2025:
- vento médio a 2 m (medido a 10 m e convertido pela Eq. 47 da edição de 1998, × 0,748);
- umidade relativa mínima média, medida;
- fator = média da ET0 da estação ÷ média da ET0 calculada, nos mesmos dias, com os dados da POWER e o vento médio da estação.

O vento é o que a POWER mais erra, por isso ele é trocado dentro da equação. O fator corrige o que sobra das outras entradas: vai de 0,82 a 1,13 em 98% dos casos.

São 481 estações, 4.166 pares de estação e mês e 460.606 dias. Em um ponto qualquer, cada valor do mês é a média das 8 estações mais próximas com dado naquele mês, com peso 1/(d + 50)², d em km. A ET0 sai da equação com esse vento, vezes esse fator. Sem estação a até 250 km, não há correção.

**Erro medido.** A estação avaliada nunca entra na própria média:

| Comparação com a estação | Casos | Viés sem → com | RMSE sem → com | Erro mediano sem → com |
|---|---|---|---|---|
| ET0 média do mês | 4.112 | 9,7% → 0,4% | 20,2% → 9,3% | 11,9% → 5,5% |
| ET0 média de 7 dias | 55.146 | 9,9% → 0,4% | 21,9% → 11,9% | 12,4% → 7,3% |
| ET0 de cada dia | 422.304 | 9,9% → 0,4% | 24,5% → 15,7% | 14,7% → 10,1% |
| ETc do milho (com vento e umidade das vizinhas no Kc) | 4.112 | 11,1% → 0,2% | 24,5% → 11,1% | 13,9% → 6,6% |
| 2026, ano que não entrou nos fatores | 2.462 | 12,3% → 2,7% | 23,1% → 11,0% | 14,0% → 6,5% |
| Estações convencionais, normais de 1991 a 2020 | 999 | 9,4% → −0,1% | 19,4% → 7,7% | 9,6% → 5,1% |

| Região | RMSE da ET0 do mês sem → com | Viés sem → com |
|---|---|---|
| Norte | 17,5% → 8,4% | 4,1% → −0,3% |
| Nordeste | 25,9% → 9,3% | 19,3% → 0,6% |
| Centro-Oeste | 19,9% → 9,4% | 11,3% → 0,9% |
| Sudeste | 18,2% → 10,2% | 11,1% → 0,5% |
| Sul | 13,3% → 7,5% | −4,3% → −0,1% |

O erro não cresce com a distância até 250 km: o RMSE com a correção vai de 8,3% a 10,3% nas quatro faixas de distância.

**Cobertura.** Das sedes dos 5.571 municípios, 5.414 têm correção nos 12 meses, 129 em parte deles e 28 em nenhum (Amazônia). A estação mais próxima fica a 39 km (mediana).

**O que foi testado e não entrou** (RMSE da ET0 do mês):
- só o fator, com o vento da POWER na equação: 11,2%;
- só o vento das estações, sem fator: 10,7%, e a ET0 ainda fica 3,9% acima;
- razão entre os ventos: 33%, porque em parte da Amazônia e do Sul a POWER dá vento quase nulo e a razão explode;
- média dos logaritmos, diferença em mm, mediana ponderada e retirada de estações discrepantes: o mesmo erro da média simples. Ficou a conta mais simples;
- 5 e 12 vizinhas, no lugar de 8, com outros pesos: de 9,2% a 9,6%;
- variação do vento de um dia para o outro, da POWER: ganho de 0,2 ponto no erro do dia, dentro do que muda com o método.
- aprendizado de máquina: regressão ridge, *boosting*, árvores extremamente aleatórias, krigagem com altitude e a combinação das duas últimas, a melhor, com 8,5% contra 9,3% da média das 8 vizinhas. O critério, fixado antes do treino, pedia ganho de 1 ponto; ficou a média, que qualquer pessoa refaz com as distâncias do laudo (`ml_pipeline/PIPELINE.md`).

**Chuva: sem correção.** Nas normais de 182 estações, a chuva da POWER fica 8,2% abaixo da medida, com RMSE mensal de 20,6%; o fator das vizinhas só o levaria a 17,9%. No dia a dia (422.465 dias), a POWER mostra 20 mm ou mais em só 26% dos dias em que a estação mediu isso, e 40% dos dias em que ela dá 1 mm ou mais são secos na estação. O app não corrige a chuva: diz esse erro e recomenda um pluviômetro na área.

**Limites:**
- As estações ficam em terreno sem irrigação. Pelo FAO-56 (2025), p. 50, o ar sobre área irrigada é mais frio e úmido, e a ET0 de estação em ambiente seco pode ficar 20 a 30% acima da de referência. A ET0 corrigida ainda pode estar acima da real na época seca.
- Os fatores vêm do MERRA-2; os dias mais recentes da série (GEOS-IT) usam o mesmo fator.
- As normais do INMET de 1991 a 2020 só serviram para a conferência: a obra permite reprodução com a fonte, sem fim comercial.

**Para refazer** (742 MB de arquivos; a conta leva cerca de 3 minutos com 4 processos, fora o download):

```
cd SOIL
python3 -I ferramentas/baixar_estacoes.py PASTA
python3 ferramentas/gerar_ajuste_et0.py PASTA municipios.csv estados.csv
```

## 3. FAO-56: evapotranspiração e manejo da água no solo

O app usa duas edições do Boletim 56, cada uma no que só ela traz ou no que ela atualizou:

| Edição | Referência | O que o app usa |
|---|---|---|
| Segunda edição, revisada em 2025 | Santos Pereira, L.; Allen, R. G.; Paredes, P.; López-Urrea, R.; Raes, D.; Smith, M.; Kilic, A.; Salman, M. *Crop evapotranspiration: guidelines for computing crop water requirements*. 2. ed. rev. Roma: FAO, 2025 (Irrigation and Drainage Paper 56 Rev. 1). https://doi.org/10.4060/cd6621en. Acesso em: 23 dez. 2026. | Kc, altura, Zr e p de cada cultura; retenção, REW e TEW por textura; equações do balanço, da evaporação do solo e dos sais |
| Primeira edição, 1998 | Allen, R. G.; Pereira, L. S.; Raes, D.; Smith, M. *Crop evapotranspiration*. Roma: FAO, 1998 (Irrigation and Drainage Paper 56). https://www.fao.org/4/x0490e/x0490e00.htm. Acesso em: 18 dez. 2026. | ET0 (Eq. 6) e as profundidades de raiz que a edição nova não traz: árvores, palmeiras e pasto (Tabela 22) |

A versão 1.8.0 começou com as tabelas de 1998 e passou às de 2025 antes de ser publicada. As equações são as mesmas; mudaram os números delas e muitos valores das tabelas. A edição nova também traz culturas que faltavam (caju, açaí, palma forrageira e arroz de sequeiro). O eucalipto não está em nenhuma das duas.

| Assunto | Equação ou tabela de 1998 | De 2025 |
|---|---|---|
| Ajuste do Kc ao clima | Eq. 62, 63 e 65 | Eq. 6.16, 6.17 e 6.19 |
| Evaporação do solo (Ke, Kc máx., TEW, Kr, few) | Eq. 71 a 77 | Eq. 7.3 a 7.10 |
| TAW, RAW, ajuste do p, Ks e balanço | Eq. 82 a 87 | Eq. 8.3 a 8.8 |
| Rendimento com sais e ECe esperada | Eq. 89 e 93 | Eq. 8.19 e 8.26 |
| Kc e altura | Tabela 12 | Tabelas 6.1 a 6.4 |
| Zr e p | Tabela 22 | Zr em 6.1 e 6.2; p em 8.1 a 8.4 |
| Água no solo, REW e TEW | Tabela 19 | Tabela 7.5 (mesmos números) |
| Tolerância aos sais | Tabela 23 | Tabelas 8.8 a 8.11 |

### 3.1 Coeficiente de cultivo (cap. 6)

**Ajuste do Kc da fase intermediária ao clima (Eq. 6.16):**

> Kc mid = Kc mid (Tab) + [0,04 (u2 − 2) − 0,004 (RHmin − 45)] (h/3)^0,3

**Limites de validade:**
- 1 ≤ u2 ≤ 6 m/s e 20 ≤ RHmin ≤ 80%;
- 0,1 m < h < 10 m.

**Umidade relativa mínima (Eq. 6.17):** RHmin = 100 · e°(Tdew) / e°(Tmax). A Eq. 6.18 troca Tdew por Tmin quando falta o orvalho; a POWER traz o orvalho, então o app usa a Eq. 6.17.

**O que os Kc das tabelas significam.** O texto da FAO diz que os valores tabelados "are the maximal values to be adopted when computing ETc for irrigation scheduling" e que o Kc mid pode ser reduzido de 10 a 30% em lavoura rala ou para poupar água. O laudo usa o valor cheio e diz isso.

**Exemplos oficiais usados como oráculo nos testes** (edição de 1998; a equação é a mesma):

| Exemplo | Entradas | Kc mid resultante |
|---|---|---|
| Milho em Mocha (Iêmen) | Kc 1,20, h 2 m, u2 4,6 m/s, RHmin 44% | 1,30 |
| Milho em Taipei (Taiwan) | Kc 1,20, h 2 m, u2 1,3 m/s, RHmin 75% | 1,07 |
| Feijão seco em Kimberly (EUA) | Kc 1,15, h 0,4 m, u2 2,2 m/s, RHmin 30% | 1,19 |

**Tabelas 6.1 a 6.4 (culturas do app).** Faixa entra pelo ponto médio. A altura do pasto é a da Tabela 12 de 1998.

| Cultura do app | Linha da FAO | Tabela | Kc ini | Kc mid | Kc end | h (m) |
|---|---|---|---|---|---|---|
| Soja | Soybean | 6.2 | 0,4 | 1,1 | 0,5 | 0,8 |
| Milho | Maize, grain | 6.2 | 0,3 | 1,2 | 0,3–0,65 | 2,5–3,5 |
| Feijão | Common bean, dry | 6.2 | 0,4 | 1,05 | 0,4 | 0,5–0,7 |
| Feijão-caupi | Cowpea, green and dry | 6.2 | 0,4 | 1,05 | 0,35–0,6 | 0,6–0,8 |
| Arroz de sequeiro | Rice, rainfed | 6.2 | 0,8 | 1,0 | 0,8 | 0,7 |
| Arroz irrigado | Rice, flooded | 6.2 | 1,05 | 1,2 | 1,05 | 1,0 |
| Trigo | Wheat, common, spring | 6.2 | 0,3 | 1,15 | 0,25–0,45 | 0,7–1,1 |
| Café | Coffee, low to medium, < 5 500 pl ha⁻¹ | 6.3 | 0,65 | 0,8 | 0,8 | 1,5–3,0 |
| Cana-de-açúcar | Sugar cane | 6.2 | 0,4 | 1,2 | 0,8 | 3,0–4,0 |
| Algodão | Cotton | 6.2 | 0,4 | 1,1 | 0,5 | 1,2 |
| Mandioca | Cassava, year 1 | 6.1 | 0,3 | 1,0 | 0,6 | 1,0 |
| Sorgo | Sorghum, grain | 6.2 | 0,3 | 1,05 | 0,45 | 1,5–2,0 |
| Citros | Orange, medium, 400–600 pl ha⁻¹ | 6.3 | 0,7 | 0,7 | 0,7 | 3,0–4,0 |
| Banana | Banana, 1st cycle | 6.1 | 0,5 | 1,05 | 1,0 | 2,0–3,3 |
| Caju | Cashew, dwarf, 150–330 pl ha⁻¹ | 6.3 | 0,65 | 0,65 | 0,65 | 3,0–5,0 |
| Coco | Coconut and Açaí palm, high, > 200 pl ha⁻¹ | 6.3 | 0,95 | 1,0 | 1,0 | 5,0 |
| Açaí | Coconut and Açaí palm, high, > 200 pl ha⁻¹ | 6.3 | 0,95 | 1,0 | 1,0 | 5,0 |
| Cacau | Cocoa, medium shading, < 1 100 pl ha⁻¹ | 6.3 | 0,9 | 0,95 | 0,95 | 2,0–2,5 |
| Pastagens | Irrigated, for grazing | 6.4 | 0,55 | 1,05 | 0,55 | 0,15–0,3 |
| Hortaliças | Lettuce | 6.1 | 0,7 | 1,05 | 1,05 | 0,35 |
| Palma forrageira | Cactus pear, high, > 800 pl ha⁻¹ | 6.3 | 0,35 | 0,5 | 0,4 | 2,0 |

**Conferência com medidas brasileiras:**

| Cultura | Kc mid da FAO | Medido no Brasil |
|---|---|---|
| Caju | 0,65 | 0,65 no cajueiro-anão adulto (Miranda et al., 2013) |
| Coco | 1,00 | 1,02 no Ceará (Miranda et al., Revista Ciência Agronômica, v. 38, n. 2, p. 129-135, 2007) |
| Açaí | 1,00 | 1,1 (Embrapa, 2025); 0,96 a 1,14 na portaria do zoneamento |
| Palma forrageira | 0,50 | 0,70 a 0,72 em variedades irrigadas (Irriga, https://revistas.fca.unesp.br/index.php/irriga/article/view/4244/4152) |

**Cultura sem parâmetro:** eucalipto.

### 3.2 Água disponível e depleção (cap. 8)

| Equação | Fórmula |
|---|---|
| 8.3 | TAW = 1000 (θFC − θWP) Zr |
| 8.4 | RAW = p · TAW |
| 8.5 | p = p tab + 0,04 (5 − ETc), entre 0,1 e 0,8 |
| 8.6 | Ks = (TAW − Dr) / ((1 − p) TAW), quando Dr > RAW; senão Ks = 1 |
| 8.7 | Dr,i = Dr,i−1 − (P − RO)i − Ii − CRi + ETc,i + DPi, com 0 ≤ Dr,i ≤ TAW |
| 8.8 | Dr,0 a partir de θ medido (sem medição, o app roda os dois extremos) |

**Outras regras do capítulo:**
- Ajuste do p pela textura: "for fine textured soils (clay) the p values listed in Table 8.1 can be reduced by 5-10 percent, while for more coarse textured soils (sand), they can be increased by 5-10 percent". O app usa o menor ajuste, 5%.
- Os p tabelados "are for large time intervals between irrigation events, thus for surface irrigation". Para a irrigação localizada, a FAO deixa reduzir o p. O app não reduz e diz isso.
- Ascensão capilar: "CR can normally be assumed to be zero when the water table is more than about 1 m below the bottom of the root zone". Em solo de drenagem imperfeita ou má, o laudo avisa que essa hipótese pode falhar.
- Logo depois de chuva forte ou irrigação, o solo está na capacidade de campo (Dr = 0).
- A irrigação que repõe só a depleção não gera percolação: o Exemplo 38 de 1998 aplica 27 mm e DP = 0.

**Arroz (Tabela 8.2).** Os dois arrozes não têm p:
- inundado: "Threshold = 0.80 of θsat". O solo fica com lâmina de água, então o app não roda o balanço de depleção;
- de sequeiro ou irrigado sem inundação: "Threshold = 0.90 of θFC". O app converte o limite na fração da água disponível que se pode gastar: p = 0,1 θFC / (θFC − θWP), com os pontos médios da textura.

**Fração p (Tabelas 8.1 a 8.4):**

| Cultura do app | Tabela | p |
|---|---|---|
| Soja, milho, trigo, feijão-caupi | 8.2 | 0,50 |
| Feijão | 8.2 | 0,45 |
| Cana-de-açúcar, algodão | 8.2 | 0,60 |
| Sorgo | 8.2 | 0,55 |
| Mandioca | 8.1 | 0,50 |
| Banana | 8.1 | 0,35 |
| Hortaliças | 8.1 | 0,30 |
| Café | 8.3 | 0,40 |
| Citros | 8.3 | 0,45 |
| Caju | 8.3 | 0,60 |
| Coco, açaí | 8.3 | 0,65 |
| Cacau | 8.3 | 0,30 |
| Palma forrageira | 8.3 | 0,70 |
| Pastagens | 8.4 | 0,60 |

**Oráculos:**
- **Balanço** (exemplo do tomate do capítulo 8 de 1998): TAW = 160 mm, RAW = 64 mm (p = 0,4), Dr inicial = 55 mm, ETc = 6 mm/dia, sem chuva.
  - Dr no fim de cada dia: 61,0; 67,0; 72,8; 78,3; 83,4; 88,2; 92,6; 96,9; 100,8; 104,5.
  - Ks: 1,00; 1,00; 0,97; 0,91; 0,85; 0,80; 0,75; 0,70; 0,66; 0,62.
- **TAW e RAW** (Exemplo 8.1 de 2025), em areia franca (90 mm/m), silte (170) e argila siltosa (120):

  | Cultura | Zr | p | TAW/RAW (mm) |
  |---|---|---|---|
  | Cebola | 0,4 | 0,30 | 36/11, 68/20, 48/14 |
  | Tomate | 0,8 | 0,40 | 72/29, 136/54, 96/38 |
  | Milho | 1,0 | 0,50 | 90/45, 170/85, 120/60 |

### 3.3 Profundidade das raízes

A tabela da FAO reúne experimentos do mundo todo, em geral em solos profundos e férteis. No Brasil há uma fonte oficial por cultura: o **Zoneamento Agrícola de Risco Climático (Zarc)**, do Ministério da Agricultura. Cada portaria informa a profundidade efetiva do sistema radicular (Ze) usada no balanço hídrico oficial e calcula a água do solo como CAD = AD × Ze, com as mesmas seis classes de AD da IN SPA/MAPA nº 1/2022 que o app já usa. A IN SPA/MAPA nº 2/2025 confirma que a Ze é a da portaria de cada cultura.

Portal das portarias: https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/portarias. Acesso em: 23 dez. 2026.

**Portarias antigas.** As que trazem só a CAD dos solos tipos 1, 2 e 3 dão a Ze pela divisão: CAD ÷ 0,7, 1,1 e 1,5 mm/cm, os valores escritos nas Portarias nº 207/2025 e nº 410/2025. Vale para arroz de sequeiro, algodão, mandioca e palma forrageira.

**Pesquisa brasileira.** Em quatro culturas perenes irrigadas, a raiz que de fato absorve água é mais rasa que a do zoneamento, feito para o sequeiro:

| Cultura | Achado | Fonte |
|---|---|---|
| Caju | 80% das raízes do cajueiro-anão irrigado até 60 cm | Miranda, F. R. de; Gondim, R. S.; Oliveira, V. H. de. *Irrigação em cajueiro-anão-precoce*. 2. ed. Fortaleza: Embrapa, 2013 (Documentos, 16) |
| Coco | "a profundidade efetiva do sistema radicular do coqueiro-anão deve ser de 0,6 m" | Miranda, F. R. de et al. Fortaleza: Embrapa, 2003 (Circular técnica, 16) |
| Açaí | 30 cm de profundidade efetiva no açaizeiro irrigado (p. 150 e 171) | Brasil, E. C. et al. (ed.). *Cultivo do açaizeiro em terra firme*. Brasília, DF: Embrapa, 2025. http://www.infoteca.cnptia.embrapa.br/infoteca/handle/doc/1180695 |
| Palma forrageira | raízes absorventes "at a maximum depth of 30 cm" | Inglese, P. et al. (ed.). *Crop ecology, cultivation and uses of cactus pear*. Roma: FAO; ICARDA, 2017 |

**Qual profundidade usar em cada conta.** A nota 1 da Tabela 22 de 1998 diz: "The smaller values for Zr may be used for irrigation scheduling and the larger values for modeling soil water stress or for rainfed conditions". Por isso a regra C3 usa a menor das fontes para irrigar (a água não passa das raízes) e a do zoneamento para o sequeiro. A tabela mostra as fontes e o resultado, em metros:

| Cultura do app | Zarc (portaria) | Pesquisa | FAO | Irrigação | Sequeiro |
|---|---|---|---|---|---|
| Soja | 0,60 (211/2026) | – | 0,6–1,4 | 0,60 | 0,60 |
| Milho | 0,60 (218/2026) | – | 0,6–1,5 | 0,60 | 0,60 |
| Feijão | 0,60 (27/2026) | – | 0,5–0,9 | 0,50 | 0,60 |
| Feijão-caupi | 0,45 (121/2026) | – | 0,6–1,3 | 0,45 | 0,45 |
| Arroz de sequeiro | 0,45 (63/2026) | – | 0,8–1,2 | 0,45 | 0,45 |
| Arroz irrigado | – | – | 0,5 | 0,50 | 0,50 |
| Trigo | 0,60 (409/2026) | – | 1,0–1,5 | 0,60 | 0,60 |
| Café | 0,80 (582/2021) | – | 0,9–1,5 (1998) | 0,80 | 0,80 |
| Cana-de-açúcar | 1,50 (4/2026) | – | 1,0–1,5 | 1,00 | 1,50 |
| Algodão | 0,45 (169/2026) | – | 1,0–1,7 | 0,45 | 0,45 |
| Mandioca | 0,60 (11/2020) | – | 0,5–0,8 | 0,50 | 0,60 |
| Sorgo | 0,50 (270/2026) | – | 1,0–1,5 | 0,50 | 0,50 |
| Citros | 1,00 (46/2021) | – | 1,2–1,5 (1998) | 1,00 | 1,00 |
| Banana | 0,60 (278/2019) | – | 0,5–1,2 | 0,50 | 0,60 |
| Caju | 1,00 (405/2020) | 0,60 | – | 0,60 | 1,00 |
| Coco | – | 0,60 | 0,7–1,1 (1998) | 0,60 | 0,60 |
| Açaí | 0,60 (5/2024) | 0,30 | 0,7–1,1 (1998) | 0,30 | 0,60 |
| Cacau | 1,00 (323/2019) | – | 0,7–1,0 (1998) | 0,70 | 1,00 |
| Pastagens | – | – | 0,5–1,5 (1998) | 0,50 | 1,50 |
| Hortaliças | – | – | 0,3–0,5 | 0,30 | 0,50 |
| Palma forrageira | 0,40 (284/2019) | 0,30 | – | 0,30 | 0,40 |

**Sem Ze no zoneamento:** arroz irrigado, coco (portaria revogada), eucalipto, pastagens e hortaliças como grupo.

**Efeito no resultado.** Com as raízes do milho da FAO de 1998 (1,0 m para irrigar), o manejo de Crateús entre 06/11 e 13/12/2026 dava 9 irrigações de cerca de 43 mm. Com os 0,60 m do zoneamento, dá 19 de cerca de 22 mm, com o mesmo consumo. Lâmina calculada para raiz mais funda do que a real molha solo que a planta não alcança: é água e adubo perdidos.

### 3.4 Evaporação do solo exposto (cap. 7)

**Equações (coeficiente dual):**
- TEW = 1000 (θFC − 0,5 θWP) Ze (Eq. 7.5), com Ze de 0,10 a 0,15 m.
- Kr = 1 enquanto De ≤ REW. Depois: Kr = (TEW − De) / (TEW − REW) (Eq. 7.6).
- Ke = min[Kr (Kc max − Kcb), few · Kc max] (Eq. 7.3).
- De começa em 0 logo após chuva forte e em TEW após longo período seco.

**Oráculo** (solo franco exposto, Exemplo 7.3):
- TEW = 20 mm, REW = 9 mm, ET0 = 4,5 mm/dia, Kc max = 1,20, Kcb = 0,15, few = 1, De inicial = 0;
- De no fim de cada dia: 4,73; 9,45; 13,98; 16,57; 18,04; 18,88; 19,36; 19,64; 19,79; 19,88.

**Características de água do solo** (θ em m³/m³; REW e TEW em mm, com Ze = 0,10 m):

| Classe | θFC | θWP | REW | TEW | Origem |
|---|---|---|---|---|---|
| Sand | 0,07–0,17 | 0,02–0,07 | 2–7 | 6–12 | Tabela 7.5 |
| Loamy sand | 0,11–0,19 | 0,03–0,10 | 4–8 | 9–14 | Tabela 7.5 |
| Sandy loam | 0,18–0,28 | 0,06–0,16 | 6–10 | 15–20 | Tabela 7.5 |
| Loam | 0,20–0,30 | 0,07–0,17 | 8–10 | 16–22 | Tabela 7.5 |
| Silt loam | 0,22–0,36 | 0,09–0,21 | 8–11 | 18–25 | Tabela 7.5 |
| Silt | 0,28–0,36 | 0,12–0,22 | 8–11 | 22–26 | Tabela 7.5 |
| Sandy clay loam | 0,18–0,32 | 0,10–0,20 | 5–9 | 13–22 | calculada |
| Clay loam | 0,28–0,39 | 0,17–0,25 | 8–11 | 20–28 | calculada |
| Silty clay loam | 0,30–0,37 | 0,17–0,24 | 8–11 | 22–27 | Tabela 7.5 |
| Sandy clay | 0,24–0,39 | 0,14–0,27 | 7–10 | 17–26 | calculada |
| Silty clay | 0,30–0,42 | 0,17–0,29 | 8–12 | 22–28 | Tabela 7.5 |
| Clay | 0,32–0,40 | 0,20–0,24 | 8–12 | 22–29 | Tabela 7.5 |

**As três classes que a FAO não traz.** A Tabela 7.5 não tem franco-argiloarenosa, franco-argilosa nem argiloarenosa, comuns no Brasil. O app calcula a faixa delas com duas fontes independentes e fica com o intervalo que contém as duas:

1. **Dados brasileiros:** a água disponível da IN SPA/MAPA nº 1/2022 (a do balanço das raízes) e o ponto de murcha medido a 1500 kPa nos horizontes do BDSolos (Embrapa), entre os quartis de 25 e 75%. Com Ze = 0,10 m, TEW = 10 AD + 50 θWP.
2. **AquaCrop, da FAO:** a retenção por textura da Tabela 2.14c do manual da versão 7.3.

A REW segue a Eq. 3.9b do mesmo manual: 1000 (θFC − 0,5 θWP) × 0,040 m, ou seja, 40% da TEW para Ze = 0,10 m. O manual diz que essa conta concorda com a evaporação medida na primeira fase, o valor U de Ritchie (1972).

| Classe | Horizontes (levantamentos) | AD da IN (mm/cm) | θWP medido | TEW | REW |
|---|---|---|---|---|---|
| Sandy clay loam | 185 (20) | 0,85–0,98 | 0,099–0,166 | 13–22 | 5–9 |
| Clay loam | 43 (14) | 1,11–1,26 | 0,174–0,254 | 20–28 | 8–11 |
| Sandy clay | 79 (13) | 1,02–1,07 | 0,141–0,193 | 17–26 | 7–10 |

**Contraprova do método.** Aplicado às nove classes que a FAO traz, ele erra o ponto médio da tabela em 3,2 mm na TEW e em 1,7 mm na REW, em média. O cálculo está em `SOIL/ferramentas/conferir_tew.py`, que lê o conjunto público do BDSolos (https://doi.org/10.48432/DDBVFO, 1.073 horizontes de 23 levantamentos com água a 1500 kPa e densidade).

Fontes do AquaCrop: Raes, D.; Steduto, P.; Hsiao, T. C.; Fereres, E. *AquaCrop version 7.3: reference manual*. Roma: FAO, 2026.
- Capítulo 2: https://www.fao.org/docs/devbuildingforwardbetterlibraries/default-document-library/chapter2aquacropv73_compresso.pdf
- Capítulo 3: https://www.fao.org/docs/devbuildingforwardbetterlibraries/default-document-library/chapter3aquacropv73.pdf

### 3.5 Salinidade (cap. 8)

**Rendimento relativo (Eq. 8.19):** Y = 100 − b (ECe − ECe limiar), em %.
- ECe é a condutividade elétrica do extrato de saturação, em dS/m.
- b é a perda de rendimento por dS/m acima do limiar.
- Os valores são da estação inteira e valem para ECe menor que limiar + 50/b.

**Salinidade esperada no solo (Eq. 8.26):** ECe = 1,5 ECw, com fração de lixiviação de 15 a 20%.

**Tabelas 8.8 a 8.11 (culturas do app).** S sensível, MS moderadamente sensível, MT moderadamente tolerante, T tolerante.

| Cultura do app | Linha | ECe limiar (dS/m) | b (%/(dS/m)) | Tolerância |
|---|---|---|---|---|
| Soja | Soybean | 5,0 | 20 | MT |
| Milho | Maize | 1,7 | 12 | MS |
| Feijão | Bean (*Phaseolus vulgaris*) | 1,0 | 19 | S |
| Feijão-caupi | Cowpea | 4,9 | 12 | MT |
| Arroz de sequeiro e irrigado | Rice | 3,0 | 12 | S |
| Trigo | Wheat, common | 6,0 | 7,1 | MT |
| Cana-de-açúcar | Sugar cane | 1,7 | 5,9 | MS |
| Algodão | Cotton | 7,7 | 5,2 | T |
| Sorgo | Sorghum | 6,8 | 16 | MT |
| Citros | Orange | 1,3–1,7 | 13,1–16 | S |
| Hortaliças | Lettuce | 1,3–1,7 | 12–13 | MS |
| Mandioca | Cassava | – | – | MS |
| Banana | Banana | – | – | MS |
| Coco | Coconut | – | – | MT |

Quando a FAO dá faixa, a conta usa o ponto médio e o laudo mostra a faixa. Mandioca, banana e coco têm só a classe de tolerância, então o laudo mostra a classe e não calcula rendimento.

**Sem linha:** café, caju, açaí, cacau, pastagens (espécie não informada) e palma forrageira.

## 4. FAO-29: qualidade da água para irrigação

Fonte: Ayers, R. S.; Westcot, D. W. *Water quality for agriculture*. Roma: FAO, 1985 (Irrigation and Drainage Paper 29 Rev. 1). Disponível em https://www.fao.org/4/t0234e/t0234e00.htm. Acesso em: 18 dez. 2026.

**Tabela 1, salinidade (ECw):**
- nenhuma restrição: < 0,7 dS/m;
- leve a moderada: 0,7 a 3,0 dS/m;
- severa: > 3,0 dS/m.

**Tabela 1, infiltração (a RAS combinada com a ECw).** Cada célula é a faixa de ECw, em dS/m:

| RAS | Nenhuma | Leve a moderada | Severa |
|---|---|---|---|
| 0–3 | > 0,7 | 0,7–0,2 | < 0,2 |
| 3–6 | > 1,2 | 1,2–0,3 | < 0,3 |
| 6–12 | > 1,9 | 1,9–0,5 | < 0,5 |
| 12–20 | > 2,9 | 2,9–1,3 | < 1,3 |
| 20–40 | > 5,0 | 5,0–2,9 | < 2,9 |

**Tabela 1, toxicidade de sódio:**
- irrigação por superfície (RAS): < 3 nenhuma; 3 a 9 leve a moderada; > 9 severa;
- aspersão (Na⁺, mmolc/L): < 3 nenhuma; > 3 leve a moderada.

**Nota 4 da Tabela 1** (texto da fonte): "For surface irrigation, most tree crops and woody plants are sensitive to sodium and chloride; use the values shown. Most annual crops are not sensitive; use the salinity tolerance tables (Tables 4 and 5). [...] With overhead sprinkler irrigation and low humidity (< 30 percent), sodium and chloride may be absorbed through the leaves of sensitive crops."

A seção 1.2.3 da fonte explica as duas vias: os íons tóxicos são absorvidos "with the water taken up by the roots" e também "through leaves wet by overhead sprinklers". Por isso o app aplica a linha da RAS a qualquer sistema (via das raízes) e trata a aspersão como via adicional (regra C14).

**Hipóteses da Tabela 1:**
- fração de lixiviação de pelo menos 15%;
- clima semiárido;
- as diretrizes são "too restrictive" para o gotejamento.

**Equações:**
- **Eq. 9:** LR = ECw / (5 ECe − ECw).
  - Em geral, use a ECe que garante 90% do rendimento ou mais.
  - Com ECw acima de 1,5 dS/m, prefira a ECe de 100%.
  - A ECe para Y% vem da Eq. 8.19 do FAO-56 de 2025 invertida: limiar + (100 − Y)/b. Para o milho a 90%: 1,7 + 10/12 ≈ 2,5 dS/m.
- **Eq. 7:** AW = ET / (1 − LR), a lâmina aplicada para atender à ET e à lixiviação.
  - Exemplo do texto: milho com ECw 1,2 dS/m e ET 800 mm pede cerca de 890 mm.
- A chuva que excede a ET lixivia sais.

## 5. SiBCS: atributos de salinidade e sodicidade

Fonte: Santos, H. G. et al. *Sistema Brasileiro de Classificação de Solos*. 6. ed. rev. e ampl. Brasília, DF: Embrapa, 2025. Os critérios são os mesmos da 5ª edição (2018).

| Caráter | Critério |
|---|---|
| Salino | CE do extrato de saturação ≥ 4 e < 7 dS/m (a 25 °C) |
| Sálico | CE ≥ 7 dS/m |
| Sódico | PST = 100 Na⁺/T ≥ 15% |
| Solódico | PST de 6% a menos de 15% |

A própria fonte avisa que, com horizonte sulfúrico, a CE sozinha pode não bastar.

**Profundidade do Neossolo Litólico.** Pelo SiBCS, o Neossolo Litólico tem contato lítico ou lítico fragmentário a até 50 cm da superfície. Por isso o app limita a Zr a 0,5 m quando a classe considerada tem profundidade rasa (regra C3).

## 5a. Semiárido oficial

- **Critérios da SUDENE:** Resolução CONDEL/SUDENE nº 107/2017, mantida pela Resolução nº 150/2021, com dados de 1991 a 2020. Um município entra no Semiárido se atende a pelo menos um critério:
  - chuva média anual ≤ 800 mm;
  - índice de aridez de Thornthwaite ≤ 0,50;
  - déficit hídrico diário em pelo menos 60% dos dias.
- **Lista usada pelo app:** a do IBGE (Quadro Geográfico 2025, camada `CGMAT:qg_2025_080_semiarido`), com 1.477 municípios, já gravada em `dados/bases_agro.json` desde a 1.7.0 e lida por `GeoAgro.contextoMunicipio`.
- **Sem o município:** o app mostra só o indicador "chuva anual ≤ 800 mm" calculado das normais da POWER. É um indicador, não o enquadramento oficial: os outros dois critérios exigem dados que o app não tem.

## 6. ANA: eficiência de referência dos sistemas

Fonte: Agência Nacional de Águas e Saneamento Básico. *Atlas Irrigação: uso da água na agricultura irrigada*. 2. ed. Brasília, DF: ANA, 2021, com valores adaptados de ANA (2013). As eficiências valem "para boas condições de instalação, manejo e operação".

| Método | Sistema | Eficiência |
|---|---|---|
| Superfície | Sulcos abertos | 65% |
| Superfície | Sulcos fechados ou bacias | 75% |
| Superfície | Inundação | 60% |
| Subterrâneo | Gotejamento subterrâneo | 95% |
| Subterrâneo | Subirrigação | 60% |
| Aspersão | Convencional | 80% |
| Aspersão | Mangueiras perfuradas | 85% |
| Aspersão | Canhão ou carretel | 80% |
| Aspersão | Pivô central | 85% |
| Aspersão | Linear | 90% |
| Localizado | Gotejamento | 95% |
| Localizado | Microaspersão | 90% |

Medições de campo na bacia do São Francisco (ANA, 2003) deram médias menores: 79,1% no localizado e 70,3% na aspersão. Por isso o laudo trata a eficiência da tabela como referência de boa operação, não como medida do sistema da propriedade.

## 7. Classes texturais

Fonte: Soil Science Division Staff. *Soil survey manual*. Washington, DC: USDA, 2017 (Handbook 18), cap. 3, p. 122–124. Disponível em https://www.nrcs.usda.gov/sites/default/files/2022-09/SSM-ch3.pdf. Acesso em: 18 dez. 2026.

As frações (areia 2–0,05 mm, silte 0,05–0,002 mm, argila < 0,002 mm) são as mesmas da SBCS. Regras (limite inferior inclusivo):

| Classe (USDA) | Classe (SBCS) | Regra |
|---|---|---|
| Sand | Areia | silte + 1,5 argila < 15 |
| Loamy sand | Areia franca | silte + 1,5 argila ≥ 15 e silte + 2 argila < 30 |
| Sandy loam | Franco-arenosa | (7 ≤ argila < 20, areia > 52 e silte + 2 argila ≥ 30) ou (argila < 7, silte < 50 e silte + 2 argila ≥ 30) |
| Loam | Franca | 7 ≤ argila < 27, 28 ≤ silte < 50 e areia ≤ 52 |
| Silt loam | Franco-siltosa | (silte ≥ 50 e 12 ≤ argila < 27) ou (50 ≤ silte < 80 e argila < 12) |
| Silt | Silte | silte ≥ 80 e argila < 12 |
| Sandy clay loam | Franco-argiloarenosa | 20 ≤ argila < 35, silte < 28 e areia > 45 |
| Clay loam | Franco-argilosa | 27 ≤ argila < 40 e 20 < areia ≤ 45 |
| Silty clay loam | Franco-argilossiltosa | 27 ≤ argila < 40 e areia ≤ 20 |
| Sandy clay | Argiloarenosa | argila ≥ 35 e areia > 45 |
| Silty clay | Argilossiltosa | argila ≥ 40 e silte ≥ 40 |
| Clay | Argila | argila ≥ 40, areia ≤ 45 e silte < 40 |

**Casos de fronteira usados como oráculo** (areia/silte/argila, em %):

| Composição | Classe |
|---|---|
| 40/40/20 | Franca |
| 52/28/20 | Franca |
| 53/27/20 | Franco-argiloarenosa |
| 86/14/0 | Areia |
| 85/15/0 | Areia franca |
| 45/15/40 | Argila |
| 46/14/40 | Argiloarenosa |

A classe "muito argilosa" da SBCS (argila > 60%) fica dentro de "Clay" no triângulo do USDA. O app mostra o nome da SBCS e usa a linha "Clay" da retenção (seção 3.4).
