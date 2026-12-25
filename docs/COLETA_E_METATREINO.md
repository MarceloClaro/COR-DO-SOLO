# Coleta de campo, banco de pesquisa e metatreino

Cada foto analisada no GeoMaker Solo pode virar um dado de pesquisa. Este documento explica:

- como as análises são guardadas e enviadas;
- que riscos isso traz para a ciência e para a privacidade, e como cada um é mitigado;
- que inovações a combinação de áreas permite;
- como o metatreino deve ser feito.

## Fluxo dos dados

```mermaid
flowchart LR
    A["Análise no app<br/>(amostra ou lote)"] --> B["Registro classificado<br/>classe, ordem, bioma,<br/>confiança, rótulo,<br/>prioridade de laboratório"]
    B --> C["Banco no aparelho<br/>IndexedDB + SQLite"]
    C -->|"consentimento<br/>12 h, com internet"| D["Apps Script<br/>planilha + Drive"]
    C -->|"sem servidor:<br/>notificação 12 h"| E["E-mail com<br/>JSON anexo"]
    C -->|"botão Exportar"| F["JSONL"]
    D --> G["E-mail diário<br/>resumo + CSV + JSONL"]
    D -.->|"opcional"| W["WhatsApp ou Telegram<br/>resumo + CSV"]
    D & E & F & G --> H["preparar_metatreino.py<br/>rótulos confirmados,<br/>blocos, conformal,<br/>fila de laboratório"]
    H --> I["Novo modelo<br/>→ APK"]
    H -->|"fila de laboratório"| J["Coleta dirigida<br/>e análise de laboratório"]
    J --> A
```

Cada registro leva:

| Campo | Conteúdo |
|---|---|
| `id` | SHA-256 de aparelho, foto, data, amostra e arquivo (24 caracteres) |
| `esquema`, `app_versao` | Versões do formato do registro e do app |
| `registro.motor_versao` | Versão do motor de análise |
| `aparelho` | Código pseudônimo da instalação (`ap-` + 16 hexadecimais), sem nome, e-mail ou telefone |
| `origem` | `amostra` ou `lote` |
| `classificacao` | Classe e ordem do SiBCS, bioma do IBGE, confiança, probabilidade e estabilidade no Monte Carlo |
| `rotulo` | Classe e Munsell de referência; `confirmado` só quando a classe é um código válido do SiBCS |
| `prioridade_lab` | Valor de 0 a 1 e nível (alta, média ou baixa) para o laboratório |
| `registro` | Registro de pesquisa completo: SHA-256 da foto, parâmetros, cor, índices, composição, argila dos horizontes A e B, relação textural, conjunto de predição e abstenção, e data UTC |
| `caracteristicas` | As 23 características de cor que a rede MLP do app usa |
| `foto_miniatura` | JPEG de 160 px, só com o consentimento "resultados e foto" |

## Riscos e mitigações

