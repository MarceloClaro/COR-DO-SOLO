# Especificação: triagem para crédito rural (GeoMaker Solo 1.7.0)

Esta especificação leva ao app a extensão GeoAgroTerritorial do SDD GeoMaker Solo 2.0 (seções 21 a 30, do autor) e o protótipo `geoagro.py`. O app passa a montar um **dossiê de triagem**: o checklist das normas do crédito rural, a triagem territorial do ponto, as calculadoras de solo (ZARC), água e viabilidade, e uma minuta em PDF. As normas usadas e a data em que foram conferidas estão em [AGROTERRITORIAL_FONTES.md](AGROTERRITORIAL_FONTES.md).

Os módulos são `SOIL/web/agro.js` (`GeoAgro`), puro (sem rede, relógio nem tela), e o gêmeo `SOIL/geomaker_solo/agro.py`. O registro de normas e perfis fica em `SOIL/dados/agro.json`. Os testes ficam em `SOIL/tests/js/agro.test.js` e em `SOIL/tests/test_agro.py`, que também confere a paridade entre Python e JavaScript (`SOIL/tests/agro_paridade.js`). Os dados dos testes são sintéticos, exceto a tabela oficial de água disponível do MAPA (seção 4.5).

## 1. Regras que valem para tudo

1. **O app não aprova crédito.** Quem decide é o agente financeiro, e o parecer é do profissional habilitado. Nenhuma saída diz que o crédito foi aprovado. O melhor resultado possível é "apto para encaminhamento à revisão".
2. **Quatro eixos separados.** A documentação do proponente, a conformidade com as normas, a aptidão física e produtiva e a capacidade de pagamento são avaliadas cada uma no seu lugar. Um resultado bom em um eixo não compensa um impedimento em outro.
3. **Interseção no mapa é triagem.** Uma camada encontrada no ponto é indício a revisar, não decisão jurídica. A triagem automática só produz quatro estados: indício a revisar, conflito, fonte indisponível ou pendente. Ela nunca marca um requisito como atendido. Só a pessoa que usa o app marca "atendido", e só com evidência.
4. **Falta de dado não é ausência de impedimento.** Camada que não respondeu, consulta vencida e cobertura parcial nunca viram "sem impedimento".
5. **Ponto não é perímetro.** Nesta versão, as camadas são consultadas no ponto da amostra: o CAR e os embargos exatamente no ponto, e terras indígenas, territórios quilombolas e unidades de conservação num raio de 10 km. O impedimento trata do imóvel inteiro. Por isso, "nada encontrado no ponto" vira pendência com essa explicação, nunca "atendido".
6. **Regras determinísticas, versionadas e com cláusula.** Cada requisito tem a norma, o item, o resumo e a vigência. Nenhum modelo de aprendizado de máquina nem de linguagem participa da avaliação. Requisito sem cláusula fica em rascunho.
7. **Sem dado pessoal.** O dossiê não guarda nome, CPF, CNPJ nem o nome do arquivo anexado. De cada evidência ficam o tipo, o SHA-256, o tamanho e a data. Os campos de texto avisam para não escrever nome, CPF ou CNPJ. Consultas que exigem CPF ou CNPJ (o cadastro de empregadores, por exemplo) são feitas fora do app, e o resultado entra como evidência.
8. **Sem conserto silencioso.** Granulometria que não fecha 100% não é renormalizada. A classe do ZARC só sai com a fórmula e os dados que a instrução normativa pede. Valor ausente fica ausente.
9. **Minuta.** O documento gerado pelo app é sempre uma minuta. Quando a pessoa anexa um parecer assinado, o dossiê registra a revisão, mas o app não confere a assinatura e diz isso.

## 2. Inventário do que o app já tem (ENG-01)

O SDD pede, antes de tudo, o inventário do app existente. A tabela liga os requisitos do SDD ao que já existe e diz o que entra nesta versão.

