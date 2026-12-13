/* Motor estatístico (web/estatistica.js), conforme docs/ESTATISTICA_ESPEC.md, na ordem das seções.
 * Os valores esperados vêm de tests/estatistica/fixtures.json, calculados por ferramentas/gerar_fixtures_estatistica.py
 * com SciPy, scikit-learn e NumPy, sem usar o código do app. Os dados são simulados e servem só para os testes. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { RAIZ } = require("./_iniciar");

const E = require(path.join(RAIZ, "web", "estatistica.js"));
const FX = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "estatistica", "fixtures.json"), "utf8"));

function perto(obtido, esperado, tol, rotulo) {
  assert.ok(typeof obtido === "number" && isFinite(obtido), (rotulo || "") + ": não é número: " + obtido);
  assert.ok(Math.abs(obtido - esperado) <= tol, (rotulo || "") + ": obtido " + obtido + ", esperado " + esperado + " (tol " + tol + ")");
}
/* p: erro relativo de 1e-6 (o que aparece no laudo são 2 ou 3 algarismos), com piso absoluto para p muito pequeno. */
function pertoP(obtido, esperado, rotulo) {
  perto(obtido, esperado, Math.max(1e-12, Math.abs(esperado) * 1e-6), rotulo);
}
function pertoVetor(obtido, esperado, tol, rotulo) {
  assert.equal(obtido.length, esperado.length, (rotulo || "") + ": tamanhos diferentes");
  esperado.forEach((v, i) => perto(obtido[i], v, tol, (rotulo || "") + "[" + i + "]"));
}
const coluna = (linhas, c) => linhas.map((l) => l[c]);
const tabela = (obj) => obj[Object.keys(obj)[0]].map((_, i) => {
  const l = {};
  Object.keys(obj).forEach((c) => { l[c] = obj[c][i]; });
  return l;
});

/* ============================== 1. Regras que valem para tudo ============================== */

test("1.1 lacuna não é zero: vazio, texto, NaN e infinito ficam fora da conta", () => {
  for (const v of [null, undefined, "", "  ", "abc", "5,2", NaN, Infinity, -Infinity, true, false, {}, [], [5]]) {
    assert.equal(E.numero(v), null, "deveria ser lacuna: " + JSON.stringify(v));
  }
  assert.equal(E.numero(0), 0);
  assert.equal(E.numero(-3.5), -3.5);
  assert.equal(E.numero(" 5.2 "), 5.2);
  assert.equal(E.numero("0"), 0);
  assert.equal(E.numero("1e-3"), 0.001);
});

test("1.1 e 1.2 a correlação usa só os pares completos e informa o n (caso de aceite 1)", () => {
  const L = FX.lacunas.linhas;
  assert.equal(L.length, 12);
  assert.equal(L.filter((l) => l.ph === null).length, 3);
  const esperado = FX.lacunas.pearson.find((q) => q.a === "argila" && q.b === "ph");
  const res = E.pearson(coluna(L, "argila"), coluna(L, "ph"));
  assert.equal(res.n, 9);
  assert.equal(esperado.n, 9);
  perto(res.r, esperado.r, 1e-10, "r");
  pertoP(res.p, esperado.p, "p");
  assert.equal(res.amostra_pequena, true);
  assert.equal(res.motivo, null);
  // trocar a lacuna por zero daria outro número: o app não faz isso
  const comZero = E.pearson(coluna(L, "argila"), coluna(L, "ph").map((v) => (v === null ? 0 : v)));
  assert.equal(comZero.n, 12);
  assert.ok(Math.abs(comZero.r - res.r) > 0.05);
  // lacuna escrita de outros jeitos dá o mesmo resultado
  const outras = E.pearson(coluna(L, "argila"), coluna(L, "ph").map((v, i) => (v === null ? ["", "sem dado", NaN][i % 3] : String(v))));
  assert.equal(outras.n, 9);
  perto(outras.r, esperado.r, 1e-10, "r com textos");
});

