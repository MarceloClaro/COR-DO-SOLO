# Imóvel, mapa síntese e divisão da área por melhor uso (GeoMaker Solo 1.8.0)

Especificação (SDD) do pedido: "unificação das informações levantadas, gere um mapa total e parcelamento de acordo
com melhor uso da área; busque se a coordenada possui registros no CAR ou outro banco de dados oficial para extrair
as coordenadas da propriedade".

O "parcelamento" aqui é uma **divisão técnica da área por uso indicado** (zoneamento de triagem). Não é
desmembramento, loteamento nem georreferenciamento para registro: esses exigem profissional habilitado, ART e os
procedimentos do INCRA e do cartório. O laudo diz isso com essas palavras.

Módulos: `web/imovel.js` (UMD ES5, `GeoImovel`) e o gêmeo `geomaker_solo/imovel.py`, com paridade conferida em
`tests/test_imovel.py` (`tests/imovel_paridade.js`). Tabelas em `dados/imovel.json` (vai para `web/dados.js` pela
`ferramentas/sincronizar_web.py`). Testes do app em `tests/js/imovel.test.js`.

## 1. Fontes verificadas (dezembro de 2026)

| Fonte | Serviço | Situação verificada |
| --- | --- | --- |
| CAR (SICAR, Serviço Florestal Brasileiro) | WFS `https://geoserver.car.gov.br/geoserver/sicar/ows`, camada `sicar:sicar_imoveis_{uf}`, geometria `geo_area_imovel` | Respondeu em 11/12/2026 (ponto de Crateús, CE, dentro do imóvel `CE-2304103-E3D8…`, 163,9 ha, ativo, 2,05 módulos fiscais; resposta guardada em `tests/territorio/respostas.json`). De 18 a 19/12/2026 o servidor recusou a conexão a partir do ambiente de desenvolvimento (fora do Brasil); no aparelho a consulta segue igual. |
| SIGEF (INCRA) | WFS `https://geoportal.incra.gov.br/geoserver/wfs`, camada `geonode:sigef_geo`, geometria `geometry` | Responde. No ponto de Crateús não há parcela certificada (coleção vazia). Na janela −40,80; −5,30; −40,55; −5,05 há 202 parcelas, em `MultiPolygon` com coordenadas lon, lat. |
| SNCI (INCRA, certificação anterior a 2013) | — | O `GetCapabilities` do GeoServer do INCRA não lista camada do SNCI: fica fora. |
| Rede de drenagem | ANA, BHO 2017 5k (trechos num raio de 4,3 km do ponto, já consultados pelo app em `web/geociencias.js`) | Em uso desde a 1.6.0. |
| Relevo | Terrain Tiles (Terrarium, z12, pixel de cerca de 38 m; janela de 3 km de raio já baixada em `web/territorio.js`) | Em uso desde a 1.4.0. |

Campos pedidos: só os que o app já pede (CAR: `cod_imovel`, `area`, `status_imovel`, `m_fiscal`, `tipo_imovel`,
`dat_criacao`; SIGEF: `parcela_codigo`, `status`, `natureza`, `area_hectares`, `registro_matricula`) **mais a
geometria**. Nunca `rt`, `nome_area` nem qualquer nome de pessoa, CPF ou CNPJ.

Base legal conferida no texto da Lei nº 12.651/2012 (Planalto e Câmara):

- art. 3º, I: Amazônia Legal = AC, PA, AM, RR, RO, AP e MT, mais as regiões ao norte do paralelo 13° S em TO e GO e a
  oeste do meridiano 44° W no MA;
- art. 4º, I: faixa marginal dos cursos d'água perenes e intermitentes (excluídos os efêmeros), desde a borda da
  calha do leito regular: 30 m para curso com menos de 10 m de largura (50, 100, 200 e 500 m para os mais largos);
- art. 4º, V: encostas com declividade superior a 45°, equivalente a 100% na linha de maior declive;
- art. 11: entre 25° e 45°, permitidos o manejo florestal sustentável e as atividades agrossilvipastoris, vedada a
  conversão de novas áreas;
