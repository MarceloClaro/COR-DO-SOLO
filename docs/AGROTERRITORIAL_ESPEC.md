# Especificação: triagem para crédito rural (GeoMaker Solo 1.7.0)

Esta especificação leva ao app a extensão GeoAgroTerritorial do SDD GeoMaker Solo 2.0 (seções 21 a 30, do autor) e o protótipo `geoagro.py`. O app passa a montar um **dossiê de triagem**: o checklist das normas do crédito rural, a triagem territorial do ponto, as calculadoras de solo (ZARC), água e viabilidade, e uma minuta em PDF. As normas usadas e a data em que foram conferidas estão em [AGROTERRITORIAL_FONTES.md](AGROTERRITORIAL_FONTES.md).

Os módulos são `SOIL/web/agro.js` (`GeoAgro`), puro (sem rede, relógio nem tela), e o gêmeo `SOIL/geomaker_solo/agro.py`. O registro de normas e perfis fica em `SOIL/dados/agro.json`. Os testes ficam em `SOIL/tests/js/agro.test.js` e em `SOIL/tests/test_agro.py`, que também confere a paridade entre Python e JavaScript (`SOIL/tests/agro_paridade.js`). As bases oficiais e os cálculos das seções 4.13 a 4.16 têm testes próprios, em `SOIL/tests/js/agro_bases.test.js` e em `SOIL/tests/test_agro_bases.py`, com paridade em `SOIL/tests/agro_bases_paridade.js`. As fontes online da seção 10 também, em `SOIL/tests/js/agro_online.test.js` e em `SOIL/tests/test_agro_online.py`, com paridade em `SOIL/tests/agro_online_paridade.js`. A integração no app (seção 11) fica em `SOIL/web/dossie.js` (`GeoDossie`), `SOIL/web/minuta.js` (`GeoMinuta`) e `SOIL/web/aba_credito.js`, com testes em `SOIL/tests/js/dossie.test.js`, `SOIL/tests/js/minuta.test.js` e no teste de ponta a ponta de `SOIL/tests/test_apk.py`. Os dados dos testes são sintéticos, exceto a tabela oficial de água disponível do MAPA (seção 4.5), as bases oficiais (seção 5.1), os exemplos do boletim FAO-56 (seção 4.15), as respostas reais do território e as respostas reais das fontes online (seção 10).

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
| AG-04: CAR × SIGEF | Camadas CAR e SIGEF no ponto (1.2.0) | Parcial: vários CAR no mesmo ponto viram conflito, e o SIGEF passa a vir do GeoPortal do INCRA, atualizado. A comparação de perímetros fica adiada |
| AG-05: regras do MCR por escopo, vigência e exceções | — | **Novo**: MCR 2-9 e calendário da supressão |
| AG-06: camadas oficiais com snapshot | Levantamento territorial guardado por ponto (1.6.0) | O dossiê copia o levantamento com a data |
| AG-07: índices com máscara e fração válida | Ver REQ-RAS | Reuso |
| AG-08: laboratório com método e QA | Parcial (valores sem método) | **Novo**: granulometria com método e fechamento |
| AG-09: solo e portaria do ZARC | — | **Novo, parcial**: tipo (IN 2/2021), classe de AD (IN 1/2022) e janela da tábua de risco do Ceará, com a portaria (seção 4.16). Conferir a portaria vigente fica com quem faz o projeto |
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

**Entra:** o registro de normas e perfis, o motor de avaliação, a triagem territorial do ponto, o calendário da supressão, as calculadoras (granulometria e ZARC, irrigação, viabilidade), a aba "Crédito rural", a loja `dossies` com exportação e a minuta em PDF. Entram também as bases oficiais pesquisadas de 13 a 18/12/2026 (lista de fontes, seção 6): as camadas com a fase dos itens 7, 8 e 14 do MCR 2-9, o SIGEF atual do INCRA, a tabela de módulos fiscais com a classe do imóvel, o Semiárido e a área da SUDENE, a ET0 FAO-56 e a tábua de risco do ZARC do Ceará (seções 4.12 a 4.16).

**Fica para depois, com o motivo:**

- **Perímetro do imóvel e áreas de sobreposição (A02, AG-02).** Isso exige importar KML, GeoJSON ou Shapefile, validar o polígono, calcular área geodésica e fazer recorte e união de polígonos no aparelho. É a próxima etapa (S2 do SDD). As quatro funções de território do protótipo (`territory`) e os seus testes entram junto.
- **CAR × SIGEF por perímetro (A04).** Depende do item anterior.
- **Lista do MMA inteira.** O app consulta só o CAR do ponto, um código por vez (seção 10). Para imóveis de até 15 módulos fiscais, a lista ainda não existe.
- **Tábua do ZARC de outras UFs e aptidão por cultura (A11).** O snapshot desta versão é do Ceará. A aptidão exige referência técnica por cultura.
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

A idade conta da consulta que trouxe a camada: `consulta_em` do resultado, quando o serviço não respondeu na última consulta e ficou a resposta da anterior (`docs/AGUA_SOLO_ESPEC.md`, M9), ou `quando` do levantamento.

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

### 4.12 Camadas com fase

Algumas camadas trazem a fase do processo, e o MCR só impede em algumas fases. A camada diz em que campo está a fase (`fase` em `dados/territorio.json`), e o requisito diz quais fases impedem (`verificacao.fases_impeditivas`). Para essas camadas, `GeoTerritorio.interpretar` passa a devolver `dados.feicoes = [{ rotulo, fase }]`, sem repetir rótulo e sem cortar em cinco (a triagem precisa ver todas). A fase é o texto do campo, aparado e sem espaços repetidos; ausente, vazia ou que não seja texto, vira nula.

A comparação ignora acentos, maiúsculas e espaços repetidos. Na triagem (4.9):

- alguma feição em fase impeditiva, ou sem fase informada → `INDICIO_REVISAR`;
- só feições em outras fases → `PENDENTE`, com as fases na nota (a fase pode mudar, e o requisito trata do imóvel inteiro). Com a consulta vencida, `FONTE_INDISPONIVEL`, como quando nada é encontrado;
- levantamento sem `dados.feicoes` (feito antes desta versão) → `INDICIO_REVISAR`, porque o app não sabe a fase.

Quando o requisito tem `verificacao.aviso`, o texto entra no fim da nota em todos os estados da triagem da camada, haja feição ou não.

| Requisito | Camada | Fases que impedem |
|---|---|---|
| 2-9-5 e 6 | `ucs` (CNUC, no PAMGIA) | todas |
| 2-9-7 | `ti_funai` (FUNAI, no PAMGIA) | todas: a camada só tem as fases do item 7 |
| 2-9-8 | `quilombolas` (INCRA, no PAMGIA) | TITULADO e TITULO PARCIAL |
| 2-9-10 | `embargos` (IBAMA) | todas, com o aviso de que a camada não diz se o embargo está vigente |
| 2-9-14 | `florestas_publicas` (CNFP do SFB) | TIPO B |

