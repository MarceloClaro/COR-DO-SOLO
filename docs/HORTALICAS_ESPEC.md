# Hortaliças para horta escolar e agricultura familiar (GeoMaker Solo 1.8.0)

Especificação (SDD) do pedido: "amplie os cultivos de hortaliças escolares a agricultura familiar", "apropriado para cada
combinação de fatores cruzados".

O app tratava "Hortaliças" como uma cultura só. Agora são **48 hortaliças**, cada uma com a sua temperatura, época por
região, solo, drenagem, profundidade, sal, correção, adubo, água e produção por metro quadrado. A lista nunca é fixa:
muda com cada combinação de solo, relevo, clima, água, região e mês. Toda exclusão diz o motivo.

Módulos: `web/hortalicas.js` (UMD ES5, `GeoHorta`, só números e decisões) e o gêmeo `geomaker_solo/hortalicas.py`;
`web/laudo_hortalicas.js` (frases e quadros do laudo); `web/tela_hortalicas.js` (cartão do app, com as mesmas frases).
Tabela em `dados/hortalicas.json`, gerada por `ferramentas/gerar_hortalicas.py`.

## 1. Fontes conferidas (dezembro de 2026)

| Assunto | Fonte | O que se usa |
| --- | --- | --- |
| Época de plantio por região | Embrapa Hortaliças; Sebrae, 2010 (*Catálogo brasileiro de hortaliças*); Reyes et al., 2019 (*Hortas pedagógicas*, Tabela 2 do Anexo, p. 109 e 110) | meses mais recomendados, ciclo |
| Couve-chinesa, nabo e taro | Clemente, 2015 (*Produção de hortaliças para agricultura familiar*, Tabela 8, p. 54 a 56) | as três faltam no manual de 2019 |
| Espaçamento, tipo de plantio e produção por m² | Reyes et al., 2019 | por hortaliça |
| Adubo de plantio (N, P₂O₅, K₂O) e adubo orgânico | Clemente, 2015, Tabelas 1 e 6 (p. 41, 46 e 47); regra geral: Reyes et al., 2019, p. 30 e 31 | kg/ha → g/m² (÷ 10); kg/m² |
| Temperatura, textura, drenagem e profundidade | FAO EcoCrop (cópia pública da base; código de cada espécie no JSON) | limites ótimos e absolutos |
| Método da temperatura | Ramirez-Villegas, Jarvis e Läderach, 2013; classes em Le Page et al., 2017 | trapézio; 40% ou mais é adequado, abaixo é marginal, 0 não serve |
| Regras próprias de cada espécie | Embrapa Hortaliças; Sebrae, 2010 | noites acima de 20 °C e a batata; altitude da mandioquinha-salsa; solos preferidos; cuidados |
| pH ideal, V% e tolerância à acidez | Puiatti, 2019 (UFV), Tabela 4.4, p. 68 | por hortaliça |
| V% do Boletim 100 do IAC | Costa, Ferreira e Araújo, 2008 (Embrapa Roraima), Tabela 16, adaptada de Raij et al., 1997 | por hortaliça |
| Kc, raiz, fração p e tolerância a sais | Pereira et al., 2025 (FAO 56, 2ª ed.), Tabelas 6.1, 6.2, 8.1, 8.2, 8.8 e 8.9 | água e perda por sal |
| Profundidade efetiva das raízes | portarias do ZARC (alho 25 cm, cebola e tomate 30 cm, melão e melancia 40 cm) | a menor entre ela e a da FAO |
| Temperatura amena | Embrapa Hortaliças; Sebrae, 2010 | 22 espécies descritas como de 15 a 25 °C: acima de 25 °C, com cuidado |
| CE do solo pela CE da água | Ayers e Westcot, 1985 (FAO 29) | CEes = 1,5 · CEa (o mesmo do módulo da água) |
| Escolha do local | Reyes et al., 2019, p. 12 e 13; Embrapa Hortaliças, Circular Técnica 155 | plano ou pouco inclinado, sem encharcar; em declive, canteiros em nível |
| Venda para a escola | Lei nº 11.947/2009, art. 14, com a redação da Lei nº 15.226/2025 | 45% dos recursos do PNAE desde 1º/1/2026 |

**Divergências entre as fontes** (guardadas no JSON e ditas no laudo):

