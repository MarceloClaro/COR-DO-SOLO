# Fontes normativas do crédito rural (GeoMaker Solo 1.7.0)

Esta é a lista das normas e documentos oficiais usados pela triagem de crédito rural do app (`SOIL/web/agro.js`, registro em `SOIL/dados/agro.json`). O texto de cada norma foi conferido no site oficial em **13/12/2026**. O contrato dos módulos e os testes estão em [AGROTERRITORIAL_ESPEC.md](AGROTERRITORIAL_ESPEC.md).

**Conferir não é revisar.** A conferência confirma que o resumo de cada regra corresponde ao texto publicado. Ela não substitui a revisão por profissional habilitado nem a leitura da versão vigente na data da operação. Por isso, todo dossiê começa com o perfil "não revisado", e só a pessoa que usa o app pode marcar que conferiu as regras (seção 6 da especificação).

O app não guarda cópia dos textos das normas. Ele guarda o identificador, o item, o resumo, o link e a data da conferência.

## 1. Impedimentos sociais, ambientais e climáticos (MCR 2-9)

| Id no registro | Documento | Onde | O que o app usa |
|---|---|---|---|
| `mcr_2_9` | Manual de Crédito Rural, Capítulo 2, Seção 9: Impedimentos Sociais, Ambientais e Climáticos. Texto da Atualização MCR nº 756, de 15/05/2026 | https://www.gov.br/gestao/pt-br/assuntos/meu-imovel-rural/arquivos/manual-de-credito-rural_impedimentos-sociais-ambientais-e-climatico | Itens 2 a 18 (tabela abaixo) |
| `cmn_5303` | Resolução CMN nº 5.303, de 12/05/2026. Diário Oficial da União de 14/05/2026, edição 89, seção 1, p. 27 | https://www.in.gov.br/web/dou/-/resolucao-cmn-n-5.303-de-12-de-maio-de-2026-705364875 | Datas da verificação de supressão (itens 17 e 17-A) e documentos de regularidade (item 18) |
| `mapa_5303` | Notícia do MAPA sobre a Resolução 5.303 (27/05/2026) | https://www.gov.br/agricultura/pt-br/assuntos/noticias/2026/cmn-ajusta-normas-referentes-a-impedimentos-sociais-ambientais-e-climaticos-para-a-concessao-de-credito-rural | Confirma as mesmas datas |
| `mma_lista` | MMA, "Atendimento ao Manual de Crédito Rural": lista de imóveis com supressão após 31/07/2019 (BiomasBR/Prodes/Inpe). O arquivo CSV foi atualizado em 21/09/2026 | https://www.gov.br/mma/pt-br/assuntos/controle-ao-desmatamento-queimadas-e-ordenamento-ambiental-territorial/controle-do-desmatamento-1/atendimento-ao-manual-de-credito-rural | A lista que a instituição financeira consulta. O app não baixa nem cruza a lista: a pessoa consulta e anexa o resultado como evidência |

Itens do MCR 2-9 que entram no registro, resumidos. A redação oficial está no link acima.