### 4.13 Módulo fiscal e classe do imóvel

`moduloFiscal(cod_ibge, bases)` devolve `{ cod_ibge, mf_ha, fmp_ha }` da tabela consolidada (seção 5), ou nulo quando o município não está nela ou não tem módulo fiscal. O código é um texto de 7 dígitos ou um inteiro de 7 dígitos; outro formato é erro.

`classeImovel(area_ha, mf_ha, fmp_ha)`:

- A área e o módulo fiscal são maiores que zero. A FMP é nula ou fica entre zero (exclusive) e o módulo fiscal.
- `modulos` = área ÷ módulo fiscal. A IE INCRA nº 5/2022 (art. 12) manda exibir com duas casas.
- `classe` pela Lei 8.629/1993, art. 4º: `abaixo_fmp` (área menor que a FMP), `pequena` (até 4 módulos fiscais), `media` (acima de 4 até 15) ou `acima_15`. Sem a FMP, a primeira faixa não é testada, e um alerta avisa.
- A classe usa a razão exata. Quando a classe pelo valor com duas casas seria outra (razão até 0,005 acima de 4 ou de 15), um alerta avisa.
- `faixa`: a mesma faixa da verificação de supressão (4.2), sem o caso coletivo.

- Saída: `{ modulos, modulos_texto, classe, faixa, alertas, base }`, com `modulos_texto` sempre com duas casas ("4,00").

Casos (Crateús, 80 ha de módulo e 4 ha de FMP): 3 ha → 0,04 módulo, abaixo da FMP; 320 ha → 4,00, pequena; 320,2 ha → 4,0025, média com alerta (4,00 com duas casas); 1.200 ha → 15,00, média; 1.200,3 ha → 15,00375, acima de 15 com alerta; 1.200,8 ha → 15,01, acima de 15.

`conferirModulosCar(area_ha, mf_ha, modulos_car)`: compara os módulos calculados com o `m_fiscal` do CAR do ponto e devolve `{ calculados, car, diferenca_rel, divergente }`. A diferença relativa é tomada sobre o valor do CAR; acima de 1%, vira `divergente` (indício para revisar a área ou o cadastro).

### 4.14 Contexto do município

`contextoMunicipio(cod_ibge, bases)` devolve `{ cod_ibge, mf_ha, fmp_ha, semiarido, sudene, fontes, base_gerada_em }`: o módulo fiscal e a FMP (ou nulos), se o município está no Semiárido e se está na área de atuação da SUDENE, com as fontes de cada item e a data da base. Município fora das listas devolve falso; código com formato inválido é erro. O contexto não muda o estado de nenhum requisito: ele informa a escolha do perfil e do programa, que fica com quem faz o projeto.

### 4.15 Evapotranspiração de referência (FAO-56)

`et0Fao56(entrada)` calcula a ET0 de Penman-Monteith (boletim FAO-56, eq. 6) com médias diárias de um dia ou de um mês: `{ tmax, tmin, u2, rs, lat, dia_ano, tdew | ur_media | ea, altitude | pressao_kpa, g }`.

- Pressão pela altitude (eq. 7) quando não vem medida. γ = 0,000665·P (eq. 8). Δ na temperatura média (eq. 13), com a média = (Tmax + Tmin)/2.
- es = [e°(Tmax) + e°(Tmin)]/2 (eq. 11 e 12). ea vem do ponto de orvalho (eq. 14), da umidade relativa média (eq. 19) ou já informado, nessa ordem.
- Ra pelas eq. 21 a 25 (latitude negativa no hemisfério sul). Rso = (0,75 + 2·10⁻⁵·z)·Ra (eq. 37), com z = 0 quando só a pressão foi informada. Rns = 0,77·Rs (eq. 38). Rnl pela eq. 39, com Rs/Rso limitado a 1. Rn = Rns − Rnl.
- G é informado (0 por padrão). `gMensal(t_anterior, t_atual, t_seguinte)` = 0,07·(T seguinte − T anterior) (eq. 43), ou 0,14·(T atual − T anterior) quando falta o mês seguinte (eq. 44).
- ET0 negativa sai como calculada, com alerta; o app não corta para zero sem avisar.
- Devolve todos os termos intermediários: `et0`, `tmedia`, `delta`, `gama`, `pressao_kpa`, `es`, `ea` (com `origem_ea`: orvalho, umidade ou informado), `ra`, `n_horas`, `rso`, `rns`, `rnl`, `rn`, `g` e `alertas`. Rs maior que Rso gera alerta, e Rs/Rso abaixo de 0,3 também (radiação em unidade errada, como kWh/m²/dia, ou dado ruim).
- `radiacaoExtraterrestre(lat, dia_ano)` devolve só `{ ra, n_horas, dr, declinacao, ws }` (eq. 21 a 25 e 34). Na noite polar, Ra e N são zero.
- Erros: mínima acima da máxima, vento ou radiação negativos, latitude fora de ±90°, dia fora de 1 a 366, umidade fora de 0 a 100% e falta de ea, orvalho, umidade, altitude e pressão.
- `diaDoMes15(mes)` dá o dia do ano do dia 15 de cada mês (tabela 2.5 do FAO-56): 15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319 e 349.

Oráculos, conferidos no texto do FAO-56 em `fao.org` em 18/12/2026: exemplo 8 (Ra = 32,2 MJ m⁻² dia⁻¹ em 3 de setembro a 20°S, N = 11,7 h), exemplo 10 (Ra = 25,1 em 15 de maio a 22,90°S, N = 10,9 h), exemplo 13 (G = 0,33 em Argel) e exemplo 17 (Bangkok em abril: Rs = 22,65, Ra = 38,06, Rso = 28,54, Rnl = 3,11, ET0 = 5,72 mm/dia).

### 4.16 Janela do ZARC (tábua de risco)

`zarcJanela(zarc, consulta)`, com `consulta = { geocodigo, cultura, solo, ciclo, manejo }`, lê o snapshot da tábua de risco (seção 5):

