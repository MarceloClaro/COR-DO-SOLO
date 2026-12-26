# Mapas no laudo e água no solo (versão 1.8.0): especificação

Esta especificação vem antes do código (SDD). Cada regra tem um identificador (M, P, C, I, L, B) e um ou mais testes de aceitação (A). Os testes são escritos antes da implementação (TDD). As fontes de cada número estão em `docs/AGUA_SOLO_FONTES.md`.

## 0. O pedido

O autor pediu três coisas:

1. "no laudo do solo faltou os mapas e a análise meteorológica sobre a possível umidade e evaporação do solo para possível irrigação inteligente sem risco em salinidade e ou comprometer o desperdício";
2. "caso tenha Internet coloque os mapas";
3. "tudo deve ser recalculado e reajustado de acordo com o tipo de solo, seu bioma, clima, radiação e culturas e outra correlação relevante e pertinente".

A versão 1.8.0 responde com duas entregas:
- **Parte A, mapas no laudo.** Com internet, o laudo espera os mapas do território. Os mapas ficam guardados no aparelho, para o laudo emitido sem internet. Quando um mapa falta, o laudo diz qual e por quê.
- **Partes B a E, água no solo.** Um novo produto da consulta meteorológica "Na coleta" traz a série diária e as normais da NASA POWER. O módulo novo `GeoAgua` calcula, para o solo, o bioma, o clima e a cultura da análise:
  - a ET0 diária;
  - o balanço hídrico da zona de raízes;
  - a evaporação do solo exposto;
  - o manejo e o plano mensal da irrigação;
  - o risco de salinidade e de sodicidade.

  O laudo ganha a seção "Água no solo, evaporação e irrigação".

**Princípios mantidos das versões anteriores:**
- Dado ausente não é zero: o app não preenche lacuna.
- Nenhum valor é inventado: cultura ou solo sem parâmetro na fonte fica "sem parâmetro".
- Só regras determinísticas. Os valores usados ficam congelados na revisão aprovada da consulta, com SHA-256.
- O laudo é triagem: não substitui a medição da umidade do solo nem a análise da água e do solo em laboratório.

## 1. Termos

| Sigla | Nome | Unidade |
|---|---|---|
| ET0 | Evapotranspiração de referência (FAO-56 Penman-Monteith) | mm/dia |
| Kc | Coeficiente de cultivo | – |
| ETc | Evapotranspiração da cultura sem estresse, Kc × ET0 | mm/dia |
| ETa | Evapotranspiração real, Ks × ETc | mm/dia |
| AD | Água disponível por centímetro de solo (IN SPA/MAPA 1/2022) | mm/cm |
| Zr | Profundidade efetiva das raízes | m |
| TAW | Água total disponível na zona de raízes, 100 × AD × Zr | mm |
| p | Fração da TAW consumida sem estresse | – |
| RAW | Água facilmente disponível, p × TAW | mm |
| Dr | Depleção da zona de raízes (0 = capacidade de campo) | mm |
| Ks | Coeficiente de estresse hídrico | – |
| TEW, REW | Água evaporável total e facilmente evaporável da camada superficial | mm |
| De | Depleção da camada superficial | mm |
| ECw | Condutividade elétrica da água de irrigação | dS/m |
| ECe, CEes | Condutividade elétrica do extrato de saturação do solo | dS/m |
| RAS | Razão de adsorção de sódio da água | (mmol/L)^0,5 |
| PST | Percentagem de sódio trocável do solo | % |
| LR | Fração de lixiviação necessária | – |

## 2. Diagnóstico: por que os mapas faltaram

O código da 1.7.0 tem três falhas que explicam o laudo sem mapas:

1. **A emissão não espera o levantamento.** `baixarLaudo` (app.js) gera o PDF na hora. Se o levantamento está em "consultando" ou "mapas", o laudo sai com as camadas que já chegaram e sem as figuras que ainda não chegaram.
2. **Os mapas só existem na memória.** `gravarLevantamentos` grava as camadas e as geociências, não as imagens. Ao reabrir a análise pelo histórico ou depois de fechar o app, o laudo sai sem mapas, mesmo que eles tenham sido baixados antes.
3. **O laudo omite em silêncio.** `secoesTerritorio` (relatorio.js) desenha só as imagens presentes e não diz quais faltaram.

Sem internet no momento da coleta, o levantamento fica em "sem_internet". Ele não é refeito quando o sinal volta, a menos que a pessoa toque em "Levantar agora".

## 3. Parte A: mapas no laudo

**Mapas esperados.** São oito, nas chaves que o app já usa:
- pedologia, geologia, vegetacao e ndvi (WMS, 512 px);
- topografia e declive (relevo, 480 px);
- drenagem (derivada da base hidrográfica da ANA);
- magnetismo (EMAG2v3).

| Regra | Descrição | Testes |
|---|---|---|
| M1 | **Guardar os mapas.** Quando o levantamento termina em "pronto", o app grava um registro na loja `mapas` (banco v5, seção 7). Formato abaixo. | A1, A2 |
| M2 | **Restaurar.** Ao mostrar um resultado com coordenadas, se o levantamento atual não é deste ponto e desta data, o app procura o registro pela chave e o restaura com origem "salvo". A tela mostra: "Mapas salvos em dd/mm/aaaa, hh:mm (consulta anterior)". | A3 |
| M3 | **Esperar na emissão.** `baixarLaudo` vira assíncrono. Antes de gerar o PDF, pergunta a `proximoPassoMapas` o que fazer (tabela abaixo) e espera no máximo 120 s. | A4, A5, A6 |
| M4 | **Dizer o que falta.** O laudo traz o quadro "Mapas do território" com os oito mapas: "no laudo" ou "ausente", com o motivo. | A7 |
| M5 | **Refazer quando o sinal volta.** No evento `online` do navegador, se a consulta automática está ligada e o resultado na tela tem coordenadas sem levantamento (ou com levantamento "sem_internet"), o app inicia o levantamento; a consulta meteorológica que ficou "sem_internet" também recomeça. No APK, `navigator.onLine` e o evento vêm de `WebView.setNetworkAvailable`, que o app chama quando a rede padrão do aparelho chega ou some. | A8, A50 |
| M6 | **Integridade.** Cada imagem guardada leva o SHA-256 dos bytes do JPEG (`GeoPesquisa.sha256`). A exportação para auditoria lista os mapas com os SHA-256, sem os bytes. | A9 |
| M7 | **Consulta nova não perde mapa.** O mapa que a consulta nova não trouxe continua sendo o da consulta anterior do mesmo ponto e data, com a data dela em `consulta_em`; a nota da figura no laudo diz isso. Consulta nova sem internet, ou que falhou por inteiro, deixa na tela o levantamento anterior, com um aviso. | A45, A46 |
| M8 | **Dizer se guardou.** Com o levantamento pronto, o cartão diz que os mapas ficaram no aparelho ou, se a gravação falhou, pede para emitir o laudo antes de fechar o app. | A46 |
| M9 | **Consulta nova não perde camada.** A camada do território ou das geociências que ficou sem resposta na consulta nova continua com a resposta da consulta anterior do mesmo ponto e data, com a data dela em `consulta_em`. "Sem valor no ponto" é resposta, e vale a nova. A bacia e os índices espectrais que voltaram incompletos também dão lugar à resposta anterior, se ela tinha menos partes sem resposta (nos índices, contam primeiro as bandas e depois os períodos). O município, os alertas, a contagem de falhas, a biomassa e a divisão do imóvel saem de novo do conjunto. O cartão e o laudo dizem de que consulta é a camada; a triagem do crédito rural conta a validade por essa data, e a consulta feita pela aba Crédito rural segue a mesma regra. | A65, A66, A68 |
| M10 | **Um segundo pedido.** Servidor sobrecarregado (HTTP 502, 503 ou 504) e falha de rede costumam passar logo: o app repete o pedido uma vez, depois de 1,5 s e dentro do mesmo tempo-limite, que conta desde o primeiro. Vale para as camadas, os mapas e as geociências (`GeoTerritorio.comTempo`; em Python, `territorio._abrir`) e para a meteorologia (`GeoMeteo.buscarPadrao`). Tempo esgotado e as outras recusas (HTTP 400, 404, 429, 500) não se repetem. Em 26/12/2026, 5 de 11 pedidos ao serviço de séries da NASA voltaram com HTTP 503 em 15 s, e 4 de 5 camadas se perderam só por isso. | A67 |

**Registro da loja `mapas` (M1):**

```
{ id: chave (ponto|data de referência), ponto, lat, lon, ref, salvo_em (ISO), app_versao,
  lev, terreno, geo,
  imagens: { chave: { titulo, fonte, jpeg (bytes), largura, altura, sha256,
                      legenda: { jpeg, largura, altura, sha256 } | null, largura_m?, nota? } } }
```

- Os endereços `data:` das imagens não são gravados. Na restauração, são refeitos dos bytes (base64).
- O app mantém os 30 registros mais recentes, por `salvo_em`; os mais antigos saem.

**Decisão da emissão (M3).** A função pura `proximoPassoMapas({ atual, salvo, online, coordenadas, automatico })` devolve um passo. As linhas valem na ordem: a primeira que se aplica decide.

