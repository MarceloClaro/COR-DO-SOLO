/*
 * GeoMaker Solo – laudo completo e relatório de validação (PDF, texto e Markdown).
 *
 * O laudo reúne tudo o que o app calcula para uma amostra: identificação e
 * proveniência, mapa do ponto nos biomas do IBGE, cor Munsell, classe provável do
 * SiBCS, incerteza por Monte Carlo com índices estatísticos, análise de
 * sensibilidade, composição provável, aptidão de 22 culturas e a correção do solo
 * (calagem, gessagem, NPK e micronutrientes). Com internet, entram também o levantamento
 * automático das camadas do ponto e os mapas de solos, geologia, relevo, declive e vegetação
 * (web/territorio.js) e a mineralogia provável. O relatório de validação documenta o
 * desempenho do app num lote com classificação de referência.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) {
    module.exports = fabrica(require("./motor.js"), require("./pesquisa.js"), require("./mapa.js"), require("./pdf.js"), require("./territorio.js"));
  } else raiz.GeoRelatorio = fabrica(raiz.GeoMotor, raiz.GeoPesquisa, raiz.GeoMapa, raiz.GeoPDF, raiz.GeoTerritorio);
})(typeof self !== "undefined" ? self : this, function (Motor, P, Mapa, GeoPDF, Territorio) {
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
    "Raij, B. van et al. Recomendações de adubação e calagem para o Estado de São Paulo (Boletim 100). IAC, 1997.",
    "Rossiter, D. G.; Zeng, R.; Zhang, G.-L. Accounting for taxonomic distance in accuracy assessment of soil class predictions. Geoderma, 292, 2017.",
    "Brus, D. J.; Kempen, B.; Heuvelink, G. B. M. Sampling for validation of digital soil maps. European Journal of Soil Science, 62, 2011.",
    "Guo, C.; Pleiss, G.; Sun, Y.; Weinberger, K. Q. On calibration of modern neural networks. ICML, 2017.",
    "Angelopoulos, A. N.; Bates, S. Conformal prediction: a gentle introduction. Foundations and Trends in Machine Learning, 16, 2023.",
    "ONR – Operador Nacional do Registro Eletrônico de Imóveis. Mapa do Registro de Imóveis (SIG-RI): mapa.onr.org.br.",
    "Ker, J. C. et al. (ed.). Pedologia: fundamentos. Viçosa: SBCS, 2012.",
    "Melo, V. F.; Alleoni, L. R. F. (ed.). Química e mineralogia do solo. Viçosa: SBCS, 2009."
  ];
  var REFERENCIAS_TERRITORIO = [
    "IBGE. Banco de Dados de Informações Ambientais (BDiA): pedologia, geologia, geomorfologia e vegetação, escala 1:250.000. geoservicos.ibge.gov.br.",
    "Poggio, L. et al. SoilGrids 2.0: producing soil information for the globe with quantified spatial uncertainty. SOIL, 7, 2021.",
    "Didan, K. MOD13Q1 MODIS/Terra Vegetation Indices 16-Day L3 Global 250 m, V061. NASA LP DAAC, 2021 (via ORNL DAAC e NASA GIBS).",
    "Running, S. W.; Zhao, M. MOD17A3HGF MODIS/Terra Net Primary Production Gap-Filled Yearly L4 Global 500 m, V061. NASA LP DAAC, 2021.",
    "IPCC. 2006 IPCC Guidelines for National Greenhouse Gas Inventories, vol. 4 (Agriculture, Forestry and Other Land Use).",
    "Terrain Tiles (Mapzen, AWS Open Data Registry), a partir do SRTM e de outros modelos digitais de elevação.",
    "Horn, B. K. P. Hill shading and the reflectance map. Proceedings of the IEEE, 69, 1981.",
    "Weiss, A. Topographic position and landforms analysis. ESRI User Conference, 2001.",
    "ANM (SIGMINE), SICAR, IBAMA (SIGEF e embargos), FUNAI, INCRA, ICMBio/CNUC, IPHAN e CECAV: camadas consultadas pelas coordenadas do ponto."
  ];
  var URL_ONR = "https://mapa.onr.org.br";
  /* Camadas do Mapa do Registro de Imóveis (ONR) que pesam numa coleta e numa recomendação de solo:
   * [camada (fonte), o que conferir no ponto, por que importa]. Detalhes em docs/MAPA_ONR_CAMADAS.md. */
  var CAMADAS_ONR = [
    ["Sobreposições, SIGEF e SNCI (INCRA)", "Se o ponto cai em imóvel certificado e se há polígonos sobrepostos",
      "Diz de quem é a área e quem autoriza a coleta; laudo de área com sobreposição não serve de base para crédito ou regularização"],
    ["Reserva Legal e APP (CAR/SICAR)", "Se o ponto está em Reserva Legal, APP ou servidão administrativa",
      "Nessas áreas não cabe uso alternativo do solo: calagem e adubação valem só para a área de uso (Lei 12.651/2012)"],
    ["Embargos e infrações (IBAMA/ICMBio)", "Polígonos de embargo e autos de infração no imóvel",
      "Área embargada não pode ser cultivada e costuma barrar o crédito rural: não recomende plantio antes de resolver"],
    ["Desmatamento, incêndios e exploração florestal", "Supressão recente, queimadas e planos de manejo",
      "O fogo escurece o horizonte A e muda pH e matéria orgânica: a cor da superfície não representa o solo; colete no B"],
    ["Terras indígenas, quilombolas e UCs (FUNAI, INCRA, CNUC)", "Se o ponto está dentro ou no entorno",
      "A coleta exige autorização da comunidade e do órgão gestor (em UC federal, SISBIO/ICMBio)"],
    ["Sítios arqueológicos (IPHAN)", "Sítio cadastrado no ponto ou perto dele",
      "Trincheira e tradagem podem destruir patrimônio protegido (Lei 3.924/1961): afaste a coleta e avise o IPHAN"],
    ["Mineração (ANM)", "Processos minerários ativos",
      "Indica rocha ou depósito de interesse; perto de lavra pode haver aterro ou rejeito com cor e textura que não são do solo natural"],
    ["Aptidão, uso e classificação do solo (Embrapa)", "Classe do mapa de solos e aptidão agrícola no ponto",
      "Compare com a classe do app: mapas em escala pequena têm inclusões; se divergirem, descreva o perfil antes de concluir"],
    ["Imóveis da União e florestas públicas (SPU, SFB)", "Terreno da União ou floresta pública não destinada",
      "Uso e coleta dependem do órgão gestor; floresta pública não destinada não é área de cultivo"],
    ["Módulos fiscais e assentamentos (INCRA)", "Tamanho do imóvel em módulos fiscais; projeto de assentamento",
      "Enquadra pequena e média propriedade (Lei 8.629/1993), as regras de recomposição de APP e Reserva Legal e o acesso a crédito"],
    ["Faixa de fronteira (IBGE)", "Distância da fronteira (faixa de 150 km)",
      "Na faixa valem regras próprias de uso e de aquisição por estrangeiros (Lei 6.634/1979)"],
    ["Energia, transportes e logística", "Linhas de transmissão, dutos, rodovias e ferrovias",
      "Não abra trincheira sobre dutos ou cabos nem em faixa de domínio sem autorização"],
    ["Cartas topográficas do Exército (base)", "Relevo e posição na paisagem (topo, encosta, baixada)",
      "Confira a coerência com a classe: Latossolos em topos planos, Argissolos em encostas, Gleissolos em baixadas"]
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
  /* -5.18 -> 5°10'48,0" S */
  function grausMinSeg(v, pos, neg) {
    var a = Math.abs(v), g = Math.floor(a), m = Math.floor((a - g) * 60), s = (a - g - m / 60) * 3600;
    if (s >= 59.95) { s = 0; m += 1; }
    if (m >= 60) { m = 0; g += 1; }
    return g + "°" + ("0" + m).slice(-2) + "'" + (s < 10 ? "0" : "") + fmt(s, 1) + '" ' + (v < 0 ? neg : pos);
  }
  function coordenadasONR(lat, lon) {
    return { decimal: lat.toFixed(5) + ", " + lon.toFixed(5), gms: grausMinSeg(lat, "N", "S") + " · " + grausMinSeg(lon, "L", "O") };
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
  // -------------------------------------- levantamento automático do ponto --
  /* ctx.territorio: { lev (GeoTerritorio.levantar), terreno, imagens: { id: { titulo, fonte, jpeg, largura, altura,
   *   legenda: { jpeg, largura, altura } | null } } }. Sem ele o laudo sai como antes, só com o roteiro do ONR. */
  function situacaoCamada(r) {
    if (r.situacao !== "ok") return { t: "sem resposta", negrito: true, cor: AMBAR };
    if (r.alerta) return { t: "atenção", negrito: true, cor: VERMELHO, fundo: [0.99, 0.9, 0.88] };
    if (r.grupo === "Meio físico" || r.grupo === "Vegetação e biomassa") return { t: "dado", cor: CINZA };
    return r.n ? { t: "consta", negrito: true } : { t: "nada", cor: VERDE };
  }

  function textoQuando(iso) { return iso ? dataLocal(iso) : "—"; }

  /* Mapa à esquerda; título, legenda recortada, texto e fonte à direita. */
  function mapaComTexto(d, doc, im, textos) {
    var M = d.M, W = d.W, lado = 232, altIm = lado * im.altura / im.largura, x = M + lado + 14, w = W - lado - 14;
    var leg = im.legenda, escL = leg ? Math.min(w / leg.largura, 0.75, 170 / leg.altura) : 0;
    var linhas = [];
    (textos || []).forEach(function (t) { linhas = linhas.concat(doc.quebrar(t, w, 8), [""]); });
    var fonte = doc.quebrar("Fonte: " + im.fonte + ".", w, 6.8);
    var altDir = 18 + (leg ? leg.altura * escL + 8 : 0) + linhas.length * 10.6 + fonte.length * 9;
    d.garantir(Math.max(altIm, altDir) + 12);
    var y = d.y, yy = y;
    doc.imagemJPEG(im.jpeg, M, y, lado, altIm);
    doc.retangulo(M, y, lado, altIm, { contorno: [0.62, 0.58, 0.54], espessura: 0.6 });
    doc.texto(x, yy + 10, im.titulo, { tam: 10, negrito: true, cor: MARCA });
    yy += 18;
    if (leg) {
      doc.imagemJPEG(leg.jpeg, x, yy, leg.largura * escL, leg.altura * escL);
      yy += leg.altura * escL + 8;
    }
    linhas.forEach(function (l) { if (l) doc.texto(x, yy + 8, l, { tam: 8 }); yy += l ? 10.6 : 4; });
    fonte.forEach(function (l) { doc.texto(x, yy + 7, l, { tam: 6.8, cor: CINZA }); yy += 9; });
    d.y = Math.max(y + altIm, yy) + 12;
  }

  function secoesTerritorio(d, doc, tl, top) {
    var M = d.M, W = d.W, lev = tl.lev, ims = tl.imagens || {}, mun = lev.municipio;
    d.titulo("Levantamento automático das camadas no ponto", 200);
    d.paragrafo("Consulta feita pelo app em " + textoQuando(lev.quando) + " nos serviços públicos e gratuitos que publicam as camadas do mapa do ONR " +
      "e o meio físico (só as coordenadas saíram do aparelho)" + (mun ? ". Município: " + mun.nome + " – " + mun.uf + " (IBGE " + mun.ibge + ")" : "") +
      ". " + Territorio.resumo(lev), { tam: 8.8 });
    d.tabela([{ t: "Camada", w: 0.26 }, { t: "Situação", w: 0.12, a: "c" }, { t: "Resultado no ponto ou no raio indicado", w: 0.62 }],
      lev.resultados.map(function (r) {
        var sit = situacaoCamada(r);
        return [{ t: r.camada, negrito: true, cor: r.alerta ? VERMELHO : TINTA }, sit, { t: r.texto, fundo: sit.fundo }];
      }), { tam: 7.2 });
    d.paragrafo("Os serviços oficiais mudam e podem estar desatualizados ou fora do ar. O levantamento orienta a vistoria e não substitui a certidão de " +
      "matrícula, o mapa do ONR nem a consulta formal aos órgãos (INCRA, SICAR, IBAMA, IPHAN, ANM, FUNAI, ICMBio).", { tam: 7.6, cor: CINZA });

    var cruz = Territorio.cruzarPedologia(lev.pedologia, top.codigo), sg = lev.soilgrids;
    if (ims.pedologia || cruz || sg) {
      d.titulo("Solos: mapa do IBGE e SoilGrids", 260);
      var tx = [];
      if (cruz) tx.push(cruz.texto);
      if (lev.pedologia && lev.pedologia.textura !== "—") tx.push("Textura da unidade: " + lev.pedologia.textura + "; relevo: " + lev.pedologia.relevo + ".");
      if (ims.pedologia) mapaComTexto(d, doc, ims.pedologia, tx);
      else tx.forEach(function (t) { d.paragrafo(t); });
      if (sg) d.paragrafo(sg.texto, { tam: 8.6 });
    }

    if (ims.geologia || lev.geologia) {
      d.titulo("Geologia do ponto", 260);
      var g = lev.geologia, gt = g ? ["Unidade " + g.unidade + " (" + g.sigla + "): " + (g.litos.join(", ") || "litologia não informada") +
        ". Idade: " + g.tempo + "."] : [];
      var geom = (lev.resultados.filter(function (r) { return r.id === "geomorfologia" && r.situacao === "ok" && r.n; })[0]);
      if (geom) gt.push("Geomorfologia: " + geom.itens[0] + ".");
      if (ims.geologia) mapaComTexto(d, doc, ims.geologia, gt);
      else gt.forEach(function (t) { d.paragrafo(t); });
    }

    if (tl.terreno || ims.topografia) {
      d.titulo("Relevo: mapa topográfico e mapa de declive", 330);
      var t = tl.terreno, larg = (W - 12) / 2;
      if (ims.topografia && ims.declive) {
        d.garantir(larg + 40);
        var y = d.y;
        [ims.topografia, ims.declive].forEach(function (im, i) {
          var x = M + i * (larg + 12);
          doc.imagemJPEG(im.jpeg, x, y, larg, larg * im.altura / im.largura);
          doc.retangulo(x, y, larg, larg * im.altura / im.largura, { contorno: [0.62, 0.58, 0.54], espessura: 0.6 });
          doc.texto(x, y + larg + 11, im.titulo + (i === 0 ? " (cores pela altitude, sombreado e curvas de nível)" : " (classes de relevo do SiBCS)"), { tam: 7.8, negrito: true });
        });
        d.y = y + larg + 18;
        var xs = M, relevo = Territorio.config().mapas.relevo;
        relevo.forEach(function (c, i) {
          var faixa = (i ? fmt(relevo[i - 1].ate, 0) : "0") + (c.ate === null ? "%+" : "–" + fmt(c.ate, 0) + "%");
          doc.retangulo(xs, d.y, 10, 8, { preencher: rgb255(c.cor), contorno: [0.5, 0.5, 0.5], espessura: 0.3 });
          doc.texto(xs + 13, d.y + 7, c.classe + " " + faixa, { tam: 6.8 });
          xs += 14 + doc.largura(c.classe + " " + faixa, 6.8) + 10;
        });
        d.y += 16;
      }
      if (t) {
        d.paragrafo(t.texto, { tam: 8.8 });
        d.pares([
          ["Altitude no ponto", fmt(t.altitude_m, 0) + " m (mínima " + fmt(t.min_m, 0) + " m, máxima " + fmt(t.max_m, 0) + " m na janela)"],
          ["Declive", fmt(t.declive_ponto_pct, 1) + "% no ponto · " + fmt(t.declive_medio_pct, 1) + "% de média num raio de 500 m"],
          ["Classe de relevo (SiBCS)", t.classe_relevo],
          ["Orientação da vertente", t.orientacao],
          ["Posição na paisagem", t.posicao + " · índice de posição topográfica " + fmt(t.tpi_m, 1) + " m"]
        ], { tam: 8.2 });
        d.paragrafo("Declive pelo método de Horn (1981) sobre o modelo digital de elevação (" + (ims.topografia ? ims.topografia.fonte : "Terrain Tiles") +
          "). O pixel do modelo é de dezenas de metros: microrrelevo, voçorocas e terraços não aparecem. Confira na vistoria.", { tam: 7.6, cor: CINZA });
      }
    }

    var bio = lev.biomassa;
    if (ims.vegetacao || ims.ndvi || bio) {
      d.titulo("Vegetação e biomassa", 260);
      if (ims.vegetacao) mapaComTexto(d, doc, ims.vegetacao, bio && lev.resultados.some(function (r) { return r.id === "vegetacao" && r.n; }) ?
        [lev.resultados.filter(function (r) { return r.id === "vegetacao"; })[0].texto] : []);
      var tb = [];
      if (bio && bio.ndvi) tb.push(bio.ndvi.texto);
      if (bio && bio.npp) tb.push(bio.npp.texto);
      if (ims.ndvi) mapaComTexto(d, doc, ims.ndvi, tb);
      else tb.forEach(function (x) { d.paragrafo(x); });
      d.paragrafo("NDVI e produção primária vêm de satélite (MODIS, pixels de 250 e 500 m) e misturam o que há no pixel. A biomassa anual é estimada pela " +
        "produção primária líquida dividida pela fração de carbono da matéria seca (0,47; IPCC, 2006).", { tam: 7.6, cor: CINZA });
    }
  }

  function secaoMineralogia(d, res, tl) {
    var lev = tl ? tl.lev : {};
    var m = Territorio.mineralogia(res.classes[0].codigo, lev.pedologia, lev.geologia, res.indice_avermelhamento.interpretacao);
    if (!m) return;
    d.titulo("Mineralogia provável", 120);
    d.tabela([{ t: "Base da inferência", w: 0.3 }, { t: "Mineralogia provável", w: 0.7 }],
      m.itens.map(function (i) { return [{ t: i.base, negrito: true }, i.texto]; }), { tam: 7.8 });
    d.paragrafo(m.nota, { tam: 7.8, cor: CINZA });
  }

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
      res.perfil ? ["Perfil (argila A → B)", fmt(res.perfil.argila_a, 0) + "% → " + fmt(res.perfil.argila_b, 0) + "%" +
        (e.transicao_abrupta ? " · transição de até 7,5 cm" : "")] : null,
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

    // 2b. registro de imóveis
    d.titulo("Mapa do Registro de Imóveis (ONR): camadas a conferir", 160);
    if (e.lat !== null && e.lon !== null) {
      var co = coordenadasONR(e.lat, e.lon);
      d.paragrafo("Antes de abrir trincheira, recomendar corretivo ou usar este laudo para crédito, confira o ponto no mapa público e gratuito do ONR (" +
        "mapa.onr.org.br), que cruza o registro de imóveis com camadas oficiais. Busque por Latitude e Longitude: " + co.decimal +
        " (" + co.gms + ") e ligue as camadas abaixo em Temas complementares e Base cadastral.", { tam: 8.8 });
      d.tabela([{ t: "Camada (fonte)", w: 0.27 }, { t: "O que conferir no ponto", w: 0.3 }, { t: "Por que importa para esta amostra", w: 0.43 }],
        CAMADAS_ONR.map(function (c) { return [{ t: c[0], negrito: true }, c[1], c[2]]; }), { tam: 7.4 });
      d.paragrafo("O ONR não responde pelas camadas de terceiros: confirme na fonte (INCRA, SICAR, IBAMA, IPHAN, ANM, FUNAI, ICMBio). " +
        "A consulta não substitui a certidão de matrícula.", { tam: 7.8, cor: CINZA });
    } else d.paragrafo("Sem coordenadas não há como conferir o ponto no Mapa do Registro de Imóveis (mapa.onr.org.br). Registre o GPS na próxima coleta.");
    var tl = ctx.territorio && ctx.territorio.lev && e.lat !== null ? ctx.territorio : null;
    if (tl) secoesTerritorio(d, doc, tl, top);
    else if (e.lat !== null && e.lon !== null) {
      d.paragrafo("Levantamento automático das camadas e mapas de solos, geologia, relevo, declive e vegetação: não feito (sem internet ou desligado no app). " +
        "Com internet, o app consulta os serviços públicos pelo ponto e os inclui neste laudo.", { tam: 7.8, cor: CINZA });
    }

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
    if (res.conjunto) {
      d.subtitulo("Conjunto de predição" + (res.conjunto.abster ? " – abstenção" : ""));
      d.paragrafo(res.conjunto.texto, { tam: 9, cor: res.conjunto.abster ? VERMELHO : TINTA });
    }
    if (res.perfil) {
      d.subtitulo("Perfil com dois horizontes");
      d.paragrafo(res.perfil.texto, { tam: 9 });
    }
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
    secaoMineralogia(d, res, tl);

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
    var refs = tl ? REFERENCIAS.concat(REFERENCIAS_TERRITORIO) : REFERENCIAS;
    d.titulo("Referências", 60 + refs.length * 12);
    d.itens(refs, { tam: 8 });
    d.garantir(60);
    d.y += 6;
    doc.linha(M, d.y, M + W, d.y, { cor: [0.85, 0.82, 0.78] });
    d.y += 4;
    d.paragrafo((app.app || "GeoMaker Solo") + " " + (app.versao || "") + " · " + (app.autor || "") + " · ORCID " + (app.orcid || "") +
      " · WhatsApp " + (app.whatsapp || "") + " · " + (app.site || ""), { tam: 8, negrito: true });
    d.paragrafo("Projeto independente, sem vínculo com a Embrapa. " + (tl ? "Laudo gerado no aparelho; as camadas do ponto foram consultadas em serviços públicos em " +
      textoQuando(tl.lev.quando) + " (só as coordenadas saíram do aparelho)." : "Laudo gerado no aparelho, sem internet."), { tam: 7.5, cor: CINZA });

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
    if (res.conjunto) L.push(res.conjunto.texto);
    if (res.perfil) L.push(res.perfil.texto);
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
    var mi = Territorio.mineralogia(res.classes[0].codigo, ctx.territorio && ctx.territorio.lev ? ctx.territorio.lev.pedologia : null,
      ctx.territorio && ctx.territorio.lev ? ctx.territorio.lev.geologia : null, null);
    if (mi) {
      L.push("", "*Mineralogia provável*");
      mi.itens.forEach(function (i) { L.push("- " + i.base + ": " + i.texto); });
    }
    var tl = ctx.territorio && ctx.territorio.lev && e.lat !== null ? ctx.territorio : null;
    if (tl) {
      var lev = tl.lev, cruz = Territorio.cruzarPedologia(lev.pedologia, res.classes[0].codigo);
      L.push("", "*Levantamento automático do ponto* (" + textoQuando(lev.quando) + ")");
      if (lev.municipio) L.push("Município: " + lev.municipio.nome + " – " + lev.municipio.uf + " (IBGE " + lev.municipio.ibge + ")");
      L.push(Territorio.resumo(lev));
      lev.resultados.filter(function (r) { return r.alerta; }).forEach(function (r) { L.push("- " + r.camada + ": " + r.texto); });
      if (cruz) L.push("Solos: " + cruz.texto);
      if (lev.soilgrids) L.push(lev.soilgrids.texto);
      if (tl.terreno) L.push("Relevo: " + tl.terreno.texto);
      if (lev.biomassa) L.push("Vegetação e biomassa: " + lev.biomassa.texto);
    }
    if (e.lat !== null && e.lon !== null) {
      L.push("", "*Registro de imóveis (ONR)*");
      L.push("Confira o ponto em mapa.onr.org.br (busca por latitude e longitude: " + coordenadasONR(e.lat, e.lon).decimal +
        "): CAR, Reserva Legal e APP, embargos, sítios arqueológicos, terras indígenas e UCs, antes de cavar ou corrigir o solo.");
    }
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
        ["Acurácia no 1º nível (ordem)", pct(c.acuracia_ordem, 1) + " (IC 95% de Wilson: " + ic(c.ic95_ordem, 1) + ")"],
        ["Acurácia ponderada", pct(c.acuracia_ponderada, 1) + " (distância taxonômica: 1 mesma classe, 0,5 mesma ordem, 0 ordens diferentes)"],
        ["Kappa ponderado", fmt(c.kappa_ponderado, 3) + " – concordância " + nivelKappa(c.kappa_ponderado) + " (Rossiter, Zeng e Zhang, 2017)"],
        ["Escore de Brier", fmt(c.brier, 3) + " (1ª, 2ª, 3ª classe e demais; 0 = perfeito, 2 = pior; n = " + c.n_brier + ")"],
        ["ECE (calibração)", fmt(c.calibracao.ece, 3) + " (diferença média entre a probabilidade dada e a acurácia observada)"],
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
      d.tabela([{ t: "Classe", w: 0.1 }, { t: "Nome", w: 0.32 }, { t: "n (ref.)", w: 0.1, a: "d" }, { t: "Precisão · exatidão do usuário", w: 0.18, a: "d" },
        { t: "Revocação · exatidão do produtor", w: 0.18, a: "d" }, { t: "F1", w: 0.12, a: "d" }],
      rot.map(function (r) {
        var pc = c.por_classe[r];
        return [{ t: r, negrito: true }, D && D.classes[r] ? D.classes[r].nome : r, String(pc.n_ref), pct(pc.precisao, 1), pct(pc.revocacao, 1), fmt(pc.f1, 2)];
      }));
      var faixas = c.calibracao.faixas.filter(function (f) { return f.n; });
      if (faixas.length) {
        d.subtitulo("Calibração (confiabilidade)");
        d.tabela([{ t: "Faixa de confiança", w: 0.3 }, { t: "n", w: 0.14, a: "d" }, { t: "Confiança média", w: 0.28, a: "d" }, { t: "Acurácia", w: 0.28 }],
          faixas.map(function (f) { return [pct(f.de) + "–" + pct(f.ate), String(f.n), pct(f.confianca_media, 1), { t: pct(f.acuracia, 1), barra: f.acuracia }]; }));
      }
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
      "Precisão, revocação e F1 por classe a partir da matriz de confusão. Exatidão do usuário = precisão (das amostras que o app chamou de X, quantas são X); " +
      "Exatidão do produtor = revocação (das amostras X da referência, quantas o app acertou). Acurácia no 1º nível: acerto da ordem do SiBCS. " +
      "Acurácia e kappa ponderados dão crédito parcial ao erro dentro da mesma ordem (Rossiter, Zeng e Zhang, 2017). Brier e ECE medem se as probabilidades " +
      "do app são honestas (Guo et al., 2017). Para estimar a acurácia sem viés, a validação deve usar amostragem probabilística, de preferência aleatória " +
      "estratificada (Brus, Kempen e Heuvelink, 2011). Cor: diferença de página de matiz, valor e croma entre a cor úmida estimada e a lida na carta, " +
      "e ΔE2000 (CIEDE2000) entre a cor medida e a ficha de referência quando a foto foi feita no mesmo estado de umidade.", { tam: 8.6 });
    d.titulo("Referências", 150);
    d.itens(REFERENCIAS.slice(5, 8).concat(REFERENCIAS.slice(10, 13), REFERENCIAS.slice(0, 1)), { tam: 8 });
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
        "- Acurácia no 1º nível (ordem): **" + pct(c.acuracia_ordem, 1) + "** (IC 95%: " + ic(c.ic95_ordem, 1) + ")",
        "- Acurácia ponderada pela distância taxonômica: **" + pct(c.acuracia_ponderada, 1) + "**; Kappa ponderado: **" + fmt(c.kappa_ponderado, 3) +
          "** (similaridade pela hierarquia do SiBCS: 1 mesma classe, 0,5 mesma ordem, 0 ordens diferentes; Rossiter, Zeng & Zhang, 2017)",
        "- Escore de Brier (1ª, 2ª, 3ª classe e demais; 0 = perfeito, 2 = pior): **" + fmt(c.brier, 3) + "** (n = " + c.n_brier + ")",
        "- Erro de calibração esperado (ECE, 10 faixas de confiança): **" + fmt(c.calibracao.ece, 3) + "**",
        "- Estabilidade média (Monte Carlo) nos acertos: " + pct(c.estabilidade_media_acertos, 1) + "; nos erros: " + pct(c.estabilidade_media_erros, 1), "",
        "### Matriz de confusão (linhas = referência, colunas = app)", "");
      L.push("| ref \\ app | " + c.rotulos.join(" | ") + " |", "|---|" + c.rotulos.map(function () { return "---|"; }).join(""));
      c.rotulos.forEach(function (r) { L.push("| **" + r + "** | " + c.rotulos.map(function (p) { return c.matriz[r][p]; }).join(" | ") + " |"); });
      L.push("", "### Por classe", "", "| Classe | n (ref.) | Exatidão do usuário (precisão) | Exatidão do produtor (revocação) | F1 |", "|---|---|---|---|---|");
      c.rotulos.forEach(function (r) {
        var pc = c.por_classe[r];
        L.push("| " + r + " | " + pc.n_ref + " | " + pct(pc.precisao, 1) + " | " + pct(pc.revocacao, 1) + " | " + fmt(pc.f1, 2) + " |");
      });
      var faixasMd = c.calibracao.faixas.filter(function (f) { return f.n; });
      if (faixasMd.length) {
        L.push("", "### Calibração (confiabilidade)", "",
          "Em cada faixa de probabilidade da 1ª classe, a acurácia observada deveria ser parecida com a confiança média.", "",
          "| Faixa de confiança | n | Confiança média | Acurácia |", "|---|---|---|---|");
        faixasMd.forEach(function (f) { L.push("| " + pct(f.de) + "–" + pct(f.ate) + " | " + f.n + " | " + pct(f.confianca_media, 1) + " | " + pct(f.acuracia, 1) + " |"); });
      }
      L.push("", "Exatidão do usuário: das amostras que o app chamou de X, quantas são X (erro de comissão = 1 − ela). Exatidão do produtor: das amostras X " +
        "de referência, quantas o app acertou (erro de omissão = 1 − ela). Para estimar a acurácia sem viés, a validação deve usar amostragem probabilística, " +
        "de preferência aleatória estratificada (Brus, Kempen & Heuvelink, 2011).", "");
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
    nomeArquivo: nomeArquivo, nivelKappa: nivelKappa, fmt: fmt, pct: pct, CAMADAS_ONR: CAMADAS_ONR, URL_ONR: URL_ONR,
    coordenadasONR: coordenadasONR };
});
