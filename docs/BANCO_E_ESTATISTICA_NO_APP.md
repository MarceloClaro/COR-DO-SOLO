# Especificação: banco de variáveis, laboratório e aba Estatística (GeoMaker Solo 1.6.0)

Esta especificação leva para dentro do aplicativo o que as outras duas descrevem: o motor estatístico e os preditores ([ESTATISTICA_ESPEC.md](ESTATISTICA_ESPEC.md)) e as fontes de bacia hidrográfica, magnetismo e índices espectrais ([GEOCIENCIAS_FONTES.md](GEOCIENCIAS_FONTES.md)).

O módulo novo é `SOIL/web/variaveis.js` (`GeoVariaveis`). Ele é puro (sem rede, relógio ou tela) e tem testes em `SOIL/tests/js/variaveis.test.js`, na ordem desta especificação. As variáveis do território saem de `GeoTerritorio.variaveis`, testada em `SOIL/tests/js/territorio.test.js`. A parte de tela e de banco fica em `app.js` e é coberta pelo teste de ponta a ponta (`SOIL/tests/apk_navegador.js`).

## 1. Regras

1. **Tudo no aparelho.** O banco, a tabela de variáveis, a estatística e os preditores funcionam sem internet. A internet só serve para levantar as camadas e as geociências do ponto, e para isso saem apenas as coordenadas e a data de referência.
2. **As quatro regras do roteiro.** Meteorologia posterior à coleta não entra como preditora. Dado de grade larga (9 km, 3,7 km, 500 m, 250 m) não vira medida do ponto, e cada coluna declara a resolução. Estimativa do SoilGrids não é análise de laboratório. Lacuna não vira zero, e nenhum resultado é inventado.
3. **Laboratório fica no aparelho.** O envio diário para a pesquisa continua levando só a loja `analises`. Os valores de laboratório e de produtividade só saem do aparelho nos arquivos que a pessoa exporta.
4. **Proveniência.** Cada levantamento guarda a hora da consulta, a versão do app e o resultado de cada fonte. Cada valor de laboratório guarda a origem (formulário, planilha do lote ou importação), a hora e, quando veio de arquivo, o nome e o SHA-256 do arquivo.
5. **Nada é sobrescrito sem histórico.** Um valor novo de laboratório para a mesma análise guarda a versão anterior em `anteriores`. Um levantamento novo do mesmo ponto vira outro registro, e a tabela usa o mais recente.

## 2. Banco do aparelho

IndexedDB `geomaker_solo`, versão 3. As lojas da 1.5.0 (`analises`, `meteo` e `consultas`) não mudam. Sem IndexedDB, as lojas novas ficam na memória da sessão, como as outras.

| Loja | Chave | Registro |
|---|---|---|
| `levantamentos` | `id` = `territorio│ponto│consultado_em` ou `geociencias│ponto│data_referencia│consultado_em` (a data entra no id porque o mesmo ponto pode ter coletas em datas diferentes) | `tipo` (`territorio` ou `geociencias`); `ponto` ("lat,lon" com 6 casas); `lat`; `lon`; `analises` (ids das análises que usam o levantamento); `data_referencia` e `origem_data` (só nas geociências: o dia em que termina a janela do MODIS e de onde ele veio: `exif`, `arquivo`, `informada` ou `analise`); `consultado_em`; `app_versao`; `resultado` (o levantamento sem imagens; o do território leva o relevo do ponto em `terreno`) |
| `laboratorio` | `id` = id da análise | `amostra`; `valores` (só as colunas preenchidas); `origem` (`formulario`, `planilha do lote` ou `importacao`); `arquivo` (`{nome, sha256}` ou nulo); `salvo_em`; `app_versao`; `anteriores` (as versões anteriores, da mais antiga para a mais nova, cada uma sem o próprio histórico) |
| `estatisticas` | `id` = `tipo│executado_em` | `tipo` (`correlacoes`, `grupos`, `componentes`, `espacial` ou `preditores`); `parametros`; `n`; `resultado` (sem modelo treinado, resíduos, escores nem valores por amostra); `tabela_sha256` (SHA-256 do CSV das linhas usadas); `executado_em`; `app_versao` |

(O separador `│` acima é a barra vertical `|`.) Um levantamento só é gravado quando ao menos uma fonte respondeu (o campo magnético principal, calculado no aparelho, não conta): sem resposta, a análise continua pendente e **Completar levantamentos** tenta de novo.

## 3. Tabela de variáveis

