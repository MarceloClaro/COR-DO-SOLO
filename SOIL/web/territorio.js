/*
 * GeoMaker Solo – levantamento automático do território pelo ponto da amostra.
 *
 * O Mapa do Registro de Imóveis (ONR) não tem API. Este módulo consulta, de graça, os serviços
 * públicos que publicam as mesmas camadas (ANM/SIGMINE, SICAR, IBAMA) e o meio físico do ponto
 * (geologia, geomorfologia, solos e vegetação do IBGE, SoilGrids, MODIS e o relevo dos Terrain
 * Tiles), e monta os mapas do laudo: solos, geologia, vegetação, NDVI, topográfico e de declive.
 *
 * Espelho de geomaker_solo/territorio.py: as funções sem rede têm teste de paridade.
 * Só as coordenadas saem do aparelho; campos com nome ou CPF de pessoas nunca são pedidos.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoTerritorio = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var T = null, CLASSES = null, FONTES = [], POR_ID = {}, MAPAS = null, MINERALOGIA = null, BIOMASSA = null;
  var relacaoTextural = null;
  var MAX_ITENS = 5, RAD = Math.PI / 180, GRAU = 180 / Math.PI;
  var LUZ = [-0.5, 0.5, 0.7071067811865476];
  var SETORES = ["norte", "nordeste", "leste", "sudeste", "sul", "sudoeste", "oeste", "noroeste"];
  /* Os oito mapas do laudo, na ordem das figuras (docs/AGUA_SOLO_ESPEC.md, seção 3). Os títulos do WMS vêm de territorio.json. */
  var ORDEM_MAPAS = ["pedologia", "geologia", "topografia", "declive", "drenagem", "vegetacao", "ndvi", "magnetismo"];
  var TITULOS_MAPAS = { topografia: "Mapa topográfico", declive: "Mapa de declive", drenagem: "Mapa de drenagem",
    magnetismo: "Anomalia magnética a 4 km de altitude (EMAG2v3)" };
  var MAX_MAPAS = 30;
  // o menor intervalo entre composições do MODIS, na virada do ano (dias)
  var DIA = 864e5, ENTRE_COMPOSICOES = 13;
  // s: os pedidos de uma série do MODIS cabem no que o laudo espera pelos mapas
  var SERIE_INTEIRA = 120;
  // o que costuma passar logo, nas palavras de motivoDoErro, e a pausa antes do segundo pedido (ms)
  var PASSAGEIRO = /^(HTTP 50[234]|falha de rede)$/, ESPERA_REPETIR = 1500;

  function iniciar(dados, motor) {
    T = dados.territorio;
    CLASSES = dados.classes;
    FONTES = T.fontes;
    POR_ID = {};
    FONTES.forEach(function (f) { POR_ID[f.id] = f; });
    MAPAS = T.mapas;
    MAPAS.wms.forEach(function (m) { TITULOS_MAPAS[m.id] = m.titulo; });
    MINERALOGIA = T.mineralogia;
    BIOMASSA = T.biomassa;
    relacaoTextural = motor && motor.relacaoTextural;
  }

  // ---------------------------------------------------------------- formatação --
  function arred(x) { return x >= 0 ? Math.floor(x + 0.5) : -Math.floor(-x + 0.5); }

  function fmt(x, casas) {
    casas = casas === undefined ? 1 : casas;
    var escala = Math.pow(10, casas), k = Math.floor(Math.abs(x) * escala + 0.5);
    var inteiro = Math.floor(k / escala), frac = k - inteiro * escala;
    var s = (x < 0 && k ? "-" : "") + String(inteiro).replace(/\B(?=(\d{3})+$)/g, ".");
    if (casas && frac) s += "," + (String(frac).padStart(casas, "0")).replace(/0+$/, "");
    return s;
  }

  function espacos(s) { return String(s).split(/\s+/).filter(function (p) { return p !== ""; }).join(" "); }

  function textoValor(v) {
    if (v === null || v === undefined || typeof v === "boolean") return "—";
    if (typeof v === "number") {
      if (!isFinite(v)) return "—";
      return Number.isInteger(v) ? String(v) : fmt(v, 1);
    }
    // as cartas trazem "muito fraco : até 50m": sem espaço antes da pontuação, e a unidade separada do número
    var s = espacos(v).replace(/ ([:;,])(?= |$)/g, "$1").replace(/( \d+)m(?=[ ,;.)]|$)/g, "$1 m");
    return s || "—";
  }

  function normal(s) {
    return String(s === null || s === undefined ? "" : s).toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function maiuscula(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  function dataBR(iso) {
    var p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : String(iso || "");
  }

  function soma(xs) { var t = 0; xs.forEach(function (x) { t += x; }); return t; }

  // ------------------------------------------------------------------- consultas --
  function coord(x) { return Number(x).toFixed(6); }
  function mesmoPonto(a, b) { return !!a && !!b && coord(a.lat) === coord(b.lat) && coord(a.lon) === coord(b.lon); }

  function montarURL(base, pares) {
    return base + (base.indexOf("?") >= 0 ? "&" : "?") + pares.map(function (p) {
      return p[0] + "=" + encodeURIComponent(String(p[1]));
    }).join("&");
  }

  function diaUTC(hoje) {
    if (hoje instanceof Date) return Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    var p = String(hoje).slice(0, 10).split("-").map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2]);
  }

  /* Data no formato do MODIS: A + ano + dia do ano (A2026305). Recebe milissegundos UTC. */
  function dataModis(ms) {
    var d = new Date(ms), ano = d.getUTCFullYear(), dia = Math.round((ms - Date.UTC(ano, 0, 1)) / 864e5) + 1;
    return "A" + ano + String(dia).padStart(3, "0");
  }

  function diaDoModis(s) { return Date.UTC(Number(s.slice(1, 5)), 0, Number(s.slice(5))); }
  function isoDia(ms) { return new Date(ms).toISOString().slice(0, 10); }

  function urlFonte(fonte, lat, lon, uf, hoje) {
    var x = coord(lon), y = coord(lat), pares;
    if (fonte.tipo === "arcgis") {
      pares = [["geometry", x + "," + y], ["geometryType", "esriGeometryPoint"], ["inSR", "4326"],
        ["spatialRel", "esriSpatialRelIntersects"]];
      if (fonte.raio_m) pares.push(["distance", String(fonte.raio_m)], ["units", "esriSRUnit_Meter"]);
      pares.push(["outFields", fonte.campos.join(",")], ["returnGeometry", "false"], ["f", "json"]);
      return montarURL(fonte.url + "/query", pares);
    }
    if (fonte.tipo === "wfs") {
      var camada = fonte.camada_wfs;
      if (camada.indexOf("{uf}") >= 0) {
        if (!uf) return null;
        camada = camada.replace("{uf}", String(uf).toLowerCase());
      }
      pares = [["service", "WFS"], ["version", "1.0.0"], ["request", "GetFeature"], ["typeName", camada],
        ["outputFormat", "application/json"], ["srsName", "EPSG:4326"], ["maxFeatures", "20"],
        ["propertyName", fonte.campos.concat(fonte.poligono ? [fonte.geometria] : []).join(",")],
        ["cql_filter", "INTERSECTS(" + fonte.geometria + ",POINT(" + x + " " + y + "))"]];
      return montarURL(fonte.url, pares);
    }
    if (fonte.tipo === "soilgrids") {
      pares = [["lon", x], ["lat", y]]
        .concat(fonte.campos.map(function (p) { return ["property", p]; }))
        .concat(fonte.profundidades.map(function (d) { return ["depth", d]; }))
        .concat([["value", "mean"]]);
      return montarURL(fonte.url, pares);
    }
    if (fonte.tipo === "modis") {
      var h = diaUTC(hoje || new Date()), ini, fim;
      if (fonte.anos) {
        var ano = new Date(h).getUTCFullYear();
        ini = Date.UTC(ano - fonte.anos, 0, 1); fim = Date.UTC(ano, 0, 1);
      } else { ini = h - fonte.janela_dias * 864e5; fim = h; }
      pares = [["latitude", y], ["longitude", x], ["band", fonte.banda], ["startDate", dataModis(ini)],
        ["endDate", dataModis(fim)], ["kmAboveBelow", "0"], ["kmLeftRight", "0"]];
      return montarURL(fonte.url, pares);
    }
    throw new Error("tipo de fonte desconhecido: " + fonte.tipo);
  }

  function consultas(lat, lon, uf, hoje) {
    return FONTES.map(function (f) { return { id: f.id, url: urlFonte(f, lat, lon, uf, hoje) }; });
  }

  // --------------------------------------------------------------- interpretação --
  function base(f) { return { id: f.id, camada: f.camada, grupo: f.grupo, fonte: f.fonte, raio_m: f.raio_m }; }

  /* Erro da consulta em palavras: o nome técnico (AbortError, HTTP502) não diz nada a quem lê o laudo. */
  function motivoDoErro(e) {
    var nome = (e && e.name) || "", msg = (e && e.message) || "", http = /^HTTP ?(\d{3})$/.exec(nome);
    if (http) return "HTTP " + http[1];
    if (/^(Abort|Timeout)Error$/.test(nome)) return "tempo esgotado";
    if (/fetch|network|load failed/i.test(msg)) return "falha de rede";
    return /^(Syntax|Type)Error$/.test(nome) ? "resposta que não se lê" : "erro na consulta";
  }

  /* O mapa do ONR não tem NDVI, SoilGrids nem as cartas do IBGE: para essas camadas, a saída é consultar de novo. */
  function saidaDaFalha(grupo) {
    return /^(Meio físico|Vegetação e biomassa)$/.test(grupo) ? "Consulte de novo mais tarde." : "Confira no mapa do ONR.";
  }

  function falha(id, motivo) {
    var r = base(POR_ID[id]);
    r.situacao = "falhou"; r.n = null; r.itens = []; r.alerta = false;
    r.texto = "Sem resposta do serviço (" + (espacos(motivo === null || motivo === undefined ? "" : motivo) || "erro") + "). " + saidaDaFalha(r.grupo);
    return r;
  }

  /* O que o serviço não entregou de uma série do MODIS (buscarSerie), em frase para o fim do texto; vazia quando veio tudo. */
  function lacunas(resposta, anual) {
    var itens = (resposta.puladas || []).map(function (d) { return anual ? "ano de " + d.slice(0, 4) : "composição de " + dataBR(d); })
      .concat((resposta.sem_resposta || []).map(function (p) { return "período de " + dataBR(p[0]) + " a " + dataBR(p[1]); }));
    return itens.length ? " Ficou de fora, por falha do serviço: " + itens.join("; ") + "." : "";
  }

  /* O serviço respondeu, mas o pixel não tem valor (água, área urbana, solo exposto) ou o período não tem composição do satélite:
   * não é falha, e o texto traz o motivo que a fonte informa. Sem leitura nenhuma do pixel na resposta, devolve nulo. */
  function semValor(f, resposta) {
    var camadas = (resposta.properties || {}).layers, lidas = 0, classe = null;
    if (f.tipo === "soilgrids") lidas = Array.isArray(camadas) ? camadas.length : 0;
    else if (Array.isArray(resposta.subset)) resposta.subset.forEach(function (s) {
      var v = (s.data || [])[0];
      if (typeof v !== "number") return;
      lidas++;
      classe = (f.classes_sem_valor || {})[v] || classe;
    });
    if (!lidas && !resposta.sem_composicao) return null;
    var r = base(f);
    r.situacao = "sem_dados"; r.n = 0; r.itens = []; r.alerta = false;
    r.texto = "O serviço respondeu, mas não há " + (!lidas ? "composição do satélite no período consultado" : "valor neste pixel: " +
      (classe ? "a NASA o classifica como " + classe + " e não calcula a produção primária ali" : f.sem_valor)) + "." + lacunas(resposta, f.anos);
    return r;
  }

  function rotulo(fonte, attrs) {
    var valores = fonte.valores || {};
    return fonte.rotulo.replace(/\{(\w+)\}/g, function (_, k) {
      var v = attrs[k], tr = valores[k];
      if (tr && Object.prototype.hasOwnProperty.call(tr, String(v))) v = tr[String(v)];
      return textoValor(v);
    }).replace(/: —$/, "");
  }

  /* Rótulo e fase de cada feição de uma camada com fase (dados.feicoes), sem repetir rótulo e sem cortar em cinco:
   * a triagem do crédito rural precisa ver todas. Fase ausente, vazia ou que não é texto vira nula. */
  function feicoesComFase(f, attrs) {
    var vistos = [], lista = [];
    attrs.forEach(function (a) {
      var t = rotulo(f, a), v = a[f.fase];
      if (vistos.indexOf(t) >= 0) return;
      vistos.push(t);
      lista.push({ rotulo: t, fase: typeof v === "string" ? espacos(v) || null : null });
    });
    return lista;
  }

  function textoLista(raio, itens, n) {
    var lista = itens.slice(0, MAX_ITENS).join("; ") + (n > MAX_ITENS ? " e mais " + (n - MAX_ITENS) : "");
    if (raio) {
      var km = textoValor(raio / 1000);
      return n ? n + " num raio de " + km + " km: " + lista + "." : "Nada num raio de " + km + " km.";
    }
    return n ? "No ponto: " + lista + "." : "Nada no ponto.";
  }

  function codigoPorSimbolo(simbolo) {
    var m = /^[A-Z]+/.exec(simbolo || ""), letras = m ? m[0] : "";
    for (var k = letras.length; k > 0; k--) if (Object.prototype.hasOwnProperty.call(CLASSES, letras.slice(0, k))) return letras.slice(0, k);
    return null;
  }

  function codigoPorNome(parte) {
    var p = normal(espacos(parte).replace(/^[A-Z]\s+/, "")), melhor = null, tam = 0;
    Object.keys(CLASSES).forEach(function (cod) {
      var nome = normal(CLASSES[cod].nome);
      if (p.indexOf(nome) === 0 && nome.length > tam) { melhor = cod; tam = nome.length; }
    });
    return melhor;
  }

  function ordemApp(codigo) {
    var cl = CLASSES[codigo];
    return cl ? normal(cl.ordem).replace(/S+$/, "") : null;
  }

  function str(v) { return v === null || v === undefined ? "" : String(v); }

  function unidadePedologica(a) {
    var legenda = espacos(str(a.legenda));
    var comp = espacos(["componente", "component1", "component2", "component3"].map(function (k) { return str(a[k]); }).join(""));
    var simbolo = legenda.indexOf(" - ") >= 0 ? legenda.split(" - ")[0].trim() : "";
    var componentes = [];
    (comp ? comp.split(" + ") : []).forEach(function (parte) {
      var c = codigoPorNome(parte);
      if (c && componentes.indexOf(c) < 0) componentes.push(c);
    });
    return { legenda: legenda, simbolo: simbolo, codigo: codigoPorSimbolo(simbolo), componentes: componentes,
      ordem: normal(a.ordem).trim() || null, textura: textoValor(a.textura), relevo: textoValor(a.relevo) };
  }

  function mediaCamadas(valores, espessuras) {
    if (valores.some(function (v) { return v === null || v === undefined; })) return null;
    return soma(valores.map(function (v, i) { return v * espessuras[i]; })) / soma(espessuras);
  }

  function resumoSoilgrids(resposta) {
    var camadas = resposta && resposta.properties && resposta.properties.layers;
    if (!Array.isArray(camadas)) return null;
    var val = {};
    camadas.forEach(function (c) {
      var fator = (c.unit_measure || {}).d_factor || 1, v = {};
      (c.depths || []).forEach(function (d) { v[d.label] = d.values.mean === null || d.values.mean === undefined ? null : d.values.mean / fator; });
      val[c.name] = v;
    });
    function media(prop, faixas, esp) {
      var v = val[prop] || {};
      return mediaCamadas(faixas.map(function (f) { return v[f]; }), esp);
    }
    var sup = ["0-5cm", "5-15cm", "15-30cm"], espSup = [5, 10, 15];
    var a = media("clay", sup, espSup), b = media("clay", ["30-60cm", "60-100cm"], [30, 40]);
    var ph = media("phh2o", sup, espSup), co = media("soc", sup, espSup);
    if (a === null && b === null && ph === null && co === null) return null;
    var partes = [], rt = null, atende = null;
    if (a !== null && b !== null && a > 0) {
      rt = b / a;
      var regra = relacaoTextural ? relacaoTextural(a, b) : null;
      atende = regra ? regra.atende_b_textural : null;
      partes.push("argila ≈ " + fmt(a, 0) + "% em 0–30 cm e ≈ " + fmt(b, 0) + "% em 30–100 cm (relação B/A ≈ " + fmt(rt, 2) +
        (atende ? "; pela regra do SiBCS, sugere B textural)" : "; não sugere B textural pelo gradiente)"));
    }
    if (ph !== null) partes.push("pH em água ≈ " + fmt(ph, 1));
    if (co !== null) partes.push("carbono orgânico ≈ " + fmt(co, 0) + " g/kg em 0–30 cm");
    return { argila_a: a, argila_b: b, relacao: rt, atende_b_textural: atende, ph: ph, carbono_g_kg: co,
      texto: "SoilGrids (ISRIC, pixel de 250 m; estimativa de mapa global, não medição): " + partes.join("; ") + "." };
  }

  function classeNDVI(v) {
    for (var i = 0; i < BIOMASSA.ndvi.length; i++) {
      var c = BIOMASSA.ndvi[i];
      if (c.ate === null || v < c.ate) return c.texto;
    }
    return "";
  }

  function resumoModis(fonte, resposta) {
    var serie = resposta && resposta.subset;
    if (!Array.isArray(serie)) return null;
    var lo = fonte.validos[0], hi = fonte.validos[1], pontos = [];
    serie.forEach(function (s) {
      var dados = s.data || [], v = dados.length ? dados[0] : null;
      if (typeof v === "number" && v >= lo && v <= hi) pontos.push([String(s.calendar_date === undefined ? "" : s.calendar_date), v * fonte.escala]);
    });
    if (!pontos.length) return null;
    var vals = pontos.map(function (p) { return p[1]; }), media = soma(vals) / vals.length;
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    if (fonte.id === "ndvi") {
      var cl = classeNDVI(media);
      return { media: media, min: mn, max: mx, n: vals.length, de: pontos[0][0], ate: pontos[pontos.length - 1][0],
        ultimo: vals[vals.length - 1], classe: cl,
        texto: "NDVI médio " + fmt(media, 2) + " (mínimo " + fmt(mn, 2) + ", máximo " + fmt(mx, 2) + ") em " + vals.length +
          " composições de 16 dias, de " + dataBR(pontos[0][0]) + " a " + dataBR(pontos[pontos.length - 1][0]) + ": " + cl + "." };
    }
    var fc = BIOMASSA.fracao_carbono, ms = media * 10 / fc;
    var anos = pontos.map(function (p) { return p[0].slice(0, 4); });
    var periodo = anos.length === 1 ? anos[0] : anos[0] + "–" + anos[anos.length - 1];
    return { media_kgc_m2: media, ms_t_ha_ano: ms, anos: anos,
      texto: "Produção primária líquida média de " + fmt(media, 2) + " kg C/m² por ano (" + periodo + ") ≈ " + fmt(ms, 1) +
        " t de matéria seca/ha por ano (fração de carbono " + fmt(fc, 2) + "). É a biomassa produzida a cada ano, não o estoque em pé." };
  }

  function interpretar(id, resposta) {
    var f = POR_ID[id];
    if (!resposta || typeof resposta !== "object" || Array.isArray(resposta)) return falha(id, "resposta inválida");
    if (Object.prototype.hasOwnProperty.call(resposta, "error")) {
      var erro = resposta.error;
      return falha(id, erro && typeof erro === "object" ? erro.message : erro);
    }
    var r = base(f);
    if (f.tipo === "soilgrids" || f.tipo === "modis") {
      var s = f.tipo === "soilgrids" ? resumoSoilgrids(resposta) : resumoModis(f, resposta);
      if (!s) return semValor(f, resposta) || falha(id, "sem dados no pixel");
      ["puladas", "sem_resposta"].forEach(function (k) { if ((resposta[k] || []).length) s[k] = resposta[k]; });
      r.situacao = "ok"; r.n = 1; r.itens = []; r.alerta = false; r.texto = s.texto + lacunas(resposta, f.anos); r.dados = s;
      return r;
    }
    var feicoes = resposta.features;
    if (!Array.isArray(feicoes)) return falha(id, "resposta inválida");
    var chave = f.tipo === "arcgis" ? "attributes" : "properties";
    var attrs = feicoes.map(function (x) { return (x && typeof x === "object" ? x[chave] : null) || {}; });
    var itens = [];
    attrs.forEach(function (a) { var t = rotulo(f, a); if (itens.indexOf(t) < 0) itens.push(t); });
    var n = itens.length;
    r.situacao = "ok"; r.n = n; r.itens = itens.slice(0, MAX_ITENS); r.alerta = !!(f.atencao && n);
    r.texto = textoLista(f.raio_m, itens, n);
    if (attrs.length) {
      var a = attrs[0];
      if (id === "municipio") r.dados = { nome: textoValor(a.NMMunicipio), uf: textoValor(a.SGEstado), ibge: textoValor(a.CDMunicipio) };
      else if (id === "pedologia") r.dados = unidadePedologica(a);
      else if (id === "geologia") {
        var litos = ["nm_lito1", "nm_lito2", "nm_lito3", "nm_lito4"].filter(function (k) { return a[k] && String(a[k]).trim(); })
          .map(function (k) { return espacos(a[k]); });
        r.dados = { unidade: textoValor(a.nm_unidade), sigla: textoValor(a.letra_simb), litos: litos, tempo: textoValor(a.nm_tempo_g) };
      } else if (id === "vegetacao") r.dados = { legenda: textoValor(a.legenda), original: textoValor(a.nm_pretet) };
      else if (id === "geomorfologia") r.dados = { unidade: textoValor(a.nm_unidade), regiao: textoValor(a.nm_regiao) };
    }
    if (id === "car") r.dados = { imoveis: imoveisCar(attrs) };
    if (f.poligono) r.dados = Object.assign(r.dados || {}, { poligonos: poligonosDe(id, feicoes) });
    if (f.fase) r.dados = { feicoes: feicoesComFase(f, attrs) };
    return r;
  }

  /* Coordenadas de um Polygon ou MultiPolygon do GeoJSON no formato de um MultiPolygon, a 6 casas e com os anéis
   * fechados; null se a geometria não for válida (IMOVEL_USO_ESPEC, P2). */
  function geometriaMulti(g) {
    if (!g || typeof g !== "object") return null;
    var partes = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : null;
    if (!Array.isArray(partes) || !partes.length) return null;
    var out = [];
    for (var p = 0; p < partes.length; p++) {
      if (!Array.isArray(partes[p]) || !partes[p].length) return null;
      var aneis = [];
      for (var k = 0; k < partes[p].length; k++) {
        var a = partes[p][k], anel = [];
        if (!Array.isArray(a) || a.length < 4) return null;
        for (var i = 0; i < a.length; i++) {
          var v = a[i];
          if (!Array.isArray(v) || v.length < 2 || numeroOuNulo(v[0]) === null || numeroOuNulo(v[1]) === null) return null;
          anel.push([arred(v[0] * 1e6) / 1e6, arred(v[1] * 1e6) / 1e6]);
        }
        var u = anel[anel.length - 1];
        if (u[0] !== anel[0][0] || u[1] !== anel[0][1]) anel.push(anel[0].slice());
        aneis.push(anel);
      }
      out.push(aneis);
    }
    return out;
  }

  /* Polígonos do CAR e do SIGEF com o código, a situação, a área declarada e os módulos fiscais (só no CAR). */
  function poligonosDe(id, feicoes) {
    var lista = [];
    feicoes.forEach(function (x) {
      var g = x && typeof x === "object" ? geometriaMulti(x.geometry) : null;
      if (!g) return;
      var a = x.properties || {}, car = id === "car";
      lista.push({ codigo: limpoOuNulo(car ? a.cod_imovel : a.parcela_codigo), situacao: limpoOuNulo(car ? a.status_imovel : a.status),
        area_declarada_ha: numeroOuNulo(car ? a.area : a.area_hectares), modulos_fiscais: car ? numeroOuNulo(a.m_fiscal) : null, geometria: g });
    });
    return lista;
  }

  /* Texto sem espaços repetidos, ou nulo. (numeroOuNulo fica na seção das variáveis, mais abaixo.) */
  function limpoOuNulo(v) { return v === null || v === undefined ? null : espacos(v) || null; }

  /* Cadastros do CAR no ponto, sem repetir código: a triagem do crédito rural (web/agro.js) usa a situação, o tipo
   * (AST e PCT são coletivos) e os módulos fiscais. */
  function imoveisCar(attrs) {
    var vistos = {}, lista = [];
    attrs.forEach(function (a) {
      var codigo = limpoOuNulo(a.cod_imovel);
      if (!codigo || Object.prototype.hasOwnProperty.call(vistos, codigo)) return;
      vistos[codigo] = true;
      var criado = typeof a.dat_criacao === "string" && /^\d{4}-\d{2}-\d{2}/.test(a.dat_criacao) ? a.dat_criacao.slice(0, 10) : null;
      lista.push({ codigo: codigo, situacao: limpoOuNulo(a.status_imovel), tipo: limpoOuNulo(a.tipo_imovel), area_ha: numeroOuNulo(a.area),
        modulos_fiscais: numeroOuNulo(a.m_fiscal), criado_em: criado });
    });
    return lista;
  }

  // ------------------------------------------------------- cruzamento com o app --
  function cruzarPedologia(unidade, codigoApp) {
    if (!unidade) return null;
    var nomeApp = CLASSES[codigoApp] ? CLASSES[codigoApp].nome : String(codigoApp);
    var texto = "Mapa de solos do IBGE (1:250.000) no ponto: " + (unidade.legenda || "sem legenda");
    var comps = unidade.componentes, principal = comps.length ? comps[0] : unidade.codigo;
    var outros = comps.filter(function (c) { return c !== principal; });
    if (outros.length) texto += " (associação com " + outros.join(", ") + ")";
    texto += ". ";
    if (!principal && !unidade.ordem) return { concordancia: "sem_solo", texto: texto + "A unidade não tem classe de solo (área urbana, água ou rocha)." };
    var app = "O app indicou " + nomeApp + " (" + codigoApp + ")";
    var ordemMapa = principal ? ordemApp(principal) : unidade.ordem, c, t;
    if (codigoApp === principal || codigoApp === unidade.codigo) { c = "classe"; t = app + ", a mesma classe do componente principal da unidade."; }
    else if (comps.indexOf(codigoApp) >= 0) { c = "componente"; t = app + ", que aparece como componente secundário da unidade."; }
    else if (ordemApp(codigoApp) && ordemApp(codigoApp) === ordemMapa) { c = "ordem"; t = app + ": mesma ordem (" + CLASSES[codigoApp].ordem + ") do mapa, com outra subordem."; }
    else {
      c = "diverge";
      t = app + ", que não consta da unidade mapeada. Na escala 1:250.000 cabem inclusões que o mapa não separa: confira o perfil.";
    }
    return { concordancia: c, texto: texto + t };
  }

  function mineralogia(codigoApp, pedologia, geologia, cor) {
    var tab = MINERALOGIA.classes, itens = [];
    if (cor) itens.push({ base: "Cor da amostra (índice de avermelhamento)", texto: cor });
    if (Object.prototype.hasOwnProperty.call(tab, codigoApp)) itens.push({ base: "Classe indicada pelo app (" + codigoApp + ")", texto: maiuscula(tab[codigoApp]) + "." });
    var codMapa = (pedologia || {}).codigo;
    if (codMapa && codMapa !== codigoApp && Object.prototype.hasOwnProperty.call(tab, codMapa)) {
      itens.push({ base: "Unidade do mapa do IBGE (" + (pedologia.simbolo || codMapa) + ")", texto: maiuscula(tab[codMapa]) + "." });
    }
    var litos = (geologia || {}).litos || [];
    if (litos.length) {
      var alvo = normal(litos.join(" ")), regra = null;
      for (var i = 0; i < MINERALOGIA.rochas.length; i++) if (new RegExp(MINERALOGIA.rochas[i].padrao).test(alvo)) { regra = MINERALOGIA.rochas[i]; break; }
      var b = "Rocha de origem: " + litos.slice(0, 3).join(", ");
      itens.push(regra ? { base: b, texto: "Minerais da rocha: " + regra.minerais + ". No solo: " + regra.solo + "." }
        : { base: b, texto: "O app não tem regra de mineralogia para esta rocha; veja a descrição da unidade geológica." });
    }
    if (!itens.length) return null;
    return { itens: itens, nota: "Mineralogia provável, inferida. A confirmação exige difratometria de raios X da fração argila e " +
      "análise química (ataque sulfúrico, índices Ki e Kr)." };
  }

  function biomassa(lev) {
    var por = {};
    lev.resultados.forEach(function (r) { por[r.id] = r; });
    var partes = [], veg = por.vegetacao;
    if (veg && veg.situacao === "ok" && veg.itens.length) partes.push("Mapa de vegetação do IBGE no ponto: " + veg.itens[0] + ".");
    ["ndvi", "npp"].forEach(function (k) { var r = por[k]; if (r && r.situacao === "ok") partes.push(r.texto); });
    if (!partes.length) return null;
    return { texto: partes.join(" "), ndvi: (por.ndvi || {}).dados || null, npp: (por.npp || {}).dados || null };
  }

  function montar(lat, lon, resultados, quando) {
    var por = {};
    resultados.forEach(function (r) { por[r.id] = r; });
    function dados(id) { return (por[id] || {}).dados || null; }
    var lev = { quando: quando, lat: lat, lon: lon, municipio: dados("municipio"), pedologia: dados("pedologia"),
      geologia: dados("geologia"), soilgrids: dados("soilgrids"),
      alertas: resultados.filter(function (r) { return r.alerta; }).length,
      falhas: resultados.filter(function (r) { return r.situacao === "falhou"; }).length,
      resultados: resultados };
    lev.biomassa = biomassa(lev);
    return lev;
  }

  function resumo(lev) {
    var partes = lev.resultados.filter(function (r) { return r.alerta; }).map(function (r) { return r.camada + " (" + r.n + ")"; });
    var t = partes.length ? "Atenção: " + partes.join("; ") + "." : "Nenhuma restrição encontrada nas camadas consultadas.";
    if (lev.falhas) t += " " + lev.falhas + (lev.falhas === 1 ? " serviço" : " serviços") + " sem resposta: consulte de novo mais tarde.";
    return t;
  }

  // ------------------------------------------------------------------------ mapas --
  function janela(lat, lon) {
    var w = MAPAS.janela_graus, wl = w / Math.cos(lat * RAD);
    return [lon - wl, lat - w, lon + wl, lat + w];
  }

  function bbox(lat, lon) { return janela(lat, lon).map(function (v) { return v.toFixed(6); }).join(","); }

  function urlMapa(mapa, lat, lon) {
    var t = String(MAPAS.tamanho_px);
    return montarURL(mapa.url, [["SERVICE", "WMS"], ["VERSION", "1.1.1"], ["REQUEST", "GetMap"], ["LAYERS", mapa.camada], ["STYLES", ""],
      ["SRS", "EPSG:4326"], ["BBOX", bbox(lat, lon)], ["WIDTH", t], ["HEIGHT", t], ["FORMAT", "image/png"]]);
  }

  function urlLegenda(mapa, lat, lon) {
    var t = String(MAPAS.tamanho_px);
    return montarURL(mapa.url, [["SERVICE", "WMS"], ["VERSION", "1.1.1"], ["REQUEST", "GetLegendGraphic"], ["LAYER", mapa.camada],
      ["FORMAT", "image/png"], ["WIDTH", "14"], ["HEIGHT", "14"],
      ["LEGEND_OPTIONS", "hideEmptyRules:true;fontAntiAliasing:true;fontSize:10"],
      ["SRS", "EPSG:4326"], ["BBOX", bbox(lat, lon)], ["SRCWIDTH", t], ["SRCHEIGHT", t]]);
  }

  function branco(px, larg, x, y) {
    var i = (y * larg + x) * 4;
    return px[i + 3] < 10 || Math.min(px[i], px[i + 1], px[i + 2]) > 245;
  }

  /* Linha onde começa a última seção da legenda do GeoServer (só as classes presentes na janela), ou -1. */
  function inicioUltimaSecao(px, larg, alt) {
    if (larg < 12) return -1;
    for (var y = alt - 9; y >= 0; y--) {
      var ok = true, x, k;
      for (x = 2; x < 11 && ok; x++) if (branco(px, larg, x, y) || branco(px, larg, x, y + 8)) ok = false;
      for (k = 0; k < 9 && ok; k++) if (branco(px, larg, 2, y + k) || branco(px, larg, 10, y + k)) ok = false;
      for (k = 1; k < 8 && ok; k++) if (!branco(px, larg, 6, y + k)) ok = false;
      if (ok) return y + 11;
    }
    return -1;
  }

  function larguraUtil(px, larg, alt, y0) {
    var ultimo = 0;
    for (var y = Math.max(0, y0); y < alt; y++) {
      for (var x = larg - 1; x > ultimo; x--) if (!branco(px, larg, x, y)) { ultimo = x; break; }
    }
    return Math.min(larg, ultimo + 4);
  }

  // ---------------------------------------------------------------------- terreno --
  function tilesTerreno(lat, lon) {
    var cfg = MAPAS.terreno, z = cfg.z, n = Math.pow(2, z), la = lat * RAD;
    var px = (lon + 180) / 360 * 256 * n;
    var py = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * 256 * n;
    var mpp = 156543.03392804097 * Math.cos(la) / n, r = Math.ceil(cfg.raio_m / mpp);
    var x0 = Math.floor(px) - r, y0 = Math.floor(py) - r, lado = 2 * r + 1, tiles = [];
    for (var ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + lado - 1) / 256); ty++) {
      for (var tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + lado - 1) / 256); tx++) {
        tiles.push({ x: tx, y: ty, url: cfg.url.replace("{z}", z).replace("{x}", tx).replace("{y}", ty) });
      }
    }
    return { z: z, mpp: mpp, x0: x0, y0: y0, lado: lado, c: r, tiles: tiles };
  }

  /* Altitudes (m) da janela a partir dos tiles Terrarium em RGBA: { "x/y": pixels 256 × 256 × 4 }. */
  function gradeTerreno(geo, tiles) {
    var lado = geo.lado, out = new Array(lado * lado), k = 0;
    for (var gy = geo.y0; gy < geo.y0 + lado; gy++) {
      for (var gx = geo.x0; gx < geo.x0 + lado; gx++) {
        var t = tiles[Math.floor(gx / 256) + "/" + Math.floor(gy / 256)];
        if (!t) return null;
        var i = ((gy % 256) * 256 + gx % 256) * 4;
        out[k++] = t[i] * 256 + t[i + 1] + t[i + 2] / 256 - 32768;
      }
    }
    return out;
  }

  /* Quantil de uma lista já em ordem crescente, com interpolação linear. */
  function quantil(v, q) {
    var p = (v.length - 1) * q, i = Math.floor(p);
    return i + 1 < v.length ? v[i] + (v[i + 1] - v[i]) * (p - i) : v[i];
  }
  /* Falhas do radar no relevo público: poços e picos isolados, que o acabamento do SRTM tira quando passam de 100 m das oito vizinhas
   * (Slater et al., 2006) e que o Terrain Tiles às vezes ainda traz. A altitude é comparada com a mediana das oito, que uma vizinha também
   * estragada não puxa, e a célula só sai se nenhuma vizinha boa chega perto dela: num paredão de verdade, alguma chega. Saem junto as
   * células em volta que a falha contaminou. Todas são refeitas pela média das vizinhas boas, com peso 1/d². O fundo do mar, que a base traz
   * negativo, entra como 0 m. Parâmetros em dados/territorio.json. Devolve { alturas, trocadas }. */
  function corrigirRelevo(grade, lado) {
    var F = MAPAS.terreno.falhas, n = lado * lado, salto = [], ruim = [], trocadas = [], k, volta, novas;
    function crescente(a, b) { return a - b; }
    function vizinhas(c, r, fn) {
      var i = Math.floor(c / lado), j = c % lado;
      for (var a = Math.max(0, i - r); a <= Math.min(lado - 1, i + r); a++) {
        for (var b = Math.max(0, j - r); b <= Math.min(lado - 1, j + r); b++) if (a !== i || b !== j) fn(a * lado + b, (a - i) * (a - i) + (b - j) * (b - j));
      }
    }
    function saltou(c) {
      var v = [], longe = false;
      vizinhas(c, 1, function (q) { v.push(grade[q]); if (Math.abs(grade[q] - grade[c]) > F.salto_m) longe = true; });
      return longe && Math.abs(grade[c] - quantil(v.sort(crescente), 0.5)) > F.salto_m;
    }
    function isolada(c) {
      var so = true;
      vizinhas(c, 1, function (q) { if (!salto[q] && Math.abs(grade[q] - grade[c]) < F.perto_m) so = false; });
      return so;
    }
    function contaminada(c) {
      var v = [];
      vizinhas(c, F.raio, function (q) { if (!ruim[q]) v.push(grade[q]); });
      if (v.length < F.minimo) return false;
      v.sort(crescente);
      return Math.abs(grade[c] - quantil(v, 0.5)) > Math.max(F.halo_m, F.halo_iq * (quantil(v, 0.75) - quantil(v, 0.25)));
    }
    function marcar(c) { ruim[c] = true; trocadas.push(c); }
    for (k = 0; k < n; k++) salto.push(saltou(k));
    novas = salto.map(function (s, c) { return s && isolada(c) ? c : -1; }).filter(function (c) { return c >= 0; });
    for (volta = 0; novas.length; volta++) {
      novas.forEach(marcar);
      novas = [];
      if (volta < F.voltas) trocadas.forEach(function (c) { vizinhas(c, 1, function (q) { if (!ruim[q] && novas.indexOf(q) < 0 && contaminada(q)) novas.push(q); }); });
    }
    var alturas = grade.slice();
    trocadas.forEach(function (c) {
      var soma, peso, boas, r = F.raio;
      function somar(q, d2) { if (!ruim[q]) { soma += grade[q] / d2; peso += 1 / d2; boas++; } }
      do { soma = 0; peso = 0; boas = 0; vizinhas(c, r, somar); r++; } while (boas < F.minimo && r < lado);
      if (boas) alturas[c] = soma / peso;
    });
    return { alturas: alturas.map(function (h) { return h < 0 ? 0 : h; }), trocadas: trocadas.length };
  }

  function gradiente(g, lado, mpp, i, j) {
    function z(a, b) { return g[Math.min(lado - 1, Math.max(0, a)) * lado + Math.min(lado - 1, Math.max(0, b))]; }
    var a = z(i - 1, j - 1), b = z(i - 1, j), c = z(i - 1, j + 1), d = z(i, j - 1), f = z(i, j + 1);
    var gg = z(i + 1, j - 1), h = z(i + 1, j), k = z(i + 1, j + 1);
    return [((c + 2 * f + k) - (a + 2 * d + gg)) / (8 * mpp), ((a + 2 * b + c) - (gg + 2 * h + k)) / (8 * mpp)];
  }

  function classeRelevo(declive) {
    for (var i = 0; i < MAPAS.relevo.length; i++) {
      var c = MAPAS.relevo[i];
      if (c.ate === null || declive < c.ate) return c;
    }
    return MAPAS.relevo[MAPAS.relevo.length - 1];
  }

  function intervaloCurvas(amplitude) {
    var vs = [1, 2, 5, 10, 20, 25, 50, 100, 200];
    for (var i = 0; i < vs.length; i++) if (amplitude / vs[i] <= 12) return vs[i];
    return 500;
  }

  function minMax(g) {
    var mn = Infinity, mx = -Infinity;
    for (var i = 0; i < g.length; i++) { if (g[i] < mn) mn = g[i]; if (g[i] > mx) mx = g[i]; }
    return [mn, mx];
  }

  function terreno(grade, geo, trocadas) {
    var lado = geo.lado, mpp = geo.mpp, c = geo.c, cfg = MAPAS.terreno;
    var q = cfg.raio_media_m / mpp, r2 = q * q, somaD = 0, somaE = 0, n = 0, g;
    for (var i = 0; i < lado; i++) {
      for (var j = 0; j < lado; j++) {
        if ((i - c) * (i - c) + (j - c) * (j - c) <= r2) {
          g = gradiente(grade, lado, mpp, i, j);
          somaD += 100 * Math.sqrt(g[0] * g[0] + g[1] * g[1]);
          somaE += grade[i * lado + j];
          n++;
        }
      }
    }
    var alt = grade[c * lado + c];
    g = gradiente(grade, lado, mpp, c, c);
    var dPonto = 100 * Math.sqrt(g[0] * g[0] + g[1] * g[1]), dMedio = somaD / n, tpi = alt - somaE / n;
    var mm = minMax(grade), amp = mm[1] - mm[0], cl = classeRelevo(dMedio), orient, pos;
    if (dPonto < 1) orient = "sem orientação definida (plano)";
    else {
      var az = ((Math.atan2(-g[0], -g[1]) * GRAU) % 360 + 360) % 360;
      orient = "vertente voltada para " + SETORES[Math.floor((az + 22.5) / 45) % 8];
    }
    if (tpi > 5) pos = "topo ou interflúvio: posição de solos mais drenados e mais intemperizados";
    else if (tpi < -5) pos = "baixada ou fundo de vale: acúmulo de água e sedimentos (atenção a Gleissolos, Planossolos e Neossolos Flúvicos)";
    else if (dMedio < 3) pos = "área plana";
    else pos = "encosta";
    var km = fmt(2 * cfg.raio_m / 1000, 0), intv = intervaloCurvas(amp);
    return { altitude_m: alt, declive_ponto_pct: dPonto, declive_medio_pct: dMedio, classe_relevo: cl.classe, orientacao: orient,
      tpi_m: tpi, posicao: pos, min_m: mm[0], max_m: mm[1], amplitude_m: amp, intervalo_curvas_m: intv,
      texto: "Altitude de " + fmt(alt, 0) + " m. Declive de " + fmt(dPonto, 1) + "% no ponto e " + fmt(dMedio, 1) + "% em média num raio de " +
        fmt(cfg.raio_media_m, 0) + " m: relevo " + cl.classe + ". " + maiuscula(orient) + ". Posição na paisagem: " + pos +
        " (índice de posição topográfica " + fmt(tpi, 1) + " m). Amplitude de " + fmt(amp, 0) + " m na janela de " + km + " × " + km +
        " km; curvas de nível a cada " + intv + " m." + (!trocadas ? "" : trocadas === 1 ?
        " 1 célula do modelo de relevo tinha altitude impossível, falha do radar, e foi refeita pelas vizinhas." :
        " " + trocadas + " células do modelo de relevo tinham altitude impossível, falha do radar, e foram refeitas pelas vizinhas."),
      celulas_trocadas: trocadas || 0 };
  }

  function hipso(t) {
    var stops = MAPAS.hipsometria;
    for (var k = 1; k < stops.length; k++) {
      if (t <= stops[k][0] || k === stops.length - 1) {
        var t0 = stops[k - 1][0], c0 = stops[k - 1][1], t1 = stops[k][0], c1 = stops[k][1];
        var u = t1 === t0 ? 0 : Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
        return [0, 1, 2].map(function (m) { return c0[m] + (c1[m] - c0[m]) * u; });
      }
    }
    return stops[stops.length - 1][1].slice();
  }

  /* RGBA (lado × lado × 4) do mapa topográfico (hipsometria, sombreamento e curvas) ou de declive. */
  function imagemTerreno(grade, geo, modo) {
    var lado = geo.lado, mpp = geo.mpp, c = geo.c, mm = minMax(grade), emin = mm[0], amp = mm[1] - mm[0];
    var intv = intervaloCurvas(amp), out = new Uint8ClampedArray(lado * lado * 4);
    for (var i = 0; i < lado; i++) {
      for (var j = 0; j < lado; j++) {
        var g = gradiente(grade, lado, mpp, i, j), gx = g[0], gy = g[1], e = grade[i * lado + j], cor;
        if (modo === "declive") cor = classeRelevo(100 * Math.sqrt(gx * gx + gy * gy)).cor;
        else {
          var sombra = Math.max(0, (-gx * LUZ[0] - gy * LUZ[1] + LUZ[2]) / Math.sqrt(gx * gx + gy * gy + 1));
          var fator = 0.45 + 0.55 * sombra;
          cor = hipso(amp === 0 ? 0.5 : (e - emin) / amp).map(function (v) { return arred(v * fator); });
          var nivel = Math.floor(e / intv);
          var dir = j + 1 < lado ? grade[i * lado + j + 1] : e, baixo = i + 1 < lado ? grade[(i + 1) * lado + j] : e;
          if (Math.floor(dir / intv) !== nivel || Math.floor(baixo / intv) !== nivel) cor = [90, 60, 40];
        }
        var di = i - c, dj = j - c;
        if ((di === 0 && Math.abs(dj) <= 4) || (dj === 0 && Math.abs(di) <= 4)) cor = [200, 0, 0];
        var k = (i * lado + j) * 4;
        out[k] = cor[0]; out[k + 1] = cor[1]; out[k + 2] = cor[2]; out[k + 3] = 255;
      }
    }
    return out;
  }

  // --------------------------------------------------------------------- consulta --
  /* Consulta todas as camadas no ponto. Nunca rejeita: cada serviço que falha vira uma linha "falhou".
   * op.buscar(url, tempoLimiteS) → Promise do JSON; op.hoje (Date ou "AAAA-MM-DD"); op.agora (ISO);
   * op.fontes (ids das camadas; sem ela, todas). */
  function levantar(lat, lon, op) {
    op = op || {};
    var buscar = op.buscar || buscarHTTP, hoje = op.hoje || new Date();
    function uma(fonte, uf) {
      var url = urlFonte(fonte, lat, lon, uf, hoje);
      if (url === null) return Promise.resolve(falha(fonte.id, "UF do ponto desconhecida"));
      var limite = op.tempo_limite || fonte.tempo_limite_s || T.tempo_limite_s;
      return Promise.resolve().then(function () { return fonte.tipo === "modis" ? buscarSerie(buscar, url, limite) : buscar(url, limite); })
        .then(function (resp) { return interpretar(fonte.id, resp); })
        .catch(function (e) { return falha(fonte.id, motivoDoErro(e)); });
    }
    var promessas = {}, lista = op.fontes ? FONTES.filter(function (f) { return op.fontes.indexOf(f.id) >= 0; }) : FONTES;
    lista.forEach(function (f) { if (f.id !== "car") promessas[f.id] = uma(f); });
    if (lista.indexOf(POR_ID.car) >= 0) {
      promessas.car = (promessas.municipio || uma(POR_ID.municipio)).then(function (m) {
        var uf = (m.dados || {}).uf;
        return uma(POR_ID.car, uf && uf !== "—" ? uf : null);
      });
    }
    return Promise.all(lista.map(function (f) { return promessas[f.id]; })).then(function (resultados) {
      return montar(lat, lon, resultados, op.agora || new Date().toISOString().slice(0, 19) + "Z");
    });
  }

  /* Série do MODIS no serviço do ORNL (docs/GEOCIENCIAS_FONTES.md, seção 4). Uma composição com defeito derruba todo pedido cuja
   * janela a inclui: o pedido é refeito sem ela, antes e depois da data, em até três datas seguidas e só dentro do primeiro
   * tempo-limite. O que ficou de fora vai em `puladas` (datas) e `sem_resposta` (períodos). Período sem composição nenhuma é
   * resposta, não falha (`sem_composicao`). buscar(url, limite) → Promise do JSON; o erro HTTP traz em `corpo` o que o serviço escreveu. */
  function buscarSerie(buscar, url, limite) {
    var comeco = Date.now(), puladas = [], mudos = [];
    function decorrido() { return (Date.now() - comeco) / 1000; }
    function pedir(a, b, vez) {
      var u = url.replace(/startDate=A\d{7}/, "startDate=" + dataModis(a)).replace(/endDate=A\d{7}/, "endDate=" + dataModis(b));
      var resta = Math.min(limite, SERIE_INTEIRA - decorrido());
      return Promise.resolve().then(function () { return buscar(u, resta); }).catch(function (e) {
        var corpo = String((e && e.corpo) || ""), m = /modis_date=(A\d{7})/.exec(corpo), ruim = m ? diaDoModis(m[1]) : NaN, partes = [];
        if (corpo.indexOf("No data available") >= 0) return { subset: [], sem_composicao: true };
        if (!(ruim >= a && ruim <= b) || vez === 3 || decorrido() > limite) throw e;
        puladas.push(isoDia(ruim));
        if (ruim > a) partes.push([a, ruim - DIA]);
        if (b - ruim >= ENTRE_COMPOSICOES * DIA) partes.push([ruim + DIA, b]);
        return Promise.all(partes.map(function (p) {
          return pedir(p[0], p[1], vez + 1).then(function (r) { return r.subset.slice(); })
            .catch(function (erro) { mudos.push({ de: isoDia(p[0]), ate: isoDia(p[1]), erro: erro }); return []; });
        })).then(function (series) { return { subset: [].concat.apply([], series) }; });
      });
    }
    var datas = ["startDate", "endDate"].map(function (k) { return diaDoModis(new RegExp(k + "=(A\\d{7})").exec(url)[1]); });
    return pedir(datas[0], datas[1], 0).then(function (r) {
      if (!puladas.length) return r;
      mudos.sort(function (x, y) { return x.de < y.de ? -1 : 1; });
      if (!r.subset.length && mudos.length) throw mudos[0].erro;
      return { subset: r.subset, sem_composicao: !r.subset.length, puladas: puladas.sort(),
        sem_resposta: mudos.map(function (x) { return [x.de, x.ate]; }) };
    });
  }

  /* Pedido com tempo-limite. O erro HTTP leva em `corpo` o começo do que o serviço escreveu. Servidor sobrecarregado e falha de
   * rede ganham um segundo pedido, dentro do mesmo tempo-limite (docs/AGUA_SOLO_ESPEC.md, M10). */
  function comTempo(url, tempoLimiteS, tipo) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, tempoLimiteS * 1000) : null;
    function pedir() {
      return fetch(url, { signal: ctl ? ctl.signal : undefined, credentials: "omit", referrerPolicy: "no-referrer" })
        .then(function (r) {
          if (r.ok) return tipo === "json" ? r.json() : r.blob();
          var e = new Error("HTTP " + r.status);
          e.name = "HTTP" + r.status;
          return r.text().then(function (t) { e.corpo = t.slice(0, 1000); }, function () { /* sem o corpo, vale o código */ })
            .then(function () { throw e; });
        });
    }
    return pedir().catch(function (e) {
      if (!PASSAGEIRO.test(motivoDoErro(e))) throw e;
      return new Promise(function (ok) { setTimeout(ok, ESPERA_REPETIR); }).then(function () {
        if (ctl && ctl.signal.aborted) throw e;
        return pedir();
      });
    }).finally(function () { if (timer) clearTimeout(timer); });
  }

  function buscarHTTP(url, tempoLimiteS) { return comTempo(url, tempoLimiteS, "json"); }

  /* Mapas do laudo no navegador. op.decodificar(blob) → Promise de {largura, altura, pixels RGBA}.
   * Devolve { terreno, imagens: { id: { titulo, fonte, mapa: {largura, altura, pixels}, legenda } } }. Nunca rejeita. */
  function mapas(lat, lon, op) {
    op = op || {};
    var baixar = op.baixar || function (url) { return comTempo(url, 40, "blob"); };
    var decodificar = op.decodificar, imagens = {}, resultado = { terreno: null, imagens: imagens };
    function img(url) { return Promise.resolve().then(function () { return baixar(url); }).then(decodificar); }
    var wms = MAPAS.wms.map(function (m) {
      return Promise.all([img(urlMapa(m, lat, lon)), m.legenda ? img(urlLegenda(m, lat, lon)).catch(function () { return null; }) : null])
        .then(function (par) {
          var leg = null, L = par[1];
          if (L) {
            var y0 = inicioUltimaSecao(L.pixels, L.largura, L.altura);
            if (y0 >= 0) leg = { origem: L, x: 0, y: y0, largura: larguraUtil(L.pixels, L.largura, L.altura, y0), altura: L.altura - y0 };
          }
          imagens[m.id] = { titulo: m.titulo, fonte: m.fonte, mapa: par[0], legenda: leg, marcador: "circulo" };
        }).catch(function () { /* mapa fora do ar: fica de fora */ });
    });
    var geo = tilesTerreno(lat, lon);
    var relevo = gradeDoPonto(geo, img).then(function (grade) {
      if (!grade) return;
      var certo = corrigirRelevo(grade, geo.lado);
      grade = certo.alturas;
      resultado.terreno = terreno(grade, geo, certo.trocadas);
      // a grade de altitudes vai para a divisão do imóvel (web/imovel.js); não vai para o banco
      resultado.grade = { geo: { z: geo.z, mpp: geo.mpp, x0: geo.x0, y0: geo.y0, lado: geo.lado }, alturas: grade };
      ["topografia", "declive"].forEach(function (k) {
        imagens[k] = { titulo: TITULOS_MAPAS[k], fonte: MAPAS.terreno.fonte, legenda: null, marcador: "cruz",
          mapa: { largura: geo.lado, altura: geo.lado, pixels: imagemTerreno(grade, geo, k) } };
      });
    }).catch(function () { /* sem relevo */ });
    return Promise.all(wms.concat([relevo])).then(function () { return resultado; });
  }

  function gradeDoPonto(geo, img) {
    return Promise.all(geo.tiles.map(function (t) { return img(t.url); })).then(function (lista) {
      var tiles = {};
      lista.forEach(function (im, i) { tiles[geo.tiles[i].x + "/" + geo.tiles[i].y] = im.pixels; });
      return gradeTerreno(geo, tiles);
    });
  }

  /* Só o relevo do ponto (sem mapas), para completar o banco. op.baixar e op.decodificar como em mapas(). Nunca rejeita. */
  function relevo(lat, lon, op) {
    op = op || {};
    var baixar = op.baixar || function (url) { return comTempo(url, 40, "blob"); }, geo = tilesTerreno(lat, lon);
    function img(url) { return Promise.resolve().then(function () { return baixar(url); }).then(op.decodificar); }
    return gradeDoPonto(geo, img).then(function (grade) { return grade ? terreno(grade, geo) : null; }, function () { return null; });
  }

  // ---------------------------------------------------- mapas guardados (1.8.0) --
  /* Os mapas do levantamento ficam no aparelho para o laudo emitido sem internet (M1 a M6). Funções puras: o app injeta o
   * SHA-256, a data, a versão e o base64, e grava o resultado na loja "mapas" do banco. */
  function temBytes(x) { return !!x && !!x.jpeg && typeof x.jpeg.length === "number" && x.jpeg.length > 0; }
  function instanteMs(iso) { var t = Date.parse(iso); return isFinite(t) ? t : -Infinity; }
  /* Ordem de gravação: salvo_em e, no empate, o id (o resultado não depende da ordem do banco). */
  function ordemGravacao(a, b) {
    var ta = instanteMs(a.salvo_em), tb = instanteMs(b.salvo_em);
    if (ta !== tb) return ta < tb ? -1 : 1;
    var ia = String(a.id), ib = String(b.id);
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  }
  function chavesMapas(ims) {
    return ORDEM_MAPAS.filter(function (k) { return tem(ims, k); })
      .concat(Object.keys(ims).filter(function (k) { return ORDEM_MAPAS.indexOf(k) < 0; }));
  }
  function tem(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  /* Copia uma imagem sem o endereço data: e com os campos opcionais só quando existem. extra(im) acrescenta campos. */
  function copiaImagem(im, extra) {
    var r = { titulo: im.titulo, fonte: im.fonte, jpeg: im.jpeg, largura: im.largura, altura: im.altura };
    Object.assign(r, extra(im));
    r.legenda = temBytes(im.legenda) ? Object.assign({ jpeg: im.legenda.jpeg, largura: im.legenda.largura, altura: im.legenda.altura },
      extra(im.legenda)) : null;
    if (im.largura_m !== undefined && im.largura_m !== null) r.largura_m = im.largura_m;
    if (im.nota) r.nota = im.nota;
    if (im.consulta_em) r.consulta_em = im.consulta_em;
    return r;
  }

  /* M7: a consulta nova não perde mapa. A imagem que ela não trouxe continua sendo a da consulta anterior, com a data dela. */
  function completarMapas(novo, anterior) {
    var ims = Object.assign({}, novo.imagens), antes = (anterior && anterior.imagens) || {};
    chavesMapas(antes).forEach(function (k) {
      if (tem(ims, k) || !temBytes(antes[k])) return;
      ims[k] = Object.assign({}, antes[k], { consulta_em: antes[k].consulta_em || (anterior.lev && anterior.lev.quando) || anterior.salvo_em || null });
    });
    return ims;
  }

  /* M9: a camada sem resposta na consulta nova continua com a da consulta anterior do mesmo ponto, com a data dela. O que sai do
   * conjunto (município, alertas, falhas, biomassa) é refeito. Sem o que completar, devolve o próprio levantamento. */
  function completarCamadas(lev, anterior) {
    var antes = {}, completou = false;
    if (mesmoPonto(lev, anterior)) anterior.resultados.forEach(function (r) { if (r.situacao !== "falhou") antes[r.id] = r; });
    var resultados = lev.resultados.map(function (r) {
      if (r.situacao !== "falhou" || !tem(antes, r.id)) return r;
      completou = true;
      return Object.assign({}, antes[r.id], { consulta_em: antes[r.id].consulta_em || anterior.quando });
    });
    return completou ? montar(lev.lat, lev.lon, resultados, lev.quando) : lev;
  }

  /* M1: registro da loja "mapas" para um levantamento "pronto". op = { sha256(bytes) → hex, salvo_em, app_versao }. */
  function registroMapas(atual, op) {
    if (!atual || atual.situacao !== "pronto" || !atual.chave) return null;
    var ims = atual.imagens || {}, imagens = {};
    chavesMapas(ims).forEach(function (k) {
      if (temBytes(ims[k])) imagens[k] = copiaImagem(ims[k], function (x) { return { sha256: op.sha256(x.jpeg) }; });
    });
    return { id: atual.chave, ponto: atual.ponto, lat: atual.lat, lon: atual.lon, ref: atual.ref || null, salvo_em: op.salvo_em,
      app_versao: op.app_versao, lev: atual.lev || null, terreno: atual.terreno || null, geo: atual.geo || null, imovel: atual.imovel || null, imagens: imagens };
  }

  /* Retenção: os ids que saem, ficando os `limite` registros mais recentes (30 por padrão). */
  function excedentesMapas(registros, limite) {
    var n = typeof limite === "number" && limite >= 0 ? limite : MAX_MAPAS;
    return (registros || []).filter(function (r) { return r && r.id; }).slice()
      .sort(function (a, b) { return ordemGravacao(b, a); })
      .slice(n).map(function (r) { return r.id; });
  }

  /* M2: o levantamento de volta, em "pronto" e com origem "salvo"; os endereços data: são refeitos dos bytes. op = { base64(bytes) }. */
  function restaurarMapas(registro, op) {
    if (!registro || !registro.id) return null;
    var ims = registro.imagens || {}, imagens = {};
    chavesMapas(ims).forEach(function (k) {
      if (!temBytes(ims[k])) return;
      imagens[k] = copiaImagem(ims[k], function (x) { return { sha256: x.sha256 || null, url: "data:image/jpeg;base64," + op.base64(x.jpeg) }; });
    });
    return { chave: registro.id, ponto: registro.ponto, lat: registro.lat, lon: registro.lon, ref: registro.ref || null,
      situacao: "pronto", origem: "salvo", salvo_em: registro.salvo_em || null, lev: registro.lev || null,
      terreno: registro.terreno || null, geo: registro.geo || null, imovel: registro.imovel || null, analises: [], imagens: imagens };
  }

  /* M3: o que a emissão faz com os mapas. A primeira linha da tabela que se aplica decide. */
  function proximoPassoMapas(o) {
    o = o || {};
    if (!o.coordenadas) return "sem_coordenadas";
    var s = o.atual ? o.atual.situacao : null;
    if (s === "pronto") return "usar";
    if (s === "consultando" || s === "mapas") return "aguardar";
    if (o.salvo) return "restaurar";
    if (s === "falhou") return "usar";
    if (!s && !o.automatico) return "nao_levantado";
    return o.online ? "levantar" : "sem_internet";
  }

  /* M4: mapas presentes e ausentes, com o motivo de cada ausência, para o quadro "Mapas do território".
   * contexto = { coordenadas, online, automatico }. */
  function situacaoMapas(atual, contexto) {
    var c = contexto || {}, s = atual ? atual.situacao : null, ims = atual && atual.imagens ? atual.imagens : {};
    function saida(estado, presentes, motivo, comOrigem) {
      var salvo = !!comOrigem && atual.origem === "salvo";
      return {
        estado: estado, presentes: presentes,
        faltam: ORDEM_MAPAS.filter(function (k) { return presentes.indexOf(k) < 0; }).map(function (k) {
          return { chave: k, titulo: TITULOS_MAPAS[k] || k, motivo: typeof motivo === "function" ? motivo(k) : motivo };
        }),
        origem: comOrigem ? (salvo ? "salvo" : "consulta") : null, salvo_em: salvo ? atual.salvo_em || null : null
      };
    }
    if (!c.coordenadas) return saida("sem_coordenadas", [], "análise sem coordenadas", false);
    var presentes = ORDEM_MAPAS.filter(function (k) { return tem(ims, k) && !!ims[k]; });
    if (s === "pronto") {
      return saida(presentes.length === ORDEM_MAPAS.length ? "ok" : "parcial", presentes, function (k) {
        return k === "drenagem" && presentes.indexOf("topografia") < 0 ? "depende do mapa topográfico" : "o serviço não respondeu";
      }, true);
    }
    // a emissão só encontra o levantamento em andamento depois de esperar os 120 s
    if (s === "consultando" || s === "mapas") return saida("tempo_esgotado", presentes, "tempo esgotado", true);
    if (s === "falhou") return saida("falhou", [], "o serviço não respondeu", false);
    if (s === "sem_internet" || (c.automatico && !c.online)) return saida("sem_internet", [], "sem internet", false);
    return saida("nao_levantado", [], c.automatico ? "levantamento não feito" : "consulta automática desligada", false);
  }

  /* B3: a lista dos mapas na exportação para auditoria, sem os bytes (só o SHA-256 e o tamanho de cada imagem). */
  function metadadosMapas(registros) {
    function meta(x) { return { largura: x.largura, altura: x.altura, sha256: x.sha256 || null, bytes: temBytes(x) ? x.jpeg.length : 0 }; }
    return (registros || []).filter(function (r) { return r && r.id; }).slice().sort(ordemGravacao).map(function (r) {
      var imagens = {}, ims = r.imagens || {};
      chavesMapas(ims).forEach(function (k) {
        var im = ims[k];
        imagens[k] = Object.assign({ titulo: im.titulo, fonte: im.fonte }, meta(im), { legenda: im.legenda ? meta(im.legenda) : null },
          im.consulta_em ? { consulta_em: im.consulta_em } : {});
      });
      return { id: r.id, ponto: r.ponto, salvo_em: r.salvo_em || null, app_versao: r.app_versao || null, imagens: imagens };
    });
  }

  // ---------------------------------------------------------------- estatística --
  /* Camadas que viram variáveis (as de restrição legal ficam no laudo, não na estatística). */
  var FONTES_VARIAVEIS = ["municipio", "geologia", "geomorfologia", "pedologia", "soilgrids", "vegetacao", "npp"];
  var IBGE_250 = "1:250.000", SG = "ISRIC SoilGrids 2.0", SG_RES = "250 m (estimativa de mapa global)";
  var VARIAVEIS = [
    ["terr_consulta_utc", "Consulta do território (UTC)", "", "data", "contexto", "", ""],
    ["terr_municipio", "Município", "", "categoria", "identificacao", "IBGE, malha municipal (via ANM)", ""],
    ["terr_municipio_ibge", "Código IBGE do município", "", "texto", "identificacao", "IBGE, malha municipal (via ANM)", ""],
    ["terr_pedologia_simbolo", "Unidade do mapa de solos", "", "categoria", "covariavel", "IBGE, BDiA pedologia", IBGE_250],
    ["terr_pedologia_classe", "Classe do componente principal da unidade", "", "categoria", "covariavel", "IBGE, BDiA pedologia", IBGE_250],
    ["terr_pedologia_ordem", "Ordem de solo da unidade", "", "categoria", "covariavel", "IBGE, BDiA pedologia", IBGE_250],
    ["terr_geologia_unidade", "Unidade geológica", "", "categoria", "covariavel", "IBGE, BDiA geologia", IBGE_250],
    ["terr_geologia_sigla", "Sigla da unidade geológica", "", "categoria", "covariavel", "IBGE, BDiA geologia", IBGE_250],
    ["terr_geomorfologia", "Unidade geomorfológica", "", "categoria", "covariavel", "IBGE, BDiA geomorfologia", IBGE_250],
    ["terr_vegetacao", "Vegetação e uso (legenda)", "", "categoria", "covariavel", "IBGE, BDiA vegetação", IBGE_250],
    ["terr_sg_argila_0_30_pct", "Argila em 0–30 cm (SoilGrids)", "%", "numero", "covariavel", SG, SG_RES],
    ["terr_sg_argila_30_100_pct", "Argila em 30–100 cm (SoilGrids)", "%", "numero", "covariavel", SG, SG_RES],
    ["terr_sg_ph_agua", "pH em água em 0–30 cm (SoilGrids)", "", "numero", "covariavel", SG, SG_RES],
    ["terr_sg_carbono_g_kg", "Carbono orgânico em 0–30 cm (SoilGrids)", "g/kg", "numero", "covariavel", SG, SG_RES],
    ["terr_npp_ms_t_ha_ano", "Produção primária líquida (matéria seca)", "t/ha por ano", "numero", "covariavel", "NASA MODIS MYD17A3HGF (até a 1.7.0, MOD17A3HGF)", "500 m"],
    ["terr_altitude_m", "Altitude do ponto", "m", "numero", "covariavel", "Terrain Tiles (SRTM e outros)", "cerca de 38 m"],
    ["terr_declive_ponto_pct", "Declive no ponto", "%", "numero", "covariavel", "Terrain Tiles (SRTM e outros)", "cerca de 38 m"],
    ["terr_declive_medio_pct", "Declive médio num raio de 500 m", "%", "numero", "covariavel", "Terrain Tiles (SRTM e outros)", "cerca de 38 m"],
    ["terr_tpi_m", "Índice de posição topográfica", "m", "numero", "covariavel", "Terrain Tiles (SRTM e outros)", "cerca de 38 m"],
    ["terr_classe_relevo", "Classe de relevo", "", "categoria", "covariavel", "Terrain Tiles (SRTM e outros)", "cerca de 38 m"]
  ].map(function (v) { return { campo: v[0], rotulo: v[1], unidade: v[2], tipo: v[3], uso: v[4], fonte: v[5], resolucao: v[6] }; });
  var CAMPOS_VARIAVEIS = VARIAVEIS.map(function (v) { return v.campo; });

  function numeroOuNulo(x) { return typeof x === "number" && isFinite(x) ? x : null; }
  function textoOuNulo(x) { var t = x === null || x === undefined ? "" : String(x).trim(); return t && t !== "—" ? t : null; }

  /* Linha de variáveis do levantamento (lev de levantar) e do relevo (terreno de mapas ou relevo). Ausência é nulo. */
  function variaveis(lev, ter) {
    var out = {};
    CAMPOS_VARIAVEIS.forEach(function (k) { out[k] = null; });
    if (lev) {
      var por = {};
      (lev.resultados || []).forEach(function (r) { if (r.situacao === "ok") por[r.id] = r; });
      function dadosDe(id) { return por[id] ? por[id].dados || null : null; }
      var mun = dadosDe("municipio"), ped = dadosDe("pedologia"), geol = dadosDe("geologia"), geom = dadosDe("geomorfologia");
      var veg = dadosDe("vegetacao"), sg = lev.soilgrids || null, npp = dadosDe("npp");
      out.terr_consulta_utc = lev.quando || null;
      if (mun && textoOuNulo(mun.nome)) {
        out.terr_municipio = mun.nome + (textoOuNulo(mun.uf) ? " – " + mun.uf : "");
        out.terr_municipio_ibge = textoOuNulo(mun.ibge);
      }
      if (ped) {
        out.terr_pedologia_simbolo = textoOuNulo(ped.simbolo);
        out.terr_pedologia_classe = textoOuNulo(ped.codigo);
        out.terr_pedologia_ordem = textoOuNulo(ped.ordem);
      }
      if (geol) { out.terr_geologia_unidade = textoOuNulo(geol.unidade); out.terr_geologia_sigla = textoOuNulo(geol.sigla); }
      if (geom) out.terr_geomorfologia = textoOuNulo(geom.unidade);
      if (veg) out.terr_vegetacao = textoOuNulo(veg.legenda);
      if (sg) {
        out.terr_sg_argila_0_30_pct = numeroOuNulo(sg.argila_a);
        out.terr_sg_argila_30_100_pct = numeroOuNulo(sg.argila_b);
        out.terr_sg_ph_agua = numeroOuNulo(sg.ph);
        out.terr_sg_carbono_g_kg = numeroOuNulo(sg.carbono_g_kg);
      }
      if (npp) out.terr_npp_ms_t_ha_ano = numeroOuNulo(npp.ms_t_ha_ano);
    }
    if (ter) {
      out.terr_altitude_m = numeroOuNulo(ter.altitude_m);
      out.terr_declive_ponto_pct = numeroOuNulo(ter.declive_ponto_pct);
      out.terr_declive_medio_pct = numeroOuNulo(ter.declive_medio_pct);
      out.terr_tpi_m = numeroOuNulo(ter.tpi_m);
      out.terr_classe_relevo = textoOuNulo(ter.classe_relevo);
    }
    return out;
  }

  function hosts() { return T.hosts.slice(); }

  return {
    iniciar: iniciar, fmt: fmt, textoValor: textoValor, urlFonte: urlFonte, consultas: consultas, dataModis: dataModis,
    buscarSerie: buscarSerie, buscarHTTP: buscarHTTP, comTempo: comTempo, lacunas: lacunas,
    interpretar: interpretar, falha: falha, motivoDoErro: motivoDoErro, unidadePedologica: unidadePedologica, resumoSoilgrids: resumoSoilgrids,
    resumoModis: resumoModis, cruzarPedologia: cruzarPedologia, mineralogia: mineralogia, biomassa: biomassa,
    montar: montar, resumo: resumo, janela: janela, urlMapa: urlMapa, urlLegenda: urlLegenda,
    inicioUltimaSecao: inicioUltimaSecao, larguraUtil: larguraUtil, tilesTerreno: tilesTerreno, gradeTerreno: gradeTerreno,
    corrigirRelevo: corrigirRelevo, terreno: terreno, classeRelevo: classeRelevo, intervaloCurvas: intervaloCurvas, imagemTerreno: imagemTerreno,
    levantar: levantar, mapas: mapas, relevo: relevo, hosts: hosts,
    ORDEM_MAPAS: ORDEM_MAPAS, TITULOS_MAPAS: TITULOS_MAPAS, MAX_MAPAS: MAX_MAPAS, registroMapas: registroMapas, completarMapas: completarMapas,
    completarCamadas: completarCamadas, mesmoPonto: mesmoPonto,
    excedentesMapas: excedentesMapas, restaurarMapas: restaurarMapas, proximoPassoMapas: proximoPassoMapas,
    situacaoMapas: situacaoMapas, metadadosMapas: metadadosMapas,
    FONTES_VARIAVEIS: FONTES_VARIAVEIS, VARIAVEIS: VARIAVEIS, CAMPOS_VARIAVEIS: CAMPOS_VARIAVEIS, variaveis: variaveis,
    fontes: function () { return FONTES; }, config: function () { return T; }
  };
});
