# GeoMaker Solo

Triagem de solos por foto segundo os critérios de cor do **Sistema Brasileiro de Classificação de Solos (SiBCS, Embrapa)**.
Fotografe uma folha branca e a amostra sobre ela, informe onde foi coletada e o que vê no campo. O app retorna:

- a cor Munsell da amostra, úmida e seca, corrigida pela luz do local;
- a classe de solo mais provável, com as alternativas, os motivos de cada uma e o acerto medido em perfis reais;
- a incerteza da classe: conjunto que contém a certa em 90% dos perfis, estabilidade com IC 95% de Wilson, entropia, margem, faixa Munsell e sensibilidade às entradas;
- os critérios do SiBCS conferidos com o que foi medido e o que falta medir;
- a composição e a química prováveis: argila, silte, areia, matéria orgânica, pH, V%, CTC e m%, ao lado do laboratório;
- a aptidão de 22 culturas e de 48 hortaliças para aquele solo e clima;
- a correção para cada cultura: calagem, gessagem, NPK, micronutrientes e manejo;
- a água no solo: balanço hídrico, evaporação, evapotranspiração, irrigação e risco de sal;
- o imóvel no mapa (CAR ou SIGEF), com a divisão da área por melhor uso;
- o laudo completo em PDF, com os mapas, as citações e o memorial de cálculo.