| Requisito do SDD | O que já existe (versão) | Na 1.7.0 |
|---|---|---|
| REQ-GEO-01: posição com data, método e precisão | Coordenadas do GPS ou do EXIF da foto, hora com a origem (1.4.0) | Reuso: o dossiê usa o ponto da amostra |
| REQ-CON-01/02: fontes com proveniência e falhas registradas | `territorio.js`, `meteorologia.js` e `geociencias.js`, em que cada consulta tem situação, fonte e data (1.2.0 a 1.6.0) | Reuso |
| REQ-OFF-01: tudo guardado no aparelho | IndexedDB `geomaker_solo` v3 com seis lojas (1.6.0) | Loja nova `dossies` (v4) |
| REQ-AUD-01: hash, trilha e manifesto | Exportação de auditoria com SHA-256 no nome do arquivo (1.6.0) | O dossiê entra na exportação. Evidências identificadas por SHA-256 |
| REQ-SOIL-01: laboratório | Valores de laboratório por amostra (pH, V%, CTC, argila, m%, MO, P, K e produtividade) com histórico (1.6.0) | A calculadora do ZARC aproveita a argila e pede areia, silte e método |
| REQ-RAS-01/02: índices orbitais com máscara | MOD13Q1 (250 m): NDVI do produto e recalculado das bandas, máscara de confiabilidade, composições descartadas contadas, denominador nulo vira ausente (1.6.0) | Reuso. O caso A07 já é coberto por `tests/js/geociencias.test.js` |
| REQ-MET-01 a 03: chuva, avisos e seca | `meteorologia.js` (1.4.0 e 1.5.0) | Reuso (o laudo da amostra) |
| REQ-STAT, REQ-SPA, REQ-ML: estatística e preditores | `estatistica.js` e `preditores.js`, com validação cruzada espacial (1.6.0) | Fora do motor de crédito (regra 6) |
| REQ-REP-01/02: laudo | Laudo ABNT da amostra em PDF (`relatorio.js`) | Novo documento: minuta do dossiê |
| AG-01: normas versionadas, perfil não revisado não conclui | — | **Novo** (seções 5 e 6) |
| AG-02: perímetro e área sem dupla contagem | — | Adiado (seção 3) |
| AG-03: ausência de dado ≠ ausência de sobreposição | Situação `falhou` em cada camada (1.2.0) | **Novo**: triagem (seção 4.9) |
| AG-04: CAR × SIGEF | Camadas CAR e SIGEF no ponto (1.2.0) | Parcial: vários CAR no mesmo ponto viram conflito. A comparação de perímetros fica adiada |
| AG-05: regras do MCR por escopo, vigência e exceções | — | **Novo**: MCR 2-9 e calendário da supressão |
| AG-06: camadas oficiais com snapshot | Levantamento territorial guardado por ponto (1.6.0) | O dossiê copia o levantamento com a data |
| AG-07: índices com máscara e fração válida | Ver REQ-RAS | Reuso |
| AG-08: laboratório com método e QA | Parcial (valores sem método) | **Novo**: granulometria com método e fechamento |
| AG-09: solo e portaria do ZARC | — | **Novo, parcial**: tipo (IN 2/2021) e classe de AD (IN 1/2022). A escolha da portaria fica com quem faz o projeto |
| AG-10: balanço hídrico mensal | Chuva observada e estimada (1.5.0) | **Novo**: demanda de irrigação mensal |
| AG-11: aptidão por cultura | — | Adiado (exige referência técnica por cultura) |
| AG-12: VPL, DSCR e cenários | — | **Novo** |
| AG-13: matriz do edital com cláusula | — | **Novo**: requisitos do edital cadastrados pela pessoa |
| AG-14: laudo mestre | — | **Novo, parcial**: minuta do dossiê com as seções que o app consegue preencher. As outras aparecem como não elaboradas |
| AG-15: nada de aprovação automática | — | **Novo**: testes |
| AG-16: ML nunca decide crédito | — | Atendido por construção (regra 6) |
| AG-17: privacidade, segregação e cópia de segurança | App local, de uma pessoa, sem servidor | O dossiê não tem dado pessoal (regra 7). A cópia de segurança é a exportação de auditoria |
| AG-18: formato da instituição | — | Adiado. O app exporta JSON e PDF |

## 3. O que entra na 1.7.0 e o que fica para depois

**Entra:** o registro de normas e perfis, o motor de avaliação, a triagem territorial do ponto, o calendário da supressão, as calculadoras (granulometria e ZARC, irrigação, viabilidade), a aba "Crédito rural", a loja `dossies` com exportação e a minuta em PDF.

**Fica para depois, com o motivo:**

