# Calibração da cor no celular (folha branca, aparelho e relatório)

Pedido: "no ambiente que vai tirar foto do solo, tirar primeiro a foto de uma folha comum branca (Chamequinho) como
calibrador da luz do local"; "sistema de calibração para aparelhos móveis para ajustar a classificação"; "relate as
calibrações usadas por causa do celular, com cálculos e contraprovas". Módulos: `web/calibracao.js` (`GeoCalibracao`),
`geomaker_solo/calibracao.py` e `dados/calibracao.json`.

## 1. O que o celular altera

A cada foto a câmera decide sozinha a exposição e o branco, aplica curva de tom e comprime. O mesmo solo sai com cores
diferentes em aparelhos e luzes diferentes. Medições publicadas:

| Estudo | Condição | Erro |
|---|---|---|
| Gómez-Robledo et al. (2013) | luz controlada, 1 aparelho | 3,75 ± 1,81 unidades CIELAB |
| Li et al. (2025), Tabela 3, 30 solos, 4 aparelhos, 6 luzes | sem calibrar | valor −0,04 a −1,08 (desvio 0,59 a 0,89); croma −0,43 a −0,67 (0,85 a 1,10) |
| Li et al. (2025), mesma tabela | com cartela de 24 cores na foto | valor −0,32 a −0,55 (0,29 a 0,42); croma −0,39 a −0,54 (0,66 a 1,00) |
| Fan et al. (2017) | cartão cinza na foto | "tão bom quanto" a leitura na carta de Munsell |
| Nodi et al. (2023) | vários aparelhos | cada modelo precisa do próprio ajuste |

### Erro de cor usado pelo app (desvio por canal CIELAB)

Nas fichas do app, 1 unidade de valor = 10,09 de L\*, 1 de croma = 6,05 de C\* e o erro de matiz vale perto de 3 (com
cartela) ou 4 (sem). Com o erro quadrático médio dos quatro aparelhos de Li et al. (2025):

- **com papel branco: 4,0** = raiz((3,7² + 5,1² + 3²)/3), de valor 0,36 e croma 0,85;
- **sem papel: 7,5** = raiz((10,4² + 6,8² + 4²)/3), de valor 1,03 e croma 1,125, com o viés dentro;
- **aparelho calibrado:** o erro que a própria calibração mediu, nunca menor que **2,35** = 3,75/raiz(8/π), o melhor
  resultado publicado com luz controlada.

O valor com papel vem de uma cartela de 24 cores, e a folha é uma referência só; por isso o app pede luz difusa e avisa
do limite (Li et al.: "a single color reference will not work because one can only make a shift").

## 2. A folha branca não é neutra

O papel de escritório tem branqueador óptico: absorve ultravioleta e devolve azul. O app tratava a folha como cinza
neutro (0,85 nos três canais) e amarelava o solo.

| Luz | Cor da folha (CIELAB) | Condição da medida |
|---|---|---|
| Ao ar livre | 94 / 2 / −10 | M1, com ultravioleta, D50, 2° |
| Local fechado | 95 / 0 / −2 | M0, com pouco ultravioleta, D50, 2° |

No branco do app (D65, adaptação de Bradford) elas viram 94,1 / 3,0 / −9,9 e 95,0 / 0,2 / −2,0.

Fonte: bvdm, MediaStandard Print 2018, papel não revestido sem pasta mecânica. Confirmam o branqueador: ICC (condição
PC5) e DIN 33872 (desvio típico de 10 CIELAB em D65). Não há ficha técnica pública do Chamequinho com a cor; vale a
categoria do papel, e o app diz isso.

Medido em 273 fichas de solo: tratar a folha como neutra ao ar livre desloca a cor em ΔE 4,5 em média (percentil 90 de
7,1), quase todo em b\* (+4,4), o que dá 0,7 página de matiz para o amarelo. Em local fechado o desvio é pequeno (ΔE 1,0).

