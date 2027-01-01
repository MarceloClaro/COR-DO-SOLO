# Fichamento 26 — Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure

ROBERTS, D. R. *et al.* Cross-validation strategies for data with temporal, spatial, hierarchical, or phylogenetic structure. **Ecography**, [*S. l.*], v. 40, n. 8, p. 913-929, 2017. DOI: https://doi.org/10.1111/ecog.02881.

- **DOI:** https://doi.org/10.1111/ecog.02881 (ativo em 29/12/2026, resposta 302 do doi.org)
- **Como foi lida:** Lido somente o resumo publicado. O texto completo não foi lido.
- **PDF:** Acesso por assinatura. Caminhos legais: Portal de Periódicos da CAPES (acesso CAFe), biblioteca da instituição, comutação bibliográfica (COMUT) ou pedido aos autores.

## Objetivo

Orientar a escolha da validação cruzada quando os dados têm estrutura no tempo, no espaço ou em grupos.

## Método

Revisão da literatura de ecologia, simulações e estudos de caso que comparam a separação ao acaso com a separação em blocos.

## Resultados

Separar ao acaso subestima o erro de previsão, às vezes muito. A validação em blocos é quase sempre mais adequada quando se quer prever em situação nova, mas pode forçar o modelo a extrapolar.

## Trechos literais

> when performing cross‐validation, these structures are regularly ignored, resulting in serious underestimation of predictive error

— Resumo

**Tradução:** ao fazer a validação cruzada, essas estruturas costumam ser ignoradas, o que resulta em grave subestimação do erro de previsão

**Por que importa:** Justifica deixar de fora estações e levantamentos inteiros, em vez de dias ou perfis sorteados.

> may also unwittingly induce extrapolations by restricting the ranges or combinations of predictor variables available for model training, thus overestimating interpolation errors

— Resumo

**Tradução:** também pode, sem querer, induzir extrapolações ao restringir as faixas ou combinações de variáveis disponíveis para o ajuste, superestimando os erros de interpolação

**Por que importa:** Mostra o outro lado: a separação em blocos pode exagerar o erro, ponto que os artigos também reconhecem.

## Limites

Os exemplos são de ecologia. O tamanho certo do bloco depende de cada caso, e o texto não dá um número pronto.

## Onde aparece no artigo 1

- **A1-22** (2.6. Validação e análise estatística): Deixar de fora estações inteiras, e não dias sorteados, evita o otimismo de validar com dados do mesmo lugar (Roberts et al., 2017).

_Fichamento e resenha preparados com apoio de inteligência artificial (Claude, Anthropic), a partir das fontes indicadas. Leia a obra e ajuste este texto antes de assinar o artigo._
