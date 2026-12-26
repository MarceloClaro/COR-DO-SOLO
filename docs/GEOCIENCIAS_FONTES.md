# Especificação: bacia hidrográfica, magnetismo e índices espectrais (GeoMaker Solo 1.6.0)

Esta especificação cobre as fontes geocientíficas novas da versão 1.6.0: a bacia hidrográfica do ponto (ANA), o campo magnético (anomalia EMAG2v3 da NOAA e modelo IGRF-14) e os índices espectrais do MODIS (MYD13Q1). O módulo é `SOIL/web/geociencias.js` (`GeoCiencias`), configurado por `SOIL/dados/geociencias.json`. Os testes em `SOIL/tests/js/geociencias.test.js` seguem esta ordem. O cruzamento estatístico dessas variáveis com as análises segue [ESTATISTICA_ESPEC.md](ESTATISTICA_ESPEC.md).

## 1. Regras

1. **Só as coordenadas e a data saem do aparelho.** Nenhuma consulta leva nome, CPF, CNPJ ou identificação da amostra.
2. **Falha vira linha, nunca trava.** `levantar` nunca rejeita: serviço fora do ar, tempo esgotado ou resposta inválida viram um item com situação `falhou` e o motivo. O resto continua. O total de falhas conta só os itens `falhou`: ponto fora das bases (`fora`), resposta sem dado (`sem_dados`) e data fora do modelo (`fora_do_intervalo`) são respostas, não falhas. Tempo-limite: 40 s para a ANA e a NOAA e 80 s para o MODIS: a recusa por sobrecarga (HTTP 503) chega em 15 s, e o servidor desiste sozinho aos 60 s, de modo que ainda cabe um segundo pedido inteiro.
   Servidor sobrecarregado (HTTP 502, 503 ou 504) e falha de rede ganham um segundo pedido, dentro do mesmo tempo-limite (`docs/AGUA_SOLO_ESPEC.md`, M10).
3. **Lacuna não é zero.** Valor ausente, de preenchimento (fill) ou fora da faixa válida fica fora da conta e é contado como tal. Nenhum valor é inventado.
4. **Estimativa regional não vira medida.** Cada número sai com a fonte e a resolução. A anomalia magnética (célula de cerca de 3,7 km) e os índices do MODIS (pixel de 250 m) descrevem o entorno, não a amostra. Nenhum deles é alvo de predição.
5. **Nada depois da coleta.** A janela dos índices espectrais termina na data da coleta, e o IGRF é calculado nessa data. Para uma amostra de hoje, a data é hoje.
6. **Hosts liberados.** As consultas vão direto do WebView aos hosts de `dados/territorio.json` (`hosts`), os mesmos de `MainActivity.HOSTS_TERRITORIO` e da CSP de `web/index.html`. Esta versão acrescenta `www.snirh.gov.br` (ANA) e `gis.ngdc.noaa.gov` (NOAA). Os dois respondem com `Access-Control-Allow-Origin: *` (verificado em 13/12/2026).

## 2. Bacia hidrográfica (ANA, SNIRH)

Três consultas em paralelo, pelo ponto:

| Consulta | Serviço | O que devolve |
|---|---|---|
| Divisões | `Divisoes_bacias_hidrograficas/MapServer/identify`, camadas 1, 2 e 3 | meso-região hidrográfica (DME_CD, DME_NM, DME_AR_KM2), micro-região (DMI_CD, DMI_NM, DMI_AR_KM2) e sub-bacia do DNAEE (DNS_DNB_CD, DNS_NU_SUB e DNS_NM; o identify devolve os apelidos "Código da bacia", "Código da subbacia" e "Nome", e os dois formatos são aceitos) |
| Ottobacia | `SPR/BHO2017_5K_AREADRENAGEM/MapServer/0/query` (interseção com o ponto) | código Otto Pfafstetter (COBACIA), trecho que a drena (COTRECHO), área de contribuição direta (NUAREACONT, km²) |
| Trechos | `SPR/BHO2017_5K_TRECHODRENAGEM/MapServer/0/query` (raio de 4,3 km, com geometria) | os trechos de drenagem do entorno: comprimento (NUCOMPTREC, km), distância até a foz pela rede (NUDISTBACT, km), área a montante (NUAREAMONT, km²), ordem de Strahler (NUSTRAHLER), domínio (DEDOMINIAL) e nome do rio (NORIOCOMP) |