test("1.3 com n < 4 não há correlação; com 4 ≤ n < 10 sai marcada como amostra pequena", () => {
  for (const metodo of ["pearson", "spearman", "kendall"]) {
    const tres = E[metodo]([1, 2, 3], [2, 4, 7]);
    assert.equal(tres.n, 3);
    assert.equal(tres.r, null);
    assert.equal(tres.p, null);
    assert.equal(tres.motivo, "amostra_insuficiente");
    const quatro = E[metodo]([1, 2, 3, 4], [2, 4, 7, 6]);
    assert.equal(quatro.motivo, null);
    assert.equal(quatro.amostra_pequena, true);
    assert.equal(typeof quatro.r, "number");
    const dez = E[metodo]([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [2, 4, 7, 6, 9, 8, 12, 11, 15, 13]);
    assert.equal(dez.n, 10);
    assert.equal(dez.amostra_pequena, false);
  }
  const vazio = E.pearson([], []);
  assert.equal(vazio.n, 0);
  assert.equal(vazio.motivo, "amostra_insuficiente");
});

test("1.4 variável sem variação não tem correlação (caso de aceite 2)", () => {
  for (const metodo of ["pearson", "spearman", "kendall"]) {
    const res = E[metodo]([7, 7, 7, 7, 7, 7], [1, 2, 3, 4, 5, 6]);
    assert.equal(res.n, 6);
    assert.equal(res.r, null);
    assert.equal(res.p, null);
    assert.equal(res.ic95, null);
    assert.equal(res.motivo, "sem_variacao");
    assert.equal(E[metodo]([1, 2, 3, 4, 5, 6], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]).motivo, "sem_variacao");
  }
});

test("1.6 toda saída em texto diz que associação não é causa", () => {
  const c = FX.correlacoes.find((q) => q.nome === "linear");
  const texto = E.descrever(E.pearson(c.x, c.y));
  assert.match(texto, /Associação não é causa/);
  assert.match(texto, /n = 25/);
  assert.match(texto, /IC 95%/);
  assert.match(E.descrever(E.pearson([1, 2, 3], [1, 2, 3])), /Associação não é causa/);
  assert.match(E.descrever(E.pearson([1, 2, 3], [1, 2, 3])), /pelo menos 4/);
  assert.match(E.descrever(E.spearman([7, 7, 7, 7, 7], [1, 2, 3, 4, 5])), /não varia/);
  const peq = FX.correlacoes.find((q) => q.nome === "pequena");
  assert.match(E.descrever(E.pearson(peq.x, peq.y)), /amostra pequena/i);
  // sem significância, o texto não afirma que a associação existe; com o p ajustado, vale o ajustado
  assert.ok(E.pearson(peq.x, peq.y).p >= 0.05);
  assert.match(E.descrever(E.pearson(peq.x, peq.y)), /sem significância estatística/);
  assert.doesNotMatch(texto, /sem significância/);
  assert.match(E.descrever(Object.assign(E.pearson(c.x, c.y), { p_ajustado: 0.2 })), /p ajustado = 0,200.*sem significância/);
  const neg = FX.correlacoes.find((q) => q.nome === "negativa");
  assert.match(E.descrever(E.pearson(neg.x, neg.y)), /negativa forte\./);
  assert.match(E.descrever(E.kendall(peq.x, peq.y)), /τ-b de Kendall/);
  assert.doesNotMatch(E.descrever(E.kendall(peq.x, peq.y)), /IC 95%/);
  assert.match(E.AVISO_CAUSA, /Associação não é causa/);
});