- `solo` é o tipo (1, 2 ou 3, da seção 4.4) ou a classe de AD ("AD1" a "AD6", da seção 4.5). A própria tábua diz qual dos dois a cultura usa (`Cod_Solo` 1 a 3 ou 11 a 16), e o resultado diz isso.
- `cultura` é o código da cultura na tábua. `ciclo` e `manejo` são opcionais (códigos da tábua). Sem eles, saem todas as linhas da cultura no município para aquele solo, em ordem de manejo, ciclo, solo e portaria.
- Saída: `{ situacao, geocodigo, uf, cultura: { codigo, nome, safra }, fonte, solo_da_cultura: "tipo" | "ad", linhas: [{ portaria, ciclo, solo, manejo, clima, decendios, janelas }], nota }`. `fonte` é a tábua da safra ou a de perenes.
- Cada linha traz a portaria, o ciclo, o solo, o manejo e os 36 decêndios, com risco de 20, 30 ou 40% ou nulo (não indicado). Os decêndios seguidos com o mesmo risco formam uma janela, com as datas ("11/02 a 20/02"; fevereiro termina no dia 28). A janela não atravessa o fim do ano.
- Situações: `INDICADO` (há linha), `SEM_INDICACAO` (a cultura tem linhas no município, mas não para esse solo ou ciclo), `SEM_ZARC_NO_MUNICIPIO` (a cultura tem linhas na UF, mas não no município), `SEM_ZARC_NA_UF` (a cultura não tem linha na UF) e `FORA_DO_SNAPSHOT` (o município não é de uma UF do snapshot).
- A nota lembra de conferir a portaria vigente e as cultivares indicadas: portarias são retificadas no meio da safra, e a tábua tem grupos sem cultivar indicada.

## 5. Registro de normas e perfis (`dados/agro.json`)

```text
{ versao, conferido_em, aviso,
  fontes: { id: { titulo, orgao, publicacao, url, conferido_em } },
  tipos_evidencia: [{ id, rotulo }],
  recursos: [{ id, rotulo }],
  perfis: [{ id, nome, tipo: "credito" | "estudo", situacao: "conferido" | "nao_carregado",
             vigencia: { inicio, fim }, fontes: [id], inclui: [id do perfil],
             requisitos: [{ id, titulo, base, fonte, resumo, excecoes,
                            verificacao: { tipo: "car" | "camada" | "supressao" | "documento", camada, validade_dias,
                                           fases_impeditivas, aviso },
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

### 5.1 Bases oficiais

**`dados/bases_agro.json`**, que entra em `window.GEO_DADOS.bases_agro`:

```text
{ versao, gerado_em, aviso,
  fontes: { id: { titulo, orgao, url, conferido_em, sha256, licenca } },
  modulo_fiscal: { fontes: [id], campos: ["mf_ha", "fmp_ha"], municipios: { "2304103": [80, 4], … } },
  semiarido: { fontes: [id], municipios: ["2304103", …] },
  sudene: { fontes: [id], municipios: [ … ] } }
```

**`web/zarc_ce.json`**, a tábua de risco do ZARC do Ceará. Tem 513 KB e só é lida quando a calculadora do ZARC precisa dela (no APK, fica comprimida entre os arquivos do app):

```text
{ versao, uf, gerado_em, aviso,
  fontes: { id: { titulo, orgao, url, etag, ultima_modificacao, sha256, linhas, linhas_uf, licenca, baixado_em } },
  culturas: [[codigo, nome, safra]], ciclos: { cod: nome }, solos: { cod: nome }, manejos: { cod: nome },
  climas: { cod: nome }, portarias: [texto],
  combos: [[cultura, ciclo, solo, manejo, clima, portaria]],   // índices e códigos
  municipios: [geocódigo], riscos: [texto de 36 caracteres],
  matriz: [[risco de cada município, ou -1]] }                 // uma linha por combinação
```

- Cada decêndio é um caractere: `.` não indicado; `2`, `3` ou `4` para risco de 20, 30 ou 40%. O decêndio 1 vai de 01 a 10/01, o 2 de 11 a 20/01, o 3 de 21 ao fim de janeiro, e assim até o 36.
- Os nomes das culturas, manejos e climas vêm do próprio arquivo oficial, aparados e sem espaços repetidos (a grafia não é corrigida). Os nomes dos ciclos e dos solos vêm do dicionário de dados da tábua.
- As duas bases são geradas por `SOIL/ferramentas/gerar_bases_agro.py` a partir dos arquivos oficiais, que ficam fora do repositório. O script confere o SHA-256 de cada arquivo de origem e grava o SHA-256 no campo `fontes`. A tábua é baixada inteira e filtrada pela UF enquanto chega, porque o servidor do MAPA não filtra nem respeita o fim do intervalo pedido.
- Os testes conferem a origem (SHA-256), as contagens (5.570 municípios com módulo fiscal, 1.477 no Semiárido, 2.074 na área da SUDENE, 184 municípios na tábua) e linhas conhecidas: Crateús com 80 ha de módulo e 4 ha de FMP; Porto Alegre com 5 e 2; Boa Esperança do Norte, incluída pela IE 6/2025, com 90 e 4. Na tábua, as janelas de Crateús lidas do arquivo oficial, como o milho 1ª safra, grupo I, AD5, com 20% de risco só de 11 a 20/02.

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
  calculos: { solo, irrigacao, viabilidade },
  fontes: { lista_mma, power, soilgrids, pam, sgs_<série> } }   // { url, consultado_em, resultado } (seção 10)
```

- `evidencia(tipo, sha256, bytes, anexado_em, registro)` valida o registro: tipo existente no registro de normas, SHA-256 com 64 dígitos hexadecimais minúsculos, tamanho inteiro de pelo menos 1 byte e data e hora ISO 8601 com fuso. O identificador é "ev-" seguido dos 12 primeiros dígitos do SHA-256. O mesmo arquivo anexado duas vezes é uma evidência só. Nenhum nome de arquivo é guardado.
- A exportação de auditoria passa ao esquema `geomaker-auditoria-3`, com as sete lojas. A aba também exporta um dossiê sozinho em JSON.
- As operações sobre o dossiê ficam no módulo `GeoDossie`, e o banco e as exportações estão detalhados na seção 11.

## 7. Aba "Crédito rural"

1. Aviso fixo no alto: o app organiza o dossiê e faz triagem; não aprova crédito.
2. **Operação:** perfil, data da operação, recursos (controlados, direcionados, outros ou não sei), finalidade, módulos fiscais (com o valor do CAR do ponto quando houver) e CAR coletivo.
3. **Ponto:** a análise de onde vem o levantamento territorial, com a data da consulta e o botão para refazê-la.
4. **Requisitos:** uma linha por requisito, com a cláusula, a triagem do app, o estado escolhido, as evidências (tipo, SHA-256 abreviado e tamanho), a justificativa e a caixa "conferi a evidência com a cláusula". Também é possível cadastrar requisitos do edital.
5. **Calculadoras:** granulometria e ZARC, irrigação mensal e viabilidade com cenários.
6. **Resultado:** a situação do dossiê, as pendências com os motivos, a caixa "conferi as regras deste perfil com o texto vigente", e os botões para salvar, exportar o dossiê e gerar a minuta em PDF.

O comportamento de cada parte da aba está na seção 11.3.

## 8. Minuta em PDF