`GeoVariaveis.linhas({ analises, meteo, levantamentos, laboratorio })` devolve uma linha por análise e uma por coleta com meteorologia sem análise no banco (como na 1.5.0), com as colunas de `GeoVariaveis.colunas()`, nesta ordem:

1. **Análise**: as 15 colunas da 1.5.0 (`analise_id`, `analise_utc`, `origem`, `amostra`, `classe_1`, `prob_1`, `confianca`, `munsell_umida`, `umida_h`, `umida_v`, `umida_c`, `L`, `a`, `b`, `argila_est`), seguidas de `horizonte`, `profundidade_cm`, `umidade`, `textura`, `bioma`, `indice_avermelhamento` e `estabilidade`.
2. **Meteorologia**: `GeoMeteo.CAMPOS_VARIAVEIS`, com a revisão da 1.5.0 (a última aprovada; sem aprovação, a última).
3. **Território**: `GeoTerritorio.CAMPOS_VARIAVEIS` (seção 3.1).
4. **Geociências**: `geo_data_referencia`, `geo_origem_data` e `GeoCiencias.CAMPOS_VARIAVEIS`.
5. **Laboratório**: as colunas de `GeoPreditores.ALVOS` (`lab_ph`, `lab_v`, `lab_ctc`, `lab_argila`, `lab_m`, `lab_mo`, `lab_p`, `lab_k`, `produtividade`), seguidas de `lab_origem` e `lab_salvo_em`.

Pareamento:

- **meteorologia**: pela hora da análise (até o segundo), só nas análises de amostra, como na 1.5.0;
- **levantamentos**: de cada tipo, o mais recente (pelo `consultado_em`) cuja lista `analises` contém o id da análise;
- **laboratório**: pelo id da análise.

Ausência é nulo em todas as colunas. Análise sem levantamento fica com as colunas do território e das geociências nulas; sem laboratório, com as de laboratório nulas. A latitude e a longitude vêm da coleta da meteorologia e, sem ela, do registro da análise (como na 1.5.0).

### 3.1 Variáveis do território

`GeoTerritorio.variaveis(lev, terreno)` devolve as colunas de `GeoTerritorio.CAMPOS_VARIAVEIS`. Camada que falhou deixa as colunas dela nulas.

| Coluna | Origem | Unidade | Uso |
|---|---|---|---|
| `terr_consulta_utc` | hora do levantamento | data e hora | contexto |
| `terr_municipio`, `terr_municipio_ibge` | malha municipal do IBGE | nome – UF; código | identificação |
| `terr_pedologia_simbolo`, `terr_pedologia_classe`, `terr_pedologia_ordem` | mapa de solos do IBGE, 1:250.000 | símbolo da unidade; classe do componente principal; ordem | covariável (categoria) |
| `terr_geologia_unidade`, `terr_geologia_sigla` | geologia do IBGE, 1:250.000 | nome; sigla | covariável (categoria) |
| `terr_geomorfologia` | geomorfologia do IBGE, 1:250.000 | primeira unidade no ponto | covariável (categoria) |
| `terr_vegetacao` | vegetação do IBGE, 1:250.000 | legenda | covariável (categoria) |
| `terr_sg_argila_0_30_pct`, `terr_sg_argila_30_100_pct` | SoilGrids 2.0, 250 m | % | covariável (estimativa global, nunca alvo) |
| `terr_sg_ph_agua` | SoilGrids 2.0, 250 m | — | covariável (idem) |
| `terr_sg_carbono_g_kg` | SoilGrids 2.0, 250 m | g/kg | covariável (idem) |
| `terr_npp_ms_t_ha_ano` | MODIS MYD17A3HGF, 500 m (até a 1.7.0, MOD17A3HGF) | t de matéria seca/ha por ano | covariável |
| `terr_altitude_m` | modelo de elevação (pixel de cerca de 38 m) | m | covariável |
| `terr_declive_ponto_pct`, `terr_declive_medio_pct` | idem; médio num raio de 500 m | % | covariável |
| `terr_tpi_m` | idem (índice de posição topográfica) | m | covariável |
| `terr_classe_relevo` | idem (classes da Embrapa) | categoria | covariável (categoria) |

O NDVI do território (janela de 150 dias que termina no dia da consulta) não entra na tabela: a coluna `esp_ndvi` das geociências usa a janela que termina na data de referência da coleta.

### 3.2 Dicionário

`GeoVariaveis.dicionario()` devolve uma entrada por coluna, na ordem da tabela: `campo`, `rotulo`, `unidade`, `tipo` (`numero`, `categoria`, `texto`, `data` ou `logico`), `uso`, `fonte` e `resolucao`.

