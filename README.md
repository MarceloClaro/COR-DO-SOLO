<div align="center">

# GeoMaker Solo

**Triagem de solos por imagem segundo os critérios de cor do SiBCS (Embrapa).**
**Funciona no navegador e no celular sem internet, e foi feito para o campo, a sala de aula e a pesquisa em pedologia.**

[![Site no GitHub Pages](https://img.shields.io/badge/Site-app_%2B_v%C3%ADdeo-A84E1C?logo=github&logoColor=white)](https://marceloclaro.github.io/COR-DO-SOLO/)
[![Abrir no Streamlit](https://static.streamlit.io/badges/streamlit_badge_black_white.svg)](https://geomaker-solo.streamlit.app)
&nbsp;
[![APK Android offline](https://img.shields.io/badge/APK_Android-v1.7.0_offline-3DDC84?logo=android&logoColor=white)](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.7.0.apk)
[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](SOIL/requirements.txt)
[![TensorFlow](https://img.shields.io/badge/TensorFlow-Keras_%7C_TF.js-FF6F00?logo=tensorflow&logoColor=white)](SOIL/treinar_modelo.py)
[![ORCID](https://img.shields.io/badge/ORCID-0000--0001--8996--2887-A6CE39?logo=orcid&logoColor=white)](https://orcid.org/0000-0001-8996-2887)

<img src="docs/demo.gif" alt="Demonstração do GeoMaker Solo 1.3.1: foto da amostra, classe SiBCS com incerteza, laudo em PDF nas normas ABNT, IBGE e Embrapa, app Streamlit com mapa dos biomas, validação em lote e APK offline" width="100%">

<sub>Demonstração em 23 s (versão 1.3.1) · <a href="docs/demo.mp4">vídeo narrado em português (MP4, 5 min, com legendas): cada função do app e a vantagem pedagógica</a> · <a href="docs/roteiro_demo.md">roteiro comentado</a></sub>

**[Abrir o app no navegador](https://marceloclaro.github.io/COR-DO-SOLO/app/)** ·
**[Vídeo para a banca (6 min, narrado)](https://marceloclaro.github.io/COR-DO-SOLO/video/)** ·
**[Versão Streamlit](https://geomaker-solo.streamlit.app)** ·
**[Baixar o APK (1,0 MB)](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.7.0.apk)** ·
**[Documentação técnica](SOIL/README.md)** ·
**[Roteiro de aprendizagem](docs/ROTEIRO_DE_APRENDIZAGEM.md)**

</div>

---

## O que o app entrega

Com uma foto da amostra, o ponto de coleta e o estado de umidade, o GeoMaker Solo devolve:

| Saída | Como é obtida |
|---|---|
| **Cor Munsell** seca e úmida | CIELAB → 404 fichas da carta de solos (renotação oficial), com matiz, valor e croma contínuos |
| **Classe SiBCS mais provável** e alternativas | 18 classes, com o motivo de cada uma: cor úmida, textura, bioma do IBGE, mosqueado e modelo TensorFlow, se houver |
| **Incerteza da classe** | Monte Carlo do erro de cor da câmera (de 100 a 2000 simulações; 1000 no APK): estabilidade com IC 95% de Wilson, entropia, margem entre as duas primeiras classes, faixa Munsell de 90% e sensibilidade às entradas |
| **Conjunto de predição com abstenção** | Classes que cobrem 90%: conformal quando calibrado com dados rotulados, Monte Carlo antes disso (e o laudo avisa). Se o conjunto mistura ordens do SiBCS, o app se abstém e pede perfil ou laboratório |
| **Perfil com dois horizontes** (opcional) | Relação textural B/A com os limites do SiBCS e mudança textural abrupta: separa Argissolo de Latossolo e destaca Planossolo |
| **Composição provável** | Argila, silte, areia, matéria orgânica, pH, V%, CTC e m%, ponderados pelas classes prováveis |
| **Aptidão de 22 culturas** | O menor entre a aptidão do solo e a do clima do bioma |
| **Correção por cultura** | Calagem por saturação por bases (ou pelos dados de laboratório), gessagem, NPK e micronutrientes |
| **Laudo completo em PDF** | Relatório técnico no formato da ABNT (NBR 10719: folha de rosto, resumo, sumário, seções numeradas, citações e referências), tabelas e mapas pelas normas do IBGE e nomenclatura do SiBCS (Embrapa). Traz foto, ponto no mapa dos biomas, cor, classe, índices estatísticos, composição, aptidão e correção por cultura, com o autor e o ORCID em todas as páginas |
| **Mapa do Registro de Imóveis (ONR)** | Coordenadas prontas para colar em [mapa.onr.org.br](https://mapa.onr.org.br) e as camadas a conferir (CAR, APP, SIGEF, TI, UC, embargos, sítios arqueológicos, mineração). Guia completo: [`docs/MAPA_ONR_CAMADAS.md`](docs/MAPA_ONR_CAMADAS.md) |
| **Levantamento automático do ponto** (com internet) | 21 camadas públicas, as mesmas do ONR, consultadas direto nos órgãos: ANM/SIGMINE, SICAR, IBAMA, IBGE BDiA, SoilGrids, MODIS e Terrain Tiles. Também as geociências: bacia hidrográfica e drenagem (Base Hidrográfica Ottocodificada da ANA), anomalia magnética (EMAG2v3, NOAA) e campo magnético principal (IGRF-14, calculado no aparelho), e os índices espectrais do MODIS (NDVI, EVI, SAVI, MSAVI e NBR) na data da coleta. Só as coordenadas e a data da coleta saem do aparelho. Detalhes: [`docs/MAPA_ONR_CAMADAS.md`](docs/MAPA_ONR_CAMADAS.md#6-alternativas-gratuitas-com-consulta-automática) |
| **Mapas no laudo** | Solos do IBGE (com cruzamento com a classe do app), geologia, topográfico com curvas de nível, declive com as classes de relevo do SiBCS, drenagem, vegetação, NDVI e anomalia magnética |
| **Mineralogia e biomassa** | Minerais prováveis (caulinita, gibbsita, hematita, goethita, 2:1) pela cor, classe e rocha; biomassa produzida por ano pela produção primária do MODIS |
| **Registro científico** | Hash SHA-256 da foto, versão do motor, parâmetros e data UTC; exportação CSV e GeoJSON |
| **Laboratório e auditoria** | Resultados de laboratório e produtividade gravados com cada análise (formulário, planilha do lote ou importação da planilha do laboratório), com o histórico de correções. Banco do aparelho exportável em JSON, tabela de variáveis e dicionário em CSV: lacuna fica vazia, nunca 0 |
| **Estatística no aparelho** | Correlações (Spearman, Pearson ou Kendall) com IC 95% e p ajustado, Kruskal-Wallis, componentes principais, I de Moran e semivariograma, e busca de preditores de laboratório e produtividade (regressão ridge e floresta aleatória) validada em blocos espaciais, com importância por permutação e intervalo de predição. Cada cálculo fica gravado com o SHA-256 da tabela usada. Especificação: [`docs/BANCO_E_ESTATISTICA_NO_APP.md`](docs/BANCO_E_ESTATISTICA_NO_APP.md) |
| **Dossiê de triagem para crédito rural** | Aba **Crédito rural**: os requisitos do MCR 2-9 (impedimentos sociais, ambientais e climáticos) com a triagem do ponto, o CAR do ponto com a classe do imóvel, o marco da verificação de supressão e a lista do MMA/INPE, as evidências guardadas só pelo tipo, SHA-256, tamanho e data, o tipo de solo e a classe de AD do ZARC com a janela da tábua de risco do Ceará, a demanda de irrigação com a ET0 da NASA POWER, a viabilidade com cenários, as taxas do Banco Central e a produção do município (IBGE). Perfis de Pronaf, Pronamp, FNE e outros programas; os requisitos do edital ou do banco entram à mão. Exporta o dossiê em JSON e a **minuta** em PDF (ABNT) para o profissional habilitado. **O app organiza e faz triagem: não aprova crédito.** Especificação: [`docs/AGROTERRITORIAL_ESPEC.md`](docs/AGROTERRITORIAL_ESPEC.md) |
| **Banco de pesquisa** | Cada análise fica guardada e classificada no aparelho; com o consentimento da pessoa, segue todo dia às 12 h para a planilha do projeto e alimenta o metatreino |

> [!IMPORTANT]
> É uma **triagem**. Profundidade, estrutura, mineralogia e o contato lítico não aparecem numa foto.
> A classificação definitiva exige a descrição do perfil no campo e a análise de laboratório.
> As doses de corretivos e adubos servem para planejamento.

## Duas formas de usar, um só motor

| | App Streamlit | APK Android |
|---|---|---|
| Onde roda | Navegador: [geomaker-solo.streamlit.app](https://geomaker-solo.streamlit.app) | Celular, **100% offline** (modo avião), ou no navegador em [marceloclaro.github.io/COR-DO-SOLO/app](https://marceloclaro.github.io/COR-DO-SOLO/app/) |
| Para quê | Laudo completo, mapa dos biomas, **lote e validação** para pesquisa | Coleta no campo com câmera e GPS, laudo completo, mapa dos biomas, **lote e validação** |
| Exporta | Laudo, CSV, GeoJSON, relatório de validação (Markdown) | Laudo em PDF, CSV, GeoJSON, relatório de validação em PDF e banco de análises (JSONL) |
| Uso | Livre | Por créditos: cada chave fornecida pelo autor libera 15 análises, e os créditos se acumulam |
| TensorFlow | Keras: treino de MLP e CNN (MobileNetV2) | TensorFlow.js: k-means em CIELAB e MLP treinada |

Os dois usam o mesmo algoritmo, portado para Python e JavaScript. Os testes de paridade conferem que ambos dão **o mesmo resultado**, inclusive na simulação de Monte Carlo, que usa a mesma semente.

---

## Método

```mermaid
flowchart LR
    A["Foto + GPS<br/>umidade, textura<br/>horizonte, profundidade"] --> B["Recorte central<br/>balanço de branco<br/>(papel branco)"]
    B --> C["Máscaras<br/>brilho, fundo, sombra<br/>vegetação, azul"]
    C --> D["k-means<br/>em CIELAB"]
    D --> E["Munsell<br/>404 fichas + IDW"]
    E --> F["Seca ↔ úmida<br/>(SiBCS usa a úmida)"]
    F --> G["Pontuação SiBCS<br/>× textura × bioma IBGE<br/>× mosqueado × modelo TF"]
    G --> H["Monte Carlo<br/>100 a 2000 simulações"]
    H --> I["Classe + incerteza<br/>composição<br/>correção por cultura"]
```

1. **Cor.** A foto é recortada no centro e, se houver papel branco na cena, corrigida por ele. Reflexos, fundo, sombras, vegetação e tons azulados são descartados. As cores restantes são agrupadas por k-means em CIELAB e cada grupo é levado à ficha Munsell mais próxima, com interpolação contínua de matiz, valor e croma.
2. **Umidade.** Os critérios de cor do SiBCS valem para a cor **úmida**: matiz 2,5YR ou mais vermelho é Vermelho; 7,5YR ou mais amarelo é Amarelo. A amostra seca é convertida (fica 1 a 2 unidades de valor mais clara, conforme a textura).
3. **Horizonte.** Os critérios de cor se referem ao **horizonte B diagnóstico**. Se a amostra é do horizonte A, escurecido pela matéria orgânica, o app dá menos peso ao valor e ao croma e avisa o usuário.
4. **Classe.** A compatibilidade de cor de cada classe é combinada com a textura ao tato, a frequência da classe no bioma do ponto (polígonos oficiais do IBGE, 1:5.000.000), os mosqueados (Plintossolos e Gleissolos) e, quando existe, um modelo TensorFlow treinado com fotos rotuladas.
5. **Incerteza.** A cor medida recebe centenas de vezes (100 no Streamlit; 1000 no APK, até 2000) um ruído típico de câmera de celular: σ = 1,5 unidade CIELAB com papel branco e 2,5 sem ele. Saem a **estabilidade** (fração das simulações em que a mesma classe fica em 1º lugar), o intervalo de 90% da probabilidade e a faixa Munsell. Com estabilidade abaixo de 50%, a confiança é rebaixada para "baixa" automaticamente.
6. **Correção.** Calagem por saturação por bases, `NC (t/ha) = T × (V2 − V1) / PRNT × (prof/20)`, com o V2 de cada cultura. A gessagem é `50 × argila` (anuais) ou `75 × argila` (perenes) quando a saturação por alumínio passa de 20%.

Desempenho medido em CPU, com a foto reduzida: 30–50 ms por amostra sem simulação e 50–70 ms com as 100 simulações.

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

## Banco de pesquisa e metatreino

Cada análise, sozinha ou do lote, vira um registro classificado: classe e ordem do SiBCS, bioma, confiança, estabilidade, rótulo de referência (quando existe) e prioridade de laboratório. O registro fica no aparelho (IndexedDB no app e SQLite no Android) e pode ser exportado a qualquer momento.

Na primeira análise o app pergunta se a pessoa quer contribuir com a pesquisa (LGPD, consentimento específico e revogável): **resultados e foto reduzida**, **só resultados** ou **não enviar**. Com consentimento, o APK envia todo dia às 12 h, quando houver internet, os registros novos para uma planilha do Google (Apps Script), que manda ao pesquisador um e-mail diário com CSV e JSONL e, se configurado, um resumo no WhatsApp. Sem servidor configurado, o celular avisa às 12 h e abre o e-mail com o arquivo anexado.

O metatreino usa **só rótulos confirmados** (perfil descrito ou laboratório), nunca a previsão do próprio app. A divisão treino/teste é por blocos de aparelho e de espaço, e a análise sem rótulo mais incerta vai primeiro para o laboratório:

```bash
cd SOIL
python ferramentas/preparar_metatreino.py banco.jsonl planilha.csv --saida metatreino
```

Detalhes, mitigações e referências em [`docs/COLETA_E_METATREINO.md`](docs/COLETA_E_METATREINO.md); instalação do servidor em [`SOIL/servidor/README.md`](SOIL/servidor/README.md).

## Protocolo de campo recomendado

1. **Colete no horizonte B**: barranco, trincheira ou trado, em geral entre 50 e 100 cm. Anote a profundidade.
2. **Fotografe à sombra**, com luz natural difusa, sem flash, com a câmera paralela à amostra.
3. Ponha uma **folha de papel branco** ao lado e marque "Corrigir a cor com o papel branco". Isso reduz o erro de cor e estreita a incerteza.
4. Informe se a amostra está **seca ou úmida**. Para comparar com a carta Munsell, umedeça um torrão e fotografe também.
5. Faça a **textura ao tato** (bolinha e fita). É a informação que mais melhora a classificação.
6. Use o **GPS do celular**. A precisão em metros fica registrada.
7. Confira a classe com a **estabilidade**. Abaixo de 60%, trate o resultado como hipótese e priorize aquele ponto para o laboratório.

## Começo rápido

**Site (GitHub Pages):** <https://marceloclaro.github.io/COR-DO-SOLO/>. Inclui o app offline em [`/app`](https://marceloclaro.github.io/COR-DO-SOLO/app/) e o vídeo de apresentação em [`/video`](https://marceloclaro.github.io/COR-DO-SOLO/video/), com roteiro, comparação de métodos, alinhamento à BNCC e próximos passos. A publicação é automática, pelo workflow `.github/workflows/pages.yml`.

**App Streamlit:** <https://geomaker-solo.streamlit.app>

**Rodar localmente:**

```bash
git clone https://github.com/MarceloClaro/COR-DO-SOLO.git
cd COR-DO-SOLO/SOIL
pip install -r requirements.txt
streamlit run app_streamlit.py
```

**Publicar no Streamlit Community Cloud:** em [share.streamlit.io](https://share.streamlit.io/deploy?repository=MarceloClaro/COR-DO-SOLO&branch=master&mainModule=SOIL/app_streamlit.py), escolha o arquivo principal `SOIL/app_streamlit.py`, Python 3.12 e o subdomínio `geomaker-solo`.

**Celular:** baixe o [APK](https://github.com/MarceloClaro/COR-DO-SOLO/raw/master/SOIL/dist/geomaker-solo-v1.7.0.apk), abra o arquivo e permita "instalar apps desconhecidos". Requer Android 7.0 ou mais novo. A versão 1.4.0 trouxe as condições meteorológicas na coleta no laudo (satélite GOES-19, chuva e avisos do INMET, seca da ANA), com auditoria e aprovação do engenheiro; a 1.5.0 obtém a chuva medida sem token, pelo arquivo de dados históricos do INMET, e mostra à parte a estimativa de modelo da NASA POWER, e guarda tudo o que baixa e calcula num banco do aparelho, exportável para auditoria e estatística; a 1.6.0 traz as geociências do ponto (bacia e drenagem da ANA, anomalia e campo magnético, índices espectrais do MODIS), os resultados de laboratório gravados com cada análise e a aba Estatística, com correlações e busca de preditores validada em blocos espaciais, calculadas no aparelho; a 1.7.0 traz a aba Crédito rural, que organiza o dossiê de triagem (requisitos do MCR 2-9, CAR do ponto, evidências pelo SHA-256, ZARC, irrigação e viabilidade) e gera a minuta em PDF para o profissional habilitado, sem aprovar crédito. Instale por cima da anterior, sem desinstalar, que as análises e os créditos ficam guardados.

**Testes** (inclui a paridade Python × JavaScript, que requer Node.js):

```bash
cd SOIL && pip install -r requirements-ferramentas.txt && pytest
```

## Limitações conhecidas

- Uma foto não mostra estrutura, profundidade efetiva, contato lítico, cerosidade nem atividade da argila. Classes que dependem disso (Neossolo Litólico, Cambissolo, Vertissolo, Nitossolo) aparecem com base no bioma e na cor e devem ser confirmadas no perfil.
- Câmeras de celular processam a cor (HDR, saturação). O papel branco corrige o balanço de branco, mas não a curva de cada câmera.
- **Ainda não há um modelo treinado com fotos rotuladas**. A classificação usa o motor de regras do SiBCS. O treino (`SOIL/treinar_modelo.py`) e a validação (`SOIL/avaliar.py`) estão prontos para quando houver um conjunto de amostras com classificação de referência.

## Próximos passos

| Passo | O que exige | Ganho esperado |
|---|---|---|
| Conjunto de fotos rotuladas (descrição de campo + laboratório) | Campanhas de coleta; 30 ou mais fotos por classe | Treinar e validar o modelo TensorFlow; medir a acurácia real com IC 95% |
| Calibração colorimétrica com cartão de cores (ColorChecker ou cartão cinza) | Cartão de referência na foto | Matriz de correção por câmera; ΔE2000 menor e incerteza mais estreita |
| Análise do perfil com vários horizontes | Fotos de A, B e C do mesmo ponto | Cor por horizonte. A relação textural B/A já entra quando se informa a argila dos dois horizontes |
| Calibrar o conjunto conformal | Análises com rótulo confirmado; com α = 0,1 são ao menos 9, e o conjunto fica mais estreito quanto mais houver | Cobertura de 90% garantida, em vez da estimativa do Monte Carlo |
| Covariáveis ambientais (relevo, geologia, clima) como prior da classe | O levantamento automático já traz solos, geologia, relevo e vegetação do ponto para o laudo; falta usá-los na pontuação e ter cópia offline | Prior espacial mais fino que o bioma |

## Como citar

```bibtex
@software{claro_geomaker_solo_2026,
  author  = {Claro, Marcelo},
  title   = {GeoMaker Solo: triagem de solos por imagem segundo os critérios de cor do SiBCS},
  version = {1.7.0},
  year    = {2026},
  url     = {https://github.com/MarceloClaro/COR-DO-SOLO}
}
```

O arquivo [`CITATION.cff`](CITATION.cff) também gera a citação pelo botão **"Cite this repository"** do GitHub.

## Autor

**Prof. Marcelo Claro**
ORCID [0000-0001-8996-2887](https://orcid.org/0000-0001-8996-2887) · WhatsApp [(88) 98158-7145](https://wa.me/5588981587145) · [geomaker.org](https://www.geomaker.org/)

## Referências

- Embrapa. *Sistema Brasileiro de Classificação de Solos*. 5. ed. Brasília: Embrapa, 2018.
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
- Running, S.; Zhao, M. *MOD17A3HGF MODIS/Terra Net Primary Production Gap-Filled Yearly L4 500 m*, v061. NASA LP DAAC, 2021.
- Horn, B. K. P. Hill shading and the reflectance map. *Proceedings of the IEEE*, 69(1), 1981.
- Ker, J. C. et al. (ed.). *Pedologia: fundamentos*. Viçosa: SBCS, 2012.

<sub>GeoMaker Solo é um projeto independente, sem vínculo com a Embrapa; segue os critérios publicados no SiBCS. Inclui TensorFlow.js 4.22.0 (Apache 2.0).
O material didático original deste repositório, sobre a cor do solo pela carta de Munsell com IA, está em <a href="docs/ROTEIRO_DE_APRENDIZAGEM.md">docs/ROTEIRO_DE_APRENDIZAGEM.md</a>.</sub>