- art. 12: Reserva Legal de 80% (floresta), 35% (cerrado) ou 20% (campos gerais) na Amazônia Legal e 20% nas
  demais regiões;
- art. 14: localização da Reserva Legal pelo plano de bacia, pelo ZEE, pela formação de corredores com APP e outras
  áreas protegidas, pela importância para a biodiversidade e pela maior fragilidade ambiental; aprovada pelo órgão
  estadual (§ 1º);
- art. 15: cômputo da APP no cálculo da Reserva Legal, sob condições;
- art. 61-A: em área rural consolidada até 22/07/2008, recomposição das faixas marginais de 5 m (até 1 módulo
  fiscal), 8 m (de 1 a 2), 15 m (de 2 a 4) e de 20 a 100 m conforme o PRA (mais de 4);
- art. 67: imóvel de até 4 módulos fiscais em 22/07/2008 com vegetação nativa abaixo do art. 12 tem a Reserva Legal
  formada pela vegetação existente naquela data.

Base técnica: classes de declive com limites rígidos de Lepsch et al. (2015) — A < 2%, B 2 a 5%, C 5 a 10%,
D 10 a 15%, E 15 a 45%, F 45 a 70%, G > 70% —, recomendados pelo manual quando faltam dados de erosividade e
erodibilidade ("boa margem de segurança"); classes I a IV de capacidade de uso nas classes de declive A a D
(classe I < 2%, II 2 a 5%, III 5 a 10%, IV 10 a 15%); classe VI = terras para pastagem ou reflorestamento,
cultiváveis só em casos especiais com culturas permanentes protetoras do solo.

Base geodésica: SIRGAS 2000, elipsoide GRS80 (a = 6.378.137 m, 1/f = 298,257222101). Área de polígono no elipsoide
pelo método de Chamberlain e Duquette (2007) aplicado à esfera autálica, que preserva a área: latitude autálica β no
lugar da geodésica, com sen β = q/qp, e raio Rq² = a²·qp/2 (SNYDER, 1987). Conferência com as áreas declaradas de seis
parcelas reais do SIGEF perto de Crateús, que o INCRA calcula no Sistema Geodésico Local: diferença entre −0,010% e
−0,006% (compatível com o fator de altitude do SGL, cerca de 250 m); na esfera de 6.378.137 m a diferença era de
+0,65% em todas.

## 2. Polígono do imóvel (P1 a P6)

- **P1.** As fontes `car` e `sigef` de `dados/territorio.json` ganham `"poligono": true`; `urlFonte` (e `url_fonte`
  no Python) acrescenta a coluna de geometria ao `propertyName` só dessas duas.
- **P2.** `interpretar` guarda, nas duas, `dados.poligonos`: `[{codigo, situacao, area_declarada_ha, geometria}]`,
  com `geometria` no formato das coordenadas de um `MultiPolygon` (lista de polígonos, cada um uma lista de anéis
  `[[lon, lat], …]`), coordenadas arredondadas a 6 casas. `Polygon` vira um `MultiPolygon` de uma parte. Feição sem
  geometria válida fica fora da lista (o texto e os atributos seguem como antes). No CAR, `codigo` = `cod_imovel` e
  `situacao` = `status_imovel`; no SIGEF, `parcela_codigo` e `status`.
- **P3.** `GeoImovel.escolher(lev, lat, lon)` junta os polígonos das duas fontes que **contêm o ponto** (par-ímpar
  sobre todos os anéis) e escolhe, nesta ordem: CAR ativo (AT), CAR pendente (PE), CAR suspenso (SU), parcela do
  SIGEF, demais (CA, cancelado, nunca é escolhido); no empate, a menor área calculada e depois o código. O CAR vem
  antes porque a Reserva Legal e a APP se apuram sobre o imóvel do CAR. Os demais que contêm o ponto ficam em
  `sobrepostos` (fonte, código, situação, área), com o alerta de sobreposição.