| # | Risco | Evidência | Mitigação no GeoMaker Solo | Situação |
|---|---|---|---|---|
| 1 | **Cada celular registra a cor de um jeito.** Um modelo feito com um aparelho erra nos outros | Yang et al. (2021): os modelos de cinco celulares não serviram uns aos outros | Código do aparelho em cada registro; divisão treino/teste por aparelho; acurácia por aparelho no relatório | Feito |
| 2 | **Luz e balanço de branco** mudam a cor medida | Gómez-Robledo et al. (2013): com luz controlada, o celular já lê a carta Munsell. Yang et al. (2024): a calibração de cor melhora a predição com luz variável. *Soil Systems* (2025): placa de cores de referência corrige celulares e luzes diferentes | Correção pelo papel branco; ruído de câmera no Monte Carlo (σ 1,5 ou 2,5 CIELAB); `balanco_branco` registrado | Feito. Próximo passo: cartão de cores na foto |
| 3 | **Autotreino.** O modelo aprende com as próprias previsões e reforça os erros | Princípio básico de aprendizado supervisionado | Só entram rótulos confirmados (classe de referência de perfil ou laboratório); a previsão nunca vira rótulo | Feito |
| 4 | **Validação otimista.** Solos vizinhos se parecem, e o teste ao acaso mede memória, não generalização | Roberts et al. (2017) | Divisão em blocos: aparelho + célula de 50 km; cada grupo vai inteiro para o treino ou para o teste | Feito |
| 5 | **Repetições** inflam a amostra | — | Duplicatas removidas por `id` e pelo SHA-256 da foto; entre repetidas, fica a que tem rótulo | Feito |
| 6 | **Amostragem de conveniência.** As fotos se concentram onde as pessoas estão | Peiro et al. (2024): revisão de ferramentas de ciência cidadã em solos | Relatório por bioma; fila de laboratório orienta onde coletar | Parcial. Próximo passo: metas de coleta por bioma e classe |
| 7 | **Incerteza mal calibrada.** "90% de confiança" que não acerta 90% | Huang et al. (2025): conformal com Monte Carlo atingiu a cobertura pedida em espectroscopia de solos | Monte Carlo no app; predição conformal (split) no metatreino, com cobertura medida no teste; o laudo mostra o conjunto de predição e se abstém quando ele mistura ordens | Feito. O laudo usa o conjunto conformal quando `dados/conformal.json` está calibrado; antes disso, o do Monte Carlo, com o aviso "não calibrado" |
| 8 | **Laboratório é caro** e não dá para analisar tudo | Settles (2009), aprendizado ativo | Prioridade de laboratório por amostra; `fila_laboratorio.csv` com as mais incertas primeiro | Feito |
| 9 | **Rótulo digitado errado.** A classe de referência é informada pela pessoa | — | Código validado contra as 22 classes do app; acurácia por aparelho revela fontes discrepantes | Parcial. Próximo passo: código da amostra de laboratório e revisão por especialista |
| 10 | **Privacidade (LGPD).** GPS e foto podem identificar uma propriedade | Lei 13.709/2018, art. 7º, I e IV; art. 8º, §§ 4º e 5º; art. 18 | Consentimento específico em três níveis e revogável; nada sai antes da escolha; pseudônimo; código visível em "Sobre" para pedir acesso ou exclusão; miniatura só no nível completo | Feito |
| 11 | **Sem internet no campo** | — | Tudo funciona offline; fila em SQLite; envio só quando há rede (JobScheduler); sem servidor, o envio vai por e-mail | Feito |
| 12 | **Endereço público do servidor** pode receber lixo | — | O servidor confere esquema e tamanho, limita 500 análises por envio e 300 kB por foto, ignora id repetido e usa trava | Feito |
| 13 | **Mudança de versão** mistura dados incompatíveis | — | `esquema`, `app_versao` e `motor_versao` em cada registro | Feito |
| 14 | **Celular adia tarefas** (Doze, economia de bateria) | — | Alarme com janela de 20 min; trabalho persistente; ao abrir o app, o envio atrasado é feito | Feito |

## Inovações metadisciplinares

O projeto junta pedologia, colorimetria, estatística, geografia, ciência de dados, direito e educação. Juntas, essas áreas permitem o que nenhuma delas faz sozinha.

1. **Ciclo fechado entre ciência cidadã e laboratório.** O app aponta as amostras em que está mais inseguro. O laboratório analisa essas primeiro, e o rótulo volta para o treino. Cada análise de laboratório rende mais.
2. **Proveniência completa.** Hash da foto, versões, parâmetros e semente do Monte Carlo permitem refazer qualquer resultado. É um caderno de campo auditável.
3. **Incerteza em duas camadas.** O Monte Carlo mede a sensibilidade da classe ao erro da câmera. O conformal garante a cobertura com dados reais. Juntas, transformam "provável" num número que se pode cobrar.
4. **Validação que respeita o espaço e o aparelho.** O teste mede o que importa no campo: um celular novo, num lugar novo.
5. **Ponte para as bibliotecas espectrais.** As 23 características de cor e a foto calibrada podem ser ligadas a bibliotecas abertas como a OSSL (Safanelli et al., 2025). Gupta et al. (2023) mostram que a câmera do celular, calibrada, se aproxima de um espectrômetro de baixa resolução.
6. **Privacidade desde o projeto.**
   - O consentimento é granular e o dado é mínimo.
   - O código pseudônimo permite exercer os direitos da LGPD sem expor quem coletou.
7. **Sala de aula como rede de coleta.**
   - Estudantes fotografam, conferem o rótulo e acompanham a fila de laboratório.
   - O roteiro de aprendizagem ([ROTEIRO_DE_APRENDIZAGEM.md](ROTEIRO_DE_APRENDIZAGEM.md)) vira projeto de investigação com dados reais.

### Próximos passos sugeridos

| Passo | Por quê |
|---|---|
| Cartão de cores (ColorChecker ou cinza 18%) detectado na foto | Correção por câmera, como em *Soil Systems* (2025) e Yang et al. (2024) |
| Conformal por bioma (Mondrian) | Cobertura garantida em cada bioma, e não só na média |
| Calibração por aparelho quando houver rótulos suficientes | Reduz o efeito da câmera (risco 1) |
| Metas de coleta por bioma × classe | Corrige a amostragem de conveniência (risco 6) |
| Código da amostra de laboratório no rótulo | Rastreia a referência até o laudo do laboratório (risco 9) |