| Uso | O que é | Na estatística |
|---|---|---|
| `identificacao` | id, datas, amostra, coordenadas, município | não entra (as coordenadas servem à parte espacial) |
| `alvo` | medida de laboratório ou produtividade | correlações e alvo dos preditores |
| `covariavel` | variável do ponto, do campo ou da foto | correlações, grupos e preditora |
| `estimativa_app` | estimativa do próprio app (classe, probabilidade, argila estimada, estabilidade) | correlações, grupos e preditora; nunca alvo |
| `contexto` | descreve a consulta ou a qualidade (hora, revisão, origem, número de composições, IGRF) | só na tabela |

Colunas de laboratório têm sempre uso `alvo`. Na busca de preditores, outra coluna de laboratório não entra como preditora: o objetivo é estimar o que custa caro a partir do que o app já tem.

## 4. Laboratório

### 4.1 Colunas e faixas

| Coluna | O que é | Unidade | Faixa aceita |
|---|---|---|---|
| `lab_ph` | pH em água | — | 0 a 14 |
| `lab_v` | saturação por bases (V) | % | 0 a 100 |
| `lab_ctc` | CTC a pH 7 (T) | cmolc/dm³ | 0 a 200 |
| `lab_argila` | argila | % | 0 a 100 |
| `lab_m` | saturação por alumínio (m) | % | 0 a 100 |
| `lab_mo` | matéria orgânica | g/dm³ | 0 a 1000 |
| `lab_p` | fósforo disponível | mg/dm³ | 0 a 10000 |
| `lab_k` | potássio disponível | mg/dm³ | 0 a 10000 |
| `produtividade` | produtividade da área da amostra | kg/ha | 0 a 300000 |

- Aceita vírgula decimal ("6,1"). Texto que não é número ("<1", "n.d.") é recusado com o motivo: o app não interpreta limite de detecção.
- Valor fora da faixa é recusado, não cortado.
- O app não converte unidade nem método. A planilha deve trazer as unidades da tabela (por exemplo, argila em g/kg vira % dividindo por 10 antes de importar, e o K em cmolc/dm³ vira mg/dm³ multiplicando por 391). Use um só método de extração de P no banco.

### 4.2 De onde vêm os valores

1. **Formulário da amostra.** A seção "Tenho análise de laboratório" ganha matéria orgânica, fósforo, potássio e produtividade. Ao analisar, os campos preenchidos são gravados com a análise (com os valores e o id do momento da análise, mesmo que a gravação termine depois). Mudança feita depois (evento de mudança do campo) atualiza o registro da análise mostrada, guardando a versão anterior. O formulário representa o estado completo: campo apagado sai dos valores.
   - Valor recusado aparece ao sair do campo e antes de o resultado ser desenhado ("Não gravado com a análise: …", com o motivo): se surgisse depois, empurraria o resultado para baixo com a tela já rolada até ele.
   - Ao carregar outra foto, o formulário deixa de ser o da análise mostrada: mudar um campo não altera o laboratório dela. Se os campos ainda têm valores, um aviso diz que eles vêm da análise anterior e serão gravados com a nova análise.
   - Abaixo da composição estimada, o resultado mostra "Laboratório gravado com esta análise: …", com os valores como foram informados (até 2 casas, sem zeros acrescentados).
2. **Planilha do lote.** Colunas opcionais `lab_ph` … `produtividade` na planilha de metadados, gravadas com a origem `planilha do lote`, o nome e o SHA-256 da planilha. Valor inválido não impede a análise da foto: a coluna fica de fora e o motivo aparece no resumo do lote ("Valores de laboratório recusados"), que também conta as análises com laboratório gravado. A validação dos valores é `GeoVariaveis.valorLab(coluna, bruto)`, a mesma do formulário e da importação.
3. **Importação na aba Estatística**, para os resultados que chegam depois da análise (seção 4.3).

### 4.3 Importação

`GeoVariaveis.lerLaboratorio(texto)` lê o CSV com o separador da planilha do lote (vírgula, ponto e vírgula ou tabulação, escolhido pelo cabeçalho) e devolve `{ colunas, desconhecidas, linhas, erro }`. Cada linha traz `numero` (a linha do arquivo, contando o cabeçalho como 1), `analise_id`, `amostra`, `valores` e `recusados` (`{coluna, valor, motivo}`). O arquivo precisa de `analise_id` ou `amostra` e de ao menos uma coluna de laboratório; sem isso, `erro` diz o que falta. Colunas desconhecidas vão para `desconhecidas` e são ignoradas.

`GeoVariaveis.parear(linhas, analises)` dá a cada linha uma `situacao`:

