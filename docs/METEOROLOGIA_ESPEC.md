# Especificação: Condições meteorológicas na coleta

Esta especificação cobre a seção meteorológica do GeoMaker Solo 1.4.0. Ela define as decisões que autorizam ou bloqueiam a emissão do laudo. Os testes em `SOIL/tests/js/meteorologia.test.js` seguem esta ordem, e cada regra abaixo tem pelo menos um teste. As fontes e os endereços estão em [METEOROLOGIA_FONTES.md](METEOROLOGIA_FONTES.md).

O módulo é `SOIL/web/meteorologia.js` (`GeoMeteo`). O núcleo é puro: não acessa a rede nem o relógio. A busca (`buscar`) e a hora atual (`agora`) chegam como parâmetros, como no levantamento do território.

## 1. Dados da coleta (nunca mudam)

Na análise, o app guarda junto da coleta:
- latitude e longitude;
- precisão do GPS em metros;
- data e hora UTC da foto;
- fuso IANA do aparelho (por exemplo, `America/Fortaleza`);
- deslocamento em minutos naquele instante.

Isso funciona sem internet. Nenhuma consulta meteorológica altera esses campos.

`GeoMeteo.coleta({lat, lon, precisao_m, data_hora_utc, fuso, deslocamento_min})` valida e congela esse registro. Coordenadas fora de −90..90 ou −180..180 e datas inválidas são recusadas.

## 2. Modos de consulta

| Modo | Instante de referência T | Para quê |
|---|---|---|
| **Agora** | a hora da consulta | Planejar a visita: última cena, idade da cena, avisos vigentes e previsão do município |
| **Na coleta** | a hora da coleta | O laudo: cena, chuva, avisos e seca daquele momento |

A previsão aparece só em "Agora" e nunca entra no laudo.

## 3. Regras de cada produto

### 3.1 Imagem infravermelha (GOES-19 canal 13 + CPTEC)

- **Na coleta:** entre as cenas cuja aquisição terminou até T, escolhe a de fim mais tardio. Uma cena que termina depois de T nunca vale, nem por um segundo. A diferença `T − fim` aparece em minutos. Sem nenhuma cena nas 3 h antes de T, o estado é `indisponivel`.
- **Agora:** escolhe a cena mais recente terminada até a hora da consulta e mostra a idade (`agora − fim`).
- **Conferência:** a imagem do CPTEC precisa existir para o mesmo horário nominal da cena (o início arredondado para 10 min) e ter 2192 × 2320 px. Sem isso:
  - o estado é `nao_conferida`;
  - a cena GOES continua registrada (início e fim);
  - o ponto não é marcado.
- **Cobertura:** o ponto precisa estar dentro do retângulo −116°..−25° de longitude e 35°..−56° de latitude. Fora dele, o estado é `nao_cobre`.
- **Recorte:** fica guardado como JPEG, com estes dados:
  - a URL da imagem e a chave da cena no S3;
  - o perfil de georreferência (`cptec_ams_ret_2192x2320`);
  - o pixel do ponto.

### 3.2 Chuva antes da visita (estações do INMET)

- **Estação:** a mais próxima, entre as que estavam em operação em T. O laudo mostra o código, o nome e a distância em km. Acima de 50 km, a auditoria dá um alerta de representatividade.
- **Janelas:** 24 h e 72 h, que terminam na última hora cheia até T, em UTC. Exemplo: T = 17:20 UTC dá a janela de 24 h de 17:00 da véspera até 17:00. Cada janela tem 24 ou 72 leituras esperadas. Cada leitura é o acumulado da hora que termina em `HR_MEDICAO`.
- **Série completa:** todas as leituras existem e são números maiores ou iguais a zero. Só então o acumulado é afirmado, inclusive **0 mm**.
- **Série incompleta:**
  - o laudo mostra quantas leituras vieram, quais horas faltam e a soma parcial como "pelo menos X mm (parcial)";
  - o acumulado integral da janela não é afirmado.
- **Unidade:** mm. Um valor negativo ou que não é número é uma leitura inválida: ele vira lacuna e gera um alerta.
- **Origem da medição (1.5.0), nesta ordem:**
  1. API do INMET com o token do engenheiro (`origem: inmet_api`);
  2. sem token, ou se a API recusar ou falhar: o arquivo anual de **dados históricos** do INMET (`origem: inmet_historico`), lido por faixas do ZIP, só a entrada da estação. O app confere o código WMO dentro do CSV. Leitura vazia ou −9999 é lacuna, nunca 0 mm;
  3. se o arquivo do ano ainda não cobrir a janela (o INMET o publica mais ou menos uma vez por mês), o estado é `indisponivel`, com a data até onde o arquivo vai.
