/*
 * GeoMaker Solo – cartão "Hortaliças" (docs/HORTALICAS_ESPEC.md, seção 6).
 *
 * Mostra o que GeoHorta.analisar decidiu para este local: o que plantar no mês escolhido, os cuidados comuns, a ficha de cada hortaliça
 * com as doses por metro quadrado, as que ficaram de fora com o motivo e o que falta, com o botão do cartão que resolve. As frases são
 * as do laudo (GeoRelatorio.hortalicas). `resultado` devolve HTML; `iniciar` liga o cartão à página.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./relatorio.js"), require("./telas.js"));
  else raiz.GeoTelaHortalicas = fabrica(raiz.GeoRelatorio, raiz.GeoTelas);
})(typeof self !== "undefined" ? self : this, function (R, Telas) {
  "use strict";

  var S = R.hortalicas, esc = Telas.esc, MESES = R.MESES;
  // onde cada dado que falta se resolve; o sal precisa do clima antes, no cartão da água
  var CARTOES = [["cartao-meteo", "Ir para a meteorologia", ["clima"]], ["cartao-onr", "Ir para o levantamento", ["regiao", "declive"]], ["cartao-agua", "Ir para a água no solo", ["sais"]]];
  var FONTES = ["clemente2015", "costa2008", "ecocrop", "gondim2010", "puiatti2019", "reyes2019"];

  function maiuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function pill(nivel, texto) { return '<span class="pill' + (nivel === 0 ? " alta" : nivel === 1 ? " moderada" : "") + '">' + esc(texto) + "</span>"; }
  function opcoes(pares, valor) {
    return pares.map(function (p) { return '<option value="' + p[0] + '"' + (String(p[0]) === String(valor) ? " selected" : "") + ">" + esc(p[1]) + "</option>"; }).join("");
  }
  function formulario(T, escolha) {
    return '<div class="linha"><label class="campo"><span>Mês do plantio</span><select data-horta="mes">' + opcoes(MESES.map(function (m, i) { return [i + 1, maiuscula(m)]; }), escolha.mes) + "</select></label>" +
      '<label class="campo" hidden><span>Região</span><select data-horta="regiao">' + opcoes([["", "Escolha"]].concat(["N", "NE", "CO", "SE", "S"].map(function (r) { return [r, T.nomes_regioes[r]]; })), escolha.regiao || "") + "</select></label></div>";
  }

  /* A próxima época depois do mês escolhido: a boa, se houver, ou a que pede cuidado. */
  function proxima(a, m) {
    for (var nivel = 0; nivel < 2; nivel++) {
      for (var i = 1; i < 12; i++) {
        var j = (m - 1 + i) % 12;
        if (a.meses[j] && a.meses[j].nivel === nivel) return pill(nivel, "em " + MESES[j]);
      }
    }
    return "";
  }
  function linha(rotulo, texto) { return texto ? "<dt>" + rotulo + "</dt><dd>" + esc(texto) + "</dd>" : ""; }
  function item(c, a, K, marca) {
    var f = S.ficha(c, a), bons = S.meses(a, 0), com = S.meses(a, 1), w = a.agua, proprios = K.filter(function (k) { return !k.comum && k.ids.indexOf(a.id) >= 0; });
    var epoca = c.e.regiao ? (bons ? maiuscula(bons) + (com ? "; com cuidado, " + com : "") : "Com cuidado, " + com) + "." : null;
    var rega = !w ? null : w.sequeiro ? "A chuva cobre o ciclo inteiro no melhor mês; regue só nos dias secos." :
      f.rega.replace("¹", "") + " L/m² por dia no mês mais exigente, " + (w.intervalo >= 1 ? "a cada " : "") + f.intervalo + "; até " + f.total + " L/m² no ciclo, além da chuva." + (w.referencia ? " A conta é a da alface: a FAO não publica a desta planta." : "");
    return '<details class="lab"><summary><span class="nome-calibracao">' + esc(f.nome) + "</span> " + marca + '</summary><p class="sub">' + esc(f.cuidado) + '</p><dl class="conta">' +
      proprios.map(function (k) { return linha("Cuidado neste local", k.porque + " " + k.fazer); }).join("") +
      linha("Época de plantio", epoca) +
      linha("Plantio", maiuscula(f.como) + ", com " + f.espacamento + " m entre linhas e entre plantas. Ciclo de " + f.ciclo + " dias." + (f.producao === "–" ? "" : " Produção de " + f.producao + " por m².")) +
      linha("Calcário por m²", f.calcario === "0" ? "Não precisa." : f.calcario + " g, para V de " + f.v + "%.") +
      linha("Adubo no plantio, por m²", S.listar([f.organico + " kg de esterco curtido ou composto"].concat(S.produtos(c, a))) + ".") +
      linha("Rega", rega) + "</dl></details>";
  }
  function grupo(titulo, itens, aberto) {
    return itens.length ? '<details class="lab"' + (aberto ? " open" : "") + "><summary>" + esc(titulo) + " (" + itens.length + ")</summary>" + itens.join("") + "</details>" : "";
  }

  function plantar(c, m, K) {
    var V = S.validas(c), x = S.noMes(c, m), agora = x.bons.concat(x.cuidado);
    if (!c.e.regiao) {
      return grupo("Servem neste local", V.map(function (a) { return item(c, a, K, a.proprio ? pill(1, "com cuidado") : pill(0, "serve")); }));
    }
    function lista(ids, nivel, texto) { return V.filter(function (a) { return ids.indexOf(a.id) >= 0; }).map(function (a) { return item(c, a, K, pill(nivel, texto)); }); }
    return grupo("Plante em " + MESES[m - 1], lista(x.bons, 0, "época boa").concat(lista(x.cuidado, 1, "com cuidado"))) +
      grupo("Servem em outros meses", V.filter(function (a) { return agora.indexOf(a.id) < 0; }).map(function (a) { return item(c, a, K, proxima(a, m)); }));
  }
  function faltas(c) {
    var F = c.r.faltas, semClima = F.indexOf("clima") >= 0, T = S.faltas(c);
    if (!F.length) return "";
    return '<h3>Falta para completar</h3><ul class="motivos">' + T.map(function (t) { return "<li>" + esc(maiuscula(t)) + ".</li>"; }).join("") + '</ul><div class="acoes">' + CARTOES.filter(function (k) {
      return !(semClima && k[0] === "cartao-agua") && k[2].some(function (n) { return F.indexOf(n) >= 0; });
    }).map(function (k) { return '<button type="button" class="botao" data-ir="' + k[0] + '">' + k[1] + "</button>"; }).join("") + "</div>";
  }

  /* c: { res, analise, territorio, prnt, data, horta: { regiao, mes }, agua: { resultado } }; citar(ids) devolve as chaves de citação. */
  function resultado(x, citar) {
    var c = S.calcular(x), m = S.mesEscolhido(x), K = S.cuidados(c), comuns = K.filter(function (k) { return k.comum; }), X = S.excluidas(c);
    return (c.e.regiao ? '<p class="situacao">' + esc(S.fraseDoMes(c, m)) + "</p>" : '<p class="alerta">Escolha a região para ver o que plantar em cada mês.</p>') +
      '<p class="sub">' + esc(S.contagem(c)) + "</p>" +
      (comuns.length ? '<h3>Cuidados que o local pede</h3><ul class="motivos">' + comuns.map(function (k) { return "<li>" + esc(k.porque) + " <b>" + esc(k.fazer) + "</b>" + (k.quem === "Todas" ? "" : " " + esc(k.quem) + ".") + "</li>"; }).join("") + "</ul>" : "") +
      plantar(c, m, K) +
      grupo("Não indicadas, com o motivo", X.reduce(function (v, g) { return v.concat(g.ids.map(function (id) { return [S.planta(c, id).nome, g.motivo]; })); }, []).sort(function (a, b) { return a[0].localeCompare(b[0], "pt-BR"); }).map(function (p) {
        return '<p class="sub"><b>' + esc(p[0]) + ".</b> " + esc(p[1]) + "</p>";
      })) + faltas(c) +
      '<p class="dica">A lista muda com o solo, o relevo, o clima, a água e a região do ponto. A época é da região inteira: a assistência técnica local ajuda a escolher a cultivar. O laudo traz o calendário do ano e as contas. Fontes: ' + esc(citar(FONTES)) + ".</p>";
  }

  // -------------------------------------------------------------- ligação à página --
  /* dep: { $, contexto(), citar(ids), aoEscolher({ regiao, mes }) }; contexto() devolve a análise mostrada com a escolha guardada, ou null. */
  function iniciar(dep) {
    var mostrado = "", agua = null;
    function completo() { var c = dep.contexto(); return c ? Object.assign({ agua: { resultado: agua } }, c) : null; }
    function bloco() {
      var c = dep.contexto(), T = c ? S.calcular(c).T : null;
      mostrado = "";
      return c ? '<section class="cartao" id="cartao-horta"><h2>Hortaliças</h2><p class="sub">Para horta escolar e agricultura familiar.</p>' +
        formulario(T, { mes: S.mesEscolhido(c), regiao: c.horta ? c.horta.regiao : null }) + '<div id="horta-resultado"><p class="sub" role="status">Comparando as hortaliças com este local…</p></div></section>' : "";
    }
    function escrever() {
      var c = completo(), el = dep.$("horta-resultado"), h;
      if (!c || !el) return;
      // o estado do mapa manda: a região só é perguntada quando o mapa não respondeu
      el.parentNode.querySelector('[data-horta="regiao"]').parentNode.hidden = S.calcular(c).e.regiao_origem === "mapa";
      h = resultado(c, dep.citar);
      if (h === mostrado) return;
      el.innerHTML = h;
      mostrado = h;
    }
    /* `r` é o resultado que o cartão da água acabou de calcular: ele chama aqui a cada mudança. */
    function atualizar(r) { agua = r || null; escrever(); }
    dep.$("resultado").addEventListener("change", function (ev) {
      var campo = ev.target.getAttribute("data-horta"), c = dep.contexto();
      if (!campo || !c) return;
      var e = { regiao: c.horta ? c.horta.regiao : null, mes: S.mesEscolhido(c) };
      e[campo] = campo === "mes" ? Number(ev.target.value) : ev.target.value || null;
      dep.aoEscolher(e);
      escrever();
    });
    return { bloco: bloco, atualizar: atualizar };
  }

  return { resultado: resultado, formulario: formulario, iniciar: iniciar };
});
