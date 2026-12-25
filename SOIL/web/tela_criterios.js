/*
 * GeoMaker Solo – "Critérios do SiBCS", no cartão da classificação, e as faixas prováveis com o laboratório ao lado, no da composição
 * (docs/CRITERIOS_ESPEC.md, A1 e A2).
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
  var S = R.criterios, esc = Telas.esc, COR = { atende: " alta", nao_atende: " baixa", incerto: " moderada", falta: "", nao_aplica: "", perfil: "" };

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

  /* Tabela das faixas prováveis; a linha medida na mesma camada mostra o valor do laboratório e se ele está na faixa. */
  function faixas(x) {
    if (!x || !x.res) return "";
    var c = x.res.composicao, q = x.res.quimica, m = S.medidas(x);
    function linha(rotulo, id, faixa, casas, unidade) {
      var l = m && m[id], texto = faixa.min === faixa.max ? R.fmt(faixa.min, casas) + unidade + " (informada)" : R.fmt(faixa.min, casas) + "–" + R.fmt(faixa.max, casas) + unidade;
      return "<tr><td>" + esc(rotulo) + "</td><td>" + esc(texto) + (l ? "<br>" + pill(l.situacao === "dentro" ? " alta" : " moderada", "laboratório " + R.fmt(l.valor, id === "m_pct" || id === "v_pct" || id === "argila" ? 0 : 1) +
        ": " + S.NA_FAIXA[l.situacao]) : "") + "</td></tr>";
    }
    return '<table class="tabela"><tbody><tr><td>Grupo textural</td><td>' + esc(c.grupo_textural) + "</td></tr>" + linha("Argila", "argila", c.argila, 0, "%") + linha("Matéria orgânica", "mo", c.mo, 1, "%") +
      linha("pH em água", "ph", q.ph, 1, "") + linha("Saturação por bases (V%)", "v_pct", q.v_pct, 0, "%") + linha("CTC (T)", "ctc_t", q.ctc_t, 1, " cmolc/dm³") + linha("Saturação por alumínio (m%)", "m_pct", q.m_pct, 0, "%") +
      "<tr><td>Índice de avermelhamento</td><td>" + esc(R.fmt(x.res.indice_avermelhamento.valor, 1)) + "</td></tr></tbody></table>" + (m ? '<p class="sub">' + esc(S.fraseMedidas(m)) + "</p>" : "") +
      '<p class="dica">' + esc(S.fraseCamadas(x.res)) + " São faixas das classes prováveis, não medições: confirme com análise de laboratório.</p>";
  }

  /* `dep` = { $, contexto() }: o contexto do laudo, ou null sem análise na tela. */
  function iniciar(dep) {
    var ultimo = {};
    function lugar(id) { ultimo[id] = null; return '<div id="' + id + '"></div>'; }
    function escrever(id, html) {
      var el = dep.$(id);
      if (el && html !== ultimo[id]) { el.innerHTML = html; ultimo[id] = html; }
    }
    function atualizar() {
      if (!dep.$("criterios-sibcs")) return;
      var x = dep.contexto();
      escrever("criterios-sibcs", resultado(x));
      escrever("composicao-faixas", faixas(x));
    }
    return { bloco: function () { return lugar("criterios-sibcs"); }, blocoFaixas: function () { return lugar("composicao-faixas"); }, atualizar: atualizar };
  }

  return { resultado: resultado, faixas: faixas, iniciar: iniciar };
});