- **Sem medição:** o estado é `indisponivel`, com os motivos de cada tentativa (token e arquivo). O laudo escreve a limitação.
- **O registro diz de onde veio:** `tipo: medicao`, `origem`, as URLs (a do token aparece como `{token}`) e, no arquivo histórico, a entrada do ZIP e a data até onde ele vai.

### 3.2a Chuva estimada (NASA POWER, só "Na coleta")

- **O que é:** precipitação corrigida do modelo (`PRECTOTCORR`, GEOS-IT/MERRA-2), em grade de 0,5° × 0,625°. É **estimativa**, não medição no talhão. Fica num produto separado, `chuva_modelo`, com `tipo: modelo`.
- **Hora:** o rótulo HH da NASA POWER é a média de HH:00 a HH+1:00 UTC. O app soma o valor no fim da hora (HH+1), para usar as mesmas janelas da estação.
- **Série incompleta:** a NASA POWER publica com 2 a 3 dias de atraso. Faltando horas, vale a mesma regra da estação: "pelo menos X mm (parcial)" e o atraso escrito. `-999` é lacuna.
- **Nunca substitui a medição:** a estimativa não sustenta nenhuma afirmação sobre chuva no talhão (seção 6). Ausência de dado não é 0 mm, e previsão nunca entra como observação.
- **Não usar:** previsão (só em "Agora"), "downscaling" para dentro da célula da grade ou preenchimento de lacunas com zero.

### 3.3 Avisos do INMET

- **Aviso aplicável:** foi emitido (`sent`) até T, vale em T (`onset ≤ T ≤ expires`) e cobre o ponto. Cobrir o ponto quer dizer que o ponto está dentro do polígono do CAP, ou que o município do ponto está na lista do aviso.
- **Consulta que falhou:** o estado é `indisponivel`. O laudo escreve **consulta indisponível**, nunca "sem avisos".
- **Ausência de aviso:** só é afirmada quando valem as três condições abaixo. Se a segunda não valer, o estado é `historico_nao_verificavel`.
  1. a consulta deu certo;
  2. o histórico cobre T, isto é, o aviso mais antigo do feed começou (`onset`) até 7 dias antes de T, porque em 12/2026 houve aviso válido por 5,5 dias;
  3. nenhum aviso é aplicável.
- **Avisos encontrados:** entram sempre no laudo, mesmo quando o histórico não cobre T. Cada um leva a fonte, o identificador, a emissão, a validade, o evento, a severidade, a área e o texto oficial.

### 3.4 Seca regional (Monitor de Secas da ANA)

- **Edição usada:** a mais recente com data de publicação até T. Edições publicadas depois de T não entram.
- **Classe:** a classe é a camada mais alta que contém o ponto: S4, S3, S2, S1, S0 ou "sem seca relativa". Fora de todas, o estado é `fora_da_area`.
- **No laudo:**
  - a classe aparece como condição **regional** do mês de referência;
  - o laudo mostra também o mês e a data de publicação da edição;
  - o texto da UF é citado como o órgão o publicou.

## 4. Revisões

- O resultado de uma consulta "Na coleta" é uma **revisão**, numerada a partir de 1. Ela traz os produtos, a auditoria e um resumo (SHA-256 do JSON canônico das evidências).
- Uma revisão em rascunho pode ser substituída por uma nova consulta.
- Quando o engenheiro **aprova** uma revisão, ela fica congelada.
- Se uma nova consulta mudar a evidência de uma revisão aprovada, ela cria a revisão seguinte, em rascunho. Uma consulta com a mesma evidência não cria revisão.
- O laudo emitido guarda o número e o resumo da revisão. Ao reabrir, o app recupera exatamente aquela revisão, com a mesma cena, os mesmos valores e as mesmas fontes, mesmo que existam revisões mais novas.

### 4.1 Banco local para uso offline e auditoria (1.5.0)

Tudo o que o app baixa e calcula fica no banco do aparelho (IndexedDB `geomaker_solo`, versão 2), sem limite de quantidade e sem depender de internet para reabrir:

| Loja | Guarda |
|---|---|
| `analises` | Cada análise classificada (amostra e lote), como já era |
| `meteo` | O histórico de cada coleta: a coleta original, todas as revisões (rascunho e aprovadas) e os laudos emitidos. As revisões guardadas no `localStorage` pela 1.4.0 passam ao banco na primeira abertura (`migrado_de: localStorage`) |
| `consultas` | Cada consulta às fontes: modo, hora, versão do app, número e resumo da revisão e a **proveniência de cada download** (URL com o token mascarado como `{token}`, faixa de bytes, hora, status HTTP, tamanho e SHA-256 do corpo). No modo "Agora", que não vira revisão, guarda os produtos e o SHA-256 deles |