| Situação | Passo | O que a emissão faz |
|---|---|---|
| Sem coordenadas | `sem_coordenadas` | Emite; o quadro M4 diz "análise sem coordenadas". |
| Levantamento do ponto em "pronto" | `usar` | Emite com ele. |
| Levantamento do ponto em "consultando" ou "mapas" | `aguardar` | Espera a promessa do levantamento (`atual.promessa`), até 120 s. |
| Há registro salvo do ponto e da data | `restaurar` | Restaura e emite. |
| Levantamento do ponto em "falhou" | `usar` | Emite; o quadro M4 diz "o serviço não respondeu". A pessoa pode tocar em "Levantar agora" e emitir de novo. |
| Nenhuma tentativa de levantamento e consulta automática desligada (`automatico` falso) | `nao_levantado` | Emite sem consultar; o quadro M4 diz "consulta automática desligada". As coordenadas só saem do aparelho com a consulta ligada ou com "Levantar agora". |
| Online, sem levantamento nem registro, ou com levantamento "sem_internet" (a pessoa já tentou) | `levantar` | Inicia o levantamento e espera, até 120 s. |
| Offline, sem registro | `sem_internet` | Emite; o quadro M4 diz "sem internet e sem mapas salvos deste ponto". |

**Regras da espera:**
- A meteorologia vem primeiro: se a consulta está em andamento, o app espera por ela ("Aguardando a meteorologia…"); com a revisão em rascunho, o laudo é bloqueado sem esperar os mapas. O aviso traz o botão "Aprovar e gerar o laudo", que aprova e segue com a emissão (METEOROLOGIA_ESPEC).
- Enquanto espera, o botão mostra "Aguardando os mapas…", e os três botões do laudo ficam desabilitados. Se outra análise entra na tela, a emissão termina sem laudo.
- Esgotados os 120 s, o laudo sai com o que chegou, e os mapas que faltam aparecem como "tempo esgotado".
- `levantarTerritorio` guarda em `atual.promessa` a promessa do fim do levantamento.

**Situação dos mapas (M4).** A função pura `situacaoMapas(atual, contexto)` devolve:

```
{ estado: "ok" | "parcial" | "sem_internet" | "falhou" | "tempo_esgotado" | "sem_coordenadas" | "nao_levantado",
  presentes: [chave], faltam: [{ chave, titulo, motivo }], origem: "consulta" | "salvo" | null, salvo_em }
```

O `contexto` é `{ coordenadas, online, automatico }`.

- "ok" quer dizer os oito mapas presentes; "parcial", o levantamento terminou com parte deles.
- "tempo_esgotado": o levantamento ainda está em "consultando" ou "mapas". A emissão só chega aqui depois de esperar os 120 s (M3). `presentes` lista o que chegou.
- "nao_levantado": nenhuma tentativa de levantamento; o motivo é "consulta automática desligada" ou, com ela ligada, "levantamento não feito".
- O motivo de cada ausência é um destes:
  - "o serviço não respondeu";
  - "sem internet";
  - "tempo esgotado";
  - "análise sem coordenadas";
  - "consulta automática desligada";
  - "levantamento não feito";
  - "depende do mapa topográfico", para a drenagem quando falta a topografia (a drenagem é desenhada sobre ela).
- Os títulos dos mapas ausentes são os mesmos das figuras: os quatro do WMS vêm de `territorio.json`; os outros quatro são "Mapa topográfico", "Mapa de declive", "Mapa de drenagem" e "Anomalia magnética a 4 km de altitude (EMAG2v3)".

**Funções puras em `territorio.js`:**
- `registroMapas(atual, { sha256, salvo_em, app_versao })`: o registro de M1. Recebe o `sha256` injetado (síncrono, sobre os bytes). Sem levantamento "pronto", devolve `null`.
- `excedentesMapas(registros, limite = 30)`: os ids que saem pela retenção. Os mais recentes por `salvo_em` ficam; no empate, decide o id.
- `restaurarMapas(registro, { base64 })`: o levantamento de volta, em "pronto", com origem "salvo" e os endereços `data:` refeitos.
- `proximoPassoMapas` e `situacaoMapas`, acima.
- `metadadosMapas(registros)`: a lista da exportação (B3), sem os bytes.
- `completarMapas(novo, anterior)`: as imagens do levantamento novo mais as que só o anterior tem (M7).
- `completarCamadas(lev, anterior)`: o levantamento novo com as camadas que só o anterior respondeu (M9). `GeoCiencias.completar(lev, anterior)` faz o mesmo com a bacia, o magnetismo e os índices. Levantamento de outro ponto não completa nada, e o das geociências também tem de ser da mesma data de referência.

## 4. Parte B: produto `agua_solo` da consulta meteorológica

O produto entra na consulta de `GeoMeteo.consultar`, nos dois modos ("coleta" e "agora"), ao lado de satélite, chuva, avisos e seca. Ele passa pelo fluxo de revisões que já existe: auditoria, aprovação, congelamento com SHA-256 e bloqueio da emissão.

| Regra | Descrição | Testes |
|---|---|---|
| P1 | **Dois pedidos à NASA POWER.** A série diária de 120 dias e as normais mensais de 25 anos, nos endereços abaixo. | A10 |
| P2 | **Janela da série diária.** O último dia é o dia solar local anterior ao instante T da coleta. O dia solar local é a data UTC de T + lon/15 h. O primeiro dia fica 119 dias antes do último. | A11 |
| P3 | **Anos das normais.** De (ano de T − 25) a (ano de T − 1). Nenhum mês posterior à coleta entra. | A12 |
| P4 | **Leitura.** `GeoAgua.lerPowerDiario(texto)` devolve a série compacta. O valor −999 vira `null`. Resposta malformada ou parâmetro ausente lança erro com mensagem clara; a consulta trata o erro como "indisponível". | A13 |
| P5 | **Auditoria.** `GeoMeteo.auditar` confere o produto com as cinco verificações que já existem (tabela abaixo). | A14 |
| P6 | **Revisões antigas.** Revisão aprovada sem o produto: o cartão e o laudo dizem "a revisão aprovada não traz a série de água no solo; faça nova consulta 'Na coleta' e aprove-a". | A15 |
| P7 | **Nomes e limitações.** `NOMES.agua_solo` é "Água no solo (NASA POWER)". `limitacoes(p)` acrescenta a resolução da célula e a substituição dos dados de baixa latência. | A14 |

**Endereços (P1).** A série diária usa coordenadas com 4 casas:

```
https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M_MAX,T2M_MIN,T2MDEW,RH2M,WS2M,ALLSKY_SFC_SW_DWN,PS,GWETTOP,GWETROOT,GWETPROF,EVLAND&community=AG&longitude=-40.6780&latitude=-5.1780&start=20260818&end=20261215&format=JSON&time-standard=LST
```

As normais usam `GeoAgro.urlPowerMensal(lat, lon, anoIni, anoFim, T)` e `GeoAgro.climaPower`, que já existem desde a 1.7.0. A chuva de cada ano e mês é lida da mesma resposta (C12).

**Exemplos de janela (P2):**
- T = 2026-12-16T13:00Z e lon = −40,678: de 20260818 a 20261215.
- T = 2026-12-17T01:00Z no mesmo ponto: são 22h17 de 16/12 (−40,678°/15 = −2 h 42 min 43 s) no dia solar, e a janela é a mesma.
- lon = +150: T = 2026-12-16T15:00Z cai em 17/12 no dia solar, e o último dia é 16/12.

**Produto gravado na revisão:**

```
agua_solo: { estado: "ok" | "indisponivel", motivo?, modo, T,
  diario: { url, versao_api, fontes_dados: [...], time_standard, ponto_fonte: { lat, lon, alt },
            unidades: { PARAM: unidade }, inicio, fim, datas: [...], valores: { PARAM: [... | null] } },
  normais: { url, versao_api, fontes_dados, ponto_fonte, ano_inicio, ano_fim, unidades,
             meses: [12 meses de GeoAgro.climaPower], chuva_anos: { "2001": [12 valores em mm], ... } },
  fontes: [url_diario, url_mensal] }
```

**Verificações da auditoria (P5):**