**Regra.** ganho(canal) = alvo(canal) / luz linear da folha na foto (canal), entre 0,5 e 5,0. O limite antigo, 3,0, cortava o
ganho de uma folha aceita (L\* de 55 pede até 4,5) e errava o branco. O alvo é a cor da folha na
luz informada, em sRGB linear: ar livre [0,828; 0,846; 1,018]; local fechado [0,865; 0,877; 0,908].

## 3. Passo a passo no app

1. **Foto da folha** no lugar da coleta, com a folha ocupando o quadro. O app confere: luz pareja (razão entre a região
   mais clara e a mais escura até 1,10; avisa até 1,25; recusa acima), folha estourada (mais de 2% dos pixels com canal
   em 250 ou mais), folha escura (L\* abaixo de 55), objeto que não é branco (croma acima de 25) e luz muito colorida
   (algum ganho no limite).
2. **Foto do solo sobre a mesma folha**, com um pedaço dela visível. O app procura a folha sozinho e marca o ponto; a
   pessoa pode tocar em outro. Os ganhos saem **desta** foto.

**Por que a folha precisa aparecer de novo.** Fotografada sozinha, a folha enche o medidor da câmera e sai cinza; o solo
sozinho também. Com a folha exposta como cinza médio (0,18) o ganho seria 4,7, e um solo de valor 4 sairia com
valor perto de 8.
A primeira foto serve para conferir a luz do local e para medir quanto o celular mudou entre as fotos.

**Contraprova.** O app compara a folha das duas fotos: mudança de branco (razões R/G e B/G) e de exposição (log2 da
razão de G). Mais de 50% de mudança de branco indica outra luz ou outro objeto, e o app pede para refazer.

**Ar livre ou local fechado.** Pergunta com sugestão pelo EXIF: EV100 = log2(N²/t) − log2(ISO/100), descontada a
refletância do assunto; 10 ou mais sugere ar livre. A pessoa pode mudar.

## 4. Calibração do aparelho (opcional)

Para quem tem uma referência de várias cores. Pares (cor na foto depois da folha, cor conhecida) de três origens:
fichas da carta de Munsell para solos; cartela ColorChecker Classic de 24 cores, pelos quatro cantos; solo cuja cor foi
lida na carta. Impresso caseiro e tela não valem como referência.

- **Modelos** em CIELAB: nenhum; reta por canal (6 pares ou mais, com L\* variando 20 ou mais); transformação afim
  completa (12 pares ou mais). A reta de um canal só entra se as cores variam nele (variância de 4 ou mais); a afim, se
  cada canal ainda varia 4 ou mais depois de descontado o que os outros dois explicam.
- **Escolha** pelo erro dos pares deixados de fora (um por vez; por foto quando há três fotos ou mais): vale o modelo
  mais simples dentro de um erro padrão do melhor, e só se ele errar menos que não corrigir.
- **Erro do aparelho** = raiz do erro quadrático médio por canal dos pares deixados de fora, no mínimo 2,35. É ele que
  define o peso da cor na classificação (`docs/CLASSIFICACAO_ESPEC.md`, seção 5).
- **Uso**: só com a folha na foto e com o mesmo fabricante e modelo no EXIF, ou com a confirmação da pessoa. Fora disso
  o perfil não entra e o motivo aparece.
- A cartela tem cores muito fora da gama dos solos; entram as que ficam a até 20 unidades de alguma ficha de solo e os
  seis cinzas (13 das 24).

## 5. Relatório das calibrações (app e laudo)

`GeoCalibracao.relatorio(res, extras)` devolve um item por correção, cada um com: por que o celular a exige, fórmula,
conta com os números desta foto, resultado, contraprova por outro caminho, situação e fonte.

| Item | Contraprova |
|---|---|
| Luz do local (folha sozinha) | folha da foto do solo |
| Branco e exposição | ganhos aplicados à folha devolvem a cor conhecida; cor e classe sem a correção |
| sRGB → CIELAB | caminho inverso devolve a cor |
| Ficha de Munsell | ficha mais próxima pela CIEDE2000, outra métrica |
| Seco → úmido | erro medido em levantamentos que não entraram no ajuste |
| Pixels descartados | aproveitados + descartados = total |
| Erro simulado da câmera | ΔE médio das simulações contra σ·raiz(8/π) |
| Peso da cor na classificação | cobertura e erro de calibração medidos |
| Perfil do aparelho | erro dos pares deixados de fora, antes e depois |
| O que não foi corrigido | curva de tom, HDR e nitidez da câmera; uma referência só |

