/*
 * GeoMaker Solo – cartão "Análise integrada do solo" (docs/CRUZAMENTOS_ESPEC.md, A1 a A4).
 *
 * Mostra o que GeoCruza.analisar concluiu ao cruzar os dados da amostra: a classe de aptidão agrícola, cada cruzamento do mais grave ao
 * mais tranquilo, os graus de limitação da terra e o que ainda falta, com o botão do cartão que resolve. As frases são as do laudo
 * (GeoRelatorio.cruzamentos), para a tela e o PDF dizerem o mesmo. `resultado` devolve HTML; `iniciar` liga o cartão à página.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./relatorio.js"), require("./telas.js"));
  else raiz.GeoTelaCruzamentos = fabrica(raiz.GeoRelatorio, raiz.GeoTelas);
})(typeof self !== "undefined" ? self : this, function (R, Telas) {
  "use strict";

  var S = R.cruzamentos, esc = Telas.esc, NIVEIS = ["alerta", "atencao", "informativo", "favoravel"], PILL = { alerta: " baixa", atencao: " moderada", informativo: "", favoravel: " alta" };
  // onde cada dado que falta se resolve; a água no solo precisa do clima antes
  var CARTOES = [["cartao-meteo", "Ir para a meteorologia", ["clima"]], ["cartao-onr", "Ir para o levantamento", ["declive", "mapa", "ndvi"]], ["cartao-agua", "Ir para a água no solo", ["ecw"]]];

  function maiuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function aptidao(x, T) {
    var a = x.r.aptidao, t = T.filter(function (i) { return i.id === "aptidao"; })[0];
    if (!a) return '<p class="alerta">Ainda não dá para dizer a classe de aptidão agrícola: ' + esc(S.faltaDaAptidao(x)) + ".</p>";
    return '<p class="situacao"><b>Aptidão agrícola: ' + esc(a.simbolo) + "</b> " + esc(maiuscula(S.nomeDaTerra(a))) + ". " + esc(t.fazer) + "</p>";
  }
  function itens(T, citar) {
    return T.filter(function (t) { return t.id !== "aptidao"; }).sort(function (a, b) { return NIVEIS.indexOf(a.nivel) - NIVEIS.indexOf(b.nivel); }).map(function (t) {
      return '<details class="lab"' + (t.nivel === "alerta" ? " open" : "") + '><summary><span class="nome-calibracao">' + esc(t.titulo) + '</span> <span class="pill' + PILL[t.nivel] + '">' + t.rotulo + "</span></summary>" +
        '<p class="sub">' + esc(t.achado) + '</p><dl class="conta"><dt>O que fazer</dt><dd>' + esc(t.fazer) + "</dd><dt>Por que importa</dt><dd>" + esc(t.porque) + "</dd><dt>Fonte</dt><dd>" + esc(citar(t.cit)) + "</dd></dl></details>";
    }).join("");
  }
  function graus(x) {
    var a = x.r.aptidao;
    if (!a) return "";
    return '<details class="lab"><summary>Graus de limitação da terra</summary><p class="dica">Nível A: trabalho braçal, sem insumos. B: insumos e práticas simples. C: máquinas e práticas intensivas. Em vermelho, o que decide a classe, contada sem irrigação.</p>' +
      '<div class="rolagem"><table class="tabela grade-tabela numeros" id="integrada-graus"><thead><tr><th>Limitação</th><th>A</th><th>B</th><th>C</th></tr></thead><tbody>' + S.graus(x).map(function (g) {
        return "<tr><td>" + esc(g.nome) + "</td>" + g.graus.map(function (n, i) { return "<td" + (g.limita[i] ? ' class="nao"' : "") + ">" + esc(n) + "</td>"; }).join("") + "</tr>";
      }).join("") + "<tr><td><b>Classe para lavouras</b></td>" + ["A", "B", "C"].map(function (n) { return "<td><b>" + esc(a.lavoura[n]) + "</b></td>"; }).join("") + "</tr></tbody></table></div></details>";
  }
  function faltas(x) {
    var f = x.r.faltas, nomes = f.reduce(function (v, i) { return v.concat(i.falta); }, []), semClima = nomes.indexOf("clima") >= 0;
    if (!f.length) return "";
    return '<h3>Falta para completar</h3><ul class="motivos">' + S.faltas(x).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" +
      '<div class="acoes">' + CARTOES.filter(function (k) { return !(semClima && k[0] === "cartao-agua") && k[2].some(function (n) { return nomes.indexOf(n) >= 0; }); }).map(function (k) {
        return '<button type="button" class="botao" data-ir="' + k[0] + '">' + k[1] + "</button>";
      }).join("") + "</div>";
  }

  /* c: { res, analise, territorio, agua: { resultado } }; citar(ids) devolve as chaves de citação. */
  function resultado(c, citar) {
    var x = S.calcular(c), T = S.textos(x);
    return aptidao(x, T) + itens(T, citar) + graus(x) + faltas(x) + '<p class="dica">É uma triagem: cada resposta de campo, análise de laboratório ou consulta nova refaz os cruzamentos. O laudo traz o gráfico do ano, as contas e as referências.</p>';
  }

  // -------------------------------------------------------------- ligação à página --
  /* dep: { $, contexto(), citar(ids) }; contexto() devolve { res, analise, territorio } da análise mostrada, ou null. */
  function iniciar(dep) {
    var mostrado = "";
    function bloco() {
      mostrado = "";
      return '<section class="cartao" id="cartao-integrada"><h2>Análise integrada do solo</h2><div id="integrada-resultado"><p class="sub" role="status">Cruzando os dados da amostra…</p></div></section>';
    }
    /* `agua` é o resultado que o cartão da água acabou de calcular: ele chama aqui a cada mudança. */
    function atualizar(agua) {
      var c = dep.contexto(), el = dep.$("integrada-resultado"), h;
      if (!c || !el) return;
      h = resultado(Object.assign({ agua: { resultado: agua } }, c), dep.citar);
      if (h === mostrado) return;
      el.innerHTML = h;
      mostrado = h;
    }
    return { bloco: bloco, atualizar: atualizar };
  }

  return { resultado: resultado, iniciar: iniciar };
});
