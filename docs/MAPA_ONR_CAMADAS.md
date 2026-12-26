# Mapa do Registro de Imóveis (ONR): o que cada camada diz sobre a amostra de solo

Guia para pedólogos, agrônomos e engenheiros que usam o GeoMaker Solo. A maioria dos laudos de solo para
na cor, na classe e na calagem. Quase ninguém confere onde o ponto cai no **registro de imóveis** e nas
**restrições legais e ambientais** daquele chão. Esse cruzamento decide:

- se a coleta pode ser feita ali;
- se a recomendação de corretivo vale para aquela área;
- se o laudo serve para crédito, perícia ou regularização.

O mapa do ONR reúne essas informações num só lugar, de graça.

> Projeto independente, sem vínculo com o ONR nem com a Embrapa. As camadas são de terceiros. O próprio ONR
> avisa que não responde por elas: confirme sempre na fonte original. Consultar o mapa não substitui a certidão
> de matrícula.

## 1. O que é

O **Mapa do Registro de Imóveis** (SIG-RI) é o geoportal do Operador Nacional do Registro Eletrônico de Imóveis
(ONR), em **https://mapa.onr.org.br**.

- **Vínculo com os cartórios:** o mapa liga os polígonos dos imóveis às matrículas dos cartórios de registro de
  imóveis. O Provimento CNJ nº 195/2025 tornou essa base obrigatória para o registro de imóveis.
- **Camadas:** a versão de novembro de 2026 tem 107 camadas temáticas de órgãos oficiais. A versão anterior
  tinha 184, por isso algumas camadas citadas em manuais antigos podem ter mudado de grupo ou saído.
- **Acesso:** a consulta pública não exige cadastro.

**Como chegar ao ponto da amostra.** Na busca, escolha *Latitude e Longitude* e cole as coordenadas do laudo.

- O laudo do GeoMaker Solo traz as coordenadas em graus decimais, com ponto (ex.: `-5.18000, -40.68000`), e
  também em graus, minutos e segundos.
- O botão **"Copiar coordenadas e abrir o mapa do ONR"** do app já copia esse texto.
- A busca também aceita outros dados do imóvel:
  - endereço;
  - CNM (código nacional de matrícula);
  - cartório e número de matrícula;
  - CCIR/SNCR, código SIGEF, SNCI ou CAR;
  - nome da fazenda.

Não há API pública documentada para consultas automáticas. Por isso o app não puxa camadas sozinho: ele leva
você ao ponto e diz o que conferir.

## 2. Fluxo de campo em 5 passos

1. **Antes de sair:** abra o ponto planejado no mapa. Veja sobreposições, terras indígenas e UCs, sítios
   arqueológicos e embargos. Se houver algum, você vai precisar de autorização ou de outro ponto.
2. **No ponto:** colete com GPS, como o app pede. Anote se a área é de uso, de Reserva Legal ou de APP.
3. **Depois da análise:** o laudo traz a seção *Mapa do Registro de Imóveis (ONR): camadas a conferir*, com as
   coordenadas e a tabela de camadas. Percorra a tabela.
4. **Ao recomendar:** a calagem, a gessagem e a adubação do laudo valem só para a área de uso consolidado e sem
   embargo.
5. **Ao entregar:** para crédito, perícia ou regularização, junte a matrícula e o recibo do CAR ao laudo. Registre
   também o que as camadas mostraram, com a data da consulta, porque as camadas mudam.

## 3. As camadas, uma a uma

A ordem segue o menu do mapa: Sobreposições, Registro de imóveis, Base cartográfica, Base cadastral e Temas
complementares. Em cada camada há três perguntas: o que é, o que conferir no ponto e o que muda no seu laudo.

### 3.1 Sobreposições

Polígonos em vermelho e laranja, onde dois ou mais imóveis ocupam o mesmo chão.

- **O que conferir:** se o ponto cai numa sobreposição, e de que tamanho ela é.
  - Faixas estreitas ao longo das divisas costumam ser diferença de levantamento, dentro das tolerâncias
    posicionais usadas pelo registro. O manual do ONR cita a NBR 14166:1998, a NBR 13133:2021, a NBR 17047:2022
    e a Portaria INCRA nº 629/2022.
  - Áreas grandes indicam conflito de posse ou de título.
