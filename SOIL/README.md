# GeoMaker Solo

Triagem de solos por foto segundo os critérios de cor do **Sistema Brasileiro de Classificação de Solos (SiBCS, Embrapa)**.
Envie a foto da amostra, informe onde ela foi coletada e se está úmida ou seca. O app retorna:

- a cor Munsell da amostra, úmida e seca;
- a classe de solo mais provável, com as alternativas e os motivos de cada uma;
- a incerteza da classe (Monte Carlo): estabilidade, intervalo da probabilidade e faixa Munsell;
- a composição provável: argila, silte, areia, matéria orgânica, pH, V%, CTC e m%;
- a aptidão de 22 culturas para aquele solo e bioma;
- a correção para cada cultura: calagem, gessagem, NPK, micronutrientes e manejo.

**Autor:** Prof. Marcelo Claro
**ORCID:** [0000-0001-8996-2887](https://orcid.org/0000-0001-8996-2887)
**WhatsApp:** [(88) 98158-7145](https://wa.me/5588981587145)
**Site:** <https://www.geomaker.org/>

Há duas formas de usar, com o mesmo motor de análise:

| | App Android offline (APK) | App Streamlit |
|---|---|---|
| Onde roda | No celular, **sem internet** | Computador ou servidor (Streamlit Cloud) |
| Arquivo | `dist/geomaker-solo-v1.1.0.apk` | `app_streamlit.py` · online em <https://geomaker-solo.streamlit.app> |
| TensorFlow | TensorFlow.js (agrupamento de cores e modelo MLP treinado) | TensorFlow/Keras (treino, MLP e CNN MobileNetV2) |
| Foto | Câmera ou galeria; GPS do celular | Upload ou webcam; **lote de fotos com validação** |

> É uma **triagem**. Classes como Neossolo Litólico, Cambissolo e Vertissolo dependem de profundidade, estrutura e mineralogia, que uma foto não mostra.
> A classificação definitiva exige a descrição do perfil no campo e a análise de laboratório. As doses de corretivos e adubos servem para planejamento.

---

## Instalar o APK no celular

1. Copie `dist/geomaker-solo-v1.1.0.apk` para o celular. Pode baixar do GitHub, enviar pelo WhatsApp ou por cabo USB.
2. Abra o arquivo. Se o Android pedir, permita **"instalar apps desconhecidos"** para o app que abriu o arquivo (Arquivos, Chrome, WhatsApp…).
3. O Play Protect pode avisar que o app é de desenvolvedor desconhecido. Toque em **Mais detalhes → Instalar mesmo assim**.
4. Abra o **GeoMaker Solo**. Ele funciona sem internet: a foto, o GPS, a análise e o histórico ficam no aparelho.

Requer Android 7.0 ou mais novo. O pacote é `org.geomaker.solo` (cerca de 0,6 MB).

### Como fotografar
- Use luz natural difusa, sem sombra e sem flash. Deixe a amostra ocupar o centro da foto.
- Coloque um **papel branco** ao lado da amostra e marque "Corrigir a cor com o papel branco". Depois toque no papel na foto. Isso corrige a cor da luz.
- Informe se a amostra está **seca ou úmida**. O SiBCS usa a cor **úmida**, e o app converte uma na outra.
- A **textura ao tato** é opcional, mas melhora muito o resultado: Arenosa, Média, Argilosa ou Muito argilosa.
- Informe o **horizonte** da amostra. Os critérios de cor do SiBCS valem para o horizonte B (em geral entre 50 e 100 cm).
  Com amostra do horizonte A, escurecido pela matéria orgânica, o app dá menos peso à cor e avisa.
- Se tiver **análise de laboratório**, preencha pH, V%, CTC, argila e m%. A calagem passa a usar os valores reais.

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
- **Incerteza por Monte Carlo.** São 100 simulações do erro de cor da câmera, com semente fixa e resultado reproduzível: σ = 1,5 unidade CIELAB com papel branco e 2,5 sem ele.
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

---

## Como a análise funciona

1. **Pré-processamento.** A foto é recortada no centro e opcionalmente corrigida pelo papel branco.
   O app descarta reflexos, fundo branco ou cinza claro, sombras, vegetação e tons azulados.
2. **Cores.** As cores do solo são agrupadas por k-means em CIELAB (TensorFlow.js no APK).
   Cada grupo é convertido em notação Munsell. São 404 fichas da carta de solos, calculadas com os dados oficiais de renotação Munsell, com matiz, valor e croma contínuos.
3. **Úmido ↔ seco.** A cor é convertida para o estado úmido, que é a referência dos critérios de cor do SiBCS: matiz 2,5YR ou mais vermelho = Vermelho; 7,5YR ou mais amarelo = Amarelo.
   A amostra seca fica 1 a 2 unidades de valor mais clara.
4. **Classe provável.** O app combina:
   - a compatibilidade da cor úmida com 18 classes do SiBCS;
   - a textura ao tato;
   - a frequência da classe no bioma do ponto. O bioma vem dos **limites oficiais do IBGE (1:5.000.000)**, não de retângulos de coordenadas;
   - os mosqueados, que indicam Plintossolos e Gleissolos;
   - o horizonte coletado: no horizonte A a tolerância de valor e croma é maior;
   - quando existe, um **modelo TensorFlow treinado**.

   A incerteza vem de 100 repetições dessa etapa com ruído de câmera na cor medida (Monte Carlo).
5. **Composição.** São as faixas típicas das classes mais prováveis, ponderadas pela probabilidade. A textura informada substitui a argila estimada.
   O índice de avermelhamento (Torrent) indica hematita × goethita.
6. **Culturas.** A aptidão de cada cultura é o menor entre dois níveis:
   - o do solo: drenagem, profundidade, textura, fertilidade e restrições;
   - o do clima do bioma.
7. **Correção.**
   - Calagem pelo método da **saturação por bases**: `NC (t/ha) = T × (V2 − V1) / PRNT × (prof/20)`, com o V2 de cada cultura.
   - Gessagem por `50 × argila` (anuais) ou `75 × argila` (perenes), em kg/ha, quando a saturação por Al passa de 20%.
   - NPK e micronutrientes em faixas de referência.

### Problemas da versão anterior que foram corrigidos

| Antes | Agora |
|---|---|
| "TensorFlow" gerava uma pontuação de textura que não vinha de modelo treinado | Modelo de verdade, treinado com `treinar_modelo.py` e usado no app e no APK. Sem modelo, o app diz isso e usa o motor de regras |
| Conversão de cor HLS → Munsell aproximada | CIELAB → carta Munsell de solos (renotação oficial), com interpolação |
| Umidade aplicada ao contrário (critérios avaliados na cor seca) | Critérios do SiBCS avaliados na cor **úmida**, com conversão úmido ↔ seco por textura |
| Bioma estimado por retângulos de latitude/longitude | Polígonos oficiais do IBGE, com o bioma mais próximo para pontos no litoral |
| Fundo branco, sombras e plantas entravam na cor | Máscara descarta brilho, fundo, sombra, vegetação e azul |
| Resultado sumia ao mexer em qualquer controle do Streamlit | Resultado guardado em `st.session_state` |
| Dependia de internet (logo externo, mapas online) | Tudo local; o APK funciona em modo avião |
| Regra de calagem sem base | Método da saturação por bases, usando os dados de laboratório quando existem |
| Recomendava culturas sem considerar o clima | Aptidão = mínimo entre solo e clima do bioma |

---

## Treinar o modelo TensorFlow

Sem fotos rotuladas não existe modelo confiável, por isso **nenhum modelo treinado acompanha o projeto**.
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
├── dados/                   Fichas Munsell, classes do SiBCS, culturas, biomas do IBGE, autor
├── modelo/                  Modelos treinados (vazio até treinar)
├── ferramentas/             Geração de dados, ícones, sincronização web, build do APK e GIF de demonstração
├── tests/                   Testes (inclui paridade Python × JavaScript)
└── dist/                    APK pronto para instalar
```

## Testes

```bash
pip install -r requirements-ferramentas.txt
pytest
```

Os testes conferem:
- a carta Munsell;
- os biomas de 8 cidades;
- as classificações típicas;
- a máscara de fundo;
- as fórmulas de calagem e gessagem;
- a simulação de Monte Carlo: gerador reproduzível, estabilidade e efeito do horizonte A;
- as métricas de pesquisa: CIEDE2000 com os valores de referência de Sharma et al. (2005), Wilson, kappa, leitura de notações Munsell, CSV, GeoJSON e lote de ponta a ponta;
- que o motor JavaScript do APK dá o **mesmo resultado** do motor Python, inclusive na incerteza. Requer Node.js.

## Referências

- Embrapa. *Sistema Brasileiro de Classificação de Solos*, 5ª ed., 2018.
- Santos, R. D. et al. *Manual de descrição e coleta de solo no campo*, 7ª ed. SBCS, 2015.
- IBGE. *Biomas do Brasil*, 1:5.000.000.
- Munsell renotation data (via `colour-science`).
- Torrent, J. et al. Quantitative relationships between soil color and hematite content. *Soil Science*, 1983.
- Sharma, G.; Wu, W.; Dalal, E. N. The CIEDE2000 color-difference formula. *Color Research & Application*, 2005.
- Sousa, D. M. G.; Lobato, E. *Cerrado: correção do solo e adubação*. Embrapa, 2004.

Bibliotecas incluídas: TensorFlow.js 4.22.0 (Apache 2.0).
GeoMaker Solo é um projeto independente e não tem vínculo com a Embrapa; segue os critérios publicados no SiBCS.