Documento separado do laudo da amostra, no mesmo padrão ABNT. Tem a marca MINUTA em todas as páginas e as seções que o app consegue preencher: identificação (perfil, data, município, código do dossiê), resumo (situação e pendências), CAR do ponto, matriz de requisitos (triagem, registro e evidências com SHA-256), solo e ZARC, demanda de irrigação, viabilidade e cenários, parecer (em branco, a cargo do profissional habilitado) e referências (normas com link e data de conferência). As seções do laudo mestre do SDD que o app não elabora aparecem listadas como não elaboradas (A14). Valor ausente usa o sinal convencional do IBGE. A estrutura completa está na seção 11.5.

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
| A14: falta de dado marcada no laudo | seções não elaboradas listadas na minuta (`minuta.test.js`); teste de ponta a ponta |
| A15: nunca "crédito aprovado" | nenhuma saída do motor, do registro, da tela, da exportação ou da minuta tem "aprovado" ou "aprovada" (`agro.test.js`, `dossie.test.js`, `minuta.test.js` e o teste de ponta a ponta) |
| A16: vazamento espacial e temporal | não se aplica ao motor (sem ML); os preditores da 1.6.0 já usam validação cruzada espacial |
| A17: autorização e cópia de segurança | dossiê sem dado pessoal (`GeoDossie.normalizar` descarta o que não é da seção 6); a exportação de auditoria leva os dossiês |
| A18: formato da instituição | adiado |

Dos 19 testes do protótipo, 13 foram portados para `agro`: calendário, granulometria, irrigação, VPL e DSCR, e avaliação. Os 2 de NDVI não foram portados. A fórmula e o denominador nulo já são testados em `geociencias`, e a máscara e a grade não se aplicam, porque o app lê o MODIS num ponto, não uma grade. Os 4 de território entram com o perímetro do imóvel.

## 10. Fontes online do dossiê

Parte 3 da 1.7.0. Cada fonte tem duas funções puras em `agro.js`, com paridade no Python: uma monta o endereço da consulta e a outra lê a resposta. A rede fica no app:

- `fetch` direto quando o serviço manda CORS válido. Os hosts entram na lista `hosts` de `dados/territorio.json`, que é igual a `HOSTS_TERRITORIO` do APK: `rest.isric.org` (já liberado), `servicodados.ibge.gov.br` e `api.bcb.gov.br`.
- Ponte nativa do APK (`Meteo.java`) quando não manda. A ponte só aceita os hosts de `GeoMeteo.HOSTS`: `power.larc.nasa.gov` (já liberado) e `terrabrasilis.dpi.inpe.br`.
- O `connect-src` do CSP continua igual à união das duas listas.

Regras comuns:

- Endereço com entrada inválida é erro, com mensagem igual no JS e no Python.
- A leitura devolve `{ situacao: "ok", … }` ou `{ situacao: "falha", motivo }`. Uma resposta que não se lê vira falha com o motivo, nunca zero nem "nada consta".
- O dossiê guarda cada consulta em `fontes.<id>` como `{ url, consultado_em, resultado }`. O valor que vem de fonte online fica editável.
- Os testes usam respostas reais gravadas em 18/12/2026 em `SOIL/tests/agro/online/`, com o endereço de cada uma em `capturas.json`.

### 10.1 Lista do MMA/INPE pelo CAR do ponto (MCR 2-9-17)

- `urlListaMma(codigo_car)`:
  - monta `https://terrabrasilis.dpi.inpe.br/app/prodes/mcr/download_txt.php?k=10&car_imovel=<código>`;
  - o código é aparado e passado a maiúsculas e tem de seguir o formato do SICAR: UF, 7 dígitos do município e 32 caracteres hexadecimais, separados por hífen. Outro formato é erro.
- A resposta por código (conferida em 18/12/2026) é texto com uma linha `chave;valor` por campo, com fim de linha CRLF. A chave `uuids_prodes` se repete, uma vez por polígono. O código que não consta devolve corpo vazio.
- `lerListaMma(texto, codigo_car)`:
  - corpo vazio ou só com espaços → `{ situacao: "ok", consta: false, codigo_car }`;
  - caso contrário: `{ situacao: "ok", consta: true, codigo_car, status_car, condicao, cod_ibge, municipio, bioma, area_ha, modulos, supressao_ha: { "2019": ha, … }, total_ha, poligonos, processado_em }`;
  - `supressao_ha` junta os campos `prodes_<ano>_ha`. `total_ha` vem do campo `total_prodes_<ano>_<ano>_ha`, cujo nome muda com os anos. `processado_em` é o texto do campo, sem conversão;
  - número que não se lê sai nulo;
  - resposta que não é texto, sem `cod_imovel` ou com outro código é falha.
- Triagem do 2-9-17. `avaliarDossie` passa `fontes` à triagem, e o cálculo do marco continua o mesmo:
  - consta → `INDICIO_REVISAR`, com o total e os hectares por ano, a data do processamento e a da consulta, mesmo antes do marco;
  - não consta → continua `PENDENTE`. A nota diz que, até 18/12/2026, a lista só trazia imóveis acima de 15 módulos fiscais e que não constar não prova que não houve supressão;
  - consulta que falhou, ou feita com código diferente do CAR do ponto, não muda o estado. A nota diz o motivo;
  - quando o ponto não tem exatamente um CAR (nenhum ou mais de um), vale o código consultado;
  - resultado sem `situacao`, `codigo_car` ou `consta` legíveis é falha, com o motivo "consulta ilegível". Consulta sem data sai como "data não registrada";
  - a saída da triagem ganha `lista_mma`, só quando `fontes.lista_mma` existe: `{ situacao: "ok", codigo_car, consta, total_ha, processado_em, consultado_em }`, `{ situacao: "outro_car", codigo_car, consultado_em }` ou `{ situacao: "falha", motivo, consultado_em }`.

### 10.2 Clima mensal da NASA POWER: ET0 e chuva

- `urlPowerMensal(lat, lon, ano_ini, ano_fim, hoje)`:
  - usa o endpoint mensal (`/api/temporal/monthly/point`), comunidade AG;
  - parâmetros: `T2M_MAX_AVG`, `T2M_MIN_AVG`, `T2MDEW`, `WS2M`, `ALLSKY_SFC_SW_DWN`, `PS` e `PRECTOTCORR`;
  - o período tem de 1 a 30 anos completos, de 1984 (antes disso a radiação vem como −999, conferido em 18/12/2026) até o ano anterior ao de `hoje`.