- **O que muda no laudo:** não está claro quem pode autorizar a coleta nem quem usará a recomendação. Um laudo
  de área sobreposta não sustenta crédito nem regularização. Registre a sobreposição no laudo.

### 3.2 Registro de imóveis (ONR)

| Camada | O que conferir | Por que importa |
|---|---|---|
| Cartório e competência registral | Qual cartório tem a matrícula do ponto | É onde se pede a certidão que acompanha o laudo |
| Imóveis transferidos | Mudança recente de titularidade | O solicitante pode não ser mais o dono; confirme quem autoriza |
| Imóvel por categoria: geral, loteamento, usucapião, retificação, Reurb e estrangeiros | Situação do imóvel | Ver abaixo |

Cada categoria muda o caso de um jeito:

- **Loteamento ou Reurb:** a área é urbana ou está em urbanização. A recomendação agrícola perde o sentido. Para
  engenharia, o laudo vira insumo de fundação e drenagem (seção 4).
- **Usucapião ou retificação em andamento:** os limites ainda podem mudar.
- **Estrangeiros:** a aquisição de imóvel rural por estrangeiro segue a Lei nº 5.709/1971.

### 3.3 Base cartográfica (IBGE): limites territoriais

País, estado, município, distrito, subdistrito e faixa de fronteira (com faixas de 150, 100 e 66 km).

- **Município e estado:** a calagem e a adubação seguem o boletim de recomendação **do estado**. O laudo usa o
  método da saturação por bases, mas cada estado define V2, PRNT e doses próprias. Exemplos: o Boletim 100 do
  IAC em SP, o manual da CQFS em RS e SC e as recomendações para o Cerrado da Embrapa. Confira o estado antes de
  fechar a dose.
- **Faixa de fronteira:** os 150 km ao longo da fronteira terrestre seguem a Lei nº 6.634/1979 (CF, art. 20,
  §2º). Nessa faixa há regras próprias de uso e de aquisição por estrangeiros. Projetos de pesquisa com parceiros
  estrangeiros nessa faixa merecem consulta prévia.

### 3.4 Base cadastral

#### CAR (SICAR): área do imóvel, Reserva Legal e servidão administrativa

Esta é a camada mais importante para a recomendação.

- **O que conferir:**
  - se o ponto está dentro do polígono do imóvel declarado no CAR;
  - se está dentro da **Reserva Legal** ou de uma **servidão administrativa**.
- **O que muda no laudo:**
  - Na Reserva Legal não cabe uso alternativo do solo, só manejo sustentável (Lei nº 12.651/2012). Calcário e
    adubo para lavoura ali não fazem sentido.
  - O percentual de Reserva Legal na Amazônia Legal é 80% em floresta, 35% no Cerrado e 20% em campos gerais;
    nas demais regiões, 20%. Esse número muda quanto do imóvel pode receber a recomendação.
- **Integração com a classe do app:** a Reserva Legal costuma ficar onde o solo é pior ou o relevo é mais
  difícil. Se o app indica Neossolo Litólico ou Cambissolo raso e o ponto está na Reserva Legal, o retrato bate.
  Se indica Latossolo profundo dentro da Reserva Legal, o imóvel pode ter alocado a reserva na melhor terra.
  Isso é informação útil para o planejamento.

#### APP (no grupo Ambiental, ver 3.5)

As faixas de APP dependem do relevo e da hidrografia: margens de rios (30 m para rios com menos de 10 m de
largura), nascentes, encostas com mais de 45° e topos de morro (Lei nº 12.651/2012, art. 4º).

O tipo de solo ajuda a desconfiar de APP:

- Se o app aponta **Gleissolo, Organossolo ou Plintossolo** perto de um curso d'água, o ponto provavelmente está
  em APP de margem ou de várzea. Não recomende drenagem nem calagem ali.
- Se aponta **Neossolo Litólico** numa encosta íngreme, confira a declividade.

#### Imóveis públicos (SPU e SFB)

- **Imóveis da União (SPU):** áreas como terrenos de marinha e outras da União. Uso e coleta dependem do órgão
  gestor.
- **Florestas públicas não destinadas (SFB):** não são área de cultivo. CAR declarado sobre floresta pública não
  destinada é um sinal clássico de grilagem. Não emita recomendação de abertura de área ali.

#### Imóveis rurais (INCRA)