- Batata-doce no Nordeste e no Norte: o catálogo de 2010 dá o ano todo; o manual de 2019 marca "não recomendável".
- Moranga no Norte: o manual dá o ano todo; o catálogo marca "não recomendável".
- Regra: vale o mês que as duas fontes recomendam; quando uma recomenda e a outra não recomenda a região, valem os meses
  da que recomenda, com o aviso, e a hortaliça nunca sai como "indicada" sem ressalva naquela região.
- V% alvo: o IAC usa 80% onde a UFV usa 70%. A dose de calcário sai como faixa entre os dois.

## 2. Temperatura e época

- **Região**: pela unidade da federação do município do ponto; sem o mapa, pelo código do IBGE do município; sem os dois, a
  que a pessoa escolher. O app nunca deduz a região sozinho.
- **Meses do ciclo** quando se planta no mês m: de m a m + ⌈ciclo máximo / 30⌉ − 1.
- **Aptidão térmica** s do mês, com T = (Tmáx + Tmín) / 2 das normais e os limites da FAO: 0 fora dos limites absolutos, 1
  dentro da faixa ótima, linear entre elas. Vale o **pior** mês do ciclo.
- **Altitude**: a temperatura da NASA é a da altitude média da célula. O app a leva à altitude do terreno com 6,5 °C por
  quilômetro (atmosfera padrão). Conferido com 172 estações convencionais do INMET (1991 a 2020), que não entram no
  cálculo: o erro (RMSE) da temperatura média mensal cai de 1,31 para 1,05 °C; onde a diferença de altitude passa de 300 m,
  de 2,80 para 0,97 °C (`ferramentas/conferir_temperatura.py`).
- **Temperatura amena**: nas 22 espécies que a Embrapa descreve como de até 25 °C, um mês mais quente que isso é "com
  cuidado", mesmo dentro da faixa ótima da FAO. A cultivar de verão não tem esse limite.
- **Batata**: dois meses do ciclo ou mais com mínima média acima de 20 °C impedem (a Embrapa fala em mais de 60 dias).
- **Mandioquinha-salsa**: abaixo de 800 m no Sudeste e no Centro-Oeste e de 500 m no Sul, impede.
- **Nível do mês**: 2 (não plantar) se a época não é a recomendada para a região, se s = 0 ou se uma das duas regras
  acima impede; 1 (com cuidado) se 0 < s < 0,4 ou se as fontes divergem; 0 (época boa) nos outros.
- Sem o município, a época não é avaliada; sem as normais, vale só o calendário. Os dois casos são ditos.

## 3. Solo e água

Nível 0 livre, 1 com manejo, 2 impede.

| Fator | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Textura | média, ou na faixa ótima da espécie | arenosa ou argilosa fora da faixa ótima | argilosa fora da faixa aceita, com drenagem imperfeita ou má |
| Drenagem (espécie de solo seco) | boa | moderada ou imperfeita | má |
| Drenagem (agrião e taro) | má ou imperfeita | boa ou moderada | – |
| Profundidade | espécie de raiz curta com 50 cm ou mais; média com 50 cm ou mais; todas acima de 100 cm | raiz curta em solo raso; raiz funda entre 50 e 100 cm | raiz média ou funda em solo raso |
| Pedras (só raízes e tubérculos) | classe sem pedregosidade típica | classe com pedregosidade | – |
| Declive | até 8% | 8% a 20% | acima de 20% |
| Sais | rendimento esperado de 90% ou mais | de 50% a 90% | abaixo de 50% |
| Sódio trocável | PST < 6% | 6% a 15%; ou sem medida em classe com sódio | 15% ou mais |
| Altitude (mandioquinha-salsa) | acima do mínimo da região | sem medida | abaixo do mínimo |

- **Rendimento com sal**: 100 − b · (CEes − limiar), com o menor limiar e o maior b da faixa publicada (o lado seguro).
  Espécie sem curva publicada usa a de outra da mesma classe de tolerância: a alface nas moderadamente sensíveis e a cenoura
  nas sensíveis e nas sem classe. O laudo diz quando isso acontece.
- **Textura**: a Embrapa dá a textura média como a ideal da horta. A "textura pesada" que a FAO exclui é a argila que
  encharca: só impede onde a drenagem é imperfeita ou má (critério do app, dito no laudo).
- **Declive**: os limites 8, 20% são os da suscetibilidade à erosão de Ramalho Filho e Beek (1995).
- O que falta (declive sem mapa nem resposta, sal sem medida) é dito como falta, nunca vira valor.

## 4. Veredito

