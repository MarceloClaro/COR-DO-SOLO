/*
 * GeoMaker Solo – triagem para crédito rural (docs/AGROTERRITORIAL_ESPEC.md).
 *
 * Dossiê por requisito, calculadoras (calendário da verificação de supressão, granulometria, tipo de solo e água
 * disponível do ZARC, demanda de irrigação, viabilidade e amortização), a avaliação do dossiê e a leitura das fontes
 * online (lista do MMA/INPE, NASA POWER, SoilGrids, IBGE e BCB). As regras são determinísticas e cada requisito traz a
 * cláusula de origem (dados/agro.json).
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
    // a camada pode ter ficado da consulta anterior, quando o serviço não respondeu na última (docs/AGUA_SOLO_ESPEC.md, M9)
    var quando = r.consulta_em || lev.quando, dia = typeof quando === "string" ? quando.slice(0, 10) : "";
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

  function marcoSupressao(lev, operacao) {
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

  /* 4.9 e 10.1: o marco do 2-9-17 e, por cima, a consulta à lista do MMA/INPE guardada no dossiê. */
  function triagemSupressao(lev, operacao, fontes) {
    var s = marcoSupressao(lev, operacao), f = objeto(fontes) ? fontes.lista_mma : null;
    return objeto(f) ? comListaMma(s, carDoPonto(lev), f) : s;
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

  function triagem(req, lev, hoje, operacao, registro, fontes) {
    dataISO(hoje, "data de hoje");
    if (!objeto(req) || !objeto(req.verificacao)) erro("requisito inválido");
    var v = req.verificacao;
    var validade = vazio(v.validade_dias) ? VALIDADE_PADRAO : inteiro(v.validade_dias, "validade da consulta (dias)", 1);
    if (v.tipo === "documento") return triagemDocumento(req, registro);
    if (v.tipo === "supressao") return triagemSupressao(lev, operacao, fontes);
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
    var fontes = objeto(d.fontes) ? d.fontes : null;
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
          linhas.push(linha(req, "registro", p.id, triagem(req, lev, hoje, operacao, registro, fontes), registroDe(d, req.id),
            evidencias, vig));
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

  // ------------------------------------------------------- 10 fontes online do dossiê --
  var RE_CAR = /^[A-Za-z]{2}-[0-9]{7}-[0-9A-Fa-f]{32}$/;
  var RE_NUMERO = /^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$/;
  var RE_DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/;
  var RE_INTEIRO = /^[0-9]+$/;
  var RE_ANO_PRODES = /^prodes_([0-9]{4})_ha$/;
  var RE_TOTAL_PRODES = /^total_prodes_[0-9]{4}_[0-9]{4}(_ha)?$/;
  var RE_ANO = /^[0-9]{4}$/;
  var RE_ANO_MES = /^([0-9]{4})(0[1-9]|1[0-2])$/;
  var RE_DATA_BR = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})$/;
  var RE_PRODUTO = /^[0-9]{1,6}$/;
  var URL_LISTA_MMA = "https://terrabrasilis.dpi.inpe.br/app/prodes/mcr/download_txt.php?k=10&car_imovel=";
  var URL_POWER_MENSAL = "https://power.larc.nasa.gov/api/temporal/monthly/point";
  var URL_SOILGRIDS = "https://rest.isric.org/soilgrids/v2.0/properties/query";
  var URL_PAM = "https://servicodados.ibge.gov.br/api/v3/agregados/5457/periodos/-";
  var URL_SGS = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.";
  var ERRO_CAR = "código do CAR: use o formato do SICAR (UF-0000000-32 caracteres hexadecimais)";

  function inteiroExato(v) { return finito(v) && Math.floor(v) === v; }

  function longitude(lon) {
    if (!finito(lon) || lon < -180 || lon > 180) erro("longitude: informe um valor de -180 a 180");
    return lon;
  }

  /* Latitude e longitude validadas, com seis casas (toFixed: valor binário exato, empate para longe do zero). */
  function coordenadas(lat, lon) { return [latitude(lat).toFixed(6), longitude(lon).toFixed(6)]; }

  function somar(valores) {
    var s = 0;
    for (var i = 0; i < valores.length; i++) s += valores[i];
    return s;
  }

  // ------------------------------------------------------------ 10.1 lista do MMA/INPE --
  /* Código do CAR em maiúsculas, ou null. A conferência é em ASCII, antes da troca de caixa. */
  function carValido(v) {
    var t = texto(v);
    return RE_CAR.test(t) ? t.toUpperCase() : null;
  }

  function codigoCar(v) {
    var c = carValido(v);
    if (c === null) erro(ERRO_CAR);
    return c;
  }

  function urlListaMma(codigo) { return URL_LISTA_MMA + codigoCar(codigo); }

  function numeroTexto(v) {
    var t = texto(v);
    if (!RE_NUMERO.test(t)) return null;
    var x = Number(t);
    return isFinite(x) ? x : null;
  }

  /* Pares chave;valor da resposta, valendo o primeiro de cada chave. */
  function camposLista(corpo) {
    var campos = Object.create(null);
    corpo.split("\n").forEach(function (l) {
      var i = l.indexOf(";");
      if (i >= 0 && !(l.slice(0, i).trim() in campos)) campos[l.slice(0, i).trim()] = l.slice(i + 1).trim();
    });
    return campos;
  }

  function lerListaMma(resposta, codigo) {
    codigo = codigoCar(codigo);
    if (typeof resposta !== "string") return { situacao: "falha", motivo: "resposta não é texto" };
    var corpo = resposta.trim();
    if (!corpo) return { situacao: "ok", consta: false, codigo_car: codigo };
    var campos = camposLista(corpo);
    if (!("cod_imovel" in campos)) return { situacao: "falha", motivo: "resposta sem o código do imóvel" };
    if (carValido(campos.cod_imovel) !== codigo) return { situacao: "falha", motivo: "a resposta é de outro imóvel" };
    var anos = {}, supressaoHa = {}, totais = [];
    Object.keys(campos).forEach(function (k) {
      var m = RE_ANO_PRODES.exec(k);
      if (m) anos[m[1]] = numeroTexto(campos[k]);
      if (RE_TOTAL_PRODES.test(k)) totais.push(campos[k]);
    });
    Object.keys(anos).sort().forEach(function (a) { supressaoHa[a] = anos[a]; });
    var pols = "qtd_pols_prodes" in campos ? campos.qtd_pols_prodes : "";
    function campo(k) { return k in campos && campos[k] !== "" ? campos[k] : null; }
    return { situacao: "ok", consta: true, codigo_car: codigo, status_car: campo("status_imovel"), condicao: campo("condicao"),
      cod_ibge: campo("cod_municipio"), municipio: campo("municipio"), bioma: campo("bioma"),
      area_ha: numeroTexto(campos.area_imovel_ha), modulos: numeroTexto(campos.m_fiscal), supressao_ha: supressaoHa,
      total_ha: totais.length ? numeroTexto(totais[0]) : null, poligonos: RE_INTEIRO.test(pols) ? Number(pols) : null,
      processado_em: campo("data_processamento") };
  }

  /* DD/MM/AAAA de um texto que começa com uma data ISO, ou null. */
  function dataTexto(t) { return typeof t === "string" && dataValida(t.slice(0, 10)) ? dataBR(t) : null; }

  function notaConsta(res, quando) {
    var proc = dataTexto(res.processado_em), total = res.total_ha, sup = objeto(res.supressao_ha) ? res.supressao_ha : {};
    var anos = Object.keys(sup).filter(function (a) { return RE_ANO.test(a); }).sort()
      .filter(function (a) { return finito(sup[a]) && sup[a] > 0; })
      .map(function (a) { return a + ": " + fmt(sup[a], 2) + " ha"; });
    return "O CAR " + res.codigo_car + " consta da lista do MMA/INPE (consulta de " + quando +
      (proc ? "; processamento de " + proc : "") + "): " +
      (finito(total) ? fmt(total, 2) + " ha de supressão de vegetação nativa após 31/07/2019" :
        "supressão de vegetação nativa após 31/07/2019, sem o total na resposta") +
      (anos.length ? " (" + anos.join("; ") + ")" : "") + ". Confira no painel do INPE e anexe a consulta, ou um documento " +
      "de regularidade aceito (MCR 2-9-18). ";
  }

  /* 10.1: a consulta à lista do MMA/INPE muda a triagem só quando o imóvel consta e o código é o do ponto (ou o ponto não
     tem um CAR só). */
  function comListaMma(s, car, f) {
    var quando = dataTexto(f.consultado_em) || "data não registrada";
    var consultado = typeof f.consultado_em === "string" ? f.consultado_em : null, res = f.resultado;
    if (!(objeto(res) && res.situacao === "ok" && typeof res.codigo_car === "string" && typeof res.consta === "boolean")) {
      var motivo = (objeto(res) && res.situacao === "falha" ? texto(res.motivo) : "") || "consulta ilegível";
      s.lista_mma = { situacao: "falha", motivo: motivo, consultado_em: consultado };
      s.nota += " A consulta à lista do MMA/INPE de " + quando + " falhou (" + motivo + "): refaça a consulta.";
      return s;
    }
    var codigo = res.codigo_car;
    if (car !== null && car.codigo !== codigo) {
      s.lista_mma = { situacao: "outro_car", codigo_car: codigo, consultado_em: consultado };
      s.nota += " A consulta à lista do MMA/INPE de " + quando + " é de outro CAR (" + codigo + ") e não foi usada.";
      return s;
    }
    s.lista_mma = { situacao: "ok", codigo_car: codigo, consta: res.consta, total_ha: finito(res.total_ha) ? res.total_ha : null,
      processado_em: typeof res.processado_em === "string" ? res.processado_em : null, consultado_em: consultado };
    if (res.consta) {
      s.estado = "INDICIO_REVISAR";
      s.nota = notaConsta(res, quando) + s.nota;
    } else {
      s.nota += " Lista do MMA/INPE consultada em " + quando + ": o CAR " + codigo + " não consta. Até 18/12/2026, a lista só " +
        "trazia imóveis acima de 15 módulos fiscais, e não constar não prova que não houve supressão.";
    }
    return s;
  }

  // -------------------------------------------------------------- 10.2 NASA POWER --
  var PARAMETROS_POWER = ["T2M_MAX_AVG", "T2M_MIN_AVG", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "PRECTOTCORR"];
  var CAMPOS_POWER = ["tmax", "tmin", "tdew", "u2", "rs", "ps", "chuva_mm_dia"];
  var DIAS_MES = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var PRIMEIRO_ANO_POWER = 1984;
  var AVISO_POWER = "Reanálise da NASA POWER, com células de cerca de 50 km e sem a correção pelas estações do INMET: não é medição no " +
    "imóvel.";
  var ERRO_AJUSTE = "tabela das estações do INMET: use dados/ajuste_et0.json";
  var ERRO_ANOS_POWER = "anos da série: use de 1 a 30 anos completos, de 1984 até o ano passado";
  var ERRO_CLIMA = "clima mensal: use a saída de climaPower (situação ok, 12 meses)";

  function urlPowerMensal(lat, lon, anoIni, anoFim, hoje) {
    var c = coordenadas(lat, lon);
    dataISO(hoje, "data de hoje");
    if (!inteiroExato(anoIni) || !inteiroExato(anoFim)) erro(ERRO_ANOS_POWER);
    var ultimo = Number(hoje.slice(0, 4)) - 1;
    if (!(PRIMEIRO_ANO_POWER <= anoIni && anoIni <= anoFim && anoFim <= ultimo) || anoFim - anoIni >= 30) erro(ERRO_ANOS_POWER);
    return URL_POWER_MENSAL + "?parameters=" + encodeURIComponent(PARAMETROS_POWER.join(",")) + "&community=AG&longitude=" +
      c[1] + "&latitude=" + c[0] + "&start=" + anoIni + "&end=" + anoFim + "&format=JSON";
  }

  function anoDe(t) { return typeof t === "string" && RE_ANO.test(t.slice(0, 4)) ? Number(t.slice(0, 4)) : null; }

  /* Médias de um mês nos anos em que os sete parâmetros têm valor, ou null. */
  function mesPower(series, anos, mes, preenchimento) {
    var somas = series.map(function () { return 0; }), n = 0;
    anos.forEach(function (ano) {
      var k = ano + (mes < 10 ? "0" : "") + mes;
      var valores = series.map(function (s) { return tem(s, k) ? s[k] : null; });
      if (valores.every(function (v) { return finito(v) && v !== preenchimento; })) {
        valores.forEach(function (v, i) { somas[i] += v; });
        n++;
      }
    });
    if (n === 0) return null;
    var m = { mes: mes, anos: n };
    CAMPOS_POWER.forEach(function (campo, i) { m[campo] = somas[i] / n; });
    m.chuva_mm = m.chuva_mm_dia * DIAS_MES[mes - 1];
    return m;
  }

  function climaPower(resposta) {
    var props = objeto(resposta) ? resposta.properties : null, param = objeto(props) ? props.parameter : null;
    if (!objeto(param)) return { situacao: "falha", motivo: "resposta da POWER inválida" };
    var series = PARAMETROS_POWER.map(function (p) { return tem(param, p) ? param[p] : null; });
    if (series.some(function (s) { return !objeto(s); })) return { situacao: "falha", motivo: "resposta da POWER sem os parâmetros pedidos" };
    var cab = objeto(resposta.header) ? resposta.header : {}, preenchimento = finito(cab.fill_value) ? cab.fill_value : -999;
    var vistos = {};
    Object.keys(series[0]).forEach(function (k) { var m = RE_ANO_MES.exec(k); if (m) vistos[m[1]] = true; });
    var anos = Object.keys(vistos).map(Number).sort(function (a, b) { return a - b; });
    var geo = objeto(resposta.geometry) ? resposta.geometry : {}, coord = Array.isArray(geo.coordinates) ? geo.coordinates : [];
    function coordenada(i) { return coord.length > i && finito(coord[i]) ? coord[i] : null; }
    var meses = [];
    for (var mes = 1; mes <= 12; mes++) meses.push(mesPower(series, anos, mes, preenchimento));
    return { situacao: "ok", lat: coordenada(1), lon: coordenada(0), altitude_m: coordenada(2), inicio: anoDe(cab.start),
      fim: anoDe(cab.end), meses: meses };
  }

  /* Distância de grande círculo (haversine), em km. */
  function grandeCirculo(lat1, lon1, lat2, lon2, raio) {
    var r = Math.PI / 180, a = Math.sin((lat2 - lat1) * r / 2), b = Math.sin((lon2 - lon1) * r / 2);
    return 2 * raio * Math.asin(Math.sqrt(a * a + Math.cos(lat1 * r) * Math.cos(lat2 * r) * b * b));
  }

  /* Vento, umidade mínima e fator do mês i: média das estações mais próximas com dado naquele mês, com peso 1/(d + d0)^expoente.
   * null quando nem a mais próxima está dentro da distância máxima. `perto` vem em ordem de distância. */
  function mesDasEstacoes(perto, i, q) {
    var v = perto.filter(function (e) { return e.fator[i] !== null; }).slice(0, q.vizinhas);
    if (!v.length || v[0].distancia_km > q.distancia_maxima_km) return null;
    var pesos = v.map(function (e) {
      var w = 1;
      for (var k = 0; k < q.expoente; k++) w /= e.distancia_km + q.d0_km;
      return w;
    }), total = somar(pesos);
    function media(campo) { return somar(v.map(function (e, k) { return pesos[k] * e[campo][i]; })) / total; }
    v.forEach(function (e, k) { e.peso += pesos[k] / total; e.meses++; });
    return { mes: i + 1, fator: media("fator"), u2: media("u2"), rhmin: media("rhmin"), estacoes: v.length, distancia_km: v[0].distancia_km };
  }

  /* C6a (docs/AGUA_SOLO_ESPEC.md): o que as estações do INMET mais próximas do ponto corrigem na ET0 da POWER, mês a mês.
   * tab = dados/ajuste_et0.json. */
  function ajusteInmet(lat, lon, tab) {
    latitude(lat);
    longitude(lon);
    if (!objeto(tab) || !objeto(tab.metodo) || !Array.isArray(tab.estacoes) || !tab.estacoes.length) erro(ERRO_AJUSTE);
    var q = tab.metodo, meses = [], perto = tab.estacoes.map(function (e) {
      return { codigo: e[0], nome: e[1], uf: e[2], distancia_km: grandeCirculo(lat, lon, e[3], e[4], q.raio_terra_km), fator: e[7], u2: e[8],
        rhmin: e[9], peso: 0, meses: 0 };
    }).sort(function (a, b) { return a.distancia_km - b.distancia_km || (a.codigo < b.codigo ? -1 : 1); });
    for (var i = 0; i < 12; i++) meses.push(mesDasEstacoes(perto, i, q));
    var n = meses.filter(function (m) { return m !== null; }).length, T = tab.textos;
    var usadas = perto.filter(function (e) { return e.meses > 0; }).map(function (e) {
      return { codigo: e.codigo, nome: e.nome, uf: e.uf, distancia_km: e.distancia_km, peso: e.peso / n, meses: e.meses };
    });
    var regioes = tab.validacao.regioes, regiao = !n ? null : Object.keys(regioes).filter(function (r) {
      return regioes[r].ufs.indexOf(usadas[0].uf) >= 0;
    })[0];
    return { situacao: n === 12 ? "ok" : n ? "parcial" : "sem_estacao",
      aviso: n === 12 ? T.corrigida : n ? T.corrigida + " " + T.parcial : T.sem_estacao,
      versao: tab.versao, anos: tab.anos.slice(), regiao: regiao, meses: meses, estacoes: usadas };
  }

  function tmediaMes(m) { return objeto(m) && finito(m.tmax) && finito(m.tmin) ? (m.tmax + m.tmin) / 2 : null; }

  /* ET0 do mês i (0 a 11) no dia 15, com o G dos meses vizinhos: Eq. 6 com o vento das estações, vezes o fator do mês (aj), ou só com
   * a POWER, que sai sempre em et0_nasa. Um mês que o FAO-56 recusa sai com ET0 nula. */
  function et0DoMes(meses, i, lat, altitude, aj) {
    var m = meses[i], alertas = [], g, et0 = null, nasa = null, vento = finito(m.u2) ? m.u2 : null;
    var tAnt = tmediaMes(meses[(i + 11) % 12]), t = tmediaMes(m);
    if (tAnt === null) { g = 0; alertas.push("G = 0: falta o mês anterior."); }
    else if (t === null) g = null;
    else g = gMensal(tAnt, t, tmediaMes(meses[(i + 1) % 12]));
    try {
      var clima = { tmax: m.tmax, tmin: m.tmin, tdew: m.tdew, u2: m.u2, rs: m.rs, lat: lat, dia_ano: DIAS_15[i],
        altitude: altitude, pressao_kpa: m.ps, g: g }, r = et0Fao56(clima);
      nasa = et0 = r.et0;
      if (aj) {
        clima.u2 = aj.u2;
        r = et0Fao56(clima);
        et0 = r.et0 * aj.fator;
      }
      alertas = alertas.concat(r.alertas);
    } catch (e) {
      alertas.push(e.message);
    }
    return { mes: i + 1, et0_mm_dia: et0, et0_mm: et0 === null ? null : et0 * DIAS_MES[i], et0_nasa_mm_dia: nasa,
      et0_nasa_mm: nasa === null ? null : nasa * DIAS_MES[i], fator: aj ? aj.fator : null, u2: aj ? aj.u2 : vento, u2_nasa: vento,
      tmed: t, tmin: finito(m.tmin) ? m.tmin : null, chuva_mm: finito(m.chuva_mm) ? m.chuva_mm : null, alertas: alertas };
  }

  /* Soma dos 12 meses, ou null se faltar algum. */
  function total12(valores) { return valores.every(function (v) { return finito(v); }) ? somar(valores) : null; }

  /* ajuste = saída de ajusteInmet no ponto; sem ele, a ET0 é a da POWER. */
  function et0Mensal(clima, ajuste) {
    var meses = objeto(clima) && clima.situacao === "ok" ? clima.meses : null;
    if (!Array.isArray(meses) || meses.length !== 12 || meses.some(function (m) { return m !== null && !objeto(m); })) erro(ERRO_CLIMA);
    var lat = latitude(clima.lat);
    function num(k) { return finito(clima[k]) ? clima[k] : null; }
    var lista = meses.map(function (m, i) { return m === null ? null : et0DoMes(meses, i, lat, num("altitude_m"), ajuste ? ajuste.meses[i] : null); });
    function total(k) { return total12(lista.map(function (m) { return m ? m[k] : null; })); }
    return { situacao: "ok", lat: lat, lon: num("lon"), altitude_m: num("altitude_m"), inicio: num("inicio"), fim: num("fim"),
      meses: lista, total_et0_mm: total("et0_mm"), total_et0_nasa_mm: total("et0_nasa_mm"), total_chuva_mm: total("chuva_mm"),
      aviso: ajuste ? ajuste.aviso : AVISO_POWER };
  }

  // --------------------------------------------------------------- 10.3 SoilGrids --
  var PROFUNDIDADES_SOILGRIDS = ["0-5cm", "5-15cm", "15-30cm", "30-60cm", "60-100cm", "100-200cm"];
  var NOTA_SOILGRIDS = "Estimativa do mapa global SoilGrids (ISRIC, 250 m), não análise de laboratório. A classe de AD do ZARC " +
    "continua vindo da granulometria (seção 4.5).";

  function urlSoilgridsAgua(lat, lon) {
    var c = coordenadas(lat, lon);
    return URL_SOILGRIDS + "?lon=" + c[1] + "&lat=" + c[0] + "&property=wv0033&property=wv1500" +
      PROFUNDIDADES_SOILGRIDS.map(function (p) { return "&depth=" + p; }).join("") + "&value=mean";
  }

  /* Faixas e valores (% do volume) da propriedade, ou null sem d_factor válido. Vale a primeira de cada faixa. */
  function propriedadeSoilgrids(camadas, nome) {
    var camada = null;
    for (var i = 0; i < camadas.length && camada === null; i++) {
      if (objeto(camadas[i]) && camadas[i].name === nome) camada = camadas[i];
    }
    var um = camada !== null ? camada.unit_measure : null, fator = objeto(um) ? um.d_factor : null;
    if (!finito(fator) || fator <= 0) return null;
    var faixas = [], valores = {};
    (Array.isArray(camada.depths) ? camada.depths : []).forEach(function (d) {
      var faixa = objeto(d) ? d.range : null;
      var topo = objeto(faixa) ? faixa.top_depth : null, base = objeto(faixa) ? faixa.bottom_depth : null;
      var chave = topo + "|" + base;
      if (finito(topo) && finito(base) && topo >= 0 && topo < base && !tem(valores, chave)) {
        var media = objeto(d.values) ? d.values.mean : null;
        valores[chave] = finito(media) ? media / fator : null;
        faixas.push([topo, base]);
      }
    });
    return { faixas: faixas, valores: valores };
  }

  /* Camadas até prof (a última cortada), o total em mm e o motivo de não haver total. */
  function somarCamadas(v33, v1500, prof) {
    var camadas = [], motivo = null, fim = 0;
    var faixas = v33.faixas.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    for (var i = 0; i < faixas.length; i++) {
      var topo = faixas[i][0], base = faixas[i][1];
      if (topo >= prof) break;
      if (motivo === null && topo !== fim) motivo = "as camadas da resposta não são contínuas";
      var chave = topo + "|" + base, ate = Math.min(base, prof), t33 = v33.valores[chave];
      var t1500 = tem(v1500.valores, chave) ? v1500.valores[chave] : null;
      var ad = t33 !== null && t1500 !== null ? (t33 - t1500) / 10 : null;
      if (ad === null && motivo === null) motivo = "camada " + fmt(topo, 1) + "-" + fmt(base, 1) + " cm sem valor";
      camadas.push({ de: topo, ate: ate, espessura_cm: ate - topo, theta33: t33, theta1500: t1500, ad_mm_cm: ad,
        ad_mm: ad === null ? null : ad * (ate - topo) });
      fim = base;
    }
    if (motivo === null && fim < prof) motivo = "a resposta não chega a " + fmt(prof, 1) + " cm";
    return { camadas: camadas, total: motivo === null ? somar(camadas.map(function (c) { return c.ad_mm; })) : null, motivo: motivo };
  }

  function aguaSoilgrids(resposta, profCm) {
    var prof = vazio(profCm) ? 100 : profCm;
    if (!finito(prof) || prof <= 0 || prof > 200) erro("profundidade (cm): use um valor acima de 0 e até 200");
    var props = objeto(resposta) ? resposta.properties : null, lista = objeto(props) ? props.layers : null;
    if (!Array.isArray(lista)) return { situacao: "falha", motivo: "resposta do SoilGrids inválida" };
    var nomes = lista.filter(objeto).map(function (c) { return c.name; });
    if (nomes.indexOf("wv0033") < 0 || nomes.indexOf("wv1500") < 0) {
      return { situacao: "falha", motivo: "resposta do SoilGrids sem wv0033 e wv1500" };
    }
    var v33 = propriedadeSoilgrids(lista, "wv0033"), v1500 = propriedadeSoilgrids(lista, "wv1500");
    if (v33 === null || v1500 === null) return { situacao: "falha", motivo: "resposta do SoilGrids sem d_factor" };
    var r = somarCamadas(v33, v1500, prof);
    return { situacao: "ok", prof_cm: prof, camadas: r.camadas, total_mm: r.total, motivo: r.motivo, nota: NOTA_SOILGRIDS };
  }

  // --------------------------------------------------------------- 10.4 IBGE, PAM --
  var VARIAVEIS_PAM = [["8331", "area_plantada_ha"], ["216", "area_colhida_ha"], ["214", "producao_t"],
    ["112", "rendimento_kg_ha"], ["215", "valor_mil_reais"]];
  var CAMPO_PAM = {};
  VARIAVEIS_PAM.forEach(function (v) { CAMPO_PAM[v[0]] = v[1]; });
  var SINAIS_IBGE = { "..": "não se aplica", "...": "indisponível", X: "sigilo" };
  var NOTA_PAM = "Médias do município na Produção Agrícola Municipal (IBGE): não são a produtividade do imóvel nem substituem " +
    "o histórico do produtor.";
  var ERRO_PRODUTOS = "produtos da PAM: use uma lista de 1 a 10 códigos da classificação 782";

  function produtoPam(v) {
    if (inteiroExato(v) && v >= 0 && v <= 999999) return String(v);
    if (RE_PRODUTO.test(texto(v))) return String(Number(texto(v)));
    return erro(ERRO_PRODUTOS);
  }

  function urlPam(cod, produtos, anos) {
    var c = codigoIbge(cod), codigos = [];
    if (!Array.isArray(produtos) || produtos.length < 1 || produtos.length > 10) erro(ERRO_PRODUTOS);
    produtos.forEach(function (p) { var k = produtoPam(p); if (codigos.indexOf(k) < 0) codigos.push(k); });
    if (!inteiroExato(anos) || anos < 1 || anos > 10) erro("anos da PAM: informe um número inteiro de 1 a 10");
    return URL_PAM + anos + "/variaveis/" + VARIAVEIS_PAM.map(function (v) { return v[0]; }).join("|") + "?localidades=N6[" + c +
      "]&classificacao=782[" + codigos.join(",") + "]";
  }

  /* [código, nome] do produto de um resultado, ou null se o resultado não tiver a forma da API. */
  function categoriaPam(res) {
    if (!objeto(res) || !Array.isArray(res.classificacoes) || !Array.isArray(res.series)) return null;
    for (var i = 0; i < res.classificacoes.length; i++) {
      var c = res.classificacoes[i], cat = objeto(c) ? c.categoria : null;
      if (objeto(cat) && Object.keys(cat).length === 1) {
        var codigo = Object.keys(cat)[0];
        return [codigo, typeof cat[codigo] === "string" ? cat[codigo] : codigo];
      }
    }
    return null;
  }

  function idVariavel(v) {
    if (typeof v === "string") return v.trim();
    return inteiroExato(v) ? String(v) : null;
  }

  function serieValida(s) { return objeto(s) && objeto(s.serie); }

  /* [campo, produto, nome, localidade, série] de cada série das variáveis conhecidas, ou null se a estrutura não for a da
     API. */
  function seriesPam(resposta) {
    if (!Array.isArray(resposta)) return null;
    var lista = [];
    for (var i = 0; i < resposta.length; i++) {
      var v = resposta[i];
      if (!objeto(v) || !Array.isArray(v.resultados)) return null;
      var id = idVariavel(v.id), campo = id !== null && tem(CAMPO_PAM, id) ? CAMPO_PAM[id] : null;
      for (var j = 0; j < v.resultados.length; j++) {
        var res = v.resultados[j], cat = categoriaPam(res);
        if (cat === null || !res.series.every(serieValida)) return null;
        for (var k = 0; k < res.series.length && campo !== null; k++) {
          lista.push([campo, cat[0], cat[1], res.series[k].localidade, res.series[k].serie]);
        }
      }
    }
    return lista;
  }

  /* [valor, motivo da ausência] de um valor da PAM, com os sinais do IBGE. */
  function valorPam(v) {
    if (finito(v)) return [v, null];
    var t = texto(v);
    if (t === "-") return [0, null];
    if (tem(SINAIS_IBGE, t)) return [null, SINAIS_IBGE[t]];
    if (RE_DECIMAL.test(t)) return [Number(t), null];
    return [null, "valor não reconhecido"];
  }

  /* Mínimo, média, máximo e CV (desvio padrão amostral) dos anos com rendimento acima de zero. */
  function rendimentoPam(valores) {
    var serie = Object.keys(valores).map(function (a) { return valores[a].rendimento_kg_ha; })
      .filter(function (x) { return finito(x) && x > 0; });
    if (!serie.length) return null;
    var n = serie.length, media = somar(serie) / n;
    var cv = n > 1 ? Math.sqrt(somar(serie.map(function (x) { return (x - media) * (x - media); })) / (n - 1)) / media * 100 : null;
    return { anos: n, min: Math.min.apply(null, serie), media: media, max: Math.max.apply(null, serie), cv_pct: cv };
  }

  function produtoSaida(p, anos) {
    var valores = {};
    anos.forEach(function (a) {
      valores[a] = {};
      VARIAVEIS_PAM.forEach(function (v) {
        valores[a][v[1]] = tem(p.valores, a) && tem(p.valores[a], v[1]) ? p.valores[a][v[1]] : null;
      });
    });
    return { codigo: p.codigo, nome: p.nome, valores: valores, ausentes: p.ausentes, rendimento: rendimentoPam(valores),
      anos_sem_colheita: anos.filter(function (a) {
        var v = valores[a];
        return finito(v.area_plantada_ha) && v.area_plantada_ha > 0 && v.area_colhida_ha === 0;
      }) };
  }

  function lerPam(resposta) {
    var series = seriesPam(resposta);
    if (series === null) return { situacao: "falha", motivo: "resposta da PAM inválida" };
    var loc = series.length && objeto(series[0][3]) ? series[0][3] : {};
    var produtos = [], porCodigo = Object.create(null), vistos = {};
    series.forEach(function (x) {
      var campo = x[0], codigo = x[1], serie = x[4];
      if (!(codigo in porCodigo)) {
        porCodigo[codigo] = { codigo: codigo, nome: x[2], valores: {}, ausentes: [] };
        produtos.push(porCodigo[codigo]);
      }
      var p = porCodigo[codigo];
      Object.keys(serie).filter(function (k) { return RE_ANO.test(k); }).sort().forEach(function (ano) {
        var r = valorPam(serie[ano]);
        vistos[ano] = true;
        if (!tem(p.valores, ano)) p.valores[ano] = {};
        p.valores[ano][campo] = r[0];
        if (r[1]) {
          p.ausentes.push({ ano: ano, variavel: campo, simbolo: typeof serie[ano] === "string" ? serie[ano].trim() : null,
            motivo: r[1] });
        }
      });
    });
    var anos = Object.keys(vistos).sort();
    return { situacao: "ok", cod_ibge: typeof loc.id === "string" ? loc.id : null,
      municipio: typeof loc.nome === "string" ? loc.nome : null, anos: anos,
      produtos: produtos.map(function (p) { return produtoSaida(p, anos); }), nota: NOTA_PAM };
  }

  // ----------------------------------------------------------------- 10.5 BCB, SGS --
  var SERIES_SGS = {
    "432": { nome: "Meta Selic definida pelo Copom", unidade: "% a.a." },
    "433": { nome: "IPCA, variação mensal", unidade: "%" },
    "13522": { nome: "IPCA acumulado em 12 meses", unidade: "%" },
    "20770": { nome: "Juros médios do crédito rural a pessoas físicas com taxas reguladas", unidade: "% a.a." }
  };

  function serieSgs(serie) {
    var k = typeof serie === "string" ? serie.trim() : inteiroExato(serie) ? String(serie) : null;
    if (k === null || !tem(SERIES_SGS, k)) erro("série do SGS: use 432, 433, 13522 ou 20770");
    return k;
  }

  function urlSgs(serie, inicio, fim) {
    var k = serieSgs(serie);
    dataISO(inicio, "data inicial");
    dataISO(fim, "data final");
    if (inicio > fim || (Number(inicio.slice(0, 4)) + 10) + inicio.slice(4) < fim) {
      erro("período do SGS: a data inicial não pode passar da final, e o intervalo tem no máximo 10 anos");
    }
    return URL_SGS + k + "/dados?formato=json&dataInicial=" + dataBR(inicio) + "&dataFinal=" + dataBR(fim);
  }

  /* [data ISO, valor] de um item da série, ou null se não se lê. */
  function itemSgs(item) {
    if (!objeto(item)) return null;
    var m = RE_DATA_BR.exec(texto(item.data)), iso = m ? m[3] + "-" + m[2] + "-" + m[1] : "", v = item.valor;
    if (typeof v === "string") v = RE_DECIMAL.test(v.trim()) ? Number(v.trim()) : null;
    else if (!finito(v)) v = null;
    return dataValida(iso) && v !== null ? [iso, v] : null;
  }

  function lerSgs(resposta, hoje) {
    dataISO(hoje, "data de hoje");
    if (!Array.isArray(resposta)) return { situacao: "falha", motivo: "resposta do SGS inválida" };
    var valores = [], futuros = 0;
    for (var i = 0; i < resposta.length; i++) {
      var par = itemSgs(resposta[i]);
      if (par === null) return { situacao: "falha", motivo: "item " + (i + 1) + " da série sem data ou valor legível" };
      if (par[0] > hoje) futuros++;
      else valores.push({ data: par[0], valor: par[1] });
    }
    valores.sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
    return { situacao: "ok", valores: valores, ultimo: valores.length ? valores[valores.length - 1] : null, futuros: futuros };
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
    et0Fao56: et0Fao56, zarcJanela: zarcJanela, pressaoVapor: pressaoVapor,
    PARAMETROS_POWER: PARAMETROS_POWER, DIAS_MES: DIAS_MES, AVISO_POWER: AVISO_POWER, VARIAVEIS_PAM: VARIAVEIS_PAM, SERIES_SGS: SERIES_SGS, urlListaMma: urlListaMma,
    lerListaMma: lerListaMma, urlPowerMensal: urlPowerMensal, climaPower: climaPower, ajusteInmet: ajusteInmet, et0Mensal: et0Mensal,
    urlSoilgridsAgua: urlSoilgridsAgua, aguaSoilgrids: aguaSoilgrids, urlPam: urlPam, lerPam: lerPam, urlSgs: urlSgs, lerSgs: lerSgs
  };
});
