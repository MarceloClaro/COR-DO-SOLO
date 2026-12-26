/*
 * GeoMaker Solo – condições meteorológicas na coleta (docs/METEOROLOGIA_ESPEC.md).
 *
 * Imagem infravermelha (GOES-19, ABI canal 13, com a imagem do CPTEC/INPE), chuva das estações do INMET,
 * avisos oficiais do INMET (RSS e CAP 1.2) e seca regional (Monitor de Secas da ANA), em dois modos:
 * "agora" (planejar a visita) e "coleta" (o laudo). O núcleo não acessa rede nem relógio: a busca, a
 * decodificação da imagem, a descompactação e a hora atual chegam como opções.
 *
 * Só as coordenadas do ponto e a data saem do aparelho. O token do INMET é do engenheiro e nunca vai
 * para o laudo, para os registros nem para o código.
 * A água no solo (série diária e normais da NASA POWER, docs/AGUA_SOLO_ESPEC.md) é lida e conferida pelo GeoAgua.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./agua.js"));
  else raiz.GeoMeteo = fabrica(raiz.GeoAgua);
})(typeof self !== "undefined" ? self : this, function (Agua) {
  "use strict";

  var HORA = 3600e3, MIN = 60e3, DIA = 24 * HORA;
  var RAD = Math.PI / 180;
  var S3_GOES = "https://s3.amazonaws.com/noaa-goes19/?list-type=2&prefix=ABI-L2-CMIPF/";
  var CPTEC = "https://satelite.cptec.inpe.br/repositoriogoes/goes19/goes19_web/ams_ret_ch13_baixa/";
  var INMET_ESTACOES = "https://apitempo.inmet.gov.br/estacoes/T";
  var INMET_DADOS = "https://apitempo.inmet.gov.br/token/estacao/";
  var INMET_HISTORICO = "https://portal.inmet.gov.br/uploads/dadoshistoricos/";   // um ZIP por ano, um CSV por estação
  var NASA_POWER = "https://power.larc.nasa.gov/api/temporal/hourly/point";
  var INMET_RSS = "https://apiprevmet3.inmet.gov.br/avisos/rss";
  var INMET_PREVISAO = "https://apiprevmet3.inmet.gov.br/previsao/";
  var ANA_EDICOES = "https://apimsbr.ana.gov.br/rest/cms-msne/mapa-monitor?final=true&response_format=apil5&use_fk=true&include_all_obj_fk=true&limit=24&orderBy=id,desc";
  var ANA_ARQUIVOS = "https://ana-monitor-secas-files.s3.sa-east-1.amazonaws.com/";
  var HOSTS = ["s3.amazonaws.com", "satelite.cptec.inpe.br", "apitempo.inmet.gov.br", "apiprevmet3.inmet.gov.br",
    "apimsbr.ana.gov.br", "ana-monitor-secas-files.s3.sa-east-1.amazonaws.com", "portal.inmet.gov.br", "power.larc.nasa.gov",
    "terrabrasilis.dpi.inpe.br"];   // TerraBrasilis: lista do MMA/INPE do dossiê de crédito rural (web/agro.js)

  /* Imagem "ams_ret_ch13_baixa" do CPTEC: projeção retangular, marcas de 5° medidas na própria imagem
   * (115° W em x = 69, 25° W em x = 2176, 35° N em y = 97, 55° S em y = 2204). */
  var PERFIL = {
    id: "cptec_ams_ret_2192x2320", largura: 2192, altura: 2320, escala: 2107 / 90,
    x_ref: 69, lon_ref: -115, y_ref: 97, lat_ref: 35,
    lon_min: -116, lon_max: -25, lat_min: -56, lat_max: 35,
    legenda: { x0: 520, y0: 2262, largura: 1150, altura: 56 }
  };
  var JANELA_HISTORICO_AVISOS = 7 * DIA;   // validade de até 5,5 dias observada nos avisos de 12/2026
  var LIMITE_CENA = 3 * HORA;
  var ESPERA_REPETIR = 1500;  // ms antes de repetir um pedido que falhou na rede
  var DISTANCIA_ALERTA_KM = 50;
  var ORIGENS_HORA = ["exif", "arquivo", "informada", "analise"];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  var CLASSES_SECA = {
    S0: "S0 – seca fraca", S1: "S1 – seca moderada", S2: "S2 – seca grave", S3: "S3 – seca extrema",
    S4: "S4 – seca excepcional", SSR: "sem seca relativa"
  };

  // ------------------------------------------------------------------ tempo --
  /* Milissegundos de um instante ISO 8601 (aceita frações de 1 a 3 dígitos e fuso ±hh:mm). */
  function ms(v) {
    if (typeof v === "number") return v;
    if (typeof v !== "string") return NaN;
    var m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?(Z|[+-]\d{2}:?\d{2})?$/.exec(v.trim());
    if (!m) return NaN;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0), +((m[7] || "0") + "00").slice(0, 3));
    var z = m[8];
    if (z && z !== "Z") {
      var s = z[0] === "-" ? -1 : 1, hh = +z.slice(1, 3), mm = +z.slice(-2);
      t -= s * (hh * 60 + mm) * MIN;
    }
    return t;
  }
  function iso(t) { return new Date(t).toISOString().slice(0, 19) + "Z"; }
  function isoDecimo(t) {
    var s = new Date(t).toISOString();
    return s.slice(0, 19) + "." + s.slice(20, 21) + "Z";
  }
  function d2(n) { return (n < 10 ? "0" : "") + n; }
  function dataBR(t) { var d = new Date(t); return d2(d.getUTCDate()) + "/" + d2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear(); }
  function hhmm(t, seg) {
    var d = new Date(t);
    return d2(d.getUTCHours()) + ":" + d2(d.getUTCMinutes()) + (seg ? ":" + d2(d.getUTCSeconds()) : "");
  }
  function fuso(desloc) {
    var s = desloc < 0 ? "−" : "+", a = Math.abs(desloc);
    return "UTC" + s + d2(Math.floor(a / 60)) + ":" + d2(a % 60);
  }
  function horaLocal(v, desloc, seg) {
    desloc = typeof desloc === "number" ? desloc : -180;
    var t = ms(v) + desloc * MIN;
    return dataBR(t) + " " + hhmm(t, seg) + " (" + fuso(desloc) + ")";
  }
  function horaUTC(v, seg) { var t = ms(v); return dataBR(t) + " " + hhmm(t, seg) + " UTC"; }

  // --------------------------------------------------------------- números --
  function r1(x) { return Math.round(x * 10) / 10; }
  function num(x, casas) {
    casas = casas === undefined ? 1 : casas;
    var v = Math.round(x * Math.pow(10, casas)) / Math.pow(10, casas);
    var s = String(v);
    if (s.indexOf("e") >= 0) s = v.toFixed(casas);
    return s.replace(".", ",");
  }
  function semAcento(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function distanciaKm(la1, lo1, la2, lo2) {
    var a = Math.sin((la2 - la1) * RAD / 2), b = Math.sin((lo2 - lo1) * RAD / 2);
    var h = a * a + Math.cos(la1 * RAD) * Math.cos(la2 * RAD) * b * b;
    return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function copia(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function congelar(o) {
    if (o && typeof o === "object" && !Object.isFrozen(o)) {
      Object.freeze(o);
      Object.keys(o).forEach(function (k) { congelar(o[k]); });
    }
    return o;
  }

  // ---------------------------------------------------------------- coleta --
  function coleta(c) {
    c = c || {};
    var lat = Number(c.lat), lon = Number(c.lon);
    if (!isFinite(lat) || lat < -90 || lat > 90) throw new Error("latitude inválida");
    if (!isFinite(lon) || lon < -180 || lon > 180) throw new Error("longitude inválida");
    var t = ms(c.data_hora_utc);
    if (!isFinite(t)) throw new Error("data e hora da coleta inválidas");
    var desloc = Number(c.deslocamento_min);
    var origem = c.origem_hora === undefined || c.origem_hora === null ? null : String(c.origem_hora);
    if (origem !== null && ORIGENS_HORA.indexOf(origem) < 0) throw new Error("origem da hora inválida");
    return congelar({
      lat: lat, lon: lon,
      precisao_m: c.precisao_m === null || c.precisao_m === undefined || !isFinite(Number(c.precisao_m)) ? null : Number(c.precisao_m),
      data_hora_utc: iso(t),
      fuso: c.fuso || null,
      deslocamento_min: isFinite(desloc) ? desloc : null,
      origem_hora: origem
    });
  }
  /* EXIF da foto: {tag: valor} do bloco principal e do bloco da câmera (texto, inteiro ou fração). Sem EXIF legível: null. */
  function tagsExif(b) {
    try {
      if (!b || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
      var i = 2;
      while (i + 4 <= b.length && b[i] === 0xff) {
        var marca = b[i + 1], tam = (b[i + 2] << 8) | b[i + 3];
        if (marca === 0xda || marca === 0xd9 || tam < 2) return null;
        if (marca === 0xe1 && i + 10 <= b.length && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === "Exif") {
          return lerTIFF(b, i + 10, Math.min(b.length, i + 2 + tam));
        }
        i += 2 + tam;
      }
    } catch (e) { /* EXIF malformado: segue sem ele */ }
    return null;
  }
  /* Data e hora da foto (DateTimeOriginal e, se houver, OffsetTimeOriginal). Sem EXIF legível: null. */
  function dataDaFoto(b) {
    var t = tagsExif(b);
    return t ? montarData(t[0x9003], t[0x9011]) : null;
  }
  function lerTIFF(b, t0, fim) {
    var le = b[t0] === 0x49;
    if (!le && b[t0] !== 0x4d) return null;
    function u16t(o) { if (t0 + o + 2 > fim) throw new Error("EXIF truncado"); return le ? b[t0 + o] | (b[t0 + o + 1] << 8) : (b[t0 + o] << 8) | b[t0 + o + 1]; }
    function u32t(o) { return le ? u16t(o) + u16t(o + 2) * 65536 : u16t(o) * 65536 + u16t(o + 2); }
    function ascii(o, cont) {
      var s = "";
      for (var k = 0; k < cont && t0 + o + k < fim; k++) { var ch = b[t0 + o + k]; if (!ch) break; s += String.fromCharCode(ch); }
      return s;
    }
    /* Valor da entrada: texto (2), inteiro (3 e 4) ou fração (5). O que não cabe em 4 bytes fica fora da entrada. */
    function valor(e) {
      var tipo = u16t(e + 2), cont = u32t(e + 4), o = cont * ({ 2: 1, 3: 2, 4: 4, 5: 8 }[tipo] || 1) <= 4 ? e + 8 : u32t(e + 8);
      if (tipo === 2) return ascii(o, cont);
      if (tipo === 3) return u16t(o);
      if (tipo === 4) return u32t(o);
      return tipo === 5 && u32t(o + 4) ? u32t(o) / u32t(o + 4) : undefined;
    }
    function entradas(o, out) {
      for (var k = 0, n = u16t(o); k < n; k++) {
        var tag = u16t(o + 2 + 12 * k), v;
        try { v = valor(o + 2 + 12 * k); } catch (e) { v = undefined; }  // uma entrada ruim não derruba as outras
        if (v !== undefined) out[tag] = v;
      }
      return out;
    }
    if (u16t(2) !== 42) return null;
    var tags = entradas(u32t(4), {});
    return tags[0x8769] === undefined ? null : entradas(tags[0x8769], tags);
  }
  function montarData(dt, fz) {
    var m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(dt || "");
    if (!m || m[1] === "0000") return null;
    var local = m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5] + ":" + m[6];
    var f = /^([+-])(\d{2}):(\d{2})$/.exec(fz || ""), desloc = f ? (f[1] === "-" ? -1 : 1) * (Number(f[2]) * 60 + Number(f[3])) : null;
    var utc = desloc === null ? null : iso(Date.parse(local + "Z") - desloc * MIN);
    return { local: local, deslocamento_min: desloc, utc: utc };
  }

  // ------------------------------------------------------------- satélite --
  function julianoParaMs(ano, dia, hh, mi, ss, decimo) {
    return Date.UTC(ano, 0, 1) + (dia - 1) * DIA + hh * HORA + mi * MIN + ss * 1000 + decimo * 100;
  }
  function lerListaGOES(xml) {
    var cenas = [], re = /<Key>([^<]*OR_ABI-L2-CMIPF-M\dC13_G(\d+)_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)_e(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})(\d)_c[^<]*)<\/Key>/g, m;
    while ((m = re.exec(String(xml || "")))) {
      var ini = julianoParaMs(+m[3], +m[4], +m[5], +m[6], +m[7], +m[8]);
      var fim = julianoParaMs(+m[9], +m[10], +m[11], +m[12], +m[13], +m[14]);
      cenas.push({ chave: m[1], satelite: "GOES-" + (+m[2]), canal: 13, inicio: isoDecimo(ini), fim: isoDecimo(fim) });
    }
    return cenas.sort(function (a, b) { return ms(a.fim) - ms(b.fim); });
  }
  /* A cena cuja aquisição terminou mais perto de T sem ultrapassá-lo (no máximo 3 h antes). */
  function selecionarCena(cenas, T, limite) {
    var t = ms(T), lim = limite || LIMITE_CENA, melhor = null;
    (cenas || []).forEach(function (c) {
      var f = ms(c.fim);
      if (f <= t && t - f <= lim && (!melhor || f > ms(melhor.fim))) melhor = c;
    });
    return melhor ? { cena: melhor, delta_min: r1((t - ms(melhor.fim)) / MIN) } : null;
  }
  function urlListaGOES(t) {
    var d = new Date(t), ano = d.getUTCFullYear();
    var dia = Math.floor((Date.UTC(ano, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(ano, 0, 1)) / DIA) + 1;
    return S3_GOES + ano + "/" + ("00" + dia).slice(-3) + "/" + d2(d.getUTCHours()) + "/OR_ABI-L2-CMIPF-M6C13";
  }
  function urlCPTEC(cena) {
    var t = Math.floor(ms(cena.inicio) / (10 * MIN)) * 10 * MIN, d = new Date(t);
    var a = d.getUTCFullYear(), me = d2(d.getUTCMonth() + 1);
    return CPTEC + a + "/" + me + "/S11161213_" + a + me + d2(d.getUTCDate()) + d2(d.getUTCHours()) + d2(d.getUTCMinutes()) + ".jpg";
  }
  function pixelCPTEC(lat, lon) {
    var x = PERFIL.x_ref + (lon - PERFIL.lon_ref) * PERFIL.escala;
    var y = PERFIL.y_ref + (PERFIL.lat_ref - lat) * PERFIL.escala;
    var dentro = lon >= PERFIL.lon_min && lon <= PERFIL.lon_max && lat >= PERFIL.lat_min && lat <= PERFIL.lat_max;
    return { x: x, y: y, dentro: dentro };
  }
  /* Recorte de ±meia graus em torno do ponto, preso dentro do mapa, e a faixa da legenda (°C). */
  function recorteCPTEC(lat, lon, meia) {
    meia = meia || 3;
    var p = pixelCPTEC(lat, lon), lado = Math.round(2 * meia * PERFIL.escala);
    var xmin = Math.round(PERFIL.x_ref + (PERFIL.lon_min - PERFIL.lon_ref) * PERFIL.escala) + 1;
    var xmax = Math.round(PERFIL.x_ref + (PERFIL.lon_max - PERFIL.lon_ref) * PERFIL.escala) - 1;
    var ymin = PERFIL.y_ref + 1, ymax = Math.round(PERFIL.y_ref + (PERFIL.lat_ref - PERFIL.lat_min) * PERFIL.escala) - 1;
    var x0 = Math.max(xmin, Math.min(xmax - lado, Math.round(p.x - lado / 2)));
    var y0 = Math.max(ymin, Math.min(ymax - lado, Math.round(p.y - lado / 2)));
    return {
      x0: x0, y0: y0, largura: lado, altura: lado, meia_graus: meia,
      marcador: { x: r1(p.x - x0), y: r1(p.y - y0) }, legenda: PERFIL.legenda
    };
  }

  function consultarSatelite(c, op) {
    op = op || {};
    var modo = op.modo === "agora" ? "agora" : "coleta";
    var T = modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc, t = ms(T), buscar = op.buscar;
    var urls = [0, 1, 2].map(function (k) { return urlListaGOES(t - k * HORA); });
    var base = { modo: modo, T: T, deslocamento_min: c.deslocamento_min, fontes: [] };
    return Promise.all(urls.map(function (u) {
      return Promise.resolve().then(function () { return buscar(u, { tipo: "texto" }); })
        .then(function (r) { return r && r.status === 200 ? { url: u, cenas: lerListaGOES(r.texto) } : null; })
        .catch(function () { return null; });
    })).then(function (listas) {
      var ok = listas.filter(Boolean), cenas = [], urlDe = {};
      ok.forEach(function (l) { l.cenas.forEach(function (x) { cenas.push(x); urlDe[x.chave] = l.url; }); });
      if (!ok.length) return Object.assign(base, { estado: "indisponivel", motivo: "a lista de cenas do GOES (NOAA) não respondeu" });
      var sel = selecionarCena(cenas, T);
      if (!sel) return Object.assign(base, { estado: "indisponivel", motivo: "nenhuma cena do GOES terminou nas 3 h anteriores" });
      // Em 'Agora' a cena mais nova pode ainda não ter imagem no CPTEC: tenta até duas anteriores.
      // 'Na coleta' nunca troca de cena: vale a que terminou mais perto da visita.
      var candidatas = modo === "coleta" ? [sel.cena] : cenas.filter(function (x) {
        return ms(x.fim) <= t && t - ms(x.fim) <= LIMITE_CENA;
      }).sort(function (a, b) { return ms(b.fim) - ms(a.fim); }).slice(0, 3);
      var puladas = [], px = pixelCPTEC(c.lat, c.lon), r = null;
      function montar(sc) {
        var cena = Object.assign({}, sc, { url_lista: urlDe[sc.chave] }), url = urlCPTEC(cena);
        var m = Object.assign({}, base, { cena: cena, fontes: [cena.url_lista, url] });
        var delta = r1((t - ms(cena.fim)) / MIN);
        if (modo === "agora") m.idade_min = delta; else m.delta_min = delta;
        m.imagem = { url: url, perfil: PERFIL.id, conferida: false, recorte: null, retangulo: null, px: null };
        if (puladas.length) {
          m.nota = "A imagem da cena das " + puladas.map(function (x) { return hhmm(ms(x.inicio), true) + " UTC"; }).join(" e ") +
            (puladas.length > 1 ? " ainda não foram publicadas" : " ainda não foi publicada") +
            " pelo CPTEC; foi usada a cena anterior, a mais recente com imagem.";
        }
        return m;
      }
      if (!px.dentro) return Object.assign(montar(sel.cena), { estado: "nao_cobre", motivo: "o ponto fica fora da imagem do CPTEC (América do Sul)" });
      function tentar(k) {
        var sc = candidatas[k];
        return Promise.resolve().then(function () { return buscar(urlCPTEC(sc), { tipo: "binario" }); }).then(function (resp) {
          if (!resp || resp.status !== 200 || !resp.bytes) {
            var e = new Error("HTTP " + (resp && resp.status));
            e.http = resp && resp.status;
            throw e;
          }
          return { cena: sc, bytes: resp.bytes };
        }).catch(function (e) {
          if (e && e.http === 404 && k + 1 < candidatas.length) { puladas.push(sc); return tentar(k + 1); }
          throw e;
        });
      }
      return tentar(0).then(function (achou) {
        r = montar(achou.cena);
        return (op.decodificar || decodificarImagem)(achou.bytes);
      }).then(function (im) {
        if (!im || im.largura !== PERFIL.largura || im.altura !== PERFIL.altura) {
          return Object.assign(r, { estado: "nao_conferida", motivo: "a imagem do CPTEC não tem o tamanho esperado (" + PERFIL.largura + " × " + PERFIL.altura + " px): georreferência não conferida" });
        }
        var ret = recorteCPTEC(c.lat, c.lon);
        return Promise.resolve(im.recortar(ret)).then(function (dados) {
          r.imagem.conferida = true;
          r.imagem.recorte = dados || null;
          r.imagem.retangulo = { x0: ret.x0, y0: ret.y0, largura: ret.largura, altura: ret.altura, meia_graus: ret.meia_graus };
          r.imagem.px = { x: r1(px.x), y: r1(px.y) };
          return Object.assign(r, { estado: "ok" });
        });
      }).catch(function (e) {
        if (!r) { puladas = []; r = montar(sel.cena); }
        return Object.assign(r, { estado: "nao_conferida", motivo: "imagem do CPTEC indisponível (" + ((e && e.message) || "erro") + ")" });
      });
    });
  }
  function textoSatelite(r) {
    if (!r || !r.cena) return "Imagem de satélite: consulta indisponível" + (r && r.motivo ? " (" + r.motivo + ")" : "") + ".";
    var d = r.deslocamento_min, c = r.cena;
    var s = "Cena " + c.satelite + " (ABI, canal 13, 10,3 µm) adquirida de " + horaLocal(c.inicio, d, true).replace(/ \(UTC.*$/, "") +
      " a " + hhmm(ms(c.fim) + (typeof d === "number" ? d : -180) * MIN, true) + " (" + fuso(typeof d === "number" ? d : -180) + "), " +
      hhmm(ms(c.inicio), true) + " a " + hhmm(ms(c.fim), true) + " UTC";
    if (r.modo === "agora") s += "; idade da cena: " + num(r.idade_min) + " min.";
    else s += "; terminou " + num(r.delta_min) + " min antes da coleta.";
    if (r.estado === "nao_conferida") s += " A imagem do CPTEC não foi conferida (" + r.motivo + "): o ponto não foi marcado.";
    if (r.estado === "nao_cobre") s += " O ponto fica fora da imagem do CPTEC.";
    if (r.nota) s += " " + r.nota;
    return s;
  }

  // ----------------------------------------------------------------- chuva --
  function estacaoMaisProxima(estacoes, lat, lon, T) {
    var t = ms(T), melhor = null;
    (estacoes || []).forEach(function (e) {
      var ini = ms(e.DT_INICIO_OPERACAO), fim = e.DT_FIM_OPERACAO ? ms(e.DT_FIM_OPERACAO) : Infinity;
      var la = parseFloat(e.VL_LATITUDE), lo = parseFloat(e.VL_LONGITUDE);
      if (!isFinite(la) || !isFinite(lo) || !(ini <= t) || !(fim >= t)) return;
      var d = distanciaKm(lat, lon, la, lo);
      if (!melhor || d < melhor.d) melhor = { e: e, d: d, la: la, lo: lo };
    });
    if (!melhor) return null;
    return {
      codigo: melhor.e.CD_ESTACAO, nome: melhor.e.DC_NOME, uf: melhor.e.SG_ESTADO, lat: melhor.la, lon: melhor.lo,
      distancia_km: r1(melhor.d), inicio_operacao: melhor.e.DT_INICIO_OPERACAO, situacao_atual: melhor.e.CD_SITUACAO || null
    };
  }
  function janela(fim, horas) {
    var hs = [];
    for (var k = horas - 1; k >= 0; k--) hs.push(iso(fim - k * HORA));
    return { inicio: iso(fim - horas * HORA), fim: iso(fim), horas: hs };
  }
  function janelasChuva(T) {
    var fim = Math.floor(ms(T) / HORA) * HORA;
    return { h24: janela(fim, 24), h72: janela(fim, 72) };
  }
  function chaveLeitura(l) {
    var d = String(l.DT_MEDICAO || "").slice(0, 10), h = String(l.HR_MEDICAO || "").replace(/\D/g, "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || h.length < 2) return null;
    h = ("0000" + h).slice(-4);
    return d + "T" + h.slice(0, 2) + ":" + h.slice(2) + ":00Z";
  }
  function acumular(leituras, j) {
    var por = {};
    (leituras || []).forEach(function (l) { var k = chaveLeitura(l); if (k) por[k] = l; });
    var lacunas = [], invalidas = [], soma = 0, recebidas = 0;
    j.horas.forEach(function (h) {
      var l = por[h];
      if (!l || l.CHUVA === null || l.CHUVA === undefined || l.CHUVA === "") { lacunas.push(h); return; }
      var v = typeof l.CHUVA === "number" ? l.CHUVA : Number(String(l.CHUVA).replace(",", "."));
      if (!isFinite(v) || v < 0) { invalidas.push(h); lacunas.push(h); return; }
      soma += v; recebidas++;
    });
    var esperadas = j.horas.length, completa = recebidas === esperadas, s = r1(soma);
    var texto = completa ? num(s) + " mm" :
      recebidas === 0 ? "sem leituras (0 de " + esperadas + " h)" :
        "pelo menos " + num(s) + " mm (parcial: " + recebidas + " de " + esperadas + " h)";
    return {
      inicio: j.inicio, fim: j.fim, esperadas: esperadas, recebidas: recebidas, lacunas: lacunas, invalidas: invalidas,
      soma_mm: s, completa: completa, texto: texto
    };
  }
  function ymdBR(ymd) { var p = String(ymd).split("-"); return p[2] + "/" + p[1] + "/" + p[0]; }
  function latin1(b) {
    var s = "";
    for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return s;
  }
  /* CSV anual de uma estação automática (dados históricos do INMET, Latin-1, separador ";", vírgula decimal).
   * Cabeçalho com o código da estação; depois "Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);…" (2019+: 2026/01/01;0000 UTC,
   * antes: 2018-01-01;00:00). A leitura das HH cobre a hora anterior. Vazio ou -9999 é hora sem leitura. */
  function lerCSVHistorico(bytes) {
    var linhas = latin1(bytes).split(/\r?\n/), ic = -1, colP = -1, codigo = null, i, k;
    for (i = 0; i < linhas.length && i < 30; i++) {
      var cab = linhas[i].split(";");
      if (/^codigo/i.test(cab[0].trim())) codigo = (cab[1] || "").trim();
      if (/^data\b/i.test(cab[0].trim()) && /^hora/i.test((cab[1] || "").trim())) {
        for (k = 0; k < cab.length; k++) if (/precipita/i.test(cab[k])) { colP = k; break; }
        ic = i;
        break;
      }
    }
    if (ic < 0 || colP < 0) throw new Error("CSV sem a coluna de precipitação");
    var out = [];
    for (i = ic + 1; i < linhas.length; i++) {
      var c = linhas[i].split(";");
      if (c.length <= colP) continue;
      var d = c[0].trim().replace(/\//g, "-"), h = c[1].replace(/\D/g, "").slice(0, 4), v = c[colP].trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || h.length < 2) continue;
      out.push({ DT_MEDICAO: d, HR_MEDICAO: h, CHUVA: v === "" || v === "-9999" ? null : v.replace(",", ".") });
    }
    return { codigo: codigo, leituras: out };
  }
  /* Período do arquivo pelo nome da entrada: INMET_NE_CE_A342_CRATEUS_01-01-2026_A_30-11-2026.CSV → "2026-11-30". */
  function coberturaHistorico(nome) {
    var m = /_(\d{2})-(\d{2})-(\d{4})_A_(\d{2})-(\d{2})-(\d{4})\.csv$/i.exec(nome || "");
    return m ? m[6] + "-" + m[5] + "-" + m[4] : null;
  }
  /* Medição horária da estação no arquivo anual de dados históricos (sem token; publicado periodicamente pelo INMET).
   * Lê do ZIP só o índice e o CSV da estação; um ano sem arquivo vira lacuna. */
  function chuvaHistorico(est, j, op) {
    var a0 = new Date(ms(j.h72.inicio) + HORA).getUTCFullYear(), a1 = new Date(ms(j.h72.fim)).getUTCFullYear(), anos = [];
    for (var a = a0; a <= a1; a++) anos.push(a);
    var re = new RegExp("_" + est.codigo + "_.*\\.csv$", "i");
    function cobre(ate) { return !!ate && ms(ate + "T23:00:00Z") >= ms(j.h72.fim); }
    return Promise.all(anos.map(function (ano) {
      var url = INMET_HISTORICO + ano + ".zip", vista = null;
      // no último ano, o nome da entrada diz até onde o arquivo vai: se não cobre a janela, o CSV nem é baixado
      function quer(nome) {
        if (!re.test(nome)) return false;
        if (ano !== a1) return true;
        vista = nome;
        return !coberturaHistorico(nome) || cobre(coberturaHistorico(nome));
      }
      return lerEntradasZip(url, quer, op).then(function (m) {
        var nome = Object.keys(m)[0], csv = lerCSVHistorico(m[nome]);
        if (csv.codigo && csv.codigo.toUpperCase() !== String(est.codigo).toUpperCase()) throw new Error("o CSV é da estação " + csv.codigo);
        return { ano: ano, url: url, entrada: nome, ate: coberturaHistorico(nome), leituras: csv.leituras };
      }).catch(function (e) {
        var msg = (e && e.message) || "erro";
        if (vista && /ZIP sem entrada/.test(msg)) return { ano: ano, url: url, entrada: vista, ate: coberturaHistorico(vista), leituras: [] };
        return { ano: ano, url: url, erro: /ZIP sem entrada/.test(msg) ? "a estação " + est.codigo + " não está no arquivo" : msg };
      });
    })).then(function (rs) {
      var notas = [], arquivos = [], fontes = [], leituras = [], doFim = null;
      rs.forEach(function (x) {
        if (x.erro) { notas.push("arquivo de " + x.ano + " indisponível (" + x.erro + ")"); return; }
        arquivos.push({ url: x.url, entrada: x.entrada, ate: x.ate });
        fontes.push(x.url + "#" + x.entrada);
        leituras = leituras.concat(x.leituras);
        if (x.ano === a1) doFim = x;
      });
      if (!doFim) return { estado: "indisponivel", fontes: fontes, motivo: notas.join("; ") || "arquivo indisponível" };
      if (!cobre(doFim.ate)) {
        return { estado: "indisponivel", fontes: fontes, motivo: "o arquivo de " + a1 + " vai até " + (doFim.ate ? ymdBR(doFim.ate) : "data não informada") +
          " (publicação periódica do INMET); as 72 h anteriores ainda não estão nele" };
      }
      return { estado: "ok", fontes: fontes, arquivos: arquivos, notas: notas, h24: acumular(leituras, j.h24), h72: acumular(leituras, j.h72) };
    });
  }
  /* Chuva medida na estação do INMET mais próxima: API com o token do engenheiro (dados recentes); sem token, ou se a API
   * recusar, o arquivo anual de dados históricos da mesma estação. Medição e estimativa de modelo nunca se misturam. */
  function consultarChuva(c, op) {
    op = op || {};
    var modo = op.modo === "agora" ? "agora" : "coleta";
    var T = modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc, buscar = op.buscar;
    var base = { modo: modo, T: T, unidade: "mm", tipo: "medicao", fontes: [INMET_ESTACOES] };
    return Promise.resolve().then(function () { return buscar(INMET_ESTACOES, { tipo: "texto" }); }).then(function (r) {
      if (!r || r.status !== 200) throw new Error("lista de estações: HTTP " + (r && r.status));
      var est = estacaoMaisProxima(JSON.parse(r.texto), c.lat, c.lon, T);
      if (!est) return Object.assign(base, { estado: "indisponivel", motivo: "nenhuma estação do INMET em operação na data" });
      base.estacao = est;
      var j = janelasChuva(T);
      base.janelas = { h24: { inicio: j.h24.inicio, fim: j.h24.fim }, h72: { inicio: j.h72.inicio, fim: j.h72.fim } };
      var token = String(op.token_inmet || "").trim(), viaToken;
      if (!token) {
        viaToken = Promise.resolve({ falha: "o INMET exige token pessoal para os dados recentes da estação (informe o seu em Sobre → Token do INMET)" });
      } else {
        var caminho = j.h72.inicio.slice(0, 10) + "/" + j.h72.fim.slice(0, 10) + "/" + est.codigo + "/";
        base.fontes.push(INMET_DADOS + caminho + "{token}");
        viaToken = Promise.resolve().then(function () { return buscar(INMET_DADOS + caminho + encodeURIComponent(token), { tipo: "texto" }); }).then(function (rd) {
          var dados = rd && rd.status === 200 && rd.texto ? JSON.parse(rd.texto) : null;
          if (!dados || !dados.length) return { falha: "o INMET não devolveu dados pela API com token (HTTP " + (rd && rd.status) + "): token recusado ou estação sem dados" };
          return { ok: Object.assign(base, { estado: "ok", origem: "inmet_api", h24: acumular(dados, j.h24), h72: acumular(dados, j.h72) }) };
        }).catch(function (e) { return { falha: "a API do INMET com token falhou (" + ((e && e.message) || "erro") + ")" }; });
      }
      return viaToken.then(function (rt) {
        if (rt.ok) return rt.ok;
        return chuvaHistorico(est, j, op).then(function (rh) {
          rh.fontes.forEach(function (f) { base.fontes.push(f); });
          if (rh.estado !== "ok") return Object.assign(base, { estado: "indisponivel", motivo: rt.falha + "; arquivo de dados históricos do INMET: " + rh.motivo });
          var notas = (token ? [rt.falha] : []).concat(rh.notas);
          var r = Object.assign(base, { estado: "ok", origem: "inmet_historico", arquivos: rh.arquivos, h24: rh.h24, h72: rh.h72 });
          if (notas.length) r.nota = notas.join("; ");
          return r;
        });
      });
    }).catch(function (e) {
      return Object.assign(base, { estado: "indisponivel", motivo: "consulta ao INMET falhou (" + ((e && e.message) || "erro") + ")" });
    });
  }
  function origemChuva(r) {
    if (r.origem === "inmet_historico") {
      return "medição horária do arquivo de dados históricos do INMET (" + (r.arquivos || []).map(function (a) {
        return (/(\d{4})\.zip$/.exec(a.url) || [])[1] + ", até " + ymdBR(a.ate);
      }).join("; ") + ")";
    }
    return "medição horária pela API do INMET (token do engenheiro)";
  }
  function textoChuva(r) {
    if (!r || r.estado !== "ok") {
      return "Chuva antes da " + (r && r.modo === "agora" ? "consulta" : "coleta") + ": consulta indisponível" + (r && r.motivo ? " (" + r.motivo + ")" : "") + "." +
        (r && r.estacao ? " Estação mais próxima: " + r.estacao.codigo + " – " + r.estacao.nome + ", a " + num(r.estacao.distancia_km) + " km." : "");
    }
    var e = r.estacao;
    return "Estação " + e.codigo + " – " + e.nome + " (" + e.uf + "), a " + num(e.distancia_km) + " km do ponto; " + origemChuva(r) + ". Chuva nas 24 h anteriores (" +
      horaUTC(r.h24.inicio) + " a " + horaUTC(r.h24.fim) + "): " + r.h24.texto + ". Nas 72 h anteriores: " + r.h72.texto + "." +
      (r.h24.lacunas.length || r.h72.lacunas.length ? " Horas sem leitura válida: " + r.h72.lacunas.length + " na janela de 72 h." : "") +
      (r.nota ? " Observação: " + r.nota + "." : "");
  }

  // ------------------------------------------------- chuva estimada (modelo) --
  var NOME_MODELO = { GEOSIT: "GEOS-IT", MERRA2: "MERRA-2" };
  function ymdUTC(t) { var d = new Date(t); return d.getUTCFullYear() + d2(d.getUTCMonth() + 1) + d2(d.getUTCDate()); }
  /* Hourly API da NASA POWER: o rótulo HH é a média de HH:00 a HH+1:00 UTC (início da hora), em mm/h.
   * Pede do dia da primeira hora da janela de 72 h ao dia da última (fim − 1 h). */
  function urlPower(lat, lon, j) {
    return NASA_POWER + "?parameters=PRECTOTCORR&community=AG&longitude=" + lon.toFixed(4) + "&latitude=" + lat.toFixed(4) +
      "&start=" + ymdUTC(ms(j.h72.inicio)) + "&end=" + ymdUTC(ms(j.h72.fim) - HORA) + "&format=JSON&time-standard=UTC";
  }
  /* Estimativa de modelo (reanálise GEOS-IT/MERRA-2) na célula de 0,5° × 0,625°; não é medição e fica separada da chuva medida. */
  function consultarChuvaModelo(c, op) {
    op = op || {};
    var modo = op.modo === "agora" ? "agora" : "coleta";
    var T = modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc, j = janelasChuva(T), url = urlPower(c.lat, c.lon, j);
    var base = { modo: modo, T: T, tipo: "modelo", origem: "nasa_power", produto: "PRECTOTCORR", resolucao: "0,5° × 0,625°", unidade: "mm", fontes: [url],
      janelas: { h24: { inicio: j.h24.inicio, fim: j.h24.fim }, h72: { inicio: j.h72.inicio, fim: j.h72.fim } } };
    return Promise.resolve().then(function () { return op.buscar(url, { tipo: "texto" }); }).then(function (r) {
      if (!r || r.status !== 200 || !r.texto) throw new Error("HTTP " + (r && r.status));
      var d = JSON.parse(r.texto), par = d.properties && d.properties.parameter && d.properties.parameter.PRECTOTCORR;
      if (!par) throw new Error("resposta sem PRECTOTCORR");
      var cab = d.header || {}, vazio = cab.fill_value !== undefined ? cab.fill_value : -999, g = (d.geometry && d.geometry.coordinates) || [];
      var leituras = Object.keys(par).map(function (k) {
        var t = Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8), +k.slice(8, 10)) + HORA, v = par[k];
        return { DT_MEDICAO: iso(t).slice(0, 10), HR_MEDICAO: d2(new Date(t).getUTCHours()) + "00", CHUVA: v === vazio || v === null ? null : v };
      });
      return Object.assign(base, {
        estado: "ok", unidade_fonte: (d.parameters && d.parameters.PRECTOTCORR && d.parameters.PRECTOTCORR.units) || null,
        ponto_fonte: { lat: g[1], lon: g[0] }, modelos: (cab.sources || []).map(function (x) { return NOME_MODELO[x] || x; }),
        versao_api: (cab.api && cab.api.version) || null, h24: acumular(leituras, j.h24), h72: acumular(leituras, j.h72)
      });
    }).catch(function (e) {
      return Object.assign(base, { estado: "indisponivel", motivo: "consulta à NASA POWER falhou (" + ((e && e.message) || "erro") + ")" });
    });
  }
  function textoChuvaModelo(r) {
    if (!r || r.estado !== "ok") return "Chuva estimada (NASA POWER): consulta indisponível" + (r && r.motivo ? " (" + r.motivo + ")" : "") + ".";
    var s = "Estimativa do modelo " + ((r.modelos && r.modelos.length ? r.modelos.join("/") : "GEOS-IT/MERRA-2")) + " pela NASA POWER (" + r.produto +
      ") na célula de " + r.resolucao + " que contém o ponto; não é medição no talhão. Chuva nas 24 h anteriores (" + horaUTC(r.h24.inicio) + " a " +
      horaUTC(r.h24.fim) + "): " + r.h24.texto + ". Nas 72 h anteriores: " + r.h72.texto + ".";
    if (!r.h24.completa || !r.h72.completa) s += " As horas que a NASA POWER ainda não publicou (atraso típico de 2 a 3 dias) ficam como lacuna.";
    return s;
  }

  function textoAguaSolo(r) {
    if (r.estado !== "ok") return "Série diária da NASA POWER: consulta indisponível (" + (r.motivo || "sem motivo") + ").";
    function dia(iso) { return dataBR(Date.parse(iso + "T00:00:00Z")); }
    return "Série diária da NASA POWER de " + dia(r.diario.inicio) + " a " + dia(r.diario.fim) + " (" + r.diario.datas.length + " dias) e normais mensais de " +
      r.normais.ano_inicio + " a " + r.normais.ano_fim + ", na célula que contém o ponto.";
  }

  // ---------------------------------------------------------- água no solo --
  /* Série diária de 120 dias no dia solar local e normais mensais de 25 anos da NASA POWER, comunidade AG
   * (AGUA_SOLO_ESPEC, P1 a P4). A leitura é a do GeoAgua; falha de rede ou de leitura vira "indisponível" com o motivo,
   * e os dois endereços pedidos ficam registrados. */
  function consultarAguaSolo(c, op) {
    op = op || {};
    var modo = op.modo === "agora" ? "agora" : "coleta";
    var T = modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc, fontes = [];
    function indisponivel(motivo) { return { estado: "indisponivel", motivo: motivo, modo: modo, T: T, fontes: fontes }; }
    if (!Agua) return Promise.resolve(indisponivel("o módulo da água no solo (agua.js) não foi carregado"));
    function pedir(url) {
      return Promise.resolve(op.buscar(url, { tipo: "texto" })).then(function (r) {
        if (!r || r.status !== 200 || !r.texto) throw new Error("HTTP " + (r && r.status));
        return r.texto;
      });
    }
    return Promise.resolve().then(function () {
      var urlD = Agua.urlPowerDiario(c.lat, c.lon, Agua.janelaDiaria(T, c.lon)), urlN = Agua.urlNormais(c.lat, c.lon, T);
      fontes = [urlD, urlN];
      return Promise.all([pedir(urlD), pedir(urlN)]).then(function (t) {
        return { estado: "ok", modo: modo, T: T, diario: Object.assign({ url: urlD }, Agua.lerPowerDiario(t[0])),
          normais: Object.assign({ url: urlN }, Agua.lerNormais(t[1])), fontes: fontes };
      });
    }).catch(function (e) {
      return indisponivel("consulta à NASA POWER falhou (" + ((e && e.message) || "erro") + ")");
    });
  }

  // ---------------------------------------------------------------- avisos --
  function xmlTexto(s) {
    return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (m, n) { return String.fromCharCode(+n); })
      .replace(/&amp;/g, "&").trim();
  }
  function tag(xml, nome) {
    var m = new RegExp("<" + nome + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + nome + ">").exec(xml);
    return m ? xmlTexto(m[1]) : null;
  }
  /* Hora do RSS do INMET: "2026-12-11 10:00:00.0", hora de Brasília sem fuso. */
  function horaBrasilia(s) { return iso(ms(String(s).trim().slice(0, 19).replace(" ", "T") + "-03:00")); }
  function lerRSS(xml) {
    var itens = [], re = /<item>([\s\S]*?)<\/item>/g, m;
    while ((m = re.exec(String(xml || "")))) {
      var it = m[1], link = tag(it, "link") || "", desc = tag(it, "description") || "";
      var id = (/\/avisos\/rss\/(\d+)/.exec(link) || [])[1];
      var campo = function (rot) { var x = new RegExp(rot + "<\\/th>\\s*<td>([^<]*)").exec(desc); return x ? x[1].trim() : null; };
      var ini = campo("In[^<]{1,3}cio"), fim = campo("Fim");
      if (!id || !ini || !fim) continue;
      itens.push({ id: id, url: INMET_RSS + "/" + id, evento: campo("Evento"), severidade: campo("Severidade"), inicio: horaBrasilia(ini), fim: horaBrasilia(fim) });
    }
    return itens;
  }
  function lerCAP(xml) {
    xml = String(xml || "");
    var poligonos = [], re = /<polygon>([^<]+)<\/polygon>/g, m, municipios = [], param = {};
    while ((m = re.exec(xml))) {
      poligonos.push(m[1].trim().split(/\s+/).map(function (p) { var v = p.split(","); return [+v[0], +v[1]]; }));
    }
    var rp = /<parameter>\s*<valueName>([^<]*)<\/valueName>\s*<value>([\s\S]*?)<\/value>\s*<\/parameter>/g;
    while ((m = rp.exec(xml))) param[m[1].trim()] = xmlTexto(m[2]);
    (param.Municipios || "").replace(/\((\d{7})\)/g, function (x, cod) { municipios.push(cod); return x; });
    return {
      identificador: tag(xml, "identifier"), remetente: tag(xml, "senderName") || tag(xml, "sender"),
      emitido: iso(ms(tag(xml, "sent"))), inicio: iso(ms(tag(xml, "onset"))), fim: iso(ms(tag(xml, "expires"))),
      evento: tag(xml, "event"), severidade: tag(xml, "severity"), titulo: tag(xml, "headline"),
      descricao: tag(xml, "description"), instrucao: tag(xml, "instruction"), web: tag(xml, "web"),
      area: tag(xml, "areaDesc"), estados: param.Estados || null, poligonos: poligonos, municipios: municipios
    };
  }
  function dentroAnel(anel, x, y) {
    var dentro = false;
    for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      var xi = anel[i][0], yi = anel[i][1], xj = anel[j][0], yj = anel[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro = !dentro;
    }
    return dentro;
  }
  function pontoNoPoligonoCAP(pol, lat, lon) {
    // CAP: pares "lat,lon"
    return dentroAnel(pol.map(function (p) { return [p[1], p[0]]; }), lon, lat);
  }
  function avisoAplicavel(cap, ponto, T, municipio) {
    var t = ms(T);
    if (!(ms(cap.emitido) <= t && ms(cap.inicio) <= t && t <= ms(cap.fim))) return false;
    var noPol = (cap.poligonos || []).some(function (p) { return pontoNoPoligonoCAP(p, ponto.lat, ponto.lon); });
    return noPol || (!!municipio && (cap.municipios || []).indexOf(String(municipio)) >= 0);
  }
  function consultarAvisos(c, op) {
    op = op || {};
    var modo = op.modo === "agora" ? "agora" : "coleta";
    var T = modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc, t = ms(T), buscar = op.buscar;
    var base = { modo: modo, T: T, municipio_ibge: op.municipio ? String(op.municipio) : null, aplicaveis: [],
      cobertura: { verificavel: false, inicio_mais_antigo: null }, fontes: [INMET_RSS] };
    return Promise.resolve().then(function () { return buscar(INMET_RSS, { tipo: "texto" }); }).then(function (r) {
      if (!r || r.status !== 200) throw new Error("HTTP " + (r && r.status));
      var itens = lerRSS(r.texto);
      var antigo = itens.reduce(function (a, i) { return Math.min(a, ms(i.inicio)); }, Infinity);
      base.cobertura = { verificavel: isFinite(antigo) && antigo <= t - JANELA_HISTORICO_AVISOS, inicio_mais_antigo: isFinite(antigo) ? iso(antigo) : null, itens_no_feed: itens.length };
      var candidatos = itens.filter(function (i) { return ms(i.inicio) - 3 * HORA <= t && t <= ms(i.fim) + 3 * HORA; });
      return Promise.all(candidatos.map(function (i) {
        return Promise.resolve().then(function () { return buscar(i.url, { tipo: "texto" }); }).then(function (rc) {
          if (!rc || rc.status !== 200) throw new Error("HTTP " + (rc && rc.status));
          return { item: i, cap: lerCAP(rc.texto) };
        }).catch(function () { return { item: i, falhou: true }; });
      })).then(function (res) {
        var falhas = res.filter(function (x) { return x.falhou; });
        res.forEach(function (x) {
          if (x.falhou || !avisoAplicavel(x.cap, c, T, op.municipio)) return;
          base.aplicaveis.push(Object.assign({ id: x.item.id, url: x.item.url }, {
            identificador: x.cap.identificador, evento: x.cap.evento, severidade: x.item.severidade || x.cap.severidade,
            emitido: x.cap.emitido, inicio: x.cap.inicio, fim: x.cap.fim, area: x.cap.area, texto: x.cap.descricao,
            instrucao: x.cap.instrucao, web: x.cap.web, remetente: x.cap.remetente
          }));
          base.fontes.push(x.item.url);
        });
        if (falhas.length) {
          return Object.assign(base, { estado: "indisponivel",
            motivo: falhas.length === 1 ? "1 aviso do período não pôde ser conferido" : falhas.length + " avisos do período não puderam ser conferidos" });
        }
        if (!base.cobertura.verificavel) {
          return Object.assign(base, { estado: "historico_nao_verificavel", motivo: "o feed de avisos começa em " + (base.cobertura.inicio_mais_antigo ? dataBR(ms(base.cobertura.inicio_mais_antigo)) : "—") + ", menos de 7 dias antes" });
        }
        return Object.assign(base, { estado: "ok" });
      });
    }).catch(function (e) {
      return Object.assign(base, { estado: "indisponivel", motivo: "o feed de avisos do INMET não respondeu (" + ((e && e.message) || "erro") + ")" });
    });
  }
  function descreverAviso(a, desloc) {
    return a.evento + " (" + a.severidade + "), emitido em " + horaLocal(a.emitido, desloc) + ", válido de " + horaLocal(a.inicio, desloc) +
      " a " + horaLocal(a.fim, desloc) + ". Área: " + a.area + ". Texto oficial: " + a.texto + " Fonte: INMET, " + a.url + ".";
  }
  function textoAvisos(r, desloc) {
    var quando = r && r.modo === "agora" ? "agora" : "no horário da coleta";
    var lista = r && r.aplicaveis && r.aplicaveis.length ? " " + r.aplicaveis.map(function (a) { return descreverAviso(a, desloc); }).join(" ") : "";
    if (!r || r.estado === "indisponivel") {
      return (r && r.aplicaveis && r.aplicaveis.length ? "Consulta incompleta: " + r.motivo + "; a ausência de outros avisos não é afirmada." + lista :
        "Consulta indisponível: os avisos do INMET não puderam ser consultados.");
    }
    if (r.estado === "historico_nao_verificavel") {
      return "Histórico não verificável: " + r.motivo + " da coleta; a ausência de aviso não pode ser afirmada." + lista;
    }
    if (!r.aplicaveis.length) return "Nenhum aviso do INMET válido " + quando + " cobria o ponto.";
    return r.aplicaveis.length + (r.aplicaveis.length > 1 ? " avisos do INMET válidos " : " aviso do INMET válido ") + quando +
      (r.aplicaveis.length > 1 ? " cobriam" : " cobria") + " o ponto:" + lista;
  }

  // ------------------------------------------------------------------ seca --
  function edicaoVigente(edicoes, T) {
    var t = ms(T), melhor = null;
    (edicoes || []).forEach(function (e) {
      if (e.final === false) return;
      var p = ms(String(e.data_criacao || "") + "-03:00");
      if (p <= t && (!melhor || p > melhor.p)) melhor = { e: e, p: p };
    });
    return melhor ? melhor.e : null;
  }
  function camadaSeca(edicao) { return MESES[edicao.mes - 1].replace("ç", "c") + String(edicao.ano).slice(-2); }
  function u16(b, i) { return b[i] | (b[i + 1] << 8); }
  function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 16777216; }
  function nomeBase(n) { return String(n).split("/").pop().toLowerCase(); }
  function inflarPadrao(bytes) {
    if (typeof DecompressionStream !== "undefined") {
      var ds = new DecompressionStream("deflate-raw");
      var s = new Blob([bytes]).stream().pipeThrough(ds);
      return new Response(s).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
    }
    if (typeof window !== "undefined" && window.GeoAndroid && window.GeoAndroid.inflar) {
      return Promise.resolve(base64ParaBytes(window.GeoAndroid.inflar(bytesParaBase64(bytes))));
    }
    return Promise.reject(new Error("descompactação indisponível neste aparelho"));
  }
  /* Lê do ZIP remoto só o índice e as entradas pedidas, com pedidos de faixa. "nomes" é a lista de nomes de arquivo (sem pasta,
   * chaves em minúsculas) ou uma função que recebe o nome (sem pasta) e diz se a entrada interessa (chave: o nome original). */
  function lerEntradasZip(url, nomes, op) {
    op = op || {};
    var buscar = op.buscar, inflar = op.inflar || inflarPadrao, filtro = typeof nomes === "function" ? nomes : null;
    var quer = filtro ? [] : nomes.map(function (n) { return n.toLowerCase(); });
    return Promise.resolve(buscar(url, { tipo: "binario", sufixo: 65536 })).then(function (r) {
      if (!r || (r.status !== 200 && r.status !== 206) || !r.bytes) throw new Error("ZIP: HTTP " + (r && r.status));
      var b = r.bytes, i = b.length - 22;
      while (i >= 0 && !(b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6)) i--;
      if (i < 0) throw new Error("ZIP sem índice");
      var tam = u32(b, i + 12), off = u32(b, i + 16), ini = off + tam - i;
      if (off >= ini) return { b: b, p: off - ini, tam: tam };
      // índice maior que o trecho final (ex.: 630 estações no ZIP anual do INMET): pede só o índice
      return Promise.resolve(buscar(url, { tipo: "binario", faixa: [off, off + tam - 1] })).then(function (ri) {
        if (!ri || (ri.status !== 200 && ri.status !== 206) || !ri.bytes || ri.bytes.length < tam) throw new Error("índice do ZIP incompleto");
        return { b: ri.bytes, p: ri.bytes.length > tam ? off : 0, tam: tam };
      });
    }).then(function (ix) {
      var b = ix.b, p = ix.p, fim = p + ix.tam, achadas = {}, ordem = [];
      while (p < fim && u32(b, p) === 0x02014b50) {
        var metodo = u16(b, p + 10), comp = u32(b, p + 20), nl = u16(b, p + 28), el = u16(b, p + 30), cl = u16(b, p + 32);
        var local = u32(b, p + 42), nome = "";
        for (var k = 0; k < nl; k++) nome += String.fromCharCode(b[p + 46 + k]);
        var nb = String(nome).split("/").pop(), chave = filtro ? (filtro(nb) ? nb : null) : (quer.indexOf(nb.toLowerCase()) >= 0 ? nb.toLowerCase() : null);
        if (chave && !achadas[chave]) { achadas[chave] = { metodo: metodo, comp: comp, local: local, nl: nl }; ordem.push(chave); }
        p += 46 + nl + el + cl;
      }
      var faltam = filtro ? (ordem.length ? [] : ["entrada pedida"]) : quer.filter(function (n) { return !achadas[n]; });
      if (faltam.length) throw new Error("ZIP sem " + faltam.join(", "));
      return Promise.all(ordem.map(function (n) {
        var e = achadas[n];
        return Promise.resolve(buscar(url, { tipo: "binario", faixa: [e.local, e.local + 30 + e.nl + 1024 + e.comp] })).then(function (rl) {
          var lb = rl.bytes;
          if (u32(lb, 0) !== 0x04034b50) throw new Error("cabeçalho local inválido em " + n);
          var ini = 30 + u16(lb, 26) + u16(lb, 28), dados = lb.slice(ini, ini + e.comp);
          if (dados.length < e.comp) throw new Error("trecho incompleto de " + n);
          return e.metodo === 0 ? dados : e.metodo === 8 ? inflar(dados) : Promise.reject(new Error("compressão " + e.metodo));
        }).then(function (bytes) { return [n, bytes]; });
      })).then(function (pares) {
        var o = {};
        pares.forEach(function (x) { o[x[0]] = x[1]; });
        return o;
      });
    });
  }
  function lerShapefile(shp, dbf) {
    var dv = new DataView(shp.buffer, shp.byteOffset, shp.byteLength), feicoes = [], p = 100;
    while (p + 8 <= shp.length) {
      var tamanho = dv.getInt32(p + 4, false) * 2, c = p + 8, tipo = dv.getInt32(c, true);
      if (tipo === 5 || tipo === 15 || tipo === 25) {
        var bbox = [dv.getFloat64(c + 4, true), dv.getFloat64(c + 12, true), dv.getFloat64(c + 20, true), dv.getFloat64(c + 28, true)];
        var np = dv.getInt32(c + 36, true), npt = dv.getInt32(c + 40, true), partes = [], aneis = [];
        for (var k = 0; k < np; k++) partes.push(dv.getInt32(c + 44 + 4 * k, true));
        var pb = c + 44 + 4 * np;
        for (k = 0; k < np; k++) {
          var a = partes[k], z = k + 1 < np ? partes[k + 1] : npt, anel = [];
          for (var q = a; q < z; q++) anel.push([dv.getFloat64(pb + 16 * q, true), dv.getFloat64(pb + 16 * q + 8, true)]);
          aneis.push(anel);
        }
        feicoes.push({ bbox: bbox, aneis: aneis, atributos: {} });
      } else {
        feicoes.push({ bbox: null, aneis: [], atributos: {} });
      }
      p = c + tamanho;
    }
    if (dbf) {
      var n = u32(dbf, 4), cab = u16(dbf, 8), reg = u16(dbf, 10), campos = [], i = 32;
      while (dbf[i] !== 0x0d && i < cab) {
        var nome = "";
        for (var j = 0; j < 11 && dbf[i + j]; j++) nome += String.fromCharCode(dbf[i + j]);
        campos.push({ nome: nome, tam: dbf[i + 16] });
        i += 32;
      }
      for (var rI = 0; rI < n && rI < feicoes.length; rI++) {
        var o = cab + rI * reg + 1, at = {};
        campos.forEach(function (cp) {
          var s = "";
          for (var t = 0; t < cp.tam; t++) s += String.fromCharCode(dbf[o + t]);
          at[cp.nome] = s.trim();
          o += cp.tam;
        });
        feicoes[rI].atributos = at;
      }
    }
    return feicoes;
  }
  function feicaoContem(f, x, y) {
    if (!f.bbox || x < f.bbox[0] || x > f.bbox[2] || y < f.bbox[1] || y > f.bbox[3]) return false;
    var dentro = false;
    f.aneis.forEach(function (a) { if (dentroAnel(a, x, y)) dentro = !dentro; });
    return dentro;
  }
  function classeSeca(feicoes, lat, lon) {
    var tem = {};
    (feicoes || []).forEach(function (f) {
      var cod = String(f.atributos.uf_codigo || f.atributos.UF_CODIGO || "").toLowerCase();
      if (cod && feicaoContem(f, lon, lat)) tem[cod] = true;
    });
    for (var k = 4; k >= 0; k--) if (tem["s" + k]) return "S" + k;
    return tem.si ? "SSR" : null;
  }
  function rotuloSeca(c) { return CLASSES_SECA[c] || "—"; }
  function consultarSeca(c, op) {
    op = op || {};
    var modo = op.modo === "agora" ? "agora" : "coleta";
    var T = modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc, buscar = op.buscar;
    var base = { modo: modo, T: T, fontes: [ANA_EDICOES] };
    return Promise.resolve().then(function () { return buscar(ANA_EDICOES, { tipo: "texto" }); }).then(function (r) {
      if (!r || r.status !== 200) throw new Error("edições: HTTP " + (r && r.status));
      var d = JSON.parse(r.texto), lista = (d.data && d.data.list) || d.list || [];
      var e = edicaoVigente(lista, T);
      if (!e) return Object.assign(base, { estado: "indisponivel", motivo: "nenhuma edição do Monitor publicada até " + dataBR(ms(T)) });
      var shp = e.shape && e.shape[0] ? ANA_ARQUIVOS + e.shape[0].path : null;
      var uf = op.uf || (op.municipio ? Number(String(op.municipio).slice(0, 2)) : null);
      var desc = (e.descricao || []).filter(function (x) { return x.tipo_area === 1 && Number(x.area) === Number(uf); })[0];
      base.edicao = {
        id: e.id, nome: e.nome, mes: e.mes, ano: e.ano, publicada_em: String(e.data_criacao) + "-03:00",
        mapa: e.path ? ANA_ARQUIVOS + e.path : null, relatorio: e.relatorio && e.relatorio[0] ? ANA_ARQUIVOS + e.relatorio[0].path : null,
        shapefile: shp
      };
      base.texto_uf = desc ? desc.descricao : null;
      if (!shp) return Object.assign(base, { estado: "indisponivel", motivo: "a edição não traz o mapa em shapefile" });
      base.fontes.push(shp);
      var camada = camadaSeca(e);
      return lerEntradasZip(shp, [camada + ".shp", camada + ".dbf"], { buscar: buscar, inflar: op.inflar }).then(function (ent) {
        var cl = classeSeca(lerShapefile(ent[camada + ".shp"], ent[camada + ".dbf"]), c.lat, c.lon);
        if (!cl) return Object.assign(base, { estado: "fora_da_area", classe: null, motivo: "o ponto fica fora da área monitorada" });
        return Object.assign(base, { estado: "ok", classe: cl, rotulo: rotuloSeca(cl) });
      });
    }).catch(function (e) {
      return Object.assign(base, { estado: "indisponivel", motivo: "consulta ao Monitor de Secas falhou (" + ((e && e.message) || "erro") + ")" });
    });
  }
  function textoSeca(r) {
    if (!r || r.estado === "indisponivel") return "Seca regional: consulta indisponível" + (r && r.motivo ? " (" + r.motivo + ")" : "") + ".";
    var e = r.edicao, ed = "edição de " + e.nome + " do Monitor de Secas (ANA), publicada em " + dataBR(ms(e.publicada_em));
    if (r.estado === "fora_da_area") return "Seca regional: o ponto fica fora da área monitorada na " + ed + ".";
    return "Seca regional: " + r.rotulo + " no ponto, na " + ed + ", a vigente na data da " + (r.modo === "agora" ? "consulta" : "coleta") +
      ". É uma condição regional do mês de referência, não uma medição no talhão.";
  }

  // -------------------------------------------------------------- previsão --
  function consultarPrevisao(c, op) {
    var cod = op.municipio, url = INMET_PREVISAO + cod, agora = iso(ms(op.agora));
    var base = { consultada_em: agora, observacao: "Previsão do INMET para o município, consultada em " + horaUTC(agora) + "; a fonte não informa a hora de emissão.", fontes: [url] };
    if (!cod) return Promise.resolve(Object.assign(base, { estado: "indisponivel", motivo: "município do ponto desconhecido" }));
    return Promise.resolve().then(function () { return op.buscar(url, { tipo: "texto" }); }).then(function (r) {
      if (!r || r.status !== 200) throw new Error("HTTP " + (r && r.status));
      var d = JSON.parse(r.texto)[String(cod)] || {}, dias = [];
      Object.keys(d).forEach(function (data) {
        var dia = { data: data, periodos: {} };
        ["manha", "tarde", "noite"].forEach(function (p) {
          var x = d[data][p] || (p === "manha" ? d[data] : null);
          if (x && (x.resumo || x.temp_max !== undefined)) dia.periodos[p] = { resumo: x.resumo || null, temp_max: x.temp_max, temp_min: x.temp_min };
        });
        dias.push(dia);
      });
      return Object.assign(base, { estado: "ok", municipio: cod, dias: dias });
    }).catch(function (e) {
      return Object.assign(base, { estado: "indisponivel", motivo: "previsão indisponível (" + ((e && e.message) || "erro") + ")" });
    });
  }

  // ---------------------------------------------------------- orquestração --
  function consultar(c, op) {
    op = Object.assign({}, op || {});
    op.modo = op.modo === "agora" ? "agora" : "coleta";
    op.agora = op.agora || iso(Date.now());
    op.buscar = op.buscar || buscarPadrao;
    if (Array.isArray(op.registro)) op.buscar = comRegistro(op.buscar, op.registro);
    var T = op.modo === "agora" ? iso(ms(op.agora)) : c.data_hora_utc;
    var tarefas = [consultarSatelite(c, op), consultarChuva(c, op), consultarAvisos(c, op), consultarSeca(c, op)];
    // 'Agora' traz a previsão (planejamento); 'Na coleta', a chuva estimada pelo modelo, separada da medida
    tarefas.push(op.modo === "agora" ? consultarPrevisao(c, op) : consultarChuvaModelo(c, op));
    tarefas.push(consultarAguaSolo(c, op));   // nos dois modos (AGUA_SOLO_ESPEC, parte B)
    return Promise.all(tarefas).then(function (r) {
      var p = { modo: op.modo, T: T, ponto: { lat: c.lat, lon: c.lon }, consultado_em: iso(ms(op.agora)), satelite: r[0], chuva: r[1], avisos: r[2], seca: r[3] };
      if (op.modo === "agora") p.previsao = r[4]; else p.chuva_modelo = r[4];
      p.agua_solo = r[5];
      return p;
    });
  }

  // --------------------------------------------------------------- resumo --
  function canonico(v) {
    if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return "[" + v.map(canonico).join(",") + "]";
    return "{" + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
      .map(function (k) { return JSON.stringify(k) + ":" + canonico(v[k]); }).join(",") + "}";
  }
  function utf8(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s);
    var u = unescape(encodeURIComponent(s)), b = new Uint8Array(u.length);
    for (var i = 0; i < u.length; i++) b[i] = u.charCodeAt(i);
    return b;
  }
  var K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
    0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
    0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70,
    0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(bytes) {
    var n = bytes.length, total = Math.ceil((n + 9) / 64) * 64, m = new Uint8Array(total);
    m.set(bytes); m[n] = 0x80;
    var bits = n * 8;
    for (var i = 0; i < 8; i++) m[total - 1 - i] = Math.floor(bits / Math.pow(2, 8 * i)) & 255;
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], w = new Array(64);
    var ror = function (x, k) { return (x >>> k) | (x << (32 - k)); };
    for (var o = 0; o < total; o += 64) {
      for (i = 0; i < 16; i++) w[i] = (m[o + 4 * i] << 24) | (m[o + 4 * i + 1] << 16) | (m[o + 4 * i + 2] << 8) | m[o + 4 * i + 3];
      for (i = 16; i < 64; i++) {
        var s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
        var t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h = [h[0] + a, h[1] + b, h[2] + c, h[3] + d, h[4] + e, h[5] + f, h[6] + g, h[7] + hh].map(function (x) { return x | 0; });
    }
    return h.map(function (x) { return ("00000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
  }
  function resumo(produtos) { return sha256(utf8(canonico(produtos))); }

  // ------------------------------------------------------------- auditoria --
  function item(lista, verificacao, produto, resultado, mensagem) {
    lista.push({ verificacao: verificacao, produto: produto, resultado: resultado, mensagem: mensagem });
  }
  var NOMES = { satelite: "Imagem de satélite", chuva: "Chuva", chuva_modelo: "Chuva estimada (NASA POWER)", avisos: "Avisos", seca: "Seca regional",
    agua_solo: "Água no solo (NASA POWER)" };
  function auditar(c, p) {
    var L = [], T = ms(c.data_hora_utc), coletaModo = !p || p.modo !== "agora";
    p = p || {};
    // localização
    var mesmo = p.ponto && Math.abs(p.ponto.lat - c.lat) < 1e-6 && Math.abs(p.ponto.lon - c.lon) < 1e-6;
    item(L, "localizacao", "consulta", mesmo ? "ok" : "bloqueio", mesmo ? "Os produtos foram consultados no ponto da coleta." :
      "Os produtos foram consultados em outro ponto (" + (p.ponto ? p.ponto.lat + ", " + p.ponto.lon : "—") + ").");
    var s = p.satelite || {};
    if (s.estado === "ok") {
      var px = s.imagem && s.imagem.px, dentro = px && px.x >= 0 && px.x < PERFIL.largura && px.y >= 0 && px.y < PERFIL.altura;
      item(L, "localizacao", "satelite", dentro ? "ok" : "bloqueio", dentro ? "O ponto foi marcado dentro da imagem." : "O pixel marcado está fora da imagem.");
    }
    // cronologia
    if (coletaModo) {
      if (p.T && ms(p.T) !== T) item(L, "cronologia", "consulta", "bloqueio", "A consulta usou outro instante de referência.");
      if (s.cena) {
        var okS = ms(s.cena.fim) <= T;
        item(L, "cronologia", "satelite", okS ? "ok" : "bloqueio", okS ? "A cena terminou antes da coleta." : "A cena terminou depois da coleta.");
      }
      var av = p.avisos || {};
      (av.aplicaveis || []).forEach(function (a) {
        var okA = ms(a.emitido) <= T && ms(a.inicio) <= T && T <= ms(a.fim);
        item(L, "cronologia", "avisos", okA ? "ok" : "bloqueio", okA ? "Aviso " + a.id + " emitido antes da coleta e válido nela." :
          "Aviso " + a.id + " emitido depois da coleta ou fora da validade.");
      });
      var ch = p.chuva || {};
      if (ch.estado === "ok") {
        var okC = ms(ch.h24.fim) <= T && ms(ch.h72.fim) <= T;
        item(L, "cronologia", "chuva", okC ? "ok" : "bloqueio", okC ? "As janelas de chuva terminam até a coleta." : "Uma janela de chuva passa da hora da coleta.");
      }
      var cm = p.chuva_modelo || {};
      if (cm.estado === "ok") {
        var okM = ms(cm.h24.fim) <= T && ms(cm.h72.fim) <= T;
        item(L, "cronologia", "chuva_modelo", okM ? "ok" : "bloqueio", okM ? "As janelas da estimativa terminam até a coleta." : "Uma janela da estimativa passa da hora da coleta.");
      }
      var se = p.seca || {};
      if (se.edicao) {
        var okE = ms(se.edicao.publicada_em) <= T;
        item(L, "cronologia", "seca", okE ? "ok" : "bloqueio", okE ? "A edição do Monitor foi publicada antes da coleta." : "A edição do Monitor foi publicada depois da coleta.");
      }
    }
    // unidade
    var chu = p.chuva || {};
    if (chu.estado === "ok") {
      var okU = chu.unidade === "mm" && chu.h24.soma_mm >= 0 && chu.h72.soma_mm >= 0;
      item(L, "unidade", "chuva", okU ? "ok" : "bloqueio", okU ? "Chuva em milímetros, sem valores negativos." : "Chuva fora de milímetros ou com acumulado negativo.");
      if (!chu.h24.completa) item(L, "cobertura", "chuva", "alerta", "Série de 24 h incompleta (" + chu.h24.recebidas + " de " + chu.h24.esperadas + " h): o acumulado integral não é afirmado.");
      if (!chu.h72.completa) item(L, "cobertura", "chuva", "alerta", "Série de 72 h incompleta (" + chu.h72.recebidas + " de " + chu.h72.esperadas + " h): o acumulado integral não é afirmado.");
    } else {
      item(L, "unidade", "chuva", "ok", "Sem valores de chuva a conferir.");
    }
    var mod = p.chuva_modelo || {};
    if (mod.estado === "ok") {
      var pf = mod.ponto_fonte || {}, perto = Math.abs(pf.lat - c.lat) < 0.01 && Math.abs(pf.lon - c.lon) < 0.01;
      item(L, "localizacao", "chuva_modelo", perto ? "ok" : "bloqueio", perto ? "A NASA POWER respondeu para o ponto da coleta." : "A NASA POWER respondeu para outro ponto.");
      var okUM = mod.unidade_fonte === "mm/hour" && mod.h24.soma_mm >= 0 && mod.h72.soma_mm >= 0;
      item(L, "unidade", "chuva_modelo", okUM ? "ok" : "bloqueio", okUM ? "Estimativa em mm/h somada hora a hora em milímetros." :
        "Estimativa fora de mm/h (" + (mod.unidade_fonte || "sem unidade") + ") ou com acumulado negativo.");
      var compM = mod.h24.completa && mod.h72.completa;
      item(L, "cobertura", "chuva_modelo", compM ? "ok" : "alerta", compM ? "Série horária estimada completa nas 72 h." :
        "Série estimada incompleta (" + mod.h72.recebidas + " de " + mod.h72.esperadas + " h publicadas): o acumulado integral não é afirmado.");
    }
    if (chu.estacao && chu.estacao.distancia_km > DISTANCIA_ALERTA_KM) {
      item(L, "cobertura", "chuva", "alerta", "A estação " + chu.estacao.codigo + " fica a " + num(chu.estacao.distancia_km) + " km do ponto: representatividade limitada.");
    }
    // cobertura
    if (s.estado === "ok") {
      var cob = pixelCPTEC(c.lat, c.lon).dentro;
      item(L, "cobertura", "satelite", cob ? "ok" : "bloqueio", cob ? "A imagem cobre o ponto." : "A imagem não cobre o ponto.");
    }
    var avs = p.avisos || {};
    if (avs.estado === "ok") {
      item(L, "cobertura", "avisos", avs.cobertura && avs.cobertura.verificavel ? "ok" : "bloqueio",
        avs.cobertura && avs.cobertura.verificavel ? "O histórico de avisos cobre a data." : "O histórico de avisos não cobre a data.");
    } else if (avs.estado === "historico_nao_verificavel") {
      item(L, "cobertura", "avisos", "alerta", "Histórico de avisos não verificável para a data: a ausência de aviso não é afirmada.");
    }
    var sec = p.seca || {};
    if (sec.estado === "ok") item(L, "cobertura", "seca", sec.classe ? "ok" : "bloqueio", sec.classe ? "O ponto está na área monitorada." : "Classe de seca sem o ponto.");
    // procedência
    ["satelite", "chuva", "chuva_modelo", "avisos", "seca"].forEach(function (k) {
      var x = p[k];
      if (!x) return;
      if (x.estado === "indisponivel") { item(L, "procedencia", k, "alerta", NOMES[k] + ": fonte indisponível (" + (x.motivo || "sem motivo") + ")."); return; }
      var falta = [];
      if (!x.fontes || !x.fontes.length) falta.push("fonte");
      if (k === "satelite" && !(x.cena && x.cena.chave)) falta.push("identificador da cena");
      if (k === "chuva" && x.estado === "ok" && !(x.estacao && x.estacao.codigo)) falta.push("código da estação");
      if (k === "avisos") (x.aplicaveis || []).forEach(function (a) { if (!a.url || !a.identificador) falta.push("identificador do aviso"); });
      if (k === "seca" && !(x.edicao && x.edicao.id && x.edicao.shapefile)) falta.push("edição e mapa");
      item(L, "procedencia", k, falta.length ? "bloqueio" : "ok", falta.length ? NOMES[k] + " sem " + falta.join(", ") + "." : NOMES[k] + ": fonte e identificadores registrados.");
    });
    // água no solo: as regras de conferência são as do módulo da água (AGUA_SOLO_ESPEC, P5), sem cópia aqui
    if (p.agua_solo && Agua) Agua.conferirProduto(p.agua_solo, c).forEach(function (x) { L.push(x); });
    else if (p.agua_solo) item(L, "procedencia", "agua_solo", "bloqueio", NOMES.agua_solo + ": o módulo de conferência (agua.js) não foi carregado.");
    return L;
  }

  // ------------------------------------------------------ validação do texto --
  function valorMm(s) { return s ? Number(String(s).replace(",", ".")) : null; }
  function janelaDaFrase(f) { return /\b72\s*h|\b72 horas|tres dias|3 dias/.test(f) ? "h72" : "h24"; }
  function validarTexto(texto, p) {
    p = p || {};
    var out = [], originais = String(texto || "").split(/[.;!?\n]+/);
    var av = p.avisos || {}, aplic = av.aplicaveis || [], ch = p.chuva || {}, se = p.seca || {};
    var semMedicao = "sem dados de chuva da estação" + (p.chuva_modelo && p.chuva_modelo.estado === "ok" ? " (a estimativa da NASA POWER não sustenta afirmação no talhão)" : "");
    var atual = "";
    function registrar(afirmacao, trecho, ok, motivo) {
      out.push({ afirmacao: afirmacao, trecho: atual.trim(), resultado: ok ? "ok" : "bloqueio", motivo: motivo });
    }
    function avisoCita(re) {
      return aplic.some(function (a) { return re.test(semAcento([a.evento, a.texto, a.descricao, a.titulo].join(" "))); });
    }
    originais.forEach(function (orig) {
      var f = semAcento(orig);
      atual = orig;
      if (!f.trim()) return;
      var resto = f;
      if (/\btornado/.test(resto)) {
        var okT = avisoCita(/tornado/);
        registrar("tornado", f, okT, okT ? "Um aviso oficial aplicável cita tornado." : "nenhum aviso oficial aplicável cita tornado; a imagem de satélite não sustenta evento no talhão");
      }
      if (/\bgranizo|chuva de pedra/.test(resto)) {
        var okG = avisoCita(/granizo/);
        registrar("granizo", f, okG, okG ? "Um aviso oficial aplicável cita granizo." : "nenhum aviso oficial aplicável cita granizo");
      }
      // "temporal" de método (variação, série, escala temporal) não é tempo severo
      resto = resto.replace(/\b(variacao|analise|serie|escala|dinamica|evolucao|resolucao|janela|padrao|tendencia|comparacao|espaco)[ -]+(espaco[ -]?)?temporal\b/g, " ");
      var reTemp = /\b(temporal|temporais|tempestades?|chuvas? fortes?|chuvas? intensas?)\b/;
      if (reTemp.test(resto)) {
        var okP = aplic.some(function (a) { return /tempestade|chuvas intensas/.test(semAcento(a.evento)); });
        registrar("temporal", f, okP, okP ? "Há aviso oficial aplicável de tempestade ou chuvas intensas." : "nenhum aviso oficial aplicável de tempestade ou chuvas intensas");
        resto = resto.replace(new RegExp(reTemp.source, "g"), " ");
      }
      var reSemAviso = /\b(sem|nenhum|nao havia|nao houve)\s+(aviso|alerta)s?\b/;
      if (reSemAviso.test(resto)) {
        var okA = av.estado === "ok" && aplic.length === 0;
        registrar("sem aviso", f, okA, okA ? "Consulta bem-sucedida, histórico verificável e nenhum aviso aplicável." :
          aplic.length ? "havia aviso oficial aplicável" : "a ausência de aviso não pôde ser verificada");
      }
      var reSemChuva = /\b(nao choveu|sem chuvas?|nenhuma chuva|0 mm|zero mm)\b/;
      if (reSemChuva.test(resto)) {
        var jn = janelaDaFrase(f), w = ch.estado === "ok" ? ch[jn] : null;
        var okZ = !!w && w.completa && w.soma_mm === 0;
        registrar("sem chuva", f, okZ, okZ ? "Série completa com soma zero." : !w ? semMedicao : !w.completa ? "série incompleta: o acumulado integral não pode ser afirmado" : "a estação registrou " + num(w.soma_mm) + " mm");
        resto = resto.replace(new RegExp(reSemChuva.source, "g"), " ");
      }
      var mX = /(\d+(?:[.,]\d+)?)\s*mm\b/.exec(resto);
      if (/\bchoveu\b|\bchuva\b|\bchuvas\b/.test(resto) && (mX || /\bchoveu\b/.test(resto))) {
        var jc = janelaDaFrase(f), wc = ch.estado === "ok" ? ch[jc] : null, x = mX ? valorMm(mX[1]) : null;
        var okC = !!wc && wc.completa && wc.soma_mm > 0 && (x === null || Math.abs(wc.soma_mm - x) <= 0.5);
        registrar("chuva", f, okC, okC ? "Confere com a estação." : !wc ? semMedicao : !wc.completa ? "série incompleta" : "a estação registrou " + num(wc.soma_mm) + " mm");
      }
      // "amostra seca", "cor seca", "terra seca" e pontos S1, S2… são vocabulário de solo, não de seca regional
      resto = resto.replace(/\b(amostras?|cor|cores|terra|tfsa|solo|superficie|massa|estado|munsell|torrao|torroes)( de solo)? secas?\b|\bsecas? ao ar\b/g, " ");
      var mS = /\bseca (fraca|moderada|grave|extrema|excepcional)\b|\b(?:seca|classe|categoria)\s+(s[0-4])\b/.exec(resto);
      var mapa = { fraca: "S0", moderada: "S1", grave: "S2", extrema: "S3", excepcional: "S4" };
      if (mS) {
        var cl = mS[1] ? mapa[mS[1]] : mS[2].toUpperCase();
        var okS = se.estado === "ok" && se.classe === cl;
        registrar("seca", f, okS, okS ? "Confere com o Monitor de Secas." : se.estado !== "ok" ? "Monitor de Secas indisponível" : "o Monitor indica " + rotuloSeca(se.classe));
      } else if (/\bsem seca\b/.test(resto)) {
        var okN = se.estado === "ok" && se.classe === "SSR";
        registrar("seca", f, okN, okN ? "Confere com o Monitor de Secas." : se.estado !== "ok" ? "Monitor de Secas indisponível" : "o Monitor indica " + rotuloSeca(se.classe));
      } else if (/\bseca\b|\bestiagem\b/.test(resto)) {
        var okG2 = se.estado === "ok" && /^S[0-4]$/.test(se.classe || "");
        registrar("seca", f, okG2, okG2 ? "O Monitor indica " + rotuloSeca(se.classe) + "." : se.estado !== "ok" ? "Monitor de Secas indisponível" : "o Monitor indica " + rotuloSeca(se.classe));
      }
    });
    return out;
  }

  // ------------------------------------------------------------- revisões --
  function historico(c) { return { coleta: coleta(c), revisoes: [] }; }
  function registrarConsulta(h, produtos, quando) {
    if (!produtos || produtos.modo === "agora") return h;
    var revs = (h.revisoes || []).slice(), ultima = revs[revs.length - 1], r = resumo(produtos);
    var nova = function (numero) {
      return { numero: numero, criada_em: iso(ms(quando)), produtos: copia(produtos), auditoria: auditar(h.coleta, produtos), resumo: r, aprovada_em: null };
    };
    if (!ultima) revs.push(nova(1));
    else if (ultima.aprovada_em) { if (ultima.resumo !== r) revs.push(nova(ultima.numero + 1)); else return h; }
    else if (ultima.resumo !== r) revs[revs.length - 1] = nova(ultima.numero);
    else return h;
    return { coleta: h.coleta, revisoes: revs };
  }
  function aprovar(h, numero, quando) {
    var revs = h.revisoes.map(function (r) {
      if (r.numero !== numero || r.aprovada_em) return r;
      return congelar(Object.assign(copia(r), { aprovada_em: iso(ms(quando)) }));
    });
    return { coleta: h.coleta, revisoes: revs };
  }
  function revisao(h, numero) { return (h.revisoes || []).filter(function (r) { return r.numero === numero; })[0] || null; }
  function revisaoEmitida(h, emitido) {
    var r = revisao(h, emitido.revisao);
    if (!r) throw new Error("revisão " + emitido.revisao + " não encontrada");
    var atual = resumo(r.produtos);
    if (atual !== r.resumo || atual !== emitido.resumo) throw new Error("o resumo da revisão " + r.numero + " não confere com o do laudo emitido");
    return r;
  }
  function podeEmitir(h, texto) {
    var revs = (h && h.revisoes) || [], ultima = revs[revs.length - 1], motivos = [];
    var produtos = ultima ? ultima.produtos : {};
    var aud = ultima ? auditar(h.coleta, ultima.produtos) : [];
    var rascunho = !!ultima && !ultima.aprovada_em;
    if (rascunho) motivos.push("A revisão " + ultima.numero + " das condições meteorológicas ainda não foi aprovada pelo engenheiro.");
    aud.filter(function (a) { return a.resultado === "bloqueio"; }).forEach(function (a) { motivos.push("Auditoria (" + a.verificacao + "): " + a.mensagem); });
    var val = validarTexto(texto || "", produtos);
    val.filter(function (v) { return v.resultado === "bloqueio"; }).forEach(function (v) {
      motivos.push("Afirmação sem suporte (" + v.afirmacao + "): \"" + v.trecho + "\" – " + v.motivo + ".");
    });
    // falta_aprovar: nada além da aprovação impede o laudo, e a tela pode oferecer o botão que resolve
    return { ok: motivos.length === 0, falta_aprovar: rascunho && motivos.length === 1, motivos: motivos, revisao: ultima ? { numero: ultima.numero, resumo: ultima.resumo } : null, auditoria: aud, validacao: val };
  }
  function limitacoes(p) {
    var L = [];
    p = p || {};
    var s = p.satelite, ch = p.chuva, av = p.avisos, se = p.seca;
    if (s && s.estado !== "ok") L.push("Imagem de satélite: " + (s.estado === "nao_cobre" ? "o ponto fica fora da imagem" : s.estado === "nao_conferida" ? "imagem do CPTEC não conferida" : "consulta indisponível") + " (" + s.motivo + ").");
    if (ch && ch.estado !== "ok") L.push("Chuva antes da " + (p.modo === "agora" ? "consulta" : "coleta") + ": consulta indisponível (" + ch.motivo + "); nenhum acumulado é afirmado.");
    if (ch && ch.estado === "ok") {
      ["h24", "h72"].forEach(function (k) {
        if (!ch[k].completa) L.push("Chuva: série de " + ch[k].esperadas + " h incompleta (" + ch[k].recebidas + " de " + ch[k].esperadas + " h); o acumulado integral não é afirmado.");
      });
    }
    var cm = p.chuva_modelo;
    if (cm && cm.estado !== "ok") L.push("Chuva estimada (NASA POWER): consulta indisponível (" + cm.motivo + ").");
    if (cm && cm.estado === "ok") {
      ["h24", "h72"].forEach(function (k) {
        if (!cm[k].completa) L.push("Chuva estimada (NASA POWER): série de " + cm[k].esperadas + " h incompleta (" + cm[k].recebidas + " de " + cm[k].esperadas +
          " h publicadas); o acumulado integral não é afirmado.");
      });
    }
    if (av && av.estado === "indisponivel") L.push("Avisos do INMET: consulta indisponível (" + av.motivo + "); a ausência de aviso não é afirmada.");
    if (av && av.estado === "historico_nao_verificavel") L.push("Avisos do INMET: histórico não verificável para a data da coleta (" + av.motivo + "); a ausência de aviso não é afirmada.");
    if (se && se.estado !== "ok") L.push("Seca regional: " + (se.estado === "fora_da_area" ? "o ponto fica fora da área monitorada" : "consulta indisponível (" + se.motivo + ")") + ".");
    var ag = p.agua_solo;
    if (ag && ag.estado !== "ok") L.push(NOMES.agua_solo + ": consulta indisponível (" + (ag.motivo || "sem motivo") + "); o balanço hídrico não é calculado.");
    if (ag && ag.estado === "ok") {
      L.push(NOMES.agua_solo + ": a série diária e as normais descrevem a célula de 0,5° × 0,625° da reanálise que contém o ponto " +
        "(dezenas de quilômetros de lado), não o talhão.");
      if (Agua && ag.diario && (ag.diario.fontes_dados || []).indexOf("GEOSIT") >= 0) L.push(NOMES.agua_solo + ": " + Agua.AVISO_GEOSIT.charAt(0).toLowerCase() + Agua.AVISO_GEOSIT.slice(1));
    }
    return L;
  }

  // ----------------------------------------------------------- banco local --
  /* Proveniência de cada download, para a auditoria: URL (token do engenheiro mascarado), faixa pedida, status, tamanho e
   * SHA-256 do corpo recebido. Fica no banco do aparelho junto da revisão; não entra no resumo das evidências. */
  function mascararUrl(url) { url = String(url); return url.indexOf(INMET_DADOS) === 0 ? url.replace(/[^/]*$/, "{token}") : url; }
  function hexBuffer(buf) {
    var b = new Uint8Array(buf), s = "";
    for (var i = 0; i < b.length; i++) s += ("0" + b[i].toString(16)).slice(-2);
    return s;
  }
  function sha256Bytes(bytes) {
    var sub = typeof crypto !== "undefined" && crypto && crypto.subtle;
    if (sub && bytes.length > 65536) return sub.digest("SHA-256", bytes).then(hexBuffer, function () { return sha256(bytes); });
    return Promise.resolve(sha256(bytes));
  }
  function comRegistro(buscar, log) {
    return function (url, o) {
      o = o || {};
      var e = { url: mascararUrl(url), faixa: o.faixa ? "bytes=" + o.faixa[0] + "-" + o.faixa[1] : o.sufixo ? "bytes=-" + o.sufixo : null, em: iso(Date.now()) };
      return Promise.resolve().then(function () { return buscar(url, o); }).then(function (r) {
        var b = r && r.bytes ? r.bytes : utf8(r && typeof r.texto === "string" ? r.texto : "");
        e.status = r ? r.status : null;
        e.bytes = b.length;
        return sha256Bytes(b).then(function (h) { e.sha256 = h; log.push(e); return r; });
      }, function (err) {
        e.erro = (err && err.message) || "erro";
        log.push(e);
        throw err;
      });
    };
  }
  /* Uma linha por coleta para a estatística (correlações, validação cruzada): só valores sustentados pela revisão.
   * Acumulado de série incompleta fica vazio (nunca 0 nem o limite inferior); avisos só com a consulta completa. */
  var CAMPOS_VARIAVEIS = ["coleta_utc", "latitude", "longitude", "origem_hora", "meteo_revisao", "meteo_resumo", "meteo_aprovada",
    "sat_estado", "sat_delta_min", "sat_cena", "chuva_origem", "chuva_estacao", "chuva_distancia_km",
    "chuva_24h_mm", "chuva_24h_horas", "chuva_72h_mm", "chuva_72h_horas",
    "chuva_modelo_24h_mm", "chuva_modelo_24h_horas", "chuva_modelo_72h_mm", "chuva_modelo_72h_horas",
    "avisos_n", "avisos_eventos", "seca_classe", "seca_edicao"];
  function variaveis(coleta, rv) {
    coleta = coleta || {};
    var p = (rv && rv.produtos) || {}, s = p.satelite || {}, ch = p.chuva || {}, cm = p.chuva_modelo || {}, av = p.avisos || {}, se = p.seca || {};
    function janelaDe(x, k) { return x.estado === "ok" && x[k] ? x[k] : null; }
    function mm(x, k) { var w = janelaDe(x, k); return w && w.completa ? w.soma_mm : null; }
    function horas(x, k) { var w = janelaDe(x, k); return w ? w.recebidas : null; }
    return {
      coleta_utc: coleta.data_hora_utc || null, latitude: typeof coleta.lat === "number" ? coleta.lat : null,
      longitude: typeof coleta.lon === "number" ? coleta.lon : null, origem_hora: coleta.origem_hora || null,
      meteo_revisao: rv ? rv.numero : null, meteo_resumo: rv ? rv.resumo : null, meteo_aprovada: !!(rv && rv.aprovada_em),
      sat_estado: s.estado || null, sat_delta_min: s.cena && typeof s.delta_min === "number" ? s.delta_min : null, sat_cena: s.cena ? s.cena.chave : null,
      chuva_origem: ch.estado === "ok" ? ch.origem || null : null, chuva_estacao: ch.estacao ? ch.estacao.codigo : null,
      chuva_distancia_km: ch.estacao ? ch.estacao.distancia_km : null,
      chuva_24h_mm: mm(ch, "h24"), chuva_24h_horas: horas(ch, "h24"), chuva_72h_mm: mm(ch, "h72"), chuva_72h_horas: horas(ch, "h72"),
      chuva_modelo_24h_mm: mm(cm, "h24"), chuva_modelo_24h_horas: horas(cm, "h24"),
      chuva_modelo_72h_mm: mm(cm, "h72"), chuva_modelo_72h_horas: horas(cm, "h72"),
      avisos_n: av.estado === "ok" ? (av.aplicaveis || []).length : null,
      avisos_eventos: (av.aplicaveis || []).map(function (a) { return a.evento; }).join(" | ") || null,
      seca_classe: se.estado === "ok" ? se.classe : null, seca_edicao: se.edicao ? se.edicao.nome : null
    };
  }
  function celulaCSV(v) {
    if (v === null || v === undefined || (typeof v === "number" && !isFinite(v))) return "";
    if (typeof v === "boolean") return v ? "1" : "0";
    var t = String(v);
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  /* CSV (vírgula, ponto decimal, 1/0) com as colunas fixas; "antes" põe colunas extras na frente (ex.: as da análise de cor). */
  function variaveisCSV(linhas, antes) {
    var cols = (antes || []).concat(CAMPOS_VARIAVEIS);
    return [cols.join(",")].concat((linhas || []).map(function (l) {
      return cols.map(function (k) { return celulaCSV(l[k]); }).join(",");
    })).join("\n") + "\n";
  }

  // ------------------------------------------------- navegador e APK (rede) --
  function bytesParaBase64(b) {
    var s = "";
    for (var i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return btoa(s);
  }
  function base64ParaBytes(s) {
    var bin = atob(s || ""), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b;
  }
  function textoDeBytes(b) {
    if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(b);
    return decodeURIComponent(escape(String.fromCharCode.apply(null, b)));
  }
  var pendentes = {}, seq = 0;
  /* Retorno da ponte nativa (MainActivity.Ponte.meteoBaixar): status HTTP e corpo em base64. */
  function retorno(id, status, b64, erro) {
    var p = pendentes[id];
    if (!p) return;
    delete pendentes[id];
    clearTimeout(p.relogio);
    if (erro) p.falha(new Error(erro));
    else p.ok({ status: status, bytes: base64ParaBytes(b64) });
  }
  function permitido(url) {
    var m = /^https:\/\/([^/?#]+)/.exec(url);
    return !!m && HOSTS.indexOf(m[1].toLowerCase()) >= 0;
  }
  /* Falha de transporte (sem status HTTP): o texto do laudo diz só que a rede não respondeu, sem o detalhe interno. */
  function erroDeRede(e) {
    var tempo = /tempo esgotado|timed? ?out/i.test((e && e.message) || "");
    var x = new Error(tempo ? "sem resposta pela rede (tempo esgotado)" : "sem resposta pela rede");
    x.tempo = tempo;
    return x;
  }
  /* Busca padrão: no APK pela ponte nativa (identifica o app pelo nome; sem CORS); no navegador, fetch.
     Falha de rede (redes móveis oscilam) e servidor sobrecarregado (HTTP 502, 503 ou 504) ganham um segundo pedido
     (docs/AGUA_SOLO_ESPEC.md, M10); tempo esgotado não se repete. */
  function buscarPadrao(url, op) {
    op = op || {};
    if (!permitido(url)) return Promise.reject(new Error("endereço não permitido"));
    var faixa = op.faixa ? "bytes=" + op.faixa[0] + "-" + op.faixa[1] : op.sufixo ? "bytes=-" + op.sufixo : "";
    var ponte = typeof window !== "undefined" && window.GeoAndroid && window.GeoAndroid.meteoBaixar;
    var espera = typeof op.espera_ms === "number" ? op.espera_ms : ESPERA_REPETIR;
    function pedir() {
      return ponte ? new Promise(function (ok, falha) {
        var id = "m" + (++seq);
        pendentes[id] = { ok: ok, falha: falha, relogio: setTimeout(function () {
          if (pendentes[id]) { delete pendentes[id]; falha(new Error("tempo esgotado")); }
        }, 60000) };
        window.GeoAndroid.meteoBaixar(id, url, faixa);
      }) : fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", headers: faixa ? { Range: faixa } : {} })
        .then(function (r) { return r.arrayBuffer().then(function (ab) { return { status: r.status, bytes: new Uint8Array(ab) }; }); });
    }
    function deNovo() { return new Promise(function (ok) { setTimeout(ok, espera); }).then(pedir); }
    return pedir().then(function (r) {
      return /^50[234]$/.test(String(r.status)) ? deNovo().catch(function () { return r; }) : r;
    }, function (e) {
      var x = erroDeRede(e);
      if (x.tempo) throw x;
      return deNovo().catch(function (e2) { throw erroDeRede(e2); });
    }).then(function (r) {
      if (op.tipo !== "binario") r.texto = textoDeBytes(r.bytes);
      return r;
    });
  }
  /* Decodifica o JPEG do CPTEC e recorta o entorno do ponto com o marcador e a legenda (°C). */
  function decodificarImagem(bytes) {
    return new Promise(function (ok, falha) {
      var url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" })), img = new Image();
      img.onload = function () {
        ok({
          largura: img.naturalWidth, altura: img.naturalHeight,
          recortar: function (r) {
            var esc = 3, L = r.legenda, W = r.largura * esc, Hl = Math.round(W * L.altura / L.largura);
            var cv = document.createElement("canvas");
            cv.width = W; cv.height = r.altura * esc + Hl + 6;
            var g = cv.getContext("2d");
            g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
            g.imageSmoothingEnabled = false;
            g.drawImage(img, r.x0, r.y0, r.largura, r.altura, 0, 0, W, r.altura * esc);
            g.imageSmoothingEnabled = true;
            g.drawImage(img, L.x0, L.y0, L.largura, L.altura, 0, r.altura * esc + 6, W, Hl);
            var x = r.marcador.x * esc, y = r.marcador.y * esc;
            g.lineWidth = 4; g.strokeStyle = "#000"; g.beginPath(); g.arc(x, y, 13, 0, 2 * Math.PI); g.stroke();
            g.lineWidth = 2.5; g.strokeStyle = "#ff1744"; g.beginPath(); g.arc(x, y, 13, 0, 2 * Math.PI); g.stroke();
            g.beginPath(); g.moveTo(x - 22, y); g.lineTo(x - 15, y); g.moveTo(x + 15, y); g.lineTo(x + 22, y);
            g.moveTo(x, y - 22); g.lineTo(x, y - 15); g.moveTo(x, y + 15); g.lineTo(x, y + 22); g.stroke();
            URL.revokeObjectURL(url);
            return cv.toDataURL("image/jpeg", 0.85);
          }
        });
      };
      img.onerror = function () { URL.revokeObjectURL(url); falha(new Error("JPEG inválido")); };
      img.src = url;
    });
  }

  return {
    HOSTS: HOSTS, PERFIL: PERFIL, ms: ms, horaLocal: horaLocal, horaUTC: horaUTC, coleta: coleta, tagsExif: tagsExif, dataDaFoto: dataDaFoto,
    lerListaGOES: lerListaGOES, selecionarCena: selecionarCena, urlListaGOES: urlListaGOES, urlCPTEC: urlCPTEC,
    pixelCPTEC: pixelCPTEC, recorteCPTEC: recorteCPTEC, consultarSatelite: consultarSatelite, textoSatelite: textoSatelite,
    estacaoMaisProxima: estacaoMaisProxima, janelasChuva: janelasChuva, acumular: acumular, consultarChuva: consultarChuva,
    comRegistro: comRegistro, variaveis: variaveis, variaveisCSV: variaveisCSV, CAMPOS_VARIAVEIS: CAMPOS_VARIAVEIS, sha256Bytes: sha256Bytes,
    textoChuva: textoChuva, origemChuva: origemChuva, consultarChuvaModelo: consultarChuvaModelo, textoChuvaModelo: textoChuvaModelo, lerCSVHistorico: lerCSVHistorico,
    consultarAguaSolo: consultarAguaSolo, textoAguaSolo: textoAguaSolo, NOMES: NOMES,
    lerRSS: lerRSS, lerCAP: lerCAP, avisoAplicavel: avisoAplicavel, consultarAvisos: consultarAvisos,
    textoAvisos: textoAvisos, edicaoVigente: edicaoVigente, lerEntradasZip: lerEntradasZip, lerShapefile: lerShapefile,
    classeSeca: classeSeca, rotuloSeca: rotuloSeca, consultarSeca: consultarSeca, textoSeca: textoSeca,
    consultarPrevisao: consultarPrevisao, consultar: consultar, resumo: resumo, sha256: function (s) { return sha256(utf8(s)); },
    auditar: auditar, validarTexto: validarTexto, historico: historico, registrarConsulta: registrarConsulta, aprovar: aprovar,
    revisao: revisao, revisaoEmitida: revisaoEmitida, podeEmitir: podeEmitir, limitacoes: limitacoes,
    buscarPadrao: buscarPadrao, decodificarImagem: decodificarImagem, retorno: retorno, permitido: permitido
  };
});