**Autor:** Prof. Marcelo Claro
**ORCID:** [0000-0001-8996-2887](https://orcid.org/0000-0001-8996-2887)
**WhatsApp:** [(88) 98158-7145](https://wa.me/5588981587145)
**Site:** <https://www.geomaker.org/>

Há duas formas de usar, com o mesmo motor de análise:

| | App Android offline (APK) | App Streamlit |
|---|---|---|
| Onde roda | No celular, **sem internet** | Computador ou servidor (Streamlit Cloud) |
| Arquivo | `dist/geomaker-solo-v1.8.0.apk` | `app_streamlit.py` · online em <https://geomaker-solo.streamlit.app> |
| TensorFlow | TensorFlow.js (agrupamento de cores) | TensorFlow/Keras (treino opcional com fotos, MLP e CNN MobileNetV2) |
| Foto | Câmera ou galeria; GPS do celular; **lote de fotos com validação** | Upload ou webcam; **lote de fotos com validação** |
| Exporta | Laudo PDF, CSV, GeoJSON, relatório de validação PDF, banco JSONL, banco para auditoria (JSON), tabela de variáveis e dicionário (CSV), dossiê de crédito rural (JSON) e minuta (PDF) | Laudo, CSV, GeoJSON, relatório Markdown |
| Uso | Créditos: 15 análises por chave do autor, acumulativas | Livre |

> É uma **triagem**. Classes como Neossolo Litólico, Cambissolo e Vertissolo dependem de profundidade, estrutura e mineralogia, que uma foto não mostra.
> A classificação definitiva exige a descrição do perfil no campo e a análise de laboratório. As doses de corretivos e adubos servem para planejamento.

---

## Instalar o APK no celular

1. Copie `dist/geomaker-solo-v1.8.0.apk` para o celular. Pode baixar do GitHub, enviar pelo WhatsApp ou por cabo USB.
2. Abra o arquivo. Se o Android pedir, permita **"instalar apps desconhecidos"** para o app que abriu o arquivo (Arquivos, Chrome, WhatsApp…).
3. O Play Protect pode avisar que o app é de desenvolvedor desconhecido. Toque em **Mais detalhes → Instalar mesmo assim**.
4. Abra o **GeoMaker Solo**. Ele funciona sem internet: a foto, o GPS, a análise e o histórico ficam no aparelho.

Requer Android 7.0 ou mais novo. O pacote é `org.geomaker.solo` (cerca de 1,4 MB).

**Já tem uma versão anterior?** Instale a nova **por cima** (sem desinstalar): as análises, os créditos e as escolhas ficam guardados.
Quem estava com a 1.3.0 fechando ao abrir no Android 14, 15 ou 16 volta a abrir o app normalmente com a 1.3.1.

### Como fotografar
1. **Folha branca.** Ponha uma folha de papel comum (Chamequinho, por exemplo) no lugar da foto, com luz natural difusa, sem sombra e sem flash. Fotografe só a folha: o app mede a luz e diz se ela serve.
2. **Solo sobre a folha.** Ponha a amostra no centro, com um pedaço da folha aparecendo. O app acha a folha sozinho e corrige a cor.
3. Informe se a amostra está **seca ou úmida**. O SiBCS usa a cor **úmida**, e o app converte uma na outra.
4. Informe o **horizonte** da amostra. Os critérios de cor do SiBCS valem para o horizonte B (em geral entre 50 e 100 cm).
5. Responda **o que vê no campo**: textura ao tato, estrutura do torrão, cerosidade, drenagem, profundidade até a rocha e relevo. O app mostra primeiro a pergunta que mais ajuda. Todas são opcionais; o que não foi respondido fica fora da conta.
6. Se tiver **análise de laboratório**, preencha as duas camadas: a de 0 a 20 cm define a calagem e a adubação; a de 20 a 60 cm, o gesso. Valor fora do possível é recusado com aviso e não entra em conta nenhuma.

Quem tem a carta de Munsell para solos ou uma cartela de 24 cores pode **calibrar o aparelho** uma vez: o app mede o erro da câmera e passa a usá-lo na classificação.

### Créditos

Cada análise do APK (e do app no navegador) gasta 1 crédito; no lote, 1 por foto processada.
Cada chave fornecida pelo autor libera 15 análises, e os créditos se acumulam: o saldo que sobrou continua valendo.
As chaves seguem uma sequência; cada uma só vale uma vez e só depois da anterior.
Quando o saldo acaba, o app abre a tela de créditos com o botão para pedir a próxima chave pelo WhatsApp.

---

## Rodar o app Streamlit

```bash
cd SOIL
pip install -r requirements.txt
streamlit run app_streamlit.py
```

Online: <https://geomaker-solo.streamlit.app>. No Streamlit Community Cloud, use o arquivo principal `SOIL/app_streamlit.py`
(o `app.py` da raiz também abre este app).

---

## Uso em pesquisa

Novidades da versão 1.1.0 (motor `1.1.0`), iguais no app Streamlit e no APK:

- **Horizonte e profundidade** de coleta entram na análise e no laudo.
- **Incerteza por Monte Carlo.** São 100 simulações do erro de cor da câmera, com semente fixa e resultado reproduzível: σ = 1,5 unidade CIELAB com papel branco e 2,5 sem ele (a 1.8.0 trocou esses valores pelos medidos em celulares, 4,0 e 7,5).
  O app mostra a estabilidade da classe, o intervalo de 90% da probabilidade e a faixa Munsell úmida.
  Estabilidade abaixo de 50% rebaixa a confiança para "baixa"; abaixo de 80%, "alta" vira "moderada".
- **Registro com proveniência.** Cada análise guarda o SHA-256 da foto, a versão do motor, os parâmetros e a data UTC.
  Exporta CSV (vírgula como separador e ponto decimal) e GeoJSON (WGS 84, abre no QGIS).
- **Lote e validação.** Use o modo "Lote e validação" do app ou o script:

```bash
python avaliar.py --fotos pasta_das_fotos --metadados metadados.csv --saida resultados
```

  A planilha tem uma linha por foto. Modelo em `exemplos/metadados_modelo.csv`; as colunas de referência são `classe_ref`, `munsell_umida_ref` e `munsell_seca_ref`.
  O script gera `resultados.csv`, `resultados.geojson` e `relatorio.md` com:
  - acurácia top-1 e top-3 com IC 95% de Wilson;
  - kappa de Cohen, matriz de confusão e precisão, revocação e F1 por classe;
  - erro de matiz, valor e croma em relação à carta;
  - ΔE2000 entre a cor medida e a ficha de referência (só quando a foto e a referência estão no mesmo estado de umidade).

### Novidades da versão 1.8.0 (água, imóvel, hortaliças, calibração e contas conferidas)

- **Classificação refeita com perfis reais (motor 2.1).** As faixas escritas à mão deram lugar a frequências medidas em **5.390 perfis** do BDSolos (Embrapa) e a um modelo de árvores treinado neles. São 22 classes (entram Neossolo Flúvico e Regolítico, Planossolo Nátrico e Nitossolo Háplico) e até sete respostas de campo.
  - Com foto e lugar, o acerto da classe passa de 22% para 31%; com todas as respostas, chega a 50% (80% entre as três primeiras; 63% na ordem). O app mostra esses números e nunca diz "identificação firme".
  - O conjunto de 90% tem o corte medido por validação que deixa levantamentos inteiros de fora.
  - Licença dos dados: Embrapa CC BY-NC 4.0, de uso **não comercial**. O repositório guarda só contagens e quantis.
  - Especificação: [`docs/CLASSIFICACAO_ESPEC.md`](../docs/CLASSIFICACAO_ESPEC.md).
- **Critérios do SiBCS (6ª edição) conferidos na amostra**, com o que atende, o que não atende e o que falta medir. A conferência informa e não troca a classe: nos perfis testados, trocar baixaria o acerto de 68% para 61%. Especificação: [`docs/CRITERIOS_ESPEC.md`](../docs/CRITERIOS_ESPEC.md).
- **Calibração da cor no celular.** A foto da folha branca mede a luz do local, a folha na foto do solo dá a correção, e o app compara as duas. O papel de escritório é azulado ao ar livre; as versões anteriores o tratavam como cinza neutro e amarelavam o solo. Há também a calibração do aparelho, com carta de Munsell ou cartela de 24 cores. O laudo relata cada correção com a fórmula, a conta e a contraprova. Especificação: [`docs/CALIBRACAO_ESPEC.md`](../docs/CALIBRACAO_ESPEC.md).
- **Mapas sempre no laudo.** O laudo espera os mapas quando há internet. Eles ficam guardados no aparelho e voltam sem sinal; o que faltar aparece com o motivo. Se o servidor estiver sobrecarregado ou a rede cair, o app repete o pedido uma vez. Consultar de novo completa o que faltou: o mapa ou a camada que não responder na segunda vez continua com a resposta da primeira, com a data dela.
- **Água no solo, evaporação e irrigação.** Balanço hídrico em faixa dos últimos 120 dias (FAO-56, edição de 2025), evaporação do solo sem cobertura, decisão de irrigar com lâmina e turno, plano mensal para ano seco, e risco de sal pela água e pelo solo (FAO-29 e SiBCS). A evapotranspiração da NASA POWER vinha alta no Nordeste, no Centro-Oeste e no Sudeste; o app a corrige por **481 estações do INMET** (erro mensal de 20,2% para 9,3%). A aba Crédito rural usa a mesma correção. Especificação: [`docs/AGUA_SOLO_ESPEC.md`](../docs/AGUA_SOLO_ESPEC.md).
- **Imóvel e melhor uso da área.** O polígono do CAR ou do SIGEF que contém o ponto, com APP, uso restrito, Reserva Legal sugerida, glebas por uso indicado e pontos para colher amostras. Sem polígono, vale uma janela de 1 km. Sai em GeoJSON. Não é desmembramento, loteamento nem georreferenciamento. Especificação: [`docs/IMOVEL_USO_ESPEC.md`](../docs/IMOVEL_USO_ESPEC.md).
- **Análise integrada.** Catorze cruzamentos (reserva de água, drenagem, erosão, sal, fósforo, alumínio, matéria orgânica, mapa oficial, satélite e outros) e a aptidão agrícola das terras. Especificação: [`docs/CRUZAMENTOS_ESPEC.md`](../docs/CRUZAMENTOS_ESPEC.md).
- **48 hortaliças para horta escolar e agricultura familiar**, cruzadas com temperatura e época do local, solo, água e sal, com dose e rega por metro quadrado. Especificação: [`docs/HORTALICAS_ESPEC.md`](../docs/HORTALICAS_ESPEC.md).
- **Correção do solo.** O formulário separa a camada de 0 a 20 cm (calagem e adubação) da de 20 a 60 cm (gesso). A calagem ganha uma segunda conta, pelo alumínio. O laudo diz por que o gesso não é indicado. A argila de um só horizonte também vale.
- **Satélite Aqua no lugar do Terra.** A NASA encerrou as observações do Terra em 1º de dezembro de 2026. O NDVI, os índices, a produção primária e o mapa de NDVI passam a vir do Aqua, com os mesmos produtos e pixels. A análise salva antes continua citando o Terra. O pixel sem valor (água, área urbana, solo exposto) sai como “sem valor”, com o motivo, e não mais como “sem resposta”. Se o serviço da NASA não consegue ler uma composição, como a de 25/11/2026, a série sai com as outras, e o laudo diz qual faltou. Os índices saem de um pedido só, com todas as bandas; antes eram seis, e uma consulta podia trazer só parte deles.
- **Contas conferidas.** Antes de emitir, o app refaz até 22 contas por outro caminho e mostra o quadro no app e no Apêndice A. As regras têm **70 teoremas provados em Lean 4** e foram comparadas em 517.388 casos com frações exatas; a evapotranspiração confere com dois programas independentes (diferença máxima de 0,0017 mm por dia). Conta certa não garante dado certo, e o laudo diz isso. Especificação: [`docs/PROVAS_ESPEC.md`](../docs/PROVAS_ESPEC.md).
- **Aprovação da meteorologia num toque.** Quando falta a aprovação do engenheiro responsável, o aviso traz o botão que a registra. O app nunca aprova sozinho.
- **Análises guardadas por inteiro.** O histórico reabre uma análise com foto, mapas e respostas, sem gastar crédito. Análise feita com o motor anterior continua no histórico, mas não reabre.
- **Erros corrigidos:** o laudo emitido depois de escolher outra foto saía com a foto nova e o resultado antigo (até a 1.7.0); no lote, a posição do papel da planilha era lida como pixel (desde a 1.2.0); poços e picos falsos do radar distorciam o relevo, as cores e os declives (desde a 1.4.0); valor de laboratório recusado entrava na calagem; o APK não avisava a tela quando o sinal voltava.
- **Banco e auditoria:** banco do aparelho na versão 5, com mapas, água, calibrações e resultados completos, e exportação no esquema `geomaker-auditoria-4`.

### Novidades da versão 1.7.0 (aba Crédito rural: dossiê de triagem e minuta)

- **Aba Crédito rural.** O app organiza o dossiê e faz triagem: **não aprova crédito**. Quem decide é o agente financeiro, e o parecer é do profissional habilitado. O aviso fica fixo no alto da aba.
  - **Perfis:** MCR 2-9 (impedimentos sociais, ambientais e climáticos, com os nove requisitos e as cláusulas), Pronaf e Pronamp 2026/2027, e FNE, Proirriga, RenovAgro, Inovagro, PNCF e edital de OSC, cujos requisitos a pessoa cadastra a partir do edital ou do banco. Um perfil de estudo usa só as calculadoras.
  - **Ponto e território:** o dossiê copia o levantamento da análise escolhida ou faz um novo, com o relevo. Mostra o município, o módulo fiscal, a fração mínima de parcelamento, o Semiárido e a SUDENE, o CAR do ponto, a classe do imóvel pela área e a conferência dos módulos fiscais, e consulta a **lista do MMA/INPE** pelo código do CAR (MCR 2-9-17). Só a resposta vazia vale como "não consta"; falha de rede nunca vale.
  - **Evidências:** o SHA-256 é calculado no aparelho, e o dossiê guarda só o tipo, o SHA-256, o tamanho e a data. O arquivo não é guardado nem enviado, e o nome dele não aparece em lugar nenhum. O dossiê não guarda nome, CPF nem CNPJ.
  - **Requisitos:** para cada um, a cláusula, a triagem do app, o estado registrado pela pessoa, as evidências marcadas, a justificativa e a conferência com a cláusula. A triagem nunca vira "atendido" sozinha.
  - **Calculadoras:** tipo de solo (IN SPA/MAPA 2/2021) e classe de AD (IN 1/2022) do ZARC, com a **janela de plantio** da tábua de risco do Ceará e a água disponível estimada pelo SoilGrids; **demanda de irrigação** mensal com a ET0 FAO-56 da **NASA POWER** (25 anos completos, editável); **viabilidade** (VPL, TIR, payback e DSCR) com cenários sugeridos, as **taxas do Banco Central** (SGS) e a **produção do município** (IBGE, PAM) como referência.
  - **Saídas:** o dossiê salvo no banco do aparelho (loja nova `dossies`), o dossiê em JSON (`geomaker-dossie-1`, com o início do SHA-256 no nome) e a **minuta em PDF** nas normas da ABNT, com MINUTA em todas as páginas, o parecer técnico em branco para o profissional e as seções que o app não elabora listadas como tal.
- **Banco e auditoria:** banco do aparelho na versão 4, e a exportação de auditoria passa ao esquema `geomaker-auditoria-3`, com os dossiês.
- **Rede:** entram o TerraBrasilis do INPE (lista do MMA), o IBGE (produção agrícola) e o Banco Central (taxas), e a NASA POWER, já usada para a chuva, passa a dar também o clima mensal. Saem do aparelho só as coordenadas do ponto, o município, o código do CAR (na consulta à lista do MMA) e as datas.
- Especificação: [`docs/AGROTERRITORIAL_ESPEC.md`](../docs/AGROTERRITORIAL_ESPEC.md).

### Novidades da versão 1.6.0 (geociências do ponto, laboratório e estatística no aparelho)

- **Geociências do ponto** (com internet, junto com o território; só as coordenadas e a data da coleta saem do aparelho):
  - **bacia hidrográfica e drenagem** pela Base Hidrográfica Ottocodificada da ANA: divisão hidrográfica, ottobacia, curso d'água mais próximo, ordem de Strahler, área a montante e distância até a foz, com o **mapa de drenagem** sobre o relevo;
  - **anomalia magnética** da grade EMAG2v3 (NOAA NCEI, a 4 km de altitude, que combina levantamentos de satélite, navio e aéreos), com o mapa regional e a legenda, e o **campo magnético principal** (IGRF-14) calculado no aparelho na altitude do relevo, com a declinação para corrigir rumos de bússola;
  - **índices espectrais** do MODIS (MOD13Q1, pixel de 250 m) na janela de 150 dias que termina na data da coleta: NDVI, EVI, SAVI, MSAVI e NBR, com média, mínimo e máximo, e as composições que ficaram de fora (nuvem, qualidade ou NDVI incoerente com as bandas). O WDVI não é calculado: ele exige a linha do solo medida no solo nu do próprio talhão, e o laudo explica isso.
- **Laudo:** três subseções novas em "Caracterização do local" (bacia e drenagem, campo magnético e índices espectrais), com figuras, quadro e referências. Fonte que não respondeu aparece como limitação.
- **Laboratório com a análise:** o formulário ganha matéria orgânica, fósforo, potássio e produtividade. Os valores ficam gravados com a análise, e uma correção feita depois guarda a versão anterior. A planilha do lote aceita as colunas `lab_ph` a `produtividade`, e a aba Estatística importa a planilha do laboratório que chega depois, pareada pela amostra ou pelo id da análise, com prévia antes de gravar. Valor como "<1" é recusado com o motivo: o app não inventa número nem converte unidade.
- **Aba Estatística**, toda calculada no aparelho, sem internet:
  - **Completar levantamentos** consulta, ponto por ponto, o território e as geociências das análises do lote (o lote em si não usa a internet);
  - correlações (Spearman, Pearson ou Kendall) com IC 95% e p ajustado por Benjamini-Hochberg, comparação entre grupos (Kruskal-Wallis), componentes principais e dependência espacial (I de Moran e semivariograma);
  - **preditores** de laboratório e produtividade: média, regressão ridge e floresta aleatória comparadas por **validação cruzada em blocos espaciais** e aleatória, com importância por permutação e intervalo de predição, a partir de 30 análises completas. A estimativa do modelo é rotulada como tal e nunca é gravada como laboratório;
  - cada cálculo fica gravado no banco com os parâmetros e o SHA-256 da tabela usada.
- **Banco e auditoria:** os levantamentos, o laboratório e os cálculos entram no banco do aparelho e no JSON `geomaker-auditoria-2`. A tabela de variáveis (CSV) ganha o território, as geociências e o laboratório, e o dicionário das variáveis (CSV) diz a origem, a unidade e o uso de cada coluna. Lacuna fica vazia, nunca 0.
- Especificações: [`docs/BANCO_E_ESTATISTICA_NO_APP.md`](../docs/BANCO_E_ESTATISTICA_NO_APP.md), [`docs/ESTATISTICA_ESPEC.md`](../docs/ESTATISTICA_ESPEC.md) e [`docs/GEOCIENCIAS_FONTES.md`](../docs/GEOCIENCIAS_FONTES.md).

### Novidades da versão 1.5.0 (chuva sem token, medida e estimada separadas, banco para auditoria)

- **Chuva medida sem token.** Sem o token pessoal do INMET (ou se a API recusar o token), o app lê a mesma estação no **arquivo anual de dados históricos do INMET** (portal.inmet.gov.br/dadoshistoricos). Do ZIP do ano (cerca de 90 MB) baixa só o índice e o CSV da estação, cerca de 200 KB. O laudo registra o arquivo, a entrada e até que dia ele vai. O INMET publica esse arquivo mais ou menos uma vez por mês: enquanto a coleta não está nele, a chuva medida aparece como indisponível, com a data até onde o arquivo vai, e uma nova consulta depois gera a revisão seguinte.
- **Chuva estimada à parte.** Na consulta "Na coleta", o app traz também a estimativa horária da **NASA POWER** (modelo GEOS-IT/MERRA-2, célula de 0,5° × 0,625°, cerca de 55 × 70 km), em linhas próprias do laudo, com a observação "não é medição no talhão". As horas que a NASA ainda não publicou (atraso de 2 a 3 dias) ficam como lacuna, nunca como 0 mm. Só a chuva medida sustenta afirmação nas observações de campo.
- **Convenções de horário conferidas:** na estação, a leitura das HH cobre a hora anterior; na NASA POWER, o rótulo HH é a média de HH:00 a HH+1:00 UTC. O pico da radiação de céu limpo cai às 14:41 UTC, o meio-dia solar de Crateús. O app passa a estimativa para o fim da hora antes de somar.
- **Banco local para uso offline e auditoria.** Tudo o que o app baixa e calcula fica no banco do aparelho (IndexedDB), sem limite de quantidade: as análises, o histórico meteorológico de cada coleta (revisões, aprovações e laudos emitidos) e cada consulta às fontes, com a **proveniência de cada download** (endereço com o token mascarado, faixa de bytes, hora, status, tamanho e SHA-256). As revisões que a 1.4.0 guardava no navegador passam ao banco na primeira abertura.
- **Exportações em Sobre:** "Banco para auditoria (JSON)", com tudo isso num arquivo cujo nome leva o início do SHA-256 do conteúdo, e "Variáveis para estatística (CSV)", uma linha por análise com a cor, a classificação e as variáveis meteorológicas da revisão aprovada. Lacuna fica vazia, nunca 0. É a base para correlação, validação cruzada e os modelos preditivos das próximas versões. O token do INMET nunca entra no banco nem nas exportações.
- **Satélite em "Agora":** se o CPTEC ainda não publicou a imagem da cena mais nova, o app usa a anterior e avisa. Em "Na coleta" a cena nunca muda.
- **Rede instável:** uma falha de rede é repetida uma vez, e o laudo diz só "sem resposta pela rede", sem detalhes internos.
- **Fontes avaliadas e não integradas** (motivos em [`docs/METEOROLOGIA_FONTES.md`](../docs/METEOROLOGIA_FONTES.md)): Open-Meteo (API gratuita só para uso não comercial), NOAA Enterprise Rain Rate (68 MB por arquivo de 10 min), CEMADEN (exige login e token), FUNCEME (API interna do site, só Ceará, certificado inválido na verificação) e o portal Tempo do INMET (protegido por reCAPTCHA).

### Novidades da versão 1.4.0 (condições meteorológicas na coleta)

- **Seção nova no resultado e no laudo: "Condições meteorológicas na coleta".** Com internet, o app consulta, no ponto e no instante da coleta:
  - a imagem infravermelha do GOES-19 (canal 13, NOAA), conferida com a imagem do CPTEC/INPE: vale a cena que terminou mais perto da coleta sem passar dela, e o laudo mostra a diferença em minutos;
  - a chuva de 24 h e de 72 h da estação do INMET mais próxima, com as horas sem leitura escritas (0 mm só com a série completa); o INMET exige um token pessoal, guardado só no aparelho (Sobre → Token do INMET);
  - os avisos oficiais do INMET (CAP), com identificador, emissão, validade e texto oficial; "sem aviso" só quando o histórico do feed cobre a data;
  - a classe de seca do Monitor de Secas da ANA, como condição regional do mês de referência.
- **Dois modos:** "Na coleta" (o que vai para o laudo) e "Agora" (planejar a visita, com a previsão do município, que nunca entra no laudo).
- **Hora da coleta:** vem do EXIF da foto (ou da data do arquivo) e pode ser corrigida antes da análise; o laudo diz de onde veio.
- **Auditoria e aprovação:** cada consulta vira uma revisão numerada, com auditoria de localização, cronologia, unidade, cobertura e procedência e um resumo SHA-256. O laudo só sai com a revisão aprovada pelo engenheiro, e as observações de campo são conferidas: tornado, granizo ou temporal só com aviso oficial que os cite; "não choveu" só com a série completa. Fonte fora do ar entra como limitação escrita.
- Especificação em [`docs/METEOROLOGIA_ESPEC.md`](../docs/METEOROLOGIA_ESPEC.md) e verificação das fontes em [`docs/METEOROLOGIA_FONTES.md`](../docs/METEOROLOGIA_FONTES.md).

### Novidades da versão 1.3.1 (correção no Android 14+, laudo nas normas e uso mais simples)

- **Correção: o app fechava ao abrir no Android 14, 15 e 16.**
  - Causa: desde o Android 14 o sistema recusa (com `SecurityException`) agendar um envio "quando houver internet" se o app não declarar a permissão `ACCESS_NETWORK_STATE`. A 1.3.0 não declarava, e passava a fechar em toda abertura **depois** que a pessoa autorizava o envio dos dados para a pesquisa.
  - A 1.3.1 declara a permissão e trata qualquer recusa do sistema no agendamento: o envio é acessório e nunca mais impede o app de abrir.
  - Reproduzido e conferido num emulador com Android 14: a 1.3.0 fecha ao abrir; a 1.3.1 instalada por cima abre, mantém os dados e agenda o envio.
  - **Proteção nova: queda do WebView.** Se o processo do sistema que desenha a tela (WebView) falhar ou for encerrado por falta de memória, o Android fecha o app inteiro quando o app não trata o aviso, e a 1.3.0 não tratava. A 1.3.1 troca a WebView, reabre a tela com um aviso e passa ao **modo seguro** (sem TensorFlow.js nem GPU; o cálculo roda em JavaScript puro, com o mesmo resultado). Em "Sobre" dá para voltar ao modo normal. Conferido no emulador com Android 14, onde o WebView do próprio sistema falha a cada minuto e meio até com uma página em branco (defeito do emulador, não do app): a 1.3.0 fechava sozinha e a 1.3.1 continuou aberta depois de 8 falhas seguidas.
  - Se o componente WebView do sistema estiver desativado, em atualização ou falhando repetidamente, o app explica o que fazer em vez de fechar.
  - O app abre mais rápido: o TensorFlow.js (1,4 MB) passou a ser carregado depois que a tela já está em uso.
- **Laudo em PDF no formato de relatório técnico**, conferido contra as normas:
  - **ABNT NBR 10719** (relatório técnico): folha de rosto, resumo com palavras-chave (NBR 6028), sumário (NBR 6027), seções numeradas (NBR 6024), referências e formulário de identificação; margens de 3 cm (esquerda e superior) e 2 cm (direita e inferior), fonte 12 no texto e 10 em tabelas, fontes, notas e paginação; páginas numeradas a partir da primeira página textual.
  - **ABNT NBR 10520 e NBR 6023**: citações autor-data no texto e lista de referências em ordem alfabética, só com o que foi citado.
  - **IBGE, Normas de apresentação tabular**: "Tabela N – título" acima, "Fonte:" e "Nota:" abaixo, tabelas abertas nas laterais, quadros para texto, sinais convencionais ("..." dado não disponível, ".." não se aplica) e "(continua)/(conclusão)" quando a tabela muda de página; mapas com norte, escala gráfica e sistema geodésico.
  - **Embrapa (SiBCS)**: classes em maiúsculas com o símbolo, como em "LATOSSOLO VERMELHO (LV)", granulometria em g/kg e indicação de confirmar em laboratório (Teixeira et al., 2017).
  - Cada laudo tem um código (`GMS-LT-AAAAMMDD-xxxxxxxx`) e traz o autor e o ORCID na folha de rosto, no rodapé de todas as páginas e no formulário de identificação.
  - O laudo em Markdown do app Streamlit segue as mesmas regras de autoria, nomenclatura, unidades, citações e referências.
- **Autoria sempre visível.** "Prof. Marcelo Claro" aparece no cabeçalho fixo do app; o ORCID fica logo abaixo, no rodapé, no resultado, no laudo e no texto compartilhado pelo WhatsApp.
- **Uso mais simples no celular:**
  - o resultado abre logo abaixo do cabeçalho, com **atalhos** para cada seção (Classificação, Estatística, Mapa, ONR e território, Composição, Culturas);
  - uma **barra fixa no pé da tela** deixa "Laudo (PDF)", "Compartilhar" e "Seções" sempre à mão;
  - no levantamento do território, cada camada ocupa a largura toda (nome em cima, resultado embaixo), sem partir palavras;
  - se algo falhar, aparece um **aviso com o que houve** e um botão para avisar o autor pelo WhatsApp, em vez de uma tela em branco.

### Novidades da versão 1.3.0 (rigor para pedólogos e engenheiros)

- **Métricas que respeitam a taxonomia.** Errar Latossolo Vermelho por Latossolo Vermelho-Amarelo não é o mesmo que errar por Neossolo Quartzarênico.
  - A validação pondera os acertos pela hierarquia do SiBCS: 1 para a mesma classe, 0,5 para a mesma ordem, 0 para outra ordem.
  - Ela mostra a acurácia no 1º nível (ordem), a acurácia ponderada e o **kappa ponderado**.
  - Também mostra o **escore de Brier** e o **erro de calibração esperado (ECE)**, com a tabela de confiabilidade.
  - Por classe, aparecem a **exatidão do usuário** (precisão) e a **do produtor** (revocação), no vocabulário de Brus, Kempen & Heuvelink (2011).
- **Conjunto de predição com abstenção.** Em vez de só a "classe mais provável", o laudo dá o conjunto de classes que cobre 90%.
  - Com `dados/conformal.json` calibrado por `preparar_metatreino.py`, a cobertura de 90% é garantida (predição conformal).
  - Antes da calibração, o conjunto vem do Monte Carlo e o laudo diz que **não está calibrado**.
  - Quando o conjunto mistura ordens diferentes, o app **se abstém**: pede a descrição do perfil ou a análise de laboratório em vez de arriscar um nome.
- **Perfil com dois horizontes (opcional).** Com a argila do horizonte A e a do B, o app calcula a **relação textural B/A** com os limites do SiBCS (1,5 / 1,7 / 1,8, conforme a argila do A).
  - Ela também verifica a **mudança textural abrupta**.
  - Isso separa Argissolos (B textural) de Latossolos (B latossólico) e destaca Planossolos.
  - A relação entra na pontuação e no Monte Carlo, e o motivo aparece no laudo.
- **Mapa do Registro de Imóveis (ONR).** O laudo e o app trazem as coordenadas prontas para colar em [mapa.onr.org.br](https://mapa.onr.org.br) e a lista das camadas a conferir: CAR, APP, SIGEF/INCRA, terras indígenas, UC, embargos, sítios arqueológicos e mineração.
  - O guia completo, camada por camada, está em [`../docs/MAPA_ONR_CAMADAS.md`](../docs/MAPA_ONR_CAMADAS.md).
- **Levantamento automático das camadas do ponto (com internet).** O app consulta sozinho 21 camadas públicas e gratuitas, as mesmas que o ONR mostra, direto nos órgãos.
  - Fontes: ANM/SIGMINE, SICAR, IBAMA/PAMGIA, IBGE BDiA, ISRIC SoilGrids, NASA MODIS e Terrain Tiles.
  - Camadas: CAR, SIGEF, assentamentos, terras indígenas, quilombolas, UC, sítios arqueológicos, cavernas, embargos, mineração, áreas militares, geologia, geomorfologia, solos, vegetação, NDVI e produção primária.
  - Só as coordenadas saem do aparelho. Nomes e CPF/CNPJ nunca são pedidos.
  - Pode ser desligado no cartão do ONR. No Streamlit fica na aba *Mapa*.
  - Lista e endereços: [`dados/territorio.json`](dados/territorio.json). Detalhes e limites: [`../docs/MAPA_ONR_CAMADAS.md`](../docs/MAPA_ONR_CAMADAS.md#6-alternativas-gratuitas-com-consulta-automática).
- **Mapas no laudo:**
  - **solos** do IBGE, com a legenda e o cruzamento com a classe do app;
  - **geologia**;
  - **topográfico** (altitude, sombreado e curvas de nível);
  - **declive**, com as classes de relevo do SiBCS, a orientação e a posição na paisagem;
  - **vegetação** e NDVI.
  - As altitudes impossíveis do relevo público (poços e picos do radar) são trocadas antes de qualquer conta, e o laudo diz quantas foram. Em 400 sedes municipais sorteadas, 15 tinham a falha; nas células trocadas, o erro mediano contra o modelo Copernicus caiu de 150 m para 8 m.
- **Mineralogia provável** no laudo: caulinita, gibbsita, hematita, goethita e minerais 2:1, pela cor, pela classe e pela rocha de origem (Ker, 2012; Melo e Alleoni, 2009).
- **Biomassa produzida por ano** (t de matéria seca/ha), pela produção primária do MODIS e a fração de carbono do IPCC.
- **Resumo diário também no WhatsApp e no Telegram**, enviado pelo servidor (Apps Script).
  - Há caminhos gratuitos: Green-API (manda o arquivo), CallMeBot (só texto) e bot do Telegram (oficial).
  - O envio fica desligado até você configurar a chave: veja [`servidor/README.md`](servidor/README.md#whatsapp-automático-opcional).

### Novidades da versão 1.2.0 (APK e app no navegador)

- **Monte Carlo** com 100, 500, 1000 (padrão) ou 2000 simulações, semente fixa.
- **Índices**: estabilidade com IC 95% de Wilson, intervalo de 90% da probabilidade, entropia normalizada, número efetivo de classes, margem entre a 1ª e a 2ª classe, ΔE2000 até a ficha Munsell e **sensibilidade** da classe a umidade, textura, horizonte e balanço de branco.
- **Laudo completo em PDF**, no formato de relatório técnico (ABNT NBR 10719, tabelas pelo IBGE, nomenclatura do SiBCS): foto, mapa do ponto nos biomas do IBGE, cor, classe, índices, composição, aptidão de culturas e correções, com citações e referências.
- **Lote e validação** no celular: várias fotos e a planilha de metadados; relatório de validação em PDF com acurácia, IC de Wilson, kappa, matriz de confusão, métricas por classe e ΔE2000; exporta CSV e GeoJSON.
- **Banco de pesquisa** e envio diário às 12 h, com consentimento (veja abaixo).

---

## Banco de pesquisa, envio diário e metatreino

Cada análise vira um registro classificado (`web/coleta.js`): classe, ordem do SiBCS, bioma, confiança, estabilidade, rótulo de referência e prioridade de laboratório, além do registro de pesquisa completo e das 23 características de cor que a rede do app usa.
O registro fica no aparelho (IndexedDB; no Android, também SQLite) e pode ser exportado em JSONL pela tela "Sobre".

| Consentimento (LGPD, art. 7º, I, e art. 8º) | O que sai do aparelho |
|---|---|
| Resultados e foto reduzida | Registro, coordenadas, características e miniatura de 160 px |
| Só resultados | O mesmo, sem a miniatura |
| Não enviar | Nada |

A escolha pode ser mudada a qualquer momento em "Sobre". Com consentimento, o APK agenda o envio para as 12 h (AlarmManager) e o faz quando houver internet (JobScheduler).
O destino é um Web App do Google Apps Script (`servidor/coleta_apps_script.gs`) que grava na planilha, evita duplicatas, guarda a miniatura no Drive e manda um e-mail diário com CSV e JSONL.
O endereço do Web App vai em `web/coleta.json` (`endpoint`). Sem endereço, às 12 h o celular mostra uma notificação que abre o e-mail com o arquivo anexado.
Instalação do servidor: [`servidor/README.md`](servidor/README.md). Mitigações e referências: [`../docs/COLETA_E_METATREINO.md`](../docs/COLETA_E_METATREINO.md).

Para preparar o metatreino a partir do JSONL do app, do JSONL do e-mail ou do CSV da planilha:

```bash
python ferramentas/preparar_metatreino.py banco.jsonl planilha.csv --saida metatreino
```

O script mantém só os rótulos confirmados, remove repetições (mesmo id ou mesma foto), divide treino e teste por blocos de aparelho e de 50 km, mede o app atual (acurácia, IC de Wilson, kappa, por aparelho e por bioma), calibra a predição conformal e monta a fila de laboratório por aprendizado ativo.
Saídas: `metatreino.csv` (com as 23 características), `fila_laboratorio.csv`, `RELATORIO_METATREINO.md` e `resumo.json`.

---

## Como a análise funciona

1. **Pré-processamento.** A foto é recortada no centro e corrigida pela folha branca, com a cor real do papel.
   O app descarta reflexos, fundo branco ou cinza claro, sombras, vegetação e tons azulados.
2. **Cores.** As cores do solo são agrupadas por k-means em CIELAB (TensorFlow.js no APK).
   Cada grupo é convertido em notação Munsell. São 404 fichas da carta de solos, calculadas com os dados oficiais de renotação Munsell, com matiz, valor e croma contínuos.
3. **Úmido ↔ seco.** A cor é convertida para o estado úmido, que é a referência dos critérios de cor do SiBCS: matiz 2,5YR ou mais vermelho = Vermelho; 7,5YR ou mais amarelo = Amarelo.
   A conversão é uma regressão ajustada em 4.805 horizontes lidos seco e úmido na carta.
4. **Classe provável.** A chance de cada uma das 22 classes junta duas contas pela média geométrica:
   - as **frequências medidas** em 5.390 perfis: a cor úmida, o lugar (células de 1° e bioma do IBGE) e as respostas de campo (textura, relação de argila entre os horizontes, profundidade, drenagem, estrutura, cerosidade e relevo);
   - um **modelo de árvores** treinado nos mesmos perfis (`dados/modelo_solos.json`), que lê também as combinações entre as respostas;
   - quando existe, um modelo TensorFlow treinado com fotos.

   O que não foi informado fica fora da conta. A incerteza vem da repetição dessa etapa com o erro medido em celulares (Monte Carlo) e do conjunto de 90%.
5. **Composição.** São os quantis medidos nos perfis das classes possíveis, ponderados pela probabilidade. A textura e a argila informadas valem no lugar da estimativa.
   O índice de avermelhamento (Torrent) indica hematita × goethita.
6. **Culturas.** A aptidão soma a chance de cada limitação (drenagem, profundidade, textura, fertilidade e restrições) em todas as classes possíveis e fica no menor nível entre o solo e o clima do bioma.
7. **Correção.**
   - Calagem pelo método da **saturação por bases**: `NC (t/ha) = T × (V2 − V1) / PRNT × (prof/20)`, com o V2 de cada cultura, e a contraprova pelo alumínio trocável.
   - Gessagem por `50 × argila` (anuais) ou `75 × argila` (perenes), em kg/ha, quando a camada de 20 a 60 cm tem saturação por alumínio acima de 20% ou cálcio abaixo de 0,5 cmolc/dm³. Sem essa análise, o app só indica a suspeita e pede a coleta.
   - NPK e micronutrientes em faixas de referência.

### Problemas da versão anterior que foram corrigidos

| Antes | Agora |
|---|---|
| "TensorFlow" gerava uma pontuação de textura que não vinha de modelo treinado | A classificação usa perfis medidos e um modelo treinado neles, com o acerto publicado. O modelo de fotos (`treinar_modelo.py`) é opcional, e o app diz quando não existe |
| Conversão de cor HLS → Munsell aproximada | CIELAB → carta Munsell de solos (renotação oficial), com interpolação |
| Umidade aplicada ao contrário (critérios avaliados na cor seca) | Critérios do SiBCS avaliados na cor **úmida**, com conversão úmido ↔ seco por textura |
| Bioma estimado por retângulos de latitude/longitude | Polígonos oficiais do IBGE, com o bioma mais próximo para pontos no litoral |
| Fundo branco, sombras e plantas entravam na cor | Máscara descarta brilho, fundo, sombra, vegetação e azul |
| Resultado sumia ao mexer em qualquer controle do Streamlit | Resultado guardado em `st.session_state` |
| Dependia de internet (logo externo, mapas online) | Tudo local; o APK funciona em modo avião |
| Regra de calagem sem base | Método da saturação por bases, usando os dados de laboratório quando existem |
| Recomendava culturas sem considerar o clima | Aptidão com o solo e o clima do bioma, somada em todas as classes possíveis |

---

## Treinar o modelo de fotos (TensorFlow, opcional)

O projeto traz um modelo treinado com **perfis descritos no campo** (`ferramentas/gerar_referencia_solos.py`), e **nenhum treinado com fotos**: sem fotos rotuladas não existe modelo de fotos confiável.
Com fotos de solos já classificados (descrição de campo e laboratório), organize uma pasta por classe usando os códigos do app:

```
dataset/
  LV/   foto1.jpg  foto2_umido.jpg ...
  RQ/   ...
```

`umido` no nome do arquivo marca amostra úmida. Também pode usar `dataset/metadados.csv` com as colunas `arquivo,umidade`.

```bash
python treinar_modelo.py --dados dataset              # rede MLP: vai para o app e para o APK
python treinar_modelo.py --dados dataset --tipo ambos # + MobileNetV2 (só no app Streamlit)
python ferramentas/sincronizar_web.py                 # leva o modelo para o app web
bash ferramentas/construir_apk.sh                     # gera o APK com o modelo
```

O treino mostra a acurácia de validação e a matriz de confusão. Classes sem fotos de treino recebem peso neutro, então continuam possíveis.

## Gerar o APK

Requisitos: JDK 17+, Python 3 e Android SDK (`platforms;android-35`, `build-tools;35.0.0`).

```bash
ANDROID_HOME=/caminho/do/android-sdk bash ferramentas/construir_apk.sh
```

Na primeira execução o script cria a chave de assinatura em `android/assinatura/`. Essa pasta fica fora do Git.
**Guarde essa pasta**: uma versão nova só instala por cima da antiga se for assinada com a mesma chave.

O APK é um WebView nativo, sem bibliotecas extras, que abre o app da pasta `web/` pelos assets internos.
Ele usa câmera (pelo app de câmera do sistema), GPS e compartilhamento do laudo pelo WhatsApp.

## Atualizar o GIF e o vídeo de demonstração

O GIF do README (`docs/demo.gif`) e o vídeo (`docs/demo.mp4`) são montados a partir de capturas de tela dos dois apps e de páginas de um laudo em PDF. A versão escrita no cartão final vem de `dados/autor.json`.

- **GIF** (23 s, sem som): visão rápida, com as legendas na tela.
- **MP4** (cerca de 5 min): versão longa e narrada em português, uma cena por função do app (foto e condições, Munsell, classificação, Monte Carlo, índices, sensibilidade, mapa, território, composição, culturas, laudo, Streamlit e lote, offline), cada uma com o selo "Na aula" da vantagem pedagógica, mais a sala de aula, a oferta (o primeiro código libera 15 análises) e o convite. Trilha original, legendas embutidas e em `docs/demo.srt`.
- **Roteiro comentado** (`docs/roteiro_demo.md`, gerado de `ferramentas/narracao_demo.py`): a narração de cada cena, a técnica de comportamento que ela usa e o efeito visual, com referências. Serve também como material didático sobre persuasão ética (por exemplo, para estudantes de Psicologia).

```bash
python -m http.server -d web 8765 &                      # app offline
streamlit run app_streamlit.py --server.port 8501 &      # app Streamlit
GEOMAKER_CHAVE=<chave de crédito> node ferramentas/capturar_telas.js \
  --web http://127.0.0.1:8765/ --streamlit http://127.0.0.1:8501/ \
  --foto ../imagens/solo3.jpg --lote pasta_do_lote --saida telas
# páginas do laudo de exemplo (amostra de Crateús, com o levantamento do território)
for par in capa:1 sumario:3 onr:8 geologia:11 mapa:12 vegetacao:13 tabela:15 indices:16 \
           composicao:17 aptidao:19 correcao:20; do
  pdftoppm -r 130 -png -singlefile -f ${par##*:} -l ${par##*:} laudo.pdf telas/laudo_${par%%:*}
done
python ferramentas/narracao_demo.py --voz pt_BR-faber-medium.onnx --saida voz --conferir
python ferramentas/narracao_demo.py --saida voz --roteiro ../docs/roteiro_demo.md
python ferramentas/gerar_demo.py --telas telas --saida ../docs/demo.gif --mp4 ../docs/demo.mp4 --narracao voz
```

A pasta do lote tem as fotos e um `metadados.csv` com a coluna `classe_ref`. Os números das páginas valem para o laudo de exemplo; em outro laudo, escolha as páginas equivalentes. Requer Playwright, ffmpeg e a fonte Inter. A narração usa a mesma voz do vídeo da banca (Piper, `pt_BR-faber-medium`); `--conferir` transcreve cada fala com faster-whisper e aponta as que ficarem abaixo de 0,9 de semelhança com o texto. O MP4 é renderizado em paralelo, um processo por núcleo.

## Estrutura

```
SOIL/
├── app_streamlit.py         App Streamlit (modo amostra)
├── pagina_lote.py           Modo "Lote e validação" do app
├── graficos.py              Mapa dos biomas (Plotly, sem internet)
├── avaliar.py               Lote e validação pela linha de comando
├── exemplos/                Modelo de planilha de metadados
├── treinar_modelo.py        Treino do modelo TensorFlow (MLP e CNN)
├── geomaker_solo/           Motor de análise em Python (cor, biomas, classificação, incerteza, recomendações, laudo, pesquisa)
├── web/                     App offline (HTML/JS + TensorFlow.js). É o mesmo motor, portado para JavaScript
├── android/                 Projeto Android (WebView) que empacota web/ no APK
├── dados/                   Fichas Munsell, classes do SiBCS, perfis medidos e modelo treinado, culturas, hortaliças, biomas, água, imóvel e provas
├── provas/                  Teoremas em Lean 4 e a conferência com frações exatas
├── modelo/                  Modelos treinados (vazio até treinar)
├── ferramentas/             Geração de dados, ícones, sincronização web, build do APK, GIF e preparação do metatreino
├── servidor/                Apps Script: planilha, Drive e e-mail diário das 12 h
├── tests/                   Testes (inclui paridade Python × JavaScript)
└── dist/                    APK pronto para instalar
```

## Testes

```bash
pip install -r requirements-ferramentas.txt
pytest
node --test tests/js/*.test.js
```

Os testes conferem:
- a carta Munsell;
- os biomas de 8 cidades;
- as classificações típicas;
- a máscara de fundo;
- as fórmulas de calagem e gessagem;
- a simulação de Monte Carlo: gerador reproduzível, estabilidade e efeito do horizonte A;
- as métricas de pesquisa: CIEDE2000 com os valores de referência de Sharma et al. (2005), Wilson, kappa, leitura de notações Munsell, CSV, GeoJSON e lote de ponta a ponta;
- que o motor JavaScript do APK dá o **mesmo resultado** do motor Python, inclusive na incerteza. Requer Node.js;
- os créditos, o laudo e o relatório de validação em PDF (lidos por pypdf e pdftotext), o lote e o banco de pesquisa no navegador (Playwright);
- o levantamento automático das camadas com respostas reais gravadas: endereços, leitura de cada camada, falhas sem internet, terreno (declive, relevo, curvas), correção das falhas do radar em blocos reais conferidos com o Copernicus GLO-30 e mapas, com paridade Python × JavaScript;
- o servidor Apps Script com os serviços do Google simulados: gatilho das 12 h, duplicatas, consentimento, e-mail, WhatsApp e Telegram;
- a preparação do metatreino: formatos de entrada, rótulos, divisão em blocos sem vazamento, conformal e fila de laboratório.

## Referências

- Embrapa. *Sistema Brasileiro de Classificação de Solos*, 5ª ed., 2018.
- Santos, R. D. et al. *Manual de descrição e coleta de solo no campo*, 7ª ed. SBCS, 2015.
- IBGE. *Biomas do Brasil*, 1:5.000.000.
- Munsell renotation data (via `colour-science`).
- Torrent, J. et al. Quantitative relationships between soil color and hematite content. *Soil Science*, 1983.
- Sharma, G.; Wu, W.; Dalal, E. N. The CIEDE2000 color-difference formula. *Color Research & Application*, 2005.
- Sousa, D. M. G.; Lobato, E. *Cerrado: correção do solo e adubação*. Embrapa, 2004.
- Ker, J. C. et al. (ed.). *Pedologia: fundamentos*. SBCS, 2012.
- Melo, V. F.; Alleoni, L. R. F. (ed.). *Química e mineralogia do solo*. SBCS, 2009.
- IBGE. *Banco de Dados de Informações Ambientais (BDiA)*, 1:250.000.
- Poggio, L. et al. SoilGrids 2.0. *SOIL*, 7, 2021.
- Didan, K. MYD13Q1 v061; Running, S.; Zhao, M. MYD17A3HGF v061 (satélite Aqua). NASA LP DAAC, 2021.
- Horn, B. K. P. Hill shading and the reflectance map. *Proceedings of the IEEE*, 1981.
- IPCC. *2006 Guidelines for National Greenhouse Gas Inventories*, vol. 4.

Bibliotecas incluídas: TensorFlow.js 4.22.0 (Apache 2.0).
GeoMaker Solo é um projeto independente e não tem vínculo com a Embrapa; segue os critérios publicados no SiBCS.