## 6. Critérios de aceite

1. A folha corrigida fica a menos de 0,5 de ΔE da cor conhecida quando nenhum ganho bate no limite.
2. Os alvos em JS e Python são iguais (1e-12) e reproduzem [0,828; 0,846; 1,018] e [0,865; 0,877; 0,908].
3. Folha com degrau de luz de 30% é recusada; com 15%, aceita com aviso; uniforme, aceita sem aviso.
4. A folha é achada na borda da foto do solo com fundo de grama, de solo claro e de madeira; sem folha, `null`.
5. Aparelho simulado com viés conhecido: a calibração reduz o erro deixado de fora e recupera o viés.
6. Aparelho sem viés: escolhe "nenhum" e não piora a cor.
7. Pares insuficientes, repetidos ou só escuros: recusa a reta e a transformação afim e diz o que falta.
8. O erro devolvido nunca é menor que 2,35, e o motor usa o perfil só com a folha na foto.
9. Todo item do relatório tem fórmula, conta, contraprova e fonte; nenhum mostra `NaN` ou `undefined`.
10. Sem EXIF, nada quebra: a sugestão de luz some e a pergunta continua.

As contas usam a luz linear sem cortar em 1: a folha corrigida ao ar livre passa de 1 no azul (1,018), e cortá-la erraria a
contraprova. Os limites da busca da folha (`busca`) e as mensagens (`textos`) ficam em `dados/calibracao.json`.

## 7. Telas do app (1.8.0)

Módulos: `web/telas.js` (`GeoTelas`, só HTML e texto, sem tocar na página), `web/tela_calibracao.js` (diálogo do aparelho)
e `web/app.js` (estado e toques).

- **Cartão 1, Folha branca.** Luz do lugar (ao ar livre ou local fechado), foto da folha e a medida: cor na foto, cor
  corrigida e o próximo passo ou o que refazer. A foto da folha sozinha não corrige o solo.
- **Cartão 2, Foto da amostra.** Ao abrir a foto, o app procura a folha, marca o ponto e liga a correção. O toque troca o
  ponto. Se a folha das duas fotos não combina, o ponto achado sozinho não é usado; o tocado pela pessoa vale, com aviso.
- **O que você vê no campo.** As perguntas de `perguntas` (`dados/solos_sibcs.json`), com "Não sei" marcado, e o acerto
  esperado com as respostas dadas, que muda a cada toque.
- **Calibrar este celular.** Fotos com a folha visível; fichas da carta de Munsell (toque e notação) ou a cartela de 24
  cores (quatro toques). O app ajusta, mostra o erro antes e depois e guarda na loja `calibracoes`.
- **Resultado.** Acerto medido, ordens, conta aberta das três primeiras classes e o cartão "Cor do celular" com os dez
  itens da seção 5.
- **Banco v5.** Loja `calibracoes`: calibrações de aparelho (`tipo` "aparelho") e o relatório de cada análise (`tipo`
  "analise", com o ponto da folha, os ganhos e os dez itens). Sai na exportação para auditoria.

Critérios:

1. O acerto esperado no formulário é igual ao que o motor devolve depois da análise com as mesmas entradas.
2. A análise usa a folha, a luz, a calibração do celular e as respostas de campo; o laudo e a tela mostram as mesmas
   calibrações.
3. Folha estourada no ponto tocado é recusada, com o motivo.
4. Foto nova depois de uma análise com respostas: o app avisa que elas são da amostra anterior e oferece limpar.
5. Calibração de outro aparelho não entra; sem o modelo na foto ou na calibração, a pessoa confirma.
6. Todo texto vindo da foto ou da pessoa sai escapado.