- **Perímetro do imóvel e áreas de sobreposição (A02, AG-02).** Isso exige importar KML, GeoJSON ou Shapefile, validar o polígono, calcular área geodésica e fazer recorte e união de polígonos no aparelho. É a próxima etapa (S2 do SDD). As quatro funções de território do protótipo (`territory`) e os seus testes entram junto.
- **CAR × SIGEF por perímetro (A04).** Depende do item anterior.
- **Tabela de módulos fiscais.** A consulta oficial do INCRA tem captcha e não é automatizada. Os módulos fiscais vêm do CAR do ponto ou são digitados.
- **Lista do MMA e cadastro de florestas públicas (CNFP).** A pessoa consulta e anexa o resultado. O app não baixa nem cruza essas listas.
- **Portarias do ZARC por cultura e município (A09 completo) e aptidão por cultura (A11).** Exigem tabelas oficiais por cultura e safra.
- **Perfis FNE, PNCF, Proirriga, RenovAgro, Inovagro e editais de OSC.** Aparecem como "perfil não carregado". A pessoa cadastra os requisitos do edital, cada um com a cláusula.
- **Formato de cada instituição (A18).**
- **Cálculo das exceções de embargo (MCR 2-9-11 a 13).** Ficam listadas para quem revisa.

## 4. Módulo GeoAgro

Os nomes das funções seguem o estilo de cada linguagem (`zarcTipoSolo` no JavaScript, `zarc_tipo_solo` no Python). As chaves dos resultados são as mesmas nos dois. Entrada inválida (número não finito, fora da faixa, lista vazia) gera erro (`Error` no JavaScript, `ValueError` no Python). Dado que falta ou não fecha não é erro: sai um resultado nulo com o motivo.

### 4.1 Estados

Por requisito, os sete estados do SDD:

| Estado | Rótulo na tela |
|---|---|
| `ATENDIDO_DOCUMENTADO` | atendido (documentado) |
| `PENDENTE` | pendente |
| `NAO_ATENDIDO` | não atendido |
| `INDICIO_REVISAR` | indício: revisar |
| `NAO_APLICAVEL_JUSTIFICADO` | não se aplica (justificado) |
| `FONTE_INDISPONIVEL` | fonte indisponível |
| `CONFLITO` | conflito |

Do dossiê inteiro:

| Situação | Quando |
|---|---|
| `DOSSIE_EM_PREPARACAO` | Sem requisitos (perfil não carregado e nenhum requisito do edital), ou nada registrado ainda: nenhuma evidência e nenhum estado marcado pela pessoa |
| `PENDENCIAS_PARA_ANALISE` | Algum requisito pendente, ou o perfil não foi revisado por quem usa o app |
| `APTO_PARA_ENCAMINHAMENTO_A_REVISAO` | Todos os requisitos aceitos e o perfil revisado. Não é aprovação |
| `ESTUDO_LIVRE` | Perfil de estudo: só as calculadoras, sem avaliação de elegibilidade |

Relatório: `MINUTA`, ou `REVISAO_REGISTRADA` quando o dossiê está apto e tem um parecer assinado anexado (assinatura não conferida pelo app).

### 4.2 Calendário da verificação de supressão (MCR 2-9-17 e 17-A)

`supressao(data_operacao, modulos_fiscais, opcoes)`, com `opcoes = { coletivo, escopo }`.

- `data_operacao` no formato AAAA-MM-DD. `modulos_fiscais` finito e maior que zero. `coletivo` booleano (padrão falso). `escopo` é `controlados`, `direcionados`, `outros` ou nulo.
- `inicio`: 03/01/2028 se o CAR é coletivo ou se o imóvel tem até 4 módulos fiscais; 01/07/2027 se tem mais de 4 e até 15; 04/01/2027 se tem mais de 15.
- `faixa`: `coletivo`, `ate_4`, `4_a_15` ou `acima_15`.
- `situacao`: `ESCOPO_REVISAR` quando o escopo não é `controlados` nem `direcionados`. Senão, `MARCO_ATINGIDO_REVISAR` se a data da operação é igual ou posterior ao início, e `MARCO_FUTURO_REVISAR` se é anterior.
- Devolve também `base` (o item do MCR) e uma `nota`: o marco não autoriza supressão, não é anistia e não dispensa os demais controles.

Casos do protótipo: 4 MF → 2028-01-03; 4,01 → 2027-07-01; 15 → 2027-07-01; 15,01 → 2027-01-04; 20 MF coletivo → 2028-01-03. Com 16 MF e recursos controlados: 03/01/2027 → marco futuro; 04/01/2027 → marco atingido; sem escopo → escopo a revisar.