- **P4.** Área calculada (`area_ha`) no elipsoide GRS80 (Chamberlain e Duquette, 2007, na esfera autálica; SNYDER,
  1987). Se diferir da declarada em mais de 5%, alerta "área calculada difere da declarada em X%".
- **P5.** Sem polígono que contenha o ponto (fonte sem resposta, sem cadastro ou sem geometria), a análise usa uma
  **janela de 1.000 m × 1.000 m** no elipsoide (raios de curvatura meridiano e normal no ponto), centrada no ponto, com `fonte = "janela"` e o motivo (por fonte: "sem resposta",
  "nenhum imóvel no ponto" ou "sem geometria"). O laudo diz que não é o imóvel.
- **P6.** Polígono com mais de 20.000 vértices ou com área acima de 25.000 ha não é zoneado (alerta e janela).

## 3. Divisão da área por melhor uso (Z1 a Z8)

- **Z1. Grade.** Projeção plana local: metros por grau pelos raios de curvatura do GRS80 (meridiano M e normal N)
  no centro da caixa do polígono. Célula quadrada de lado `max(10, ceil(sqrt(área_m² / 160000)))` m; a célula entra
  se o centro estiver dentro do polígono. Área da classe = células × lado². Nos arredondamentos para cima (lado da
  célula, número de células da Reserva Legal) há uma folga de 10⁻⁹, para um valor exato não ganhar uma célula por
  erro de ponto flutuante.
- **Z2. Declive da célula.** O do pixel do relevo que contém o centro da célula (gradiente de Horn em 3 × 3, como em
  `territorio.js`). O relevo chega aqui já sem os poços e picos do radar (regra e conferência em
  `MAPA_ONR_CAMADAS.md`). Célula fora da janela do relevo = classe 8 ("sem relevo") e a cobertura do relevo entra no
  resultado (%).
- **Z3. Distância à drenagem.** Menor distância do centro da célula às polilinhas da BHO, na mesma projeção local.
  Sem resposta da BHO: a APP hídrica não é calculada (alerta) e o laudo diz isso. A BHO é consultada num raio de
  4,3 km do ponto (`raio_drenagem_m`): se um vértice do polígono fica além dele, um alerta diz que a parte mais distante pode ter
  cursos d'água fora do mapa.
- **Z4. Classe da célula**, na ordem (a primeira que vale):

| Código | Classe | Regra |
| --- | --- | --- |
| 1 | APP de curso d'água (art. 4º, I) | distância ≤ 30 m |
| 2 | APP de declividade (art. 4º, V) | declive > 100% |
| 3 | Uso restrito (art. 11) | 46,63% ≤ declive ≤ 100% (25° a 45°) |
| 4 | Pastagem, silvicultura e sistemas agroflorestais (declive E, grupo B) | 15% ≤ declive < 46,63% |
| 5 | Lavouras com práticas conservacionistas (declive C e D, classes III e IV) | 5% ≤ declive < 15% |
| 6 | Lavouras anuais e perenes (declive A e B, classes I e II) | declive < 5% |
| 7 | Reserva Legal sugerida | ver Z5 |
| 8 | Sem relevo | célula fora da janela do relevo |

- **Z5. Reserva Legal.** Percentual pelo art. 12: fora da Amazônia Legal, 20%; dentro dela, 80% se a vegetação do
  IBGE no ponto for floresta, 35% se savana (cerrado) e 20% se campo, campinarana ou estepe — inferido e marcado
  "confirmar"; sem vegetação conhecida, o percentual fica nulo e a sugestão não é feita. Área exigida = percentual ×
  área calculada. Sugestão de localização (art. 14, III a V): das células das classes 3 a 6, primeiro as de maior
  fragilidade (3, depois 4, 5 e 6), e em cada uma as mais próximas da drenagem (corredor com a APP); no empate, a
  ordem da grade. As escolhidas viram classe 7 até somar a área exigida; o resultado guarda de quais classes saíram.
  Também: área que falta além da APP se o art. 15 se aplicar (exigida − APP, no mínimo zero) e o aviso do art. 67
  quando o imóvel do CAR tem até 4 módulos fiscais.