| Situação | Quando |
|---|---|
| `ok` | uma única análise corresponde (pelo `analise_id` ou, sem ele, pela amostra) |
| `nao_encontrada` | nenhuma análise corresponde |
| `ambigua` | só com a amostra e mais de uma análise tem esse código; vêm os ids candidatos |
| `duplicada` | duas ou mais linhas apontam para a mesma análise (todas ficam assim) |
| `sem_valores` | nenhum valor aceito na linha |

A amostra é comparada sem diferença de maiúsculas e sem os espaços das pontas. A tela mostra o nome e o início do SHA-256 do arquivo, as contagens por situação, os problemas (linha a linha, com o motivo de cada valor recusado) e as linhas prontas, e só grava as linhas `ok`, depois da confirmação. **Baixar modelo** gera `modelo_laboratorio.csv` com uma linha por análise do banco (`analise_id`, `amostra` e as colunas de laboratório, já preenchidas com o que estiver gravado).

`GeoVariaveis.mesclarLaboratorio(anterior, valores, info)` monta o registro novo. Na importação e na planilha do lote, as colunas trazidas substituem as do registro e as outras ficam; no formulário (`info.substituir`), os valores trazidos são o registro inteiro. A versão anterior vai para `anteriores`. Se nada mudar, o registro anterior volta como está, sem entrada nova no histórico.

## 5. Levantamentos no app

- **Amostra com coordenadas e internet**: o território (como antes) e as geociências são consultados juntos. A data de referência é a da coleta (o campo de data e hora da coleta, com a origem dele); sem ela, a da análise. Quando o relevo do território chega, o IGRF é refeito com a altitude do ponto.
- Os dois levantamentos são gravados em `levantamentos` com o id da análise. Uma análise nova no mesmo ponto, com o levantamento já pronto, entra na lista `analises` do registro existente. As geociências só são reaproveitadas com a mesma data de referência.
- **Lote**: o processamento não consulta a internet. Na aba Estatística, **Completar levantamentos** consulta ponto por ponto, nas análises com coordenadas e sem levantamento, o território (só as camadas que viram variáveis: município, geologia, geomorfologia, pedologia, vegetação, SoilGrids e produção primária, sem mapas, mais o relevo) e as geociências (sem mapas). A data de referência é a da análise (`origem_data` = `analise`). Coordenadas repetidas (6 casas) são consultadas uma vez. A tela mostra o progresso e tem um botão para parar; o que já foi gravado fica.
- **Mapas**: o mapa de drenagem (trechos da BHO sobre o mapa topográfico, seção 5 de GEOCIENCIAS_FONTES.md) e o da anomalia magnética entram no cartão do território e no laudo.

## 6. Aba Estatística

Terceira aba, depois de "Amostra" e "Lote e validação". Tudo é calculado no aparelho, sobre as linhas da tabela de variáveis.

1. **Banco**: quantas análises, quantas com coordenadas, com território, com geociências e com laboratório (por coluna), de `GeoVariaveis.resumo(tabela)`; o que está pendente, de `GeoVariaveis.pendentes(banco, dataLocal)`; e quantos cálculos já foram gravados. Botões: completar levantamentos (desativado quando nada está pendente; com progresso "Consultando i de N" e botão para parar); importar laboratório (CSV) e baixar o modelo da planilha; exportar a tabela (CSV), o dicionário (CSV) e o banco para auditoria (JSON). Os elementos da aba têm ids com o prefixo `est-`.
2. **Correlações**: a pessoa escolhe uma variável numérica e o método (Spearman, o padrão; Pearson; Kendall). A lista traz as correlações dela com as outras variáveis numéricas de uso `alvo`, `covariavel` ou `estimativa_app`, cada uma com n, coeficiente, IC 95%, p ajustado (Benjamini-Hochberg) e a frase de `descrever`. Termina com "Associação não é causa."
3. **Grupos**: uma variável numérica comparada entre as categorias de outra (Kruskal-Wallis), com o n e a mediana de cada grupo.
4. **Componentes principais**: das variáveis numéricas de uso `covariavel` com até 20% de lacunas. Mostra a variância explicada e as maiores cargas.
5. **Espacial**: I de Moran e semivariograma de uma variável numérica, nas linhas com coordenadas.
6. **Preditores**: alvo entre as colunas de laboratório e a produtividade; candidatas são as variáveis numéricas de uso `covariavel` ou `estimativa_app` (o motor descarta as que têm mais de 20% de lacunas e diz quais). O texto "Calculando…" aparece antes da conta. Sai o texto de `relatar(a, { semDescartadas: true })`, com a conclusão primeiro, e as variáveis descartadas numa lista recolhida com o motivo de cada uma; depois, a tabela das duas validações (espacial e aleatória) dos três modelos, a importância e o intervalo. Com preditor recomendado, **Estimar para as amostras sem laboratório** lista as estimativas com o intervalo de 90% e o rótulo "estimativa do modelo, não é análise de laboratório". As estimativas não são gravadas como laboratório.
7. Cada cálculo é gravado na loja `estatisticas`.

