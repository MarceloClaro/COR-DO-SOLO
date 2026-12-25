/*
 * GeoMaker Solo – estatística e registro de pesquisa no app offline.
 *
 * Porte de geomaker_solo/pesquisa.py (o app Streamlit): registro com proveniência,
 * CSV e GeoJSON nas mesmas colunas, leitura da planilha de metadados e validação
 * (acurácia com IC 95% de Wilson, kappa de Cohen, matriz de confusão, precisão,
 * revocação, F1, erros de matiz/valor/croma e ΔE2000). Os testes de paridade
 * (tests/test_apk.py) conferem que os dois apps dão os mesmos números.
 *
 * Além disso: índices de rigor de cada classificação (IC da estabilidade de Monte Carlo,
 * entropia, margem, ΔE2000 da ficha) e análise de sensibilidade às entradas.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./motor.js"));
  else raiz.GeoPesquisa = fabrica(raiz.GeoMotor);
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  var CAMPOS = [
    "amostra", "arquivo", "sha256", "data_hora_utc", "motor_versao",
    "latitude", "longitude", "precisao_gps_m", "bioma", "horizonte", "profundidade_cm",
    "umidade", "textura", "area", "k", "balanco_branco", "modelo_treinado",
    "munsell_medida", "munsell_umida", "munsell_seca", "umida_h", "umida_v", "umida_c",
    "L", "a", "b", "prop_cor_dominante", "indice_avermelhamento", "mosqueado",
    "classe_1", "nome_1", "prob_1", "classe_2", "prob_2", "classe_3", "prob_3",
    "confianca", "estabilidade", "prob_1_p05", "prob_1_p95",
    "umida_h_p05", "umida_h_p95", "umida_v_p05", "umida_v_p95", "umida_c_p05", "umida_c_p95",
    "argila_est", "silte_est", "areia_est", "mo_min", "mo_max", "ph_min", "ph_max",
    "v_pct_est", "ctc_t_est", "pixels_validos", "pixels_total",
    "argila_a", "argila_b", "relacao_textural", "conjunto", "conjunto_tipo", "abstencao",
    "textura_origem", "profundidade_solo", "drenagem", "estrutura", "cerosidade", "relevo", "luz", "perfil_cor", "sigma_cor",
    "ordem_1", "prob_ordem_1", "prob_outras", "acerto_medido"
  ];
  var ROTULO_TEXTURA = { arenosa: "arenosa", media: "média", argilosa: "argilosa", muito_argilosa: "muito argilosa" };

  // ------------------------------------------------------------ números --
  function r(x, casas) {
    if (x === null || x === undefined) return null;
    var f = Math.pow(10, casas === undefined ? 4 : casas);
    return Math.round(Number(x) * f) / f;
  }
  function media(xs) {
    xs = xs.filter(function (x) { return x !== null && x !== undefined; });
    return xs.length ? xs.reduce(function (a, b) { return a + b; }, 0) / xs.length : null;
  }
  function mediana(xs) {
    xs = xs.filter(function (x) { return x !== null && x !== undefined; }).sort(function (a, b) { return a - b; });
    if (!xs.length) return null;
    var m = Math.floor(xs.length / 2);
    return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
  }
  /* "-15,78" -> -15.78; vazio -> null; texto não numérico -> erro (a foto fica de fora do lote) */
  function numero(v) {
    if (v === null || v === undefined) return null;
    var t = String(v).trim().replace(",", ".");
    if (!t) return null;
    var x = Number(t);
    if (!isFinite(x)) throw new Error("Valor numérico inválido: '" + v + "'");
    return x;
  }

  // -------------------------------------------------------- estatística --
  /* Intervalo de confiança de 95% (Wilson) para uma proporção. */
  function wilson(acertos, n, z) {
    if (!n) return [null, null];
    z = z || 1.96;
    var p = acertos / n, den = 1 + z * z / n, centro = (p + z * z / (2 * n)) / den;
    var meia = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den;
    return [Math.max(0, centro - meia), Math.min(1, centro + meia)];
  }

  function kappaCohen(ref, pred) {
    var n = ref.length;
    if (!n) return null;
    var rot = {}, po = 0, pe = 0;
    ref.concat(pred).forEach(function (c) { rot[c] = 1; });
    for (var i = 0; i < n; i++) if (ref[i] === pred[i]) po++;
    po /= n;
    Object.keys(rot).sort().forEach(function (c) {
      var a = ref.filter(function (x) { return x === c; }).length, b = pred.filter(function (x) { return x === c; }).length;
      pe += (a / n) * (b / n);
    });
    return pe === 1 ? 1 : (po - pe) / (1 - pe);
  }

  /* Similaridade taxonômica pela hierarquia do SiBCS: 1 mesma classe; 0,5 mesma ordem; 0 ordens diferentes
   * (Rossiter, Zeng e Zhang, 2017; Minasny e McBratney, 2007). */
  function similaridade(a, b) {
    if (a === b) return 1;
    var cl = M.dados() ? M.dados().classes : {}, ca = cl[a], cb = cl[b];
    return ca && cb && ca.ordem === cb.ordem ? 0.5 : 0;
  }

  /* Kappa ponderado por concordância parcial (Cohen, 1968): pesos = similaridade entre as classes. */
  function kappaPonderado(ref, pred, peso) {
    peso = peso || similaridade;
    var n = ref.length;
    if (!n) return null;
    var rot = {}, po = 0, pe = 0, fr = {}, fp = {};
    ref.concat(pred).forEach(function (c) { rot[c] = 1; });
    var rotulos = Object.keys(rot).sort();
    for (var i = 0; i < n; i++) po += peso(ref[i], pred[i]);
    po /= n;
    rotulos.forEach(function (c) {
      fr[c] = ref.filter(function (x) { return x === c; }).length / n;
      fp[c] = pred.filter(function (x) { return x === c; }).length / n;
    });
    rotulos.forEach(function (a) { rotulos.forEach(function (b) { pe += peso(a, b) * fr[a] * fp[b]; }); });
    return pe === 1 ? 1 : (po - pe) / (1 - pe);
  }

  function numeroOuNulo(v) {
    if (v === null || v === undefined || typeof v === "boolean") return null;
    var s = String(v).trim().replace(",", ".");
    if (!s) return null;
    var x = Number(s);
    return isFinite(x) ? x : null;
  }

  /* Escore de Brier na partição {1ª, 2ª, 3ª classe, demais}: 0 = perfeito, 2 = pior. */
  function brier(x, ref) {
    var ps = [numeroOuNulo(x.prob_1), numeroOuNulo(x.prob_2), numeroOuNulo(x.prob_3)];
    if (ps.indexOf(null) >= 0) return null;
    var cs = [x.classe_1, x.classe_2, x.classe_3], resto = Math.max(0, 1 - (ps[0] + ps[1] + ps[2])), b = 0;
    for (var i = 0; i < 3; i++) b += Math.pow(ps[i] - (cs[i] === ref ? 1 : 0), 2);
    return b + Math.pow(resto - (cs.indexOf(ref) >= 0 ? 0 : 1), 2);
  }

  /* Diagrama de confiabilidade e erro de calibração esperado (ECE; Guo et al., 2017). */
  function calibracao(confiancas, acertos, faixas) {
    faixas = faixas || 10;
    var caixas = [], i;
    for (i = 0; i < faixas; i++) caixas.push({ n: 0, conf: 0, acerto: 0 });
    confiancas.forEach(function (c, j) {
      c = Math.min(1, Math.max(0, c));
      var cx = caixas[Math.min(Math.floor(c * faixas), faixas - 1)];
      cx.n++; cx.conf += c; cx.acerto += acertos[j] ? 1 : 0;
    });
    var n = caixas.reduce(function (s, cx) { return s + cx.n; }, 0), ece = 0;
    var out = caixas.map(function (cx, k) {
      var conf = cx.n ? cx.conf / cx.n : null, acc = cx.n ? cx.acerto / cx.n : null;
      if (cx.n) ece += cx.n / n * Math.abs(acc - conf);
      return { de: k / faixas, ate: (k + 1) / faixas, n: cx.n, confianca_media: conf, acuracia: acc };
    });
    return { ece: n ? ece : null, faixas: out };
  }

  /* Diferença de cor CIEDE2000 (Sharma, Wu e Dalal, 2005). */
  function deltaE2000(lab1, lab2) {
    var rad = Math.PI / 180, grau = 180 / Math.PI;
    var L1 = lab1[0], a1 = lab1[1], b1 = lab1[2], L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];
    var c1 = Math.hypot(a1, b1), c2 = Math.hypot(a2, b2), cm = (c1 + c2) / 2;
    var g = 0.5 * (1 - Math.sqrt(Math.pow(cm, 7) / (Math.pow(cm, 7) + Math.pow(25, 7))));
    var a1p = (1 + g) * a1, a2p = (1 + g) * a2, c1p = Math.hypot(a1p, b1), c2p = Math.hypot(a2p, b2);
    var mod = function (x) { return ((x % 360) + 360) % 360; };
    var h1p = c1p ? mod(Math.atan2(b1, a1p) * grau) : 0, h2p = c2p ? mod(Math.atan2(b2, a2p) * grau) : 0;
    var dLp = L2 - L1, dCp = c2p - c1p, dhp;
    if (c1p * c2p === 0) dhp = 0;
    else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else dhp = h2p > h1p ? h2p - h1p - 360 : h2p - h1p + 360;
    var dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin(dhp / 2 * rad);
    var Lm = (L1 + L2) / 2, cmp = (c1p + c2p) / 2, hm;
    if (c1p * c2p === 0) hm = h1p + h2p;
    else if (Math.abs(h1p - h2p) <= 180) hm = (h1p + h2p) / 2;
    else hm = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    var t = 1 - 0.17 * Math.cos((hm - 30) * rad) + 0.24 * Math.cos(2 * hm * rad) +
      0.32 * Math.cos((3 * hm + 6) * rad) - 0.20 * Math.cos((4 * hm - 63) * rad);
    var sl = 1 + 0.015 * Math.pow(Lm - 50, 2) / Math.sqrt(20 + Math.pow(Lm - 50, 2));
    var sc = 1 + 0.045 * cmp, sh = 1 + 0.015 * cmp * t;
    var rt = -2 * Math.sqrt(Math.pow(cmp, 7) / (Math.pow(cmp, 7) + Math.pow(25, 7))) *
      Math.sin(60 * Math.exp(-Math.pow((hm - 275) / 25, 2)) * rad);
    return Math.sqrt(Math.pow(dLp / sl, 2) + Math.pow(dCp / sc, 2) + Math.pow(dHp / sh, 2) + rt * (dCp / sc) * (dHp / sh));
  }

  // ----------------------------------------------------- cor de referência --
  /* Página Munsell -> escala do app (10R = 0, 5YR = 5, 10YR = 10, 5Y = 15); null fora dela. */
  function matizNumerico(pagina) {
    var m = /^(\d+(?:\.\d+)?)(R|YR|Y)$/.exec(String(pagina).trim().toUpperCase());
    if (!m) return null;
    var n = parseFloat(m[1]);
    return { R: n - 10, YR: n, Y: 10 + n }[m[2]];
  }

  /* '5YR 4/6', '5yr 4/6', '2,5YR 3/6' ou 'N 5/' -> {h, v, c, notacao}; vazio -> null. */
  function lerMunsell(texto) {
    if (texto === null || texto === undefined || !String(texto).trim()) return null;
    var t = String(texto).trim().toUpperCase().replace(",", ".");
    var m = /^N\s*(\d+(?:\.\d+)?)\s*\/?\s*(0)?$/.exec(t);
    if (m) return { h: null, v: parseFloat(m[1]), c: 0, notacao: "N" + m[1] };
    m = /^(\d+(?:\.\d+)?\s*[A-Z]+)\s+(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/.exec(t);
    if (!m) throw new Error("Notação Munsell não reconhecida: '" + texto + "' (use, por exemplo, '5YR 4/6')");
    var pagina = m[1].replace(/ /g, "");
    return { h: matizNumerico(pagina), v: parseFloat(m[2]), c: parseFloat(m[3]), notacao: pagina + " " + m[2] + "/" + m[3] };
  }

  function labDaNotacao(n) { var c = M.rgbDaNotacao(n); return M.rgbParaLab(c[0], c[1], c[2]); }

  // ------------------------------------------------------------ SHA-256 --
  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  /* Hash da foto original: identifica a imagem sem guardá-la (mesmo valor do hashlib). */
  function sha256(bytes) {
    var n = bytes.length, total = ((n + 9 + 63) >> 6) << 6, m = new Uint8Array(total);
    m.set(bytes);
    m[n] = 0x80;
    var bits = n * 8, dv = new DataView(m.buffer);
    dv.setUint32(total - 8, Math.floor(bits / 4294967296));
    dv.setUint32(total - 4, bits >>> 0);
    var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var w = new Array(64), ror = function (x, k) { return (x >>> k) | (x << (32 - k)); };
    for (var off = 0; off < total; off += 64) {
      for (var i = 0; i < 16; i++) w[i] = dv.getUint32(off + 4 * i);
      for (i = 16; i < 64; i++) {
        var s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        var s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
      for (i = 0; i < 64; i++) {
        var t1 = (hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
        var t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0;
    }
    return h.map(function (x) { return ("00000000" + (x >>> 0).toString(16)).slice(-8); }).join("");
  }

  // ----------------------------------------------------- planilha (CSV) --
  function separarCSV(texto, sep) {
    var linhas = [], campo = "", linha = [], aspas = false;
    for (var i = 0; i < texto.length; i++) {
      var ch = texto.charAt(i);
      if (aspas) {
        if (ch === '"') {
          if (texto.charAt(i + 1) === '"') { campo += '"'; i++; } else aspas = false;
        } else campo += ch;
      } else if (ch === '"') aspas = true;
      else if (ch === sep) { linha.push(campo); campo = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && texto.charAt(i + 1) === "\n") i++;
        linha.push(campo); linhas.push(linha); linha = []; campo = "";
      } else campo += ch;
    }
    if (campo !== "" || linha.length) { linha.push(campo); linhas.push(linha); }
    return linhas;
  }
  /* Planilha de metadados (separador vírgula, ponto e vírgula ou tabulação), como avaliar.py. */
  function linhasCSV(texto) {
    texto = String(texto || "").replace(/^﻿/, "");
    var cab = texto.split(/\r?\n/)[0] || "", sep = ",", melhor = -1;
    [",", ";", "\t"].forEach(function (s) {
      var n = separarCSV(cab, s)[0];
      n = n ? n.length : 0;
      if (n > melhor) { melhor = n; sep = s; }
    });
    var tab = separarCSV(texto, sep);
    if (!tab.length) return [];
    var chaves = tab[0].map(function (k) { return k.trim(); });
    return tab.slice(1).filter(function (l) {
      return l.some(function (v) { return v.trim(); });
    }).map(function (l) {
      var o = {};
      chaves.forEach(function (k, i) { if (k) o[k] = (l[i] || "").trim(); });
      return o;
    });
  }

  // ------------------------------------------------------------ registro --
  function agoraUTC() { return new Date().toISOString().slice(0, 19) + "+00:00"; }

  /* Achata o resultado de GeoMotor.analisarPixels() em colunas (as mesmas do app Streamlit). */
  function registro(res, info) {
    info = info || {};
    var e = res.entrada, d = res.grupos[0], inc = res.incerteza, cls = res.classes, cp = res.composicao, q = res.quimica;
    var L = {
      amostra: info.amostra || "", arquivo: info.arquivo || "", sha256: info.sha256 || "",
      data_hora_utc: info.data_hora_utc || agoraUTC(), motor_versao: res.versao_motor,
      latitude: e.lat, longitude: e.lon,
      precisao_gps_m: info.precisao_gps_m === undefined || info.precisao_gps_m === null ? null : r(info.precisao_gps_m, 0),
      bioma: res.bioma.nome, horizonte: e.horizonte, profundidade_cm: e.profundidade_cm,
      umidade: e.umidade, textura: e.textura, area: e.area, k: e.k,
      balanco_branco: e.balanco_branco, modelo_treinado: e.modelo_treinado,
      munsell_medida: d.medida.notacao, munsell_umida: d.umida.notacao, munsell_seca: d.seca.notacao,
      umida_h: r(d.umida.h, 3), umida_v: r(d.umida.v, 3), umida_c: r(d.umida.c, 3),
      L: r(d.lab[0], 2), a: r(d.lab[1], 2), b: r(d.lab[2], 2), prop_cor_dominante: r(d.prop, 4),
      indice_avermelhamento: r(res.indice_avermelhamento.valor, 3), mosqueado: res.mosqueado,
      classe_1: cls[0].codigo, nome_1: cls[0].nome, prob_1: r(cls[0].prob),
      classe_2: cls[1].codigo, prob_2: r(cls[1].prob), classe_3: cls[2].codigo, prob_3: r(cls[2].prob),
      confianca: res.confianca,
      estabilidade: inc ? r(inc.estabilidade, 3) : null,
      prob_1_p05: inc ? r(inc.prob_intervalo[0]) : null, prob_1_p95: inc ? r(inc.prob_intervalo[1]) : null
    };
    ["h", "v", "c"].forEach(function (ch) {
      var f = inc ? inc.munsell_umida[ch] : [null, null];
      L["umida_" + ch + "_p05"] = r(f[0], 3);
      L["umida_" + ch + "_p95"] = r(f[1], 3);
    });
    Object.assign(L, {
      argila_est: r(cp.argila.est, 1), silte_est: r(cp.silte.est, 1), areia_est: r(cp.areia.est, 1),
      mo_min: r(cp.mo.min, 2), mo_max: r(cp.mo.max, 2), ph_min: r(q.ph.min, 2), ph_max: r(q.ph.max, 2),
      v_pct_est: r(q.v_pct.est, 1), ctc_t_est: r(q.ctc_t.est, 2),
      pixels_validos: res.pixels.validos, pixels_total: res.pixels.total
    });
    var perfil = res.perfil || null, conj = res.conjunto || null;
    Object.assign(L, {
      argila_a: e.argila_a === undefined ? null : e.argila_a, argila_b: e.argila_b === undefined ? null : e.argila_b,
      relacao_textural: perfil ? r(perfil.relacao, 3) : null,
      conjunto: conj ? conj.classes.join("|") : null, conjunto_tipo: conj ? conj.tipo : null, abstencao: conj ? conj.abster : null,
      textura_origem: e.textura_origem, profundidade_solo: e.profundidade_solo, drenagem: e.drenagem, estrutura: e.estrutura,
      cerosidade: e.cerosidade, relevo: e.relevo, luz: e.luz, perfil_cor: e.perfil_cor ? e.perfil_cor.id : null,
      sigma_cor: r(res.erro_cor.total, 2), ordem_1: res.ordens[0].ordem, prob_ordem_1: r(res.ordens[0].prob),
      prob_outras: r(res.fora_lista), acerto_medido: r(res.desempenho.top1, 3)
    });
    var o = {};
    CAMPOS.forEach(function (c) { o[c] = L[c] === undefined ? null : L[c]; });
    // colunas de rigor (só no app offline; vêm depois das colunas comuns)
    var ix = indices(res);
    o.n_simulacoes = ix.n_simulacoes;
    o.estabilidade_ic95_min = r(ix.ic95_estabilidade[0], 3);
    o.estabilidade_ic95_max = r(ix.ic95_estabilidade[1], 3);
    o.entropia = r(ix.entropia, 3);
    o.margem_1_2 = r(ix.margem, 4);
    o.delta_e2000_ficha = r(ix.delta_e2000_ficha, 2);
    var extra = info.extra || {};
    Object.keys(extra).forEach(function (k) {
      if (extra[k] === undefined) return;
      if (!(k in o) || o[k] === null || o[k] === "") o[k] = extra[k];
    });
    return o;
  }

  function valorCSV(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "boolean") return v ? "True" : "False";  // igual ao CSV do app Streamlit
    v = String(v);
    return /[,"\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  /* CSV padrão (vírgula como separador, ponto decimal, UTF-8), pronto para planilha, R, Python ou QGIS. */
  function paraCSV(registros) {
    if (!registros.length) return "";
    var campos = CAMPOS.slice(), visto = {};
    campos.forEach(function (c) { visto[c] = 1; });
    registros.forEach(function (x) { Object.keys(x).forEach(function (k) { if (!visto[k]) { visto[k] = 1; campos.push(k); } }); });
    var linhas = [campos.join(",")];
    registros.forEach(function (x) { linhas.push(campos.map(function (c) { return valorCSV(x[c]); }).join(",")); });
    return linhas.join("\r\n") + "\r\n";
  }
  /* FeatureCollection (WGS 84) com as amostras que têm coordenadas; abre direto no QGIS. */
  function paraGeoJSON(registros) {
    var feats = registros.filter(function (x) {
      return x.latitude !== null && x.latitude !== undefined && x.longitude !== null && x.longitude !== undefined;
    }).map(function (x) {
      var p = {};
      Object.keys(x).forEach(function (k) { if (k !== "latitude" && k !== "longitude") p[k] = x[k]; });
      return { type: "Feature", properties: p, geometry: { type: "Point", coordinates: [Number(x.longitude), Number(x.latitude)] } };
    });
    return { type: "FeatureCollection", features: feats };
  }

  // ------------------------------------------------------ rigor da análise --
  /* Índices que sustentam (ou enfraquecem) a classificação de uma amostra. */
  function indices(res) {
    var inc = res.incerteza, probs = res.classes.map(function (c) { return c.prob; }), h = 0;
    var todas = probs.concat(res.fora_lista || 0);   // a chance de ser uma classe fora da lista também é dúvida
    todas.forEach(function (p) { if (p > 0) h -= p * Math.log(p); });
    var dom = res.grupos[0], ficha = M.rgbParaLab(dom.medida.rgb[0], dom.medida.rgb[1], dom.medida.rgb[2]);
    var D = M.dados(), n = inc ? inc.n : 0;
    return {
      n_simulacoes: n, semente: inc ? inc.semente : null, sigma_lab: inc ? inc.sigma_lab : null,
      estabilidade: inc ? inc.estabilidade : null,
      ic95_estabilidade: inc ? wilson(Math.round(inc.estabilidade * n), n) : [null, null],
      prob_intervalo: inc ? inc.prob_intervalo.slice() : [null, null],
      munsell_umida: inc ? inc.munsell_umida : null,
      frequencia: inc ? inc.frequencia.map(function (f) {
        return { codigo: f.codigo, nome: D.classes[f.codigo].nome, freq: f.freq };
      }) : [],
      margem: probs[0] - probs[1],
      entropia: h / Math.log(todas.length),
      classes_efetivas: Math.exp(h),
      delta_e2000_ficha: deltaE2000(dom.lab, ficha),
      pixels_validos: res.pixels.validos / res.pixels.total,
      prop_dominante: dom.prop,
      n_cores: res.grupos.length
    };
  }

  /* Refaz a classificação trocando ou tirando uma informação por vez: a classe resiste? */
  function sensibilidade(rgb, op, codigoBase) {
    var cenarios = [], D = M.dados(), tem = function (v) { return v !== null && v !== undefined && v !== ""; };
    function rodar(grupo, nome, extra) {
      var res = M.analisarPixels(rgb, Object.assign({}, op, extra, { simulacoes: 0 })), top = res.classes[0];
      cenarios.push({ grupo: grupo, cenario: nome, codigo: top.codigo, nome: top.nome, prob: top.prob, igual: top.codigo === codigoBase });
    }
    M.TEXTURAS.forEach(function (t) { rodar("textura", "Textura " + ROTULO_TEXTURA[t], { textura: t }); });
    [3, 4, 5].forEach(function (k) { rodar("cores", k + " cores (k-means)", { k: k }); });
    rodar("metodo", "Sem o modelo treinado", { modelo: false });
    if (tem(op.lat) || tem(op.bioma)) rodar("lugar", "Sem o lugar", { lat: null, lon: null, bioma: null });
    if (op.ref_branco) {
      var outra = M.luzValida(op.luz) === "interior" ? "ar_livre" : "interior";
      rodar("luz", "Sem a folha branca", { ref_branco: null });
      rodar("luz", "Folha " + D.calibracao.folha[outra].rotulo, { luz: outra });
      if (op.perfil_cor) rodar("luz", "Sem a calibração do celular", { perfil_cor: null });
    }
    D.perguntas.forEach(function (p) {
      var campo = p.id === "profundidade" ? "profundidade_solo" : p.id, sem = {};
      if (p.id === "textura" || p.id === "gradiente" || !tem(op[campo])) return;
      sem[campo] = null;
      rodar("campo", "Sem a resposta de " + p.rotulo.toLowerCase(), sem);
    });
    var duas = M.teorArgila(op.argila_a) !== null && M.teorArgila(op.argila_b) !== null, daFoto = M.teorArgila(op.horizonte === "A" ? op.argila_a : op.argila_b);
    if (duas || daFoto !== null) rodar("campo", duas ? "Sem a argila das duas camadas" : "Sem a argila do horizonte da foto", { argila_a: null, argila_b: null, transicao_abrupta: false });
    var iguais = cenarios.filter(function (c) { return c.igual; }).length;
    return { base: codigoBase, cenarios: cenarios, concordancia: iguais / cenarios.length };
  }

  // ------------------------------------------------------------ validação --
  /* Métricas de validação; usa as colunas classe_ref, munsell_umida_ref e munsell_seca_ref. */
  function avaliar(registros) {
    var out = { n_amostras: registros.length };
    var comRef = registros.filter(function (x) { return String(x.classe_ref || "").trim(); });
    if (comRef.length) {
      var ref = comRef.map(function (x) { return String(x.classe_ref).trim().toUpperCase(); });
      var pred = comRef.map(function (x) { return x.classe_1; });
      var n = ref.length, a1 = 0, a3 = 0;
      comRef.forEach(function (x, i) {
        if (pred[i] === ref[i]) a1++;
        if ([x.classe_1, x.classe_2, x.classe_3].indexOf(ref[i]) >= 0) a3++;
      });
      var presentes = {};
      ref.concat(pred).forEach(function (c) { presentes[c] = 1; });
      var rotulos = M.dados() ? Object.keys(M.dados().classes).filter(function (c) { return presentes[c]; }) : [];
      rotulos = rotulos.concat(Object.keys(presentes).filter(function (c) { return rotulos.indexOf(c) < 0; }).sort());
      var matriz = {};
      rotulos.forEach(function (a) { matriz[a] = {}; rotulos.forEach(function (b) { matriz[a][b] = 0; }); });
      ref.forEach(function (rf, i) { matriz[rf][pred[i]]++; });
      var porClasse = {};
      rotulos.forEach(function (c) {
        var vp = matriz[c][c], fp = 0, fn = 0;
        rotulos.forEach(function (o) { if (o !== c) { fp += matriz[o][c]; fn += matriz[c][o]; } });
        var prec = vp + fp ? vp / (vp + fp) : null, rev = vp + fn ? vp / (vp + fn) : null;
        var f1 = prec && rev ? 2 * prec * rev / (prec + rev) : (prec === 0 || rev === 0 ? 0 : null);
        porClasse[c] = { n_ref: vp + fn, precisao: prec, revocacao: rev, f1: f1 };
      });
      out.classificacao = {
        n: n, acuracia_top1: a1 / n, ic95_top1: wilson(a1, n), acuracia_top3: a3 / n, ic95_top3: wilson(a3, n),
        kappa: kappaCohen(ref, pred), matriz: matriz, rotulos: rotulos, por_classe: porClasse,
        estabilidade_media_acertos: media(comRef.filter(function (x, i) { return x.classe_1 === ref[i]; }).map(function (x) { return x.estabilidade; })),
        estabilidade_media_erros: media(comRef.filter(function (x, i) { return x.classe_1 !== ref[i]; }).map(function (x) { return x.estabilidade; }))
      };
      // rigor pedológico: erro entre subordens da mesma ordem pesa menos que erro entre ordens
      var sim = ref.map(function (rf, i) { return similaridade(rf, pred[i]); }), aOrdem = 0, somaSim = 0;
      sim.forEach(function (s) { if (s >= 0.5) aOrdem++; somaSim += s; });
      var briers = [], confs = [], acertos = [];
      comRef.forEach(function (x, i) {
        var b = brier(x, ref[i]);
        if (b !== null) briers.push(b);
        var c = numeroOuNulo(x.prob_1);
        if (c !== null) { confs.push(c); acertos.push(x.classe_1 === ref[i]); }
      });
      Object.assign(out.classificacao, {
        similaridade: "hierarquia do SiBCS: 1 = mesma classe; 0,5 = mesma ordem; 0 = ordens diferentes",
        acuracia_ordem: aOrdem / n, ic95_ordem: wilson(aOrdem, n), acuracia_ponderada: somaSim / n,
        kappa_ponderado: kappaPonderado(ref, pred),
        brier: briers.length ? briers.reduce(function (a, b) { return a + b; }, 0) / briers.length : null, n_brier: briers.length,
        calibracao: calibracao(confs, acertos)
      });
    }
    var cor = {};
    [["umida", "munsell_umida_ref", "munsell_umida"], ["seca", "munsell_seca_ref", "munsell_seca"]].forEach(function (t) {
      var estado = t[0], colRef = t[1], colEst = t[2], erros = [];
      registros.forEach(function (x) {
        var rf;
        try { rf = lerMunsell(x[colRef]); } catch (err) {
          (out.referencias_invalidas = out.referencias_invalidas || []).push([x.amostra === undefined ? null : x.amostra, colRef, x[colRef]]);
          return;
        }
        if (!rf) return;
        var est;
        if (estado === "umida") est = { h: x.umida_h, v: x.umida_v, c: x.umida_c };
        else {
          var p = M.decompor(x[colEst]);
          est = { h: p[0] === "N" ? null : matizNumerico(p[0]), v: p[1], c: p[2] };
        }
        var e = {
          dh: rf.h === null || est.h === null || est.h === undefined ? null : Math.abs(est.h - rf.h) / 2.5,
          dv: Math.abs(est.v - rf.v), dc: Math.abs(est.c - rf.c),
          pagina_ok: rf.notacao.split(" ")[0] === String(x[colEst]).split(" ")[0], de: null
        };
        if ((x.umidade === "umido") === (estado === "umida") && x.L !== null && x.L !== undefined)
          e.de = deltaE2000([x.L, x.a, x.b], labDaNotacao(rf.notacao));
        erros.push(e);
      });
      if (erros.length) {
        cor[estado] = {
          n: erros.length,
          erro_matiz_paginas_medio: media(erros.map(function (e) { return e.dh; })),
          erro_valor_medio: media(erros.map(function (e) { return e.dv; })),
          erro_croma_medio: media(erros.map(function (e) { return e.dc; })),
          acerto_pagina_matiz: media(erros.map(function (e) { return e.pagina_ok ? 1 : 0; })),
          delta_e2000_medio: media(erros.map(function (e) { return e.de; })),
          delta_e2000_mediano: mediana(erros.map(function (e) { return e.de; }))
        };
      }
    });
    if (Object.keys(cor).length) out.cor = cor;
    return out;
  }

  function chaveDe(s) {
    return String(s === null || s === undefined ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  /* Resposta de campo de uma planilha (código ou rótulo) → código do motor; vazio dá null e resposta desconhecida dá erro. */
  function respostaDeCampo(coluna, texto) {
    var t = chaveDe(texto), D = M.dados(), alvo = coluna === "profundidade_solo" ? "profundidade" : coluna, niveis, achado;
    if (!t) return null;
    niveis = coluna === "luz" ? ["ar_livre", "interior"].map(function (id) { return { id: id, rotulo: D.calibracao.folha[id].rotulo }; }) :
      D.perguntas.filter(function (q) { return q.id === alvo; })[0].niveis;
    achado = niveis.filter(function (n) { return chaveDe(n.id) === t || chaveDe(n.rotulo) === t; })[0];
    if (!achado) throw new Error(coluna + ': "' + texto + '" não é uma das respostas (' + niveis.map(function (n) { return n.id; }).join(", ") + ")");
    return achado.id;
  }

  return {
    CAMPOS: CAMPOS, ROTULO_TEXTURA: ROTULO_TEXTURA, respostaDeCampo: respostaDeCampo, numero: numero, wilson: wilson, kappaCohen: kappaCohen,
    similaridade: similaridade, kappaPonderado: kappaPonderado, calibracao: calibracao,
    deltaE2000: deltaE2000, matizNumerico: matizNumerico, lerMunsell: lerMunsell, sha256: sha256,
    linhasCSV: linhasCSV, registro: registro, paraCSV: paraCSV, paraGeoJSON: paraGeoJSON,
    indices: indices, sensibilidade: sensibilidade, avaliar: avaliar, media: media, mediana: mediana
  };
});
