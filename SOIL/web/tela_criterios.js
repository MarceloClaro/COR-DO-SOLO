/*
 * GeoMaker Solo – "Critérios do SiBCS", no cartão da classificação (docs/CRITERIOS_ESPEC.md, A1).
 *
 * Mostra o que o livro exige das três classes mais prováveis e o que esta amostra mostra, com as mesmas frases do laudo. Atualiza-se
 * quando o laboratório ou o cartão da água mudam; nunca muda a classe.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./relatorio.js"), require("./telas.js"));
  else raiz.GeoTelaCriterios = fabrica(raiz.GeoRelatorio, raiz.GeoTelas);
})(typeof self !== "undefined" ? self : this, function (R, Telas) {
  "use strict";
  var S = R.criterios, esc = Telas.esc, COR = { atende: " alta", nao_atende: " baixa", incerto: " moderada", falta: "", perfil: "" };

  function pill(cor, texto) { return '<span class="pill' + cor + '">' + esc(texto) + "</span>"; }
  /* O que se lê com o cartão fechado: quantos critérios medidos a classe mais provável não atende. */
  function selo(k) {
    if (k.contradita) { var n = k.itens.filter(S.medido).length; return pill(" moderada", n + (n === 1 ? " não atendido" : " não atendidos")); }
    return k.itens.some(function (i) { return i.situacao === "atende"; }) ? pill(" alta", "nada contra") : pill("", "falta dado");
  }

  /* HTML da conferência; `x` = { res, analise, agua }, o contexto do laudo. */
  function resultado(x) {
    if (!x || !x.res) return "";
    var r = S.calcular(x), peso = S.frasePeso(r);
    return '<details class="lab"><summary><span class="nome-calibracao">Critérios do SiBCS</span> ' + selo(r.classes[0]) + "</summary>" +
      '<p class="sub">' + esc(S.fraseTopo(r) + " " + S.fraseContra(r)) + "</p>" + (peso ? '<p class="sub">' + esc(peso) + "</p>" : "") + '<p class="sub">' + esc(S.fraseFaltas(r)) + "</p>" +
      '<dl class="conta">' + S.linhas(r).map(function (i) {
        return "<dt>" + esc(i.exige) + "</dt><dd>" + pill(COR[i.situacao], S.ROTULO[i.situacao]) + " " + esc(i.nesta) + ". Exigido em " + esc(i.classes) + ".</dd>";
      }).join("") + "</dl></details>";
  }

  /* `dep` = { $, contexto() }: o contexto do laudo, ou null sem análise na tela. */
  function iniciar(dep) {
    var ultimo = null;
    function bloco() { ultimo = null; return '<div id="criterios-sibcs"></div>'; }
    function atualizar() {
      var el = dep.$("criterios-sibcs"), x = el ? dep.contexto() : null;
      if (!el) return;
      var html = resultado(x);
      if (html !== ultimo) { el.innerHTML = html; ultimo = html; }
    }
    return { bloco: bloco, atualizar: atualizar };
  }

  return { resultado: resultado, iniciar: iniciar };
});
