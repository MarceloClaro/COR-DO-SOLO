/* GeoMaker Solo: hortaliças para horta escolar e agricultura familiar (docs/HORTALICAS_ESPEC.md).
 * Cruza cada uma das 48 hortaliças de dados/hortalicas.json com o solo, o relevo, o clima, a água e a região do ponto. O pior fator
 * decide: 0 livre, 1 com manejo, 2 impede, e todo nível acima de zero leva o seu motivo. Aqui ficam só números e decisões; o texto
 * fica em web/laudo_hortalicas.js. O que falta vira uma falta declarada, nunca um valor suposto.
 * Funções puras. Gêmeo em Python: geomaker_solo/hortalicas.py.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./agua.js"), require("./cruzamentos.js"));
  else raiz.GeoHorta = fabrica(raiz.GeoAgua, raiz.GeoCruza);
})(typeof self !== "undefined" ? self : this, function (Agua, Cruza) {
  "use strict";

  var VEREDITOS = ["indicada", "manejo", "nao_indicada"], DE_VERAO = "de verão";
  var PROFUNDIDADE = { ate_50: "raso", "50_a_100": "medio", mais_de_100: "profundo" };
  // o primeiro algarismo do código do IBGE do município é o da região
  var REGIAO_DO_CODIGO = { 1: "N", 2: "NE", 3: "SE", 4: "S", 5: "CO" };

  function finito(x) { return typeof x === "number" && isFinite(x); }
  function contem(lista, x) { return lista.indexOf(x) >= 0; }
  function limitar(x, a, b) { return Math.min(b, Math.max(a, x)); }
  function planta(id, TAB) { return TAB.hortalicas.filter(function (h) { return h.id === id; })[0]; }

  // ----------------------------------------------------------- temperatura e época --
  /* EcoCrop: 0 nos limites absolutos e fora deles, 1 na faixa ótima, linear entre os dois. L = [mín, ótima mín, ótima máx, máx]. */
  function aptidaoTermica(t, L) {
    if (t <= L[0] || t >= L[3]) return 0;
    return t < L[1] ? (t - L[0]) / (L[1] - L[0]) : t > L[2] ? (L[3] - t) / (L[3] - L[2]) : 1;
  }
  /* Meses em que a planta fica no campo quando o plantio é no mês m. */
  function mesesDoCiclo(m, dias, TAB) {
    var n = Math.min(12, Math.ceil(dias / TAB.limites.dias_por_mes)), v = [];
    for (var k = 0; k < n; k++) v.push((m - 1 + k) % 12 + 1);
    return v;
  }
  function regiaoDe(uf, TAB) {
    return Object.keys(TAB.regioes).filter(function (r) { return contem(TAB.regioes[r], uf); })[0] || null;
  }

  /* Água do ciclo plantado no mês m: a demanda usa o Kc do meio do ciclo o tempo todo, por isso o total é teto. 1 mm = 1 L/m². */
  function aguaDoCiclo(h, m, dias, e, TAB) {
    if (!e.clima) return null;
    var ref = h.kc && h.zr ? null : TAB.referencia.agua, a = ref ? planta(ref, TAB) : h, kc = a.kc[1], total = 0, pico = 0, seco = true, L = TAB.limites.dias_por_mes;
    mesesDoCiclo(m, dias, TAB).forEach(function (k, i) {
      var falta = Math.max(0, kc * e.clima.et0[k - 1] - e.clima.chuva[k - 1]);
      total += falta * Math.min(1, (dias - L * i) / L);
      if (falta > 0) seco = false;
      pico = Math.max(pico, kc * e.clima.et0_dia[k - 1]);
    });
    var lamina = finito(e.ad) ? Agua.fracaoP(a.p, 1, pico) * 100 * e.ad * a.zr[0] : null;
    return { mes: m, kc: kc, etc: pico, total: total, sequeiro: seco, lamina: lamina, intervalo: lamina !== null && pico > 0 ? lamina / pico : null, referencia: ref };
  }

  /* O plantio no mês m com um tipo de cultivar: o pior mês do ciclo dá o nível e o motivo. */
  function plantio(h, tipo, m, e, TAB) {
    var L = TAB.limites, r = { nivel: 0, s: null, tipo: tipo.tipo, motivo: null, mes_pior: null, t: null, rega: null }, dias = tipo.ciclo[1];
    if (e.clima) {
      var quentes = 0;
      mesesDoCiclo(m, dias, TAB).forEach(function (k) {
        var t = e.clima.tmed[k - 1], s = aptidaoTermica(t, h.temp);
        // no empate, fica o mês mais quente, que é o que a temperatura amena da Embrapa olha
        if (r.s === null || s < r.s || s === r.s && t > r.t) { r.s = s; r.mes_pior = k; r.t = t; }
        if (h.noite_max && e.clima.tmin[k - 1] > h.noite_max) quentes++;
      });
      if (r.s < L.termica_adequada) {
        r.nivel = r.s === 0 ? 2 : 1;
        r.motivo = r.t > h.temp[2] ? "calor" : "frio";
      } else if (tipo.amena_max && r.t > tipo.amena_max) {
        r.nivel = 1;
        r.motivo = "calor";
      }
      if (h.noite_max && quentes >= h.noite_meses && r.nivel < 2) { r.nivel = 2; r.motivo = "noites"; }
      r.rega = aguaDoCiclo(h, m, dias, e, TAB).total;
    }
    if (r.nivel === 0 && h.divergencia && h.divergencia[e.regiao]) { r.nivel = 1; r.motivo = "divergencia"; }
    return r;
  }
  /* O mês de plantio com o melhor tipo de cultivar que a época oficial oferece; no calor, o de verão vem antes. null = fora da época. */
  function mesDePlantio(h, m, e, TAB) {
    var ofertas = h.tipos.filter(function (t) { return contem(t.meses[e.regiao], m); }).map(function (t) { return plantio(h, t, m, e, TAB); });
    function ordem(r) { return 10 * r.nivel + ((r.tipo === DE_VERAO) === (r.t !== null && r.t > h.temp[2]) ? 0 : 1); }
    return ofertas.sort(function (a, b) { return ordem(a) - ordem(b); })[0] || null;
  }
  /* Menor nível, depois a temperatura mais perto do ideal, depois a menor rega; no empate, o mês que vem primeiro. */
  function melhorMes(meses) {
    var melhor = null;
    meses.forEach(function (x, i) {
      if (!x) return;
      var y = melhor === null ? null : meses[melhor - 1];
      if (!y || x.nivel < y.nivel || x.nivel === y.nivel && (x.s > y.s || x.s === y.s && x.rega < y.rega)) melhor = i + 1;
    });
    return melhor;
  }

  // ------------------------------------------------------------------- solo e sais --
  /* A textura média é a ideal da horta (Embrapa). A argila que a FAO exclui é a que encharca: só impede onde a drenagem é ruim (critério do app). */
  function nivelTextura(h, textura, drenagem) {
    var argila = textura === "argilosa" || textura === "muito_argilosa", g = argila ? "argilosa" : textura;
    if (textura === "media" || contem(h.textura.otima, g)) return 0;
    return argila && !contem(h.textura.aceita, g) && (drenagem === "imperfeita" || drenagem === "ma") ? 2 : 1;
  }
  function nivelDrenagem(h, d) {
    return h.umido ? (d === "ma" || d === "imperfeita" ? 0 : 1) : d === "boa" ? 0 : d === "ma" ? 2 : 1;
  }
  function nivelProfundidade(h, p) {
    return p === "profundo" ? 0 : p === "medio" ? (h.raiz_solo[0] === "funda" ? 1 : 0) : h.raiz_solo[1] === "curta" ? 1 : 2;
  }
  /* Rendimento esperado (%) com a CE do extrato do solo, pelo menor limiar e a maior perda publicados; sem curva própria, a de outra da classe. */
  function rendimento(h, ece, TAB) {
    var ref = h.sais.limiar ? null : TAB.referencia.sais[h.sais.classe === "MS" ? "MS" : "S"], S = ref ? planta(ref, TAB).sais : h.sais;
    return { valor: limitar(100 - S.b[1] * (ece - S.limiar[0]), 0, 100), referencia: ref };
  }

  // ----------------------------------------------------------- doses por metro quadrado --
  /* g/m² para levar V1 a V2 nos primeiros 20 cm: NC (t/ha) = (V2 − V1)·T/PRNT, e 1 t/ha são 100 g/m². */
  function calcario(h, e, TAB) {
    if (!finito(e.v) || !finito(e.t) || !finito(e.prnt)) return null;
    var V = (h.v.ufv || []).concat(h.v.iac || []), v2 = V.length ? [Math.min.apply(null, V), Math.max.apply(null, V)] : TAB.geral.v.slice();
    var alto = finito(e.ph) && e.ph >= (h.ph || TAB.geral.ph)[1];
    return { v2: v2, ph_alto: alto, dose: v2.map(function (v) { return alto ? 0 : 100 * Math.max(0, v - e.v) * e.t / e.prnt; }) };
  }
  function adubo(h, TAB) {
    var A = h.adubo;
    function gramas(x) { return x ? x.map(function (v) { return v / 10; }) : null; }
    return { n: gramas(A.n), p2o5: gramas(A.p2o5), k2o: gramas(A.k2o), organico: (A.organico || TAB.geral.adubo_organico).slice(), geral: !(A.n || A.p2o5 || A.k2o || A.organico) };
  }

  // ------------------------------------------------------------------- avaliação --
  /* `e` é o local (docs/HORTALICAS_ESPEC.md, seção 3); null é dado que não existe, e o fator dele não entra. */
  function avaliar(h, e, TAB) {
    var L = TAB.limites, fatores = [], meses = [], melhor = null, m;
    function fator(id, nivel, motivo, valores) { fatores.push(Object.assign({ id: id, nivel: nivel, motivo: nivel ? motivo : null }, valores || {})); }
    for (m = 1; m <= 12; m++) meses.push(e.regiao ? mesDePlantio(h, m, e, TAB) : null);
    if (e.regiao) {
      melhor = melhorMes(meses);
      var x = melhor === null ? { nivel: 2, motivo: "regiao" } : meses[melhor - 1];
      fator("epoca", x.nivel, x.motivo, melhor === null ? null : { mes_pior: x.mes_pior, t: x.t });
      if (h.altitude_min && finito(h.altitude_min[e.regiao])) {
        var cota = h.altitude_min[e.regiao], sem = !finito(e.altitude);
        fator("altitude", sem ? 1 : e.altitude < cota ? 2 : 0, sem ? "sem_medida" : "baixa", { altitude: sem ? null : e.altitude, minima: cota });
      }
    }
    if (e.textura) fator("textura", nivelTextura(h, e.textura, e.drenagem), e.textura === "arenosa" ? "arenosa" : "argilosa");
    if (e.drenagem) fator("drenagem", nivelDrenagem(h, e.drenagem), h.umido ? "seco" : e.drenagem === "ma" ? "encharca" : "lenta");
    if (e.profundidade) fator("profundidade", nivelProfundidade(h, e.profundidade), e.profundidade);
    if (h.grupo === "raiz" && e.pedras) fator("pedras", 1, "pedras");
    if (finito(e.declive)) fator("declive", e.declive > L.declive[1] ? 2 : e.declive > L.declive[0] ? 1 : 0, "declive");
    if (finito(e.ece)) {
      var y = rendimento(h, e.ece, TAB);
      fator("sais", y.valor >= L.rendimento[0] ? 0 : y.valor >= L.rendimento[1] ? 1 : 2, "sais", { rendimento: y.valor, referencia: y.referencia });
    }
    if (finito(e.pst)) fator("sodio", e.pst >= L.pst[1] ? 2 : e.pst >= L.pst[0] ? 1 : 0, "sodio");
    else if (e.classe_sodica) fator("sodio", 1, "sem_medida");
    var nivel = fatores.reduce(function (n, f) { return Math.max(n, f.nivel); }, 0), tipo = melhor === null ? null : meses[melhor - 1].tipo;
    var ciclo = h.tipos.filter(function (t) { return t.tipo === tipo; })[0] || h.tipos[0];
    return { id: h.id, veredito: VEREDITOS[nivel], fatores: fatores, meses: meses, melhor: melhor, calcario: calcario(h, e, TAB), adubo: adubo(h, TAB),
      agua: melhor === null ? null : aguaDoCiclo(h, melhor, ciclo.ciclo[1], e, TAB) };
  }

  function pede(a, c) { return a.fatores.some(function (f) { return f.nivel === 1 && f.id === c.id && f.motivo === c.motivo; }); }
  /* Cuidados que o local impõe à grande maioria (três em cada quatro das que não foram excluídas), com as que ficam de fora: não servem para comparar uma com a outra. */
  function cuidadosComuns(lista, TAB) {
    var vale = lista.filter(function (a) { return a.veredito !== "nao_indicada"; }), achados = [];
    vale.forEach(function (a) {
      a.fatores.forEach(function (f) {
        if (f.nivel !== 1 || achados.some(function (c) { return c.id === f.id && c.motivo === f.motivo; })) return;
        var c = { id: f.id, motivo: f.motivo };
        c.exceto = vale.filter(function (b) { return !pede(b, c); }).map(function (b) { return b.id; });
        achados.push(c);
      });
    });
    return achados.filter(function (c) { return vale.length - c.exceto.length >= TAB.limites.comum * vale.length; });
  }
  /* As 48 hortaliças no local, a conta dos vereditos, os cuidados comuns e o que falta para a avaliação ficar completa. `proprio` é o nível sem os cuidados comuns. */
  function analisar(e, TAB) {
    var lista = TAB.hortalicas.map(function (h) { return avaliar(h, e, TAB); }), resumo = { indicada: 0, manejo: 0, nao_indicada: 0, so_comum: 0 }, comuns = cuidadosComuns(lista, TAB);
    lista.forEach(function (a) {
      resumo[a.veredito]++;
      a.proprio = a.fatores.reduce(function (n, f) { return f.nivel === 1 && comuns.some(function (c) { return c.id === f.id && c.motivo === f.motivo; }) ? n : Math.max(n, f.nivel); }, 0);
      if (a.proprio === 0) resumo.so_comum++;
    });
    var faltas = [["regiao", e.regiao], ["clima", e.clima], ["textura", e.textura], ["drenagem", e.drenagem], ["profundidade", e.profundidade], ["declive", finito(e.declive)],
      ["sais", finito(e.ece)], ["quimica", finito(e.v) && finito(e.t)]].filter(function (p) { return !p[1]; }).map(function (p) { return p[0]; });
    return { lista: lista, resumo: resumo, comuns: comuns, faltas: faltas };
  }
  /* O que se planta no mês m, do melhor para o que pede mais cuidado. */
  function doMes(r, m) {
    return r.lista.filter(function (a) { return a.veredito !== "nao_indicada" && a.meses[m - 1] && a.meses[m - 1].nivel < 2; }).map(function (a) {
      var x = a.meses[m - 1];
      return { id: a.id, nivel: x.nivel, s: x.s, tipo: x.tipo, motivo: x.motivo };
    }).sort(function (a, b) { return a.nivel - b.nivel || b.s - a.s; });
  }

  // ------------------------------------------------------ local a partir da análise --
  /* Normais do ponto: temperatura levada da altitude da célula da NASA à do terreno e chuva de ano seco quando o plano da água a tem. */
  function climaDoPonto(ag, altitude, TAB) {
    var c = ag && ag.clima ? ag.clima : null, M = c ? c.meses : [];
    if (M.length !== 12 || !M.every(function (m) { return m && finito(m.tmed) && finito(m.tmin) && finito(m.et0_mm) && finito(m.et0_mm_dia) && finito(m.chuva_mm); })) return null;
    var ajuste = finito(altitude) && finito(c.altitude_m) ? -TAB.limites.gradiente_c_por_m * (altitude - c.altitude_m) : null;
    var plano = ag.plano ? ag.plano.meses : [], seco = plano.length === 12 && plano.every(function (m) { return finito(m.p80); });
    function coluna(k, soma) { return M.map(function (m) { return m[k] + (soma || 0); }); }
    return { tmed: coluna("tmed", ajuste), tmin: coluna("tmin", ajuste), et0_dia: coluna("et0_mm_dia"), et0: coluna("et0_mm"),
      chuva: seco ? plano.map(function (m) { return m.p80; }) : coluna("chuva_mm"), chuva_origem: seco ? "ano_seco" : "normal", ajuste_altitude: ajuste, altitude_celula: finito(c.altitude_m) ? c.altitude_m : null, anos: c.anos.slice() };
  }
  /* `x` = { res, analise, territorio, agua, prnt, regiao }: `regiao` é a escolhida pela pessoa, usada só quando o mapa não diz o estado. */
  function deContexto(x, D) {
    var c = Cruza.deContexto(x, D), TAB = D.hortalicas, t = x.territorio, ter = t && t.terreno ? t.terreno : null, mun = t && t.lev ? t.lev.municipio : null, ag = x.agua || null;
    var oficial = ag && ag.clima ? ag.clima.oficial : null, lab = x.analise || {}, altitude = ter && finito(ter.altitude_m) ? ter.altitude_m : null;
    var doMapa = (mun ? regiaoDe(mun.uf, TAB) : null) || (oficial && oficial.cod_ibge ? REGIAO_DO_CODIGO[String(oficial.cod_ibge).charAt(0)] : null) || null;
    return { regiao: doMapa || x.regiao || null, regiao_origem: doMapa ? "mapa" : x.regiao ? "escolhida" : null, uf: mun ? mun.uf || null : null, clima: climaDoPonto(ag, altitude, TAB), altitude: altitude,
      textura: Cruza.grupoTextural(c.argila.valor), argila: c.argila, drenagem: c.drenagem || c.classe.drenagem, drenagem_origem: c.drenagem ? "campo" : "classe",
      profundidade: c.profundidade_solo ? PROFUNDIDADE[c.profundidade_solo] : c.classe.profundidade, profundidade_origem: c.profundidade_solo ? "campo" : "classe",
      declive: c.terreno && finito(c.terreno.declive) ? c.terreno.declive : null, declive_origem: c.terreno ? c.terreno.origem : null, pedras: contem(c.classe.restricoes, "pedregosidade"),
      classe_sodica: contem(c.classe.restricoes, "sodicidade"), ece: finito(c.cees) ? c.cees : finito(c.ecw) ? TAB.limites.ece_por_ecw * c.ecw : null, ece_origem: finito(c.cees) ? "solo" : finito(c.ecw) ? "agua" : null,
      ecw: c.ecw, pst: c.pst, v: c.quimica.v, t: c.quimica.t, medidos: c.quimica.medidos, ph: finito(lab.ph) ? lab.ph : null, prnt: finito(x.prnt) && x.prnt > 0 ? x.prnt : 80, ad: c.ad, classe: { codigo: c.classe.codigo, nome: c.classe.nome } };
  }

  return { aptidaoTermica: aptidaoTermica, mesesDoCiclo: mesesDoCiclo, regiaoDe: regiaoDe, aguaDoCiclo: aguaDoCiclo, mesDePlantio: mesDePlantio, rendimento: rendimento, calcario: calcario, adubo: adubo,
    avaliar: avaliar, analisar: analisar, doMes: doMes, deContexto: deContexto, planta: planta };
});