- **SIGEF:** imóveis com georreferenciamento certificado (Lei nº 10.267/2001). É o polígono mais confiável para
  saber se o ponto está no imóvel certo.
- **SNCI:** certificações antigas, até 22/11/2013. Os polígonos são menos precisos e podem divergir do SIGEF.
- **Assentamentos:** lotes da reforma agrária. Ajudam a planejar assistência técnica, crédito específico e
  calagem com recursos de programas.
- **Módulos fiscais:** o valor do módulo é municipal (de 5 a 110 ha). Ele enquadra o imóvel como pequeno (até
  4 módulos) ou médio (de 4 a 15) pela Lei nº 8.629/1993. O enquadramento muda as regras de recomposição de APP
  e Reserva Legal do Código Florestal e o acesso a linhas de crédito.

#### Parcelamento do solo (prefeituras)

Loteamentos aprovados. Se o ponto está num deles, o uso previsto é urbano. Para engenharia, a classe do solo
importa para fundação, pavimento e drenagem (seção 4).

### 3.5 Temas complementares

#### Agricultura (Embrapa): aptidão, uso e classificação do solo

- **Classificação do solo:** é o mapa de solos no ponto, a referência direta para comparar com o app.
  - Mapas em escala pequena representam unidades de mapeamento, que muitas vezes são associações de classes
    (ex.: LVd + PVAd) com inclusões de outras.
  - Se o app e o mapa concordam, ótimo. Se discordam, não conclua pela foto: descreva o perfil (horizontes A e
    B, textura, estrutura, cerosidade) e use o **perfil com dois horizontes** do app. A relação textural B/A
    separa Argissolo de Latossolo melhor que a cor.
- **Aptidão agrícola:** é o sistema de grupos 1 a 6 com níveis de manejo A, B e C (Ramalho Filho e Beek, 1995).
  Compare com a aptidão por cultura do laudo. Divergências costumam vir do relevo, que a foto não vê; a carta
  topográfica ajuda (3.6).
- **Uso do solo:** indica se a área já é lavoura, pasto ou vegetação nativa. Isso pesa na interpretação do
  horizonte A: pasto degradado e lavoura antiga mudam a matéria orgânica e a cor da superfície.
- **Camadas citadas no manual antigo:** aptidão MATOPIBA, características dos solos e potencialidade agrícola.
  Confira se seguem disponíveis.

#### Ambiental: APP, biomas, CAR, desmatamento, exploração florestal e incêndios

- **Biomas:** o app usa o mapa de biomas do IBGE (1:5.000.000) na aptidão das culturas e, onde há poucos perfis
  descritos por perto, na chance das classes. Perto de um limite entre biomas, o laudo avisa a distância. Confira no
  mapa do ONR qual bioma vale para o imóvel.
- **Desmatamento recente:** além do problema legal, desmatamento recente muda o solo. A superfície exposta perde
  matéria orgânica e erode, e a cor do horizonte A deixa de representar o solo estabilizado.
- **Incêndios:** o fogo escurece o horizonte A com carvão e cinza. As cinzas elevam o pH e os teores de K, Ca e
  Mg por algum tempo. A amostra de superfície engana a cor (o app tende a ver mais matéria orgânica) e a
  química (a calagem calculada sai menor do que deveria).
  - Colete no horizonte B, que o SiBCS usa.
  - Para fertilidade, espere o efeito das cinzas passar ou registre no laudo que a área queimou.
- **Exploração florestal:** planos de manejo aprovados. Indicam área de floresta em uso sustentável, não de
  lavoura.

#### Infrações socioambientais: infrações e embargos (IBAMA e ICMBio)

- **O que conferir:** polígonos de embargo e autos de infração no imóvel.
- **O que muda no laudo:** área embargada não pode ser cultivada até a regularização. As regras do crédito rural
  do Banco Central restringem financiamento a imóveis com embargo ambiental.
  - Uma recomendação de calagem para área embargada é tecnicamente correta e juridicamente inútil.
  - Registre o embargo no laudo e recomende primeiro a regularização ou a recuperação da área.

#### Terras indígenas, quilombolas e Unidades de Conservação (FUNAI, INCRA e CNUC)