O raio de 4,3 km cobre o quadrado de 6 km × 6 km do mapa de relevo (3 km × √2). Os campos vêm do dicionário da BHO 2017 5k (versão 01.05 de 20/06/2018).

Interpretação:

- **Trecho da ottobacia**: o trecho cujo COTRECHO é o da ottobacia do ponto. Dele saem a área a montante, a ordem de Strahler, a distância até a foz, o domínio e o nome do rio. Se ele não estiver entre os trechos do raio, esses campos ficam nulos (nunca se usa outro trecho no lugar).
- **Distância à drenagem**: a menor distância do ponto a qualquer trecho do raio, em metros, numa projeção plana local (equiretangular centrada no ponto, raio 6371008,8 m), segmento a segmento. O erro dessa aproximação é menor que 1 m dentro do raio. Sem trecho no raio, a distância é nula e o texto diz "nenhum curso d'água da BHO num raio de 4,3 km".
- **Maior curso d'água do raio**: o de maior ordem de Strahler (no empate, o mais próximo), com a distância.
- **Situação**: `fora` quando as divisões e a ottobacia responderam vazias e não há trecho no raio (no mar, fora do Brasil), sem números; `falhou` só quando as três consultas falharam; resposta parcial é `ok`, com a lista do que falhou no texto.
- Sem a ottobacia (consulta falhou), não se sabe qual trecho drena o ponto: os campos do trecho ficam nulos, mas a distância à drenagem continua valendo.
- Consulta de trechos sem resposta não é "nenhum curso d'água": o texto diz que ela falhou e a distância fica nula.

Limites: a BHO 5k vem de cartografia de 1:25.000 a 1:50.000. Cursos d'água menores que isso, canais artificiais e a drenagem do próprio talhão não aparecem. A distância é à linha da BHO, não à margem real.

## 3. Campo magnético

### 3.1 Anomalia magnética (EMAG2v3)

Consulta `EMAG2v3/MapServer/identify` pelo ponto nas camadas 3 (anomalia a 4 km de altitude, "Upward Continued"), 7 (código da fonte dos dados) e 8 (erro estimado). Valores conferidos em 13/12/2026: no ponto (−5,26; −40,78), anomalia de −15,41 nT, código 19 (Getech) e erro de 116 nT.

- O valor é o da célula de 2 minutos de arco que contém o ponto, sem interpolação.
- "NoData", 99999 ou código 999 significam sem dado. Código 888 é fonte ambígua (borda entre compilações); o valor sai, com o aviso.
- O erro estimado (nT) sai sempre ao lado do valor. Quando |anomalia| ≤ erro, o texto diz que a anomalia não se distingue de zero. Código de fonte fora da tabela do readme: a origem fica nula, sem palpite.
- Unidades e códigos: `EMAG2_readme.txt` da NOAA (o erro é em nT; 999 = sem dado, com anomalia 99999 e erro −999; 888 = ambíguo, com erro −888).

### 3.2 Mapa magnético

`EMAG2v3/MapServer/export` da camada 3 numa janela de 2° de latitude centrada no ponto, quadrada em km (a largura em longitude é 2°/cos φ), pedida em `imageSR=3857` para o servidor não alterar a janela, com 512 × 512 pixels. A legenda vem de `EMAG2v3/MapServer/legend` (rampa de −200 nT ou menos a +200 nT ou mais). O mapa é regional: mostra estruturas de dezenas de quilômetros, não o talhão.

### 3.3 Campo principal (IGRF-14)

Calculado no aparelho, sem rede, com os coeficientes oficiais do IGRF-14 (IAGA, `igrf14coeffs.txt`) embarcados em `dados/geociencias.json`: modelos de 2000 a 2025 e a variação secular de 2025 a 2030 (grau 13).

