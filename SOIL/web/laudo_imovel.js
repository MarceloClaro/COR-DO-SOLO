/*
 * GeoMaker Solo – seção "Imóvel, mapa síntese e divisão da área por melhor uso" do laudo (docs/IMOVEL_USO_ESPEC.md, L1 a L7).
 *
 * Só apresenta o que GeoImovel.analisar calculou (ctx.territorio.imovel) e explica cada número: de onde veio o polígono, como a área foi
 * dividida, o que a lei e o relevo permitem em cada parte e onde tirar as próximas amostras. Sem a divisão, a seção não some: diz por
 * quê e o que fazer. O relatorio.js passa os formatos, as cores e a seção da água em criar(u) e continua sendo o único dono da
 * diagramação.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./imovel.js"));
  else raiz.GeoLaudoImovel = fabrica(raiz.GeoImovel);
})(typeof self !== "undefined" ? self : this, function (Imovel) {
  "use strict";

  var MAX_VERTICES = 120, LAVOURA = [5, 6], PASTAGEM = 4, SO_PASTAGEM = ["Pastagens", "Eucalipto"];
  var SITUACAO_CAR = { AT: "ativa", PE: "pendente", SU: "suspensa", CA: "cancelada" };
  var ROTULO = { car: "CAR", sigef: "SIGEF" };
  // cores e medidas do mapa síntese (pontos)
  var CONTORNO = [0.08, 0.08, 0.08], AGUA = [0.12, 0.35, 0.78], CURVA = [0.55, 0.35, 0.17], AMOSTRA = [0.78, 0, 0], BRANCO = [1, 1, 1];
  var MARGEM_LAT = 36, ALTURA_MAX = 350, RAIO_NUMERO = 5.6, LETRA = 8;

  function dividida(z) { return !!z && z.situacao === "ok"; }
  function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
  function contar(n, um, varios) { return n + " " + (n === 1 ? um : varios); }

  function criar(u) {
    var fmt = u.fmt, NA = u.NA, milhar = u.agua.milhar;
    function ha(x) { return milhar(x, 1) + " ha"; }
    function parte(x) { return fmt(x, 1) + "%"; }
    function metros(m) { return m < 1000 ? fmt(m, 0) + " m" : fmt(m / 1000, 1) + " km"; }
    function classe(z, codigo) { return z.classes.filter(function (c) { return c.codigo === codigo; })[0]; }
    function area(z, codigos) { return codigos.reduce(function (s, c) { return s + classe(z, c).ha; }, 0); }
    function territorio(ctx) { return ctx.territorio && ctx.territorio.lev ? ctx.territorio : null; }
    function codigo(im) { return im.codigo === null ? "sem código" : String(im.codigo); }
    /* "imóvel CE-... do CAR", "parcela ... do SIGEF" ou "janela de 1 km em volta da amostra", com o artigo pedido. */
    function nome(z, artigo) {
      return z.fonte === "janela" ? (artigo || "") + "janela de 1 km em volta da amostra" : z.fonte === "sigef" ? (artigo || "") + "parcela " + codigo(z.imovel) + " do SIGEF" :
        (artigo ? artigo.replace("a", "o") : "") + "imóvel " + codigo(z.imovel) + " do CAR";
    }
    function situacao(z) {
      var s = z.imovel.situacao_cadastro;
      return s === null ? "não informada" : z.fonte === "car" ? SITUACAO_CAR[s] || String(s) : String(s).toLowerCase();
    }

    // ------------------------------------------------------------------ sem divisão --
    /* Por que não há divisão e o que fazer; null quando há. */
    function semDivisao(ctx, temPonto) {
      var t = territorio(ctx), z = t ? t.imovel : null;
      if (!temPonto) {
        return { motivo: "a análise está sem coordenadas, e o polígono do imóvel, o relevo e a drenagem são consultados pela posição.",
          fazer: "Registre a posição pelo GNSS do aparelho ou digite as coordenadas e faça a análise com internet." };
      }
      if (!t) {
        return { motivo: "o levantamento do território não foi feito para este ponto, e é dele que saem o polígono do imóvel, o relevo e a drenagem.",
          fazer: "Abra a análise com internet, espere os mapas do território e emita o laudo de novo." };
      }
      if (!z) {
        return { motivo: "o levantamento deste ponto foi salvo por uma versão anterior do aplicativo, que ainda não dividia a área.",
          fazer: "Com internet, toque em “Consultar de novo” no levantamento do território e emita o laudo de novo." };
      }
      if (dividida(z)) return null;
      if (z.situacao === "sem_celulas") {
        return { motivo: "o polígono do cadastro tem " + milhar(1e4 * z.area_ha) + " m² e é menor que uma célula da grade, de " + fmt(z.celula_m, 0) + " m de lado: não há o que dividir.",
          fazer: "Confira no recibo do CAR ou no SIGEF se o polígono do ponto é mesmo o do imóvel." };
      }
      return { motivo: "a divisão não foi concluída" + (z.motivo ? " (" + z.motivo + ")" : "") + ".",
        fazer: "Com internet, toque em “Consultar de novo” no levantamento do território e emita o laudo de novo." };
    }

    // ------------------------------------------------------------------ 1: polígono --
    function aneis(z) { return z.geometria.reduce(function (s, poli) { return s.concat(poli); }, []); }
    function limites(z) {
      var c = [Infinity, Infinity, -Infinity, -Infinity];
      aneis(z).forEach(function (a) {
        a.forEach(function (v) { c = [Math.min(c[0], v[0]), Math.min(c[1], v[1]), Math.max(c[2], v[0]), Math.max(c[3], v[1])]; });
      });
      return c;
    }
    function origem(d, z, cit) {
      var im = z.imovel, janela = z.fonte === "janela", car = z.fonte === "car", c = limites(z), grau = function (v) { return fmt(v, 6) + "°"; };
      var total = aneis(z).reduce(function (s, a) { return s + a.length - 1; }, 0), outra = car ? "sigef" : "car", mostra = !janela && total <= MAX_VERTICES;
      d.subsecao("Polígono analisado");
      if (janela) {
        d.paragrafo("O aplicativo procurou, pela posição da amostra, o polígono do imóvel no Cadastro Ambiental Rural (CAR) " + cit.c("sfb") + " e no Sistema de Gestão Fundiária (SIGEF) do INCRA " +
          cit.c("incra_sigef") + ". Nenhum dos dois trouxe um polígono que pudesse ser usado, pelos motivos do Quadro " + (d.contagem.Quadro + 1) + ". A análise ficou então numa janela de 1.000 m × 1.000 m " +
          "centrada na amostra. Ela mostra o entorno do ponto, mas não é o imóvel: as áreas e as glebas valem só dentro da janela.");
      } else {
        d.paragrafo("O ponto da amostra está dentro " + (car ? "de um imóvel do Cadastro Ambiental Rural (CAR), em situação " + situacao(z) + " no cadastro " + cit.c("sfb") + ". O polígono é o que foi declarado na inscrição." :
          "de uma parcela do Sistema de Gestão Fundiária (SIGEF) do INCRA, com a situação " + situacao(z) + " " + cit.c("incra_sigef") + ". O polígono é o da certificação do georreferenciamento.") +
          " A área calculada no elipsoide do SIRGAS 2000 é de " + ha(z.area_ha) + (im.area_declarada_ha === null ? "" : "; a do cadastro, de " + ha(im.area_declarada_ha)) +
          ". O cálculo segue " + cit.n("chamberlain2007") + ", com a latitude autálica de " + cit.n("snyder1987") + ", que preserva a área.");
      }
      d.pares([
        ["Origem", janela ? "Janela de 1.000 m × 1.000 m centrada na amostra (não é o imóvel)" : car ? "Cadastro Ambiental Rural (CAR), consultado no SICAR" : "Sistema de Gestão Fundiária (SIGEF), do INCRA"],
        janela ? ["CAR (SICAR)", im.motivos.car] : ["Código", codigo(im)],
        janela ? ["SIGEF (INCRA)", im.motivos.sigef] : ["Situação no cadastro", situacao(z)],
        ["Área calculada", ha(z.area_ha)],
        janela || im.area_declarada_ha === null ? null : ["Área no cadastro", ha(im.area_declarada_ha)],
        car && im.modulos_fiscais !== null ? ["Tamanho", fmt(im.modulos_fiscais, 2) + " módulos fiscais"] : null,
        janela ? null : [ROTULO[outra], im.motivos[outra] || "o ponto também está num polígono do " + ROTULO[outra] + " (ver o alerta)"],
        ["Limite norte", grau(c[3])], ["Limite sul", grau(c[1])], ["Limite leste", grau(c[2])], ["Limite oeste", grau(c[0])],
        janela ? null : ["Vértices", contar(total, "vértice", "vértices") + (mostra ? ", na Tabela " + (d.contagem.Tabela + 1) :
          ": a lista completa sai no arquivo GeoJSON do aplicativo (botão “Baixar o mapa (GeoJSON)”)")]
      ], { titulo: "Origem e limites do polígono analisado", fonte: janela ? "calculado pelo aplicativo " + cit.c("claro") + "." :
        "elaborado pelo aplicativo " + cit.c("claro") + " com o polígono do " + ROTULO[z.fonte] + " " + cit.c(car ? "sfb" : "incra_sigef") + ".",
      notas: ["latitude e longitude em graus decimais, datum SIRGAS 2000; os valores negativos indicam o sul e o oeste."] });
      if (z.alertas.length) {
        d.paragrafo("Alertas da divisão:", { depois: 3 });
        d.alineas(z.alertas);
      }
      if (mostra) vertices(d, z, cit);
    }
    /* L6: todos os vértices, três por linha; com mais de um anel, cada um ganha uma letra. */
    function vertices(d, z, cit) {
      var lista = [], as = aneis(z), notas = ["graus decimais, datum SIRGAS 2000. A tabela copia o cadastro e não substitui a planta e o memorial descritivo do imóvel."];
      as.forEach(function (a, i) {
        a.slice(0, -1).forEach(function (v, k) { lista.push([(as.length > 1 ? String.fromCharCode(65 + i % 26) : "") + (k + 1), fmt(v[1], 6), fmt(v[0], 6)]); });
      });
      if (as.length > 1) notas.push("cada letra é um contorno fechado do polígono (uma parte do imóvel ou uma área excluída dele).");
      var linhas = [];
      for (var i = 0; i < lista.length; i += 3) linhas.push(lista[i].concat(lista[i + 1] || ["", "", ""], lista[i + 2] || ["", "", ""]));
      var tres = [{ t: "Vértice", w: 0.095, a: "c" }, { t: "Latitude", w: 0.118, a: "d" }, { t: "Longitude", w: 0.12, a: "d" }];
      d.tabela(tres.concat(tres, tres), linhas, { titulo: "Vértices do polígono", tam: 9, fonte: ROTULO[z.fonte] + " " + cit.c(z.fonte === "car" ? "sfb" : "incra_sigef") + ", consultado pelo aplicativo.", notas: notas });
    }

    // --------------------------------------------------------------- 2: mapa síntese --
    /* Coordenadas redondas entre ini e fim, no máximo cinco. */
    function marcas(ini, fim) {
      var p = [0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2].filter(function (x) { return (fim - ini) / x <= 5; })[0] || 0.5, out = [];
      for (var k = Math.ceil(ini / p); k * p <= fim; k++) out.push({ v: k * p, t: fmt(k * p, p < 0.001 ? 4 : p < 0.01 ? 3 : p < 0.1 ? 2 : 1) + "°" });
      return out;
    }
    function comprimento(linha) {
      var s = 0;
      for (var i = 1; i < linha.length; i++) s += Math.sqrt(Math.pow(linha[i][0] - linha[i - 1][0], 2) + Math.pow(linha[i][1] - linha[i - 1][1], 2));
      return s;
    }
    /* Escala, posição e o que cabe no mapa, em pontos a partir do canto da moldura: { m, esc, w, h, x(cel), y(cel), numeros, fora, altitudes }. */
    function medidas(d, z) {
      var m = Imovel.desenho(z), q = m.moldura, esc = Math.min((d.W - MARGEM_LAT) / (q[2] - q[0]), ALTURA_MAX / (q[3] - q[1]));
      var o = { m: m, esc: esc, w: (q[2] - q[0]) * esc, h: (q[3] - q[1]) * esc, numeros: [], fora: [], altitudes: [],
        x: function (c) { return (c - q[0]) * esc; }, y: function (c) { return (c - q[1]) * esc; } };
      var ocupados = [[o.x(m.ponto[0]), o.y(m.ponto[1])]], r = RAIO_NUMERO;
      function livre(x, y) {
        if (x > o.w - 24 - r && y < 33 + r) return false;                       // seta do norte
        if (x < 0.32 * o.w + 34 + r && y > o.h - 25 - r) return false;          // escala gráfica
        return ocupados.every(function (p) { return Math.pow(p[0] - x, 2) + Math.pow(p[1] - y, 2) >= 4 * r * r; });
      }
      m.numeros.forEach(function (n) {
        // o quadrado de lado 2 × folga em volta do ponto cabe na gleba: o número pode andar dentro dele para não cobrir outro
        var x0 = o.x(n.x), y0 = o.y(n.y), solto = Math.max(0, n.folga * esc - r), achou = null;
        if (n.folga * esc >= 0.6 * r) {
          [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].forEach(function (v) {
            if (!achou && livre(x0 + v[0] * solto, y0 + v[1] * solto)) achou = [x0 + v[0] * solto, y0 + v[1] * solto];
          });
        }
        if (achou) { ocupados.push(achou); o.numeros.push({ n: n.n, x: achou[0], y: achou[1] }); } else o.fora.push(n.n);
      });
      var maior = {};
      m.curvas.forEach(function (c) {
        var l = comprimento(c.pontos);
        if (!maior[c.altitude_m] || l > maior[c.altitude_m].l) maior[c.altitude_m] = { l: l, pontos: c.pontos };
      });
      Object.keys(maior).forEach(function (a) {   // a altitude vai no meio da maior parte de cada curva
        var c = maior[a], soma = 0, k = 1;
        if (c.l * esc < 60) return;
        while (k < c.pontos.length - 1 && (soma += comprimento([c.pontos[k - 1], c.pontos[k]])) < c.l / 2) k++;
        var x = o.x(c.pontos[k][0]), y = o.y(c.pontos[k][1]);
        if (x > 10 && x < o.w - 10 && y > 6 && y < o.h - 6 && livre(x, y)) { o.altitudes.push({ t: fmt(Number(a), 0), x: x, y: y }); ocupados.push([x, y]); }
      });
      return o;
    }
    function itensLegenda(doc, z) {
      var itens = z.classes.filter(function (c) { return c.celulas; }).map(function (c) {
        return { t: c.nome + ": " + ha(c.ha) + " (" + parte(c.pct) + ")", desenhar: function (x, y) {
          doc.retangulo(x, y - 7, 11, 8, { preencher: u.rgb255(c.cor), contorno: [0.45, 0.45, 0.45], espessura: 0.3 });
        } };
      });
      function traco(cor, espessura) { return function (x, y) { doc.linha(x, y - 3, x + 11, y - 3, { cor: cor, espessura: espessura }); }; }
      itens.push({ t: z.fonte === "janela" ? "limite da janela" : "limite do polígono", desenhar: traco(CONTORNO, 1.3) });
      if (z.trechos_desenho.length) itens.push({ t: "curso d'água (BHO)", desenhar: traco(AGUA, 1.2) });
      if (z.curvas && z.curvas.linhas.length) itens.push({ t: "curva de nível a cada " + fmt(z.curvas.intervalo_m, 0) + " m (altitude em metros)", desenhar: traco(CURVA, 0.5) });
      itens.push({ t: "número da gleba", desenhar: function (x, y) { doc.circulo(x + 5.5, y - 3, 4.4, { preencher: BRANCO, contorno: CONTORNO, espessura: 0.5 }); } });
      itens.push({ t: "ponto da amostra", desenhar: function (x, y) { doc.circulo(x + 5.5, y - 3, 3.2, { preencher: AMOSTRA }); } });
      return itens;
    }
    /* Distribui a legenda em linhas; sem `desenhar`, só mede a altura. */
    function legenda(doc, itens, x, y, w, desenhar) {
      var xi = x, yi = y + LETRA;
      itens.forEach(function (it) {
        var larg = 15 + doc.largura(it.t, LETRA) + 12;
        if (xi > x && xi + larg - 12 > x + w) { xi = x; yi += 12; }
        if (desenhar) { it.desenhar(xi, yi); doc.texto(xi + 15, yi, it.t, { tam: LETRA }); }
        xi += larg;
      });
      return yi + 4 - y;
    }
    function mapa(d, doc, z, ctx, cit) {
      var o = medidas(d, z), g = z.grade, itens = itensLegenda(doc, z), altura = o.h + 14 + legenda(doc, itens, d.M, 0, d.W, false), m = o.m, paleta = [[255, 255, 255]];
      var janela = z.fonte === "janela", car = z.fonte === "car";
      z.classes.forEach(function (c) { paleta[c.codigo] = c.cor; });
      d.subsecao("Mapa síntese", altura + 60);
      d.paragrafo("A Figura " + (d.contagem.Figura + 1) + " junta num só desenho o limite " + (janela ? "da janela" : "do imóvel") + ", as classes de uso, as glebas numeradas, " + (m.drenagem.length ? "os cursos d'água, " : "") +
        (m.curvas.length ? "as curvas de nível " : "") + "e o ponto da amostra. " + (m.drenagem.length || !z.drenagem_disponivel ? "" : "Nenhum curso d'água da base da ANA passa por ela. ") +
        "A área foi dividida em células de " + fmt(z.celula_m, 0) + " m × " + fmt(z.celula_m, 0) + " m, e cada célula tem a cor da sua classe.");
      d.figura("Mapa síntese " + nome(z, "da ") + ": classes de uso, glebas, drenagem e relevo", altura, function (x, y) {
        var xf = x + MARGEM_LAT + (d.W - MARGEM_LAT - o.w) / 2;
        function pt(c) { return [xf + o.x(c[0]), y + o.y(c[1])]; }
        doc.retangulo(xf, y, o.w, o.h, { preencher: [0.985, 0.98, 0.97] });
        doc.imagemIndexada(g.linhas, paleta, xf + o.x(0), y + o.y(0), m.nx * o.esc, m.ny * o.esc);
        m.curvas.forEach(function (c) { doc.poligonal(c.pontos.map(pt), { cor: CURVA, espessura: 0.4 }); });
        m.drenagem.forEach(function (c) { doc.poligonal(c.map(pt), { cor: AGUA, espessura: 1.2 }); });
        m.contorno.forEach(function (c) { doc.poligonal(c.map(pt), { cor: CONTORNO, espessura: 1.3 }); });
        o.altitudes.forEach(function (a) {
          var w = doc.largura(a.t, 5.5) + 2;
          doc.retangulo(xf + a.x - w / 2, y + a.y - 3.3, w, 6.2, { preencher: BRANCO });
          doc.texto(xf + a.x, y + a.y + 1.8, a.t, { tam: 5.5, cor: CURVA, alinhar: "centro" });
        });
        o.numeros.forEach(function (n) {
          doc.circulo(xf + n.x, y + n.y, RAIO_NUMERO, { preencher: BRANCO, contorno: CONTORNO, espessura: 0.6 });
          doc.texto(xf + n.x, y + n.y + 2.5, String(n.n), { tam: 7, negrito: true, alinhar: "centro" });
        });
        var p = pt(m.ponto);
        doc.circulo(p[0], p[1], 4.6, { preencher: BRANCO });
        doc.circulo(p[0], p[1], 3.4, { preencher: AMOSTRA });
        doc.retangulo(xf, y, o.w, o.h, { contorno: [0.4, 0.38, 0.36], espessura: 0.6 });
        marcas(g.lon0 + m.moldura[0] * g.dlon, g.lon0 + m.moldura[2] * g.dlon).forEach(function (k) {
          var xm = xf + o.x((k.v - g.lon0) / g.dlon);
          doc.linha(xm, y + o.h, xm, y + o.h + 3, { espessura: 0.5 });
          doc.texto(xm, y + o.h + 10, k.t, { tam: 6.5, alinhar: "centro" });
        });
        marcas(g.lat0 - m.moldura[3] * g.dlat, g.lat0 - m.moldura[1] * g.dlat).forEach(function (k) {
          var ym = y + o.y((g.lat0 - k.v) / g.dlat);
          doc.linha(xf - 3, ym, xf, ym, { espessura: 0.5 });
          doc.texto(xf - 5, ym + 2.3, k.t, { tam: 6.5, alinhar: "direita" });
        });
        u.norteEEscala(doc, xf, y, o.w, o.h, z.celula_m / o.esc);
        return o.h + 14 + legenda(doc, itens, x, y + o.h + 14, d.W, true);
      }, { fonte: "elaborado pelo aplicativo " + cit.c("claro") + (janela ? " com" : " com o polígono do " + ROTULO[z.fonte] + " " + cit.c(car ? "sfb" : "incra_sigef") + ",") +
        " a drenagem da Base Hidrográfica Ottocodificada " + cit.c("ana_bho") + " e o relevo do modelo digital de elevação " + cit.c("terrain") + ".",
      notas: ["projeção plana local; latitude e longitude na moldura, datum SIRGAS 2000."].concat(!o.fora.length ? [] :
        [(o.fora.length === 1 ? "a gleba " + o.fora[0] + " é estreita demais" : "as glebas " + listar(o.fora) + " são estreitas demais") + " para o número na figura; a posição está na tabela das glebas."]) });
    }

    // ---------------------------------------------------------------- 3: síntese --
    function sintese(d, z, ctx, cit, temPonto) {
      var t = territorio(ctx), lev = t.lev, mun = lev.municipio, res = ctx.res, top = res.classes[0], ped = lev.pedologia, geol = lev.geologia, bio = lev.biomassa;
      var b = t.geo ? t.geo.bacia : null, rec = u.correcao(ctx), app = "análise deste laudo";
      var veg = lev.resultados.filter(function (r) { return r.id === "vegetacao" && r.situacao === "ok" && r.n; })[0];
      var alertas = lev.resultados.filter(function (r) { return r.alerta; }).map(function (r) { return r.camada; });
      var agua = u.agua.linhaTexto(ctx, temPonto), rio = b && b.situacao === "ok" ? b.proximo : null, aptas = aptasDe(res);
      var L = [];
      function por(rotulo, texto, fonte) { L.push([{ t: rotulo, negrito: true }, texto, fonte]); }
      if (mun || res.bioma.nome) por("Município e bioma", (mun ? mun.nome + " – " + mun.uf : "município sem resposta") + (res.bioma.nome ? "; bioma " + res.bioma.nome : ""), cit.n("ibge2004"));
      por("Solo da amostra", u.nomeSiBCS(top) + ", com " + u.pct(top.prob) + " de chance; textura " + res.composicao.grupo_textural, app);
      if (ped) por("Solo no mapa do IBGE", ped.legenda + (ped.simbolo && ped.simbolo !== "—" && ped.legenda.indexOf(ped.simbolo) !== 0 ? " (" + ped.simbolo + ")" : ""), cit.n("ibgebdia"));
      if (geol) por("Geologia", "Unidade " + geol.unidade + " (" + geol.sigla + ")" + (geol.litos.length ? ": " + geol.litos.join(", ") : "; litologia não informada na carta"), cit.n("ibgebdia"));
      if (veg) por("Vegetação", veg.texto + (bio && bio.ndvi ? " " + bio.ndvi.texto : ""), cit.n("ibgebdia") + (bio && bio.ndvi ? " e " + cit.n(u.refNdvi(t)) : ""));
      if (b && b.situacao === "ok") {
        por("Bacia hidrográfica", (b.micro ? b.micro.nome : b.meso ? b.meso.nome : "divisão sem resposta") +
          (rio ? "; curso d'água mais próximo da amostra: " + (rio.rio || "trecho sem nome") + ", a " + metros(rio.distancia_m) : ""), cit.n("ana_bho"));
      }
      por("Cursos d'água na área", z.drenagem_m === null ? "a base da ANA não respondeu" : z.drenagem_m > 0 ? metros(z.drenagem_m) + " de cursos d'água" : "nenhum curso d'água da base dentro da área", cit.n("ana_bho"));
      if (z.altitude) por("Relevo", "altitude de " + u.agua.entre(z.altitude.min_m, z.altitude.max_m, 0) + " m; declive médio de " + parte(z.declive.medio_pct) + " e máximo de " + parte(z.declive.max_pct), cit.n("terrain") + "; " + cit.n("horn"));
      if (agua) por("Água no solo", agua.replace(/^\*[^*]+\*[^:]*: /, "").replace(/\.$/, ""), "seção anterior deste laudo");
      por("Correção do solo", rec.calagem.dose_t_ha > 0 ? "calagem de " + fmt(rec.calagem.dose_t_ha, 1) + " t/ha para " + u.nomeComum(rec.cultura) : "calagem não necessária para " + u.nomeComum(rec.cultura), app);
      por("Culturas aptas", aptas.length ? listar(aptas.map(u.nomeComum)) : "nenhuma com aptidão alta ou média", app);
      por("Camadas oficiais", alertas.length ? "alerta em " + listar(alertas) : "nenhum alerta nas camadas que responderam", "seção 3 deste laudo");
      d.subsecao("Síntese das informações levantadas");
      d.paragrafo("O Quadro " + (d.contagem.Quadro + 1) + " reúne o que este laudo levantou sobre " + (z.fonte === "janela" ? "o entorno da amostra" : "o imóvel") + ". Solo, correção e culturas valem no ponto da amostra; relevo e cursos d'água, na área do mapa.");
      d.tabela([{ t: "Informação", w: 0.2 }, { t: "Resultado", w: 0.54 }, { t: "Fonte", w: 0.26 }], L,
        { tipo: "Quadro", titulo: "Síntese das informações levantadas", fonte: "elaborado pelo aplicativo " + cit.c("claro") + " a partir das fontes indicadas." });
    }

    // ------------------------------------------------------------- 4: áreas e uso --
    function aptasDe(res) { return res.culturas.filter(function (c) { return c.final === "Alta" || c.final === "Média"; }).map(function (c) { return c.nome; }); }
    function glebaDaAmostra(z) { return z.glebas.lista.filter(function (g) { return g.com_ponto; })[0] || null; }
    /* "na gleba 3 (lavouras anuais e perenes)", "num fragmento de ..." ou null (ponto sem classe). */
    function ondeEsta(z) {
      var g = glebaDaAmostra(z), c = z.ponto_classe === null ? null : classe(z, z.ponto_classe);
      if (!c) return null;
      return g ? "na gleba " + g.n + " (" + c.nome + ")" : c.codigo === 8 ? "fora da janela do relevo" : "num fragmento da classe “" + c.nome + "”";
    }
    function areas(d, z, ctx, cit) {
      var com = z.classes.filter(function (c) { return c.celulas; }), sem = z.classes.filter(function (c) { return !c.celulas && c.codigo !== 8; });
      var base = {}, seco = false, aptas = aptasDe(ctx.res), perenes = aptas.filter(function (n) { return SO_PASTAGEM.indexOf(n) >= 0; }), onde = ondeEsta(z), usos = [];
      u.dados().imovel.classes.forEach(function (c) { base[c.codigo] = c.uso; });
      com.forEach(function (c) { if (c.uso !== base[c.codigo]) seco = true; });
      d.subsecao("Áreas e uso indicado por classe");
      d.paragrafo("O Quadro " + (d.contagem.Quadro + 1) + " separa o que a lei reserva e o que o relevo permite. A Lei nº 12.651 " + cit.c("brasil2012") + " protege a faixa dos cursos d'água e as encostas com declive acima de 100% (45°) " +
        "e restringe o uso entre 46,6% e 100% (de 25° a 45°). No resto, o limite vem das classes de declive do manual de capacidade de uso " + cit.c("lepsch2015") + ": até 5%, lavouras com práticas simples de conservação; de 5 a 15%, " +
        "lavouras com práticas complexas; de 15 a 46,6%, pastagem, silvicultura e sistemas agroflorestais." + (z.declive ? " O declive médio da área é de " + parte(z.declive.medio_pct) + ", e o maior, de " + parte(z.declive.max_pct) + "." : ""));
      d.tabela([{ t: "Cor", w: 0.06, a: "c" }, { t: "Classe", w: 0.21 }, { t: "Área (ha)", w: 0.1, a: "d" }, { t: "Parte (%)", w: 0.1, a: "d" }, { t: "Base", w: 0.15 }, { t: "Uso indicado", w: 0.38 }],
        com.map(function (c) { return [{ t: "", fundo: u.rgb255(c.cor) }, { t: c.nome, negrito: true }, milhar(c.ha, 1), fmt(c.pct, 1), c.artigo || NA, base[c.codigo]]; }),
        { tipo: "Quadro", titulo: "Áreas e uso indicado por classe", tam: 9, fonte: "calculado pelo aplicativo " + cit.c("claro") + " com a Lei nº 12.651 " + cit.c("brasil2012") + " e as classes de declive de " + cit.n("lepsch2015") + ".",
          notas: (sem.length ? ["sem área nesta divisão: " + sem.map(function (c) { return c.nome; }).join("; ") + "."] : []).concat(z.cobertura_relevo_pct < 100 ?
            ["o modelo de elevação cobre " + parte(z.cobertura_relevo_pct) + " da área."] : []) });
      if (seco) d.paragrafo(u.dados().imovel.textos.semiarido.trim());
      if (area(z, LAVOURA) > 0) {
        usos.push("nas classes de lavoura (" + ha(area(z, LAVOURA)) + "): " + (aptas.length ? listar(aptas.map(u.nomeComum)) : "nenhuma cultura teve aptidão alta ou média para o solo da amostra"));
      }
      if (area(z, [PASTAGEM]) > 0) {
        usos.push("na classe de pastagem, silvicultura e sistemas agroflorestais (" + ha(area(z, [PASTAGEM])) + "): " +
          (perenes.length ? listar(perenes.map(u.nomeComum)) : "nem pastagens nem eucalipto tiveram aptidão alta ou média para o solo da amostra") + "; lavoura só em casos especiais, com culturas permanentes que protejam o solo");
      }
      if (usos.length) {
        d.paragrafo("Culturas de aptidão alta ou média para o solo da amostra, pelo limite de cada classe:", { depois: 3 });
        d.alineas(usos);
        d.paragrafo("Essa aptidão vale no ponto da amostra" + (onde ? ", que está " + onde : "") + ". Nas outras glebas o solo pode ser outro: o limite dado pelo relevo continua, mas a cultura e a correção só devem ser escolhidas depois da " +
          "amostra própria de cada uma.");
      }
    }

    // --------------------------------------------------------- 5: glebas e amostras --
    function glebas(d, z, cit) {
      var G = z.glebas, T = u.dados().imovel.glebas, total = G.lista.reduce(function (s, g) { return s + (g.amostras || 0); }, 0), aqui = glebaDaAmostra(z);
      d.subsecao("Glebas e amostragem do solo");
      if (!G.lista.length) { d.paragrafo("Nenhuma mancha contínua de uma mesma classe chegou ao tamanho mínimo de " + ha(G.minimo_ha) + "."); return; }
      d.paragrafo("Gleba é a mancha contínua de uma mesma classe. A Tabela " + (d.contagem.Tabela + 1) + " traz " + (G.lista.length === 1 ? "a que tem" : "as " + G.lista.length + " que têm") + " pelo menos " + ha(G.minimo_ha) +
        ", da maior para a menor" + (G.demais.n ? "; as demais (" + contar(G.demais.n, "mancha", "manchas") + ", " + ha(G.demais.ha) + ") são pequenas demais para o que o modelo de relevo separa com segurança" : "") + ". O ponto de referência é o " +
        "lugar da gleba mais longe da borda: serve para chegar a ela com o GNSS do celular e para começar a amostragem.");
      d.tabela([{ t: "Gleba", w: 0.09, a: "c" }, { t: "Classe", w: 0.31 }, { t: "Área (ha)", w: 0.11, a: "d" }, { t: "Declive médio (%)", w: 0.13, a: "d" }, { t: "Ponto de referência (latitude; longitude)", w: 0.24, a: "c" }, { t: "Amostras compostas", w: 0.12, a: "d" }],
        G.lista.map(function (g) {
          return [{ t: String(g.n), negrito: true }, { t: classe(z, g.codigo).nome + (g.com_ponto ? " (gleba da amostra)" : ""), negrito: g.com_ponto }, milhar(g.ha, 1), g.declive_medio_pct === null ? NA : fmt(g.declive_medio_pct, 1),
            fmt(g.lat, 5) + "; " + fmt(g.lon, 5), g.amostras === null ? NA : String(g.amostras)];
        }).concat(G.demais.n ? [[NA, "Fragmentos", milhar(G.demais.ha, 1), NA, NA, NA]] : []),
        { titulo: "Glebas da divisão, pontos de referência e amostras de solo", tam: 9, fonte: "calculado pelo aplicativo " + cit.c("claro") + "; número de amostras segundo " + cit.n("embrapa_amostragem") + ".",
          notas: ["coordenadas em graus decimais, datum SIRGAS 2000. Sinal convencional utilizado: .. não se aplica dado numérico."] });
      d.paragrafo("Cada gleba de lavoura ou de pastagem é, pelo relevo, uma área homogênea. Para a amostra representar o terreno, " + cit.n("embrapa_amostragem") + " sugerem áreas de até " + T.amostra_max_ha + " ha e uma amostra composta de " +
        T.amostras_simples[0] + " a " + T.amostras_simples[1] + " amostras simples, colhidas em zigue-zague por toda a área, de 0 a 20 cm; antes de plantar culturas perenes, também de 20 a 40 cm. Dentro da gleba, separe ainda o que mudar de cor, " +
        "textura, drenagem, vegetação ou histórico de manejo. " + (total ? "Ao todo, as glebas da tabela pedem " + contar(total, "amostra composta", "amostras compostas") + ", uma para cada " + T.amostra_max_ha + " ha ou fração." : ""));
      d.paragrafo((aqui ? "A amostra deste laudo representa a gleba " + aqui.n + ", e não o resto da área. " : "A amostra deste laudo não caiu em nenhuma gleba da tabela. ") +
        "Os mesmos autores recomendam guardar o mapa das áreas homogêneas para acompanhar a fertilidade ao longo do tempo: o arquivo GeoJSON do aplicativo leva as glebas numeradas para o QGIS ou o Google Earth.");
    }

    // ------------------------------------------------------ 6: APP e Reserva Legal --
    function reserva(d, z, cit) {
      var rl = z.rl, k = z.consolidada, saiu = Object.keys(rl.origem).map(function (c) { return classe(z, Number(c)).nome.toLowerCase() + ", " + ha(rl.origem[c]); });
      var app = classe(z, 1).ha, encosta = classe(z, 2).ha, faixa = u.dados().imovel.app_hidrica_m;
      d.subsecao("Área de preservação permanente e Reserva Legal");
      d.paragrafo("Pela Lei nº 12.651 " + cit.c("brasil2012") + ", a faixa de " + faixa + " m de cada lado dos cursos d'água com menos de 10 m de largura é área de preservação permanente (art. 4º, I). " +
        (z.drenagem_disponivel ? app > 0 ? "No mapa ela ocupa " + ha(app) + "." : "Nenhum curso d'água da base da ANA passa a menos de " + faixa + " m da área do mapa." : "A base de drenagem da ANA não respondeu, e a faixa não foi calculada.") +
        (rl.percentual === null ? " O percentual da Reserva Legal não foi definido: " + rl.motivo + "." : " A Reserva Legal é de " + fmt(rl.percentual, 0) + "% da área do imóvel (" + rl.base + "): " + ha(rl.exigida_ha) + "."));
      if (rl.percentual !== null) {
        d.paragrafo("A mancha “Reserva Legal sugerida” do mapa é uma proposta de lugar, pelos critérios do art. 14: começa pelas terras mais frágeis e, entre elas, pelas mais perto da água, para ligar a reserva à faixa protegida. " +
          (z.fonte === "janela" ? "Na janela, a conta é só um exemplo: o percentual se aplica ao imóvel inteiro." : "Se já houver vegetação nativa em outro lugar do imóvel, a reserva deve ficar nela."));
      }
      d.pares([
        ["APP de curso d'água", z.drenagem_disponivel ? ha(app) + " (faixa de " + faixa + " m, art. 4º, I)" : "não calculada (sem resposta da base da ANA)"],
        ["APP de declividade", ha(encosta) + " (declive acima de 100%, art. 4º, V)"],
        ["Uso restrito", ha(classe(z, 3).ha) + " (declive de 46,6% a 100%, art. 11)"],
        ["Reserva Legal exigida", rl.percentual === null ? "não definida: " + rl.motivo : ha(rl.exigida_ha) + " (" + fmt(rl.percentual, 0) + "%, " + rl.base + ")"],
        rl.percentual === null ? null : ["Reserva Legal no mapa", ha(rl.sugerida_ha) + (saiu.length ? ", tirados de: " + saiu.join("; ") : "")],
        rl.percentual === null ? null : ["Com a APP no cômputo", (rl.falta_art15_ha > 0 ? "faltariam " + ha(rl.falta_art15_ha) + " além da APP. " : "a APP já cobriria a exigência. ") + rl.texto_art15],
        rl.texto_art67 ? ["Imóvel pequeno", rl.texto_art67] : null,
        k ? ["Área consolidada", "Onde o uso agropecuário já existia em 22/07/2008, a faixa a recompor é de " + k.texto + (k.ha === null ? "." : ": " + ha(k.ha) + ".")] : null
      ], { titulo: "Área de preservação permanente, uso restrito e Reserva Legal", fonte: "calculado pelo aplicativo " + cit.c("claro") + " com base na Lei nº 12.651 " + cit.c("brasil2012") + "." });
    }

    // ----------------------------------------------------------------------- seção --
    function secao(d, doc, ctx, cit, temPonto) {
      var falta = semDivisao(ctx, temPonto), z = falta ? null : ctx.territorio.imovel;
      d.secao("Imóvel, mapa síntese e divisão da área por melhor uso");
      if (falta) {
        d.paragrafo("A área não foi dividida por uso neste laudo: " + falta.motivo);
        d.paragrafo([{ t: "O que fazer: ", negrito: true }, { t: falta.fazer }]);
        return;
      }
      d.paragrafo("Esta seção mostra onde a amostra está dentro da área, o que a lei reserva, o que o relevo permite em cada parte e onde tirar as próximas amostras. É uma divisão técnica de triagem, para planejar o uso da terra: não é " +
        "desmembramento, loteamento nem georreferenciamento.");
      origem(d, z, cit);
      mapa(d, doc, z, ctx, cit);
      sintese(d, z, ctx, cit, temPonto);
      areas(d, z, ctx, cit);
      glebas(d, z, cit);
      reserva(d, z, cit);
      d.subsecao("Limitações");
      d.alineas(z.limitacoes);
    }

    /* Partes com área, para as frases curtas: "45,2 ha de lavouras; 12,0 ha de pastagem e agrofloresta...". */
    function partes(z) {
      return [[LAVOURA, "de lavouras"], [[PASTAGEM], "de pastagem, silvicultura e agrofloresta"], [[1, 2], "de APP"], [[3], "de uso restrito"], [[7], "de Reserva Legal sugerida"], [[8], "sem dado de relevo"]]
        .map(function (p) { var a = area(z, p[0]); return a > 0 ? ha(a) + " " + p[1] : null; }).filter(function (x) { return x; });
    }
    /* "imóvel do CAR que contém a amostra (163,9 ha)": sem o código, que é longo demais para o meio de uma frase. */
    function resumida(z) {
      return (z.fonte === "janela" ? "da janela de 1 km em volta da amostra" : z.fonte === "sigef" ? "da parcela do SIGEF que contém a amostra" : "do imóvel do CAR que contém a amostra") + ", de " + ha(z.area_ha) + ",";
    }
    function fraseFinal(ctx, temPonto) {
      var falta = semDivisao(ctx, temPonto), z = falta ? null : ctx.territorio.imovel, n = z ? z.glebas.lista.length : 0, aqui = z ? glebaDaAmostra(z) : null;
      if (falta) return "A área não foi dividida por uso: " + falta.motivo;
      return "A divisão por melhor uso " + resumida(z) + " resultou em " + listar(partes(z)) + ", em " + contar(n, "gleba numerada", "glebas numeradas") + ". " +
        (aqui ? "O solo descrito neste laudo vale para a gleba " + aqui.n + "; as outras precisam de amostra própria" : "O solo descrito neste laudo vale no ponto da amostra; as glebas precisam de amostra própria") +
        " antes da escolha da cultura e da correção.";
    }
    /* A frase do resumo; null sem a divisão. */
    function fraseResumo(ctx, temPonto) {
      var z = semDivisao(ctx, temPonto) ? null : ctx.territorio.imovel;
      return z ? "A divisão por melhor uso " + resumida(z) + " indicou " + listar(partes(z)) + "." : null;
    }
    /* L5: a linha do laudo em texto; null sem levantamento do território. */
    function linhaTexto(ctx, temPonto) {
      var falta = semDivisao(ctx, temPonto), t = territorio(ctx);
      if (!temPonto || !t) return null;
      if (falta) return "*Imóvel*: não dividido por uso (" + falta.motivo.replace(/\.$/, "") + ")";
      var z = t.imovel, rl = z.rl;
      return "*Imóvel" + (z.fonte === "janela" ? "*: sem polígono oficial no ponto; janela de 1 km" : " (" + ROTULO[z.fonte] + " " + codigo(z.imovel) + ")*:") + " " + (z.fonte === "janela" ? "(" + ha(z.area_ha) + ")" : ha(z.area_ha)) + "; " +
        partes(z).join("; ") + (rl.exigida_ha === null ? "" : "; Reserva Legal exigida: " + ha(rl.exigida_ha)) + "; " + contar(z.glebas.lista.length, "gleba", "glebas") + ".";
    }

    // o cartão do app usa as mesmas frases e os mesmos formatos
    return { secao: secao, fraseFinal: fraseFinal, fraseResumo: fraseResumo, linhaTexto: linhaTexto, semDivisao: semDivisao, situacao: situacao, ha: ha, parte: parte, metros: metros, ondeEsta: ondeEsta,
      regras: function () { return u.dados().imovel.glebas; } };
  }

  return { criar: criar, dividida: dividida };
});