| Item | Exigência (resumo) | Como o app trata |
|---|---|---|
| 2 e 3 | O imóvel é identificado pelo Sicar. Sem crédito se o CAR não estiver inscrito, ou estiver cancelado ou suspenso. As exceções estão no MCR 2-1-12 a 15 | A camada do CAR no ponto mostra o código, a situação (AT ativo, PE pendente, SU suspenso, CA cancelado), o tipo e os módulos fiscais. Situação SU ou CA vira indício a revisar |
| 4 | Sem crédito a quem consta do cadastro de empregadores que submeteram trabalhadores a condições análogas à de escravo | Documento: consulta ao cadastro, feita fora do app (exige CPF ou CNPJ, que o app não guarda) |
| 5, 5-A e 6 | Unidade de conservação do CNUC: só em conformidade com o plano de manejo. O item 5-A traz exceções até 30/06/2028. Em UC de domínio público, só com a regularização fundiária concluída | Camada do CNUC (até 10 km do ponto), com categoria, grupo, esfera e plano de manejo: feição encontrada vira indício a revisar. Nenhuma camada informa a regularização fundiária (item 6) |
| 7 e 9 | Terra indígena homologada ou regularizada, ou reserva indígena, no SII da Funai, com exceção para membros do povo | Camada da FUNAI que só traz as fases do item 7 (até 10 km): indício a revisar, com a fase e a modalidade no rótulo. A fase "Encaminhada RI" fica para quem revisa |
| 8 e 9 | Território quilombola titulado ou com título parcial, com exceção para membros da comunidade | Camada do INCRA com a fase (até 10 km): fase titulado, título parcial ou não informada vira indício a revisar. Outras fases (RTID, portaria, decreto) ficam pendentes, com a fase na nota |
| 10 a 13 | Embargo por desmatamento ilegal na lista do Ibama ou de órgão estadual. Exceções: investimento só em recuperação (item 11), regra de transição até 30/06/2027 (item 12) e CAR coletivo (item 13) | Camada de embargos do Ibama (no ponto): termo encontrado vira indício a revisar. Embargos estaduais não são consultados, e as exceções ficam para quem revisa |
| 14 e 15 | Floresta pública tipo B do CNFP (Serviço Florestal Brasileiro), com exceções | Camada do CNFP (até 10 km): tipo B ou tipo não informado vira indício a revisar; tipo A fica pendente. As exceções do item 15 ficam para quem revisa |
| 16 | Com recursos controlados (MCR 6-1-2) ou direcionados (MCR 6-7-7-a), sem crédito se o projeto ou o orçamento prevê supressão de vegetação nativa | Documento: projeto ou orçamento |
| 17 e 17-A | A instituição verifica supressão após 31/07/2019 pela lista do MMA a partir de: 04/01/2027 (acima de 15 módulos fiscais), 01/07/2027 (acima de 4 até 15) e 03/01/2028 (até 4). Assentamentos e povos e comunidades tradicionais com CAR de perímetro coletivo usam a data de 03/01/2028 | Cálculo `supressao` (seção 4.2 da especificação) |
| 18 | Documentos de regularidade da supressão: ASV conforme a Resolução Conama 510/2025, UAS ou equivalente se emitida antes de 15/03/2026, ASV anterior a 15/09/2025 e termo de compromisso ambiental (art. 79-A da Lei 9.605/1998), entre outros | Lista de tipos de evidência aceitos para o item 17 |

## 2. Programas

| Id | Documento | Onde | O que o app usa |
|---|---|---|---|
| `cmn_5323` | Resolução CMN nº 5.323, de 30/06/2026 (Pronaf 2026/2027). DOU de 02/07/2026, edição 122, seção 1, p. 44 | https://www.in.gov.br/web/dou/-/resolucao-n-5.323-de-30-de-junho-de-2026-716341979 | Vigência do perfil Pronaf (01/07/2026 a 30/06/2027). O MCR 10-2-1 exige CAF ativo com enquadramento no Pronaf |
| `mda_safra` | MDA, Plano Safra da Agricultura Familiar 2026/2027 | https://www.gov.br/mda/pt-br/acesso-a-informacao/acoes-e-programas/programas-projetos-acoes-obras-e-atividades/plano-safra-da-agricultura-familiar/plano-safra-da-agricultura-familiar-26-27 | Contexto do perfil Pronaf. Limites e taxas não entram no app |
| `cmn_5322` | Resolução CMN nº 5.322, de 30/06/2026: normas gerais, Pronamp, Funcafé e InvestAgro 2026/2027 | https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=5322&tipo=Resolu%C3%A7%C3%A3o+CMN | Vigência do perfil Pronamp |
| `cmn_5335` | Resolução CMN nº 5.335, de 24/08/2026: o Pronamp (MCR 8-1) passa a remeter também ao MCR 3-4. DOU de 26/08/2026, seção 1, p. 38 | https://www.in.gov.br/web/dou/-/resolucao-cmn-n-5.335-de-24-de-agosto-de-2026-728029943 | Requisito de enquadramento do Pronamp |

Valores de renda, limites de financiamento e taxas de juros mudam a cada safra e dependem da linha. O app não os traz e não os calcula.