Mínimos: correlação a partir de n = 4, marcada como amostra pequena abaixo de 10; preditores a partir de 30 linhas completas. Abaixo disso, a aba diz quantas amostras faltam (seção 8.4 de ESTATISTICA_ESPEC.md).

## 7. Exportação para auditoria

- **Tabela (CSV)**: as colunas da seção 3, nesta ordem, com vírgula como separador, ponto decimal, 1/0 nos campos lógicos e BOM UTF-8. Nulo é célula vazia.
- **Dicionário (CSV)**: `campo,rotulo,unidade,tipo,uso,fonte,resolucao`.
- **Banco (JSON)**, esquema `geomaker-auditoria-2`: as lojas `analises`, `meteo`, `consultas`, `levantamentos`, `laboratorio` e `estatisticas`, a tabela (`variaveis`) e o `dicionario`. O nome do arquivo leva os 12 primeiros caracteres do SHA-256 do conteúdo.

## 8. Laudo

A seção "Caracterização do local" ganha, depois do relevo e da vegetação:

- **Bacia hidrográfica e drenagem**: o texto da bacia e a figura do mapa de drenagem;
- **Campo magnético**: a anomalia (EMAG2v3) com a figura do mapa regional e a legenda, e o campo principal (IGRF-14), com a declinação para corrigir rumos de bússola;
- **Índices espectrais**: o texto do resumo e um quadro com NDVI, EVI, SAVI, MSAVI e NBR (média, mínimo, máximo) e o número de composições. Uma nota diz por que o WDVI não é calculado.

Fonte que falhou aparece como limitação, com o motivo. As referências novas são as da seção 8 de GEOCIENCIAS_FONTES.md, citadas só quando a subseção sai.

## 9. Ponta a ponta

O teste de ponta a ponta simula a ANA, a NOAA e o ORNL (pela banda e pela janela pedidas) com as respostas gravadas em `tests/geociencias/respostas.json` e confere: as linhas das geociências e os 8 mapas no cartão do território; os dois levantamentos da amostra no banco, com a data de referência e a mesma altitude no território e no IGRF; o laudo com as três subseções e os mapas de drenagem e magnético; os valores de laboratório gravados com a análise (vírgula decimal aceita, "<1" recusado com o motivo, correção guardada no histórico, foto nova sem alterar a análise mostrada); o resumo do lote com o valor recusado da planilha; a aba Estatística (completar 6 levantamentos, importar a planilha do laboratório com linha sem análise e valor não numérico, correlações, grupos, componentes, espacial e preditores, cada cálculo gravado com o mesmo SHA-256 da tabela); a tabela e o dicionário exportados; e o JSON `geomaker-auditoria-2` com as lojas novas. Com `GEOMAKER_CAPTURAS=pasta`, o script grava capturas da aba e do cartão do território para revisão visual.

## 10. Casos de aceite (`variaveis.js`)

1. Análise de amostra com meteorologia, território, geociências e laboratório: uma linha com todas as colunas na ordem da seção 3 e os valores de cada fonte.
2. Análise do lote sem nada: as colunas de meteorologia, território, geociências e laboratório ficam nulas (nenhum zero).
3. Dois levantamentos de geociências para a mesma análise: vale o mais recente.
4. Levantamento de outra análise no mesmo ponto não entra: o pareamento é pela lista `analises`.
5. Importação: "6,1" vira 6,1; "<1" é recusado; 150 em `lab_argila` é recusado; amostra repetida em duas análises fica ambígua; duas linhas para a mesma análise ficam duplicadas; coluna desconhecida é listada.
6. Mescla: valor novo substitui e a versão anterior vai para `anteriores`; valores iguais não criam histórico; no formulário, campo apagado sai.
7. Dicionário: uma entrada por coluna, na mesma ordem; toda coluna de laboratório tem uso `alvo`; `argila_est` tem uso `estimativa_app`.
8. CSV: o cabeçalho é a lista de colunas; nulo vira célula vazia; vírgula, aspas e quebra de linha ficam entre aspas.