O **pior** fator decide: algum nível 2 → **não indicada**, com o motivo; algum nível 1 → **com manejo**, com o que fazer;
todos 0 → **indicada**. O nível da época é o do melhor mês do ano. Acidez, adubo e rega **não** rebaixam: são o preparo
normal de toda horta e saem como dose.

**Cuidados comuns**: o que o local impõe a três em cada quatro hortaliças ou mais (por exemplo, canteiro em nível num
terreno inclinado) é dito uma vez, com as que ficam de fora. O nível **próprio** de cada uma, sem esses cuidados, é o que
separa uma da outra na lista.

Garantias testadas por varredura de todas as combinações:

1. nenhuma hortaliça "indicada" tem fator de nível 1 ou 2, e nenhuma "com manejo" tem fator de nível 2;
2. toda "não indicada" traz pelo menos um motivo, e toda "com manejo", pelo menos um cuidado;
3. piorar um fator (menos drenagem, menos profundidade, mais declive, mais sal) nunca melhora o veredito;
4. nenhum mês fora da época oficial da região sai como mês de plantio;
5. a lista muda quando a combinação muda.

## 5. Doses e água por metro quadrado

- **Calcário** (g/m²) = 100 · (V2 − V1) · T / PRNT, com V2 da UFV e do IAC (faixa); 0 se V1 ≥ V2 ou pH ≥ o ideal máximo. V1
  e T do laboratório, senão da classe (dito). Aplicar 90 dias antes (Reyes et al., 2019).
- **Adubo orgânico** (kg/m²) e **N, P₂O₅ e K₂O** (g/m²) do plantio, por hortaliça. Sem linha própria, vale a regra geral
  (3 a 7 kg/m² de composto ou esterco curtido; 100 g/m² de 4-30-16).
- **Produto comercial** (g/m²) = dose do nutriente ÷ teor: ureia 45% de N, superfosfato simples 18% de P₂O₅ e cloreto de
  potássio 58% de K₂O (Costa; Ferreira; Araújo, 2008, Tabelas 8 a 10).
- **Cobertura**: aos 20 dias nos ciclos de 60 dias, e aos 45 e 60 dias nos de 100 a 120; para 100 g/m² da fórmula no plantio,
  10 g/m² de sulfato de amônio ou 5 g/m² de ureia ao todo (Reyes et al., 2019).
- **Rega**: ETc = Kc do meio do ciclo × ET0 do mês mais exigente do ciclo; 1 mm = 1 L/m². Por vez, até p · AD · Zr (o menor
  Zr publicado); intervalo = lâmina ÷ ETc. A fração p é corrigida pela ETc, como no módulo da água.
- **Rega do ciclo** (L/m²) = soma, nos meses do ciclo, do que falta para Kc · ET0 depois da chuva. A chuva é a do ano seco
  (a que é superada em quatro de cada cinco anos) quando o plano de água a tem; senão, a normal, e o laudo diz qual. É
  teto: usa o Kc do meio do ciclo o tempo todo. "Sequeiro" só quando a chuva cobre todos os meses do ciclo.
- Espécie sem Kc na FAO usa a alface como referência (Kc 1,05; p 0,30; raiz 30 cm), com a marca.

## 6. Laudo e app

- **Laudo**, seção "Hortaliças para horta escolar e agricultura familiar", depois da análise integrada: como a lista foi
  feita; quadro do local; quadro do calendário de 12 meses das indicadas e com manejo; quadro das doses por m²; quadro das não
  indicadas com o motivo; rotação por família; venda para a escola; limites.
- **App**, cartão "Hortaliças", depois da análise integrada, com atalho: o que plantar no mês escolhido (começa no mês da
  análise), quantas servem, os cuidados comuns, a ficha de cada uma (época, plantio, calcário, adubo em produto comercial e
  rega), as não indicadas com o motivo e o que falta, com o botão do cartão que resolve. Quando o mapa não diz o estado, o
  cartão pergunta a região. O mês e a região escolhidos ficam guardados com a análise e valem no laudo.

## 7. Limites

- A época oficial é por região, não por município: o Nordeste tem serra e sertão. A temperatura do ponto corrige parte disso.
- As normais da NASA têm célula de cerca de 50 km. A correção por altitude tira a maior parte do erro em serra, mas não vê
  baixada fria, encosta sombreada nem vento.
- Dias longos (alho, cebola), cultivar, pragas, preço e gosto da comunidade não entram. A assistência técnica local decide.
- A base EcoCrop é mundial e antiga; onde a Embrapa descreve a espécie, vale a Embrapa.