## Como fazer o metatreino

1. Junte os dados: o CSV da planilha, os JSONL dos e-mails diários e os JSONL exportados por quem coletou sem servidor.
2. Rode:

   ```bash
   cd SOIL
   python ferramentas/preparar_metatreino.py planilha.csv email_*.jsonl --saida metatreino
   ```

   Opções:
   - `--bloco-km 50`: lado da célula espacial;
   - `--teste 0.2`: fração das análises no teste;
   - `--alfa 0.1`: erro tolerado no conformal;
   - `--fila 30`: tamanho da fila de laboratório;
   - `--semente 42`: semente do sorteio.
3. Leia `RELATORIO_METATREINO.md`. Ele traz:
   - quantas análises têm rótulo;
   - a acurácia atual com IC de Wilson e kappa, por aparelho e por bioma;
   - a cobertura conformal;
   - a fila de laboratório.
4. Treine só com `divisao = treino` de `metatreino.csv` e avalie só em `teste`. Recalibre o conformal com dados que o novo modelo não viu.
   Copie `metatreino/conformal.json` para `SOIL/dados/`: o laudo passa a mostrar o conjunto conformal calibrado.
5. Leve o modelo e o `conformal.json` ao app e gere o APK:

   ```bash
   python ferramentas/sincronizar_web.py
   bash ferramentas/construir_apk.sh
   ```

## Limites

- Pseudônimo não é anonimato: coordenadas precisas podem identificar uma propriedade. Para divulgar, arredonde ou agregue.
- O consentimento vale para a pesquisa descrita no app. Outro uso pede novo consentimento.
- Com poucos rótulos, as métricas têm intervalos largos e o conformal pode devolver todas as classes. O relatório avisa.
- O app no navegador não envia nada sozinho: lá o banco sai pelo botão Exportar.

## Referências

- Gómez-Robledo, L. et al. (2013). Using the mobile phone as Munsell soil-colour sensor: an experiment under controlled illumination conditions. *Computers and Electronics in Agriculture*, 99, 200–208. doi:10.1016/j.compag.2013.09.006
- Yang, J., Shen, F., Wang, T., Luo, M., Li, N. & Que, S. (2021). Effect of smart phone cameras on color-based prediction of soil organic matter content. *Geoderma*, 402, 115365. doi:10.1016/j.geoderma.2021.115365
- Yang, J. et al. (2024). Effect of colour calibration on the prediction of soil organic matter content based on original soil images obtained from smartphones under different lighting conditions. *Soil and Tillage Research*, 238, 106018.
- Using a reference color plate to correct smartphone-derived soil color measurements with different smartphones under different lighting conditions (2025). *Soil Systems*, 9(3), 93. <https://www.mdpi.com/2571-8789/9/3/93>
- Gupta, S. K., Efrati, B., Amir, O., Francos, N., Sternberg, M. & Ben-Dor, E. (2023). Smartphone-based spectroscopy as a tool to estimate soil attributes for the citizen science concept. *Smart Agricultural Technology*, 5, 100327. doi:10.1016/j.atech.2023.100327
- Safanelli, J. L. et al. (2025). Open Soil Spectral Library (OSSL): building reproducible soil calibration models through open development and community engagement. *PLOS ONE*. doi:10.1371/journal.pone.0296545
- Huang, Y.-C., Padarian, J., Minasny, B. & McBratney, A. B. (2025). Using Monte Carlo conformal prediction to evaluate the uncertainty of deep-learning soil spectral models. *SOIL*, 11, 553–563. doi:10.5194/soil-11-553-2025
- Angelopoulos, A. N. & Bates, S. (2023). Conformal prediction: a gentle introduction. *Foundations and Trends in Machine Learning*, 16(4), 494–591. doi:10.1561/2200000101
- Roberts, D. R. et al. (2017). Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure. *Ecography*, 40, 913–929. doi:10.1111/ecog.02881
- Settles, B. (2009). *Active learning literature survey*. Computer Sciences Technical Report 1648, University of Wisconsin–Madison.
- Peiro, A., Mimmo, T., Sanz, F., Panagos, P., Jones, A. & Breure, T. S. (2024). *A review of existing tools for citizen science research on soil health*. JRC136889, EUR 31880 EN. doi:10.2760/170858
- Brasil. Lei nº 13.709, de 14 de agosto de 2018 (Lei Geral de Proteção de Dados Pessoais).
