/*
 * GeoMaker Solo — motor de análise (espelho de geomaker_solo/*.py).
 * Mesmas constantes e mesmos passos do app Python, para resultados iguais.
 * Funciona no navegador/WebView (window.GeoMotor) e no Node (require).
 * Se TensorFlow.js estiver carregado, o agrupamento k-means roda em tensores.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoMotor = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var VERSAO_MOTOR = "1.2.0";
  var MAX_PONTOS = 12000;
  var SIGMA = { h: 1.25, v: 0.6, c: 1.0 };
  var SIGMA_HORIZONTE_A = { h: 1.25, v: 1.2, c: 1.6 };  // horizonte A: cor escurecida pela matéria orgânica
  var HORIZONTES = ["A", "B"];
  var SIGMA_LAB = { com_branco: 1.5, sem_branco: 2.5 };  // erro típico da cor medida por celular (por canal CIELAB)
  var N_SIMULACOES = 100, SEMENTE = 12345;
  var ALVO_MC = 0.9;  // fração das simulações que o conjunto Monte Carlo (não calibrado) precisa reunir
  var TEXTURAS = ["arenosa", "media", "argilosa", "muito_argilosa"];
  var ARGILA_TEXTURA = { arenosa: [2, 15, 8], media: [15, 35, 25], argilosa: [35, 60, 47], muito_argilosa: [60, 85, 70] };
  var NIVEIS = ["Inapta", "Baixa", "Média", "Alta"];
  var NIVEL_CLIMA = { A: 3, M: 2, B: 1, X: 0 };
  var PAGINAS = [[0, "10R"], [2.5, "2.5YR"], [5, "5YR"], [7.5, "7.5YR"], [10, "10YR"], [12.5, "2.5Y"], [15, "5Y"]];
  var VALORES = [2, 2.5, 3, 4, 5, 6, 7, 8];
  var CROMAS = [1, 2, 3, 4, 6, 8];
  var DELTA_VALOR = { arenosa: 2.0, media: 1.5, argilosa: 1.0, muito_argilosa: 1.0 };
  var DELTA_CROMA = 0.5;
  var M = [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]];
  var BRANCO = [0.95047, 1.0, 1.08883];

  var D = null; // dados
  var fichasLab = null, idxCromaticas = null, porNotacao = null;

  function iniciar(dados) {
    D = dados;
    fichasLab = dados.fichas.map(function (f) { return rgbParaLab(f.rgb[0], f.rgb[1], f.rgb[2]); });
    idxCromaticas = [];
    porNotacao = {};
    dados.fichas.forEach(function (f, i) { if (f.pg !== "GLEY") idxCromaticas.push(i); porNotacao[f.n] = f; });
  }

  // ------------------------------------------------------------------ cor --
  function linear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function deLinear(c) {
    c = Math.min(Math.max(c, 0), 1);
    return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }
  function rgbParaLab(r, g, b) {
    var lr = linear(r / 255), lg = linear(g / 255), lb = linear(b / 255);
    var eps = 216 / 24389, kappa = 24389 / 27, f = [];
    for (var i = 0; i < 3; i++) {
      var t = (M[i][0] * lr + M[i][1] * lg + M[i][2] * lb) / BRANCO[i];
      f.push(t > eps ? Math.cbrt(t) : (kappa * t + 16) / 116);
    }
    return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
  }
  function ganhosBranco(ref, alvo) {
    alvo = alvo || 0.85;
    return ref.map(function (v) { return Math.min(Math.max(alvo / Math.max(linear(v / 255), 1e-4), 0.5), 3.0); });
  }
  function maisProximo(lista, x) {
    var m = lista[0];
    for (var i = 1; i < lista.length; i++) {
      var d = Math.abs(lista[i] - x), dm = Math.abs(m - x);
      if (d < dm || (d === dm && lista[i] < m)) m = lista[i];
    }
    return m;
  }
  function fmt(x) { return String(x); }

  function munsellDeLab(lab) {
    var n = fichasLab.length, d = new Array(n), iMin = 0;
    for (var i = 0; i < n; i++) {
      var a = fichasLab[i];
      d[i] = Math.sqrt((a[0] - lab[0]) * (a[0] - lab[0]) + (a[1] - lab[1]) * (a[1] - lab[1]) + (a[2] - lab[2]) * (a[2] - lab[2]));
      if (d[i] < d[iMin]) iMin = i;
    }
    var ordem = idxCromaticas.slice().sort(function (x, y) { return d[x] - d[y]; }).slice(0, 4);
    var sw = 0, h = 0, v = 0, c = 0;
    ordem.forEach(function (i) {
      var w = 1 / Math.pow(d[i] + 0.5, 2), f = D.fichas[i];
      sw += w; h += w * f.h; v += w * f.v; c += w * f.c;
    });
    var fi = D.fichas[iMin];
    return { notacao: fi.n, h: h / sw, v: v / sw, c: c / sw, gley: fi.pg === "GLEY", delta_e: d[iMin], rgb: fi.rgb };
  }

  function notacaoMunsell(h, v, c, gleyRef) {
    var vv = maisProximo(VALORES, v);
    if (gleyRef) {
      if (gleyRef.charAt(0) === "N") return "N" + fmt(vv);
      var partes = gleyRef.split(" ");
      return partes[0] + " " + fmt(vv) + "/" + partes[1].split("/")[1];
    }
    if (c < 0.75) return "N" + fmt(vv);
    var hh = Math.min(Math.max(h, 0), 15), pg = PAGINAS[0];
    PAGINAS.forEach(function (p) {
      var dp = Math.abs(p[0] - hh), dm = Math.abs(pg[0] - hh);
      if (dp < dm || (dp === dm && p[0] < pg[0])) pg = p;
    });
    return pg[1] + " " + fmt(vv) + "/" + maisProximo(CROMAS, c);
  }

  function decompor(n) {
    if (n.charAt(0) === "N") return ["N", parseFloat(n.slice(1)), 0];
    var p = n.split(" "), vc = p[1].split("/");
    return [p[0], parseFloat(vc[0]), parseFloat(vc[1])];
  }

  function rgbDaNotacao(n) {
    if (porNotacao[n]) return porNotacao[n].rgb;
    var alvo = decompor(n), melhor = null, dist = Infinity;
    D.fichas.forEach(function (f) {
      var p = decompor(f.n);
      var dd = Math.abs(p[1] - alvo[1]) * 2 + Math.abs(p[2] - alvo[2]) + (p[0] === alvo[0] ? 0 : 3);
      if (dd < dist) { melhor = f; dist = dd; }
    });
    return melhor.rgb;
  }

  function converterUmidade(m, para, textura) {
    var dv = DELTA_VALOR[textura] !== undefined ? DELTA_VALOR[textura] : 1.5, v, c;
    if (para === "umido") { v = Math.max(1.5, m.v - dv); c = m.c >= 1 ? m.c + DELTA_CROMA : m.c; }
    else { v = Math.min(9, m.v + dv); c = Math.max(0, m.c - DELTA_CROMA); }
    var n = notacaoMunsell(m.h, v, c, m.gley ? m.notacao : null);
    return { notacao: n, h: m.h, v: v, c: c, gley: m.gley, rgb: rgbDaNotacao(n) };
  }

  function formatarMunsell(n) {
    if (n.charAt(0) === "N") return "N " + n.slice(1).replace(".", ",") + "/";
    return n.replace(".", ",");
  }

  function indiceAvermelhamento(s) {
    var rr = Math.max(0, (10 - s.h) * s.c / Math.max(s.v, 0.5)), txt;
    if (s.c <= 2) txt = "Croma baixo: pouco óxido de ferro livre (solo acinzentado, lavado ou gleizado).";
    else if (rr >= 7) txt = "Alto: provável predomínio de hematita (óxido de ferro vermelho).";
    else if (rr >= 2.5) txt = "Moderado: mistura de hematita e goethita.";
    else txt = "Baixo: provável predomínio de goethita (óxido de ferro amarelo).";
    return { valor: rr, interpretacao: txt };
  }

  // --------------------------------------------------------------- bioma --
  function dentro(x, y, anel) {
    var dentro_ = false;
    for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) {
      var xi = anel[i][0], yi = anel[i][1], xj = anel[j][0], yj = anel[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro_ = !dentro_;
    }
    return dentro_;
  }
  function distSegKm(x, y, a, b, kx) {
    var ax = (a[0] - x) * kx, ay = a[1] - y, bx = (b[0] - x) * kx, by = b[1] - y;
    var dx = bx - ax, dy = by - ay;
    var t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
    return Math.hypot(ax + t * dx, ay + t * dy) * 111.32;
  }
  function detectarBioma(lat, lon) {
    var base = { fonte: D.fonte_biomas };
    if (lat === null || lon === null || lat === undefined || lon === undefined || isNaN(lat) || isNaN(lon) ||
        lat < -90 || lat > 90 || lon < -180 || lon > 180)
      return Object.assign(base, { nome: null, dentro: false, distancia_km: null });
    var nomes = Object.keys(D.biomas), i, j, k;
    for (i = 0; i < nomes.length; i++) {
      var pols = D.biomas[nomes[i]];
      for (j = 0; j < pols.length; j++) {
        if (dentro(lon, lat, pols[j][0])) {
          var buraco = false;
          for (k = 1; k < pols[j].length; k++) if (dentro(lon, lat, pols[j][k])) buraco = true;
          if (!buraco) return Object.assign(base, { nome: nomes[i], dentro: true, distancia_km: 0 });
        }
      }
    }
    var kx = Math.cos(lat * Math.PI / 180), melhor = null, dist = Infinity;
    nomes.forEach(function (nome) {
      D.biomas[nome].forEach(function (pol) {
        pol.forEach(function (anel) {
          for (var s = 0; s < anel.length - 1; s++) {
            var dd = distSegKm(lon, lat, anel[s], anel[s + 1], kx);
            if (dd < dist) { melhor = nome; dist = dd; }
          }
        });
      });
    });
    return Object.assign(base, { nome: dist <= 100 ? melhor : null, dentro: false, distancia_km: dist });
  }

  // -------------------------------------------------------------- pixels --
  /* rgb: array/TypedArray com 3 ou 4 canais por pixel (canvas ImageData = 4). */
  function prepararPixels(rgb, larg, alt, canais, area, refBranco) {
    var a = Math.min(Math.max(area, 0.2), 1.0);
    var cw = Math.max(1, Math.round(larg * a)), ch = Math.max(1, Math.round(alt * a));
    var x0 = Math.floor((larg - cw) / 2), y0 = Math.floor((alt - ch) / 2);
    var g = refBranco ? ganhosBranco(refBranco) : null, px = [];
    for (var y = y0; y < y0 + ch; y++) {
      for (var x = x0; x < x0 + cw; x++) {
        var o = (y * larg + x) * canais, r = rgb[o], gg = rgb[o + 1], b = rgb[o + 2];
        if (g) {
          r = deLinear(linear(r / 255) * g[0]) * 255;
          gg = deLinear(linear(gg / 255) * g[1]) * 255;
          b = deLinear(linear(b / 255) * g[2]) * 255;
        }
        px.push([r, gg, b]);
      }
    }
    return { px: px, larg: cw, alt: ch };
  }

  /* 0 = solo; 1 reflexo; 2 fundo branco/cinza; 3 sombra; 4 vegetação; 5 objeto azul */
  function motivoPixel(lab) {
    var L = lab[0], a = lab[1], b = lab[2];
    if (L > 92) return 1;
    if (L > 78 && Math.hypot(a, b) < 5) return 2;
    if (L < 12) return 3;
    if (a < -8) return 4;
    if (b < -6) return 5;
    return 0;
  }

  function filtrarSolo(px) {
    var ok = [], labs = [], ex = { brilho: 0, fundo: 0, sombra: 0, vegetacao: 0, azul: 0 };
    var nomes = [null, "brilho", "fundo", "sombra", "vegetacao", "azul"];
    px.forEach(function (p) {
      var lab = rgbParaLab(p[0], p[1], p[2]), m = motivoPixel(lab);
      if (m) ex[nomes[m]]++;
      else { ok.push(p); labs.push(lab); }
    });
    return { px: ok, lab: labs, excluidos: ex };
  }

  // ------------------------------------- modelo TensorFlow treinável (MLP) --
  function percentil(ord, q) {
    var n = ord.length, pos = q * (n - 1), i = Math.floor(pos), f = pos - i;
    return i + 1 < n ? ord[i] * (1 - f) + ord[i + 1] * f : ord[i];
  }

  /* Mesmas 23 características de geomaker_solo/caracteristicas.py */
  function caracteristicas(rgb, op) {
    var prep = prepararPixels(rgb, op.larg, op.alt, op.canais || 4, op.area === undefined ? 0.7 : op.area, op.ref_branco || null);
    var labs = prep.px.map(function (p) { return rgbParaLab(p[0], p[1], p[2]); });
    var ok = labs.map(function (l) { return motivoPixel(l) === 0; });
    var v = labs.filter(function (_, i) { return ok[i]; }), n = v.length, j;
    if (n < 200) throw new Error("Pouco solo visível na área analisada.");
    var media = [0, 0, 0], desvio = [0, 0, 0];
    for (j = 0; j < 3; j++) {
      var s = 0; v.forEach(function (l) { s += l[j]; }); media[j] = s / n;
      var s2 = 0; v.forEach(function (l) { s2 += (l[j] - media[j]) * (l[j] - media[j]); }); desvio[j] = Math.sqrt(s2 / n);
    }
    var ord = [0, 1, 2].map(function (jj) { return v.map(function (l) { return l[jj]; }).sort(function (x, y) { return x - y; }); });
    var perc = [];
    [0.1, 0.5, 0.9].forEach(function (q) { for (var jj = 0; jj < 3; jj++) perc.push(percentil(ord[jj], q)); });
    var m = munsellDeLab(perc.slice(3, 6)), cinza = 0, verm = 0;
    v.forEach(function (l) {
      if (Math.hypot(l[1], l[2]) < 10) cinza++;
      if (Math.atan2(l[2], l[1]) * 180 / Math.PI < 50) verm++;
    });
    var w = prep.larg, h = prep.alt, sh = 0, nh = 0, sv = 0, nv = 0, x, y;
    for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
      var i0 = y * w + x;
      if (x + 1 < w && ok[i0] && ok[i0 + 1]) { sh += Math.abs(labs[i0 + 1][0] - labs[i0][0]); nh++; }
      if (y + 1 < h && ok[i0] && ok[i0 + w]) { sv += Math.abs(labs[i0 + w][0] - labs[i0][0]); nv++; }
    }
    return media.concat(desvio, perc, [m.h, m.v, m.c, cinza / n, verm / n, nh ? sh / nh : 0, nv ? sv / nv : 0,
      op.umidade === "umido" ? 1 : 0]);
  }

  /* Executa a rede exportada por treinar_modelo.py. Com `tf`, usa TensorFlow.js. */
  function preverMLP(modelo, x, tf) {
    var z = x.map(function (xi, i) { return (xi - modelo.media[i]) / modelo.desvio[i]; }), saida;
    if (tf) {
      saida = tf.tidy(function () {
        var t = tf.tensor2d([z]);
        modelo.camadas.forEach(function (c) {
          t = tf.add(tf.matMul(t, tf.tensor2d(c.pesos)), tf.tensor1d(c.vies));
          if (c.ativacao === "relu") t = tf.relu(t);
          else if (c.ativacao === "softmax") t = tf.softmax(t);
        });
        return t.arraySync()[0];
      });
    } else {
      saida = z;
      modelo.camadas.forEach(function (c) {
        var out = c.vies.slice();
        for (var o = 0; o < out.length; o++) for (var i = 0; i < saida.length; i++) out[o] += saida[i] * c.pesos[i][o];
        if (c.ativacao === "relu") out = out.map(function (q) { return Math.max(q, 0); });
        else if (c.ativacao === "softmax") {
          var mx = Math.max.apply(null, out), e = out.map(function (q) { return Math.exp(q - mx); });
          var se = e.reduce(function (a, b) { return a + b; }, 0); out = e.map(function (q) { return q / se; });
        }
        saida = out;
      });
    }
    var probs = {};
    modelo.classes.forEach(function (c, i) { probs[c] = saida[i]; });
    return probs;
  }

  function centrosIniciais(pts, k) {
    var n = pts.length;
    var ordem = pts.map(function (_, i) { return i; }).sort(function (x, y) { return pts[x][0] - pts[y][0]; });
    var c = [];
    for (var i = 0; i < k; i++) c.push(pts[ordem[Math.min(n - 1, Math.floor((i + 0.5) * n / k))]].slice());
    return c;
  }
  function atribuir(pts, centros) {
    var rot = new Array(pts.length);
    for (var i = 0; i < pts.length; i++) {
      var best = 0, bd = Infinity;
      for (var j = 0; j < centros.length; j++) {
        var d0 = pts[i][0] - centros[j][0], d1 = pts[i][1] - centros[j][1], d2 = pts[i][2] - centros[j][2];
        var dd = d0 * d0 + d1 * d1 + d2 * d2;
        if (dd < bd) { bd = dd; best = j; }
      }
      rot[i] = best;
    }
    return rot;
  }

  /* K-means determinístico; com `tf` (TensorFlow.js) as distâncias e médias usam tensores. */
  function kmeans(pts, k, tf, iteracoes) {
    iteracoes = iteracoes || 25;
    k = Math.max(1, Math.min(k, pts.length));
    var centros = centrosIniciais(pts, k), it, j;
    if (tf) {
      var X = tf.tensor2d(pts);
      for (it = 0; it < iteracoes; it++) {
        var res = tf.tidy(function () {
          var C = tf.tensor2d(centros);
          var dist = tf.sum(tf.square(tf.sub(tf.expandDims(X, 1), tf.expandDims(C, 0))), 2);
          var rot = tf.argMin(dist, 1);
          var oh = tf.oneHot(rot, k).toFloat();
          var cont = tf.sum(oh, 0);
          var somas = tf.matMul(oh, X, true, false);
          return [somas.arraySync(), cont.arraySync()];
        });
        var novos = centros.map(function (c, jj) {
          return res[1][jj] > 0 ? res[0][jj].map(function (s) { return s / res[1][jj]; }) : c.slice();
        });
        var mud = 0;
        for (j = 0; j < k; j++) for (var q = 0; q < 3; q++) mud = Math.max(mud, Math.abs(novos[j][q] - centros[j][q]));
        centros = novos;
        if (mud < 1e-3) break;
      }
      X.dispose();
    } else {
      for (it = 0; it < iteracoes; it++) {
        var rot = atribuir(pts, centros), somas = [], cont = [];
        for (j = 0; j < k; j++) { somas.push([0, 0, 0]); cont.push(0); }
        for (var i = 0; i < pts.length; i++) {
          var s = somas[rot[i]]; s[0] += pts[i][0]; s[1] += pts[i][1]; s[2] += pts[i][2]; cont[rot[i]]++;
        }
        var nv = centros.map(function (c, jj) {
          return cont[jj] > 0 ? [somas[jj][0] / cont[jj], somas[jj][1] / cont[jj], somas[jj][2] / cont[jj]] : c.slice();
        });
        var m2 = 0;
        for (j = 0; j < k; j++) for (var q2 = 0; q2 < 3; q2++) m2 = Math.max(m2, Math.abs(nv[j][q2] - centros[j][q2]));
        centros = nv;
        if (m2 < 1e-3) break;
      }
    }
    return { centros: centros, rotulos: atribuir(pts, centros) };
  }

  // -------------------------------------------------------- classificação --
  function trapezio(x, lo, hi, s) {
    if (x < lo) return Math.exp(-0.5 * Math.pow((lo - x) / s, 2));
    if (x > hi) return Math.exp(-0.5 * Math.pow((x - hi) / s, 2));
    return 1;
  }
  function pertinenciaCor(p, m, sigma) {
    sigma = sigma || SIGMA;
    var mv = trapezio(m.v, p.v[0], p.v[1], sigma.v), mc = trapezio(m.c, p.c[0], p.c[1], sigma.c), mh = 1;
    if (p.h !== null) mh = Math.pow(trapezio(m.h, p.h[0], p.h[1], sigma.h), Math.min(1, m.c / 2));
    return mh * mv * mc;
  }

  /* mulberry32: mesmo gerador de geomaker_solo/motor.py (simulações reproduzíveis) */
  function aleatorio(semente) {
    var a = semente | 0;
    var f = function () {
      a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
    f.normal = function () { var u1 = 1 - f(), u2 = f(); return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); };
    return f;
  }
  function percentilLista(xs, q) { return percentil(xs.slice().sort(function (x, y) { return x - y; }), q); }

  function umidaHVC(m, estado, textura) {
    if (estado === "umido") return { h: m.h, v: m.v, c: m.c };
    var dv = DELTA_VALOR[textura] !== undefined ? DELTA_VALOR[textura] : 1.5;
    return { h: m.h, v: Math.max(1.5, m.v - dv), c: m.c >= 1 ? m.c + DELTA_CROMA : m.c };
  }

  /* Pontuação não normalizada de cada classe; gruposUmida = [[proporção, cor úmida], ...] */
  /* fatorPerfil: fatores da relação textural B/A por classe (relacaoTextural), ou null */
  function pontuar(gruposUmida, textura, prioris, mosq, modeloProbs, pesoModelo, sigma, fatorPerfil) {
    var pontos = {}, nm = modeloProbs ? Object.keys(modeloProbs).length : 0;
    Object.keys(D.classes).forEach(function (cod) {
      var cl = D.classes[cod], lcor = 0;
      gruposUmida.forEach(function (g) { lcor += g[0] * pertinenciaCor(cl.cor, g[1], sigma); });
      lcor += 0.01;
      if (mosq && cod === "FF") lcor *= 3; else if (mosq && cod === "GX") lcor *= 1.5;
      var ltex = textura ? cl.textura[textura] : 1;
      var pr = prioris ? (prioris[cod] !== undefined ? prioris[cod] : 0.3) : null;
      var p = lcor * ltex * (pr === null ? 1 : Math.pow(pr, 0.7));
      if (modeloProbs) {  // classe fora do treino recebe peso neutro (1/n)
        var pm = modeloProbs[cod] !== undefined ? modeloProbs[cod] : 1 / nm;
        p *= Math.pow(pm + 0.01, pesoModelo);
      }
      if (fatorPerfil && fatorPerfil[cod] !== undefined) p *= fatorPerfil[cod];
      pontos[cod] = p;
    });
    return pontos;
  }

  /* Propaga o erro de medição da cor (ruído gaussiano em CIELAB) até a classificação */
  function incertezaMC(grupos, estado, textura, prioris, mosq, modeloProbs, pesoModelo, sigma, sigmaLab, topo, n, fatorPerfil) {
    var rng = aleatorio(SEMENTE), venc = {}, probTopo = [], hs = [], vs = [], cs = [], codigos = Object.keys(D.classes);
    for (var s = 0; s < n; s++) {
      var gu = grupos.map(function (g) {
        var lab = [0, 1, 2].map(function (j) { return g.lab[j] + sigmaLab * rng.normal(); });
        return [g.prop, umidaHVC(munsellDeLab(lab), estado, textura)];
      });
      var pts = pontuar(gu, textura, prioris, mosq, modeloProbs, pesoModelo, sigma, fatorPerfil), soma = 0, melhor = null;
      codigos.forEach(function (c) { soma += pts[c]; if (melhor === null || pts[c] > pts[melhor]) melhor = c; });
      venc[melhor] = (venc[melhor] || 0) + 1;
      probTopo.push(pts[topo] / soma);
      hs.push(gu[0][1].h); vs.push(gu[0][1].v); cs.push(gu[0][1].c);
    }
    var freq = Object.keys(venc).map(function (c) { return { codigo: c, freq: venc[c] / n }; });
    freq.sort(function (a, b) { return b.freq - a.freq || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0); });
    var faixa = function (xs) { return [percentilLista(xs, 0.05), percentilLista(xs, 0.95)]; };
    return { metodo: "Monte Carlo (erro de cor em CIELAB)", n: n, semente: SEMENTE, sigma_lab: sigmaLab,
      estabilidade: (venc[topo] || 0) / n, frequencia: freq, prob_intervalo: faixa(probTopo),
      munsell_umida: { h: faixa(hs), v: faixa(vs), c: faixa(cs) } };
  }
  function mosqueado(grupos) {
    var verm = grupos.some(function (g) { return g.prop >= 0.1 && g.umida.h <= 6 && g.umida.c >= 4; });
    var claro = grupos.some(function (g) { return g.prop >= 0.1 && g.umida.c <= 2.5 && g.umida.v >= 4.5; });
    return verm && claro;
  }
  function faixaPonderada(probs, grupo, chave) {
    var lo = 0, hi = 0;
    Object.keys(probs).forEach(function (c) { lo += probs[c] * D.classes[c][grupo][chave][0]; hi += probs[c] * D.classes[c][grupo][chave][1]; });
    return { min: lo, max: hi, est: (lo + hi) / 2 };
  }
  function grupoTextural(a) { return a < 15 ? "arenosa" : a < 35 ? "média" : a < 60 ? "argilosa" : "muito argilosa"; }

  function aptidaoCultura(attrs, cult, bioma, texturaUsuario) {
    var pen = 0, motivos = [], dren = attrs.drenagem, ench = cult.encharcamento, p;
    if (ench === "exige") {
      p = { boa: 2, moderada: 1 }[dren] || 0;
      if (p) { pen -= p; motivos.push("solo bem drenado: não segura a lâmina d'água"); }
    } else if (dren === "ma") {
      p = { sensivel: 2, neutro: 1 }[ench] || 0;
      if (p) { pen -= p; motivos.push("solo mal drenado: exige drenagem"); }
    } else if (dren === "imperfeita" && ench === "sensivel") {
      pen -= 1; motivos.push("drenagem imperfeita: risco de encharcamento");
    }
    if (attrs.profundidade === "raso" && (cult.raiz === "media" || cult.raiz === "profunda")) {
      pen -= cult.raiz === "profunda" ? 2 : 1; motivos.push("solo raso limita as raízes");
    }
    var textura = texturaUsuario || attrs.textura, r = attrs.restricoes;
    if (textura === "arenosa" && !cult.tolera_arenoso) { pen -= 1; motivos.push("textura arenosa: retém pouca água e poucos nutrientes"); }
    if (attrs.fertilidade === "baixa" && cult.exigente) { pen -= 1; motivos.push("fertilidade natural baixa para cultura exigente (corrigível)"); }
    if (r.indexOf("erosao") >= 0 && cult.ciclo === "anual") { pen -= 1; motivos.push("alto risco de erosão em cultivo anual"); }
    if (r.indexOf("pedregosidade") >= 0 && cult.mecanizada) { pen -= 1; motivos.push("pedregosidade/relevo dificultam a mecanização"); }
    if (r.indexOf("argila_expansiva") >= 0 && cult.ciclo === "perene") { pen -= 1; motivos.push("argila expansiva danifica raízes de perenes"); }
    if ((r.indexOf("horizontes_coesos") >= 0 || r.indexOf("plintita") >= 0) && cult.raiz === "profunda") { pen -= 1; motivos.push("camada coesa ou plintita restringe raízes profundas"); }
    if (r.indexOf("lixiviacao") >= 0 && cult.exigente) { pen -= 1; motivos.push("perda de nutrientes por lixiviação"); }
    if (r.indexOf("subsidencia") >= 0 && cult.mecanizada) { pen -= 1; motivos.push("solo orgânico afunda com drenagem e tráfego"); }
    var solo = Math.max(0, 3 + pen);
    var clima = bioma ? NIVEL_CLIMA[cult.clima[bioma] || "M"] : null;
    if (clima !== null && clima < 3) motivos.push({ 2: "clima do bioma com restrições", 1: "clima do bioma pouco favorável", 0: "clima do bioma inadequado ou restrição legal" }[clima]);
    var final = clima === null ? solo : Math.min(solo, clima);
    return { solo: NIVEIS[solo], clima: clima === null ? null : NIVEIS[clima], final: NIVEIS[final], nota: final * 10 + solo, motivos: motivos };
  }

  // ------------------------------------------- perfil e conjunto de predição --
  function dec(x, casas) { return x.toFixed(casas).replace(".", ","); }
  function numeroCampo(x) {
    if (x === null || x === undefined || typeof x === "boolean") return null;
    var s = String(x).trim().replace(",", ".");
    if (!s) return null;
    var v = Number(s);
    return isFinite(v) ? v : null;
  }

  /* Gradiente textural entre os horizontes A e B pelos critérios do SiBCS (igual a motor.relacao_textural). */
  function relacaoTextural(argilaA, argilaB, transicaoAbrupta, regras) {
    regras = regras || (D && D.perfil_textural);
    var a = numeroCampo(argilaA), b = numeroCampo(argilaB);
    if (!regras || a === null || b === null || !(a > 0 && a <= 100 && b > 0 && b <= 100)) return null;
    var lim = regras.limites, limite, faixa;
    if (a > 40) { limite = lim.acima_de_40; faixa = "mais de 40%"; }
    else if (a >= 15) { limite = lim.de_15_a_40; faixa = "15 a 40%"; }
    else { limite = lim.abaixo_de_15; faixa = "menos de 15%"; }
    var rt = b / a, atende = rt > limite, abrupta = null;
    if (transicaoAbrupta) abrupta = a < 20 ? b >= 2 * a : b - a >= 20;
    var fatores = Object.assign({}, regras[atende ? "fatores_atende" : "fatores_nao_atende"]);
    if (abrupta) Object.keys(regras.fatores_mudanca_abrupta).forEach(function (c) {
      fatores[c] = (fatores[c] === undefined ? 1 : fatores[c]) * regras.fatores_mudanca_abrupta[c];
    });
    var texto = "Relação textural B/A = " + dec(rt, 2) + " (argila " + dec(a, 0) + "% no A e " + dec(b, 0) + "% no B); o SiBCS pede mais de " +
      dec(limite, 1) + " quando o A tem " + faixa + " de argila: " +
      (atende ? "atende ao B textural, o que favorece Argissolos, Luvissolos e Planossolos e desfavorece Latossolos e Nitossolos." :
        "não atende ao B textural pelo gradiente, o que favorece Latossolos e Nitossolos (Argissolos ainda são possíveis se houver cerosidade).");
    if (abrupta) texto += " Mudança textural abrupta: favorece Planossolos.";
    else if (abrupta === false) texto += " Transição curta, mas sem o salto de argila da mudança textural abrupta.";
    return { argila_a: a, argila_b: b, relacao: rt, limite: limite, atende_b_textural: atende, mudanca_abrupta: abrupta,
      fatores: fatores, texto: texto };
  }

  /* Conjunto de classes que deve conter a verdadeira, ou a abstenção (igual a motor.conjunto_predicao). */
  function conjuntoPredicao(classes, incerteza, conformal) {
    conformal = conformal || (D && D.conformal) || { alfa: 0.1, qhat: null, n_calibracao: 0 };
    var qhat = conformal.qhat === undefined ? null : conformal.qhat, membros = [], tipo, cobertura;
    if (qhat !== null) {
      var limiar = 1 - qhat;
      classes.forEach(function (c) { if (limiar <= 0 || c.prob >= limiar) membros.push(c.codigo); });
      tipo = "conformal"; cobertura = 1 - conformal.alfa;
    } else if (incerteza) {
      var acumulado = 0;
      for (var i = 0; i < incerteza.frequencia.length; i++) {
        membros.push(incerteza.frequencia[i].codigo);
        acumulado += incerteza.frequencia[i].freq;
        if (acumulado >= ALVO_MC - 1e-9) break;
      }
      tipo = "monte_carlo"; cobertura = ALVO_MC;
    } else return null;
    var ordens = {}, todasConhecidas = true;
    membros.forEach(function (c) { if (D.classes[c]) ordens[D.classes[c].ordem] = 1; else todasConhecidas = false; });
    var lo = Object.keys(ordens), ordem = lo.length === 1 && todasConhecidas ? lo[0] : null, motivo = null;
    if (!membros.length) motivo = "nenhuma classe chega ao limiar calibrado (amostra atípica para os dados de calibração)";
    else if (membros.length > 2 && ordem === null) motivo = "o conjunto tem " + membros.length + " classes de ordens diferentes";
    var lista = membros.length ? membros.join(", ") : "nenhuma classe", texto;
    if (tipo === "conformal") texto = "Conjunto conformal calibrado (cobertura de " + dec(100 * cobertura, 0) + "%, n = " +
      (conformal.n_calibracao || 0) + " análises com classe confirmada): " + lista + ".";
    else texto = "Conjunto Monte Carlo (não calibrado): " + lista + " reúne(m) " + dec(100 * ALVO_MC, 0) +
      "% das simulações; sem garantia estatística de cobertura até a calibração com amostras de referência.";
    if (motivo) texto += " Abstenção: não identificável só pela imagem com a confiança exigida (" + motivo +
      "); descreva o perfil (horizontes A e B, textura, estrutura, cerosidade) ou envie amostra ao laboratório.";
    else if (membros.length === 1) texto += " Classe única: identificação firme para esta foto.";
    else if (ordem) texto += " Todas são " + ordem + ": a ordem (1º nível do SiBCS) está definida; o 2º nível, não.";
    else texto += " Duas classes possíveis: confirme no campo qual delas.";
    return { tipo: tipo, cobertura_alvo: cobertura, classes: membros, ordem_comum: ordem, abster: motivo !== null, motivo: motivo,
      texto: texto, qhat: qhat, n_calibracao: tipo === "conformal" ? (conformal.n_calibracao === undefined ? null : conformal.n_calibracao) : null };
  }

  function media(lista, idx) {
    var s = [0, 0, 0];
    idx.forEach(function (i) { s[0] += lista[i][0]; s[1] += lista[i][1]; s[2] += lista[i][2]; });
    return [s[0] / idx.length, s[1] / idx.length, s[2] / idx.length];
  }

  /*
   * opcoes: {larg, alt, canais (3|4), lat, lon, umidade ('seco'|'umido'), textura, area, k,
   *          ref_branco [r,g,b], modelo_probs {codigo: prob}, peso_modelo, tf (TensorFlow.js),
   *          horizonte ('A'|'B'|null), profundidade_cm, simulacoes (0 desliga a incerteza),
   *          argila_a, argila_b (%), transicao_abrupta (perfil com dois horizontes)}
   */
  function analisarPixels(rgb, op) {
    var textura = TEXTURAS.indexOf(op.textura) >= 0 ? op.textura : null;
    var estado = op.umidade === "umido" ? "umido" : "seco";
    var horizonte = HORIZONTES.indexOf(op.horizonte) >= 0 ? op.horizonte : null;
    var sigma = horizonte === "A" ? SIGMA_HORIZONTE_A : SIGMA;
    var simulacoes = op.simulacoes === undefined ? N_SIMULACOES : op.simulacoes;
    var profundidade = op.profundidade_cm === undefined ? null : op.profundidade_cm;
    var lat = op.lat === undefined ? null : op.lat, lon = op.lon === undefined ? null : op.lon;
    var area = op.area === undefined ? 0.7 : op.area, k = op.k || 4, pesoModelo = op.peso_modelo === undefined ? 1 : op.peso_modelo;
    var bioma = op.bioma || detectarBioma(lat, lon), alertas = [];
    var perfil = relacaoTextural(op.argila_a, op.argila_b, !!op.transicao_abrupta), fatorPerfil = perfil ? perfil.fatores : null;

    var px = prepararPixels(rgb, op.larg, op.alt, op.canais || 4, area, op.ref_branco || null).px;
    var total = px.length, f = filtrarSolo(px);
    if (f.px.length < 200) throw new Error("Pouco solo visível na área analisada. Aproxime a câmera da amostra, evite sombras, reflexos e vegetação.");
    if (f.px.length < 0.4 * total) alertas.push("Mais de 60% da área foi descartada (reflexo, fundo claro, sombra ou vegetação). Aproxime a câmera ou reduza a área analisada.");
    var passo = Math.ceil(f.px.length / MAX_PONTOS), pxK = [], labK = [];
    for (var i = 0; i < f.px.length; i += passo) { pxK.push(f.px[i]); labK.push(f.lab[i]); }

    var km = kmeans(labK, k, op.tf || null), grupos = [];
    for (var j = 0; j < km.centros.length; j++) {
      var idx = [];
      for (i = 0; i < km.rotulos.length; i++) if (km.rotulos[i] === j) idx.push(i);
      if (!idx.length) continue;
      var labC = media(labK, idx), medida = munsellDeLab(labC);
      grupos.push({
        prop: idx.length / labK.length, lab: labC, rgb: media(pxK, idx), medida: medida,
        umida: estado === "umido" ? medida : converterUmidade(medida, "umido", textura),
        seca: estado === "seco" ? medida : converterUmidade(medida, "seco", textura)
      });
    }
    grupos.sort(function (a, b) { return b.prop - a.prop || a.lab[0] - b.lab[0]; });

    var mosq = mosqueado(grupos), bnome = bioma.nome, prioris = bnome ? D.prioris[bnome] : null, soma = 0;
    var pontos = pontuar(grupos.map(function (g) { return [g.prop, g.umida]; }), textura, prioris, mosq,
      op.modelo_probs || null, pesoModelo, sigma, fatorPerfil);
    var probs = {}, ranking = Object.keys(pontos);
    ranking.forEach(function (c) { soma += pontos[c]; });
    ranking.forEach(function (c) { probs[c] = pontos[c] / soma; });
    ranking.sort(function (a, b) { return probs[b] - probs[a]; });

    var dom = grupos[0], classes = ranking.map(function (cod, pos) {
      var cl = D.classes[cod], item = { codigo: cod, nome: cl.nome, prob: probs[cod], motivos: [] };
      if (pos < 3) {
        var pc = pertinenciaCor(cl.cor, dom.umida, sigma);
        item.motivos.push("Cor úmida " + formatarMunsell(dom.umida.notacao) + " " +
          (pc >= 0.5 ? "compatível" : pc >= 0.15 ? "parcialmente compatível" : "pouco compatível") + " com a classe (" + cl.criterio_cor + ")");
        var pr = prioris ? (prioris[cod] !== undefined ? prioris[cod] : 0.3) : null;
        if (pr !== null) item.motivos.push("Classe " + (pr >= 6 ? "frequente" : pr >= 2 ? "ocasional" : "rara") + " no bioma " + bnome);
        if (textura) item.motivos.push("Textura ao tato '" + textura.replace("_", " ") + "' " + (cl.textura[textura] >= 0.6 ? "compatível" : "pouco compatível"));
        if (mosq && (cod === "FF" || cod === "GX")) item.motivos.push("Cores variegadas (mosqueados) detectadas na imagem");
        var fp = fatorPerfil && fatorPerfil[cod] !== undefined ? fatorPerfil[cod] : 1;
        if (fp !== 1) item.motivos.push("Relação textural B/A " + dec(perfil.relacao, 2) + " " +
          (perfil.atende_b_textural ? "(gradiente de B textural)" : "(sem gradiente de B textural)") +
          (perfil.mudanca_abrupta ? " e mudança textural abrupta" : "") + (fp > 1 ? ": favorece a classe" : ": desfavorece a classe"));
        if (op.modelo_probs) item.motivos.push(op.modelo_probs[cod] !== undefined ? "Modelo treinado (TensorFlow): " + Math.round(100 * op.modelo_probs[cod]) + "%" : "Modelo treinado: classe sem fotos de treino");
      }
      return item;
    });

    var p1 = probs[ranking[0]], p2 = probs[ranking[1]];
    var confianca = p1 >= 0.5 && p1 - p2 >= 0.2 ? "alta" : p1 >= 0.25 && p1 - p2 >= 0.08 ? "moderada" : "baixa";
    var incerteza = null;
    if (simulacoes) {
      incerteza = incertezaMC(grupos, estado, textura, prioris, mosq, op.modelo_probs || null, pesoModelo, sigma,
        SIGMA_LAB[op.ref_branco ? "com_branco" : "sem_branco"], ranking[0], simulacoes, fatorPerfil);
      if (incerteza.estabilidade < 0.5) confianca = "baixa";
      else if (incerteza.estabilidade < 0.8 && confianca === "alta") confianca = "moderada";
    }

    var top = {}, st = 0;
    ranking.slice(0, 5).forEach(function (c) { st += probs[c]; });
    ranking.slice(0, 5).forEach(function (c) { top[c] = probs[c] / st; });
    var argila = faixaPonderada(top, "composicao", "argila");
    if (textura) argila = { min: ARGILA_TEXTURA[textura][0], max: ARGILA_TEXTURA[textura][1], est: ARGILA_TEXTURA[textura][2] };
    var silte = faixaPonderada(top, "composicao", "silte"), mo = faixaPonderada(top, "composicao", "mo");
    var composicao = {
      argila: argila, silte: silte, mo: mo,
      areia: { min: Math.max(0, 100 - argila.max - silte.max), max: Math.max(0, 100 - argila.min - silte.min), est: Math.max(0, 100 - argila.est - silte.est) },
      grupo_textural: grupoTextural(argila.est)
    };
    var quimica = {};
    ["ph", "ctc_t", "v_pct", "m_pct"].forEach(function (ch) { quimica[ch] = faixaPonderada(top, "quimica", ch); });
    var moTxt = dom.umida.v <= 3 && dom.umida.c <= 3 ? "Cor escura: sugere teor de matéria orgânica mais alto (ou horizonte A)." :
      dom.umida.v >= 5.5 && dom.umida.c <= 3 ? "Cor clara: sugere pouca matéria orgânica e/ou perda de ferro." :
        "Cor intermediária: matéria orgânica provavelmente baixa a média.";

    var principal = D.classes[ranking[0]];
    var culturas = Object.keys(D.culturas).map(function (nome) {
      var a = aptidaoCultura(principal.atributos, D.culturas[nome], bnome, textura);
      a.nome = nome; return a;
    });
    culturas.sort(function (a, b) { return b.nota - a.nota || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0); });

    if (horizonte === "A") alertas.push("Amostra do horizonte A: a matéria orgânica escurece a cor e os critérios de cor do SiBCS valem para o horizonte B. Para classificar, colete também abaixo de 30–50 cm.");
    if (incerteza && incerteza.estabilidade < 0.6) alertas.push("Classe sensível à medição da cor: em " + Math.round(100 * (1 - incerteza.estabilidade)) +
      "% das simulações de erro de câmera a classe mais provável muda. Use papel branco, luz difusa e informe a textura ao tato.");
    if (bnome === null) alertas.push("Coordenadas fora do Brasil ou não informadas: a classificação usou só a imagem.");
    if (confianca === "baixa") alertas.push("Confiança baixa: as classes mais prováveis têm cores parecidas. Informe a textura ao tato e confirme no campo.");

    return {
      versao_motor: VERSAO_MOTOR,
      entrada: { lat: lat, lon: lon, umidade: estado, textura: textura, horizonte: horizonte, profundidade_cm: profundidade,
        argila_a: perfil ? perfil.argila_a : null, argila_b: perfil ? perfil.argila_b : null,
        transicao_abrupta: perfil ? !!op.transicao_abrupta : null, area: area, k: k, balanco_branco: !!op.ref_branco, modelo_treinado: !!op.modelo_probs },
      bioma: bioma, pixels: { total: total, validos: f.px.length, excluidos: f.excluidos },
      grupos: grupos, mosqueado: mosq, indice_avermelhamento: indiceAvermelhamento(dom.seca),
      materia_organica_cor: moTxt, classes: classes, confianca: confianca, incerteza: incerteza,
      conjunto: conjuntoPredicao(classes, incerteza), perfil: perfil,
      composicao: composicao, quimica: quimica, culturas: culturas, alertas: alertas
    };
  }

  // ------------------------------------------------------- recomendações --
  function num(x) { if (x === null || x === undefined || x === "") return null; var v = Number(String(x).replace(",", ".")); return isNaN(v) ? null : v; }

  function recomendar(res, cultura, analise, prnt, profundidadeCm) {
    var cult = D.culturas[cultura], a = {}, q = res.quimica, comp = res.composicao;
    Object.keys(analise || {}).forEach(function (k) { a[k] = num(analise[k]); });
    var principal = D.classes[res.classes[0].codigo];
    prnt = Math.max(num(prnt) || 80, 1);
    profundidadeCm = num(profundidadeCm) || 20;
    var fator = profundidadeCm / 20;
    var temLab = a.v_pct !== null && a.v_pct !== undefined && a.ctc_t !== null && a.ctc_t !== undefined;
    var v1 = temLab ? a.v_pct : q.v_pct.est, t = temLab ? a.ctc_t : q.ctc_t.est, v2 = cult.v2;
    function dose(v1_, t_) { return Math.max(0, (v2 - v1_) * t_ / prnt * fator); }
    var nc = dose(v1, t);
    var calagem = { v1: v1, v2: v2, ctc_t: t, prnt: prnt, profundidade_cm: profundidadeCm, dose_t_ha: nc,
      origem: temLab ? "análise de laboratório" : "estimativa pela classe de solo",
      formula: "NC (t/ha) = T × (V2 − V1) / PRNT × (profundidade / 20)" };
    if (!temLab) calagem.faixa_t_ha = [dose(q.v_pct.max, t), dose(q.v_pct.min, t)];
    var ph = a.ph === undefined ? null : a.ph;
    if (nc <= 0.05 || (ph !== null && ph >= 6.5)) {
      calagem.texto = "Calagem não necessária para esta cultura (V% já atende ou pH ≥ 6,5).";
      calagem.dose_t_ha = 0;
    } else {
      calagem.texto = "Aplicar ≈ " + nc.toFixed(1).replace(".", ",") + " t/ha de calcário (PRNT " + prnt.toFixed(0) +
        "%), de preferência dolomítico (fornece Ca e Mg), 60 a 90 dias antes do plantio.";
    }
    var argila = a.argila || comp.argila.est;
    var mEst = a.m_pct !== null && a.m_pct !== undefined ? a.m_pct : q.m_pct.est, gessagem = null;
    if (cult.encharcamento !== "exige" && mEst >= 20) {
      var fg = cult.ciclo === "perene" || cult.ciclo === "semiperene" ? 75 : 50;
      gessagem = { dose_t_ha: fg * argila / 1000,
        texto: "Provável subsolo ácido (saturação por Al ≈ " + mEst.toFixed(0) + "%). Se a análise da camada 20–40 cm confirmar Ca < 0,5 cmolc/dm³ ou m > 20%, aplicar gesso agrícola: " +
          fg + " × argila (" + argila.toFixed(0) + "%) ≈ " + (fg * argila / 1000).toFixed(1).replace(".", ",") + " t/ha." };
    }
    var manejo = principal.manejo.slice();
    if (principal.atributos.textura === "arenosa" || res.entrada.textura === "arenosa") manejo.push("Solo arenoso: parcelar N e K e manter palhada/adubação verde.");
    if (["LV", "LVA", "LA", "NV", "PV", "PVA", "PA"].indexOf(res.classes[0].codigo) >= 0) manejo.push("Solo com óxidos de ferro: o fósforo fica retido; aplique P no sulco, perto das raízes.");
    if (res.entrada.umidade === "umido") manejo.push("Amostra úmida: não faça preparo nem tráfego de máquinas com o solo úmido (compactação); incorpore o calcário quando o solo estiver friável.");
    else manejo.push("Solo seco: o calcário só reage com umidade; aplique e incorpore antes ou no início das chuvas.");
    return { cultura: cultura, ph_ideal: cult.ph, calagem: calagem, gessagem: gessagem, npk: cult.npk,
      micronutrientes: cult.micro, observacao: cult.obs, manejo: manejo,
      aviso: "Valores para planejamento. A recomendação definitiva exige análise química do solo e o boletim de recomendação do seu estado." };
  }

  return {
    VERSAO_MOTOR: VERSAO_MOTOR, iniciar: iniciar, analisarPixels: analisarPixels, recomendar: recomendar,
    detectarBioma: detectarBioma, formatarMunsell: formatarMunsell, rgbParaLab: rgbParaLab,
    munsellDeLab: munsellDeLab, kmeans: kmeans, caracteristicas: caracteristicas, preverMLP: preverMLP,
    aleatorio: aleatorio, decompor: decompor, rgbDaNotacao: rgbDaNotacao, TEXTURAS: TEXTURAS.slice(),
    relacaoTextural: relacaoTextural, conjuntoPredicao: conjuntoPredicao,
    dados: function () { return D; }
  };
});