- **Z6. Faixa da área consolidada.** Com módulos fiscais do CAR, o resultado traz a faixa do art. 61-A (5, 8 ou 15 m;
  "20 a 100 m conforme o PRA" acima de 4) e a área que ela ocuparia, só como informação: a regra geral (30 m) é a
  que entra no mapa, porque a condição de área consolidada não se apura pelo app.
- **Z7. Resultado.** `{situacao, fonte, imovel, celula_m, grade: {nx, ny, lon0, lat0, dlon, dlat, linhas}, classes:
  [{codigo, nome, uso, cor, celulas, ha, pct}], area_ha, area_celulas_ha, cobertura_relevo_pct, drenagem_m,
  declive: {medio_pct, max_pct}, altitude: {min_m, max_m}, rl: {percentual, base, exigida_ha, sugerida_ha, origem,
  falta_art15_ha, art67}, consolidada: {faixa, ha}, alertas, limitacoes}`. `linhas` = para cada linha da grade, de
  norte a sul, pares `[código, quantidade]` (comprimento de corrida), com o código 0 fora do polígono.
- **Z8. Uso indicado por classe** (texto fixo em `dados/imovel.json`, ajustado pelo contexto): no semiárido (o
  município está na delimitação da SUDENE usada em `web/agua.js`), as classes 5 e 6 dizem que a lavoura de sequeiro
  depende de culturas adaptadas e do calendário do balanço hídrico, e que a irrigação segue a seção da água do
  laudo. O texto nunca diz que a área está "aprovada" nem "regular".
- **Z9. Glebas (o parcelamento).** Células da mesma classe (1 a 7) ligadas pelos lados formam uma gleba. Entram na
  lista as que têm pelo menos 1 ha (ou 10% da área, em imóvel com menos de 10 ha), da maior para a menor, até 20; as
  demais somam na linha "fragmentos". O mínimo de 1 ha vem do suporte do declive: a janela de 3 × 3 pixels do relevo
  cobre cerca de 1,3 ha. Cada gleba traz número, classe, área, parte da área total, declive médio, se contém o ponto da
  amostra e um **ponto de referência**: a célula mais distante da borda (distância de Chebyshev por busca em largura;
  no empate, a mais perto do centroide e depois a ordem da grade). `folga_m = (d − 0,5) × lado` é um limite inferior
  garantido da distância do ponto à borda. Nas classes 4, 5 e 6 a gleba traz também o número de amostras compostas de
  solo: uma para cada 10 ha ou fração (BRASIL; CRAVO; VELOSO, 2020: subáreas homogêneas de até 10 ha, com 15 a 20
  amostras simples em zigue-zague). `ponto_classe` é a classe da célula do ponto da amostra.
- **Z10. Curvas de nível.** Do mesmo modelo de elevação, por quadrados marchantes com interpolação linear entre os
  centros dos pixels, no primeiro intervalo entre 5, 10, 20, 50, 100, 200 e 500 m que dá até 12 níveis na janela do
  imóvel; só desenho (sem gêmeo em Python).

## 4. Mapa síntese e laudo (L1 a L7)

- **L1.** Seção nova do laudo, depois da seção da água: "Imóvel, mapa síntese e divisão da área por melhor uso"
  (`web/laudo_imovel.js`). Subseções: origem do polígono (fonte, código, situação, área declarada e calculada,
  sobreposições ou janela com o motivo de cada fonte); mapa síntese; síntese das informações do ponto e do imóvel;
  áreas e uso indicado por classe; glebas e amostragem; Reserva Legal e APP (com os artigos); limitações. Sem a
  divisão, a seção diz o motivo e o que fazer.
- **L2.** Figura "Mapa síntese": as células em cores por classe (uma imagem indexada exata, sem perda, em
  `GeoPDF.imagemIndexada`), as curvas de nível, os trechos da BHO, o contorno do polígono, os números das glebas, o
  ponto da amostra, norte, escala e legenda com as áreas. Fonte da figura: SICAR ou SIGEF, BHO e Terrain Tiles, com as
  citações.