Exportações em **Sobre**:
- **Banco para auditoria (JSON):** análises, meteorologia, consultas e a tabela de variáveis, num arquivo `geomaker-auditoria-1`. O nome do arquivo leva o início do SHA-256 do conteúdo, para conferir com `sha256sum`.
- **Variáveis para estatística (CSV):** uma linha por análise, com as colunas da cor e da classificação e as variáveis meteorológicas da última revisão aprovada (ou da última revisão). Série incompleta ou fonte indisponível ficam **vazias**, nunca 0. As análises do lote ficam sem meteorologia. É a base para correlação, validação cruzada e modelos preditivos.

O token do INMET nunca entra no banco, no laudo nem nas exportações.

## 5. Auditoria automática

Cada verificação dá `ok`, `alerta` ou `bloqueio`.

| Verificação | Bloqueia quando |
|---|---|
| Localização | O ponto do produto difere do ponto da coleta, ou o pixel marcado está fora da imagem; o ponto da NASA POWER difere mais de 0,01° |
| Cronologia | A cena termina depois de T; um aviso foi emitido depois de T ou não vale em T; a janela de chuva passa de T; a edição de seca foi publicada depois de T |
| Unidade | A chuva não está em mm, ou o acumulado é negativo; a NASA POWER não respondeu em mm/hora |
| Cobertura | Um produto afirma cobrir o ponto sem cobrir |
| Procedência | Um produto disponível não tem fonte, URL ou identificador |

Os alertas não bloqueiam. Exemplos: estação a mais de 50 km, série de chuva incompleta, histórico de avisos não verificável, fonte indisponível.

## 6. Validação das conclusões

As observações de campo que vão para o laudo passam por um conferidor de afirmações meteorológicas. Uma afirmação sem suporte **bloqueia a emissão** até ser corrigida.

| Afirmação no texto | Exige |
|---|---|
| tornado | Um aviso aplicável cujo texto oficial cite tornado |
| granizo | Um aviso aplicável que cite granizo |
| temporal, tempestade, chuva forte | Um aviso aplicável de tempestade ou de chuvas intensas |
| "sem chuva", "não choveu", 0 mm (24 h ou 72 h) | A janela correspondente completa e com soma zero |
| choveu, chuva de X mm | A janela completa com soma maior que zero e, se houver X, a diferença de no máximo 0,5 mm. Só a chuva **medida** na estação conta; a estimativa da NASA POWER não sustenta afirmação |
| seca, ou uma classe (fraca, moderada, grave, extrema, excepcional, S0–S4) | A classe do Monitor no ponto; "sem seca" exige "sem seca relativa" |
| "sem aviso" | A ausência afirmada pela regra 3.3 |

A imagem de satélite sozinha não sustenta nenhuma afirmação de tempo severo. Nuvens frias são uma condição da nuvem, não um evento no talhão.

## 7. Emissão

O laudo pode ser emitido quando valem as três condições:
1. a revisão meteorológica mais recente está aprovada pelo engenheiro, ou não houve consulta;
2. a auditoria dessa revisão não tem bloqueios;
3. a validação das conclusões não tem bloqueios.

Uma fonte indisponível não impede a emissão. O laudo segue com a limitação escrita, e só as conclusões que dependiam daquela fonte ficam sem suporte.

Quando só falta a aprovação (`falta_aprovar`), o aviso do cartão diz isso, resume a auditoria e traz o botão "Aprovar e gerar o laudo" (ou "Aprovar e compartilhar"), que aprova a revisão e segue com o que a pessoa pediu. A aprovação continua sendo um ato de quem usa: o app nunca aprova sozinho. Com bloqueio na auditoria, o aviso traz "Consultar de novo".

## 8. Casos de aceite

| Caso | Teste |
|---|---|
| Coleta ontem, emissão hoje, com cena posterior disponível: o laudo usa a cena da visita e mostra a diferença; "Agora" mostra a cena de hoje | `aceite 1` |
| Estação com zero em todas as horas: 0 mm. Estação com leituras faltando: lacuna exibida e acumulado integral não afirmado | `aceite 2` |
| Consulta de avisos falhou: consulta indisponível; ausência só com consulta bem-sucedida e histórico que cobre a visita | `aceite 3` |
| Imagem com nuvens frias e texto que afirma tornado no talhão: bloqueio até a correção | `aceite 4` |
| Coleta offline, consulta posterior e reabertura: a coleta original é recuperável e o laudo emitido mantém a revisão, a cena, os valores e as fontes | `aceite 5` |
| Sem token: a chuva medida vem do arquivo histórico do INMET (lido por faixas); se o arquivo não cobre a visita, fica indisponível com a data até onde ele vai | `chuva sem token` |
| NASA POWER com atraso: estimativa parcial, separada da medição, sem sustentar afirmação no talhão | `NASA POWER` |
| Banco: cada download com URL mascarada e SHA-256; exportação de auditoria e CSV de variáveis com lacunas vazias | `banco: cada download…`, `banco: variáveis…` e o teste no navegador |