| Verificação | Regra | Resultado se falhar |
|---|---|---|
| localizacao | Ponto da série e das normais a até 0,01° da coleta, em latitude e em longitude | bloqueio |
| cronologia | No modo "coleta", o T do produto é o instante da coleta | bloqueio |
| cronologia | Série de `inicio` a `fim` exatamente na janela de P2, com as 120 datas; sem instante ou longitude válidos, a janela não pode ser conferida | bloqueio |
| cronologia | Normais com fim antes do ano de T | bloqueio |
| cronologia | Normais com outros anos que os de P3, mas todos antes do ano de T | alerta |
| unidade | Unidade de cada parâmetro igual à tabela da seção 1 de AGUA_SOLO_FONTES; `time_standard` "LST" | bloqueio |
| unidade | Valores fisicamente impossíveis na série: chuva (PRECTOTCORR), vento (WS2M) ou radiação (ALLSKY_SFC_SW_DWN) negativos; GWETTOP, GWETROOT ou GWETPROF fora de 0 a 1 | bloqueio |
| cobertura | Dias sem valor, por parâmetro (até 5 datas e "mais N"); o app não preenche lacunas | alerta |
| cobertura | Fontes com GEOSIT: o texto `AVISO_GEOSIT` do módulo ("parte da série é de baixa latência (GEOS-IT)…") | alerta |
| cobertura | Anos das normais sem a chuva de algum mês | alerta |
| procedencia | Endereços (prefixo da POWER), versão da API e fontes de dados presentes, na série e nas normais | bloqueio |
| procedencia | Série com datas ou valores incompletos (algum parâmetro sem 120 posições) | bloqueio |
| procedencia | Normais sem `situacao: "ok"`, sem os 12 meses ou sem `chuva_anos` | bloqueio |
| procedencia | Estado do produto diferente de "ok" e de "indisponivel" | bloqueio |
| procedencia | Produto "indisponível" | alerta, com o motivo |

O produto é opcional: ele indisponível não bloqueia a emissão. Sem ele, a seção da água no laudo diz por que não há cálculo.

## 5. Parte C: cálculos (`web/agua.js`, `GeoAgua`)

São funções puras, em ES5 e UMD. As tabelas vêm de `dados/agua.json` como parâmetro, no padrão de `agro.js`. O módulo usa:
- de `GeoAgro`: `et0Fao56`, `pressaoVapor`, `zarcAD`, `et0Mensal`, `contextoMunicipio` e o aviso da ET0 da POWER;
- de `GeoEstatistica`: `spearman`.

**O que fica no código e o que fica na tabela.**
- No módulo ficam as constantes das regras P1 a P5: os 120 dias da série, os 25 anos das normais, a tolerância de 0,01° do ponto, os parâmetros e as unidades da POWER e o texto `AVISO_GEOSIT`. São regras de conferência: mudá-las numa tabela de dados afrouxaria a auditoria sem mudar o código.
- Em `dados/agua.json` ficam as tabelas do FAO-56, do FAO-29 e do USDA, as raízes do zoneamento agrícola e da pesquisa, a retenção das 12 texturas, os sistemas de irrigação, os textos dos alertas, `chuva_semiarido_mm` (800 mm, critério da SUDENE) e `restricoes_alerta`: as restrições do SiBCS que geram alerta e a chave do texto de cada uma.

**Edição do Boletim 56.** Nesta especificação, equação ou tabela da FAO sem outra indicação é da segunda edição, revisada em 2025. A correspondência com os números de 1998 está em FONTES, seção 3.

O gêmeo em Python (`geomaker_solo/agua.py`) repete cada função pública. Os testes de paridade da seção 8 comparam as duas, inclusive nas mensagens de erro.

### 5.1 Solo

| Regra | Descrição | Testes |
|---|---|---|
| C1 | **Classe textural.** `classeTextural(areia, silte, argila)` (%) aplica as regras do USDA (FONTES, seção 7). Devolve o nome USDA, o nome SBCS, o grupo ("fina": Clay, Silty clay e Sandy clay; "grossa": Sand e Loamy sand; "media": as demais) e a retenção da classe: θ na capacidade de campo e no ponto de murcha, REW e TEW. Nove classes vêm da Tabela 7.5; as outras três são calculadas (FONTES, seção 3.4) e levam a marca `calculada`. | A16, A53 |
| C2 | **Água disponível.** A AD vem de `GeoAgro.zarcAD` (abaixo). TAW = 100 × AD × Zr. | A17 |
| C3 | **Profundidade das raízes.** `profundidadeRaizes` cruza as fontes oficiais da cultura (zoneamento, pesquisa e FAO) com os atributos das classes de solo consideradas (abaixo). | A18 |
| C4 | **Fração p.** p = limite(p_tab × f + 0,04 × (5 − ETc), 0,1, 0,8). O fator f é 0,95 para solo fino, 1,05 para solo grosso e 1 para os demais: o menor ajuste de textura que o FAO-56 admite (5%). No arroz de sequeiro, que tem limite de umidade no lugar do p, vale a fração fixa p = 0,1 θcc/(θcc − θpmp), com os pontos médios da textura e os mesmos limites de 0,1 e 0,8. | A19, A55 |

**Origem da AD (C2):**
1. Granulometria do laboratório, se o cartão (I1) traz areia, silte e argila em g/kg somando 1000. O app não renormaliza: soma diferente é erro de entrada.
2. Senão, a composição estimada pelo motor (`res.composicao`):
   - a AD central usa as estimativas;
   - a faixa [AD mín., AD máx.] sai dos cantos: argila (mín., máx.) × silte (mín., máx.), com areia = 100 − argila − silte, desde que areia ≥ 0.
3. Com a argila medida, mas sem as três frações (origem "argila_medida"), a argila é a do laboratório, o silte continua o estimado, até onde couber, e a areia é o que falta para 100%. É a regra que o motor já usa para a argila do perfil. Em 5.548 horizontes de 202 levantamentos do BDSolos, cada um julgado com medianas de classe calculadas sem ele, o erro médio da AD foi:

   | Regra | Erro médio da AD (mm/cm) |
   |---|---|
   | Ignorar a argila medida e usar só a classe | 0,180 |
   | Dividir o restante na proporção estimada entre areia e silte | 0,144 |
   | Manter o silte estimado (adotada) | 0,125 |

Cada fração informada é conferida (0 a 1000 g/kg), mesmo quando faltam as outras.

A AD da IN 1/2022 é da camada de 0 a 40 cm. Para Zr maior, o app supõe a mesma AD abaixo de 40 cm e diz isso nas limitações.

**Exemplo (C2):** 40/40/20 dá AD 1,33 mm/cm, e com Zr = 0,60 m (milho) a TAW é 79,8 mm.

**Regras da profundidade das raízes (C3):**
- **Classes consideradas:** a mais provável pela imagem (`res.classes[0].codigo`, fonte "imagem") e o componente principal do mapa de solos do IBGE (`lev.pedologia.codigo`, fonte "mapa do IBGE"), quando existe e é diferente. Os atributos vêm de `solos_sibcs.json` (drenagem, profundidade e restrições).
- **Restrição à profundidade:** restrição horizontes_coesos, plintita, pedregosidade ou encharcamento; ou drenagem imperfeita ou má; ou profundidade rasa.
- **Zr para irrigação** = a menor entre a do zoneamento agrícola, a da pesquisa e a mínima da FAO. A nota 1 da Tabela 22 de 1998 diz: "smaller values for Zr may be used for irrigation scheduling". Regar mais fundo do que a raiz perde água e adubo.
- **Zr de sequeiro** = a do zoneamento, que é a do balanço hídrico oficial para o sequeiro; sem ela, a da pesquisa; sem as duas, a maior da FAO. Passa à Zr para irrigação quando alguma classe considerada tem restrição; cada restrição leva a sua fonte.
- **Fontes no resultado:** `zr.fontes` repete as profundidades consultadas, com o número da portaria, a referência da pesquisa e a edição da FAO. O laudo cita cada uma e diz qual valeu.
- **Profundidade rasa** (o Neossolo Litólico, com contato lítico até 50 cm pelo SiBCS): as duas Zr ficam limitadas a 0,5 m.
- **Resposta de campo** (`campo.profundidade` e `campo.drenagem`, os códigos das perguntas do app): o que foi visto vale sobre o típico da classe.
  - Rocha até 50 cm: as duas Zr ficam limitadas a 0,5 m, em qualquer classe.
  - Rocha entre 50 e 100 cm: as duas ficam limitadas a 1,0 m (`zr_pouco_profundo_m`), sem baixar a de sequeiro à mínima.
  - Mais de 100 cm: a profundidade rasa típica da classe não vale.
  - Drenagem respondida: substitui a da classe. Boa ou moderada também tira a restrição de encharcamento típica da classe.
  - Os alertas de C15 seguem as mesmas respostas, com a fonte "resposta de campo".
- **Zr informada no cartão** (0,1 a 3,0 m): vale para as duas, com a origem "informada".

**Saída de C3:**

```
{ zr_irrigacao, zr_sequeiro, tabela: [irrigação, sequeiro], origem: "tabela" | "informada",
  restricoes: [{ codigo, fonte, motivo }],
  fontes: { zarc, portaria, pesquisa, fonte, fao: [mín., máx.], fao_edicao } }
```

**Exemplos de p (C4):**

| Caso | Cálculo | p |
|---|---|---|
| Milho, solo franco, ETc 8 | 0,50 − 0,12 | 0,38 |
| Milho, argila, ETc 5 | 0,50 × 0,95 | 0,475 |
| Palma forrageira, areia, ETc 1 | 0,70 × 1,05 + 0,16 = 0,895 | 0,8 (limite) |
| Hortaliças, argila, ETc 10 | 0,30 × 0,95 − 0,20 = 0,085 | 0,1 (limite) |
| Arroz de sequeiro, solo franco | 0,1 × 0,25 / (0,25 − 0,12) | 0,19 |

### 5.2 Clima, radiação e cultura