### 4.3 Granulometria

`granulometria(areia, silte, argila, opcoes)`, em %, com `opcoes = { tolerancia (padrão 1 ponto percentual), metodo }`.

- Cada fração entre 0 e 100. A tolerância vai de 0 a 100.
- `soma`. `fechamento` é `FECHAMENTO_OK` quando |soma − 100| ≤ tolerância + 1e-9, e `REVISAR_FECHAMENTO` quando não. A folga de 1e-9 evita o falso alarme do ponto flutuante: 0,1 + 64,1 + 35,8 dá 99,99999999999999 no computador.
- `metodo`: `INFORMADO` ou `PENDENTE` (vazio ou ausente).
- `situacao`: `REVISAR_FECHAMENTO`, `PENDENTE_METODO` ou `OK`, nessa ordem de prioridade.

Casos: 50/30/20 fecha; 50/30/10 não fecha; −1 é erro; sem método fica pendente (A08); 0,1/64,1/35,8 fecha mesmo com tolerância zero.

### 4.4 Tipo de solo do ZARC (IN SPA/MAPA 2/2021)

`zarcTipoSolo(areia, argila)`, em %. O valor de `delta` é areia − argila.

| Condição | Tipo |
|---|---|
| argila < 10 | nulo ("a IN 2/2021 não classifica argila abaixo de 10%") |
| 10 ≤ argila < 15 | 1 |
| 15 ≤ argila < 35 e delta ≥ 50 | 1 |
| 15 ≤ argila < 35 e delta < 50 | 2 |
| argila ≥ 35 | 3 |

Areia + argila acima de 100% é erro.

### 4.5 Água disponível do ZARC (IN SPA/MAPA 1/2022)

`zarcAD(areia, silte, argila)`, em %.

- A soma precisa ser 100 (tolerância de 1e-9), como na calculadora oficial do MAPA. Se não for, `ad` e `classe` ficam nulos, com o motivo. O app não renormaliza.
- AD = {[1 + 0,3591 × (−0,02128887·AT − 0,01005814·SIL − 0,01901894·ARG + 0,0001171219·AT·SIL + 0,0002073924·AT·ARG + 0,00006118707·SIL·ARG − 0,000006373789·AT·SIL·ARG)]^2,78474} × 10, em mm/cm.
- Arredondamento a 2 casas, com meio para cima (⌊100·x + 0,5⌋ / 100), como o ARRED do Excel para valores positivos.
- Classe pelo valor arredondado: AD0 abaixo de 0,34 (não classificado para fins de risco climático), AD1 a partir de 0,34, AD2 a partir de 0,46, AD3 a partir de 0,61, AD4 a partir de 0,80, AD5 a partir de 1,06 e AD6 a partir de 1,40.
- Se a base da potência não for positiva, `ad` fica nulo ("fora do domínio da equação").

**Oráculo:** a planilha "AD PREDITOS" da calculadora oficial (`ClculodeAD_s2.xlsx`, SHA-256 na lista de fontes) traz as 5.151 combinações inteiras de areia, silte e argila que somam 100, com a AD e a classe calculadas pelo próprio Excel. `SOIL/ferramentas/gerar_fixtures_agro.py` extrai essa tabela para `SOIL/tests/agro/zarc_ad_mapa.json`, e o teste exige igualdade exata nas 5.151 linhas.

`zarcSolo(areia, silte, argila, opcoes)` junta as três funções anteriores, com `opcoes = { tolerancia, metodo, profundidade_cm: [topo, base] }`:

- Se a granulometria não fecha, tipo e AD ficam nulos.
- O tipo sai quando fecha dentro da tolerância. A AD sai só quando a soma é exatamente 100.
- `alertas` (não bloqueiam): método não informado; profundidade não informada; profundidade diferente de 0–50 cm para o tipo e de 0–40 cm para a AD.
- O app não diz qual dos dois a portaria da cultura usa.

### 4.6 Demanda de irrigação

`irrigacao({ area_ha, et0_mm, kc, chuva_efetiva_mm, eficiencia, contribuicao_solo_mm })`:

- ETc = Kc × ET0. Lâmina líquida = max(0, ETc − chuva efetiva − contribuição do solo). Lâmina bruta = líquida / eficiência. Volume (m³) = lâmina bruta (mm) × área (ha) × 10.
- Área maior que zero. Eficiência acima de 0 e até 1. As demais entradas maiores ou iguais a zero. A contribuição do solo é 0 quando não informada.
- Casos: 100 mm, Kc 1, 2 ha, eficiência 0,8 → 2.500 m³ (A10); com 110 mm de chuva efetiva → 0; eficiência 0 → erro.

`irrigacaoMensal(area_ha, eficiencia, meses)`, em que cada mês traz `{ mes, et0_mm, kc, chuva_efetiva_mm, contribuicao_solo_mm }`. Devolve o resultado de cada mês, o total e o mês de pico. A nota lembra que demanda não comprova água disponível nem outorga, e que o total do ano não garante o mês crítico.

### 4.7 Viabilidade

- `vpl(fluxos, taxa)` = Σ FC_t / (1 + taxa)^t, com t a partir de 0. Taxa maior que −1. Fluxo zero vale zero e não entra na conta: assim não vira 0/0 quando o fator de desconto se anula numericamente (taxa perto de −100% com muitos períodos). Caso: [−1000, 600, 600] a 10% → 41,3223140495867 (A12).
- `tir(fluxos)`: só com exatamente uma troca de sinal (ignorando zeros), por bisseção. Sem troca de sinal: nula, motivo `sem_troca_de_sinal`. Com mais de uma: nula, motivo `fluxo_nao_convencional` (pode não haver uma TIR única). O intervalo de busca começa em [−99%, 100%] e se alarga até 200 vezes. Se ainda assim não houver troca de sinal (caso numérico extremo, como [−1e-300, 1e300]), nula com motivo `sem_convergencia`. Potência que estoura vale infinito, como no JavaScript, e não é erro.
- `payback(fluxos)`: o período a partir do qual o acumulado deixa de ser negativo e não volta a ser, com interpolação linear dentro do período. Se o acumulado volta a ficar negativo, a contagem recomeça. Nulo se termina negativo; zero se nunca foi negativo. Casos: [−1000, 600, 600] → 1,6667; [0, −100, 200] → 1,5; [10, 20] → 0.
- `paybackDescontado(fluxos, taxa)`: o mesmo com os fluxos descontados.
- `dscr(caixa_disponivel, servico_divida)` = caixa / serviço. Nulo quando o serviço é zero. Serviço negativo é erro. Casos: (600, 500) → 1,2; (600, 0) → nulo.
- `amortizacao(principal, taxa, n, opcoes)`, com `opcoes = { sistema: "SAC" ou "PRICE", carencia, juros_carencia: "pagos" ou "capitalizados" }`. Devolve a tabela de parcelas (saldo inicial, juros, amortização, parcela e saldo final), o total de juros e o total pago. Na carência, os juros são pagos ou somados ao saldo. Os encargos reais seguem o contrato.
- `viabilidade(projeto)`, com `projeto = { taxa, periodos: [{ receita, custo, investimento, liberacao, servico_divida }] }`. Todos os campos são números (célula vazia na tela vira 0 visível antes de salvar). Por período:
  - fluxo do projeto = receita − custo − investimento;
  - caixa disponível para a dívida = receita − custo;
  - fluxo do mutuário = fluxo do projeto + liberação − serviço da dívida;
  - DSCR do período.
  
  Indicadores: VPL, TIR, payback e payback descontado do fluxo do projeto, menor DSCR e períodos com DSCR abaixo de 1. A liberação do empréstimo nunca entra no fluxo do projeto, porque empréstimo não é receita produtiva.
- `cenarios(projeto, lista)`: cada cenário traz `{ id, nome, preco, producao, custo, atraso }` (variações em fração e atraso em períodos). A receita é deslocada pelo atraso (a receita que passa do horizonte se perde) e multiplicada por (1 + preço) × (1 + produção). O custo é multiplicado por (1 + custo). Devolve os indicadores de cada cenário. Os cenários vêm da tela, como sugestões editáveis. O motor não fixa nenhum choque nem limite de aprovação.

### 4.8 Avaliação dos requisitos

`avaliar(requisitos, opcoes)`, porte do `assess` do protótipo, com `opcoes = { perfil_revisado, parecer_assinado }`. Cada requisito é `{ id, estado, evidencias, conferido, base, justificativa }`.