- **Armadilha (conferida em 18/12/2026):** no endpoint mensal, `T2M_MAX` e `T2M_MIN` são a máxima e a mínima absolutas do mês. Em janeiro de 2016, em Crateús, `T2M_MAX` deu 37,65 °C, a maior máxima diária do mês. A média das máximas diárias, que o FAO-56 pede, é `T2M_MAX_AVG`: 31,67 °C.
- `climaPower(resposta)` tira a média de cada mês nos anos pedidos:
  - usa só os anos em que os sete parâmetros têm valor no mês;
  - ignora o mês 13 (o ano) e o valor de preenchimento (`header.fill_value`, −999);
  - saída: `{ situacao: "ok", lat, lon, altitude_m, inicio, fim, meses }`. `altitude_m` é a altitude da célula, que vem na geometria; `inicio` e `fim` são os anos de `header.start` e `header.end`;
  - cada mês sai como `{ mes, anos, tmax, tmin, tdew, u2, rs, ps, chuva_mm_dia, chuva_mm }`. A chuva em mm/mês é mm/dia × dias do mês, com fevereiro de 28,25 dias;
  - mês sem nenhum ano válido sai nulo;
  - resposta sem os sete parâmetros é falha.
- `et0Mensal(clima, ajuste)` aplica `et0Fao56` a cada mês, no dia 15 (`diaDoMes15`), na latitude da consulta. `ajuste` é a saída de `ajusteInmet(lat, lon, tabela)` (docs/AGUA_SOLO_ESPEC.md, C6a): o vento e o fator do mês das estações do INMET mais próximas. Sem ele, ou em mês sem estação, a ET0 fica a da NASA POWER.
  - entradas: a pressão `PS`, a altitude da célula para o Rso, o ponto de orvalho e o G de `gMensal` com a temperatura média dos meses vizinhos (dezembro e janeiro são vizinhos). Sem o mês seguinte, usa só o anterior. Sem o anterior, G = 0, com alerta;
  - saída: por mês, `{ mes, et0_mm_dia, et0_mm, et0_nasa_mm_dia, et0_nasa_mm, fator, u2, u2_nasa, chuva_mm, alertas }`, ou nulo; e os totais do ano de ET0, de ET0 sem correção e de chuva, nulos se faltar algum mês. `et0_mm` usa os mesmos dias do mês da chuva;
  - um mês que o FAO-56 recusa (por exemplo, mínima maior que a máxima) sai com ET0 nula e a mensagem nos alertas, sem derrubar os outros meses;
  - entrada que não é a saída de `climaPower` (situação ok, 12 meses) é erro.
  - aviso: o de `ajusteInmet`, que diz se a ET0 foi corrigida nos 12 meses, em parte deles ou em nenhum. O valor entra editável na demanda de irrigação (4.6).
- Com a série de 2001 a 2025 em Crateús: janeiro 5,76 mm/dia, setembro 8,80 e o ano cerca de 2.342 mm sem a correção, perto do cálculo independente feito na pesquisa das fontes (5,74, 8,83 e cerca de 2.346). Com a correção: janeiro 4,89, setembro 6,33 e o ano 1.844 mm. Chuva: janeiro 106,2 mm e setembro 1,4 mm.

### 10.3 Água disponível pelo SoilGrids

- `urlSoilgridsAgua(lat, lon)` pede `wv0033` e `wv1500`, o conteúdo volumétrico de água a 33 e a 1.500 kPa, nas seis profundidades, valor médio. Os valores vêm multiplicados pelo `d_factor` (10, conferido em 18/12/2026), em % do volume.
- `aguaSoilgrids(resposta, prof_cm)`, com `prof_cm` acima de 0 e até 200 (padrão 100):
  - devolve, por camada até `prof_cm`, `{ de, ate, espessura_cm, theta33, theta1500, ad_mm_cm, ad_mm }`. A camada que passa de `prof_cm` entra só com a parte de cima;
  - a água disponível é θ33 − θ1500: 1% do volume vale 0,1 mm por cm de solo;
  - devolve também o total em mm. Camada sem valor, camadas que não emendam ou resposta que não chega a `prof_cm` tornam o total nulo, com o motivo;
  - resposta sem as duas propriedades ou sem `d_factor` é falha.
- Em Crateús: 130,9 mm até 100 cm, 72,0 mm até 50 cm e 259,9 mm até 200 cm.
- Nota fixa: é estimativa do mapa global de 250 m, não análise de laboratório. A classe de AD do ZARC continua vindo da granulometria (4.5).

### 10.4 Produção do município (IBGE, PAM)

- `urlPam(cod_ibge, produtos, anos)`:
  - usa a API de agregados do IBGE, tabela 5457: `https://servicodados.ibge.gov.br/api/v3/agregados/5457/periodos/-<anos>/variaveis/8331|216|214|112|215?localidades=N6[<código>]&classificacao=782[<produtos>]`;
  - `anos` vai de 1 a 10. `produtos` é uma lista de 1 a 10 códigos da classificação 782 (por exemplo, milho 40122, feijão 40112, soja 40124, mandioca 40119). A ordem é mantida e os repetidos saem;
  - as variáveis são 8331 (área plantada, ha), 216 (área colhida, ha), 214 (produção, t), 112 (rendimento, kg/ha) e 215 (valor da produção, mil R$).
- `lerPam(resposta)` devolve `{ situacao: "ok", cod_ibge, municipio, anos, produtos, nota }`. Cada produto sai como `{ codigo, nome, valores, ausentes, rendimento, anos_sem_colheita }`:
  - `valores` tem, por ano, `{ area_plantada_ha, area_colhida_ha, producao_t, rendimento_kg_ha, valor_mil_reais }`;
  - os sinais do IBGE: "-" vale zero; "..", "..." e "X" saem nulos e entram em `ausentes` com o motivo (não se aplica, indisponível ou sigilo). Outro texto que não é número também sai nulo, como "valor não reconhecido";
  - os produtos saem na ordem da resposta. Resposta fora da forma da API (lista de variáveis, cada uma com `resultados`, cada resultado com a categoria do produto e as séries) é falha;
  - `rendimento` traz o mínimo, a média, o máximo e o coeficiente de variação (desvio padrão amostral sobre a média, em %), só dos anos com rendimento acima de zero. Sem esses anos, sai nulo;
  - `anos_sem_colheita` lista os anos com área plantada e sem área colhida;
  - a nota lembra que a média do município não é a produtividade do imóvel.
- Em Crateús, de 2021 a 2025: milho com média de 881,2 kg/ha (CV de 19,0%); feijão com 270,4 kg/ha (CV de 24,7%). Soja só tem "-" e caju só "...".

### 10.5 Taxas de referência (BCB, SGS)

- `urlSgs(serie, inicio, fim)`:
  - monta `https://api.bcb.gov.br/dados/serie/bcdata.sgs.<série>/dados?formato=json&dataInicial=dd/mm/aaaa&dataFinal=dd/mm/aaaa`;
  - usa sempre o intervalo de datas, porque a forma `ultimos/N` falhou sem CORS;
  - o início não pode passar do fim, e o fim vai no máximo até o mesmo dia e mês, dez anos depois do início.