| Regra | Descrição | Testes |
|---|---|---|
| C5 | **Kc da fase.** As faixas das Tabelas 6.1 a 6.4 valem pelo ponto médio (Kc e h). A fase vem do cartão; a padrão é a intermediária (regras abaixo). | A20 |
| C6 | **ET0 diária.** `et0Diaria(serie, ajuste)` chama `GeoAgro.et0Fao56` em cada dia (abaixo). | A21 |
| C6a | **ET0 corrigida.** O vento e um fator do mês, das estações do INMET mais próximas, corrigem a ET0 da POWER (abaixo). | A58 a A62 |

**Fases do Kc (C5):**
- **Inicial:** Kc ini da tabela, sem ajuste.
- **Intermediária (padrão):** Eq. 6.16, Kc = Kc mid + [0,04 (u2 − 2) − 0,004 (RHmin − 45)] (h/3)^0,3.
  - u2 fica limitado a [1, 6] m/s e RHmin a [20, 80]%.
  - Só se aplica com h > 0,1 m.
  - RHmin = 100 · e°(Tdew)/e°(Tmax) (Eq. 6.17).
  - u2 e RHmin vêm das estações do INMET (C6a): na série diária, a média dos valores do mês de cada dia; no plano mensal, os do mês. Sem estação, valem os da POWER.
- **Final:** Kc end pela mesma forma (Eq. 6.19), só quando Kc end > 0,45. Senão, o valor da tabela.

**Oráculos do Kc (C5):**

| Exemplo | Kc mid |
|---|---|
| Mocha | 1,30 |
| Taipei | 1,07 |
| Kimberly | 1,19 |

**Cálculo diário da ET0 (C6):**
- Entradas: tmax, tmin, tdew, u2 e rs da série; pressão PS; altitude do ponto da série; G = 0; e o dia do ano.
- Dia sem algum desses valores, ou com Tmin > Tmax, não tem ET0 (`null`, com o motivo). Não há preenchimento.
- **Resumo:**
  - dias com ET0 e lacunas (datas);
  - ET0 total e média;
  - fração radiativa média, ou seja, o termo 0,408 Δ (Rn − G)/(Δ + γ (1 + 0,34 u2)) dividido pela ET0;
  - Rs/Rso médio;
  - RHmin média e u2 médio;
  - chuva total.

**Correção pelas estações (C6a).** Fontes, dados e erro medido em FONTES, seção 2a.
- `GeoAgro.ajusteInmet(lat, lon, tabela)` lê `dados/ajuste_et0.json` e devolve, para cada mês, o vento a 2 m, a RHmin e o fator: a média das 8 estações mais próximas com dado naquele mês, com peso 1/(d + 50)². A distância é a de grande círculo (raio de 6.371 km). Empate de distância segue a ordem do código.
- Sem estação com dado a até 250 km, o mês fica sem correção (`null`). As outras vizinhas do mês podem estar mais longe.
- Situação: `ok` com os 12 meses corrigidos; `parcial` com alguns, e o aviso diz que os outros ficaram com a ET0 da POWER; `sem_estacao` com nenhum.
- Devolve também as estações usadas, com a distância, o peso médio nos meses corrigidos e em quantos meses cada uma entrou, a região da estação mais próxima, o aviso pronto e o erro medido.
- Na série, `et0Diaria(serie, ajuste)`:
  - ET0 do dia = Eq. 6 com os dados da POWER e o vento do mês das estações, vezes o fator do mês;
  - `et0_nasa` guarda a ET0 só com os dados da POWER;
  - vento e RHmin do dia são os das estações;
  - dia sem algum dado da POWER continua sem ET0;
  - dia de mês sem correção fica com os valores da POWER.
- O resumo traz os valores usados, os dias corrigidos e, em `nasa`, os da POWER sem correção. A fração radiativa é a da equação usada.
- `GeoAgro.et0Mensal(clima, ajuste)` faz a mesma conta com as normais. Servem dela o plano (C12), o contexto climático (C13), a aba Crédito rural e a minuta.
- Um só `ajuste`, calculado no ponto da coleta, vale para a série e para as normais.
- `ajusteInmet` recusa uma tabela que falta, e `avaliar` sempre a pede: a ET0 nunca sai sem correção em silêncio.
- O balanço, o manejo, a evaporação do solo e o plano usam a ET0 corrigida. O EVLAND e a umidade da reanálise ficam como vieram.
### 5.3 Balanço hídrico

| Regra | Descrição | Testes |
|---|---|---|
| C7 | **Balanço em faixa.** O teor de água inicial não foi medido, por isso `balancoIntervalo` acompanha a faixa [Dr mín., Dr máx.] de todos os estados possíveis (abaixo). | A22, A23, A24 |
| C8 | **Manejo irrigado.** `balancoIrrigado` simula o manejo por balanço no trecho recente (abaixo). | A25 |
| C9 | **Evaporação do solo exposto.** `evaporacaoIntervalo` usa a mesma ideia da faixa na camada superficial, e `evaporacaoFaixa` dá os totais garantidos para toda a textura (abaixo). | A26, A56 |

**Regras do balanço em faixa (C7):**
- **Início:** o primeiro dia da série começa na faixa [0, TAW].
- **Chuva:** entra no começo do dia; essa hipótese é do app. Dia sem chuva medida: a faixa mínima vai a 0, porque a chuva desconhecida pode ter enchido o solo; a máxima usa chuva 0. A percolação é o excesso. O escoamento superficial e a ascensão capilar ficam em zero (limitações).
- **ETc do dia:** Kc × ET0. Ks vem da depleção depois da chuva (Eq. 8.6), com p do dia ou fixo (C4) e RAW = p × TAW.
- **Propagação:** a função do dia f(D) = D + ETc × Ks(D) é linear por partes, com dobra em RAW. Por isso a faixa nova é o mínimo e o máximo de f nas pontas e na dobra, quando ela fica dentro, limitados a [0, TAW] (Eq. 8.7).
- **Dia sem ET0:** a faixa mínima usa ETa = 0; a máxima usa a maior ET0 da série. Como f cresce com a ET0, essa faixa contém todos os casos.
- **Convergência:** o dia "convergiu" quando a largura da faixa é ≤ 5% da TAW.
- **Duas zonas:** o balanço roda com a Zr de sequeiro (estado e estresse da cultura sem irrigação) e com a Zr para irrigação (zona que o manejo controla).
- **ETa:** é acompanhada em faixa, pelo mínimo e pelo máximo de min(ETc × Ks(D), TAW − D) nas pontas e dobras.
- **Oráculo:** com a faixa inicial [55, 55], p fixo em 0,4, TAW 160 e ETc 6, o balanço reproduz o exemplo do tomate do FAO-56. Dr: 61,0; 67,0; 72,8; 78,3; 83,4; 88,2; 92,6; 96,9; 100,8; 104,5.

**Decisão no dia anterior à coleta (C7), na zona para irrigação:**
- A RAW de referência usa a ETc de referência: Kc × a média da ET0 dos últimos 7 dias com dado.
- **Irrigar:** se Dr mín. ≥ RAW, "toda a faixa provável passou da água facilmente disponível". A lâmina líquida para voltar à capacidade de campo é a faixa de Dr.
- **Aguardar:** se Dr máx. < RAW. Os dias até atingir a RAW, sem chuva, são (RAW − Dr máx.)/ETc a (RAW − Dr mín.)/ETc.
- **Medir:** nos outros casos, "a faixa cruza a RAW: meça a umidade do solo antes de irrigar (tensiômetro, TDR ou estufa)".
- **Indeterminada:** sem ET0 nos últimos 7 dias.

**Regras do manejo irrigado (C8):**
- **Trecho:** o mais recente com 7 dias ou mais seguidos com ET0 e chuva. Começa na capacidade de campo (Dr = 0).
- **Gatilho:** em cada dia, se Dr anterior − chuva ≥ RAW do dia, irriga I = Dr anterior − chuva no começo do dia. A chuva do dia é aproveitada e a irrigação não gera percolação, como no Exemplo 38 do FAO-56 de 1998.
- **Saídas:**
  - eventos (data e lâmina líquida), número de irrigações e intervalo médio;
  - totais líquido, de ETc e de chuva, e percolação da chuva;
  - lâmina com lixiviação, líquida ÷ (1 − LR);
  - lâmina bruta por sistema (ANA), ÷ eficiência.
- **Sem LR:** sem a CE da água, a lixiviação fica em 0 e o laudo diz isso.

