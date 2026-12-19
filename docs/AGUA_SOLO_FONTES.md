# Água no solo, evaporação, irrigação e salinidade: fontes verificadas

As fontes abaixo foram conferidas em 18/12/2026, antes de qualquer linha de código da versão 1.8.0. Cada valor usado pelo app (tabelas em `SOIL/dados/agua.json`) vem de uma destas páginas oficiais. Se um valor não está na fonte, o app não o inventa: a cultura ou o solo fica **sem parâmetro** e o laudo diz isso.

O ponto de teste é Crateús (CE), −5,178° e −40,678°. A visita de teste é uma coleta em **16/12/2026**.

| Fonte | O que o app usa | Onde entra |
|---|---|---|
| NASA POWER, API diária por ponto (v2.10.6) | Chuva, temperaturas, orvalho, umidade, vento, radiação, pressão, umidade do solo (GWETTOP, GWETROOT, GWETPROF) e evaporação da superfície (EVLAND) | Produto `agua_solo` da consulta "Na coleta" |
| NASA POWER, API mensal por ponto (v2.10.1) | Normais de 25 anos (temperaturas médias, orvalho, vento, radiação, pressão e chuva) | Planejamento mensal da irrigação |
| FAO-56 (Allen et al., 1998) | ET0, Kc, ajuste do Kc ao clima, água disponível, depleção, balanço diário, evaporação do solo exposto, salinidade da água × solo | Todos os cálculos de água |
| FAO-29 (Ayers e Westcot, 1985) | Classes da água de irrigação, fração de lixiviação, lâmina com lixiviação | Salinidade e sodicidade |
| SiBCS (Embrapa, 2018; a edição de 2025 mantém os critérios) | Caráter salino, sálico, sódico e solódico | Salinidade do solo |
| ANA, Atlas Irrigação (2017 e 2021) | Eficiência de referência de cada sistema de irrigação | Lâmina bruta |
| MAPA, IN SPA 1/2022 (já usada na 1.7.0) | Água disponível (AD, mm/cm) a partir da granulometria | Capacidade de água do solo |
| USDA, Soil Survey Manual (2017), cap. 3 | Classes texturais (as mesmas faixas de areia, silte e argila da SBCS) | Escolha da linha da Tabela 19 do FAO-56 |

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

## 3. FAO-56: evapotranspiração e manejo da água no solo

Fonte: Allen, R. G.; Pereira, L. S.; Raes, D.; Smith, M. *Crop evapotranspiration: guidelines for computing crop water requirements*. Roma: FAO, 1998 (Irrigation and Drainage Paper 56). Disponível em https://www.fao.org/4/x0490e/x0490e00.htm. Acesso em: 18 dez. 2026.

### 3.1 Coeficiente de cultivo (cap. 6)

**Ajuste do Kc da fase intermediária ao clima (Eq. 62):**

> Kc mid = Kc mid (Tab) + [0,04 (u2 − 2) − 0,004 (RHmin − 45)] (h/3)^0,3

**Limites de validade:**
- 1 ≤ u2 ≤ 6 m/s e 20 ≤ RHmin ≤ 80%. Os limites "should be observed".
- 0,1 m < h < 10 m. Abaixo de 0,1 m, a Eq. 62 "should not be applied".

**Umidade relativa mínima (Eq. 63):** RHmin = 100 · e°(Tdew) / e°(Tmax). A Eq. 64 troca Tdew por Tmin quando falta o orvalho; a POWER traz o orvalho, então o app usa a Eq. 63.

**Exemplos oficiais usados como oráculo nos testes:**

| Exemplo | Entradas | Kc mid resultante |
|---|---|---|
| Milho em Mocha (Iêmen) | Kc 1,20, h 2 m, u2 4,6 m/s, RHmin 44% | 1,30 |
| Milho em Taipei (Taiwan) | Kc 1,20, h 2 m, u2 1,3 m/s, RHmin 75% | 1,07 |
| Feijão seco em Kimberly (EUA), Quadro 15 | Kc 1,15, h 0,4 m, u2 2,2 m/s, RHmin 30% | 1,19 |