## 3. Zoneamento agrícola (ZARC): solo

| Id | Documento | Onde | O que o app usa |
|---|---|---|---|
| `in_2_2021` | Instrução Normativa SPA/MAPA nº 2, de 09/11/2021 (DOU de 11/11/2021): solos tipo 1, 2 e 3 | https://www.in.gov.br/web/dou/-/instrucao-normativa-spa/mapa-n-2-de-9-de-novembro-de-2021-359074246 | `zarcTipoSolo`: tipo 1 com 10% ≤ argila < 15%, ou argila ≥ 15% com areia − argila ≥ 50; tipo 2 com 15% ≤ argila < 35% e areia − argila < 50; tipo 3 com argila ≥ 35%. Amostra de 0 a 50 cm. Argila abaixo de 10% não é classificada |
| `in_1_2022` | Instrução Normativa SPA/MAPA nº 1, de 21/06/2022, com a redação da IN SPA/MAPA nº 2, de 05/08/2022: água disponível (AD) | https://www.in.gov.br/en/web/dou/-/instrucao-normativa-spa/mapa-n-1-de-21-de-junho-de-2022-409394106 · versão consolidada (V2): https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/documentos/InstruoNormativa_n_1_de_21_de_junho_de2022_V2.pdf · alteração: https://www.in.gov.br/en/web/dou/-/instrucao-normativa-spa/mapa-n-2-de-5-de-agosto-de-2022-421241455 | `zarcAD`: a equação de AD (mm/cm) e as classes AD1 a AD6. Amostra de 0 a 40 cm, composta de pelo menos 10 amostras simples. O §2 admite reclassificação com laudo de laboratório |
| `mapa_calc_ad` | Calculadora oficial de AD do MAPA, `ClculodeAD_s2.xlsx` (SHA-256 `a72f2e0da3b7e08cf747f2bac4c923431e66e102cb53b410c3d45063a3a28079`) | https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/documentos/ClculodeAD_s2.xlsx | Regras de uso: soma exatamente 100%, arredondamento a 2 casas e classe pelo valor arredondado (AD0 abaixo de 0,34 = "não classificado para fins de risco climático"). A planilha "AD PREDITOS" traz 5.151 combinações inteiras calculadas pelo próprio Excel, que viraram o oráculo dos testes |
| `zarc_portarias` | Portarias do ZARC por cultura, UF e safra | https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/portarias | Não é usado no cálculo. O item 2 do anexo de cada portaria diz se a cultura usa tipos (IN 2/2021) ou classes de AD (IN 1/2022). A soja usa AD desde 2023 e o milho desde julho de 2026. Portarias no formato antigo valem até serem atualizadas |
| `zarc_solo` | MAPA, página "Classificação de solo" do ZARC | https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/classificacao-de-solo | Contexto |

O app calcula o tipo e a classe de AD a partir da granulometria. Ele não diz qual dos dois a portaria da cultura exige nem converte um no outro. Escolher a portaria vigente para o município, a cultura, o ciclo e a safra é tarefa de quem faz o projeto.

## 4. Cadastro e módulo fiscal

| Id | Documento | Onde | O que o app usa |
|---|---|---|---|
| `sicar_dic` | Sicar, dicionário de dados da consulta pública | https://consultapublica.car.gov.br/publico/municipios/pdfDicionarioDados | Códigos da situação do CAR (AT, PE, SU, CA) e do tipo (IRU imóvel rural, AST assentamento, PCT povos e comunidades tradicionais). `m_fiscal` é a área em módulos fiscais |
| `incra_mf` | INCRA, página do módulo fiscal | https://www.gov.br/incra/pt-br/assuntos/governanca-fundiaria/modulo-fiscal | O tamanho do módulo fiscal varia por município. A consulta oficial ("Índices básicos") tem captcha e não é automatizada; o app traz a tabela consolidada da seção 6.2 |
| `lei_8629` | Lei nº 8.629/1993, art. 4º, com a redação da Lei nº 13.465/2017 (conferido em 18/12/2026) | https://www.planalto.gov.br/ccivil_03/leis/l8629.htm | Pequena propriedade "de área até quatro módulos fiscais, respeitada a fração mínima de parcelamento"; média acima de 4 até 15. São as mesmas faixas do MCR 2-9-17 |

