# Fontes meteorológicas: verificação antes da integração

Antes de entrar no APK, cada fonte da seção **Condições meteorológicas na coleta** foi testada em 12/12/2026, entre 16 h e 20 h UTC. O teste usou um ponto em Crateús (CE), −5,18° e −40,67°, e uma visita passada: **11/12/2026 às 14:00 em Fortaleza (UTC−3), ou 17:00 UTC**.

Os testes saíram de um servidor fora do aparelho. No celular, a resposta pode mudar com a rede e com a versão do WebView. Por isso o app trata cada consulta como algo que pode falhar e mostra **consulta indisponível** em vez de inventar o dado.

| Fonte | Formato | Cobertura | Histórico | Acesso automatizado | Situação na versão 1.5.0 |
|---|---|---|---|---|---|
| GOES-19, ABI canal 13 (NOAA, AWS) | Lista XML do S3 e NetCDF de 24 MB por cena | Disco inteiro, a cada 10 min | Desde 2017 (GOES-16) | Livre, com CORS | **Usada** para o início e o fim exatos de cada cena |
| CPTEC/INPE, canal 13 da América do Sul | JPEG de 2192 × 2320 px, projeção retangular | −116° a −25° de longitude, 35° N a 56° S | Desde 06/2025, com falhas (uma cena de 15/01/2026 não existe) | Livre, sem CORS | **Usada** para a imagem do ponto |
| INMET, estações automáticas | JSON por hora | Cerca de 600 estações | Desde 2000 | **Exige token pessoal** (sem token, responde 204, sem dados). Ao pedido do projeto, o INMET não enviou token e indicou o portal, o BDMEP e o ACT (seção 2) | **Usada só com token**; sem token, o app segue para o arquivo histórico |
| INMET, dados históricos anuais | ZIP por ano (2026: 90 MB, 630 CSV, um por estação) | As mesmas estações automáticas | Desde 2000; o ano corrente é atualizado mais ou menos uma vez por mês | Livre, aceita leitura parcial (HTTP 206) | **Usada sem token** (1.5.0): só a entrada da estação é baixada |
| NASA POWER, API horária | JSON por ponto | Global, grade de 0,5° × 0,625° | Desde 2001; atraso de 2 a 3 dias | Livre, CC BY 4.0 | **Usada como estimativa** (1.5.0), separada da medição |
| INMET, avisos | RSS oficial e CAP 1.2 por aviso | Brasil, com polígono e municípios (IBGE) | Sem histórico oficial; o RSS mostra cerca de 10 dias | Livre, com CORS | **Usada** |
| INMET, previsão por município | JSON por código IBGE | Municípios | Só a previsão atual | Livre | **Usada só em "Agora"** |
| ANA, Monitor de Secas | API JSON das edições; mapa em shapefile (ZIP) | Áreas monitoradas do Brasil | Desde 07/2014 | API com CORS; ZIP sem CORS, aceita leitura parcial (HTTP 206) | **Usada** |

## 1. Imagem infravermelha: GOES-19 e CPTEC/INPE

**O que foi testado.** Primeiro, a lista do S3 da NOAA. O endereço `https://s3.amazonaws.com/noaa-goes19/?list-type=2&prefix=ABI-L2-CMIPF/2026/345/16/OR_ABI-L2-CMIPF-M6C13` devolve o nome de cada cena com o início e o fim da aquisição, por exemplo:

```
OR_ABI-L2-CMIPF-M6C13_G19_s20263451650207_e20263451659527_c20263451659597.nc
```

Nesse nome, `s` é o início (2026, dia 345, 16:50:20,7 UTC) e `e` é o fim (16:59:52,7 UTC). Cada cena tem 24 MB, pesada demais para baixar no celular a cada laudo. O app lê só a lista, que tem poucos kB, com CORS liberado (`Access-Control-Allow-Origin: *`).

