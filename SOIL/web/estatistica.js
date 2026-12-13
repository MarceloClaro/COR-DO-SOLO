/*
 * GeoMaker Solo – motor estatístico (docs/ESTATISTICA_ESPEC.md).
 *
 * Correlações (Pearson, Spearman, Kendall e parcial) com n, p e intervalo de confiança, ajuste de
 * Benjamini-Hochberg, VIF, Kruskal-Wallis, componentes principais, I de Moran, semivariograma e blocos
 * espaciais. Tudo roda no aparelho: o módulo não acessa rede, relógio nem tela.
 *
 * Regras que valem para tudo: lacuna não é zero (fica fora da conta), todo resultado traz o n, amostra
 * pequena é dita, variável sem variação não tem correlação e associação não é causa.
 * Os testes comparam cada função com o SciPy, o scikit-learn e o NumPy (tests/estatistica).
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoEstatistica = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var AVISO_CAUSA = "Associação não é causa.";
  var Z95 = 1.959963984540054;        // quantil 0,975 da normal padrão
  var RAIO_KM = 6371.0088;            // raio médio da Terra (IUGG)
  var KM_POR_GRAU = 111.32;           // o mesmo de ferramentas/preparar_metatreino.py
  var RAD = Math.PI / 180;
  var N_MINIMO = 4, N_PEQUENO = 10, N_MORAN = 10, PARES_MINIMOS = 30, ALFA = 0.05;
  var EPS = 3e-16, MINUSCULO = 1e-300;

  /* ------------------------------------------------------------------ valores e lacunas -- */

  /* Número finito ou null. Vazio, texto não numérico, NaN, infinito, booleano e objeto são lacuna. */
  function numero(v) {
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (typeof v !== "string") return null;
    var s = v.trim();
    if (s === "") return null;
    var x = Number(s);
    return isFinite(x) ? x : null;
  }

  function limpos(valores) {
    var out = [];
    for (var i = 0; i < valores.length; i++) {
      var v = numero(valores[i]);
      if (v !== null) out.push(v);
    }
    return out;
  }

  function soma(v) {
    var s = 0;
    for (var i = 0; i < v.length; i++) s += v[i];
    return s;
  }

  function media(v) { return v.length ? soma(v) / v.length : null; }

  /* Soma dos quadrados dos desvios em torno da média. */
  function somaQuadrados(v, m) {
    var s = 0;
    for (var i = 0; i < v.length; i++) s += (v[i] - m) * (v[i] - m);
    return s;
  }

  /* A variável varia? Diferenças na casa do arredondamento não contam como variação. */
  function varia(v) {
    if (v.length < 2) return false;
    var mn = v[0], mx = v[0], maior = Math.abs(v[0]);
    for (var i = 1; i < v.length; i++) {
      if (v[i] < mn) mn = v[i];
      if (v[i] > mx) mx = v[i];
      if (Math.abs(v[i]) > maior) maior = Math.abs(v[i]);
    }
    return mx - mn > 1e-12 * Math.max(maior, MINUSCULO);
  }

  /* Quantil por interpolação linear entre os vizinhos (o padrão do NumPy). */
  function quantil(ordenados, q) {
    var n = ordenados.length;
    if (!n) return null;
    var pos = (n - 1) * q, i = Math.floor(pos), f = pos - i;
    return i + 1 < n ? ordenados[i] + f * (ordenados[i + 1] - ordenados[i]) : ordenados[i];
  }

  function resumo(valores) {
    var v = limpos(valores).sort(function (a, b) { return a - b; }), n = v.length;
    if (!n) return { n: 0, media: null, dp: null, min: null, q1: null, mediana: null, q3: null, max: null };
    var m = media(v);
    return {
      n: n, media: m, dp: n > 1 ? Math.sqrt(somaQuadrados(v, m) / (n - 1)) : null, min: v[0],
      q1: quantil(v, 0.25), mediana: quantil(v, 0.5), q3: quantil(v, 0.75), max: v[n - 1]
    };
  }

  /* Postos de 1 a n; valores empatados recebem a média dos postos que ocupariam. */
  function postos(v) {
    var n = v.length, ordem = [], r = new Array(n), i = 0;
    for (var k = 0; k < n; k++) ordem.push(k);
    ordem.sort(function (a, b) { return v[a] - v[b]; });
    while (i < n) {
      var j = i;
      while (j + 1 < n && v[ordem[j + 1]] === v[ordem[i]]) j++;
      for (var t = i; t <= j; t++) r[ordem[t]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  }

  /* Tamanhos dos grupos de valores empatados (só os grupos com mais de um valor). */
  function empates(v) {
    var s = v.slice().sort(function (a, b) { return a - b; }), out = [], i = 0;
    while (i < s.length) {
      var j = i;
      while (j + 1 < s.length && s[j + 1] === s[i]) j++;
      if (j > i) out.push(j - i + 1);
      i = j + 1;
    }
    return out;
  }

  /* ------------------------------------------------------------------------ sorteio -- */

  /* Gerador de números em [0, 1) com semente (mulberry32): a mesma semente dá a mesma sequência. */
  function aleatorio(semente) {
    var a = (Number(semente) >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Permutação de 0..n−1 (Fisher-Yates). */
  function embaralhar(n, rnd) {
    var p = new Array(n), i;
    for (i = 0; i < n; i++) p[i] = i;
    for (i = n - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1)), t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    return p;
  }

  /* ------------------------------------------------------------- funções de distribuição -- */

  var LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

  function lnGama(x) {
    if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGama(1 - x);
    x -= 1;
    var a = LANCZOS[0], t = x + 7.5;
    for (var i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
  }

  /* Fração contínua da beta incompleta (Lentz modificado). */
  function betaFracao(a, b, x) {
    var qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - qab * x / qap;
    if (Math.abs(d) < MINUSCULO) d = MINUSCULO;
    d = 1 / d;
    var h = d;
    for (var m = 1; m <= 2000; m++) {
      var m2 = 2 * m, aa = m * (b - m) * x / ((qam + m2) * (a + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < MINUSCULO) d = MINUSCULO;
      c = 1 + aa / c;
      if (Math.abs(c) < MINUSCULO) c = MINUSCULO;
      d = 1 / d;
      h *= d * c;
      aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
      d = 1 + aa * d;
      if (Math.abs(d) < MINUSCULO) d = MINUSCULO;
      c = 1 + aa / c;
      if (Math.abs(c) < MINUSCULO) c = MINUSCULO;
      d = 1 / d;
      var del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return h;
  }

  /* Beta incompleta regularizada I_x(a, b). */
  function betaInc(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    var bt = Math.exp(lnGama(a + b) - lnGama(a) - lnGama(b) + a * Math.log(x) + b * Math.log(1 - x));
    if (x < (a + 1) / (a + b + 2)) return bt * betaFracao(a, b, x) / a;
    return 1 - bt * betaFracao(b, a, 1 - x) / b;
  }

  /* Gama incompleta regularizada: série para a parte de baixo, fração contínua para a cauda. */
  function gamaSerie(a, x) {
    var ap = a, s = 1 / a, del = s;
    for (var n = 0; n < 5000; n++) {
      ap += 1;
      del *= x / ap;
      s += del;
      if (Math.abs(del) < Math.abs(s) * EPS) break;
    }
    return s * Math.exp(-x + a * Math.log(x) - lnGama(a));
  }

  function gamaFracao(a, x) {
    var b = x + 1 - a, c = 1 / MINUSCULO, d = 1 / b, h = d;
    for (var i = 1; i <= 5000; i++) {
      var an = -i * (i - a);
      b += 2;
      d = an * d + b;
      if (Math.abs(d) < MINUSCULO) d = MINUSCULO;
      c = b + an / c;
      if (Math.abs(c) < MINUSCULO) c = MINUSCULO;
      d = 1 / d;
      var del = d * c;
      h *= del;
      if (Math.abs(del - 1) < EPS) break;
    }
    return Math.exp(-x + a * Math.log(x) - lnGama(a)) * h;
  }

  function gamaP(a, x) {
    if (x <= 0) return 0;
    return x < a + 1 ? gamaSerie(a, x) : 1 - gamaFracao(a, x);
  }

  function gamaQ(a, x) {
    if (x <= 0) return 1;
    return x < a + 1 ? 1 - gamaSerie(a, x) : gamaFracao(a, x);
  }

  /* P(Z ≤ z) da normal padrão. A cauda sai da fração contínua, com erro relativo pequeno. */
  function normalCDF(z) {
    if (z === 0) return 0.5;
    var cauda = 0.5 * gamaQ(0.5, z * z / 2);
    return z < 0 ? cauda : 1 - cauda;
  }

  /* p bilateral de um z. */
  function normalBilateral(z) { return gamaQ(0.5, z * z / 2); }

  var AK_A = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02,
    -3.066479806614716e+01, 2.506628277459239e+00];
  var AK_B = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01,
    -1.328068155288572e+01];
  var AK_C = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00,
    4.374664141464968e+00, 2.938163982698783e+00];
  var AK_D = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];

  /* Quantil da normal padrão: aproximação de Acklam, refinada pelo método de Halley com a distribuição exata. */
  function normalInv(p) {
    if (!(p >= 0 && p <= 1)) return NaN;
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    var q, r, x;
    function cauda(t) {
      return (((((AK_C[0] * t + AK_C[1]) * t + AK_C[2]) * t + AK_C[3]) * t + AK_C[4]) * t + AK_C[5]) /
        ((((AK_D[0] * t + AK_D[1]) * t + AK_D[2]) * t + AK_D[3]) * t + 1);
    }
    if (p < 0.02425) x = cauda(Math.sqrt(-2 * Math.log(p)));
    else if (p > 1 - 0.02425) x = -cauda(Math.sqrt(-2 * Math.log(1 - p)));
    else {
      q = p - 0.5;
      r = q * q;
      x = (((((AK_A[0] * r + AK_A[1]) * r + AK_A[2]) * r + AK_A[3]) * r + AK_A[4]) * r + AK_A[5]) * q /
        (((((AK_B[0] * r + AK_B[1]) * r + AK_B[2]) * r + AK_B[3]) * r + AK_B[4]) * r + 1);
    }
    for (var i = 0; i < 3; i++) {
      var e = x < 0 ? normalCDF(x) - p : (1 - p) - normalCDF(-x);
      var u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
      x -= u / (1 + x * u / 2);
    }
    return x;
  }

  /* p bilateral de um t com gl graus de liberdade. */
  function tBilateral(t, gl) { return betaInc(gl / 2, 0.5, gl / (gl + t * t)); }

  function tCDF(t, gl) {
    var cauda = 0.5 * tBilateral(t, gl);
    return t > 0 ? 1 - cauda : cauda;
  }

  function quiQuadradoCDF(x, gl) { return gamaP(gl / 2, x / 2); }

  /* P(X > x) do qui-quadrado. */
  function quiQuadradoCauda(x, gl) { return gamaQ(gl / 2, x / 2); }

  /* ------------------------------------------------------------------- álgebra linear -- */

  /* Cholesky de matriz simétrica definida positiva: A = L·Lᵀ. Devolve null se A não for definida positiva. */
  function cholesky(A) {
    var n = A.length, L = [];
    for (var i = 0; i < n; i++) {
      L.push(new Array(n).fill(0));
      for (var j = 0; j <= i; j++) {
        var s = A[i][j];
        for (var k = 0; k < j; k++) s -= L[i][k] * L[j][k];
        if (i === j) {
          if (!(s > 0)) return null;
          L[i][i] = Math.sqrt(s);
        } else L[i][j] = s / L[j][j];
      }
    }
    return L;
  }

  /* Resolve A·x = b a partir do fator L de Cholesky. */
  function resolverCholesky(L, b) {
    var n = L.length, y = new Array(n), x = new Array(n), i, k, s;
    for (i = 0; i < n; i++) {
      s = b[i];
      for (k = 0; k < i; k++) s -= L[i][k] * y[k];
      y[i] = s / L[i][i];
    }
    for (i = n - 1; i >= 0; i--) {
      s = y[i];
      for (k = i + 1; k < n; k++) s -= L[k][i] * x[k];
      x[i] = s / L[i][i];
    }
    return x;
  }

  /* Autovalores e autovetores de matriz simétrica (rotações de Jacobi). Os autovetores ficam nas colunas. */
  function jacobi(A) {
    var n = A.length, a = A.map(function (l) { return l.slice(); }), V = [], i, k, p, q;
    for (i = 0; i < n; i++) {
      V.push(new Array(n).fill(0));
      V[i][i] = 1;
    }
    for (var varredura = 0; varredura < 100; varredura++) {
      var fora = 0;
      for (p = 0; p < n - 1; p++) for (q = p + 1; q < n; q++) fora += a[p][q] * a[p][q];
      if (fora < 1e-24) break;
      for (p = 0; p < n - 1; p++) {
        for (q = p + 1; q < n; q++) {
          if (Math.abs(a[p][q]) < MINUSCULO) continue;
          var theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
          var t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
          var c = 1 / Math.sqrt(t * t + 1), s = t * c;
          for (k = 0; k < n; k++) {
            var akp = a[k][p], akq = a[k][q];
            a[k][p] = c * akp - s * akq;
            a[k][q] = s * akp + c * akq;
          }
          for (k = 0; k < n; k++) {
            var apk = a[p][k], aqk = a[q][k];
            a[p][k] = c * apk - s * aqk;
            a[q][k] = s * apk + c * aqk;
          }
          for (k = 0; k < n; k++) {
            var vkp = V[k][p], vkq = V[k][q];
            V[k][p] = c * vkp - s * vkq;
            V[k][q] = s * vkp + c * vkq;
          }
        }
      }
    }
    var valores = [];
    for (i = 0; i < n; i++) valores.push(a[i][i]);
    return { valores: valores, vetores: V };
  }

  function centrar(v) {
    var m = media(v);
    return v.map(function (x) { return x - m; });
  }

  function produto(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  /* Base ortonormal do espaço gerado pelas colunas centradas (Gram-Schmidt modificado, com reortogonalização).
   * Coluna que é combinação das anteriores fica de fora. */
  function baseOrtonormal(colunas) {
    var base = [];
    colunas.forEach(function (col) {
      var v = centrar(col), norma0 = Math.sqrt(produto(v, v));
      if (!(norma0 > 0)) return;
      for (var passada = 0; passada < 2; passada++) {
        for (var b = 0; b < base.length; b++) {
          var proj = produto(base[b], v);
          for (var i = 0; i < v.length; i++) v[i] -= proj * base[b][i];
        }
      }
      var norma = Math.sqrt(produto(v, v));
      if (norma > 1e-10 * norma0) base.push(v.map(function (x) { return x / norma; }));
    });
    return base;
  }

  /* Resíduo de y (centrado) depois de retirar o efeito linear das colunas da base. */
  function residuo(y, base) {
    var v = centrar(y);
    for (var passada = 0; passada < 2; passada++) {
      for (var b = 0; b < base.length; b++) {
        var proj = produto(base[b], v);
        for (var i = 0; i < v.length; i++) v[i] -= proj * base[b][i];
      }
    }
    return v;
  }

  /* ----------------------------------------------------------------------- correlações -- */

  /* Pares em que as duas variáveis existem. */
  function paresCompletos(x, y) {
    if (x.length !== y.length) throw new Error("x e y precisam ter o mesmo tamanho");
    var a = [], b = [];
    for (var i = 0; i < x.length; i++) {
      var u = numero(x[i]), v = numero(y[i]);
      if (u !== null && v !== null) {
        a.push(u);
        b.push(v);
      }
    }
    return { x: a, y: b };
  }

  function vazio(metodo, n, motivo) {
    return { metodo: metodo, n: n, r: null, p: null, ic95: null, amostra_pequena: n < N_PEQUENO, motivo: motivo };
  }

  /* r de Pearson de duas listas completas (sem lacunas). */
  function rBruto(x, y) {
    var mx = media(x), my = media(y), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < x.length; i++) {
      var dx = x[i] - mx, dy = y[i] - my;
      sxy += dx * dy;
      sxx += dx * dx;
      syy += dy * dy;
    }
    return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  }

  /* p bilateral de r pela t com gl graus de liberdade. */
  function pDeR(r, gl) {
    var resto = 1 - r * r;
    return resto <= 0 ? 0 : betaInc(gl / 2, 0.5, resto);
  }

  /* IC 95% pela transformação z de Fisher; var2 é a variância de atanh(r). */
  function icFisher(r, var2) {
    if (Math.abs(r) >= 1) return [r, r];
    var z = 0.5 * Math.log((1 + r) / (1 - r)), e = Z95 * Math.sqrt(var2);
    return [Math.tanh(z - e), Math.tanh(z + e)];
  }

  function preparar(metodo, x, y) {
    var c = paresCompletos(x, y), n = c.x.length;
    if (n < N_MINIMO) return { falha: vazio(metodo, n, "amostra_insuficiente") };
    if (!varia(c.x) || !varia(c.y)) return { falha: vazio(metodo, n, "sem_variacao") };
    return { x: c.x, y: c.y, n: n };
  }

  function pearson(x, y) {
    var d = preparar("pearson", x, y);
    if (d.falha) return d.falha;
    var r = rBruto(d.x, d.y);
    return {
      metodo: "pearson", n: d.n, r: r, p: pDeR(r, d.n - 2), ic95: icFisher(r, 1 / (d.n - 3)),
      amostra_pequena: d.n < N_PEQUENO, motivo: null
    };
  }

  function spearman(x, y) {
    var d = preparar("spearman", x, y);
    if (d.falha) return d.falha;
    var r = rBruto(postos(d.x), postos(d.y));
    // erro padrão de Bonett e Wright (2000) para o intervalo
    return {
      metodo: "spearman", n: d.n, r: r, p: pDeR(r, d.n - 2), ic95: icFisher(r, (1 + r * r / 2) / (d.n - 3)),
      amostra_pequena: d.n < N_PEQUENO, motivo: null
    };
  }

  /* tau-b de Kendall, com a aproximação normal corrigida para empates. */
  function kendall(x, y) {
    var d = preparar("kendall", x, y);
    if (d.falha) return d.falha;
    var n = d.n, s = 0, i, j;
    for (i = 0; i < n - 1; i++) {
      for (j = i + 1; j < n; j++) {
        var a = d.x[i] - d.x[j], b = d.y[i] - d.y[j];
        if (a * b > 0) s++;
        else if (a * b < 0) s--;
      }
    }
    var tx = empates(d.x), ty = empates(d.y), n0 = n * (n - 1) / 2;
    function acumular(lista, f) {
      var t = 0;
      for (var k = 0; k < lista.length; k++) t += f(lista[k]);
      return t;
    }
    var n1 = acumular(tx, function (t) { return t * (t - 1) / 2; }), n2 = acumular(ty, function (t) { return t * (t - 1) / 2; });
    var tau = Math.max(-1, Math.min(1, s / Math.sqrt((n0 - n1) * (n0 - n2))));
    var v0 = n * (n - 1) * (2 * n + 5);
    var vt = acumular(tx, function (t) { return t * (t - 1) * (2 * t + 5); });
    var vu = acumular(ty, function (t) { return t * (t - 1) * (2 * t + 5); });
    var v1 = 2 * n1 * 2 * n2 / (2 * n * (n - 1));
    var v2 = acumular(tx, function (t) { return t * (t - 1) * (t - 2); }) * acumular(ty, function (t) { return t * (t - 1) * (t - 2); }) /
      (9 * n * (n - 1) * (n - 2));
    var variancia = (v0 - vt - vu) / 18 + v1 + v2;
    return {
      metodo: "kendall", n: n, r: tau, p: variancia > 0 ? normalBilateral(s / Math.sqrt(variancia)) : null, ic95: null,
      amostra_pequena: n < N_PEQUENO, motivo: null
    };
  }

  /* Correlação entre x e y retirando o efeito linear das variáveis de controle (resíduos de regressão). */
  function parcial(x, y, controles) {
    controles = controles || [];
    var k = controles.length, n0 = x.length, a = [], b = [], cs = controles.map(function () { return []; }), i, j;
    if (y.length !== n0) throw new Error("x e y precisam ter o mesmo tamanho");
    controles.forEach(function (c) {
      if (c.length !== n0) throw new Error("os controles precisam ter o mesmo tamanho de x e y");
    });
    for (i = 0; i < n0; i++) {
      var u = numero(x[i]), v = numero(y[i]), linha = [], completa = u !== null && v !== null;
      for (j = 0; j < k && completa; j++) {
        var w = numero(controles[j][i]);
        if (w === null) completa = false;
        else linha.push(w);
      }
      if (!completa) continue;
      a.push(u);
      b.push(v);
      for (j = 0; j < k; j++) cs[j].push(linha[j]);
    }
    var n = a.length;
    function falha(motivo) {
      var f = vazio("parcial", n, motivo);
      f.gl = Math.max(0, n - 2 - k);
      f.controles = k;
      return f;
    }
    if (n < N_MINIMO + k) return falha("amostra_insuficiente");
    if (!varia(a) || !varia(b) || cs.some(function (c) { return !varia(c); })) return falha("sem_variacao");
    var base = baseOrtonormal(cs);
    if (base.length < k) return falha("colinearidade");
    var ra = residuo(a, base), rb = residuo(b, base), saa = produto(ra, ra), sbb = produto(rb, rb);
    if (!(saa > 1e-20 * somaQuadrados(a, media(a))) || !(sbb > 1e-20 * somaQuadrados(b, media(b)))) return falha("colinearidade");
    var r = Math.max(-1, Math.min(1, produto(ra, rb) / Math.sqrt(saa * sbb))), gl = n - 2 - k;
    return {
      metodo: "parcial", n: n, gl: gl, controles: k, r: r, p: pDeR(r, gl), ic95: icFisher(r, 1 / (n - 3 - k)),
      amostra_pequena: n < N_PEQUENO, motivo: null
    };
  }

  /* p ajustado de Benjamini-Hochberg. Nulos continuam nulos e não contam no número de testes. */
  function benjaminiHochberg(ps) {
    var idx = [], out = ps.map(function () { return null; });
    ps.forEach(function (p, i) { if (typeof p === "number" && isFinite(p)) idx.push(i); });
    idx.sort(function (a, b) { return ps[a] - ps[b]; });
    var m = idx.length, menor = 1;
    for (var k = m - 1; k >= 0; k--) {
      menor = Math.min(menor, ps[idx[k]] * m / (k + 1));
      out[idx[k]] = menor;
    }
    return out;
  }

  var METODOS = { pearson: pearson, spearman: spearman, kendall: kendall };

  function funcaoDoMetodo(metodo) {
    var f = METODOS[metodo || "pearson"];
    if (!f) throw new Error("método de correlação desconhecido: " + metodo);
    return f;
  }

  function colunaDe(linhas, c) { return linhas.map(function (l) { return l == null ? null : l[c]; }); }

  /* Todas as correlações entre as colunas: a lista de pares (com o p ajustado) e a forma quadrada. */
  function matriz(linhas, colunas, metodo) {
    var f = funcaoDoMetodo(metodo), k = colunas.length, dados = colunas.map(function (c) { return colunaDe(linhas, c); });
    var pares = [], r = [], n = [], i, j;
    for (i = 0; i < k; i++) {
      var limpa = limpos(dados[i]);
      r.push(new Array(k).fill(null));
      n.push(new Array(k).fill(0));
      r[i][i] = varia(limpa) ? 1 : null;
      n[i][i] = limpa.length;
    }
    for (i = 0; i < k - 1; i++) {
      for (j = i + 1; j < k; j++) {
        var res = f(dados[i], dados[j]);
        res.a = colunas[i];
        res.b = colunas[j];
        pares.push(res);
        r[i][j] = r[j][i] = res.r;
        n[i][j] = n[j][i] = res.n;
      }
    }
    var ajustados = benjaminiHochberg(pares.map(function (q) { return q.p; }));
    pares.forEach(function (q, t) { q.p_ajustado = ajustados[t]; });
    return {
      metodo: metodo || "pearson", colunas: colunas.slice(), linhas: linhas.length, pares: pares, r: r, n: n,
      testes: ajustados.filter(function (p) { return p !== null; }).length
    };
  }

  /* Correlações de um alvo com as demais variáveis, da mais forte para a mais fraca em valor absoluto. */
  function ordenar(linhas, alvo, colunas, metodo) {
    var f = funcaoDoMetodo(metodo), y = colunaDe(linhas, alvo), itens = [];
    colunas.forEach(function (c) {
      if (c === alvo) return;
      var res = f(colunaDe(linhas, c), y);
      res.coluna = c;
      itens.push(res);
    });
    var ajustados = benjaminiHochberg(itens.map(function (q) { return q.p; }));
    itens.forEach(function (q, t) {
      q.p_ajustado = ajustados[t];
      q.ordem = t;
    });
    itens.sort(function (a, b) {
      if (a.r === null || b.r === null) return (a.r === null ? 1 : 0) - (b.r === null ? 1 : 0) || a.ordem - b.ordem;
      return Math.abs(b.r) - Math.abs(a.r) || a.ordem - b.ordem;
    });
    itens.forEach(function (q) { delete q.ordem; });
    return {
      alvo: alvo, metodo: metodo || "pearson", itens: itens,
      testes: ajustados.filter(function (p) { return p !== null; }).length
    };
  }

  /* Linhas em que todas as colunas existem: os valores por coluna e os índices das linhas usadas. */
  function linhasCompletas(linhas, colunas) {
    var dados = colunas.map(function () { return []; }), indices = [];
    for (var i = 0; i < linhas.length; i++) {
      var valores = [], completa = linhas[i] != null;
      for (var j = 0; j < colunas.length && completa; j++) {
        var v = numero(linhas[i][colunas[j]]);
        if (v === null) completa = false;
        else valores.push(v);
      }
      if (!completa) continue;
      indices.push(i);
      for (j = 0; j < colunas.length; j++) dados[j].push(valores[j]);
    }
    return { dados: dados, indices: indices, n: indices.length };
  }

  /* Fator de inflação da variância: 1 / (1 − R²) da regressão de cada coluna nas outras. */
  function vif(linhas, colunas) {
    var c = linhasCompletas(linhas, colunas), out = { n: c.n, colunas: colunas.slice(), vif: {}, sem_variacao: [], colineares: [], motivo: null };
    var usadas = [];
    colunas.forEach(function (nome, j) {
      out.vif[nome] = null;
      if (varia(c.dados[j])) usadas.push(j);
      else out.sem_variacao.push(nome);
    });
    if (c.n < usadas.length + 2 || usadas.length < 2) {
      out.motivo = c.n < usadas.length + 2 ? "amostra_insuficiente" : "colunas_insuficientes";
      return out;
    }
    usadas.forEach(function (j) {
      var outras = usadas.filter(function (t) { return t !== j; }).map(function (t) { return c.dados[t]; });
      var res = residuo(c.dados[j], baseOrtonormal(outras));
      var fracao = produto(res, res) / somaQuadrados(c.dados[j], media(c.dados[j]));   // 1 − R²
      out.vif[colunas[j]] = fracao < 1e-12 ? Infinity : 1 / fracao;
      if (out.vif[colunas[j]] > 10) out.colineares.push(colunas[j]);
    });
    return out;
  }

  /* --------------------------------------------------------------- comparação entre grupos -- */

  /* Separa os valores numéricos de uma coluna pelas categorias de outra. Sem categoria ou sem valor, a linha sai. */
  function agrupar(linhas, colunaValor, colunaGrupo) {
    var grupos = {};
    linhas.forEach(function (l) {
      if (l == null) return;
      var v = numero(l[colunaValor]), g = l[colunaGrupo];
      g = g == null ? "" : String(g).trim();
      if (v === null || g === "") return;
      if (!Object.prototype.hasOwnProperty.call(grupos, g)) grupos[g] = [];
      grupos[g].push(v);
    });
    return grupos;
  }

  /* Kruskal-Wallis com correção de empates. grupos = { nome: [valores] }. */
  function kruskalWallis(grupos) {
    var usados = [], excluidos = [], todos = [];
    Object.keys(grupos).forEach(function (nome) {
      var v = limpos(grupos[nome]);
      if (v.length < 2) excluidos.push({ nome: nome, n: v.length });
      else usados.push({ nome: nome, valores: v });
    });
    usados.forEach(function (g) { g.valores.forEach(function (v) { todos.push(v); }); });
    var n = todos.length;
    var out = {
      n: n, h: null, gl: null, p: null, epsilon2: null, excluidos: excluidos, motivo: null,
      grupos: usados.map(function (g) { return { nome: g.nome, n: g.valores.length, mediana: resumo(g.valores).mediana }; })
    };
    if (usados.length < 2) {
      out.motivo = "grupos_insuficientes";
      return out;
    }
    if (!varia(todos)) {
      out.motivo = "sem_variacao";
      return out;
    }
    var r = postos(todos), pos = 0, h = 0;
    usados.forEach(function (g) {
      var s = 0;
      for (var i = 0; i < g.valores.length; i++) s += r[pos + i];
      pos += g.valores.length;
      h += s * s / g.valores.length;
    });
    h = 12 / (n * (n + 1)) * h - 3 * (n + 1);
    var correcao = 0;
    empates(todos).forEach(function (t) { correcao += t * t * t - t; });
    h /= 1 - correcao / (n * n * n - n);
    out.h = h;
    out.gl = usados.length - 1;
    out.p = quiQuadradoCauda(h, out.gl);
    out.epsilon2 = h / (n - 1);
    return out;
  }

  /* ---------------------------------------------------------------- componentes principais -- */

  /* PCA da matriz de correlação (variáveis padronizadas), só com as linhas completas. */
  function pca(linhas, colunas) {
    var usadas = colunas.slice(), descartadas = [], c;
    for (;;) {    // tira as colunas sem variação até a lista estabilizar
      c = linhasCompletas(linhas, usadas);
      var constantes = usadas.filter(function (nome, j) { return !varia(c.dados[j]); });
      if (!constantes.length || !c.n) break;
      constantes.forEach(function (nome) { descartadas.push({ coluna: nome, motivo: "sem_variacao" }); });
      usadas = usadas.filter(function (nome) { return constantes.indexOf(nome) < 0; });
    }
    var p = usadas.length, n = c.n;
    var out = {
      n: n, colunas: usadas, descartadas: descartadas, indices: c.indices, autovalores: null, variancia: null,
      acumulada: null, cargas: null, escores: null, medias: null, desvios: null, motivo: null
    };
    if (p < 2) {
      out.motivo = "colunas_insuficientes";
      return out;
    }
    if (n <= p) {
      out.motivo = "amostra_insuficiente";
      return out;
    }
    var medias = c.dados.map(media);
    var desvios = c.dados.map(function (v, j) { return Math.sqrt(somaQuadrados(v, medias[j]) / (n - 1)); });
    var Z = c.dados.map(function (v, j) { return v.map(function (x) { return (x - medias[j]) / desvios[j]; }); });
    var R = [], i, j;
    for (i = 0; i < p; i++) {
      R.push(new Array(p));
      for (j = 0; j < p; j++) R[i][j] = i === j ? 1 : (j < i ? R[j][i] : produto(Z[i], Z[j]) / (n - 1));
    }
    var eig = jacobi(R), ordem = [];
    for (i = 0; i < p; i++) ordem.push(i);
    ordem.sort(function (a, b) { return eig.valores[b] - eig.valores[a]; });
    var total = 0;
    out.autovalores = ordem.map(function (k) { return Math.max(0, eig.valores[k]); });
    out.autovalores.forEach(function (v) { total += v; });
    out.variancia = out.autovalores.map(function (v) { return v / total; });
    var acumulado = 0;
    out.acumulada = out.variancia.map(function (v) { acumulado += v; return acumulado; });
    out.cargas = ordem.map(function (k) {
      var carga = [], maior = 0;
      for (var t = 0; t < p; t++) {
        carga.push(eig.vetores[t][k]);
        if (Math.abs(carga[t]) > Math.abs(maior)) maior = carga[t];
      }
      return maior < 0 ? carga.map(function (v) { return -v; }) : carga;   // a maior carga em valor absoluto fica positiva
    });
    out.escores = [];
    for (i = 0; i < n; i++) {
      var linha = [];
      for (var comp = 0; comp < p; comp++) {
        var s = 0;
        for (j = 0; j < p; j++) s += Z[j][i] * out.cargas[comp][j];
        linha.push(s);
      }
      out.escores.push(linha);
    }
    out.medias = medias;
    out.desvios = desvios;
    return out;
  }

  /* -------------------------------------------------------------------- estatística espacial -- */

  /* [lat, lon] em graus, ou null se faltar coordenada. Aceita [lat, lon], {lat, lon} e {latitude, longitude}. */
  function ponto(p) {
    if (p == null) return null;
    var lat = numero(Array.isArray(p) ? p[0] : (p.lat !== undefined ? p.lat : p.latitude));
    var lon = numero(Array.isArray(p) ? p[1] : (p.lon !== undefined ? p.lon : p.longitude));
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return [lat, lon];
  }

  /* Distância pelo círculo máximo (haversine), em km. */
  function distanciaKm(a, b) {
    var p = ponto(a), q = ponto(b);
    if (!p || !q) return null;
    var la1 = p[0] * RAD, la2 = q[0] * RAD, dla = la2 - la1, dlo = (q[1] - p[1]) * RAD;
    var h = Math.sin(dla / 2) * Math.sin(dla / 2) + Math.cos(la1) * Math.cos(la2) * Math.sin(dlo / 2) * Math.sin(dlo / 2);
    return 2 * RAIO_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* Valores e pontos em que os dois existem. */
  function comPonto(valores, pontos) {
    if (valores.length !== pontos.length) throw new Error("valores e pontos precisam ter o mesmo tamanho");
    var v = [], p = [], indices = [];
    for (var i = 0; i < valores.length; i++) {
      var x = numero(valores[i]), q = ponto(pontos[i]);
      if (x === null || !q) continue;
      v.push(x);
      p.push(q);
      indices.push(i);
    }
    return { valores: v, pontos: p, indices: indices };
  }

  /* I de Moran global com os k vizinhos mais próximos, pesos padronizados por linha (Cliff e Ord, 1981). */
  function moran(valores, pontos, op) {
    op = op || {};
    var d = comPonto(valores, pontos), n = d.valores.length, k = Math.min(op.k || 5, n - 1);
    var permutacoes = op.permutacoes === undefined ? 999 : op.permutacoes, semente = op.semente === undefined ? 1 : op.semente;
    var out = {
      n: n, k: k, i: null, esperado: null, variancia: null, z: null, p_normal: null, p_permutacao: null,
      permutacoes: permutacoes, semente: semente, motivo: null
    };
    if (n < N_MORAN) {
      out.motivo = "amostra_insuficiente";
      return out;
    }
    if (!varia(d.valores)) {
      out.motivo = "sem_variacao";
      return out;
    }
    var viz = new Int32Array(n * k), i, j, t;
    for (i = 0; i < n; i++) {     // os k mais próximos; no empate de distância, o de menor índice
      var outros = [];
      for (j = 0; j < n; j++) if (j !== i) outros.push([distanciaKm(d.pontos[i], d.pontos[j]), j]);
      outros.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      for (t = 0; t < k; t++) viz[i * k + t] = outros[t][1];
    }
    var m = media(d.valores), z = d.valores.map(function (v) { return v - m; }), s2 = produto(z, z);
    function indice(zz) {
      var s = 0;
      for (var a = 0; a < n; a++) {
        var sv = 0;
        for (var b = 0; b < k; b++) sv += zz[viz[a * k + b]];
        s += zz[a] * sv;
      }
      return s / (k * s2);       // com pesos padronizados por linha, a soma dos pesos é n
    }
    // momentos sob aleatorização: S0 = n; S1 e S2 saem da matriz de pesos
    var w = 1 / k, entra = new Float64Array(n), mutuos = 0;
    var conjunto = [];
    for (i = 0; i < n; i++) {
      conjunto.push({});
      for (t = 0; t < k; t++) {
        conjunto[i][viz[i * k + t]] = true;
        entra[viz[i * k + t]] += w;
      }
    }
    for (i = 0; i < n; i++) for (t = 0; t < k; t++) if (conjunto[viz[i * k + t]][i]) mutuos++;   // pares ordenados recíprocos
    var s0 = n, s1 = 0.5 * (mutuos * 4 * w * w + (n * k - mutuos) * 2 * w * w), s2w = 0;
    for (i = 0; i < n; i++) s2w += (1 + entra[i]) * (1 + entra[i]);
    var z4 = 0;
    for (i = 0; i < n; i++) z4 += z[i] * z[i] * z[i] * z[i];
    var b2 = n * z4 / (s2 * s2), esperado = -1 / (n - 1);
    var variancia = (n * ((n * n - 3 * n + 3) * s1 - n * s2w + 3 * s0 * s0) - b2 * ((n * n - n) * s1 - 2 * n * s2w + 6 * s0 * s0)) /
      ((n - 1) * (n - 2) * (n - 3) * s0 * s0) - esperado * esperado;
    out.i = indice(z);
    out.esperado = esperado;
    out.variancia = variancia;
    out.z = (out.i - esperado) / Math.sqrt(variancia);
    out.p_normal = normalBilateral(out.z);
    if (permutacoes > 0) {       // p bilateral: quantas permutações se afastam do esperado tanto quanto o observado
      var rnd = aleatorio(semente), afastamento = Math.abs(out.i - esperado) - 1e-12, conta = 0, zp = new Float64Array(n);
      for (var r = 0; r < permutacoes; r++) {
        var perm = embaralhar(n, rnd);
        for (i = 0; i < n; i++) zp[i] = z[perm[i]];
        if (Math.abs(indice(zp) - esperado) >= afastamento) conta++;
      }
      out.p_permutacao = (conta + 1) / (permutacoes + 1);
    }
    return out;
  }

  /* Semivariograma empírico de Matheron, em classes de distância até a metade da maior distância. */
  function variograma(valores, pontos, op) {
    op = op || {};
    var d = comPonto(valores, pontos), n = d.valores.length, classes = op.classes || 8;
    var out = { n: n, classes: classes, max_km: null, variancia: null, lags: [], modelo: null, motivo: null };
    if (n < 2) {
      out.motivo = "amostra_insuficiente";
      return out;
    }
    var dist = [], maior = 0, i, j;
    for (i = 0; i < n - 1; i++) {
      for (j = i + 1; j < n; j++) {
        var km = distanciaKm(d.pontos[i], d.pontos[j]);
        dist.push([km, i, j]);
        if (km > maior) maior = km;
      }
    }
    if (!(maior > 0)) {
      out.motivo = "sem_distancia";
      return out;
    }
    var maxKm = op.max_km || maior / 2, largura = maxKm / classes;
    var somaH = new Float64Array(classes), somaG = new Float64Array(classes), conta = new Int32Array(classes);
    dist.forEach(function (q) {
      if (!(q[0] < maxKm)) return;
      var c = Math.floor(q[0] / largura), dif = d.valores[q[1]] - d.valores[q[2]];
      somaH[c] += q[0];
      somaG[c] += dif * dif;
      conta[c]++;
    });
    for (i = 0; i < classes; i++) {
      if (!conta[i]) continue;
      out.lags.push({ h: somaH[i] / conta[i], gama: somaG[i] / (2 * conta[i]), pares: conta[i], poucos_pares: conta[i] < PARES_MINIMOS });
    }
    var m = media(d.valores);
    out.max_km = maxKm;
    out.variancia = somaQuadrados(d.valores, m) / (n - 1);
    return out;
  }

  /* Célula de lado fixo (km) que contém o ponto: a mesma conta de ferramentas/preparar_metatreino.py. */
  function celula(lat, lon, ladoKm) {
    if (!(ladoKm > 0)) throw new Error("lado do bloco inválido: " + ladoKm);
    var passoLat = ladoKm / KM_POR_GRAU, i = Math.floor(lat / passoLat), centro = (i + 0.5) * passoLat;
    var passoLon = ladoKm / (KM_POR_GRAU * Math.max(Math.cos(centro * (Math.PI / 180)), 0.01));
    return "c:" + i + ":" + Math.floor(lon / passoLon);
  }

  /* A célula de cada ponto (null onde falta coordenada). */
  function blocos(pontos, ladoKm) {
    return pontos.map(function (p) {
      var q = ponto(p);
      return q ? celula(q[0], q[1], ladoKm) : null;
    });
  }

  /* --------------------------------------------------------------------------- em palavras -- */

  function fmt(v, casas) { return v.toFixed(casas).replace(".", ","); }

  function fmtP(p) { return p < 0.001 ? "< 0,001" : "= " + fmt(p, 3); }

  /* Força da associação pelas faixas de Cohen (1988): 0,1, 0,3 e 0,5. */
  function forca(r) {
    var a = Math.abs(r);
    return a < 0.1 ? "desprezível" : a < 0.3 ? "fraca" : a < 0.5 ? "moderada" : "forte";
  }

  var NOMES = { pearson: "r de Pearson", spearman: "ρ de Spearman", kendall: "τ-b de Kendall", parcial: "r parcial" };

  /* Uma correlação em uma frase, sempre com o n e com o aviso de que associação não é causa. */
  function descrever(res) {
    var nome = NOMES[res.metodo] || "correlação";
    if (res.motivo === "amostra_insuficiente") {
      return "Sem correlação: há " + res.n + " " + (res.n === 1 ? "par completo" : "pares completos") +
        " e são necessários pelo menos " + (N_MINIMO + (res.controles || 0)) + ". " + AVISO_CAUSA;
    }
    if (res.motivo === "sem_variacao") return "Sem correlação: uma das variáveis não varia nas " + res.n + " amostras. " + AVISO_CAUSA;
    if (res.motivo) return "Sem correlação: as variáveis de controle explicam uma à outra (colinearidade). " + AVISO_CAUSA;
    var partes = ["n = " + res.n];
    if (res.ic95) partes.unshift("IC 95%: " + fmt(res.ic95[0], 2) + " a " + fmt(res.ic95[1], 2));
    if (res.p !== null) partes.push("p " + fmtP(res.p));
    if (res.p_ajustado !== undefined && res.p_ajustado !== null) partes.push("p ajustado " + fmtP(res.p_ajustado));
    var pUsado = res.p_ajustado !== undefined && res.p_ajustado !== null ? res.p_ajustado : res.p;
    var texto = nome + " = " + fmt(res.r, 2) + " (" + partes.join("; ") + "): associação " +
      (forca(res.r) === "desprezível" ? "desprezível" : (res.r > 0 ? "positiva " : "negativa ") + forca(res.r));
    // sem significância (α = 0,05), a força vista na amostra não autoriza afirmar que a associação existe
    texto += pUsado !== null && pUsado >= ALFA ? " na amostra, sem significância estatística (p ≥ 0,05)." : ".";
    if (res.amostra_pequena) texto += " Amostra pequena: interprete com cautela.";
    return texto + " " + AVISO_CAUSA;
  }

  return {
    AVISO_CAUSA: AVISO_CAUSA, N_MINIMO: N_MINIMO, N_PEQUENO: N_PEQUENO, ALFA: ALFA, RAIO_KM: RAIO_KM,
    numero: numero, limpos: limpos, media: media, varia: varia, quantil: quantil, resumo: resumo, postos: postos,
    aleatorio: aleatorio, embaralhar: embaralhar,
    lnGama: lnGama, betaInc: betaInc, gamaP: gamaP, gamaQ: gamaQ, normalCDF: normalCDF, normalInv: normalInv,
    normalBilateral: normalBilateral, tCDF: tCDF, tBilateral: tBilateral, quiQuadradoCDF: quiQuadradoCDF,
    quiQuadradoCauda: quiQuadradoCauda,
    cholesky: cholesky, resolverCholesky: resolverCholesky, jacobi: jacobi,
    pearson: pearson, spearman: spearman, kendall: kendall, parcial: parcial, benjaminiHochberg: benjaminiHochberg,
    matriz: matriz, ordenar: ordenar, linhasCompletas: linhasCompletas, vif: vif,
    agrupar: agrupar, kruskalWallis: kruskalWallis, pca: pca,
    ponto: ponto, distanciaKm: distanciaKm, moran: moran, variograma: variograma, celula: celula, blocos: blocos,
    forca: forca, descrever: descrever
  };
});