**Regras da evaporação do solo exposto (C9):**
- **Parâmetros:** a retenção da classe textural (C1, Ze = 0,10 m) dá TEW e REW em faixas. Kcb = 0,15, Kc máx. = 1,20 (Eq. 7.4 com h = 0) e few = 1.
- **Cálculo:** E = Kr × (Kc máx. − Kcb) × ET0. Kr = 1 até REW e depois (TEW − De)/(TEW − REW). A dobra é em REW. A faixa começa em [0, TEW], e as lacunas seguem as regras de C7.
- **Estado de cada dia (`evaporacaoIntervalo`):** com os pontos médios de TEW e REW. Dá a faixa de De, o dia em que a dúvida inicial some e a série usada na concordância (C11).
- **Totais garantidos (`evaporacaoFaixa`):** a evaporação do período e a dos últimos 7 dias, em faixas que valem para toda TEW e REW da textura, qualquer umidade no começo da série e qualquer tempo nos dias sem registro. O solo de cada lugar tem um só par (TEW, REW), que ninguém mediu; o ponto médio esconderia essa dúvida.
  - A água que a camada ainda pode perder (W = TEW − De) perde no dia min(W, min(min(1, W/(TEW − REW)) × (Kc máx. − Kcb), few × Kc máx.) × ET0).
  - **Menor total:** começa seca (W = 0), com a menor TEW e a maior diferença possível entre TEW e REW (TEW máx. − REW mín.); nos dias sem registro, chuva e ET0 zero.
  - **Maior total do período:** começa cheia, com TEW e REW máximas; sem registro, chuva que enche a camada e a maior ET0 da série.
  - **Maior total dos últimos 7 dias:** antes deles, o caminho que deixa mais água (TEW máxima, a maior diferença, ET0 zero nos dias sem registro); neles, TEW máxima e a menor diferença (TEW mín. − REW máx.; se não for positiva, nada freia a perda).
  - A prova de que esses três caminhos limitam todos os outros está em `SOIL/provas/GeoMakerProvas/Superficie.lean` (docs/PROVAS_ESPEC.md).
- **Todas as 12 texturas têm cálculo.** As três que a FAO não traz usam a retenção calculada, e o laudo explica de onde ela veio.
- **Oráculo (Exemplo 7.3):** faixa inicial [0, 0], TEW 20, REW 9 e ET0 4,5. De: 4,73; 9,45; 13,98; 16,57; 18,04; 18,88; 19,36; 19,64; 19,79; 19,88.

### 5.4 Reanálise e concordância

| Regra | Descrição | Testes |
|---|---|---|
| C10 | **Reanálise da célula.** GWET, emenda entre produtos e EVLAND por trecho (abaixo). | A27 |
| C11 | **Concordância.** Spearman entre o balanço do app e a umidade da reanálise, dentro de um só trecho (abaixo). | A28 |

**Reanálise da célula (C10):**
- **GWET:** GWETTOP, GWETROOT e GWETPROF são frações de 0 a 1 da saturação. O app mostra o último valor e a média dos últimos 7 dias com dado.
- **EVLAND:** é a evaporação total da célula. Pela especificação de arquivos do MERRA-2, EVLAND = transpiração + evaporação do solo + interceptação + sublimação. Por isso ela é comparada à ETa do balanço de sequeiro, não à evaporação do solo exposto.
- **Busca da emenda:** quando as fontes de dados trazem MERRA2 e GEOSIT, a emenda é o primeiro dia de mês mais recente da série (fora o primeiro dia da série) que cumpre:
  - max(|ΔGWETPROF|, |ΔGWETROOT|) ≥ 0,03 em relação ao dia anterior;
  - chuva < 1 mm no dia e no dia anterior.
- **Por que no primeiro dia do mês:** o MERRA-2 é publicado por mês e o GEOS-IT continua depois dele.
- **Trechos:**
  - com emenda: "MERRA-2" de `inicio` até a véspera da emenda e "GEOS-IT" da emenda até `fim`;
  - sem GEOSIT nas fontes: um trecho "MERRA-2";
  - com as duas fontes e sem emenda identificável: trechos indeterminados. A EVLAND por trecho e a concordância não são calculadas.
- **EVLAND por trecho:** total, número de dias e média. Nunca é somada entre trechos.
- **Comparação com a ETa de sequeiro:** só nos dias convergidos do trecho (C7), com a EVLAND desses dias e a soma da faixa diária da ETa. Antes da convergência a faixa da ETa depende do estado inicial, que não foi medido.

**Concordância (C11):**
- **Raízes:** pares (GWETROOT, 1 − Dr médio/TAW) nos dias convergidos do balanço de sequeiro, dentro do trecho com mais pares.
- **Superfície:** pares (GWETTOP, 1 − De médio/TEW) nos dias convergidos da evaporação, pela mesma regra.
- **Mínimo:** 10 pares. O app mostra ρ e n, sem valor-p: os dias seguidos são autocorrelacionados e a chuva das duas séries é a mesma.
- **Rótulo:** "concordância, não validação".
- **Valor esperado no ponto de teste:** ρ ≈ 0,88 dentro do MERRA-2. Misturar os trechos derruba ρ para cerca de 0,44, o que justifica a regra do trecho único.

### 5.5 Planejamento, clima e salinidade

| Regra | Descrição | Testes |
|---|---|---|
| C12 | **Plano mensal pelas normais.** Necessidade da cultura em cada mês, com a chuva de ano seco (abaixo). | A29 |
| C13 | **Contexto climático.** Semiárido oficial pelo código IBGE do município e indicadores das normais (abaixo). | A30 |
| C14 | **Salinidade e sodicidade.** Água pela FAO-29, solo pelo SiBCS e lixiviação pela FAO-29 e pelo FAO-56 (abaixo). | A31, A32 |

**Plano mensal (C12).** Para cada mês:
- **ET0:** de `GeoAgro.et0Mensal`, corrigida (C6a).
- **Kc do mês:** pela regra de C5, com u2 e RHmin das estações naquele mês.
- **ETc:** Kc × ET0, em mm/dia e em mm no mês.
- **Chuva normal:** a média dos 25 anos.
- **Chuva de ano seco (P80):** percentil 20 dos 25 totais do mês, na posição m/(N + 1). Com N = 25, a posição é 5,2, ou seja, o 5º menor valor mais 0,2 da diferença até o 6º.
- **Necessidade líquida de ano seco:** max(0, ETc do mês − P80). Com lixiviação, ÷ (1 − LR). A bruta é ÷ eficiência do sistema, e o volume é 10 m³/ha por mm.
- **Lâmina e intervalo:** lâmina por irrigação = RAW do mês (Zr para irrigação, p de C4); intervalo = RAW ÷ ETc, em dias. Aparece como "—" no mês sem necessidade.
- **Lixiviação natural:** marcada quando a chuva normal passa da ETc do mês. Pela FAO-29, a chuva que excede a ET lixivia sais.

O resumo do plano traz o mês crítico (maior necessidade), o total anual líquido e bruto e os meses de lixiviação natural.

**Contexto climático (C13):**
- **Semiárido oficial:** com o código IBGE do município, `GeoAgro.contextoMunicipio` diz se ele está no Semiárido. Fonte: IBGE 2025, com a delimitação da SUDENE pela Resolução CONDEL 150/2021.
- **Indicadores das normais (sempre):**
  - chuva anual e ET0 anual;
  - razão P/ET0, com a ET0 corrigida, rotulada "Penman-Monteith; não é o índice de Thornthwaite";
  - "chuva anual ≤ 800 mm", um dos critérios da SUDENE, rotulado como indicador da POWER, não como enquadramento oficial.
- **Hipótese de clima semiárido da Tabela 1 da FAO-29:** atendida com Semiárido oficial ou, sem município, com chuva ≤ 800 mm. Fora dela, o laudo diz que a chuva contribui para a lixiviação e que as restrições da tabela tendem a ser conservadoras.

**Salinidade e sodicidade (C14):**

*Água (FAO-29, Tabela 1):*
- **Salinidade:** ECw < 0,7 sem restrição; de 0,7 a 3,0 leve a moderada; > 3,0 severa.
- **Infiltração:** linha da RAS escolhida por RAS < limite superior (3, 6, 12, 20 e 40), cruzada com a ECw da linha. RAS > 40 fica "fora da tabela".
- **Toxicidade de sódio pelas raízes:** RAS < 3 nenhuma, de 3 a 9 leve a moderada, > 9 severa. É a linha "surface irrigation" da tabela, que vale para a água aplicada no solo em qualquer sistema. Pela nota 4 da tabela, a maioria das culturas perenes e lenhosas é sensível ao sódio e a maioria das anuais não é; para as anuais vale a tolerância à salinidade (ECe e rendimento, abaixo).
- **Absorção pelas folhas na aspersão:** com a UR mínima média da série abaixo de 30%, o Na⁺ e o Cl⁻ da água podem ser absorvidos pelas folhas de culturas sensíveis (nota 4). A tabela pede Na⁺ < 3 mmolc/L. O cartão não pede o Na⁺, então o app diz "não avaliado: meça o Na⁺ e o Cl⁻ da água".

*ECe e rendimento:*
- **ECe esperada no solo** = 1,5 × ECw (Eq. 8.26 do FAO-56, com lixiviação de 15 a 20%).
- **ECe usada:** a CEes medida, quando informada; senão, a esperada.
- **Rendimento potencial (Eq. 8.19):** Y = 100 − b (ECe − limiar), entre 0 e 100.
- **Tolerância em faixa** (citros e hortaliças): a conta usa o ponto médio do limiar e da perda, e o laudo mostra a faixa.
- **Só a classe de tolerância** (mandioca, banana e coco): o laudo mostra a classe, sem rendimento nem fração de lixiviação.

