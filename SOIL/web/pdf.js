/*
 * GeoMaker Solo – gerador de PDF sem dependências e sem internet.
 *
 * Escreve PDF 1.4 com as fontes padrão (Helvetica normal, negrito e itálico, e Symbol, que todo
 * leitor de PDF tem), texto acentuado em WinAnsi, texto justificado, retângulos, linhas, círculos,
 * polígonos (o mapa dos biomas) e fotos JPEG. Coordenadas em pontos (1/72"),
 * com origem no canto superior esquerdo da página A4.
 * As larguras dos caracteres são as métricas AFM oficiais da Adobe.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoPDF = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var A4 = [595.28, 841.89];
  // larguras (1/1000 em) dos códigos WinAnsi 32..255
  var LARG_H = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500];
  var LARG_HB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556];
  // caracteres desenhados com a fonte Symbol: [código, largura]
  var SIMBOLOS = {"Δ":[68,612],"σ":[115,603],"κ":[107,549],"≈":[187,549],"≥":[179,549],"≤":[163,549],"→":[174,987],"χ":[99,549],"μ":[109,576],"∑":[229,713],"−":[45,549],"√":[214,549],"π":[112,549],"α":[97,631],"β":[98,549],"≠":[185,549],"∞":[165,713],"θ":[113,521],"ρ":[114,549]};
  // Unicode -> WinAnsi (cp1252) nos códigos 128..159
  var CP1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88,
    0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94,
    0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  // o que não existe nas fontes padrão vira o equivalente mais próximo
  var TROCAS = { "✓": "v", "✗": "x",
    "\u2009": "\u00a0", "\u202f": "\u00a0", "\t": " " };   // o espaço fixo (código 160) não recebe o Tw do texto justificado

  // índices das fórmulas (P₂O₅, Na⁺, 10⁴): corpo menor, acima (1) ou abaixo (-1) da linha
  var INDICES = {};
  Array.from("₀₁₂₃₄₅₆₇₈₉").forEach(function (ch, i) { INDICES[ch] = [String(i), -1]; });
  Array.from("⁰⁴⁵⁶⁷⁸⁹").forEach(function (ch) { INDICES[ch] = [String("⁰···⁴⁵⁶⁷⁸⁹".indexOf(ch)), 1]; });
  INDICES["⁺"] = ["+", 1];
  INDICES["⁻"] = ["−", 1];
  var CORPO_INDICE = 0.65, SOBE = 0.33, DESCE = -0.15;

  function codigoWinAnsi(ch) {
    var u = ch.charCodeAt(0);
    if (u >= 32 && u <= 126) return u;
    if (u >= 160 && u <= 255) return u;
    return CP1252[u] || null;
  }

  /* Divide o texto em trechos de mesma fonte e nível: [{fonte: 'T'|'S', nivel: 0|1|-1, bytes: string latin1, largura (1/1000 do corpo)}] */
  function trechos(s, negrito) {
    var out = [], larg = negrito ? LARG_HB : LARG_H;
    Array.from(String(s === null || s === undefined ? "" : s)).forEach(function (ch) {
      var nivel = 0, fonte, cod, w;
      if (INDICES[ch]) { nivel = INDICES[ch][1]; ch = INDICES[ch][0]; } else if (TROCAS[ch] !== undefined) ch = TROCAS[ch];
      var c = ch.length === 1 ? codigoWinAnsi(ch) : null;
      if (c !== null) { fonte = "T"; cod = c; w = larg[c - 32]; }
      else if (SIMBOLOS[ch]) { fonte = "S"; cod = SIMBOLOS[ch][0]; w = SIMBOLOS[ch][1]; }
      else { fonte = "T"; cod = 63; w = larg[63 - 32]; }  // "?"
      if (nivel) w *= CORPO_INDICE;
      var ult = out[out.length - 1];
      if (ult && ult.fonte === fonte && ult.nivel === nivel) { ult.bytes += String.fromCharCode(cod); ult.largura += w; }
      else out.push({ fonte: fonte, nivel: nivel, bytes: String.fromCharCode(cod), largura: w });
    });
    return out;
  }

  /* Caracteres do texto que sairiam como "?" (nem WinAnsi, nem Symbol, nem troca): para os testes conferirem o laudo. */
  function naoRepresentaveis(s) {
    var faltam = [];
    Array.from(String(s === null || s === undefined ? "" : s)).forEach(function (ch) {
      var x = INDICES[ch] ? INDICES[ch][0] : TROCAS[ch] !== undefined ? TROCAS[ch] : ch;
      if ((x.length === 1 && codigoWinAnsi(x) !== null) || SIMBOLOS[x]) return;
      if (faltam.indexOf(ch) < 0) faltam.push(ch);
    });
    return faltam;
  }

  function larguraTexto(s, tam, negrito) {
    var t = 0;
    trechos(s, negrito).forEach(function (x) { t += x.largura; });
    return t * (tam || 10) / 1000;
  }

  function quebrarTexto(s, largura, tam, negrito) {
    var linhas = [];
    String(s === null || s === undefined ? "" : s).split("\n").forEach(function (par) {
      var palavras = par.split(/ +/).filter(function (p) { return p !== ""; }), atual = "";
      if (!palavras.length) { linhas.push(""); return; }
      palavras.forEach(function (p) {
        var tentativa = atual ? atual + " " + p : p;
        if (larguraTexto(tentativa, tam, negrito) <= largura) { atual = tentativa; return; }
        if (atual) linhas.push(atual);
        atual = "";
        // palavra maior que a linha: corta depois do último hífen que cabe; endereço, depois da última barra do caminho (o hífen poderia
        // ser dele); sem nenhum dos dois, por caracteres
        var endereco = p.indexOf("/") >= 0;
        while (larguraTexto(p, tam, negrito) > largura) {
          var i = 1;
          while (i < p.length && larguraTexto(p.slice(0, i + 1), tam, negrito) <= largura) i++;
          var h = p.lastIndexOf(endereco ? "/" : "-", i - 1);
          if (h > 0 && p.charAt(h - 1) !== "/") i = h + 1;
          linhas.push(p.slice(0, i));
          p = p.slice(i);
        }
        atual = p;
      });
      linhas.push(atual);
    });
    return linhas.length ? linhas : [""];
  }

  function num(x) {
    var v = Math.round(x * 1000) / 1000;
    return (Object.is(v, -0) ? 0 : v).toString();
  }
  function cor(c) { return c.map(function (x) { return num(Math.min(1, Math.max(0, x))); }).join(" "); }
  function literal(bytes) { return "(" + bytes.replace(/[\\()]/g, "\\$&").replace(/\r/g, "\\r").replace(/\n/g, "\\n") + ")"; }
  function utf16(s) {
    var h = "FEFF";
    for (var i = 0; i < s.length; i++) h += ("0000" + s.charCodeAt(i).toString(16).toUpperCase()).slice(-4);
    return "<" + h + ">";
  }
  function bytesParaTexto(b) {
    var s = "", passo = 0x8000;
    for (var i = 0; i < b.length; i += passo) s += String.fromCharCode.apply(null, b.subarray(i, i + passo));
    return s;
  }

  /* Largura e altura de um JPEG (marcador SOF). */
  function dimensoesJPEG(b) {
    if (b[0] !== 0xFF || b[1] !== 0xD8) throw new Error("Arquivo não é JPEG.");
    var i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xFF) { i++; continue; }
      var m = b[i + 1];
      if (m === 0xFF) { i++; continue; }
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC)
        return { largura: (b[i + 7] << 8) | b[i + 8], altura: (b[i + 5] << 8) | b[i + 6], componentes: b[i + 9] };
      if (m === 0xD8 || (m >= 0xD0 && m <= 0xD7) || m === 0x01) { i += 2; continue; }
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    throw new Error("JPEG sem dimensões.");
  }

  /* Grade de células em RunLengthDecode: linhas = [[código, quantidade]...] de cima para baixo; cada célula vira um quadrado de
   * `vezes` × `vezes` pixels de 8 bits. */
  function corridas(linhas, vezes) {
    var out = [];
    linhas.forEach(function (lin) {
      var b = [];
      lin.forEach(function (p) {
        for (var n = p[1] * vezes; n > 0; n -= 128) {
          if (n === 1) b.push(0, p[0]);   // um pixel só: cópia literal
          else b.push(257 - Math.min(128, n), p[0]);
        }
      });
      for (var i = 0; i < vezes; i++) out.push.apply(out, b);
    });
    out.push(128);   // fim dos dados
    return new Uint8Array(out);
  }

  function documento(meta) {
    meta = meta || {};
    var paginas = [], atual = -1, imagens = [];
    var L = A4[0], A = A4[1];
    function cmd(s) {
      if (atual < 0) pagina();
      paginas[atual].push(s);
    }
    function pagina() { paginas.push([]); atual = paginas.length - 1; return atual; }
    function Y(y) { return A - y; }
    function estilo(o, temContorno) {
      var s = "";
      if (o.preencher) s += cor(o.preencher) + " rg ";
      if (temContorno && o.contorno) s += cor(o.contorno) + " RG " + num(o.espessura === undefined ? 0.5 : o.espessura) + " w ";
      return s;
    }
    function imagem(dic, bytes, x, y, w, h) {
      var nome = "Im" + (imagens.length + 1);
      imagens.push({ nome: nome, dic: dic, bytes: bytes });
      cmd("q " + num(w) + " 0 0 " + num(h) + " " + num(x) + " " + num(Y(y + h)) + " cm /" + nome + " Do Q");
    }
    function pintura(o, parImpar) {
      var f = parImpar ? "f*" : "f", b = parImpar ? "B*" : "B";
      if (o.preencher && o.contorno) return b;
      if (o.preencher) return f;
      return "S";
    }

    var doc = {
      L: L, A: A,
      pagina: pagina,
      irParaPagina: function (i) { atual = i; },
      numeroDePaginas: function () { return paginas.length; },
      paginaAtual: function () { return atual; },
      /* Página em branco na posição i (a partir de 0): as que estavam dali em diante andam uma casa. */
      inserirPagina: function (i) { paginas.splice(i, 0, []); if (atual >= i) atual++; },
      /* marca() guarda até onde a página atual foi desenhada; retirar(marca) apaga o que veio depois, nessa página. */
      marca: function () { return { pagina: atual, n: atual < 0 ? 0 : paginas[atual].length }; },
      retirar: function (m) { paginas[m.pagina].length = m.n; },
      largura: function (s, tam, negrito) { return larguraTexto(s, tam, negrito); },
      quebrar: function (s, largura, tam, negrito) { return quebrarTexto(s, largura, tam, negrito); },

      /* y = linha de base do texto, medida do topo da página.
         o: {tam, negrito, italico, cor, alinhar: 'centro'|'direita', entrePalavras: pontos a mais em cada espaço (texto justificado)} */
      texto: function (x, y, s, o) {
        o = o || {};
        var tam = o.tam || 10, negrito = !!o.negrito, ts = trechos(s, negrito);
        if (!ts.length) return 0;
        var w = 0;
        ts.forEach(function (t) { w += t.largura; });
        w = w * tam / 1000;
        if (o.alinhar === "centro") x -= w / 2;
        else if (o.alinhar === "direita") x -= w;
        var fonte = o.italico ? (negrito ? "F5" : "F4") : (negrito ? "F2" : "F1"), tw = o.entrePalavras || 0;
        var c = "BT " + cor(o.cor || [0.13, 0.11, 0.1]) + " rg 1 0 0 1 " + num(x) + " " + num(Y(y)) + " Tm " + (tw ? num(tw) + " Tw " : "");
        ts.forEach(function (t) {
          c += "/" + (t.fonte === "S" ? "F3" : fonte) + " " + num(t.nivel ? tam * CORPO_INDICE : tam) + " Tf " +
            (t.nivel ? num(tam * (t.nivel > 0 ? SOBE : DESCE)) + " Ts " : "") + literal(t.bytes) + " Tj " + (t.nivel ? "0 Ts " : "");
        });
        cmd(c + (tw ? "0 Tw " : "") + "ET");
        return w;
      },
      retangulo: function (x, y, w, h, o) {
        o = o || { contorno: [0, 0, 0] };
        cmd("q " + estilo(o, true) + num(x) + " " + num(Y(y + h)) + " " + num(w) + " " + num(h) + " re " + pintura(o) + " Q");
      },
      linha: function (x1, y1, x2, y2, o) {
        o = o || {};
        cmd("q " + cor(o.cor || [0, 0, 0]) + " RG " + num(o.espessura === undefined ? 0.5 : o.espessura) + " w " +
          (o.tracejado ? "[" + o.tracejado.map(num).join(" ") + "] 0 d " : "") +
          num(x1) + " " + num(Y(y1)) + " m " + num(x2) + " " + num(Y(y2)) + " l S Q");
      },
      /* Linha por vários pontos num traço só, com as pontas e as quinas arredondadas. */
      poligonal: function (pontos, o) {
        o = o || {};
        cmd("q " + cor(o.cor || [0, 0, 0]) + " RG " + num(o.espessura === undefined ? 0.5 : o.espessura) + " w 1 J 1 j " +
          pontos.map(function (p, i) { return num(p[0]) + " " + num(Y(p[1])) + (i ? " l" : " m"); }).join(" ") + " S Q");
      },
      circulo: function (x, y, r, o) {
        o = o || { preencher: [0, 0, 0] };
        var k = 0.5523 * r, cy = Y(y), p = function (a, b) { return num(a) + " " + num(b); };
        cmd("q " + estilo(o, true) + p(x + r, cy) + " m " +
          p(x + r, cy + k) + " " + p(x + k, cy + r) + " " + p(x, cy + r) + " c " +
          p(x - k, cy + r) + " " + p(x - r, cy + k) + " " + p(x - r, cy) + " c " +
          p(x - r, cy - k) + " " + p(x - k, cy - r) + " " + p(x, cy - r) + " c " +
          p(x + k, cy - r) + " " + p(x + r, cy - k) + " " + p(x + r, cy) + " c h " + pintura(o) + " Q");
      },
      /* aneis: [[[x, y], ...], ...] preenchidos pela regra par-ímpar (buracos funcionam) */
      caminho: function (aneis, o) {
        o = o || { contorno: [0, 0, 0] };
        var c = "q " + estilo(o, true);
        aneis.forEach(function (anel) {
          anel.forEach(function (pt, i) { c += num(pt[0]) + " " + num(Y(pt[1])) + (i ? " l " : " m "); });
          c += "h ";
        });
        cmd(c + pintura(o, true) + " Q");
      },
      imagemJPEG: function (bytes, x, y, w, h) {
        var d = dimensoesJPEG(bytes);
        imagem("/Width " + d.largura + " /Height " + d.altura + " /ColorSpace " + (d.componentes === 1 ? "/DeviceGray" : "/DeviceRGB") +
          " /BitsPerComponent 8 /Filter /DCTDecode", bytes, x, y, w, h);
      },
      /* Mapa de classes sem perda: linhas = corridas [código, quantidade] de cada linha da grade, de cima para baixo; paleta[código] =
         [r, g, b] de 0 a 255. O código 0 fica transparente. As células são ampliadas antes, para o leitor não borrar as bordas. */
      imagemIndexada: function (linhas, paleta, x, y, w, h) {
        function celulas(lin) { return lin.reduce(function (s, p) { return s + p[1]; }, 0); }
        var nx = celulas(linhas[0]), ny = linhas.length, f = Math.max(1, Math.ceil(600 / Math.max(nx, ny)));
        if (linhas.some(function (l) { return celulas(l) !== nx; })) throw new Error("Grade com linhas de tamanhos diferentes.");
        var hex = paleta.map(function (c) { return c.map(function (v) { return ("0" + v.toString(16)).slice(-2).toUpperCase(); }).join(""); }).join("");
        imagem("/Width " + nx * f + " /Height " + ny * f + " /ColorSpace [/Indexed /DeviceRGB " + (paleta.length - 1) + " <" + hex +
          ">] /BitsPerComponent 8 /Mask [0 0] /Filter /RunLengthDecode", corridas(linhas, f), x, y, w, h);
      },

      bytes: function () {
        var partes = [], tam = 0, offsets = [];
        function escrever(s) { partes.push(s); tam += s.length; }
        var nObj = 0, objs = [];
        function reservar() { nObj++; objs.push(null); return nObj; }
        function definir(n, corpo) { objs[n - 1] = corpo; }

        var catalogo = reservar(), arvore = reservar(), f1 = reservar(), f2 = reservar(), f3 = reservar(), f4 = reservar(), f5 = reservar();
        definir(f1, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
        definir(f2, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
        definir(f3, "<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>");
        // itálicos: mesmas larguras das fontes retas
        definir(f4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>");
        definir(f5, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>");
        var xobjs = imagens.map(function (im) {
          var n = reservar();
          definir(n, { dic: "<< /Type /XObject /Subtype /Image " + im.dic + " /Length " + im.bytes.length + " >>", fluxo: bytesParaTexto(im.bytes) });
          return "/" + im.nome + " " + n + " 0 R";
        });
        var kids = paginas.map(function (conteudo) {
          var pg = reservar(), cs = reservar(), fluxo = conteudo.join("\n");
          definir(cs, { dic: "<< /Length " + fluxo.length + " >>", fluxo: fluxo });
          definir(pg, "<< /Type /Page /Parent " + arvore + " 0 R /MediaBox [0 0 " + num(L) + " " + num(A) + "] /Contents " + cs + " 0 R >>");
          return pg + " 0 R";
        });
        definir(arvore, "<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + kids.length +
          " /Resources << /Font << /F1 " + f1 + " 0 R /F2 " + f2 + " 0 R /F3 " + f3 + " 0 R /F4 " + f4 + " 0 R /F5 " + f5 + " 0 R >>" +
          (xobjs.length ? " /XObject << " + xobjs.join(" ") + " >>" : "") + " /ProcSet [/PDF /Text /ImageC] >> >>");
        definir(catalogo, "<< /Type /Catalog /Pages " + arvore + " 0 R >>");
        var info = reservar(), agora = meta.data ? new Date(meta.data) : new Date(), d = agora.toISOString();
        var dataPDF = "D:" + d.slice(0, 4) + d.slice(5, 7) + d.slice(8, 10) + d.slice(11, 13) + d.slice(14, 16) + d.slice(17, 19) + "Z";
        definir(info, "<< " + (meta.titulo ? "/Title " + utf16(meta.titulo) + " " : "") + (meta.autor ? "/Author " + utf16(meta.autor) + " " : "") +
          (meta.assunto ? "/Subject " + utf16(meta.assunto) + " " : "") + (meta.palavras ? "/Keywords " + utf16(meta.palavras) + " " : "") + "/Creator " + utf16(meta.criador || "GeoMaker Solo") +
          " /Producer " + utf16("GeoMaker Solo (gerador de PDF offline)") + " /CreationDate (" + dataPDF + ") >>");

        escrever("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
        objs.forEach(function (o, i) {
          offsets.push(tam);
          if (typeof o === "string") escrever((i + 1) + " 0 obj\n" + o + "\nendobj\n");
          else escrever((i + 1) + " 0 obj\n" + o.dic + "\nstream\n" + o.fluxo + "\nendstream\nendobj\n");
        });
        var xref = tam;
        escrever("xref\n0 " + (nObj + 1) + "\n0000000000 65535 f \n" + offsets.map(function (o) {
          return ("0000000000" + o).slice(-10) + " 00000 n \n";
        }).join(""));
        escrever("trailer\n<< /Size " + (nObj + 1) + " /Root " + catalogo + " 0 R /Info " + info + " 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
        var s = partes.join(""), out = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
        return out;
      }
    };
    return doc;
  }

  return { A4: A4, documento: documento, dimensoesJPEG: dimensoesJPEG, larguraTexto: larguraTexto, naoRepresentaveis: naoRepresentaveis };
});