- Identificador vazio ou repetido, ou estado fora da lista, é erro.
- Um requisito fica pendente se o estado não é `ATENDIDO_DOCUMENTADO` nem `NAO_APLICAVEL_JUSTIFICADO`, se não tem evidência, se não foi conferido, se não tem cláusula (`base`), ou se é "não se aplica" sem justificativa. Cada pendência sai com os motivos.
- `bloqueios`: requisitos `NAO_ATENDIDO`. Impedimento registrado bloqueia o encaminhamento até resolução válida.
- A situação e o relatório seguem a seção 4.1. Lista vazia → em preparação, sempre minuta.
- Casos do protótipo: atendido sem evidência → pendências; linha completa com perfil não revisado → minuta; com perfil revisado → apto; "não se aplica" sem justificativa → pendente; lista vazia, mesmo revisada e assinada → minuta.

### 4.9 Triagem territorial do ponto

`triagem(requisito, levantamento, hoje)` usa o levantamento do ponto (`GeoTerritorio.montar`) para os requisitos ligados a uma camada:

| Situação da camada | Estado | Nota |
|---|---|---|
| Sem levantamento, camada ausente ou que falhou | `FONTE_INDISPONIVEL` | o motivo da falha |
| Levantamento mais velho que `validade_dias` (padrão 30), nada encontrado | `FONTE_INDISPONIVEL` | consulta vencida: refaça antes de encaminhar |
| Feição encontrada (velho ou não) | `INDICIO_REVISAR` | os rótulos, a distância de busca e a data da consulta |
| Nada encontrado | `PENDENTE` | o raio consultado e o lembrete de que o requisito trata do imóvel inteiro |

**CAR.** `GeoTerritorio.interpretar("car", …)` passa a devolver `dados.imoveis`, com código, situação, tipo, área em hectares, módulos fiscais e data de criação de cada cadastro do ponto, sem repetir código. Para isso, o pedido ao GeoServer do SICAR passa a incluir `tipo_imovel` e `dat_criacao` (conferido ao vivo em 13/12/2026: o serviço devolve o tipo IRU e a data). O Python acompanha, e o teste de paridade do território cobre a mudança. Regras do requisito MCR 2-9-3:

- nenhum CAR no ponto → `PENDENTE` (anexe o recibo ou o demonstrativo do CAR do imóvel);
- mais de um código no ponto → `CONFLITO` (cadastros sobrepostos; o app não decide qual vale);
- situação SU (suspenso) ou CA (cancelado) → `INDICIO_REVISAR`;
- um CAR ativo ou pendente → `PENDENTE` (confirme que é o imóvel do proponente e anexe o demonstrativo).

`carDoPonto(levantamento)` devolve o único CAR do ponto, com módulos fiscais e o tipo (AST e PCT contam como coletivos), ou nulo se não há nenhum ou há mais de um.

**Supressão.** O requisito MCR 2-9-17 usa a data da operação, o escopo dos recursos, os módulos fiscais (digitados ou do CAR do ponto) e se o CAR é coletivo. Sem módulos fiscais ou sem data, fica pendente pedindo o dado. Com eles, fica sempre `PENDENTE`, e a nota diz o que fazer: confirmar o escopo, aguardar o marco ou consultar a lista do MMA e anexar o resultado ou o documento de regularidade (MCR 2-9-18).

**Documento.** Requisito só documental fica `PENDENTE`, com a lista das evidências aceitas.

### 4.10 Avaliação do dossiê

`avaliarDossie(dossie, registro, hoje)` junta tudo:

1. Encontra o perfil (identificador desconhecido é erro). Os perfis de programa incluem os requisitos do MCR 2-9.
2. **Vigência (A01).** Cada requisito vale no período do seu perfil. Com a data da operação fora desse período, ou sem data, o requisito fica pendente pelo motivo `fora_de_vigencia` ou `sem_data_da_operacao`, mesmo que a pessoa o tenha marcado.
3. Para cada requisito do registro, calcula a triagem (4.9) e aplica o registro da pessoa (estado, evidências, conferência e justificativa). O estado final é o marcado pela pessoa, ou o da triagem quando ela não marcou nada. A triagem continua visível ao lado.
4. Junta os requisitos do edital (`extras`). Sem cláusula, ficam em rascunho, pendentes pelo motivo `sem_clausula` (A13).
5. Chama `avaliar`. O perfil conta como revisado quando a pessoa marcou isso no dossiê. O parecer conta como assinado quando há evidência do tipo `parecer_assinado`.

