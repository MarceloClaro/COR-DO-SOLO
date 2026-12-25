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

  var VERSAO_MOTOR = "2.1.0";  // classificação medida em perfis reais: docs/CLASSIFICACAO_ESPEC.md
  var MAX_PONTOS = 12000;
  var HORIZONTES = ["A", "B"];
  var N_SIMULACOES = 100, SEMENTE = 12345;
  var RAIO_VIZINHANCA = 1.5;   // graus (cerca de 165 km)
  var CHANCE_MOTIVO = 0.2;     // chance mínima para um motivo aparecer na aptidão das culturas
  var TEXTURAS = ["arenosa", "media", "argilosa", "muito_argilosa"];
  var LIMITES_TEXTURA = { arenosa: [0, 15], media: [15, 35], argilosa: [35, 60], muito_argilosa: [60, 100] };  // % de argila
  var PROFUNDIDADE_CLASSE = { ate_50: "raso", "50_a_100": "medio", mais_de_100: "profundo" };
  var NIVEIS = ["Inapta", "Baixa", "Média", "Alta"];
  var NIVEL_CLIMA = { A: 3, M: 2, B: 1, X: 0 };
  var PAGINAS = [[0, "10R"], [2.5, "2.5YR"], [5, "5YR"], [7.5, "7.5YR"], [10, "10YR"], [12.5, "2.5Y"], [15, "5Y"]];
  var VALORES = [2, 2.5, 3, 4, 5, 6, 7, 8];
  var CROMAS = [1, 2, 3, 4, 6, 8];
  var M = [[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]];
  var BRANCO = [0.95047, 1.0, 1.08883];
  var M_INVERSA = inversa(M);

  var D = null; // dados
  var fichasLab = null, idxCromaticas = null, porNotacao = null;
  var arvores = null, doModelo = null;  // o modelo treinado em perfis e a posição das classes dele na referência

  function iniciar(dados) {
    D = dados;
    arvores = abrirArvores(dados.modelo_solos);
    doModelo = dados.modelo_solos.classes.map(function (c) { return dados.referencia.classes.indexOf(c); });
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
  function rgbParaLab(r, g, b) { return linearParaLab([linear(r / 255), linear(g / 255), linear(b / 255)]); }
  /* Sem corte em 1: a folha branca ao ar livre reflete mais azul do que o sRGB representa. */
  function linearParaLab(lin) {
    var eps = 216 / 24389, kappa = 24389 / 27, f = [];
    for (var i = 0; i < 3; i++) {
      var t = (M[i][0] * lin[0] + M[i][1] * lin[1] + M[i][2] * lin[2]) / BRANCO[i];
      f.push(t > eps ? Math.cbrt(t) : (kappa * t + 16) / 116);
    }
    return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
  }
  function inversa(m) {
    function cof(i, j) {
      var a = m[(i + 1) % 3], b = m[(i + 2) % 3], p = (j + 1) % 3, q = (j + 2) % 3;
      return a[p] * b[q] - a[q] * b[p];
    }
    var det = m[0][0] * cof(0, 0) + m[0][1] * cof(0, 1) + m[0][2] * cof(0, 2);
    return [0, 1, 2].map(function (i) { return [0, 1, 2].map(function (j) { return cof(j, i) / det; }); });
  }
  function labParaLinear(lab) {
    var fy = (lab[0] + 16) / 116, eps = 216 / 24389, kappa = 24389 / 27;
    var xyz = [fy + lab[1] / 500, fy, fy - lab[2] / 200].map(function (f, i) {
      var cubo = f * f * f;
      return (cubo > eps ? cubo : (116 * f - 16) / kappa) * BRANCO[i];
    });
    return M_INVERSA.map(function (li) { return li[0] * xyz[0] + li[1] * xyz[1] + li[2] * xyz[2]; });
  }
  function labParaRgb(lab) { return labParaLinear(lab).map(function (v) { return 255 * deLinear(v); }); }

  /* A folha de papel não é cinza neutro: o branqueador a deixa azulada ao ar livre (docs/CALIBRACAO_ESPEC.md). */
  function luzValida(luz) { var F = D.calibracao.folha; return luz !== "padrao" && F[luz] && F[luz].lab ? luz : F.padrao; }
  function alvoFolha(luz) { return labParaLinear(D.calibracao.folha[luzValida(luz)].lab); }
  function ganhosBranco(ref, luz) {
    var alvo = alvoFolha(luz), g = D.calibracao.ganho;
    return [0, 1, 2].map(function (i) { return Math.min(Math.max(alvo[i] / Math.max(linear(ref[i] / 255), 1e-4), g.min), g.max); });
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

  // 9 casas: quatro fichas de valor 3 dão 3, não 3,0000000000000004. Sem isso, um limite muda o resultado entre o app e o Python.
  function arredondar(x) { return Math.round(x * 1e9) / 1e9; }

  function munsellDeLab(lab) {
    var n = fichasLab.length, d = new Array(n), iMin = 0;
    for (var i = 0; i < n; i++) {
      var a = fichasLab[i];
      d[i] = Math.sqrt((a[0] - lab[0]) * (a[0] - lab[0]) + (a[1] - lab[1]) * (a[1] - lab[1]) + (a[2] - lab[2]) * (a[2] - lab[2]));
      if (d[i] < d[iMin]) iMin = i;
    }
    var ordem = [];  // as 4 fichas cromáticas mais próximas; no empate, a primeira da carta
    idxCromaticas.forEach(function (j) {
      if (ordem.length === 4 && d[j] >= d[ordem[3]]) return;
      var q = ordem.length;
      while (q > 0 && d[j] < d[ordem[q - 1]]) q--;
      ordem.splice(q, 0, j);
      if (ordem.length > 4) ordem.pop();
    });
    var sw = 0, h = 0, v = 0, c = 0;
    ordem.forEach(function (i) {
      var w = 1 / Math.pow(d[i] + 0.5, 2), f = D.fichas[i];
      sw += w; h += w * f.h; v += w * f.v; c += w * f.c;
    });
    var fi = D.fichas[iMin];
    return { notacao: fi.n, h: arredondar(h / sw), v: arredondar(v / sw), c: arredondar(c / sw), gley: fi.pg === "GLEY",
      delta_e: d[iMin], rgb: fi.rgb };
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

  /* Valor e croma no outro estado de umidade, pela regressão medida em horizontes com as duas leituras na carta.
   * O matiz não muda; umedecer nunca clareia e secar nunca escurece. */
  function mudarUmidade(m, para, textura) {
    var i = TEXTURAS.indexOf(textura), w = D.referencia.umidade[para][i >= 0 ? "com_textura" : "sem_textura"];
    function prever(x) { return x[Math.max(i, 0)] + x[x.length - 2] * m.v + x[x.length - 1] * m.c; }
    var v = prever(w.v);
    return { h: m.h, v: para === "umido" ? Math.min(Math.max(v, 1.5), m.v) : Math.max(Math.min(v, 9), m.v),
      c: m.gley ? m.c : Math.max(prever(w.c), 0) };
  }
  function converterUmidade(m, para, textura) {
    var u = mudarUmidade(m, para, textura), n = notacaoMunsell(u.h, u.v, u.c, m.gley ? m.notacao : null);
    return { notacao: n, h: u.h, v: u.v, c: u.c, gley: m.gley, rgb: rgbDaNotacao(n) };
  }

  function formatarMunsell(n) {
    if (n.charAt(0) === "N") return "N " + n.slice(1).replace(".", ",") + "/";
    return n.replace(/\./g, ",");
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
  function prepararPixels(rgb, larg, alt, canais, area, refBranco, luz) {
    var a = Math.min(Math.max(area, 0.2), 1.0);
    var cw = Math.max(1, Math.round(larg * a)), ch = Math.max(1, Math.round(alt * a));
    var x0 = Math.floor((larg - cw) / 2), y0 = Math.floor((alt - ch) / 2);
    var g = refBranco ? ganhosBranco(refBranco, luz) : null, px = [];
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

  /* perfilCor: calibração do aparelho (cor corrigida = A · cor + b, em CIELAB), ou null. */
  function corrigirAparelho(lab, perfilCor) {
    return perfilCor.A.map(function (li, i) { return li[0] * lab[0] + li[1] * lab[1] + li[2] * lab[2] + perfilCor.b[i]; });
  }
  function filtrarSolo(px, perfilCor) {
    var ok = [], labs = [], ex = { brilho: 0, fundo: 0, sombra: 0, vegetacao: 0, azul: 0 };
    var nomes = [null, "brilho", "fundo", "sombra", "vegetacao", "azul"];
    px.forEach(function (p) {
      var lab = rgbParaLab(p[0], p[1], p[2]), m;
      if (perfilCor) lab = corrigirAparelho(lab, perfilCor);
      m = motivoPixel(lab);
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
    var prep = prepararPixels(rgb, op.larg, op.alt, op.canais || 4, op.area === undefined ? 0.7 : op.area, op.ref_branco || null, op.luz);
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

  // ------------------------------------------- referência medida (BDSolos) --
  function soma(xs) { var s = 0, i; for (i = 0; i < xs.length; i++) s += xs[i]; return s; }
  function zeros(n) { var v = [], i; for (i = 0; i < n; i++) v.push(0); return v; }

  /* Valor da tabela em x, em linha reta entre os dois pontos medidos vizinhos. */
  function interpolar(xs, ys, x) {
    var n = xs.length, i = 0;
    x = Math.min(Math.max(x, xs[0]), xs[n - 1]);
    while (i < n - 2 && x > xs[i + 1]) i++;
    return ys[i] + (ys[i + 1] - ys[i]) * (x - xs[i]) / (xs[i + 1] - xs[i]);
  }

  /* Posição da cor na tabela do levantamento: as fichas gley vão para o lugar das cores neutras. */
  function coordenadasCor(m) {
    if (m.gley) return m.notacao.charAt(0) === "N" ? [12.5, m.v, 0] : [20, m.v, 1];
    return [m.h, m.v, m.c];
  }

  /* P(cor | classe): núcleos gaussianos sobre as cores Munsell medidas em cada classe, suavizados pela média geral.
   * grupos = [[proporção, cor úmida], ...]; os grupos de cor da foto somam pela área. */
  function densidadeCor(H, grupos) {
    var R = D.referencia, par = R.parametros, s = par.sigma_cor, cores = R.cores[H], n = R.n[H], N = soma(n), K = n.length;
    var classes = zeros(K), geral = 0;
    grupos.forEach(function (g) {
      var q = coordenadasCor(g[1]), parcial = zeros(K), total = 0, i, j, k;
      for (i = 0; i < cores.length; i++) {
        var c = cores[i], p = Math.min(1, Math.min(q[2], c[2]) / par.croma_matiz);
        var dh = p * (q[0] - c[0]) / s.h, dv = (q[1] - c[1]) / s.v, dc = (q[2] - c[2]) / s.c;
        var w = Math.exp(-0.5 * (dh * dh + dv * dv + dc * dc));
        for (j = 3; j < c.length; j += 2) { parcial[c[j]] += w * c[j + 1]; total += w * c[j + 1]; }
      }
      var media_ = total / N + 1e-9, a = par.suavizacao_cor;
      for (k = 0; k < K; k++) classes[k] += g[0] * (parcial[k] + a * media_) / (n[k] + a);
      geral += g[0] * media_;
    });
    return { classes: classes, geral: geral };
  }

  /* P(classe | lugar): frequência nas células de 1 grau em volta, suavizada pela do bioma e esta pela do país. */
  function frequenciaLocal(lat, lon, bioma) {
    var R = D.referencia, par = R.parametros, n = R.n.B, K = n.length, N = soma(n);
    var pais = n.map(function (x) { return (x + 1) / (N + K); }), valores = pais, nb = bioma ? R.biomas[bioma] : null;
    if (nb) {
      var tb = soma(nb) + par.suavizacao_bioma;
      valores = nb.map(function (x, k) { return (x + par.suavizacao_bioma * pais[k]) / tb; });
    }
    if (lat !== null && lon !== null) {
      var perto = zeros(K), total = 0, cosLat = Math.cos(lat * Math.PI / 180), base = valores;
      R.celulas.forEach(function (c) {
        var dy = lat - (c[0] + 0.5), dx = (lon - (c[1] + 0.5)) * cosLat;
        var w = Math.exp(-0.5 * (dy * dy + dx * dx) / (par.raio_graus * par.raio_graus));
        for (var j = 2; j < c.length; j += 2) { perto[c[j]] += w * c[j + 1]; total += w * c[j + 1]; }
      });
      valores = perto.map(function (x, k) { return (x + par.suavizacao_local * base[k]) / (total + par.suavizacao_local); });
    }
    return { valores: valores, pais: pais };
  }

  /* P(nível | classe) de uma evidência de campo, suavizada pela distribuição geral. */
  function tabelaEvidencia(nome, nivel) {
    var t = D.referencia.contagens[nome], a = D.referencia.parametros.suavizacao, noNivel = 0, total = 0;
    t.forEach(function (li) { noNivel += li[nivel]; total += soma(li); });
    var geral = (noNivel + 1) / (total + t[0].length);
    return { valores: t.map(function (li) { return (li[nivel] + a * geral) / (soma(li) + a); }), geral: geral };
  }

  /* Nível de cada evidência informada (null = não informada). */
  function niveisInformados(op) {
    var R = D.referencia, dado = { textura: op.textura, profundidade: op.profundidade_solo, drenagem: op.drenagem,
      estrutura: op.estrutura, cerosidade: op.cerosidade, relevo: op.relevo }, saida = {};
    R.evidencias.forEach(function (e) {
      var i = e === "gradiente" ? -1 : R.niveis[e].indexOf(dado[e]);
      saida[e] = i < 0 ? null : i;
    });
    if (op.gradiente !== null && op.gradiente !== undefined && isFinite(op.gradiente)) {
      saida.gradiente = R.cortes_gradiente.filter(function (c) { return op.gradiente >= c; }).length;
    }
    return saida;
  }

  // ------------------------- modelo treinado em perfis (docs, seção 4a) --
  function bytesDe(texto) {
    var s = atob(texto), v = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) v[i] = s.charCodeAt(i);
    return v;
  }

  /* Árvores de dados/modelo_solos.json em vetores, com o começo de cada uma entre os nós e entre as folhas. Cada nó tem 3
   * bytes: informação testada (o bit alto diz que o dado que falta vai para a esquerda), corte e os dois filhos. */
  function abrirArvores(m) {
    var b = bytesDe(m.folhas), folhas = new Float64Array(b.length / 2), tam = bytesDe(m.tamanhos), i, no = 0, folha = 0;
    var inicio = new Int32Array(tam.length), primeira = new Int32Array(tam.length);
    for (i = 0; i < folhas.length; i++) folhas[i] = ((b[2 * i] | b[2 * i + 1] << 8) << 16 >> 16) * m.escala;
    for (i = 0; i < tam.length; i++) { inicio[i] = no; primeira[i] = folha; no += tam[i]; folha += tam[i] + 1; }
    return { base: m.base, cortes: m.cortes, nos: bytesDe(m.nos), tamanhos: tam, inicio: inicio, folhas: folhas, primeira: primeira };
  }

  /* Chance de cada classe do modelo para uma linha de entradas (NaN no que não foi informado). */
  function chancesDasArvores(A, x) {
    var K = A.base.length, bruto = A.base.slice(), t, i, p, f, v;
    for (t = 0; t < A.tamanhos.length; t++) {
      i = A.tamanhos[t] ? 0 : 8;       // de 0 a 7, nó da árvore; de 8 a 15, folha
      while (i < 8) {
        p = 3 * (A.inicio[t] + i); f = A.nos[p] & 127; v = x[f];
        i = (isNaN(v) ? A.nos[p] > 127 : v <= A.cortes[f][A.nos[p + 1]]) ? A.nos[p + 2] & 15 : A.nos[p + 2] >> 4;
      }
      bruto[t % K] += A.folhas[A.primeira[t] + i - 8];
    }
    return deLogs(bruto);
  }

  /* Chances que somam 1 a partir dos logaritmos dos pontos. */
  function deLogs(s) {
    var maior = Math.max.apply(null, s), p = s.map(function (y) { return Math.exp(y - maior); }), total = soma(p);
    return p.map(function (x) { return x / total; });
  }

  /* Tudo o que não depende da cor: os fatores informados, com o peso ajustado para o erro de cor sigma, e o que o modelo
   * treinado recebe (op.modelo === false deixa só as frequências). */
  function contexto(op) {
    var R = D.referencia, H = op.horizonte === "A" ? "A" : "B", niveis = niveisInformados(op), fatores = [];
    var lat = op.lat === undefined ? null : op.lat, lon = op.lon === undefined ? null : op.lon;
    function peso(nome) { return interpolar(R.sigmas, R.pesos[H][nome], op.sigma); }
    var lugar = frequenciaLocal(lat, lon, op.bioma || null);
    fatores.push({ id: "lugar", nivel: null, peso: peso("local"), valores: lugar.valores, geral: lugar.pais });
    R.evidencias.forEach(function (e) {
      if (niveis[e] === null) return;
      var t = tabelaEvidencia(e === "textura" && H === "A" ? "textura_a" : e, niveis[e]);
      fatores.push({ id: e, nivel: niveis[e], peso: peso(e), valores: t.valores, geral: t.geral });
    });
    if (op.mosqueado) {
      var m = tabelaEvidencia("mosqueado", 1);
      fatores.push({ id: "mosqueado", nivel: 1, peso: peso("mosqueado"), valores: m.valores, geral: m.geral });
    }
    if (op.modelo_probs) {  // classe fora do treino recebe peso neutro (1/n)
      var nm = Object.keys(op.modelo_probs).length;
      fatores.push({ id: "modelo", nivel: null, peso: op.peso_modelo === undefined ? 1 : op.peso_modelo, geral: null,
        valores: R.classes.map(function (c) { return (op.modelo_probs[c] !== undefined ? op.modelo_probs[c] : 1 / nm) + 0.01; }) });
    }
    var logs = zeros(R.classes.length);
    fatores.forEach(function (f) { f.valores.forEach(function (x, k) { logs[k] += f.peso * Math.log(x); }); });
    // fora do Brasil ou sem lugar informado não há bioma, e o modelo também não recebe as coordenadas
    var bioma = D.modelo_solos.biomas.indexOf(op.bioma), falta = function (x) { return x === null ? NaN : x; };
    var entrada = op.modelo === false ? null : [op.sigma, H === "B" ? 1 : 0].concat(bioma < 0 ? [NaN, NaN, NaN] : [falta(lat), falta(lon), bioma])
      .concat(R.evidencias.map(function (e) { return falta(niveis[e]); }));
    return { horizonte: H, sigma: op.sigma, peso_cor: peso("cor"), niveis: niveis, fatores: fatores, logs: logs, entrada: entrada };
  }

  /* Probabilidade de cada classe da referência (as 22 do app e "outras") para as cores úmidas da foto: "frequencias" é a
   * conta dos fatores; "modelo", a chance dada pelas árvores (null na classe que elas não avaliam); e "p", a média
   * geométrica das duas, com a "constante" que mantém a soma. */
  function probabilidades(ctx, grupos) {
    var d = densidadeCor(ctx.horizonte, grupos);
    var freq = deLogs(d.classes.map(function (x, k) { return ctx.peso_cor * Math.log(x) + ctx.logs[k]; }));
    var saida = { p: freq, frequencias: freq, modelo: null, constante: null, cor: d.classes, cor_geral: d.geral };
    if (!ctx.entrada) return saida;
    var q = zeros(doModelo.length), massa = 0;
    grupos.forEach(function (g) {
      chancesDasArvores(arvores, coordenadasCor(g[1]).concat(ctx.entrada)).forEach(function (x, j) { q[j] += g[0] * x; });
    });
    var raizes = q.map(function (x, j) { massa += freq[doModelo[j]]; return Math.sqrt(freq[doModelo[j]] * x); });
    saida.constante = massa / soma(raizes);
    saida.p = freq.slice();
    saida.modelo = freq.map(function () { return null; });
    q.forEach(function (x, j) { saida.p[doModelo[j]] = saida.constante * raizes[j]; saida.modelo[doModelo[j]] = x; });
    return saida;
  }

  /* Acerto medido em perfis reais com as mesmas informações, o corte do conjunto de 90% e o ganho de cada pergunta. */
  function desempenhoMedido(H, sigma, comLugar, niveis) {
    var R = D.referencia, T = R.desempenho[H], tab = T[comLugar ? "com_local" : "sem_local"], xs = T.sigmas, bits = 0, dadas = [];
    var s = Math.min(Math.max(sigma, xs[0]), xs[xs.length - 1]), corte = Infinity, i;
    R.evidencias.forEach(function (e, j) { if (niveis[e] !== null) { bits += 1 << j; dadas.push(e); } });
    function ler(b, coluna) { return interpolar(xs, tab.map(function (t) { return t[b][coluna]; }), s) / 1000; }
    for (i = 0; i < xs.length; i++) {  // o menor corte entre os dois erros de cor vizinhos
      if (xs[i] === s || (i > 0 && xs[i - 1] < s && s < xs[i]) || (i < xs.length - 1 && xs[i] < s && s < xs[i + 1])) {
        corte = Math.min(corte, tab[i][bits][3] / 1000);
      }
    }
    var proximas = R.evidencias.map(function (e, j) { return { evidencia: e, j: j }; })
      .filter(function (x) { return niveis[x.evidencia] === null; })
      .map(function (x) { return { evidencia: x.evidencia, top1: ler(bits + (1 << x.j), 0), ordem: ler(bits + (1 << x.j), 2), j: x.j }; });
    proximas.sort(function (a, b) { return b.top1 - a.top1 || a.j - b.j; });
    return { n: T.completos, com_lugar: comLugar, evidencias: dadas, top1: ler(bits, 0), top3: ler(bits, 1), ordem: ler(bits, 2), corte: corte,
      proximas: proximas.map(function (x) { return { evidencia: x.evidencia, top1: x.top1, ordem: x.ordem }; }) };
  }

  /* Perfis do levantamento com o centro da célula a até 1,5 grau do ponto. */
  function vizinhanca(lat, lon) {
    if (lat === null || lon === null) return null;
    var R = D.referencia, cont = zeros(R.classes.length), cosLat = Math.cos(lat * Math.PI / 180);
    R.celulas.forEach(function (c) {
      var dy = lat - (c[0] + 0.5), dx = (lon - (c[1] + 0.5)) * cosLat;
      if (dy * dy + dx * dx > RAIO_VIZINHANCA * RAIO_VIZINHANCA) return;
      for (var j = 2; j < c.length; j += 2) cont[c[j]] += c[j + 1];
    });
    var classes = R.classes.map(function (cod, k) { return { codigo: cod, n: cont[k], k: k }; }).filter(function (c) { return c.n > 0; });
    classes.sort(function (a, b) { return b.n - a.n || a.k - b.k; });
    return { raio_graus: RAIO_VIZINHANCA, n: soma(cont), classes: classes.map(function (c) { return { codigo: c.codigo, n: c.n }; }) };
  }

  // ------------------------------------------------------------ incerteza --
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

  /* Cor úmida de uma simulação: na amostra seca, soma o desvio medido da conversão (em unidades Munsell). */
  function umidaSimulada(m, estado, textura, rng) {
    if (estado === "umido") return m;
    var u = mudarUmidade(m, "umido", textura), dp = D.referencia.umidade.umido.dp;
    var zh = rng.normal(), zv = rng.normal(), zc = rng.normal();
    return { gley: m.gley, notacao: m.notacao, h: Math.min(Math.max(u.h + dp.h * zh, 0), 15), v: Math.max(u.v + dp.v * zv, 1.5),
      c: m.gley ? u.c : Math.max(u.c + dp.c * zc, 0) };
  }

  /* Propaga o erro da câmera (ruído gaussiano em CIELAB) e o da conversão seco → úmido até a classificação. */
  function incertezaMC(ctx, grupos, estado, textura, sigmaLab, topo, n) {
    var rng = aleatorio(SEMENTE), venc = {}, probTopo = [], hs = [], vs = [], cs = [], codigos = Object.keys(D.classes), desvio = 0;
    for (var s = 0; s < n; s++) {
      var gu = grupos.map(function (g, i) {
        var e = [sigmaLab * rng.normal(), sigmaLab * rng.normal(), sigmaLab * rng.normal()];
        if (i === 0) desvio += Math.hypot(e[0], e[1], e[2]);
        return [g.prop, umidaSimulada(munsellDeLab([g.lab[0] + e[0], g.lab[1] + e[1], g.lab[2] + e[2]]), estado, textura, rng)];
      });
      var p = probabilidades(ctx, gu).p, melhor = 0;
      for (var k = 1; k < codigos.length; k++) if (p[k] > p[melhor]) melhor = k;
      venc[codigos[melhor]] = (venc[codigos[melhor]] || 0) + 1;
      probTopo.push(p[topo]);
      hs.push(gu[0][1].h); vs.push(gu[0][1].v); cs.push(gu[0][1].c);
    }
    var freq = Object.keys(venc).map(function (c) { return { codigo: c, freq: venc[c] / n }; });
    freq.sort(function (a, b) { return b.freq - a.freq || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0); });
    var faixa = function (xs) { return [percentilLista(xs, 0.05), percentilLista(xs, 0.95)]; };
    return { metodo: "Monte Carlo (erro de cor em CIELAB)", n: n, semente: SEMENTE, sigma_lab: sigmaLab, conversao: estado !== "umido",
      delta_e_medio: desvio / n, estabilidade: (venc[codigos[topo]] || 0) / n, frequencia: freq, prob_intervalo: faixa(probTopo),
      munsell_umida: { h: faixa(hs), v: faixa(vs), c: faixa(cs) } };
  }

  function mosqueado(grupos) {
    var verm = grupos.some(function (g) { return g.prop >= 0.1 && g.umida.h <= 6 && g.umida.c >= 4; });
    var claro = grupos.some(function (g) { return g.prop >= 0.1 && g.umida.c <= 2.5 && g.umida.v >= 4.5; });
    return verm && claro;
  }

  // ------------------------------------------------- composição e química --
  function texturaDaArgila(a) { return a < 15 ? "arenosa" : a < 35 ? "media" : a < 60 ? "argilosa" : "muito_argilosa"; }
  function rotuloNivel(evidencia, nivel) {
    var q = D.perguntas.filter(function (x) { return x.id === evidencia; })[0];
    var n = q.niveis.filter(function (x) { return x.id === nivel; })[0];
    return n ? n.rotulo.toLowerCase() : String(nivel);
  }

  /* Distribuição acumulada, em linha reta entre os quantis medidos (contínua à direita nos empates). */
  function acumulada(q, x) {
    var u = D.referencia.quantis, n = q.length, i = n - 2;
    if (x < q[0]) return 0;
    if (x >= q[n - 1]) return 1;
    while (q[i] > x) i--;
    return u[i] + (u[i + 1] - u[i]) * (x - q[i]) / (q[i + 1] - q[i]);
  }

  /* Menor x em que a mistura das distribuições das classes chega a u. Com limites [a, b], cada classe entra só com a
   * parte dela dentro do intervalo (sem nenhuma parte ali, entra uniforme). */
  function quantilDaMistura(pesos, quantis, u, limites) {
    var a = limites ? limites[0] : Math.min.apply(null, quantis.map(function (q) { return q[0]; }));
    var b = limites ? limites[1] : Math.max.apply(null, quantis.map(function (q) { return q[q.length - 1]; }));
    var corte = quantis.map(function (q) {
      if (!limites) return [0, 1];
      var lo = acumulada(q, limites[0]), massa = acumulada(q, limites[1]) - lo;
      return massa > 1e-9 ? [lo, massa] : null;
    });
    for (var volta = 0; volta < 50; volta++) {
      var meio = (a + b) / 2, f = 0;
      for (var i = 0; i < pesos.length; i++) {
        f += pesos[i] * (corte[i] ? (acumulada(quantis[i], meio) - corte[i][0]) / corte[i][1] : (meio - limites[0]) / (limites[1] - limites[0]));
      }
      if (f >= u) b = meio; else a = meio;
    }
    return b;
  }

  /* P10, P50 e P90 medidos, na mistura das classes possíveis. */
  function faixaMedida(tabela, variavel, probs, limites) {
    var pesos = [], quantis = [], total = 0;
    Object.keys(tabela).forEach(function (c) {
      if (!tabela[c][variavel] || !(probs[c] > 0)) return;
      pesos.push(probs[c]); quantis.push(tabela[c][variavel].q); total += probs[c];
    });
    pesos = pesos.map(function (w) { return w / total; });
    return { min: quantilDaMistura(pesos, quantis, 0.1, limites), max: quantilDaMistura(pesos, quantis, 0.9, limites),
      est: quantilDaMistura(pesos, quantis, 0.5, limites) };
  }

  function composicaoMedida(H, probs, textura, argilaMedida) {
    var t = D.referencia.faixas[H];
    var argila = argilaMedida === null ? faixaMedida(t, "argila", probs, textura ? LIMITES_TEXTURA[textura] : null) :
      { min: argilaMedida, max: argilaMedida, est: argilaMedida };
    var silte = faixaMedida(t, "silte", probs, null), sobra = 100 - argila.est;
    silte.est = Math.min(silte.est, sobra); silte.min = Math.min(silte.min, silte.est);
    return { argila: argila, silte: silte, mo: faixaMedida(t, "mo", probs, null),
      areia: { min: Math.max(0, 100 - argila.max - silte.max), max: Math.max(0, 100 - argila.min - silte.min), est: sobra - silte.est },
      grupo_textural: rotuloNivel("textura", texturaDaArgila(argila.est)) };
  }

  // ------------------------------------------------------------- culturas --
  function aptidaoCultura(attrs, cult, bioma) {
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
    var r = attrs.restricoes;
    if (attrs.textura === "arenosa" && !cult.tolera_arenoso) { pen -= 1; motivos.push("textura arenosa: retém pouca água e poucos nutrientes"); }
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
    return { solo: solo, clima: clima, final: clima === null ? solo : Math.min(solo, clima), motivos: motivos };
  }

  /* Maior nível que tem pelo menos metade da probabilidade nele ou acima dele. */
  function nivelMediano(pesos) {
    var acima = 0;
    for (var i = pesos.length - 1; i > 0; i--) { acima += pesos[i]; if (acima >= 0.5 - 1e-12) return i; }
    return 0;
  }

  /* Aptidão ponderada pelas classes possíveis; o que foi observado no campo vale no lugar do típico da classe. */
  function aptidaoNasClasses(nome, probs, bioma, visto) {
    var cult = D.culturas[nome], finais = [0, 0, 0, 0], solos = [0, 0, 0, 0], pesoMotivo = {}, total = 0, clima = null;
    Object.keys(D.classes).forEach(function (cod) { total += probs[cod]; });
    Object.keys(D.classes).forEach(function (cod) {
      var w = probs[cod] / total, at = D.classes[cod].atributos;
      var a = aptidaoCultura({ drenagem: visto.drenagem || at.drenagem, profundidade: visto.profundidade || at.profundidade,
        textura: visto.textura || at.textura, fertilidade: at.fertilidade, restricoes: at.restricoes }, cult, bioma);
      finais[a.final] += w; solos[a.solo] += w; clima = a.clima;
      a.motivos.forEach(function (m) { pesoMotivo[m] = (pesoMotivo[m] || 0) + w; });
    });
    var chance = Math.min(1, finais[2] + finais[3]), final = nivelMediano(finais), solo = nivelMediano(solos);
    var motivos = Object.keys(pesoMotivo).filter(function (m) { return pesoMotivo[m] >= CHANCE_MOTIVO; });
    motivos.sort(function (a, b) { return arredondar(pesoMotivo[b]) - arredondar(pesoMotivo[a]) || (a < b ? -1 : a > b ? 1 : 0); });
    return { nome: nome, solo: NIVEIS[solo], clima: clima === null ? null : NIVEIS[clima], final: NIVEIS[final], chance: chance,
      nota: arredondar(final + chance), ordem: solo,
      motivos: motivos.map(function (m) { return pesoMotivo[m] >= 0.995 ? m : m + " (chance de " + Math.round(100 * pesoMotivo[m]) + "%)"; }) };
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

  /* Teor de argila informado, em %, ou null. */
  function teorArgila(x) { var v = numeroCampo(x); return v !== null && v > 0 && v <= 100 ? v : null; }

  /* Gradiente textural entre os horizontes A e B pelos critérios do SiBCS (igual a motor.relacao_textural). */
  function relacaoTextural(argilaA, argilaB, transicaoAbrupta, regras) {
    regras = regras || (D && D.perfil_textural);
    var a = teorArgila(argilaA), b = teorArgila(argilaB);
    if (!regras || a === null || b === null) return null;
    var lim = regras.limites, limite, faixa;
    if (a > 40) { limite = lim.acima_de_40; faixa = "mais de 40%"; }
    else if (a >= 15) { limite = lim.de_15_a_40; faixa = "15 a 40%"; }
    else { limite = lim.abaixo_de_15; faixa = "menos de 15%"; }
    var rt = b / a, atende = rt > limite, abrupta = null;
    if (transicaoAbrupta) abrupta = a < 20 ? b >= 2 * a : b - a >= 20;
    var texto = "Relação textural B/A = " + dec(rt, 2) + " (argila " + dec(a, 0) + "% no A e " + dec(b, 0) + "% no B); o SiBCS pede mais de " +
      dec(limite, 1) + " quando o A tem " + faixa + " de argila: " +
      (atende ? "atende ao gradiente do B textural, presente em Argissolos, Luvissolos e Planossolos." :
        "não atende ao gradiente do B textural, como nos Latossolos e Nitossolos (um Argissolo ainda é possível se houver cerosidade).");
    if (abrupta) texto += " Há mudança textural abrupta, comum em Planossolos.";
    else if (abrupta === false) texto += " Transição curta, mas sem o salto de argila da mudança textural abrupta.";
    return { argila_a: a, argila_b: b, relacao: rt, limite: limite, atende_b_textural: atende, mudanca_abrupta: abrupta, texto: texto };
  }

  function enumerar(itens) { return itens.length < 2 ? itens.join("") : itens.slice(0, -1).join(", ") + " e " + itens[itens.length - 1]; }
  function pedidoDe(evidencia) { return D.perguntas.filter(function (q) { return q.id === evidencia; })[0].pedido; }

  /* Classes que passam do corte medido (90% de cobertura em perfis reais) ou do corte calibrado com as amostras
   * confirmadas de quem usa o app; diz quando as informações não bastam (igual a motor.conjunto_predicao). */
  function conjuntoPredicao(classes, desempenho, conformal, foraLista) {
    conformal = conformal || (D && D.conformal) || { alfa: 0.1, qhat: null, n_calibracao: 0 };
    var qhat = conformal.qhat === undefined ? null : conformal.qhat, calibrado = qhat !== null;
    if (!calibrado && !desempenho) return null;
    var corte = calibrado ? 1 - qhat : desempenho.corte, cobertura = 1 - (calibrado ? conformal.alfa : D.referencia.alfa), ordens = {};
    var membros = classes.filter(function (c) { return corte <= 0 || c.prob >= corte; }).map(function (c) { return c.codigo; });
    var outras = foraLista !== undefined && foraLista !== null && foraLista >= corte, n = membros.length;
    membros.forEach(function (c) { ordens[D.classes[c].ordem] = 1; });
    var lo = Object.keys(ordens), ordem = lo.length === 1 && !outras ? lo[0] : null, motivo = null;
    if (!n) motivo = "nenhuma classe chega ao corte: amostra atípica para os dados medidos";
    else if (n + (outras ? 1 : 0) > 2 && ordem === null) {
      motivo = "o conjunto tem " + n + (n > 1 ? " classes" : " classe") + (lo.length > 1 ? " de ordens diferentes" : "") + (outras ? ", e pode ser outra" : "");
    }
    var texto = "Conjunto de " + dec(100 * cobertura, 0) + "%: " + (n ? enumerar(membros) : "nenhuma classe") + ". " + (calibrado ?
      "Corte calibrado com amostras de classe confirmada (n = " + (conformal.n_calibracao || 0) + ")." :
      "O corte foi medido em " + inteiro(desempenho.n) + " perfis descritos por pedólogos, com as mesmas informações.");
    if (outras) texto += " Também pode ser uma classe que o app não traz.";
    if (motivo) {
      var pedir = desempenho && desempenho.proximas ? desempenho.proximas.slice(0, 2).map(function (x) { return pedidoDe(x.evidencia); }) : [];
      texto += " As informações não bastam para apontar uma classe (" + motivo + "): " +
        (pedir.length ? "informe " + enumerar(pedir) + ", ou" : "informe o perfil completo a um profissional ou") + " envie amostra ao laboratório.";
    } else if (n === 1) texto += " Só uma classe do app passa do corte: confirme no campo antes de decidir.";
    else if (ordem) texto += " Todas são " + ordem + ": a ordem (1º nível do SiBCS) fica indicada; o 2º nível, não.";
    else texto += " Duas classes possíveis: confirme no campo qual delas.";
    return { tipo: calibrado ? "conformal" : "perfis", cobertura_alvo: cobertura, corte: corte, classes: membros, outras: outras, ordem_comum: ordem,
      abster: motivo !== null, motivo: motivo, texto: texto, qhat: qhat,
      n_calibracao: calibrado ? (conformal.n_calibracao === undefined ? null : conformal.n_calibracao) : desempenho.n };
  }
  function inteiro(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }

  /* "2,4 vezes mais comum" a partir da razão entre a frequência na classe e a de referência. */
  function vezes(r, comparado) {
    if (r >= 0.87 && r <= 1.15) return "tão comum " + comparado[0];
    var x = r > 1 ? r : 1 / r;
    return dec(x, x >= 9.95 ? 0 : 1) + (x < 1.95 ? " vez" : " vezes") + (r > 1 ? " mais" : " menos") + " comum " + comparado[1];
  }

  /* Por que a classe k recebeu essa probabilidade: cada fator comparado com a média dos perfis medidos. */
  function motivosDaClasse(k, cod, notacao, pr, ctx, op) {
    var naClasse = ["nesta classe quanto na média dos perfis", "nesta classe que na média dos perfis"], noPais = ["quanto no país", "que no país"];
    var saida = ["Cor úmida " + formatarMunsell(notacao) + ": " + vezes(pr.cor[k] / pr.cor_geral, naClasse)];
    if (D.classes[cod]) saida.push("Critério do SiBCS: " + D.classes[cod].criterio_cor);
    ctx.fatores.forEach(function (f) {
      if (f.id === "lugar") {
        if (op.bioma) saida.push((op.lat !== null ? "Em volta do ponto" : "No bioma " + op.bioma) + ", esta classe é " + vezes(f.valores[k] / f.geral[k], noPais));
      } else if (f.id === "modelo") {
        saida.push("Modelo treinado com fotos (TensorFlow): " + (op.modelo_probs[cod] !== undefined ? emPorcento(op.modelo_probs[cod]) : "classe sem fotos de treino"));
      } else {
        var q = D.perguntas.filter(function (x) { return x.id === f.id; })[0];
        var oque = f.id === "mosqueado" ? "Mosqueado na foto" : q.rotulo + " (" + (f.id === "gradiente" ? dec(op.gradiente, 2) : rotuloNivel(f.id, D.referencia.niveis[f.id][f.nivel])) + ")";
        saida.push(oque + ": " + vezes(f.valores[k] / f.geral, naClasse));
      }
    });
    if (pr.modelo) {
      saida.push("Modelo treinado em perfis: " + (pr.modelo[k] === null ? "não avalia esta classe, que tem poucos perfis medidos" :
        "sozinho daria " + emPorcento(pr.modelo[k]) + " a esta classe; as frequências, " + emPorcento(pr.frequencias[k])));
    }
    return saida;
  }
  function emPorcento(x) { return x < 0.005 ? "menos de 1%" : Math.round(100 * x) + "%"; }

  function media(lista, idx) {
    var s = [0, 0, 0];
    idx.forEach(function (i) { s[0] += lista[i][0]; s[1] += lista[i][1]; s[2] += lista[i][2]; });
    return [s[0] / idx.length, s[1] / idx.length, s[2] / idx.length];
  }

  /* Agrupa as cores do solo e lê cada grupo na carta de Munsell, seco e úmido. */
  function gruposDeCor(solo, k, tf, estado, textura, corrigido) {
    var passo = Math.ceil(solo.px.length / MAX_PONTOS), pxK = [], labK = [], grupos = [], i, j;
    for (i = 0; i < solo.px.length; i += passo) { pxK.push(solo.px[i]); labK.push(solo.lab[i]); }
    var km = kmeans(labK, k, tf);
    for (j = 0; j < km.centros.length; j++) {
      var idx = [];
      for (i = 0; i < km.rotulos.length; i++) if (km.rotulos[i] === j) idx.push(i);
      if (!idx.length) continue;
      var lab = media(labK, idx), medida = munsellDeLab(lab);
      grupos.push({
        prop: idx.length / labK.length, lab: lab, rgb: corrigido ? labParaRgb(lab) : media(pxK, idx), medida: medida,
        umida: estado === "umido" ? medida : converterUmidade(medida, "umido", textura),
        seca: estado === "seco" ? medida : converterUmidade(medida, "seco", textura)
      });
    }
    grupos.sort(function (a, b) { return b.prop - a.prop || a.lab[0] - b.lab[0]; });
    return grupos;
  }

  function escolha(evidencia, valor) { return D.referencia.niveis[evidencia].indexOf(valor) >= 0 ? valor : null; }

  /*
   * opcoes: {larg, alt, canais (3|4), lat, lon, umidade ('seco'|'umido'), textura, area, k,
   *          ref_branco [r,g,b], luz ('ar_livre'|'interior'), perfil_cor (calibração do aparelho: {id, A, b, sigma}),
   *          modelo_probs {codigo: prob} e peso_modelo (modelo de fotos), modelo (false = sem o modelo treinado em perfis),
   *          tf (TensorFlow.js), horizonte ('A'|'B'|null), profundidade_cm,
   *          simulacoes (0 desliga a incerteza), argila_a, argila_b (%), transicao_abrupta (dois horizontes),
   *          profundidade_solo, drenagem, estrutura, cerosidade, relevo (códigos de dados/solos_sibcs.json, perguntas)}
   */
  function analisarPixels(rgb, op) {
    var estado = op.umidade === "umido" ? "umido" : "seco", horizonte = HORIZONTES.indexOf(op.horizonte) >= 0 ? op.horizonte : null;
    var H = horizonte === "A" ? "A" : "B", simulacoes = op.simulacoes === undefined ? N_SIMULACOES : op.simulacoes;
    var lat = op.lat === undefined ? null : op.lat, lon = op.lon === undefined ? null : op.lon;
    var area = op.area === undefined ? 0.7 : op.area, k = op.k || 4, branco = op.ref_branco || null;
    var bioma = op.bioma || detectarBioma(lat, lon), bnome = bioma.nome, alertas = [];
    var perfil = relacaoTextural(op.argila_a, op.argila_b, !!op.transicao_abrupta);
    var argilaA = teorArgila(op.argila_a), argilaB = teorArgila(op.argila_b);   // a do horizonte da foto vale mesmo sem a do outro
    var argilaMedida = H === "A" ? argilaA : argilaB, tato = escolha("textura", op.textura);
    var textura = tato || (argilaMedida === null ? null : texturaDaArgila(argilaMedida));
    var visto = { profundidade_solo: escolha("profundidade", op.profundidade_solo), drenagem: escolha("drenagem", op.drenagem),
      estrutura: escolha("estrutura", op.estrutura), cerosidade: escolha("cerosidade", op.cerosidade), relevo: escolha("relevo", op.relevo) };
    var perfilCor = branco && op.perfil_cor ? op.perfil_cor : null, luz = branco ? luzValida(op.luz) : null;
    if (op.perfil_cor && !perfilCor) alertas.push("A calibração do aparelho não foi usada: ela só vale com a folha branca na foto.");
    var E = D.calibracao.erro, erro = { camera: perfilCor ? Math.max(E.minimo, perfilCor.sigma) : branco ? E.papel : E.sem_papel,
      conversao: estado === "seco" ? D.referencia.umidade.conversao.erro_conversao : 0 };
    erro.total = Math.hypot(erro.camera, erro.conversao);

    var px = prepararPixels(rgb, op.larg, op.alt, op.canais || 4, area, branco, luz).px, total = px.length, f = filtrarSolo(px, perfilCor);
    if (f.px.length < 200) throw new Error("Pouco solo visível na área analisada. Aproxime a câmera da amostra, evite sombras, reflexos e vegetação.");
    if (f.px.length < 0.4 * total) alertas.push("Mais de 60% da área foi descartada (reflexo, fundo claro, sombra ou vegetação). Aproxime a câmera ou reduza a área analisada.");
    var grupos = gruposDeCor(f, k, op.tf || null, estado, textura, !!perfilCor), dom = grupos[0], mosq = mosqueado(grupos);

    var pedido = { horizonte: H, sigma: erro.total, lat: lat, lon: lon, bioma: bnome, textura: textura, gradiente: perfil ? perfil.relacao : null,
      profundidade_solo: visto.profundidade_solo, drenagem: visto.drenagem, estrutura: visto.estrutura, cerosidade: visto.cerosidade, relevo: visto.relevo,
      mosqueado: mosq, modelo_probs: op.modelo_probs || null, peso_modelo: op.peso_modelo, modelo: op.modelo };
    var ctx = contexto(pedido), pr = probabilidades(ctx, grupos.map(function (g) { return [g.prop, g.umida]; }));
    var codigos = Object.keys(D.classes), probs = {}, foraLista = pr.p[codigos.length];
    codigos.forEach(function (c, i) { probs[c] = pr.p[i]; });
    var ranking = codigos.map(function (_, i) { return i; }).sort(function (a, b) { return pr.p[b] - pr.p[a] || a - b; });
    var classes = ranking.map(function (i, pos) {
      return { codigo: codigos[i], nome: D.classes[codigos[i]].nome, prob: pr.p[i],
        motivos: pos < 3 ? motivosDaClasse(i, codigos[i], dom.umida.notacao, pr, ctx, pedido) : [] };
    });
    var porOrdem = {};
    codigos.forEach(function (c) { var o = D.classes[c].ordem; porOrdem[o] = (porOrdem[o] || 0) + probs[c]; });
    var ordens = Object.keys(porOrdem).map(function (o, i) { return { ordem: o, prob: porOrdem[o], i: i }; });
    ordens.sort(function (a, b) { return b.prob - a.prob || a.i - b.i; });

    var desempenho = desempenhoMedido(H, erro.total, bnome !== null, ctx.niveis), p1 = classes[0].prob, lim = D.referencia.limites_confianca;
    var confianca = p1 >= lim[1] ? "alta" : p1 >= lim[0] ? "moderada" : "baixa", incerteza = null;
    if (simulacoes) {
      incerteza = incertezaMC(ctx, grupos, estado, textura, erro.camera, ranking[0], simulacoes);
      if (incerteza.estabilidade < 0.5) confianca = "baixa";
      else if (incerteza.estabilidade < 0.8 && confianca === "alta") confianca = "moderada";
    }

    var composicao = composicaoMedida(H, probs, textura, argilaMedida), quimica = {};
    ["ph", "ctc_t", "v_pct", "m_pct"].forEach(function (ch) { quimica[ch] = faixaMedida(D.referencia.faixas.quimica, ch, probs, null); });
    var moTxt = dom.umida.v <= 3 && dom.umida.c <= 3 ? "Cor escura: sugere teor de matéria orgânica mais alto (ou horizonte A)." :
      dom.umida.v >= 5.5 && dom.umida.c <= 3 ? "Cor clara: sugere pouca matéria orgânica e/ou perda de ferro." :
        "Cor intermediária: matéria orgânica provavelmente baixa a média.";
    var campo = { drenagem: visto.drenagem, profundidade: visto.profundidade_solo ? PROFUNDIDADE_CLASSE[visto.profundidade_solo] : null, textura: textura };
    var culturas = Object.keys(D.culturas).map(function (nome) { return aptidaoNasClasses(nome, probs, bnome, campo); });
    culturas.sort(function (a, b) { return b.nota - a.nota || b.ordem - a.ordem || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0); });
    culturas.forEach(function (c) { delete c.ordem; });

    if (horizonte === "A") alertas.push("Amostra do horizonte A: a matéria orgânica escurece a cor e os critérios de cor do SiBCS valem para o horizonte B. Para classificar, colete também abaixo de 30–50 cm.");
    if (incerteza && incerteza.estabilidade < 0.6) alertas.push("Classe sensível à medição da cor: em " + Math.round(100 * (1 - incerteza.estabilidade)) +
      "% das simulações de erro de câmera a classe mais provável muda. Use a folha branca e luz difusa e responda às perguntas de campo.");
    if (bnome === null) alertas.push("Coordenadas fora do Brasil ou não informadas: a classificação não usou o lugar.");
    if (confianca === "baixa") alertas.push("Confiança baixa: com o que foi informado, várias classes são possíveis." +
      (desempenho.proximas.length ? " A informação que mais ajuda agora é " + pedidoDe(desempenho.proximas[0].evidencia) + "." : " Confirme no campo com um profissional."));

    return {
      versao_motor: VERSAO_MOTOR,
      entrada: { lat: lat, lon: lon, umidade: estado, textura: textura, textura_origem: tato ? "tato" : textura ? "argila" : null, horizonte: horizonte,
        profundidade_cm: op.profundidade_cm === undefined ? null : op.profundidade_cm,
        argila_a: argilaA, argila_b: argilaB, transicao_abrupta: perfil ? !!op.transicao_abrupta : null,
        profundidade_solo: visto.profundidade_solo, drenagem: visto.drenagem, estrutura: visto.estrutura, cerosidade: visto.cerosidade, relevo: visto.relevo,
        area: area, k: k, balanco_branco: !!branco, ref_branco: branco ? Array.prototype.slice.call(branco, 0, 3) : null, luz: luz,
        ganhos: branco ? ganhosBranco(branco, luz) : null, perfil_cor: perfilCor, modelo_treinado: !!op.modelo_probs },
      bioma: bioma, pixels: { total: total, validos: f.px.length, excluidos: f.excluidos },
      grupos: grupos, mosqueado: mosq, indice_avermelhamento: indiceAvermelhamento(dom.seca),
      materia_organica_cor: moTxt, classes: classes, fora_lista: foraLista,
      ordens: ordens.map(function (o) { return { ordem: o.ordem, prob: o.prob }; }),
      erro_cor: erro, desempenho: desempenho, vizinhanca: vizinhanca(lat, lon), confianca: confianca, incerteza: incerteza,
      conjunto: conjuntoPredicao(classes, desempenho, null, foraLista), perfil: perfil,
      composicao: composicao, quimica: quimica, culturas: culturas, conta: contaDaClassificacao(ctx, pr), alertas: alertas
    };
  }

  /* Os fatores e pesos usados, para o laudo refazer a conta: frequências(k) = Π fator(k)^peso ÷ Σ; e, com o modelo
   * treinado, P(k) = constante · √(frequências(k) · modelo(k)). */
  function contaDaClassificacao(ctx, pr) {
    var cods = D.referencia.classes;
    function porClasse(xs) { var o = {}; cods.forEach(function (c, k) { o[c] = xs[k]; }); return o; }
    return { classes: cods.slice(), horizonte: ctx.horizonte, erro_cor: ctx.sigma,
      fatores: [{ id: "cor", nivel: null, peso: ctx.peso_cor, valores: porClasse(pr.cor) }].concat(ctx.fatores.map(function (f) {
        return { id: f.id, nivel: f.nivel === null || !D.referencia.niveis[f.id] ? null : D.referencia.niveis[f.id][f.nivel], peso: f.peso, valores: porClasse(f.valores) };
      })),
      modelo: pr.modelo ? { constante: pr.constante, frequencias: porClasse(pr.frequencias), chance: porClasse(pr.modelo) } : null };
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
    // Gesso: quem decide é a camada de 20 a 60 cm, com alumínio acima de 20% ou cálcio abaixo de 0,5 cmolc/dm³; sem essa análise, fica só a suspeita
    var argila = num(res.entrada.argila_b) || a.argila || comp.argila.est, mB = num(a.m_b), caB = num(a.ca_b), sinais = [], gessagem = null, semGesso = null;
    var mEst = a.m_pct !== null && a.m_pct !== undefined ? a.m_pct : q.m_pct.est, fg = cult.ciclo === "perene" || cult.ciclo === "semiperene" ? 75 : 50;
    var doseG = fg * argila / 1000, contaG = fg + " × argila (" + argila.toFixed(0) + "%) ≈ " + doseG.toFixed(1).replace(".", ",") + " t/ha.";
    if (mB !== null && mB > 20) sinais.push("saturação por Al de " + mB.toFixed(0) + "%");
    if (caB !== null && caB < 0.5) sinais.push("cálcio de " + caB.toFixed(1).replace(".", ",") + " cmolc/dm³");
    if (cult.encharcamento === "exige") semGesso = "o cultivo é em solo alagado";
    else if (sinais.length) {
      gessagem = { dose_t_ha: doseG, medida: true, texto: "Subsolo pobre, medido na camada de baixo: " + sinais.join(" e ") + ". Aplicar gesso agrícola: " + contaG };
    } else if (mB !== null) {
      semGesso = "a camada de baixo tem saturação por Al de " + mB.toFixed(0) + "%" + (caB === null ? "; falta medir o cálcio dela" : " e cálcio de " + caB.toFixed(1).replace(".", ",") + " cmolc/dm³");
    } else if (mEst >= 20) {
      gessagem = { dose_t_ha: doseG, medida: false, texto: "Provável subsolo ácido (saturação por Al ≈ " + mEst.toFixed(0) +
        "%). Se a análise de 20 a 60 cm confirmar Ca < 0,5 cmolc/dm³ ou m > 20%, aplicar gesso agrícola: " + contaG };
    } else semGesso = "sem sinal de subsolo ácido com alumínio";
    var manejo = principal.manejo.slice();
    if (principal.atributos.textura === "arenosa" || res.entrada.textura === "arenosa") manejo.push("Solo arenoso: parcelar N e K e manter palhada/adubação verde.");
    if (["LVA", "LA", "NV", "NX", "PV", "PVA", "PA"].indexOf(res.classes[0].codigo) >= 0) manejo.push("Os óxidos de ferro e de alumínio da argila prendem o fósforo: aplique P no sulco, perto das raízes.");
    if (res.entrada.umidade === "umido") manejo.push("Amostra úmida: não faça preparo nem tráfego de máquinas com o solo úmido (compactação); incorpore o calcário quando o solo estiver friável.");
    else manejo.push("Solo seco: o calcário só reage com umidade; aplique e incorpore antes ou no início das chuvas.");
    return { cultura: cultura, ph_ideal: cult.ph, calagem: calagem, gessagem: gessagem, gessagem_motivo: semGesso, npk: cult.npk,
      micronutrientes: cult.micro, observacao: cult.obs, manejo: manejo,
      aviso: "Valores para planejamento. A recomendação definitiva exige análise química do solo e o boletim de recomendação do seu estado." };
  }

  return {
    VERSAO_MOTOR: VERSAO_MOTOR, iniciar: iniciar, analisarPixels: analisarPixels, recomendar: recomendar,
    detectarBioma: detectarBioma, formatarMunsell: formatarMunsell, rgbParaLab: rgbParaLab,
    munsellDeLab: munsellDeLab, kmeans: kmeans, caracteristicas: caracteristicas, preverMLP: preverMLP,
    aleatorio: aleatorio, decompor: decompor, rgbDaNotacao: rgbDaNotacao, TEXTURAS: TEXTURAS.slice(),
    relacaoTextural: relacaoTextural, teorArgila: teorArgila, conjuntoPredicao: conjuntoPredicao, contexto: contexto, probabilidades: probabilidades, desempenhoMedido: desempenhoMedido,
    abrirArvores: abrirArvores, chancesDasArvores: chancesDasArvores,
    quantilDaMistura: quantilDaMistura, converterUmidade: converterUmidade, texturaDaArgila: texturaDaArgila, luzValida: luzValida, alvoFolha: alvoFolha, ganhosBranco: ganhosBranco,
    linear: linear, deLinear: deLinear, linearParaLab: linearParaLab, labParaLinear: labParaLinear, labParaRgb: labParaRgb,
    dados: function () { return D; }
  };
});