- **Terras indígenas:** pesquisa e coleta exigem autorização da FUNAI e consentimento da comunidade.
- **Territórios quilombolas** (Decreto nº 4.887/2003): a coleta exige o consentimento da comunidade.
- **Unidades de Conservação** (Lei nº 9.985/2000, SNUC; cadastro CNUC):
  - em UC federal, a atividade científica precisa de autorização do SISBIO (ICMBio);
  - em UC estadual ou municipal, do órgão gestor;
  - nas de proteção integral, o uso agrícola é vedado;
  - no **entorno** (zona de amortecimento), pode haver restrições.
- **Para a pesquisa:** coletas nessas áreas sem autorização invalidam o dado para publicação. Elas também não
  devem entrar no banco de metatreino.

#### Sítios arqueológicos (IPHAN)

Esta é a camada que quase ninguém confere e a que mais combina com pedologia. A camada aparece no manual antigo;
confira se segue disponível ou consulte o cadastro do IPHAN.

- **O que conferir:** sítio cadastrado no ponto ou perto dele.
- **O que muda no laudo:** trincheira e tradagem podem destruir patrimônio protegido pela Lei nº 3.924/1961.
  Afaste a coleta e comunique o IPHAN.
- **Integração com a classe do app:** na Amazônia e em várzeas, **solo muito escuro com fragmentos de cerâmica ou
  carvão** pode ser **Terra Preta de Índio**, um horizonte A antrópico. Nesse caso é sítio arqueológico, não
  Chernossolo nem Organossolo.
  - O app pode classificar essa cor escura como M ou O.
  - Se o ponto estiver na Amazônia e o laudo indicar cor muito escura, olhe a camada de sítios e o chão antes de
    cavar.

#### Mineração (ANM): processos minerários ativos

- **O que conferir:** se há processo de pesquisa ou lavra no ponto (os recursos minerais pertencem à União, CF,
  art. 176).
- **O que muda no laudo:**
  - Perto de lavra pode haver aterro, estéril ou rejeito. A cor e a textura deixam de ser do solo natural, e a
    classificação SiBCS não se aplica (o WRB chama esses materiais de *Technosols*).
  - Antes de recomendar uso agrícola em área com histórico de mineração, peça análise de metais e compare com os
    valores orientadores da Resolução CONAMA nº 420/2009.
- **Leitura positiva:** um processo de pesquisa mineral também revela a rocha de origem provável. Calcário,
  basalto (Nitossolos e Latossolos Vermelhos férricos) ou granito ajudam a interpretar a classe.

#### Energia e Infraestrutura: transportes e logística

Linhas de transmissão, dutos, usinas, rodovias, ferrovias e portos.

- **Coleta:** não abra trincheira sobre dutos ou cabos enterrados nem dentro de faixa de domínio sem
  autorização.
- **Engenharia:** cortes de estrada em Argissolos com mudança textural abrupta e em Neossolos Quartzarênicos
  costumam ter erosão em sulcos e voçorocas (seção 4).

### 3.6 Mapas de base: satélite, mapa e cartas topográficas do Exército

- **Satélite:** mostra o uso atual e a posição do ponto (lavoura, mata, várzea, estrada). Não use a cor do solo
  na imagem de satélite para checar a cor Munsell, porque a iluminação e a escala não permitem.
- **Cartas topográficas do Exército (DSG):** as curvas de nível dão a **posição na paisagem** e a
  **declividade**, que a foto não mede. Pela catena típica:
  - topos planos e chapadas favorecem Latossolos;
  - terços médios e encostas favorecem Argissolos e Cambissolos;
  - encostas íngremes favorecem Neossolos Litólicos;
  - baixadas e várzeas favorecem Gleissolos, Organossolos e Planossolos.

  Se a classe do app não combina com o relevo, desconfie e descreva o perfil.
- **Classes de declive** (Santos et al., Manual de descrição e coleta de solo no campo): plano 0–3%, suave
  ondulado 3–8%, ondulado 8–20%, forte ondulado 20–45%, montanhoso 45–75%, escarpado acima de 75%. O declive pesa
  na aptidão, na mecanização e no risco de erosão do laudo.

## 4. Para engenheiros: classe de solo e comportamento geotécnico

O laudo do GeoMaker Solo é uma triagem agronômica. Quando o ponto cai em loteamento, Reurb ou faixa de
infraestrutura, a mesma classe sugere tendências geotécnicas. Elas são tendências, não substituem sondagem
(SPT), ensaios de caracterização nem as normas de fundação.

