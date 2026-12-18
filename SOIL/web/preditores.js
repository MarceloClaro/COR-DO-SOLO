/*
 * GeoMaker Solo – preditores com validação (docs/ESTATISTICA_ESPEC.md, seção 8).
 *
 * Procura, entre as variáveis guardadas no banco, as que ajudam a prever uma variável medida (análise de
 * laboratório ou produtividade). Compara três modelos (média, regressão ridge e floresta aleatória) por
 * validação cruzada em blocos espaciais e por validação aleatória, mede a importância por permutação nos dados
 * de teste e dá um intervalo de predição conformal. Tudo roda no aparelho, sem rede, relógio ou tela.
 *
 * O módulo recusa quando não há base: menos de 30 amostras completas, nenhuma candidata utilizável ou modelo
 * que não ganha da média. Estimativa (do app ou de modelo regional) nunca é alvo, e nenhum valor é imputado.
 * A importância mede o que o modelo usou; ela não mede efeito causal.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./estatistica.js"));
  else raiz.GeoPreditores = fabrica(raiz.GeoEstatistica);
})(typeof self !== "undefined" ? self : this, function (E) {
  "use strict";

  var N_MINIMO = 30;                    // linhas completas para treinar e validar
  var LACUNAS_MAX = 0.2;                // candidata com mais lacunas que isso sai
  var LADOS_KM = [50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1];
  var BLOCOS_MINIMOS = 5, DOBRAS_MAX = 10;
  var GRADE_LAMBDA = [0.01, 0.1, 1, 10, 100];
  var ARVORES = 200, MIN_FOLHA = 5;
  var GANHO_MINIMO_PCT = 5;             // redução mínima do RMSE em relação à média para recomendar um modelo
  var OTIMISMO_PCT = 10;                // diferença entre as validações que vira alerta
  var ALFA = 0.1, REPETICOES = 5;

  /* Variáveis medidas que podem ser alvo. As do laboratório entram pelo formulário ou pela planilha. */
  var ALVOS = {
    lab_ph: { rotulo: "pH em água", unidade: "" },
    lab_v: { rotulo: "Saturação por bases (V)", unidade: "%" },
    lab_ctc: { rotulo: "CTC a pH 7 (T)", unidade: "cmolc/dm³" },
    lab_argila: { rotulo: "Argila", unidade: "%" },
    lab_m: { rotulo: "Saturação por alumínio (m)", unidade: "%" },
    lab_mo: { rotulo: "Matéria orgânica", unidade: "g/dm³" },
    lab_p: { rotulo: "Fósforo", unidade: "mg/dm³" },
    lab_k: { rotulo: "Potássio", unidade: "mg/dm³" },
    produtividade: { rotulo: "Produtividade", unidade: "kg/ha" }
  };

  /* Só variável medida pode ser alvo: laboratório (lab_...) ou produtividade. */
  function alvoPermitido(nome) {
    if (typeof nome !== "string") return false;
    return Object.prototype.hasOwnProperty.call(ALVOS, nome) || /^lab_[a-z0-9_]+$/.test(nome);
  }

  /* ---------------------------------------------------------------------------- preparação -- */

  /* Monta X e y só com o que existe: nenhuma lacuna é preenchida. */
  function preparar(linhas, alvo, candidatas) {
    var comAlvo = [], descartadas = [], colunas = [], i;
    for (i = 0; i < linhas.length; i++) if (linhas[i] != null && E.numero(linhas[i][alvo]) !== null) comAlvo.push(i);
    var vistas = {};
    candidatas.forEach(function (c) {
      if (c === alvo || vistas[c]) return;
      vistas[c] = true;
      var valores = [];
      comAlvo.forEach(function (t) {
        var v = E.numero(linhas[t][c]);
        if (v !== null) valores.push(v);
      });
      var lacunas = comAlvo.length ? 1 - valores.length / comAlvo.length : 1;
      if (lacunas > LACUNAS_MAX + 1e-12) descartadas.push({ coluna: c, motivo: "muitas_lacunas", lacunas: lacunas });
      else if (!E.varia(valores)) descartadas.push({ coluna: c, motivo: "sem_variacao", lacunas: lacunas });
      else colunas.push(c);
    });
    var indices = [], X = [], y = [];
    comAlvo.forEach(function (t) {
      var x = [];
      for (var j = 0; j < colunas.length; j++) {
        var v = E.numero(linhas[t][colunas[j]]);
        if (v === null) return;
        x.push(v);
      }
      indices.push(t);
      X.push(x);
      y.push(E.numero(linhas[t][alvo]));
    });
    // candidata que deixou de variar depois do corte de linhas também sai
    var ficam = [];
    colunas.forEach(function (c, j) {
      if (E.varia(X.map(function (x) { return x[j]; }))) ficam.push(j);
      else descartadas.push({ coluna: c, motivo: "sem_variacao", lacunas: 0 });
    });
    if (ficam.length < colunas.length) {
      X = X.map(function (x) { return ficam.map(function (j) { return x[j]; }); });
      colunas = ficam.map(function (j) { return colunas[j]; });
    }
    return {
      alvo: alvo, colunas: colunas, X: X, y: y, indices: indices, n: indices.length, com_alvo: comAlvo.length,
      linhas_descartadas: comAlvo.length - indices.length, descartadas: descartadas
    };
  }

  /* ------------------------------------------------------------------------------ métricas -- */

  /* R², RMSE, MAE e viés (média de previsto − observado). */
  function metricas(obs, prev) {
    var n = obs.length, m = E.media(obs), sq = 0, ab = 0, vi = 0, tot = 0;
    for (var i = 0; i < n; i++) {
      var e = prev[i] - obs[i];
      sq += e * e;
      ab += Math.abs(e);
      vi += e;
      tot += (obs[i] - m) * (obs[i] - m);
    }
    return { n: n, r2: tot > 0 ? 1 - sq / tot : null, rmse: Math.sqrt(sq / n), mae: ab / n, vies: vi / n };
  }

  /* Quantil conformal: o ⌈(n + 1)(1 − α)⌉-ésimo menor resíduo absoluto (infinito se n for pequeno demais). */
  function quantilConformal(residuos, alfa) {
    var a = residuos.map(Math.abs).sort(function (x, y) { return x - y; }), n = a.length;
    var k = Math.ceil((n + 1) * (1 - alfa) - 1e-9);
    return n === 0 || k > n ? Infinity : a[k - 1];
  }

  /* -------------------------------------------------------------------------------- dobras -- */

  /* Blocos distribuídos em dobras, do maior para o menor, sempre na dobra mais leve (GroupKFold do scikit-learn).
   * No empate de tamanho, vale a ordem do nome do bloco. */
  function dobrasPorGrupo(grupos, k) {
    var cont = Object.create(null), nomes = [];
    grupos.forEach(function (g, i) {
      if (g == null) throw new Error("amostra " + i + " sem bloco");
      if (cont[g] === undefined) {
        cont[g] = 0;
        nomes.push(g);
      }
      cont[g]++;
    });
    k = Math.min(k, nomes.length);
    nomes.sort(function (a, b) { return cont[b] - cont[a] || (a < b ? -1 : a > b ? 1 : 0); });
    var peso = new Array(k).fill(0), dobraDe = Object.create(null), dobras = [], f;
    nomes.forEach(function (g) {
      var leve = 0;
      for (f = 1; f < k; f++) if (peso[f] < peso[leve]) leve = f;
      peso[leve] += cont[g];
      dobraDe[g] = leve;
    });
    for (f = 0; f < k; f++) dobras.push([]);
    grupos.forEach(function (g, i) { dobras[dobraDe[g]].push(i); });
    return dobras;
  }

  /* Partição aleatória em k dobras de tamanhos quase iguais. */
  function dobrasAleatorias(n, k, semente) {
    var perm = E.embaralhar(n, E.aleatorio(semente)), dobras = [], pos = 0;
    k = Math.min(k, n);
    for (var f = 0; f < k; f++) {
      var tam = Math.floor(n / k) + (f < n % k ? 1 : 0);
      dobras.push(perm.slice(pos, pos + tam));
      pos += tam;
    }
    return dobras;
  }

  /* Maior lado que dá pelo menos 5 blocos sem que um bloco tenha mais da metade das amostras. */
  function ladoBloco(pontos) {
    for (var t = 0; t < LADOS_KM.length; t++) {
      var cont = Object.create(null), blocos = 0, maior = 0;
      E.blocos(pontos, LADOS_KM[t]).forEach(function (c) {
        if (c === null) throw new Error("ponto sem coordenada");
        if (cont[c] === undefined) {
          cont[c] = 0;
          blocos++;
        }
        cont[c]++;
        if (cont[c] > maior) maior = cont[c];
      });
      if (blocos >= BLOCOS_MINIMOS && maior <= pontos.length / 2) return { lado_km: LADOS_KM[t], blocos: blocos, maior: maior };
    }
    return null;
  }

  /* --------------------------------------------------------------------------------- ridge -- */

  /* Regressão ridge sobre variáveis padronizadas no treino (desvio com divisor n; coluna constante fica em zero).
   * Sem λ informado, escolhe na grade pelo erro deixa-um-fora exato: e_i / (1 − h_ii). */
  function ajustarRidge(X, y, op) {
    var n = X.length, p = X[0].length, media = new Array(p).fill(0), desvio = new Array(p).fill(0), fixa = [], i, j, k;
    for (i = 0; i < n; i++) for (j = 0; j < p; j++) media[j] += X[i][j];
    for (j = 0; j < p; j++) media[j] /= n;
    for (i = 0; i < n; i++) for (j = 0; j < p; j++) desvio[j] += (X[i][j] - media[j]) * (X[i][j] - media[j]);
    for (j = 0; j < p; j++) {
      desvio[j] = Math.sqrt(desvio[j] / n);
      fixa.push(!(desvio[j] > 1e-12 * Math.max(Math.abs(media[j]), 1e-300)));    // constante no treino: fica em zero
      if (fixa[j]) desvio[j] = 1;
    }
    var Z = X.map(function (x) { return x.map(function (v, t) { return fixa[t] ? 0 : (v - media[t]) / desvio[t]; }); });
    var yMedia = E.media(y), G = [], c = new Array(p).fill(0);
    for (j = 0; j < p; j++) {
      G.push(new Array(p).fill(0));
      for (i = 0; i < n; i++) c[j] += Z[i][j] * (y[i] - yMedia);
    }
    for (i = 0; i < n; i++) for (j = 0; j < p; j++) for (k = 0; k <= j; k++) G[j][k] += Z[i][j] * Z[i][k];
    for (j = 0; j < p; j++) for (k = j + 1; k < p; k++) G[j][k] = G[k][j];

    function fator(lambda) {
      var A = G.map(function (l, a) { return l.map(function (v, b) { return a === b ? v + lambda : v; }); });
      var L = E.cholesky(A);
      if (!L) throw new Error("ridge: matriz singular com λ = " + lambda);
      return L;
    }
    /* Erro quadrático médio deixa-um-fora: h_ii = 1/n + ‖L⁻¹ z_i‖². */
    function erroDeixaUmFora(L, coef) {
      var soma = 0, u = new Array(p);
      for (var a = 0; a < n; a++) {
        var prev = yMedia, h = 1 / n;
        for (var b = 0; b < p; b++) {
          prev += Z[a][b] * coef[b];
          var s = Z[a][b];
          for (var t = 0; t < b; t++) s -= L[b][t] * u[t];
          u[b] = s / L[b][b];
          h += u[b] * u[b];
        }
        if (1 - h < 1e-12) return Infinity;
        var e = (y[a] - prev) / (1 - h);
        soma += e * e;
      }
      return soma / n;
    }
    var lambda = op && op.lambda !== undefined ? op.lambda : null, erros = null, L, coef;
    if (lambda === null) {
      var grade = (op && op.grade) || GRADE_LAMBDA, melhor = Infinity;
      erros = [];
      grade.forEach(function (lam) {
        var Lg = fator(lam), e = erroDeixaUmFora(Lg, E.resolverCholesky(Lg, c));
        erros.push(e);
        if (e < melhor || lambda === null) {
          melhor = e;
          lambda = lam;
        }
      });
    }
    L = fator(lambda);
    coef = E.resolverCholesky(L, c);
    return { tipo: "ridge", lambda: lambda, media: media, desvio: desvio, coef: coef, intercepto: yMedia, mse_dlo: erros };
  }

  function preverRidge(m, X) {
    return X.map(function (x) {
      var s = m.intercepto;
      for (var j = 0; j < m.coef.length; j++) s += m.coef[j] * (x[j] - m.media[j]) / m.desvio[j];
      return s;
    });
  }

  /* ----------------------------------------------------------------------- árvore e floresta -- */

  /* Colunas em Float64Array e o posto denso de cada valor (valores iguais têm o mesmo posto e nunca são separados). */
  function dadosDeArvore(X) {
    var n = X.length, p = X[0].length, cols = [], postos = [], i;
    for (var j = 0; j < p; j++) {
      var col = new Float64Array(n), ordem = [], posto = new Int32Array(n);
      for (i = 0; i < n; i++) {
        col[i] = X[i][j];
        ordem.push(i);
      }
      ordem.sort(function (a, b) { return col[a] - col[b]; });      // eslint-disable-line no-loop-func
      for (i = 1; i < n; i++) posto[ordem[i]] = posto[ordem[i - 1]] + (col[ordem[i]] > col[ordem[i - 1]] ? 1 : 0);
      cols.push(col);
      postos.push(posto);
    }
    return { n: n, p: p, cols: cols, postos: postos };
  }

  /* Árvore de regressão (CART): em cada nó, a divisão que mais reduz o erro quadrático, com pelo menos minFolha
   * amostras distintas de cada lado. peso[i] é quantas vezes a amostra entrou (0 = fora da árvore).
   * Com maxVariaveis menor que p, cada nó sorteia as variáveis e só para depois de achar uma divisão válida. */
  function construirArvore(D, y, peso, minFolha, maxVariaveis, rnd) {
    var n = D.n, p = D.p, no = { variavel: [], limiar: [], esq: [], dir: [], valor: [] }, folhas = 0;
    var raizAmostras = [], i;
    for (i = 0; i < n; i++) if (peso[i] > 0) raizAmostras.push(i);
    var chaves = new Float64Array(raizAmostras.length), vars = new Int32Array(p);
    for (i = 0; i < p; i++) vars[i] = i;

    function crescer(amostras) {
      var id = no.valor.length, m = amostras.length, W = 0, S = 0, yMin = Infinity, yMax = -Infinity, a, t;
      for (a = 0; a < m; a++) {
        t = amostras[a];
        W += peso[t];
        S += peso[t] * y[t];
        if (y[t] < yMin) yMin = y[t];
        if (y[t] > yMax) yMax = y[t];
      }
      no.variavel.push(-1);
      no.limiar.push(0);
      no.esq.push(-1);
      no.dir.push(-1);
      no.valor.push(S / W);
      if (m < 2 * minFolha || yMin === yMax) {
        folhas++;
        return id;
      }
      var melhorScore = -Infinity, melhorVar = -1, melhorLimiar = 0, avaliadas = 0;
      for (var q = 0; q < p; q++) {
        if (avaliadas >= maxVariaveis && melhorVar >= 0) break;
        var j;
        if (maxVariaveis < p) {      // sorteio sem reposição (Fisher-Yates feito aos poucos)
          var troca = q + Math.floor(rnd() * (p - q));
          j = vars[troca];
          vars[troca] = vars[q];
          vars[q] = j;
        } else j = q;
        var posto = D.postos[j], col = D.cols[j], ordenadas = chaves.subarray(0, m);
        for (a = 0; a < m; a++) ordenadas[a] = posto[amostras[a]] * n + amostras[a];
        ordenadas.sort();
        if (Math.floor(ordenadas[0] / n) === Math.floor(ordenadas[m - 1] / n)) continue;   // constante no nó: não conta
        avaliadas++;
        var wl = 0, sl = 0;
        for (a = 0; a < m - 1; a++) {
          t = ordenadas[a] % n;
          wl += peso[t];
          sl += peso[t] * y[t];
          if (a + 1 < minFolha || m - a - 1 < minFolha) continue;
          var prox = ordenadas[a + 1] % n;
          if (posto[prox] === posto[t]) continue;
          var sr = S - sl, wr = W - wl, score = sl * sl / wl + sr * sr / wr;
          if (score > melhorScore) {
            melhorScore = score;
            melhorVar = j;
            melhorLimiar = col[t] / 2 + col[prox] / 2;
            if (melhorLimiar === col[prox]) melhorLimiar = col[t];
          }
        }
      }
      if (melhorVar < 0) {
        folhas++;
        return id;
      }
      var esq = [], dir = [], cm = D.cols[melhorVar];
      for (a = 0; a < m; a++) (cm[amostras[a]] <= melhorLimiar ? esq : dir).push(amostras[a]);
      no.variavel[id] = melhorVar;
      no.limiar[id] = melhorLimiar;
      no.esq[id] = crescer(esq);
      no.dir[id] = crescer(dir);
      return id;
    }
    crescer(raizAmostras);
    no.folhas = folhas;
    return no;
  }

  function preverArvore(no, x) {
    var id = 0;
    while (no.variavel[id] >= 0) id = x[no.variavel[id]] <= no.limiar[id] ? no.esq[id] : no.dir[id];
    return no.valor[id];
  }

  function ajustarArvore(X, y, op) {
    op = op || {};
    var D = dadosDeArvore(X), peso = new Int32Array(D.n).fill(1), minFolha = op.min_folha || MIN_FOLHA;
    var arvore = construirArvore(D, y, peso, minFolha, D.p, null);
    return { tipo: "arvore", arvore: arvore, folhas: arvore.folhas, min_folha: minFolha };
  }

  /* Floresta aleatória de regressão (Breiman, 2001): amostra com reposição e sorteio de variáveis em cada divisão. */
  function ajustarFloresta(X, y, op) {
    op = op || {};
    var D = dadosDeArvore(X), n = D.n, quantas = op.arvores || ARVORES, minFolha = op.min_folha || MIN_FOLHA;
    var maxVariaveis = op.max_variaveis || Math.max(1, Math.floor(D.p / 3)), semente = op.semente === undefined ? 1 : op.semente;
    var rnd = E.aleatorio(semente), arvores = [];
    for (var t = 0; t < quantas; t++) {
      var peso = new Int32Array(n);
      for (var i = 0; i < n; i++) peso[Math.floor(rnd() * n)]++;
      arvores.push(construirArvore(D, y, peso, minFolha, maxVariaveis, rnd));
    }
    return { tipo: "floresta", arvores: arvores, min_folha: minFolha, max_variaveis: maxVariaveis, semente: semente };
  }

  function preverFloresta(m, X) {
    return X.map(function (x) {
      var s = 0;
      for (var t = 0; t < m.arvores.length; t++) s += preverArvore(m.arvores[t], x);
      return s / m.arvores.length;
    });
  }

  /* ------------------------------------------------------------------- ajuste e validação -- */

  function ajustar(tipo, X, y, op) {
    if (tipo === "media") return { tipo: "media", valor: E.media(y) };
    if (tipo === "ridge") return ajustarRidge(X, y, op);
    if (tipo === "arvore") return ajustarArvore(X, y, op);
    if (tipo === "floresta") return ajustarFloresta(X, y, op);
    throw new Error("modelo desconhecido: " + tipo);
  }

  function prever(modelo, X) {
    if (modelo.tipo === "media") return X.map(function () { return modelo.valor; });
    if (modelo.tipo === "ridge") return preverRidge(modelo, X);
    if (modelo.tipo === "arvore") return X.map(function (x) { return preverArvore(modelo.arvore, x); });
    if (modelo.tipo === "floresta") return preverFloresta(modelo, X);
    throw new Error("modelo desconhecido: " + modelo.tipo);
  }

  /* Previsões fora da amostra: cada dobra é prevista por um modelo treinado só com as outras. */
  function validar(X, y, dobras, tipo, op) {
    op = op || {};
    var n = y.length, previsoes = new Array(n).fill(null), modelos = [], semente = op.semente === undefined ? 1 : op.semente;
    dobras.forEach(function (teste, f) {
      var fora = new Uint8Array(n), Xt = [], yt = [];
      teste.forEach(function (i) { fora[i] = 1; });
      for (var i = 0; i < n; i++) {
        if (fora[i]) continue;
        Xt.push(X[i]);
        yt.push(y[i]);
      }
      var m = ajustar(tipo, Xt, yt, { arvores: op.arvores, min_folha: op.min_folha, semente: semente + f });
      var p = prever(m, teste.map(function (i) { return X[i]; }));
      teste.forEach(function (i, t) { previsoes[i] = p[t]; });
      modelos.push(m);
    });
    return { previsoes: previsoes, metricas: metricas(y, previsoes), modelos: modelos };
  }

  /* Importância por permutação nos dados de teste: aumento do RMSE fora da amostra quando a variável é embaralhada
   * dentro de cada dobra (média das repetições). */
  function importanciaPermutacao(X, y, dobras, validacao, op) {
    op = op || {};
    var p = X[0].length, n = y.length, rep = op.repeticoes || REPETICOES, rnd = E.aleatorio(op.semente === undefined ? 1 : op.semente);
    var base = validacao.metricas.rmse, out = [];
    for (var j = 0; j < p; j++) {
      var soma = 0;
      for (var r = 0; r < rep; r++) {
        var sq = 0;
        dobras.forEach(function (teste, f) {       // eslint-disable-line no-loop-func
          var perm = E.embaralhar(teste.length, rnd);
          var Xp = teste.map(function (i, t) {
            var x = X[i].slice();
            x[j] = X[teste[perm[t]]][j];
            return x;
          });
          prever(validacao.modelos[f], Xp).forEach(function (v, t) { sq += (v - y[teste[t]]) * (v - y[teste[t]]); });
        });
        soma += Math.sqrt(sq / n);
      }
      out.push(soma / rep - base);
    }
    return out;
  }

  /* ------------------------------------------------------------------------------- análise -- */

  function arredondar(v, casas) {
    var f = Math.pow(10, casas);
    return Math.round(v * f) / f;
  }

  /* Procura preditores de um alvo medido e valida. Devolve a situação (ok ou o motivo da recusa), as métricas das
   * duas validações, a importância, o intervalo de predição e o modelo treinado com todas as amostras. */
  function analisar(linhas, alvo, candidatas, op) {
    op = op || {};
    var semente = op.semente === undefined ? 1 : op.semente, arvores = op.arvores || ARVORES;
    var out = {
      alvo: alvo, situacao: null, n: 0, minimo: N_MINIMO, faltam: 0, preparo: null, bloco: null, validacao: null,
      otimismo: null, melhor: null, importancia: null, intervalo: null, semente: semente, arvores: arvores, modelo: null
    };
    if (!alvoPermitido(alvo)) {
      out.situacao = "alvo_nao_permitido";
      return out;
    }
    var d = preparar(linhas, alvo, candidatas), X = d.X, y = d.y, indices = d.indices;
    out.preparo = {
      com_alvo: d.com_alvo, linhas_descartadas: d.linhas_descartadas, sem_coordenada: 0, colunas: d.colunas,
      descartadas: d.descartadas
    };
    out.n = d.n;
    if (!d.colunas.length) {
      out.situacao = "sem_preditoras";
      return out;
    }
    // coordenadas: quem não tem fica fora, desde que sobrem amostras; senão a validação espacial não acontece
    var colLat = op.latitude || "latitude", colLon = op.longitude || "longitude";
    var pontos = indices.map(function (t) { return E.ponto([linhas[t][colLat], linhas[t][colLon]]); });
    var comPonto = pontos.filter(function (q) { return q !== null; }).length, motivoEspacial = null;
    if (comPonto < d.n) {
      if (comPonto >= N_MINIMO) {
        var fica = [];
        pontos.forEach(function (q, t) { if (q) fica.push(t); });
        X = fica.map(function (t) { return X[t]; });
        y = fica.map(function (t) { return y[t]; });
        indices = fica.map(function (t) { return indices[t]; });
        pontos = fica.map(function (t) { return pontos[t]; });
        out.preparo.sem_coordenada = d.n - comPonto;
        out.n = comPonto;
      } else motivoEspacial = "sem_coordenadas";
    }
    var n = out.n;
    if (n < N_MINIMO) {
      out.situacao = "amostras_insuficientes";
      out.faltam = N_MINIMO - n;
      return out;
    }
    var lado = motivoEspacial ? null : ladoBloco(pontos);
    if (!motivoEspacial && !lado) motivoEspacial = "blocos_insuficientes";
    var k = lado ? Math.min(DOBRAS_MAX, lado.blocos) : DOBRAS_MAX;
    var conjuntos = { aleatoria: dobrasAleatorias(n, k, semente) }, tipos = ["media", "ridge", "floresta"];
    if (lado) conjuntos.espacial = dobrasPorGrupo(E.blocos(pontos, lado.lado_km), k);
    out.bloco = lado;

    var resultados = {};
    Object.keys(conjuntos).forEach(function (nome) {
      resultados[nome] = {};
      tipos.forEach(function (tipo) {
        resultados[nome][tipo] = validar(X, y, conjuntos[nome], tipo, { arvores: arvores, semente: semente });
      });
    });
    function resumoDe(nome) {
      var modelos = {}, residuos = {};
      tipos.forEach(function (tipo) {
        modelos[tipo] = resultados[nome][tipo].metricas;
        residuos[tipo] = resultados[nome][tipo].previsoes.map(function (v, t) { return v - y[t]; });
      });
      return { disponivel: true, dobras: conjuntos[nome].length, modelos: modelos, residuos: residuos };
    }
    out.validacao = { espacial: lado ? resumoDe("espacial") : { disponivel: false, motivo: motivoEspacial }, aleatoria: resumoDe("aleatoria") };
    out.validacao.aleatoria.otimista = !lado;
    var referencia = lado ? "espacial" : "aleatoria", ref = out.validacao[referencia].modelos;

    if (lado) {       // quanto a validação aleatória melhora o modelo que parece melhor nela
      var ale = out.validacao.aleatoria.modelos, esp = out.validacao.espacial.modelos;
      var visto = ale.ridge.rmse <= ale.floresta.rmse ? "ridge" : "floresta";
      var dif = 100 * (esp[visto].rmse - ale[visto].rmse) / esp[visto].rmse;
      out.otimismo = {
        modelo: visto, rmse_espacial: esp[visto].rmse, rmse_aleatoria: ale[visto].rmse, r2_espacial: esp[visto].r2,
        r2_aleatoria: ale[visto].r2, diferenca_pct: dif, alerta: dif >= OTIMISMO_PCT
      };
    }
    var melhor = ref.ridge.rmse <= ref.floresta.rmse ? "ridge" : "floresta";
    var ganho = 100 * (1 - ref[melhor].rmse / ref.media.rmse);
    out.candidato = { modelo: melhor, ganho_pct: ganho, validacao: referencia };
    if (!(ganho >= GANHO_MINIMO_PCT)) {
      out.situacao = "sem_ganho";
      return out;
    }
    out.situacao = "ok";
    out.melhor = { modelo: melhor, ganho_pct: ganho, validacao: referencia };
    var imp = {};
    ["ridge", "floresta"].forEach(function (tipo) {
      imp[tipo] = importanciaPermutacao(X, y, conjuntos[referencia], resultados[referencia][tipo], { semente: semente });
    });
    out.importancia = d.colunas.map(function (c, j) { return { coluna: c, ridge: imp.ridge[j], floresta: imp.floresta[j] }; })
      .sort(function (a, b) { return b[melhor] - a[melhor]; });
    out.intervalo = { alfa: ALFA, meia_largura: quantilConformal(out.validacao[referencia].residuos[melhor], ALFA), n: n };
    var faixa = {};
    d.colunas.forEach(function (c, j) {
      var mn = Infinity, mx = -Infinity;
      X.forEach(function (x) {
        if (x[j] < mn) mn = x[j];
        if (x[j] > mx) mx = x[j];
      });
      faixa[c] = [mn, mx];
    });
    out.modelo = { ajuste: ajustar(melhor, X, y, { arvores: arvores, semente: semente }), colunas: d.colunas, faixa: faixa };
    return out;
  }

  /* Estimativa do alvo para amostras sem a medida, com o intervalo de predição. Não é análise de laboratório. */
  function estimar(analise, linhas) {
    if (!analise || !analise.modelo) throw new Error("análise sem modelo recomendado: não há estimativa");
    var m = analise.modelo, meia = analise.intervalo.meia_largura;
    return linhas.map(function (l, i) {
      var x = [], faltam = [], fora = [];
      m.colunas.forEach(function (c) {
        var v = l == null ? null : E.numero(l[c]);
        if (v === null) faltam.push(c);
        else {
          x.push(v);
          if (v < m.faixa[c][0] || v > m.faixa[c][1]) fora.push(c);
        }
      });
      if (faltam.length) return { indice: i, previsto: null, inferior: null, superior: null, faltam: faltam, fora_da_faixa: fora, modelo: m.ajuste.tipo };
      var v = prever(m.ajuste, [x])[0];
      return { indice: i, previsto: v, inferior: v - meia, superior: v + meia, faltam: [], fora_da_faixa: fora, modelo: m.ajuste.tipo };
    });
  }

  /* A análise sem o modelo treinado e sem os resíduos: o que vai para o banco e para a exportação. */
  function resumir(analise) {
    var r = {};
    Object.keys(analise).forEach(function (k) { if (k !== "modelo") r[k] = analise[k]; });
    r = JSON.parse(JSON.stringify(r));
    if (r.validacao) ["espacial", "aleatoria"].forEach(function (v) { delete r.validacao[v].residuos; });
    return r;
  }

  /* --------------------------------------------------------------------------- em palavras -- */

  function fmt(v, casas) { return v === null || v === undefined ? "sem valor" : arredondar(v, casas).toFixed(casas).replace(".", ","); }

  var NOME_MODELO = { media: "média", ridge: "regressão ridge", floresta: "floresta aleatória" };

  function fraseValidacao(v, titulo) {
    var m = v.modelos;
    return titulo + ": prever a média erra " + fmt(m.media.rmse, 3) + " (RMSE); a regressão ridge, " + fmt(m.ridge.rmse, 3) +
      " (R² " + fmt(m.ridge.r2, 2) + "); a floresta aleatória, " + fmt(m.floresta.rmse, 3) + " (R² " + fmt(m.floresta.r2, 2) + ").";
  }

  /* A análise em frases, com os limites ditos: o que foi recusado e por quê, o otimismo da validação aleatória,
   * e que importância não é causa. */
  /* opcoes.semDescartadas: sem a frase das variáveis descartadas (quem mostra a lista de a.preparo.descartadas à parte). */
  function relatar(a, opcoes) {
    var t = [];
    if (a.situacao === "alvo_nao_permitido") {
      return ["“" + a.alvo + "” não é uma variável medida: estimativa do app ou de modelo regional não pode ser alvo de predição. " +
        "O alvo precisa ser análise de laboratório ou produtividade."];
    }
    var p = a.preparo;
    if (p.descartadas.length && !(opcoes && opcoes.semDescartadas)) {
      t.push("Variáveis descartadas: " + p.descartadas.map(function (q) {
        return q.coluna + (q.motivo === "sem_variacao" ? " (sem variação)" : " (" + Math.round(100 * q.lacunas) + "% de lacunas)");
      }).join(", ") + ".");
    }
    if (p.linhas_descartadas) t.push(p.linhas_descartadas + (p.linhas_descartadas === 1 ? " amostra ficou" : " amostras ficaram") + " fora por ter lacuna em alguma variável (nenhum valor é preenchido).");
    if (p.sem_coordenada) t.push(p.sem_coordenada + (p.sem_coordenada === 1 ? " amostra sem coordenada ficou" : " amostras sem coordenada ficaram") + " fora da análise.");
    if (a.situacao === "sem_preditoras") {
      t.push("Nenhuma variável candidata pôde ser usada: não há o que testar como preditor.");
      return t;
    }
    if (a.situacao === "amostras_insuficientes") {
      t.push("Há " + a.n + (a.n === 1 ? " amostra completa" : " amostras completas") + " para este alvo e a predição exige " + a.minimo +
        ": faltam " + a.faltam + ". Por enquanto valem só as correlações.");
      return t;
    }
    var v = a.validacao;
    if (v.espacial.disponivel) {
      t.push(fraseValidacao(v.espacial, "Validação espacial com " + a.n + " amostras em " + a.bloco.blocos + " blocos de " +
        String(a.bloco.lado_km).replace(".", ",") + " km (" + v.espacial.dobras + " dobras)"));
      t.push(fraseValidacao(v.aleatoria, "Validação aleatória com as mesmas " + v.aleatoria.dobras + " dobras"));
      if (a.otimismo.alerta) {
        t.push("Na validação aleatória o erro da " + NOME_MODELO[a.otimismo.modelo] + " fica " + Math.round(a.otimismo.diferenca_pct) +
          "% menor que na espacial. Amostras vizinhas se parecem, e a validação aleatória se aproveita disso: vale o resultado espacial.");
      }
    } else {
      t.push("A validação espacial por blocos não foi possível (" + (v.espacial.motivo === "sem_coordenadas" ? "as amostras não têm coordenada" :
        "as amostras não formam " + BLOCOS_MINIMOS + " blocos") + "). Os números vêm só da validação aleatória, que é otimista quando amostras vizinhas se parecem.");
      t.push(fraseValidacao(v.aleatoria, "Validação aleatória com " + a.n + " amostras em " + v.aleatoria.dobras + " dobras"));
    }
    if (a.situacao === "sem_ganho") {
      t.push("Nenhum preditor é recomendado: o melhor modelo (" + NOME_MODELO[a.candidato.modelo] + ") " +
        (a.candidato.ganho_pct > 0 ? "reduz o erro em só " + fmt(a.candidato.ganho_pct, 1) + "%" : "não reduz o erro") +
        " em relação a prever a média (o mínimo é " + GANHO_MINIMO_PCT + "%).");
      return t;
    }
    t.push("Melhor modelo: " + NOME_MODELO[a.melhor.modelo] + ", com erro " + Math.round(a.melhor.ganho_pct) + "% menor que o de prever a média.");
    t.push("Variáveis que o modelo mais usou (aumento do erro quando a variável é embaralhada): " + a.importancia.slice(0, 5).map(function (q) {
      return q.coluna + " (" + fmt(q[a.melhor.modelo], 3) + ")";
    }).join(", ") + ". A importância mede o que o modelo usou; ela não mede efeito causal.");
    t.push("Intervalo de predição de " + Math.round(100 * (1 - a.intervalo.alfa)) + "%: ± " + fmt(a.intervalo.meia_largura, 3) +
      ". A cobertura vale em média, se as amostras futuras forem parecidas com as do banco.");
    t.push("A estimativa do modelo não é análise de laboratório. " + E.AVISO_CAUSA);
    return t;
  }

  return {
    ALVOS: ALVOS, N_MINIMO: N_MINIMO, LADOS_KM: LADOS_KM, GRADE_LAMBDA: GRADE_LAMBDA, GANHO_MINIMO_PCT: GANHO_MINIMO_PCT,
    alvoPermitido: alvoPermitido, preparar: preparar, metricas: metricas, quantilConformal: quantilConformal,
    dobrasPorGrupo: dobrasPorGrupo, dobrasAleatorias: dobrasAleatorias, ladoBloco: ladoBloco,
    ajustar: ajustar, prever: prever, validar: validar, importanciaPermutacao: importanciaPermutacao,
    analisar: analisar, estimar: estimar, resumir: resumir, relatar: relatar
  };
});