Depois, o acervo do CPTEC: `https://satelite.cptec.inpe.br/repositoriogoes/goes19/goes19_web/ams_ret_ch13_baixa/AAAA/MM/S11161213_AAAAMMDDHHMM.jpg`.
- `HHMM` é o início nominal da cena, em UTC.
- O título da imagem traz o intervalo, por exemplo "202612111700 - 202612111709 GMT".
- A imagem tem a legenda de temperatura de brilho em °C.
- O acervo não lista diretórios. O app pede o arquivo da cena exata que a NOAA indicou.

**Georreferência conferida.** A moldura da imagem tem marcas a cada 5°. As marcas foram medidas na própria imagem: 115° W está em x = 69, 25° W em x = 2176, 35° N em y = 97 e 55° S em y = 2204. São **23,4111 px por grau** nos dois eixos.

Fortaleza, Natal, Recife, Salvador e São Luís caíram exatamente sobre o litoral, e Crateús sobre o interior do Ceará. O app só usa essa conta se a imagem tiver exatamente 2192 × 2320 px. Se o CPTEC mudar o layout, o laudo diz "georreferência não conferida" e não marca o ponto.

**Visita de teste.** A cena que termina mais perto das 17:00 UTC sem passar dela é a de 16:50:20 a 16:59:52 UTC. Ela termina 8 s antes da visita. A cena das 17:00 só termina às 17:09:52 e por isso não vale para a visita. O CPTEC tem a imagem da cena 1650 (HTTP 200).

**Condições.** Os dados GOES da NOAA são públicos. As imagens do CPTEC/INPE são públicas, e o laudo cita o INPE como fonte. Sem CORS, o app baixa a imagem do CPTEC pela ponte nativa do APK. No navegador ela fica indisponível.

## 2. Chuva anterior à visita: estações do INMET