- Séries aceitas (`SERIES_SGS`, com o nome e a unidade de cada uma):
  - 432: meta Selic (% a.a.);
  - 433: IPCA mensal (%);
  - 13522: IPCA em 12 meses (%);
  - 20770: juros médios do crédito rural a pessoas físicas com taxas reguladas (% a.a.).
- `lerSgs(resposta, hoje)` devolve `{ situacao: "ok", valores: [{ data, valor }], ultimo, futuros }`:
  - as datas saem em ISO;
  - as datas depois de `hoje` saem e são contadas em `futuros`, porque a série 432 traz as próximas reuniões quando o pedido passa de hoje;
  - item sem data ou valor legível torna a resposta inteira falha.
- Em 18/12/2026: meta Selic 13,75%, IPCA de novembro 0,36%, IPCA em 12 meses 4,82%, crédito rural com taxas reguladas 9,04% (outubro).
- A taxa de desconto da viabilidade (4.7) continua sendo escolha de quem faz o projeto. As séries aparecem só como referência.

### 10.6 Fica para depois

Estas fontes ficam como link nesta versão (lista de fontes, seção 6):

- **Outorgas do SNIRH:** não constar no mapa não prova que não existe outorga, e a camada mistura registros antigos.
- **Chuva da FUNCEME:** a API não é documentada.
- **Água disponível da Embrapa (`ad_brasil`):** a licença CC BY-NC exige aviso de uso não comercial em toda saída.
- **Snapshot da CONAB:** são arquivos inteiros em Windows-1252, sem filtro por município.

## 11. Integração no app

Parte 4 da 1.7.0: a aba "Crédito rural", o banco na versão 4, as exportações e a minuta. Os módulos novos seguem o padrão do app (ES5, UMD, sem dependências):

- `web/dossie.js` (`GeoDossie`): operações puras sobre o dossiê da seção 6. Sem rede, relógio nem tela: o app passa a hora (`agora`, ISO 8601 com fuso) e o registro de normas.
- `web/minuta.js` (`GeoMinuta`): a minuta em PDF, com a diagramação ABNT do laudo (`GeoRelatorio.Diagramacao`).
- `web/aba_credito.js` (`GeoAbaCredito`): a tela, no padrão de `aba_estatistica.js`. A rede, o banco e os arquivos chegam por dependência, vindos de `app.js`.

Os três não têm gêmeo em Python: são da tela e do aparelho. As regras continuam todas em `GeoAgro`.

### 11.1 Módulo GeoDossie

Toda função que muda o dossiê devolve uma cópia nova, passada por `normalizar`, com `atualizado_em = agora`. Entrada fora do domínio é erro, com a mensagem em português.

- `novo(perfil, agora, aleatorio, registro)`:
  - devolve o dossiê vazio. O identificador é "dos-", a data de `agora` (AAAAMMDD), um hífen e `aleatorio`, com 6 dígitos hexadecimais minúsculos que o app sorteia;
  - a operação começa com os cinco campos nulos, `calculos` com os três nulos, e `evidencias`, `requisitos`, `extras` e `fontes` vazios;
  - perfil desconhecido é erro.
- `codigo(d)`: o código do dossiê na minuta, "GMS-DC-AAAAMMDD-XXXXXX", com o sufixo em maiúsculas.
- `operacao(d, campos, agora, registro)` muda só os campos presentes:
  - `data`: AAAA-MM-DD ou nula;
  - `recursos`: `controlados`, `direcionados`, `outros` ou nulo ("não sei");
  - `finalidade`: um identificador de `registro.finalidades` ou nula;
  - `modulos_fiscais`: número finito maior que zero ou nulo. Nulo quer dizer "usar o do CAR do ponto";
  - `coletivo`: booleano ou nulo ("não sei").
- `perfil(d, id, agora, registro)`: troca o perfil e apaga `perfil_revisado_em`, porque a conferência valia para o perfil anterior. Os registros dos requisitos ficam.
- `ponto(d, analise_id, levantamento, agora)`: guarda a análise e a cópia do levantamento do território. Levantamento nulo apaga os dois.
- `anexar(d, ev, agora)`: devolve `{ dossie, nova }`. `ev` vem de `GeoAgro.evidencia`. Evidência com o mesmo identificador já anexada não entra de novo (`nova` falso).
- `remover(d, ev_id, agora)`: tira a evidência e as marcas dela nos requisitos.
- `registrar(d, req_id, campos, agora)` grava `requisitos[req_id]`:
  - `estado`: um dos sete estados, ou nulo ou vazio para usar a triagem do app;
  - `evidencias`: identificadores de evidências do dossiê, sem repetir. Identificador que não existe no dossiê é erro;
  - `conferido`: verdadeiro grava `conferido_em = agora`; falso apaga;
  - `justificativa`: texto aparado.
- `revisarPerfil(d, sim, agora)`: grava ou apaga `perfil_revisado_em`.
- `adicionarExtra(d, { titulo, base, resumo }, agora)`: requisito do edital com identificador "edital-N", N o maior já usado mais um. Título vazio é erro. Cláusula vazia é aceita: a avaliação o deixa pendente (A13).
- `removerExtra(d, id, agora)`: tira o requisito do edital e o registro dele.
- `calculo(d, tipo, valor, agora)`: `tipo` é `solo`, `irrigacao` ou `viabilidade`; `valor` é um objeto ou nulo.
- `fonte(d, id, url, consultado_em, resultado, agora)`: grava `fontes[id] = { url, consultado_em, resultado }`. Os identificadores aceitos são `lista_mma`, `power`, `soilgrids`, `pam`, `sgs_432`, `sgs_433`, `sgs_13522` e `sgs_20770`.
- `normalizar(d)`: copia só as chaves da seção 6, em todos os níveis (operação, evidências, registros e requisitos do edital). O que mais vier é descartado. É a garantia da regra 7: nome de arquivo, nome de pessoa, CPF ou CNPJ não chegam ao banco, à exportação nem à minuta.
- `escolherLevantamento(levantamentos, ponto)`: entre os registros de território do ponto (loja `levantamentos`), o mais recente que consultou a camada do CAR. Sem nenhum assim, o mais recente do ponto, ou nulo.
- `exportar(d, avaliacao, registro, app, agora, aparelho)`: o dossiê sozinho, no esquema `geomaker-dossie-1`:

```text
{ esquema, gerado_em, app_versao, aparelho, registro_normas: { versao, conferido_em },
  dossie, avaliacao: { situacao, relatorio, motivo_situacao, pendentes, motivos, bloqueios, contagem, nota } }
```

### 11.2 Banco e exportações