**Tabela 12 (culturas do app).** Os valores são Kc ini / Kc mid / Kc end e a altura máxima h, em m. Quando a linha não traz o Kc ini, vale o valor do grupo.

| Cultura do app | Linha do FAO-56 | Kc ini | Kc mid | Kc end | h (m) |
|---|---|---|---|---|---|
| Soja | Soybeans | 0,40 (grupo das leguminosas) | 1,15 | 0,50 | 0,5–1,0 |
| Milho | Maize, field (grain) | 0,30 (grupo dos cereais) | 1,20 | 0,60–0,35 | 2 |
| Feijão | Beans, dry and pulses | 0,4 | 1,15 | 0,35 | 0,4 |
| Feijão-caupi | Green gram and cowpeas | 0,40 (grupo) | 1,05 | 0,60–0,35 | 0,4 |
| Arroz irrigado | Rice | 1,05 | 1,20 | 0,90–0,60 | 1 |
| Trigo | Spring wheat | 0,30 (grupo) | 1,15 | 0,25–0,4 | 1 |
| Café | Coffee, bare ground cover | 0,90 | 0,95 | 0,95 | 2–3 |
| Cana-de-açúcar | Sugar cane | 0,40 | 1,25 | 0,75 | 3 |
| Algodão | Cotton | 0,35 (grupo das fibras) | 1,15–1,20 | 0,70–0,50 | 1,2–1,5 |
| Mandioca | Cassava, year 1 | 0,3 | 0,80 | 0,30 | 1,0 |
| Sorgo | Sorghum, grain | 0,30 (grupo) | 1,00–1,10 | 0,55 | 1–2 |
| Citros | Citrus, no ground cover, 70% canopy | 0,70 | 0,65 | 0,70 | 4 |
| Banana | Banana, 1st year | 0,50 | 1,10 | 1,00 | 3 |
| Coco | Palm trees | 0,95 | 1,00 | 1,00 | 8 |
| Cacau | Cacao | 1,00 | 1,05 | 1,05 | 3 |
| Pastagens | Grazing pasture, rotated grazing | 0,40 | 0,85–1,05 | 0,85 | 0,15–0,30 |
| Hortaliças | Small vegetables (grupo); h de Lettuce | 0,7 | 1,05 | 0,95 | 0,3 |

**Culturas do app sem linha no FAO-56:** arroz de sequeiro, caju, açaí, eucalipto e palma forrageira. A linha "Rice" é de arroz inundado. Coco usa a linha genérica "Palm Trees", o que o laudo informa como aproximação.

### 3.2 Água disponível e depleção (cap. 8)

| Equação | Fórmula |
|---|---|
| 82 | TAW = 1000 (θFC − θWP) Zr |
| 83 | RAW = p · TAW |
| 84 | Ks = (TAW − Dr) / ((1 − p) TAW), quando Dr > RAW; senão Ks = 1 |
| 85 | Dr,i = Dr,i−1 − (P − RO)i − Ii − CRi + ETc,i + DPi |
| 86 | 0 ≤ Dr,i ≤ TAW |
| 87 | Dr,0 a partir de θ medido (sem medição, o app roda os dois extremos) |

**Outras regras do capítulo:**
- O p da Tabela 22 vale para ETc ≈ 5 mm/dia. Para outro ETc: p = p tab + 0,04 (5 − ETc), entre 0,1 e 0,8.
- Ajuste do p pela textura: "for fine textured soils (clay) the p values listed in Table 22 can be reduced by 5-10%, while for more coarse textured soils (sand), they can be increased by 5-10%". O app usa o menor ajuste, 5%.
- Ascensão capilar: "CR can normally be assumed to be zero when the water table is more than about 1 m below the bottom of the root zone". Em solo de drenagem imperfeita ou má, o laudo avisa que essa hipótese pode falhar.
- Logo depois de chuva forte ou irrigação, o solo está na capacidade de campo (Dr = 0).
- A irrigação que repõe só a depleção não gera percolação: o Exemplo 38 aplica 27 mm e DP = 0.