**O que foi testado.**
- `https://apitempo.inmet.gov.br/estacoes/T` devolve a lista de estações automáticas, com código, coordenadas, situação e início de operação.
- A estação mais próxima do ponto é a **A342 – Crateús**, a 0,8 km, em operação desde 2008.
- Os dados horários (`/estacao/{início}/{fim}/{código}`) responderam **HTTP 204, sem conteúdo**.
- A documentação de terceiros confirma que a API passou a exigir um token, pedido por e-mail ao INMET, no caminho `/token/estacao/{início}/{fim}/{código}/{token}`. Isso consta de [agrobr, jun/2026](https://agrobr.dev/docs/en/sources/inmet) e de [JuliaClimate/INMET.jl](https://github.com/JuliaClimate/INMET.jl).

**Campos usados.** O campo `CHUVA` traz o milímetro acumulado na hora terminada em `HR_MEDICAO`, do dia `DT_MEDICAO`, sempre em UTC. Nos testes, o app usa uma série sintética nesse formato. O arquivo de teste deixa isso claro.

**Acesso.**
- O servidor do INMET derruba conexões feitas pelo cliente padrão de linha de comando (`curl`).
- Ele aceitou o app quando ele se identificou com o próprio nome: `GeoMakerSolo/<versão> (Android; +https://github.com/MarceloClaro/COR-DO-SOLO)`.
- O app usa essa identificação e não se passa por navegador.
- O token é do engenheiro: ele o digita em "Sobre", e o token fica só no aparelho. Nada disso vai no código nem no APK.

**Resposta oficial do INMET (dezembro de 2026).** O projeto pediu um token ao INMET por e-mail. A Coordenação-Geral de Conformidade de Dados Meteorológicos respondeu sem enviar token:
- os dados públicos ficam no portal (`https://portal.inmet.gov.br/`, em Serviços → Dados Meteorológicos), com os dados das estações e os dados históricos;
- as séries históricas também estão no **BDMEP** (`https://bdmep.inmet.gov.br/`): a pessoa informa um e-mail, escolhe estação, variáveis e período, e confirma o pedido pela mensagem que recebe;
- instituições interessadas em cooperar com o INMET podem propor um **Acordo de Cooperação Técnica (ACT)**, se houver interesse recíproco e objeto compatível.

Consequências para o app:
- O caminho sem token (o arquivo de dados históricos, seção 2a) é o caminho principal. O campo do token continua em "Sobre" para quem obtiver um token por um canal oficial, como um ACT.
- O app não automatiza o BDMEP, porque o pedido exige um e-mail e uma confirmação feitos por uma pessoa. Importar o CSV que o BDMEP entrega fica para uma versão futura, a ser feita com um arquivo real como teste.

## 2a. Chuva sem token (versão 1.5.0)

Verificado em 12/12/2026 com o mesmo ponto de Crateús.

**Arquivo de dados históricos do INMET.**
- `https://portal.inmet.gov.br/uploads/dadoshistoricos/2026.zip` tem 90 MB e 630 entradas, uma por estação. O diretório central do ZIP tem 79.518 bytes, mais que os 64 KB do fim do arquivo, e o servidor aceita `Range`. O app lê o diretório e só a entrada da estação mais próxima, em vez de baixar os 90 MB.
- O nome da entrada diz até onde o arquivo vai. Exemplo: `INMET_NE_CE_A342_CRATEUS_01-01-2026_A_30-11-2026.CSV`, publicado em 04/12/2026 (`Last-Modified`). Uma visita de 11/12/2026 ainda não está nele: a chuva fica *consulta indisponível*, com essa data escrita.
- O CSV está em Latin-1, com `;` e vírgula decimal. O cabeçalho traz `CODIGO (WMO):;A342`, que o app confere. Cada linha tem `Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);…`, por exemplo `2026/11/30;2100 UTC;0;…`. A leitura das HH cobre a hora anterior, como na API com token. Célula vazia ou −9999 é lacuna.
- Exemplo real: a A342 mediu 11,4 mm em 16/11/2026. Para uma visita em 17/11/2026 às 15:00 UTC, a estação dá 11,6 mm em 24 h e 11,8 mm em 72 h.

**NASA POWER (estimativa).**
- `https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=PRECTOTCORR&community=AG&…&time-standard=UTC` devolve mm/hora por hora UTC, com `fill_value` −999 e a fonte do modelo no cabeçalho (GEOS-IT ou MERRA-2). A licença é CC BY 4.0.
- **Convenção da hora, conferida pelos dados:** o pico da radiação solar de céu claro, ajustado nos rótulos horários do mesmo ponto, caiu em 14,19 h. Somando meia hora, dá 14:41 UTC, o meio-dia solar em −40,67°. Logo o rótulo HH é a média de HH:00 a HH+1:00, e o app soma esse valor na hora que termina em HH+1.
- Na mesma visita de 17/11/2026, a NASA POWER estima 2,7 mm em 24 h e 4,2 mm em 72 h, contra 11,6 mm e 11,8 mm medidos na estação a 0,8 km. Por isso as duas ficam em linhas separadas, e só a medição sustenta afirmação sobre o talhão.

**Fontes avaliadas e não usadas.**

| Fonte | Por que não entrou |
|---|---|
| Open-Meteo | A API gratuita é só para uso não comercial; o ERA5 chega com cerca de 5 dias de atraso; o limite diário foi atingido durante o teste |
| NOAA Enterprise Rain Rate (`noaa-enterprise-rainrate-pds`) | Cada arquivo RRQPE de disco inteiro, a cada 10 min, tem cerca de 68 MB em NetCDF: pesado demais para o celular |
| CEMADEN, pluviômetros | A API de dados exige login (JWT) |
| FUNCEME | Só Ceará; a API é interna do site e o certificado TLS não validou na verificação |
| Portal Tempo do INMET | Protegido por reCAPTCHA; o app não contorna proteções |

## 3. Avisos e previsão do INMET

**Avisos.**
- `https://apiprevmet3.inmet.gov.br/avisos/rss` é o feed oficial, com 87 avisos de 02/12 a 12/12/2026. O RSS declara domínio público, com citação.
- Cada item aponta para `.../avisos/rss/{id}`, um documento CAP 1.2 com estes campos:
  - `identifier`, `sent` (emissão);
  - `onset` e `expires` (validade);
  - `event`, `severity`, `description`;
  - um `polygon` e a lista de municípios com o código IBGE.
- O endereço responde com CORS para o app.

**Sem histórico oficial.** O feed só mostra os últimos dias, em ordem de início.

A data de cada item do RSS (`pubDate`) é a do **início** do aviso, e não a da emissão. O aviso 56690, por exemplo, tem `pubDate` 14/12 00:00 e foi emitido em 12/12 às 12:15. A emissão exata está no CAP (`sent`).

Nos avisos de 12/2026, a validade chegou a 5 dias e meio: a onda de calor 56663 valeu de 09/12 10:55 a 14/12 23:59. Por isso, para uma visita passada, o app só afirma que "não havia aviso" quando três condições valem ao mesmo tempo:
1. a consulta deu certo;
2. o aviso mais antigo do feed começou pelo menos **7 dias** antes da visita;
3. nenhum aviso válido no horário da visita cobre o ponto.

Fora disso, o laudo diz "histórico não verificável". Com o feed de cerca de 10 dias, a verificação vale para visitas de até 3 dias atrás. Por isso o app consulta os avisos assim que houver internet depois da coleta.

**Na visita de teste.** Oito avisos valiam em 11/12 às 14:00. Só um cobria Crateús, tanto pelo polígono quanto pelo código IBGE 2304103: o **56677, Baixa Umidade**. Ele foi emitido em 10/12 e valia de 11/12 10:00 a 23:00. Os sete outros (tempestade, acumulado de chuva e onda de calor) eram de outras regiões.

**Previsão.** `https://apiprevmet3.inmet.gov.br/previsao/{código IBGE}` traz manhã, tarde e noite de cada dia, mas não a hora da emissão. Por isso a previsão aparece só em "Agora", com a hora da consulta, e nunca entra como evidência de uma visita passada.

**Não usado.** `alertas2.inmet.gov.br` recusou a conexão em todos os testes.

## 4. Seca regional: Monitor de Secas da ANA

**Edições.** `https://apimsbr.ana.gov.br/rest/cms-msne/mapa-monitor?final=true&response_format=apil5&use_fk=true&include_all_obj_fk=true&orderBy=id,desc` lista as edições. Cada uma traz o mês e o ano de referência e a data de publicação (`data_criacao`).

A edição de outubro de 2026 saiu em 16/11/2026 e vem com:
- o texto por UF;
- o PDF da síntese;
- o shapefile em `https://ana-monitor-secas-files.s3.sa-east-1.amazonaws.com/uploads/mapas/outubro2026.zip`.

**Leitura do mapa.**
- O ZIP tem 16 MB, quase todo ocupado pelo limite dos estados. A camada de seca (`outubro26.shp/.dbf/.shx`, em WGS 84) tem menos de 1 MB.
- O S3 aceita pedidos de parte do arquivo (HTTP 206). O app lê o índice do ZIP e baixa só essas três partes.
- As camadas são aninhadas: `si` cobre toda a área monitorada, `s0` cobre S0 e as classes acima, e assim por diante até `s4`. A classe do ponto é a mais alta que o contém.
- Um ponto só em `si` está em "sem seca relativa", o termo da legenda do monitor. Fora de `si`, fica "fora da área monitorada".

**Edição vigente na visita.** É a mais recente publicada até a data da visita. Para 11/12/2026, é a de **outubro de 2026**, publicada em 16/11. A edição de novembro ainda não existia. No ponto de teste:

| Local | Classe (out/2026) |
|---|---|
| Crateús (CE) | S1 – seca moderada |
| Fortaleza (CE) | S0 – seca fraca |
| Petrolina (PE) | S3 – seca extrema |
| Manaus (AM) | S2 – seca grave |
| Porto Alegre (RS) | Sem seca relativa |

## Endereços liberados no APK

O WebView do app continua sem acesso livre à internet. Ficam liberados só os endereços abaixo, todos com consulta apenas pelo ponto e pela data, sem nenhum dado pessoal:

- `s3.amazonaws.com` (já liberado para o território)
- `satelite.cptec.inpe.br`
- `apitempo.inmet.gov.br`
- `portal.inmet.gov.br` (1.5.0, arquivo de dados históricos)
- `power.larc.nasa.gov` (1.5.0, NASA POWER)
- `apiprevmet3.inmet.gov.br`
- `apimsbr.ana.gov.br`
- `ana-monitor-secas-files.s3.sa-east-1.amazonaws.com`
