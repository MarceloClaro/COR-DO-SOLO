/* GeoMaker Solo: análise integrada do solo (docs/CRUZAMENTOS_ESPEC.md).
 * Cruza a classe, a cor, as respostas de campo, o laboratório, o clima corrigido, o relevo, os mapas e o satélite em
 * catorze leituras, com a aptidão agrícola das terras de Ramalho Filho e Beek (1995) no centro. Aqui ficam só números e
 * decisões; o texto fica em web/laudo_cruzamentos.js. O que falta vira uma falta declarada, nunca um valor suposto.
 * Funções puras; a tabela é dados/cruzamentos.json. Gêmeo em Python: geomaker_solo/cruzamentos.py.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./agua.js"), require("./territorio.js"));
  else raiz.GeoCruza = fabrica(raiz.GeoAgua, raiz.GeoTerritorio);
})(typeof self !== "undefined" ? self : this, function (Agua, Territorio) {
  "use strict";

  var MANEJOS = ["A", "B", "C"], FATORES = ["f", "h", "o", "e", "m"], CLASSES = ["boa", "regular", "restrita"];
  var RESTRITAS = ["imperfeita", "ma"];

  function erro(m) { throw new Error(m); }
  function vazio(x) { return x === null || x === undefined; }
  function finito(x) { return typeof x === "number" && isFinite(x); }
  function soma(v) { return v.reduce(function (s, x) { return s + x; }, 0); }
  function contem(lista, x) { return lista.indexOf(x) >= 0; }
  /* Quantos limites o valor alcança (com o limite incluído) ou ultrapassa (sem ele). */
  function alcanca(x, limites) { return limites.filter(function (l) { return x >= l; }).length; }
  function passa(x, limites) { return limites.filter(function (l) { return x > l; }).length; }

  // --------------------------------------------------------------- água e clima --
  /* Balanço mensal do perfil: o armazenamento cai pela exponencial de Thornthwaite e Mather nos meses em que a chuva não
   * cobre a ET0, e o ano se repete até o armazenamento de dezembro fechar com o do ano anterior. Mês sem água é o que
   * tem ETa menor que metade da ET0, o critério da FAO (1996) com a reserva do solo contada. */
  function balancoMensal(chuva, et0, cad) {
    if (!finito(cad) || cad <= 0) erro("água disponível do perfil: informe um valor maior que zero (mm)");
    [chuva, et0].forEach(function (v) {
      if (!Array.isArray(v) || v.length !== 12 || !v.every(function (x) { return finito(x) && x >= 0; })) erro("balanço mensal: informe os 12 meses de chuva e de ET0 (mm)");
    });
    var s = cad, meses, antes, anos = 0;
    do {
      antes = s;
      meses = [];
      anos++;
      for (var m = 0; m < 12; m++) {
        var p = chuva[m], e = et0[m], inicio = s, eta = e, excedente = 0;
        if (p >= e) {
          s = Math.min(cad, inicio + p - e);
          excedente = inicio + p - e - s;
        } else {
          s = inicio * Math.exp((p - e) / cad);
          eta = p + inicio - s;
        }
        meses.push({ mes: m + 1, chuva: p, et0: e, eta: eta, armazenamento: s, deficit: e - eta, excedente: excedente, razao: e > 0 ? eta / e : 1 });
      }
    } while (Math.abs(s - antes) > 1e-9 && anos < 500);
    var maior = Math.max.apply(null, et0);
    return { cad: cad, meses: meses, sem_agua: meses.filter(function (x) { return x.razao < 0.5; }).map(function (x) { return x.mes; }),
      excedente: soma(meses.map(function (x) { return x.excedente; })), deficit: soma(meses.map(function (x) { return x.deficit; })),
      dias_de_reserva: maior > 0 ? cad / (maior / 30.4375) : null };
  }

  function erosividade(chuva, TAB) {
    var total = soma(chuva), E = TAB.erosividade;
    if (!(total > 0)) return null;
    var meses = chuva.map(function (p) { return E.a * Math.pow(p * p / total, E.b); }), r = soma(meses);
    var pci = 100 * soma(chuva.map(function (p) { return p * p; })) / (total * total);
    return { r: r, classe: E.classes[passa(r, E.limites)], meses: meses, pci: pci, pci_classe: E.pci_classes[passa(pci, E.pci)] };
  }

  // ----------------------------------------- aptidão agrícola: graus dos cinco fatores --
  function grauAgua(n, chuvaAnual, TAB) {
    var L = TAB.chuva_anual, meses = n === 0 ? 0 : n <= 2 ? 0.5 : n === 3 ? 1 : n <= 5 ? (chuvaAnual < L[2] ? 2 : 1) : n === 6 ? 2 : n <= 9 ? 3 : 4;
    var anual = chuvaAnual < L[0] ? 4 : chuvaAnual < L[1] ? 3 : chuvaAnual < L[2] ? 2 : 0;
    return { grau: Math.max(meses, anual), por_meses: meses, por_chuva: anual };
  }
  /* V (%), T (cmolc/kg) e m (%); CE do extrato (dS/m) e PST (%) quando houver. Sais e sódio ficam à parte: não melhoram com adubo. */
  function grauFertilidade(q, TAB) {
    var F = TAB.fertilidade, s = q.v * q.t / 100, nutrientes;
    function atende(k) { return q.v > F[k].v_acima && s > F[k].s_acima && q.m < F[k].m_abaixo; }
    nutrientes = atende("nulo") ? 0 : atende("ligeiro") ? 1 : q.m >= F.forte_m ? 3 : 2;
    var ce = vazio(q.cees) || q.cees < F.cees[0] ? 0 : q.cees <= F.cees[1] ? 2 : q.cees <= F.cees[2] ? 3 : 4;
    var na = vazio(q.pst) || q.pst < F.pst[0] ? 0 : q.pst <= F.pst[1] ? 2 : 3;
    return { grau: Math.max(nutrientes, ce, na), nutrientes: nutrientes, sais: Math.max(ce, na), soma_bases: s };
  }
  function grauErosao(declive, abrupta, TAB) {
    return alcanca(declive, TAB.declive_erosao) + (abrupta && declive < TAB.declive_erosao[1] ? 1 : 0);
  }
  function grauMecanizacao(x, TAB) {
    var g = [alcanca(x.declive, TAB.declive_mecanizacao), TAB.drenagem[x.drenagem], x.profundidade <= 0.5 ? 2 : x.profundidade < 1 ? 1 : 0];
    if (x.argila <= 15 || x.argila > 60) g.push(1);
    if (x.codigo === "VX") g.push(2);
    return Math.max.apply(null, g);
  }
  /* Graus de cada nível de manejo: o A fica como a terra é; o B recebe as práticas simples e o C também as intensivas (tabela 12). */
  function noManejo(g, nivel) {
    var A = nivel === "A", B = nivel === "B", n = g.nutrientes, e = g.e;
    if (!A) {
      if (n <= 2) n = Math.max(0, n - (B ? 1 : 1.5));
      else if (n <= 3 && g.m <= 2) n = B ? 2 : 1.5;
      if (e <= 2) e = Math.max(0, e - (B ? 1 : 2));
      else if (e < 3) e = 2;
    }
    return { f: Math.max(n, g.sais), h: g.h, o: !A && g.o > 0 && g.o <= 2 ? g.o - 0.5 : g.o, e: e, m: g.m };
  }
  /* Fatores que passam do limite da classe; `i` é a coluna do nível de manejo nas lavouras. */
  function acima(x, limites, i) { return FATORES.filter(function (f) { return x[f] > (i === null ? limites[f] : limites[f][i]); }); }
  function lavoura(x, i, Q) {
    for (var k = 0; k < 3; k++) {
      var fora = acima(x, Q.lavoura[CLASSES[k]], i);
      // nota das tabelas 9 e 10: erosão forte no nível A pede fertilidade até ligeira a moderada
      if (k === 2 && i === 0 && Q.erosao_forte_fertilidade !== null && x.e >= 3 && x.f > Q.erosao_forte_fertilidade && !contem(fora, "f")) fora = ["f"].concat(fora);
      if (!fora.length) return { classe: CLASSES[k], limitantes: k ? acima(x, Q.lavoura[CLASSES[k - 1]], i) : [] };
      if (k === 2) return { classe: "inapta", limitantes: fora };
    }
    return null;
  }
  function uso(x, limites) {
    for (var k = 0; k < 3; k++) if (!acima(x, limites[CLASSES[k]], null).length) return CLASSES[k];
    return "inapta";
  }
  function letra(classe, l) { return classe === "boa" ? l.toUpperCase() : classe === "regular" ? l : classe === "restrita" ? "(" + l + ")" : ""; }
  function simbolo(grupo, pares) { return grupo + pares.map(function (p) { return letra(p[0], p[1]); }).join("").replace(/\)\(/g, ""); }

  function aptidao(g, regiao, TAB) {
    var Q = TAB.quadro_guia[regiao], graus = {}, lav = {}, lim = {};
    MANEJOS.forEach(function (n, i) {
      graus[n] = noManejo(g, n);
      var r = lavoura(graus[n], i, Q);
      lav[n] = r.classe;
      lim[n] = r.limitantes;
    });
    var plantada = uso(graus.B, Q.pastagem_plantada), silvicultura = uso(graus.B, Q.silvicultura), natural = uso(graus.A, Q.pastagem_natural);
    var melhor = Math.min.apply(null, MANEJOS.map(function (n) { return lav[n] === "inapta" ? 9 : CLASSES.indexOf(lav[n]) + 1; }));
    var grupo = melhor < 9 ? melhor : plantada !== "inapta" ? 4 : silvicultura !== "inapta" || natural !== "inapta" ? 5 : 6;
    return { regiao: regiao, tabela: Q.tabela, graus: graus, lavoura: lav, limitantes: lim, pastagem_plantada: plantada, silvicultura: silvicultura, pastagem_natural: natural, grupo: grupo,
      simbolo: grupo <= 3 ? simbolo(grupo, [[lav.A, "a"], [lav.B, "b"], [lav.C, "c"]]) : grupo === 4 ? simbolo(4, [[plantada, "p"]]) :
        grupo === 5 ? simbolo(5, [[silvicultura, "s"], [natural, "n"]]) : "6" };
  }
  function regiao(lat, semiarido, TAB) {
    return semiarido ? "semiarido" : finito(lat) && lat < TAB.tropico_capricornio ? "subtropical" : "tropical_umido";
  }

  // ---------------------------------------------------- irrigação, sais e nutrientes --
  function metodos(usda, declive, TAB) {
    var inf = TAB.infiltracao[usda], D = TAB.declive_superficie, motivos = [];
    if (inf[1] === null) motivos.push("infiltracao");
    if (finito(declive) && declive > D[1]) motivos.push("declive");
    return { infiltracao: inf.slice(), motivos: motivos,
      superficie: motivos.length ? "nao" : !finito(declive) ? "sem_declive" : declive <= D[0] ? "sulco_reto" : "sulco_em_contorno" };
  }
  /* kg/ha de sais em `lamina` mm de água com CE `ecw`: 1 mm num hectare são 10 m³. */
  function saisDaAgua(ecw, lamina, TAB) { return TAB.sais.mg_l_por_ds_m * ecw * lamina * 10 / 1000; }

  function faixaDaArgila(argila) { return argila <= 15 ? "15" : argila <= 35 ? "35" : argila <= 60 ? "60" : "100"; }
  /* Os nomes seguem a regra do motor (15% já é média); as tabelas do Cerrado, acima, contam 15% na primeira coluna. */
  function grupoTextural(argila) { return argila < 15 ? "arenosa" : argila < 35 ? "media" : argila < 60 ? "argilosa" : "muito_argilosa"; }
  /* Tabelas 1 e 2 do Anexo 6: "baixa" é menor que o primeiro limite; as outras vão até o limite, incluído. */
  function teor(tabela, argila, x, TAB) {
    var L = TAB[tabela][faixaDaArgila(argila)];
    return TAB.classes_teor[x < L[0] ? 0 : 1 + passa(x, L.slice(1))];
  }
  /* Fósforo por Mehlich-1 no Cerrado: capacidade tampão (kg de P2O5/ha por mg/dm³), nível crítico para 80% da produção e dose corretiva. */
  function fosforo(argila, p, TAB) {
    var F = TAB.fosforo, c = Math.min(F.argila[1], Math.max(F.argila[0], argila));
    var ctp = F.ctp_a * Math.exp(F.ctp_b * c), nc = F.nc_a - F.nc_b * c;
    return { ctp: ctp, nc: nc, vezes: ctp / (F.ctp_a * Math.exp(F.ctp_b * F.referencia_arenoso)), fora_da_faixa: c !== argila,
      classe: vazio(p) ? null : F.classes[passa(p, F.limites[faixaDaArgila(argila)])], dose: vazio(p) ? null : Math.max(0, (nc - p) * ctp) };
  }
  function potassio(t, k, TAB) {
    var K = TAB.potassio, baixa = t < K.ctc, L = K[baixa ? "menor" : "maior"];
    if (vazio(k)) return { classe: null, total: null, gradual: null, ctc_baixa: baixa };
    var i = passa(k, L.limites);
    return { classe: K.classes[i], total: L.total[i], gradual: L.gradual[i], ctc_baixa: baixa };
  }

  // ------------------------------------------------------------------ análise inteira --
  /* Decisões de cada cruzamento. `e` é a entrada de docs/CRUZAMENTOS_ESPEC.md, seção 3; null é dado que não existe. */
  function analisar(e, TAB) {
    var itens = [], faltas = [], q = e.quimica || {}, k = e.classe, clima = e.clima, terreno = e.terreno, arg = e.argila;
    var declive = terreno && finito(terreno.declive) ? terreno.declive : null, S = TAB.sais;
    var dren = e.drenagem || (k ? k.drenagem : null), zp = e.profundidade_solo || (k ? k.profundidade : null);
    var restricoes = k ? k.restricoes : [], temQuimica = finito(q.v) && finito(q.t) && finito(q.m);
    function medido(x) { return contem(q.medidos || [], x); }
    function item(id, nivel, valores) { itens.push({ id: id, nivel: nivel, valores: valores }); }
    /* true quando nada falta; `essencial` false deixa o cruzamento sair e ainda declara a falta. */
    function tem(id, pares) {
      var f = pares.filter(function (p) { return !p[1]; }).map(function (p) { return p[0]; });
      if (f.length) faltas.push({ id: id, falta: f });
      return !f.length;
    }

    var zona = zp ? TAB.profundidade_m[zp] : null, balanco = null, apt = null, chuva = clima ? erosividade(clima.chuva, TAB) : null;
    var total = clima ? soma(clima.chuva) : null;
    if (clima && finito(e.ad) && zona) balanco = balancoMensal(clima.chuva, clima.et0, 100 * e.ad * zona);
    var excedente = balanco ? balanco.excedente : null, sem = balanco ? balanco.sem_agua.length : null;

    if (tem("aptidao", [["quimica", temQuimica], ["clima", !!clima], ["drenagem", !!dren], ["declive", declive !== null], ["argila", !!arg], ["profundidade", !!zona]].concat(finito(e.ad) ? [] : clima ? [["ad", false]] : []))) {
      var fer = grauFertilidade({ v: q.v, t: q.t, m: q.m, cees: e.cees, pst: e.pst }, TAB), hid = grauAgua(sem, total, TAB);
      var g = { nutrientes: fer.nutrientes, sais: fer.sais, h: hid.grau, o: TAB.drenagem[dren], e: grauErosao(declive, !!e.transicao_abrupta, TAB),
        m: grauMecanizacao({ declive: declive, drenagem: dren, profundidade: zona, argila: arg.valor, codigo: k ? k.codigo : null }, TAB) };
      apt = aptidao(g, regiao(e.lat, !!clima.semiarido, TAB), TAB);
      item("aptidao", apt.grupo <= 2 ? "favoravel" : apt.grupo === 6 ? "alerta" : "atencao",
        { simbolo: apt.simbolo, grupo: apt.grupo, soma_bases: fer.soma_bases, sais: fer.sais, por_meses: hid.por_meses, por_chuva: hid.por_chuva });
    }
    if (tem("reserva", [["clima", !!clima], ["ad", finito(e.ad)], ["profundidade", !!zona]])) {
      item("reserva", sem >= 7 ? "alerta" : sem >= 3 ? "atencao" : "favoravel", { meses: balanco.sem_agua.slice(), dias: balanco.dias_de_reserva, cad: balanco.cad,
        profundidade: zona, excedente: excedente, deficit: balanco.deficit, chuva: total, et0: soma(clima.et0) });
    }
    if (tem("drenagem", [["cor", !!e.cor], ["drenagem", !!dren]])) {
      var R = TAB.cor_reduzida, restrita = contem(RESTRITAS, dren), leitura;
      var reduzida = (e.cor.gley || (e.cor.v >= R.valor_min && e.cor.c <= R.croma_max)) && (e.horizonte !== "A" || !!e.mosqueado);
      var baixada = !!terreno && finito(terreno.tpi) && terreno.tpi < TAB.tpi_baixada_m;
      leitura = reduzida ? (restrita ? "cor_e_drenagem" : "cor_contra_drenagem") : restrita ? (e.cor.c >= R.croma_viva && !e.mosqueado ? "viva_contra_drenagem" : "restrita") :
        baixada ? "baixada" : "coerente";
      item("drenagem", leitura === "coerente" ? "favoravel" : leitura === "cor_e_drenagem" ? "alerta" : "atencao",
        { leitura: leitura, drenagem: dren, origem: e.drenagem ? "campo" : "classe", v: e.cor.v, c: e.cor.c, tpi: terreno && finito(terreno.tpi) ? terreno.tpi : null });
    }
    if (tem("erosao", [["clima", !!clima && !!chuva]])) {
      var fraco = contem(restricoes, "erosao") || !!e.transicao_abrupta, L = TAB.erosividade.limites, d = declive === null ? 0 : declive;
      var forte = chuva.r >= L[1] && (d >= 8 || (fraco && d >= 3)) || chuva.r >= L[0] && d >= 20;
      item("erosao", forte ? "alerta" : d >= 8 || chuva.r >= L[0] && (d >= 3 || fraco) ? "atencao" : "favoravel",
        { r: chuva.r, classe: chuva.classe, pci: chuva.pci, pci_classe: chuva.pci_classe, declive: declive, solo_suscetivel: fraco, meses: chuva.meses });
    }
    if (tem("irrigacao_metodo", [["textura", !!e.textura_usda], ["declive", declive !== null]]) || e.textura_usda) {
      var me = metodos(e.textura_usda, declive, TAB), sup = me.superficie === "nao";
      item("irrigacao_metodo", sup && e.metodo === "Superfície" ? "alerta" : sup ? "atencao" : me.superficie === "sem_declive" ? "informativo" : "favoravel",
        { usda: e.textura_usda, infiltracao: me.infiltracao, superficie: me.superficie, motivos: me.motivos, declive: declive, metodo: e.metodo || null });
    }
    if (tem("salinizacao", [["clima", excedente !== null], ["ecw", finito(e.ecw)]]) || excedente !== null || finito(e.ecw)) {
      var preso = contem(RESTRITAS, dren) || (excedente !== null && excedente < 1), sodico = contem(restricoes, "sodicidade") || (finito(e.pst) && e.pst >= S.pst_solodico);
      var agua = finito(e.ecw) ? e.ecw : null;
      var grave = (finito(e.cees) && e.cees >= S.cees_salino) || (finito(e.pst) && e.pst >= S.pst_sodico) || (agua !== null && (agua > S.ecw_severa || agua >= S.ecw_restricao && preso));
      item("salinizacao", grave ? "alerta" : preso || sodico || (agua !== null && agua >= S.ecw_restricao) ? "atencao" : agua === null ? "informativo" : "favoravel",
        { ecw: agua, excedente: excedente, drenagem: dren, sodicidade: sodico, por_100mm: agua === null ? null : saisDaAgua(agua, 100, TAB),
          ano: agua === null || !finito(e.lamina_anual) ? null : saisDaAgua(agua, e.lamina_anual, TAB), lamina: finito(e.lamina_anual) ? e.lamina_anual : null });
    }
    if (tem("cobertura", [["evaporacao", !!e.evaporacao]])) {
      item("cobertura", "informativo", { evaporacao: e.evaporacao.faixa.slice(), dias: e.evaporacao.dias, coberto: TAB.cobertura.coberto,
        economia: e.evaporacao.faixa.map(function (x) { return x * TAB.cobertura.reducao; }) });
    }
    if (tem("fosforo", [["argila", !!arg]])) {
      var fo = fosforo(arg.valor, q.p, TAB), i = fo.classe === null ? -1 : TAB.fosforo.classes.indexOf(fo.classe);
      fo.argila = arg.valor;
      fo.p = vazio(q.p) ? null : q.p;
      item("fosforo", i < 0 ? (arg.valor >= TAB.fosforo.argiloso ? "atencao" : "informativo") : i <= 1 ? "alerta" : i === 2 ? "atencao" : "favoravel", fo);
    }
    if (tem("lixiviacao", [["argila", !!arg], ["quimica", finito(q.t)]])) {
      var po = potassio(q.t, q.k, TAB), nitrogenio = arg.valor < TAB.nk.argila, baixoK = po.classe === TAB.potassio.classes[0] || po.classe === TAB.potassio.classes[1];
      item("lixiviacao", nitrogenio || po.ctc_baixa || baixoK ? "atencao" : "favoravel", { argila: arg.valor, t: q.t, t_medida: medido("t"), parcelar_n: nitrogenio, parcelar_k: po.ctc_baixa,
        k: vazio(q.k) ? null : q.k, k_classe: po.classe, k_total: po.total, k_gradual: po.gradual, excedente: excedente });
    }
    if (tem("aluminio", [["quimica", finito(q.m)]])) {
      // a raiz encontra o alumínio na camada de baixo: medida, ela vale sobre a de cima
      var baixo = finito(q.m_b), al = baixo ? q.m_b : q.m, visto = baixo || medido("m");
      item("aluminio", al >= TAB.raiz.m_forte ? "alerta" : al >= TAB.raiz.m ? "atencao" : visto ? "favoravel" : "informativo",
        { m: al, medido: visto, camada: baixo ? "baixo" : visto ? "cima" : null, agua_10cm: finito(e.ad) ? e.ad * 10 : null });
    }
    if (tem("materia_organica", [["materia_organica", finito(q.mo)], ["argila", !!arg]])) {
      var mo = teor("materia_organica", arg.valor, q.mo / 10, TAB), ctc = medido("t") ? teor("ctc", arg.valor, q.t, TAB) : null;
      item("materia_organica", mo === TAB.classes_teor[0] ? "atencao" : mo === TAB.classes_teor[1] ? "informativo" : "favoravel", { mo: q.mo / 10, classe: mo, ctc: ctc === null ? null : q.t, ctc_classe: ctc, argila: arg.valor });
    }
    if (tem("mapa_oficial", [["mapa", !!e.mapa && e.mapa !== "sem_solo"]])) {
      item("mapa_oficial", e.mapa === "classe" || e.mapa === "componente" ? "favoravel" : e.mapa === "ordem" ? "informativo" : "atencao", { concordancia: e.mapa });
    }
    if (tem("textura", [["fontes", (e.fontes_argila || []).length >= 2]])) {
      var fontes = e.fontes_argila.map(function (x) {
        return { fonte: x.fonte, valor: finito(x.valor) ? x.valor : null, grupo: finito(x.valor) ? grupoTextural(x.valor) : x.grupo, camada: x.camada || null };
      });
      var iguais = fontes.filter(function (x) { return x.grupo === fontes[0].grupo; }).length;
      item("textura", iguais === fontes.length ? "favoravel" : iguais > 1 ? "informativo" : "atencao", { fontes: fontes, concordam: iguais });
    }
    if (tem("ndvi", [["ndvi", !!e.ndvi], ["clima", !!clima]])) {
      var mm = soma(e.ndvi.meses.map(function (x) { return clima.chuva[x - 1]; })) / e.ndvi.meses.length, v = e.ndvi.media;
      var le = v >= 0.6 ? "denso" : v >= 0.4 ? "intermediario" : mm < 30 ? (e.bioma === "Caatinga" ? "caducifolia" : "seca") : mm >= 100 ? "baixo_na_chuva" : "baixo";
      item("ndvi", le === "denso" ? "favoravel" : le === "baixo_na_chuva" ? "atencao" : "informativo", { ndvi: v, chuva_media: mm, meses: e.ndvi.meses.slice(), leitura: le });
    }
    var resumo = { alerta: 0, atencao: 0, informativo: 0, favoravel: 0 };
    itens.forEach(function (x) { resumo[x.nivel]++; });
    return { itens: itens, faltas: faltas, aptidao: apt, balanco: balanco, chuva: chuva, resumo: resumo };
  }

  // ------------------------------------------------------ entrada a partir da análise --
  function mesesEntre(de, ate) {
    var a = Number(de.slice(0, 4)) * 12 + Number(de.slice(5, 7)) - 1, b = Number(ate.slice(0, 4)) * 12 + Number(ate.slice(5, 7)) - 1, v = [];
    for (; a <= b && v.length < 12; a++) v.push(a % 12 + 1);
    return v;
  }
  /* A textura do mapa do IBGE vem como superfície/subsuperfície ("média/argilosa"). */
  function texturaDoMapa(texto, camada) {
    if (!texto) return null;
    var partes = String(texto).toLowerCase().split("/"), t = partes[camada === "baixo" ? partes.length - 1 : 0].trim();
    return { "arenosa": "arenosa", "média": "media", "media": "media", "argilosa": "argilosa", "muito argilosa": "muito_argilosa" }[t] || null;
  }
  /* `x` = { res, analise, territorio, agua }: o resultado do motor, o laboratório, o levantamento e o resultado de GeoAgua.avaliar. */
  function deContexto(x, D) {
    var res = x.res, ent = res.entrada, lab = x.analise || {}, topo = res.classes[0], at = D.classes[topo.codigo].atributos, qu = res.quimica, medidos = [];
    var t = x.territorio, lev = t && t.lev ? t.lev : null, ter = t && t.terreno ? t.terreno : null, ag = x.agua || null, calc = !!ag && !!ag.ad, cor = res.grupos[0].umida;
    function valor(campo, medida, est) { if (finito(medida)) { medidos.push(campo); return medida; } return est.est; }
    var quimica = { v: valor("v", lab.v_pct, qu.v_pct), t: valor("t", lab.ctc_t, qu.ctc_t), m: valor("m", lab.m_pct, qu.m_pct) };
    ["p", "k", "mo", "m_b"].forEach(function (c) { quimica[c] = finito(lab[c]) ? lab[c] : null; });
    quimica.medidos = medidos;
    // a granulometria do cartão da água (laboratório) vale sobre a argila do formulário, e as duas sobre a estimativa da classe
    var ad = calc ? ag.ad : Agua.aguaDisponivel(finito(lab.argila) ? { argila: lab.argila * 10 } : null, res.composicao), medida = ad.origem !== "estimativa";
    var usda = calc && ag.textura ? ag.textura.usda : Agua.classeTextural(ad.textura.areia, ad.textura.silte, ad.textura.argila, D.agua).usda;
    // o fósforo, a matéria orgânica e o preparo são da camada de cima: sem laboratório, vale a argila informada do horizonte A
    var argila = finito(lab.argila) ? { valor: lab.argila, origem: "laboratorio" } : medida ? { valor: ad.textura.argila, origem: "laboratorio" } :
      finito(ent.argila_a) ? { valor: ent.argila_a, origem: "informada" } : { valor: ad.textura.argila, origem: ent.textura_origem === "argila" ? "informada" : "classe" };
    var c = ag && ag.clima ? ag.clima : null, meses = c ? c.meses : [];
    var clima = c && meses.length === 12 && meses.every(function (m) { return finito(m.chuva_mm) && finito(m.et0_mm); }) ? {
      chuva: meses.map(function (m) { return m.chuva_mm; }), et0: meses.map(function (m) { return m.et0_mm; }), anos: c.anos.slice(),
      semiarido: c.oficial ? !!c.oficial.semiarido : !!c.indicador_800 && res.bioma.nome === "Caatinga", semiarido_origem: c.oficial ? "oficial" : "indicador" } : null;
    // as fontes precisam ser da mesma camada: o laboratório é de 0 a 20 cm; o tato e a estimativa são do horizonte da foto (sem ele, o motor usa o B)
    var camada = argila.origem === "laboratorio" || finito(ent.argila_a) || ent.horizonte === "A" ? "cima" : "baixo";
    var fontes = [argila.origem === "classe" && ent.textura && ent.textura_origem === "tato" ? { fonte: "tato", grupo: ent.textura, camada: camada } :
      { fonte: argila.origem, valor: argila.valor, camada: camada }];
    var grade = lev ? lev.soilgrids : null, sg = grade ? (camada === "cima" ? grade.argila_a : grade.argila_b) : null, mapa = lev ? texturaDoMapa((lev.pedologia || {}).textura, camada) : null;
    if (finito(sg)) fontes.push({ fonte: "soilgrids", valor: sg, camada: camada });
    if (mapa) fontes.push({ fonte: "mapa", grupo: mapa, camada: camada });
    var nd = lev && lev.biomassa ? lev.biomassa.ndvi : null, cruz = lev ? Territorio.cruzarPedologia(lev.pedologia, topo.codigo) : null;
    var evap = ag && ag.evaporacao && ag.evaporacao.situacao === "ok" ? { faixa: ag.evaporacao.total.slice(), dias: ag.evaporacao.dias.length } : null;
    var eco = ag && ag.entrada ? ag.entrada : {}, sq = eco.solo_quimica || {}, ec = eco.agua || {};
    var sistema = eco.sistema ? D.agua.sistemas.filter(function (s) { return s.id === eco.sistema; })[0] : null;
    function ou(v) { return finito(v) ? v : null; }
    return {
      lat: ou(ent.lat), bioma: res.bioma.nome || null, horizonte: ent.horizonte || null, cor: { v: cor.v, c: cor.c, gley: !!cor.gley, notacao: cor.notacao }, mosqueado: !!res.mosqueado,
      classe: { codigo: topo.codigo, nome: topo.nome, prob: topo.prob, drenagem: at.drenagem, profundidade: at.profundidade, fertilidade: at.fertilidade, restricoes: at.restricoes.slice() },
      drenagem: ent.drenagem || null, profundidade_solo: ent.profundidade_solo || null, relevo: ent.relevo || null, transicao_abrupta: vazio(ent.transicao_abrupta) ? null : ent.transicao_abrupta,
      quimica: quimica, cees: ou(sq.cees), pst: ou(sq.pst), ecw: ou(ec.ecw), argila: argila, textura_usda: usda, clima: clima, ad: ad.ad, evaporacao: evap,
      lamina_anual: ag && ag.plano ? ou(ag.plano.total_liquido) : null, metodo: sistema ? sistema.metodo : null,
      terreno: ent.relevo ? { declive: D.cruzamentos.relevo_declive[ent.relevo], origem: "campo", tpi: ter ? ou(ter.tpi_m) : null } :
        ter ? { declive: ou(ter.declive_medio_pct), origem: "mapa", tpi: ou(ter.tpi_m) } : null,
      mapa: cruz ? cruz.concordancia : null, fontes_argila: fontes, ndvi: nd && finito(nd.media) && nd.de && nd.ate ? { media: nd.media, meses: mesesEntre(nd.de, nd.ate), de: nd.de, ate: nd.ate } : null
    };
  }

  return { balancoMensal: balancoMensal, erosividade: erosividade, grauAgua: grauAgua, grauFertilidade: grauFertilidade, grauErosao: grauErosao, grauMecanizacao: grauMecanizacao, aptidao: aptidao,
    regiao: regiao, metodos: metodos, saisDaAgua: saisDaAgua, grupoTextural: grupoTextural, teor: teor, fosforo: fosforo, potassio: potassio, analisar: analisar, deContexto: deContexto };
});
