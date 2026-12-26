/*
 * GeoMaker Solo – geociências do ponto da amostra (docs/GEOCIENCIAS_FONTES.md).
 *
 * Bacia hidrográfica (ANA: divisões hidrográficas e Base Hidrográfica Ottocodificada), anomalia magnética
 * (NOAA NCEI, EMAG2v3), campo magnético principal (IGRF-14, calculado no aparelho) e índices espectrais do
 * MODIS (MYD13Q1, via ORNL DAAC). Também monta o mapa magnético e desenha a rede de drenagem sobre o relevo.
 *
 * Só as coordenadas e a data saem do aparelho. Nenhuma função rejeita por falha de serviço: o que não responde
 * vira um item "falhou", com o motivo. Ausência é nulo, nunca zero.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./territorio.js"));
  else raiz.GeoCiencias = fabrica(raiz.GeoTerritorio);
})(typeof self !== "undefined" ? self : this, function (Territorio) {
  "use strict";

  var C = null, IGRF = null;
  var RAD = Math.PI / 180, GRAU = 180 / Math.PI, RAIO_M = 6371008.8, METROS_GRAU = 111320;
  var BANDAS = ["ndvi", "evi", "vermelho", "nir", "mir", "confiabilidade"];
  var INDICES = ["ndvi", "evi", "savi", "msavi", "nbr"];
  var BANDAS_DO_INDICE = { ndvi: ["ndvi"], evi: ["evi"], savi: ["vermelho", "nir"], msavi: ["vermelho", "nir"], nbr: ["nir", "mir"] };

  function iniciar(dados) {
    C = dados.geociencias;
    IGRF = prepararIGRF(C.igrf);
  }

  // ---------------------------------------------------------------- formatação --
  function fmt(x, casas) {
    casas = casas === undefined ? 1 : casas;
    var escala = Math.pow(10, casas), k = Math.floor(Math.abs(x) * escala + 0.5);
    var inteiro = Math.floor(k / escala), frac = k - inteiro * escala;
    var s = (x < 0 && k ? "-" : "") + String(inteiro).replace(/\B(?=(\d{3})+$)/g, ".");
    if (casas && frac) s += "," + (String(frac).padStart(casas, "0")).replace(/0+$/, "");
    return s;
  }

  function distanciaTexto(m) { return m < 1000 ? fmt(m, 0) + " m" : fmt(m / 1000, 1) + " km"; }

  function dataBR(iso) {
    var p = String(iso || "").slice(0, 10).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : String(iso || "");
  }

  function num(v) {
    if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
    var x = Number(v);
    return isFinite(x) ? x : null;
  }

  function txt(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).trim();
    return s && s.toLowerCase() !== "null" ? s : null;
  }

  function primeiro(a, chaves) {
    for (var i = 0; i < chaves.length; i++) if (a[chaves[i]] !== undefined) return a[chaves[i]];
    return undefined;
  }

  function valido(resp) {
    return !!resp && typeof resp === "object" && !Array.isArray(resp) && !Object.prototype.hasOwnProperty.call(resp, "error");
  }

  // ------------------------------------------------------------------ datas --
  /* Instante em milissegundos UTC: "AAAA-MM-DD" é meia-noite UTC; Date usa o dia local (como a data da coleta na tela). */
  function instante(data) {
    if (data instanceof Date) return Date.UTC(data.getFullYear(), data.getMonth(), data.getDate());
    var s = String(data === undefined || data === null ? "" : data);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { var p = s.split("-").map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); }
    var ms = Date.parse(s);
    return isFinite(ms) ? ms : null;
  }

  function isoDia(ms) { return ms === null ? null : new Date(ms).toISOString().slice(0, 10); }

  function dataModis(ms) {
    var d = new Date(ms), ano = d.getUTCFullYear(), dia = Math.floor((ms - Date.UTC(ano, 0, 1)) / 864e5) + 1;
    return "A" + ano + String(dia).padStart(3, "0");
  }

  // -------------------------------------------------------------- endereços --
  function coord(x) { return Number(x).toFixed(6); }

  function montarURL(base, pares) {
    return base + (base.indexOf("?") >= 0 ? "&" : "?") + pares.map(function (p) {
      return p[0] + "=" + encodeURIComponent(String(p[1]));
    }).join("&");
  }

  function ponto(lat, lon) { return coord(lon) + "," + coord(lat); }

  function extensao(lat, lon) { return [lon - 0.5, lat - 0.5, lon + 0.5, lat + 0.5].map(function (v) { return v.toFixed(6); }).join(","); }

  function identificar(url, lat, lon, camadas) {
    return montarURL(url + "/identify", [["geometry", ponto(lat, lon)], ["geometryType", "esriGeometryPoint"], ["sr", "4326"],
      ["layers", "all:" + camadas.join(",")], ["tolerance", "0"], ["mapExtent", extensao(lat, lon)], ["imageDisplay", "400,400,96"],
      ["returnGeometry", "false"], ["f", "json"]]);
  }

  function urlDivisoes(lat, lon) {
    var d = C.bacia.divisoes;
    return identificar(d.url, lat, lon, [d.camadas.meso, d.camadas.micro, d.camadas.dnaee]);
  }

  function urlOttobacia(lat, lon) {
    var o = C.bacia.ottobacia;
    return montarURL(o.url + "/query", [["geometry", ponto(lat, lon)], ["geometryType", "esriGeometryPoint"], ["inSR", "4326"],
      ["spatialRel", "esriSpatialRelIntersects"], ["outFields", o.campos.join(",")], ["returnGeometry", "false"], ["f", "json"]]);
  }

  function urlTrechos(lat, lon) {
    var t = C.bacia.trechos;
    return montarURL(t.url + "/query", [["geometry", ponto(lat, lon)], ["geometryType", "esriGeometryPoint"], ["inSR", "4326"],
      ["spatialRel", "esriSpatialRelIntersects"], ["distance", String(t.raio_m)], ["units", "esriSRUnit_Meter"],
      ["outFields", t.campos.join(",")], ["returnGeometry", "true"], ["outSR", "4326"], ["geometryPrecision", String(t.precisao)],
      ["f", "json"]]);
  }

  function urlMagnetismo(lat, lon) {
    var m = C.magnetismo;
    return identificar(m.url, lat, lon, [m.camadas.anomalia, m.camadas.codigo, m.camadas.erro]);
  }

  /* Janela de dias que termina na data da coleta (nada depois da coleta). Sem dizer a banda, o serviço devolve todas de uma vez. */
  function urlEspectral(lat, lon, data) {
    var e = C.espectral, fim = instante(data === undefined ? new Date() : data), ini = fim - e.janela_dias * 864e5;
    return montarURL(e.url, [["latitude", coord(lat)], ["longitude", coord(lon)],
      ["startDate", dataModis(ini)], ["endDate", dataModis(fim)], ["kmAboveBelow", "0"], ["kmLeftRight", "0"]]);
  }

  function janelaMagnetica(lat, lon) {
    var w = C.magnetismo.mapa.meia_janela_graus, wl = w / Math.cos(lat * RAD);
    return [lon - wl, lat - w, lon + wl, lat + w];
  }

  /* Em Web Mercator (imageSR=3857) o servidor mantém a janela pedida, quadrada em km. */
  function urlMapaMagnetico(lat, lon) {
    var m = C.magnetismo, t = String(m.mapa.tamanho_px);
    return montarURL(m.url + "/export", [["bbox", janelaMagnetica(lat, lon).map(function (v) { return v.toFixed(6); }).join(",")],
      ["bboxSR", "4326"], ["imageSR", "3857"], ["size", t + "," + t], ["format", "png"], ["transparent", "false"],
      ["layers", "show:" + m.mapa.camada], ["f", "image"]]);
  }

  function urlLegendaMagnetica() { return montarURL(C.magnetismo.url + "/legend", [["f", "json"]]); }

  function consultas(lat, lon, op) {
    var data = (op || {}).data;
    return [{ id: "divisoes", url: urlDivisoes(lat, lon) }, { id: "ottobacia", url: urlOttobacia(lat, lon) },
      { id: "trechos", url: urlTrechos(lat, lon) }, { id: "magnetismo", url: urlMagnetismo(lat, lon) },
      { id: "espectral", url: urlEspectral(lat, lon, data) }];
  }

  function hosts() {
    var lista = [C.bacia.divisoes.url, C.bacia.ottobacia.url, C.bacia.trechos.url, C.magnetismo.url, C.espectral.url], out = [];
    lista.forEach(function (u) { var h = /^https:\/\/([^/?#]+)/.exec(u)[1]; if (out.indexOf(h) < 0) out.push(h); });
    return out;
  }

  // ------------------------------------------------------- bacia hidrográfica --
  function divisoesDe(resp) {
    if (!valido(resp) || !Array.isArray(resp.results)) return { ok: false };
    var cam = C.bacia.divisoes.camadas, out = { ok: true, micro: null, meso: null, dnaee: null };
    resp.results.forEach(function (r) {
      var a = (r && r.attributes) || {};
      if (r.layerId === cam.meso && !out.meso) out.meso = { codigo: txt(a.DME_CD), nome: txt(a.DME_NM), area_km2: num(a.DME_AR_KM2) };
      else if (r.layerId === cam.micro && !out.micro) out.micro = { codigo: txt(a.DMI_CD), nome: txt(a.DMI_NM), area_km2: num(a.DMI_AR_KM2) };
      else if (r.layerId === cam.dnaee && !out.dnaee) {
        out.dnaee = { bacia: txt(primeiro(a, ["Código da bacia", "DNS_DNB_CD"])), subbacia: txt(primeiro(a, ["Código da subbacia", "DNS_NU_SUB"])),
          nome: txt(primeiro(a, ["Nome", "DNS_NM"])) };
      }
    });
    return out;
  }

  function ottobaciaDe(resp) {
    if (!valido(resp) || !Array.isArray(resp.features)) return { ok: false, item: null };
    var f = resp.features[0], a = f && f.attributes;
    return { ok: true, item: a ? { codigo: txt(a.COBACIA), trecho: num(a.COTRECHO), area_km2: num(a.NUAREACONT) } : null };
  }

  function trechosDe(resp) {
    if (!valido(resp) || !Array.isArray(resp.features)) return { ok: false, itens: [] };
    return { ok: true, itens: resp.features.map(function (f) {
      var a = (f && f.attributes) || {}, g = (f && f.geometry) || {};
      return { codigo: num(a.COTRECHO), rio: txt(a.NORIOCOMP), strahler: num(a.NUSTRAHLER), area_montante_km2: num(a.NUAREAMONT),
        distancia_foz_km: num(a.NUDISTBACT), comprimento_km: num(a.NUCOMPTREC), dominio: txt(a.DEDOMINIAL),
        caminhos: Array.isArray(g.paths) ? g.paths : [] };
    }) };
  }

  /* Menor distância (m) do ponto a uma polilinha, numa projeção plana local centrada no ponto. */
  function distanciaCaminhos(lat, lon, caminhos) {
    var kx = Math.cos(lat * RAD) * RAD * RAIO_M, ky = RAD * RAIO_M, melhor = Infinity;
    caminhos.forEach(function (c) {
      if (!Array.isArray(c) || !c.length) return;
      var x1 = (c[0][0] - lon) * kx, y1 = (c[0][1] - lat) * ky;
      if (c.length === 1) melhor = Math.min(melhor, Math.sqrt(x1 * x1 + y1 * y1));
      for (var i = 1; i < c.length; i++) {
        var x2 = (c[i][0] - lon) * kx, y2 = (c[i][1] - lat) * ky, dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
        var t = l2 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / l2)) : 0, px = x1 + t * dx, py = y1 + t * dy;
        melhor = Math.min(melhor, Math.sqrt(px * px + py * py));
        x1 = x2; y1 = y2;
      }
    });
    return melhor === Infinity ? null : melhor;
  }

  function resumoTrecho(x) { return { codigo: x.codigo, rio: x.rio, strahler: x.strahler, distancia_m: x.distancia_m }; }

  function nomeRio(x) { return x.rio || "curso d'água sem nome na BHO"; }

  function trechoNomeado(x) { return x.rio ? "do " + x.rio : "curso d'água sem nome na BHO"; }

  function textoBacia(r) {
    var p = [];
    if (r.situacao === "fora") return "O ponto fica fora das bases hidrográficas da ANA (no mar ou fora do Brasil).";
    if (r.micro) {
      p.push("Micro-região hidrográfica " + (r.micro.nome || "sem nome") + " (código " + r.micro.codigo +
        (r.micro.area_km2 !== null ? "; " + fmt(r.micro.area_km2, 1) + " km²" : "") + ")" +
        (r.meso ? ", na meso-região " + r.meso.nome + " (" + r.meso.codigo + ")" : "") +
        (r.dnaee ? "; sub-bacia " + r.dnaee.subbacia + " (" + r.dnaee.nome + ") da divisão do DNAEE" : "") + ".");
    }
    if (r.ottobacia) {
      var o = r.ottobacia, t = r.trecho;
      var s = "Ottobacia " + o.codigo + (o.area_km2 !== null ? ", com " + fmt(o.area_km2, 1) + " km² de contribuição direta" : "");
      if (t) {
        s += ", drenada pelo trecho " + t.codigo + ", " + trechoNomeado(t) + " (" + (t.strahler !== null ? "ordem de Strahler " + t.strahler : "ordem não informada") +
          (t.area_montante_km2 !== null ? "; " + fmt(t.area_montante_km2, 1) + " km² a montante" : "") +
          (t.distancia_foz_km !== null ? "; " + fmt(t.distancia_foz_km, 1) + " km até a foz pela rede de drenagem" : "") +
          (t.dominio ? "; domínio " + t.dominio.toLowerCase() : "") + ").";
      } else s += "; o trecho que a drena (" + o.trecho + ") não veio na consulta.";
      p.push(s);
    }
    var raio = fmt(r.raio_m / 1000, 1) + " km";
    if (r.proximo) {
      p.push("Curso d'água mais próximo na BHO: " + (r.proximo.rio || "trecho " + r.proximo.codigo + ", sem nome") + ", a " +
        distanciaTexto(r.proximo.distancia_m) + " do ponto.");
      if (r.maior && r.maior.codigo !== r.proximo.codigo && (r.maior.strahler || 0) > (r.proximo.strahler || 0)) {
        p.push("Maior curso d'água num raio de " + raio + ": " + nomeRio(r.maior) + " (ordem " + r.maior.strahler + "), a " +
          distanciaTexto(r.maior.distancia_m) + ".");
      }
    } else if (r.trechos_ok) p.push("Curso d'água mais próximo: nenhum curso d'água da BHO num raio de " + raio + ".");
    if (r.falhas.length) {
      p.push("Parte da consulta falhou (" + r.falhas.map(function (f) { return f + ": sem resposta do serviço"; }).join("; ") + ").");
    }
    return p.join(" ");
  }

  /* Cada resposta pode ser nula (serviço sem resposta). */
  function interpretarBacia(div, otto, tre, lat, lon) {
    var d = divisoesDe(div), o = ottobaciaDe(otto), t = trechosDe(tre);
    var r = { situacao: "ok", micro: null, meso: null, dnaee: null, ottobacia: null, trecho: null, distancia_drenagem_m: null,
      proximo: null, maior: null, trechos: [], raio_m: C.bacia.trechos.raio_m, falhas: [], trechos_ok: t.ok };
    if (d.ok) { r.micro = d.micro; r.meso = d.meso; r.dnaee = d.dnaee; } else r.falhas.push("divisões hidrográficas");
    if (o.ok) r.ottobacia = o.item; else r.falhas.push("ottobacia");
    if (!t.ok) r.falhas.push("trechos de drenagem");
    if (!d.ok && !o.ok && !t.ok) {
      r.situacao = "falhou";
      r.texto = "Sem resposta dos serviços da ANA.";
      return r;
    }
    var cot = r.ottobacia ? r.ottobacia.trecho : null;
    t.itens.forEach(function (x) {
      x.distancia_m = distanciaCaminhos(lat, lon, x.caminhos);
      x.da_ottobacia = cot !== null && x.codigo === cot;
    });
    r.trechos = t.itens.map(function (x) {
      return { codigo: x.codigo, rio: x.rio, strahler: x.strahler, distancia_m: x.distancia_m, da_ottobacia: x.da_ottobacia, caminhos: x.caminhos };
    });
    var medidos = t.itens.filter(function (x) { return x.distancia_m !== null; });
    if (medidos.length) {
      var prox = medidos.slice().sort(function (a, b) { return a.distancia_m - b.distancia_m; })[0];
      var maior = medidos.slice().sort(function (a, b) { return ((b.strahler || 0) - (a.strahler || 0)) || (a.distancia_m - b.distancia_m); })[0];
      r.distancia_drenagem_m = prox.distancia_m;
      r.proximo = resumoTrecho(prox);
      r.maior = resumoTrecho(maior);
    }
    var proprio = t.itens.filter(function (x) { return x.da_ottobacia; })[0];
    if (proprio) {
      r.trecho = { codigo: proprio.codigo, rio: proprio.rio, strahler: proprio.strahler, area_montante_km2: proprio.area_montante_km2,
        distancia_foz_km: proprio.distancia_foz_km, comprimento_km: proprio.comprimento_km, dominio: proprio.dominio };
    }
    if (d.ok && o.ok && !r.micro && !r.meso && !r.dnaee && !r.ottobacia && !t.itens.length) r.situacao = "fora";
    r.texto = textoBacia(r);
    return r;
  }

  // ---------------------------------------------------------------- magnetismo --
  function valorPixel(attrs) {
    var k = Object.keys(attrs || {}).filter(function (x) { return /Pixel Value$/i.test(x); })[0];
    return k === undefined ? null : attrs[k];
  }

  function interpretarMagnetismo(resp) {
    var m = C.magnetismo;
    var r = { situacao: "falhou", anomalia_nT: null, erro_nT: null, codigo: null, origem: null, ambigua: false, distinguivel: null,
      resolucao: m.resolucao, texto: "Sem resposta do serviço da NOAA." };
    if (!valido(resp) || !Array.isArray(resp.results)) return r;
    var por = {};
    resp.results.forEach(function (x) { if (x && !Object.prototype.hasOwnProperty.call(por, x.layerId)) por[x.layerId] = valorPixel(x.attributes); });
    var v = num(por[m.camadas.anomalia]), cod = num(por[m.camadas.codigo]), err = num(por[m.camadas.erro]);
    r.codigo = cod;
    if (v === null || v >= 99999 || cod === 999) {
      r.situacao = "sem_dados";
      r.texto = "Sem dado de anomalia magnética na célula do ponto (EMAG2v3).";
      return r;
    }
    r.situacao = "ok";
    r.anomalia_nT = v;
    r.ambigua = cod === 888;
    r.erro_nT = err !== null && err >= 0 ? err : null;
    r.origem = cod !== null && Object.prototype.hasOwnProperty.call(m.codigos, String(cod)) ? m.codigos[String(cod)] : null;
    r.distinguivel = r.erro_nT === null ? null : Math.abs(v) > r.erro_nT;
    var s = "Anomalia magnética de " + fmt(v, 1) + " nT a 4 km de altitude, na célula de " + m.resolucao + " que contém o ponto (EMAG2v3" +
      (r.origem && !r.ambigua ? "; dados de " + r.origem : "") + ")";
    if (r.ambigua) s += "; " + r.origem + ": sem estimativa de erro.";
    else if (r.erro_nT !== null) s += ", com erro estimado de " + fmt(r.erro_nT, 0) + " nT" + (r.distinguivel ? "." : ": o valor não se distingue de zero.");
    else s += ".";
    r.texto = s;
    return r;
  }

  // ------------------------------------------------------------------ IGRF-14 --
  function prepararIGRF(cfg) {
    if (!cfg) return null;
    function matriz(lista) {
      var g = [], h = [], k = 0, n, m;
      for (n = 0; n <= cfg.grau; n++) { g.push(new Float64Array(n + 1)); h.push(new Float64Array(n + 1)); }
      for (n = 1; n <= cfg.grau; n++) {
        g[n][0] = lista[k++];
        for (m = 1; m <= n; m++) { g[n][m] = lista[k++]; h[n][m] = lista[k++]; }
      }
      return { g: g, h: h };
    }
    return { cfg: cfg, epocas: cfg.epocas, modelos: cfg.coeficientes.map(matriz), sv: matriz(cfg.variacao_secular) };
  }

  /* Coeficientes na data: linear entre os modelos de 5 em 5 anos (1º de janeiro); depois do último, variação secular. */
  function coeficientesEm(ms) {
    var ep = IGRF.epocas, N = IGRF.cfg.grau;
    if (ms === null || ms < Date.UTC(ep[0], 0, 1) || ms > Date.UTC(IGRF.cfg.valido_ate, 0, 1)) return null;
    var i = Math.min(ep.length - 1, Math.floor((new Date(ms).getUTCFullYear() - ep[0]) / 5));
    var ini = Date.UTC(ep[i], 0, 1), f = (ms - ini) / (Date.UTC(ep[i] + 5, 0, 1) - ini);
    var a = IGRF.modelos[i], b = IGRF.modelos[i + 1], g = [], h = [];
    for (var n = 0; n <= N; n++) {
      g.push(new Float64Array(n + 1)); h.push(new Float64Array(n + 1));
      for (var m = 0; m <= n; m++) {
        if (b) {
          g[n][m] = a.g[n][m] + f * (b.g[n][m] - a.g[n][m]);
          h[n][m] = a.h[n][m] + f * (b.h[n][m] - a.h[n][m]);
        } else {
          g[n][m] = a.g[n][m] + f * 5 * IGRF.sv.g[n][m];
          h[n][m] = a.h[n][m] + f * 5 * IGRF.sv.h[n][m];
        }
      }
    }
    return { g: g, h: h };
  }

  /* Campo em coordenadas geodésicas WGS84: X norte, Y leste, Z para baixo (nT). Conversão e rotação como no
   * código de referência da IAGA (igrf_utils, gg_to_geo); Legendre semi-normalizadas de Schmidt. */
  function sintese(coef, lat, lon, altKm) {
    var cfg = IGRF.cfg, N = cfg.grau, A = cfg.elipsoide.a_km, B = cfg.elipsoide.b_km;
    var a2 = A * A, b2 = B * B, ctgd = Math.cos((90 - lat) * RAD), stgd = Math.sin((90 - lat) * RAD);
    var c2 = ctgd * ctgd, s2 = 1 - c2, rho = Math.sqrt(a2 * s2 + b2 * c2);
    var r = Math.sqrt(altKm * (altKm + 2 * rho) + (a2 * a2 * s2 + b2 * b2 * c2) / (rho * rho));
    var cd = (altKm + rho) / r, sd = (a2 - b2) * ctgd * stgd / (rho * r);
    var ct = ctgd * cd - stgd * sd, st = stgd * cd + ctgd * sd, fi = lon * RAD;
    var P = [], dP = [], n, m;
    for (n = 0; n <= N; n++) { P.push(new Float64Array(n + 1)); dP.push(new Float64Array(n + 1)); }
    P[0][0] = 1;
    for (n = 1; n <= N; n++) {
      for (m = 0; m <= n; m++) {
        if (n === m) {
          if (n === 1) { P[1][1] = st; dP[1][1] = ct; }
          else {
            var k = Math.sqrt((2 * n - 1) / (2 * n));
            P[n][n] = k * st * P[n - 1][n - 1];
            dP[n][n] = k * (st * dP[n - 1][n - 1] + ct * P[n - 1][n - 1]);
          }
        } else {
          var den = Math.sqrt(n * n - m * m), fa = (2 * n - 1) / den, fb = Math.sqrt((n - 1) * (n - 1) - m * m) / den;
          var p2 = n - 2 >= m ? P[n - 2][m] : 0, d2 = n - 2 >= m ? dP[n - 2][m] : 0;
          P[n][m] = fa * ct * P[n - 1][m] - fb * p2;
          dP[n][m] = fa * (ct * dP[n - 1][m] - st * P[n - 1][m]) - fb * d2;
        }
      }
    }
    var razao = cfg.raio_km / r, br = 0, bt = 0, bp = 0;
    for (n = 1; n <= N; n++) {
      var f = Math.pow(razao, n + 2);
      for (m = 0; m <= n; m++) {
        var cm = Math.cos(m * fi), sm = Math.sin(m * fi), gg = coef.g[n][m], hh = coef.h[n][m];
        var t = gg * cm + hh * sm;
        br += (n + 1) * f * t * P[n][m];
        bt -= f * t * dP[n][m];
        bp += f * m * (gg * sm - hh * cm) * P[n][m];
      }
    }
    bp /= st;
    var x = -bt, y = bp, z = -br, x0 = x;
    x = x * cd + z * sd;
    z = z * cd - x0 * sd;
    return { x: x, y: y, z: z };
  }

  function igrf(lat, lon, altitude_m, data) {
    var ms = instante(data === undefined ? new Date() : data), alt = altitude_m || 0;
    var r = { situacao: "fora_do_intervalo", modelo: IGRF ? IGRF.cfg.modelo : "IGRF-14", data: isoDia(ms), altitude_m: alt,
      x: null, y: null, z: null, h: null, f: null, declinacao: null, inclinacao: null, baixa_latitude: null,
      texto: "Data fora do intervalo do IGRF-14 embarcado (2000 a 2030): campo principal não calculado." };
    var coef = IGRF ? coeficientesEm(ms) : null;
    if (!coef) return r;
    if (Math.abs(lat) > 89.999) {
      r.texto = "No polo geográfico a declinação não é definida: campo principal não calculado.";
      return r;
    }
    var b = sintese(coef, lat, lon, alt / 1000), h = Math.sqrt(b.x * b.x + b.y * b.y);
    r.situacao = "ok";
    r.x = b.x; r.y = b.y; r.z = b.z; r.h = h; r.f = Math.sqrt(h * h + b.z * b.z);
    r.declinacao = Math.atan2(b.y, b.x) * GRAU;
    r.inclinacao = Math.atan2(b.z, h) * GRAU;
    r.baixa_latitude = Math.abs(r.inclinacao) < 30;
    var D = r.declinacao, lado = D < 0 ? "W" : "E";
    r.texto = "Campo magnético principal (IGRF-14, em " + dataBR(r.data) + ", " +
      (alt ? "a " + fmt(alt, 0) + " m de altitude" : "ao nível do elipsoide") + "): intensidade de " + fmt(r.f, 0) +
      " nT, inclinação de " + fmt(r.inclinacao, 1) + "° e declinação de " + fmt(D, 1) + "° (" + fmt(Math.abs(D), 1) + "° " + lado + "). " +
      "Para a bússola: azimute verdadeiro = rumo magnético " + (D < 0 ? "- " : "+ ") + fmt(Math.abs(D), 1) + "°." +
      (r.baixa_latitude ? " Ponto em baixa latitude magnética (inclinação menor que 30°): as anomalias aparecem deslocadas em relação " +
        "às fontes, e a leitura do mapa magnético deve ser regional." : "");
    return r;
  }

  // ------------------------------------------------------- índices espectrais --
  function razao(a, b) {
    if (a === null || b === null || a === undefined || b === undefined) return null;
    return a + b === 0 ? null : (a - b) / (a + b);
  }

  var indices = {
    ndvi: function (nir, vermelho) { return razao(nir, vermelho); },
    savi: function (nir, vermelho) {
      if (nir === null || vermelho === null || nir === undefined || vermelho === undefined) return null;
      var L = C ? C.espectral.savi_L : 0.5, d = nir + vermelho + L;
      return d === 0 ? null : (1 + L) * (nir - vermelho) / d;
    },
    msavi: function (nir, vermelho) {
      if (nir === null || vermelho === null || nir === undefined || vermelho === undefined) return null;
      var a = 2 * nir + 1, disc = a * a - 8 * (nir - vermelho);
      return disc < 0 ? null : (a - Math.sqrt(disc)) / 2;
    },
    nbr: function (nir, swir) { return razao(nir, swir); }
  };

  /* Os valores de uma banda na resposta do serviço, que traz todas juntas: { data: valor }. Nula quando a banda não veio; vazia
   * quando o período não tem composição nenhuma. */
  function serie(registros, banda) {
    var por = {}, veio = !registros.length;
    registros.forEach(function (s) {
      if (!s || s.band !== banda) return;
      var d = s.calendar_date ? String(s.calendar_date).slice(0, 10) : null, v = Array.isArray(s.data) && s.data.length ? s.data[0] : null;
      veio = true;
      if (d && typeof v === "number" && isFinite(v)) por[d] = v;
    });
    return veio ? por : null;
  }

  function estatisticas(valores) {
    if (!valores.length) return { media: null, min: null, max: null };
    var t = 0;
    valores.forEach(function (v) { t += v; });
    return { media: t / valores.length, min: Math.min.apply(null, valores), max: Math.max.apply(null, valores) };
  }

  function textoEspectral(r) {
    if (r.situacao === "sem_dados") return "MODIS sem composição válida no pixel do ponto na janela de " + C.espectral.janela_dias + " dias." + Territorio.lacunas(r);
    var d = r.descartadas, fora = [], nomes = { ndvi: "NDVI", evi: "EVI", savi: "SAVI", msavi: "MSAVI", nbr: "NBR" };
    var vals = INDICES.filter(function (k) { return r.medias[k] !== null; }).map(function (k) { return nomes[k] + " " + fmt(r.medias[k], 2); });
    var s = "Índices espectrais do MODIS (pixel de 250 m) em " + r.n + (r.n === 1 ? " composição" : " composições") + " de 16 dias, de " +
      dataBR(r.de) + " a " + dataBR(r.ate) + ": " + vals.join("; ") + ".";
    if (d.nuvem) fora.push(d.nuvem + (d.nuvem === 1 ? " nublada" : " nubladas"));
    if (d.neve) fora.push(d.neve + " com neve ou gelo");
    if (d.sem_confiabilidade) fora.push(d.sem_confiabilidade + " sem dado de qualidade");
    if (d.desencontradas) fora.push(d.desencontradas + " em que o NDVI calculado das bandas destoou do oficial");
    if (d.invalidas) fora.push(d.invalidas + " sem valor válido");
    if (fora.length) s += " Ficaram de fora: " + fora.join("; ") + ".";
    s += Territorio.lacunas(r);
    var sem = INDICES.filter(function (k) { return BANDAS_DO_INDICE[k].some(function (b) { return r.bandas_faltando.indexOf(b) >= 0; }); });
    if (sem.length) s += " O serviço não trouxe as bandas destes índices: " + sem.map(function (k) { return nomes[k]; }).join(", ") + ".";
    if (r.sem_controle_qualidade) s += " Atenção: resultado sem controle de qualidade (a banda de confiabilidade do pixel não respondeu).";
    return s;
  }

  /* resposta: a do serviço a um pedido sem a banda, com todas elas em `subset`, ou a série que buscarSerie refez. */
  function interpretarEspectral(resposta) {
    var e = C.espectral, esc = e.escala, vi = e.validos_indice, vr = e.validos_refletancia, s = {}, faltando = [];
    var registros = valido(resposta) && Array.isArray(resposta.subset) ? resposta.subset : null;
    BANDAS.forEach(function (k) { s[k] = registros && serie(registros, e.bandas[k]); if (!s[k]) faltando.push(k); });
    var r = { situacao: "falhou", n: 0, de: null, ate: null, medias: {}, minimos: {}, maximos: {}, composicoes: [],
      descartadas: { nuvem: 0, neve: 0, sem_confiabilidade: 0, desencontradas: 0, invalidas: 0 },
      sem_controle_qualidade: !s.confiabilidade, bandas_faltando: faltando, texto: "Sem resposta do serviço do ORNL (MODIS)." };
    INDICES.forEach(function (k) { r.medias[k] = null; r.minimos[k] = null; r.maximos[k] = null; });
    if (!s.ndvi && !s.evi && !s.vermelho && !s.nir && !s.mir) return r;
    var datas = {};
    ["ndvi", "evi", "vermelho", "nir", "mir"].forEach(function (k) { if (s[k]) Object.keys(s[k]).forEach(function (d) { datas[d] = true; }); });
    function indice(k, d) { var v = s[k] ? s[k][d] : undefined; return typeof v === "number" && v >= vi[0] && v <= vi[1] ? v * esc : null; }
    function refl(k, d) { var v = s[k] ? s[k][d] : undefined; return typeof v === "number" && v >= vr[0] && v <= vr[1] ? v * esc : null; }
    Object.keys(datas).sort().forEach(function (d) {
      var V = refl("vermelho", d), N = refl("nir", d), M = refl("mir", d), q = s.confiabilidade ? s.confiabilidade[d] : undefined;
      var c = { data: d, ndvi: indice("ndvi", d), evi: indice("evi", d), ndvi_calc: indices.ndvi(N, V), savi: indices.savi(N, V),
        msavi: indices.msavi(N, V), nbr: indices.nbr(N, M), confiabilidade: typeof q === "number" ? q : null, aceita: false, motivo: null };
      if (c.ndvi === null && c.evi === null && c.ndvi_calc === null && c.nbr === null) { c.motivo = "invalida"; r.descartadas.invalidas++; }
      else if (s.confiabilidade && e.confiabilidade_aceita.indexOf(q) < 0) {
        c.motivo = q === 3 ? "nuvem" : q === 2 ? "neve" : "sem_confiabilidade";
        r.descartadas[c.motivo]++;
      } else if (c.ndvi !== null && c.ndvi_calc !== null && Math.abs(c.ndvi - c.ndvi_calc) > e.tolerancia_ndvi) {
        c.motivo = "ndvi_desencontrado";
        r.descartadas.desencontradas++;
      } else c.aceita = true;
      r.composicoes.push(c);
    });
    var aceitas = r.composicoes.filter(function (c) { return c.aceita; });
    r.n = aceitas.length;
    INDICES.forEach(function (k) {
      var st = estatisticas(aceitas.map(function (c) { return c[k]; }).filter(function (v) { return v !== null; }));
      r.medias[k] = st.media; r.minimos[k] = st.min; r.maximos[k] = st.max;
    });
    r.situacao = r.n ? "ok" : "sem_dados";
    if (r.n) { r.de = aceitas[0].data; r.ate = aceitas[r.n - 1].data; }
    // o que o serviço não entregou da série
    ["puladas", "sem_resposta"].forEach(function (k) { if ((resposta[k] || []).length) r[k] = resposta[k]; });
    r.texto = textoEspectral(r);
    return r;
  }

  // ---------------------------------------------------------------- consulta --
  var CAMADAS = {
    bacia: ["Bacia hidrográfica e drenagem", "bacia"],
    magnetismo: ["Anomalia magnética", "magnetismo"],
    campo: ["Campo magnético principal", "igrf"],
    espectral: ["Índices espectrais (MODIS)", "espectral"]
  };

  function linha(id, r) {
    var fonte = id === "bacia" ? C.bacia.fonte : id === "magnetismo" ? C.magnetismo.fonte : id === "campo" ? C.igrf.fonte : C.espectral.fonte;
    return { id: id, camada: CAMADAS[id][0], grupo: "Geociências", fonte: fonte, situacao: r.situacao, texto: r.texto };
  }

  /* Consulta tudo no ponto. op.buscar(url, tempoLimiteS) → Promise do JSON; op.data (data da coleta, "AAAA-MM-DD" ou Date);
   * op.altitude_m; op.agora (ISO). Nunca rejeita. */
  function levantar(lat, lon, op) {
    op = op || {};
    var buscar = op.buscar || Territorio.buscarHTTP, data = op.data === undefined ? new Date() : op.data;
    var lim = op.tempo_limite || C.tempo_limite_s, limE = op.tempo_limite || C.espectral.tempo_limite_s || lim;
    function serieDoModis(url, limite) { return Territorio.buscarSerie(buscar, url, limite); }
    function pegar(url, limite, por) {
      return Promise.resolve().then(function () { return (por || buscar)(url, limite); })
        .then(function (r) { return { ok: true, r: r }; }, function (e) { return { ok: false, motivo: Territorio.motivoDoErro(e) }; });
    }
    function corpo(x) { return x.ok ? x.r : null; }
    function motivos(lista) {
      var m = [];
      lista.forEach(function (x) { if (!x.ok && m.indexOf(x.motivo) < 0) m.push(x.motivo); });
      return m.join(", ") || "resposta inválida";
    }
    var pedidos = [pegar(urlDivisoes(lat, lon), lim), pegar(urlOttobacia(lat, lon), lim), pegar(urlTrechos(lat, lon), lim),
      pegar(urlMagnetismo(lat, lon), lim), pegar(urlEspectral(lat, lon, data), limE, serieDoModis)];
    return Promise.all(pedidos).then(function (p) {
      var bacia = interpretarBacia(corpo(p[0]), corpo(p[1]), corpo(p[2]), lat, lon);
      if (bacia.situacao === "falhou") bacia.texto = "Sem resposta dos serviços da ANA (" + motivos(p.slice(0, 3)) + ").";
      var mag = interpretarMagnetismo(corpo(p[3]));
      if (mag.situacao === "falhou") mag.texto = "Sem resposta do serviço da NOAA (" + motivos([p[3]]) + ").";
      var esp = interpretarEspectral(corpo(p[4]));
      if (esp.situacao === "falhou") esp.texto = "Sem resposta do serviço do ORNL (MODIS) (" + motivos([p[4]]) + ").";
      var campo = igrf(lat, lon, op.altitude_m || 0, data);
      var resultados = [linha("bacia", bacia), linha("magnetismo", mag), linha("campo", campo), linha("espectral", esp)];
      return { quando: op.agora || new Date().toISOString().slice(0, 19) + "Z", lat: lat, lon: lon, data: isoDia(instante(data)),
        altitude_m: op.altitude_m || 0, bacia: bacia, magnetismo: mag, campo: campo, espectral: esp, resultados: resultados,
        falhas: contarFalhas(resultados) };
    });
  }

  function contarFalhas(resultados) { return resultados.filter(function (r) { return r.situacao === "falhou"; }).length; }

  /* M9 (docs/AGUA_SOLO_ESPEC.md): a parte que não respondeu agora, ou voltou mais incompleta, continua com a da consulta anterior do
   * mesmo ponto e data de referência, com a data e a fonte dela. Sem o que completar, devolve o próprio levantamento. */
  function completar(lev, anterior) {
    if (!Territorio.mesmoPonto(lev, anterior) || lev.data !== anterior.data) return lev;
    var partes = {};
    // o que falta: na bacia, as consultas dela; nos índices, as bandas e, com as mesmas bandas, os períodos
    function faltam(r) {
      return r.situacao === "falhou" ? Infinity : (r.bandas_faltando || []).length * 100 + (r.falhas || r.sem_resposta || []).length;
    }
    function guardada(r) { return Object.assign({}, r, { consulta_em: r.consulta_em || anterior.quando }); }
    ["bacia", "magnetismo", "espectral"].forEach(function (k) { if (faltam(anterior[k]) < faltam(lev[k])) partes[k] = guardada(anterior[k]); });
    if (!Object.keys(partes).length) return lev;
    var out = Object.assign({}, lev, partes);
    out.resultados = lev.resultados.map(function (r) {
      return partes[r.id] ? guardada(anterior.resultados.filter(function (x) { return x.id === r.id; })[0]) : r;
    });
    out.falhas = contarFalhas(out.resultados);
    return out;
  }

  /* O mesmo levantamento com o campo principal (IGRF) refeito na altitude do ponto, quando o relevo chega depois. */
  function comAltitude(lev, altitude_m) {
    if (!lev || typeof altitude_m !== "number" || !isFinite(altitude_m)) return lev;
    var campo = igrf(lev.lat, lev.lon, altitude_m, lev.data), out = Object.assign({}, lev, { altitude_m: altitude_m, campo: campo });
    out.resultados = lev.resultados.map(function (r) { return r.id === "campo" ? linha("campo", campo) : r; });
    out.falhas = contarFalhas(out.resultados);
    return out;
  }

  // ------------------------------------------------------------------- mapas --
  function legendaMagnetica(json) {
    var camadas = json && Array.isArray(json.layers) ? json.layers : [];
    var l = camadas.filter(function (x) { return x && x.layerId === C.magnetismo.mapa.camada; })[0];
    var item = l && Array.isArray(l.legend) ? l.legend[0] : null;
    if (!item || !item.imageData) return null;
    return { rotulo: item.label || "", tipo: item.contentType || "image/png", base64: item.imageData };
  }

  function base64ParaBytes(s) {
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }

  /* Mapa magnético regional. op.baixar(url) → Promise do Blob; op.buscar (JSON da legenda); op.decodificar(blob) →
   * Promise de {largura, altura, pixels}. Devolve { imagens: { magnetismo } } ou { imagens: {} }. Nunca rejeita. */
  function mapas(lat, lon, op) {
    op = op || {};
    var m = C.magnetismo, imagens = {}, decodificar = op.decodificar;
    var baixar = op.baixar || function (url) { return Territorio.comTempo(url, 40, "blob"); }, buscar = op.buscar || Territorio.buscarHTTP;
    var mapa = Promise.resolve().then(function () { return baixar(urlMapaMagnetico(lat, lon)); }).then(decodificar);
    var legenda = Promise.resolve().then(function () { return buscar(urlLegendaMagnetica(), C.tempo_limite_s); }).then(function (j) {
      var l = legendaMagnetica(j);
      if (!l) return null;
      return Promise.resolve(decodificar(new Blob([base64ParaBytes(l.base64)], { type: l.tipo }))).then(function (L) {
        return { origem: L, x: 0, y: 0, largura: L.largura, altura: L.altura };
      });
    }).catch(function () { return null; });
    return Promise.all([mapa, legenda]).then(function (p) {
      imagens.magnetismo = { titulo: "Anomalia magnética a 4 km de altitude (EMAG2v3)",
        fonte: "NOAA NCEI, EMAG2v3, Earth Magnetic Anomaly Grid de 2 minutos de arco", nota: m.mapa.legenda,
        mapa: p[0], legenda: p[1], marcador: "circulo", largura_m: 2 * m.mapa.meia_janela_graus * METROS_GRAU };
    }).catch(function () { /* serviço fora do ar: o mapa fica de fora */ }).then(function () { return { imagens: imagens }; });
  }

  /* Trechos da BHO sobre o mapa do relevo (RGBA lado × lado de GeoTerritorio.imagemTerreno, geo de tilesTerreno).
   * Espessura cresce com a ordem de Strahler; o trecho da ottobacia sai em azul mais forte. Devolve uma cópia. */
  function imagemDrenagem(pixels, geo, bacia) {
    var out = new Uint8ClampedArray(pixels);
    if (!bacia || !Array.isArray(bacia.trechos) || !bacia.trechos.length) return out;
    var lado = geo.lado, n = Math.pow(2, geo.z);
    function xy(lon, lat) {
      var la = lat * RAD;
      return [(lon + 180) / 360 * 256 * n - geo.x0, (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * 256 * n - geo.y0];
    }
    function pintar(cx, cy, raio, cor) {
      var r2 = raio * raio;
      for (var i = Math.max(0, Math.floor(cy - raio)); i <= Math.min(lado - 1, Math.floor(cy + raio)); i++) {
        for (var j = Math.max(0, Math.floor(cx - raio)); j <= Math.min(lado - 1, Math.floor(cx + raio)); j++) {
          var dx = j + 0.5 - cx, dy = i + 0.5 - cy;
          if (dx * dx + dy * dy <= r2) {
            var k = (i * lado + j) * 4;
            out[k] = cor[0]; out[k + 1] = cor[1]; out[k + 2] = cor[2]; out[k + 3] = 255;
          }
        }
      }
    }
    var ordem = bacia.trechos.slice().sort(function (a, b) {
      return ((a.da_ottobacia ? 1 : 0) - (b.da_ottobacia ? 1 : 0)) || ((a.strahler || 0) - (b.strahler || 0));
    });
    ordem.forEach(function (t) {
      var raio = Math.max(0.75, 0.4 + 0.35 * (t.strahler || 1)), cor = t.da_ottobacia ? [0, 60, 235] : [45, 115, 215];
      (t.caminhos || []).forEach(function (c) {
        if (c.length === 1) { var u = xy(c[0][0], c[0][1]); pintar(u[0], u[1], raio, cor); }
        for (var q = 0; q + 1 < c.length; q++) {
          var a = xy(c[q][0], c[q][1]), b = xy(c[q + 1][0], c[q + 1][1]);
          var passos = Math.max(1, Math.ceil(Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])) / 0.5));
          for (var s = 0; s <= passos; s++) pintar(a[0] + (b[0] - a[0]) * s / passos, a[1] + (b[1] - a[1]) * s / passos, raio, cor);
        }
      });
    });
    var c0 = geo.c;
    for (var d = -4; d <= 4; d++) {
      [[c0, c0 + d], [c0 + d, c0]].forEach(function (p) {
        if (p[0] < 0 || p[1] < 0 || p[0] >= lado || p[1] >= lado) return;
        var k = (p[0] * lado + p[1]) * 4;
        out[k] = 200; out[k + 1] = 0; out[k + 2] = 0; out[k + 3] = 255;
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- estatística --
  var FONTE_ESP = "MODIS MYD13Q1 (até a 1.7.0, MOD13Q1)";
  var VARIAVEIS = [
    ["geo_consulta_utc", "Consulta das geociências (UTC)", "", "texto", "contexto", "", ""],
    ["bacia_micro", "Micro-região hidrográfica", "", "categoria", "covariavel", "ANA/IBGE", "divisão nacional"],
    ["bacia_meso", "Meso-região hidrográfica", "", "categoria", "covariavel", "ANA/IBGE", "divisão nacional"],
    ["bacia_ottobacia", "Ottobacia (código Otto Pfafstetter)", "", "texto", "contexto", "ANA, BHO 2017 5k", "1:25.000 a 1:50.000"],
    ["bacia_area_montante_km2", "Área a montante do trecho", "km²", "numero", "covariavel", "ANA, BHO 2017 5k", "1:25.000 a 1:50.000"],
    ["bacia_strahler", "Ordem de Strahler do trecho", "", "numero", "covariavel", "ANA, BHO 2017 5k", "1:25.000 a 1:50.000"],
    ["bacia_dist_foz_km", "Distância até a foz pela rede", "km", "numero", "covariavel", "ANA, BHO 2017 5k", "1:25.000 a 1:50.000"],
    ["bacia_dist_drenagem_m", "Distância ao curso d'água mais próximo", "m", "numero", "covariavel", "ANA, BHO 2017 5k", "1:25.000 a 1:50.000"],
    ["mag_anomalia_nT", "Anomalia magnética a 4 km", "nT", "numero", "covariavel", "NOAA, EMAG2v3", "2′ (cerca de 3,7 km)"],
    ["mag_erro_nT", "Erro estimado da anomalia", "nT", "numero", "contexto", "NOAA, EMAG2v3", "2′ (cerca de 3,7 km)"],
    ["igrf_declinacao_graus", "Declinação magnética", "°", "numero", "contexto", "IGRF-14", "modelo global"],
    ["igrf_inclinacao_graus", "Inclinação magnética", "°", "numero", "contexto", "IGRF-14", "modelo global"],
    ["igrf_intensidade_nT", "Intensidade do campo principal", "nT", "numero", "contexto", "IGRF-14", "modelo global"],
    ["esp_ndvi", "NDVI médio", "", "numero", "covariavel", FONTE_ESP, "250 m"],
    ["esp_evi", "EVI médio", "", "numero", "covariavel", FONTE_ESP, "250 m"],
    ["esp_savi", "SAVI médio", "", "numero", "covariavel", FONTE_ESP, "250 m"],
    ["esp_msavi", "MSAVI médio", "", "numero", "covariavel", FONTE_ESP, "250 m"],
    ["esp_nbr", "NBR médio", "", "numero", "covariavel", FONTE_ESP, "250 m"],
    ["esp_composicoes", "Composições MODIS aceitas", "", "numero", "contexto", FONTE_ESP, "250 m"]
  ].map(function (v) { return { campo: v[0], rotulo: v[1], unidade: v[2], tipo: v[3], uso: v[4], fonte: v[5], resolucao: v[6] }; });
  var CAMPOS_VARIAVEIS = VARIAVEIS.map(function (v) { return v.campo; });

  function variaveis(lev) {
    var out = {};
    CAMPOS_VARIAVEIS.forEach(function (k) { out[k] = null; });
    if (!lev) return out;
    var b = lev.bacia || {}, m = lev.magnetismo || {}, c = lev.campo || {}, e = lev.espectral || {};
    out.geo_consulta_utc = lev.quando || null;
    if (b.micro) out.bacia_micro = b.micro.nome;
    if (b.meso) out.bacia_meso = b.meso.nome;
    if (b.ottobacia) out.bacia_ottobacia = b.ottobacia.codigo;
    if (b.trecho) {
      out.bacia_area_montante_km2 = b.trecho.area_montante_km2;
      out.bacia_strahler = b.trecho.strahler;
      out.bacia_dist_foz_km = b.trecho.distancia_foz_km;
    }
    if (typeof b.distancia_drenagem_m === "number") out.bacia_dist_drenagem_m = b.distancia_drenagem_m;
    if (m.situacao === "ok") { out.mag_anomalia_nT = m.anomalia_nT; out.mag_erro_nT = m.erro_nT; }
    if (c.situacao === "ok") {
      out.igrf_declinacao_graus = c.declinacao; out.igrf_inclinacao_graus = c.inclinacao; out.igrf_intensidade_nT = c.f;
    }
    if (e.situacao === "ok" || e.situacao === "sem_dados") {
      INDICES.forEach(function (k) { out["esp_" + k] = e.medias[k]; });
      out.esp_composicoes = e.n;
    }
    return out;
  }

  return {
    iniciar: iniciar, config: function () { return C; }, fmt: fmt,
    urlDivisoes: urlDivisoes, urlOttobacia: urlOttobacia, urlTrechos: urlTrechos, urlMagnetismo: urlMagnetismo,
    urlEspectral: urlEspectral, urlMapaMagnetico: urlMapaMagnetico, urlLegendaMagnetica: urlLegendaMagnetica,
    consultas: consultas, hosts: hosts,
    interpretarBacia: interpretarBacia, interpretarMagnetismo: interpretarMagnetismo, igrf: igrf,
    interpretarEspectral: interpretarEspectral, indices: indices,
    levantar: levantar, completar: completar, comAltitude: comAltitude, mapas: mapas, legendaMagnetica: legendaMagnetica, imagemDrenagem: imagemDrenagem,
    VARIAVEIS: VARIAVEIS, CAMPOS_VARIAVEIS: CAMPOS_VARIAVEIS, variaveis: variaveis
  };
});