- **L3.** Quadro "Síntese do imóvel" (a unificação): município e bioma, unidade de solos do IBGE no ponto e classe do
  solo da análise, geologia, vegetação, bacia, altitude, declive médio e máximo, drenagem dentro do imóvel e distância
  do ponto ao curso d'água, situação da água no solo e alertas das camadas oficiais, cada linha com a fonte.
- **L4.** Referências novas só quando citadas: `lepsch2015`, `incra_sigef`, `chamberlain2007`, `snyder1987`,
  `embrapa_amostragem` (as demais já existem: `brasil2012`, `sfb`, `ana_bho`, `terrain`, `horn`).
- **L5.** Laudo em texto: uma linha com a fonte do polígono, a área e as áreas de APP, uso restrito, Reserva Legal
  exigida e lavoura.
- **L6.** Coordenadas do imóvel: com polígono do CAR ou do SIGEF de até 120 vértices, a tabela "Vértices do polígono"
  (latitude e longitude em graus decimais, SIRGAS 2000, 6 casas); acima disso, os limites norte, sul, leste e oeste e
  o aviso de que a lista completa sai no GeoJSON do app.
- **L7.** Uso × cultura: nas classes 5 e 6, as culturas de aptidão alta ou média da análise; na 4, só pastagens e
  eucalipto. O texto diz que a classe do solo vale no ponto da amostra (gleba n) e que as outras glebas precisam de
  amostra própria.

## 5. App (A1 a A5)

- **A1.** No fim do levantamento do território, com as camadas, o relevo e a bacia, o app chama
  `GeoImovel.analisar` (escolha, zoneamento, glebas e curvas) e guarda o resultado no registro do território
  (`resultado.imovel`) e no registro dos mapas (`imovel`), para o laudo sair sem internet. Se a conta falhar, o
  levantamento continua e o motivo aparece no cartão e no laudo. Consultar de novo não pode piorar o que já existe:
  `GeoImovel.preferir` fica com a divisão anterior, inteira, quando a nova falhou ou perdeu o polígono, o relevo ou a
  drenagem porque um serviço não respondeu; se o serviço respondeu que o ponto não está em nenhum polígono, vale a nova.
  O cadastro que não respondeu volta com a resposta anterior antes da conta (`docs/AGUA_SOLO_ESPEC.md`, M9).
- **A2.** Cartão próprio "Imóvel e melhor uso da área" (`web/tela_imovel.js`), depois do cartão do território e com atalho
  "Imóvel". Funções puras devolvem o HTML; `iniciar` liga o cartão à página. Com a divisão: de onde veio o polígono e a
  área; o desenho (`GeoImovel.svg`, com `role="img"` e um rótulo que diz o que ele mostra); a tabela de áreas por classe,
  que é também a legenda das cores; código, área do cadastro, lugar da amostra, Reserva Legal, cursos d'água, relevo e
  número de amostras; os alertas; as glebas com o ponto de referência, num quadro que abre e fecha; o botão do GeoJSON; e
  o aviso de que não é desmembramento, loteamento nem georreferenciamento. Sem a divisão, o cartão diz o motivo e oferece
  o botão que resolve:

  | Situação | O que o cartão mostra |
  | --- | --- |
  | sem coordenadas | que falta a posição, sem botão |
  | levantamento não feito, sem internet ou sem resposta | o motivo e "Ir para o levantamento" |
  | consultando | uma linha com `role="status"` |
  | levantamento de versão anterior, conta que falhou ou polígono menor que uma célula | o motivo do laudo e "Consultar de novo" |
  | janela de 1 km | um alerta com o motivo do CAR e o do SIGEF antes do desenho |

  Todo texto que vem do cadastro (código, situação, motivos e alertas) passa por escape.
- **A3.** `Territorio.mapas` devolve também a grade de altitudes (`grade: {geo, alturas}`) para o zoneamento; ela
  não vai para o banco (só o resultado do zoneamento).
