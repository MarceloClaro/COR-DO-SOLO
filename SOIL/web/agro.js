/*
 * GeoMaker Solo – triagem para crédito rural (docs/AGROTERRITORIAL_ESPEC.md).
 *
 * Dossiê por requisito, calculadoras (calendário da verificação de supressão, granulometria, tipo de solo e água
 * disponível do ZARC, demanda de irrigação, viabilidade e amortização) e a avaliação do dossiê. As regras são
 * determinísticas e cada requisito traz a cláusula de origem (dados/agro.json).
 *
 * Nada aqui aprova crédito. A triagem automática nunca marca um requisito como atendido: dado que falta não é
 * ausência de impedimento, e o ponto da amostra não é o perímetro do imóvel. O laudo sai como minuta.
 *
 * Espelho de geomaker_solo/agro.py, com teste de paridade. Funções puras: o registro de normas entra por parâmetro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoAgro = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ESTADOS = ["ATENDIDO_DOCUMENTADO", "PENDENTE", "NAO_ATENDIDO", "INDICIO_REVISAR", "NAO_APLICAVEL_JUSTIFICADO",
    "FONTE_INDISPONIVEL", "CONFLITO"];
  var ACEITOS = ["ATENDIDO_DOCUMENTADO", "NAO_APLICAVEL_JUSTIFICADO"];
  var SITUACOES = ["DOSSIE_EM_PREPARACAO", "PENDENCIAS_PARA_ANALISE", "APTO_PARA_ENCAMINHAMENTO_A_REVISAO", "ESTUDO_LIVRE"];
  var ROTULOS = {
    ATENDIDO_DOCUMENTADO: "atendido (documentado)",
    PENDENTE: "pendente",
    NAO_ATENDIDO: "não atendido",
    INDICIO_REVISAR: "indício: revisar",
    NAO_APLICAVEL_JUSTIFICADO: "não se aplica (justificado)",
    FONTE_INDISPONIVEL: "fonte indisponível",
    CONFLITO: "conflito",
    DOSSIE_EM_PREPARACAO: "dossiê em preparação",
    PENDENCIAS_PARA_ANALISE: "pendências para análise",
    APTO_PARA_ENCAMINHAMENTO_A_REVISAO: "apto para encaminhamento à revisão",
    ESTUDO_LIVRE: "estudo livre, sem avaliação de crédito",
    MINUTA: "minuta",
    REVISAO_REGISTRADA: "revisão registrada"
  };
  var ROTULOS_MOTIVO = {
    estado_nao_aceito: "estado ainda não aceito para encaminhamento",
    sem_evidencia: "sem evidência anexada",
    nao_conferido: "não conferido",
    sem_clausula: "sem cláusula de base (rascunho)",
    sem_justificativa: "\"não se aplica\" sem justificativa",
    fora_de_vigencia: "data da operação fora da vigência do perfil",
    sem_data_da_operacao: "sem a data da operação",
    nada_registrado: "nada registrado ainda",
    perfil_nao_carregado: "requisitos do programa não carregados: registre os do edital ou do banco",
    perfil_de_estudo: "perfil de estudo: só as calculadoras",
    sem_requisitos: "perfil sem requisitos"
  };
  var ROTULO_CAR = { AT: "ativo", PE: "pendente", SU: "suspenso", CA: "cancelado" };
  var COLETIVOS = ["AST", "PCT"];
  var FAIXAS_AD = [[0, "AD0"], [0.34, "AD1"], [0.46, "AD2"], [0.61, "AD3"], [0.8, "AD4"], [1.06, "AD5"], [1.4, "AD6"]];
  var INICIO_SUPRESSAO = { coletivo: "2028-01-03", ate_4: "2028-01-03", "4_a_15": "2027-07-01", acima_15: "2027-01-04" };
  var ROTULO_FAIXA = { coletivo: "CAR coletivo", ate_4: "até 4 módulos fiscais", "4_a_15": "mais de 4 até 15 módulos fiscais",
    acima_15: "mais de 15 módulos fiscais" };
  var ESCOPOS = ["controlados", "direcionados", "outros"];
  var CAMPOS_PERIODO = ["receita", "custo", "investimento", "liberacao", "servico_divida"];
  var VARIACOES = ["preco", "producao", "custo"];
  var FOLGA = 1e-9, DIA_MS = 86400000, VALIDADE_PADRAO = 30, MAX_LISTA = 5;
  var BASE_SUPRESSAO = "MCR 2-9-17 e 2-9-17-A (Resolução CMN 5.303/2026)";
  var BASE_TIPO = "IN SPA/MAPA 2/2021", BASE_AD = "IN SPA/MAPA 1/2022";
  var NOTA_SUPRESSAO = "O marco não autoriza supressão, não é anistia e não dispensa os demais controles.";
  var NOTA_IRRIGACAO = "A demanda calculada não comprova água disponível nem outorga de uso, e o total do ano não garante o mês crítico.";
  var NOTA_AVALIACAO = "Triagem documental: não constitui aprovação de crédito, parecer jurídico nem garantia de enquadramento. " +
    "A decisão é da instituição financeira.";
  var RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
  var RE_DATA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
  var RE_SHA256 = /^[0-9a-f]{64}$/;

  // ------------------------------------------------------------------- utilidades --
  function erro(msg) { throw new Error(msg); }
  function tem(obj, k) { return Object.prototype.hasOwnProperty.call(obj, k); }
  function finito(x) { return typeof x === "number" && isFinite(x); }
  function vazio(x) { return x === undefined || x === null; }
  function texto(v) { return typeof v === "string" ? v.trim() : ""; }
  function objeto(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function nulo(x) { return x === undefined ? null : x; }

  function numero(x, nome) { if (!finito(x)) erro(nome + ": informe um número"); return x; }
  function positivo(x, nome) { if (!finito(x) || x <= 0) erro(nome + ": informe um número maior que zero"); return x; }
  function naoNegativo(x, nome) { if (!finito(x) || x < 0) erro(nome + ": informe um número maior ou igual a zero"); return x; }
  function percentual(x, nome) { if (!finito(x) || x < 0 || x > 100) erro(nome + ": informe um valor de 0 a 100%"); return x; }
  function inteiro(x, nome, minimo) {
    if (!finito(x) || Math.floor(x) !== x || x < minimo) erro(nome + ": informe um número inteiro a partir de " + minimo);
    return x;
  }

  function dataValida(s) {
    if (typeof s !== "string" || !RE_DATA.test(s)) return false;
    var p = s.split("-").map(Number);
    if (p[0] < 1900 || p[0] > 2999) return false;
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }

  function dataISO(s, nome) {
    if (!dataValida(s)) erro(nome + ": use uma data válida no formato AAAA-MM-DD");
    return s;
  }

  function diaUTC(s) { var p = s.split("-").map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }

  function dataBR(iso) {
    var p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : String(iso || "");
  }

  function fmt(x, casas) {
    casas = casas === undefined ? 1 : casas;
    var escala = Math.pow(10, casas), k = Math.floor(Math.abs(x) * escala + 0.5);
    var parteInteira = Math.floor(k / escala), frac = k - parteInteira * escala;
    var s = (x < 0 && k ? "-" : "") + String(parteInteira);
    if (casas && frac) s += "," + (String(frac).padStart(casas, "0")).replace(/0+$/, "");
    return s;
  }

  // ------------------------------------------- 4.2 calendário da verificação de supressão --
  function supressao(dataOperacao, modulosFiscais, opcoes) {
    opcoes = opcoes || {};
    dataISO(dataOperacao, "data da operação");
    positivo(modulosFiscais, "módulos fiscais");
    var coletivo = vazio(opcoes.coletivo) ? false : opcoes.coletivo;
    if (typeof coletivo !== "boolean") erro("CAR coletivo: use verdadeiro ou falso");
    var escopo = vazio(opcoes.escopo) ? null : opcoes.escopo;
    if (escopo !== null && ESCOPOS.indexOf(escopo) < 0) erro("escopo dos recursos: controlados, direcionados ou outros");
    var faixa = coletivo ? "coletivo" : modulosFiscais <= 4 ? "ate_4" : modulosFiscais <= 15 ? "4_a_15" : "acima_15";
    var inicio = INICIO_SUPRESSAO[faixa], situacao;
    if (escopo !== "controlados" && escopo !== "direcionados") situacao = "ESCOPO_REVISAR";
    else situacao = dataOperacao >= inicio ? "MARCO_ATINGIDO_REVISAR" : "MARCO_FUTURO_REVISAR";
    return { data_operacao: dataOperacao, modulos_fiscais: modulosFiscais, coletivo: coletivo, escopo: escopo, faixa: faixa,
      inicio: inicio, situacao: situacao, base: BASE_SUPRESSAO, nota: NOTA_SUPRESSAO };
  }

  // ------------------------------------------------------------------ 4.3 granulometria --
  function granulometria(areia, silte, argila, opcoes) {
    opcoes = opcoes || {};
    percentual(areia, "areia");
    percentual(silte, "silte");
    percentual(argila, "argila");
    var tolerancia = vazio(opcoes.tolerancia) ? 1 : opcoes.tolerancia;
    if (!finito(tolerancia) || tolerancia < 0 || tolerancia > 100) erro("tolerância: de 0 a 100 pontos percentuais");
    var soma = areia + silte + argila;
    var fechamento = Math.abs(soma - 100) <= tolerancia + FOLGA ? "FECHAMENTO_OK" : "REVISAR_FECHAMENTO";
    var metodo = texto(opcoes.metodo) ? "INFORMADO" : "PENDENTE";
    var situacao = fechamento === "REVISAR_FECHAMENTO" ? "REVISAR_FECHAMENTO" : metodo === "PENDENTE" ? "PENDENTE_METODO" : "OK";
    return { areia: areia, silte: silte, argila: argila, soma: soma, tolerancia: tolerancia, fechamento: fechamento,
      metodo: metodo, situacao: situacao };
  }

  // ------------------------------------------------- 4.4 tipo de solo do ZARC (IN 2/2021) --
  function zarcTipoSolo(areia, argila) {
    percentual(areia, "areia");
    percentual(argila, "argila");
    if (areia + argila > 100 + FOLGA) erro("areia mais argila acima de 100%");
    var delta = areia - argila, tipo = null, motivo = null;
    if (argila < 10) motivo = "A IN 2/2021 não classifica solo com argila abaixo de 10%.";
    else if (argila < 15) tipo = 1;
    else if (argila < 35) tipo = delta >= 50 ? 1 : 2;
    else tipo = 3;
    return { tipo: tipo, delta: delta, base: BASE_TIPO, motivo: motivo };
  }

  // ---------------------------------------------- 4.5 água disponível do ZARC (IN 1/2022) --
  function classeAD(ad) {
    numero(ad, "água disponível");
    var classe = null;
    FAIXAS_AD.forEach(function (f) { if (ad >= f[0]) classe = f[1]; });
    return classe;
  }

  function zarcAD(areia, silte, argila) {
    percentual(areia, "areia");
    percentual(silte, "silte");
    percentual(argila, "argila");
    var soma = areia + silte + argila;
    if (Math.abs(soma - 100) > FOLGA) {
      return { ad: null, classe: null, base: BASE_AD, motivo: "A soma de areia, silte e argila precisa ser 100%, como na calculadora " +
        "oficial do MAPA (está em " + fmt(soma, 2) + "%). O app não renormaliza." };
    }
    var at = areia, si = silte, ar = argila;
    // A ordem dos termos e o arredondamento reproduzem as 5.151 linhas calculadas pela planilha oficial.
    var b = 1 + 0.3591 * ((-0.02128887 * at) + (-0.01005814 * si) + (-0.01901894 * ar) + (0.0001171219 * at * si) +
      (0.0002073924 * at * ar) + (0.00006118707 * si * ar) + (-0.000006373789 * at * si * ar));
    if (!(b > 0)) return { ad: null, classe: null, base: BASE_AD, motivo: "Fora do domínio da equação da IN 1/2022." };
    var ad = Math.floor(Math.pow(b, 2.78474) * 10 * 100 + 0.5) / 100;
    return { ad: ad, classe: classeAD(ad), base: BASE_AD, motivo: null };
  }

  function profundidade(p) {
    if (!Array.isArray(p) || p.length !== 2 || !finito(p[0]) || !finito(p[1]) || p[0] < 0 || p[1] <= p[0]) {
      erro("profundidade: informe [topo, base] em cm, com o topo menor que a base");
    }
    return p;
  }

  function zarcSolo(areia, silte, argila, opcoes) {
    opcoes = opcoes || {};
    var g = granulometria(areia, silte, argila, { tolerancia: opcoes.tolerancia, metodo: opcoes.metodo });
    var alertas = [];
    if (g.metodo === "PENDENTE") alertas.push("Sem o método da análise granulométrica: informe-o para a revisão.");
    var p = vazio(opcoes.profundidade_cm) ? null : profundidade(opcoes.profundidade_cm);
    if (!p) {
      alertas.push("Sem a profundidade da amostra: o tipo de solo do ZARC usa a camada de 0 a 50 cm, e a água disponível, a de 0 a 40 cm.");
    } else {
      var faixa = "A amostra é de " + fmt(p[0], 1) + " a " + fmt(p[1], 1) + " cm; ";
      if (p[0] !== 0 || p[1] !== 50) alertas.push(faixa + "o tipo de solo do ZARC (IN 2/2021) usa a camada de 0 a 50 cm.");
      if (p[0] !== 0 || p[1] !== 40) alertas.push(faixa + "a água disponível da IN 1/2022 usa a camada de 0 a 40 cm.");
    }
    var tipo = null, ad = null;
    if (g.fechamento === "FECHAMENTO_OK") {
      tipo = areia + argila > 100 + FOLGA
        ? { tipo: null, delta: areia - argila, base: BASE_TIPO, motivo: "Areia mais argila acima de 100%: revise a análise." }
        : zarcTipoSolo(areia, argila);
      ad = zarcAD(areia, silte, argila);
    }
    return { granulometria: g, tipo: tipo, ad: ad, alertas: alertas, situacao: g.situacao };
  }

  // ------------------------------------------------------------- 4.6 demanda de irrigação --
  function irrigacao(p) {
    if (!objeto(p)) erro("irrigação: informe os dados");
    var area = positivo(p.area_ha, "área (ha)");
    var et0 = naoNegativo(p.et0_mm, "ET0 (mm)");
    var kc = naoNegativo(p.kc, "Kc");
    var chuva = naoNegativo(p.chuva_efetiva_mm, "chuva efetiva (mm)");
    var eficiencia = p.eficiencia;
    if (!finito(eficiencia) || eficiencia <= 0 || eficiencia > 1) erro("eficiência: maior que 0 e até 1");
    var solo = vazio(p.contribuicao_solo_mm) ? 0 : naoNegativo(p.contribuicao_solo_mm, "contribuição do solo (mm)");
    var etc = kc * et0, liquida = Math.max(0, etc - chuva - solo), bruta = liquida / eficiencia;
    return { etc_mm: etc, liquida_mm: liquida, bruta_mm: bruta, volume_m3: bruta * area * 10 };
  }

  function irrigacaoMensal(areaHa, eficiencia, meses) {
    if (!Array.isArray(meses) || !meses.length) erro("irrigação mensal: informe ao menos um mês");
    var vistos = {}, total = 0, pico = null;
    var linhas = meses.map(function (m) {
      if (!objeto(m)) erro("irrigação mensal: mês inválido");
      var mes = inteiro(m.mes, "mês", 1);
      if (mes > 12) erro("mês: de 1 a 12");
      if (vistos[mes]) erro("mês repetido: " + mes);
      vistos[mes] = true;
      var r = irrigacao({ area_ha: areaHa, et0_mm: m.et0_mm, kc: m.kc, chuva_efetiva_mm: m.chuva_efetiva_mm, eficiencia: eficiencia,
        contribuicao_solo_mm: m.contribuicao_solo_mm });
      return { mes: mes, etc_mm: r.etc_mm, liquida_mm: r.liquida_mm, bruta_mm: r.bruta_mm, volume_m3: r.volume_m3 };
    });
    linhas.forEach(function (l) {
      total += l.volume_m3;
      if (l.volume_m3 > 0 && (pico === null || l.volume_m3 > pico.volume_m3)) pico = { mes: l.mes, volume_m3: l.volume_m3 };
    });
    return { meses: linhas, total_m3: total, pico: pico, nota: NOTA_IRRIGACAO };
  }

  // ------------------------------------------------------------------- 4.7 viabilidade --
  function fluxosValidos(fluxos) {
    if (!Array.isArray(fluxos) || !fluxos.length) erro("fluxos: informe ao menos um período");
    fluxos.forEach(function (x, t) { numero(x, "fluxo do período " + t); });
    return fluxos;
  }

  function taxaValida(taxa) {
    if (!finito(taxa) || taxa <= -1) erro("taxa: informe um número maior que −1");
    return taxa;
  }

  /* Fluxo zero não pesa no valor presente (e não vira 0/0 quando o fator de desconto se anula). */
  function descontado(x, taxa, t) { return x === 0 ? 0 : x / Math.pow(1 + taxa, t); }

  function somaDescontada(fluxos, taxa) {
    var v = 0;
    fluxos.forEach(function (x, t) { v += descontado(x, taxa, t); });
    return v;
  }

  function vpl(fluxos, taxa) {
    fluxosValidos(fluxos);
    taxaValida(taxa);
    return somaDescontada(fluxos, taxa);
  }

  function sinal(x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }

  function trocasDeSinal(fluxos) {
    var trocas = 0, anterior = 0;
    fluxos.forEach(function (x) {
      var s = sinal(x);
      if (!s) return;
      if (anterior && s !== anterior) trocas++;
      anterior = s;
    });
    return trocas;
  }

  /* Raiz do VPL por bisseção, ou nulo se não houver intervalo com troca de sinal (caso numérico extremo). */
  function bissecao(fluxos) {
    var lo = -0.99, hi = 1, flo = somaDescontada(fluxos, lo), fhi = somaDescontada(fluxos, hi), k;
    for (k = 0; k < 200 && sinal(flo) * sinal(fhi) > 0; k++) {
      hi = hi * 2 + 1;
      fhi = somaDescontada(fluxos, hi);
      lo = -1 + (lo + 1) / 2;
      flo = somaDescontada(fluxos, lo);
    }
    if (flo === 0) return lo;
    if (fhi === 0) return hi;
    if (!(sinal(flo) * sinal(fhi) < 0)) return null;
    for (k = 0; k < 400; k++) {
      var meio = (lo + hi) / 2;
      if (meio <= lo || meio >= hi) break;
      var fm = somaDescontada(fluxos, meio);
      if (fm === 0) return meio;
      if (sinal(fm) === sinal(flo)) { lo = meio; flo = fm; } else hi = meio;
    }
    return (lo + hi) / 2;
  }

  /* TIR só com exatamente uma troca de sinal: aí há uma única raiz acima de −100% (regra de Descartes). */
  function tir(fluxos) {
    fluxosValidos(fluxos);
    var trocas = trocasDeSinal(fluxos);
    if (trocas !== 1) return { tir: null, motivo: trocas === 0 ? "sem_troca_de_sinal" : "fluxo_nao_convencional" };
    var raiz = bissecao(fluxos);
    return { tir: raiz, motivo: raiz === null ? "sem_convergencia" : null };
  }

  /* O período a partir do qual o acumulado deixa de ser negativo e não volta a ser, com interpolação linear. */
  function paybackDe(fluxos) {
    var acumulado = 0, foiNegativo = false, recuperado = null;
    fluxos.forEach(function (x, t) {
      var antes = acumulado;
      acumulado += x;
      if (acumulado < 0) { foiNegativo = true; recuperado = null; }
      else if (foiNegativo && recuperado === null) recuperado = t - 1 + (-antes) / x;
    });
    return foiNegativo ? recuperado : 0;
  }

  function payback(fluxos) { return paybackDe(fluxosValidos(fluxos)); }

  function paybackDescontado(fluxos, taxa) {
    fluxosValidos(fluxos);
    taxaValida(taxa);
    return paybackDe(fluxos.map(function (x, t) { return descontado(x, taxa, t); }));
  }

  function dscr(caixa, servico) {
    numero(caixa, "caixa disponível");
    numero(servico, "serviço da dívida");
    if (servico < 0) erro("serviço da dívida: não pode ser negativo");
    return servico === 0 ? null : caixa / servico;
  }

  function amortizacao(principal, taxa, n, opcoes) {
    opcoes = opcoes || {};
    positivo(principal, "principal");
    naoNegativo(taxa, "taxa");
    inteiro(n, "número de parcelas", 1);
    var sistema = opcoes.sistema;
    if (sistema !== "SAC" && sistema !== "PRICE") erro("sistema: SAC ou PRICE");
    var carencia = vazio(opcoes.carencia) ? 0 : inteiro(opcoes.carencia, "carência (períodos)", 0);
    var jurosCarencia = vazio(opcoes.juros_carencia) ? "pagos" : opcoes.juros_carencia;
    if (jurosCarencia !== "pagos" && jurosCarencia !== "capitalizados") erro("juros na carência: pagos ou capitalizados");
    var periodos = [], saldo = principal, t = 0, totalJuros = 0, totalPago = 0;
    function registrar(juros, amort, parcela, capitaliza) {
      t++;
      var saldoFinal = saldo + (capitaliza ? juros : 0) - amort;
      periodos.push({ t: t, saldo_inicial: saldo, juros: juros, amortizacao: amort, parcela: parcela, saldo_final: saldoFinal });
      totalJuros += juros;
      totalPago += parcela;
      saldo = saldoFinal;
    }
    var pagos = jurosCarencia === "pagos";
    for (var c = 0; c < carencia; c++) {
      var j = saldo * taxa;
      registrar(j, 0, pagos ? j : 0, !pagos);
    }
    var cota = saldo / n;
    var prestacao = taxa === 0 ? saldo / n : saldo * taxa / (1 - Math.pow(1 + taxa, -n));
    for (var i = 1; i <= n; i++) {
      var juros = saldo * taxa;
      // A última parcela amortiza o saldo que restar, para a tabela fechar em zero.
      var amort = i === n ? saldo : sistema === "SAC" ? cota : prestacao - juros;
      registrar(juros, amort, amort + juros, false);
    }
    return { sistema: sistema, carencia: carencia, juros_carencia: jurosCarencia, periodos: periodos,
      total_juros: totalJuros, total_pago: totalPago };
  }

  function viabilidade(projeto) {
    if (!objeto(projeto)) erro("projeto: informe a taxa e os períodos");
    var taxa = taxaValida(projeto.taxa);
    if (!Array.isArray(projeto.periodos) || !projeto.periodos.length) erro("projeto: informe ao menos um período");
    var periodos = projeto.periodos.map(function (p, t) {
      if (!objeto(p)) erro("período " + t + ": dados ausentes");
      CAMPOS_PERIODO.forEach(function (k) { naoNegativo(p[k], "período " + t + ", " + k); });
      var fluxo = p.receita - p.custo - p.investimento, caixa = p.receita - p.custo;
      return { t: t, receita: p.receita, custo: p.custo, investimento: p.investimento, liberacao: p.liberacao,
        servico_divida: p.servico_divida, fluxo_projeto: fluxo, caixa_disponivel: caixa,
        fluxo_mutuario: fluxo + p.liberacao - p.servico_divida, dscr: dscr(caixa, p.servico_divida) };
    });
    var fluxos = periodos.map(function (p) { return p.fluxo_projeto; });
    var r = tir(fluxos), comServico = periodos.filter(function (p) { return p.dscr !== null; }), minimo = null;
    comServico.forEach(function (p) { if (minimo === null || p.dscr < minimo) minimo = p.dscr; });
    return { taxa: taxa, periodos: periodos, vpl: somaDescontada(fluxos, taxa), tir: r.tir, tir_motivo: r.motivo,
      payback: paybackDe(fluxos), payback_descontado: paybackDescontado(fluxos, taxa), dscr_min: minimo,
      dscr_abaixo_de_1: comServico.filter(function (p) { return p.dscr < 1; }).map(function (p) { return p.t; }) };
  }

  function cenarios(projeto, lista) {
    viabilidade(projeto);
    if (!Array.isArray(lista) || !lista.length) erro("cenários: informe ao menos um");
    var vistos = {};
    return lista.map(function (c) {
      if (!objeto(c)) erro("cenário inválido");
      var id = texto(c.id);
      if (!id) erro("cenário sem identificador");
      if (tem(vistos, id)) erro("cenário repetido: " + id);
      vistos[id] = true;
      VARIACOES.forEach(function (k) { if (!finito(c[k]) || c[k] <= -1) erro("cenário " + id + ", " + k + ": variação maior que −100%"); });
      var atraso = inteiro(c.atraso, "cenário " + id + ", atraso (períodos)", 0);
      var periodos = projeto.periodos.map(function (p, t) {
        var origem = t - atraso >= 0 ? projeto.periodos[t - atraso] : null;
        return { receita: origem ? origem.receita * (1 + c.preco) * (1 + c.producao) : 0, custo: p.custo * (1 + c.custo),
          investimento: p.investimento, liberacao: p.liberacao, servico_divida: p.servico_divida };
      });
      var v = viabilidade({ taxa: projeto.taxa, periodos: periodos });
      return { id: id, nome: texto(c.nome) || id, preco: c.preco, producao: c.producao, custo: c.custo, atraso: atraso,
        vpl: v.vpl, tir: v.tir, tir_motivo: v.tir_motivo, payback: v.payback, payback_descontado: v.payback_descontado,
        dscr_min: v.dscr_min, dscr_abaixo_de_1: v.dscr_abaixo_de_1, periodos: v.periodos };
    });
  }

  // ------------------------------------------------------- 4.8 avaliação dos requisitos --
  function motivosLinha(l) {
    var m = [];
    if (ACEITOS.indexOf(l.estado) < 0) m.push("estado_nao_aceito");
    if (!Array.isArray(l.evidencias) || !l.evidencias.length) m.push("sem_evidencia");
    if (l.conferido !== true) m.push("nao_conferido");
    if (!texto(l.base)) m.push("sem_clausula");
    if (l.estado === "NAO_APLICAVEL_JUSTIFICADO" && !texto(l.justificativa)) m.push("sem_justificativa");
    return m;
  }

  /* Itens já validados: { id, estado, motivos, bloqueio }. */
  function resumo(itens, opcoes) {
    opcoes = opcoes || {};
    var contagem = {}, pendentes = [], motivos = {}, bloqueios = [];
    ESTADOS.forEach(function (e) { contagem[e] = 0; });
    itens.forEach(function (it) {
      contagem[it.estado]++;
      if (it.motivos.length) { pendentes.push(it.id); motivos[it.id] = it.motivos.slice(); }
      if (it.bloqueio) bloqueios.push(it.id);
    });
    var situacao = !itens.length ? "DOSSIE_EM_PREPARACAO"
      : pendentes.length || opcoes.perfil_revisado !== true ? "PENDENCIAS_PARA_ANALISE" : "APTO_PARA_ENCAMINHAMENTO_A_REVISAO";
    var relatorio = situacao === "APTO_PARA_ENCAMINHAMENTO_A_REVISAO" && opcoes.parecer_assinado === true ? "REVISAO_REGISTRADA" : "MINUTA";
    return { situacao: situacao, relatorio: relatorio, pendentes: pendentes, motivos: motivos, bloqueios: bloqueios,
      contagem: contagem, nota: NOTA_AVALIACAO };
  }

  function avaliar(linhas, opcoes) {
    if (!Array.isArray(linhas)) erro("requisitos: informe uma lista");
    var vistos = {};
    var itens = linhas.map(function (l) {
      var id = objeto(l) ? texto(l.id) : "";
      if (!id) erro("requisito sem identificador");
      if (tem(vistos, id)) erro("requisito repetido: " + id);
      vistos[id] = true;
      if (ESTADOS.indexOf(l.estado) < 0) erro("estado desconhecido (" + id + "): " + l.estado);
      return { id: id, estado: l.estado, motivos: motivosLinha(l), bloqueio: l.estado === "NAO_ATENDIDO" };
    });
    return resumo(itens, opcoes);
  }

  // ------------------------------------------------- 4.9 triagem territorial do ponto --
  function resultadoCamada(lev, camada) {
    if (!objeto(lev) || !Array.isArray(lev.resultados)) return null;
    for (var i = 0; i < lev.resultados.length; i++) if (objeto(lev.resultados[i]) && lev.resultados[i].id === camada) return lev.resultados[i];
    return null;
  }

  function onde(raio) { return raio ? "num raio de " + fmt(raio / 1000, 1) + " km do ponto" : "no ponto"; }

  function saida(estado, nota, extra) {
    var s = { estado: estado, nota: nota, itens: [], consultado_em: null, raio_m: null, idade_dias: null, calculo: null };
    if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
    return s;
  }

  /* O resultado da camada no levantamento, com a data e a idade da consulta, ou a saída pronta quando a fonte não serve. */
  function consulta(lev, camada, hoje, validade) {
    if (!objeto(lev)) return { falha: saida("FONTE_INDISPONIVEL", "Sem levantamento do território do ponto: faça a consulta antes de encaminhar.") };
    var r = resultadoCamada(lev, camada);
    if (!r) return { falha: saida("FONTE_INDISPONIVEL", "Esta camada não foi consultada no levantamento do ponto: refaça a consulta do território.") };
    var dia = typeof lev.quando === "string" ? lev.quando.slice(0, 10) : "";
    var extra = { consultado_em: dataValida(dia) ? dia : null, raio_m: finito(r.raio_m) ? r.raio_m : null, idade_dias: null };
    if (extra.consultado_em) extra.idade_dias = Math.round((diaUTC(hoje) - diaUTC(dia)) / DIA_MS);
    if (r.situacao !== "ok") return { falha: saida("FONTE_INDISPONIVEL", texto(r.texto) || "Sem resposta do serviço.", extra) };
    if (!extra.consultado_em) return { falha: saida("FONTE_INDISPONIVEL", "Levantamento sem data: refaça a consulta do território.", extra) };
    return { r: r, extra: extra, vencida: extra.idade_dias > validade,
      notaVencida: "Consulta vencida: feita em " + dataBR(dia) + ", há " + extra.idade_dias + " dias (validade de " + validade +
        " dias). Refaça antes de encaminhar." };
  }

  /* 4.12: fase do processo para comparar, sem acentos, maiúsculas e espaços repetidos. */
  function normalFase(s) {
    return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().split(/\s+/)
      .filter(function (p) { return p !== ""; }).join(" ");
  }

  function ocorrencias(k) { return k + (k === 1 ? " ocorrência " : " ocorrências "); }

  /* Até cinco rótulos, e quantos faltam. */
  function listaCurta(rotulos, total) {
    return rotulos.slice(0, MAX_LISTA).join("; ") + (total > MAX_LISTA ? " e mais " + (total - MAX_LISTA) : "");
  }

  /* Separa as feições da camada em fase que impede (ou sem fase) e em outra fase; nulo se o levantamento não traz
   * as feições com fase (feito antes da 1.7.0). */
  function separarFases(r, fases) {
    var feicoes = objeto(r.dados) && Array.isArray(r.dados.feicoes) ? r.dados.feicoes : [];
    if (!feicoes.length) return null;
    var impedem = [], outras = [];
    feicoes.forEach(function (f) {
      var rot = objeto(f) && typeof f.rotulo === "string" ? f.rotulo : "—";
      var fase = objeto(f) && typeof f.fase === "string" ? normalFase(f.fase) : "";
      (fase === "" || fases.indexOf(fase) >= 0 ? impedem : outras).push(rot);
    });
    return { impedem: impedem, outras: outras };
  }

  function triagemDaCamada(camada, fases, lev, hoje, validade) {
    var c = consulta(lev, camada, hoje, validade);
    if (c.falha) return c.falha;
    var n = finito(c.r.n) ? c.r.n : 0, extra = c.extra, quando = dataBR(extra.consultado_em);
    var conferir = " (consulta de " + quando + "). Confira se atinge o imóvel e anexe a consulta oficial.";
    if (n > 0) {
      var itens = Array.isArray(c.r.itens) ? c.r.itens.slice() : [], partes = fases ? separarFases(c.r, fases) : null;
      if (partes && partes.impedem.length) {
        extra.itens = partes.impedem.slice(0, MAX_LISTA);
        return saida("INDICIO_REVISAR", ocorrencias(partes.impedem.length) + onde(extra.raio_m) +
          " em fase que impede pelo MCR ou sem fase informada: " + listaCurta(partes.impedem, partes.impedem.length) + conferir, extra);
      }
      if (partes) {
        if (c.vencida) return saida("FONTE_INDISPONIVEL", c.notaVencida, extra);
        extra.itens = partes.outras.slice(0, MAX_LISTA);
        return saida("PENDENTE", ocorrencias(partes.outras.length) + onde(extra.raio_m) + ", só em fase que não impede pelo MCR: " +
          listaCurta(partes.outras, partes.outras.length) + " (consulta de " + quando + "). A fase pode mudar, e o requisito trata " +
          "do imóvel inteiro, não só do ponto: confira o perímetro e anexe a consulta oficial.", extra);
      }
      extra.itens = itens;
      var lista = itens.join("; ") + (n > itens.length ? " e mais " + (n - itens.length) : "");
      var semFase = fases ? ". Este levantamento não traz a fase de cada feição: refaça a consulta do território para saber se " +
        "a fase impede" : "";
      return saida("INDICIO_REVISAR", ocorrencias(n) + onde(extra.raio_m) + ": " + lista + semFase + conferir, extra);
    }
    if (c.vencida) return saida("FONTE_INDISPONIVEL", c.notaVencida, extra);
    return saida("PENDENTE", "Nada encontrado " + onde(extra.raio_m) + " na consulta de " + quando + ". O requisito trata do " +
      "imóvel inteiro, não só do ponto: confira o perímetro e anexe a consulta oficial.", extra);
  }

  /* 4.9 e 4.12: requisito ligado a uma camada, com as fases que impedem e o aviso do registro. */
  function triagemCamada(req, lev, hoje, validade) {
    var v = req.verificacao, fases = null, aviso = "";
    if (!vazio(v.fases_impeditivas)) {
      if (!Array.isArray(v.fases_impeditivas) || v.fases_impeditivas.some(function (f) { return typeof f !== "string"; })) {
        erro("fases que impedem: use uma lista de textos");
      }
      fases = v.fases_impeditivas.map(normalFase);
    }
    if (!vazio(v.aviso)) {
      if (typeof v.aviso !== "string") erro("aviso do requisito: use um texto");
      aviso = v.aviso.trim();
    }
    var s = triagemDaCamada(v.camada, fases, lev, hoje, validade);
    if (aviso) s.nota += " " + aviso;
    return s;
  }

  /* Regras do MCR 2-9-3 sobre os cadastros do ponto: [estado, nota, itens]. */
  function leituraCar(imoveis, quando) {
    if (imoveis.length > 1) {
      var codigos = imoveis.map(function (i) { return i.codigo; });
      return ["CONFLITO", imoveis.length + " cadastros do CAR no ponto (" + codigos.join("; ") + "), consulta de " + quando +
        ": cadastros sobrepostos. O app não decide qual vale; confira no SICAR e anexe o demonstrativo do imóvel.", codigos];
    }
    if (!imoveis.length) {
      return ["PENDENTE", "Nenhum CAR encontrado no ponto (consulta de " + quando + "). Anexe o recibo ou o demonstrativo do CAR do " +
        "imóvel.", []];
    }
    var im = imoveis[0], situacao = typeof im.situacao === "string" && tem(ROTULO_CAR, im.situacao) ? ROTULO_CAR[im.situacao] : null;
    if (im.situacao === "SU" || im.situacao === "CA") {
      return ["INDICIO_REVISAR", "CAR " + im.codigo + " com cadastro " + situacao + " no SICAR (consulta de " + quando + "). O MCR " +
        "2-9-3 impede o crédito com CAR cancelado ou suspenso: confira no SICAR e anexe o demonstrativo.", [im.codigo]];
    }
    var partes = [situacao ? "cadastro " + situacao : "situação do cadastro não informada"];
    if (finito(im.area_ha)) partes.push(fmt(im.area_ha, 4) + " ha");
    if (finito(im.modulos_fiscais)) partes.push(fmt(im.modulos_fiscais, 4) + " módulos fiscais");
    return ["PENDENTE", "CAR " + im.codigo + " (" + partes.join(", ") + ") no ponto, consulta de " + quando + ". Confirme que é o " +
      "imóvel do proponente e anexe o demonstrativo do CAR.", [im.codigo]];
  }

  function triagemCar(req, lev, hoje, validade) {
    var c = consulta(lev, req.verificacao.camada || "car", hoje, validade);
    if (c.falha) return c.falha;
    var dados = objeto(c.r.dados) ? c.r.dados : {};
    var imoveis = Array.isArray(dados.imoveis) ? dados.imoveis.filter(objeto) : [];
    var leitura = leituraCar(imoveis, dataBR(c.extra.consultado_em));
    c.extra.itens = leitura[2];
    // Conflito e indício continuam valendo mesmo com a consulta velha; o resto vence com ela.
    if (leitura[0] === "PENDENTE" && c.vencida) return saida("FONTE_INDISPONIVEL", c.notaVencida, c.extra);
    return saida(leitura[0], leitura[1], c.extra);
  }

  function carDoPonto(lev) {
    var r = resultadoCamada(lev, "car");
    var dados = r && r.situacao === "ok" && objeto(r.dados) ? r.dados : {};
    var imoveis = Array.isArray(dados.imoveis) ? dados.imoveis.filter(objeto) : [];
    if (imoveis.length !== 1) return null;
    var i = imoveis[0];
    return { codigo: nulo(i.codigo), situacao: nulo(i.situacao), tipo: nulo(i.tipo), area_ha: nulo(i.area_ha),
      modulos_fiscais: nulo(i.modulos_fiscais), criado_em: nulo(i.criado_em), coletivo: COLETIVOS.indexOf(i.tipo) >= 0 };
  }

  function triagemSupressao(lev, operacao) {
    operacao = objeto(operacao) ? operacao : {};
    var car = carDoPonto(lev);
    var mf = !vazio(operacao.modulos_fiscais) ? operacao.modulos_fiscais : car ? car.modulos_fiscais : null;
    var coletivo = !vazio(operacao.coletivo) ? operacao.coletivo : car ? car.coletivo : false;
    var data = vazio(operacao.data) || operacao.data === "" ? null : operacao.data;
    if (data === null) return saida("PENDENTE", "Informe a data da operação para calcular o marco da verificação de supressão (MCR 2-9-17).");
    if (vazio(mf)) {
      return saida("PENDENTE", "Informe os módulos fiscais do imóvel, ou consulte o CAR do ponto, para calcular o marco da " +
        "verificação de supressão (MCR 2-9-17).");
    }
    var calc = supressao(data, mf, { coletivo: coletivo, escopo: vazio(operacao.recursos) ? null : operacao.recursos });
    var faixa = ROTULO_FAIXA[calc.faixa], nota;
    if (calc.situacao === "ESCOPO_REVISAR") {
      nota = "Confirme se a operação usa recursos controlados ou direcionados: é para eles que vale a verificação do MCR 2-9-17. ";
    } else if (calc.situacao === "MARCO_FUTURO_REVISAR") {
      nota = "Para este imóvel (" + faixa + "), a verificação pela lista do MMA começa em " + dataBR(calc.inicio) + ". Até lá, " +
        "confira se o projeto não prevê supressão de vegetação nativa (MCR 2-9-16). ";
    } else {
      nota = "Marco atingido em " + dataBR(calc.inicio) + " (" + faixa + "): consulte a lista do MMA de supressão de vegetação nativa " +
        "após 31/07/2019 e anexe o resultado, ou um documento de regularidade aceito (MCR 2-9-18). ";
    }
    return saida("PENDENTE", nota + calc.nota, { calculo: calc });
  }

  function tiposEvidencia(registro) {
    var lista = objeto(registro) && Array.isArray(registro.tipos_evidencia) ? registro.tipos_evidencia : [];
    return lista.filter(function (t) { return objeto(t) && typeof t.id === "string"; });
  }

  function triagemDocumento(req, registro) {
    var rotulos = {};
    tiposEvidencia(registro).forEach(function (t) { rotulos[t.id] = texto(t.rotulo) || t.id; });
    var aceitas = (Array.isArray(req.evidencias) ? req.evidencias : []).map(function (id) {
      return typeof id === "string" && tem(rotulos, id) ? rotulos[id] : String(id);
    });
    return saida("PENDENTE", "Requisito documental: anexe " + (aceitas.length ? aceitas.join(" ou ") : "a evidência pedida") + ".");
  }

  function triagem(req, lev, hoje, operacao, registro) {
    dataISO(hoje, "data de hoje");
    if (!objeto(req) || !objeto(req.verificacao)) erro("requisito inválido");
    var v = req.verificacao;
    var validade = vazio(v.validade_dias) ? VALIDADE_PADRAO : inteiro(v.validade_dias, "validade da consulta (dias)", 1);
    if (v.tipo === "documento") return triagemDocumento(req, registro);
    if (v.tipo === "supressao") return triagemSupressao(lev, operacao);
    if (v.tipo === "car") return triagemCar(req, lev, hoje, validade);
    if (v.tipo === "camada") return triagemCamada(req, lev, hoje, validade);
    return erro("tipo de verificação desconhecido: " + v.tipo);
  }

  // ---------------------------------------------------------- 4.10 avaliação do dossiê --
  function perfilDe(registro, id) {
    var achado = null;
    registro.perfis.forEach(function (p) { if (p.id === id) achado = p; });
    if (!achado) erro("perfil desconhecido: " + id);
    return achado;
  }

  /* O perfil e os que ele inclui, com os incluídos antes. */
  function cadeia(registro, perfil) {
    var ordem = [], vistos = {};
    function visitar(p) {
      if (tem(vistos, p.id)) return;
      vistos[p.id] = true;
      (Array.isArray(p.inclui) ? p.inclui : []).forEach(function (i) { visitar(perfilDe(registro, i)); });
      ordem.push(p);
    }
    visitar(perfil);
    return ordem;
  }

  function vigente(perfil, data) {
    if (data === null) return null;
    var v = objeto(perfil.vigencia) ? perfil.vigencia : {}, inicio = texto(v.inicio), fim = texto(v.fim);
    if (inicio && data < inicio) return false;
    if (fim && data > fim) return false;
    return true;
  }

  function registroDe(d, id) {
    var regs = objeto(d.requisitos) ? d.requisitos : {};
    if (!tem(regs, id) || vazio(regs[id])) return null;
    var r = regs[id];
    if (!objeto(r)) erro("registro inválido: " + id);
    if (!vazio(r.estado) && r.estado !== "" && ESTADOS.indexOf(r.estado) < 0) erro("estado desconhecido (" + id + "): " + r.estado);
    return r;
  }

  function linha(req, origem, perfilId, tri, reg, evidencias, vig) {
    var marcadas = reg && Array.isArray(reg.evidencias) ? reg.evidencias : [];
    var validas = marcadas.filter(function (e) { return typeof e === "string" && tem(evidencias, e); });
    var marcado = reg && reg.estado ? reg.estado : null;
    var estado = marcado || (tri ? tri.estado : "PENDENTE");
    var item = { estado: estado, evidencias: validas, conferido: !!reg && texto(reg.conferido_em) !== "", base: req.base,
      justificativa: reg ? texto(reg.justificativa) : "" };
    var motivos = motivosLinha(item);
    if (vig === null) motivos.unshift("sem_data_da_operacao");
    else if (vig === false) motivos.unshift("fora_de_vigencia");
    return {
      id: req.id, titulo: texto(req.titulo), base: texto(req.base), resumo: texto(req.resumo), excecoes: texto(req.excecoes),
      fonte: texto(req.fonte) || null, perfil: perfilId, origem: origem,
      verificacao: objeto(req.verificacao) ? nulo(req.verificacao.tipo) : null,
      aceitas: Array.isArray(req.evidencias) ? req.evidencias.slice() : [], triagem: tri, registro: reg,
      estado: vig === true ? estado : "PENDENTE", evidencias: validas,
      evidencias_inexistentes: marcadas.filter(function (e) { return validas.indexOf(e) < 0; }),
      conferido: item.conferido, justificativa: item.justificativa, motivos: motivos, bloqueio: estado === "NAO_ATENDIDO"
    };
  }

  function avaliarDossie(d, registro, hoje) {
    dataISO(hoje, "data de hoje");
    if (!objeto(d)) erro("dossiê inválido");
    if (!objeto(registro) || !Array.isArray(registro.perfis)) erro("registro de normas ausente");
    var perfil = perfilDe(registro, d.perfil);
    var operacao = objeto(d.operacao) ? d.operacao : {};
    var data = vazio(operacao.data) || operacao.data === "" ? null : dataISO(operacao.data, "data da operação");
    var lev = objeto(d.levantamento) ? d.levantamento : null, evidencias = {}, parecer = false;
    (Array.isArray(d.evidencias) ? d.evidencias : []).forEach(function (e) {
      if (!objeto(e) || typeof e.id !== "string" || !e.id) erro("evidência sem identificador");
      evidencias[e.id] = e;
      if (e.tipo === "parecer_assinado") parecer = true;
    });
    var vigPerfil = vigente(perfil, data), linhas = [], ids = {};
    var extras = Array.isArray(d.extras) ? d.extras : [];
    if (perfil.tipo !== "estudo") {
      cadeia(registro, perfil).forEach(function (p) {
        var vig = vigente(p, data);
        (Array.isArray(p.requisitos) ? p.requisitos : []).forEach(function (req) {
          if (tem(ids, req.id)) erro("requisito repetido no registro: " + req.id);
          ids[req.id] = true;
          linhas.push(linha(req, "registro", p.id, triagem(req, lev, hoje, operacao, registro), registroDe(d, req.id), evidencias, vig));
        });
      });
      extras.forEach(function (x) {
        var id = objeto(x) ? texto(x.id) : "";
        if (!id) erro("requisito do edital sem identificador");
        if (tem(ids, id)) erro("requisito do edital com identificador repetido: " + id);
        ids[id] = true;
        var req = { id: id, titulo: texto(x.titulo), base: texto(x.base), resumo: texto(x.resumo), excecoes: "", fonte: null,
          verificacao: null, evidencias: [] };
        linhas.push(linha(req, "edital", perfil.id, null, registroDe(d, id), evidencias, vigPerfil));
      });
    }
    var resultado = resumo(linhas.map(function (l) { return { id: l.id, estado: l.estado, motivos: l.motivos, bloqueio: l.bloqueio }; }),
      { perfil_revisado: texto(d.perfil_revisado_em) !== "", parecer_assinado: parecer });
    var registrado = Object.keys(evidencias).length > 0 || linhas.some(function (l) { return !!(l.registro && l.registro.estado); });
    var forcado = null;
    if (perfil.tipo === "estudo") { resultado.situacao = "ESTUDO_LIVRE"; forcado = "perfil_de_estudo"; }
    else if (perfil.situacao === "nao_carregado" && !extras.length) { resultado.situacao = "DOSSIE_EM_PREPARACAO"; forcado = "perfil_nao_carregado"; }
    else if (!linhas.length) { resultado.situacao = "DOSSIE_EM_PREPARACAO"; forcado = "sem_requisitos"; }
    else if (!registrado) { resultado.situacao = "DOSSIE_EM_PREPARACAO"; forcado = "nada_registrado"; }
    if (forcado) resultado.relatorio = "MINUTA";
    resultado.motivo_situacao = forcado;
    var calculo = null;
    linhas.forEach(function (l) { if (l.verificacao === "supressao" && l.triagem && l.triagem.calculo) calculo = l.triagem.calculo; });
    var vig = objeto(perfil.vigencia) ? perfil.vigencia : {};
    return {
      perfil: { id: perfil.id, nome: texto(perfil.nome), tipo: nulo(perfil.tipo), situacao: nulo(perfil.situacao),
        vigencia: { inicio: texto(vig.inicio) || null, fim: texto(vig.fim) || null }, vigente: vigPerfil,
        inclui: Array.isArray(perfil.inclui) ? perfil.inclui.slice() : [], fontes: Array.isArray(perfil.fontes) ? perfil.fontes.slice() : [] },
      data_operacao: data, hoje: hoje, car: carDoPonto(lev), supressao: calculo, linhas: linhas, resultado: resultado
    };
  }

  // ------------------------------------------------------------------- evidências --
  function evidencia(tipo, sha256, bytes, anexadoEm, registro) {
    var tipos = tiposEvidencia(registro).map(function (t) { return t.id; });
    if (typeof tipo !== "string" || tipos.indexOf(tipo) < 0) erro("tipo de evidência desconhecido: " + tipo);
    if (typeof sha256 !== "string" || !RE_SHA256.test(sha256)) erro("SHA-256: 64 dígitos hexadecimais minúsculos");
    inteiro(bytes, "tamanho do arquivo (bytes)", 1);
    if (typeof anexadoEm !== "string" || !RE_DATA_HORA.test(anexadoEm) || !dataValida(anexadoEm.slice(0, 10))) {
      erro("data e hora da anexação: use ISO 8601 com fuso");
    }
    return { id: "ev-" + sha256.slice(0, 12), tipo: tipo, sha256: sha256, bytes: bytes, anexado_em: anexadoEm };
  }

  // ------------------------------------------------ 4.13 módulo fiscal e classe do imóvel --
  var RE_IBGE = /^\d{7}$/;
  var ROTULO_CLASSE = {
    abaixo_fmp: "abaixo da fração mínima de parcelamento", pequena: "pequena propriedade (até 4 módulos fiscais)",
    media: "média propriedade (mais de 4 até 15 módulos fiscais)", acima_15: "acima de 15 módulos fiscais"
  };
  var BASE_CLASSE = "Lei 8.629/1993, art. 4º (redação da Lei 13.465/2017); IE INCRA nº 5/2022, art. 12";

  function codigoIbge(v) {
    if (typeof v === "string" && RE_IBGE.test(v.trim())) return v.trim();
    if (finito(v) && Math.floor(v) === v && v >= 1000000 && v <= 9999999) return String(v);
    return erro("código do município (IBGE): use os 7 dígitos");
  }

  function basesAgro(bases) {
    if (!objeto(bases) || !objeto(bases.modulo_fiscal) || !objeto(bases.modulo_fiscal.municipios)) erro("bases oficiais ausentes: atualize o app");
    return bases;
  }

  function moduloFiscal(cod, bases) {
    var c = codigoIbge(cod), tabela = basesAgro(bases).modulo_fiscal.municipios;
    var v = tem(tabela, c) ? tabela[c] : null;
    if (!Array.isArray(v) || !finito(v[0])) return null;
    return { cod_ibge: c, mf_ha: v[0], fmp_ha: finito(v[1]) ? v[1] : null };
  }

  /* Duas casas decimais sempre, com vírgula (x > 0). */
  function fixo2(x) {
    var k = Math.floor(x * 100 + 0.5), i = Math.floor(k / 100), f = k - i * 100;
    return i + "," + (f < 10 ? "0" : "") + f;
  }

  function classePorModulos(m) { return m <= 4 ? "pequena" : m <= 15 ? "media" : "acima_15"; }
  function faixaPorModulos(m) { return m <= 4 ? "ate_4" : m <= 15 ? "4_a_15" : "acima_15"; }

  function classeImovel(area, mf, fmp) {
    positivo(area, "área do imóvel (ha)");
    positivo(mf, "módulo fiscal (ha)");
    if (!vazio(fmp) && (!finito(fmp) || fmp <= 0 || fmp > mf)) erro("fração mínima de parcelamento: informe um valor maior que zero e até o módulo fiscal");
    var modulos = area / mf, alertas = [];
    var classe = !vazio(fmp) && area < fmp ? "abaixo_fmp" : classePorModulos(modulos);
    if (vazio(fmp)) alertas.push("Sem a fração mínima de parcelamento: a faixa abaixo da FMP não foi testada.");
    if (classe !== "abaixo_fmp" && classePorModulos(Math.floor(modulos * 100 + 0.5) / 100) !== classe) {
      alertas.push("Com duas casas, o valor (" + fixo2(modulos) + ") cairia em outra classe: a classe usa a razão exata.");
    }
    return { modulos: modulos, modulos_texto: fixo2(modulos), classe: classe, rotulo: ROTULO_CLASSE[classe],
      faixa: faixaPorModulos(modulos), alertas: alertas, base: BASE_CLASSE };
  }

  function conferirModulosCar(area, mf, modulosCar) {
    positivo(area, "área do imóvel (ha)");
    positivo(mf, "módulo fiscal (ha)");
    positivo(modulosCar, "módulos fiscais do CAR");
    var calculados = area / mf, dif = Math.abs(calculados - modulosCar) / modulosCar;
    return { calculados: calculados, car: modulosCar, diferenca_rel: dif, divergente: dif > 0.01 + FOLGA };
  }

  // ----------------------------------------------------------- 4.14 contexto do município --
  function contextoMunicipio(cod, bases) {
    var c = codigoIbge(cod), b = basesAgro(bases), mf = moduloFiscal(c, b);
    function lista(k, campo) { return objeto(b[k]) && Array.isArray(b[k][campo]) ? b[k][campo] : []; }
    return {
      cod_ibge: c, mf_ha: mf ? mf.mf_ha : null, fmp_ha: mf ? mf.fmp_ha : null,
      semiarido: lista("semiarido", "municipios").indexOf(c) >= 0, sudene: lista("sudene", "municipios").indexOf(c) >= 0,
      fontes: { modulo_fiscal: lista("modulo_fiscal", "fontes").slice(), semiarido: lista("semiarido", "fontes").slice(),
        sudene: lista("sudene", "fontes").slice() },
      base_gerada_em: typeof b.gerado_em === "string" ? b.gerado_em : null
    };
  }

  // ------------------------------------------------------------ 4.15 ET0 FAO-56 --
  var DIAS_15 = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349];
  var GSC = 0.082, SIGMA = 4.903e-9;

  function diaDoMes15(mes) {
    if (!finito(mes) || Math.floor(mes) !== mes || mes < 1 || mes > 12) erro("mês: informe um número inteiro de 1 a 12");
    return DIAS_15[mes - 1];
  }

  function latitude(lat) {
    if (!finito(lat) || lat < -90 || lat > 90) erro("latitude: informe um valor de -90 a 90");
    return lat;
  }

  function diaDoAno(d) {
    if (!finito(d) || Math.floor(d) !== d || d < 1 || d > 366) erro("dia do ano: informe um número inteiro de 1 a 366");
    return d;
  }

  /* Eq. 21 a 25 e 34 do FAO-56: radiação no topo da atmosfera (MJ m-2 dia-1) e duração máxima do dia (h). */
  function radiacaoExtraterrestre(lat, dia) {
    latitude(lat);
    diaDoAno(dia);
    var phi = lat * Math.PI / 180, dr = 1 + 0.033 * Math.cos(2 * Math.PI * dia / 365);
    var decl = 0.409 * Math.sin(2 * Math.PI * dia / 365 - 1.39);
    var ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(decl))));
    var ra = 24 * 60 / Math.PI * GSC * dr * (ws * Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.sin(ws));
    return { ra: ra, n_horas: 24 / Math.PI * ws, dr: dr, declinacao: decl, ws: ws };
  }

  function gMensal(tAnterior, tAtual, tSeguinte) {
    numero(tAnterior, "temperatura média do mês anterior (°C)");
    numero(tAtual, "temperatura média do mês (°C)");
    if (vazio(tSeguinte)) return 0.14 * (tAtual - tAnterior);
    return 0.07 * (numero(tSeguinte, "temperatura média do mês seguinte (°C)") - tAnterior);
  }

  function pressaoVapor(t) { return 0.6108 * Math.exp(17.27 * t / (t + 237.3)); }

  function et0Fao56(e) {
    if (!objeto(e)) erro("informe os dados do clima");
    var tmax = numero(e.tmax, "temperatura máxima (°C)"), tmin = numero(e.tmin, "temperatura mínima (°C)");
    if (tmin > tmax) erro("temperatura mínima maior que a máxima");
    var u2 = naoNegativo(e.u2, "vento a 2 m (m/s)"), rs = naoNegativo(e.rs, "radiação solar (MJ/m²/dia)");
    latitude(e.lat);
    diaDoAno(e.dia_ano);
    var es = (pressaoVapor(tmax) + pressaoVapor(tmin)) / 2, ea, origem;
    if (!vazio(e.tdew)) { ea = pressaoVapor(numero(e.tdew, "ponto de orvalho (°C)")); origem = "orvalho"; }
    else if (!vazio(e.ur_media)) { ea = percentual(e.ur_media, "umidade relativa média") / 100 * es; origem = "umidade"; }
    else if (!vazio(e.ea)) { ea = naoNegativo(e.ea, "pressão de vapor real (kPa)"); origem = "informado"; }
    else erro("informe o ponto de orvalho, a umidade relativa média ou a pressão de vapor real");
    var z = null, p;
    if (!vazio(e.altitude)) {
      z = numero(e.altitude, "altitude (m)");
      if (z < -500 || z > 9000) erro("altitude: informe um valor de -500 a 9.000 m");
    }
    if (!vazio(e.pressao_kpa)) p = positivo(e.pressao_kpa, "pressão atmosférica (kPa)");
    else if (z !== null) p = 101.3 * Math.pow((293 - 0.0065 * z) / 293, 5.26);
    else erro("informe a altitude ou a pressão atmosférica");
    var g = vazio(e.g) ? 0 : numero(e.g, "fluxo de calor no solo (MJ/m²/dia)");
    var tmedia = (tmax + tmin) / 2, delta = 4098 * pressaoVapor(tmedia) / Math.pow(tmedia + 237.3, 2), gama = 0.000665 * p;
    var rad = radiacaoExtraterrestre(e.lat, e.dia_ano), rso = (0.75 + 2e-5 * (z === null ? 0 : z)) * rad.ra, alertas = [];
    if (rs > rso) alertas.push("Radiação solar maior que a de céu claro (Rso): Rs/Rso limitado a 1. Confira a radiação.");
    if (rso > 0 && rs / rso < 0.3) alertas.push("Rs/Rso abaixo de 0,3: confira a radiação e a unidade (MJ/m²/dia).");
    var razao = rso > 0 ? Math.min(rs / rso, 1) : 1, rns = 0.77 * rs;
    var rnl = SIGMA * (Math.pow(tmax + 273.16, 4) + Math.pow(tmin + 273.16, 4)) / 2 * (0.34 - 0.14 * Math.sqrt(ea)) * (1.35 * razao - 0.35);
    var rn = rns - rnl;
    var et0 = (0.408 * delta * (rn - g) + gama * 900 / (tmedia + 273) * u2 * (es - ea)) / (delta + gama * (1 + 0.34 * u2));
    if (et0 < 0) alertas.push("ET0 negativa: confira as entradas. O app não corta o valor para zero.");
    return { et0: et0, tmedia: tmedia, delta: delta, gama: gama, pressao_kpa: p, es: es, ea: ea, origem_ea: origem, ra: rad.ra,
      n_horas: rad.n_horas, rso: rso, rns: rns, rnl: rnl, rn: rn, g: g, alertas: alertas };
  }

  // ----------------------------------------------------------- 4.16 janela do ZARC --
  var RISCO_ZARC = { ".": null, "2": 20, "3": 30, "4": 40 };
  var FIM_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var NOTA_ZARC = "Confira a portaria vigente e as cultivares indicadas: portarias são retificadas durante a safra, e a tábua tem " +
    "grupos sem cultivar indicada.";

  function doisDigitos(n) { return (n < 10 ? "0" : "") + n; }
  function diaDecendio(d, fim) {
    var m = Math.floor((d - 1) / 3), p = (d - 1) % 3;
    return doisDigitos(fim ? [10, 20, FIM_MES[m]][p] : [1, 11, 21][p]) + "/" + doisDigitos(m + 1);
  }

  /* Decêndios seguidos com o mesmo risco formam uma janela. */
  function janelasZarc(decendios) {
    var lista = [];
    decendios.forEach(function (r, i) {
      if (r === null) return;
      var ultima = lista[lista.length - 1];
      if (ultima && ultima.risco === r && ultima.ate === i) ultima.ate = i + 1;
      else lista.push({ risco: r, de: i + 1, ate: i + 1 });
    });
    lista.forEach(function (j) { j.texto = diaDecendio(j.de, false) + " a " + diaDecendio(j.ate, true); });
    return lista;
  }

  function soloZarc(v) {
    if (v === 1 || v === 2 || v === 3) return String(v);
    var m = /^AD([1-6])$/.exec(typeof v === "string" ? v.trim().toUpperCase() : "");
    if (m) return String(10 + Number(m[1]));
    return erro("solo: use o tipo (1, 2 ou 3) ou a classe de AD (AD1 a AD6)");
  }

  function codigoTabela(v, tabela, nome) {
    var k = typeof v === "string" ? v.trim() : finito(v) && Math.floor(v) === v ? String(v) : null;
    if (k === null || !objeto(tabela) || !tem(tabela, k)) erro(nome + ": código desconhecido na tábua");
    return k;
  }

  function nomeTabela(tabela, k) {
    var c = String(k);
    return { codigo: c, nome: objeto(tabela) && tem(tabela, c) ? tabela[c] : null };
  }

  function zarcJanela(zarc, consulta) {
    if (!objeto(zarc) || !Array.isArray(zarc.municipios) || !Array.isArray(zarc.culturas) || !Array.isArray(zarc.combos) ||
        !Array.isArray(zarc.matriz) || !Array.isArray(zarc.riscos)) erro("tábua do ZARC ausente: atualize o app");
    if (!objeto(consulta)) erro("informe a consulta do ZARC");
    var geo = codigoIbge(consulta.geocodigo);
    var codCultura = typeof consulta.cultura === "string" ? consulta.cultura.trim() : "";
    if (!codCultura) erro("cultura: informe o código da cultura na tábua");
    var solo = soloZarc(consulta.solo);
    var ciclo = vazio(consulta.ciclo) ? null : codigoTabela(consulta.ciclo, zarc.ciclos, "ciclo");
    var manejo = vazio(consulta.manejo) ? null : codigoTabela(consulta.manejo, zarc.manejos, "manejo");
    var r = { situacao: null, geocodigo: geo, uf: nulo(zarc.uf), cultura: null, fonte: null, solo_da_cultura: null, linhas: [], nota: NOTA_ZARC };
    function fim(situacao, frase) { r.situacao = situacao; r.nota = frase ? frase + " " + NOTA_ZARC : NOTA_ZARC; return r; }
    var prefixo = zarc.municipios.length ? String(zarc.municipios[0]).slice(0, 2) : "";
    if (geo.slice(0, 2) !== prefixo) {
      return fim("FORA_DO_SNAPSHOT", "O município não é da UF desta cópia da tábua (" + zarc.uf + "): consulte o Painel de Indicação de " +
        "Riscos do MAPA.");
    }
    var ci = -1;
    zarc.culturas.forEach(function (c, i) { if (ci < 0 && Array.isArray(c) && c[0] === codCultura) ci = i; });
    if (ci < 0) return fim("SEM_ZARC_NA_UF", "A cultura não tem indicação na tábua desta UF, ou o código não existe.");
    var cul = zarc.culturas[ci];
    r.cultura = { codigo: cul[0], nome: cul[1], safra: cul[2] };
    r.fonte = /^\d{4}\/\d{4}$/.test(String(cul[2])) ? "zarc_safra" : "zarc_perene";
    var mi = zarc.municipios.indexOf(geo), daCultura = [], noMunicipio = [];
    zarc.combos.forEach(function (c, k) {
      if (c[0] !== ci) return;
      daCultura.push(c);
      var risco = mi >= 0 && Array.isArray(zarc.matriz[k]) ? zarc.matriz[k][mi] : -1;
      if (finito(risco) && risco >= 0 && risco < zarc.riscos.length) noMunicipio.push({ c: c, risco: zarc.riscos[risco] });
    });
    var ad = daCultura.every(function (c) { return c[2] >= 11; }), tipo = daCultura.every(function (c) { return c[2] <= 3; });
    r.solo_da_cultura = ad ? "ad" : tipo ? "tipo" : null;
    if (!noMunicipio.length) return fim("SEM_ZARC_NO_MUNICIPIO", "A cultura tem indicação em outros municípios da UF, mas não neste.");
    var achadas = noMunicipio.filter(function (x) {
      return String(x.c[2]) === solo && (ciclo === null || String(x.c[1]) === ciclo) && (manejo === null || String(x.c[3]) === manejo);
    });
    if (!achadas.length) {
      var sistema = "";
      if (r.solo_da_cultura === "ad" && Number(solo) <= 3) sistema = " Esta cultura usa a classe de AD (AD1 a AD6, " + BASE_AD + ").";
      if (r.solo_da_cultura === "tipo" && Number(solo) >= 11) sistema = " Esta cultura usa o tipo de solo (1, 2 ou 3, " + BASE_TIPO + ").";
      return fim("SEM_INDICACAO", "A cultura tem indicação no município, mas não para este solo, ciclo ou manejo." + sistema);
    }
    achadas.sort(function (a, b) {
      var ka = [a.c[3], a.c[1], a.c[2], a.c[4]], kb = [b.c[3], b.c[1], b.c[2], b.c[4]];
      for (var i = 0; i < 4; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
      var pa = String(zarc.portarias[a.c[5]]), pb = String(zarc.portarias[b.c[5]]);
      return pa < pb ? -1 : pa > pb ? 1 : 0;
    });
    r.linhas = achadas.map(function (x) {
      var dec = String(x.risco).split("").map(function (ch) { return tem(RISCO_ZARC, ch) ? RISCO_ZARC[ch] : null; });
      return { portaria: nulo(zarc.portarias[x.c[5]]), ciclo: nomeTabela(zarc.ciclos, x.c[1]), solo: nomeTabela(zarc.solos, x.c[2]),
        manejo: nomeTabela(zarc.manejos, x.c[3]), clima: nomeTabela(zarc.climas, x.c[4]), decendios: dec, janelas: janelasZarc(dec) };
    });
    return fim("INDICADO", "");
  }

  return {
    ESTADOS: ESTADOS, SITUACOES: SITUACOES, ROTULOS: ROTULOS, ROTULOS_MOTIVO: ROTULOS_MOTIVO, ROTULO_CAR: ROTULO_CAR,
    FAIXAS_AD: FAIXAS_AD, INICIO_SUPRESSAO: INICIO_SUPRESSAO, NOTA_AVALIACAO: NOTA_AVALIACAO,
    fmt: fmt, dataBR: dataBR, dataValida: dataValida,
    supressao: supressao, granulometria: granulometria, zarcTipoSolo: zarcTipoSolo, classeAD: classeAD, zarcAD: zarcAD,
    zarcSolo: zarcSolo, irrigacao: irrigacao, irrigacaoMensal: irrigacaoMensal,
    vpl: vpl, tir: tir, payback: payback, paybackDescontado: paybackDescontado, dscr: dscr, amortizacao: amortizacao,
    viabilidade: viabilidade, cenarios: cenarios,
    avaliar: avaliar, triagem: triagem, carDoPonto: carDoPonto, avaliarDossie: avaliarDossie, evidencia: evidencia,
    ROTULO_CLASSE: ROTULO_CLASSE, moduloFiscal: moduloFiscal, classeImovel: classeImovel, conferirModulosCar: conferirModulosCar,
    contextoMunicipio: contextoMunicipio, diaDoMes15: diaDoMes15, radiacaoExtraterrestre: radiacaoExtraterrestre, gMensal: gMensal,
    et0Fao56: et0Fao56, zarcJanela: zarcJanela
  };
});
