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
    var cod = new Array(nx * ny), dist = new Array(nx * ny), pix = new Array(nx * ny), ar = arestas(geom), i, j, k;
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
      pix[k] = q2;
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
    var limitacoes = [im.fonte === "janela" ? L.janela : L.cadastro, L.relevo, trechos ? L.drenagem : L.sem_drenagem, L.classes];
    if (exigida !== null) limitacoes.push(L.reserva);
    limitacoes.push(L.parcelamento);
    return {
      situacao: "ok", fonte: im.fonte,
      imovel: { fonte: im.fonte, codigo: im.codigo, situacao_cadastro: im.situacao_cadastro, area_declarada_ha: im.area_declarada_ha,
        area_ha: area, modulos_fiscais: im.modulos_fiscais, sobrepostos: im.sobrepostos, motivos: im.motivos },
      geometria: geom, ponto: [e.lon, e.lat], celula_m: lado,
      grade: { nx: nx, ny: ny, lon0: cx[0], lat0: cx[3], dlon: dlon, dlat: dlat, linhas: linhas },
      classes: classes, area_ha: area, area_celulas_ha: total * celHa, cobertura_relevo_pct: cobertura,
      drenagem_disponivel: !!trechos, drenagem_m: drenagem, trechos_desenho: desenhoTr,
      declive: comRelevo ? { medio_pct: somaD / comRelevo, max_pct: maxD } : null,
      altitude: comRelevo ? { min_m: minA, max_m: maxA } : null,
      rl: rlOut, consolidada: consolidada, alertas: alertas, limitacoes: limitacoes
    };
  }

  // -------------------------------------------------------------------------- desenho --
  /* Tudo em unidades de célula (x para leste, y para o sul), para o SVG do app e a figura do laudo. */
  function desenho(z) {
    var g = z.grade, ret = [];
    function xy(v) { return [(v[0] - g.lon0) / g.dlon, (g.lat0 - v[1]) / g.dlat]; }
    g.linhas.forEach(function (lin, i) {
      var x = 0;
      lin.forEach(function (p) {
        if (p[0] > 0) ret.push({ x: x, y: i, w: p[1], codigo: p[0] });
        x += p[1];
      });
    });
    var contorno = [];
    z.geometria.forEach(function (poli) { poli.forEach(function (anel) { contorno.push(anel.map(xy)); }); });
    return { nx: g.nx, ny: g.ny, retangulos: ret, contorno: contorno, drenagem: z.trechos_desenho.map(function (c) { return c.map(xy); }),
      ponto: xy(z.ponto) };
  }

  function num(v) { var r = arred(v * 100) / 100; return String(r === 0 ? 0 : r); }

  /* SVG do app: só números e as cores da tabela (nenhum texto das fontes). */
  function svg(z, op) {
    var d = desenho(z), w = (op && op.largura) || 320, h = Math.max(1, arred(w * d.ny / d.nx)), cores = {};
    z.classes.forEach(function (c) { cores[c.codigo] = "rgb(" + c.cor.join(",") + ")"; });
    var traco = num(Math.max(d.nx, d.ny) / 220), partes = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
      '" viewBox="0 0 ' + d.nx + " " + d.ny + '" shape-rendering="crispEdges">'];
    d.retangulos.forEach(function (r) {
      partes.push('<rect x="' + r.x + '" y="' + r.y + '" width="' + r.w + '" height="1" fill="' + cores[r.codigo] + '"/>');
    });
    d.drenagem.forEach(function (c) {
      partes.push('<polyline points="' + c.map(function (p) { return num(p[0]) + "," + num(p[1]); }).join(" ") +
        '" fill="none" stroke="rgb(30,90,200)" stroke-width="' + traco + '"/>');
    });
    partes.push('<path d="' + d.contorno.map(function (a) {
      return a.map(function (p, i) { return (i ? "L" : "M") + num(p[0]) + " " + num(p[1]); }).join("") + "Z";
    }).join("") + '" fill="none" stroke="rgb(20,20,20)" stroke-width="' + traco + '"/>');
    partes.push('<circle cx="' + num(d.ponto[0]) + '" cy="' + num(d.ponto[1]) + '" r="' + num(Math.max(d.nx, d.ny) / 60) + '" fill="rgb(200,0,0)"/>');
    partes.push("</svg>");
    return partes.join("");
  }

  return { contem: contem, areaHa: areaHa, janela: janela, escolher: escolher, amazoniaLegal: amazoniaLegal,
    reservaLegal: reservaLegal, zonear: zonear, desenho: desenho, svg: svg, fmt: fmt };
});