test("1.9 o sorteio é reproduzível pela semente", () => {
  const a = E.aleatorio(42), b = E.aleatorio(42), c = E.aleatorio(43);
  const sa = [a(), a(), a(), a()], sb = [b(), b(), b(), b()], sc = [c(), c(), c(), c()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  sa.forEach((v) => assert.ok(v >= 0 && v < 1));
  // uniforme: a média de 20 mil sorteios fica perto de 0,5
  const r = E.aleatorio(7);
  let soma = 0;
  for (let i = 0; i < 20000; i++) soma += r();
  perto(soma / 20000, 0.5, 0.01, "média");
  const perm = E.embaralhar(10, E.aleatorio(1));
  assert.deepEqual(perm.slice().sort((x, y) => x - y), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(perm, E.embaralhar(10, E.aleatorio(1)));
});

/* ============================== 2. Funções de distribuição ============================== */

test("2. normal: função de distribuição e inversa", () => {
  for (const [z, esp] of FX.distribuicoes.normal_cdf) {
    perto(E.normalCDF(z), esp, 1e-9, "normalCDF(" + z + ")");
    if (esp < 1e-3) pertoP(E.normalCDF(z), esp, "cauda normalCDF(" + z + ")");
  }
  for (const [p, esp] of FX.distribuicoes.normal_inv) perto(E.normalInv(p), esp, 1e-9, "normalInv(" + p + ")");
  assert.equal(E.normalInv(0), -Infinity);
  assert.equal(E.normalInv(1), Infinity);
  assert.ok(Number.isNaN(E.normalInv(1.2)));
});

test("2. t de Student, qui-quadrado e beta incompleta regularizada", () => {
  for (const [t, gl, esp] of FX.distribuicoes.t_cdf) {
    perto(E.tCDF(t, gl), esp, 1e-9, "tCDF(" + t + ", " + gl + ")");
    if (esp < 1e-3) pertoP(E.tCDF(t, gl), esp, "cauda tCDF(" + t + ", " + gl + ")");
  }
  for (const [x, gl, esp] of FX.distribuicoes.qui2_cdf) perto(E.quiQuadradoCDF(x, gl), esp, 1e-9, "qui2(" + x + ", " + gl + ")");
  for (const [a, b, x, esp] of FX.distribuicoes.beta_inc) perto(E.betaInc(a, b, x), esp, 1e-9, "betaInc(" + [a, b, x] + ")");
  assert.equal(E.betaInc(2, 3, 0), 0);
  assert.equal(E.betaInc(2, 3, 1), 1);
  assert.equal(E.quiQuadradoCDF(0, 3), 0);
});

/* ============================== 3. Descritiva ============================== */

test("3. resumo: n, média, desvio padrão (n − 1), quartis por interpolação linear", () => {
  for (const c of FX.resumos) {
    const r = E.resumo(c.valores);
    assert.equal(r.n, c.n);
    for (const k of ["media", "min", "q1", "mediana", "q3", "max"]) perto(r[k], c[k], 1e-10, k);
    if (c.dp === null) assert.equal(r.dp, null);
    else perto(r.dp, c.dp, 1e-10, "dp");
    pertoVetor(E.postos(c.valores), c.postos, 0, "postos");
  }
  const comLacunas = E.resumo([4, null, "", 6, "x", 8]);
  assert.equal(comLacunas.n, 3);
  assert.equal(comLacunas.media, 6);
  const vazio = E.resumo([null, ""]);
  assert.deepEqual(vazio, { n: 0, media: null, dp: null, min: null, q1: null, mediana: null, q3: null, max: null });
});

/* ============================== 4. Correlações ============================== */

for (const c of FX.correlacoes) {
  test("4. Pearson, Spearman e Kendall: " + c.nome + " (n = " + c.n + ")", () => {
    const pe = E.pearson(c.x, c.y), sp = E.spearman(c.x, c.y), ke = E.kendall(c.x, c.y);
    for (const [res, esp, nome] of [[pe, c.pearson, "pearson"], [sp, c.spearman, "spearman"], [ke, c.kendall, "kendall"]]) {
      assert.equal(res.metodo, nome);
      assert.equal(res.n, c.n);
      perto(res.r, esp.r, 1e-10, nome + " r");
      pertoP(res.p, esp.p, nome + " p");
      assert.equal(res.amostra_pequena, c.n < 10);
      if (esp.ic95) pertoVetor(res.ic95, esp.ic95, 1e-9, nome + " ic95");
    }
    assert.equal(ke.ic95, null, "o tau de Kendall não informa intervalo");
    // a correlação é simétrica
    perto(E.pearson(c.y, c.x).r, c.pearson.r, 1e-10, "simetria");
  });
}

test("4. correlação perfeita: r = ±1, p = 0 e intervalo degenerado", () => {
  const x = [1, 2, 3, 4, 5, 6];
  const mais = E.pearson(x, x.map((v) => 3 * v + 2)), menos = E.pearson(x, x.map((v) => -v));
  perto(mais.r, 1, 1e-12, "r");
  assert.equal(mais.p, 0);
  assert.deepEqual(mais.ic95, [1, 1]);
  perto(menos.r, -1, 1e-12, "r");
  assert.deepEqual(menos.ic95, [-1, -1]);
});

test("4. tamanhos diferentes de x e y são erro de programação, não lacuna", () => {
  assert.throws(() => E.pearson([1, 2, 3, 4], [1, 2, 3]), /mesmo tamanho/);
});

for (const c of FX.parcial) {
  test("4. correlação parcial de " + c.x + " com " + c.y + " controlando " + c.controles.join(", "), () => {
    const T = FX.tabela;
    const res = E.parcial(T[c.x], T[c.y], c.controles.map((k) => T[k]));
    assert.equal(res.metodo, "parcial");
    assert.equal(res.n, c.n);
    assert.equal(res.gl, c.gl);
    assert.equal(res.controles, c.controles.length);
    perto(res.r, c.r, 1e-9, "r");
    pertoP(res.p, c.p, "p");
    pertoVetor(res.ic95, c.ic95, 1e-8, "ic95");
  });
}

test("4. correlação parcial: sem controles é o Pearson; linhas incompletas saem; faltando graus de liberdade não há resultado", () => {
  const T = FX.tabela;
  perto(E.parcial(T.ph, T.ndvi, []).r, E.pearson(T.ph, T.ndvi).r, 1e-12, "sem controles");
  const c = FX.parcial[0];
  const comLacuna = T[c.controles[0]].slice();
  comLacuna[3] = null;
  const res = E.parcial(T[c.x], T[c.y], [comLacuna]);
  assert.equal(res.n, c.n - 1);
  assert.ok(Math.abs(res.r - c.r) < 0.2);
  const pouco = E.parcial([1, 2, 3, 4, 5], [2, 1, 4, 3, 6], [[1, 3, 2, 5, 4], [5, 1, 4, 2, 3], [2, 2, 3, 1, 5]]);
  assert.equal(pouco.r, null);
  assert.equal(pouco.motivo, "amostra_insuficiente");
  const constante = E.parcial(T.ph, T.ndvi, [T.ph.map(() => 3)]);
  assert.equal(constante.motivo, "sem_variacao");
});

test("4. matriz: cada par com o seu n e o p ajustado por Benjamini-Hochberg", () => {
  for (const metodo of ["pearson", "spearman"]) {
    const M = E.matriz(FX.lacunas.linhas, FX.lacunas.colunas, metodo);
    assert.equal(M.metodo, metodo);
    assert.deepEqual(M.colunas, FX.lacunas.colunas);
    assert.equal(M.pares.length, FX.lacunas[metodo].length);
    FX.lacunas[metodo].forEach((esp, i) => {
      const q = M.pares[i];
      assert.equal(q.a, esp.a);
      assert.equal(q.b, esp.b);
      assert.equal(q.n, esp.n);
      perto(q.r, esp.r, 1e-10, metodo + " r " + esp.a + "×" + esp.b);
      pertoP(q.p, esp.p, "p");
      pertoP(q.p_ajustado, esp.p_ajustado, "p ajustado");
    });
    // a forma quadrada serve para o mapa de calor: diagonal 1 e simetria
    const k = FX.lacunas.colunas.length;
    for (let i = 0; i < k; i++) {
      assert.equal(M.r[i][i], 1);
      for (let j = 0; j < k; j++) assert.equal(M.r[i][j], M.r[j][i]);
    }
    const ij = [FX.lacunas.colunas.indexOf("argila"), FX.lacunas.colunas.indexOf("ph")];
    assert.equal(M.n[ij[0]][ij[1]], 9);
  }
  assert.throws(() => E.matriz(FX.lacunas.linhas, FX.lacunas.colunas, "outro"), /método/);
});

test("4. matriz: coluna constante ou quase vazia fica com correlação nula e não entra no ajuste", () => {
  const linhas = FX.lacunas.linhas.map((l, i) => Object.assign({}, l, { fixo: 2, raro: i < 2 ? i : null }));
  const M = E.matriz(linhas, ["argila", "mo", "fixo", "raro"], "pearson");
  const par = (a, b) => M.pares.find((q) => q.a === a && q.b === b);
  assert.equal(par("argila", "fixo").motivo, "sem_variacao");
  assert.equal(par("argila", "fixo").p_ajustado, null);
  assert.equal(par("argila", "raro").motivo, "amostra_insuficiente");
  assert.equal(par("argila", "raro").n, 2);
  // sobrou um teste só: o p ajustado é o próprio p
  pertoP(par("argila", "mo").p_ajustado, par("argila", "mo").p, "um teste");
});

test("4. ordenar: vinte variáveis de puro ruído, nenhuma abaixo de 0,05 depois do ajuste (caso de aceite 3)", () => {
  const R = FX.ruido;
  const res = E.ordenar(R.linhas, "alvo", R.colunas, "pearson");
  assert.equal(res.alvo, "alvo");
  assert.equal(res.itens.length, 20);
  for (let i = 1; i < res.itens.length; i++) assert.ok(Math.abs(res.itens[i - 1].r) >= Math.abs(res.itens[i].r), "ordem por |r|");
  R.colunas.forEach((c, j) => {
    const item = res.itens.find((q) => q.coluna === c);
    pertoP(item.p, R.p[j], "p " + c);
    pertoP(item.p_ajustado, R.p_ajustado[j], "p ajustado " + c);
    assert.equal(item.n, 30);
  });
  // sem o ajuste haveria um falso positivo; com ele, nenhum
  assert.ok(R.menor_p < 0.05);
  assert.ok(Math.min(...res.itens.map((q) => q.p)) < 0.05);
  assert.ok(res.itens.every((q) => q.p_ajustado >= 0.05));
  assert.equal(res.testes, 20);
});

test("4. ordenar: o alvo não entra na lista e as correlações nulas vão para o fim", () => {
  const linhas = FX.lacunas.linhas.map((l) => Object.assign({}, l, { fixo: 1 }));
  const res = E.ordenar(linhas, "mo", ["argila", "fixo", "mo", "ndvi", "ph"], "spearman");
  assert.deepEqual(res.itens.map((q) => q.coluna).sort(), ["argila", "fixo", "ndvi", "ph"]);
  assert.equal(res.itens[res.itens.length - 1].coluna, "fixo");
  assert.equal(res.itens[res.itens.length - 1].r, null);
  assert.equal(res.testes, 3);
});

test("4. Benjamini-Hochberg: p ajustado; nulos continuam nulos e não contam como teste", () => {
  for (const c of FX.benjamini) pertoVetor(E.benjaminiHochberg(c.ps), c.ajustados, 1e-12, "BH");
  const c = FX.benjamini[1];
  const comNulos = [null].concat(c.ps.slice(0, 5), [null], c.ps.slice(5));
  const res = E.benjaminiHochberg(comNulos);
  assert.equal(res[0], null);
  assert.equal(res[6], null);
  pertoVetor(res.filter((v) => v !== null), c.ajustados, 1e-12, "BH com nulos");
  assert.deepEqual(E.benjaminiHochberg([]), []);
  assert.deepEqual(E.benjaminiHochberg([null, null]), [null, null]);
});

for (const c of FX.vif) {
  test("4. VIF de " + c.colunas.join(", "), () => {
    const res = E.vif(tabela(FX.tabela), c.colunas);
    assert.equal(res.n, FX.tabela.argila.length);
    for (const k of c.colunas) perto(res.vif[k], c.vif[k], Math.max(1e-8, c.vif[k] * 1e-8), "VIF " + k);
  });
}

test("4. VIF: colinearidade forte passa de 10; coluna constante e combinação exata são ditas", () => {
  const T = tabela(FX.tabela);
  const res = E.vif(T, ["argila", "silte", "declive", "ndvi"]);
  assert.ok(res.vif.argila > 10 && res.vif.silte > 10);
  assert.ok(res.vif.declive < 10);
  assert.deepEqual(res.colineares.sort(), ["argila", "silte"]);
  const exata = E.vif(T.map((l) => Object.assign({}, l, { dobro: 2 * l.argila, fixo: 5 })), ["argila", "dobro", "declive", "fixo"]);
  assert.equal(exata.vif.argila, Infinity);
  assert.equal(exata.vif.dobro, Infinity);
  assert.equal(exata.vif.fixo, null);
  assert.deepEqual(exata.sem_variacao, ["fixo"]);
  const pouco = E.vif(T.slice(0, 3), ["argila", "declive", "ndvi"]);
  assert.equal(pouco.motivo, "amostra_insuficiente");
});

/* ============================== 5. Comparação entre grupos ============================== */

FX.kruskal.forEach((c, i) => {
  test("5. Kruskal-Wallis, caso " + (i + 1) + " (" + c.grupos.length + " grupos, n = " + c.n + ")", () => {
    const grupos = {};
    c.grupos.forEach((g, j) => { grupos["g" + j] = g; });
    const res = E.kruskalWallis(grupos);
    assert.equal(res.n, c.n);
    assert.equal(res.gl, c.gl);
    perto(res.h, c.h, 1e-9, "H");
    pertoP(res.p, c.p, "p");
    perto(res.epsilon2, c.epsilon2, 1e-9, "ε²");
    assert.equal(res.grupos.length, c.grupos.length);
    assert.equal(res.grupos[0].n, c.grupos[0].length);
    assert.equal(typeof res.grupos[0].mediana, "number");
  });
});

test("5. Kruskal-Wallis: grupo com menos de 2 valores fica de fora e é listado; com menos de 2 grupos não há teste", () => {
  const c = FX.kruskal[0];
  const completo = E.kruskalWallis({ a: c.grupos[0], b: c.grupos[1], c: c.grupos[2] });
  const res = E.kruskalWallis({ a: c.grupos[0], b: c.grupos[1], c: c.grupos[2], unico: [5.5], vazio: [null, ""] });
  perto(res.h, completo.h, 1e-12, "H");
  assert.deepEqual(res.excluidos, [{ nome: "unico", n: 1 }, { nome: "vazio", n: 0 }]);
  const um = E.kruskalWallis({ a: c.grupos[0], unico: [5.5] });
  assert.equal(um.h, null);
  assert.equal(um.motivo, "grupos_insuficientes");
  const iguais = E.kruskalWallis({ a: [3, 3, 3], b: [3, 3, 3] });
  assert.equal(iguais.motivo, "sem_variacao");
  // agrupar: separa uma coluna numérica pelas categorias de outra
  const linhas = [{ classe: "Latossolo", ph: 5.1 }, { classe: "Argissolo", ph: 5.9 }, { classe: "Latossolo", ph: 4.8 },
    { classe: "", ph: 6.0 }, { classe: "Argissolo", ph: null }, { classe: "Argissolo", ph: 6.1 }];
  assert.deepEqual(E.agrupar(linhas, "ph", "classe"), { Latossolo: [5.1, 4.8], Argissolo: [5.9, 6.1] });
});

/* ============================== 6. Componentes principais ============================== */

for (const c of FX.pca) {
  test("6. PCA de " + c.colunas.join(", "), () => {
    const res = E.pca(tabela(FX.tabela), c.colunas);
    assert.equal(res.n, c.n);
    assert.deepEqual(res.colunas, c.colunas);
    pertoVetor(res.autovalores, c.autovalores, 1e-9, "autovalores");
    pertoVetor(res.variancia, c.variancia, 1e-9, "variância");
    perto(res.variancia.reduce((s, v) => s + v, 0), 1, 1e-9, "soma da variância");
    perto(res.acumulada[res.acumulada.length - 1], 1, 1e-9, "acumulada");
    c.cargas.forEach((linha, i) => {
      // o sinal segue a regra da especificação: a maior carga em valor absoluto é positiva
      const maior = res.cargas[i].reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
      assert.ok(maior > 0, "sinal do componente " + (i + 1));
      pertoVetor(res.cargas[i], linha, 1e-7, "cargas do componente " + (i + 1));
    });
    assert.equal(res.escores.length, c.n);
    c.escores.forEach((linha, i) => pertoVetor(res.escores[i], linha, 1e-6, "escores da linha " + i));
  });
}

test("6. PCA: usa só linhas completas, descarta coluna sem variação e exige n maior que o número de colunas", () => {
  const T = tabela(FX.tabela).map((l, i) => Object.assign({}, l, { fixo: 9, ph: i === 5 ? null : l.ph }));
  const res = E.pca(T, ["argila", "ph", "mo", "fixo"]);
  assert.equal(res.n, T.length - 1);
  assert.deepEqual(res.colunas, ["argila", "ph", "mo"]);
  assert.deepEqual(res.descartadas, [{ coluna: "fixo", motivo: "sem_variacao" }]);
  assert.equal(res.indices.length, T.length - 1);
  assert.ok(!res.indices.includes(5));
  const pouco = E.pca(T.slice(0, 3), ["argila", "ph", "mo"]);
  assert.equal(pouco.autovalores, null);
  assert.equal(pouco.motivo, "amostra_insuficiente");
  const uma = E.pca(T, ["argila", "fixo"]);
  assert.equal(uma.motivo, "colunas_insuficientes");
});

/* ============================== 7. Estatística espacial ============================== */

test("7. distância pelo círculo máximo", () => {
  for (const d of FX.espacial.distancias) {
    perto(E.distanciaKm(d.a, d.b), d.km, 1e-9, "distância");
    perto(E.distanciaKm({ lat: d.a[0], lon: d.a[1] }, { lat: d.b[0], lon: d.b[1] }), d.km, 1e-9, "distância com objetos");
  }
});

FX.espacial.moran.forEach((c, i) => {
  test("7. I de Moran, caso " + (i + 1) + " (k = " + c.k + ")", () => {
    const res = E.moran(c.valores, c.pontos, { k: c.k, semente: 11 });
    assert.equal(res.n, c.n);
    assert.equal(res.k, c.k);
    perto(res.i, c.i, 1e-9, "I");
    perto(res.esperado, c.esperado, 1e-12, "E[I]");
    perto(res.variancia, c.variancia, 1e-10, "variância");
    perto(res.z, c.z, 1e-7, "z");
    pertoP(res.p_normal, c.p_normal, "p normal");
    assert.equal(res.permutacoes, 999);
    assert.ok(res.p_permutacao >= 1 / 1000 && res.p_permutacao <= 1);
    // as duas formas de calcular o p contam a mesma história
    if (c.p_normal < 1e-6) assert.equal(res.p_permutacao, 1 / 1000);
    else perto(res.p_permutacao, c.p_normal, 0.08, "p por permutação");
    assert.deepEqual(E.moran(c.valores, c.pontos, { k: c.k, semente: 11 }), res, "mesma semente, mesmo resultado");
  });
});

test("7. I de Moran: k = 5 por padrão, lacunas fora, n ≥ 10 e variável sem variação", () => {
  const c = FX.espacial.moran[0];
  perto(E.moran(c.valores, c.pontos).i, c.i, 1e-9, "padrão k = 5");
  const valores = c.valores.concat([null, 12.5]), pontos = c.pontos.concat([[-5.2, -40.7], [null, -40.7]]);
  const res = E.moran(valores, pontos, { semente: 3 });
  assert.equal(res.n, c.n);
  perto(res.i, c.i, 1e-9, "I sem as lacunas");
  const obj = E.moran(c.valores, c.pontos.map((p) => ({ lat: p[0], lon: p[1] })));
  perto(obj.i, c.i, 1e-9, "pontos como objetos");
  const pouco = E.moran(c.valores.slice(0, 9), c.pontos.slice(0, 9));
  assert.equal(pouco.i, null);
  assert.equal(pouco.motivo, "amostra_insuficiente");
  assert.equal(pouco.n, 9);
  const fixo = E.moran(c.valores.map(() => 4), c.pontos);
  assert.equal(fixo.motivo, "sem_variacao");
});

FX.espacial.variograma.forEach((c, i) => {
  test("7. semivariograma empírico, caso " + (i + 1) + " (" + c.classes + " classes)", () => {
    const res = E.variograma(c.valores, c.pontos, { classes: c.classes });
    assert.equal(res.n, c.valores.length);
    perto(res.max_km, c.max_km, 1e-9, "distância máxima");
    assert.equal(res.lags.length, c.lags.length);
    c.lags.forEach((esp, j) => {
      perto(res.lags[j].h, esp.h, 1e-9, "h");
      perto(res.lags[j].gama, esp.gama, 1e-9, "gama");
      assert.equal(res.lags[j].pares, esp.pares);
      assert.equal(res.lags[j].poucos_pares, esp.pares < 30);
    });
    assert.equal(res.modelo, null, "nenhum modelo é ajustado nesta versão");
  });
});

test("7. semivariograma: o gradiente espacial cresce com a distância; poucos pontos não dão variograma", () => {
  const c = FX.espacial.variograma[0];
  const res = E.variograma(c.valores, c.pontos, { classes: c.classes });
  assert.ok(res.lags[res.lags.length - 1].gama > 3 * res.lags[0].gama);
  perto(res.variancia, E.resumo(c.valores).dp ** 2, 1e-9, "variância amostral");
  // três pontos em linha (0, 1 e 3 km): só o par de 1 km fica abaixo da metade da maior distância
  const pouco = E.variograma([1, 2, 4], [[-5, -40], [-5.009, -40], [-5.027, -40]], { classes: 2 });
  assert.equal(pouco.lags.length, 1);
  assert.equal(pouco.lags[0].pares, 1);
  assert.equal(pouco.lags[0].poucos_pares, true);
  perto(pouco.lags[0].gama, 0.5, 1e-12, "gama de um par");
  assert.equal(E.variograma([1, 2], [[-5, -40], [-5.1, -40.1]]).lags.length, 0);
  const um = E.variograma([1], [[-5, -40]]);
  assert.equal(um.motivo, "amostra_insuficiente");
  const mesmoLugar = E.variograma([1, 2, 3], [[-5, -40], [-5, -40], [-5, -40]]);
  assert.equal(mesmoLugar.motivo, "sem_distancia");
});

test("7. células e blocos: as mesmas de ferramentas/preparar_metatreino.py", () => {
  for (const c of FX.espacial.celulas) assert.equal(E.celula(c.lat, c.lon, c.lado_km), c.celula, JSON.stringify(c));
  const pontos = [[-5.18, -40.68], { lat: -5.1801, lon: -40.6801 }, [null, -40.68], [-23.55, -46.63]];
  const b = E.blocos(pontos, 1);
  assert.equal(b[0], E.celula(-5.18, -40.68, 1));
  assert.equal(b[1], b[0]);
  assert.equal(b[2], null);
  assert.notEqual(b[3], b[0]);
  assert.throws(() => E.celula(-5, -40, 0), /lado/);
});
