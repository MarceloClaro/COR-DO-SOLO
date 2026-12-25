/*
 * GeoMaker Solo – critérios do SiBCS que se conferem com a foto, as respostas de campo e o laboratório, o laboratório ao lado das
 * estimativas e a segunda conta da calagem (docs/CRITERIOS_ESPEC.md).
 *
 * Não muda a classificação do motor: compara a amostra com o que o livro exige de cada classe. Os limites, os textos e as páginas
 * estão em dados/criterios_sibcs.json. Só o que foi medido ou visto no campo contradiz uma classe; a cor da foto e a faixa provável
 * de argila entram como apoio.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoCriterios = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var SIM = "atende", NAO = "nao_atende", INCERTO = "incerto", FALTA = "falta", FORA = "nao_aplica";
  var PAGINA = { "10R": 0, "2.5YR": 2.5, "5YR": 5, "7.5YR": 7.5, "10YR": 10, "2.5Y": 12.5, "5Y": 15 }, NOME = {}, VALORES = [2.5, 3, 4, 5, 6, 7, 8], CROMAS = [1, 2, 3, 4, 6, 8];
  Object.keys(PAGINA).forEach(function (n) { NOME[PAGINA[n]] = n.replace(".", ","); });

  function finito(x) { return typeof x === "number" && isFinite(x); }
  function num(x) { return finito(x) ? x : null; }
  function perto(lista, x) { return lista.reduce(function (m, y) { return Math.abs(y - x) < Math.abs(m - x) ? y : m; }); }
  function escreve(x, casas) { return x.toFixed(casas).replace(".", ","); }
  function entre(f, un, casas) { return f[0] === f[1] ? escreve(f[0], casas) + un : escreve(f[0], casas) + " a " + escreve(f[1], casas) + un; }
  function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }

  // ------------------------------------------------------------------ cor --
  /* Leitura de carta: página do matiz, valor e croma da ficha; `p` vem de GeoMotor.decompor. */
  function lerCor(p) { return PAGINA[p[0]] === undefined ? { h: null, v: p[1], c: p[2] } : { h: PAGINA[p[0]], v: p[1], c: p[2] }; }
  /* Regras de cor do SiBCS sobre uma leitura; matiz nulo é cor neutra ou da página gley. */
  var CORES = {
    matiz_vermelho: function (x) { return x.h !== null && x.h <= 2.5; },
    matiz_meio: function (x) { return x.h === null ? false : x.h > 2.5 && x.h < 7.5; },
    matiz_amarelo: function (x) { return x.h === null || x.h >= 7.5; },
    matiz_nao_vermelho: function (x) { return x.h === null || x.h > 2.5; },
    cromico: function (x) { return x.h !== null && (x.h <= 2.5 ? x.c >= 3 : x.h <= 5 && x.v >= 3 && x.c >= 4); },
    chernozemico_a: function (x) { return x.v <= 3 && x.c <= 3; },
    glei_cor: function (x) { return x.h === null || (x.h < 5 ? x.v >= 5 && x.c <= 1 : x.h <= 7.5 ? x.v >= 5 && x.c <= 2 : x.v >= 4 ? x.c <= 2 : x.c < 2); },
    planico_cor: function (x) { return x.h === null || (x.h >= 10 ? x.c <= 4 : x.h >= 5 && x.c <= 2); },
    planico_sodico_cor: function (x) { return x.h === null || (x.h >= 10 ? x.c <= 6 : x.h >= 5 && x.c <= 4); }
  };
  /* Chance de cada regra ser cumprida, com o erro de cor desta foto: as mesmas perturbações do Monte Carlo do motor. */
  function chancesDaCor(res, D, Motor) {
    var g = res.grupos[0], n = D.criterios_sibcs.aplicativo.simulacoes, rng = Motor.aleatorio(12345), s = res.erro_cor.camera, dp = D.referencia.umidade.umido.dp, soma = {}, ids = Object.keys(CORES);
    ids.forEach(function (id) { soma[id] = 0; });
    for (var i = 0; i < n; i++) {
      var m = Motor.munsellDeLab([g.lab[0] + s * rng.normal(), g.lab[1] + s * rng.normal(), g.lab[2] + s * rng.normal()]), x;
      if (res.entrada.umidade === "umido") x = lerCor(Motor.decompor(m.notacao));
      else {
        var u = Motor.converterUmidade(m, "umido", res.entrada.textura), h = u.h + dp.h * rng.normal(), v = u.v + dp.v * rng.normal(), c = u.c + dp.c * rng.normal();
        x = m.gley ? lerCor(Motor.decompor(u.notacao)) : { h: 2.5 * Math.round(Math.min(Math.max(h, 0), 15) / 2.5), v: perto(VALORES, v), c: perto(CROMAS, c) };
      }
      ids.forEach(function (id) { if (CORES[id](x)) soma[id]++; });
    }
    ids.forEach(function (id) { soma[id] /= n; });
    return soma;
  }

  // ---------------------------------------------------------- o que se sabe da amostra --
  /* `analise` traz duas camadas do laboratório: a de 0 a 20 cm (v_pct, ctc_t, m_pct, mo) e a de baixo, do horizonte B (t_b, v_b, m_b). A argila
   * do B é a do formulário, a mesma que o motor usou; sem ela, vale a faixa provável, se a foto for do B. `pst`: sódio, do cartão da água. */
  function observar(res, analise, pst, TAB) {
    var e = res.entrada, a = analise || {}, B = res.conta.horizonte === "B", L = TAB.limites, f = TAB.aplicativo.folga_t, est = res.composicao.argila;
    var arg = num(e.argila_b), v = num(a.v_b), t = num(a.t_b), m = num(a.m_b), s = v !== null && t !== null ? v * t / 100 : null;
    var atividade = arg !== null && arg >= L.fina_argila && t !== null ? 100 * t / arg : null;
    return { B: B, argila: arg !== null ? [arg, arg] : B ? [est.min, est.max] : null, medida: arg !== null, v: v, t: t, m: m, al: s !== null && m !== null && m < 100 ? m * s / (100 - m) : null,
      v_cima: num(a.v_pct), mo: num(a.mo), pst: num(pst), atividade: atividade, ctc_argila: atividade === null ? null : [atividade * (1 - f), atividade * (1 + f)], perfil: res.perfil || null,
      abrupta: e.transicao_abrupta === undefined ? null : e.transicao_abrupta, profundidade: e.profundidade_solo || null, drenagem: e.drenagem || null, estrutura: e.estrutura || null,
      cerosidade: e.cerosidade || null, matiz: res.grupos ? res.grupos[0].umida.notacao.replace(/\./g, ",") : null };
  }

  /* Faixa contra limite: toda de um lado, toda do outro, ou depende. */
  function aoMenos(f, lim) { return f[0] >= lim ? SIM : f[1] < lim ? NAO : INCERTO; }
  function abaixo(f, lim) { return f[1] < lim ? SIM : f[0] >= lim ? NAO : INCERTO; }
  function se(x) { return x ? SIM : NAO; }
  /* Falta dado: `itens` é o que falta; `op.antes`, o que já se sabe; `op.de`, a camada; `op.olhar`, o que se vê no campo. */
  function falta(itens, op) {
    op = op || {};
    var fim = op.de ? " " + op.de : "";
    return [FALTA, (op.antes ? op.antes + "; " : "") + "falta " + (op.olhar ? "olhar " : "") + listar(itens) + fim, null, itens.map(function (i) { return i + fim; })];
  }
  var DUAS_ARGILAS = ["a argila de cima e a de baixo"], CIMA = "a amostra é do horizonte de cima";
  var TORRAO = { graos_soltos: "grãos soltos", granular: "torrão granular", blocos: "torrão em blocos", prismas: "torrão em prismas", macica: "torrão maciço" };
  var BRILHO = { nao: "sem cerosidade", fraca: "cerosidade fraca", nitida: "cerosidade nítida" };
  var FUNDO = { ate_50: "rocha até 50 cm", "50_a_100": "rocha entre 50 e 100 cm", mais_de_100: "mais de 100 cm até a rocha" };
  var AGUA = { boa: "drenagem boa", moderada: "drenagem moderada", imperfeita: "drenagem imperfeita", ma: "drenagem má" };
  function argila(teste) {
    return function (o, cor, TAB) {
      return o.argila ? [teste(o.argila, TAB.limites), entre(o.argila, "% de argila", 0) + " no B" + (o.medida ? "" : ", pela faixa provável"), o.medida ? "laboratorio" : "estimativa"] : falta(["a argila"], { de: "do B" });
    };
  }
  function relacao(o) { return "argila de " + escreve(o.perfil.argila_a, 0) + "% em cima e " + escreve(o.perfil.argila_b, 0) + "% embaixo, " + escreve(o.perfil.relacao, 2) + " vez"; }
  function atividade(o) { return "cerca de " + escreve(o.atividade, 0) + " cmolc por kg de argila no B"; }
  /* Sem a CTC da argila: solo arenoso, em que ela não se usa, ou o que falta medir no B. */
  function semCTC(o, TAB, comV) {
    if (o.medida && o.argila[0] < TAB.limites.fina_argila) return [FORA, escreve(o.argila[0], 0) + "% de argila no B: abaixo de " + TAB.limites.fina_argila + "%, a CTC da argila não se usa", "laboratorio"];
    return falta([].concat(o.t === null ? ["a CTC (T)"] : [], o.medida ? [] : ["a argila"], comV && o.v === null ? ["o V%"] : []), { de: "do B" });
  }
  function daCor(id) {
    return function (o, cor, TAB) {
      if (!o.B && id !== "glei_cor") return falta(["a cor"], { antes: CIMA, de: "do B" });
      if (!finito(cor[id])) return falta(["a cor"]);
      var p = cor[id], q = TAB.aplicativo.chance;
      return [p >= q ? SIM : p <= 1 - q ? NAO : INCERTO, "cor úmida " + o.matiz + "; chance de " + Math.round(100 * p) + "% de atender, com o erro de cor", "foto"];
    };
  }
  /* Cada teste devolve [situação, o que se viu nesta amostra, de onde veio, o que falta]. */
  var TESTES = {
    chernozemico_a: function (o, cor, TAB) {
      var L = TAB.limites, x = o.mo === null ? null : o.mo / TAB.aplicativo.carbono_por_mo, lab = [].concat(o.v_cima === null ? ["o V%"] : [], x === null ? ["a matéria orgânica"] : []), r;
      if (o.v_cima !== null && o.v_cima < L.chernozemico_v) return [NAO, "V de " + escreve(o.v_cima, 0) + "% de 0 a 20 cm", "laboratorio"];
      if (x !== null && x < L.chernozemico_carbono) return [NAO, "carbono perto de " + escreve(x, 0) + " g/kg de 0 a 20 cm", "laboratorio"];
      if (o.B) return falta(["a cor"].concat(lab), { antes: "a amostra é do B", de: "do horizonte de cima" });
      r = daCor("glei_cor")(o, { glei_cor: cor.chernozemico_a }, TAB);
      return r[0] === SIM && lab.length ? falta(lab, { antes: r[1], de: "do horizonte de cima" }) : r;
    },
    b_textural: function (o) {
      var firme = (o.estrutura === "blocos" || o.estrutura === "prismas") && o.cerosidade === "nitida";
      if (o.perfil && (o.perfil.atende_b_textural || o.perfil.mudanca_abrupta)) return [SIM, relacao(o), "laboratorio"];
      if (firme) return [SIM, TORRAO[o.estrutura] + " com " + BRILHO.nitida, "campo"];
      if (!o.perfil) return falta(["a argila de cima e a de baixo, ou a cerosidade"]);
      return [o.cerosidade === "nao" ? NAO : INCERTO, relacao(o) + (o.cerosidade ? "; " + BRILHO[o.cerosidade] : "; falta olhar a cerosidade"), "laboratorio"];
    },
    sem_b_textural: function (o) { return o.perfil ? [se(!o.perfil.atende_b_textural && !o.perfil.mudanca_abrupta), relacao(o), "laboratorio"] : falta(DUAS_ARGILAS); },
    abrupta: function (o) {
      if (!o.perfil) return falta(DUAS_ARGILAS);
      if (o.perfil.mudanca_abrupta) return [SIM, relacao(o) + ", em passagem curta", "laboratorio"];
      if (!o.perfil.atende_b_textural || o.abrupta === false) return [NAO, relacao(o) + (o.abrupta === false ? ", em passagem longa" : ""), "laboratorio"];
      return [o.abrupta ? SIM : INCERTO, relacao(o) + (o.abrupta ? ", em passagem curta" : "; falta dizer se a passagem é curta"), "laboratorio"];
    },
    gradiente_nitico: function (o, cor, TAB) { return o.perfil ? [se(o.perfil.relacao <= TAB.limites.nitico_relacao), relacao(o), "laboratorio"] : falta(DUAS_ARGILAS); },
    argila_15: argila(function (f, L) { return aoMenos(f, L.fina_argila) === SIM ? SIM : INCERTO; }),
    argila_35: argila(function (f, L) { return aoMenos(f, L.nitico_argila); }),
    argila_30: argila(function (f, L) { return aoMenos(f, L.vertico_argila); }),
    arenosa: argila(function (f, L) { return f[1] <= L.fina_argila ? SIM : f[0] > L.fina_argila ? NAO : INCERTO; }),
    ctc_17: function (o, cor, TAB) { return o.ctc_argila ? [abaixo(o.ctc_argila, TAB.limites.latossolico_ctc), atividade(o), "laboratorio"] : semCTC(o, TAB); },
    tb_ou_ta_v: function (o, cor, TAB) {
      var L = TAB.limites, r;
      if (!o.ctc_argila) return semCTC(o, TAB);
      r = abaixo(o.ctc_argila, L.atividade_alta);
      if (r === SIM) return [SIM, atividade(o), "laboratorio"];
      if (o.v === null) return falta(["o V%"], { antes: atividade(o), de: "do B" });
      return [o.v < L.v_alta || aluminico(o, L) ? SIM : r === NAO ? NAO : INCERTO, atividade(o) + " e V de " + escreve(o.v, 0) + "%", "laboratorio"];
    },
    tb_ou_aluminico: function (o, cor, TAB) {
      var L = TAB.limites, r;
      if (!o.ctc_argila) return semCTC(o, TAB);
      r = abaixo(o.ctc_argila, L.atividade_alta);
      if (r === SIM) return [SIM, atividade(o), "laboratorio"];
      if (o.al === null) return falta(o.v === null ? ["o V%"].concat(o.m === null ? ["a saturação por alumínio"] : []) : ["a saturação por alumínio"], { antes: atividade(o), de: "do B" });
      return [aluminico(o, L) ? SIM : r === NAO ? NAO : INCERTO, atividade(o) + " e alumínio de " + escreve(o.al, 1) + " cmolc/dm³", "laboratorio"];
    },
    ta_v_alta: function (o, cor, TAB) {
      var L = TAB.limites, r;
      if (o.v !== null && o.v < L.v_alta) return [NAO, "V de " + escreve(o.v, 0) + "% no B", "laboratorio"];
      if (!o.ctc_argila) return semCTC(o, TAB, true);
      r = aoMenos(o.ctc_argila, L.atividade_alta);
      return r === SIM && o.v === null ? falta(["o V%"], { antes: atividade(o), de: "do B" }) : [r, atividade(o) + (o.v === null ? "" : " e V de " + escreve(o.v, 0) + "%"), "laboratorio"];
    },
    cerosidade_fraca: function (o) { return o.cerosidade ? [se(o.cerosidade !== "nitida"), BRILHO[o.cerosidade], "campo"] : falta(["a cerosidade"], { olhar: true }); },
    cerosidade_nitica: function (o) {
      if (!o.cerosidade || !o.estrutura) return falta([].concat(o.estrutura ? [] : ["o formato do torrão"], o.cerosidade ? [] : ["a cerosidade"]), { olhar: true });
      var blocos = o.estrutura === "blocos" || o.estrutura === "prismas";
      return [!blocos || o.cerosidade === "nao" ? NAO : o.cerosidade === "nitida" ? SIM : INCERTO, TORRAO[o.estrutura] + ", " + BRILHO[o.cerosidade], "campo"];
    },
    rocha_50: function (o) { return o.profundidade ? [se(o.profundidade === "ate_50"), FUNDO[o.profundidade], "campo"] : falta(["a profundidade até a rocha"]); },
    sem_rocha_50: function (o) { return o.profundidade ? [se(o.profundidade !== "ate_50"), FUNDO[o.profundidade], "campo"] : falta(["a profundidade até a rocha"]); },
    agua: function (o) { return o.drenagem ? [o.drenagem === "boa" ? NAO : o.drenagem === "moderada" ? INCERTO : SIM, AGUA[o.drenagem], "campo"] : falta(["a drenagem"]); },
    carbono_80: function (o, cor, TAB) {
      if (o.mo === null) return falta(["a matéria orgânica"], { de: "do horizonte de cima" });
      var x = o.mo / TAB.aplicativo.carbono_por_mo;
      return [aoMenos([x, x / TAB.aplicativo.densidade_organico], TAB.limites.histico_carbono), "matéria orgânica de " + escreve(o.mo, 0) + " g/dm³ de 0 a 20 cm", "laboratorio"];
    },
    sodico: function (o, cor, TAB) { return o.pst === null ? falta(["a porcentagem de sódio (PST)"]) : [se(o.pst >= TAB.limites.sodico_pst), "PST de " + escreve(o.pst, 0) + "%", "laboratorio"]; },
    sem_sodico: function (o, cor, TAB) { return o.pst === null ? falta(["a porcentagem de sódio (PST)"]) : [se(o.pst < TAB.limites.sodico_pst), "PST de " + escreve(o.pst, 0) + "%", "laboratorio"]; }
  };
  ["matiz_vermelho", "matiz_meio", "matiz_amarelo", "matiz_nao_vermelho", "cromico", "glei_cor", "planico_cor", "planico_sodico_cor"].forEach(function (id) { TESTES[id] = daCor(id); });
  function aluminico(o, L) { return o.al !== null && o.al >= L.al_aluminico && o.m >= L.m_aluminico; }

  function testar(id, o, cor, TAB) {
    var r = TESTES[id](o, cor, TAB);
    return { id: id, exige: TAB.criterios[id], situacao: r[0], nesta: r[1], fonte: r[2], faltam: r[3] || [] };
  }

  /* As 22 classes na ordem da chance, com os seus critérios. "Contradita": algo medido ou visto no campo não atende. */
  function conferir(res, analise, pst, D, Motor) {
    var TAB = D.criterios_sibcs, o = observar(res, analise, pst, TAB), cor = chancesDaCor(res, D, Motor);
    var classes = res.classes.map(function (k) {
      var itens = TAB.classes[k.codigo].itens.map(function (i) { var r = testar(i[0], o, cor, TAB); r.pagina = i[1]; return r; });
      return { codigo: k.codigo, nome: k.nome, prob: k.prob, itens: itens, perfil: TAB.classes[k.codigo].perfil,
        contradita: itens.some(function (i) { return i.situacao === NAO && (i.fonte === "laboratorio" || i.fonte === "campo"); }) };
    });
    var livres = classes.filter(function (k) { return !k.contradita; });
    return { horizonte: res.conta.horizonte, cor: cor, matiz: o.matiz, classes: classes, compativel: livres[0] || null,
      chance_contradita: classes.reduce(function (s, k) { return s + (k.contradita ? k.prob : 0); }, 0) };
  }

  // ------------------------------------------------- laboratório ao lado das estimativas --
  /* O laboratório de 0 a 20 cm diante da faixa provável do motor, só onde os dois são da mesma camada: pH, V, T e m, que o motor tira do horizonte de
   * cima, e, com a foto do horizonte de cima, a argila e a matéria orgânica. T e matéria orgânica vêm por dm³ e a faixa é por kg: entra a folga. */
  function estimativas(res, analise, TAB) {
    var a = analise || {}, q = res.quimica, c = res.composicao, f = TAB.aplicativo.folga_t, r = {};
    function junta(id, valor, faixa, folga) {
      if (!finito(valor)) return;
      r[id] = { valor: valor, min: faixa.min, max: faixa.max, situacao: valor * (1 + folga) < faixa.min ? "abaixo" : valor * (1 - folga) > faixa.max ? "acima" : "dentro" };
    }
    junta("ph", a.ph, q.ph, 0);
    junta("v_pct", a.v_pct, q.v_pct, 0);
    junta("ctc_t", a.ctc_t, q.ctc_t, f);
    junta("m_pct", a.m_pct, q.m_pct, 0);
    if (res.conta.horizonte === "A") {
      if (num(res.entrada.argila_a) === null) junta("argila", a.argila, c.argila, 0);
      junta("mo", finito(a.mo) ? a.mo / 10 : null, c.mo, f);
    }
    return r;
  }

  // ------------------------------------------------- segunda conta da calagem --
  /* Método do alumínio, cálcio e magnésio (Sousa; Lobato, 2004, p. 82-83), com os valores deduzidos de V, T, m e K do laboratório, de 0 a 20 cm. */
  function calagem(a, prnt, TAB) {
    var K = TAB.calagem, v = num(a.v_pct), t = num(a.ctc_t), m = num(a.m_pct), arg = num(a.argila);
    if (v === null || t === null || m === null || arg === null || t <= 0 || m >= 100) return null;
    var s = v * t / 100, al = m * s / (100 - m), k = num(a.k), cm = Math.max(0, s - (k === null ? 0 : k * K.k_cmolc_por_mg)), f = 100 / prnt, areia = arg < K.argila;
    var dose = f * (areia ? Math.max(2 * al, K.ca_mg - cm) : 2 * al + Math.max(0, K.ca_mg - cm));
    return { v: v, t: t, m: m, prnt: prnt, alvo: K.ca_mg, al: al, ca_mg: cm, sem_k: k === null, dose: dose, regra: areia ? "areia" : cm < K.ca_mg ? "aluminio_ca_mg" : "aluminio", v_final: Math.min(100, v + dose * prnt / t),
      v_medio: K.v_medio, ctc: t < K.ctc_baixa ? "baixa" : t > K.ctc_alta ? "alta" : null };
  }

  return { CORES: CORES, NOME: NOME, listar: listar, lerCor: lerCor, chancesDaCor: chancesDaCor, observar: observar, testar: testar, conferir: conferir, estimativas: estimativas, calagem: calagem };
});