O resultado traz o perfil e a vigência, as linhas (com a triagem e o registro de cada uma), o CAR do ponto, o cálculo da supressão e a situação do dossiê.

### 4.11 Entradas e paridade

- Entrada inválida é erro com mensagem em português (no Python, `ValueError` com a mesma mensagem). Valor lógico não vale como número.
- Onde se espera um objeto, uma lista não serve. O texto é aparado como no `trim` do JavaScript.
- Um requisito conta como conferido quando `conferido_em` é um texto não vazio. O perfil conta como revisado quando `perfil_revisado_em` também é.
- Nenhuma saída tem valor indefinido. O que falta sai como nulo, porque o dossiê vai para o JSON.
- `SOIL/tests/test_agro.py` roda cerca de mil casos nos dois lados (`SOIL/tests/agro_paridade.js`), inclusive os inválidos. Compara campo a campo as saídas e as mensagens de erro, com tolerância relativa de 1e-9 para números. O Python também passa nas 5.151 linhas da calculadora oficial do MAPA.

## 5. Registro de normas e perfis (`dados/agro.json`)

```text
{ versao, conferido_em, aviso,
  fontes: { id: { titulo, orgao, publicacao, url, conferido_em } },
  tipos_evidencia: [{ id, rotulo }],
  recursos: [{ id, rotulo }],
  perfis: [{ id, nome, tipo: "credito" | "estudo", situacao: "conferido" | "nao_carregado",
             vigencia: { inicio, fim }, fontes: [id], inclui: [id do perfil],
             requisitos: [{ id, titulo, base, fonte, resumo, excecoes,
                            verificacao: { tipo: "car" | "camada" | "supressao" | "documento", camada, validade_dias },
                            evidencias: [id do tipo de evidência] }] }] }
```

Perfis desta versão:

| Perfil | Vigência | Requisitos |
|---|---|---|
| `mcr_2_9`: impedimentos sociais, ambientais e climáticos | desde 15/05/2026 (Atualização MCR 756), sem fim | CAR (2-9-3), cadastro de empregadores (2-9-4), unidades de conservação (2-9-5 e 6), terras indígenas (2-9-7), territórios quilombolas (2-9-8), embargos (2-9-10), floresta pública tipo B (2-9-14), supressão prevista no projeto (2-9-16) e verificação de supressão após 31/07/2019 (2-9-17, 17-A e 18) |
| `pronaf_2026_2027` | 01/07/2026 a 30/06/2027 | MCR 2-9 e CAF ativo com enquadramento no Pronaf (MCR 10-2-1) |
| `pronamp_2026_2027` | 01/07/2026 a 30/06/2027 | MCR 2-9 e enquadramento no Pronamp (MCR 8-1) |
| `estudo_livre` | — | nenhum |
| `fne_bnb`, `pncf`, `proirriga`, `renovagro`, `inovagro`, `edital_osc` | — | perfil não carregado |

Os testes conferem o registro: cada requisito tem cláusula e fonte existente; cada camada citada existe em `dados/territorio.json`; cada tipo de evidência citado existe; nenhuma fonte deixa de ter URL e data de conferência; nenhum texto do registro diz que o crédito foi aprovado.

## 6. Dossiê no aparelho

O banco passa à versão 4, com a loja `dossies` (índice `atualizado_em`). Um dossiê guarda:

```text
{ id, criado_em, atualizado_em, perfil,
  operacao: { data, recursos, finalidade, modulos_fiscais, coletivo },
  analise_id, levantamento,            // cópia do levantamento do ponto, com a data
  perfil_revisado_em,                  // quando a pessoa marcou que conferiu as regras do perfil
  evidencias: [{ id, tipo, sha256, bytes, anexado_em }],
  requisitos: { id: { estado, evidencias: [id], conferido_em, justificativa } },
  extras: [{ id, titulo, base, resumo }],
  calculos: { solo, irrigacao, viabilidade } }
```

