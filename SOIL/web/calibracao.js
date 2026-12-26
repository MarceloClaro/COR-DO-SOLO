/*
 * GeoMaker Solo – calibração da cor no celular (docs/CALIBRACAO_ESPEC.md).
 *
 * - Folha branca: confere a foto da folha no lugar da coleta, acha a folha na foto do solo e compara as duas.
 * - Aparelho: ajusta a cor de um celular com cores conhecidas (cartela, carta de Munsell) e mede o erro que sobra.
 * - Relatório: cada correção feita por causa do celular, com a fórmula, a conta desta foto e uma contraprova.
 *
 * Números e textos vêm de dados/calibracao.json. Gêmeo em Python: geomaker_solo/calibracao.py (contas iguais).
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./motor.js"), require("./pesquisa.js"));
  else raiz.GeoCalibracao = fabrica(raiz.GeoMotor, raiz.GeoPesquisa);
})(typeof self !== "undefined" ? self : this, function (M, P) {
  "use strict";

  var CANAIS = ["vermelho", "verde", "azul"], RAIO_PONTO = 0.012;

  function dados() { return M.dados().calibracao; }
  function numero(x) { return typeof x === "number" && isFinite(x) ? x : null; }
  function n(x, casas) { return x.toFixed(casas).replace("-0" + (casas ? "." + new Array(casas + 1).join("0") : ""), "0" + (casas ? "." + new Array(casas + 1).join("0") : "")).replace("-", "\u2212").replace(".", ","); }
  function pct(x, casas) { return n(100 * x, casas || 0) + "%"; }
  function inteiro(x) { return String(Math.round(x)).replace(/\B(?=(\d{3})+$)/g, "."); }
  function lab3(v) { return "L* " + n(v[0], 1) + "; a* " + n(v[1], 1) + "; b* " + n(v[2], 1); }
  function mediana(xs) {
    var o = xs.slice().sort(function (a, b) { return a - b; }), m = o.length >> 1;
    return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
  }
  function distancia(a, b) {
    return Math.sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]));
  }
  function doLinear(lin) { return lin.map(function (v) { return 255 * M.deLinear(v); }); }
  function emLinear(ref) { return [M.linear(ref[0] / 255), M.linear(ref[1] / 255), M.linear(ref[2] / 255)]; }

  // ------------------------------------------------------------- câmera --
  /* Tags EXIF (por número) → o que interessa à cor: aparelho, exposição e se o branco foi travado pela pessoa. */
  function camera(tags) {
    tags = tags || {};
    function texto(t) { return typeof tags[t] === "string" && tags[t].trim() ? tags[t].trim() : null; }
    var marca = texto(0x010f), modelo = texto(0x0110);
    var s = numero(tags[0x829a]), f = numero(tags[0x829d]), iso = numero(tags[0x8827]);
    var repete = marca && modelo && modelo.toLowerCase().indexOf(marca.toLowerCase()) === 0;
    return {
      fabricante: marca, modelo: modelo, nome: modelo ? (marca && !repete ? marca + " " : "") + modelo : marca,
      exposicao_s: s, abertura: f, iso: iso,
      ev100: s > 0 && f > 0 && iso > 0 ? Math.log(f * f / s) / Math.LN2 - Math.log(iso / 100) / Math.LN2 : null,
      branco_manual: numero(tags[0xa403]) === null ? null : tags[0xa403] === 1,
      exposicao_manual: numero(tags[0xa402]) === null ? null : tags[0xa402] === 1,
      flash: numero(tags[0x9209]) === null ? null : (tags[0x9209] & 1) === 1
    };
  }
  /* Ar livre ou local fechado pela luz que chega à folha: o EV da câmera corrigido pelo quanto a folha saiu clara. */
  function sugerirLuz(cam, claridade) {
    if (!cam || cam.ev100 === null || !(claridade > 0)) return null;
    var ev = cam.ev100 + Math.log(claridade / M.alvoFolha("ar_livre")[1]) / Math.LN2;
    return { luz: ev >= dados().limites.ev_ar_livre ? "ar_livre" : "interior", ev: ev };
  }

  // -------------------------------------------------------- folha branca --
  function aviso(id, valor) { return { id: id, texto: dados().textos[id].replace("{}", valor === undefined ? "" : valor) }; }

  /* Confere a foto da folha sozinha: luz pareja, sem estourar, nem escura, e branca. Usa os 80% centrais do quadro. */
  function avaliarFolha(rgb, op) {
    var K = dados().limites, passo = op.canais || 4, x0 = Math.floor(op.larg * 0.1), y0 = Math.floor(op.alt * 0.1);
    var w = op.larg - 2 * x0, h = op.alt - 2 * y0, canais = [[], [], []], partes = [], estouro = 0, total = w * h;
    for (var i = 0; i < 9; i++) partes.push([]);
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var o = passo * ((y + y0) * op.larg + x + x0), r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
      canais[0].push(r); canais[1].push(g); canais[2].push(b);
      if (r >= K.nivel_estouro || g >= K.nivel_estouro || b >= K.nivel_estouro) estouro++;
      partes[3 * Math.floor(3 * y / h) + Math.floor(3 * x / w)].push(
        0.2126729 * M.linear(r / 255) + 0.7151522 * M.linear(g / 255) + 0.0721750 * M.linear(b / 255));
    }
    var claridades = partes.map(mediana), uniformidade = Math.max.apply(null, claridades) / Math.max(Math.min.apply(null, claridades), 1e-4);
    var ref = canais.map(mediana), lab = M.rgbParaLab(ref[0], ref[1], ref[2]), ganhos = M.ganhosBranco(ref, op.luz);
    var lin = emLinear(ref), corrigida = M.linearParaLab(lin.map(function (v, c) { return v * ganhos[c]; }));
    var g_ = dados().ganho, limite = CANAIS.filter(function (_, c) { return ganhos[c] <= g_.min || ganhos[c] >= g_.max; });
    var problemas = [], avisos = [], estourado = estouro / total;
    if (estourado > K.fracao_estouro) problemas.push(aviso("estourada", pct(estourado)));
    if (lab[0] < K.L_min) problemas.push(aviso("escura"));
    if (uniformidade > K.uniforme_max) problemas.push(aviso("sombra", pct(uniformidade - 1)));
    else if (uniformidade > K.uniforme) avisos.push(aviso("luz_desigual", pct(uniformidade - 1)));
    if (Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) > K.croma_max) problemas.push(aviso("cor"));
    if (limite.length) avisos.push(aviso("ganho_limite"));
    return { ok: !problemas.length, problemas: problemas, avisos: avisos, ref: ref, lab: lab, luz: M.luzValida(op.luz), claridade: lin[1],
      uniformidade: uniformidade, estourado: estourado, ganhos: ganhos, ganhos_no_limite: limite, corrigida: corrigida,
      delta_e: distancia(corrigida, dados().folha[M.luzValida(op.luz)].lab) };
  }

  /* Divide a foto em blocos quadrados: cor média (luz linear), quanto a claridade varia dentro e pontos estourados. */
  function blocos(rgb, op) {
    var K = dados(), passo = op.canais || 4, lado = Math.max(4, Math.round(Math.max(op.larg, op.alt) / K.busca.divisoes));
    var nx = Math.floor(op.larg / lado), ny = Math.floor(op.alt / lado), lista = [], area = lado * lado;
    var x0 = Math.floor((op.larg - nx * lado) / 2), y0 = Math.floor((op.alt - ny * lado) / 2);
    for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) {
      var s = [0, 0, 0], q = 0, q2 = 0, estouro = 0;
      for (var y = 0; y < lado; y++) for (var x = 0; x < lado; x++) {
        var o = passo * ((y0 + j * lado + y) * op.larg + x0 + i * lado + x), r = rgb[o], g = rgb[o + 1], b = rgb[o + 2], m = (r + g + b) / 3;
        s[0] += M.linear(r / 255); s[1] += M.linear(g / 255); s[2] += M.linear(b / 255);
        q += m; q2 += m * m;
        if (r >= K.limites.nivel_estouro || g >= K.limites.nivel_estouro || b >= K.limites.nivel_estouro) estouro++;
      }
      var lin = s.map(function (v) { return v / area; }), lab = M.linearParaLab(lin);
      lista.push({ lin: lin, lab: lab, croma: Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]), estourado: estouro / area,
        desvio: Math.sqrt(Math.max(q2 / area - (q / area) * (q / area), 0)) / 2.55 });
    }
    return { lista: lista, nx: nx, ny: ny, lado: lado, x0: x0, y0: y0 };
  }
  /* Junta blocos vizinhos parecidos que passam em `serve`. */
  function manchas(g, serve) {
    var dono = g.lista.map(function () { return -1; }), saida = [], perto = dados().busca.vizinho;
    g.lista.forEach(function (b, inicio) {
      if (dono[inicio] >= 0 || !serve(b)) return;
      var fila = [inicio], membros = [];
      dono[inicio] = saida.length;
      while (fila.length) {
        var k = fila.shift(), i = k % g.nx, j = (k - i) / g.nx;
        membros.push(k);
        [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].forEach(function (v) {
          var q = v[1] * g.nx + v[0];
          if (v[0] < 0 || v[1] < 0 || v[0] >= g.nx || v[1] >= g.ny || dono[q] >= 0 || !serve(g.lista[q])) return;
          if (distancia(g.lista[q].lab, g.lista[k].lab) > perto) return;
          dono[q] = saida.length; fila.push(q);
        });
      }
      saida.push(membros.sort(function (a, b) { return a - b; }));
    });
    return saida;
  }
  /* Cor média da mancha pelos blocos de dentro (os da borda misturam a cor vizinha) e um ponto dela para mostrar. */
  function resumirMancha(g, membros, op) {
    var tem = {}, dentro, cx = 0, cy = 0, melhor = null, s = [0, 0, 0];
    membros.forEach(function (k) { tem[k] = 1; cx += k % g.nx; cy += Math.floor(k / g.nx); });
    cx /= membros.length; cy /= membros.length;
    dentro = membros.filter(function (k) {
      var i = k % g.nx;
      return tem[k - g.nx] !== undefined && tem[k + g.nx] !== undefined && i > 0 && i < g.nx - 1 && tem[k - 1] !== undefined && tem[k + 1] !== undefined;
    });
    if (!dentro.length) dentro = membros;
    dentro.forEach(function (k) {
      var i = k % g.nx, j = (k - i) / g.nx, d = (i - cx) * (i - cx) + (j - cy) * (j - cy);
      if (!melhor || d < melhor.d - 1e-12) melhor = { d: d, i: i, j: j };
      s = s.map(function (v, c) { return v + g.lista[k].lin[c]; });
    });
    var lin = s.map(function (v) { return v / dentro.length; });
    return { x: (g.x0 + (melhor.i + 0.5) * g.lado) / op.larg, y: (g.y0 + (melhor.j + 0.5) * g.lado) / op.alt, ref: doLinear(lin),
      lab: M.linearParaLab(lin), claridade: lin[1], area: membros.length / g.lista.length,
      estourado: media(dentro.map(function (k) { return g.lista[k].estourado; })) };
  }
  /* Acha a folha na foto do solo: a mancha mais clara e menos colorida, lisa e sem estourar. Sem candidata: null. */
  function acharFolha(rgb, op) {
    var K = dados(), g = blocos(rgb, op), melhor = null;
    manchas(g, function (b) {
      return b.lab[0] >= K.busca.L_min && b.croma <= K.busca.croma_max && b.desvio <= K.busca.desvio_max && b.estourado <= K.limites.fracao_estouro;
    }).forEach(function (m) {
      if (m.length < K.busca.blocos_min || m.length / g.lista.length > K.busca.area_max) return;
      var r = resumirMancha(g, m, op), nota = r.lab[0] - Math.sqrt(r.lab[1] * r.lab[1] + r.lab[2] * r.lab[2]) / 2;
      if (!melhor || nota > melhor.nota + 1e-12) melhor = { nota: nota, r: r };
    });
    return melhor ? melhor.r : null;
  }
  /* Folha tocada pela pessoa: a mancha lisa em volta do ponto (fx, fy em frações da foto). Ponto escuro: null. */
  function folhaNoPonto(rgb, op, fx, fy) {
    var K = dados(), g = blocos(rgb, op);
    var i = Math.min(Math.max(Math.floor((fx * op.larg - g.x0) / g.lado), 0), g.nx - 1);
    var j = Math.min(Math.max(Math.floor((fy * op.alt - g.y0) / g.lado), 0), g.ny - 1), k = j * g.nx + i, alvo = g.lista[k];
    if (alvo.lab[0] < K.limites.L_min) return null;
    var minha = manchas(g, function (b) { return distancia(b.lab, alvo.lab) <= K.busca.vizinho; }).filter(function (m) { return m.indexOf(k) >= 0; })[0];
    var r = resumirMancha(g, minha || [k], op);
    r.x = fx; r.y = fy;
    return r;
  }
  /* Folha de uma foto do lote: no ponto da planilha ([x, y], de 0 a 1) ou, se pedido, achada sozinha. Sem folha: null.
   * Ponto fora da foto, escuro ou estourado é erro, com o motivo. */
  function folhaDaFoto(rgb, op, ponto, procurar) {
    var T = dados().textos, achada;
    if (!ponto) return procurar ? acharFolha(rgb, op) : null;
    if (!(ponto[0] >= 0 && ponto[0] <= 1 && ponto[1] >= 0 && ponto[1] <= 1)) throw new Error(T.ponto_fora);
    achada = folhaNoPonto(rgb, op, ponto[0], ponto[1]);
    if (!achada) throw new Error(T.ponto_escuro);
    if (achada.estourado > dados().limites.fracao_estouro) throw new Error(T.ponto_estourado);
    return achada;
  }
  /* Cor em volta de um ponto da foto, já corrigida pelos ganhos da folha: lê uma ficha da carta ou o solo ao lado dela.
   * op: {larg, alt, canais, ganhos, raio (fração do lado maior)}. `desvio` é o quanto a claridade varia em volta do ponto. */
  function corNoPonto(rgb, op, fx, fy) {
    var passo = op.canais || 4, g = op.ganhos || [1, 1, 1], raio = Math.max(1, Math.round((op.raio || RAIO_PONTO) * Math.max(op.larg, op.alt)));
    var x = Math.min(op.larg - 1, Math.max(0, Math.floor(fx * op.larg))), y = Math.min(op.alt - 1, Math.max(0, Math.floor(fy * op.alt)));
    var s = [0, 0, 0], q = 0, q2 = 0, cont = 0;
    for (var j = Math.max(0, y - raio); j <= Math.min(op.alt - 1, y + raio); j++) for (var i = Math.max(0, x - raio); i <= Math.min(op.larg - 1, x + raio); i++) {
      var o = passo * (j * op.larg + i), m = (rgb[o] + rgb[o + 1] + rgb[o + 2]) / 3;
      for (var c = 0; c < 3; c++) s[c] += M.linear(rgb[o + c] / 255);
      q += m; q2 += m * m; cont++;
    }
    var lin = s.map(function (v, k) { return v / cont * g[k]; });
    return { lab: M.linearParaLab(lin), rgb: doLinear(lin.map(function (v) { return Math.min(1, v); })), desvio: Math.sqrt(Math.max(q2 / cont - (q / cont) * (q / cont), 0)) / 2.55 };
  }

  /* A mesma folha nas duas fotos: quanto o celular mudou o branco (R/G e B/G) e a exposição, e se a luz mudou. */
  function compararFolhas(so, noSolo, cam1, cam2) {
    var a = emLinear(so.ref), b = emLinear(noSolo.ref);
    var rg = (b[0] / b[1]) / (a[0] / a[1]) - 1, bg = (b[2] / b[1]) / (a[2] / a[1]) - 1, ev = Math.log(b[1] / a[1]) / Math.LN2;
    var temEV = cam1 && cam2 && numero(cam1.ev100) !== null && numero(cam2.ev100) !== null;
    var luz = temEV ? ev - (cam1.ev100 - cam2.ev100) : null, maior = Math.max(Math.abs(rg), Math.abs(bg));
    var mesma = maior <= dados().limites.mudanca_branco;
    var sinal = function (x, casas, un) { var t = n(Math.abs(x), casas); return (!/[1-9]/.test(t) ? "" : x < 0 ? "\u2212" : "+") + t + un; };
    return { rg: rg, bg: bg, mudou_branco: maior, mudou_exposicao_ev: ev, mudou_luz_ev: luz, mesma_folha: mesma,
      texto: mesma ? "entre a foto da folha e a do solo, o celular mudou o branco em " + sinal(100 * rg, 0, "%") + " (vermelho) e " + sinal(100 * bg, 0, "%") +
        " (azul) e a exposição em " + sinal(ev, 1, " EV") + (luz === null ? "" : "; descontados os ajustes da câmera, a luz do lugar mudou " + sinal(luz, 1, " EV")) +
        ": por isso vale a folha da própria foto do solo" :
        "a folha das duas fotos não combina (o branco mudou " + pct(maior) + "): a luz mudou ou o ponto marcado não é a folha; refaça as duas fotos" };
  }

  // ------------------------------------------------- calibração do aparelho --
  function identidade() { return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; }
  function aplicar(perfil, lab) {
    return perfil.A.map(function (l, i) { return l[0] * lab[0] + l[1] * lab[1] + l[2] * lab[2] + perfil.b[i]; });
  }
  function media(xs) { var s = 0; xs.forEach(function (x) { s += x; }); return s / xs.length; }
  function coluna(pares, campo, c) { return pares.map(function (p) { return p[campo][c]; }); }

  /* Uma reta por canal; canal que quase não varia entre as cores só é deslocado. */
  function ajustarReta(pares) {
    var A = identidade(), b = [0, 0, 0], minima = dados().ajuste.variancia_min;
    for (var c = 0; c < 3; c++) {
      var x = coluna(pares, "medida", c), y = coluna(pares, "conhecida", c), mx = media(x), my = media(y), sxx = 0, sxy = 0;
      for (var i = 0; i < x.length; i++) { sxx += (x[i] - mx) * (x[i] - mx); sxy += (x[i] - mx) * (y[i] - my); }
      A[c][c] = sxx / x.length >= minima ? sxy / sxx : 1;
      b[c] = my - A[c][c] * mx;
    }
    return { A: A, b: b };
  }
  /* Eliminação de Gauss com pivô; null se o sistema não tem solução única. */
  function resolver(matriz, lados, minimo) {
    var m = matriz.map(function (l, i) { return l.concat(lados[i]); }), k = m.length;
    for (var c = 0; c < k; c++) {
      var p = c;
      for (var i = c + 1; i < k; i++) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
      if (!(Math.abs(m[p][c]) > minimo)) return null;
      var t = m[c]; m[c] = m[p]; m[p] = t;
      for (var r = 0; r < k; r++) {
        if (r === c) continue;
        var f = m[r][c] / m[c][c];
        for (var j = c; j < m[c].length; j++) m[r][j] -= f * m[c][j];
      }
    }
    return m.map(function (l, i) { return l.slice(k).map(function (v) { return v / l[i]; }); });
  }
  /* Mistura dos três canais (matriz 3 x 3 e deslocamento) por mínimos quadrados; null se as cores não separam os canais. */
  function ajustarAfim(pares) {
    var mx = [0, 1, 2].map(function (c) { return media(coluna(pares, "medida", c)); });
    var my = [0, 1, 2].map(function (c) { return media(coluna(pares, "conhecida", c)); });
    var XX = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], XY = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    pares.forEach(function (p) {
      for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) {
        XX[i][j] += (p.medida[i] - mx[i]) * (p.medida[j] - mx[j]) / pares.length;
        XY[i][j] += (p.medida[i] - mx[i]) * (p.conhecida[j] - my[j]) / pares.length;
      }
    });
    // 1 ÷ diagonal da inversa = variância do canal que os outros dois não explicam
    var inversa = resolver(XX, identidade(), 1e-9);
    if (!inversa || inversa.some(function (l, i) { return !(1 / l[i] >= dados().ajuste.variancia_min); })) return null;
    var A = [0, 1, 2].map(function (j) {
      return [0, 1, 2].map(function (i) { return inversa[i][0] * XY[0][j] + inversa[i][1] * XY[1][j] + inversa[i][2] * XY[2][j]; });
    });
    return { A: A, b: my.map(function (v, j) { return v - A[j][0] * mx[0] - A[j][1] * mx[1] - A[j][2] * mx[2]; }) };
  }
  var MODELOS = [
    { modelo: "nenhum", nome: "sem correção", ajuste: function () { return { A: identidade(), b: [0, 0, 0] }; } },
    { modelo: "reta", nome: "uma reta por canal", ajuste: ajustarReta },
    { modelo: "afim", nome: "mistura dos três canais", ajuste: ajustarAfim }
  ];

  /* Escolhe a correção do aparelho pelo erro das cores deixadas de fora do ajuste.
   * pares: [{medida: [L,a,b], conhecida: [L,a,b], foto}], com a medida já corrigida pela folha branca. */
  function ajustar(pares) {
    var K = dados().ajuste, total = pares.length, fotos = {};
    pares.forEach(function (p) { if (p.foto !== null && p.foto !== undefined) fotos[p.foto] = 1; });
    var nFotos = Object.keys(fotos).length, porFoto = nFotos >= K.fotos_min, Ls = coluna(pares, "medida", 0);
    var faixa = total ? Math.max.apply(null, Ls) - Math.min.apply(null, Ls) : 0;
    var base = { n: total, n_fotos: nFotos, deixados: porFoto ? "foto" : "par", faixa_L: faixa };
    if (total < K.reta_min) {
      return Object.assign({ ok: false, motivo: "São necessárias pelo menos " + K.reta_min + " cores conhecidas; há " + total + "." }, base);
    }
    var turnos = porFoto ? Object.keys(fotos).map(function (f) { return function (p) { return String(p.foto) === f; }; }) :
      pares.map(function (_, i) { return function (p, j) { return i === j; }; });
    var candidatos = MODELOS.map(function (m) {
      var saida = { modelo: m.modelo, nome: m.nome, possivel: false, erro: null, delta_e: null, motivo: "" };
      if (m.modelo === "reta" && faixa < K.reta_faixa_L) {
        saida.motivo = "as cores têm claridade parecida demais: junte uma cor clara e uma escura";
        return saida;
      }
      if (m.modelo === "afim" && total < K.afim_min) { saida.motivo = "precisa de " + K.afim_min + " cores; há " + total; return saida; }
      var quadrados = [], distancias = [];
      for (var t = 0; t < turnos.length; t++) {
        var fora = pares.filter(turnos[t]), usados = pares.filter(function (p, j) { return !turnos[t](p, j); });
        var aj = usados.length ? m.ajuste(usados) : null;
        if (!aj) { saida.motivo = "as cores são parecidas demais para separar os três canais"; return saida; }
        fora.forEach(function (p) {
          var d = distancia(aplicar(aj, p.medida), p.conhecida);
          quadrados.push(d * d / 3); distancias.push(d);
        });
      }
      var q = media(quadrados), v = 0;
      quadrados.forEach(function (x) { v += (x - q) * (x - q); });
      saida.possivel = true; saida.erro = Math.sqrt(q); saida.delta_e = media(distancias);
      saida.quadrado = q; saida.margem = Math.sqrt(v / (total - 1) / total);
      return saida;
    });
    var bons = candidatos.filter(function (c) { return c.possivel; });
    var melhor = bons.reduce(function (a, c) { return c.quadrado < a.quadrado ? c : a; });
    // o mais simples dentro de um erro padrão do melhor: não troca de modelo por uma diferença que é acaso
    var escolhido = bons.filter(function (c) { return c.quadrado <= melhor.quadrado + melhor.margem; })[0];
    var final = MODELOS.filter(function (m) { return m.modelo === escolhido.modelo; })[0].ajuste(pares), antes = candidatos[0];
    return Object.assign({
      ok: true, modelo: escolhido.modelo, nome: escolhido.nome, A: final.A, b: final.b, sigma: Math.max(dados().erro.minimo, escolhido.erro),
      erro_antes: antes.erro, erro_depois: escolhido.erro, delta_e_antes: antes.delta_e, delta_e_depois: escolhido.delta_e,
      candidatos: candidatos.map(function (c) { return { modelo: c.modelo, nome: c.nome, possivel: c.possivel, erro: c.erro, delta_e: c.delta_e, motivo: c.motivo }; }),
      motivo: escolhido.modelo === "nenhum" ?
        "Nenhuma correção melhora de forma clara as cores deixadas de fora: o app guarda só o erro medido, " + n(escolhido.erro, 1) + " por canal." :
        "Nas cores deixadas de fora do ajuste, o erro por canal caiu de " + n(antes.erro, 1) + " para " + n(escolhido.erro, 1) + "."
    }, base);
  }

  /* O perfil foi medido em um aparelho: só vale nele. Sem EXIF, a pessoa confirma. */
  function perfilServe(perfil, cam, confirmado) {
    if (confirmado) return { serve: true, confirmar: false, motivo: "" };
    var dele = perfil.camera || {}, tem = cam && cam.modelo;
    if (!tem) return { serve: false, confirmar: true, motivo: "a foto não traz o modelo do celular; confirme se foi feita com o aparelho calibrado" };
    if (!dele.modelo) return { serve: false, confirmar: true, motivo: "a calibração não traz o modelo do celular; confirme se a foto foi feita com o aparelho calibrado" };
    if (dele.modelo === cam.modelo && dele.fabricante === cam.fabricante) return { serve: true, confirmar: false, motivo: "" };
    return { serve: false, confirmar: false, motivo: "a foto é de " + camera({ 0x010f: cam.fabricante, 0x0110: cam.modelo }).nome +
      ", e a calibração é de " + (perfil.nome || dele.modelo || "outro aparelho") };
  }

  // ------------------------------------------------------ cartela de cores --
  /* Projeção (homografia) que leva a grade da cartela, de (0, 0) a (1, 1), aos quatro cantos tocados. */
  function projecao(cantos) {
    var M8 = [], L8 = [];
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(function (g, i) {
      var x = cantos[i][0], y = cantos[i][1];
      M8.push([g[0], g[1], 1, 0, 0, 0, -g[0] * x, -g[1] * x]); L8.push([x]);
      M8.push([0, 0, 0, g[0], g[1], 1, -g[0] * y, -g[1] * y]); L8.push([y]);
    });
    var h = resolver(M8, L8, 1e-9);
    if (!h) return null;
    h = h.map(function (v) { return v[0]; });
    return function (u, v) {
      var d = h[6] * u + h[7] * v + 1;
      return [(h[0] * u + h[1] * v + h[2]) / d, (h[3] * u + h[4] * v + h[5]) / d];
    };
  }
  function correlacao(a, b) {
    var ma = media(a), mb = media(b), ab = 0, aa = 0, bb = 0;
    a.forEach(function (x, i) { ab += (x - ma) * (b[i] - mb); aa += (x - ma) * (x - ma); bb += (b[i] - mb) * (b[i] - mb); });
    return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
  }
  /* Lê a cartela pelos centros das quatro cores dos cantos (em qualquer ordem). A posição certa é a que mais se parece com
   * as cores publicadas. op: {larg, alt, canais, cantos: [[fx, fy] x 4], ganhos}. */
  function lerCartela(rgb, op) {
    var K = dados().cartela24, passo = op.canais || 4, cx = media(op.cantos.map(function (p) { return p[0]; })), cy = media(op.cantos.map(function (p) { return p[1]; }));
    var volta = op.cantos.slice().sort(function (p, q) { return Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx); });
    var melhor = null;
    function ler(cantos) {
      var onde = projecao(cantos);
      if (!onde) return null;
      var medidas = K.cores.map(function (_, k) {
        var c = k % K.colunas, l = Math.floor(k / K.colunas), p = onde(c / (K.colunas - 1), l / (K.linhas - 1));
        var q = onde((c ? c - 1 : 1) / (K.colunas - 1), l / (K.linhas - 1)), r = onde(c / (K.colunas - 1), (l ? l - 1 : 1) / (K.linhas - 1));
        var raio = 0.15 * Math.min(Math.sqrt(Math.pow((p[0] - q[0]) * op.larg, 2) + Math.pow((p[1] - q[1]) * op.alt, 2)),
          Math.sqrt(Math.pow((p[0] - r[0]) * op.larg, 2) + Math.pow((p[1] - r[1]) * op.alt, 2)));
        var x = p[0] * op.larg, y = p[1] * op.alt, s = [0, 0, 0], cont = 0;
        for (var j = Math.max(0, Math.round(y - raio)); j <= Math.min(op.alt - 1, Math.round(y + raio)); j++)
          for (var i = Math.max(0, Math.round(x - raio)); i <= Math.min(op.larg - 1, Math.round(x + raio)); i++) {
            var o = passo * (j * op.larg + i);
            for (var ch = 0; ch < 3; ch++) s[ch] += M.linear(rgb[o + ch] / 255) * op.ganhos[ch];
            cont++;
          }
        return cont ? M.linearParaLab(s.map(function (v) { return v / cont; })) : [0, 0, 0];
      });
      var erro = media(medidas.map(function (m, k) { return distancia(m, K.cores[k].lab); }));
      var semelhanca = Math.min.apply(null, [0, 1, 2].map(function (c) {
        return correlacao(medidas.map(function (m) { return m[c]; }), K.cores.map(function (x) { return x.lab[c]; }));
      }));
      return { medidas: medidas, erro: erro, semelhanca: semelhanca };
    }
    for (var giro = 0; giro < 4; giro++) {
      var a = volta.slice(giro).concat(volta.slice(0, giro));
      [a, [a[0], a[3], a[2], a[1]]].forEach(function (cantos) {
        var r = ler(cantos);
        if (r && (!melhor || r.erro < melhor.erro)) melhor = r;
      });
    }
    if (!melhor || melhor.semelhanca < 0.8) {
      return { ok: false, pares: [], erro: melhor ? melhor.erro : null,
        motivo: "As cores lidas não batem com as da cartela. Toque de novo no centro das quatro cores dos cantos." };
    }
    return { ok: true, erro: melhor.erro, motivo: "", pares: K.cores.map(function (c, k) {
      return { nome: c.nome, medida: melhor.medidas[k], conhecida: c.lab, usar: c.usar, foto: null };
    }).filter(function (p) { return p.usar; }) };
  }

  // -------------------------------------------------- relatório das correções --
  function fichaPorCIEDE2000(lab) {
    var melhor = null;
    M.dados().fichas.forEach(function (f) {
      var d = P.deltaE2000(lab, M.rgbParaLab(f.rgb[0], f.rgb[1], f.rgb[2]));
      if (!melhor || d < melhor.d) melhor = { d: d, notacao: f.n };
    });
    return melhor;
  }
  function item(id, titulo, situacao, motivo, partes, cit, valores) {
    return { id: id, titulo: titulo, situacao: situacao, motivo: motivo, formula: partes[0], conta: partes[1], resultado: partes[2],
      contraprova: partes[3], cit: cit || [], valores: valores || {} };
  }

  /* Cada correção feita por causa do celular, com a conta desta foto e uma contraprova por outro caminho.
   * extras: { folha: avaliarFolha(...), comparacao: compararFolhas(...), sem_correcao: resultado do motor sem a folha }. */
  function relatorio(res, extras) {
    extras = extras || {};
    var K = dados(), D = M.dados(), e = res.entrada, dom = res.grupos[0], itens = [], folha = extras.folha || null, sem = extras.sem_correcao || null;
    var H = e.horizonte === "A" ? "A" : "B", erro = res.erro_cor, inc = res.incerteza, perfil = e.perfil_cor;

    // 1. luz do lugar
    var MOTIVO_LUZ = "A luz de cada lugar muda a cor que a câmera registra. A folha branca tem cor conhecida e mostra essa luz.";
    var FORM_LUZ = "claridade da parte mais clara da folha ÷ da mais escura, em 9 partes";
    if (folha) {
      itens.push(item("luz_local", "Luz do lugar", folha.ok && !folha.avisos.length && (!extras.comparacao || extras.comparacao.mesma_folha) ? "ok" : "atencao", MOTIVO_LUZ,
        [FORM_LUZ, n(folha.uniformidade, 2) + "; folha na foto: " + lab3(folha.lab),
          folha.ok ? (folha.avisos.length ? folha.avisos.map(function (a) { return a.texto; }).join(" ") : "luz pareja (até " + n(K.limites.uniforme, 2) + ")") :
            folha.problemas.map(function (a) { return a.texto; }).join(" "),
          extras.comparacao ? extras.comparacao.texto : "não há folha na foto do solo para comparar"], ["bvdm", "li2025"], { uniformidade: folha.uniformidade }));
    } else {
      itens.push(item("luz_local", "Luz do lugar", "nao_usada", MOTIVO_LUZ, [FORM_LUZ, "a folha não foi fotografada antes do solo", "sem medida da luz do lugar",
        e.balanco_branco ? "a folha da própria foto do solo mostrou a luz" : "sem folha, não há como conferir a luz"], ["bvdm", "li2025"]));
    }

    // 2. branco e exposição
    var MOTIVO_BRANCO = "O celular muda o branco e a exposição a cada foto: o mesmo solo sai com cores diferentes.";
    var FORM_BRANCO = "ganho do canal = cor conhecida da folha ÷ cor da folha na foto, em luz linear, entre " + n(K.ganho.min, 1) + " e " + n(K.ganho.max, 1);
    if (e.balanco_branco) {
      var alvo = M.alvoFolha(e.luz), lin = emLinear(e.ref_branco), conhecida = K.folha[e.luz].lab;
      var volta = M.linearParaLab(lin.map(function (v, c) { return v * e.ganhos[c]; })), dE = distancia(volta, conhecida);
      itens.push(item("branco", "Branco e exposição", dE <= K.limites.delta_folha ? "ok" : "atencao", MOTIVO_BRANCO,
        [FORM_BRANCO, CANAIS.map(function (c, i) { return c + " " + n(alvo[i], 3) + " ÷ " + n(lin[i], 3) + " = " + n(e.ganhos[i], 2); }).join("; "),
          "cada canal da foto foi multiplicado pelo seu ganho (folha " + K.folha[e.luz].rotulo + ")",
          "a folha corrigida fica em " + lab3(volta) + ", a " + n(dE, 2) + " de distância da cor conhecida" + (sem ? "; sem a folha, a cor úmida seria " +
            M.formatarMunsell(sem.grupos[0].umida.notacao) + " e a classe, " + sem.classes[0].codigo + " (" + pct(sem.classes[0].prob) + ")" : "")],
        ["bvdm", "li2025", "fan2017"], { delta_e: dE, ganhos: e.ganhos }));
    } else {
      itens.push(item("branco", "Branco e exposição", "atencao", MOTIVO_BRANCO, [FORM_BRANCO, "sem folha na foto: ganho 1 nos três canais", "a cor foi usada como saiu do celular",
        "por isso o erro de cor considerado sobe de " + n(K.erro.papel, 1) + " para " + n(K.erro.sem_papel, 1) + " por canal"], ["li2025"]));
    }

    // 3. sRGB para CIELAB
    var rgb = M.labParaRgb(dom.lab), labVolta = M.rgbParaLab(rgb[0], rgb[1], rgb[2]);
    var maior = Math.max(Math.abs(labVolta[0] - dom.lab[0]), Math.abs(labVolta[1] - dom.lab[1]), Math.abs(labVolta[2] - dom.lab[2]));
    var r255 = rgb.map(function (v) { return "" + Math.round(v); });
    itens.push(item("srgb_lab", "Cor de tela para cor medida", maior < 0.01 ? "ok" : "atencao",
      "A foto guarda a cor codificada para telas. Comparar com solos exige uma escala em que a mesma distância é a mesma diferença vista.",
      ["luz = ((c + 0,055) ÷ 1,055)^2,4; L* = 116·f(Y) − 16; a* = 500·(f(X) − f(Y)); b* = 200·(f(Y) − f(Z))",
        "vermelho " + r255[0] + ", verde " + r255[1] + " e azul " + r255[2] + " dão " + lab3(labVolta), "cor predominante: " + lab3(dom.lab),
        "ida e volta entre as duas escalas devolvem a mesma cor (maior diferença: " + n(maior, 4) + ")"], ["iec1999", "cie2018"], { rgb: rgb, volta: maior }));

    // 4. ficha de Munsell
    var ficha = D.fichas.filter(function (f) { return f.n === dom.medida.notacao; })[0], labFicha = M.rgbParaLab(ficha.rgb[0], ficha.rgb[1], ficha.rgb[2]);
    var outra = fichaPorCIEDE2000(dom.lab), igual = outra.notacao === dom.medida.notacao;
    itens.push(item("munsell", "Ficha de Munsell", igual ? "ok" : "atencao", "Os critérios de cor do SiBCS são escritos na carta de Munsell.",
      ["ficha com a menor distância √(d(L*)² + d(a*)² + d(b*)²), em que d é a diferença em cada eixo, entre as " + D.fichas.length + " da carta",
        "√(" + [0, 1, 2].map(function (i) { return n(Math.abs(dom.lab[i] - labFicha[i]), 1) + "²"; }).join(" + ") + ") = " + n(distancia(dom.lab, labFicha), 1),
        "cor medida: " + M.formatarMunsell(dom.medida.notacao),
        "pela CIEDE2000, outra fórmula de diferença de cor, a mais próxima é " + (igual ? "a mesma" : M.formatarMunsell(outra.notacao) + ": a cor fica entre as duas") +
          " (diferença de " + n(outra.d, 1) + ")"], ["munsell", "newhall", "sharma"], { ficha: dom.medida.notacao, ficha_2000: outra.notacao }));

    // 5. seco para úmido
    var U = D.referencia.umidade, MOTIVO_UMIDO = "Os critérios de cor do SiBCS valem para o solo úmido.";
    if (e.umidade === "seco") {
      var it = e.textura ? M.TEXTURAS.indexOf(e.textura) : 0, w = U.umido[e.textura ? "com_textura" : "sem_textura"], q = w.v.length, um = dom.umida, me = dom.medida;
      var conta = function (canal) { return n(w[canal][it], 2) + " + " + n(w[canal][q - 2], 2) + " × " + n(me.v, 1) + " + " + n(w[canal][q - 1], 2) + " × " + n(me.c, 1); };
      itens.push(item("umidade", "Seco para úmido", me.gley ? "atencao" : "ok", MOTIVO_UMIDO + " A foto é de solo seco, que é mais claro.",
        ["valor ou croma úmido = a + b × valor seco + c × croma seco, com a, b e c medidos em " + inteiro(U.n) + " horizontes lidos seco e úmido",
          "valor: " + conta("v").replace(/\+ \u2212/g, "\u2212 ") + " = " + n(um.v, 1) + "; croma: " + conta("c").replace(/\+ \u2212/g, "\u2212 ") + " = " + n(um.c, 1),
          "cor úmida: " + M.formatarMunsell(um.notacao),
          "em levantamentos que não entraram no ajuste, a conta erra em média " + n(U.umido.erro_medio.v, 1) + " de valor e " + n(U.umido.erro_medio.c, 1) + " de croma"],
        ["santos2025", "bdsolos"], { v: um.v, c: um.c }));
    } else {
      itens.push(item("umidade", "Seco para úmido", "nao_usada", MOTIVO_UMIDO, ["valor ou croma úmido = a + b × valor seco + c × croma seco", "a amostra foi fotografada úmida",
        "a cor medida já é a úmida: " + M.formatarMunsell(dom.umida.notacao), "sem conversão, não há esse erro"], ["santos2025"]));
    }

    // 6. pixels descartados
    var ex = res.pixels.excluidos, soma = res.pixels.validos + ex.brilho + ex.fundo + ex.sombra + ex.vegetacao + ex.azul;
    itens.push(item("pixels", "O que não é solo", soma === res.pixels.total ? "ok" : "atencao", "Reflexo, papel, sombra e plantas mudariam a cor média do solo.",
      ["pontos aproveitados + descartados = pontos da área analisada",
        inteiro(res.pixels.validos) + " de solo + " + inteiro(ex.brilho) + " de reflexo + " + inteiro(ex.fundo) + " de fundo claro + " + inteiro(ex.sombra) + " de sombra + " +
          inteiro(ex.vegetacao) + " de plantas + " + inteiro(ex.azul) + " de objeto azul = " + inteiro(soma),
        pct(res.pixels.validos / res.pixels.total) + " da área é solo", "a soma dá o total da área analisada, " + inteiro(res.pixels.total) + " pontos"], [], { soma: soma }));

    // 7. erro que sobra na câmera
    var teorico = erro.camera * Math.sqrt(8 / Math.PI), MOTIVO_ERRO = "Mesmo corrigida, a cor do celular tem erro. O app sorteia esse erro e refaz a classificação.";
    var origem = perfil ? "medido na calibração deste celular" : e.balanco_branco ? "de celulares com referência na foto" : "de celulares sem referência na foto";
    if (inc) {
      var folga = Math.abs(inc.delta_e_medio - teorico) <= 4 * 0.6734 * erro.camera / Math.sqrt(inc.n);
      itens.push(item("erro_camera", "Erro que sobra na câmera", folga ? "ok" : "atencao", MOTIVO_ERRO,
        ["diferença média esperada = σ × √(8 ÷ π), com σ de " + n(erro.camera, 1) + " por canal (" + origem + ")",
          n(erro.camera, 1) + " × 1,596 = " + n(teorico, 2), "em " + inteiro(inc.n) + " simulações, a classe se manteve em " + pct(inc.estabilidade),
          "a diferença média sorteada foi " + n(inc.delta_e_medio, 2) + ", contra " + n(teorico, 2) + " da teoria"], ["li2025", "gomez2013"], { teorico: teorico, simulado: inc.delta_e_medio }));
    } else {
      itens.push(item("erro_camera", "Erro que sobra na câmera", "nao_usada", MOTIVO_ERRO, ["diferença média esperada = σ × √(8 ÷ π)",
        "σ de " + n(erro.camera, 1) + " por canal (" + origem + ")", "simulação desligada nesta análise", "sem simulação, não há conferência"], ["li2025", "gomez2013"], { teorico: teorico }));
    }

    // 8. peso da cor
    var fatorCor = res.conta.fatores[0], cob = [], resumo = D.referencia.desempenho[H].resumo;
    Object.keys(resumo).forEach(function (s) { Object.keys(resumo[s]).forEach(function (c) { cob = cob.concat(resumo[s][c].cobertura); }); });
    itens.push(item("peso_cor", "Quanto a cor pesa", "ok", "Quanto maior o erro da cor, menos ela deve pesar perto do lugar e do que foi visto no campo.",
      ["erro total = √(erro da câmera² + erro da conversão seco-úmido²); o peso foi ajustado para cada erro",
        "√(" + n(erro.camera, 1) + "² + " + n(erro.conversao, 1) + "²) = " + n(erro.total, 1) + ", que dá peso " + n(fatorCor.peso, 2),
        "a chance da cor em cada classe entra elevada a " + n(fatorCor.peso, 2),
        "com esses pesos, o conjunto de 90% conteve a classe certa em " + pct(Math.min.apply(null, cob)) + " a " + pct(Math.max.apply(null, cob)) +
          " dos perfis de levantamentos que não entraram no ajuste"], ["zaidi2013", "bdsolos"], { peso: fatorCor.peso, total: erro.total }));

    // 9. calibração do aparelho
    var MOTIVO_AP = "Cada modelo de celular lê as cores do seu jeito.";
    if (perfil) {
      itens.push(item("aparelho", "Calibração deste celular", "ok", MOTIVO_AP, ["cor corrigida = A × cor + b, em CIELAB (" + (perfil.modelo === "afim" ? "mistura dos três canais" :
        perfil.modelo === "reta" ? "uma reta por canal" : "sem correção, só o erro medido") + ")",
      ["L*", "a*", "b*"].map(function (c, i) {
        return c + " = " + perfil.A[i].map(function (v, j) { return Math.abs(v) < 5e-4 ? "" : n(v, 2) + "·" + ["L*", "a*", "b*"][j]; }).filter(Boolean).join(" + ") + " + " + n(perfil.b[i], 1);
      }).join("; ").replace(/\+ \u2212/g, "\u2212 "), "erro de cor de " + n(erro.camera, 1) + " por canal, no lugar de " + n(K.erro.papel, 1),
      numero(perfil.erro_antes) === null ? "a calibração não traz o erro medido" : "nas " + perfil.n + " cores conhecidas, deixadas de fora uma a uma ou por foto, o erro foi de " +
        n(perfil.erro_antes, 1) + " sem a calibração e " + n(perfil.erro_depois, 1) + " com ela"], ["nodi2023", "li2025"], { antes: perfil.erro_antes, depois: perfil.erro_depois }));
    } else {
      itens.push(item("aparelho", "Calibração deste celular", extras.perfil_fora ? "atencao" : "nao_usada", MOTIVO_AP, ["cor corrigida = A × cor + b, em CIELAB",
        extras.perfil_fora ? "a calibração guardada não entrou na conta: " + extras.perfil_fora : "este celular não foi calibrado com cores conhecidas",
        "vale o erro médio publicado, " + n(erro.camera, 1) + " por canal", "com cartela de cores ou carta de Munsell, o app mede o erro deste celular"], ["nodi2023", "li2025"]));
    }

    // 10. o que não dá para corrigir
    itens.push(item("limites", "O que a folha não corrige", "atencao", "A câmera também muda contraste (HDR, curva de tom) e nitidez, e uma referência só não mede isso.",
      ["sem fórmula: a folha só desloca a cor", "efeitos fora da conta: HDR, curva de tom, nitidez e filtros", "ficam dentro do erro de " + n(erro.camera, 1) + " por canal",
        "em quatro celulares, o desvio do valor Munsell foi de 0,29 a 0,42 com cartela de 24 cores na foto e de 0,59 a 0,89 sem ela"], ["li2025"]));
    return itens;
  }

  return { camera: camera, sugerirLuz: sugerirLuz, avaliarFolha: avaliarFolha, acharFolha: acharFolha, folhaNoPonto: folhaNoPonto, folhaDaFoto: folhaDaFoto, corNoPonto: corNoPonto,
    compararFolhas: compararFolhas, ajustar: ajustar, aplicar: aplicar, perfilServe: perfilServe, lerCartela: lerCartela, relatorio: relatorio };
});