- **A4.** Botão "Baixar o mapa (GeoJSON)": polígono do imóvel, glebas (contorno das células, regra da mão direita da
  RFC 7946), fragmentos, pontos de referência, trechos da BHO, curvas de nível e ponto da amostra, com 7 casas, para o
  QGIS ou o Google Earth.
- **A5.** Mapas salvos antes desta versão não têm a divisão: o cartão pede para consultar de novo.

## 6. Testes (I1 a I23)

| Teste | O que confere |
| --- | --- |
| I1 | `urlFonte` de `car` e `sigef` pede a geometria; as outras fontes não mudam |
| I2 | `interpretar` guarda `poligonos` com `Polygon` e `MultiPolygon`, arredonda a 6 casas e ignora geometria inválida |
| I3 | ponto dentro, fora e no buraco de um polígono (par-ímpar) |
| I4 | área no GRS80 de um quadrilátero de 0,01° contra a integral de M·N·cos φ pela regra de Simpson (sem a latitude autálica) e dos seis polígonos reais do SIGEF contra a área declarada (diferença < 0,05%) |
| I5 | escolha: CAR ativo antes do SIGEF; cancelado nunca; sobrepostos e alerta |
| I6 | sem polígono: janela de 1 km com o motivo de cada fonte |
| I7 | grade: lado da célula e células dentro de um quadrado conhecido |
| I8 | classes pelo declive num plano inclinado (5%, 15%, 46,63%, 100% nos limites) |
| I9 | APP hídrica: faixa de 30 m em volta de um trecho reto; sem BHO, sem APP e com alerta |
| I10 | Reserva Legal: 20% fora da Amazônia Legal; 80/35/20 dentro dela pela vegetação; nulo sem vegetação |
| I11 | sugestão da Reserva Legal: ordem por fragilidade e distância, soma ≥ exigida, origem por classe |
| I12 | art. 15 (falta além da APP), art. 67 (até 4 módulos fiscais) e faixa do art. 61-A pelos módulos |
| I13 | `linhas` em comprimento de corrida reconstroem a grade; áreas somam a área das células |
| I14 | `svg` só com números e cores da tabela (sem texto vindo das fontes) |
| I15 | paridade Python × JavaScript nos mesmos casos: polígonos reais do SIGEF (de 180 a 1.663 ha, um deles com célula de 11 m e relevo parcial), polígono com buraco e duas partes, polígono menor que uma célula, janela com relevo plano, em degrau e ondulado, trechos com ponto solto, caminho vazio e caminho inválido, Amazônia Legal e formatação dos números |
| I16 | laudo: seção, figura, quadro, referências só quando citadas, linha do laudo em texto, nada de "aprovad" |
| I17 | glebas: partição das células das classes 1 a 7, tamanhos, ordem, limite, fragmentos, ponto dentro da gleba e folga conferida por força bruta, número de amostras e gleba do ponto |
| I18 | GeoJSON: válido, anéis fechados e na regra da mão direita, área de cada gleba pelo elipsoide igual à da tabela (0,1%) e ponto de referência dentro do contorno |
| I19 | `analisar`: monta a entrada do levantamento (UF, vegetação original, trechos só quando a BHO respondeu, semiárido) e avisa do raio da BHO |
| I20 | curvas de nível: plano inclinado dá retas na posição exata; cone dá anéis fechados na altitude certa |
| I21 | cartão do app: cada situação da tabela de A2, polígono do CAR, do SIGEF e janela; legenda que soma a área; nenhum texto das fontes sem escape; só reescreve o que mudou |
| I22 | no navegador: levantamento com um polígono do CAR, cartão com o desenho e as glebas em 360 px, GeoJSON baixado, laudo com a seção, reabertura sem internet e consulta nova sem o SICAR, que mantém a divisão |
| I23 | `preferir`: a divisão anterior só fica quando a nova falhou ou perdeu polígono, relevo ou drenagem por falta de resposta |