- O banco `geomaker_solo` passa à versão 4, com a loja `dossies` (chave `id`, índice `atualizado_em`). As seis lojas da 1.6.0 continuam como estão.
- `salvarDossie`, `lerDossie` e `listarDossies` (do mais antigo ao mais recente, por `atualizado_em`). Cada gravação passa por `normalizar`.
- A exportação de auditoria vai ao esquema `geomaker-auditoria-3`: as sete lojas (`analises`, `meteo`, `consultas`, `levantamentos`, `laboratorio`, `estatisticas` e `dossies`), a tabela de variáveis e o dicionário.
- O dossiê sozinho sai em `dossie_<código>_<data>.json`, com os 12 primeiros dígitos do SHA-256 do conteúdo antes da extensão, como a exportação de auditoria. A minuta sai em `minuta_<código>_<data>.pdf`.
- Salvar, exportar e gerar a minuta gravam o dossiê antes: o que sai do aparelho é igual ao que ficou no banco.

### 11.3 A aba

- **Aviso fixo:** "O app organiza o dossiê e faz triagem: não aprova crédito. Quem decide é o agente financeiro, e o parecer é do profissional habilitado."
- **Dossiê:** a lista dos dossiês salvos (código, perfil e data da última gravação) e o botão "Novo dossiê". Ao abrir a aba sem dossiê em edição, o app começa um novo com o perfil MCR 2-9, que só vai para o banco quando a pessoa salva. Abaixo dos botões de salvar, um selo diz em que pé está o dossiê: "Dossiê novo, ainda não salvo" (criado agora, sem mudança), "Alterações não salvas" ou "Tudo salvo". Trocar de dossiê só pede confirmação quando há alteração não salva.
- **Operação:** os campos de `operacao`.
  - O perfil lista todos os do registro. Os perfis não carregados aparecem com essa marca, e o de estudo, com "sem avaliação de crédito".
  - Módulos fiscais vazio usa o do CAR do ponto, mostrado ao lado.
  - CAR coletivo: "não sei", "sim" ou "não".
- **Ponto:**
  - lista as análises do banco com coordenadas (amostra, data e classe). Ao escolher uma, o dossiê copia o levantamento de `escolherLevantamento`;
  - "Consultar o território agora" faz o levantamento completo das camadas e o relevo do ponto (sem mapas, como "Completar levantamentos"), grava no banco como os outros levantamentos e copia para o dossiê. O relevo vai junto porque o levantamento mais recente do ponto é o que a tabela de variáveis usa. Se nenhum serviço responder, o dossiê fica com o levantamento anterior, e a tela diz isso;
  - mostra o município, o contexto (`contextoMunicipio`: módulo fiscal, FMP, Semiárido e SUDENE), o CAR do ponto e a classe do imóvel pela área do CAR (`classeImovel`), com a conferência dos módulos fiscais (`conferirModulosCar`);
  - a lista do MMA/INPE (10.1) é consultada pelo código do CAR do ponto. Quando o ponto não tem um CAR só, a pessoa digita o código.
- **Evidências:** a pessoa escolhe o tipo e o arquivo. O app calcula o SHA-256 no aparelho e guarda só o tipo, o SHA-256, o tamanho e a data. O arquivo não é guardado nem enviado, e o nome dele não aparece em lugar nenhum. A lista mostra o tipo, o SHA-256 abreviado, o tamanho e o botão para remover.
- **Requisitos:** uma linha por linha de `avaliarDossie`, na ordem dele:
  - o título, a cláusula, o resumo, as exceções e a triagem do app (estado e nota);
  - o estado registrado, com "usar a triagem do app" como primeira opção;
  - as evidências do dossiê para marcar, com as aceitas pelo requisito listadas;
  - a justificativa, com o aviso para não escrever nome, CPF ou CNPJ;
  - a caixa "conferi a evidência com a cláusula" e os motivos das pendências da linha.
- **Requisitos do edital:** título, cláusula e resumo, com o botão para remover cada um.
- **Solo e ZARC:**
  - areia, silte e argila (%), método, tolerância e profundidade (topo e base, em cm). A argila de laboratório da análise do ponto, quando houver, aparece como referência, sem preencher o campo;
  - o resultado de `zarcSolo` com os alertas;
  - a água disponível do SoilGrids (10.3), até a base da profundidade informada ou até 100 cm, como estimativa;
  - a janela do ZARC (4.16), quando o município é de uma UF do snapshot: a cultura da tábua e o solo calculado (tipo ou classe de AD, conforme a cultura). A tábua (`zarc_ce.json`) só é lida nessa hora.
- **Irrigação:**
  - área (ha), eficiência e os 12 meses (ET0, Kc, chuva efetiva e contribuição do solo, em mm);
  - "Preencher a ET0 com a NASA POWER e o INMET" usa os 25 anos completos mais recentes (10.2) e põe nos campos, que continuam editáveis, a ET0 de cada mês já corrigida pelas estações. A chuva da POWER aparece ao lado como referência: a chuva efetiva é escolha de quem faz o projeto;
  - as versões até a 1.7.0 preenchiam a ET0 sem a correção. Quando o dossiê guardado tem mês com esse valor, a tela avisa e pede para preencher de novo e recalcular a demanda;
  - mês sem ET0 ou sem Kc fica fora do cálculo, e a tela lista esses meses. No mês que entra, chuva efetiva ou contribuição vazia vira 0 visível antes do cálculo.
- **Viabilidade:**
  - a taxa por período (%), de 1 a 30 períodos, com receita, custo, investimento, liberação e serviço da dívida. Célula vazia vira 0 visível antes do cálculo;
  - cenários sugeridos e editáveis: preço 20% menor, produção 30% menor, custo 15% maior e receita com um período de atraso. As sugestões não são regra do app nem limite de aprovação;
  - taxas de referência do BCB (10.5): meta Selic, IPCA em 12 meses e juros do crédito rural com taxas reguladas, o último valor de cada uma com a data, só como referência;
  - produção do município (10.4): milho (40122), feijão (40112), soja (40124), mandioca (40119) e caju (40330), ou códigos digitados da classificação 782, nos últimos 5 anos.
- **Resultado:**
  - a situação, com o motivo quando o dossiê está em preparação, a contagem por estado, os bloqueios e as pendências com os motivos (`ROTULOS_MOTIVO`);
  - a caixa "conferi as regras deste perfil com o texto vigente";
  - os botões "Salvar dossiê", "Exportar dossiê (JSON)" e "Minuta em PDF", e a nota da avaliação.
- A avaliação é refeita a cada mudança. A data de hoje da triagem é a do aparelho.

### 11.4 Consultas online na aba

