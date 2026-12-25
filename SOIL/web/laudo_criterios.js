/*
 * GeoMaker Solo – critérios do SiBCS conferidos na amostra e contraprova da calagem no laudo (docs/CRITERIOS_ESPEC.md, seção 5).
 *
 * Põe em palavras o que GeoCriterios conferiu: o que o livro exige das classes mais prováveis, o que esta amostra mostra e o que
 * falta medir. Não muda a classe do motor: diz o peso do sinal, medido em perfis reais. O cartão do app usa as mesmas frases.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./criterios.js"));
  else raiz.GeoLaudoCriterios = fabrica(raiz.GeoCriterios);
})(typeof self !== "undefined" ? self : this, function (Criterios) {
  "use strict";
  var ROTULO = { atende: "atende", nao_atende: "não atende", incerto: "no limite", falta: "falta dado", perfil: "ver no campo" }, PERTO_T_HA = 0.5;

  function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
  function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function milhar(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, "."); }
  /* Contra a classe só conta o que foi medido no laboratório ou visto no campo. */
  function medido(i) { return i.situacao === "nao_atende" && (i.fonte === "laboratorio" || i.fonte === "campo"); }

  function criar(u) {
    var fmt = u.fmt, pct = u.pct;

    /* `ctx` = { res, analise, agua }: o contexto do laudo ou o do cartão; o sódio (PST) vem do cartão da água. */
    function calcular(ctx) {
      var ag = ctx.agua ? ctx.agua.resultado : null, quimica = ag && ag.entrada ? ag.entrada.solo_quimica || {} : {};
      return Criterios.conferir(ctx.res, ctx.analise || {}, quimica.pst, u.dados(), u.motor);
    }

    /* Linhas do quadro: cada critério das três classes mais prováveis uma vez, com as classes que o exigem; no fim, o que só o perfil mostra. */
    function linhas(r) {
      var v = [], perfis = [];
      function junta(lista, chave, novo, k) {
        var x = lista.filter(function (y) { return y.chave === chave; })[0];
        if (!x) { x = Object.assign({ chave: chave, classes: [], paginas: [] }, novo); lista.push(x); }
        x.classes.push(k.codigo);
        return x;
      }
      r.classes.slice(0, 3).forEach(function (k) {
        k.itens.forEach(function (i) {
          var x = junta(v, i.id, { exige: i.exige, nesta: i.nesta, situacao: i.situacao }, k);
          if (x.paginas.indexOf(i.pagina) < 0) x.paginas.push(i.pagina);
        });
        junta(perfis, k.perfil, { exige: "Só o perfil mostra: " + k.perfil, nesta: "a foto e a análise não alcançam", situacao: "perfil" }, k);
      });
      return v.concat(perfis).map(function (x) {
        return { exige: x.exige + (x.paginas.length ? " (p. " + listar(x.paginas) + ")" : ""), nesta: x.nesta, situacao: x.situacao, classes: listar(x.classes) };
      });
    }

    // -------------------------------------------------------------------- frases --
    /* "2 atendidos, 1 no limite e 1 sem dado" */
    function placar(k) {
      var c = { atende: 0, nao_atende: 0, incerto: 0, falta: 0 }, v = [];
      k.itens.forEach(function (i) { c[i.situacao]++; });
      if (c.atende) v.push(c.atende + (c.atende === 1 ? " atendido" : " atendidos"));
      if (c.nao_atende) v.push(c.nao_atende + (c.nao_atende === 1 ? " não atendido" : " não atendidos"));
      if (c.incerto) v.push(c.incerto + " no limite");
      if (c.falta) v.push(c.falta + " sem dado");
      return v.length ? listar(v) : "nenhum depende da cor, do campo ou do laboratório";
    }
    function fraseTopo(r) { return "Critérios de " + u.nomeSiBCS(r.classes[0]) + ", a classe mais provável: " + placar(r.classes[0]) + "."; }
    function fraseOutras(r) { return "Nas duas seguintes, " + r.classes.slice(1, 3).map(function (k) { return u.nomeSiBCS(k) + ": " + placar(k); }).join("; ") + "."; }
    function fraseContra(r) {
      var contra = r.classes[0].itens.filter(medido), livre = r.compativel;
      if (!contra.length) {
        return "Nada do que foi medido ou visto no campo a contradiz, mas isso não a confirma: em perfis reais, as medidas descartam em média " + fmt(u.dados().criterios_validacao.descartadas_media, 0) + " das " +
          r.classes.length + " classes, e as outras continuam possíveis.";
      }
      return (contra.length === 1 ? "Um critério não é atendido pelo que foi medido ou visto no campo: " : contra.length + " critérios não são atendidos pelo que foi medido ou visto no campo: ") +
        contra.map(function (i) { return minuscula(i.exige) + " (nesta amostra, " + i.nesta + ")"; }).join("; ") + "." +
        (livre ? " A classe mais provável sem critério contrariado é " + u.nomeSiBCS(livre) + ", com chance de " + pct(livre.prob, 1) + "." : "");
    }
    /* O peso do sinal, medido em perfis descritos por pedólogos; null quando nada contradiz a classe. */
    function frasePeso(r) {
      var V = u.dados().criterios_validacao, k = r.classes[0], m = V.com_o_motor;
      if (!k.contradita) return null;
      return "Esse sinal pede conferência no perfil, e não troca de classe. Uma amostra não mostra o perfil inteiro: em " + milhar(V.perfis) + " perfis do BDSolos, a classe dada por pedólogos também deixou de atender a algum " +
        "critério medido em " + pct(V.propria_contradita, 1) + " dos casos (" + pct(V.por_classe[k.codigo], 1) + " em " + k.nome + "). E trocar a classe pela primeira sem critério contrariado erraria mais: em " +
        milhar(m.perfis) + " perfis que o método já conhecia, o acerto cairia de " + pct(m.acerto_primeira, 1) + " para " + pct(m.acerto_compativel, 1) + ".";
    }
    /* O que falta medir ou olhar para os critérios das três classes, sem repetir. */
    function faltas(r) {
      var v = [];
      r.classes.slice(0, 3).forEach(function (k) {
        k.itens.forEach(function (i) {
          var f = i.situacao === "falta" ? i.nesta.match(/falta (?:olhar )?(.+)$/)[1] : null;
          if (f && v.indexOf(f) < 0) v.push(f);
        });
      });
      return v.filter(function (f) { return !v.some(function (g) { return g !== f && g.indexOf(f) >= 0; }); });
    }
    function fraseFaltas(r) {
      var v = faltas(r);
      return v.length ? "Para decidir entre as três classes, falta: " + v.join("; ") + "." :
        "Nenhum dado de foto, campo ou laboratório falta nestes critérios: daqui em diante, só o perfil decide.";
    }
    function fraseFinal(ctx) {
      var r = calcular(ctx), k = r.classes[0], n = k.itens.filter(medido).length;
      return n ? "Na conferência com os critérios do SiBCS, " + u.nomeSiBCS(k) + " deixa de atender a " + (n === 1 ? "um critério medido" : n + " critérios medidos") + ": confira no perfil antes de adotar a classe." :
        "Na conferência com os critérios do SiBCS, nenhuma medida contradiz a classe mais provável.";
    }
    function linhaTexto(ctx) {
      var r = calcular(ctx), k = r.classes[0];
      return "Critérios do SiBCS: " + placar(k) + (k.contradita ? "; confira no perfil antes de adotar a classe." : "; nenhuma medida contradiz a classe.");
    }

    // ------------------------------------------------------- contraprova da calagem --
    /* A dose por outro método, com os mesmos números do laboratório; null sem V, T, m e argila. `fonte`: citação do livro. */
    function fraseCalagem(ctx, rec, fonte) {
      var cal = rec.calagem, k = Criterios.calagem(ctx.analise || {}, cal.prnt, u.dados().criterios_sibcs), dose, planta = minuscula(rec.cultura), v2 = fmt(cal.v2, 0) + "%", fim;
      if (!k) return null;
      dose = k.dose;
      if (dose < 0.05 && cal.dose_t_ha < 0.05) fim = "Os dois métodos dizem o mesmo: não é preciso calcário.";
      else if (Math.abs(dose - cal.dose_t_ha) < PERTO_T_HA) fim = "Os dois métodos concordam, com diferença menor que " + fmt(PERTO_T_HA, 1) + " t/ha.";
      else if (dose < cal.dose_t_ha) fim = "Ele dá menos porque só neutraliza o alumínio e completa o cálcio e o magnésio: a saturação por bases iria a " + fmt(k.v_final, 0) + "%, e " + planta + " pede " + v2 + ".";
      else fim = "Ele dá mais porque neutraliza todo o alumínio: a saturação por bases iria a " + fmt(k.v_final, 0) + "%, acima dos " + v2 + " que " + planta + " pede.";
      return "Outro método usa o alumínio, o cálcio e o magnésio trocáveis" + (fonte ? " " + fonte : "") + ". Pelos números do laboratório, o solo tem " + fmt(k.al, 2) + " de alumínio e " + fmt(k.ca_mg, 2) +
        " de cálcio com magnésio, em cmolc/dm³" + (k.sem_k ? ", contando o potássio, que não foi informado" : "") + ", e a dose sai em " + fmt(dose, 1) + " t/ha, contra " + fmt(cal.dose_t_ha, 1) +
        " t/ha pela saturação por bases. " + fim + (k.ctc === "baixa" ? " Com CTC menor que 4, esse método tende a indicar mais calcário que o necessário." :
          k.ctc === "alta" ? " Com CTC maior que 12, esse método tende a indicar menos calcário que o necessário." : "") +
        " Vale a dose da saturação por bases, que mira o que a cultura pede.";
    }

    // --------------------------------------------------------------------- laudo --
    /* Subseção da classificação; `p` é o mesmo objeto das partes de laudo_solo.js. */
    function secao(p) {
      var d = p.d, cit = p.cit, r = calcular(p.ctx), A = u.dados().criterios_sibcs.aplicativo, peso = frasePeso(r), itens = linhas(r);
      var COR = { atende: u.VERDE, nao_atende: u.VERMELHO, incerto: u.AMBAR, falta: u.CINZA, perfil: u.CINZA }, comCTC = itens.some(function (i) { return i.nesta.indexOf("por kg de argila") >= 0; });
      d.subsecao("Critérios do SiBCS conferidos nesta amostra");
      d.paragrafo("A classe também foi conferida por outro caminho: o que o SiBCS exige de cada uma " + cit.c("santos2025") + ", comparado com a cor, o campo e o laboratório desta amostra. O " + p.proximo("Quadro") +
        " traz os critérios das três classes mais prováveis: " + listar(r.classes.slice(0, 3).map(function (k) { return u.nomeSiBCS(k); })) + ".");
      d.tabela([{ t: "Critério do SiBCS e página", w: 0.43 }, { t: "Nesta amostra", w: 0.28 }, { t: "Situação", w: 0.14, a: "c" }, { t: "Exigido em", w: 0.15 }],
        itens.map(function (i) { return [i.exige, i.nesta, { t: ROTULO[i.situacao], negrito: i.situacao !== "perfil", cor: COR[i.situacao] }, i.classes]; }),
        { tipo: "Quadro", titulo: "Critérios do SiBCS conferidos nas três classes mais prováveis", tam: 9, fonte: p.doApp("com os critérios de " + cit.n("santos2025")),
          notas: ["contra a classe só conta o que foi medido no laboratório ou visto no campo; a cor da foto e a faixa provável de argila servem de apoio.",
            "na cor, “atende” pede chance de " + pct(A.chance) + " ou mais em " + A.simulacoes + " sorteios com o erro de cor desta foto, e “não atende”, de " + pct(1 - A.chance) + " ou menos."].concat(
            comCTC ? ["a CTC da argila é a do laboratório dividida pela argila, com folga de " + pct(A.folga_t) + ", porque o laboratório mede por dm³ de solo, e o SiBCS, por kg."] : []) });
      d.paragrafo(fraseTopo(r) + " " + fraseContra(r) + " " + fraseOutras(r));
      if (peso) d.paragrafo(peso + " Os perfis são os de " + cit.n("bdsolos") + ".");
      d.paragrafo(fraseFaltas(r));
    }
    /* Parágrafo da seção de correção; nada quando faltam dados do laboratório. */
    function paragrafoCalagem(p, rec) {
      var f = fraseCalagem(p.ctx, rec, "(Sousa; Lobato, 2004, p. 82-83)"), a = p.ctx.analise || {}, npk = [];
      if (f) { p.cit.usar("sousa"); p.d.paragrafo([{ t: "Contraprova da calagem. ", negrito: true }, { t: f }]); }
      if (typeof a.p === "number") npk.push("o fósforo");
      if (typeof a.k === "number") npk.push("o potássio");
      if (npk.length) p.d.paragrafo("A seção 8 confere " + npk.join(" e ") + " do laboratório com os níveis de " + p.cit.n("sousa") + " para a argila e a CTC deste solo.");
    }

    return { ROTULO: ROTULO, medido: medido, calcular: calcular, linhas: linhas, fraseTopo: fraseTopo, fraseOutras: fraseOutras, fraseContra: fraseContra, frasePeso: frasePeso, fraseFaltas: fraseFaltas,
      fraseFinal: fraseFinal, linhaTexto: linhaTexto, fraseCalagem: fraseCalagem, secao: secao, paragrafoCalagem: paragrafoCalagem };
  }

  return { criar: criar };
});