## 5. Material do autor

- **SDD GeoMaker Solo 2.0, extensão GeoAgroTerritorial** (Prof. Marcelo Claro, revisão 2.0.0-sdd-r2-agro, corte documental de 13/12/2026), seções 21 a 30. Ali estão os requisitos AG-01 a AG-18 e os casos A01 a A18.
- **Protótipo `geoagro.py`** e seus 19 testes (kit GeoMaker_Solo_GeoAgroTerritorial_Kit). As regras de supressão, fechamento granulométrico, irrigação, VPL, DSCR e da avaliação documental foram portadas para `agro.js` e `agro.py` com os mesmos casos de teste. A interseção de polígonos com área (função `territory`) fica para a versão com perímetro do imóvel (seção 3 da especificação).

O SDD lista outras normas: Lei 4.829/1965, Lei 8.171/1991, Res. CMN 4.883/2020, LC 93/1998 e o regulamento do PNCF, roteiros do BNB/FNE, Lei 12.651/2012, Lei 10.267/2001, normas de outorga da ANA e a Resolução ANA 210/2024, Lei 6.496/1977, Lei 13.019/2014, Lei 13.709/2018 (LGPD) e o Manual de Métodos de Análise de Solo da Embrapa. Elas não viram regra no app nesta versão. Os perfis que dependem delas (FNE, PNCF, Proirriga, RenovAgro, Inovagro e editais de OSC) aparecem como "perfil não carregado", e a pessoa cadastra os requisitos do edital ou do roteiro, cada um com a sua cláusula.

## 6. Bases de dados e APIs oficiais

Pesquisa feita de 13 a 18/12/2026 com requisições reais, o User-Agent do projeto e a origem do app (`https://appassets.androidplatform.net`). Nenhuma consulta contornou login ou captcha, e nenhum campo com nome, CPF ou CNPJ é pedido. Cada fonte tem um destino:

- **online:** o app consulta na hora. Precisa de CORS válido ou da ponte nativa do APK, que só aceita os hosts listados no código.
- **snapshot:** a tabela vem dentro do app, com fonte, data e SHA-256, e é gerada por um script em `SOIL/ferramentas/`.
- **link:** o app mostra o endereço da consulta oficial, e a pessoa anexa o resultado como evidência.
- **descartada:** fica registrado o motivo.

### 6.1 Território e impedimentos (MCR 2-9)

| Fonte | Endereço | Acesso | Destino |
|---|---|---|---|
| Terras indígenas da FUNAI, nas bases sincronizadas do PAMGIA (IBAMA) | `https://pamgia.ibama.gov.br/server/rest/services/BasesSincronizadas/lim_terra_indigena_funai_a/FeatureServer/0` | CORS da origem do app, sem login. Sincronizada em 11/08/2026. Só traz as fases Regularizada, Homologada e Encaminhada RI | online: item 7 (camada `ti_funai`). A camada antiga da ANM, com todas as fases, continua no laudo da amostra |
| Territórios quilombolas do INCRA (PAMGIA) | `…/BasesSincronizadas/lim_quilombos_incra_a/FeatureServer/0` | CORS da origem, sem login. A data de sincronização publicada é inválida | online: item 8, com a fase (camada `quilombolas`). O campo `responsave` nunca é pedido |
| Unidades de conservação do CNUC (PAMGIA) | `…/BasesSincronizadas/lim_unidades_conservação_mma_a/FeatureServer/0` | CORS da origem, sem login. Sincronizada em 11/08/2026 | online: itens 5 e 6 (camada `ucs`), com categoria, grupo, esfera e plano de manejo |
| Florestas públicas, CNFP 2024 retificado (SFB) | `https://smapas.florestal.gov.br/server/rest/services/Hosted/CNFP_v19_03_retificado_17072025/FeatureServer/9` | CORS da origem, sem login. 20.829 feições, tipos A e B. O CNFP 2025/2 só existe em shapefile | online: item 14 (camada `florestas_publicas`) |
| Embargos do IBAMA (PAMGIA) | `…/01_Publicacoes_Bases/adm_embargos_ibama_a/FeatureServer/0` | CORS da origem, sem login. Não tem campo de vigência nem de cancelamento | online (já usado): item 10, com o aviso de que a vigência não é confirmada. `nome_embargado`, `cpf_cnpj_embargado`, `nome_imovel` e os textos livres nunca são pedidos |
| SIGEF, no GeoPortal do INCRA | `https://geoportal.incra.gov.br/geoserver/wfs`, camada `geonode:sigef_geo` | CORS `*`, sem login. 2.383.448 parcelas; última aprovação em 13/12/2026 | online: substitui a cópia do PAMGIA, que parou em abril de 2022 e só tinha imóveis públicos. `rt` e `nome_area` nunca são pedidos |
| Lista MMA/INPE de imóveis com supressão após 31/07/2019 | `https://terrabrasilis.dpi.inpe.br/app/prodes/mcr/download_txt.php?k=10&car_imovel=<código do CAR>` | Sem CORS. Texto "chave;valor"; resposta vazia quando o código não consta. Atualização diária | online pela ponte nativa (especificação, seção 10.1): consulta do CAR do ponto (item 17). A lista só tem imóveis acima de 15 MF, e não constar não prova nada |

