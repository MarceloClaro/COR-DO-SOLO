<div align="center">

# GeoMaker Solo

**Da foto ao laudo do solo, no celular e no navegador.**
**Triagem pelos critérios do SiBCS (Embrapa), para o campo, a sala de aula e a pesquisa em pedologia.**

[![App no navegador](https://img.shields.io/badge/App-no_navegador-A84E1C?logo=googlechrome&logoColor=white)](https://marceloclaro.github.io/COR-DO-SOLO/app/)
[![APK Android](https://img.shields.io/badge/APK_Android-v1.8.0-3DDC84?logo=android&logoColor=white)](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.8.0.apk)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](SOIL/requirements.txt)
[![TensorFlow](https://img.shields.io/badge/TensorFlow-Keras_%7C_TF.js-FF6F00?logo=tensorflow&logoColor=white)](SOIL/treinar_modelo.py)
[![ORCID](https://img.shields.io/badge/ORCID-0000--0001--8996--2887-A6CE39?logo=orcid&logoColor=white)](https://orcid.org/0000-0001-8996-2887)

<a href="https://marceloclaro.github.io/COR-DO-SOLO/video/"><img src="docs/demo.gif" alt="GeoMaker Solo 1.8.0 em uso: foto da folha branca e da amostra, respostas de campo, resultado no celular, acerto medido, hora de irrigar, melhor uso do imóvel e laudo de 78 páginas" width="100%"></a>

<sub>A versão 1.8.0 em 24 s. Clique na imagem para assistir ao vídeo narrado em português, com legendas (6 min 03 s).</sub>

**[Abrir o app](https://marceloclaro.github.io/COR-DO-SOLO/app/)** ·
**[Baixar o APK (1,4 MB)](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.8.0.apk)** ·
**[Assistir ao vídeo](https://marceloclaro.github.io/COR-DO-SOLO/video/)** ·
**[Roteiro comentado](docs/roteiro_demo.md)** ·
**[Documentação técnica](SOIL/README.md)** ·
**[Roteiro de aprendizagem](docs/ROTEIRO_DE_APRENDIZAGEM.md)**

</div>

> [!NOTE]
> O GIF e o vídeo mostram uma visita de demonstração numa gleba pública de Teresina (PI). As telas, os mapas, as contas e o laudo são do aplicativo, com as fontes públicas consultadas de verdade; as que não responderam no dia aparecem assim no laudo. A folha branca, as respostas de campo, o laboratório e as fotos do lote foram simulados para o exemplo: o resultado não descreve o solo real do lugar.

## O que o app entrega

Com a foto de uma folha branca, a foto da amostra, o ponto de coleta e o que a pessoa vê no campo, o GeoMaker Solo devolve:

### O solo

| Saída | Como é obtida |
|---|---|
| **Cor Munsell**, seca e úmida | CIELAB comparado às 404 fichas da carta de solos (renotação oficial), com matiz, valor e croma contínuos |
| **Cor corrigida para o celular** | A folha branca comum mede a luz do local e corrige a foto. Quem tem a carta de Munsell ou uma cartela de 24 cores também calibra o aparelho, uma vez. O laudo mostra cada correção com a conta e a contraprova. [Especificação](docs/CALIBRACAO_ESPEC.md) |
| **Classe do SiBCS mais provável** e alternativas | 22 classes comparadas com 5.390 perfis descritos por pedólogos (BDSolos, Embrapa): cor úmida, lugar e até sete respostas de campo (textura, profundidade, drenagem, estrutura, cerosidade, relevo e argila de cima e de baixo). Um modelo treinado nesses perfis completa a conta. Cada resultado traz o acerto medido. [Especificação](docs/CLASSIFICACAO_ESPEC.md) |
| **Critérios do SiBCS conferidos** | Os limites da 6ª edição (2025) aplicados ao que foi medido: o que atende, o que não atende e o que falta medir para decidir entre as classes. [Especificação](docs/CRITERIOS_ESPEC.md) |
| **Incerteza da classe** | Monte Carlo do erro de cor da câmera (1000 simulações no celular, até 2000): estabilidade com IC 95% de Wilson, entropia, margem entre as duas primeiras classes, faixa Munsell de 90% e sensibilidade às entradas |
| **Conjunto de 90%, com abstenção** | As classes que, juntas, contêm a certa em 90% dos perfis medidos (predição conformal). Se o conjunto mistura ordens do SiBCS, o app diz que a foto não decide e pede perfil ou laboratório |
| **Composição e química prováveis** | Argila, silte, areia, matéria orgânica, pH, V%, CTC e m%, com faixas medidas nos perfis e, ao lado, o valor do laboratório quando informado |
| **Mineralogia e biomassa** | Minerais prováveis (caulinita, gibbsita, hematita, goethita, 2:1) pela cor, classe e rocha; biomassa produzida por ano pela produção primária do MODIS |

### O manejo

| Saída | Como é obtida |
|---|---|
| **Aptidão de 22 culturas e 48 hortaliças** | A chance de cada limitação do solo e do clima, somada em todas as classes possíveis. Para horta escolar e agricultura familiar, as hortaliças cruzam temperatura, época, solo, água e sal do local, com dose e rega por metro quadrado. [Especificação](docs/HORTALICAS_ESPEC.md) |
| **Correção por cultura** | Calagem por saturação por bases, com uma segunda conta pelo alumínio; gessagem decidida pela camada de 20 a 60 cm; NPK e micronutrientes |
| **Água no solo e irrigação** | Balanço hídrico dos últimos 120 dias, evaporação do solo, evapotranspiração, quando e quanto irrigar, risco de sal e plano do ano. A evapotranspiração da NASA POWER é corrigida por 481 estações do INMET: o erro mensal cai de 20% para 9%. [Especificação](docs/AGUA_SOLO_ESPEC.md) |
| **Imóvel e melhor uso da área** | Polígono do CAR ou do SIGEF que contém o ponto (ou uma janela de 1 km quando não há), mapa síntese, glebas por uso indicado, APP, Reserva Legal e onde colher amostras, com GeoJSON. É uma divisão técnica de triagem: não é desmembramento, loteamento nem georreferenciamento. [Especificação](docs/IMOVEL_USO_ESPEC.md) |
| **Análise integrada** | Até 14 cruzamentos entre solo, água, relevo, laboratório, mapas oficiais e satélite (erosão, salinização, fósforo, alumínio, reserva de água e outros) e a aptidão agrícola das terras. [Especificação](docs/CRUZAMENTOS_ESPEC.md) |

### O lugar, com internet

| Saída | Como é obtida |
|---|---|
| **Levantamento do ponto** | 23 camadas públicas consultadas direto nos órgãos: CAR, SIGEF, terras indígenas e quilombolas, unidades de conservação, sítios arqueológicos, cavernas, embargos, mineração, geologia, relevo, solos, vegetação e outras. Só as coordenadas e a data da coleta saem do aparelho. [Camadas e limites](docs/MAPA_ONR_CAMADAS.md#6-consulta-automática-direto-nos-órgãos) |
| **Geociências** | Bacia hidrográfica e drenagem (ANA), anomalia magnética (EMAG2v3, NOAA), campo magnético principal (IGRF-14, calculado no aparelho) e índices do MODIS na data da coleta (NDVI, EVI, SAVI, MSAVI e NBR). [Fontes](docs/GEOCIENCIAS_FONTES.md) |
| **Mapas no laudo** | Solos do IBGE (com cruzamento com a classe do app), geologia, topográfico com curvas de nível, declive com as classes de relevo do SiBCS, drenagem, vegetação, NDVI e anomalia magnética. As falhas do radar no relevo público são corrigidas e contadas. Ficam guardados no aparelho, e o laudo sai com eles mesmo sem internet |
| **Tempo na coleta** | Satélite GOES-19, chuva medida e avisos do INMET e seca da ANA, com a estimativa da NASA POWER à parte. Entra no laudo depois da aprovação do engenheiro. [Especificação](docs/METEOROLOGIA_ESPEC.md) |
| **Mapa do Registro de Imóveis (ONR)** | Coordenadas prontas para colar em [mapa.onr.org.br](https://mapa.onr.org.br) e a lista das camadas a conferir. [Guia completo](docs/MAPA_ONR_CAMADAS.md) |

### O laudo e os registros

| Saída | Como é obtida |
|---|---|
| **Laudo em PDF** | Relatório técnico no formato da ABNT (NBR 10719: folha de rosto, resumo, sumário, seções numeradas, citações e referências), tabelas e mapas pelas normas do IBGE e nomenclatura do SiBCS (Embrapa). Traz foto, mapas, cor, classe, água, correção, culturas, imóvel e memorial de cálculo, com a fonte de cada número |
| **Contas conferidas** | Antes de cada laudo, até 22 contas são refeitas por outro caminho. As regras têm 70 teoremas provados em Lean 4, e a evapotranspiração foi comparada com dois programas independentes. [Especificação](docs/PROVAS_ESPEC.md) |
| **Registro científico** | Hash SHA-256 da foto, versão do motor, parâmetros e data UTC; exportação CSV e GeoJSON |
| **Laboratório e auditoria** | Resultados de laboratório e produtividade gravados com cada análise (formulário, planilha do lote ou importação da planilha do laboratório), com o histórico de correções. Banco do aparelho exportável em JSON; tabela de variáveis e dicionário em CSV. Lacuna fica vazia, nunca 0 |
| **Estatística no aparelho** | Correlações (Spearman, Pearson ou Kendall) com IC 95% e p ajustado, Kruskal-Wallis, componentes principais, I de Moran e semivariograma, e busca de preditores de laboratório e produtividade validada em blocos espaciais. Cada cálculo fica gravado com o SHA-256 da tabela usada. [Especificação](docs/BANCO_E_ESTATISTICA_NO_APP.md) |
| **Dossiê de triagem para crédito rural** | Requisitos do MCR 2-9 com a triagem do ponto, CAR, lista do MMA/INPE, evidências guardadas pelo SHA-256, ZARC, demanda de irrigação e viabilidade com cenários. Exporta o dossiê em JSON e a **minuta** em PDF para o profissional habilitado. **O app organiza e faz triagem: não aprova crédito.** [Especificação](docs/AGROTERRITORIAL_ESPEC.md) |

> [!IMPORTANT]
> É uma **triagem**. Profundidade, estrutura, mineralogia e o contato lítico não aparecem numa foto.
> A classificação definitiva exige a descrição do perfil no campo e a análise de laboratório.
> As doses de corretivos e adubos servem para planejamento.

## Onde usar

| | APK Android | App no navegador | Streamlit, no computador |
|---|---|---|---|
| Como abrir | [Baixar o APK 1.8.0](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.8.0.apk) | [marceloclaro.github.io/COR-DO-SOLO/app](https://marceloclaro.github.io/COR-DO-SOLO/app/) | `streamlit run app_streamlit.py` |
| Para quê | Campo, com câmera e GPS | Escola e escritório, sem instalar | Lote e validação para pesquisa em Python |
| Sem internet | A análise e o laudo funcionam. Mapas, camadas e clima do ponto precisam de sinal e ficam guardados | Depois de carregar a página, a análise funciona. Algumas fontes públicas só respondem no APK | A análise funciona. O levantamento do ponto precisa de rede |
| Exporta | Laudo em PDF, CSV, GeoJSON, relatório de validação em PDF e banco de análises | O mesmo do APK | Laudo e relatório de validação em Markdown, CSV e GeoJSON |
| Uso | Por créditos: cada chave fornecida pelo autor libera 15 análises, e os créditos se acumulam | Por créditos | Livre |

O motor é um só, escrito em JavaScript e em Python. Os testes de paridade conferem que os dois dão **o mesmo resultado**, inclusive na simulação de Monte Carlo, que usa a mesma semente.

## Começo rápido

**No celular (Android 7.0 ou mais novo).** Baixe o [APK](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.8.0.apk), abra o arquivo e permita "instalar apps desconhecidos". Quem já tem uma versão anterior instala por cima, sem desinstalar: as análises e os créditos ficam guardados. O que mudou em cada versão está na [documentação técnica](SOIL/README.md#uso-em-pesquisa).

**No navegador.** Abra o [app](https://marceloclaro.github.io/COR-DO-SOLO/app/). Se ele já estava aberto, recarregue a página para usar a versão nova.

**No computador, com Python:**

```bash
git clone https://github.com/MarceloClaro/COR-DO-SOLO.git
cd COR-DO-SOLO/SOIL
pip install -r requirements.txt
streamlit run app_streamlit.py
```

Para pôr a versão Streamlit na internet, use o [Streamlit Community Cloud](https://share.streamlit.io/deploy?repository=MarceloClaro/COR-DO-SOLO&branch=master&mainModule=SOIL/app_streamlit.py) com o arquivo principal `SOIL/app_streamlit.py` e Python 3.12.

## Método

```mermaid
flowchart TB
    subgraph cor ["1. Da foto à cor"]
        direction LR
        A["Folha branca e solo<br/>GPS, umidade, horizonte<br/>e respostas de campo"] --> B["Recorte central,<br/>correção da luz<br/>e máscaras"] --> C["k-means em CIELAB<br/>e ficha Munsell<br/>com interpolação"]
    end
    subgraph classe ["2. Da cor à classe"]
        direction LR
        D["Cor seca ↔ úmida<br/>(o SiBCS usa a úmida)"] --> E["5.390 perfis medidos:<br/>cor × lugar × campo<br/>+ modelo treinado"] --> F["Monte Carlo:<br/>100 a 2000 simulações"]
    end
    subgraph laudo ["3. Da classe ao laudo"]
        direction LR
        G["Classe, incerteza<br/>e conjunto de 90%"] --> H["Composição, água, correção<br/>por cultura e laudo em PDF"]
    end
    cor --> classe --> laudo
    classDef etapa fill:none,stroke:#8c959f
    class cor,classe,laudo etapa
```

1. **Cor.** A foto é recortada no centro e corrigida pela folha branca. O papel de escritório tem branqueador e é azulado ao ar livre: o app usa a cor real dele, e não um cinza neutro. Reflexos, fundo, sombras, vegetação e tons azulados são descartados. As cores restantes são agrupadas por k-means em CIELAB e cada grupo é levado à ficha Munsell mais próxima, com interpolação contínua de matiz, valor e croma.
2. **Umidade.** Os critérios de cor do SiBCS valem para a cor **úmida**: matiz 2,5YR ou mais vermelho é Vermelho; 7,5YR ou mais amarelo é Amarelo. A amostra seca é convertida por uma regressão ajustada em 4.805 horizontes lidos seco e úmido na carta.
3. **Horizonte.** Os critérios de cor se referem ao **horizonte B diagnóstico**. A amostra do horizonte A é comparada com o horizonte A dos perfis medidos, e o laudo diz o que falta para decidir a classe.
4. **Classe.** A chance de cada classe vem de frequências medidas em 5.390 perfis: a cor, o lugar (células de 1° e bioma) e as respostas de campo. Um modelo de árvores treinado nos mesmos perfis entra na média geométrica. O que não foi informado fica fora da conta.
5. **Incerteza.** A cor medida recebe centenas de vezes (100 no Streamlit; 1000 no APK, até 2000) o erro medido em celulares: desvio de 4,0 por canal CIELAB com papel branco e de 7,5 sem ele, mais 3,0 quando a amostra está seca. Saem a **estabilidade** (fração das simulações em que a mesma classe fica em 1º lugar), o intervalo de 90% da probabilidade e a faixa Munsell. Com estabilidade abaixo de 50%, a confiança é rebaixada para "baixa" automaticamente.
6. **Correção.** Calagem por saturação por bases, `NC (t/ha) = T × (V2 − V1) / PRNT × (prof/20)`, com o V2 de cada cultura. A gessagem é `50 × argila` (anuais) ou `75 × argila` (perenes), em kg/ha, quando a camada de 20 a 60 cm tem saturação por alumínio acima de 20% ou cálcio abaixo de 0,5 cmolc/dm³.

### Quanto o app acerta

Medido em perfis reais que não entraram no ajuste, com o erro de cor de um celular e papel branco. São 23 grupos possíveis; o acaso acertaria 4%.

| Informação usada | Classe | Entre as 3 primeiras | Ordem |
|---|---:|---:|---:|
| Foto e lugar | 31% | 61% | 41% |
| + textura ao tato | 33% | 65% | 46% |
| + as sete respostas de campo | 50% | 80% | 63% |

A cor de uma amostra não define a classe: o SiBCS usa o perfil inteiro. Por isso o app mostra esses números junto do resultado e pergunta primeiro o que mais aumenta o acerto.

A análise de uma foto leva cerca de 0,1 s no computador com 100 simulações e 0,5 s com 1000; no celular, depende do aparelho.

## Protocolo de campo recomendado

1. **Colete no horizonte B**: barranco, trincheira ou trado, em geral entre 50 e 100 cm. Anote a profundidade.
2. **Fotografe à sombra**, com luz natural difusa, sem flash, com a câmera paralela à amostra.
3. Ponha a amostra sobre uma **folha de papel branco comum**. Fotografe primeiro só a folha, para medir a luz do local, e depois o solo com um pedaço da folha aparecendo. Isso reduz o erro de cor quase pela metade.
4. Informe se a amostra está **seca ou úmida**. Para comparar com a carta Munsell, umedeça um torrão e fotografe também.
5. Faça a **textura ao tato** (bolinha e fita) e responda o que vê no barranco: estrutura do torrão, cerosidade, drenagem, profundidade até a rocha e relevo. Juntas, essas respostas levam o acerto da classe de 31% para 50%.
6. Use o **GPS do celular**. A precisão em metros fica registrada.
7. Confira o **conjunto de 90%** e a **estabilidade**. Conjunto grande ou estabilidade abaixo de 60% é hipótese: priorize aquele ponto para o laboratório. A análise da camada de 0 a 20 cm define a calagem; a de 20 a 60 cm, o gesso.

## Para a pesquisa em pedologia

O modo **Lote e validação** do app (ou o script `SOIL/avaliar.py`) processa dezenas de fotos de uma vez e compara o resultado com a classificação de referência:

```bash
cd SOIL
python avaliar.py --fotos campanha_2026/ --metadados campanha_2026/metadados.csv --saida resultados/
```

| Métrica | Para que serve |
|---|---|
| Acurácia top-1 e top-3 com **IC 95% de Wilson** | Desempenho com intervalo honesto para amostras pequenas |
| **Kappa de Cohen** | Concordância além do acaso |
| Acurácia no 1º nível (ordem), **acurácia ponderada** e **kappa ponderado** pela distância taxonômica | Errar dentro da mesma ordem do SiBCS pesa menos que errar de ordem (Rossiter et al., 2017) |
| **Escore de Brier** e **erro de calibração esperado (ECE)** com tabela de confiabilidade | Se "80% de confiança" acerta de fato 80% das vezes |
| Matriz de confusão; exatidão do usuário (precisão), do produtor (revocação) e F1 por classe | Quais classes o app confunde |
| Erro de matiz (em páginas da carta), valor e croma | Exatidão da leitura Munsell |
| **ΔE2000** (CIEDE2000) entre a cor medida e a ficha de referência | Diferença de cor perceptual, padrão em colorimetria |
| Estabilidade média dos acertos × dos erros | Se a incerteza calculada separa bons e maus resultados |

A planilha de metadados (modelo em [`SOIL/exemplos/metadados_modelo.csv`](SOIL/exemplos/metadados_modelo.csv)) aceita, por foto: coordenadas, umidade, textura, horizonte, profundidade, posição do papel branco, `classe_ref`, `munsell_umida_ref` e `munsell_seca_ref`. Separador `,` ou `;` e decimal com vírgula ou ponto.

Cada linha exportada traz **proveniência**: SHA-256 da foto, versão do motor, parâmetros e data UTC. Assim o resultado pode ser reproduzido e auditado. O GeoJSON (WGS 84) abre direto no QGIS.

### Banco de pesquisa e metatreino

Cada análise, sozinha ou do lote, vira um registro classificado: classe e ordem do SiBCS, bioma, confiança, estabilidade, rótulo de referência (quando existe) e prioridade de laboratório. O registro fica no aparelho (IndexedDB no app e SQLite no Android) e pode ser exportado a qualquer momento.

Na primeira análise o app pergunta se a pessoa quer contribuir com a pesquisa (LGPD, consentimento específico e revogável): **resultados e foto reduzida**, **só resultados** ou **não enviar**. Com consentimento, o APK envia todo dia às 12 h, quando houver internet, os registros novos para uma planilha do Google (Apps Script), que manda ao pesquisador um e-mail diário com CSV e JSONL e, se configurado, um resumo no WhatsApp. Sem servidor configurado, o celular avisa às 12 h e abre o e-mail com o arquivo anexado.

O metatreino usa **só rótulos confirmados** (perfil descrito ou laboratório), nunca a previsão do próprio app. A divisão treino/teste é por blocos de aparelho e de espaço, e a análise sem rótulo mais incerta vai primeiro para o laboratório:

```bash
cd SOIL
python ferramentas/preparar_metatreino.py banco.jsonl planilha.csv --saida metatreino
```

Detalhes, mitigações e referências em [`docs/COLETA_E_METATREINO.md`](docs/COLETA_E_METATREINO.md); instalação do servidor em [`SOIL/servidor/README.md`](SOIL/servidor/README.md).

## Limitações conhecidas

- Uma foto não mostra estrutura, profundidade efetiva, contato lítico, cerosidade nem atividade da argila. Classes que dependem disso (Neossolo Litólico, Cambissolo, Vertissolo, Nitossolo) precisam das respostas de campo e devem ser confirmadas no perfil.
- Câmeras de celular processam a cor (HDR, saturação). A folha branca corrige a luz e a exposição, mas não a curva de cada câmera; isso é o que a calibração do aparelho mede.
- **Não há modelo treinado com fotos rotuladas.** O modelo que acompanha o app foi treinado com perfis descritos no campo, cuja cor foi lida na carta. O acerto com celular é simulado com o erro publicado das câmeras. O treino com fotos (`SOIL/treinar_modelo.py`) e a validação (`SOIL/avaliar.py`) estão prontos para quando houver um conjunto de fotos com classificação de referência.
- O modelo melhora o conjunto, mas seis classes raras perdem de 2 a 8 pontos na primeira posição (o Planossolo Nátrico vai de 60% para 54%).
- A chuva e a evapotranspiração vêm de um modelo com células de cerca de 55 × 70 km (NASA POWER). Não substituem o pluviômetro nem a medida da umidade na área.
- O geoserviço do CAR às vezes não responde. O laudo diz isso e usa uma janela de 1 km em volta do ponto, que não é o imóvel.

## Próximos passos

| Passo | O que exige | Ganho esperado |
|---|---|---|
| Conjunto de fotos rotuladas (descrição de campo + laboratório) | Campanhas de coleta; 30 ou mais fotos por classe | Treinar e validar o modelo TensorFlow; medir a acurácia real com IC 95% |
| Medir o acerto com fotos reais de celular | Fotografar com o app amostras de perfis já classificados | Trocar o erro simulado da câmera pelo erro medido em campo |
| Análise do perfil com vários horizontes | Fotos de A, B e C do mesmo ponto | Cor por horizonte. A argila de cima e de baixo já entra quando informada |
| Recalibrar o conjunto de 90% para a região | Análises com rótulo confirmado; com α = 0,1 são ao menos 9, e o conjunto fica mais estreito quanto mais houver | Cobertura medida nos solos da própria campanha, no lugar da média do país |
| Covariáveis ambientais (relevo, geologia, clima) na chance da classe | O levantamento automático já traz solos, geologia, relevo e vegetação do ponto para o laudo; falta usá-los na conta e ter cópia offline | Lugar mais fino que a célula de 1° |

## Para desenvolver

| Pasta | Conteúdo |
|---|---|
| [`SOIL/web`](SOIL/web) | O app em HTML e JavaScript, o mesmo do APK e do navegador |
| [`SOIL/geomaker_solo`](SOIL/geomaker_solo) | O motor em Python, usado no Streamlit e na validação |
| [`SOIL/tests`](SOIL/tests) | Testes, com a paridade Python × JavaScript e o app no navegador |
| [`SOIL/provas`](SOIL/provas) | Teoremas em Lean 4 e a conferência com frações exatas |
| [`SOIL/ferramentas`](SOIL/ferramentas) | Build do APK, geração dos dados, montagem do site e [vídeo de demonstração](SOIL/ferramentas/video/README.md) |
| [`docs`](docs) | Especificações, fontes, GIF, vídeo e roteiros |
| [`site`](site) | Página do projeto e página do vídeo |

```bash
cd SOIL
pip install -r requirements-ferramentas.txt
pytest                          # Python, paridade com o JavaScript (requer Node.js) e navegador
node --test tests/js/*.test.js  # módulos do app
```

O [site](https://marceloclaro.github.io/COR-DO-SOLO/) é montado por `SOIL/ferramentas/montar_site.py` e servido do ramo `gh-pages`.

## Como citar

```bibtex
@software{claro_geomaker_solo_2026,
  author  = {Claro, Marcelo},
  title   = {GeoMaker Solo: triagem de solos por imagem segundo os critérios de cor do SiBCS},
  version = {1.8.0},
  year    = {2026},
  url     = {https://github.com/MarceloClaro/COR-DO-SOLO}
}
```

O arquivo [`CITATION.cff`](CITATION.cff) também gera a citação pelo botão **"Cite this repository"** do GitHub.

## Autor

**Prof. Marcelo Claro**
ORCID [0000-0001-8996-2887](https://orcid.org/0000-0001-8996-2887) · WhatsApp [(88) 98158-7145](https://wa.me/5588981587145) · [geomaker.org](https://www.geomaker.org/)

## Referências

- Santos, H. G. et al. *Sistema Brasileiro de Classificação de Solos*. 6. ed. Brasília, DF: Embrapa, 2025.
- Embrapa Solos. *Dados morfológicos e analíticos de solos do Brasil* (BDSolos). Versão 2. Brasília, DF: Redape, 2026. DOI [10.48432/DDBVFO](https://doi.org/10.48432/DDBVFO). Licença Embrapa CC BY-NC 4.0: atribuição e uso não comercial. Este repositório guarda só contagens, médias e quantis.
- Li, S. et al. Using a reference color plate to correct smartphone-derived soil color measurements with different smartphones under different lighting conditions. *Soil Systems*, 9(3), 93, 2025. DOI [10.3390/soilsystems9030093](https://doi.org/10.3390/soilsystems9030093).
- Santos, R. D. et al. *Manual de descrição e coleta de solo no campo*. 7. ed. Viçosa: SBCS, 2015.
- IBGE. *Mapa de Biomas do Brasil*, escala 1:5.000.000. Rio de Janeiro: IBGE, 2004.
- Sharma, G.; Wu, W.; Dalal, E. N. The CIEDE2000 color-difference formula. *Color Research & Application*, 30(1), 2005.
- Torrent, J. et al. Quantitative relationships between soil color and hematite content. *Soil Science*, 136(6), 1983.
- Sousa, D. M. G.; Lobato, E. *Cerrado: correção do solo e adubação*. 2. ed. Brasília: Embrapa, 2004.
- Wilson, E. B. Probable inference, the law of succession, and statistical inference. *JASA*, 22(158), 1927.
- Cohen, J. A coefficient of agreement for nominal scales. *Educational and Psychological Measurement*, 20(1), 1960.
- Rossiter, D. G.; Zeng, R.; Zhang, G.-L. Accounting for taxonomic distance in accuracy assessment of soil class predictions. *Geoderma*, 292, 2017.
- Brus, D. J.; Kempen, B.; Heuvelink, G. B. M. Sampling for validation of digital soil maps. *European Journal of Soil Science*, 62, 2011.
- Angelopoulos, A. N.; Bates, S. Conformal prediction: a gentle introduction. *Foundations and Trends in Machine Learning*, 16, 2023.
- ONR – Operador Nacional do Registro Eletrônico de Imóveis. *Mapa do Registro de Imóveis*: <https://mapa.onr.org.br>.
- IBGE. *Banco de Dados de Informações Ambientais (BDiA)*: <https://bdiaweb.ibge.gov.br>.
- Poggio, L. et al. SoilGrids 2.0: producing soil information for the globe with quantified spatial uncertainty. *SOIL*, 7, 2021.
- Didan, K. *MYD13Q1 MODIS/Aqua Vegetation Indices 16-Day L3 250 m*, v061. NASA LP DAAC, 2021.
- Running, S.; Zhao, M. *MYD17A3HGF MODIS/Aqua Net Primary Production Gap-Filled Yearly L4 500 m*, v061. NASA LP DAAC, 2021.
- Horn, B. K. P. Hill shading and the reflectance map. *Proceedings of the IEEE*, 69(1), 1981.
- Ker, J. C. et al. (ed.). *Pedologia: fundamentos*. Viçosa: SBCS, 2012.

<sub>GeoMaker Solo é um projeto independente, sem vínculo com a Embrapa; segue os critérios publicados no SiBCS. Inclui TensorFlow.js 4.22.0 (Apache 2.0).
O material didático original deste repositório, sobre a cor do solo pela carta de Munsell com IA, está em <a href="docs/ROTEIRO_DE_APRENDIZAGEM.md">docs/ROTEIRO_DE_APRENDIZAGEM.md</a>.</sub>
