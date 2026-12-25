/*
 * GeoMaker Solo – conferência dos números deste laudo (docs/PROVAS_ESPEC.md, camada E).
 *
 * Cada conta é refeita por um caminho diferente do que gerou o número: outra equação, outra ordem ou a simulação do próprio
 * processo. Este arquivo não chama os módulos de cálculo do app: lê os resultados prontos e os dados que entraram. Conta que não
 * bate, ou que não pôde ser refeita, sai como "não confere"; conta sem os dados não aparece.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoVerificacao = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* Diferença aceita (parte do valor): sem outra indicação, só o arredondamento do computador. A forma da ET0 com resistências não
   * arredonda as constantes 900 e 0,34; a massa do CaCO3 é 100,087 g/mol, e não 100; e a área passa por uma projeção plana. */
  var ARREDONDAMENTO = 1e-9, TOL = { et0: 0.015, calcario: 0.002, area: 0.005 };
  var EQUIVALENTE = 50.0435; // gramas de CaCO3 por mol de carga
  var RESISTENCIA_PLANTA = 70, RESISTENCIA_AR = 208, LATENTE = 2.45; // s/m, s/m dividido pelo vento e MJ/kg (FAO-56, 2025, cap. 2)

  function vazio(x) { return x === undefined || x === null; }
  function finito(x) { return typeof x === "number" && isFinite(x); }
  function soma(v) { return v.reduce(function (a, b) { return a + b; }, 0); }
  function menor(v) { return Math.min.apply(null, v); }
  function maior(v) { return Math.max.apply(null, v); }
  function decimal(x, casas) {
    var s = Math.abs(x).toFixed(casas).split("."), zero = Number(x.toFixed(casas)) === 0;
    s[0] = s[0].replace(/\B(?=(\d{3})+$)/g, ".");
    return (x < 0 && !zero ? "−" : "") + s.join(",");
  }
  function dataBR(iso) { return iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4); }
  function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  // ---------------------------------------------------------------------- classificação --
  /* Chance de cada classe direto do produto dos fatores, sem logaritmos. */
  function chances(conta) {
    var cods = conta.classes, M = conta.modelo, p = {}, massa = 0, raizes = 0;
    var bruto = cods.map(function (c) { return conta.fatores.reduce(function (x, f) { return x * Math.pow(f.valores[c], f.peso); }, 1); }), total = soma(bruto);
    cods.forEach(function (c, k) {
      p[c] = bruto[k] / total;
      if (!M || vazio(M.chance[c])) return;
      massa += p[c];
      raizes += Math.sqrt(p[c] * M.chance[c]);
    });
    if (M) cods.forEach(function (c) { if (!vazio(M.chance[c])) p[c] = massa * Math.sqrt(p[c] * M.chance[c]) / raizes; });
    return p;
  }

  // ------------------------------------------------------------------------ calcário --
  /* Massa de calcário (kg/m²) que põe em `litros` de solo por m² as bases que faltam: t é a CTC (cmolc/dm³); v1 e v2, a V%. */
  function calcario(t, v1, v2, litros, prnt) {
    var bases = Math.max(0, v2 / 100 * t - v1 / 100 * t);       // cmolc por litro
    return bases / 100 * litros * EQUIVALENTE / 1000 / (prnt / 100);
  }

  // ----------------------------------------------------------------------------- ET0 --
  function saturacao(t) { return 0.6108 * Math.exp(17.27 * t / (t + 237.3)); }
  /* Radiação no topo da atmosfera (MJ/m²) somada minuto a minuto, com a altura do Sol em cada um. */
  function radiacaoNoTopo(lat, dia) {
    var f = lat * Math.PI / 180, ano = 2 * Math.PI * dia / 365, distancia = 1 + 0.033 * Math.cos(ano), decl = 0.409 * Math.sin(ano - 1.39), total = 0;
    for (var m = 0; m < 1440; m++) {
      var altura = Math.sin(f) * Math.sin(decl) + Math.cos(f) * Math.cos(decl) * Math.cos((m + 0.5 - 720) * Math.PI / 720);
      if (altura > 0) total += 0.0820 * distancia * altura;
    }
    return total;
  }
  /* Penman-Monteith na forma original, com a resistência do ar e a da planta. */
  function et0PelasResistencias(x) {
    var t = (x.tmax + x.tmin) / 2, ea = saturacao(x.tdew), falta = (saturacao(x.tmax) + saturacao(x.tmin)) / 2 - ea;
    var delta = 4098 * saturacao(t) / ((t + 237.3) * (t + 237.3)), gama = 0.001013 * x.pressao / (0.622 * LATENTE), ar = RESISTENCIA_AR / x.vento;
    var ceuClaro = (0.75 + 2e-5 * (x.altitude || 0)) * radiacaoNoTopo(x.lat, x.dia), quarta = (Math.pow(x.tmax + 273.16, 4) + Math.pow(x.tmin + 273.16, 4)) / 2;
    var longa = 4.903e-9 * quarta * (0.34 - 0.14 * Math.sqrt(ea)) * (1.35 * Math.min(x.radiacao / ceuClaro, 1) - 0.35), saldo = 0.77 * x.radiacao - longa;
    var calorDoAr = 86400 * gama * 0.622 * LATENTE / (1.01 * (t + 273) * 0.287);
    return (delta * saldo + calorDoAr * falta / ar) / (LATENTE * (delta + gama * (1 + RESISTENCIA_PLANTA / ar)));
  }
  function diaDoAno(iso) { return Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(+iso.slice(0, 4), 0, 1)) / 86400000) + 1; }

  // ------------------------------------------------------------------- água no solo --
  function maiorEt0(dias) { return maior(dias.map(function (d) { return d.et0; }).filter(finito)); }
  /* Parte da água do solo que a planta tira sem sentir falta, com a demanda do dia. */
  function facil(z, consumo) { return vazio(z.p_fixo) ? Math.min(0.8, Math.max(0.1, z.p_tab * z.fator + 0.04 * (5 - consumo))) : z.p_fixo; }
  /* O solo como um balde: acompanha a água guardada (mm) e devolve a que falta no fim. Nos dias sem registro, `seco` escolhe o caso:
   * sem chuva e com a maior ET0 da série, ou com chuva que enche e sem consumo. */
  function balde(dias, z, kc, inicio, seco) {
    var agua = inicio, pico = maiorEt0(dias);
    dias.forEach(function (d) {
      agua = Math.min(z.taw, agua + (vazio(d.chuva) ? (seco ? 0 : z.taw) : d.chuva));
      var consumo = kc * (vazio(d.et0) ? (seco ? pico : 0) : d.et0), folga = (1 - facil(z, consumo)) * z.taw;
      agua = Math.max(0, agua - (agua >= folga ? consumo : consumo * agua / folga));
    });
    return z.taw - agua;
  }
  /* 101 umidades iniciais, do solo seco ao cheio: quantas terminam além do limite da água fácil. */
  function pedirAgua(dias, z, kc, limite) {
    var r = { irrigar: 0, aguardar: 0 }, i;
    [true, false].forEach(function (seco) {
      for (i = 0; i <= 100; i++) r[balde(dias, z, kc, z.taw * i / 100, seco) >= limite ? "irrigar" : "aguardar"]++;
    });
    return r;
  }
  /* O mesmo balde, irrigado até encher sempre que falta a água fácil. */
  function baldeIrrigado(dias, z, kc) {
    var agua = z.taw, irrigado = 0, vezes = 0;
    dias.forEach(function (d) {
      var consumo = kc * d.et0;
      agua += d.chuva;
      if (z.taw - agua >= facil(z, consumo) * z.taw) {
        irrigado += z.taw - agua;
        vezes++;
        agua = z.taw;
      }
      agua = Math.min(agua, z.taw);
      agua -= Math.min(consumo, agua);
    });
    return { irrigado: irrigado, vezes: vezes };
  }
  /* Evaporação de um solo nu com TEW e REW dadas, pela equação diária da FAO (falta de água na camada: De). */
  function evaporado(dias, s, rew, tew, inicio, muito) {
    var falta = inicio * tew, total = 0, pico = maiorEt0(dias);
    dias.forEach(function (d) {
      falta = Math.max(0, falta - (vazio(d.chuva) ? (muito ? tew : 0) : d.chuva));
      var kr = falta <= rew ? 1 : (tew - falta) / (tew - rew), ke = Math.min(kr * (s.kc_max - s.kcb), s.few * s.kc_max);
      var e = Math.min(tew - falta, ke * (vazio(d.et0) ? (muito ? pico : 0) : d.et0));
      falta += e;
      total += e;
    });
    return total;
  }
  function solosPossiveis(dias, s) {
    var totais = [], i, j;
    for (i = 0; i < 5; i++) {
      for (j = 0; j < 5; j++) {
        var rew = s.rew[0] + (s.rew[1] - s.rew[0]) * i / 4, tew = s.tew[0] + (s.tew[1] - s.tew[0]) * j / 4;
        if (rew < tew) [0, 0.5, 1].forEach(function (inicio) { totais.push(evaporado(dias, s, rew, tew, inicio, true), evaporado(dias, s, rew, tew, inicio, false)); });
      }
    }
    return totais;
  }

  // ------------------------------------------------------------------------- imóvel --
  /* Área (ha) numa projeção plana centrada no polígono, com os raios do elipsoide WGS 84 na latitude do centro. */
  function areaPlana(geometria) {
    var E2 = 0.00669437999014, G = Math.PI / 180, v0 = geometria[0][0], lat0 = soma(v0.map(function (v) { return v[1]; })) / v0.length, lon0 = v0[0][0];
    var w = Math.sqrt(1 - E2 * Math.pow(Math.sin(lat0 * G), 2)), N = 6378137 / w, M = 6378137 * (1 - E2) / (w * w * w), total = 0;
    geometria.forEach(function (poligono) {
      poligono.forEach(function (anel, k) {
        var p = anel.map(function (v) { return [(v[0] - lon0) * G * N * Math.cos(v[1] * G), (v[1] - lat0) * G * M]; }), a = 0;
        p.forEach(function (q, i) { var r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; });
        total += (k ? -1 : 1) * Math.abs(a) / 2;
      });
    });
    return total / 1e4;
  }

  // -------------------------------------------------------------------- as conferências --
  function calculada(a) { return a && a.situacao === "ok" && a.irrigacao_zona ? a : null; }
  function ultimoComEt0(a) { var v = a.et0.serie.filter(function (d) { return finito(d.et0); }); return v[v.length - 1]; }
  function doManejo(a) { return a && a.manejo && a.manejo.situacao === "ok" ? a.manejo : null; }
  function periodo(a) { var m = a.manejo; return a.et0.serie.filter(function (d) { return d.data >= m.inicio && d.data <= m.fim; }); }

  /* [id, grupo, o que é conferido, função que devolve {nome, caminho, laudo, refeito, …} ou null quando não há o que conferir]. */
  var CHECAGENS = [
    ["classe", "Classificação", "Chance da classe mais provável", function (x) {
      var c = x.res.classes[0];
      return x.res.conta && { nome: "Chance da classe " + c.codigo, laudo: c.prob, refeito: chances(x.res.conta)[c.codigo], pct: true, tol: 1e-7, caminho: "Produto dos fatores da classe, cada um elevado ao seu peso" +
        (x.res.conta.modelo ? ", e média geométrica com o modelo treinado" : "") + ", sem logaritmos." };
    }],
    ["soma", "Classificação", "Soma das chances de todas as classes", function (x) {
      return { laudo: 1, refeito: soma(x.res.classes.map(function (c) { return c.prob; })) + (x.res.fora_lista || 0), pct: true, tol: 1e-7,
        caminho: "Soma das " + x.res.classes.length + " classes e da chance de ser uma que o aplicativo não traz." };
    }],
    ["ordem", "Classificação", "Chance da ordem mais provável", function (x) {
      var o = x.res.ordens[0];
      return { nome: "Chance da ordem " + o.ordem, laudo: o.prob, pct: true, tol: 1e-7, caminho: "Soma das chances das classes dessa ordem.",
        refeito: soma(x.res.classes.map(function (c) { return x.classes[c.codigo].ordem === o.ordem ? c.prob : 0; })) };
    }],
    ["conjunto", "Classificação", "Classes do conjunto de 90%", function (x) {
      var s = x.res.conjunto;
      if (!s || !x.res.conta) return null;
      var p = chances(x.res.conta);
      return { nome: "Classes do conjunto de " + decimal(100 * s.cobertura_alvo, 0) + "%", laudo: s.classes.length, casas: 0, caminho: "Contagem das classes que, na chance refeita, passam do corte de " + decimal(100 * s.corte, 1) + "%.",
        refeito: x.res.classes.filter(function (c) { return s.corte <= 0 || p[c.codigo] >= s.corte - 1e-9; }).length };
    }],
    ["partes", "Classificação", "Partes da foto por cor", function (x) {
      return { laudo: 1, refeito: soma(x.res.grupos.map(function (g) { return g.prop; })), pct: true, tol: 1e-7, caminho: "Soma da área de cada cor separada na foto." };
    }],
    ["fracoes", "Textura e correção", "Argila, silte e areia estimados", function (x) {
      var c = x.res.composicao;
      return { laudo: 100, refeito: c.argila.est + c.silte.est + c.areia.est, un: "%", tol: 1e-7, caminho: "Soma das três frações." };
    }],
    ["calcario", "Textura e correção", "Dose de calcário", function (x) {
      var c = x.correcao && x.correcao.calagem;
      // com pH de 6,5 ou mais, a regra zera a dose que a conta daria: não há número a refazer
      if (!c || (c.dose_t_ha === 0 && (c.v2 - c.v1) * c.ctc_t / c.prnt * c.profundidade_cm / 20 > 0.05)) return null;
      return { nome: "Calcário para " + minuscula(x.cultura), laudo: c.dose_t_ha, refeito: 10 * calcario(c.ctc_t, c.v1, c.v2, 10 * c.profundidade_cm, c.prnt), un: " t/ha", casas: 2, tol: TOL.calcario,
        folga: 0.0501, folgaSoSeZero: true, caminho: "Pela química: as bases que faltam em " + decimal(100 * c.profundidade_cm, 0) + " m³ de solo por hectare, 50,04 g de CaCO3 por mol de carga e o PRNT." };
    }],
    ["contraprova", "Textura e correção", "Segunda conta do calcário", function (x) {
      var c = x.contraprova;
      if (!c) return null;
      // o alumínio sai da definição da saturação: m% da carga ocupada (bases mais alumínio) é alumínio
      var al = c.m > 0 ? c.t * c.v / 100 / (100 / c.m - 1) : 0, falta = Math.max(0, c.alvo - c.ca_mg), areia = c.regra === "areia";
      return { nome: "Segunda conta do calcário, pelo alumínio", laudo: c.dose, refeito: 10 * calcario(100, 0, areia ? Math.max(2 * al, falta) : 2 * al + falta, 200, c.prnt), un: " t/ha", casas: 2, tol: TOL.calcario,
        caminho: "Pela química: " + (areia ? "a maior parcela entre o dobro do alumínio e o cálcio com magnésio que falta" : "o dobro do alumínio mais o cálcio com magnésio que falta") +
          " em 2.000 m³ de solo por hectare, 50,04 g de CaCO3 por mol de carga e o PRNT." };
    }],
    ["et0", "Água no solo", "ET0 do último dia", function (x) {
      var a = x.agua && x.agua.et0 && x.agua.et0.serie ? x.agua : null, s = x.produto ? x.produto.diario : null, d = a && s ? ultimoComEt0(a) : null, i = d ? s.datas.indexOf(d.data) : -1;
      if (i < 0) return null;
      var v = s.valores, r = et0PelasResistencias({ tmax: v.T2M_MAX[i], tmin: v.T2M_MIN[i], tdew: v.T2MDEW[i], vento: d.u2, radiacao: v.ALLSKY_SFC_SW_DWN[i], pressao: v.PS[i],
        altitude: s.ponto_fonte.alt, lat: s.ponto_fonte.lat, dia: diaDoAno(d.data) });
      return { nome: "ET0 de " + dataBR(d.data), laudo: d.et0, refeito: r * (vazio(d.fator) ? 1 : d.fator), un: " mm", casas: 2, tol: TOL.et0,
        caminho: "Penman-Monteith com as resistências do ar e da planta, sem arredondar constantes, e a radiação no topo da atmosfera somada minuto a minuto." };
    }],
    ["faixa", "Água no solo", "Água que falta no solo", function (x) {
      var a = calculada(x.agua);
      if (!a) return null;
      var z = a.irrigacao_zona, s = a.et0.serie;
      return { nome: "Água que falta no solo em " + dataBR(s[s.length - 1].data), laudo: [z.final.lo, z.final.hi], refeito: [balde(s, z, a.kc.kc, z.taw, false), balde(s, z, a.kc.kc, 0, true)], un: " mm", tol: 1e-7,
        caminho: "Dois baldes acompanhados dia a dia pela água guardada: um começa cheio e o outro, vazio." };
    }],
    ["decisao", "Água no solo", "Decisão da irrigação", function (x) {
      var a = calculada(x.agua), d = a ? a.irrigacao_zona.decisao : null;
      if (!d || d.raw_ref === null) return null;
      var n = pedirAgua(a.et0.serie, a.irrigacao_zona, a.kc.kc, d.raw_ref), total = n.irrigar + n.aguardar;
      return { laudo: d.acao, refeito: n.aguardar === 0 ? "irrigar" : n.irrigar === 0 ? "aguardar" : "medir", caminho: "O mesmo balde com 101 umidades iniciais, do solo seco ao cheio: " +
        (n.irrigar === total ? "todas pedem água." : n.aguardar === total ? "nenhuma pede água." : decimal(100 * n.irrigar / total, 0) + "% pedem água e as outras não.") };
    }],
    ["manejo", "Água no solo", "Irrigação de reposição", function (x) {
      var a = calculada(x.agua), m = doManejo(a);
      if (!m) return null;
      var r = baldeIrrigado(periodo(a), a.irrigacao_zona, a.kc.kc);
      return { nome: "Irrigação de reposição em " + m.dias + " dias", laudo: m.total_liquido, refeito: r.irrigado, un: " mm", tol: 1e-7,
        caminho: "O mesmo balde, enchido sempre que falta a água fácil: " + r.vezes + (r.vezes === 1 ? " irrigação." : " irrigações.") };
    }],
    ["conta_agua", "Água no solo", "Conta da água do manejo", function (x) {
      var m = doManejo(calculada(x.agua));
      return m && { laudo: m.total_chuva + m.total_liquido + m.falta_final, refeito: m.total_eta + m.percolacao, un: " mm", tol: 1e-7,
        caminho: "Chuva, irrigação e água tirada do solo têm de ser iguais ao consumo da cultura mais a drenagem." };
    }],
    ["bruta", "Água no solo", "Lâmina líquida a partir da bruta", function (x) {
      var m = doManejo(calculada(x.agua));
      if (!m || !m.total_liquido) return null;
      var volta = m.sistemas.map(function (s) { return s.total_bruto * s.eficiencia * (1 - m.lr); });
      return { laudo: m.total_liquido, refeito: volta.reduce(function (p, q) { return Math.abs(q - m.total_liquido) > Math.abs(p - m.total_liquido) ? q : p; }), un: " mm", tol: 1e-7,
        caminho: "Lâmina bruta vezes a eficiência" + (m.lr ? " e a parte que não é lixiviação" : "") + (volta.length > 1 ? "; o maior desvio entre os " + volta.length + " sistemas." : ".") };
    }],
    ["sais", "Água no solo", "CE do solo com a lixiviação", function (x) {
      var l = x.agua && x.agua.salinidade ? x.agua.salinidade.lixiviacao : null;
      return l && l.viavel && { laudo: l.alvo, refeito: (l.ecw + l.ecw / l.lr) / 5, un: " dS/m", casas: 2, tol: 1e-7,
        caminho: "CE da água mais CE da drenagem (a da água dividida pela fração de lixiviação), divididas por 5." };
    }],
    ["evaporacao", "Água no solo", "Evaporação do solo sem cobertura", function (x) {
      var a = x.agua && x.agua.evaporacao ? x.agua : null;
      if (!a) return null;
      var v = solosPossiveis(a.et0.serie, a.evaporacao);
      return { nome: "Evaporação do solo sem cobertura em " + a.et0.serie.length + " dias", laudo: a.evaporacao.total.slice(), refeito: [menor(v), maior(v)], un: " mm", dentro: true, tol: 1e-7,
        caminho: "Equação diária da FAO em solos do menor ao maior armazenamento da textura, secos, meio úmidos e cheios: todos têm de cair dentro da faixa." };
    }],
    ["plano", "Água no solo", "Irrigação de um ano seco", function (x) {
      var p = x.agua ? x.agua.plano : null, DIAS = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
      if (!p || !finito(p.total_liquido)) return null;
      return { laudo: p.total_liquido, un: " mm", casas: 0, tol: 1e-7, caminho: "Soma, mês a mês, do consumo da cultura que passa da chuva segura.",
        refeito: soma(p.meses.map(function (m, i) { return Math.max(0, m.kc * m.et0_mm_dia * DIAS[i] - m.p80); })) };
    }],
    ["ano", "Clima", "Chuva do ano no balanço mensal", function (x) {
      var b = x.integrada ? x.integrada.balanco : null;
      return b && { laudo: soma(b.meses.map(function (m) { return m.chuva; })), refeito: soma(b.meses.map(function (m) { return m.eta + m.excedente; })), un: " mm", casas: 0, tol: 1e-7,
        caminho: "Num ano que se repete, a chuva tem de ser igual à evapotranspiração real mais o excedente." };
    }],
    ["chuva", "Clima", "Concentração da chuva", function (x) {
      var c = x.integrada ? x.integrada.chuva : null, b = x.integrada ? x.integrada.balanco : null;
      if (!c || !b) return null;
      var p = b.meses.map(function (m) { return m.chuva; }), media = soma(p) / 12, variancia = soma(p.map(function (v) { return (v - media) * (v - media); })) / 12;
      return { laudo: c.pci, refeito: 100 / 12 * (1 + variancia / (media * media)), un: "", tol: 1e-7, caminho: "Pelo desvio da chuva de cada mês em relação à média (coeficiente de variação), outra forma do mesmo índice." };
    }],
    ["area", "Imóvel", "Área do polígono", function (x) {
      var z = x.imovel;
      return z && z.situacao === "ok" && z.geometria ? { nome: z.fonte === "janela" ? "Área da janela analisada" : "Área do imóvel", laudo: z.area_ha, refeito: areaPlana(z.geometria), un: " ha", tol: TOL.area,
        caminho: "Projeção plana no centro do polígono, em vez da fórmula do elipsoide." } : null;
    }],
    ["divisao", "Imóvel", "Área dividida", function (x) {
      var z = x.imovel;
      return z && z.situacao === "ok" && z.glebas ? { laudo: z.area_celulas_ha, refeito: soma(z.glebas.lista.map(function (g) { return g.ha; })) + z.glebas.demais.ha, un: " ha", tol: 1e-7,
        caminho: "Soma das glebas e dos fragmentos pequenos." } : null;
    }],
    ["calcario_horta", "Hortaliças", "Calcário do canteiro", function (x) {
      var h = x.horta;
      return h && h.dose && h.dose[1] > 0 ? { nome: "Calcário para " + h.nome + ", por metro quadrado", laudo: h.dose[1], refeito: 1000 * calcario(h.t, h.v, h.v2[1], 200, h.prnt), un: " g", casas: 0, tol: TOL.calcario,
        caminho: "Pela química, em 200 litros de solo (um metro quadrado com 20 cm de fundo)." } : null;
    }]
  ];

  function igual(a, b, i) {
    var limite = Math.max((i.tol || ARREDONDAMENTO) * Math.max(Math.abs(a), Math.abs(b)), ARREDONDAMENTO);
    return finito(a) && finito(b) && Math.abs(a - b) <= limite;
  }
  function confere(i) {
    if (typeof i.laudo === "string") return i.laudo === i.refeito;
    // dose menor que 0,05 t/ha sai como zero no laudo
    if (i.folgaSoSeZero && i.laudo === 0) return i.refeito <= i.folga;
    if (i.dentro) return finito(i.refeito[0]) && finito(i.refeito[1]) && i.laudo[0] <= i.refeito[0] + 1e-6 && i.refeito[1] <= i.laudo[1] + 1e-6;
    if (Array.isArray(i.laudo)) return i.laudo.every(function (v, k) { return igual(v, i.refeito[k], i); });
    return igual(i.laudo, i.refeito, i);
  }

  /* `x` = { res, classes (tabela), cultura, correcao (recomendação), contraprova (a segunda conta do calcário), agua (resultado), produto
   * (série que entrou), integrada, imovel, horta: {nome, dose, v2, v, t, prnt} }; o que faltar fica de fora. */
  function verificar(x) {
    var itens = [];
    CHECAGENS.forEach(function (c) {
      var r;
      try {
        r = c[3](x);
      } catch (e) {
        r = { caminho: "A conta não pôde ser refeita: " + e.message + ".", laudo: null, refeito: null };
      }
      if (r) itens.push(Object.assign({ id: c[0], grupo: c[1], nome: c[2] }, r, { ok: !vazio(r.laudo) && confere(r) }));
    });
    return { itens: itens, n: itens.length, falhas: itens.filter(function (i) { return !i.ok; }) };
  }

  /* A decisão da irrigação em 27 combinações do que entrou: ET0 com o erro medido (`erro`, fração) para menos e para mais, água
   * disponível na ponta de baixo e na de cima do solo, e chuva pela metade e 50% maior. Sem decisão, null. */
  function robustez(a, erro) {
    a = calculada(a);
    var z = a ? a.irrigacao_zona : null, conta = { irrigar: 0, aguardar: 0, medir: 0 }, total = 0;
    if (!z || !z.decisao || z.decisao.raw_ref === null) return null;
    [1 - erro, 1, 1 + erro].forEach(function (fe) {
      [z.taw_faixa[0], z.taw, z.taw_faixa[1]].forEach(function (taw) {
        [0.5, 1, 1.5].forEach(function (fc) {
          var dias = a.et0.serie.map(function (d) { return { chuva: vazio(d.chuva) ? null : d.chuva * fc, et0: vazio(d.et0) ? null : d.et0 * fe }; }), s = Object.assign({}, z, { taw: taw });
          var ultimos = dias.slice(-7).map(function (d) { return d.et0; }).filter(finito), limite = facil(z, a.kc.kc * soma(ultimos) / ultimos.length) * taw;
          conta[balde(dias, s, a.kc.kc, taw, false) >= limite ? "irrigar" : balde(dias, s, a.kc.kc, 0, true) < limite ? "aguardar" : "medir"]++;
          total++;
        });
      });
    });
    return { acao: z.decisao.acao, total: total, iguais: conta[z.decisao.acao], conta: conta };
  }

  /* O valor do laudo ou o refeito, com a unidade: "12,3 a 45,6 mm". */
  function escrever(i, lado) {
    var v = i[lado], casas = vazio(i.casas) ? 1 : i.casas;
    if (vazio(v)) return "–";
    if (typeof v === "string") return v;
    function um(n) { return finito(n) ? decimal(i.pct ? 100 * n : n, casas) : "–"; }
    return (Array.isArray(v) ? v.map(um).join(" a ") : um(v)) + (i.pct ? "%" : i.un || "");
  }

  return { verificar: verificar, robustez: robustez, escrever: escrever, TOL: TOL };
});