- **Link:** demonstrativo do CAR (reCAPTCHA), cadastro de empregadores do MTE (traz nome e CPF ou CNPJ: o app nunca baixa), consulta de embargos do IBAMA, embargos do ICMBio (planilha com dado pessoal), painel do INPE (`https://terrabrasilis.dpi.inpe.br/app/prodes/mcr/?carimovel=<código>`) e consulta de parcelas do SIGEF.
- **Descartadas:** APIs do Conecta/SERPRO (só para órgãos federais, devolvem nome e CPF), camada de embargos do ICMBio no PAMGIA (vazia em 17/12/2026), cópia do SIGEF no PAMGIA (congelada), Acervo Fundiário do INCRA (login gov.br) e API do SNCR (só órgãos públicos, consulta por CPF ou CNPJ).

### 6.2 Município e imóvel

| Fonte | Destino |
|---|---|
| INCRA, Índices Básicos de 2013 (PDF de 150 páginas, SHA-256 `27a73b9360db24dc5d6eab40f83faf6d9dbccd1afdfe91776fbf431d828dbb0d`), com a fração mínima de parcelamento (FMP) alterada em 1.885 municípios pela IE INCRA nº 5/2022 (planilha, SHA-256 `048191e59288640b99131f61c0f7bb5f6e05ff79f90f07b6c848958c26addf5c`) e o município incluído pela IE INCRA nº 6/2025 | snapshot `modulo_fiscal`: módulo fiscal e FMP de 5.570 municípios (Fernando de Noronha não tem módulo fiscal). As 1.885 linhas da planilha repetem o módulo fiscal e a FMP antiga do PDF; 89 de 89 linhas do Anexo IV publicado no DOU, de 20 UFs, batem com a tabela. Ato oficial, sem proteção autoral (Lei 9.610/1998, art. 8º, IV) |
| Semiárido: IBGE, Quadro Geográfico 2025, camada `CGMAT:qg_2025_080_semiarido` (WFS com CORS `*`) | snapshot `semiarido`: 1.477 municípios, orientado pela SUDENE (Res. CONDEL 150/2021, com os 50 municípios mantidos em transição; o app não sabe quais são) |
| Área de atuação da SUDENE: IBGE, camada `CGMAT:qg_2025_070_areasudene` | snapshot `sudene`: 2.074 municípios |
| PGT do INCRA ("Consultar Índices Básicos") | link (captcha) |

### 6.3 Zoneamento agrícola (ZARC)

