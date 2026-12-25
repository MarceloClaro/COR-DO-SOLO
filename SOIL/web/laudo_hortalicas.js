/*
 * GeoMaker Solo – seção "Hortaliças para horta escolar e agricultura familiar" do laudo (docs/HORTALICAS_ESPEC.md, seção 6).
 *
 * Põe em palavras o que GeoHorta.analisar decidiu: o que o local pede, quando plantar, como preparar o canteiro e por que algumas
 * hortaliças ficaram de fora. O cartão do app (web/tela_hortalicas.js) usa as mesmas frases. O relatorio.js passa os formatos e as
 * cores em criar(u) e continua sendo o único dono da diagramação.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./hortalicas.js"));
  else raiz.GeoLaudoHortalicas = fabrica(raiz.GeoHorta);
})(typeof self !== "undefined" ? self : this, function (Horta) {
  "use strict";

  var NA_REGIAO = { S: "no Sul", SE: "no Sudeste", NE: "no Nordeste", CO: "no Centro-Oeste", N: "no Norte" };
  var GRUPOS = [["folha", "Folhas, flores e temperos"], ["fruto", "Frutos e vagens"], ["raiz", "Raízes e bulbos"]];
  var ROT_TEXTURA = { arenosa: "arenosa", media: "média", argilosa: "argilosa", muito_argilosa: "muito argilosa" }, ROT_DRENAGEM = { boa: "boa", moderada: "moderada", imperfeita: "imperfeita", ma: "má" };
  var ROT_PROFUNDIDADE = { raso: "menos de 50 cm", medio: "de 50 a 100 cm", profundo: "mais de 100 cm" };
  var FAMILIAS = { Amaranthaceae: "da beterraba", Amaryllidaceae: "da cebola", Apiaceae: "da cenoura", Araceae: "da taioba", Asteraceae: "da alface", Brassicaceae: "da couve", Cucurbitaceae: "da abóbora", Fabaceae: "do feijão", Solanaceae: "do tomate" };
  var FALTAS = { regiao: "o estado do ponto, que dá a época de plantio (consulte o mapa com internet ou escolha a região no cartão Hortaliças)", clima: "o clima do ponto, que dá a temperatura e a rega (consulta “Na coleta”)",
    textura: "a textura", drenagem: "a drenagem", profundidade: "a profundidade do solo", declive: "o declive (mapa com internet ou a resposta do relevo)", sais: "a condutividade elétrica (CE) da água ou do solo", quimica: "a química do solo" };
  var VERDE_CLARO = [0.8, 0.92, 0.82], AMBAR_CLARO = [0.99, 0.91, 0.7];

  function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
  function maiuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function finito(x) { return typeof x === "number" && isFinite(x); }

  function criar(u) {
    var fmt = u.fmt;
    /* O menor número de casas, até duas, que ainda escreve o valor. */
    function curto(x) { return fmt(x, Math.abs(x - Math.round(x)) < 1e-9 ? 0 : Math.abs(10 * x - Math.round(10 * x)) < 1e-9 ? 1 : 2); }
    function umaCasa(x) { return fmt(x, Math.abs(x - Math.round(x)) < 0.05 ? 0 : 1); }
    function inteiro(x) { return fmt(x, 0); }
    function milhar(x) { return inteiro(x).replace(/\B(?=(\d{3})+$)/g, "."); }
    function faixa(v, f) { var a = f(v[0]), b = f(v[1]); return a === b ? a : a + " a " + b; }
    function mes(m) { return u.MESES[m - 1]; }

    /* `x` = { res, analise, territorio, agua: { resultado }, prnt, horta: { regiao, mes } }: o contexto do laudo ou o do cartão. */
    function calcular(x) {
      var D = u.dados();
      if (!D || !D.hortalicas || !x || !x.res) return null;
      var e = Horta.deContexto({ res: x.res, analise: x.analise, territorio: x.territorio, agua: x.agua ? x.agua.resultado : null, prnt: x.prnt, regiao: x.horta ? x.horta.regiao : null }, D);
      return { e: e, r: Horta.analisar(e, D.hortalicas), T: D.hortalicas };
    }
    function planta(c, id) { return Horta.planta(id, c.T); }
    function nomes(c, ids) {
      return listar(ids.map(function (i) { return minuscula(planta(c, i).nome); }).sort(function (a, b) { return a.localeCompare(b, "pt-BR"); }));
    }
    /* As que servem, em ordem alfabética. */
    function validas(c) { return c.r.lista.filter(function (a) { return a.veredito !== "nao_indicada"; }); }
    function mesDoLaudo(ctx) { return ctx.horta && ctx.horta.mes ? ctx.horta.mes : new Date(ctx.data).getMonth() + 1; }

    // ------------------------------------------------------------ o que o local pede --
    /* Nível 1: [o que o local tem, o que fazer]. */
    var CUIDADOS = {
      "epoca.calor": function () { return ["Mesmo no melhor mês, parte do ciclo passa do calor ideal da planta.", "Use cultivar que aguente calor e tela de sombra."]; },
      "epoca.frio": function () { return ["Mesmo no melhor mês, parte do ciclo fica mais fria que o ideal da planta.", "Plante no lugar mais ensolarado e abrigado do vento."]; },
      "epoca.divergencia": function (f, e) { return ["Uma publicação da Embrapa recomenda o plantio " + NA_REGIAO[e.regiao] + " e outra não.", "Teste num canteiro pequeno ou pergunte à assistência técnica."]; },
      "altitude.sem_medida": function (f) { return ["Pede " + fmt(f.minima, 0) + " m de altitude ou mais, e o ponto está sem medida.", "Confira a altitude no mapa com internet."]; },
      "textura.arenosa": function () { return ["A areia guarda pouca água e pouco adubo.", "Regue menos por vez e mais vezes, e reforce o adubo orgânico."]; },
      "textura.argilosa": function () { return ["A argila segura a água e endurece ao secar.", "Levante canteiros altos e misture bastante composto."]; },
      "drenagem.lenta": function () { return ["A água demora a sair do solo.", "Levante canteiros altos, com contenção nas bordas."]; },
      "drenagem.seco": function () { return ["São plantas de terra sempre úmida, e este solo escoa bem.", "Plante na parte mais baixa do terreno ou regue todo dia."]; },
      "profundidade.medio": function () { return ["A raiz é funda, e o solo tem de 50 a 100 cm.", "Plante em leira ou cova alta, que dá mais terra à raiz."]; },
      "profundidade.raso": function () { return ["O solo tem menos de 50 cm.", "Levante canteiros altos, que dão mais terra à raiz."]; },
      "pedras.pedras": function () { return ["Este solo costuma ter pedras, e elas entortam a raiz.", "Tire as pedras antes de levantar o canteiro."]; },
      "declive.declive": function (f, e) { return ["No declive de " + umaCasa(e.declive) + "%, a chuva leva a terra e o adubo.", "Faça os canteiros em nível, atravessados na descida."]; },
      "sais.sais": function () { return ["O sal deve tirar de 10% a 50% da produção.", "Regue com a água de menos sal, menos por vez e mais vezes."]; },
      "sodio.sodio": function (f, e) { return ["O sódio ocupa " + umaCasa(e.pst) + "% da CTC (PST) e começa a fechar os poros do solo.", "Trate o sódio com orientação técnica antes de ampliar a horta."]; },
      "sodio.sem_medida": function () { return ["Esta classe de solo costuma ter sódio, e ele não foi medido.", "Peça a análise do sódio (PST) antes de investir na horta."]; }
    };
    /* Nível 2: o motivo de ficar de fora. */
    var IMPEDIMENTOS = {
      "epoca.regiao": function (f, e) { return "a Embrapa não recomenda o plantio " + NA_REGIAO[e.regiao] + " em nenhum mês"; },
      "epoca.calor": function () { return "em todos os meses recomendados, o ciclo pega calor que a planta não suporta"; },
      "epoca.frio": function () { return "em todos os meses recomendados, o ciclo pega frio que a planta não suporta"; },
      "epoca.noites": function () { return "as noites passam de 20 °C por dois meses ou mais, e o tubérculo não se forma"; },
      "altitude.baixa": function (f) { return "o terreno está a " + fmt(f.altitude, 0) + " m de altitude, e a planta pede " + fmt(f.minima, 0) + " m ou mais"; },
      "textura.argilosa": function () { return "a argila deste solo encharca, e a planta não tolera"; },
      "drenagem.encharca": function () { return "o solo fica encharcado boa parte do ano"; },
      "profundidade.raso": function () { return "o solo tem menos de 50 cm, e a raiz precisa de mais"; },
      "declive.declive": function (f, e) { return "o declive de " + umaCasa(e.declive) + "% passa dos 20% que uma horta aceita"; },
      "sais.sais": function () { return "o sal deve tirar mais da metade da produção"; },
      "sodio.sodio": function (f, e) { return "o sódio ocupa " + umaCasa(e.pst) + "% da CTC (PST), acima do limite de 15%"; }
    };
    function chave(f) { return f.id + "." + f.motivo; }
    /* Os cuidados do local, primeiro os de quase todas: { porque, fazer, ids, comum, quem }. */
    function cuidados(c) {
      var V = validas(c), vistos = {}, lista = [];
      V.forEach(function (a) {
        a.fatores.forEach(function (f) {
          if (f.nivel !== 1) return;
          var k = chave(f);
          if (!vistos[k]) {
            var t = CUIDADOS[k](f, c.e), comum = c.r.comuns.filter(function (x) { return x.id === f.id && x.motivo === f.motivo; })[0] || null;
            vistos[k] = { id: k, porque: t[0], fazer: t[1], ids: [], comum: comum };
            lista.push(vistos[k]);
          }
          vistos[k].ids.push(a.id);
        });
      });
      lista.forEach(function (x) { x.quem = x.comum ? (x.comum.exceto.length ? "Todas, menos " + nomes(c, x.comum.exceto) : "Todas") : maiuscula(nomes(c, x.ids)); });
      return lista.sort(function (a, b) { return (b.comum ? 1 : 0) - (a.comum ? 1 : 0) || b.ids.length - a.ids.length; });
    }
    /* As que não servem, juntas pelo mesmo motivo: { motivo, ids, quem }. */
    function excluidas(c) {
      var grupos = {};
      c.r.lista.filter(function (a) { return a.veredito === "nao_indicada"; }).forEach(function (a) {
        var F = a.fatores.filter(function (f) { return f.nivel === 2; }), k = F.map(chave).join(" ") + F.map(function (f) { return f.minima || ""; }).join(" ");
        if (!grupos[k]) grupos[k] = { motivo: maiuscula(listar(F.map(function (f) { return IMPEDIMENTOS[chave(f)](f, c.e); }))) + ".", ids: [] };
        grupos[k].ids.push(a.id);
      });
      return Object.keys(grupos).map(function (k) { return Object.assign(grupos[k], { quem: maiuscula(nomes(c, grupos[k].ids)) }); }).sort(function (a, b) { return b.ids.length - a.ids.length; });
    }
    function faltas(c) { return c.r.faltas.map(function (f) { return FALTAS[f]; }); }

    /* Os dados do local com a origem de cada um: [rótulo, valor, origem]. */
    function local(c) {
      var e = c.e, C = e.clima, linhas = [];
      function campo(x) { return x === "campo" ? "vista no campo" : "típica da classe " + e.classe.codigo; }
      function extremo(v, f) { return v.indexOf(f.apply(null, v)); }
      linhas.push(["Região da época de plantio", e.regiao ? c.T.nomes_regioes[e.regiao] + (e.uf ? " (" + e.uf + ")" : "") : "sem dado", e.regiao_origem === "mapa" ? "município do ponto" : e.regiao ? "escolhida na tela" : "a época não foi avaliada"]);
      if (C) {
        var q = extremo(C.tmed, Math.max), f = extremo(C.tmed, Math.min), dt = C.ajuste_altitude;
        linhas.push(["Temperatura média", "de " + fmt(C.tmed[f], 1) + " °C em " + mes(f + 1) + " a " + fmt(C.tmed[q], 1) + " °C em " + mes(q + 1), "NASA POWER, de " + C.anos[0] + " a " + C.anos[1] +
          (dt === null ? ", sem correção pela altitude do terreno" : ", levada de " + fmt(C.altitude_celula, 0) + " m para os " + fmt(e.altitude, 0) + " m do terreno (" + (dt < 0 ? "−" : "+") + fmt(Math.abs(dt), 1) + " °C)")]);
        linhas.push(["Chuva", fmt(C.chuva.reduce(function (s, x) { return s + x; }, 0), 0) + " mm por ano", C.chuva_origem === "ano_seco" ? "ano seco: a chuva passa disso em quatro de cada cinco anos" : "média de " + C.anos[0] + " a " + C.anos[1]]);
      } else linhas.push(["Temperatura e chuva", "sem dado", "a temperatura do ciclo e a rega não foram calculadas"]);
      linhas.push(["Textura", ROT_TEXTURA[e.textura] + ", com " + fmt(e.argila.valor, 0) + "% de argila",
        { laboratorio: "laboratório", informada: "informada no formulário" }[e.argila.origem] || "estimada pela classe e pelas respostas de campo"]);
      linhas.push(["Drenagem", ROT_DRENAGEM[e.drenagem], campo(e.drenagem_origem)]);
      linhas.push(["Profundidade", ROT_PROFUNDIDADE[e.profundidade], campo(e.profundidade_origem)]);
      linhas.push(["Declive", finito(e.declive) ? umaCasa(e.declive) + "%" : "sem dado", finito(e.declive) ? (e.declive_origem === "campo" ? "relevo visto no campo" : "mapa de relevo") : "o declive não entrou na conta"]);
      linhas.push(["Sais no solo (CE do extrato)", finito(e.ece) ? fmt(e.ece, 1) + " dS/m" : "sem dado", e.ece_origem === "solo" ? "laboratório" : e.ece_origem === "agua" ? "1,5 vez a CE da água de irrigação" : "o sal não entrou na conta"]);
      linhas.push(["Correção", "V atual de " + fmt(e.v, 0) + "% e CTC de " + fmt(e.t, 1) + " cmolc/dm³", (e.medidos.indexOf("v") >= 0 && e.medidos.indexOf("t") >= 0 ? "laboratório" : e.medidos.length ? "em parte do laboratório" : "estimada pela classe") + "; calcário com PRNT de " + fmt(e.prnt, 0) + "%"]);
      return linhas;
    }

    // ------------------------------------------------------- plantio, canteiro e rega --
    function regarACada(dias) { return dias === null ? "–" : dias >= 1 ? fmt(Math.floor(dias), 0) + (dias >= 2 ? " dias" : " dia") : fmt(Math.ceil(1 / dias), 0) + "× ao dia"; }
    /* Tudo de uma hortaliça em texto curto, para o quadro e para o cartão; o que não existe sai como traço. */
    function ficha(c, a) {
      var h = planta(c, a.id), P = h.plantio, A = a.adubo, g = c.T.geral, w = a.agua, t = a.melhor ? a.meses[a.melhor - 1].tipo : null;
      var ciclo = (h.tipos.filter(function (x) { return x.tipo === t; })[0] || h.tipos[0]).ciclo, npk = g.formula_npk.split("-").map(function (x) { return Number(x) * g.formula_g_m2 / 100; });
      var semNPK = !A.n && !A.p2o5 && !A.k2o;
      function dose(k, i) { return semNPK ? fmt(npk[i], 0) + "*" : A[k] ? faixa(A[k], umaCasa) : "–"; }
      return { id: a.id, nome: h.nome, espacamento: curto(P.linhas) + " × " + curto(P.plantas), como: P.como, ciclo: faixa(ciclo, inteiro), producao: P.producao ? faixa(P.producao, umaCasa) + " " + P.unidade : "–",
        v: a.calcario ? faixa(a.calcario.v2, inteiro) : "–", calcario: a.calcario ? faixa(a.calcario.dose, inteiro) : "–", organico: faixa(A.organico, umaCasa), n: dose("n", 0), p2o5: dose("p2o5", 1), k2o: dose("k2o", 2), geral: semNPK,
        rega: w ? fmt(w.etc, 1) + (w.referencia ? "¹" : "") : "–", intervalo: w ? regarACada(w.intervalo) : "–", total: w ? (w.sequeiro ? "0" : milhar(w.total)) : "–", cuidado: h.cuidado };
    }
    /* O adubo de plantio em produto comercial, por m²: a dose do nutriente dividida pelo teor do produto. */
    function produtos(c, a) {
      var g = c.T.geral, P = g.produtos.filter(function (p) { return a.adubo[p[0]]; });
      if (!P.length) return [fmt(g.formula_g_m2, 0) + " g da fórmula " + g.formula_npk];
      return P.map(function (p) { return faixa(a.adubo[p[0]].map(function (x) { return x / p[2]; }), inteiro) + " g de " + p[1]; });
    }
    /* Os meses de plantio em texto: seguidos viram "março a julho", e o ano pode virar no meio ("outubro a março"). */
    function meses(a, nivel) {
      var S = a.meses.map(function (m) { return !!m && m.nivel === nivel; }), n = S.filter(Boolean).length, partes = [];
      if (!n) return null;
      if (n === 12) return "o ano todo";
      S.forEach(function (x, i) {
        if (!x || S[(i + 11) % 12]) return;
        var k = 1;
        while (S[(i + k) % 12]) k++;
        partes.push(mes(i + 1) + (k === 1 ? "" : (k === 2 ? " e " : " a ") + mes((i + k - 1) % 12 + 1)));
      });
      return partes.join("; ");
    }

    // ------------------------------------------------------------------------ quadros --
    function quadroCalendario(d, c, V) {
      var linhas = [];
      GRUPOS.forEach(function (g) {
        var G = V.filter(function (a) { return planta(c, a.id).grupo === g[0]; });
        if (!G.length) return;
        linhas.push([{ t: g[1], negrito: true }].concat(u.MESES.map(function () { return ""; })));
        G.forEach(function (a) {
          linhas.push([{ t: planta(c, a.id).nome, negrito: a.proprio === 0 }].concat(a.meses.map(function (m) {
            return !m || m.nivel === 2 ? "" : m.nivel === 0 ? { t: "•", negrito: true, fundo: VERDE_CLARO } : { t: "c", fundo: AMBAR_CLARO };
          })));
        });
      });
      d.tabela([{ t: "Hortaliça", w: 0.256 }].concat(u.MESES_ABNT.map(function (m) { return { t: m, w: 0.062, a: "c" }; })), linhas,
        { tipo: "Quadro", titulo: "Meses de plantio das hortaliças que servem neste local", tam: 9, fonte: "calculado pelo aplicativo com a época e os limites de temperatura citados no texto.",
          notas: ["• é época boa e c é época com cuidado; em branco, não plante.", "em negrito, as que não pedem cuidado próprio, só os comuns a quase todas."] });
    }
    function quadroPlantio(d, c, V, cit) {
      var F = V.map(function (a) { return ficha(c, a); }), daAlface = F.some(function (f) { return f.rega.indexOf("¹") >= 0; }), clima = !!c.e.clima && !!c.e.regiao;
      var cols = clima ? [{ t: "Hortaliça", w: 0.2 }, { t: "Entre linhas e entre plantas (m)", w: 0.125 }, { t: "Como plantar", w: 0.195 }, { t: "Ciclo (dias)", w: 0.11 }, { t: "Produção por m²", w: 0.13 },
        { t: "Rega por dia (L/m²)", w: 0.08, a: "d" }, { t: "Regar a cada", w: 0.08, a: "d" }, { t: "Rega no ciclo (L/m²)", w: 0.08, a: "d" }] :
        [{ t: "Hortaliça", w: 0.27 }, { t: "Entre linhas e entre plantas (m)", w: 0.18 }, { t: "Como plantar", w: 0.27 }, { t: "Ciclo (dias)", w: 0.13 }, { t: "Produção por m²", w: 0.15 }];
      d.tabela(cols, F.map(function (f) { return [{ t: f.nome, negrito: true }, f.espacamento, f.como, f.ciclo, f.producao].concat(clima ? [f.rega, f.intervalo, f.total] : []); }),
        { tipo: "Quadro", titulo: clima ? "Plantio, produção e rega de cada hortaliça" : "Plantio e produção de cada hortaliça", tam: 9,
          fonte: cit.n("reyes2019") + (clima ? "; rega calculada pelo aplicativo com os coeficientes de " + cit.n("pereira2025") : "") + ".",
          notas: (clima ? ["a rega é a do mês mais exigente do ciclo, no melhor mês de plantio; a do ciclo desconta a chuva e serve de teto."] : []).concat(daAlface ? ["¹ sem coeficiente publicado pela FAO: vale a conta da alface."] : []) });
    }
    function quadroCanteiro(d, c, V, cit) {
      var F = V.map(function (a) { return ficha(c, a); }), g = c.T.geral;
      d.tabela([{ t: "Hortaliça", w: 0.27 }, { t: "V desejado (%)", w: 0.12, a: "d" }, { t: "Calcário (g/m²)", w: 0.14, a: "d" }, { t: "Adubo orgânico (kg/m²)", w: 0.15, a: "d" }, { t: "N (g/m²)", w: 0.1, a: "d" },
        { t: "P₂O₅ (g/m²)", w: 0.11, a: "d" }, { t: "K₂O (g/m²)", w: 0.11, a: "d" }], F.map(function (f) { return [{ t: f.nome, negrito: true }, f.v, f.calcario, f.organico, f.n, f.p2o5, f.k2o]; }),
      { tipo: "Quadro", titulo: "Preparo do canteiro por metro quadrado", tam: 9, fonte: "calculado pelo aplicativo com o V de " + cit.n("costa2008") + " e de " + cit.n("puiatti2019") + " e o adubo de " + cit.n("clemente2015") + ".",
        notas: ["1 t/ha é igual a 100 g/m², e 10 kg/ha, a 1 g/m²."].concat(F.some(function (f) { return f.geral; }) ? ["* sem dose própria na tabela da Embrapa: vale a regra geral de " + fmt(g.formula_g_m2, 0) + " g/m² da fórmula " + g.formula_npk + "."] : [],
          F.some(function (f) { return !f.geral && (f.n === "–" || f.p2o5 === "–" || f.k2o === "–"); }) ? ["– a tabela da Embrapa não traz a dose."] : []) });
    }

    // --------------------------------------------------------------------- textos da seção --
    function contagem(c) {
      var s = c.r.resumo, n = c.r.lista.length, soComum = s.so_comum - s.indicada, partes = [];
      if (s.nao_indicada === n) return "Nenhuma das " + n + " hortaliças é indicada neste local.";
      partes.push(s.indicada ? s.indicada + (s.indicada === 1 ? " é indicada" : " são indicadas") : "nenhuma dispensa cuidado");
      if (s.manejo) partes.push(s.manejo + (s.manejo === 1 ? " pede manejo" : " pedem manejo") + (soComum > 0 && c.r.comuns.length ? " (" + soComum + " só com os cuidados comuns a quase todas)" : ""));
      if (s.nao_indicada) partes.push(s.nao_indicada + (s.nao_indicada === 1 ? " não é indicada" : " não são indicadas"));
      return "Das " + n + " hortaliças, " + listar(partes) + " neste local.";
    }
    /* O que se planta no mês: { bons: ids, cuidado: ids }. */
    function noMes(c, m) {
      var X = c.e.regiao ? Horta.doMes(c.r, m) : [];
      return { bons: X.filter(function (x) { return x.nivel === 0; }).map(function (x) { return x.id; }), cuidado: X.filter(function (x) { return x.nivel === 1; }).map(function (x) { return x.id; }) };
    }
    function fraseDoMes(c, m) {
      if (!c.e.regiao) return "Falta o estado do ponto para dizer o que plantar em cada mês.";
      var x = noMes(c, m);
      if (!x.bons.length && !x.cuidado.length) return "Em " + mes(m) + ", nenhuma das que servem está na época.";
      return "Em " + mes(m) + (x.bons.length ? ", é época de " + nomes(c, x.bons) + "." : ", nenhuma está na época boa.") + (x.cuidado.length ? " Com cuidado: " + nomes(c, x.cuidado) + "." : "");
    }
    function rotacao(d, c, V, cit) {
      var grupos = {}, linhas = [], outras = [];
      V.forEach(function (a) { var f = planta(c, a.id).familia; (grupos[f] = grupos[f] || []).push(a.id); });
      Object.keys(grupos).sort().forEach(function (f) {
        if (FAMILIAS[f] && grupos[f].length > 1) linhas.push([{ t: "Família " + FAMILIAS[f] + " (" + f + ")", negrito: true }, maiuscula(nomes(c, grupos[f]))]);
        else outras = outras.concat(grupos[f]);
      });
      if (outras.length) linhas.push([{ t: "Outras, cada uma de uma família", negrito: true }, maiuscula(nomes(c, outras))]);
      d.paragrafo("Não plante duas vezes seguidas, no mesmo canteiro, hortaliças da mesma família: elas têm as mesmas doenças. A Embrapa sugere dividir a área em quatro faixas e trocar o grupo de cada uma a cada ciclo, com uma faixa em descanso ou em adubo verde " +
        cit.c("clemente2015") + ". O Quadro " + (d.contagem.Quadro + 1) + " separa por família as que servem aqui.");
      d.tabela([{ t: "Família", w: 0.36 }, { t: "Hortaliças que servem neste local", w: 0.64 }], linhas,
        { tipo: "Quadro", titulo: "Famílias para a rotação dos canteiros", tam: 9, fonte: "organizado pelo aplicativo " + cit.c("claro") + "." });
    }
    function menosCalcario(c, V) {
      return V.filter(function (a) { return a.calcario && a.calcario.v2[1] <= 60; }).map(function (a) { return a.id; });
    }

    function secao(d, doc, ctx, cit) {
      d.secao("Hortaliças para horta escolar e agricultura familiar", 120);
      var c = calcular(ctx);
      if (!c) { d.paragrafo("A lista de hortaliças não foi calculada nesta emissão."); return; }
      var e = c.e, V = validas(c), X = excluidas(c), K = cuidados(c), g = c.T.geral, L = c.T.limites, t = c.T.temperatura;
      d.paragrafo("Esta seção compara " + c.r.lista.length + " hortaliças com o solo, o relevo, o clima e a água deste ponto. Para cada uma, o aplicativo confere a época de plantio, a temperatura do ciclo inteiro, a textura, a drenagem, a profundidade, " +
        "as pedras, o declive, o sal e o sódio, e o pior fator decide. A lista muda quando qualquer um deles muda, e nenhuma hortaliça fica de fora sem o motivo.");
      d.paragrafo([{ t: contagem(c), negrito: true }, { t: " " + fraseDoMes(c, mesDoLaudo(ctx)) }]);
      d.paragrafo("A época de plantio é a que a Embrapa recomenda para cada região " + cit.c("clemente2015", "gondim2010", "reyes2019") + ". Dentro dela, a temperatura média de cada mês do ciclo é comparada com os limites que a FAO dá para a espécie " + cit.c("ecocrop") +
        ": a nota vai de 0, no limite que a planta não suporta, a 1, na faixa ideal, e vale o pior mês " + cit.c("ramirez2013") + ". Nota abaixo de " + fmt(L.termica_adequada, 1) + " é época com cuidado " + cit.c("lepage2017") +
        ", assim como passar de 25 °C nas espécies que a Embrapa descreve como de clima ameno.");
      if (e.clima && e.clima.ajuste_altitude !== null) {
        d.paragrafo("A temperatura da NASA " + cit.c("nasa_power") + " vale para a altitude média de uma área grande. O aplicativo a leva à altitude do terreno com 6,5 °C por quilômetro. Em " + t.estacoes + " estações do INMET " + cit.c("inmet") +
          ", essa correção baixou o erro da temperatura média do mês de " + fmt(t.rmse[0], 2) + " para " + fmt(t.rmse[1], 2) + " °C e, onde o desnível passa de " + t.desnivel_m + " m, de " + fmt(t.rmse_desnivel[0], 2) + " para " + fmt(t.rmse_desnivel[1], 2) + " °C.");
      }
      d.tabela([{ t: "Dado", w: 0.25 }, { t: "Valor usado", w: 0.33 }, { t: "De onde veio", w: 0.42 }], local(c).map(function (l) { return [{ t: l[0], negrito: true }, l[1], l[2]]; }),
        { tipo: "Quadro", titulo: "Dados do local usados na escolha das hortaliças", tam: 9, fonte: "organizado pelo aplicativo " + cit.c("claro") + "." });
      if (V.length) {
        if (K.length) {
          d.subsecao("Cuidados que o local pede");
          d.tabela([{ t: "O que o local tem", w: 0.34 }, { t: "O que fazer", w: 0.32 }, { t: "Para quais hortaliças", w: 0.34 }], K.map(function (k) { return [k.porque, k.fazer, k.quem]; }),
            { tipo: "Quadro", titulo: "Cuidados com a horta neste local", tam: 9, fonte: "regras do aplicativo, com as práticas de " + cit.n("gondim2010") + ", " + cit.n("jorge2016") + " e " + cit.n("reyes2019") + "." });
        }
        if (e.regiao) {
          d.subsecao("Quando plantar");
          quadroCalendario(d, c, V);
        }
        d.subsecao("Como plantar e preparar o canteiro");
        quadroPlantio(d, c, V, cit);
        if (e.clima && e.regiao) {
          d.paragrafo("Um litro por metro quadrado é o mesmo que 1 mm. Cada rega enche o solo até onde as raízes trabalham: a profundidade é a menor entre a do Zoneamento Agrícola de Risco Climático " + cit.c("zarc") + " e a da FAO " + cit.c("pereira2025") +
            ". Onde aparece “2× ao dia”, o solo não guarda a água de um dia inteiro.");
        }
        quadroCanteiro(d, c, V, cit);
        var menos = menosCalcario(c, V);
        d.paragrafo("Espalhe o calcário em toda a área e misture nos primeiros 20 cm cerca de " + g.calcario_dias_antes + " dias antes do plantio " + cit.c("reyes2019") + ". A dose sai do V atual, do V desejado e do PRNT, e a faixa vem das duas fontes do V desejado " +
          cit.c("costa2008", "puiatti2019") + "." + (menos.length > 1 ? " Deixe um canteiro à parte, com menos calcário, para " + nomes(c, menos) + "." : ""));
        d.paragrafo("As doses de adubo são para o plantio em solo de fertilidade baixa ou mediana " + cit.c("clemente2015") + ": com fósforo e potássio altos na análise, peça a redução à assistência técnica. Sem análise de solo, a regra geral da Embrapa é de " +
          faixa(g.adubo_organico, inteiro) + " kg/m² de composto ou esterco curtido e " + fmt(g.formula_g_m2, 0) + " g/m² da fórmula " + g.formula_npk + " " + cit.c("reyes2019") + ".");
        var exemplo = V.filter(function (a) { return a.adubo.n && a.adubo.p2o5 && a.adubo.k2o; }).sort(function (a, b) { return (b.id === "alface" ? 1 : 0) - (a.id === "alface" ? 1 : 0); })[0];
        d.paragrafo("Para comprar o adubo, divida a dose pelo teor do produto: " + listar(g.produtos.map(function (p) { return p[1] + " (" + fmt(100 * p[2], 0) + "% de " + { n: "N", p2o5: "P₂O₅", k2o: "K₂O" }[p[0]] + ")"; })) + ", conforme " + cit.n("costa2008") + "." +
          (exemplo ? " Por metro quadrado de " + minuscula(planta(c, exemplo.id).nome) + ", são " + listar(produtos(c, exemplo)) + "." : ""));
        d.paragrafo("Depois do plantio vem a cobertura: aos 20 dias nas hortaliças de 60 dias de ciclo, e aos 45 e aos 60 dias nas de 100 a 120 dias. Para 100 g/m² da fórmula no plantio, são ao todo " + fmt(g.cobertura.sulfato_amonio_g_m2, 0) +
          " g/m² de sulfato de amônio ou " + fmt(g.cobertura.ureia_g_m2, 0) + " g/m² de ureia " + cit.c("reyes2019") + ".");
        d.subsecao("Rotação e venda para a escola");
        rotacao(d, c, V, cit);
        d.paragrafo("Desde janeiro de 2026, pelo menos 45% do dinheiro federal da alimentação escolar tem de comprar direto da agricultura familiar " + cit.c("brasil2009", "brasil2025") + ". O calendário de plantio ajuda a combinar com a escola o que entregar em cada mês.");
      }
      if (X.length) {
        d.subsecao("Hortaliças não indicadas");
        d.tabela([{ t: "Motivo", w: 0.5 }, { t: "Hortaliças", w: 0.5 }], X.map(function (x) { return [x.motivo, x.quem]; }),
          { tipo: "Quadro", titulo: "Hortaliças não indicadas neste local e o motivo", tam: 9, fonte: "regras do aplicativo " + cit.c("claro") + ", com a época e os limites citados no início da seção." });
      }
      var falta = faltas(c);
      if (falta.length) d.paragrafo("Para completar a avaliação, falta" + (falta.length > 1 ? "m " : " ") + listar(falta) + ".");
      d.paragrafo("Limites: a época vale para a região inteira, e não para o município. A regra de que a argila só impede onde a água não escoa é do aplicativo. Cultivar, comprimento do dia, pragas, preço e costume da comunidade não entram na conta, e a assistência técnica local ajuda a escolher.");
    }

    // -------------------------------------------------------------------- frases do laudo --
    function fraseFinal(ctx) {
      var c = calcular(ctx);
      return c ? "Para horta escolar e agricultura familiar: " + minuscula(contagem(c)) + " " + fraseDoMes(c, mesDoLaudo(ctx)) : "A lista de hortaliças não foi calculada nesta emissão.";
    }
    function fraseResumo(ctx) {
      var c = calcular(ctx);
      return c ? "Das " + c.r.lista.length + " hortaliças avaliadas para horta escolar e agricultura familiar, " + validas(c).length + " servem neste local." : null;
    }
    function linhasTexto(ctx) {
      var c = calcular(ctx);
      if (!c) return [];
      return ["*Hortaliças para horta escolar e agricultura familiar*", contagem(c), fraseDoMes(c, mesDoLaudo(ctx))].concat(
        cuidados(c).filter(function (k) { return k.comum; }).map(function (k) { return "- Cuidado: " + k.porque + " " + k.fazer; }),
        excluidas(c).map(function (x) { return "- Fora da lista: " + minuscula(x.quem) + ". " + x.motivo; }));
    }
    /* Ids das referências que a seção pode citar neste laudo. */
    function referencias(ctx) {
      var c = calcular(ctx);
      if (!c) return [];
      return ["brasil2009", "brasil2025", "clemente2015", "costa2008", "ecocrop", "gondim2010", "jorge2016", "lepage2017", "puiatti2019", "ramirez2013", "reyes2019"].concat(c.e.clima ? ["inmet", "nasa_power", "pereira2025", "zarc"] : []);
    }

    return { calcular: calcular, validas: validas, cuidados: cuidados, excluidas: excluidas, faltas: faltas, local: local, ficha: ficha, produtos: produtos, meses: meses, contagem: contagem, noMes: noMes, fraseDoMes: fraseDoMes,
      mesEscolhido: mesDoLaudo, nomes: nomes, planta: planta, listar: listar,
      secao: secao, fraseFinal: fraseFinal, fraseResumo: fraseResumo, linhasTexto: linhasTexto, referencias: referencias };
  }

  return { criar: criar, NA_REGIAO: NA_REGIAO };
});