*Lixiviação:*
- **Fração de lixiviação (Eq. 9 da FAO-29):** LR = ECw/(5 ECe alvo − ECw).
  - A ECe alvo é a de 90% do rendimento (limiar + 10/b) ou, com ECw > 1,5 dS/m, a de 100% (o limiar).
  - Denominador ≤ 0 ou LR ≥ 1: "água inviável para esta cultura".
- **Lâmina com lixiviação (Eq. 7):** AW = ET/(1 − LR). Oráculo da FAO-29: milho com ECw 1,2 e ET 800 mm pede cerca de 890 mm.

*Solo (SiBCS):*
- CEes ≥ 7 sálico; de 4 a menos de 7 salino.
- PST ≥ 15 sódico; de 6 a menos de 15 solódico.

*Avisos e lacunas:*
- **Localizada:** as diretrizes da FAO-29 são "too restrictive" para o gotejamento.
- **Dado ausente:** "não avaliado", com o que medir. Na água, CE a 25 °C e RAS. No solo, CE do extrato de saturação e PST.
- **Cultura sem linha nas Tabelas 8.8 a 8.11:** sem rendimento nem LR.

### 5.6 Cruzamentos, lacunas e resultado

| Regra | Descrição | Testes |
|---|---|---|
| C15 | **Cruzamentos com o solo, o bioma e o relevo.** Cada um gera um alerta `{ tema, texto, fonte }` (abaixo). | A33 |
| C16 | **Culturas sem parâmetro.** O app calcula só o que não depende da cultura (abaixo). | A34 |
| C17 | **Limitações.** Sempre listadas (abaixo). | A35 |
| C18 | **Orquestração.** `avaliar(entrada, tabelas)` junta tudo (abaixo). | A36 |

**Alertas de cruzamento (C15):**

| Cruzamento | Alerta |
|---|---|
| Bioma × cultura | Pelo `clima` de `culturas.json`: aptidão B, "aptidão climática baixa no bioma"; X, "clima do bioma inapto para a cultura". A irrigação corrige a falta de água, não as outras limitações do clima. |
| Relevo ondulado, forte ondulado, montanhoso ou escarpado | "o balanço não separa o escoamento superficial: parte da chuva escorre e o solo recebe menos água do que o calculado" |
| Drenagem imperfeita ou má | "a ascensão capilar pode não ser zero (lençol a menos de 1 m da zona de raízes, FAO-56) e a irrigação eleva o risco de encharcamento e de salinização" |
| Lixiviação (RQ, E) | "água disponível baixa: prefira irrigação localizada, com lâminas menores e mais frequentes" |
| Argila expansiva (VX) | "fendas no seco aumentam a perda de água em profundidade: evite secar demais" |
| Sodicidade (SX) | "meça a PST antes de irrigar: a sodicidade reduz a infiltração" |
| Subsidência (O) | "drenagem e secagem do solo orgânico causam subsidência" |
| Horizontes coesos, plintita e encharcamento | "… limita(m) o aprofundamento das raízes: sem Zr informada, a Zr de sequeiro não passa da menor das fontes, a mesma da irrigação" (C3) |
| Pedregosidade | "pedregosidade reduz o volume de terra fina: a água disponível pela granulometria pode estar superestimada" |
| Solo raso | "solo raso (rocha a até 50 cm, como no Neossolo Litólico): sem Zr informada, a Zr fica limitada a 0,5 m" |

**Como o alerta é montado (C15):**
- Os textos ficam em `agua.json` (`textos.alertas`). As restrições do SiBCS que geram alerta ficam em `restricoes_alerta`. Drenagem e relevo usam `drenagem_restritiva` e `relevo_escoamento`.
- Cada tema aparece uma vez, com a fonte da primeira classe que o disparou: por exemplo, "classe RL (imagem)" ou "classe PA (mapa do IBGE), drenagem imperfeita".
- O relevo é o informado no campo ou, sem ele, o do mapa de declive, já sem as falhas do radar (MAPA_ONR_CAMADAS): um poço ou um pico falso perto do ponto podia dar declive alto em terreno plano e disparar o alerta do escoamento sem motivo.
- O texto dos alertas de raiz diz "sem Zr informada" porque a Zr do cartão vale sobre a da tabela (C3). O alerta continua, para explicar por que a Zr da tabela seria menor.

**Culturas sem parâmetro (C16):**
- **Sem linha no FAO-56** (só o eucalipto): o app não calcula Kc, Zr, p, balanço da cultura, manejo nem plano. Calcula o que não depende da cultura: ET0, chuva, reanálise, evaporação do solo exposto e classes da água.
- **Arroz irrigado:** o solo fica com lâmina de água e o limite é fração da saturação, então não há balanço de depleção. O app mostra a ETc.
- **Condição da linha:** cada cultura leva a condição a que o Kc se refere (por exemplo, "cajueiro-anão adulto com 150 a 330 plantas/ha"), e o laudo a escreve.

**Limitações (C17):**
- célula de 0,5° × 0,625°;
- ET0 corrigida pelas estações do INMET, com o erro medido;
- chuva da POWER sem correção, com o erro medido e a recomendação do pluviômetro;
- AD de 0 a 40 cm estendida à Zr;
- chuva no começo do dia;
- escoamento e ascensão capilar em zero;
- estado inicial não medido (por isso a faixa);
- dados GEOS-IT substituídos depois;
- Kc da fase informada e Zr típica;
- salinidade dependente de medição;
- triagem, que não substitui a medição da umidade.

**Saída de `avaliar` (C18):**

```
{ situacao: "ok" | "sem_produto" | "indisponivel" | "bloqueado" | "sem_parametro" | "entrada_invalida", motivo,
  entrada: { cultura, fase, bioma, classes, granulometria, sistema, agua, solo_quimica, zr_informada },
  textura, ad, zr, kc, et0, sequeiro, irrigacao_zona (com decisao), manejo, evaporacao,
  reanalise, concordancia, plano, clima, salinidade, alertas, limitacoes }
```

- "sem_produto": a revisão aprovada não traz o produto `agua_solo` (P6).
- "indisponivel": o produto foi gravado como "indisponível"; o motivo é o da consulta.
- "bloqueado": unidade ou instante fora da regra, as mesmas conferências da auditoria; o motivo é a primeira mensagem de bloqueio.
- "sem_parametro": a cultura não tem linha no FAO-56 (eucalipto); os blocos que não dependem da cultura são calculados.
- "entrada_invalida": um campo do cartão é inválido (fase, sistema, granulometria ou composição, Zr, CE e RAS da água, CEes e PST do solo, município). O motivo é a mensagem de erro do cálculo, a mesma que o cartão mostra junto do campo. Nenhum bloco é calculado com entrada inválida: o app não corrige o valor digitado.
- Uma cultura que não existe em `culturas.json` é erro de programa, não de entrada: `avaliar` lança erro ("cultura sem tabela da água no solo: …").

## 6. Partes D e E: interface e laudo

### 6.1 Interface

| Regra | Descrição | Testes |
|---|---|---|
| I1 | **Cartão "Água no solo e irrigação"** (`cartao-agua`), depois do cartão da meteorologia (campos abaixo). | A37 |
| I2 | **Cálculo ao vivo.** O cartão recalcula ao mudar um campo, a cultura ou a revisão aprovada. As entradas ficam na loja `agua`, pelo id da análise. Os campos novos não entram em `FORM_LAB` nem em `Pred.ALVOS`. | A37 |
| I3 | **Sem revisão aprovada com o produto:** "Faça a consulta 'Na coleta' e aprove a revisão para calcular o balanço". Um dado inválido é avisado mesmo antes da consulta (`GeoAgua.conferirEntrada`, com as mensagens de `avaliar`). | A38, A51 |
| I4 | **Resultado no cartão** (conteúdo abaixo). | A37 |
| I5 | **Atalho.** O atalho "Água" entra na barra de atalhos. Os campos têm rótulo com unidade; a mensagem de cálculo tem `role="status"`. | A37 |

**Campos do cartão (I1):**

| Campo | Unidade | Observação |
|---|---|---|
| Areia, silte e argila | g/kg | A argila vem preenchida do laboratório, se houver |
| Fase da cultura | – | Inicial, intermediária (padrão) ou final |
| Sistema de irrigação | – | Lista da ANA, ou "comparar todos" (padrão) |
| CE da água | dS/m | |
| RAS | (mmol/L)^0,5 | |
| CE do extrato de saturação | dS/m | |
| PST | % | |
| Zr | m | Opcional, substitui a profundidade da tabela |

**Resultado no cartão (I4):**
- decisão (irrigar, aguardar, medir ou indeterminada) e faixa de Dr, com a RAW;
- TAW e RAW das duas zonas;
- ET0 da série, com o valor da NASA e a estação mais próxima usada na correção;
- manejo (irrigações, intervalo e lâminas);
- mês crítico do plano;
- salinidade;
- alertas.

### 6.2 Laudo