- Coeficientes de uma data: interpolação linear no tempo entre os modelos de 5 em 5 anos (de 1º de janeiro a 1º de janeiro); depois de 2025, o modelo de 2025 mais a variação secular vezes os anos decorridos. Fora de 2000 a 2030: nulo, com o motivo.
- Coordenadas geodésicas WGS84 convertidas em geocêntricas; síntese em harmônicos esféricos com as funções de Legendre semi-normalizadas de Schmidt; componentes voltadas ao elipsoide.
- Saída: X (norte), Y (leste), Z (para baixo), H, F em nT; declinação D e inclinação I em graus.
- Conferência: `ferramentas/gerar_geociencias.py` grava os valores esperados pelo pacote ppigrf (implementação independente) em oito pontos e datas. Diferença tolerada: 0,01 nT e 0,00001° (a diferença medida foi de 0,0002 nT).
- No polo geográfico (|latitude| > 89,999°) a declinação não é definida: o campo não é calculado, com esse motivo.
- Uso no laudo: azimute verdadeiro = rumo magnético + D (D negativo é declinação oeste). Com |I| < 30°, o ponto está em baixa latitude magnética e o laudo avisa que as anomalias aparecem deslocadas em relação às fontes.

O IGRF descreve só o campo principal, gerado no núcleo. O campo medido no local soma a anomalia crustal (dezenas a centenas de nT) e a variação diurna. Por variar pouco no espaço, as grandezas do IGRF são contexto e não entram como preditoras.

## 4. Índices espectrais (MODIS MYD13Q1, satélite Aqua)

**Satélite.** Até a 1.7.0, o app usava o Terra (MOD13Q1). A NASA encerrou as observações dele em 1º de dezembro de 2026 (NASA, 2026b), e a última composição de 16 dias começa em 17/11/2026: em quatro meses a janela de 150 dias ficaria vazia. Desde a 1.8.0, o NDVI, os índices, a produção primária (MYD17A3HGF) e o mapa do GIBS (`MODIS_Aqua_L3_NDVI_16Day`) vêm do Aqua, que tem os mesmos produtos, bandas, pixels e algoritmo, com as composições deslocadas em 8 dias. A série do Aqua começa em julho de 2002 e cobre qualquer visita feita com o app. A análise salva com o Terra continua citando o Terra: a referência segue a fonte guardada com cada número, e, com os dois satélites no mesmo laudo, o ano leva letra (NBR 10520).

**Prazo.** O Aqua também tem fim previsto: setembro de 2027, na projeção da NASA (2025). O sucessor é o VIIRS do NOAA-21 e do NOAA-20 (VJ213A1 e VJ113A1, pixel de 500 m; NASA, 2026a). Antes disso o app precisa de nova troca. Sem ela, os índices saem como falha do serviço, porque a consulta tem data. O mapa do GIBS é pedido sem data: ele continuaria mostrando a última composição do Aqua.

**Composição com defeito.** Quando o serviço do ORNL não consegue ler uma composição, ele recusa inteiro todo pedido cuja janela a inclui (HTTP 400, com a data no corpo da resposta). Em 25/12/2026 era o caso da composição de 25/11/2026: sem tratamento, toda visita recente ficaria sem NDVI e sem índices. O app pede então a série de novo sem ela, em duas partes, antes e depois da data (`GeoTerritorio.buscarSerie`, com o gêmeo `territorio.buscar_serie`):

- vale para até três datas seguidas, e só se refaz o pedido dentro do primeiro tempo-limite. As partes ficam com o que resta de 120 s, o que o laudo espera pelos mapas;
- a parte de depois só é pedida quando cabe outra composição nela, 13 dias ou mais depois da data com defeito (o menor intervalo, na virada do ano);
- a parte que não responder fica de fora, e a outra vale; sem nenhuma composição lida, a série é falha, com o motivo;
- o texto diz o que faltou: “Ficou de fora, por falha do serviço: composição de 25/11/2026; período de 26/11/2026 a 25/12/2026.”

O período sem composição nenhuma também volta como HTTP 400 (“No data available”): é resposta, com a situação `sem_dados`, não falha.