| Classe provável (SiBCS) | Tendência a investigar |
|---|---|
| Latossolos porosos (Cerrado) | Colapsibilidade quando saturados: recalques em fundações rasas e em redes que vazam |
| Vertissolos, Luvissolos e Chernossolos com argila expansiva | Expansão e contração: trincas em pisos, pavimentos e fundações leves |
| Gleissolos e Organossolos | Lençol raso, baixa capacidade de suporte e recalques por adensamento (Organossolos encolhem quando drenados) |
| Neossolos Quartzarênicos | Pouca coesão: taludes instáveis e erosão intensa em cortes e saídas de drenagem |
| Argissolos com mudança textural abrupta e Planossolos | B pouco permeável sob A arenoso: erosão em sulcos e voçorocas, saturação suspensa |
| Plintossolos | Plintita que endurece (petroplintita): pode servir de cascalho laterítico, mas trava a drenagem |
| Neossolos Litólicos | Rocha rasa: escavação difícil e boa fundação direta; pouco solo para drenos e fossas |

## 5. O que o GeoMaker Solo faz com o ONR

- O **laudo em PDF** tem a seção *Mapa do Registro de Imóveis (ONR): camadas a conferir*. Ela traz as coordenadas
  em graus decimais e em graus, minutos e segundos, e a tabela resumida das camadas desta página.
- O **laudo em texto** (WhatsApp) lembra de conferir o ponto em mapa.onr.org.br.
- A **tela de resultado** tem o botão *Copiar coordenadas e abrir o mapa do ONR* e a mesma tabela, recolhível.
- O app **não** consulta o ONR sozinho, porque não há API pública para isso. Com internet, ele consulta
  as **mesmas camadas nas fontes oficiais gratuitas** (seção 6) e põe o resultado e os mapas no laudo.
- Sem internet, o app continua funcionando e o laudo sai com o roteiro desta página.
- A decisão de usar ou não a área é do profissional, com as fontes oficiais na mão.

## 6. Alternativas gratuitas com consulta automática

O ONR junta camadas de vários órgãos. Quase todas são publicadas pelos próprios órgãos em serviços abertos
(ArcGIS REST, WFS e WMS), que respondem a uma consulta por ponto sem cadastro nem chave. O GeoMaker Solo
consulta esses serviços sozinho quando há internet:

- no app, no cartão do ONR, com a opção *Consultar sozinho quando houver internet* (ligada por padrão);
- no Streamlit, na aba *Mapa*.

Só as coordenadas saem do aparelho. Campos com nome ou CPF/CNPJ (titular do processo minerário, autuado
no embargo) **nunca são pedidos**. A lista fica em `SOIL/dados/territorio.json`. A mesma lista alimenta:

- o código do app (`SOIL/web/territorio.js`) e do Python (`SOIL/geomaker_solo/territorio.py`);
- a lista de endereços liberados no APK, que bloqueia qualquer outro endereço.

Os endereços abaixo foram testados em 11/12/2026, num ponto em Crateús (CE).

| Camada (como no ONR) | Serviço gratuito consultado | Raio |
|---|---|---|
| Limites municipais | ANM/SIGMINE, `estrutura_territorial` (IBGE) | no ponto |
| Área urbana | ANM/SIGMINE, `sociedade_cultura/0` | no ponto |
| CAR | SICAR, WFS `sicar:sicar_imoveis_{uf}` | no ponto |
| SIGEF (INCRA) | IBAMA/PAMGIA, `lim_imovel_sigef_publico_a` | no ponto |
| Imóveis públicos certificados | ANM/SIGMINE, `planejamento_cadastro/1` | no ponto |
| Assentamentos (INCRA) | ANM/SIGMINE, `planejamento_cadastro/0` | no ponto |
| Terras indígenas (FUNAI) | ANM/SIGMINE, `sociedade_cultura/2` | 10 km |
| Territórios quilombolas (INCRA) | ANM/SIGMINE, `sociedade_cultura/3` | 10 km |
| Unidades de conservação (CNUC) | ANM/SIGMINE, `protecao_conservacao_natureza/0` | 10 km |
| Sítios arqueológicos (IPHAN) | ANM/SIGMINE, `sociedade_cultura/1` | 5 km |
| Cavernas (CECAV) | ANM/SIGMINE, `geociencias/0` | 1 km |
| Embargos (IBAMA) | IBAMA/PAMGIA, `adm_embargos_ibama_a` | no ponto |
| Processos minerários (ANM) | ANM/SIGMINE, `dados_anm/0` | no ponto |
| Áreas militares | ANM/SIGMINE, `informacao_militar/0` | no ponto |
| Geologia, geomorfologia, solos e vegetação | IBGE, BDiA 1:250.000 (WFS e WMS) | no ponto |
| Propriedades do solo | ISRIC SoilGrids 2.0 (argila, pH e carbono até 1 m) | pixel de 250 m |
| NDVI e produção primária | NASA MODIS, satélite Aqua (MYD13Q1 e MYD17A3HGF; até a 1.7.0, Terra), via ORNL DAAC e GIBS | pixel de 250 e 500 m |
| Relevo e declive | Terrain Tiles (AWS Open Data), modelo de elevação de cerca de 38 m | janela de 6 × 6 km |