| Regra | Descrição | Testes |
|---|---|---|
| L1 | **Seção nova** "Água no solo, evaporação e irrigação", entre "Aptidão agrícola e correção do solo" e "Considerações finais" (subseções abaixo). | A39 |
| L2 | **Sem cálculo, a seção não some.** Ela diz por quê (sem coordenadas, sem revisão aprovada, revisão antiga sem o produto, produto indisponível ou cultura sem parâmetro) e o que fazer. | A40 |
| L3 | **Considerações finais.** Uma frase com a decisão da irrigação e a situação da salinidade. | A39 |
| L4 | **Quadro dos mapas.** "Mapas do território" (M4) na caracterização do local. | A7 |
| L5 | **Referências novas** (lista abaixo). Entram só quando a seção é calculada; `nasa_power` continua para a chuva estimada. | A41 |
| L6 | **Laudo em texto.** Uma linha com a decisão, a faixa de Dr e a salinidade. | A42 |
| L7 | **Módulo próprio.** A seção mora em `web/laudo_agua.js` (`GeoLaudoAgua.criar(utilitários)`), que só apresenta o resultado e não refaz cálculo. O `relatorio.js` passa os formatos e as cores e continua dono da diagramação. | A39 |
| L8 | **Explicação de cada número.** Cada subseção diz o que o número é, a equação ou a tabela de onde saiu, como se lê e a fonte (NBR 10520). O quadro "Fatores do local que ajustam o cálculo da água no solo" abre a seção e mostra o que solo, bioma, clima, radiação, cultura, água, relevo e sistema mudam no resultado. | A39 |

**Entrada da seção:** o laudo recebe `ctx.agua = { resultado: GeoAgua.avaliar(...) ou null, revisao: { numero, resumo } ou null }` e `ctx.mapas = Territorio.situacaoMapas(...)`. Sem `ctx.mapas`, o quadro dos mapas sai do levantamento que veio em `ctx.territorio`.

**Subseções da seção nova (L1):**
1. Condições meteorológicas e ET0 da série: quadro-resumo de C6 e a correção de C6a (por que existe, as estações usadas com distância e peso, a tabela dos 12 meses com a ET0 da NASA, o vento, o fator, a ET0 corrigida e a umidade, e o erro medido no país e na região do ponto).
2. Água disponível no solo: textura, AD (origem e faixa), Zr para irrigação e de sequeiro com cada fonte e o motivo, TAW, RAW e p. Quando as duas profundidades são iguais, o quadro tem uma linha só ("Irrigada e de sequeiro").
3. Balanço hídrico:
   - figura com a faixa de Dr da zona para irrigação, a linha da RAW e as barras de chuva, desenhada com `retangulo`, `linha`, `caminho` e `texto` do `pdf.js`;
   - tabela com o estado no dia anterior à coleta e a decisão.
4. Manejo da irrigação: resultado de C8 e tabela dos sistemas da ANA (eficiência, lâmina bruta e perda).
5. Evaporação e reanálise: C9, GWET, EVLAND por trecho, ETa de sequeiro e concordância (C11).
6. Planejamento mensal: tabela dos 12 meses (C12).
7. Salinidade e sodicidade: C14.
8. Cruzamentos: alertas de C15 e C16.
9. Limitações: C17, mais os valores congelados na revisão aprovada nº N, com o seu SHA-256.

**Referências novas (L5):**

| Chave | Referência |
|---|---|
| `pereira2025` | FAO-56, segunda edição, revisada em 2025 |
| `fao56` | FAO-56 de 1998: ET0 e raízes de árvores, palmeiras e pasto |
| `zarc` | Portarias do zoneamento agrícola (MAPA) |
| `miranda2003`, `miranda2013`, `embrapa_acai`, `inglese2017` | Raízes de coco, caju, açaí e palma forrageira; cada uma só quando a cultura é a dela |
| `raes2026` | Manual do AquaCrop 7.3, só nas três texturas calculadas |
| `bdsolos` | BDSolos (Embrapa), também nas texturas calculadas |
| `fao29` | FAO-29 |
| `ana_atlas` | ANA 2021 |
| `usda2017` | USDA 2017 |
| `mapa2022` | IN SPA/MAPA 1/2022 |
| `sudene2021` | Resolução CONDEL/SUDENE 150/2021 |
| `ibge_semiarido` | IBGE 2025 |
| `nasa_power` | POWER horária, diária e mensal, comunidade AG (a mesma referência da chuva estimada) |
| `inmet` | Dados históricos das estações automáticas do INMET (a mesma referência dos avisos) |
| `rosa2023` | NASA POWER contra estações de superfície, por clima |
| `bosilovich2016` | Especificação de arquivos do MERRA-2 (GMAO Office Note 9) |
| `spearman1904` | Correlação de postos |

## 7. Banco e auditoria

| Regra | Descrição | Testes |
|---|---|---|
| B1 | **Banco v5.** A versão 5 do `geomaker_solo` cria as lojas `mapas` (chave `id`), `agua` (chave `id`, o da análise), `calibracoes` (docs/CALIBRACAO_ESPEC.md) e `resultados` (B5). A migração da v4 mantém as sete lojas. | A43 |
| B2 | **Retenção.** As lojas `mapas` (M1) e `resultados` (B5) guardam os 30 registros mais recentes. | A2 |
| B3 | **Exportação.** A exportação para auditoria passa ao esquema "geomaker-auditoria-4". Inclui a loja `agua` e os metadados dos mapas (id, ponto, `salvo_em`, versão e, por imagem, título, fonte, largura, altura, SHA-256 e número de bytes), sem os bytes. | A9 |
| B4 | **Revisões.** A revisão da meteorologia com o produto `agua_solo` já fica na loja `meteo` com o seu resumo SHA-256. Nenhuma estrutura nova é necessária. | A14 |
| B5 | **Análise guardada por inteiro.** A loja `resultados` guarda o que o laudo usa: resultado do motor, sensibilidade, cultura, coleta, registro e o "documento" (foto, SHA-256 dela, nome do arquivo e os campos do formulário que são da análise). O registro é regravado quando a cultura ou um desses campos muda. Ele não entra na exportação para auditoria, porque leva a foto; "Apagar histórico" apaga a loja. | A47 |
| B6 | **Reabrir.** No histórico, a análise guardada por inteiro tem o botão "Abrir". Reabrir não gasta crédito: a análise volta com a cultura, o laboratório, as observações e a revisão da meteorologia, e os mapas salvos são restaurados. Análise feita com outra versão do motor não reabre, porque o laudo descreve o método do motor atual; o app diz para analisar a foto de novo. | A47, A49 |
| B7 | **O laudo é da análise mostrada.** Escolher outra foto não muda a foto, o SHA-256 nem os campos da análise que ainda está na tela. Até a 1.7.0, o laudo emitido depois de escolher outra foto levava a foto nova com o resultado antigo. | A48 |

## 8. Testes de aceitação

**Fixtures:**
- `tests/agua/power_diario_2026-08-18_12-15.json` (Crateús);
- `tests/agua/power_mensal_2001_2025.json`.

**Oráculos:**
- os exemplos publicados do FAO-56 e da FAO-29;
- os valores da fixture, recalculados por um script independente do módulo (`tests/oraculo_agua.py`, sem importar `geomaker_solo.agua`). O script fica fora da pasta das fixtures, roda com `python3 -I` e grava `tests/agua/oraculo.json`. A faixa do balanço sai por força bruta: uma grade densa de estados iniciais propagada dia a dia, sem as dobras que o módulo usa.