**Um pedido só.** Uma consulta ao ORNL DAAC (`MYD13Q1/subset`), sem dizer a banda, na janela de 150 dias que termina na data da coleta (até 10 composições de 16 dias). O serviço devolve então todas as bandas, como no exemplo da [documentação oficial](https://modis.ornl.gov/data/modis_webservice.html) (`"band": "all"`), em cerca de 16 kB, e o app lê seis: NDVI, EVI, refletância do vermelho (banda 1), do infravermelho próximo (banda 2), do infravermelho médio de 2,1 µm (banda 7) e a confiabilidade do pixel. Nomes, faixas válidas e escala (0,0001) conferidos na listagem oficial das bandas. Até 26/12/2026 eram seis pedidos, um por banda: com o servidor sobrecarregado, cada consulta trazia umas bandas e perdia outras.

Para cada composição (data), com os valores dentro da faixa válida:

| Índice | Fórmula | Referência |
|---|---|---|
| NDVI | banda oficial; conferido com (NIR − V)/(NIR + V) | Rouse et al. (1974) |
| EVI | banda oficial | Huete et al. (2002) |
| SAVI | 1,5 (NIR − V)/(NIR + V + 0,5) | Huete (1988), L = 0,5 |
| MSAVI | [2 NIR + 1 − √((2 NIR + 1)² − 8 (NIR − V))]/2 | Qi et al. (1994) |
| NBR | (NIR − SWIR)/(NIR + SWIR), SWIR = 2,1 µm | Key e Benson (2006) |

- **Qualidade**: entram só as composições com confiabilidade 0 (boa) ou 1 (marginal). As nubladas (3), com neve (2) ou sem dado (−1) ficam fora e são contadas. Se a banda de confiabilidade faltar na resposta, entram todas as composições válidas, o resultado sai marcado `sem_controle_qualidade`, e a nota da tabela do laudo diz que não houve essa conferência.
- **Conferência**: se o NDVI calculado das refletâncias diferir do oficial em mais de 0,02, a composição fica fora (bandas desencontradas) e é contada.
- **Resumo**: média, mínimo e máximo de cada índice nas composições aceitas, com o número delas e as datas. Sem composição aceita: situação `sem_dados`.
- Faltando vermelho ou NIR: só NDVI e EVI (oficiais); SAVI, MSAVI e NBR ficam nulos. Faltando as bandas oficiais, o resumo sai com o que houver (o EVI sozinho, ou SAVI, MSAVI e NBR das refletâncias). O NDVI médio é sempre o da banda oficial; o NDVI calculado das refletâncias fica em cada composição, para conferência. O texto diz de que índices as bandas não vieram.
- Registro sem valor numérico não cria composição. Composição sem nenhum valor válido é contada como "sem valor válido".
- Pedido sem resposta, ou resposta sem nenhuma das bandas dos índices: situação `falhou`.
- Consulta repetida: a bacia, o magnetismo ou os índices que não responderem, ou que voltarem mais incompletos, ficam com a resposta da consulta anterior e a data dela (`GeoCiencias.completar`; `docs/AGUA_SOLO_ESPEC.md`, M9).
- **WDVI** (Clevers, 1989) não é calculado: ele exige a inclinação da linha do solo (razão NIR/vermelho do solo nu do próprio talhão), que o app não mede. Usar uma inclinação genérica produziria um número sem base. O NDWI de Gao (1,24 µm) e o de McFeeters (verde) também não, porque o produto não traz essas bandas.

Verificação: o formato da resposta (`subset[].calendar_date`, `data[0]`) e o NDVI foram conferidos ao vivo em 11/12/2026. Em 13/12/2026 o servidor do ORNL estava fora do ar; as outras bandas seguem a listagem oficial (cópia de 14/11/2026), e os testes usam respostas sintéticas nesse formato, declaradas como tais em `tests/geociencias/respostas.json`.

## 5. Mapa de drenagem

O app desenha os trechos da BHO sobre o mapa topográfico do relevo (`GeoTerritorio.imagemTerreno`, mesma janela de 6 km), sem consulta extra: linhas azuis com espessura crescente com a ordem de Strahler e o trecho da ottobacia destacado.

## 6. Variáveis para a estatística

`variaveis(levantamento)` devolve uma linha com as colunas de `CAMPOS_VARIAVEIS`, nesta ordem. Ausência é nulo: fonte que falhou deixa as colunas dela nulas (inclusive `esp_composicoes`, que só vale 0 quando o serviço respondeu e nenhuma composição passou), e os campos do trecho só vêm do trecho da ottobacia, nunca do trecho mais próximo. Com código 888 a anomalia entra e o erro fica nulo.

| Coluna | Unidade | Uso |
|---|---|---|
| `geo_consulta_utc` | data e hora | contexto |
| `bacia_micro`, `bacia_meso` | categoria | covariável (comparação entre grupos) |
| `bacia_ottobacia` | código | contexto |
| `bacia_area_montante_km2` | km² | covariável |
| `bacia_strahler` | ordem | covariável |
| `bacia_dist_foz_km` | km | covariável |
| `bacia_dist_drenagem_m` | m | covariável |
| `mag_anomalia_nT` | nT | covariável (célula de 3,7 km) |
| `mag_erro_nT` | nT | contexto |
| `igrf_declinacao_graus`, `igrf_inclinacao_graus`, `igrf_intensidade_nT` | graus, nT | contexto |
| `esp_ndvi`, `esp_evi`, `esp_savi`, `esp_msavi`, `esp_nbr` | adimensional | covariável (pixel de 250 m) |
| `esp_composicoes` | número | contexto (qualidade) |

## 7. O que foi e o que não foi verificado

- Verificado ao vivo em 13/12/2026: CORS dos dois hosts novos; respostas da ANA nos pontos (−5,26; −40,78), (−5,18; −40,68) e no mar (−3; −38); os nomes dos campos da camada do DNAEE (descrição da camada 3); identify, export e legenda do EMAG2v3; o readme oficial do EMAG2v3.
- Verificado com oráculo independente: IGRF-14 (ppigrf 2.2.0, que lê o arquivo do IGRF-14 do próprio pacote).
- Testes de mutação do módulo: 81 alterações deliberadas do código; os testes pegam 75. As 6 que passam são equivalentes na prática (primeira resposta quando o serviço repete a camada ou a feição, primeiro valor do pixel quando só vem um pixel, checagem de erro já coberta pela checagem de formato) ou já descrita acima (`mag_anomalia_nT` fora da situação `ok` já é nula).
- Verificado ao vivo em 25/12/2026, pelo próprio app: as seis bandas do MOD13Q1 (Terra) num ponto de Teresina.
- Verificado em 25/12/2026: o ORNL oferece o MYD13Q1 e o MYD17A3HGF (lista oficial de produtos, cópia de 14/11/2026), e o mapa do Aqua no GIBS responde com a composição de 25/11/2026 e a mesma escala de cores do Terra. As seis bandas do [MYD13Q1](https://lpdaac.usgs.gov/products/myd13q1v061/) e a `Npp_500m` do [MYD17A3HGF](https://lpdaac.usgs.gov/products/myd17a3hgfv061/) têm os nomes, as faixas válidas e a escala que o app usa.
- Verificado ao vivo em 25/12/2026, das 23h08 às 23h20 (UTC), no serviço do ORNL: as seis bandas na listagem do MYD13Q1; a série do NDVI do Aqua no ponto de Teresina, com oito composições de 20/07 a 09/11/2026 e média de 0,63, a mesma do Terra no período; a produção primária do MYD17A3HGF, que nesse ponto vem com o código 32762 (área urbana ou construída) de 2022 a 2025; a recusa de todo pedido que inclui a composição de 25/11/2026, em Teresina e em Campinas; a recusa do período sem composição; e a liberação de CORS também nas recusas, sem a qual o app não leria o motivo.
- O serviço oscilou nesse dia: fora do ar das 22h55 às 23h08 (HTTP 502), depois lento, com 35 a 55 s por pedido, e de novo sem resposta em 60 s às 23h30. O próprio servidor desiste aos 60 s: esperar mais no app não adiantaria.
- Verificado ao vivo em 26/12/2026, das 0h05 às 0h09 (UTC), pelo código do projeto: em Sorriso (−12,54; −55,72), o serviço recusou a janela com a composição de 25/11/2026, e a série refeita sem ela trouxe sete composições de 05/08 a 09/11/2026 (NDVI médio de 0,34). A mesma recusa apareceu em Teresina e em Passo Fundo (−28,26; −52,41). Dos 11 pedidos, 5 voltaram com HTTP 503 em 15 s, sem segundo pedido, e 4 das 5 camadas ficaram sem resposta: daí a regra M10. Com ela, das 0h14 às 0h19, com o serviço ainda devolvendo HTTP 503, vieram 4 das 5: o NDVI de Campinas (0,18), Sorriso (0,34) e Passo Fundo (0,24), cada um com sete composições, e a produção primária de Teresina.
- Verificado ao vivo em 26/12/2026, das 0h22 às 0h31 (UTC), no ponto de Teresina, ainda com um pedido por banda: em quatro consultas seguidas, o serviço recebeu mais de 90 pedidos, e os índices terminaram só com o EVI, porque cada consulta trocava as bandas da anterior. No mesmo intervalo, três pedidos sem a banda: um voltou com HTTP 503 em 15 s, e dois trouxeram as oito composições de 20/07 a 09/11/2026 com as doze bandas, em 35 e 49 s, o tempo que um pedido de uma banda só levava naquela hora. Daí o pedido único.

## 8. Referências

AGÊNCIA NACIONAL DE ÁGUAS (Brasil). **Base Hidrográfica Ottocodificada Multiescalas 2017 5k (BHO 2017 5k)**. Versão 01.05. Brasília: ANA, 2018. Serviço do SNIRH. Disponível em: https://www.snirh.gov.br/arcgis/rest/services/SPR. Acesso em: 13 dez. 2026.

CLEVERS, J. G. P. W. The application of a weighted infrared-red vegetation index for estimating leaf area index by correcting for soil moisture. **Remote Sensing of Environment**, v. 29, n. 1, p. 25-37, 1989.

DIDAN, K. **MODIS/Aqua Vegetation Indices 16-Day L3 Global 250m SIN Grid V061**. NASA EOSDIS Land Processes DAAC, 2021. DOI: 10.5067/MODIS/MYD13Q1.061. (Consultas até a 1.7.0: MODIS/Terra, DOI 10.5067/MODIS/MOD13Q1.061.)

HUETE, A. R. A soil-adjusted vegetation index (SAVI). **Remote Sensing of Environment**, v. 25, n. 3, p. 295-309, 1988.

HUETE, A. et al. Overview of the radiometric and biophysical performance of the MODIS vegetation indices. **Remote Sensing of Environment**, v. 83, n. 1-2, p. 195-213, 2002.

INTERNATIONAL ASSOCIATION OF GEOMAGNETISM AND AERONOMY. Working Group V-MOD. **International Geomagnetic Reference Field: 14th generation (IGRF-14)**. 2024. DOI: 10.5281/zenodo.14012302.

KEY, C. H.; BENSON, N. C. Landscape assessment (LA). In: LUTES, D. C. et al. **FIREMON**: fire effects monitoring and inventory system. Fort Collins: USDA Forest Service, 2006. (General Technical Report RMRS-GTR-164-CD).

MEYER, B.; SALTUS, R.; CHULLIAT, A. **EMAG2v3**: Earth Magnetic Anomaly Grid (2-arc-minute resolution). Version 3. Boulder: NOAA National Centers for Environmental Information, 2017. DOI: 10.7289/V5H70CVX.

MEYER, B.; CHULLIAT, A.; SALTUS, R. Derivation and error analysis of the Earth Magnetic Anomaly Grid at 2 arc min resolution version 3 (EMAG2v3). **Geochemistry, Geophysics, Geosystems**, v. 18, n. 12, 2017. DOI: 10.1002/2017GC007280.

NASA. **Terra: the end of an era**. NASA Science, 29 dez. 2025. Disponível em: https://science.nasa.gov/science-research/earth-science/terra-the-end-of-an-era. Acesso em: 25 dez. 2026.

NASA. **New: Terra observations ended December 1, 2026**. Earthdata, 2 dez. 2026. Disponível em: https://www.earthdata.nasa.gov/data/alerts-outages/new-terra-observations-ended-december-1-2026. Acesso em: 25 dez. 2026.

NASA. **MODIS transition resources**. Earthdata, 19 nov. 2026. Disponível em: https://www.earthdata.nasa.gov/data/instruments/modis/transition-resources. Acesso em: 25 dez. 2026.

ORNL DAAC. **MODIS and VIIRS Land Products Global Subsetting and Visualization Tool**. Oak Ridge: ORNL DAAC, 2018. DOI: 10.3334/ORNLDAAC/1379.

QI, J. et al. A modified soil adjusted vegetation index. **Remote Sensing of Environment**, v. 48, n. 2, p. 119-126, 1994.

ROUSE, J. W. et al. Monitoring vegetation systems in the Great Plains with ERTS. In: EARTH RESOURCES TECHNOLOGY SATELLITE-1 SYMPOSIUM, 3., 1973, Washington. **Proceedings** [...]. Washington: NASA, 1974. p. 309-317. (NASA SP-351).

STRAHLER, A. N. Quantitative analysis of watershed geomorphology. **Transactions, American Geophysical Union**, v. 38, n. 6, p. 913-920, 1957.
