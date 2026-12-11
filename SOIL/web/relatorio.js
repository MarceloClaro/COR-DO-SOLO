/*
 * GeoMaker Solo – laudo completo e relatório de validação (PDF, texto e Markdown).
 *
 * O laudo reúne tudo o que o app calcula para uma amostra: identificação e
 * proveniência, mapa do ponto nos biomas do IBGE, cor Munsell, classe provável do
 * SiBCS, incerteza por Monte Carlo com índices estatísticos, análise de
 * sensibilidade, composição provável, aptidão de 22 culturas e a correção do solo
 * (calagem, gessagem, NPK e micronutrientes). O relatório de validação documenta o
 * desempenho do app num lote com classificação de referência.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) {
    module.exports = fabrica(require("./motor.js"), require("./pesquisa.js"), require("./mapa.js"), require("./pdf.js"));
  } else raiz.GeoRelatorio = fabrica(raiz.GeoMotor, raiz.GeoPesquisa, raiz.GeoMapa, raiz.GeoPDF);
})(typeof self !== "undefined" ? self : this, function (Motor, P, Mapa, GeoPDF) {
  "use strict";

  var MARCA = [0.604, 0.247, 0.078], TINTA = [0.13, 0.11, 0.1], CINZA = [0.42, 0.4, 0.38], CLARO = [0.96, 0.94, 0.91];
  var VERDE = [0.12, 0.54, 0.3], AMBAR = [0.75, 0.5, 0.05], VERMELHO = [0.7, 0.15, 0.12];
  var ROT_HORIZONTE = { A: "A (superficial)", B: "B (subsuperficial)" };
  var ROT_TEXTURA = { arenosa: "arenosa", media: "média", argilosa: "argilosa", muito_argilosa: "muito argilosa" };
  var COR_NIVEL = { Alta: VERDE, "Média": AMBAR, Baixa: [0.8, 0.45, 0.1], Inapta: VERMELHO };
  var COR_CONFIANCA = { alta: VERDE, moderada: AMBAR, baixa: VERMELHO };
  var REFERENCIAS = [
    "Embrapa. Sistema Brasileiro de Classificação de Solos (SiBCS). 5ª ed. Brasília: Embrapa, 2018.",
    "Santos, R. D. et al. Manual de descrição e coleta de solo no campo. 7ª ed. Viçosa: SBCS, 2015.",
    "IBGE. Biomas e sistema costeiro-marinho do Brasil, escala 1:5.000.000. Rio de Janeiro: IBGE, 2019.",
    "Munsell Color. Munsell Soil Color Charts; dados de renotação Munsell (colour-science).",
    "Torrent, J. et al. Quantitative relationships between soil color and hematite content. Soil Science, 136, 1983.",
    "Sharma, G.; Wu, W.; Dalal, E. The CIEDE2000 color-difference formula. Color Research & Application, 30, 2005.",
    "Wilson, E. B. Probable inference, the law of succession, and statistical inference. JASA, 22, 1927.",
    "Cohen, J. A coefficient of agreement for nominal scales. Educational and Psychological Measurement, 20, 1960.",
    "Sousa, D. M. G.; Lobato, E. Cerrado: correção do solo e adubação. 2ª ed. Brasília: Embrapa, 2004.",
    "Raij, B. van et al. Recomendações de adubação e calagem para o Estado de São Paulo (Boletim 100). IAC, 1997."
  ];

  // ------------------------------------------------------------ formatos --
  function fmt(x, casas) {
    if (x === null || x === undefined || (typeof x === "number" && !isFinite(x))) return "—";
    casas = casas === undefined ? 1 : casas;
    return Number(x).toFixed(casas).replace(".", ",").replace(/^-(0(,0+)?)$/, "$1");
  }
  function pct(x, casas) { return x === null || x === undefined ? "—" : fmt(100 * x, casas || 0) + "%"; }
  function ic(par, casas) { return par && par[0] !== null ? pct(par[0], casas) + "–" + pct(par[1], casas) : "—"; }
  function munsell(n) { return n ? Motor.formatarMunsell(n) : "—"; }
  function dataLocal(iso) {
    var d = new Date(iso), z = function (n) { return ("0" + n).slice(-2); };
    return z(d.getDate()) + "/" + z(d.getMonth() + 1) + "/" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes());
  }
  function dataUTC(iso) { return new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC"; }
  function rgb255(c) { return c.map(function (v) { return v / 255; }); }
  function nivelKappa(k) {
    if (k === null || k === undefined) return "—";
    return k < 0 ? "pior que o acaso" : k <= 0.2 ? "leve" : k <= 0.4 ? "razoável" : k <= 0.6 ? "moderada" : k <= 0.8 ? "substancial" : "quase perfeita";
  }
  function semAcento(s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, ""); }

  /* Nome de arquivo seguro: laudo_P01-Bw_2026-12-11_1030.pdf */
  function nomeArquivo(tipo, amostra, iso, ext) {
    var d = new Date(iso || Date.now()), z = function (n) { return ("0" + n).slice(-2); };
    var quando = d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "_" + z(d.getHours()) + z(d.getMinutes());
    var id = semAcento(amostra || "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return [tipo, id, quando].filter(Boolean).join("_") + "." + ext;
  }

  // ------------------------------------------------------- diagramação --
  function Diagramacao(doc, cabecalho) {
    var M = 40, W = doc.L - 2 * M, TOPO = 62, BASE = doc.A - 44;
    var self = { M: M, W: W, y: TOPO, secao: 0 };

    function nova() {
      doc.pagina();
      doc.retangulo(0, 0, doc.L, 6, { preencher: MARCA });
      doc.texto(M, 26, cabecalho.esquerda, { tam: 8, negrito: true, cor: MARCA });
      doc.texto(doc.L - M, 26, cabecalho.direita, { tam: 8, cor: CINZA, alinhar: "direita" });
      doc.linha(M, 33, doc.L - M, 33, { cor: [0.85, 0.82, 0.78], espessura: 0.5 });
      self.y = TOPO;
    }
    self.nova = nova;
    self.garantir = function (h) { if (self.y + h > BASE) nova(); };
    self.espaco = function (h) { self.y += h; };

    self.titulo = function (s, reserva) {
      self.garantir(Math.max(60, reserva || 0));
      self.y += 8;
      self.secao++;
      doc.retangulo(M, self.y, 4, 15, { preencher: MARCA });
      doc.texto(M + 10, self.y + 12, self.secao + ". " + s, { tam: 12.5, negrito: true, cor: TINTA });
      self.y += 24;
    };
    self.subtitulo = function (s) {
      self.garantir(34);
      self.y += 4;
      doc.texto(M, self.y + 10, s, { tam: 10, negrito: true, cor: MARCA });
      self.y += 16;
    };
    self.paragrafo = function (s, o) {
      o = o || {};
      var tam = o.tam || 9, lh = tam * 1.38, recuo = o.recuo || 0, marcador = o.marcador;
      var linhas = doc.quebrar(s, W - recuo - (marcador ? 10 : 0), tam, o.negrito);
      linhas.forEach(function (l, i) {
        self.garantir(lh);
        if (marcador && i === 0) doc.texto(M + recuo, self.y + tam, marcador, { tam: tam, cor: o.cor || TINTA });
        doc.texto(M + recuo + (marcador ? 10 : 0), self.y + tam, l, { tam: tam, negrito: o.negrito, cor: o.cor || TINTA });
        self.y += lh;
      });
      self.y += o.depois === undefined ? 3 : o.depois;
    };
    self.itens = function (lista, o) {
      lista.forEach(function (t) { self.paragrafo(t, Object.assign({ marcador: "•", depois: 1 }, o || {})); });
      self.y += 2;
    };

    /* colunas: [{t: título, w: fração da largura, a: 'e'|'c'|'d'}]; células: texto ou
       {t, negrito, cor, fundo: [r,g,b], barra: 0..1, corBarra} */
    self.tabela = function (colunas, linhas, o) {
      o = o || {};
      var tam = o.tam || 8.5, lh = tam * 1.3, pad = 3.5;
      var ws = colunas.map(function (c) { return c.w * W; });
      function celula(c) { return c !== null && typeof c === "object" ? c : { t: c === null || c === undefined ? "" : String(c) }; }
      function cabecalhoTabela() {
        var hs = colunas.map(function (c, i) { return doc.quebrar(c.t, ws[i] - 2 * pad, tam, true); });
        var h = Math.max.apply(null, hs.map(function (l) { return l.length; })) * lh + 2 * pad;
        self.garantir(h + lh + 2 * pad);
        var x = M;
        doc.retangulo(M, self.y, W, h, { preencher: [0.27, 0.2, 0.16] });
        hs.forEach(function (ls, i) {
          ls.forEach(function (l, j) {
            var a = colunas[i].a, tx = a === "d" ? x + ws[i] - pad : a === "c" ? x + ws[i] / 2 : x + pad;
            doc.texto(tx, self.y + pad + tam + j * lh - 1, l, { tam: tam, negrito: true, cor: [1, 1, 1], alinhar: a === "d" ? "direita" : a === "c" ? "centro" : "esquerda" });
          });
          x += ws[i];
        });
        self.y += h;
      }
      if (o.cabecalho !== false) cabecalhoTabela();
      linhas.forEach(function (linha, n) {
        var cs = linha.map(celula);
        var textos = cs.map(function (c, i) { return c.barra !== undefined ? [c.t || ""] : doc.quebrar(c.t, ws[i] - 2 * pad, tam, c.negrito); });
        var h = Math.max.apply(null, textos.map(function (l) { return l.length; })) * lh + 2 * pad;
        if (self.y + h > BASE) { nova(); if (o.cabecalho !== false) cabecalhoTabela(); }
        if (o.zebra !== false && n % 2 === 1) doc.retangulo(M, self.y, W, h, { preencher: CLARO });
        var x = M;
        cs.forEach(function (c, i) {
          if (c.fundo) doc.retangulo(x + 1, self.y + 1, ws[i] - 2, h - 2, { preencher: c.fundo });
          if (c.barra !== undefined) {
            var bw = Math.max(0, Math.min(1, c.barra)) * (ws[i] - 2 * pad - 34);
            doc.retangulo(x + pad, self.y + pad + 1, ws[i] - 2 * pad - 34, lh - 2, { preencher: [0.9, 0.87, 0.83] });
            doc.retangulo(x + pad, self.y + pad + 1, Math.max(0.5, bw), lh - 2, { preencher: c.corBarra || MARCA });
            doc.texto(x + ws[i] - pad, self.y + pad + tam - 1, c.t || "", { tam: tam, negrito: c.negrito, cor: c.cor || TINTA, alinhar: "direita" });
          } else {
            textos[i].forEach(function (l, j) {
              var a = colunas[i].a, tx = a === "d" ? x + ws[i] - pad : a === "c" ? x + ws[i] / 2 : x + pad;
              doc.texto(tx, self.y + pad + tam + j * lh - 1, l, { tam: tam, negrito: c.negrito, cor: c.cor || TINTA,
                alinhar: a === "d" ? "direita" : a === "c" ? "centro" : "esquerda" });
            });
          }
          x += ws[i];
        });
        doc.linha(M, self.y + h, M + W, self.y + h, { cor: [0.86, 0.83, 0.79], espessura: 0.4 });
        self.y += h;
      });
      self.y += o.depois === undefined ? 8 : o.depois;
    };
    /* Pares rótulo → valor */
    self.pares = function (lista, o) {
      o = o || {};
      self.tabela([{ t: "", w: o.w1 || 0.32 }, { t: "", w: 1 - (o.w1 || 0.32) }],
        lista.filter(function (p) { return p; }).map(function (p) { return [{ t: p[0], negrito: true }, p[1]]; }),
        { cabecalho: false, tam: o.tam || 8.8, depois: o.depois });
    };
    self.rodapes = function (texto) {
      var n = doc.numeroDePaginas();
      for (var i = 0; i < n; i++) {
        doc.irParaPagina(i);
        doc.linha(M, doc.A - 34, doc.L - M, doc.A - 34, { cor: [0.85, 0.82, 0.78], espessura: 0.5 });
        doc.texto(M, doc.A - 22, texto, { tam: 7, cor: CINZA });
        doc.texto(doc.L - M, doc.A - 22, "Página " + (i + 1) + " de " + n, { tam: 7.5, negrito: true, cor: CINZA, alinhar: "direita" });
      }
    };
    nova();
    return self;
  }

  // ------------------------------------------------ desenhos do laudo --
  function amostraDeCor(doc, x, y, rotulo, m) {
    doc.retangulo(x, y, 52, 36, { preencher: rgb255(m.rgb), contorno: [0.7, 0.67, 0.63], espessura: 0.5 });
    doc.texto(x + 60, y + 14, munsell(m.notacao), { tam: 10.5, negrito: true });
    doc.texto(x + 60, y + 27, rotulo, { tam: 8, cor: CINZA });
  }

  /* Triângulo textural com os limites de argila usados pelo app (15, 35 e 60%) e o ponto estimado. */
  function trianguloTextural(doc, x, y, lado, comp) {
    var h = lado * Math.sqrt(3) / 2, topo = [x + lado / 2, y], esq = [x, y + h], dir = [x + lado, y + h];
    function ponto(argila, silte, areia) {
      var s = argila + silte + areia;
      return [(argila * topo[0] + areia * esq[0] + silte * dir[0]) / s, (argila * topo[1] + areia * esq[1] + silte * dir[1]) / s];
    }
    doc.caminho([[topo, esq, dir]], { preencher: [0.98, 0.96, 0.92], contorno: [0.45, 0.4, 0.36], espessura: 0.8 });
    [[15, "arenosa / média"], [35, "média / argilosa"], [60, "argilosa / muito argilosa"]].forEach(function (l) {
      var a = ponto(l[0], 0, 100 - l[0]), b = ponto(l[0], 100 - l[0], 0);
      doc.linha(a[0], a[1], b[0], b[1], { cor: [0.6, 0.55, 0.5], espessura: 0.5, tracejado: [2, 2] });
      doc.texto(b[0] + 4, b[1] + 3, l[0] + "% argila", { tam: 6.5, cor: CINZA });
    });
    doc.texto(topo[0], topo[1] - 4, "Argila 100%", { tam: 7, negrito: true, alinhar: "centro" });
    doc.texto(esq[0], esq[1] + 11, "Areia 100%", { tam: 7, negrito: true, alinhar: "centro" });
    doc.texto(dir[0], dir[1] + 11, "Silte 100%", { tam: 7, negrito: true, alinhar: "centro" });
    var ar = comp.argila, si = comp.silte.est, ae = Math.max(0, 100 - ar.est - si);
    var p1 = ponto(ar.min, si, Math.max(0, 100 - ar.min - si)), p2 = ponto(ar.max, si, Math.max(0, 100 - ar.max - si));
    doc.linha(p1[0], p1[1], p2[0], p2[1], { cor: MARCA, espessura: 2.2 });
    var p = ponto(ar.est, si, ae);
    doc.circulo(p[0], p[1], 4.5, { preencher: [1, 1, 1] });
    doc.circulo(p[0], p[1], 3.2, { preencher: MARCA });
    return h + 16;
  }

  function barraGranulometrica(doc, x, y, w, comp) {
    var ar = comp.argila.est, si = comp.silte.est, ae = Math.max(0, 100 - ar - si), t = ar + si + ae;
    var partes = [["Argila", ar, [0.55, 0.23, 0.11], [1, 1, 1]], ["Silte", si, [0.65, 0.48, 0.32], [1, 1, 1]], ["Areia", ae, [0.79, 0.64, 0.15], TINTA]];
    var cx = x;
    partes.forEach(function (p) {
      var pw = w * p[1] / t;
      doc.retangulo(cx, y, pw, 20, { preencher: p[2] });
      if (pw > 46) doc.texto(cx + pw / 2, y + 13.5, p[0] + " " + fmt(p[1], 0) + "%", { tam: 8, negrito: true, cor: p[3], alinhar: "centro" });
      cx += pw;
    });
  }

  function recomendacoes(res, analise, prnt) {
    return res.culturas.map(function (c) {
      return { apt: c, rec: Motor.recomendar(res, c.nome, analise, prnt, 20) };
    });
  }

  function infoAnalise(a) {
    a = a || {};
    var itens = [["pH (água)", a.ph], ["V%", a.v_pct], ["CTC (T)", a.ctc_t], ["Argila (%)", a.argila], ["m%", a.m_pct]]
      .filter(function (x) { return x[1] !== null && x[1] !== undefined && x[1] !== ""; });
    return itens.map(function (x) { return x[0] + " " + fmt(P.numero(x[1]), 1); }).join(" · ");
  }

  // ----------------------------------------------------------- laudo PDF --
  /*
   * ctx: {res, cultura, analise, prnt, amostra, observacao, data (ISO), sha256, precisao_gps_m,
   *       sensibilidade (GeoPesquisa.sensibilidade), foto: {jpeg, largura, altura}, app (autor.json)}
   */
  function laudoPDF(ctx) {
    var res = ctx.res, e = res.entrada, app = ctx.app || {}, ix = P.indices(res), inc = res.incerteza;
    var top = res.classes[0], dom = res.grupos[0], cp = res.composicao, q = res.quimica;
    var data = ctx.data || new Date().toISOString(), prnt = P.numero(ctx.prnt) || 80, analise = ctx.analise || {};
    var cultura = ctx.cultura || res.culturas[0].nome, rec = Motor.recomendar(res, cultura, analise, prnt, 20);
    var amostra = ctx.amostra || "sem identificação";
    var doc = GeoPDF.documento({ titulo: "Laudo de triagem de solo – " + amostra, autor: app.autor, data: data,
      assunto: "Classe provável (SiBCS): " + top.nome + " (" + top.codigo + ")", criador: (app.app || "GeoMaker Solo") + " " + (app.versao || "") });
    var d = Diagramacao(doc, { esquerda: (app.app || "GeoMaker Solo") + " · Laudo de triagem de solo", direita: "Amostra: " + amostra + " · " + dataLocal(data) });
    var M = d.M, W = d.W;

    // capa: título, destaque da classe, foto e cores
    doc.texto(M, d.y + 18, "Laudo de triagem de solo", { tam: 20, negrito: true, cor: TINTA });
    doc.texto(M, d.y + 34, "Classificação provável pelos critérios do SiBCS (Embrapa, 5ª ed.) a partir de foto, local e dados de campo", { tam: 8.5, cor: CINZA });
    d.y += 46;
    var caixaH = 74;
    doc.retangulo(M, d.y, W, caixaH, { preencher: [0.98, 0.95, 0.91], contorno: [0.85, 0.75, 0.66], espessura: 0.8 });
    doc.texto(M + 12, d.y + 16, "CLASSE MAIS PROVÁVEL (SiBCS, 2º nível)", { tam: 7.5, negrito: true, cor: MARCA });
    doc.texto(M + 12, d.y + 38, top.nome + " (" + top.codigo + ")", { tam: 17, negrito: true });
    var conf = res.confianca;
    doc.texto(M + 12, d.y + 56, "Probabilidade " + pct(top.prob) + " · confiança " + conf +
      (inc ? " · estabilidade " + pct(inc.estabilidade) + " (IC 95%: " + ic(ix.ic95_estabilidade) + ")" : ""), { tam: 9.5 });
    doc.texto(M + 12, d.y + 68, "Amostra " + amostra + " · " + (res.bioma.nome ? "bioma " + res.bioma.nome : "fora dos biomas do IBGE") +
      " · " + dataLocal(data), { tam: 8, cor: CINZA });
    doc.circulo(M + W - 22, d.y + 22, 8, { preencher: COR_CONFIANCA[conf] || CINZA });
    d.y += caixaH + 14;

    var yFoto = d.y, altFoto = 0;
    if (ctx.foto && ctx.foto.jpeg) {
      var fw = ctx.foto.largura, fh = ctx.foto.altura, esc_ = Math.min(170 / fw, 190 / fh), w = fw * esc_, h = fh * esc_;
      doc.imagemJPEG(ctx.foto.jpeg, M, yFoto, w, h);
      doc.retangulo(M, yFoto, w, h, { contorno: [0.7, 0.67, 0.63], espessura: 0.6 });
      var aw = w * Math.sqrt(e.area), ah = h * Math.sqrt(e.area);
      doc.retangulo(M + (w - w * e.area) / 2, yFoto + (h - h * e.area) / 2, w * e.area, h * e.area, { contorno: [1, 1, 1], espessura: 1 });
      void aw; void ah;
      doc.texto(M, yFoto + h + 10, "Foto da amostra (retângulo: " + pct(e.area) + " central analisada)", { tam: 7, cor: CINZA });
      altFoto = h + 16;
    }
    var xc = M + (altFoto ? 190 : 0), yc = yFoto;
    doc.texto(xc, yc + 8, "Cor Munsell", { tam: 10, negrito: true, cor: MARCA });
    var medRot = e.umidade === "umido" ? "úmida (medida)" : "seca (medida)";
    amostraDeCor(doc, xc, yc + 16, medRot, dom.medida);
    amostraDeCor(doc, xc, yc + 58, e.umidade === "umido" ? "seca (estimada)" : "úmida (estimada)", e.umidade === "umido" ? dom.seca : dom.umida);
    doc.texto(xc, yc + 112, "Cores da foto (k-means em CIELAB)", { tam: 8, negrito: true });
    var bx = xc, bw = M + W - xc;
    res.grupos.forEach(function (g) {
      doc.retangulo(bx, yc + 118, bw * g.prop, 18, { preencher: rgb255(g.rgb) });
      bx += bw * g.prop;
    });
    doc.texto(xc, yc + 148, res.grupos.map(function (g) { return pct(g.prop) + " " + munsell(g.medida.notacao); }).join(" · "), { tam: 7.5, cor: CINZA });
    d.y = Math.max(yFoto + altFoto, yc + 156) + 6;

    // 1. identificação
    d.titulo("Identificação e proveniência");
    var b = res.bioma;
    d.pares([
      ["Amostra", amostra],
      ctx.observacao ? ["Observações de campo", ctx.observacao] : null,
      ["Data e hora", dataLocal(data) + " (" + dataUTC(data) + ")"],
      ["Coordenadas (WGS 84)", e.lat !== null ? fmt(e.lat, 5) + ", " + fmt(e.lon, 5) : "não informadas"],
      ["Precisão do GPS", ctx.precisao_gps_m !== null && ctx.precisao_gps_m !== undefined ? "± " + fmt(ctx.precisao_gps_m, 0) + " m" : "não informada (coordenada digitada)"],
      ["Bioma (IBGE)", b.nome ? b.nome + (b.dentro ? "" : " (ponto a " + fmt(b.distancia_km, 0) + " km do limite)") : "não identificado"],
      ["Estado da amostra", e.umidade === "umido" ? "úmida" : "seca"],
      ["Textura ao tato", ROT_TEXTURA[e.textura] || "não informada"],
      ["Horizonte e profundidade", (ROT_HORIZONTE[e.horizonte] || "não informado") + (e.profundidade_cm !== null && e.profundidade_cm !== undefined ? " · " + fmt(e.profundidade_cm, 0) + " cm" : "")],
      ["Correção de cor", e.balanco_branco ? "sim, pelo papel branco da foto" : "não (sem referência de branco)"],
      ["Imagem analisada", pct(e.area) + " central · " + res.pixels.validos + " de " + res.pixels.total + " pixels válidos (" + pct(ix.pixels_validos) + ")"],
      ["Modelo TensorFlow treinado", e.modelo_treinado ? "sim (combinado ao motor de regras)" : "não (motor de regras)"],
      ["SHA-256 da foto", ctx.sha256 || "—"],
      ["Versão", (app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · motor " + res.versao_motor]
    ]);

    // 2. mapa
    d.titulo("Mapa de localização", 380);
    if (e.lat !== null && e.lon !== null) {
      d.garantir(330);
      var caixa = Mapa.desenharPDF(doc, M, d.y, W, 300, [{ lat: e.lat, lon: e.lon, cor: [0.75, 0.08, 0.08], rotulo: amostra }]);
      d.y += caixa.altura + 16;
      d.y += Mapa.legendaPDF(doc, M, d.y, W);
      d.paragrafo("Biomas do Brasil (IBGE, 1:5.000.000). Ponto em " + fmt(e.lat, 5) + ", " + fmt(e.lon, 5) + (b.nome ? ", bioma " + b.nome : "") +
        ". A frequência das classes de solo em cada bioma entra na classificação.", { tam: 8, cor: CINZA });
    } else d.paragrafo("Coordenadas não informadas: o mapa e o bioma não puderam ser usados. A classificação usou só a imagem e os dados de campo.");

    // 3. cor
    d.titulo("Cor Munsell");
    var cores = [["Medida (" + (e.umidade === "umido" ? "úmida" : "seca") + ")", dom.medida], ["Úmida" + (e.umidade === "umido" ? "" : " (estimada)"), dom.umida], ["Seca" + (e.umidade === "seco" ? "" : " (estimada)"), dom.seca]];
    d.tabela([{ t: "Cor", w: 0.3 }, { t: "Notação Munsell", w: 0.22 }, { t: "Matiz · valor · croma", w: 0.28 }, { t: "Amostra", w: 0.2, a: "c" }],
      cores.map(function (c) {
        return [c[0], { t: munsell(c[1].notacao), negrito: true }, fmt(c[1].h, 1) + " · " + fmt(c[1].v, 1) + " · " + fmt(c[1].c, 1), { t: "", fundo: rgb255(c[1].rgb) }];
      }));
    d.tabela([{ t: "Grupo de cor", w: 0.18 }, { t: "Área", w: 0.14, a: "d" }, { t: "Munsell medida", w: 0.2 }, { t: "Munsell úmida", w: 0.2 }, { t: "L* a* b*", w: 0.28 }],
      res.grupos.map(function (g, i) {
        return [{ t: (i + 1) + "", fundo: rgb255(g.rgb), cor: g.lab[0] < 50 ? [1, 1, 1] : TINTA }, pct(g.prop), munsell(g.medida.notacao), munsell(g.umida.notacao),
          fmt(g.lab[0], 1) + " · " + fmt(g.lab[1], 1) + " · " + fmt(g.lab[2], 1)];
      }));
    d.pares([
      ["Índice de avermelhamento", fmt(res.indice_avermelhamento.valor, 1) + " – " + res.indice_avermelhamento.interpretacao],
      ["Matéria orgânica pela cor", res.materia_organica_cor],
      ["Mosqueados", res.mosqueado ? "sim: cores variegadas (favorece Plintossolos e Gleissolos)" : "não detectados"],
      ["ΔE2000 cor medida × ficha", fmt(ix.delta_e2000_ficha, 2) + " (diferença perceptual até a ficha Munsell mais próxima; < 3 é muito boa)"]
    ]);

    // 4. classificação
    d.titulo("Classificação provável (SiBCS)");
    d.tabela([{ t: "Classe", w: 0.5 }, { t: "Código", w: 0.12, a: "c" }, { t: "Probabilidade", w: 0.38 }],
      res.classes.slice(0, 6).map(function (c, i) {
        return [{ t: c.nome, negrito: i === 0 }, c.codigo, { t: pct(c.prob, 1), barra: c.prob / res.classes[0].prob, negrito: i === 0 }];
      }));
    res.classes.slice(0, 3).forEach(function (c) {
      d.subtitulo(c.nome + " – por quê");
      d.itens(c.motivos);
    });
    d.paragrafo("Confiança " + conf + ": regra do app – alta exige probabilidade ≥ 50% e vantagem ≥ 20 pontos sobre a 2ª classe; " +
      "estabilidade de Monte Carlo abaixo de 50% rebaixa para baixa e abaixo de 80% rebaixa alta para moderada.", { tam: 8, cor: CINZA });

    // 5. estatística
    d.titulo("Incerteza e índices estatísticos (Monte Carlo)");
    if (inc) {
      d.paragrafo("A cor medida recebeu " + inc.n + " vezes um erro aleatório típico de câmera de celular (Monte Carlo com " + inc.n +
        " simulações, semente " + inc.semente + ", σ = " + fmt(inc.sigma_lab, 1) + " unidade CIELAB por canal) e a classificação foi refeita em cada uma.", { tam: 9 });
      var mu = inc.munsell_umida;
      d.pares([
        ["Estabilidade da classe", pct(inc.estabilidade, 1) + " das simulações mantêm " + top.codigo + " em 1º lugar (IC 95% de Wilson: " + ic(ix.ic95_estabilidade, 1) + ")"],
        ["Probabilidade da classe", pct(top.prob, 1) + " (intervalo de 90% nas simulações: " + ic(inc.prob_intervalo, 1) + ")"],
        ["Cor úmida (faixa de 90%)", "matiz " + fmt(mu.h[0], 1) + "–" + fmt(mu.h[1], 1) + " · valor " + fmt(mu.v[0], 1) + "–" + fmt(mu.v[1], 1) + " · croma " + fmt(mu.c[0], 1) + "–" + fmt(mu.c[1], 1)],
        ["Margem entre 1ª e 2ª classe", fmt(100 * ix.margem, 1) + " pontos percentuais"],
        ["Entropia normalizada", fmt(ix.entropia, 3) + " (0 = uma só classe possível; 1 = todas igualmente prováveis)"],
        ["Número efetivo de classes", fmt(ix.classes_efetivas, 2)]
      ]);
      d.subtitulo("Classe vencedora nas simulações");
      d.tabela([{ t: "Classe", w: 0.5 }, { t: "Código", w: 0.12, a: "c" }, { t: "Frequência", w: 0.38 }],
        ix.frequencia.slice(0, 6).map(function (f) { return [f.nome, f.codigo, { t: pct(f.freq, 1), barra: f.freq }]; }));
    } else d.paragrafo("Simulação de Monte Carlo desligada nesta análise.");

    // 6. sensibilidade
    if (ctx.sensibilidade) {
      var s = ctx.sensibilidade;
      d.titulo("Sensibilidade da classificação");
      d.paragrafo("A classificação foi refeita mudando uma entrada por vez (textura ao tato e número de cores agrupadas). " +
        "Concordância com " + top.codigo + ": " + pct(s.concordancia) + " dos cenários.", { tam: 9 });
      d.tabela([{ t: "Cenário", w: 0.34 }, { t: "Classe mais provável", w: 0.4 }, { t: "Prob.", w: 0.12, a: "d" }, { t: "Igual?", w: 0.14, a: "c" }],
        s.cenarios.map(function (c) {
          return [c.cenario, c.nome + " (" + c.codigo + ")", pct(c.prob), { t: c.igual ? "sim" : "não", negrito: true, cor: c.igual ? VERDE : VERMELHO }];
        }));
    }

    // 7. composição
    d.titulo("Composição provável do solo");
    d.garantir(210);
    barraGranulometrica(doc, M, d.y, W, cp);
    d.y += 30;
    var yTri = d.y;
    var altTri = trianguloTextural(doc, M + 18, yTri + 12, 150, cp);
    var xt = M + 200, wt = W - 200, yt = yTri;
    [["Argila", fmt(cp.argila.est, 0) + "% (faixa " + fmt(cp.argila.min, 0) + "–" + fmt(cp.argila.max, 0) + "%)"],
      ["Silte", fmt(cp.silte.est, 0) + "% (faixa " + fmt(cp.silte.min, 0) + "–" + fmt(cp.silte.max, 0) + "%)"],
      ["Areia", fmt(cp.areia.est, 0) + "% (faixa " + fmt(cp.areia.min, 0) + "–" + fmt(cp.areia.max, 0) + "%)"],
      ["Grupo textural", cp.grupo_textural],
      ["Matéria orgânica", fmt(cp.mo.min, 1) + "–" + fmt(cp.mo.max, 1) + "%"],
      ["pH em água", fmt(q.ph.min, 1) + "–" + fmt(q.ph.max, 1)],
      ["Saturação por bases (V%)", fmt(q.v_pct.min, 0) + "–" + fmt(q.v_pct.max, 0) + "% (estimada " + fmt(q.v_pct.est, 0) + "%)"],
      ["CTC (T)", fmt(q.ctc_t.min, 1) + "–" + fmt(q.ctc_t.max, 1) + " cmolc/dm³"],
      ["Saturação por alumínio (m%)", fmt(q.m_pct.min, 0) + "–" + fmt(q.m_pct.max, 0) + "%"]].forEach(function (p) {
      doc.texto(xt, yt + 10, p[0], { tam: 8.5, negrito: true });
      doc.texto(xt + wt * 0.48, yt + 10, p[1], { tam: 8.5 });
      doc.linha(xt, yt + 15, xt + wt, yt + 15, { cor: [0.88, 0.85, 0.81], espessura: 0.4 });
      yt += 17;
    });
    d.y = Math.max(yTri + altTri + 12, yt) + 6;
    d.paragrafo("Faixas típicas das classes mais prováveis (média ponderada pela probabilidade), não medições" +
      (e.textura ? "; a argila segue a textura ao tato informada" : "") + ". Confirme com análise de laboratório.", { tam: 8, cor: CINZA });

    // 8. aptidão
    d.titulo("Aptidão agrícola (" + res.culturas.length + " culturas)");
    d.paragrafo("Aptidão final = a menor entre a aptidão do solo (" + top.nome + ") e a do clima do bioma" + (b.nome ? " " + b.nome : "") + ".", { tam: 8.5, cor: CINZA });
    d.tabela([{ t: "Cultura", w: 0.2 }, { t: "Solo", w: 0.1, a: "c" }, { t: "Clima", w: 0.1, a: "c" }, { t: "Final", w: 0.1, a: "c" }, { t: "Restrições", w: 0.5 }],
      res.culturas.map(function (c) {
        return [{ t: c.nome, negrito: c.nome === cultura }, c.solo, c.clima || "—", { t: c.final, negrito: true, cor: COR_NIVEL[c.final] }, c.motivos.join("; ") || "—"];
      }), { tam: 7.8 });

    // 9. correção
    d.titulo("Correção do solo para " + cultura);
    var cal = rec.calagem;
    d.pares([
      ["Calagem", cal.dose_t_ha > 0 ? fmt(cal.dose_t_ha, 1) + " t/ha de calcário" + (cal.faixa_t_ha ? " (faixa provável " + fmt(cal.faixa_t_ha[0], 1) + "–" + fmt(cal.faixa_t_ha[1], 1) + " t/ha)" : "") : "não necessária"],
      ["Como aplicar", cal.texto],
      ["Método", cal.formula + " – saturação por bases"],
      ["Valores usados", "V1 = " + fmt(cal.v1, 0) + "% · V2 = " + cal.v2 + "% · T = " + fmt(cal.ctc_t, 1) + " cmolc/dm³ · PRNT = " + fmt(cal.prnt, 0) + "% · profundidade " + cal.profundidade_cm + " cm"],
      ["Origem dos dados", cal.origem + (infoAnalise(analise) ? " (" + infoAnalise(analise) + ")" : "")],
      ["Gessagem", rec.gessagem ? rec.gessagem.texto : "não indicada (sem sinal de subsolo ácido com alumínio para esta cultura)"],
      ["pH ideal", fmt(rec.ph_ideal[0], 1) + "–" + fmt(rec.ph_ideal[1], 1)],
      ["N (kg/ha)", String(rec.npk.N)],
      ["P₂O₅ (kg/ha)", String(rec.npk.P2O5)],
      ["K₂O (kg/ha)", String(rec.npk.K2O)],
      ["Micronutrientes", rec.micronutrientes.join(", ")],
      ["Observação", rec.observacao]
    ]);
    d.subtitulo("Manejo recomendado");
    d.itens(rec.manejo);

    d.titulo("Correção para as demais culturas aptas");
    var aptas = recomendacoes(res, analise, prnt).filter(function (x) { return x.apt.final === "Alta" || x.apt.final === "Média"; });
    if (aptas.length) {
      d.tabela([{ t: "Cultura", w: 0.22 }, { t: "Aptidão", w: 0.11, a: "c" }, { t: "Calcário (t/ha)", w: 0.14, a: "d" }, { t: "Gesso (t/ha)", w: 0.12, a: "d" },
        { t: "N (kg/ha)", w: 0.14, a: "c" }, { t: "P₂O₅ (kg/ha)", w: 0.14, a: "c" }, { t: "K₂O (kg/ha)", w: 0.13, a: "c" }],
      aptas.map(function (x) {
        return [{ t: x.apt.nome, negrito: x.apt.nome === cultura }, { t: x.apt.final, cor: COR_NIVEL[x.apt.final] }, fmt(x.rec.calagem.dose_t_ha, 1),
          x.rec.gessagem ? fmt(x.rec.gessagem.dose_t_ha, 1) : "—", String(x.rec.npk.N), String(x.rec.npk.P2O5), String(x.rec.npk.K2O)];
      }), { tam: 7.8 });
    } else d.paragrafo("Nenhuma cultura com aptidão alta ou média para esta classe e este bioma.");

    if (res.alertas.length) {
      d.titulo("Alertas");
      d.itens(res.alertas, { cor: VERMELHO });
    }

    d.titulo("Limites desta triagem");
    d.paragrafo("É uma triagem por imagem. Profundidade, estrutura, mineralogia, contato lítico e atividade da argila não aparecem numa foto; por isso classes como " +
      "Neossolo Litólico, Cambissolo e Vertissolo pedem confirmação no campo. A classificação definitiva exige a descrição do perfil e a análise de laboratório. " +
      "As doses de corretivos e adubos servem para planejamento: a recomendação final segue a análise química do solo e o boletim de recomendação do seu estado.", { tam: 8.8 });
    d.titulo("Referências", 60 + REFERENCIAS.length * 12);
    d.itens(REFERENCIAS, { tam: 8 });
    d.garantir(60);
    d.y += 6;
    doc.linha(M, d.y, M + W, d.y, { cor: [0.85, 0.82, 0.78] });
    d.y += 4;
    d.paragrafo((app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · " + (app.autor || "") + " · ORCID " + (app.orcid || "") +
      " · WhatsApp " + (app.whatsapp || "") + " · " + (app.site || ""), { tam: 8, negrito: true });
    d.paragrafo("Projeto independente, sem vínculo com a Embrapa. Laudo gerado no aparelho, sem internet.", { tam: 7.5, cor: CINZA });

    d.rodapes((app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · motor " + res.versao_motor + " · triagem por imagem: não substitui a análise de laboratório");
    return doc.bytes();
  }

  // --------------------------------------------------- laudo em texto --
  function laudoTexto(ctx) {
    var res = ctx.res, e = res.entrada, app = ctx.app || {}, ix = P.indices(res), inc = res.incerteza;
    var dom = res.grupos[0], cp = res.composicao, q = res.quimica, prnt = P.numero(ctx.prnt) || 80;
    var cultura = ctx.cultura || res.culturas[0].nome, rec = Motor.recomendar(res, cultura, ctx.analise || {}, prnt, 20), L = [];
    L.push("*Laudo de triagem de solo – " + (app.app || "GeoMaker Solo") + "*");
    L.push("Amostra: " + (ctx.amostra || "sem identificação") + (ctx.observacao ? " · " + ctx.observacao : ""));
    L.push("Data: " + dataLocal(ctx.data || new Date().toISOString()));
    L.push("Local: " + (e.lat !== null ? fmt(e.lat, 5) + ", " + fmt(e.lon, 5) : "não informado") +
      (ctx.precisao_gps_m !== null && ctx.precisao_gps_m !== undefined ? " (GPS ±" + fmt(ctx.precisao_gps_m, 0) + " m)" : "") +
      " · Bioma: " + (res.bioma.nome || "não identificado") + " (IBGE)");
    L.push("Amostra " + (e.umidade === "umido" ? "úmida" : "seca") + " · textura " + (ROT_TEXTURA[e.textura] || "não informada") +
      " · horizonte " + (ROT_HORIZONTE[e.horizonte] || "não informado") + (e.profundidade_cm !== null && e.profundidade_cm !== undefined ? " · " + fmt(e.profundidade_cm, 0) + " cm" : ""));
    L.push("", "*Cor Munsell*");
    L.push("Predominante: " + munsell(dom.medida.notacao) + " (" + pct(dom.prop) + " da área) · úmida " + munsell(dom.umida.notacao) + " · seca " + munsell(dom.seca.notacao));
    L.push("Índice de avermelhamento " + fmt(res.indice_avermelhamento.valor, 1) + " – " + res.indice_avermelhamento.interpretacao);
    L.push("", "*Classe provável (SiBCS)*");
    res.classes.slice(0, 3).forEach(function (c, i) { L.push((i + 1) + ". " + c.nome + " (" + c.codigo + ") – " + pct(c.prob)); });
    L.push("Confiança: " + res.confianca);
    if (inc) {
      L.push("Monte Carlo (" + inc.n + " simulações): estabilidade " + pct(inc.estabilidade, 1) + " (IC 95% " + ic(ix.ic95_estabilidade, 1) +
        "); probabilidade " + ic(inc.prob_intervalo) + "; entropia " + fmt(ix.entropia, 2));
    }
    if (ctx.sensibilidade) L.push("Sensibilidade: mesma classe em " + pct(ctx.sensibilidade.concordancia) + " dos cenários (textura e nº de cores)");
    L.push("", "*Composição provável*");
    L.push("Argila ~" + fmt(cp.argila.est, 0) + "% (" + fmt(cp.argila.min, 0) + "–" + fmt(cp.argila.max, 0) + "%) · silte ~" + fmt(cp.silte.est, 0) +
      "% · areia ~" + fmt(cp.areia.est, 0) + "% · grupo " + cp.grupo_textural);
    L.push("MO " + fmt(cp.mo.min, 1) + "–" + fmt(cp.mo.max, 1) + "% · pH " + fmt(q.ph.min, 1) + "–" + fmt(q.ph.max, 1) + " · V% ~" + fmt(q.v_pct.est, 0) +
      " · CTC ~" + fmt(q.ctc_t.est, 1) + " · m% ~" + fmt(q.m_pct.est, 0));
    L.push("", "*Culturas mais aptas:* " + res.culturas.slice(0, 6).map(function (c) { return c.nome + " (" + c.final + ")"; }).join(", "));
    L.push("", "*Correção para " + rec.cultura + "*");
    L.push("Calagem: " + rec.calagem.texto);
    if (rec.gessagem) L.push("Gessagem: " + rec.gessagem.texto);
    L.push("NPK (kg/ha): N " + rec.npk.N + " · P2O5 " + rec.npk.P2O5 + " · K2O " + rec.npk.K2O);
    L.push("Micronutrientes: " + rec.micronutrientes.join(", "));
    if (res.alertas.length) L.push("", "*Alertas*").concat(res.alertas.forEach(function (a) { L.push("- " + a); }));
    L.push("", "Triagem por imagem: não substitui a descrição de campo nem a análise de laboratório.");
    L.push((app.app || "GeoMaker Solo") + " · " + (app.autor || "") + " · ORCID " + (app.orcid || "") + " · WhatsApp " + (app.whatsapp || ""));
    return L.join("\n");
  }

  // ---------------------------------------------- relatório de validação --
  /* ctx: {metricas (GeoPesquisa.avaliar), registros, erros: [[arquivo, mensagem]], data, app} */
  function validacaoPDF(ctx) {
    var met = ctx.metricas, regs = ctx.registros || [], app = ctx.app || {}, data = ctx.data || new Date().toISOString();
    var doc = GeoPDF.documento({ titulo: "Relatório de validação – " + (app.app || "GeoMaker Solo"), autor: app.autor, data: data,
      assunto: "Validação contra a classificação de referência", criador: (app.app || "GeoMaker Solo") + " " + (app.versao || "") });
    var d = Diagramacao(doc, { esquerda: (app.app || "GeoMaker Solo") + " · Relatório de validação", direita: dataLocal(data) });
    var M = d.M, W = d.W, c = met.classificacao;
    doc.texto(M, d.y + 18, "Relatório de validação", { tam: 20, negrito: true });
    doc.texto(M, d.y + 34, "Desempenho do app contra a classificação de referência (descrição de campo e laboratório) e a carta Munsell", { tam: 8.5, cor: CINZA });
    d.y += 46;

    d.titulo("Resumo do lote");
    var motor = regs.length ? regs[0].motor_versao : Motor.VERSAO_MOTOR;
    var nsim = regs.length && regs[0].n_simulacoes !== undefined ? regs[0].n_simulacoes : null;
    d.pares([
      ["Amostras processadas", String(met.n_amostras)],
      ["Com classe de referência", c ? String(c.n) : "0"],
      ["Fotos não processadas", String((ctx.erros || []).length)],
      ["Data", dataLocal(data) + " (" + dataUTC(data) + ")"],
      ["Versão", (app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · motor " + motor + (nsim ? " · Monte Carlo com " + nsim + " simulações por amostra" : "")]
    ]);

    if (c) {
      d.titulo("Classificação (SiBCS, 2º nível)");
      d.pares([
        ["Acurácia top-1", pct(c.acuracia_top1, 1) + " (IC 95% de Wilson: " + ic(c.ic95_top1, 1) + ")"],
        ["Acurácia top-3", pct(c.acuracia_top3, 1) + " (IC 95% de Wilson: " + ic(c.ic95_top3, 1) + ")"],
        ["Kappa de Cohen", fmt(c.kappa, 3) + " – concordância " + nivelKappa(c.kappa) + " (Landis e Koch, 1977)"],
        ["Estabilidade média (Monte Carlo)", "acertos " + pct(c.estabilidade_media_acertos, 1) + " · erros " + pct(c.estabilidade_media_erros, 1)]
      ]);
      d.subtitulo("Matriz de confusão (linhas = referência; colunas = app)");
      var rot = c.rotulos, wl = Math.min(0.12, 0.8 / rot.length);
      d.tabela([{ t: "ref. \\ app", w: 1 - wl * rot.length }].concat(rot.map(function (r) { return { t: r, w: wl, a: "c" }; })),
        rot.map(function (r) {
          return [{ t: r, negrito: true }].concat(rot.map(function (p) {
            var v = c.matriz[r][p];
            return { t: String(v), negrito: r === p && v > 0, fundo: v ? (r === p ? [0.82, 0.93, 0.84] : [0.98, 0.86, 0.83]) : null };
          }));
        }), { tam: rot.length > 10 ? 7 : 8.5, zebra: false });
      d.subtitulo("Por classe");
      var D = Motor.dados();
      d.tabela([{ t: "Classe", w: 0.12 }, { t: "Nome", w: 0.36 }, { t: "n (ref.)", w: 0.11, a: "d" }, { t: "Precisão", w: 0.14, a: "d" },
        { t: "Revocação", w: 0.14, a: "d" }, { t: "F1", w: 0.13, a: "d" }],
      rot.map(function (r) {
        var pc = c.por_classe[r];
        return [{ t: r, negrito: true }, D && D.classes[r] ? D.classes[r].nome : r, String(pc.n_ref), pct(pc.precisao, 1), pct(pc.revocacao, 1), fmt(pc.f1, 2)];
      }));
    } else {
      d.titulo("Classificação (SiBCS, 2º nível)");
      d.paragrafo("Nenhuma amostra com classe_ref na planilha: só os resultados foram registrados. Preencha classe_ref (código do SiBCS, como LV, PVA, RQ) para medir a acurácia.");
    }

    Object.keys(met.cor || {}).forEach(function (estado) {
      var m = met.cor[estado];
      d.titulo("Cor Munsell (" + (estado === "umida" ? "úmida" : "seca") + ") × carta");
      d.pares([
        ["Amostras com referência", String(m.n)],
        ["Acerto da página de matiz", pct(m.acerto_pagina_matiz, 1)],
        ["Erro médio", "matiz " + fmt(m.erro_matiz_paginas_medio, 2) + " página(s) de 2,5 · valor " + fmt(m.erro_valor_medio, 2) + " · croma " + fmt(m.erro_croma_medio, 2)],
        ["ΔE2000 (cor medida × ficha)", "média " + fmt(m.delta_e2000_medio, 2) + " · mediana " + fmt(m.delta_e2000_mediano, 2)]
      ]);
    });

    var comCoord = regs.filter(function (r) { return r.latitude !== null && r.latitude !== undefined && r.longitude !== null && r.longitude !== undefined; });
    if (comCoord.length) {
      d.titulo("Mapa das amostras", 370);
      var codigos = [];
      comCoord.forEach(function (r) { if (codigos.indexOf(r.classe_1) < 0) codigos.push(r.classe_1); });
      d.garantir(330);
      var caixa = Mapa.desenharPDF(doc, M, d.y, W, 290, comCoord.map(function (r) {
        return { lat: Number(r.latitude), lon: Number(r.longitude), cor: Mapa.corDaClasse(r.classe_1, codigos), rotulo: comCoord.length <= 12 ? r.amostra : "" };
      }), { raio: comCoord.length > 30 ? 2 : 3 });
      d.y += caixa.altura + 16;
      d.y += Mapa.legendaPDF(doc, M, d.y, W);
      var cx = M;
      codigos.forEach(function (cod) {
        var t = cod + " (classe do app)", w = 14 + doc.largura(t, 7.5) + 12;
        if (cx + w > M + W) { cx = M; d.y += 12; }
        doc.circulo(cx + 4, d.y - 2.5, 3.5, { preencher: Mapa.hexParaRGB(Mapa.corDaClasse(cod, codigos)) });
        doc.texto(cx + 11, d.y, t, { tam: 7.5 });
        cx += w;
      });
      d.y += 14;
    }

    d.titulo("Amostras");
    d.tabela([{ t: "Amostra", w: 0.17 }, { t: "App", w: 0.08, a: "c" }, { t: "Prob.", w: 0.08, a: "d" }, { t: "Estab.", w: 0.09, a: "d" },
      { t: "Ref.", w: 0.08, a: "c" }, { t: "Certo?", w: 0.09, a: "c" }, { t: "Munsell úmida", w: 0.16 }, { t: "Ref. úmida", w: 0.13 }, { t: "Bioma", w: 0.12 }],
    regs.map(function (r) {
      var ref = String(r.classe_ref || "").trim().toUpperCase(), ok = ref ? r.classe_1 === ref : null;
      return [r.amostra || r.arquivo, r.classe_1, pct(r.prob_1), pct(r.estabilidade), ref || "—",
        { t: ok === null ? "—" : ok ? "sim" : "não", negrito: true, cor: ok === null ? CINZA : ok ? VERDE : VERMELHO },
        munsell(r.munsell_umida), r.munsell_umida_ref || "—", r.bioma || "—"];
    }), { tam: 7.6 });

    if ((ctx.erros || []).length) {
      d.titulo("Fotos não processadas");
      d.itens(ctx.erros.map(function (x) { return x[0] + ": " + x[1]; }));
    }
    if (met.referencias_invalidas) {
      d.titulo("Referências Munsell não reconhecidas");
      d.itens(met.referencias_invalidas.map(function (x) { return (x[0] || "(sem nome)") + " · " + x[1] + ": " + x[2]; }));
    }
    d.titulo("Método");
    d.paragrafo("Acurácia top-1: fração das amostras em que a classe mais provável do app é a de referência; top-3: a referência está entre as 3 primeiras. " +
      "Intervalos de confiança de 95% pelo método de Wilson, adequado a amostras pequenas. Kappa de Cohen: concordância além do acaso. " +
      "Precisão, revocação e F1 por classe a partir da matriz de confusão. Cor: diferença de página de matiz, valor e croma entre a cor úmida estimada e a lida na carta, " +
      "e ΔE2000 (CIEDE2000) entre a cor medida e a ficha de referência quando a foto foi feita no mesmo estado de umidade.", { tam: 8.6 });
    d.titulo("Referências", 110);
    d.itens(REFERENCIAS.slice(5, 8).concat(REFERENCIAS.slice(0, 1)), { tam: 8 });
    d.paragrafo((app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · " + (app.autor || "") + " · ORCID " + (app.orcid || ""), { tam: 8, negrito: true });
    d.rodapes((app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · motor " + motor + " · relatório gerado no aparelho, sem internet");
    return doc.bytes();
  }

  function validacaoMarkdown(ctx) {
    var met = ctx.metricas, c = met.classificacao, data = ctx.data || new Date().toISOString(), L = [];
    var motor = ctx.registros && ctx.registros.length ? ctx.registros[0].motor_versao : Motor.VERSAO_MOTOR;
    L.push("# Validação do GeoMaker Solo", "", "Motor " + motor + " · " + dataLocal(data) + " · " + met.n_amostras + " amostras", "");
    if (c) {
      L.push("## Classificação (SiBCS, 2º nível)", "",
        "- Amostras com classe de referência: **" + c.n + "**",
        "- Acurácia top-1: **" + pct(c.acuracia_top1, 1) + "** (IC 95% Wilson: " + ic(c.ic95_top1, 1) + ")",
        "- Acurácia top-3: **" + pct(c.acuracia_top3, 1) + "** (IC 95%: " + ic(c.ic95_top3, 1) + ")",
        "- Kappa de Cohen: **" + fmt(c.kappa, 3) + "**",
        "- Estabilidade média (Monte Carlo) nos acertos: " + pct(c.estabilidade_media_acertos, 1) + "; nos erros: " + pct(c.estabilidade_media_erros, 1), "",
        "### Matriz de confusão (linhas = referência, colunas = app)", "");
      L.push("| ref \\ app | " + c.rotulos.join(" | ") + " |", "|---|" + c.rotulos.map(function () { return "---|"; }).join(""));
      c.rotulos.forEach(function (r) { L.push("| **" + r + "** | " + c.rotulos.map(function (p) { return c.matriz[r][p]; }).join(" | ") + " |"); });
      L.push("", "### Por classe", "", "| Classe | n (ref.) | Precisão | Revocação | F1 |", "|---|---|---|---|---|");
      c.rotulos.forEach(function (r) {
        var pc = c.por_classe[r];
        L.push("| " + r + " | " + pc.n_ref + " | " + pct(pc.precisao, 1) + " | " + pct(pc.revocacao, 1) + " | " + fmt(pc.f1, 2) + " |");
      });
      L.push("");
    }
    Object.keys(met.cor || {}).forEach(function (estado) {
      var m = met.cor[estado];
      L.push("## Cor Munsell (" + (estado === "umida" ? "úmida" : "seca") + ") × carta", "", "- Amostras: " + m.n,
        "- Acerto da página de matiz: **" + pct(m.acerto_pagina_matiz, 1) + "**",
        "- Erro médio: matiz " + fmt(m.erro_matiz_paginas_medio, 2) + " página(s) de 2,5; valor " + fmt(m.erro_valor_medio, 2) + "; croma " + fmt(m.erro_croma_medio, 2),
        "- ΔE2000 (cor medida × ficha de referência): média " + fmt(m.delta_e2000_medio, 2) + ", mediana " + fmt(m.delta_e2000_mediano, 2), "");
    });
    if (met.referencias_invalidas) {
      L.push("## Referências Munsell não reconhecidas", "");
      met.referencias_invalidas.forEach(function (x) { L.push("- " + (x[0] || "(sem nome)") + " · " + x[1] + ": `" + x[2] + "`"); });
      L.push("");
    }
    if ((ctx.erros || []).length) {
      L.push("## Fotos não processadas", "");
      ctx.erros.forEach(function (x) { L.push("- " + x[0] + ": " + x[1]); });
      L.push("");
    }
    if (!c && !met.cor) L.push("Sem colunas de referência (classe_ref, munsell_umida_ref, munsell_seca_ref): só os resultados foram gerados.");
    return L.join("\n");
  }

  return { laudoPDF: laudoPDF, laudoTexto: laudoTexto, validacaoPDF: validacaoPDF, validacaoMarkdown: validacaoMarkdown,
    nomeArquivo: nomeArquivo, nivelKappa: nivelKappa, fmt: fmt, pct: pct };
});
