/* GeoMaker Solo: imóvel, mapa síntese e divisão da área por melhor uso (docs/IMOVEL_USO_ESPEC.md).
 * Escolhe o polígono do CAR (SICAR) ou do SIGEF (INCRA) que contém o ponto, ou usa uma janela de 1 km quando não há
 * nenhum; divide a área numa grade com o declive do Terrain Tiles e a distância à drenagem da BHO e classifica cada
 * célula pela Lei nº 12.651/2012 (APP, uso restrito, Reserva Legal) e pelas classes de declive de Lepsch et al. (2015).
 * Funções puras: o app passa o levantamento, o relevo, os trechos e a tabela dados/imovel.json. É uma divisão técnica de
 * triagem, não desmembramento nem georreferenciamento. Gêmeo em Python: geomaker_solo/imovel.py.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoImovel = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var RAD = Math.PI / 180, MARGEM_DRENAGEM_M = 2000;
  var ROTULO = { car: "CAR", sigef: "SIGEF" };

  function finito(x) { return typeof x === "number" && isFinite(x); }
  function rotulo(fonte, codigo) { return ROTULO[fonte] + " " + (codigo === null ? "sem código" : String(codigo)); }
  function arred(x) { return x >= 0 ? Math.floor(x + 0.5) : -Math.floor(-x + 0.5); }

  /* Número com vírgula e ponto de milhar, meio para longe do zero; zeros finais saem. */
  function fmt(x, casas) {
    var escala = Math.pow(10, casas), k = Math.floor(Math.abs(x) * escala + 0.5);
    var inteiro = Math.floor(k / escala), frac = k - inteiro * escala;
    var s = String(inteiro).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    if (casas && frac) s += "," + String(frac).padStart(casas, "0").replace(/0+$/, "");
    return (x < 0 && k ? "-" : "") + s;
  }

  // ------------------------------------------------------------------------ geometria --
  /* Elipsoide (o GRS80 do SIRGAS 2000 quando a tabela não traz outro): metros por grau pelos raios de curvatura
   * meridiano (M) e normal (N) e a função q da latitude autálica, com sen β = q / qp e Rq² = a² qp / 2 (Snyder, 1987). */
  function elipsoide(E) {
    var a = E && E.a ? E.a : 6378137, inv = E && E.inverso_achatamento ? E.inverso_achatamento : 298.257222101;
    var f = 1 / inv, e2 = f * (2 - f), e = Math.sqrt(e2);
    function q(s) { return (1 - e2) * (s / (1 - e2 * s * s) - Math.log((1 - e * s) / (1 + e * s)) / (2 * e)); }
    var qp = q(1);
    return {
      q: q, qp: qp, rq2: a * a * qp / 2,
      ky: function (lat) { var s = Math.sin(lat * RAD), w = 1 - e2 * s * s; return a * (1 - e2) / (w * Math.sqrt(w)) * RAD; },
      kx: function (lat) { var s = Math.sin(lat * RAD); return a / Math.sqrt(1 - e2 * s * s) * Math.cos(lat * RAD) * RAD; }
    };
  }

  /* Par-ímpar sobre todos os anéis de todas as partes (o buraco fica de fora). */
  function contem(geometria, lon, lat) {
    var dentro = false;
    geometria.forEach(function (poli) {
      poli.forEach(function (anel) {
        for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) {
          var xi = anel[i][0], yi = anel[i][1], xj = anel[j][0], yj = anel[j][1];
          if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) dentro = !dentro;
        }
      });
    });
    return dentro;
  }

  /* Área de um anel fechado no elipsoide, em m², com sinal: o método de Chamberlain e Duquette (2007) na esfera
   * autálica, que preserva a área (latitude autálica no lugar da geodésica e raio Rq). */
  function areaAnel(anel, E) {
    var n = anel.length - 1, total = 0;
    if (n <= 2) return 0;
    for (var i = 0; i < n; i++) {
      var baixo = anel[i], meio = anel[i + 1 === n ? 0 : i + 1], cima = anel[i + 2 >= n ? (i + 2) % n : i + 2];
      total += (cima[0] * RAD - baixo[0] * RAD) * (E.q(Math.sin(meio[1] * RAD)) / E.qp);
    }
    return total * E.rq2 / 2;
  }

  /* Área (ha) de um MultiPolygon no elipsoide: anel externo menos os buracos de cada parte. */
  function areaHa(geometria, elip) {
    var E = elipsoide(elip), t = 0;
    geometria.forEach(function (poli) {
      poli.forEach(function (anel, k) {
        var a = Math.abs(areaAnel(anel, E));
        t += k === 0 ? a : -a;
      });
    });
    return t / 1e4;
  }

  function vertices(geometria) {
    var n = 0;
    geometria.forEach(function (poli) { poli.forEach(function (anel) { n += anel.length; }); });
    return n;
  }

  function caixa(geometria) {
    var c = [Infinity, Infinity, -Infinity, -Infinity];
    geometria.forEach(function (poli) {
      poli.forEach(function (anel) {
        anel.forEach(function (v) {
          if (v[0] < c[0]) c[0] = v[0];
          if (v[1] < c[1]) c[1] = v[1];
          if (v[0] > c[2]) c[2] = v[0];
          if (v[1] > c[3]) c[3] = v[1];
        });
      });
    });
    return c;
  }

  /* Quadrado de lado_m metros no elipsoide, centrado no ponto (P5). */
  function janela(lat, lon, ladoM, elip) {
    var E = elipsoide(elip), meia = ladoM / 2, dlat = meia / E.ky(lat), dlon = meia / E.kx(lat);
    return [[[[lon - dlon, lat - dlat], [lon + dlon, lat - dlat], [lon + dlon, lat + dlat], [lon - dlon, lat + dlat], [lon - dlon, lat - dlat]]]];
  }

  // --------------------------------------------------------------------------- escolha --
  function prioridade(fonte, situacao, TAB) {
    var P = TAB.prioridade, s = situacao === null || situacao === undefined ? "" : String(situacao);
    if (fonte === "car") {
      if (P.excluir.indexOf(s) >= 0) return null;
      return Object.prototype.hasOwnProperty.call(P.car, s) ? P.car[s] : P.car_outros;
    }
    return /cancel/i.test(s) ? null : P.sigef;
  }

  function ordem(a, b) {
    if (a.prioridade !== b.prioridade) return a.prioridade - b.prioridade;
    if (a.area_ha !== b.area_ha) return a.area_ha - b.area_ha;
    var ca = a.codigo === null ? "" : String(a.codigo), cb = b.codigo === null ? "" : String(b.codigo);
    return ca < cb ? -1 : ca > cb ? 1 : 0;
  }

  /* P3 a P6: o polígono que contém o ponto, ou a janela de 1 km com o motivo de cada fonte. */
  function escolher(lev, lat, lon, TAB) {
    var T = TAB.textos, resultados = (lev && lev.resultados) || [], motivos = {}, cand = [], alertas = [];
    ["car", "sigef"].forEach(function (id) {
      var r = resultados.filter(function (x) { return x && x.id === id; })[0];
      if (!r) { motivos[id] = T.motivo_nao_consultado; return; }
      if (r.situacao !== "ok") { motivos[id] = T.motivo_sem_resposta; return; }
      var ps = (r.dados && r.dados.poligonos) || [];
      if (!ps.length) { motivos[id] = r.n ? T.motivo_sem_geometria : T.motivo_nenhum; return; }
      var meus = [];
      ps.forEach(function (p) {
        if (!contem(p.geometria, lon, lat)) return;
        var c = { fonte: id, codigo: p.codigo === undefined ? null : p.codigo, situacao: p.situacao === undefined ? null : p.situacao,
          area_declarada_ha: finito(p.area_declarada_ha) ? p.area_declarada_ha : null,
          modulos_fiscais: finito(p.modulos_fiscais) ? p.modulos_fiscais : null, geometria: p.geometria,
          area_ha: areaHa(p.geometria, TAB.elipsoide), prioridade: prioridade(id, p.situacao, TAB), motivo: null };
        if (c.prioridade === null) c.motivo = T.motivo_cancelado;
        else if (vertices(c.geometria) > TAB.max_vertices || c.area_ha > TAB.max_area_ha) {
          c.prioridade = null;
          c.motivo = T.motivo_grande;
          alertas.push("O polígono do " + rotulo(id, c.codigo) + " passa de " + fmt(TAB.max_area_ha, 0) + " ha ou de " +
            fmt(TAB.max_vertices, 0) + " vértices e não foi dividido.");
        }
        meus.push(c);
        cand.push(c);
      });
      if (!meus.length) motivos[id] = T.motivo_fora;
      else {
        var validos = meus.filter(function (c) { return c.prioridade !== null; });
        motivos[id] = validos.length ? null : meus[0].motivo;
      }
    });
    var validos = cand.filter(function (c) { return c.prioridade !== null; }).sort(ordem);
    var fora = cand.filter(function (c) { return c.prioridade === null; });
    var escolhido = validos.length ? validos[0] : null;
    var sobrepostos = validos.slice(1).concat(fora).map(function (c) {
      return { fonte: c.fonte, codigo: c.codigo, situacao: c.situacao, area_ha: c.area_ha };
    });
    if (escolhido && sobrepostos.length) {
      alertas.push("O ponto está em mais de um polígono: " + sobrepostos.map(function (s) {
        return rotulo(s.fonte, s.codigo) + (s.situacao ? " (" + s.situacao + ")" : "");
      }).join("; ") + ". A divisão usa o " + rotulo(escolhido.fonte, escolhido.codigo) + ".");
    }
    if (escolhido && escolhido.area_declarada_ha !== null && escolhido.area_declarada_ha > 0) {
      var dif = Math.abs(escolhido.area_ha - escolhido.area_declarada_ha) / escolhido.area_declarada_ha;
      if (dif > TAB.tolerancia_area) {
        alertas.push("A área calculada (" + fmt(escolhido.area_ha, 1) + " ha) difere da declarada (" + fmt(escolhido.area_declarada_ha, 1) +
          " ha) em " + fmt(100 * dif, 0) + "%.");
      }
    }
    if (!escolhido) {
      var g = janela(lat, lon, TAB.janela_m, TAB.elipsoide);
      return { situacao: "janela", fonte: "janela", codigo: null, situacao_cadastro: null, area_declarada_ha: null,
        area_ha: areaHa(g, TAB.elipsoide), modulos_fiscais: null, geometria: g, sobrepostos: sobrepostos, motivos: motivos, alertas: alertas };
    }
    return { situacao: "ok", fonte: escolhido.fonte, codigo: escolhido.codigo, situacao_cadastro: escolhido.situacao,
      area_declarada_ha: escolhido.area_declarada_ha, area_ha: escolhido.area_ha, modulos_fiscais: escolhido.modulos_fiscais,
      geometria: escolhido.geometria, sobrepostos: sobrepostos, motivos: motivos, alertas: alertas };
  }

  // ---------------------------------------------------------------------- reserva legal --
  function amazoniaLegal(uf, lat, lon, A) {
    if (!uf) return null;
    var u = String(uf).toUpperCase();
    if (A.ufs.indexOf(u) >= 0) return true;
    if (A.ao_norte_de_13s.indexOf(u) >= 0) return lat > -13;
    if (A.a_oeste_de_44w.indexOf(u) >= 0) return lon < -44;
    return false;
  }

  /* Percentual do art. 12 (Amazônia Legal pelo art. 3º, I; dentro dela, pela vegetação do IBGE no ponto). */
  function reservaLegal(uf, lat, lon, vegetacao, TAB) {
    var RL = TAB.reserva_legal, al = amazoniaLegal(uf, lat, lon, TAB.amazonia_legal);
    if (al === null) return { percentual: null, base: null, amazonia_legal: null, motivo: TAB.textos.motivo_uf };
    if (!al) return { percentual: RL.fora.percentual, base: RL.fora.base, amazonia_legal: false, motivo: null };
    var v = vegetacao ? String(vegetacao) : "";
    for (var i = 0; i < RL.dentro.length && v; i++) {
      if (new RegExp(RL.dentro[i].padrao, "i").test(v)) {
        return { percentual: RL.dentro[i].percentual, base: RL.dentro[i].base, amazonia_legal: true, motivo: null };
      }
    }
    return { percentual: null, base: null, amazonia_legal: true, motivo: TAB.textos.sem_vegetacao };
  }

  // ------------------------------------------------------------------------- zoneamento --
  /* Gradiente de Horn em 3 × 3 (o mesmo de territorio.js), com as bordas repetidas. */
  function gradiente(g, lado, mpp, i, j) {
    function z(a, b) { return g[Math.min(lado - 1, Math.max(0, a)) * lado + Math.min(lado - 1, Math.max(0, b))]; }
    var a = z(i - 1, j - 1), b = z(i - 1, j), c = z(i - 1, j + 1), d = z(i, j - 1), f = z(i, j + 1);
    var gg = z(i + 1, j - 1), h = z(i + 1, j), k = z(i + 1, j + 1);
    return [((c + 2 * f + k) - (a + 2 * d + gg)) / (8 * mpp), ((a + 2 * b + c) - (gg + 2 * h + k)) / (8 * mpp)];
  }

  /* Arestas de todos os anéis na ordem do teste par-ímpar: [x atual, y atual, x anterior, y anterior]. */
  function arestas(geometria) {
    var out = [];
    geometria.forEach(function (poli) {
      poli.forEach(function (anel) {
        for (var i = 0, j = anel.length - 1; i < anel.length; j = i++) out.push([anel[i][0], anel[i][1], anel[j][0], anel[j][1]]);
      });
    });
    return out;
  }

  function distanciaSegmento(xc, yc, s) {
    var dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy;
    var t = l2 ? Math.max(0, Math.min(1, ((xc - s[0]) * dx + (yc - s[1]) * dy) / l2)) : 0;
    var px = s[0] + t * dx - xc, py = s[1] + t * dy - yc;
    return Math.sqrt(px * px + py * py);
  }

  function seis(x) { return arred(x * 1e6) / 1e6; }
  function sete(x) { return arred(x * 1e7) / 1e7; }

  /* Distância (m), no plano local, do ponto ao vértice mais afastado do polígono. */
  function maisLonge(geometria, lat, lon, kx, ky) {
    var m = 0;
    geometria.forEach(function (poli) {
      poli.forEach(function (anel) {
        anel.forEach(function (v) {
          var x = (v[0] - lon) * kx, y = (v[1] - lat) * ky, d = Math.sqrt(x * x + y * y);
          if (d > m) m = d;
        });
      });
    });
    return m;
  }

  // ---------------------------------------------------------------------- glebas (Z9) --
  /* Manchas de células da mesma classe (1 a 7) ligadas pelos lados: { rotulo por célula, lista na ordem da grade }. */
  function manchas(cod, nx, ny) {
    var n = nx * ny, rotulo = new Array(n), lista = [], k, p, q;
    for (k = 0; k < n; k++) rotulo[k] = -1;
    for (k = 0; k < n; k++) {
      if (rotulo[k] >= 0 || cod[k] < 1 || cod[k] > 7) continue;
      var cel = [k], r = lista.length;
      rotulo[k] = r;
      for (p = 0; p < cel.length; p++) {
        var a = cel[p], j = a % nx, viz = [a - nx, a + nx, j ? a - 1 : -1, j < nx - 1 ? a + 1 : -1];
        for (q = 0; q < 4; q++) {
          var b = viz[q];
          if (b >= 0 && b < n && rotulo[b] < 0 && cod[b] === cod[k]) { rotulo[b] = r; cel.push(b); }
        }
      }
      cel.sort(function (x, y) { return x - y; });
      lista.push({ codigo: cod[k], celulas: cel });
    }
    return { rotulo: rotulo, lista: lista };
  }
  /* Da maior para a menor; no empate, a que começa antes na grade. */
  function maiorAntes(a, b) { return b.celulas.length - a.celulas.length || a.celulas[0] - b.celulas[0]; }

  /* Distância de Chebyshev (em células) até a primeira célula que não é da mesma mancha, por busca em largura: com
   * distância d, o quadrado de 2d − 1 células de lado em volta cabe na mancha. */
  function profundidade(rotulo, nx, ny) {
    var n = nx * ny, d = new Array(n), fila = [], k, q;
    function vizinho(k, q) {   // q de 0 a 8 (4 é a própria célula); -1 fora da grade
      var i = Math.floor(k / nx) + Math.floor(q / 3) - 1, j = k % nx + q % 3 - 1;
      return i >= 0 && j >= 0 && i < ny && j < nx ? i * nx + j : -1;
    }
    for (k = 0; k < n; k++) {
      d[k] = 0;
      if (rotulo[k] < 0) continue;
      for (q = 0; q < 9 && !d[k]; q++) {
        var v = vizinho(k, q);
        if (v < 0 || rotulo[v] !== rotulo[k]) d[k] = 1;
      }
      if (d[k]) fila.push(k);
    }
    for (var p = 0; p < fila.length; p++) {
      for (q = 0; q < 9; q++) {
        var w = vizinho(fila[p], q);
        if (w >= 0 && !d[w] && rotulo[w] === rotulo[fila[p]]) { d[w] = d[fila[p]] + 1; fila.push(w); }
      }
    }
    return d;
  }

  /* g = {lado, lon0, lat0, dlon, dlat, total (células do imóvel), ponto (célula da amostra ou -1)}. */
  function glebas(cod, nx, ny, g, decl, TAB) {
    var T = TAB.glebas, celHa = g.lado * g.lado / 1e4, M = manchas(cod, nx, ny), d = profundidade(M.rotulo, nx, ny);
    var minimo = Math.min(T.minimo_ha, T.minimo_fracao * g.total * celHa), lista = [], sobra = { n: 0, celulas: 0 };
    M.lista.slice().sort(maiorAntes).forEach(function (m) {
      var n = m.celulas.length, ha = n * celHa, si = 0, sj = 0, soma = 0, com = 0, fundo = 0;
      if (ha < minimo - 1e-9 || lista.length >= T.maximo) { sobra.n++; sobra.celulas += n; return; }
      m.celulas.forEach(function (k) {
        si += Math.floor(k / nx);
        sj += k % nx;
        if (decl[k] !== null) { soma += decl[k]; com++; }
        if (d[k] > fundo) fundo = d[k];
      });
      var ci = si / n, cj = sj / n, melhor = -1, menor = Infinity;
      m.celulas.forEach(function (k) {   // a mais interna; no empate, a mais perto do centroide
        if (d[k] !== fundo) return;
        var a = Math.floor(k / nx) - ci, b = k % nx - cj, q = a * a + b * b;
        if (q < menor) { menor = q; melhor = k; }
      });
      lista.push({ n: lista.length + 1, codigo: m.codigo, celulas: n, ha: ha, pct: 100 * n / g.total,
        lat: seis(g.lat0 - (Math.floor(melhor / nx) + 0.5) * g.dlat), lon: seis(g.lon0 + (melhor % nx + 0.5) * g.dlon),
        folga_m: (fundo - 0.5) * g.lado, declive_medio_pct: com ? soma / com : null,
        amostras: T.amostrar.indexOf(m.codigo) >= 0 ? Math.ceil(ha / T.amostra_max_ha - 1e-9) : null,
        com_ponto: g.ponto >= 0 && M.rotulo[g.ponto] === M.rotulo[m.celulas[0]] });
    });
    return { minimo_ha: minimo, lista: lista, demais: { n: sobra.n, ha: sobra.celulas * celHa } };
  }

  function textoUso(c, semiarido, T) {
    return c.uso + (semiarido === true && (c.codigo === 5 || c.codigo === 6) ? T.semiarido : "");
  }

  /* Z1 a Z8. e = {imovel (resultado de escolher), lat, lon, terreno: {geo, alturas} | null, trechos: [...] | null, uf,
   * semiarido, vegetacao}. */
  function zonear(e, TAB) {
    var im = e.imovel, T = TAB.textos, L = T.limitacoes, E = elipsoide(TAB.elipsoide), geom = im.geometria, cx = caixa(geom);
    // projeção plana local: metros por grau no centro da caixa, pelos raios de curvatura do elipsoide
    var lat0 = (cx[1] + cx[3]) / 2, kx = E.kx(lat0), ky = E.ky(lat0);
    var area = finito(im.area_ha) ? im.area_ha : areaHa(geom, TAB.elipsoide);
    var lado = Math.max(TAB.celula_min_m, Math.ceil(Math.sqrt(area * 1e4 / TAB.max_celulas) - 1e-9));
    var largura = (cx[2] - cx[0]) * kx, altura = (cx[3] - cx[1]) * ky;
    var nx = Math.max(1, Math.ceil(largura / lado - 1e-9)), ny = Math.max(1, Math.ceil(altura / lado - 1e-9));
    var dlon = lado / kx, dlat = lado / ky, celHa = lado * lado / 1e4;
    var cod = new Array(nx * ny), dist = new Array(nx * ny), decl = new Array(nx * ny), ar = arestas(geom), i, j, k;
    // células dentro (centro no polígono, mesmo par-ímpar de contem)
    var dentro = [];
    for (i = 0; i < ny; i++) {
      var lat = cx[3] - (i + 0.5) * dlat, xs = [];
      ar.forEach(function (s) { if ((s[1] > lat) !== (s[3] > lat)) xs.push((s[2] - s[0]) * (lat - s[1]) / (s[3] - s[1]) + s[0]); });
      xs.sort(function (a, b) { return a - b; });
      var p = 0;
      for (j = 0; j < nx; j++) {
        var lon = cx[0] + (j + 0.5) * dlon;
        while (p < xs.length && xs[p] <= lon) p++;
        k = i * nx + j;
        cod[k] = (xs.length - p) % 2 === 1 ? -1 : 0;
        if (cod[k] === -1) dentro.push(k);
      }
    }
    if (!dentro.length) {
      return { situacao: "sem_celulas", fonte: im.fonte, celula_m: lado, area_ha: area, alertas: im.alertas.slice(),
        limitacoes: [L.parcelamento] };
    }
    // relevo
    var t = e.terreno, G = t && t.geo && t.alturas ? t.geo : null, n2 = G ? Math.pow(2, G.z) : 0, declPix = {};
    function pixel(lon, lat) {
      var la = lat * RAD, px = (lon + 180) / 360 * 256 * n2;
      var py = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * 256 * n2;
      var jj = Math.floor(px) - G.x0, ii = Math.floor(py) - G.y0;
      return ii >= 0 && jj >= 0 && ii < G.lado && jj < G.lado ? ii * G.lado + jj : -1;
    }
    function declive(q) {
      if (!Object.prototype.hasOwnProperty.call(declPix, q)) {
        var gr = gradiente(t.alturas, G.lado, G.mpp, Math.floor(q / G.lado), q % G.lado);
        declPix[q] = 100 * Math.sqrt(gr[0] * gr[0] + gr[1] * gr[1]);
      }
      return declPix[q];
    }
    // drenagem (projeção plana local: x para leste a partir do oeste da caixa, y para o sul a partir do norte)
    var trechos = e.trechos, segs = [], desenhoTr = [], M = MARGEM_DRENAGEM_M;
    var folga = 0.1 * Math.max(largura, altura);
    if (trechos) {
      trechos.forEach(function (tr) {
        (tr.caminhos || []).forEach(function (c) {
          if (!Array.isArray(c) || !c.length) return;
          var perto = false, P = c.map(function (v) { return [(v[0] - cx[0]) * kx, (cx[3] - v[1]) * ky]; });
          function cruza(a, b, m) {
            return Math.max(a[0], b[0]) >= -m && Math.min(a[0], b[0]) <= largura + m && Math.max(a[1], b[1]) >= -m && Math.min(a[1], b[1]) <= altura + m;
          }
          // um ponto só vira um segmento de comprimento zero
          for (var q = 0; q < Math.max(1, P.length - 1); q++) {
            var a = P[q], b = P.length > 1 ? P[q + 1] : P[q];
            if (cruza(a, b, M)) segs.push([a[0], a[1], b[0], b[1]]);
            if (cruza(a, b, folga)) perto = true;
          }
          if (perto) desenhoTr.push(c.map(function (v) { return [seis(v[0]), seis(v[1])]; }));
        });
      });
    }
    var comRelevo = 0, somaD = 0, maxD = null, minA = null, maxA = null, faixa = TAB.app_hidrica_m;
    dentro.forEach(function (k) {
      var ii = Math.floor(k / nx), jj = k % nx, xc = (jj + 0.5) * lado, yc = (ii + 0.5) * lado, d = Infinity;
      for (var q = 0; q < segs.length; q++) { var dd = distanciaSegmento(xc, yc, segs[q]); if (dd < d) d = dd; }
      dist[k] = d;
      var q2 = G ? pixel(cx[0] + (jj + 0.5) * dlon, cx[3] - (ii + 0.5) * dlat) : -1;
      var s = null;
      if (q2 >= 0) {
        s = declive(q2);
        comRelevo++;
        somaD += s;
        if (maxD === null || s > maxD) maxD = s;
        var alt = t.alturas[q2];
        if (minA === null || alt < minA) minA = alt;
        if (maxA === null || alt > maxA) maxA = alt;
      }
      decl[k] = s;
      if (d <= faixa) cod[k] = 1;
      else if (s === null) cod[k] = 8;
      else if (s > TAB.declive_app_pct) cod[k] = 2;
      else if (s >= TAB.declive_restrito_pct) cod[k] = 3;
      else if (s >= 15) cod[k] = 4;
      else if (s >= 5) cod[k] = 5;
      else cod[k] = 6;
    });
    function conta(c) { var n = 0; dentro.forEach(function (k) { if (cod[k] === c) n++; }); return n; }
    // Reserva Legal (Z5)
    var rl = reservaLegal(e.uf, e.lat, e.lon, e.vegetacao, TAB), appHa = (conta(1) + conta(2)) * celHa;
    var exigida = rl.percentual === null ? null : rl.percentual / 100 * area, origem = {}, n = 0;
    if (exigida !== null) {
      var frag = TAB.fragilidade, candidatos = dentro.filter(function (k) { return frag.indexOf(cod[k]) >= 0; });
      candidatos.sort(function (a, b) {
        var fa = frag.indexOf(cod[a]), fb = frag.indexOf(cod[b]);
        if (fa !== fb) return fa - fb;
        if (dist[a] !== dist[b]) return dist[a] < dist[b] ? -1 : 1;
        return a - b;
      });
      n = Math.min(candidatos.length, Math.ceil(exigida * 1e4 / (lado * lado) - 1e-9));
      for (var q = 0; q < n; q++) {
        var c0 = String(cod[candidatos[q]]);
        origem[c0] = (origem[c0] || 0) + celHa;
        cod[candidatos[q]] = 7;
      }
    }
    var mf = im.modulos_fiscais, art67 = im.fonte === "car" && finito(mf) && mf <= TAB.reserva_legal.art67_mf;
    var rlOut = { percentual: rl.percentual, base: rl.base, motivo: rl.motivo, amazonia_legal: rl.amazonia_legal,
      exigida_ha: exigida, sugerida_ha: exigida === null ? null : n * celHa, origem: origem,
      falta_art15_ha: exigida === null ? null : Math.max(0, exigida - appHa), art67: art67,
      texto_art67: art67 ? T.art67 : null, texto_art15: exigida === null ? null : T.art15 };
    // faixa da área consolidada (Z6)
    var consolidada = null;
    if (im.fonte === "car" && finito(mf)) {
      var linha = TAB.consolidada.filter(function (x) { return x.ate_mf === null || mf <= x.ate_mf; })[0];
      var haC = null;
      if (linha.faixa_m !== null && trechos) {
        var nc = 0;
        dentro.forEach(function (k) { if (dist[k] <= linha.faixa_m) nc++; });
        haC = nc * celHa;
      }
      consolidada = { faixa_m: linha.faixa_m, texto: linha.texto, ha: haC };
    }
    // extensão da drenagem dentro do polígono (passos de até meia célula)
    var drenagem = null;
    if (trechos) {
      drenagem = 0;
      trechos.forEach(function (tr) {
        (tr.caminhos || []).forEach(function (c) {
          if (!Array.isArray(c)) return;
          for (var q = 0; q + 1 < c.length; q++) {
            var a = c[q], b = c[q + 1];
            if (Math.max(a[0], b[0]) < cx[0] || Math.min(a[0], b[0]) > cx[2] || Math.max(a[1], b[1]) < cx[1] || Math.min(a[1], b[1]) > cx[3]) continue;
            var ddx = (b[0] - a[0]) * kx, ddy = (b[1] - a[1]) * ky, comp = Math.sqrt(ddx * ddx + ddy * ddy);
            var passos = Math.max(1, Math.ceil(comp / (lado / 2)));
            for (var r = 0; r < passos; r++) {
              var u = (r + 0.5) / passos;
              if (contem(geom, a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]))) drenagem += comp / passos;
            }
          }
        });
      });
    }
    // corridas por linha, de norte a sul
    var linhas = [];
    for (i = 0; i < ny; i++) {
      var lin = [], atual = null, cont = 0;
      for (j = 0; j < nx; j++) {
        var v = cod[i * nx + j];
        if (v === atual) cont++;
        else { if (atual !== null) lin.push([atual, cont]); atual = v; cont = 1; }
      }
      lin.push([atual, cont]);
      linhas.push(lin);
    }
    var total = dentro.length;
    var classes = TAB.classes.map(function (c) {
      var nn = conta(c.codigo);
      return { codigo: c.codigo, nome: c.nome, artigo: c.artigo, uso: textoUso(c, e.semiarido, T), cor: c.cor.slice(),
        celulas: nn, ha: nn * celHa, pct: 100 * nn / total };
    });
    var alertas = im.alertas.slice(), cobertura = 100 * comRelevo / total;
    if (cobertura < 100) {
      alertas.push("O modelo de elevação cobre " + fmt(cobertura, 0) + "% da área; as células fora dele ficaram sem classe de declive.");
    }
    if (trechos && finito(e.raio_drenagem_m) && maisLonge(geom, e.lat, e.lon, kx, ky) > e.raio_drenagem_m) {
      alertas.push("A drenagem foi consultada num raio de " + fmt(e.raio_drenagem_m / 1000, 1) +
        " km do ponto; a parte do imóvel além dele pode ter cursos d'água que não estão no mapa.");
    }
    // célula do ponto da amostra (a do centro fora do polígono não tem classe)
    var jp = Math.floor((e.lon - cx[0]) / dlon), ip = Math.floor((cx[3] - e.lat) / dlat);
    var kp = jp >= 0 && jp < nx && ip >= 0 && ip < ny ? ip * nx + jp : -1;
    var limitacoes = [im.fonte === "janela" ? L.janela : L.cadastro, L.relevo, trechos ? L.drenagem : L.sem_drenagem, L.classes];
    if (exigida !== null) limitacoes.push(L.reserva);
    limitacoes.push(L.parcelamento);
    return {
      situacao: "ok", fonte: im.fonte,
      imovel: { fonte: im.fonte, codigo: im.codigo, situacao_cadastro: im.situacao_cadastro, area_declarada_ha: im.area_declarada_ha,
        area_ha: area, modulos_fiscais: im.modulos_fiscais, sobrepostos: im.sobrepostos, motivos: im.motivos },
      geometria: geom, ponto: [e.lon, e.lat], celula_m: lado,
      grade: { nx: nx, ny: ny, lon0: cx[0], lat0: cx[3], dlon: dlon, dlat: dlat, linhas: linhas },
      classes: classes, ponto_classe: kp >= 0 && cod[kp] ? cod[kp] : null,
      glebas: glebas(cod, nx, ny, { lado: lado, lon0: cx[0], lat0: cx[3], dlon: dlon, dlat: dlat, total: total, ponto: kp }, decl, TAB),
      area_ha: area, area_celulas_ha: total * celHa, cobertura_relevo_pct: cobertura,
      drenagem_disponivel: !!trechos, drenagem_m: drenagem, trechos_desenho: desenhoTr,
      declive: comRelevo ? { medio_pct: somaD / comRelevo, max_pct: maxD } : null,
      altitude: comRelevo ? { min_m: minA, max_m: maxA } : null,
      rl: rlOut, consolidada: consolidada, alertas: alertas, limitacoes: limitacoes
    };
  }

  /* A1: do levantamento do app para a divisão. t = {lat, lon, lev, geo, grade (relevo)}, op = {semiarido}. */
  function analisar(t, op, TAB) {
    var lev = t.lev, b = t.geo ? t.geo.bacia : null, ok = !!b && b.situacao === "ok" && !!b.trechos_ok, veg = null;
    ((lev && lev.resultados) || []).forEach(function (r) {
      if (!r || r.id !== "vegetacao" || r.situacao !== "ok" || !r.dados) return;
      veg = [r.dados.original, r.dados.legenda].filter(function (x) { return x && x !== "—"; })[0] || null;
    });
    var im = escolher(lev, t.lat, t.lon, TAB), z = zonear({ imovel: im, lat: t.lat, lon: t.lon, terreno: t.grade || null,
      trechos: ok ? b.trechos || [] : null, raio_drenagem_m: ok && finito(b.raio_m) ? b.raio_m : null,
      uf: lev && lev.municipio ? lev.municipio.uf : null, semiarido: op ? op.semiarido : null, vegetacao: veg }, TAB);
    z.curvas = z.situacao === "ok" ? curvas(t.grade, caixa(im.geometria), TAB) : null;
    return z;
  }

  /* A1: a divisão que fica depois de uma consulta nova. A anterior volta, inteira, quando a nova falhou ou perdeu o polígono, o relevo ou
   * a drenagem porque um serviço não respondeu; o que o cadastro respondeu de diferente vale. */
  function preferir(nova, anterior, TAB) {
    if (!anterior || anterior.situacao !== "ok") return nova;
    if (nova.situacao !== "ok") return nova.situacao === "falhou" ? anterior : nova;
    var poligono = nova.fonte !== anterior.fonte && nova.imovel.motivos[anterior.fonte] === TAB.textos.motivo_sem_resposta;
    return poligono || (anterior.declive && !nova.declive) || (anterior.drenagem_disponivel && !nova.drenagem_disponivel) ? anterior : nova;
  }

  // ------------------------------------------------------------- curvas de nível (Z10) --
  /* Quadrados marchantes entre os centros dos pixels do relevo que cobrem a caixa [oeste, sul, leste, norte]. */
  function curvas(terreno, cx, TAB) {
    if (!terreno || !terreno.geo || !terreno.alturas) return null;
    var G = terreno.geo, h = terreno.alturas, lado = G.lado, n2 = 256 * Math.pow(2, G.z), i, j;
    function lonDe(x) { return (G.x0 + x + 0.5) / n2 * 360 - 180; }
    function latDe(y) { var v = Math.PI * (1 - 2 * (G.y0 + y + 0.5) / n2); return Math.atan((Math.exp(v) - Math.exp(-v)) / 2) / RAD; }
    function xDe(lon) { return (lon + 180) / 360 * n2 - G.x0 - 0.5; }
    function yDe(lat) { var la = lat * RAD; return (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n2 - G.y0 - 0.5; }
    function limite(v) { return Math.max(0, Math.min(lado - 1, v)); }
    var j0 = limite(Math.floor(xDe(cx[0])) - 1), j1 = limite(Math.ceil(xDe(cx[2])) + 1);
    var i0 = limite(Math.floor(yDe(cx[3])) - 1), i1 = limite(Math.ceil(yDe(cx[1])) + 1), mn = Infinity, mx = -Infinity;
    for (i = i0; i <= i1; i++) for (j = j0; j <= j1; j++) { mn = Math.min(mn, h[i * lado + j]); mx = Math.max(mx, h[i * lado + j]); }
    var vs = TAB.curvas.intervalos, passo = vs.filter(function (v) { return (mx - mn) / v <= TAB.curvas.maximo; })[0] || vs[vs.length - 1], linhas = [];

    function nivel(z) {
      var pontos = {}, liga = {};
      function corte(a, b) { return (z - a) / (b - a); }
      // a aresta horizontal (i, j)-(i, j + 1) tem chave par; a vertical (i, j)-(i + 1, j), ímpar
      function horizontal(i, j) {
        var k = 2 * (i * lado + j);
        pontos[k] = [lonDe(j + corte(h[i * lado + j], h[i * lado + j + 1])), latDe(i)];
        return k;
      }
      function vertical(i, j) {
        var k = 2 * (i * lado + j) + 1;
        pontos[k] = [lonDe(j), latDe(i + corte(h[i * lado + j], h[(i + 1) * lado + j]))];
        return k;
      }
      function unir(a, b) { (liga[a] = liga[a] || []).push(b); (liga[b] = liga[b] || []).push(a); }
      for (var i = i0; i < i1; i++) {
        for (var j = j0; j < j1; j++) {
          var a = h[i * lado + j] >= z, b = h[i * lado + j + 1] >= z, c = h[(i + 1) * lado + j + 1] >= z, d = h[(i + 1) * lado + j] >= z, arest = [];
          if (a !== b) arest.push(horizontal(i, j));
          if (b !== c) arest.push(vertical(i, j + 1));
          if (d !== c) arest.push(horizontal(i + 1, j));
          if (a !== d) arest.push(vertical(i, j));
          if (arest.length === 2) unir(arest[0], arest[1]);
          else if (arest.length === 4) {   // sela: a média dos quatro cantos diz quem se liga
            var alto = (h[i * lado + j] + h[i * lado + j + 1] + h[(i + 1) * lado + j + 1] + h[(i + 1) * lado + j]) / 4 >= z;
            if (alto === a) { unir(arest[0], arest[1]); unir(arest[2], arest[3]); } else { unir(arest[0], arest[3]); unir(arest[1], arest[2]); }
          }
        }
      }
      // encadeia os segmentos: primeiro as curvas abertas (pontas), depois os anéis
      var chaves = Object.keys(liga).map(Number).sort(function (x, y) { return x - y; });
      function seguir(k) {
        var out = [k], atual = k, prox;
        while (liga[atual].length) {
          prox = liga[atual].shift();
          liga[prox].splice(liga[prox].indexOf(atual), 1);
          out.push(prox);
          atual = prox;
        }
        linhas.push({ altitude_m: z, pontos: out.map(function (q) { return [seis(pontos[q][0]), seis(pontos[q][1])]; }) });
      }
      chaves.forEach(function (k) { if (liga[k].length === 1) seguir(k); });
      chaves.forEach(function (k) { if (liga[k].length === 2) seguir(k); });
    }
    if (mx > mn) for (var z = Math.floor(mn / passo) * passo + passo; z <= mx; z += passo) nivel(z);
    return { intervalo_m: passo, linhas: linhas };
  }

  // -------------------------------------------------------------------------- GeoJSON --
  function expandir(linhas, nx, ny) {
    var cod = new Array(nx * ny), k = 0;
    linhas.forEach(function (lin) { lin.forEach(function (p) { for (var q = 0; q < p[1]; q++) cod[k++] = p[0]; }); });
    return cod;
  }

  /* Anéis da mancha r em cantos de célula [x, y] (y para o sul), fechados: o externo primeiro, no sentido anti-horário
   * do mapa, e depois os buracos. Na quina em que duas células só se tocam, o anel segue a célula de fora, e não a de
   * dentro: assim nenhum anel passa duas vezes pelo mesmo vértice. */
  function aneisDe(m, r, rotulo, nx, ny) {
    // sentidos: 0 oeste (lado de cima), 1 sul (lado esquerdo), 2 leste (lado de baixo), 3 norte (lado direito)
    var saidas = {}, L = nx + 1, passo = [-1, L, 1, -L], aneis = [];
    m.celulas.forEach(function (k) {
      var j = k % nx, i = Math.floor(k / nx);
      if (i === 0 || rotulo[k - nx] !== r) por(i * L + j + 1, 0);
      if (j === 0 || rotulo[k - 1] !== r) por(i * L + j, 1);
      if (i === ny - 1 || rotulo[k + nx] !== r) por((i + 1) * L + j, 2);
      if (j === nx - 1 || rotulo[k + 1] !== r) por((i + 1) * L + j + 1, 3);
    });
    function por(v, s) { (saidas[v] = saidas[v] || []).push(s); }
    function tirar(v, s) { saidas[v].splice(saidas[v].indexOf(s), 1); }
    function anel(v0, s0) {
      var v = v0, s = s0, passos = [];
      do {
        tirar(v, s);
        passos.push([v, s]);
        v += passo[s];
        var o = saidas[v], direita = (s + 3) % 4;
        s = o.indexOf(direita) >= 0 ? direita : o[0];
      } while (v !== v0);
      var pts = passos.filter(function (p, q) { return passos[(q + passos.length - 1) % passos.length][1] !== p[1]; })
        .map(function (p) { return [p[0] % L, Math.floor(p[0] / L)]; });
      aneis.push(pts.concat([pts[0].slice()]));
    }
    // todo anel tem um lado de cima: o da primeira célula é do externo; os que sobram são dos buracos
    m.celulas.forEach(function (k) {
      var i = Math.floor(k / nx), v = i * L + k % nx + 1;
      if ((i === 0 || rotulo[k - nx] !== r) && saidas[v].indexOf(0) >= 0) anel(v, 0);
    });
    return aneis;
  }

  /* Contorno de cada mancha da grade, da maior para a menor (a ordem das glebas). */
  function contornos(linhas, nx, ny) {
    var M = manchas(expandir(linhas, nx, ny), nx, ny);
    return M.lista.slice().sort(maiorAntes).map(function (m) {
      return { codigo: m.codigo, celulas: m.celulas.length, aneis: aneisDe(m, M.rotulo[m.celulas[0]], M.rotulo, nx, ny) };
    });
  }

  function hex(c) { return "#" + c.map(function (v) { return ("0" + v.toString(16)).slice(-2); }).join(""); }
  function duas(x) { return finito(x) ? arred(x * 100) / 100 : null; }

  /* A4: o mapa inteiro para o QGIS ou o Google Earth (RFC 7946: WGS 84, anel externo no sentido anti-horário). */
  function geojson(z, op) {
    var g = z.grade, por = {}, f = [], im = z.imovel;
    z.classes.forEach(function (c) { por[c.codigo] = c; });
    function lonlat(p) { return [sete(g.lon0 + p[0] * g.dlon), sete(g.lat0 - p[1] * g.dlat)]; }
    function feicao(tipo, nome, geometria, coordenadas, extra) {
      f.push({ type: "Feature", properties: Object.assign({ name: nome, tipo: tipo }, extra || {}), geometry: { type: geometria, coordinates: coordenadas } });
    }
    function sentido(anel, i) {   // regra da mão direita nos anéis que vêm do cadastro
      var s = 0;
      for (var k = 1; k < anel.length; k++) s += anel[k - 1][0] * anel[k][1] - anel[k][0] * anel[k - 1][1];
      return (i === 0) === (s > 0) ? anel : anel.slice().reverse();
    }
    feicao("imovel", im.fonte === "janela" ? "Janela de 1 km em volta da amostra" : rotulo(im.fonte, im.codigo), "MultiPolygon", z.geometria.map(function (poli) { return poli.map(sentido); }),
      { fonte: im.fonte === "janela" ? "janela em volta do ponto (não é o imóvel)" : ROTULO[im.fonte], codigo: im.codigo, situacao: im.situacao_cadastro,
        area_declarada_ha: im.area_declarada_ha, area_calculada_ha: duas(im.area_ha), modulos_fiscais: im.modulos_fiscais });
    var C = contornos(g.linhas, g.nx, g.ny), n = z.glebas.lista.length, resto = {};
    C.forEach(function (c, k) {
      var aneis = c.aneis.map(function (a) { return a.map(lonlat); }), x = z.glebas.lista[k], cl = por[c.codigo];
      if (k >= n) { (resto[c.codigo] = resto[c.codigo] || { aneis: [], celulas: 0 }).aneis.push(aneis); resto[c.codigo].celulas += c.celulas; return; }
      feicao("gleba", "Gleba " + x.n + ": " + cl.nome, "Polygon", aneis, { n: x.n, classe: x.codigo, uso: cl.nome, uso_indicado: cl.uso, base: cl.artigo, area_ha: duas(x.ha), parte_pct: duas(x.pct),
        declive_medio_pct: duas(x.declive_medio_pct), amostras_compostas: x.amostras, com_a_amostra_do_laudo: x.com_ponto, fill: hex(cl.cor), "fill-opacity": 0.6, stroke: "#333333" });
    });
    Object.keys(resto).forEach(function (c) {
      feicao("fragmentos", "Fragmentos: " + por[c].nome, "MultiPolygon", resto[c].aneis, { classe: Number(c), uso: por[c].nome, area_ha: duas(resto[c].celulas * z.celula_m * z.celula_m / 1e4),
        fill: hex(por[c].cor), "fill-opacity": 0.6, stroke: "#333333" });
    });
    z.glebas.lista.forEach(function (x) { feicao("ponto_de_referencia", "Ponto da gleba " + x.n, "Point", [x.lon, x.lat], { gleba: x.n, folga_m: x.folga_m, amostras_compostas: x.amostras }); });
    z.trechos_desenho.forEach(function (c) { if (c.length > 1) feicao("curso_dagua", "Curso d'água", "LineString", c, { fonte: "ANA, BHO 2017 5k", stroke: "#1e5ac8" }); });
    (z.curvas ? z.curvas.linhas : []).forEach(function (l) { feicao("curva_de_nivel", "Curva de " + fmt(l.altitude_m, 0) + " m", "LineString", l.pontos, { altitude_m: l.altitude_m, stroke: "#8c5a2b" }); });
    feicao("amostra", "Amostra do laudo", "Point", z.ponto.slice(), {});
    return { type: "FeatureCollection", nota: "Divisão técnica de triagem: não é desmembramento, loteamento nem georreferenciamento. Coordenadas em graus, WGS 84 (compatível com o SIRGAS 2000).",
      criado_em: op && op.criado_em ? op.criado_em : null, app: op && op.app ? op.app : null, features: f };
  }

  // -------------------------------------------------------------------------- desenho --
  /* Partes de uma linha dentro do retângulo [x0, y0, x1, y1] (Liang e Barsky, segmento a segmento). */
  function recortar(linha, r) {
    var out = [], atual = null;
    for (var k = 0; k + 1 < linha.length; k++) {
      var a = linha[k], b = linha[k + 1], dx = b[0] - a[0], dy = b[1] - a[1], t0 = 0, t1 = 1, dentro = true;
      [[-dx, a[0] - r[0]], [dx, r[2] - a[0]], [-dy, a[1] - r[1]], [dy, r[3] - a[1]]].forEach(function (p) {
        if (p[0] === 0) { if (p[1] < 0) dentro = false; return; }
        var t = p[1] / p[0];
        if (p[0] < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
      });
      if (!dentro || t0 > t1) { atual = null; continue; }
      if (!atual || t0 > 0) { atual = [[a[0] + t0 * dx, a[1] + t0 * dy]]; out.push(atual); }
      atual.push([a[0] + t1 * dx, a[1] + t1 * dy]);
      if (t1 < 1) atual = null;
    }
    return out;
  }

  /* Tudo em unidades de célula (x para leste, y para o sul), para o SVG do app e a figura do laudo. As linhas saem
   * recortadas na moldura, que passa `margem` células de cada lado da grade. */
  function desenho(z) {
    var g = z.grade, ret = [], antes = {}, margem = Math.max(g.nx, g.ny) * 0.03, moldura = [-margem, -margem, g.nx + margem, g.ny + margem];
    function xy(v) { return [(v[0] - g.lon0) / g.dlon, (g.lat0 - v[1]) / g.dlat]; }
    function linhas(v) { return v.reduce(function (s, c) { return s.concat(recortar(c.map(xy), moldura)); }, []); }
    g.linhas.forEach(function (lin, i) {
      var x = 0, agora = {};
      lin.forEach(function (p) {
        if (p[0] > 0) {   // corrida igual à da linha de cima: o retângulo cresce para baixo
          var k = x + "|" + p[1] + "|" + p[0], r = antes[k];
          if (r) r.h++; else { r = { x: x, y: i, w: p[1], h: 1, codigo: p[0] }; ret.push(r); }
          agora[k] = r;
        }
        x += p[1];
      });
      antes = agora;
    });
    var contorno = [];
    z.geometria.forEach(function (poli) { poli.forEach(function (anel) { contorno.push(anel.map(xy)); }); });
    return { nx: g.nx, ny: g.ny, margem: margem, moldura: moldura, retangulos: ret, contorno: contorno, drenagem: linhas(z.trechos_desenho),
      curvas: z.curvas ? z.curvas.linhas.reduce(function (s, l) {
        return s.concat(linhas([l.pontos]).map(function (p) { return { altitude_m: l.altitude_m, pontos: p }; }));
      }, []) : [], ponto: xy(z.ponto),
      numeros: z.glebas.lista.map(function (x) { var p = xy([x.lon, x.lat]); return { n: x.n, x: p[0], y: p[1], folga: x.folga_m / z.celula_m }; }) };
  }

  function num(v) { var r = arred(v * 100) / 100; return String(r === 0 ? 0 : r); }

  /* SVG do app: só números e as cores da tabela (nenhum texto das fontes). */
  function svg(z, op) {
    var d = desenho(z), M = d.moldura, W = M[2] - M[0], H = M[3] - M[1], w = (op && op.largura) || 320, h = Math.max(1, arred(w * H / W)), cores = {};
    z.classes.forEach(function (c) { cores[c.codigo] = "rgb(" + c.cor.join(",") + ")"; });
    var maior = Math.max(W, H), corpo = maior / 26, partes = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="' + M.slice(0, 2).concat([W, H]).map(num).join(" ") + '"><g shape-rendering="crispEdges">'];
    function linha(c, cor, traco) {
      partes.push('<polyline points="' + c.map(function (p) { return num(p[0]) + "," + num(p[1]); }).join(" ") + '" fill="none" stroke="' + cor + '" stroke-width="' + num(traco) + '"/>');
    }
    d.retangulos.forEach(function (r) {
      partes.push('<rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="' + r.h + '" fill="' + cores[r.codigo] + '"/>');
    });
    partes.push("</g>");
    d.curvas.forEach(function (c) { linha(c.pontos, "rgb(140,90,43)", maior / 500); });
    d.drenagem.forEach(function (c) { linha(c, "rgb(30,90,200)", maior / 160); });
    partes.push('<path d="' + d.contorno.map(function (a) {
      return a.map(function (p, i) { return (i ? "L" : "M") + num(p[0]) + " " + num(p[1]); }).join("") + "Z";
    }).join("") + '" fill="none" stroke="rgb(20,20,20)" stroke-width="' + num(maior / 200) + '"/>');
    d.numeros.forEach(function (x) {   // o número só entra na gleba em que cabe
      if (x.folga < 0.45 * corpo) return;
      partes.push('<text x="' + num(x.x) + '" y="' + num(x.y + 0.36 * corpo) + '" font-family="sans-serif" font-size="' + num(corpo) + '" font-weight="700" text-anchor="middle" fill="rgb(20,20,20)" ' +
        'stroke="rgb(255,255,255)" stroke-width="' + num(corpo / 5) + '" paint-order="stroke">' + x.n + "</text>");
    });
    partes.push('<circle cx="' + num(d.ponto[0]) + '" cy="' + num(d.ponto[1]) + '" r="' + num(maior / 60) + '" fill="rgb(200,0,0)" stroke="rgb(255,255,255)" stroke-width="' + num(maior / 250) + '"/>');
    partes.push("</svg>");
    return partes.join("");
  }

  return { contem: contem, areaHa: areaHa, janela: janela, escolher: escolher, amazoniaLegal: amazoniaLegal,
    reservaLegal: reservaLegal, zonear: zonear, analisar: analisar, preferir: preferir, curvas: curvas, contornos: contornos, geojson: geojson, recortar: recortar,
    desenho: desenho, svg: svg, fmt: fmt, arred: arred };
});
