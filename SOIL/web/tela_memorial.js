/*
 * GeoMaker Solo – "Contas conferidas", no cartão do laudo (docs/PROVAS_ESPEC.md, camada E).
 *
 * Mostra as contas que o app refez por outro caminho, com as mesmas frases do Apêndice A do laudo.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./relatorio.js"), require("./telas.js"));
  else raiz.GeoTelaMemorial = fabrica(raiz.GeoRelatorio, raiz.GeoTelas);
})(typeof self !== "undefined" ? self : this, function (R, Telas) {
  "use strict";
  var S = R.memorial, esc = Telas.esc;

  /* HTML da lista: as contas que não conferem vêm primeiro. `x` é o contexto do laudo. */
  function resultado(x) {
    if (!x || !x.res) return "";
    var r = S.calcular(x), certas = r.n - r.falhas.length, robustez = S.fraseRobustez(x.agua ? x.agua.resultado : null);
    var ordem = r.falhas.concat(r.itens.filter(function (i) { return i.ok; }));
    return (r.falhas.length ? '<p class="alerta">Das ' + r.n + " contas refeitas, " + esc(S.situacao(r)) + ".</p>" : "") +
      '<details class="lab"><summary><span class="nome-calibracao">Contas conferidas</span> <span class="pill ' + (r.falhas.length ? "baixa" : "alta") + '">' + certas + " de " + r.n + "</span></summary>" +
      '<p class="sub">Antes do laudo, o app refaz estas contas por um caminho diferente do que gerou cada número. O Apêndice A do laudo traz a lista completa e o que foi provado.</p>' +
      '<dl class="conta">' + ordem.map(function (i) {
        return "<dt>" + esc(i.nome) + (i.ok ? "" : ": não confere") + "</dt><dd>No laudo, " + esc(S.escrever(i, "laudo")) + "; refeita, " + esc(S.escrever(i, "refeito")) + ". " + esc(i.caminho) + "</dd>";
      }).join("") + (robustez ? "<dt>Se os dados de entrada errarem</dt><dd>" + esc(robustez) + "</dd>" : "") + "</dl></details>";
  }

  /* `dep` = { $, contexto() }: o contexto do laudo, ou null sem análise na tela. */
  function iniciar(dep) {
    var ultimo = null;
    function bloco() { ultimo = null; return '<div id="contas-laudo"></div>'; }
    function atualizar() {
      var el = dep.$("contas-laudo"), x = el ? dep.contexto() : null;
      if (!el) return;
      var html = resultado(x);
      if (html !== ultimo) { el.innerHTML = html; ultimo = html; }
    }
    return { bloco: bloco, atualizar: atualizar };
  }

  return { resultado: resultado, iniciar: iniciar };
});
