/*
 * GeoMaker Solo – tabela de variáveis para a estatística e o laboratório (1.6.0).
 *
 * Junta, por análise, o que o banco do aparelho guarda: a análise de cor, a meteorologia da coleta,
 * o levantamento do território, as geociências (bacia, magnetismo, índices espectrais) e a análise
 * de laboratório. Também lê e valida a planilha de laboratório e diz quais pontos ainda não têm
 * levantamento. Módulo puro: sem rede, relógio nem tela.
 * Especificação: docs/BANCO_E_ESTATISTICA_NO_APP.md.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) {
    module.exports = fabrica(require("./meteorologia.js"), require("./territorio.js"), require("./geociencias.js"), require("./preditores.js"));
  } else raiz.GeoVariaveis = fabrica(raiz.GeoMeteo, raiz.GeoTerritorio, raiz.GeoCiencias, raiz.GeoPreditores);
})(typeof self !== "undefined" ? self : this, function (Meteo, Territorio, Geo, Pred) {
  "use strict";

  function entrada(v) { return { campo: v[0], rotulo: v[1], unidade: v[2], tipo: v[3], uso: v[4], fonte: v[5], resolucao: v[6] }; }

  // ----------------------------------------------------------------- análise --
  var APP = "GeoMaker Solo (foto)", INFORMADO = "informado na coleta";
  var DIC_ANALISE = [
    ["analise_id", "Identificador da análise", "", "texto", "identificacao", "GeoMaker Solo", ""],
    ["analise_utc", "Data e hora da análise (UTC)", "", "data", "identificacao", "GeoMaker Solo", ""],
    ["origem", "Origem da análise (amostra ou lote)", "", "categoria", "contexto", "GeoMaker Solo", ""],
    ["amostra", "Código da amostra", "", "texto", "identificacao", INFORMADO, ""],
    ["classe_1", "Classe mais provável (SiBCS, 2º nível)", "", "categoria", "estimativa_app", APP, ""],
    ["prob_1", "Probabilidade da classe mais provável", "", "numero", "estimativa_app", APP, ""],
    ["confianca", "Confiança da classificação", "", "categoria", "estimativa_app", APP, ""],
    ["munsell_umida", "Cor Munsell úmida do grupo predominante", "", "texto", "contexto", APP, ""],
    ["umida_h", "Matiz Munsell úmido (escala contínua)", "", "numero", "covariavel", APP, ""],
    ["umida_v", "Valor Munsell úmido", "", "numero", "covariavel", APP, ""],
    ["umida_c", "Croma Munsell úmido", "", "numero", "covariavel", APP, ""],
    ["L", "L* (CIELAB)", "", "numero", "covariavel", APP, ""],
    ["a", "a* (CIELAB)", "", "numero", "covariavel", APP, ""],
    ["b", "b* (CIELAB)", "", "numero", "covariavel", APP, ""],
    ["argila_est", "Argila estimada pelas classes prováveis", "%", "numero", "estimativa_app", APP, ""],
    ["horizonte", "Horizonte (A ou B)", "", "categoria", "covariavel", INFORMADO, ""],
    ["profundidade_cm", "Profundidade da coleta", "cm", "numero", "covariavel", INFORMADO, ""],
    ["umidade", "Umidade da amostra na foto", "", "categoria", "covariavel", INFORMADO, ""],
    ["textura", "Textura ao tato", "", "categoria", "covariavel", INFORMADO, ""],
    ["bioma", "Bioma (IBGE)", "", "categoria", "covariavel", "IBGE, mapa de biomas", "1:5.000.000"],
    ["indice_avermelhamento", "Índice de avermelhamento", "", "numero", "covariavel", APP, ""],
    ["estabilidade", "Estabilidade da classe nas simulações de Monte Carlo", "", "numero", "estimativa_app", APP, ""]
  ].map(entrada);
  var COLUNAS_ANALISE = DIC_ANALISE.map(function (v) { return v.campo; });

  // ------------------------------------------------------------ meteorologia --
  var INMET = "INMET, estação automática", POWER = "NASA POWER (modelo)", RES_POWER = "0,5° × 0,625°";
  var DIC_METEO = [
    ["coleta_utc", "Data e hora da coleta (UTC)", "", "data", "identificacao", "EXIF da foto, arquivo ou informada", ""],
    ["latitude", "Latitude", "graus", "numero", "identificacao", "GNSS do aparelho ou informada", "SIRGAS 2000"],
    ["longitude", "Longitude", "graus", "numero", "identificacao", "GNSS do aparelho ou informada", "SIRGAS 2000"],
    ["origem_hora", "Origem da hora da coleta", "", "categoria", "contexto", "GeoMaker Solo", ""],
    ["meteo_revisao", "Revisão meteorológica usada", "", "numero", "contexto", "GeoMaker Solo", ""],
    ["meteo_resumo", "Resumo da revisão meteorológica", "", "texto", "contexto", "GeoMaker Solo", ""],
    ["meteo_aprovada", "Revisão aprovada pelo engenheiro", "", "logico", "contexto", "GeoMaker Solo", ""],
    ["sat_estado", "Situação da imagem de satélite", "", "categoria", "contexto", "NOAA GOES-19 e CPTEC/INPE", ""],
    ["sat_delta_min", "Diferença entre a cena de satélite e a coleta", "min", "numero", "contexto", "NOAA GOES-19", "2 km"],
    ["sat_cena", "Cena do GOES-19 usada", "", "texto", "contexto", "NOAA GOES-19", ""],
    ["chuva_origem", "Origem da chuva medida", "", "categoria", "contexto", INMET, ""],
    ["chuva_estacao", "Código da estação do INMET", "", "texto", "contexto", INMET, ""],
    ["chuva_distancia_km", "Distância até a estação", "km", "numero", "contexto", INMET, ""],
    ["chuva_24h_mm", "Chuva nas 24 h antes da coleta (estação)", "mm", "numero", "covariavel", INMET, "estação (ver distância)"],
    ["chuva_24h_horas", "Horas com dado nas 24 h", "h", "numero", "contexto", INMET, ""],
    ["chuva_72h_mm", "Chuva nas 72 h antes da coleta (estação)", "mm", "numero", "covariavel", INMET, "estação (ver distância)"],
    ["chuva_72h_horas", "Horas com dado nas 72 h", "h", "numero", "contexto", INMET, ""],
    ["chuva_modelo_24h_mm", "Chuva estimada nas 24 h antes da coleta (modelo)", "mm", "numero", "covariavel", POWER, RES_POWER],
    ["chuva_modelo_24h_horas", "Horas com estimativa nas 24 h", "h", "numero", "contexto", POWER, RES_POWER],
    ["chuva_modelo_72h_mm", "Chuva estimada nas 72 h antes da coleta (modelo)", "mm", "numero", "covariavel", POWER, RES_POWER],
    ["chuva_modelo_72h_horas", "Horas com estimativa nas 72 h", "h", "numero", "contexto", POWER, RES_POWER],
    ["avisos_n", "Avisos meteorológicos aplicáveis ao ponto", "", "numero", "contexto", "INMET, avisos (CAP)", ""],
    ["avisos_eventos", "Eventos dos avisos", "", "texto", "contexto", "INMET, avisos (CAP)", ""],
    ["seca_classe", "Classe do Monitor de Secas", "", "categoria", "covariavel", "ANA, Monitor de Secas", "mapa mensal"],
    ["seca_edicao", "Edição do Monitor de Secas", "", "texto", "contexto", "ANA, Monitor de Secas", ""]
  ].map(entrada);

  // ------------------------------------------------------------ geociências --
  var DIC_GEO_DATA = [
    ["geo_data_referencia", "Fim da janela dos índices espectrais", "", "data", "contexto", "GeoMaker Solo", ""],
    ["geo_origem_data", "Origem dessa data (exif, arquivo, informada ou analise)", "", "categoria", "contexto", "GeoMaker Solo", ""]
  ].map(entrada);

  // ------------------------------------------------------------ laboratório --
  var FAIXAS = {
    lab_ph: [0, 14], lab_v: [0, 100], lab_ctc: [0, 200], lab_argila: [0, 100], lab_m: [0, 100],
    lab_mo: [0, 1000], lab_p: [0, 10000], lab_k: [0, 10000], produtividade: [0, 300000]
  };
  var LABORATORIO = Object.keys(Pred.ALVOS).map(function (k) {
    var a = Pred.ALVOS[k], f = FAIXAS[k];
    return { campo: k, rotulo: a.rotulo, unidade: a.unidade, min: f[0], max: f[1] };
  });
  var CAMPOS_LAB = LABORATORIO.map(function (x) { return x.campo; });
  var POR_LAB = {};
  LABORATORIO.forEach(function (x) { POR_LAB[x.campo] = x; });
  var DIC_LAB = LABORATORIO.map(function (x) {
    return { campo: x.campo, rotulo: x.rotulo, unidade: x.unidade, tipo: "numero", uso: "alvo",
      fonte: x.campo === "produtividade" ? "informada (colheita)" : "laboratório (informado)", resolucao: "amostra" };
  }).concat([
    ["lab_origem", "Origem dos valores de laboratório", "", "categoria", "contexto", "GeoMaker Solo", ""],
    ["lab_salvo_em", "Gravação dos valores de laboratório (UTC)", "", "data", "contexto", "GeoMaker Solo", ""]
  ].map(entrada));

  var DICIONARIO = DIC_ANALISE.concat(DIC_METEO, Territorio.VARIAVEIS, DIC_GEO_DATA, Geo.VARIAVEIS, DIC_LAB);
  var COLUNAS = DICIONARIO.map(function (v) { return v.campo; });
  if (DIC_METEO.map(function (v) { return v.campo; }).join() !== Meteo.CAMPOS_VARIAVEIS.join()) {
    throw new Error("variaveis.js: o dicionário da meteorologia não confere com GeoMeteo.CAMPOS_VARIAVEIS");
  }

  function colunas() { return COLUNAS.slice(); }
  function dicionario() { return DICIONARIO.map(function (v) { return Object.assign({}, v); }); }
  function numericas(usos) {
    return DICIONARIO.filter(function (v) { return v.tipo === "numero" && usos.indexOf(v.uso) >= 0; }).map(function (v) { return v.campo; });
  }
  function categorias() {
    return DICIONARIO.filter(function (v) { return v.tipo === "categoria" && (v.uso === "covariavel" || v.uso === "estimativa_app"); })
      .map(function (v) { return v.campo; });
  }

  // ----------------------------------------------------------------- tabela --
  // a meteorologia é guardada pela hora da análise com milissegundos e a análise com "+00:00": a chave é o segundo
  function chaveHora(s) { return String(s === null || s === undefined ? "" : s).slice(0, 19); }
  function valorOuNulo(v) { return v === undefined ? null : v; }

  /* Último levantamento de cada tipo por análise (pela lista "analises"; o mais recente pelo consultado_em). */
  function indiceLevantamentos(levantamentos) {
    var por = { territorio: {}, geociencias: {} };
    (levantamentos || []).forEach(function (l) {
      if (!l || !por[l.tipo]) return;
      (l.analises || []).forEach(function (id) {
        var atual = por[l.tipo][id];
        if (!atual || String(l.consultado_em) > String(atual.consultado_em)) por[l.tipo][id] = l;
      });
    });
    return por;
  }

  function linhas(banco) {
    banco = banco || {};
    var analises = banco.analises || [], meteo = banco.meteo || [], porHora = {}, usadas = {};
    var levs = indiceLevantamentos(banco.levantamentos), lab = {};
    meteo.forEach(function (x) { porHora[chaveHora(x.id)] = x; });
    (banco.laboratorio || []).forEach(function (r) { if (r && r.id) lab[r.id] = r; });

    function linha(a, x) {
      var g = (a && a.registro) || {}, out = {};
      COLUNAS.forEach(function (k) { out[k] = null; });
      if (a) {
        out.analise_id = a.id; out.analise_utc = valorOuNulo(a.criado_em); out.origem = valorOuNulo(a.origem);
        COLUNAS_ANALISE.slice(3).forEach(function (k) {
          var v = g[k];
          out[k] = v === undefined || v === "" ? null : v;
        });
      } else out.analise_utc = x.id;
      var h = (x && x.hist) || {}, revs = h.revisoes || [], aprov = revs.filter(function (r) { return r.aprovada_em; });
      var rv = aprov.length ? aprov[aprov.length - 1] : revs[revs.length - 1];
      var m = Meteo.variaveis(h.coleta, rv);
      if (!rv) m.meteo_aprovada = null;  // sem revisão não há o que aprovar: ausência, não "não aprovada"
      if (m.latitude === null && typeof g.latitude === "number" && typeof g.longitude === "number") { m.latitude = g.latitude; m.longitude = g.longitude; }
      Object.keys(m).forEach(function (k) { out[k] = m[k]; });
      var t = a ? levs.territorio[a.id] : null, geo = a ? levs.geociencias[a.id] : null, l = a ? lab[a.id] : null;
      if (t) {
        var vt = Territorio.variaveis(t.resultado, t.resultado ? t.resultado.terreno : null);
        Object.keys(vt).forEach(function (k) { out[k] = vt[k]; });
      }
      if (geo) {
        var vg = Geo.variaveis(geo.resultado);
        Object.keys(vg).forEach(function (k) { out[k] = vg[k]; });
        out.geo_data_referencia = valorOuNulo(geo.data_referencia);
        out.geo_origem_data = valorOuNulo(geo.origem_data);
      }
      if (l) {
        var vals = l.valores || {};
        CAMPOS_LAB.forEach(function (k) { out[k] = typeof vals[k] === "number" && isFinite(vals[k]) ? vals[k] : null; });
        out.lab_origem = valorOuNulo(l.origem);
        out.lab_salvo_em = valorOuNulo(l.salvo_em);
      }
      return out;
    }

    var tabela = analises.map(function (a) {
      var x = a.origem === "amostra" ? porHora[chaveHora(a.criado_em)] : null;
      if (x) usadas[x.id] = true;
      return linha(a, x);
    });
    meteo.forEach(function (x) { if (!usadas[x.id]) tabela.push(linha(null, x)); });
    return tabela;
  }

  function resumo(tabela) {
    var r = { analises: 0, com_coordenadas: 0, com_territorio: 0, com_geociencias: 0, com_laboratorio: 0, laboratorio: {} };
    CAMPOS_LAB.forEach(function (k) { r.laboratorio[k] = 0; });
    (tabela || []).forEach(function (l) {
      if (!l.analise_id) return;
      r.analises++;
      if (typeof l.latitude === "number" && typeof l.longitude === "number") r.com_coordenadas++;
      if (l.terr_consulta_utc) r.com_territorio++;
      if (l.geo_consulta_utc) r.com_geociencias++;
      var algum = false;
      CAMPOS_LAB.forEach(function (k) { if (typeof l[k] === "number") { r.laboratorio[k]++; algum = true; } });
      if (algum) r.com_laboratorio++;
    });
    return r;
  }

  /* Pontos das análises sem levantamento. dataLocal(iso) → "AAAA-MM-DD" no fuso do aparelho (padrão: o dia UTC). */
  function pendentes(banco, dataLocal) {
    banco = banco || {};
    dataLocal = dataLocal || function (iso) { return String(iso).slice(0, 10); };
    var levs = indiceLevantamentos(banco.levantamentos), porHora = {}, terr = [], geo = [], idxT = {}, idxG = {}, sem = 0;
    (banco.meteo || []).forEach(function (x) { porHora[chaveHora(x.id)] = x; });
    (banco.analises || []).forEach(function (a) {
      var g = a.registro || {}, lat = g.latitude, lon = g.longitude;
      if (typeof lat !== "number" || typeof lon !== "number" || !isFinite(lat) || !isFinite(lon)) { sem++; return; }
      var ponto = lat.toFixed(6) + "," + lon.toFixed(6);
      if (!levs.territorio[a.id]) {
        if (!idxT[ponto]) { idxT[ponto] = { ponto: ponto, lat: lat, lon: lon, analises: [] }; terr.push(idxT[ponto]); }
        idxT[ponto].analises.push(a.id);
      }
      if (!levs.geociencias[a.id]) {
        var x = a.origem === "amostra" ? porHora[chaveHora(a.criado_em)] : null, c = x && x.hist ? x.hist.coleta : null;
        var data, origem;
        if (c && c.data_hora_utc) { data = dataLocal(c.data_hora_utc); origem = c.origem_hora || "analise"; }
        else { data = dataLocal(a.criado_em); origem = "analise"; }
        var k = ponto + "|" + data + "|" + origem;
        if (!idxG[k]) { idxG[k] = { ponto: ponto, lat: lat, lon: lon, data: data, origem_data: origem, analises: [] }; geo.push(idxG[k]); }
        idxG[k].analises.push(a.id);
      }
    });
    return { territorio: terr, geociencias: geo, sem_coordenadas: sem };
  }

  // ------------------------------------------------------------ laboratório --
  function fmtFaixa(x) {
    function n(v) { return String(v).replace(".", ","); }
    return n(x.min) + " a " + n(x.max) + (x.unidade === "%" ? "%" : x.unidade ? " " + x.unidade : "");
  }

  /* Valor de uma coluna de laboratório: {valor} (nulo quando vazio) ou {motivo} da recusa. */
  function valorLab(coluna, bruto) {
    var x = POR_LAB[coluna];
    if (!x) return { motivo: "coluna desconhecida" };
    if (bruto === null || bruto === undefined) return { valor: null };
    var v;
    if (typeof bruto === "number") v = bruto;
    else {
      var t = String(bruto).trim();
      if (!t) return { valor: null };
      if (!/^[-+]?\d+([.,]\d+)?$/.test(t)) return { motivo: "não é número (o app não interpreta limite de detecção nem separador de milhar)" };
      v = Number(t.replace(",", "."));
    }
    if (!isFinite(v)) return { motivo: "não é número" };
    if (v < x.min || v > x.max) return { motivo: "fora da faixa (" + fmtFaixa(x) + ")" };
    return { valor: v };
  }

  function normalAmostra(s) { return String(s === null || s === undefined ? "" : s).trim().toLowerCase(); }

  /* Registros de um CSV com a linha do arquivo em que cada um começa (aspas podem conter quebra de linha). */
  function registrosCSV(texto, sep) {
    var regs = [], campos = [], campo = "", aspas = false, linha = 1, inicio = 1;
    for (var i = 0; i < texto.length; i++) {
      var c = texto.charAt(i);
      if (aspas) {
        if (c === '"') {
          if (texto.charAt(i + 1) === '"') { campo += '"'; i++; } else aspas = false;
        } else {
          if (c === "\n") linha++;
          campo += c;
        }
      } else if (c === '"') aspas = true;
      else if (c === sep) { campos.push(campo); campo = ""; }
      else if (c === "\n") { campos.push(campo); regs.push({ linha: inicio, campos: campos }); campos = []; campo = ""; linha++; inicio = linha; }
      else if (c !== "\r") campo += c;
    }
    if (campo !== "" || campos.length) { campos.push(campo); regs.push({ linha: inicio, campos: campos }); }
    return regs;
  }

  /* CSV de laboratório: {colunas, desconhecidas, linhas: [{numero, analise_id, amostra, valores, recusados}], erro}.
   * O separador (vírgula, ponto e vírgula ou tabulação) é o que dá mais colunas no cabeçalho, como na planilha do lote. */
  function lerLaboratorio(texto) {
    var r = { colunas: [], desconhecidas: [], linhas: [], erro: null };
    texto = String(texto === null || texto === undefined ? "" : texto).replace(/^\ufeff/, "");
    if (!texto.trim()) { r.erro = "Planilha vazia."; return r; }
    var sep = ",", melhor = -1, primeira = texto.split(/\r?\n/)[0];
    [",", ";", "\t"].forEach(function (s) {
      var n = (registrosCSV(primeira, s)[0] || { campos: [] }).campos.length;
      if (n > melhor) { melhor = n; sep = s; }
    });
    var regs = registrosCSV(texto, sep), nomes = regs[0].campos.map(function (n) { return n.trim(); }), papel = [];
    nomes.forEach(function (n, i) {
      var k = n.toLowerCase();
      if (k === "analise_id" || k === "amostra") papel[i] = k;
      else if (POR_LAB[k]) { papel[i] = k; if (r.colunas.indexOf(k) < 0) r.colunas.push(k); }
      else if (k) r.desconhecidas.push(n);
    });
    if (papel.indexOf("analise_id") < 0 && papel.indexOf("amostra") < 0) { r.erro = "A planilha precisa da coluna analise_id ou amostra."; return r; }
    if (!r.colunas.length) { r.erro = "Nenhuma coluna de laboratório (" + CAMPOS_LAB.join(", ") + ")."; return r; }
    r.colunas.sort(function (a, b) { return CAMPOS_LAB.indexOf(a) - CAMPOS_LAB.indexOf(b); });
    regs.slice(1).forEach(function (reg) {
      if (!reg.campos.some(function (v) { return v.trim(); })) return;  // linha em branco
      var l = { numero: reg.linha, analise_id: null, amostra: null, valores: {}, recusados: [] };
      papel.forEach(function (k, i) {
        if (!k) return;
        var bruto = reg.campos[i] === undefined ? "" : reg.campos[i];
        if (k === "analise_id" || k === "amostra") { l[k] = bruto.trim() || null; return; }
        var v = valorLab(k, bruto);
        if (v.motivo) l.recusados.push({ coluna: k, valor: bruto.trim(), motivo: v.motivo });
        else if (v.valor !== null) l.valores[k] = v.valor;
      });
      r.linhas.push(l);
    });
    return r;
  }

  /* Liga cada linha da planilha a uma análise do banco (seção 4.3). */
  function parear(linhasLab, analises) {
    var porId = {}, porAmostra = {};
    (analises || []).forEach(function (a) {
      porId[a.id] = a;
      var k = normalAmostra(a.registro && a.registro.amostra);
      if (k) (porAmostra[k] = porAmostra[k] || []).push(a.id);
    });
    var out = (linhasLab || []).map(function (l) {
      var r = { numero: l.numero, situacao: "ok", analise_id: null };
      if (!Object.keys(l.valores || {}).length) { r.situacao = "sem_valores"; return r; }
      if (l.analise_id) {
        var a = porId[l.analise_id];
        if (!a) { r.situacao = "nao_encontrada"; return r; }
        r.analise_id = a.id;
        var am = a.registro ? a.registro.amostra : null;
        if (l.amostra && normalAmostra(l.amostra) !== normalAmostra(am)) {
          r.aviso = "a amostra da planilha (" + l.amostra + ") difere da amostra da análise (" + (am || "sem código") + ")";
        }
        return r;
      }
      var c = porAmostra[normalAmostra(l.amostra)] || [];
      if (!c.length) r.situacao = "nao_encontrada";
      else if (c.length > 1) { r.situacao = "ambigua"; r.candidatos = c.slice(); }
      else r.analise_id = c[0];
      return r;
    });
    var conta = {};
    out.forEach(function (r) { if (r.situacao === "ok") conta[r.analise_id] = (conta[r.analise_id] || 0) + 1; });
    out.forEach(function (r) { if (r.situacao === "ok" && conta[r.analise_id] > 1) r.situacao = "duplicada"; });
    return out;
  }

  function contarPareamento(p) {
    var c = { ok: 0, nao_encontrada: 0, ambigua: 0, duplicada: 0, sem_valores: 0 };
    (p || []).forEach(function (r) { c[r.situacao]++; });
    return c;
  }

  function ordenarValores(v) {
    var out = {};
    CAMPOS_LAB.forEach(function (k) { if (typeof v[k] === "number" && isFinite(v[k])) out[k] = v[k]; });
    return out;
  }
  function iguais(a, b) {
    var ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(function (k) { return b[k] === a[k]; });
  }

  /* Registro novo de laboratório (seção 4.3). info: {id, amostra, origem, arquivo, salvo_em, app_versao, substituir}. */
  function mesclarLaboratorio(anterior, valores, info) {
    info = info || {};
    var base = anterior ? anterior.valores || {} : {};
    var novos = ordenarValores(info.substituir ? valores || {} : Object.assign({}, base, ordenarValores(valores || {})));
    if (anterior && iguais(novos, ordenarValores(base))) return anterior;
    if (!anterior && !Object.keys(novos).length) return null;
    var hist = anterior ? (anterior.anteriores || []).concat([{ valores: Object.assign({}, anterior.valores || {}), origem: valorOuNulo(anterior.origem),
      arquivo: valorOuNulo(anterior.arquivo), salvo_em: valorOuNulo(anterior.salvo_em), app_versao: valorOuNulo(anterior.app_versao) }]) : [];
    return { id: info.id || (anterior && anterior.id) || null, amostra: valorOuNulo(info.amostra || (anterior && anterior.amostra) || null),
      valores: novos, origem: valorOuNulo(info.origem), arquivo: info.arquivo || null, salvo_em: valorOuNulo(info.salvo_em),
      app_versao: valorOuNulo(info.app_versao), anteriores: hist };
  }

  // ---------------------------------------------------------------------- CSV --
  function celula(v) {
    if (v === null || v === undefined || (typeof v === "number" && !isFinite(v))) return "";
    if (typeof v === "boolean") return v ? "1" : "0";
    var t = String(v);
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  /* CSV com vírgula, ponto decimal e 1/0 (sem BOM: quem grava o arquivo põe). */
  function csv(tabela, cols) {
    cols = cols || COLUNAS;
    return [cols.map(celula).join(",")].concat((tabela || []).map(function (l) {
      return cols.map(function (k) { return celula(l[k]); }).join(",");
    })).join("\n") + "\n";
  }
  function dicionarioCSV() {
    var cols = ["campo", "rotulo", "unidade", "tipo", "uso", "fonte", "resolucao"];
    return csv(DICIONARIO, cols);
  }

  return {
    COLUNAS_ANALISE: COLUNAS_ANALISE, LABORATORIO: LABORATORIO, CAMPOS_LAB: CAMPOS_LAB,
    colunas: colunas, dicionario: dicionario, numericas: numericas, categorias: categorias,
    linhas: linhas, resumo: resumo, pendentes: pendentes,
    valorLab: valorLab, lerLaboratorio: lerLaboratorio, parear: parear, contarPareamento: contarPareamento,
    mesclarLaboratorio: mesclarLaboratorio, csv: csv, dicionarioCSV: dicionarioCSV
  };
});
