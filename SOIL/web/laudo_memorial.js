/*
 * GeoMaker Solo – apêndice "Memorial de cálculo e verificação" do laudo (docs/PROVAS_ESPEC.md, camada E).
 *
 * Mostra as contas que GeoVerificacao refez por outro caminho, quantas combinações de erro mantêm a decisão da irrigação, o que foi
 * provado em Lean 4 e o que foi comparado com programas de outras equipes. As citações são registradas em `preparar`, antes da lista
 * de referências; o desenho vem depois dela. O cartão do laudo no app usa as mesmas frases.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./verificacao.js"));
  else raiz.GeoLaudoMemorial = fabrica(raiz.GeoVerificacao);
})(typeof self !== "undefined" ? self : this, function (Verificacao) {
  "use strict";

  /* [teorema, conta do laudo que ele sustenta, seção do laudo]: só entra o que vale para as contas deste laudo. */
  var GARANTIAS = [["probabilidades_somam_um", "soma", "4"], ["juncao_respeita_o_acordo", "classe", "4"], ["conjunto_de_90", "conjunto", "4"], ["calagem_chega_em_v2", "calcario", "5"],
    ["segunda_calagem_basta", "contraprova", "5"], ["classe_textural_correta", "faixa", "6"], ["et0_corrigida_entre", "et0", "6"],
    ["faixa_contem_o_real", "faixa", "6"], ["decisao_do_laudo", "decisao", "6"], ["conta_da_agua_fecha", "conta_agua", "6"], ["irrigacao_ate_o_consumo", "manejo", "6"], ["sobra_e_a_fracao", "sais", "6"],
    ["evaporacao_garantida_no_periodo", "evaporacao", "6"], ["concentracao_entre", "chuva", "8"]];
  var TITULO = "APÊNDICE A – MEMORIAL DE CÁLCULO E VERIFICAÇÃO";

  function milhar(n) { return String(n).replace(/\B(?=(\d{3})+$)/g, "."); }
  function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
  function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  function criar(u) {
    var fmt = u.fmt;

    /* O que o laudo sabe, no formato da conferência. O canteiro é o da primeira hortaliça que serve e pede calcário. */
    function entrada(ctx) {
      var D = u.dados(), ag = ctx.agua || {}, c = u.cruzamentos.calcular(ctx), h = u.hortalicas.calcular(ctx), t = ctx.territorio, a = null, rec = u.correcao(ctx);
      if (h) a = u.hortalicas.validas(h).filter(function (x) { return x.calcario && x.calcario.dose[1] > 0; })[0] || null;
      return { res: ctx.res, classes: D.classes, cultura: ctx.cultura || ctx.res.culturas[0].nome, correcao: rec, contraprova: u.contraprova(ctx, rec), agua: ag.resultado || null, produto: ag.produto || null,
        integrada: c ? c.r : null, imovel: t ? t.imovel || null : null,
        horta: a ? { nome: minuscula(u.hortalicas.planta(h, a.id).nome), dose: a.calcario.dose, v2: a.calcario.v2, v: h.e.v, t: h.e.t, prnt: h.e.prnt } : null };
    }
    function calcular(ctx) { return Verificacao.verificar(entrada(ctx)); }

    function nomes(itens) { return listar(itens.map(function (i) { return minuscula(i.nome); })); }
    /* "todas conferem" ou quais não conferem, e o que fazer. */
    function situacao(r) {
      if (!r.falhas.length) return "todas conferem";
      return r.falhas.length === 1 ? "uma não confere: " + nomes(r.falhas) + ". Não use esse número: refaça a análise antes de decidir" :
        r.falhas.length + " não conferem: " + nomes(r.falhas) + ". Não use esses números: refaça a análise antes de decidir";
    }
    function fraseFinal(r) { return "Antes da emissão, " + r.n + " contas deste laudo foram refeitas por outro caminho, e " + situacao(r) + " (Apêndice A)."; }
    function linhaTexto(ctx) {
      var r = calcular(ctx);
      return (r.falhas.length ? "*ATENÇÃO, conferência das contas:* " : "*Conferência das contas:* ") + r.n + " contas refeitas por outro caminho, e " + situacao(r) + ".";
    }

    /* A decisão da irrigação com os dados errando o que costumam errar; null sem decisão. */
    function fraseRobustez(agua) {
      if (!agua || !agua.ajuste) return null;
      var erro = u.dados().ajuste_et0.validacao.semana[agua.ajuste.situacao === "sem_estacao" ? "sem" : "com"].rmse_pct, r = Verificacao.robustez(agua, erro / 100);
      if (!r) return null;
      return "A decisão da irrigação (" + r.acao + ") também foi refeita em " + r.total + " combinações do que entrou na conta: a ET0 do laudo, " + fmt(erro, 0) + "% abaixo e " + fmt(erro, 0) + "% acima dela (o erro medido na " +
        "média de 7 dias); a água disponível do laudo, a menor e a maior possíveis para este solo; e a chuva do laudo, a metade dela e 50% a mais. A resposta foi a mesma em " + r.iguais + " das " + r.total + "." +
        (r.iguais === r.total ? " O erro desses dados não muda a decisão." : " Perto do limite, confirme com o solo na mão ou com um tensiômetro antes de " + (r.acao === "aguardar" ? "esperar mais." : "ligar a água."));
    }

    /* Textos e linhas com as citações já registradas em `cit`. */
    function preparar(ctx, cit) {
      var r = calcular(ctx), D = u.dados(), P = D.provas, ids = {}, prog = D.programas.et0, maior = Math.max.apply(null, prog.map(function (p) { return p.maior_diferenca_mm; }));
      r.itens.forEach(function (i) { ids[i.id] = true; });
      var garantias = GARANTIAS.filter(function (g) { return ids[g[1]]; }).map(function (g) {
        return { texto: P.teoremas.filter(function (t) { return t.nome === g[0]; })[0].enunciado.replace(/"([^"]*)"/g, "“$1”"), secao: g[2] };
      });
      return { r: r, garantias: garantias,
        abertura: "Este apêndice mostra como os números do laudo foram conferidos. Antes da emissão, o aplicativo refez " + r.n + " contas por um caminho diferente do que gerou cada número: outra equação, outra ordem " +
          "ou a simulação do próprio processo. ",
        resultado: "Das " + r.n + " contas, " + situacao(r) + ".",
        tolerancia: "Só passa o arredondamento do computador, com três exceções que usam constantes mais exatas que as da conta original: " + (ids.et0 ? "a ET0, que aceita até " + fmt(100 * Verificacao.TOL.et0, 1) +
          "% porque a forma com resistências não arredonda os números 900 e 0,34 da equação " + cit.c("pereira2025") + "; " : "") + "o calcário, até " + fmt(100 * Verificacao.TOL.calcario, 1) +
          "%, pela massa exata do CaCO₃" + (ids.area ? "; e a área, até " + fmt(100 * Verificacao.TOL.area, 1) + "%, pela projeção plana" : "") + ".",
        robustez: fraseRobustez(ctx.agua ? ctx.agua.resultado : null),
        provas: "As regras que geram estes números foram provadas no assistente de provas Lean 4 " + cit.c("moura2021") + ", com a biblioteca Mathlib " + cit.c("mathlib2020") + ": " + P.teoremas.length +
          " teoremas, que valem para qualquer solo, clima e cultura. Depois, as mesmas definições rodaram com frações exatas e foram comparadas com o aplicativo em " + milhar(P.paridade.casos) +
          " casos: nenhuma divergência, e a maior diferença só apareceu na " + casaDecimal(P.paridade.maior_diferenca) + "ª casa decimal.",
        programas: "A ET0 do aplicativo foi comparada com a de dois programas escritos por outras equipes, " + prog[0].programa + " " + cit.c("morton2026") + " e " + prog[1].programa + " " + cit.c("thorp2022") + ", em " +
          prog[0].dias_reais + " dias reais e " + prog[0].climas_sorteados + " climas sorteados: a maior diferença foi de " + fmt(maior, 4) + " mm por dia.",
        limite: "Conta certa não garante dado certo. As provas dizem que o cálculo cumpre o que promete, não que a foto, a reanálise da NASA ou as tabelas da FAO representem este solo. O erro medido de cada dado está nas " +
          "seções em que ele aparece, e a análise de laboratório continua necessária antes de aplicar corretivo ou adubo." };
    }
    function casaDecimal(x) { return x > 0 ? Math.ceil(-Math.log(x) / Math.LN10) : 1; }

    function desenhar(d, m, fonte) {
      d.tituloCentral(TITULO, { sumario: true });
      d.paragrafo(m.abertura + "O Quadro " + (d.contagem.Quadro + 1) + " traz o valor do laudo e o refeito. " + m.resultado);
      d.tabela([{ t: "Conta", w: 0.22 }, { t: "Como foi refeita", w: 0.42 }, { t: "No laudo", w: 0.13, a: "c" }, { t: "Refeita", w: 0.13, a: "c" }, { t: "Confere", w: 0.1, a: "c" }],
        m.r.itens.map(function (i) {
          return [{ t: i.nome, negrito: true }, i.caminho, Verificacao.escrever(i, "laudo"), Verificacao.escrever(i, "refeito"), i.ok ? { t: "sim", cor: u.VERDE, negrito: true } : { t: "não", cor: u.VERMELHO, negrito: true }];
        }), { tipo: "Quadro", titulo: "Contas deste laudo refeitas por outro caminho", tam: 9, fonte: fonte });
      d.paragrafo(m.tolerancia);
      if (m.robustez) d.paragrafo(m.robustez);
      d.paragrafo(m.provas + " O Quadro " + (d.contagem.Quadro + 1) + " traz as garantias usadas neste laudo.");
      d.tabela([{ t: "Garantia provada", w: 0.84 }, { t: "Seção", w: 0.16, a: "c" }], m.garantias.map(function (g) { return [g.texto, g.secao]; }),
        { tipo: "Quadro", titulo: "Garantias provadas em Lean 4 que valem para este laudo", tam: 9, fonte: fonte });
      d.paragrafo(m.programas);
      d.paragrafo(m.limite);
    }

    return { entrada: entrada, calcular: calcular, preparar: preparar, desenhar: desenhar, fraseFinal: fraseFinal, fraseRobustez: fraseRobustez, situacao: situacao, linhaTexto: linhaTexto,
      escrever: Verificacao.escrever };
  }

  return { criar: criar, TITULO: TITULO, REFERENCIAS: ["mathlib2020", "morton2026", "moura2021", "thorp2022"] };   // a de Pereira et al. (2025) já vem com a seção da água
});
