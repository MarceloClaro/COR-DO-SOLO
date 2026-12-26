/*
 * GeoMaker Solo – água no solo, evaporação, irrigação e salinidade (docs/AGUA_SOLO_ESPEC.md, versão 1.8.0).
 *
 * Lê a série diária e as normais da NASA POWER gravadas na revisão aprovada da consulta meteorológica e confere o
 * produto: ponto, janela, unidades, lacunas e procedência. Calcula, para o solo, o clima e a cultura da análise:
 * - a ET0 diária (FAO-56);
 * - o balanço hídrico em faixa das duas zonas de raízes e a decisão de irrigar;
 * - o manejo por balanço e o plano mensal com a chuva de ano seco;
 * - a evaporação do solo exposto;
 * - a emenda MERRA-2/GEOS-IT da reanálise e a concordância com a umidade da reanálise;
 * - o contexto climático e a salinidade (FAO-29 e SiBCS).
 *
 * O teor de água inicial não foi medido. Por isso o balanço acompanha a faixa de todos os estados possíveis e só
 * decide quando a faixa inteira fica do mesmo lado da RAW. Dado ausente não é zero, e cultura sem linha na fonte fica
 * sem parâmetro.
 *
 * Espelho de geomaker_solo/agua.py, com teste de paridade. Funções puras: as tabelas (dados/agua.json) entram por
 * parâmetro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./agro.js"), require("./estatistica.js"));
  else raiz.GeoAgua = fabrica(raiz.GeoAgro, raiz.GeoEstatistica);
})(typeof self !== "undefined" ? self : this, function (Agro, Est) {
  "use strict";

  var PARAMETROS = ["PRECTOTCORR", "T2M_MAX", "T2M_MIN", "T2MDEW", "RH2M", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "GWETTOP",
    "GWETROOT", "GWETPROF", "EVLAND"];
  var NOMES_PARAMETROS = { PRECTOTCORR: "Chuva", T2M_MAX: "Temperatura máxima", T2M_MIN: "Temperatura mínima", T2MDEW: "Ponto de orvalho",
    RH2M: "Umidade relativa do ar", WS2M: "Vento a 2 m", ALLSKY_SFC_SW_DWN: "Radiação solar", PS: "Pressão do ar", GWETTOP: "Umidade da superfície do solo",
    GWETROOT: "Umidade do solo na zona das raízes", GWETPROF: "Umidade do perfil do solo", EVLAND: "Evapotranspiração da reanálise",
    T2M_MAX_AVG: "Média das temperaturas máximas", T2M_MIN_AVG: "Média das temperaturas mínimas" };
  // Unidades da resposta da POWER (docs/AGUA_SOLO_FONTES.md, seções 1 e 2).
  var UNIDADES_DIARIO = { PRECTOTCORR: "mm/day", T2M_MAX: "C", T2M_MIN: "C", T2MDEW: "C", RH2M: "%", WS2M: "m/s",
    ALLSKY_SFC_SW_DWN: "MJ/m^2/day", PS: "kPa", GWETTOP: "1", GWETROOT: "1", GWETPROF: "1", EVLAND: "mm/day" };
  var UNIDADES_NORMAIS = { T2M_MAX_AVG: "C", T2M_MIN_AVG: "C", T2MDEW: "C", WS2M: "m/s", ALLSKY_SFC_SW_DWN: "MJ/m^2/day",
    PS: "kPa", PRECTOTCORR: "mm/day" };
  var GWET = ["GWETTOP", "GWETROOT", "GWETPROF"];
  var NAO_NEGATIVOS = ["PRECTOTCORR", "WS2M", "ALLSKY_SFC_SW_DWN"];
  var ENTRADAS_ET0 = [["T2M_MAX", "tmax"], ["T2M_MIN", "tmin"], ["T2MDEW", "tdew"], ["WS2M", "u2"], ["ALLSKY_SFC_SW_DWN", "rs"],
    ["PS", "pressao_kpa"]];
  var FASES = ["inicial", "intermediaria", "final"];
  var CHAVE_KC = { inicial: "ini", intermediaria: "mid", final: "end" };
  var URL_DIARIA = "https://power.larc.nasa.gov/api/temporal/daily/point";
  var PREFIXO_POWER = "https://power.larc.nasa.gov/";
  var NOME = "Água no solo (NASA POWER)";
  var AVISO_GEOSIT = "Parte da série é de baixa latência (GEOS-IT); a NASA substitui esses dias por dados de qualidade " +
    "climática em 2 a 3 meses.";
  // A janela tem 120 dias e as normais, 25 anos (regras P2 e P3).
  var DIAS_SERIE = 120, ANOS_NORMAIS = 25, TOLERANCIA_PONTO = 0.01, FOLGA = 1e-9, DIA_MS = 86400000, MS_POR_GRAU = 240000;
  var MAX_LISTA = 5;
  var RE_INSTANTE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(?:Z|([+-])(\d{2}):(\d{2}))$/;
  var RE_DIA = /^(\d{4})(\d{2})(\d{2})$/, RE_MES = /^(\d{4})(\d{2})$/;

  // ------------------------------------------------------------------- utilidades --
  function erro(msg) { throw new Error(msg); }
  function tem(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function finito(x) { return typeof x === "number" && isFinite(x); }
  function vazio(x) { return x === undefined || x === null; }
  function objeto(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
  function nulo(x) { return x === undefined ? null : x; }
  function copia(x) { return x === undefined ? null : JSON.parse(JSON.stringify(x)); }
  function somar(v) { var s = 0; for (var i = 0; i < v.length; i++) s += v[i]; return s; }
  function media(v) { return v.length ? somar(v) / v.length : null; }
  function maximo(v) { var m = v[0]; for (var i = 1; i < v.length; i++) if (v[i] > m) m = v[i]; return m; }
  function minimo(v) { var m = v[0]; for (var i = 1; i < v.length; i++) if (v[i] < m) m = v[i]; return m; }
  function limitar(x, a, b) { return Math.min(Math.max(x, a), b); }
  function validos(v) { return v.filter(finito); }
  /* Ponto médio de uma faixa da fonte ([mín., máx.]); um número fica como está. */
  function medio(x) { return Array.isArray(x) ? (x[0] + x[1]) / 2 : x; }
  function dois(n) { return (n < 10 ? "0" : "") + n; }
  function dataBR(iso) { return Agro.dataValida(iso) ? iso.slice(8, 10) + "/" + iso.slice(5, 7) + "/" + iso.slice(0, 4) : "—"; }
  function diaUTC(iso) { return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))); }
  function dataDe(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function somarDias(iso, n) { return dataDe(diaUTC(iso) + n * DIA_MS); }
  function diaDoAno(iso) { return (diaUTC(iso) - Date.UTC(Number(iso.slice(0, 4)), 0, 1)) / DIA_MS + 1; }
  function diasNoMes(ano, mes) { return new Date(Date.UTC(ano, mes, 0)).getUTCDate(); }
  function listaCurta(v, n) { return v.slice(0, n).join(", ") + (v.length > n ? " e mais " + (v.length - n) : ""); }
  function lista(x) { return Array.isArray(x) ? x : []; }

  function latitude(lat) {
    if (!finito(lat) || lat < -90 || lat > 90) erro("latitude: informe um valor de -90 a 90");
    return lat;
  }
  function longitude(lon) {
    if (!finito(lon) || lon < -180 || lon > 180) erro("longitude: informe um valor de -180 a 180");
    return lon;
  }

  /* Milissegundos UTC de um instante ISO com fuso (Z ou ±hh:mm). */
  function instante(T) {
    var m = typeof T === "string" ? RE_INSTANTE.exec(T) : null;
    if (m && Agro.dataValida(T.slice(0, 10)) && Number(m[4]) <= 23 && Number(m[5]) <= 59 &&
        (m[6] === undefined || Number(m[6]) <= 59) && (m[8] === undefined || (Number(m[9]) <= 23 && Number(m[10]) <= 59))) {
      var ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]),
        m[6] === undefined ? 0 : Number(m[6]), m[7] === undefined ? 0 : Number((m[7] + "00").slice(0, 3)));
      if (m[8] !== undefined) ms -= (m[8] === "-" ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10])) * 60000;
      return ms;
    }
    return erro("instante inválido: use AAAA-MM-DDThh:mm, com segundos opcionais e o fuso (Z ou ±hh:mm)");
  }
  function instanteOuNulo(T) { try { return instante(T); } catch (e) { return null; } }

  // ------------------------------------------------------------ Parte B: consultas --
  /* P2: o último dia é o dia solar local anterior a T; o dia solar é a data UTC de T + lon/15 h. */
  function janelaDiaria(T, lon) {
    var t = instante(T);
    longitude(lon);
    var solar = dataDe(Math.floor((t + lon * MS_POR_GRAU) / DIA_MS) * DIA_MS), fim = somarDias(solar, -1);
    return { inicio: somarDias(fim, 1 - DIAS_SERIE), fim: fim, dias: DIAS_SERIE, dia_solar: solar };
  }

  /* P3: de (ano do dia solar − 25) a (ano do dia solar − 1). */
  function anosNormais(T, lon) {
    var ano = Number(janelaDiaria(T, lon).dia_solar.slice(0, 4));
    return { inicio: ano - ANOS_NORMAIS, fim: ano - 1 };
  }

  function urlPowerDiario(lat, lon, j) {
    latitude(lat);
    longitude(lon);
    if (!objeto(j) || !Agro.dataValida(j.inicio) || !Agro.dataValida(j.fim) || j.inicio > j.fim) erro("janela da série diária inválida");
    return URL_DIARIA + "?parameters=" + PARAMETROS.join(",") + "&community=AG&longitude=" + lon.toFixed(4) + "&latitude=" +
      lat.toFixed(4) + "&start=" + j.inicio.replace(/-/g, "") + "&end=" + j.fim.replace(/-/g, "") + "&format=JSON&time-standard=LST";
  }

  function urlNormais(lat, lon, T) {
    var j = janelaDiaria(T, lon), ano = Number(j.dia_solar.slice(0, 4));
    return Agro.urlPowerMensal(lat, lon, ano - ANOS_NORMAIS, ano - 1, j.dia_solar);
  }

  // ------------------------------------------------------------ Parte B: leitura --
  function lerJson(resposta) {
    if (typeof resposta !== "string") return resposta;
    try { return JSON.parse(resposta); } catch (e) { return erro("resposta da POWER inválida: o texto não é JSON"); }
  }

  /* Metadados comuns das respostas da POWER: preenchimento, versão, fontes, padrão de tempo e ponto. */
  function cabecalho(r) {
    var cab = objeto(r.header) ? r.header : {}, api = objeto(cab.api) ? cab.api : {};
    var geo = objeto(r.geometry) ? r.geometry : {}, c = Array.isArray(geo.coordinates) ? geo.coordinates : [];
    return {
      fill: finito(cab.fill_value) ? cab.fill_value : -999,
      versao_api: typeof api.version === "string" && api.version ? api.version : null,
      fontes_dados: Array.isArray(cab.sources) ? cab.sources.filter(function (s) { return typeof s === "string"; }) : [],
      time_standard: typeof cab.time_standard === "string" ? cab.time_standard : null,
      ponto_fonte: { lat: finito(c[1]) ? c[1] : null, lon: finito(c[0]) ? c[0] : null, alt: finito(c[2]) ? c[2] : null }
    };
  }

  function unidade(r, k) {
    var par = objeto(r.parameters) ? r.parameters : {};
    return objeto(par[k]) && typeof par[k].units === "string" ? par[k].units : null;
  }

  /* P4: série compacta; −999 vira null. Resposta malformada ou parâmetro ausente lança erro. */
  function lerPowerDiario(resposta) {
    var r = lerJson(resposta), props = objeto(r) ? r.properties : null, par = objeto(props) ? props.parameter : null;
    if (!objeto(par)) erro("resposta da POWER inválida: sem properties.parameter");
    PARAMETROS.forEach(function (k) { if (!objeto(par[k])) erro("parâmetro ausente na resposta da POWER: " + k); });
    var cab = cabecalho(r), chaves = Object.keys(par.PRECTOTCORR).sort(), datas = [];
    if (!chaves.length) erro("série da POWER sem datas");
    chaves.forEach(function (k, i) {
      var m = RE_DIA.exec(k), iso = m ? m[1] + "-" + m[2] + "-" + m[3] : "";
      if (!Agro.dataValida(iso) || (i > 0 && somarDias(datas[i - 1], 1) !== iso)) {
        erro("datas da série da POWER com falha ou fora de ordem (" + k + ")");
      }
      datas.push(iso);
    });
    var valores = {}, unidades = {};
    PARAMETROS.forEach(function (p) {
      var s = par[p];
      if (Object.keys(s).length !== chaves.length) erro("datas da série da POWER diferentes entre os parâmetros: " + p);
      valores[p] = chaves.map(function (k) {
        if (!tem(s, k)) erro("datas da série da POWER diferentes entre os parâmetros: " + p);
        if (!finito(s[k])) erro("valor inválido na série da POWER: " + p + " em " + k);
        return s[k] === cab.fill ? null : s[k];
      });
      unidades[p] = unidade(r, p);
    });
    return { versao_api: cab.versao_api, fontes_dados: cab.fontes_dados, time_standard: cab.time_standard,
      ponto_fonte: cab.ponto_fonte, unidades: unidades, inicio: datas[0], fim: datas[datas.length - 1], datas: datas, valores: valores };
  }

  /* Normais mensais (GeoAgro.climaPower) e a chuva de cada ano e mês, em mm, com os dias reais do mês (C12). */
  function lerNormais(resposta) {
    var r = lerJson(resposta), c = Agro.climaPower(r);
    if (c.situacao !== "ok") erro("normais da POWER: " + c.motivo);
    var cab = cabecalho(r), chuva = r.properties.parameter.PRECTOTCORR, vistos = {};
    Object.keys(chuva).forEach(function (k) {
      var m = RE_MES.exec(k);
      if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) vistos[m[1]] = true;
    });
    var anos = Object.keys(vistos).sort();
    if (!anos.length) erro("normais da POWER sem anos");
    var chuvaAnos = {};
    anos.forEach(function (a) {
      var meses = [];
      for (var mes = 1; mes <= 12; mes++) {
        var k = a + dois(mes), v = tem(chuva, k) ? chuva[k] : null;
        meses.push(finito(v) && v !== cab.fill ? v * diasNoMes(Number(a), mes) : null);
      }
      chuvaAnos[a] = meses;
    });
    var unidades = {};
    Agro.PARAMETROS_POWER.forEach(function (p) { unidades[p] = unidade(r, p); });
    return { situacao: "ok", ano_inicio: Number(anos[0]), ano_fim: Number(anos[anos.length - 1]), lat: c.lat, lon: c.lon,
      altitude_m: c.altitude_m, inicio: c.inicio, fim: c.fim, meses: c.meses, chuva_anos: chuvaAnos,
      ponto_fonte: cab.ponto_fonte, unidades: unidades, versao_api: cab.versao_api, fontes_dados: cab.fontes_dados };
  }

  // ---------------------------------------------------------- Parte B: auditoria --
  function serieCompleta(d) {
    return Array.isArray(d.datas) && objeto(d.valores) && PARAMETROS.every(function (k) {
      return Array.isArray(d.valores[k]) && d.valores[k].length === d.datas.length;
    });
  }

  function textoPonto(p) {
    return objeto(p) && finito(p.lat) && finito(p.lon) ? Agro.fmt(p.lat, 4) + "; " + Agro.fmt(p.lon, 4) : "sem ponto";
  }

  /* Último ano das normais, pelo campo e pelas chaves da chuva por ano. */
  function anoFinal(n) {
    var anos = [];
    if (finito(n.ano_fim)) anos.push(n.ano_fim);
    if (objeto(n.chuva_anos)) Object.keys(n.chuva_anos).forEach(function (a) { if (/^\d{4}$/.test(a)) anos.push(Number(a)); });
    return anos.length ? maximo(anos) : null;
  }

  /* Nome em palavras, com a sigla da NASA entre parênteses, para quem lê a auditoria. */
  function nomeParametro(k) { return NOMES_PARAMETROS[k] + " (" + k + ")"; }

  function diferencasUnidade(unidades, esperadas, ordem) {
    var dif = [];
    ordem.forEach(function (k) {
      var u = objeto(unidades) ? nulo(unidades[k]) : null;
      if (u !== esperadas[k]) dif.push(nomeParametro(k) + " em " + (u === null ? "unidade não informada" : u) + " (esperada " + esperadas[k] + ")");
    });
    return dif;
  }

  /* P5: as cinco verificações da auditoria meteorológica, para o produto agua_solo. */
  function conferirProduto(p, c) {
    var L = [];
    function item(verificacao, resultado, mensagem) {
      L.push({ verificacao: verificacao, produto: "agua_solo", resultado: resultado, mensagem: mensagem });
    }
    if (!p) return L;
    if (p.estado === "indisponivel") {
      item("procedencia", "alerta", NOME + ": fonte indisponível (" + (p.motivo || "sem motivo") + ").");
      return L;
    }
    if (p.estado !== "ok") {
      item("procedencia", "bloqueio", NOME + ": estado do produto desconhecido.");
      return L;
    }
    var d = objeto(p.diario) ? p.diario : {}, n = objeto(p.normais) ? p.normais : {};
    var temC = objeto(c) && finito(c.lat) && finito(c.lon), partes = [["série diária", d], ["normais", n]];
    // localização
    partes.forEach(function (x) {
      var pf = objeto(x[1].ponto_fonte) ? x[1].ponto_fonte : {};
      var ok = temC && finito(pf.lat) && finito(pf.lon) && Math.abs(pf.lat - c.lat) <= TOLERANCIA_PONTO + FOLGA &&
        Math.abs(pf.lon - c.lon) <= TOLERANCIA_PONTO + FOLGA;
      item("localizacao", ok ? "ok" : "bloqueio", ok ? "A NASA POWER respondeu para o ponto da coleta (" + x[0] + ")." :
        "A NASA POWER respondeu para outro ponto (" + x[0] + ": " + textoPonto(pf) + "; coleta: " + (temC ? textoPonto(c) : "sem coordenadas") + ").");
    });
    // cronologia
    var coletaModo = p.modo !== "agora", tP = instanteOuNulo(p.T), tC = temC ? instanteOuNulo(c.data_hora_utc) : null;
    if (coletaModo) {
      var mesmo = tP !== null && tP === tC;
      item("cronologia", mesmo ? "ok" : "bloqueio", mesmo ? "O produto usou o instante da coleta." : "O produto usou outro instante de referência.");
    }
    var j = null;
    try { j = janelaDiaria(coletaModo ? (temC ? c.data_hora_utc : null) : p.T, temC ? c.lon : null); } catch (e) { j = null; }
    if (j === null) {
      item("cronologia", "bloqueio", "Sem instante ou longitude de referência válidos: a janela da série não pode ser conferida.");
    } else {
      var okJ = d.inicio === j.inicio && d.fim === j.fim && Array.isArray(d.datas) && d.datas.length === DIAS_SERIE &&
        d.datas[0] === j.inicio && d.datas[DIAS_SERIE - 1] === j.fim;
      item("cronologia", okJ ? "ok" : "bloqueio", okJ ? "A série diária vai de " + dataBR(j.inicio) + " a " + dataBR(j.fim) +
        ", até o dia solar anterior à coleta." : "A série diária (de " + dataBR(d.inicio) + " a " + dataBR(d.fim) +
        ") não é a janela de " + dataBR(j.inicio) + " a " + dataBR(j.fim) + ".");
      var ano = Number(j.dia_solar.slice(0, 4)), ultimo = anoFinal(n), okN = ultimo !== null && ultimo < ano;
      item("cronologia", okN ? "ok" : "bloqueio", okN ? "As normais terminam em " + ultimo + ", antes do ano da coleta." :
        "As normais " + (ultimo === null ? "não dizem o último ano" : "vão até " + ultimo) + ": nenhum ano a partir de " + ano + " pode entrar.");
      if (okN && (n.ano_inicio !== ano - ANOS_NORMAIS || n.ano_fim !== ano - 1)) {
        item("cronologia", "alerta", "As normais são de " + nulo(n.ano_inicio) + " a " + nulo(n.ano_fim) + ", não de " + (ano - ANOS_NORMAIS) +
          " a " + (ano - 1) + " (regra P3).");
      }
    }
    // unidade
    var difD = diferencasUnidade(d.unidades, UNIDADES_DIARIO, PARAMETROS);
    item("unidade", difD.length ? "bloqueio" : "ok", difD.length ? "Unidade fora da regra na série diária: " + difD.join("; ") + "." :
      "Unidades da série diária conferidas.");
    var lst = d.time_standard === "LST";
    item("unidade", lst ? "ok" : "bloqueio", lst ? "Série diária no dia solar local (LST)." :
      "Série diária fora do dia solar local (" + (d.time_standard || "padrão não informado") + ").");
    var difN = diferencasUnidade(n.unidades, UNIDADES_NORMAIS, Agro.PARAMETROS_POWER);
    item("unidade", difN.length ? "bloqueio" : "ok", difN.length ? "Unidade fora da regra nas normais: " + difN.join("; ") + "." :
      "Unidades das normais conferidas.");
    var completa = serieCompleta(d);
    if (completa) {
      var fora = [];
      NAO_NEGATIVOS.forEach(function (k) {
        if (d.valores[k].some(function (v) { return typeof v === "number" && v < 0; })) fora.push(nomeParametro(k) + " com valor negativo");
      });
      GWET.forEach(function (k) {
        if (d.valores[k].some(function (v) { return typeof v === "number" && (v < 0 || v > 1); })) fora.push(nomeParametro(k) + " fora de 0 a 1");
      });
      item("unidade", fora.length ? "bloqueio" : "ok", fora.length ? "Valores fisicamente impossíveis na série diária: " +
        fora.join("; ") + "." : "Valores da série diária dentro dos limites físicos.");
      // cobertura
      var comLacuna = 0;
      PARAMETROS.forEach(function (k) {
        var faltam = [];
        d.valores[k].forEach(function (v, i) { if (v === null) faltam.push(dataBR(d.datas[i])); });
        if (!faltam.length) return;
        comLacuna++;
        item("cobertura", "alerta", nomeParametro(k) + " sem valor em " + faltam.length + (faltam.length === 1 ? " dia: " : " dias: ") +
          listaCurta(faltam, MAX_LISTA) + ". O app não preenche lacunas.");
      });
      if (!comLacuna) item("cobertura", "ok", "Série diária sem lacunas nos " + PARAMETROS.length + " parâmetros.");
    }
    if (Array.isArray(d.fontes_dados) && d.fontes_dados.indexOf("GEOSIT") >= 0) item("cobertura", "alerta", AVISO_GEOSIT);
    if (objeto(n.chuva_anos)) {
      var anosSem = Object.keys(n.chuva_anos).sort().filter(function (a) {
        var v = n.chuva_anos[a];
        return !Array.isArray(v) || v.length !== 12 || v.some(function (x) { return x === null; });
      });
      if (anosSem.length) {
        item("cobertura", "alerta", "Normais sem a chuva de algum mês em " + anosSem.length + (anosSem.length === 1 ? " ano: " : " anos: ") +
          listaCurta(anosSem, MAX_LISTA) + ".");
      }
    }
    // procedência
    partes.forEach(function (x) {
      var o = x[1], falta = [];
      if (!(typeof o.url === "string" && o.url.indexOf(PREFIXO_POWER) === 0)) falta.push("endereço da consulta");
      if (!(typeof o.versao_api === "string" && o.versao_api)) falta.push("versão da API");
      if (!(Array.isArray(o.fontes_dados) && o.fontes_dados.length)) falta.push("fontes de dados");
      item("procedencia", falta.length ? "bloqueio" : "ok", falta.length ? NOME + ", " + x[0] + ": sem " + falta.join(", ") + "." :
        NOME + ", " + x[0] + ": endereço, versão da API e fontes de dados registrados.");
    });
    if (!completa) item("procedencia", "bloqueio", NOME + ", série diária: datas ou valores incompletos.");
    if (!(n.situacao === "ok" && Array.isArray(n.meses) && n.meses.length === 12 && objeto(n.chuva_anos))) {
      item("procedencia", "bloqueio", NOME + ", normais: meses ou chuva por ano incompletos.");
    }
    return L;
  }

  // ------------------------------------------------------------ Parte C: solo --
  /* C1: classe textural do USDA (AGUA_SOLO_FONTES, seção 7), com o nome da SBCS, o grupo e a linha da tabela de retenção de água. */
  function classeTextural(areia, silte, argila, TAB) {
    [[areia, "areia"], [silte, "silte"], [argila, "argila"]].forEach(function (x) {
      if (!finito(x[0]) || x[0] < 0 || x[0] > 100) erro(x[1] + ": informe um valor de 0 a 100%");
    });
    var soma = areia + silte + argila;
    if (Math.abs(soma - 100) > FOLGA) erro("areia, silte e argila precisam somar 100% (a soma é " + Agro.fmt(soma, 2) + "%)");
    var a = areia, s = silte, c = argila, usda;
    // a FOLGA evita que 6,6 + 1,5 × 5,6 = 14,999999999999998 passe por menor que 15
    if (s + 1.5 * c < 15 - FOLGA) usda = "Sand";
    else if (s + 2 * c < 30 - FOLGA) usda = "Loamy sand";
    else if (c >= 40) usda = a > 45 ? "Sandy clay" : s >= 40 ? "Silty clay" : "Clay";
    else if (c >= 35 && a > 45) usda = "Sandy clay";
    else if (c >= 27) usda = a <= 20 ? "Silty clay loam" : a <= 45 ? "Clay loam" : "Sandy clay loam";
    else if (c >= 20 && s < 28 && a > 45) usda = "Sandy clay loam";
    else if (s >= 80 && c < 12) usda = "Silt";
    else if (s >= 50) usda = "Silt loam";
    else if (c >= 7 && s >= 28 && a <= 52) usda = "Loam";
    else usda = "Sandy loam";
    var cl = TAB.classes_texturais[usda], t = TAB.retencao[cl.retencao];
    var sbcs = tem(cl, "argila_muito_argilosa") && c > cl.argila_muito_argilosa ? cl.sbcs_muito_argilosa : cl.sbcs;
    return { usda: usda, sbcs: sbcs, grupo: cl.grupo, retencao: { linha: cl.retencao, theta_cc: t.theta_cc.slice(), theta_pmp: t.theta_pmp.slice(),
      rew: t.rew.slice(), tew: t.tew.slice(), calculada: tem(t, "calculada") } };
  }

  function adZarc(t) {
    var r = Agro.zarcAD(t.areia, t.silte, t.argila);
    if (r.ad === null) erro(r.motivo);
    return r.ad;
  }

  var FRACOES = ["areia", "silte", "argila"];

  /* C2: AD do laboratório (g/kg somando 1000) ou da composição estimada, com a faixa dos cantos. */
  function aguaDisponivel(gran, comp) {
    var dadas = objeto(gran) ? FRACOES.filter(function (k) { return !vazio(gran[k]); }) : [], informadas = dadas.length;
    dadas.forEach(function (k) {
      if (!finito(gran[k]) || gran[k] < 0 || gran[k] > 1000) erro(k + ": informe um valor de 0 a 1000 g/kg");
    });
    if (informadas === 3) {
      var soma = gran.areia + gran.silte + gran.argila;
      if (Math.abs(soma - 1000) > FOLGA) {
        erro("areia, silte e argila precisam somar 1000 g/kg (a soma é " + Agro.fmt(soma, 1) + " g/kg); o app não renormaliza");
      }
      var tl = { areia: gran.areia / 10, silte: gran.silte / 10, argila: gran.argila / 10 }, adl = adZarc(tl);
      return { ad: adl, faixa: [adl, adl], origem: "laboratorio", textura: tl, aviso: null };
    }
    if (!objeto(comp)) {
      erro(informadas ? "granulometria do laboratório incompleta e sem a composição estimada pelo motor" :
        "informe a granulometria do laboratório (areia, silte e argila em g/kg) ou a composição estimada");
    }
    FRACOES.forEach(function (k) {
      var f = comp[k];
      if (!objeto(f) || ["min", "max", "est"].some(function (q) { return !finito(f[q]) || f[q] < 0 || f[q] > 100; })) {
        erro("composição estimada inválida: " + k);
      }
    });
    var medida = informadas && !vazio(gran.argila) ? gran.argila / 10 : null;
    /* Com a argila medida, o silte continua o do ponto, até onde couber, e a areia é o que falta para 100%: a regra do motor, a que
     * menos erra a AD nos perfis do BDSolos (docs/AGUA_SOLO_ESPEC.md, C2). */
    function ajustar(p) {
      if (medida === null) return p;
      var silte = Math.min(p.silte, 100 - medida);
      return { areia: 100 - medida - silte, silte: silte, argila: medida };
    }
    var t = ajustar({ areia: comp.areia.est, silte: comp.silte.est, argila: comp.argila.est }), ad = adZarc(t), valores = [ad];
    [comp.argila.min, comp.argila.max].forEach(function (c) {
      [comp.silte.min, comp.silte.max].forEach(function (s) {
        if (100 - c - s < 0) return;
        var p = ajustar({ areia: 100 - c - s, silte: s, argila: c }), r = Agro.zarcAD(p.areia, p.silte, p.argila);
        if (r.ad !== null) valores.push(r.ad);
      });
    });
    return { ad: ad, faixa: [minimo(valores), maximo(valores)], origem: medida === null ? "estimativa" : "argila_medida", textura: t,
      aviso: medida !== null ? "Granulometria do laboratório incompleta: o app usou a argila medida e o silte estimado pela imagem; a areia é o que falta para 100%." :
        informadas ? "Granulometria do laboratório incompleta: o app usou a composição estimada pela imagem." : null };
  }

  function zrInformada(z, TAB) {
    if (vazio(z)) return null;
    var f = TAB.constantes.zr_informada;
    if (!finito(z) || z < f[0] || z > f[1]) erro("Zr informada: use de " + Agro.fmt(f[0], 1) + " a " + Agro.fmt(f[1], 1) + " m");
    return z;
  }

  function atributos(solos, k) {
    var cl = objeto(solos) && objeto(k) && typeof k.codigo === "string" && tem(solos, k.codigo) ? solos[k.codigo] : null;
    return cl && objeto(cl.atributos) ? cl.atributos : null;
  }

  /* Respostas de campo sobre a rocha e a drenagem: o que foi visto vale sobre o típico da classe. */
  function respostasDeCampo(campo, TAB) {
    var x = objeto(campo) ? campo : {}, niveis = TAB.respostas_de_campo, r = {};
    ["profundidade", "drenagem"].forEach(function (k) {
      var v = x[k];
      if (!vazio(v) && v !== "" && niveis[k].indexOf(v) < 0) erro("resposta de campo (" + k + "): use " + niveis[k].join(", "));
      r[k] = v || null;
    });
    r.drenagem_restritiva = TAB.drenagem_restritiva.indexOf(r.drenagem) >= 0;
    r.sem_encharcar = !!r.drenagem && !r.drenagem_restritiva;
    return r;
  }

  /* C3: para irrigar vale a menor das profundidades consultadas, para a água não passar das raízes; no sequeiro, a do zoneamento, a da
   * pesquisa ou, sem as duas, a maior da FAO. */
  function zrDasFontes(z) {
    var todas = validos([nulo(z.zarc), nulo(z.pesquisa), z.fao ? z.fao[0] : null]);
    return [minimo(todas), !vazio(z.zarc) ? z.zarc : !vazio(z.pesquisa) ? z.pesquisa : z.fao[1]];
  }

  /* C3: Zr das fontes oficiais cruzada com os atributos das classes de solo e com as respostas de campo. */
  function profundidadeRaizes(param, classes, solos, zr, TAB, campo) {
    var tabela = zrDasFontes(param.zr), restricoes = [], teto = Infinity, C = TAB.constantes, z = zrInformada(zr, TAB);
    var visto = respostasDeCampo(campo, TAB);
    lista(classes).forEach(function (k) {
      var at = atributos(solos, k);
      if (!at) return;
      function restringe(motivo) { restricoes.push({ codigo: k.codigo, fonte: nulo(k.fonte), motivo: motivo }); }
      lista(at.restricoes).forEach(function (m) { if (TAB.restricoes_zr.indexOf(m) >= 0 && !(visto.sem_encharcar && m === "encharcamento")) restringe(m); });
      if (!visto.drenagem && TAB.drenagem_restritiva.indexOf(at.drenagem) >= 0) restringe("drenagem " + at.drenagem);
      if (!visto.profundidade && at.profundidade === "raso") { restringe("raso"); teto = C.zr_raso_m; }
    });
    if (visto.drenagem_restritiva) restricoes.push({ codigo: null, fonte: "campo", motivo: "drenagem " + visto.drenagem });
    if (visto.profundidade === "ate_50") { restricoes.push({ codigo: null, fonte: "campo", motivo: "raso" }); teto = C.zr_raso_m; }
    var r = { zr_irrigacao: tabela[0], zr_sequeiro: restricoes.length ? tabela[0] : tabela[1], tabela: tabela, origem: "tabela",
      restricoes: restricoes, fontes: copia(param.zr) };
    if (visto.profundidade === "50_a_100" && r.zr_sequeiro > C.zr_pouco_profundo_m) {
      restricoes.push({ codigo: null, fonte: "campo", motivo: "pouco profundo" });
      teto = C.zr_pouco_profundo_m;
    }
    r.zr_irrigacao = Math.min(r.zr_irrigacao, teto);
    r.zr_sequeiro = Math.min(r.zr_sequeiro, teto);
    if (z !== null) {
      r.zr_irrigacao = z;
      r.zr_sequeiro = z;
      r.origem = "informada";
    }
    return r;
  }

  /* C4: p = limite(p_tab × f + 0,04 × (5 − ETc), 0,1, 0,8). */
  function fracaoP(pTab, fator, etc) { return limitar(pTab * fator + 0.04 * (5 - etc), 0.1, 0.8); }
  function pDoDia(op, etc) { return vazio(op.p_fixo) ? fracaoP(op.p_tab, op.fator, etc) : op.p_fixo; }

  /* C4: no arroz de sequeiro o limite é uma fração da capacidade de campo (Tabela 8.2): p = (1 − fração) θcc/(θcc − θpmp). */
  function pDoLimiar(param, ret) {
    if (vazio(param.p_limiar_cc)) return null;
    var cc = medio(ret.theta_cc);
    return limitar((1 - param.p_limiar_cc) * cc / (cc - medio(ret.theta_pmp)), 0.1, 0.8);
  }

  // ------------------------------------------------- Parte C: clima e cultura --
  /* Eq. 6.17 do FAO-56 (2025): RHmin = 100 · e°(Tdew)/e°(Tmax), até 100%. */
  function urMinima(tmax, tdew) { return Math.min(100, 100 * Agro.pressaoVapor(tdew) / Agro.pressaoVapor(tmax)); }

  /* C5: Kc da fase pelas Tabelas 6.1 a 6.4 (ponto médio das faixas) e pelas Eq. 6.16 e 6.19. */
  function kcFase(param, fase, u2, rhmin) {
    if (FASES.indexOf(fase) < 0) erro("fase da cultura: use inicial, intermediaria ou final");
    var tab = medio(param.kc[CHAVE_KC[fase]]), h = medio(param.h);
    var r = { fase: fase, kc: tab, kc_tab: tab, ajustado: false, h: h, u2: null, rhmin: null };
    if (fase !== "inicial" && finito(u2) && finito(rhmin) && h > 0.1 && (fase === "intermediaria" || tab > 0.45)) {
      var u = limitar(u2, 1, 6), rh = limitar(rhmin, 20, 80);
      r.kc = tab + (0.04 * (u - 2) - 0.004 * (rh - 45)) * Math.pow(h / 3, 0.3);
      r.ajustado = true;
      r.u2 = u;
      r.rhmin = rh;
    }
    return r;
  }

  /* C6 e C6a: ET0 de cada dia da série. Com o ajuste (Agro.ajusteInmet), a conta usa o vento das estações no mês e multiplica pelo
   * fator; et0_nasa guarda a ET0 só com a POWER. Dia sem alguma entrada fica sem ET0, com o motivo. */
  function et0Diaria(s, ajuste) {
    var pf = objeto(s.ponto_fonte) ? s.ponto_fonte : {}, V = s.valores, dias = [], ventos = [], umidades = [];
    s.datas.forEach(function (data, i) {
      var faltam = [], e = { lat: pf.lat, dia_ano: diaDoAno(data), altitude: finito(pf.alt) ? pf.alt : null, g: 0 };
      var aj = ajuste ? ajuste.meses[Number(data.slice(5, 7)) - 1] : null;
      ENTRADAS_ET0.forEach(function (x) {
        var v = V[x[0]][i];
        if (v === null) faltam.push(x[0]);
        e[x[1]] = v;
      });
      var tmax = V.T2M_MAX[i], tdew = V.T2MDEW[i];
      ventos.push(V.WS2M[i]);
      umidades.push(tmax !== null && tdew !== null ? urMinima(tmax, tdew) : null);
      var d = { data: data, chuva: V.PRECTOTCORR[i], et0: null, et0_nasa: null, fator: aj ? aj.fator : null, frac_rad: null, rs_rso: null,
        rhmin: aj ? aj.rhmin : umidades[i], u2: aj ? aj.u2 : ventos[i], motivo: null };
      if (faltam.length) d.motivo = "sem " + faltam.join(", ");
      else if (e.tmin > e.tmax) d.motivo = "temperatura mínima maior que a máxima";
      else {
        try {
          var r = Agro.et0Fao56(e);
          d.et0_nasa = d.et0 = r.et0;
          if (aj) {
            e.u2 = aj.u2;
            r = Agro.et0Fao56(e);
            d.et0 = r.et0 * aj.fator;
          }
          d.frac_rad = r.et0 > 0 ? 0.408 * r.delta * (r.rn - r.g) / (r.delta + r.gama * (1 + 0.34 * e.u2)) / r.et0 : null;
          d.rs_rso = r.rso > 0 ? e.rs / r.rso : null;
        } catch (err) {
          d.motivo = err.message;
        }
      }
      dias.push(d);
    });
    var com = dias.filter(function (d) { return d.et0 !== null; });
    function de(v, k) { return validos(v.map(function (d) { return d[k]; })); }
    /* Total, média e máxima da ET0 e médias do vento e da URmín. */
    function valores(et0s, u2, rhmin) {
      return { et0_total: et0s.length ? somar(et0s) : null, et0_media: media(et0s), et0_max: et0s.length ? maximo(et0s) : null,
        u2_media: media(validos(u2)), rhmin_media: media(validos(rhmin)) };
    }
    var chuvas = de(dias, "chuva");
    return { dias: dias, resumo: Object.assign({
      dias: dias.length, com_et0: com.length, lacunas: dias.filter(function (d) { return d.et0 === null; }).map(function (d) { return d.data; }),
      dias_corrigidos: com.filter(function (d) { return d.fator !== null; }).length,
      frac_rad_media: media(de(com, "frac_rad")), rs_rso_media: media(de(com, "rs_rso")),
      chuva_total: chuvas.length ? somar(chuvas) : null, chuva_dias: chuvas.length,
      nasa: valores(de(com, "et0_nasa"), ventos, umidades), aviso: ajuste ? ajuste.aviso : Agro.AVISO_POWER
    }, valores(de(com, "et0"), de(dias, "u2"), de(dias, "rhmin"))) };
  }

  // ------------------------------------------------------- Parte C: balanço --
  /* Mínimo e máximo de uma função linear por partes no intervalo [lo, hi]: pontas e dobras internas. */
  function extremos(f, lo, hi, dobras) {
    var pontos = [lo, hi];
    dobras.forEach(function (x) { if (x > lo && x < hi) pontos.push(x); });
    var v = pontos.map(f);
    return [minimo(v), maximo(v)];
  }

  function maiorEt0(dias, op) {
    if (!vazio(op.et0_max)) return op.et0_max;
    var v = validos(dias.map(function (d) { return d.et0; }));
    if (!v.length) erro("série sem nenhum dia com ET0: o balanço não pode ser calculado");
    return maximo(v);
  }

  /* Faixa [lo, hi] propagada dia a dia por uma função do dia (passo) com dobras conhecidas (C7 e C9). */
  function propagarFaixa(dias, inicio, limite, emax, conv, passo) {
    var lo = inicio[0], hi = inicio[1], saida = [], convergidos = 0, primeiro = null;
    dias.forEach(function (d) {
      var semChuva = vazio(d.chuva), l1 = semChuva ? 0 : Math.max(lo - d.chuva, 0), h1 = semChuva ? hi : Math.max(hi - d.chuva, 0);
      var gap = vazio(d.et0), P = passo(gap ? emax : d.et0), fx = extremos(P.f, l1, h1, P.dobras);
      var perda = extremos(P.perda, l1, h1, P.dobras);
      lo = limitar(gap ? l1 : fx[0], 0, limite);
      hi = limitar(fx[1], 0, limite);
      var x = { data: nulo(d.data), chuva: nulo(d.chuva), et0: nulo(d.et0), lo: lo, hi: hi, perda: [gap ? 0 : perda[0], perda[1]] };
      x.convergiu = hi - lo <= conv * limite + FOLGA;
      if (x.convergiu) {
        convergidos++;
        if (primeiro === null) primeiro = d.data;
      }
      P.extra(x, gap, l1, h1);
      saida.push(x);
    });
    return { dias: saida, final: { lo: lo, hi: hi }, convergidos: convergidos, primeiro_convergido: primeiro };
  }

  /* C7: balanço em faixa da zona de raízes (Eq. 8.6 e 8.7), com p do dia (C4) ou fixo. */
  function balancoIntervalo(dias, op) {
    var taw = op.taw, kc = op.kc;
    if (!finito(taw) || taw <= 0) erro("TAW: informe um número maior que zero");
    var emax = maiorEt0(dias, op), conv = vazio(op.convergencia) ? 0.05 : op.convergencia;
    function passo(et0) {
      var c = kc * et0, p = pDoDia(op, c), raw = p * taw;
      function ks(D) { return D <= raw ? 1 : (taw - D) / ((1 - p) * taw); }
      function f(D) { return Math.min(taw, D + c * ks(D)); }
      return { f: f, perda: function (D) { return f(D) - D; }, dobras: [raw, taw - c], extra: function (x, gap, l1, h1) {
        x.etc = gap ? null : c;
        x.p = gap ? null : p;
        x.raw = gap ? null : raw;
        x.ks = gap ? null : [ks(h1), ks(l1)];
      } };
    }
    var r = propagarFaixa(dias, op.dr0 ? [op.dr0[0], op.dr0[1]] : [0, taw], taw, emax, conv, passo);
    r.dias.forEach(function (x) { x.eta = x.perda; delete x.perda; });
    return r;
  }

  /* C7: decisão no dia anterior à coleta, com a RAW da ETc média dos últimos dias com ET0. */
  function decisao(bal, op) {
    var n = vazio(op.dias_referencia) ? 7 : op.dias_referencia, ultimos = bal.dias.slice(Math.max(0, bal.dias.length - n));
    var e0 = validos(ultimos.map(function (d) { return d.et0; })), lo = bal.final.lo, hi = bal.final.hi;
    var r = { acao: null, dr: [lo, hi], etc_ref: null, p_ref: null, raw_ref: null, lamina: null, dias: null };
    if (!e0.length) {
      r.acao = "indeterminada";
      return r;
    }
    var etc = op.kc * media(e0), p = pDoDia(op, etc), raw = p * op.taw;
    r.etc_ref = etc;
    r.p_ref = p;
    r.raw_ref = raw;
    if (lo >= raw) {
      r.acao = "irrigar";
      r.lamina = [lo, hi];
    } else if (hi < raw) {
      r.acao = "aguardar";
      r.dias = etc > 0 ? [(raw - hi) / etc, (raw - lo) / etc] : null;
    } else r.acao = "medir";
    return r;
  }

  /* C8: manejo por balanço no trecho mais recente com ET0 e chuva em todos os dias, a partir da capacidade de campo. */
  function balancoIrrigado(dias, op) {
    var minimoDias = vazio(op.trecho_minimo) ? 7 : op.trecho_minimo, i = dias.length - 1, ini = null, fim = null;
    function completo(d) { return !vazio(d.chuva) && !vazio(d.et0); }
    while (i >= 0) {
      if (completo(dias[i])) {
        var j = i;
        while (j - 1 >= 0 && completo(dias[j - 1])) j--;
        if (i - j + 1 >= minimoDias) {
          ini = j;
          fim = i;
          break;
        }
        i = j - 1;
      } else i--;
    }
    if (ini === null) {
      return { situacao: "sem_trecho", inicio: null, fim: null, dias: 0, eventos: [], n: 0, total_liquido: null, total_etc: null,
        total_eta: null, total_chuva: null, percolacao: null, falta_final: null, lamina_media: null, intervalo_medio: null };
    }
    var D = 0, eventos = [], indices = [], perc = 0, etcT = 0, etaT = 0, chuvaT = 0;
    for (var k = ini; k <= fim; k++) {
      var d = dias[k], c = op.kc * d.et0, raw = pDoDia(op, c) * op.taw;
      var d1 = D - d.chuva;
      if (d1 >= raw) {
        eventos.push({ data: d.data, lamina: d1 });
        indices.push(k);
        d1 = 0;
      } else if (d1 < 0) {
        perc += -d1;
        d1 = 0;
      }
      var eta = Math.min(c, op.taw - d1);
      D = d1 + eta;
      etcT += c;
      etaT += eta;
      chuvaT += d.chuva;
    }
    var total = somar(eventos.map(function (e) { return e.lamina; })), intervalos = [];
    for (k = 1; k < indices.length; k++) intervalos.push(indices[k] - indices[k - 1]);
    return { situacao: "ok", inicio: dias[ini].data, fim: dias[fim].data, dias: fim - ini + 1, eventos: eventos, n: eventos.length,
      total_liquido: total, total_etc: etcT, total_eta: etaT, total_chuva: chuvaT, percolacao: perc, falta_final: D,
      lamina_media: eventos.length ? total / eventos.length : null, intervalo_medio: intervalos.length ? media(intervalos) : null };
  }

  /* C9: evaporação do solo exposto em faixa (Eq. 7.3 a 7.10 do FAO-56 de 2025, com Kcb = 0,15 e few = 1). */
  function evaporacaoIntervalo(dias, op) {
    var tew = op.tew, rew = op.rew, kcb = op.kcb, kcmax = op.kc_max, few = op.few;
    if (!finito(tew) || !finito(rew) || !(tew > rew) || rew < 0) erro("TEW e REW: informe 0 ≤ REW < TEW");
    var emax = maiorEt0(dias, op), conv = vazio(op.convergencia) ? 0.05 : op.convergencia;
    var keMax = Math.min(kcmax - kcb, few * kcmax), krTeto = few * kcmax / (kcmax - kcb);
    var dTeto = krTeto < 1 ? tew - krTeto * (tew - rew) : null;
    function passo(et0) {
      function kr(D) { return D <= rew ? 1 : (tew - D) / (tew - rew); }
      function g(D) { return Math.min(tew, D + Math.min(kr(D) * (kcmax - kcb), few * kcmax) * et0); }
      var dobras = [rew, tew - keMax * et0];
      if (dTeto !== null) dobras.push(dTeto);
      return { f: g, perda: function (D) { return g(D) - D; }, dobras: dobras, extra: function () {} };
    }
    var r = propagarFaixa(dias, op.de0 ? [op.de0[0], op.de0[1]] : [0, tew], tew, emax, conv, passo);
    r.dias.forEach(function (x) { x.e = x.perda; delete x.perda; });
    var ult = r.dias.slice(Math.max(0, r.dias.length - 7));
    function soma(v, q) { return somar(v.map(function (x) { return x.e[q]; })); }
    r.total = [soma(r.dias, 0), soma(r.dias, 1)];
    r.ultimos7 = [soma(ult, 0), soma(ult, 1)];
    return r;
  }

  /* C9: um caminho da água que ainda pode evaporar (w = TEW − De): `cap` é a TEW, `queda` é TEW − REW, e o dia sem chuva ou sem ET0
   * segue o caso pedido (chuva que enche a camada ou nenhuma; a maior ET0 da série ou zero). */
  function caminhoSuperficie(dias, w, cap, queda, op, emax, chuvaAlta, et0Alta) {
    var total = 0, ke = op.kc_max - op.kcb, teto = op.few * op.kc_max;
    dias.forEach(function (d) {
      w = vazio(d.chuva) ? (chuvaAlta ? cap : w) : Math.min(cap, w + d.chuva);
      var et0 = vazio(d.et0) ? (et0Alta ? emax : 0) : d.et0, kr = queda > 0 ? Math.min(1, w / queda) : 1;
      var e = Math.min(w, Math.min(kr * ke, teto) * et0);
      w -= e;
      total += e;
    });
    return { w: w, total: total };
  }

  /* C9: evaporação total e dos últimos 7 dias, garantida para todo par REW e TEW das faixas da textura e toda umidade inicial: a
   * evaporação cresce com a TEW, com a REW e com a água de partida (teoremas em provas/). */
  function evaporacaoFaixa(dias, op) {
    var T = op.tew, R = op.rew;
    function faixa(x) { return Array.isArray(x) && finito(x[0]) && finito(x[1]) && x[0] <= x[1]; }
    if (!faixa(T) || !faixa(R) || R[0] < 0 || !(T[0] > 0) || !(R[1] < T[1])) erro("TEW e REW: informe as faixas, com 0 ≤ REW < TEW");
    var emax = maiorEt0(dias, op), corte = Math.max(0, dias.length - 7), antes = dias.slice(0, corte), ult = dias.slice(corte);
    function seco(v) { return caminhoSuperficie(v, 0, T[0], T[1] - R[0], op, emax, false, false).total; }
    var cheio = caminhoSuperficie(antes, T[1], T[1], T[1] - R[0], op, emax, true, false).w;
    return { total: [seco(dias), caminhoSuperficie(dias, T[1], T[1], T[1] - R[1], op, emax, true, true).total],
      ultimos7: [seco(ult), caminhoSuperficie(ult, cheio, T[1], T[0] - R[1], op, emax, true, true).total] };
  }

  // ------------------------------------------------------ Parte C: reanálise --
  /* C10: emenda MERRA-2/GEOS-IT no primeiro dia de mês mais recente com salto de umidade e sem chuva. */
  function emenda(s, C) {
    var f = Array.isArray(s.fontes_dados) ? s.fontes_dados : [], m2 = f.indexOf("MERRA2") >= 0, gi = f.indexOf("GEOSIT") >= 0;
    if (!(m2 && gi)) return { tipo: "unico", rotulo: gi ? "GEOS-IT" : "MERRA-2", data: null, indice: null, delta: null };
    var V = s.valores, a = V.GWETPROF, b = V.GWETROOT, ch = V.PRECTOTCORR;
    for (var i = s.datas.length - 1; i >= 1; i--) {
      if (s.datas[i].slice(8) !== "01") continue;
      if ([a[i], a[i - 1], b[i], b[i - 1], ch[i], ch[i - 1]].some(vazio)) continue;
      var delta = Math.max(Math.abs(a[i] - a[i - 1]), Math.abs(b[i] - b[i - 1]));
      if (delta >= C.emenda_delta - FOLGA && ch[i] < C.emenda_chuva_mm && ch[i - 1] < C.emenda_chuva_mm) {
        return { tipo: "emenda", rotulo: null, data: s.datas[i], indice: i, delta: delta };
      }
    }
    return { tipo: "indeterminado", rotulo: null, data: null, indice: null, delta: null };
  }

  function trechos(s, em) {
    var n = s.datas.length;
    if (em.tipo === "emenda") {
      return [{ rotulo: "MERRA-2", inicio: s.datas[0], fim: s.datas[em.indice - 1], i0: 0, i1: em.indice - 1 },
        { rotulo: "GEOS-IT", inicio: s.datas[em.indice], fim: s.datas[n - 1], i0: em.indice, i1: n - 1 }];
    }
    if (em.tipo === "unico") return [{ rotulo: em.rotulo, inicio: s.datas[0], fim: s.datas[n - 1], i0: 0, i1: n - 1 }];
    return [];
  }

  function copiaTrecho(t) { return { rotulo: t.rotulo, inicio: t.inicio, fim: t.fim, i0: t.i0, i1: t.i1 }; }

  /* C11: Spearman dentro do trecho com mais pares (empate: o mais recente), sem valor-p. */
  function concordancia(x, y, ok, tr, minimoPares) {
    if (!tr.length) {
      return { calculada: false, motivo: "trechos da reanálise indeterminados: a emenda entre MERRA-2 e GEOS-IT não foi identificada",
        n: 0, trecho: null };
    }
    var melhor = null;
    tr.forEach(function (t) {
      var idx = [];
      for (var i = t.i0; i <= t.i1; i++) if (ok[i] && finito(x[i]) && finito(y[i])) idx.push(i);
      if (melhor === null || idx.length >= melhor.idx.length) melhor = { t: t, idx: idx };
    });
    var n = melhor.idx.length, trecho = copiaTrecho(melhor.t);
    if (n < minimoPares) {
      return { calculada: false, motivo: "menos de " + minimoPares + " pares no trecho " + trecho.rotulo + " (" + n + ")", n: n, trecho: trecho };
    }
    var r = Est.spearman(melhor.idx.map(function (i) { return x[i]; }), melhor.idx.map(function (i) { return y[i]; }));
    if (r.r === null) return { calculada: false, motivo: "sem variação nos pares do trecho " + trecho.rotulo, n: n, trecho: trecho };
    return { calculada: true, rho: r.r, n: n, trecho: trecho };
  }

  function gwet(s, n) {
    var out = {};
    GWET.forEach(function (k) {
      var v = s.valores[k], ultimo = null, data = null;
      for (var i = v.length - 1; i >= 0; i--) {
        if (v[i] !== null) {
          ultimo = v[i];
          data = s.datas[i];
          break;
        }
      }
      out[k] = { ultimo: ultimo, data: data, media7: media(validos(v.slice(Math.max(0, v.length - n)))) };
    });
    return out;
  }

  /* C10: EVLAND por trecho; a comparação com a ETa de sequeiro usa só os dias convergidos do balanço. */
  function evlandTrechos(s, tr, seq) {
    var ev = s.valores.EVLAND;
    return tr.map(function (t) {
      var vals = [], conv = [];
      for (var i = t.i0; i <= t.i1; i++) {
        if (ev[i] === null) continue;
        vals.push(ev[i]);
        if (seq && seq.dias[i].convergiu) conv.push(i);
      }
      var total = vals.length ? somar(vals) : null;
      return { rotulo: t.rotulo, inicio: t.inicio, fim: t.fim, dias: vals.length, total: total, media: vals.length ? total / vals.length : null,
        comparacao: seq ? { dias: conv.length, evland: somar(conv.map(function (i) { return ev[i]; })),
          eta_seq: [somar(conv.map(function (i) { return seq.dias[i].eta[0]; })), somar(conv.map(function (i) { return seq.dias[i].eta[1]; }))] } : null };
    });
  }

  // ------------------------------------------ Parte C: plano, clima e salinidade --
  function anoNumero(a) { return /^\d{4}$/.test(a) ? Number(a) : null; }

  /* C12: percentil de ano seco na posição q (N + 1), interpolado; fora da série, o extremo. */
  function percentilSeco(vals, q) {
    var v = validos(vals).sort(function (a, b) { return a - b; }), n = v.length;
    if (!n) return null;
    var pos = q * (n + 1);
    if (pos <= 1) return v[0];
    if (pos >= n) return v[n - 1];
    var k = Math.floor(pos), t = pos - k;
    return v[k - 1] + t * (v[k] - v[k - 1]);
  }

  function sistema(id, TAB) {
    for (var i = 0; i < TAB.sistemas.length; i++) if (TAB.sistemas[i].id === id) return TAB.sistemas[i];
    return erro("sistema de irrigação desconhecido: " + id);
  }

  /* Lâmina com lixiviação e bruta por sistema (todos, ou só o escolhido). */
  function brutos(total, lr, sistemaId, TAB, m3) {
    var totalLr = total === null ? null : total / (1 - lr);
    var escolhidos = vazio(sistemaId) ? TAB.sistemas : [sistema(sistemaId, TAB)];
    return { total_lr: totalLr, sistemas: escolhidos.map(function (s) {
      var b = totalLr === null ? null : totalLr / s.eficiencia;
      var r = { id: s.id, metodo: s.metodo, nome: s.nome, eficiencia: s.eficiencia, total_bruto: b, perda: b === null ? null : b - totalLr };
      if (m3) r.m3_ha = b === null ? null : b * m3;
      return r;
    }) };
  }

  /* C12: necessidade mensal de ano seco com as normais (Kc da fase com o clima de cada mês; op.ajuste = estações do INMET, C6a). */
  function planoMensal(normais, param, fase, op) {
    var et0m = Agro.et0Mensal(normais, op.ajuste), anos = Object.keys(normais.chuva_anos).sort(), meses = [];
    for (var i = 0; i < 12; i++) {
      var m = normais.meses[i], e = et0m.meses[i], aj = op.ajuste ? op.ajuste.meses[i] : null;
      var p80 = percentilSeco(anos.map(function (a) {
        var v = normais.chuva_anos[a];
        return Array.isArray(v) ? nulo(v[i]) : null;
      }), op.percentil);
      var r = { mes: i + 1, u2: null, rhmin: null, kc: null, et0_mm_dia: null, et0_mm: null, etc_mm_dia: null, etc_mm: null,
        chuva_normal: m && finito(m.chuva_mm) ? m.chuva_mm : null, p80: p80, necessidade: null, lamina: null, intervalo: null,
        lixiviacao_natural: null };
      if (m && e && finito(e.et0_mm_dia)) {
        var rh = aj ? aj.rhmin : urMinima(m.tmax, m.tdew), k = kcFase(param, fase, e.u2, rh);
        r.u2 = e.u2;
        r.rhmin = rh;
        r.kc = k.kc;
        r.et0_mm_dia = e.et0_mm_dia;
        r.et0_mm = e.et0_mm;
        r.etc_mm_dia = k.kc * e.et0_mm_dia;
        r.etc_mm = r.etc_mm_dia * Agro.DIAS_MES[i];
        if (p80 !== null) r.necessidade = Math.max(0, r.etc_mm - p80);
        if (r.necessidade !== null && r.necessidade > 0) {
          var raw = pDoDia(op, r.etc_mm_dia) * op.taw;
          r.lamina = raw;
          r.intervalo = raw / r.etc_mm_dia;
        }
        if (r.chuva_normal !== null) r.lixiviacao_natural = r.chuva_normal > r.etc_mm;
      }
      meses.push(r);
    }
    var nec = meses.map(function (x) { return x.necessidade; }), comValor = validos(nec), critico = null;
    if (comValor.length && maximo(comValor) > 0) {
      var maior = maximo(comValor);
      for (i = 0; i < 12 && critico === null; i++) if (nec[i] === maior) critico = i + 1;
    }
    var total = comValor.length === 12 ? somar(comValor) : null, b = brutos(total, op.lr, op.sistema, op.TAB, op.m3_por_mm_ha);
    return { anos: anos.length ? [anoNumero(anos[0]), anoNumero(anos[anos.length - 1])] : null, meses: meses, mes_critico: critico, total_liquido: total,
      total_lr: b.total_lr, lr: op.lr, nota_lr: nulo(op.nota_lr), brutos: b.sistemas,
      meses_lixiviacao: meses.filter(function (x) { return x.lixiviacao_natural === true; }).map(function (x) { return x.mes; }) };
  }

  /* C13: Semiárido oficial pelo código IBGE e indicadores das normais, com a ET0 corrigida pelas estações (ajuste). */
  function contextoClima(normais, cod, bases, TAB, ajuste) {
    var oficial = null;
    if (!vazio(cod)) {
      var ctx = Agro.contextoMunicipio(cod, bases);
      oficial = { cod_ibge: ctx.cod_ibge, semiarido: ctx.semiarido, fontes: ctx.fontes.semiarido.slice(), base_gerada_em: ctx.base_gerada_em };
    }
    var e = Agro.et0Mensal(normais, ajuste), chuva = e.total_chuva_mm, et0 = e.total_et0_mm;
    var indicador = finito(chuva) ? chuva <= TAB.constantes.chuva_semiarido_mm : null;
    var hipotese = oficial ? oficial.semiarido : indicador;
    return { oficial: oficial, anos: [e.inicio, e.fim], altitude_m: e.altitude_m, chuva_anual: chuva, et0_anual: et0, et0_nasa_anual: e.total_et0_nasa_mm, meses: e.meses,
      razao: finito(chuva) && finito(et0) && et0 > 0 ? chuva / et0 : null,
      rotulo_razao: TAB.textos.rotulo_razao, indicador_800: indicador, rotulo_800: TAB.textos.rotulo_800, hipotese_fao29: hipotese,
      nota: hipotese === false ? TAB.textos.salinidade.clima_umido : null };
  }

  function medida(x, nome) {
    if (vazio(x)) return null;
    if (!finito(x) || x < 0) erro(nome + ": informe um número maior ou igual a zero");
    return x;
  }

  /* C14: classes da água pela Tabela 1 da FAO-29. */
  function classesAgua(a, TAB) {
    var F = TAB.fao29, ecw = medida(a.ecw, "CE da água (dS/m)"), ras = medida(a.ras, "RAS da água"), inf = null;
    if (ecw !== null && ras !== null) {
      var ultima = F.infiltracao[F.infiltracao.length - 1], linha = ultima;
      if (ras > ultima.ras_ate) inf = "fora da tabela";
      else {
        for (var i = 0; i < F.infiltracao.length; i++) {
          if (ras < F.infiltracao[i].ras_ate) {
            linha = F.infiltracao[i];
            break;
          }
        }
        inf = ecw > linha.nenhuma ? "nenhuma" : ecw < linha.severa ? "severa" : "leve a moderada";
      }
    }
    return {
      salinidade: ecw === null ? null : ecw < F.salinidade[0] ? "nenhuma" : ecw <= F.salinidade[1] ? "leve a moderada" : "severa",
      infiltracao: inf,
      sodio_raizes: ras === null ? null : ras < F.sodio_raizes[0] ? "nenhuma" : ras <= F.sodio_raizes[1] ? "leve a moderada" : "severa"
    };
  }

  /* Tolerância da cultura (Tabelas 8.8 a 8.11): faixa da fonte pelo ponto médio; sem limiar, fica só a classe. */
  function toleranciaDe(cult) {
    var s = cult ? cult.salinidade : null;
    if (!s) return null;
    var temLimiar = !vazio(s.limiar), emFaixa = Array.isArray(s.limiar) || Array.isArray(s.b);
    return { linha: s.linha, limiar: temLimiar ? medio(s.limiar) : null, b: temLimiar ? medio(s.b) : null, classe: s.tolerancia,
      faixa: emFaixa ? { limiar: copia(s.limiar), b: copia(s.b) } : null };
  }

  /* C14: água (FAO-29), ECe e rendimento (FAO-56), lixiviação (FAO-29) e caracteres do solo (SiBCS). */
  function salinidade(e, cult, sistemaId, TAB, rhmin) {
    var F = TAB.fao29, S = TAB.textos.salinidade, B = TAB.sibcs, M = TAB.textos.medir, classes = classesAgua(e, TAB);
    var ecw = vazio(e.ecw) ? null : e.ecw, ras = vazio(e.ras) ? null : e.ras;
    var cees = medida(e.cees, "CE do extrato de saturação (dS/m)"), pst = medida(e.pst, "PST (%)");
    if (pst !== null && pst > 100) erro("PST (%): informe um valor de 0 a 100%");
    var sis = vazio(sistemaId) ? null : sistema(sistemaId, TAB), linhaTol = toleranciaDe(cult), lix = null;
    var tol = linhaTol && linhaTol.limiar !== null ? linhaTol : null;
    if (ecw !== null && tol) {
      var alvo = ecw > F.ecw_limiar_100 ? tol.limiar : tol.limiar + 10 / tol.b, den = 5 * alvo - ecw, lr = den > 0 ? ecw / den : null;
      var viavel = lr !== null && lr < 1;
      lix = { ecw: ecw, alvo: alvo, lr: viavel ? lr : null, viavel: viavel, texto: viavel ? null : S.inviavel };
    }
    var esperada = ecw === null ? null : F.ece_por_ecw * ecw, usada = cees !== null ? cees : esperada;
    var medir = [];
    if (ecw === null) medir.push(M.ecw);
    if (ras === null) medir.push(M.ras);
    if (cees === null) medir.push(M.cees);
    if (pst === null) medir.push(M.pst);
    var aspersao = sis === null || sis.metodo === "Aspersão";
    return {
      agua: { ecw: ecw, ras: ras, salinidade: classes.salinidade, infiltracao: classes.infiltracao, sodio_raizes: classes.sodio_raizes,
        nota_sodio: S.sodio_raizes, folhas: aspersao ? (finito(rhmin) && rhmin < F.ur_folhas ? S.folhas_ur_baixa : S.folhas) : null },
      tolerancia: linhaTol,
      ece: { esperada: esperada, usada: usada, origem: cees !== null ? "medida" : esperada !== null ? "esperada" : null },
      rendimento: tol && usada !== null ? limitar(100 - tol.b * (usada - tol.limiar), 0, 100) : null,
      lixiviacao: lix,
      solo: { cees: cees, pst: pst,
        salinidade: cees === null ? null : cees >= B.salico ? "sálico" : cees >= B.salino ? "salino" : "não salino",
        sodicidade: pst === null ? null : pst >= B.sodico ? "sódico" : pst >= B.solodico ? "solódico" : "não sódico" },
      medir: medir,
      nota_tolerancia: tol ? null : S.sem_tolerancia,
      localizada: sis !== null && sis.metodo === "Localizado" ? S.localizada : null
    };
  }

  // ------------------------------------------- Parte C: cruzamentos e resultado --
  /* C15: alertas do bioma, das classes de solo e das respostas de campo (sem repetir o tema) e do relevo. */
  function cruzamentos(e, T) {
    var TAB = T.agua, A = TAB.textos.alertas, out = [], vistos = {}, visto = respostasDeCampo(e.campo, TAB);
    function alerta(tema, texto, fonte) {
      if (tem(vistos, tema)) return;
      vistos[tema] = true;
      out.push({ tema: tema, texto: texto, fonte: fonte });
    }
    var cult = objeto(T.culturas) && tem(T.culturas, e.cultura) ? T.culturas[e.cultura] : null;
    var apt = cult && objeto(cult.clima) && typeof e.bioma === "string" && tem(cult.clima, e.bioma) ? cult.clima[e.bioma] : null;
    if (apt === "B" || apt === "X") {
      alerta("bioma", A["bioma_" + apt], "aptidão climática " + apt + " de " + e.cultura + " no bioma " + e.bioma + " (culturas.json)");
    }
    lista(e.classes).forEach(function (k) {
      var at = atributos(T.solos, k);
      if (!at) return;
      var fonte = "classe " + k.codigo + " (" + nulo(k.fonte) + ")";
      lista(at.restricoes).forEach(function (m) {
        if (TAB.restricoes_alerta.indexOf(m) >= 0 && !(visto.sem_encharcar && m === "encharcamento")) alerta(m, A[m], fonte);
      });
      if (!visto.profundidade && at.profundidade === "raso") alerta("raso", A.raso, fonte);
      if (!visto.drenagem && TAB.drenagem_restritiva.indexOf(at.drenagem) >= 0) alerta("drenagem", A.drenagem, fonte + ", drenagem " + at.drenagem);
    });
    if (visto.profundidade === "ate_50") alerta("raso", A.raso, "resposta de campo");
    if (visto.drenagem_restritiva) alerta("drenagem", A.drenagem, "resposta de campo, drenagem " + visto.drenagem);
    if (typeof e.relevo === "string" && TAB.relevo_escoamento.indexOf(e.relevo) >= 0) alerta("relevo", A.relevo, "relevo " + e.relevo);
    return out;
  }

  function eco(e) {
    return { cultura: nulo(e.cultura), fase: nulo(e.fase), bioma: nulo(e.bioma), classes: copia(e.classes), granulometria: copia(e.granulometria),
      composicao: copia(e.composicao), sistema: nulo(e.sistema), agua: copia(e.agua), solo_quimica: copia(e.solo_quimica),
      zr_informada: nulo(e.zr_informada), municipio_ibge: nulo(e.municipio_ibge), relevo: nulo(e.relevo), campo: copia(e.campo) };
  }

  /* Entradas do cartão validadas antes do cálculo; um erro aqui vira "entrada_invalida". */
  function entradaSolo(e, fase, param, T) {
    var TAB = T.agua, agua = objeto(e.agua) ? e.agua : {}, quim = objeto(e.solo_quimica) ? e.solo_quimica : {};
    if (FASES.indexOf(fase) < 0) erro("fase da cultura: use inicial, intermediaria ou final");
    if (!vazio(e.sistema)) sistema(e.sistema, TAB);
    var ad = aguaDisponivel(e.granulometria, e.composicao);
    var tex = classeTextural(ad.textura.areia, ad.textura.silte, ad.textura.argila, TAB);
    respostasDeCampo(e.campo, TAB);
    var zr = param ? profundidadeRaizes(param, e.classes, T.solos, e.zr_informada, TAB, e.campo) : (zrInformada(e.zr_informada, TAB), null);
    classesAgua(agua, TAB);
    medida(quim.cees, "CE do extrato de saturação (dS/m)");
    if (medida(quim.pst, "PST (%)") > 100) erro("PST (%): informe um valor de 0 a 100%");
    if (!vazio(e.municipio_ibge)) Agro.contextoMunicipio(e.municipio_ibge, T.bases);
    return { ad: ad, tex: tex, zr: zr, agua: agua, quim: quim };
  }

  function erroDeEntrada(err) {
    return err instanceof Error && !(err instanceof TypeError) && !(err instanceof ReferenceError) && !(err instanceof RangeError);
  }

  /* Mensagem do primeiro dado inválido do cartão, ou null: serve antes de haver consulta (I3), quando `avaliar` ainda não confere. */
  function conferirEntrada(e, T) {
    var culturas = T.agua.culturas, param = typeof e.cultura === "string" && tem(culturas, e.cultura) ? culturas[e.cultura] : null;
    try {
      entradaSolo(e, vazio(e.fase) ? "intermediaria" : e.fase, param, T);
    } catch (err) {
      if (!erroDeEntrada(err)) throw err;
      return err.message;
    }
    return null;
  }

  /* C18: junta tudo para a cultura, o solo e o produto da revisão aprovada. */
  function avaliar(e, T) {
    var TAB = T.agua, C = TAB.constantes, A = TAB.textos.alertas, nome = e.cultura;
    var param = typeof nome === "string" && tem(TAB.culturas, nome) ? TAB.culturas[nome] : null;
    var semParam = !param && TAB.sem_parametro.indexOf(nome) >= 0;
    if (!param && !semParam) erro("cultura sem tabela da água no solo: " + nulo(nome));
    var r = { situacao: null, motivo: null, entrada: eco(e), referencia: param ? { linha: param.linha, condicao: nulo(param.condicao),
      tabela_kc: param.tabela_kc, tabela_p: param.tabela_p } : null, ajuste: null, textura: null, ad: null, zr: null, kc: null, et0: null, etc: null,
      sequeiro: null, irrigacao_zona: null, manejo: null, evaporacao: null, reanalise: null, concordancia: null, plano: null,
      clima: null, salinidade: null, alertas: [], limitacoes: TAB.textos.limitacoes.slice(), auditoria: [] };
    function fim(situacao, motivo) {
      r.situacao = situacao;
      r.motivo = motivo;
      return r;
    }
    var p = e.produto;
    if (!p) return fim("sem_produto", e.revisao_aprovada ? TAB.textos.revisao_antiga : TAB.textos.sem_revisao);
    if (p.estado === "indisponivel") return fim("indisponivel", NOME + " indisponível: " + (p.motivo || "sem motivo") + ".");
    r.auditoria = conferirProduto(p, e.coleta);
    var bloqueios = r.auditoria.filter(function (x) { return x.resultado === "bloqueio"; });
    if (bloqueios.length) return fim("bloqueado", bloqueios.map(function (x) { return x.mensagem; }).join(" "));
    var fase = vazio(e.fase) ? "intermediaria" : e.fase, base;
    try {
      base = entradaSolo(e, fase, param, T);
    } catch (err) {
      if (!erroDeEntrada(err)) throw err;
      return fim("entrada_invalida", err.message);
    }
    // C6a: um só ajuste, no ponto da coleta, vale para a série e para as normais
    r.ajuste = Agro.ajusteInmet(e.coleta.lat, e.coleta.lon, T.ajuste);
    var serie = p.diario, et = et0Diaria(serie, r.ajuste);
    r.et0 = Object.assign({}, et.resumo, { serie: et.dias });
    r.textura = base.tex;
    r.ad = base.ad;
    r.clima = contextoClima(p.normais, e.municipio_ibge, T.bases, TAB, r.ajuste);
    r.salinidade = salinidade({ ecw: base.agua.ecw, ras: base.agua.ras, cees: base.quim.cees, pst: base.quim.pst }, param, e.sistema, TAB,
      et.resumo.rhmin_media);
    r.alertas = cruzamentos({ cultura: nome, bioma: e.bioma, classes: e.classes, relevo: e.relevo, campo: e.campo }, T);
    if (!et.resumo.com_et0) return fim("indisponivel", "A série da POWER não tem nenhum dia com ET0: o balanço não pode ser calculado.");
    var dias = et.dias.map(function (d) { return { data: d.data, chuva: d.chuva, et0: d.et0 }; });
    /* Evaporação do solo exposto (não depende da cultura): os dias vêm dos pontos médios de REW e TEW, e os totais, da faixa garantida
     * para toda a textura. */
    var ret = base.tex.retencao, solo = { kcb: C.kcb_solo, kc_max: C.kc_max_solo, few: C.few }, tew = medio(ret.tew), rew = medio(ret.rew);
    var ev = evaporacaoIntervalo(dias, Object.assign({ tew: tew, rew: rew, convergencia: C.convergencia }, solo));
    r.evaporacao = Object.assign({ situacao: "ok", linha: ret.linha, calculada: ret.calculada, tew: ret.tew.slice(), rew: ret.rew.slice(),
      tew_medio: tew, rew_medio: rew, ze_m: C.ze_m }, solo, ev, evaporacaoFaixa(dias, Object.assign({ tew: ret.tew, rew: ret.rew }, solo)));
    // cultura
    var em = emenda(serie, C), tr = trechos(serie, em), seq = null, tawSeq = null;
    var lix = r.salinidade.lixiviacao, lr = lix && lix.viavel ? lix.lr : 0;
    var notaLr = vazio(base.agua.ecw) ? TAB.textos.salinidade.sem_lr : !lix ? TAB.textos.salinidade.sem_tolerancia :
      lix.viavel ? null : TAB.textos.salinidade.inviavel;
    if (param) {
      r.kc = kcFase(param, fase, et.resumo.u2_media, et.resumo.rhmin_media);
      var etcDias = dias.map(function (d) { return { data: d.data, etc: d.et0 === null ? null : r.kc.kc * d.et0 }; });
      var etcs = validos(etcDias.map(function (d) { return d.etc; }));
      r.etc = { dias: etcDias, com_etc: etcs.length, total: somar(etcs), media: media(etcs) };
      r.zr = base.zr;
      if (param.p_saturacao) {
        r.alertas.push({ tema: "arroz", texto: A.arroz, fonte: "FAO-56 (2025), Tabela " + param.tabela_p + ", linha “" + param.linha + "”" });
      } else {
        var ad = base.ad, esgota = { p_tab: nulo(param.p), p_fixo: pDoLimiar(param, ret), fator: C.p_textura[base.tex.grupo] };
        var zona = function (zr) {
          return Object.assign({ zr: zr, taw: 100 * ad.ad * zr, taw_faixa: [100 * ad.faixa[0] * zr, 100 * ad.faixa[1] * zr] }, esgota);
        };
        var opcoes = function (taw, extra) { return Object.assign({ taw: taw, kc: r.kc.kc }, esgota, extra); };
        var zs = zona(base.zr.zr_sequeiro), zi = zona(base.zr.zr_irrigacao);
        tawSeq = zs.taw;
        seq = balancoIntervalo(dias, opcoes(zs.taw, { convergencia: C.convergencia }));
        r.sequeiro = Object.assign(zs, seq);
        var irr = balancoIntervalo(dias, opcoes(zi.taw, { convergencia: C.convergencia }));
        var dec = decisao(irr, opcoes(zi.taw, { dias_referencia: C.dias_referencia }));
        dec.texto = TAB.textos.decisao[dec.acao];
        r.irrigacao_zona = Object.assign(zi, irr, { decisao: dec });
        var m = balancoIrrigado(dias, opcoes(zi.taw, { trecho_minimo: C.trecho_minimo }));
        var b = brutos(m.total_liquido, lr, e.sistema, TAB, null);
        r.manejo = Object.assign(m, { lr: lr, total_lr: b.total_lr, nota_lr: notaLr, sistemas: b.sistemas });
        r.plano = planoMensal(p.normais, param, fase, opcoes(zi.taw, { ajuste: r.ajuste, lr: lr, nota_lr: notaLr,
          sistema: e.sistema, TAB: TAB, percentil: C.percentil_seco, m3_por_mm_ha: C.m3_por_mm_ha }));
      }
    } else {
      r.alertas.push({ tema: "sem_parametro", texto: A.sem_parametro, fonte: "FAO-56 (2025), Tabelas 6.1 a 6.4 e 8.1 a 8.4" });
    }
    // reanálise e concordância
    r.reanalise = { emenda: em, trechos: tr, evland: evlandTrechos(serie, tr, seq), gwet: gwet(serie, C.dias_referencia) };
    var raiz = seq ? concordancia(serie.valores.GWETROOT, seq.dias.map(function (d) { return 1 - (d.lo + d.hi) / 2 / tawSeq; }),
      seq.dias.map(function (d) { return d.convergiu; }), tr, C.pares_minimos) :
      { calculada: false, motivo: "sem balanço de depleção da cultura", n: 0, trecho: null };
    var sup = concordancia(serie.valores.GWETTOP, ev.dias.map(function (d) { return 1 - (d.lo + d.hi) / 2 / tew; }),
      ev.dias.map(function (d) { return d.convergiu; }), tr, C.pares_minimos);
    raiz.nota = TAB.textos.rotulo_concordancia;
    sup.nota = TAB.textos.rotulo_concordancia;
    r.concordancia = { raiz: raiz, superficie: sup };
    return semParam ? fim("sem_parametro", A.sem_parametro) : fim("ok", null);
  }

  return {
    PARAMETROS: PARAMETROS, NOMES_PARAMETROS: NOMES_PARAMETROS, UNIDADES_DIARIO: UNIDADES_DIARIO, UNIDADES_NORMAIS: UNIDADES_NORMAIS,
    AVISO_GEOSIT: AVISO_GEOSIT, NOME: NOME,
    janelaDiaria: janelaDiaria, anosNormais: anosNormais, urlPowerDiario: urlPowerDiario, urlNormais: urlNormais,
    lerPowerDiario: lerPowerDiario, lerNormais: lerNormais, conferirProduto: conferirProduto,
    classeTextural: classeTextural, aguaDisponivel: aguaDisponivel, profundidadeRaizes: profundidadeRaizes, fracaoP: fracaoP,
    urMinima: urMinima, kcFase: kcFase, et0Diaria: et0Diaria,
    balancoIntervalo: balancoIntervalo, decisao: decisao, balancoIrrigado: balancoIrrigado, evaporacaoIntervalo: evaporacaoIntervalo,
    evaporacaoFaixa: evaporacaoFaixa,
    emenda: emenda, trechos: trechos, concordancia: concordancia,
    percentilSeco: percentilSeco, planoMensal: planoMensal, contextoClima: contextoClima, classesAgua: classesAgua,
    salinidade: salinidade, cruzamentos: cruzamentos, conferirEntrada: conferirEntrada, avaliar: avaliar
  };
});