- SoilGrids, IBGE e BCB vão por `fetch` (os três mandam CORS). POWER e INPE vão por `GeoMeteo.buscarPadrao`: no APK, pela ponte nativa; no navegador, por `fetch`.
- Toda consulta fica registrada em `fontes`, com sucesso ou não. Resposta com status diferente de 200, erro de rede ou corpo que não se lê vira `{ situacao: "falha", motivo }`.
- Na lista do MMA, só a resposta 200 com corpo vazio vale como "não consta". Falha de rede nunca vira "não consta".
- A POWER guarda a saída de `climaPower`. A ET0 de `et0Mensal` é recalculada dela quando preciso.
- Sem internet (`navigator.onLine` falso), nada é consultado e a tela avisa.

### 11.5 Minuta em PDF

`GeoMinuta.minutaPDF(ctx)`, com `ctx = { dossie, avaliacao, registro, bases, ajuste, app, data }`, devolve os bytes do PDF. `avaliacao` é a saída de `avaliarDossie`; `ajuste` é a tabela das estações do INMET (`dados/ajuste_et0.json`), obrigatória.

- **Diagramação:** a mesma do laudo (ABNT NBR 10719, folha A4, margens de 3 e 2 cm, fonte 12 e 10). Cada página tem "MINUTA" em negrito no alto, ao centro. A folha de rosto traz ainda a palavra MINUTA num quadro.
- **Folha de rosto:**
  - a entidade, o título "DOSSIÊ DE TRIAGEM PARA CRÉDITO RURAL:", o perfil e o código do dossiê;
  - o responsável técnico em branco, a preencher pelo profissional habilitado;
  - a linha do aplicativo (GeoMaker Solo, Prof. Marcelo Claro, ORCID), o município e o ano.
- Em seguida, **resumo** (NBR 6028), com a situação, a contagem e as palavras-chave, e **sumário**.
- Seções numeradas:
  1. **Identificação do dossiê:** perfil e vigência, data da operação, recursos, finalidade, módulos fiscais (digitados ou do CAR), CAR coletivo, município, contexto do município, código, datas de criação e gravação, versão do registro de normas e do app.
  2. **Situação da triagem:** a situação e o tipo de relatório, a contagem por estado (tabela), os bloqueios, as pendências com os motivos e a nota da avaliação. Com relatório `REVISAO_REGISTRADA`, diz que há parecer assinado anexado e que o app não confere a assinatura.
  3. **CAR do ponto e verificação de supressão:** o CAR do ponto (código, situação, tipo, área, módulos fiscais e data), a classe do imóvel, o cálculo do marco (4.2) e a consulta à lista do MMA/INPE.
  4. **Matriz de requisitos:** a tabela (requisito e cláusula, triagem do app, estado registrado e evidências), as notas da triagem e o quadro das evidências, com o SHA-256 inteiro, o tamanho e a data.
  5. **Solo e ZARC.**
  6. **Demanda de irrigação.**
  7. **Viabilidade e cenários,** com as taxas de referência e a produção do município, quando consultadas.
  8. **Fontes consultadas:** o levantamento do território e cada consulta online, com o endereço, a data e a situação.
  9. **Parecer técnico:** em branco, com as linhas para o texto, o local e a data, e o profissional habilitado com o registro no conselho e a assinatura. O app não preenche esta seção.
  10. **Seções não elaboradas** (A14): perímetro, área e sobreposições do imóvel; CAR × SIGEF pelo perímetro; aptidão agrícola por cultura; exceções de embargo (MCR 2-9-11 a 13); cadastro, renda e capacidade de pagamento do proponente; garantias; regularidade fundiária (matrícula e certidões); licenciamento ambiental e outorga de água; formato da instituição financeira. Também cada calculadora que não foi preenchida no dossiê.
- **Referências** (NBR 6023), em ordem alfabética (sem acento, como a NBR 6023 ordena):
  - as fontes do registro usadas pelo perfil e pelas seções preenchidas, com o link e a data de conferência como data de acesso;
  - as normas ABNT, o IBGE (apresentação tabular) e o próprio aplicativo;
  - as fontes online consultadas.
  - Duas referências com a mesma entrada no texto (mesmo autor e ano) recebem as letras a, b, c, na ordem alfabética da referência inteira.
  - **Autoria:** o órgão da fonte vira a entrada. Órgão da administração direta entra pela jurisdição ("BRASIL. Conselho Monetário Nacional", citado como "Brasil"); entidade com nome próprio entra pelo nome ("BANCO CENTRAL DO BRASIL", "IBGE", "INCRA"). Órgão fora da tabela entra como está, em maiúsculas.
  - **Ano:** o primeiro ano de quatro dígitos da publicação; sem ele, o do título; sem os dois, o ano da conferência entre colchetes ("[2026]"), como a NBR 6023 pede para data provável.
  - Só entra referência citada no texto: a minuta é desenhada uma vez para saber o que foi citado e de novo com as letras.
- `GeoMinuta.referencias(ctx)` devolve as referências citadas, já em ordem, e `GeoMinuta.numero(x, casas)` escreve o número com ponto de milhar e vírgula decimal ("..." quando não há número). Os dois servem aos testes e à conferência.
- **Valores ausentes:** usam os sinais convencionais do IBGE ("..." dado não disponível; ".." não se aplica), com a nota dos sinais.
- **Privacidade:** a minuta só lê as chaves da seção 6. Campo estranho no dossiê não aparece.
- **Linguagem:** nenhum texto diz "aprovado" ou "aprovada" (A15).

### 11.6 Testes

- `tests/js/dossie.test.js`:
  - cada função de 11.1, com os erros;
  - `normalizar` descartando nome de arquivo e de pessoa, CPF e CNPJ em todos os níveis;
  - `escolherLevantamento`;
  - o caminho completo até "apto para encaminhamento à revisão" com `avaliarDossie`;
  - a exportação sem "aprovado" nem "aprovada".
- `tests/js/minuta.test.js`:
  - MINUTA em todas as páginas;
  - a ordem das seções e o sumário;
  - margens e fontes;
  - o dossiê vazio, com as calculadoras listadas como não elaboradas e os sinais do IBGE;
  - o dossiê completo, com o SHA-256 inteiro de cada evidência, os resultados das calculadoras e as referências com a data de conferência;
  - campo estranho que não aparece;
  - nenhum "aprovado" ou "aprovada" em todas as situações, inclusive `REVISAO_REGISTRADA`.
- `tests/test_apk.py` (navegador, com os serviços simulados e as respostas gravadas da seção 10):
  - o aviso;
  - perfil, data e recursos;
  - a análise do ponto, com o levantamento parcial e depois o completo;
  - uma evidência anexada e um requisito marcado;
  - um requisito do edital sem cláusula;
  - as três calculadoras, com POWER, SoilGrids, PAM e SGS;
  - a lista do MMA com o CAR do ponto;
  - a revisão do perfil, salvar, exportar e a minuta;
  - recarregar e reabrir o dossiê;
  - a exportação de auditoria na versão 3;
  - nada com "aprovado" ou "aprovada" na tela, na exportação nem na minuta.