**Nota 1 da Tabela 22 (qual Zr usar):** "The larger values for Zr are for soils having no significant layering or other characteristics that can restrict rooting depth. The smaller values for Zr may be used for irrigation scheduling and the larger values for modeling soil water stress or for rainfed conditions." É a base da regra C3: Zr mínima para o manejo da irrigação, Zr máxima para o sequeiro, salvo restrição do solo.

**Oráculo do balanço** (exemplo do tomate do capítulo 8):
- TAW = 160 mm, RAW = 64 mm (p = 0,4), Dr inicial = 55 mm, ETc = 6 mm/dia, sem chuva;
- Dr no fim de cada dia: 61,0; 67,0; 72,8; 78,3; 83,4; 88,2; 92,6; 96,9; 100,8; 104,5;
- Ks: 1,00; 1,00; 0,97; 0,91; 0,85; 0,80; 0,75; 0,70; 0,66; 0,62.

**Tabela 22 (culturas do app).** Zr é a profundidade efetiva das raízes, em m. p é a fração da TAW consumida sem estresse.

| Cultura do app | Linha do FAO-56 | Zr (m) | p |
|---|---|---|---|
| Soja | Soybeans | 0,6–1,3 | 0,50 |
| Milho | Maize, field | 1,0–1,7 | 0,55 |
| Feijão | Beans, dry | 0,6–0,9 | 0,45 |
| Feijão-caupi | Green gram and cowpeas | 0,6–1,0 | 0,45 |
| Arroz irrigado | Rice | 0,5–1,0 | 0,20 (da saturação) |
| Trigo | Spring wheat | 1,0–1,5 | 0,55 |
| Café | Coffee | 0,9–1,5 | 0,40 |
| Cana-de-açúcar | Sugar cane | 1,2–2,0 | 0,65 |
| Algodão | Cotton | 1,0–1,7 | 0,65 |
| Mandioca | Cassava, year 1 | 0,5–0,8 | 0,35 |
| Sorgo | Sorghum, grain | 1,0–2,0 | 0,55 |
| Citros | Citrus, 70% canopy | 1,2–1,5 | 0,50 |
| Banana | Banana | 0,5–0,9 | 0,35 |
| Coco | Palm trees | 0,7–1,1 | 0,65 |
| Cacau | Cacao | 0,7–1,0 | 0,30 |
| Pastagens | Grazing pasture | 0,5–1,5 | 0,60 |
| Hortaliças | Lettuce | 0,3–0,5 | 0,30 |

O p do arroz é fração da saturação, não da TAW. Por isso o app não roda o balanço de depleção para arroz irrigado por inundação.

### 3.3 Evaporação do solo exposto (cap. 7)

**Equações (coeficiente dual):**
- TEW = 1000 (θFC − 0,5 θWP) Ze (Eq. 73), com Ze de 0,10 a 0,15 m.
- Kr = 1 enquanto De ≤ REW. Depois: Kr = (TEW − De) / (TEW − REW).
- Ke = Kr (Kc max − Kcb) ≤ few · Kc max.
- De começa em 0 logo após chuva forte e em TEW após longo período seco.

**Oráculo** (solo franco exposto, Exemplo 35 do capítulo 7):
- TEW = 20 mm, REW = 9 mm, ET0 = 4,5 mm/dia, Kc max = 1,20, Kcb = 0,15, few = 1, De inicial = 0;
- De no fim de cada dia: 4,73; 9,45; 13,98; 16,57; 18,04; 18,88; 19,36; 19,64; 19,79; 19,88.

**Tabela 19, características de água do solo** (θ em m³/m³; REW e TEW em mm, com Ze = 0,10 m):