**Pixel sem valor.** O SoilGrids não estima o solo em área urbana, corpo d'água, geleira nem superfície exposta ([ISRIC](https://docs.isric.org/globaldata/soilgrids/SoilGrids_faqs_01.html)), e a NASA não calcula a produção primária em área urbana, água, brejo nem solo exposto: no lugar do número vem um código de cobertura (32761 a 32766; [guia do MOD17](https://lpdaac.usgs.gov/documents/972/MOD17_User_Guide_V61.pdf)). Nesses casos o serviço respondeu. A camada fica com a situação `sem_dados`, sai no laudo como “sem valor”, com o motivo, conta como resposta e não entra em `falhas`. A resposta sem leitura nenhuma do pixel continua sendo falha. A produção primária aceita a faixa oficial inteira (−30000 a 32700): um ano seco pode ter valor negativo. O período sem composição do satélite também sai como `sem_dados`. A composição que o serviço não consegue ler fica de fora, e a série vale com as outras, com a data no texto ([GEOCIENCIAS_FONTES.md](GEOCIENCIAS_FONTES.md), seção 4).

O laudo em PDF ganha estas seções:

- a tabela das camadas, com os alertas em destaque;
- o mapa de solos do IBGE com a legenda das classes da janela e o cruzamento com a classe do app (mesma
  classe, componente da associação, mesma ordem ou divergência);
- o resumo do SoilGrids, com o gradiente textural B/A pela regra do SiBCS;
- o mapa geológico;
- os mapas **topográfico** (cores pela altitude, sombreado e curvas de nível) e **de declive** (classes de
  relevo do SiBCS), com o declive pelo método de Horn, a orientação da vertente e a posição na paisagem;
  O relevo passa antes pela correção das falhas do radar (seção seguinte);
- a **mineralogia provável**, pela cor, pela classe e pela rocha de origem;
- o mapa de vegetação, o NDVI e a **biomassa** produzida por ano, que é a produção primária líquida
  dividida pela fração de carbono de 0,47 do IPCC.

**Falhas do radar no relevo público (`corrigirRelevo`).** O Terrain Tiles traz, em alguns lugares, poços e picos
que o SRTM não deveria ter mais: em Teresina (PI), −316 m ao lado de 271 m, com 69 m em volta. Uma célula dessas
estraga a amplitude, o intervalo das curvas, as cores do mapa e, dentro do imóvel, inventaria encosta de uso restrito.
A regra, com os parâmetros em `dados/territorio.json`:

1. sai a célula a mais de 100 m das oito vizinhas, o limite do acabamento do SRTM (Slater et al., 2006), repetido no
   NASADEM. Aqui conta a **mediana** das oito, que uma vizinha também estragada não puxa, e a célula só sai se
   nenhuma vizinha boa está a menos de 50 m dela: num paredão de verdade, alguma está;
2. em até três passos, sai a vizinha de célula trocada que difere da mediana da janela de 5 × 5 mais que 30 m e mais
   que 1,5 vez a distância entre quartis: é o que a falha contaminou em volta;
3. a célula é refeita pela média das vizinhas boas, com peso 1/d²;
4. o fundo do mar, que a base traz negativo, entra como 0 m.

O texto do relevo e o laudo dizem quantas células foram trocadas. Conferência em 25/12/2026, com a altitude do
Copernicus DEM GLO-30, de outro satélite, no centro de cada célula trocada:

- em 400 sedes municipais sorteadas (janela de 6 km), 15 tinham a falha: 233 células, com o erro mediano caindo de
  150 m para 8 m e nenhuma piorando mais de 5 m;
- em 20 lugares de relevo muito íngreme (Monte Roraima, Pico Paraná, Itaimbezinho, Dedo de Deus e outros), 17 ficaram
  intactos. Nos outros três houve troca: Pão de Açúcar (8 células, erro médio de 112 m para 2 m), Corcovado (5, de 97 m
  para 11 m) e Pedra da Gávea (7, de 79 m para 197 m).

Limites: num paredão como o da Pedra da Gávea, os próprios modelos discordam em centenas de metros, e a troca não
melhora o dado. Uma falha menor que 100 m também fica.

**O que ainda exige o ONR ou o órgão:**

- a matrícula e as sobreposições do registro de imóveis;
- APP e Reserva Legal desenhadas no CAR (o serviço público dá o imóvel, não as feições internas);
- desmatamento e incêndios recentes (PRODES, DETER e MapBiomas Alerta, que pedem consulta própria);
- faixa de fronteira, linhas de transmissão e dutos.

Notas de 2026:

- O antigo *Acervo Fundiário* do INCRA (`acervofundiario.incra.gov.br`) está fora do ar. O SIGEF público
  passou para `geoportal.incra.gov.br` (WFS `geonode:sigef_geo`), e o IBAMA republica a mesma base no PAMGIA,
  que é o serviço que o app usa.
- O servidor do SICAR só aceita uma criptografia antiga (troca de chaves RSA). Navegadores recentes podem
  recusar a conexão; nesse caso a linha do CAR sai como "sem resposta" e deve ser conferida no ONR ou no SICAR.
  O Streamlit e o Python fazem a consulta normalmente.

## 7. Limites

- As camadas mudam (embargos são levantados, o CAR é retificado, UCs são criadas). Anote a **data da consulta**
  no laudo.
- As camadas vêm de escalas e datas diferentes. Uma divergência de poucos metros entre polígonos raramente é real.
- O mapa de solos e a aptidão são de escala pequena: servem para conferir coerência, não para decidir no lugar
  da descrição do perfil e da análise de laboratório.
- Este guia não é parecer jurídico. Em caso de embargo, sobreposição ou área protegida, procure o órgão
  responsável ou um profissional habilitado.

## Referências

- ONR – Operador Nacional do Registro Eletrônico de Imóveis. *Mapa do Registro de Imóveis (SIG-RI)* e manual do
  usuário. https://mapa.onr.org.br
- Brasil. Lei nº 12.651/2012 (Código Florestal: APP, Reserva Legal e CAR).
- Brasil. Lei nº 3.924/1961 (monumentos arqueológicos e pré-históricos).
- Brasil. Lei nº 6.634/1979 (faixa de fronteira).
- Brasil. Lei nº 8.629/1993 (pequena e média propriedade, em módulos fiscais).
- Brasil. Lei nº 10.267/2001 (georreferenciamento e certificação de imóveis rurais).
- Brasil. Lei nº 9.985/2000 (SNUC).
- Brasil. Lei nº 5.709/1971 (aquisição de imóvel rural por estrangeiro).
- Brasil. Decreto nº 4.887/2003 (territórios quilombolas).
- CONAMA. Resolução nº 420/2009 (valores orientadores de qualidade do solo).
- Embrapa. *Sistema Brasileiro de Classificação de Solos*. 5ª ed. Brasília: Embrapa, 2018.
- Ramalho Filho, A.; Beek, K. J. *Sistema de avaliação da aptidão agrícola das terras*. 3ª ed. Rio de Janeiro:
  Embrapa-CNPS, 1995.
- Santos, R. D. et al. *Manual de descrição e coleta de solo no campo*. 7ª ed. Viçosa: SBCS, 2015.
- IBGE. *Banco de Dados de Informações Ambientais (BDiA)*. https://bdiaweb.ibge.gov.br
- ANM. *SIGMINE*. https://geo.anm.gov.br
- Poggio, L. et al. SoilGrids 2.0: producing soil information for the globe with quantified spatial
  uncertainty. *SOIL*, 7, 2021.
- Horn, B. K. P. Hill shading and the reflectance map. *Proceedings of the IEEE*, 69, 1981.
- IPCC. *2006 IPCC Guidelines for National Greenhouse Gas Inventories*, vol. 4.
