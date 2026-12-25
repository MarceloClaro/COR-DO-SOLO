/*
 * GeoMaker Solo – mapa dos biomas do Brasil (IBGE, 1:5.000.000) sem internet.
 *
 * Desenha os mesmos polígonos usados para detectar o bioma: em SVG na tela e em
 * vetor no PDF do laudo, com os pontos de coleta por cima.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoMapa = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CORES_BIOMA = { "Amazônia": "#2e7d32", "Cerrado": "#d4a017", "Caatinga": "#c2703d",
    "Mata Atlântica": "#0e7490", "Pampa": "#9e9d24", "Pantanal": "#5c6bc0" };
  var PALETA = ["#b3261e", "#1d4ed8", "#6d28d9", "#0f766e", "#c2410c", "#be185d", "#4d7c0f", "#1e293b", "#a16207", "#0369a1"];
  var LON = [-74.5, -34], LAT = [-34, 5.5];
  var KX = Math.cos(-14.25 * Math.PI / 180);  // escala da longitude na latitude média do Brasil
  var biomas = null, simplesTela = null, simplesPDF = null;

  function iniciar(dados) {
    biomas = dados.biomas;
    simplesTela = simplificarTudo(0.04, 0);
    simplesPDF = simplificarTudo(0.12, 0.35);
  }

  // Douglas–Peucker: menos vértices com o mesmo contorno visual
  function distPonto(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    if (dx === 0 && dy === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
    var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function simplificar(anel, tol) {
    if (anel.length < 5) return anel.slice();
    var manter = new Uint8Array(anel.length), pilha = [[0, anel.length - 1]];
    manter[0] = manter[anel.length - 1] = 1;
    while (pilha.length) {
      var s = pilha.pop(), i0 = s[0], i1 = s[1], dmax = 0, imax = -1;
      for (var i = i0 + 1; i < i1; i++) {
        var d = distPonto(anel[i], anel[i0], anel[i1]);
        if (d > dmax) { dmax = d; imax = i; }
      }
      if (dmax > tol) { manter[imax] = 1; pilha.push([i0, imax], [imax, i1]); }
    }
    return anel.filter(function (_, i) { return manter[i]; });
  }
  function tamanho(anel) {
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    anel.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    return Math.hypot(x1 - x0, y1 - y0);
  }
  /* {bioma: [anel, ...]} já simplificado; descarta ilhas menores que `minimo` graus */
  function simplificarTudo(tol, minimo) {
    var out = {};
    Object.keys(biomas).forEach(function (nome) {
      out[nome] = [];
      biomas[nome].forEach(function (pol) {
        pol.forEach(function (anel) {
          if (tamanho(anel) < minimo) return;
          var s = simplificar(anel, tol);
          if (s.length >= 4) out[nome].push(s);
        });
      });
    });
    return out;
  }

  // projeção equiretangular com a longitude encurtada pela latitude média
  function largura() { return (LON[1] - LON[0]) * KX; }
  function altura() { return LAT[1] - LAT[0]; }
  function projetar(lon, lat) { return [(lon - LON[0]) * KX, LAT[1] - lat]; }
  function valido(p) {
    return p && typeof p.lat === "number" && typeof p.lon === "number" && isFinite(p.lat) && isFinite(p.lon);
  }

  function hexParaRGB(h) {
    var n = parseInt(h.slice(1), 16);
    return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
  }
  function clarear(c, f) { return c.map(function (x) { return x + (1 - x) * f; }); }
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* Cor estável para cada classe do SiBCS nos mapas de pontos. */
  function corDaClasse(codigo, todos) {
    var i = todos ? todos.indexOf(codigo) : -1;
    if (i < 0) { i = 0; for (var k = 0; k < codigo.length; k++) i = (i * 31 + codigo.charCodeAt(k)) % 997; }
    return PALETA[i % PALETA.length];
  }

  /*
   * pontos: [{lat, lon, cor, rotulo}]; opcoes: {titulo, legenda (true), classes: [{codigo, nome, cor}]}
   * Devolve HTML: <figure> com o SVG e a legenda.
   */
  function svg(pontos, opcoes) {
    opcoes = opcoes || {};
    var w = largura(), h = altura(), partes = [];
    var desc = opcoes.titulo || "Mapa dos biomas do Brasil (IBGE)";
    partes.push('<svg class="mapa" viewBox="0 0 ' + w.toFixed(2) + " " + h.toFixed(2) + '" role="img" aria-label="' + esc(desc) + '">');
    Object.keys(simplesTela).forEach(function (nome) {
      var d = simplesTela[nome].map(function (anel) {
        return "M" + anel.map(function (p) { var q = projetar(p[0], p[1]); return q[0].toFixed(2) + " " + q[1].toFixed(2); }).join("L") + "Z";
      }).join("");
      partes.push('<path class="bioma" fill-rule="evenodd" d="' + d + '" fill="' + (CORES_BIOMA[nome] || "#888") + '"><title>' + esc(nome) + "</title></path>");
    });
    var r = Math.max(0.35, Math.min(0.75, 6 / Math.sqrt(Math.max(1, pontos.length) + 9)));
    pontos.filter(valido).forEach(function (p) {
      var q = projetar(p.lon, p.lat);
      partes.push('<circle class="ponto" cx="' + q[0].toFixed(3) + '" cy="' + q[1].toFixed(3) + '" r="' + r.toFixed(2) + '" fill="' +
        esc(p.cor || "#b3261e") + '"><title>' + esc(p.rotulo || "") + " (" + p.lat.toFixed(4) + ", " + p.lon.toFixed(4) + ")</title></circle>");
    });
    partes.push("</svg>");
    var leg = "";
    if (opcoes.legenda !== false) {
      leg = '<div class="legenda-mapa">' + Object.keys(CORES_BIOMA).map(function (n) {
        return '<span><i style="background:' + CORES_BIOMA[n] + '"></i>' + esc(n) + "</span>";
      }).join("") + (opcoes.classes || []).map(function (c) {
        return '<span><i class="redondo" style="background:' + esc(c.cor) + '"></i>' + esc(c.codigo) + (c.nome ? " – " + esc(c.nome) : "") + "</span>";
      }).join("") + "</div>";
    }
    return '<figure class="figura-mapa">' + partes.join("") + leg + "</figure>";
  }

  /*
   * Desenha o mapa no PDF (GeoPDF), dentro da caixa (x, y, w, h) em pontos, com os pontos de coleta.
   * pontos: [{lat, lon, cor: [r,g,b] | "#hex", rotulo}]. Devolve a caixa usada.
   */
  function desenharPDF(doc, x, y, w, h, pontos, opcoes) {
    opcoes = opcoes || {};
    var esc_ = Math.min(w / largura(), h / altura()), lw = largura() * esc_, lh = altura() * esc_;
    var ox = x + (w - lw) / 2, oy = y;
    var p2 = function (lon, lat) { var q = projetar(lon, lat); return [ox + q[0] * esc_, oy + q[1] * esc_]; };
    doc.retangulo(ox, oy, lw, lh, { preencher: [0.93, 0.96, 0.98], contorno: [0.75, 0.78, 0.8], espessura: 0.5 });
    Object.keys(simplesPDF).forEach(function (nome) {
      var aneis = simplesPDF[nome].map(function (anel) { return anel.map(function (p) { return p2(p[0], p[1]); }); });
      doc.caminho(aneis, { preencher: clarear(hexParaRGB(CORES_BIOMA[nome] || "#888888"), 0.45), contorno: [1, 1, 1], espessura: 0.3 });
    });
    // grade de latitude e longitude a cada 10°
    for (var lon = -70; lon <= -40; lon += 10) {
      var a = p2(lon, LAT[0]);
      doc.texto(a[0], oy + lh + 8, Math.abs(lon) + "° W", { tam: 7, cor: [0.4, 0.4, 0.4], alinhar: "centro" });
    }
    for (var lat = 0; lat >= -30; lat -= 10) {
      var b = p2(LON[0], lat);
      doc.texto(ox - 2, b[1] + 2, (lat === 0 ? "0°" : Math.abs(lat) + "° S"), { tam: 7, cor: [0.4, 0.4, 0.4], alinhar: "direita" });
    }
    var raio = opcoes.raio || (pontos.length > 20 ? 2.2 : 3.4);
    pontos.filter(valido).forEach(function (p) {
      var q = p2(p.lon, p.lat), cor = typeof p.cor === "string" ? hexParaRGB(p.cor) : (p.cor || [0.7, 0.1, 0.1]);
      doc.circulo(q[0], q[1], raio + 1.2, { preencher: [1, 1, 1] });
      doc.circulo(q[0], q[1], raio, { preencher: cor });
      if (!p.rotulo || opcoes.rotulos === false) return;
      // o nome vai à direita do ponto; se passar da moldura, à esquerda
      var cabe = q[0] + raio + 3 + doc.largura(p.rotulo, 7, true) <= ox + lw;
      doc.texto(cabe ? q[0] + raio + 3 : q[0] - raio - 3, q[1] + 2.5, p.rotulo, { tam: 7, negrito: true, cor: [0.1, 0.1, 0.1], alinhar: cabe ? "esquerda" : "direita" });
    });
    return { x: ox, y: oy, largura: lw, altura: lh, ptPorGrau: esc_ };  // pontos por grau de latitude
  }

  /* Legenda dos biomas no PDF; devolve a altura usada. */
  function legendaPDF(doc, x, y, larguraMax) {
    var cx = x, cy = y;
    Object.keys(CORES_BIOMA).forEach(function (n) {
      var w = 12 + doc.largura(n, 7.5) + 12;
      if (cx + w > x + larguraMax) { cx = x; cy += 12; }
      doc.retangulo(cx, cy - 6.5, 8, 8, { preencher: clarear(hexParaRGB(CORES_BIOMA[n]), 0.45) });
      doc.texto(cx + 11, cy, n, { tam: 7.5 });
      cx += w;
    });
    return cy - y + 12;
  }

  return { CORES_BIOMA: CORES_BIOMA, PALETA: PALETA, iniciar: iniciar, svg: svg, desenharPDF: desenharPDF,
    legendaPDF: legendaPDF, corDaClasse: corDaClasse, hexParaRGB: hexParaRGB, projetar: projetar, simplificar: simplificar };
});