| Fonte | Destino |
|---|---|
| Tábua de risco do ZARC (MAPA, `dados.agricultura.gov.br`, licença CC-BY): um CSV por safra (264 MB a de 2026/27) e um para perenes, olerícolas e culturas sem safra (581 MB). Sem CORS e sem filtro no servidor | snapshot `zarc` do Ceará: risco de 20, 30 ou 40% por decêndio para cada município, cultura, grupo, solo e manejo, com a portaria |
| Painel de Indicação de Riscos e SISZARC (MAPA) | link |
| Agritec (Embrapa AgroAPI) | descartada nesta versão: exige token, e o endpoint do token não tem CORS |

### 6.4 Água, clima e solo

| Fonte | Destino |
|---|---|
| NASA POWER, endpoint mensal (`power.larc.nasa.gov/api/temporal/monthly/point`), CORS `*` | online (especificação, seção 10.2): médias das máximas e mínimas diárias (`T2M_MAX_AVG` e `T2M_MIN_AVG`; no endpoint mensal, `T2M_MAX` é a máxima absoluta do mês), ponto de orvalho, vento a 2 m, radiação solar e pressão para a ET0 FAO-56, e a chuva PRECTOTCORR. É reanálise de cerca de 50 km, com vento acima do medido em boa parte do país: a ET0 é corrigida com as estações do INMET (linha `ajuste_et0` abaixo; docs/AGUA_SOLO_FONTES.md, seção 2a). A climatologia pronta não serve, porque a máxima dela é a média dos máximos do mês |
| SoilGrids 2.0 (`wv0033` e `wv1500`), host já liberado | online (especificação, seção 10.3): água disponível = θ33 − θ1500, por camada, como estimativa de 250 m |
| Embrapa GeoInfo, `geonode:ad_brasil` (WFS com CORS `*`) | link nesta versão: a licença CC BY-NC 3.0 BR exige aviso de uso não comercial em toda saída (especificação, seção 10.6) |
| SNIRH: outorgas federais (`SRE/OutorgasDireitodeUso/FeatureServer/0`) e subterrâneas do CNARH (`SFI/cnarh_dados_abertos_v31082022/FeatureServer/5`), CORS `*` | link nesta versão (especificação, seção 10.6). Quando entrar, sem `NOME_DO_REQUERENTE` nem `NOME_EMPREENDIMENTO`. Não constar no mapa não prova que não existe outorga |
| FUNCEME, API de pluviometria (Ceará), CORS `*`, não documentada | link nesta versão: a API não é documentada (especificação, seção 10.6) |
| INMET: normais 1991–2020 | descartada como fonte da ET0: o método da evapotranspiração não é documentado, e Crateús não tem dados no período. Os dados medidos (temperatura, orvalho, vento e insolação) serviram para conferir a correção abaixo |
| INMET: dados históricos das estações automáticas | snapshot `ajuste_et0` (1.8.0): fatores mensais que corrigem a ET0 da NASA POWER, com o erro medido em estações deixadas de fora (docs/AGUA_SOLO_FONTES.md, seção 2a) |
| HidroWeb, SAR, Portal Hidrológico do Ceará, CEMADEN, BDMEP e Dados Históricos do INMET | link (login, sem CORS ou arquivo grande demais) |
| SmartSolos Expert (Embrapa) | descartada: exige conta e o perfil completo do solo |

### 6.5 Produção, preços e crédito

| Fonte | Destino |
|---|---|
| IBGE SIDRA: PAM (tabela 5457) e PPM (3939, 74 e 94), CORS `*` | online (especificação, seção 10.4): produção e rendimento do município, para os cenários. A média do município não é a produtividade do imóvel |
| BCB: séries do SGS e expectativas do Focus, CORS `*` | online (especificação, seção 10.5): Selic, IPCA e juros médios do crédito rural, como referência para a taxa de desconto. O Focus fica para depois |
| CONAB: preços recebidos, preços mínimos e custos de produção | link nesta versão: arquivos inteiros, em Windows-1252, sem filtro por município; a licença autoriza reprodução sem fins lucrativos com citação (especificação, seção 10.6) |
| SICOR (BCB) | link para a Matriz de Dados do Crédito Rural: o serviço ficou instável (erros 500 e 504) |
| Plano Safra 2026/2027 | link: só PDF e imagem |