| Teste | Confere |
|---|---|
| A1 | `registroMapas` monta o registro com SHA-256 por imagem e legenda, sem endereços `data:` |
| A2 | A retenção deixa os 30 registros mais recentes |
| A3 | A restauração refaz os endereços `data:` e a origem "salvo" |
| A4 | `proximoPassoMapas` devolve o passo certo em cada linha da tabela de M3, na ordem da tabela |
| A5 | A emissão espera o levantamento em andamento e emite com os oito mapas (e2e com respostas simuladas) |
| A6 | Esgotado o limite, emite com o que chegou e "tempo esgotado" nos que faltam |
| A7 | `situacaoMapas` e o quadro do laudo listam presentes e ausentes com o motivo |
| A8 | O evento `online` inicia o levantamento pendente |
| A9 | A exportação "geomaker-auditoria-4" tem os SHA-256 dos mapas e nenhum byte de imagem (`metadadosMapas`) |
| A10 | Os endereços das duas consultas são idênticos aos da seção 4 |
| A11 | A janela do dia solar local nos três exemplos de P2 |
| A12 | Os anos das normais (2001 a 2025 para coleta em 2026) |
| A13 | A leitura da fixture: 120 datas, 12 parâmetros, −999 vira `null` nas 3 lacunas da radiação; parâmetro ausente gera erro |
| A14 | A auditoria do produto: ponto, janela, unidades, LST, lacunas, GEOSIT e procedência, com um bloqueio para cada alteração |
| A15 | Revisão antiga sem o produto: a mensagem de P6 |
| A16 | `classeTextural` nos casos de fronteira da seção 7 de FONTES |
| A17 | AD do laboratório, da estimativa, com a faixa dos cantos, e da argila medida sozinha; soma diferente de 1000 g/kg é erro |
| A18 | Zr das fontes oficiais nas 21 culturas (irrigação e sequeiro), com e sem restrição, com profundidade rasa e com Zr informada, para a imagem e para o mapa |
| A19 | p nos exemplos de C4; TAW e RAW do Exemplo 8.1 (cebola, tomate e milho em três solos) |
| A20 | Kc de Mocha, Taipei e Kimberly; limites de u2 e RHmin; fases inicial e final |
| A21 | ET0 da fixture: dias com valor, lacunas de 05/11, 14/12 e 15/12, totais do oráculo independente |
| A22 | Balanço do tomate do FAO-56 (Dr e Ks dia a dia) |
| A23 | Balanço em faixa da fixture: começo [0, TAW], convergência, faixa no dia anterior à coleta igual à do oráculo independente (cerca de 99% da TAW consumida); a faixa contém os balanços pontuais de qualquer estado inicial |
| A24 | A decisão nas quatro situações de C7 |
| A25 | Manejo irrigado na fixture (trecho de 06/11 a 13/12) igual ao oráculo; irrigação sem percolação |
| A26 | Evaporação do Exemplo 7.3; as 12 texturas com cálculo |
| A27 | A emenda da fixture em 01/12/2026; série só MERRA2 sem emenda; com as duas fontes e sem salto, trechos indeterminados |
| A28 | Concordância dentro do MERRA-2 na fixture (ρ e n iguais ao oráculo); menos de 10 pares não calcula |
| A29 | Plano mensal com as normais da fixture: P80 pela posição m/(N + 1), mês crítico, lixiviação natural |
| A30 | Semiárido oficial por código IBGE e indicadores sem município |
| A31 | Classes da FAO-29 nas fronteiras (0,7; 3,0; RAS 3, 6, 12, 20, 40 e 9) |
| A32 | LR e AW do exemplo do milho da FAO-29; tolerância em número, em faixa e só em classe; caracteres do SiBCS nas fronteiras (4, 7, 6 e 15) |
| A33 | Alertas de cruzamento para LA, RL, GX, VX, SX e relevo forte ondulado |
| A34 | Cultura sem parâmetro (eucalipto) e arroz irrigado |
| A35 | Limitações sempre presentes |
| A36 | `avaliar` de ponta a ponta na fixture, com paridade entre JavaScript e Python |
| A37 | e2e: cartão, cálculo ao vivo, gravação na loja `agua` e atalho |
| A38 | e2e: cartão sem revisão aprovada |
| A39 | Laudo com a seção, a figura, as tabelas e a frase final (texto lido do PDF) |
| A40 | Laudo sem cálculo: a seção diz por quê |
| A41 | Referências novas só com a seção calculada |
| A42 | Linha da água no laudo em texto |
| A43 | Banco v5 a partir de um banco v4 com dados |
| A44 | Respostas de campo de rocha e de drenagem na Zr, nos alertas, no resultado e no laudo |
| A45 | `completarMapas` guarda o mapa que não veio, com a data da consulta que o trouxe |
| A46 | e2e: consulta sem internet ou que falhou não apaga os mapas da tela; o cartão diz que os mapas ficaram no aparelho |
| A47 | O registro da loja `resultados` tem o que o laudo usa e passa pela clonagem do IndexedDB; outra versão do motor não reabre |
| A48 | O documento da análise não muda quando o formulário passa a ser de outra foto (unidade e e2e) |
| A49 | e2e: depois de recarregar a página sem internet, a análise reabre pelo histórico, sem gastar crédito, e o laudo sai com os oito mapas salvos |
| A50 | O código Android registra o aviso de rede do sistema, lê o estado na abertura, repete o estado em cada página nova e cancela o aviso ao fechar |
| A51 | `conferirEntrada` dá, sem o produto, a mesma mensagem que `avaliar` dá para cada dado inválido |
| A52 | O registro da loja `agua` traz os campos digitados, a revisão usada e o resumo do resultado, sem a série diária |
| A53 | A retenção das três texturas calculadas sai de novo das suas partes (AD da IN 1/2022, ponto de murcha do BDSolos e AquaCrop) |
| A54 | Toda cultura do app tem linha na tabela da água ou está na lista das sem parâmetro |
| A55 | Arroz de sequeiro: a fração fixa corresponde a 90% da capacidade de campo, sem ajuste de textura nem de demanda |
| A56 | A faixa da evaporação contém todo par de TEW e REW da textura, toda umidade inicial e todo tempo nos dias sem registro (sorteio) e é alcançada nos extremos |
| A57 | O laudo cita a fonte de cada profundidade de raiz, mostra as duas zonas só quando são diferentes e explica a textura calculada, o limite do arroz e a tolerância em faixa ou em classe |
| A58 | `ajusteInmet` em Crateús igual ao oráculo independente (fator, vento e RHmin dos 12 meses, estações, distâncias e pesos); cada valor fica entre o menor e o maior das estações usadas; os pesos somam 1 |
| A59 | Sem estação com dado a até 250 km: mês sem correção, ET0 da POWER e aviso próprio |
| A60 | A ET0 de cada dia é a Eq. 6 com o vento das estações, vezes o fator do mês; dia sem dado da POWER continua sem ET0; o resumo traz os valores usados e os da POWER |
| A61 | O Kc da série e o do plano usam o vento e a umidade das estações; sem estação, os da POWER |
| A62 | O plano, o contexto climático e a aba Crédito rural usam a mesma ET0 corrigida |
| A63 | A tabela `ajuste_et0.json`: formato e valores plausíveis. Em 400 dias de 2026 tirados ao acaso (ano fora da tabela), a função do app, sem a própria estação, chega ao mesmo erro que o gerador calculou, e ele é menor que o da POWER |
| A64 | O laudo e o cartão mostram a ET0 da NASA, o fator, as estações e o erro medido |
| A65 | `completarCamadas` e `GeoCiencias.completar` guardam a camada que não respondeu, com a data e a fonte da consulta que a trouxe; a que respondeu agora vale, também quando diz "sem valor"; outro ponto ou outra data não completa nada |
| A66 | A camada que ficou da consulta anterior sai com a data dela no cartão, no laudo (PDF e texto) e na minuta do crédito rural, e a validade da triagem conta dessa data (JS e Python); e2e: consulta nova sem alguns serviços não tira camada do cartão, do laudo nem do dossiê |
| A67 | Servidor sobrecarregado (HTTP 502, 503 ou 504) ou falha de rede: um segundo pedido 1,5 s depois, no tempo que resta do mesmo limite, e só um; sem tempo para ele, vale a primeira recusa; tempo esgotado, HTTP 400, 404, 429 e 500 e resposta ilegível não se repetem (JS e Python); na meteorologia, a recusa que ficar leva o código |
| A68 | Os índices espectrais saem de um pedido só, com todas as bandas; a resposta sem alguma banda diz os índices que faltam, e a tabela sem a banda de qualidade não fala em confiabilidade conferida; consulta nova com menos bandas não substitui a anterior, mesmo que esta tenha mais períodos sem resposta; os pedidos de uma série cabem em 120 s (JS e Python) |

**Paridade Python.** `geomaker_solo/agua.py` repete as funções de `GeoAgua`. Cada caso roda nos dois lados, e as saídas e as mensagens de erro têm de coincidir:
- `tests/agua_paridade.js` roda os casos no JavaScript, com as tabelas de `dados/` injetadas como no app;
- `tests/test_agua.py` monta os casos, roda-os no Python e compara. Os números são comparados com tolerância relativa e absoluta de 10⁻⁹; `null` do JavaScript equivale a valor não finito do Python; as chaves de cada objeto têm de ser as mesmas.

Cobertura exigida pelo teste de paridade (cerca de 7 100 casos):
- todas as 30 funções públicas, cada uma com ao menos um caso válido;
- ao menos 6 500 casos válidos e 150 inválidos. Os inválidos cobrem cada mensagem de erro da leitura, da janela, da granulometria, da Zr, da salinidade e do município;
- a grade completa de areia, silte e argila de 1 em 1% para `classeTextural`, com as 12 classes do USDA;
- as seis situações de `avaliar`: ok, sem_produto, indisponivel, bloqueado, sem_parametro e entrada_invalida.

`tests/test_agua.py` também tem testes próprios do Python, que repetem A10 a A36 contra o oráculo independente e os exemplos publicados. A paridade sozinha não basta: os dois lados poderiam errar igual.

**Correções feitas durante o TDD.** Dois testes estavam errados em relação a esta especificação e foram corrigidos; o código já estava certo:
- A23: a função f(D) do balanço aplica o Ks (C7): f(D) = D + ETc × Ks(D).
- A31: RAS 12 fica na linha de 12 a 20 da FAO-29, porque a regra é "RAS < limite superior" (C14).

## 9. Fora do escopo da 1.8.0

São propostas para depois, se o autor quiser:
- conferir a AD com θ33 e θ1500 do SoilGrids;
- preencher a radiação ausente pela Eq. 50 do FAO-56, com o kRs calibrado no local;
- separar o escoamento superficial pelo número da curva (SCS-CN);
- usar sensores de umidade do solo no aparelho.