- `evidencia(tipo, sha256, bytes, anexado_em, registro)` valida o registro: tipo existente no registro de normas, SHA-256 com 64 dígitos hexadecimais minúsculos, tamanho inteiro de pelo menos 1 byte e data e hora ISO 8601 com fuso. O identificador é "ev-" seguido dos 12 primeiros dígitos do SHA-256. O mesmo arquivo anexado duas vezes é uma evidência só. Nenhum nome de arquivo é guardado.
- A exportação de auditoria passa ao esquema `geomaker-auditoria-3`, com as sete lojas. A aba também exporta um dossiê sozinho em JSON.

## 7. Aba "Crédito rural"

1. Aviso fixo no alto: o app organiza o dossiê e faz triagem; não aprova crédito.
2. **Operação:** perfil, data da operação, recursos (controlados, direcionados, outros ou não sei), finalidade, módulos fiscais (com o valor do CAR do ponto quando houver) e CAR coletivo.
3. **Ponto:** a análise de onde vem o levantamento territorial, com a data da consulta e o botão para refazê-la.
4. **Requisitos:** uma linha por requisito, com a cláusula, a triagem do app, o estado escolhido, as evidências (tipo, SHA-256 abreviado e tamanho), a justificativa e a caixa "conferi a evidência com a cláusula". Também é possível cadastrar requisitos do edital.
5. **Calculadoras:** granulometria e ZARC, irrigação mensal e viabilidade com cenários.
6. **Resultado:** a situação do dossiê, as pendências com os motivos, a caixa "conferi as regras deste perfil com o texto vigente", e os botões para salvar, exportar o dossiê e gerar a minuta em PDF.

## 8. Minuta em PDF

Documento separado do laudo da amostra, no mesmo padrão ABNT. Tem a marca MINUTA em todas as páginas e as seções que o app consegue preencher: identificação (perfil, data, município, código do dossiê), resumo (situação e pendências), CAR do ponto, matriz de requisitos (triagem, registro e evidências com SHA-256), solo e ZARC, demanda de irrigação, viabilidade e cenários, parecer (em branco, a cargo do profissional habilitado) e referências (normas com link e data de conferência). As seções do laudo mestre do SDD que o app não elabora aparecem listadas como não elaboradas (A14). Valor ausente usa o sinal convencional do IBGE.

## 9. Casos de aceite

| Caso do SDD | Teste |
|---|---|
| A01: perfil sem versão ativa → pendente | perfil não carregado → dossiê em preparação; operação fora da vigência → requisitos pendentes `fora_de_vigencia` |
| A02: união de 1,0 ha | adiado com o perímetro |
| A03: camada ausente → desconhecido | camada que falhou ou ausente → fonte indisponível, nunca atendido |
| A04: CAR ≠ SIGEF → conflito | parcial: dois CAR no ponto → conflito |
| A05: datas e limites de 4 e 15 MF | `supressao` |
| A06: fonte vencida → não conclui ausência | levantamento vencido sem feição → fonte indisponível |
| A07: NDVI 0,5; denominador nulo → ausente | já coberto por `geociencias.test.js` |
| A08: 50/30/20 fecha; sem método → pendente | `granulometria` |
| A09: solo incompatível → revisar | parcial: granulometria que não fecha não gera classe; profundidade diferente gera alerta; tabela oficial de AD |
| A10: 2.500 m³ | `irrigacao` |
| A11: dados insuficientes → insuficiente | adiado com a aptidão por cultura |
| A12: VPL 41,3223 | `vpl` |
| A13: regra sem cláusula → rascunho | requisito do edital sem cláusula → pendente `sem_clausula` |
| A14: falta de dado marcada no laudo | seções não elaboradas listadas na minuta; teste de ponta a ponta |
| A15: nunca "crédito aprovado" | nenhuma saída do motor, do registro, da tela ou da minuta tem "aprovado" ou "aprovada" |
| A16: vazamento espacial e temporal | não se aplica ao motor (sem ML); os preditores da 1.6.0 já usam validação cruzada espacial |
| A17: autorização e cópia de segurança | dossiê sem dado pessoal; a exportação de auditoria leva os dossiês |
| A18: formato da instituição | adiado |

Dos 19 testes do protótipo, 13 foram portados para `agro`: calendário, granulometria, irrigação, VPL e DSCR, e avaliação. Os 2 de NDVI não foram portados. A fórmula e o denominador nulo já são testados em `geociencias`, e a máscara e a grade não se aplicam, porque o app lê o MOD13Q1 num ponto, não uma grade. Os 4 de território entram com o perímetro do imóvel.