| Classe | θFC | θWP | θFC − θWP | REW | TEW |
|---|---|---|---|---|---|
| Sand | 0,07–0,17 | 0,02–0,07 | 0,05–0,11 | 2–7 | 6–12 |
| Loamy sand | 0,11–0,19 | 0,03–0,10 | 0,06–0,12 | 4–8 | 9–14 |
| Sandy loam | 0,18–0,28 | 0,06–0,16 | 0,11–0,15 | 6–10 | 15–20 |
| Loam | 0,20–0,30 | 0,07–0,17 | 0,13–0,18 | 8–10 | 16–22 |
| Silt loam | 0,22–0,36 | 0,09–0,21 | 0,13–0,19 | 8–11 | 18–25 |
| Silt | 0,28–0,36 | 0,12–0,22 | 0,16–0,20 | 8–11 | 22–26 |
| Silt clay loam | 0,30–0,37 | 0,17–0,24 | 0,13–0,18 | 8–11 | 22–27 |
| Silty clay | 0,30–0,42 | 0,17–0,29 | 0,13–0,19 | 8–12 | 22–28 |
| Clay | 0,32–0,40 | 0,20–0,24 | 0,12–0,20 | 8–12 | 22–29 |

A Tabela 19 não traz franco-argiloarenosa (sandy clay loam), franco-argilosa (clay loam) nem argiloarenosa (sandy clay). Para essas classes, o app não estima a evaporação do solo exposto e mostra só a EVLAND.

### 3.4 Salinidade (cap. 8)

**Rendimento relativo (Eq. 89):** Y = 100 − b (ECe − ECe limiar), em %.
- ECe é a condutividade elétrica do extrato de saturação, em dS/m.
- b é a perda de rendimento por dS/m acima do limiar.

**Salinidade esperada no solo (Eq. 93):** ECe ≈ 1,5 ECw, para fração de lixiviação de 15 a 20%.

**Tabela 23 (culturas do app).** A coluna "Tolerância" é a classe da tabela: S sensível, MS moderadamente sensível, MT moderadamente tolerante, T tolerante.

| Cultura do app | Linha | ECe limiar (dS/m) | b (%/(dS/m)) | Tolerância |
|---|---|---|---|---|
| Feijão | Beans | 1,0 | 19 | S |
| Feijão-caupi | Cowpea | 4,9 | 12 | MT |
| Soja | Soybeans | 5,0 | 20 | MT |
| Milho | Maize | 1,7 | 12 | MS |
| Sorgo | Sorghum | 6,8 | 16 | MT |
| Arroz irrigado | Rice (paddy) | 3,0 | 12 | S |
| Trigo | Wheat | 6,0 | 7,1 | MT |
| Algodão | Cotton | 7,7 | 5,2 | T |
| Cana-de-açúcar | Sugar cane | 1,7 | 5,9 | MS |
| Citros | Orange | 1,7 | 16 | S |

**Sem limiar na Tabela 23:**
- banana, café e palmeiras: a tabela traz "-";
- mandioca, cacau, caju, açaí, eucalipto, palma forrageira, pastagens (espécie não informada) e hortaliças (grupo).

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
- aspersão (Na⁺, mmol_c/L): < 3 nenhuma; > 3 leve a moderada.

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
  - A ECe para Y% vem da Eq. 89 invertida: limiar + (100 − Y)/b. Para o milho a 90%: 1,7 + 10/12 ≈ 2,5 dS/m.
- **Eq. 7:** AW = ET / (1 − LR), a lâmina aplicada para atender à ET e à lixiviação.
  - Exemplo do texto: milho com ECw 1,2 dS/m e ET 800 mm pede cerca de 890 mm.
- A chuva que excede a ET lixivia sais.

## 5. SiBCS: atributos de salinidade e sodicidade

Fonte: Santos, H. G. et al. *Sistema Brasileiro de Classificação de Solos*. 5. ed. Brasília, DF: Embrapa, 2018. A edição de 2025 mantém estes critérios.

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

A classe "muito argilosa" da SBCS (argila > 60%) fica dentro de "Clay" no triângulo do USDA. O app mostra o nome da SBCS e usa a linha "Clay" da Tabela 19.
