/* Preditores com validação (web/preditores.js), conforme a seção 8 de docs/ESTATISTICA_ESPEC.md.
 * Os valores esperados vêm de tests/estatistica/fixtures.json (scikit-learn e NumPy, sem usar o código do app).
 * A floresta aleatória não tem como dar os mesmos números do scikit-learn (o sorteio é outro): a árvore sem
 * sorteio é comparada número a número, e a floresta, pelo erro nas mesmas dobras. Os dados são simulados. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { RAIZ } = require("./_iniciar");

const E = require(path.join(RAIZ, "web", "estatistica.js"));
const P = require(path.join(RAIZ, "web", "preditores.js"));
const FX = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "estatistica", "fixtures.json"), "utf8"));

function perto(obtido, esperado, tol, rotulo) {
  assert.ok(typeof obtido === "number" && isFinite(obtido), (rotulo || "") + ": não é número: " + obtido);
  assert.ok(Math.abs(obtido - esperado) <= tol, (rotulo || "") + ": obtido " + obtido + ", esperado " + esperado + " (tol " + tol + ")");
}
function pertoVetor(obtido, esperado, tol, rotulo) {
  assert.equal(obtido.length, esperado.length, (rotulo || "") + ": tamanhos diferentes");
  esperado.forEach((v, i) => perto(obtido[i], v, tol, (rotulo || "") + "[" + i + "]"));
}
/* Linhas do banco a partir de uma matriz de preditoras, do alvo e dos pontos. */
function linhasDe(caso, alvo) {
  return caso.x.map((x, i) => {
    const l = { latitude: caso.pontos[i][0], longitude: caso.pontos[i][1] };
    caso.colunas.forEach((c, j) => { l[c] = x[j]; });
    l[alvo] = caso.y[i];
    return l;
  });
}
const rmse = (obs, prev) => Math.sqrt(obs.reduce((s, v, i) => s + (v - prev[i]) ** 2, 0) / obs.length);

/* ============================== 8. O que pode ser alvo ============================== */

test("8. só variável medida pode ser alvo: laboratório e produtividade", () => {
  for (const nome of ["lab_ph", "lab_v", "lab_ctc", "lab_argila", "lab_m", "lab_mo", "lab_p", "lab_k", "produtividade"]) {
    assert.equal(P.alvoPermitido(nome), true, nome);
    assert.ok(P.ALVOS[nome] && P.ALVOS[nome].rotulo, "rótulo de " + nome);
  }
  for (const nome of ["argila_est", "soilgrids_argila", "ndvi", "prob_1", "chuva_72h_mm", "mag_anomalia_nt", "", null, undefined]) {
    assert.equal(P.alvoPermitido(nome), false, String(nome));
  }
  const linhas = linhasDe(FX.dependencia, "argila_est");
  const res = P.analisar(linhas, "argila_est", FX.dependencia.colunas);
  assert.equal(res.situacao, "alvo_nao_permitido");
  assert.equal(res.validacao, null);
  assert.match(P.relatar(res).join(" "), /estimativa.*não pode ser alvo/i);
});

/* ============================== 8.1 Preparação ============================== */

test("8.1 preparar: fica com as linhas do alvo, descarta candidatas ruins e linhas com lacuna, sem imputar", () => {
  const linhas = [];
  for (let i = 0; i < 20; i++) {
    linhas.push({
      lab_ph: i < 15 ? 5 + i / 10 : null,          // 15 linhas com alvo
      argila: 10 + i,                              // completa
      ndvi: i === 3 ? null : 0.3 + i / 100,         // 1 lacuna em 15 (6,7%): fica, e a linha 3 sai
      altitude: i % 3 === 0 ? null : 300 + i,      // 5 lacunas em 15 (33%): sai
      fixo: 7,                                     // sem variação: sai
      limite: i < 3 ? "" : i * 2,                  // 3 lacunas em 15 (20% exatos): fica ("mais de 20%" é que sai)
      quase: i >= 11 && i < 15 ? null : i * 3,     // 4 lacunas em 15 (26,7%): sai
      texto: "x" + i,                              // não numérica: 100% de lacunas
    });
  }
  const d = P.preparar(linhas, "lab_ph", ["argila", "ndvi", "altitude", "fixo", "limite", "quase", "texto", "lab_ph", "inexistente"]);
  assert.equal(d.descartadas.find((q) => q.coluna === "quase").motivo, "muitas_lacunas");
  assert.equal(d.alvo, "lab_ph");
  assert.equal(d.com_alvo, 15);
  assert.deepEqual(d.colunas, ["argila", "ndvi", "limite"]);
  const motivo = (c) => d.descartadas.find((q) => q.coluna === c);
  assert.equal(motivo("altitude").motivo, "muitas_lacunas");
  perto(motivo("altitude").lacunas, 5 / 15, 1e-12, "fração de lacunas");
  assert.equal(motivo("fixo").motivo, "sem_variacao");
  assert.equal(motivo("texto").motivo, "muitas_lacunas");
  assert.equal(motivo("inexistente").motivo, "muitas_lacunas");
  assert.equal(motivo("lab_ph"), undefined, "o alvo não é candidata nem descartada");
  // linhas 0, 1 e 2 (limite vazio) e 3 (ndvi vazio) saem: sobram 11
  assert.equal(d.linhas_descartadas, 4);
  assert.equal(d.n, 11);
  assert.deepEqual(d.indices, [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  assert.equal(d.X.length, 11);
  d.X.forEach((x, t) => {
    const l = linhas[d.indices[t]];
    assert.deepEqual(x, [l.argila, l.ndvi, l.limite]);     // os valores originais, nada preenchido
    assert.equal(d.y[t], l.lab_ph);
  });
});

test("8.1 preparar: candidata que deixa de variar depois do corte de linhas também sai", () => {
  const linhas = [];
  for (let i = 0; i < 12; i++) linhas.push({ lab_ph: 5 + i / 10, a: i, b: i < 2 ? 9 : 4, c: i < 2 ? null : i * i });
  const d = P.preparar(linhas, "lab_ph", ["a", "b", "c"]);
  assert.deepEqual(d.colunas, ["a", "c"]);
  assert.equal(d.descartadas.find((q) => q.coluna === "b").motivo, "sem_variacao");
  assert.equal(d.n, 10);
});

/* ============================== 8.2 Modelos ============================== */

test("8.2 média: a linha de base prevê a média do treino", () => {
  const m = P.ajustar("media", [[1], [2], [3]], [2, 4, 9]);
  assert.deepEqual(P.prever(m, [[10], [20]]), [5, 5]);
});

test("8.2 ridge: coeficientes, intercepto e previsões iguais aos do scikit-learn em toda a grade", () => {
  const R = FX.ridge;
  assert.deepEqual(P.GRADE_LAMBDA, R.grade);
  for (const a of R.ajustes) {
    const m = P.ajustar("ridge", R.x, R.y, { lambda: a.lambda });
    assert.equal(m.lambda, a.lambda);
    pertoVetor(m.media, R.media, 1e-10, "média");
    pertoVetor(m.desvio, R.desvio, 1e-10, "desvio (divisor n)");
    pertoVetor(m.coef, a.coef, 1e-9, "coef λ=" + a.lambda);
    perto(m.intercepto, a.intercepto, 1e-9, "intercepto");
    pertoVetor(P.prever(m, R.novo), a.previsoes, 1e-9, "previsões λ=" + a.lambda);
  }
});

test("8.2 ridge: o λ sai da validação deixa-um-fora exata, igual a treinar n modelos", () => {
  const R = FX.ridge;
  const m = P.ajustar("ridge", R.x, R.y);
  pertoVetor(m.mse_dlo, R.mse_deixa_um_fora, 1e-9, "erro deixa-um-fora");
  assert.equal(m.lambda, R.lambda_escolhido);
  const fixo = R.ajustes.find((a) => a.lambda === R.lambda_escolhido);
  pertoVetor(P.prever(m, R.novo), fixo.previsoes, 1e-9, "previsões com o λ escolhido");
});

test("8.2 ridge: coluna constante no treino fica com coeficiente zero, sem divisão por zero", () => {
  const X = FX.ridge.x.map((l) => l.concat([3]));
  const m = P.ajustar("ridge", X, FX.ridge.y, { lambda: 1 });
  assert.equal(m.coef[4], 0);
  const semColuna = P.ajustar("ridge", FX.ridge.x, FX.ridge.y, { lambda: 1 });
  pertoVetor(m.coef.slice(0, 4), semColuna.coef, 1e-10, "coeficientes");
  P.prever(m, [[30, 5, 0.5, 100, 8]]).forEach((v) => assert.ok(isFinite(v)));
});

test("8.2 árvore de regressão: mesmas previsões do scikit-learn (CART, folhas com pelo menos 5 amostras)", () => {
  const A = FX.arvore;
  const m = P.ajustar("arvore", A.x, A.y, { min_folha: A.min_folha });
  assert.equal(m.folhas, A.folhas);
  pertoVetor(P.prever(m, A.novo), A.previsoes, 1e-10, "previsões em pontos novos");
  pertoVetor(P.prever(m, A.x), A.previsoes_treino, 1e-10, "previsões no treino");
  // toda folha tem pelo menos 5 amostras de treino
  const porFolha = {};
  P.prever(m, A.x).forEach((v) => { porFolha[v] = (porFolha[v] || 0) + 1; });
  Object.values(porFolha).forEach((n) => assert.ok(n >= 5, "folha com " + n + " amostras"));
});

test("8.2 árvore: alvo constante vira uma folha só; valores iguais de x nunca são separados", () => {
  const um = P.ajustar("arvore", [[1], [2], [3], [4], [5], [6], [7], [8], [9], [10], [11], [12]], new Array(12).fill(3), { min_folha: 2 });
  assert.equal(um.folhas, 1);
  assert.deepEqual(P.prever(um, [[100]]), [3]);
  const X = [], y = [];
  for (let i = 0; i < 12; i++) { X.push([i < 6 ? 1 : 2]); y.push(i < 6 ? 10 + (i % 2) : 20 + (i % 2)); }
  const dois = P.ajustar("arvore", X, y, { min_folha: 2 });
  assert.equal(dois.folhas, 2);
  pertoVetor(P.prever(dois, [[1], [2], [1.4], [1.6]]), [10.5, 20.5, 10.5, 20.5], 1e-12, "limiar no ponto médio");
});

test("8.2 árvore: a divisão entre valores iguais de x não existe, mesmo quando seria a melhor", () => {
  // em A, separar as amostras 0-3 das 4-7 daria o melhor ganho, mas a posição cai entre dois valores iguais (1 e 1);
  // a única divisão válida com 4 amostras de cada lado é a de B, que não separa nada: as duas folhas ficam com a média
  const A = [1, 1, 1, 1, 1, 1, 2, 2], B = [1, 3, 5, 7, 2, 4, 6, 8], y = [0, 0, 0, 0, 10, 10, 10, 10];
  const X = A.map((a, i) => [a, B[i]]);
  const m = P.ajustar("arvore", X, y, { min_folha: 4 });
  assert.equal(m.folhas, 2);
  assert.deepEqual(P.prever(m, X), [5, 5, 5, 5, 5, 5, 5, 5]);
});

test("8.2 floresta aleatória: cada árvore treina com uma amostra com reposição", () => {
  // usando todas as variáveis em cada divisão, só a reamostragem diferencia as árvores
  const F = FX.floresta, X = F.x.slice(0, 60), y = F.y.slice(0, 60);
  const m = P.ajustar("floresta", X, y, { arvores: 6, max_variaveis: 6, semente: 2 });
  const formas = new Set(m.arvores.map((a) => JSON.stringify(a)));
  assert.equal(formas.size, 6, "as árvores deveriam ser diferentes entre si");
  // e nenhuma delas é a árvore treinada com todas as amostras uma vez cada
  const inteira = JSON.stringify(P.ajustar("arvore", X, y).arvore);
  assert.ok(!formas.has(inteira));
});

test("8.2 floresta aleatória: 200 árvores, max(1, p/3) variáveis por divisão, reproduzível pela semente", () => {
  const F = FX.floresta, treino = F.x.slice(0, 100), yTreino = F.y.slice(0, 100), novo = F.x.slice(100);
  const a = P.ajustar("floresta", treino, yTreino, { semente: 5 });
  assert.equal(a.arvores.length, 200);
  assert.equal(a.max_variaveis, 2);
  assert.equal(a.min_folha, 5);
  const b = P.ajustar("floresta", treino, yTreino, { semente: 5 }), c = P.ajustar("floresta", treino, yTreino, { semente: 6 });
  assert.deepEqual(P.prever(a, novo), P.prever(b, novo));
  assert.notDeepEqual(P.prever(a, novo), P.prever(c, novo));
  // sementes diferentes dão florestas parecidas: a diferença é bem menor que o erro
  const dif = rmse(P.prever(a, novo), P.prever(c, novo));
  assert.ok(dif < 0.3 * rmse(F.y.slice(100), P.prever(a, novo)), "diferença entre sementes: " + dif);
  assert.equal(P.ajustar("floresta", [[1], [2], [3], [4], [5], [6], [7], [8], [9], [10]], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], { arvores: 10 }).max_variaveis, 1);
});

test("8.2 floresta aleatória: erro nas mesmas dobras perto do scikit-learn e bem menor que o da média", () => {
  const F = FX.floresta;
  const v = P.validar(F.x, F.y, F.teste, "floresta", { semente: 1 });
  const base = P.validar(F.x, F.y, F.teste, "media");
  perto(base.metricas.rmse, F.rmse_media, 1e-9, "RMSE da média");
  assert.ok(v.metricas.rmse < 1.08 * F.rmse_sklearn, "RMSE " + v.metricas.rmse + " contra " + F.rmse_sklearn + " do scikit-learn");
  assert.ok(v.metricas.rmse > 0.92 * F.rmse_sklearn, "RMSE " + v.metricas.rmse + " bom demais: " + F.rmse_sklearn);
  assert.ok(v.metricas.rmse < 0.7 * base.metricas.rmse);
});

/* ============================== 8.3 Validação ============================== */

for (const c of FX.dobras) {
  test("8.3 dobras por bloco (algoritmo do GroupKFold), k = " + c.dobras, () => {
    const dobras = P.dobrasPorGrupo(c.grupos, c.dobras);
    assert.equal(dobras.length, c.dobras);
    dobras.forEach((d, i) => assert.deepEqual(d.slice().sort((a, b) => a - b), c.teste[i], "dobra " + i));
    // um bloco nunca fica no treino e no teste ao mesmo tempo
    const dobraDoGrupo = {};
    dobras.forEach((d, i) => d.forEach((t) => {
      const g = c.grupos[t];
      assert.ok(dobraDoGrupo[g] === undefined || dobraDoGrupo[g] === i, "bloco " + g + " em duas dobras");
      dobraDoGrupo[g] = i;
    }));
    assert.equal(dobras.reduce((s, d) => s + d.length, 0), c.grupos.length);
  });
}

test("8.3 dobras por bloco: no máximo uma dobra por bloco; empates de tamanho resolvidos pelo nome do bloco", () => {
  const grupos = ["b", "a", "b", "a", "c", "c"];
  assert.equal(P.dobrasPorGrupo(grupos, 10).length, 3);
  assert.deepEqual(P.dobrasPorGrupo(grupos, 3), [[1, 3], [0, 2], [4, 5]]);
  assert.throws(() => P.dobrasPorGrupo(["a", null, "b"], 2), /sem bloco/);
});

test("8.3 dobras aleatórias: partição com tamanhos quase iguais, reproduzível pela semente", () => {
  const d = P.dobrasAleatorias(23, 5, 9);
  assert.deepEqual(d.map((x) => x.length), [5, 5, 5, 4, 4]);
  assert.deepEqual([].concat(...d).sort((a, b) => a - b), Array.from({ length: 23 }, (_, i) => i));
  assert.deepEqual(P.dobrasAleatorias(23, 5, 9), d);
  assert.notDeepEqual(P.dobrasAleatorias(23, 5, 10), d);
});

for (const c of FX.lados) {
  test("8.3 lado do bloco: " + c.nome, () => {
    const res = P.ladoBloco(c.pontos);
    if (c.esperado === null) return assert.equal(res, null);
    assert.equal(res.lado_km, c.esperado.lado_km);
    assert.equal(res.blocos, c.esperado.blocos);
    assert.equal(res.maior, c.esperado.maior);
    assert.ok(res.blocos >= 5 && res.maior <= c.pontos.length / 2);
  });
}

test("8.3 lado do bloco: um bloco com mais da metade das amostras não serve, mesmo havendo 5 blocos", () => {
  const c = FX.lados.find((q) => q.nome === "concentrado");
  const contar = (lado) => {
    const cont = {};
    E.blocos(c.pontos, lado).forEach((b) => { cont[b] = (cont[b] || 0) + 1; });
    return { blocos: Object.keys(cont).length, maior: Math.max(...Object.values(cont)) };
  };
  const grande = contar(50);
  assert.ok(grande.blocos >= 5 && grande.maior > c.pontos.length / 2, "a 50 km há blocos, mas um concentra as amostras");
  const res = P.ladoBloco(c.pontos);
  assert.ok(res.lado_km < 50);
  assert.deepEqual(contar(res.lado_km), { blocos: res.blocos, maior: res.maior });
});

test("8.3 métricas: R², RMSE, MAE e viés como no scikit-learn", () => {
  const M = FX.metricas, m = P.metricas(M.obs, M.prev);
  assert.equal(m.n, 35);
  perto(m.r2, M.r2, 1e-10, "R²");
  perto(m.rmse, M.rmse, 1e-10, "RMSE");
  perto(m.mae, M.mae, 1e-10, "MAE");
  perto(m.vies, M.vies, 1e-10, "viés");
  assert.equal(P.metricas([2, 2, 2], [1, 2, 3]).r2, null, "sem variação no observado não há R²");
});

test("8.3 padronização, λ e treino usam só o treino de cada dobra", () => {
  const R = FX.ridge, dobras = P.dobrasAleatorias(R.y.length, 5, 2);
  for (const tipo of ["ridge", "floresta", "media"]) {
    const op = { semente: 3, arvores: 30 };
    const antes = P.validar(R.x, R.y, dobras, tipo, op).previsoes;
    // estraga o alvo e as preditoras de uma amostra da dobra 0: as previsões da própria dobra 0 não mudam
    const i = dobras[0][0], y2 = R.y.slice(), X2 = R.x.map((l) => l.slice());
    y2[i] = 1e6;
    const depois = P.validar(R.x, y2, dobras, tipo, op).previsoes;
    dobras[0].forEach((t) => assert.equal(depois[t], antes[t], tipo + ": previsão da dobra de teste mudou"));
    assert.ok(dobras[1].some((t) => depois[t] !== antes[t]), tipo + ": as outras dobras treinam com essa amostra");
    X2[i] = X2[i].map((v) => v * 50);
    const mexido = P.validar(X2, R.y, dobras, tipo, op).previsoes;
    dobras[0].forEach((t) => { if (t !== i) assert.equal(mexido[t], antes[t], tipo + ": vizinha de dobra mudou"); });
  }
});

/* ============================== 8.4 Quando o app recusa ============================== */

test("8.4 menos de 30 linhas completas: só correlações, e o relatório diz quantas faltam (caso de aceite 6)", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph").slice(0, 12);
  const res = P.analisar(linhas, "lab_ph", D.colunas);
  assert.equal(res.situacao, "amostras_insuficientes");
  assert.equal(res.n, 12);
  assert.equal(res.minimo, 30);
  assert.equal(res.faltam, 18);
  assert.equal(res.validacao, null);
  assert.equal(res.melhor, null);
  assert.match(P.relatar(res).join(" "), /12 amostras.*faltam 18/);
  // 30 linhas com alvo, mas 2 com lacuna numa preditora: 28 completas, faltam 2
  const trinta = linhasDe(D, "lab_ph").slice(0, 30);
  trinta[4].argila = null;
  trinta[9].ruido_a = "";
  assert.equal(P.analisar(trinta, "lab_ph", D.colunas).faltam, 2);
});

test("8.4 nenhuma candidata sobrou: sem preditoras", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph").map((l) => Object.assign({}, l, { fixo: 1, vazio: null }));
  const res = P.analisar(linhas, "lab_ph", ["fixo", "vazio"]);
  assert.equal(res.situacao, "sem_preditoras");
  assert.equal(res.preparo.descartadas.length, 2);
  assert.match(P.relatar(res).join(" "), /nenhuma variável/i);
  // a tela mostra as descartadas numa lista recolhida (a partir de preparo.descartadas): a frase pode ficar de fora do relato
  assert.match(P.relatar(res)[0], /^Variáveis descartadas: fixo \(sem variação\), vazio \(100% de lacunas\)\.$/);
  const sem = P.relatar(res, { semDescartadas: true });
  assert.deepEqual(sem, P.relatar(res).slice(1));
  assert.ok(sem.every((t) => !/descartadas/.test(t)));
});

test("8.4 sem blocos suficientes: validação espacial indisponível e a aleatória sai marcada como otimista", () => {
  const D = FX.dependencia;
  const linhas = linhasDe(D, "lab_ph").map((l) => Object.assign({}, l, { latitude: -5.2, longitude: -40.7 }));
  const res = P.analisar(linhas, "lab_ph", D.colunas, { arvores: 40 });
  assert.equal(res.validacao.espacial.disponivel, false);
  assert.equal(res.validacao.espacial.motivo, "blocos_insuficientes");
  assert.equal(res.validacao.aleatoria.otimista, true);
  assert.equal(res.bloco, null);
  assert.match(P.relatar(res).join(" "), /validação espacial.*não foi possível/i);
  assert.match(P.relatar(res).join(" "), /otimista/);
  // sem coordenada nenhuma dá no mesmo, com outro motivo
  const semGps = linhasDe(D, "lab_ph").map((l) => Object.assign({}, l, { latitude: null, longitude: null }));
  const res2 = P.analisar(semGps, "lab_ph", D.colunas, { arvores: 40 });
  assert.equal(res2.validacao.espacial.motivo, "sem_coordenadas");
  assert.equal(res2.validacao.aleatoria.otimista, true);
});

test("8.4 preditoras de puro ruído: nenhum modelo ganha da média e nenhum preditor é recomendado", () => {
  const D = FX.dependencia, rnd = E.aleatorio(77);
  const linhas = linhasDe(D, "lab_ph").map((l) => ({ latitude: l.latitude, longitude: l.longitude, lab_ph: l.lab_ph, r1: rnd(), r2: rnd(), r3: rnd() }));
  const res = P.analisar(linhas, "lab_ph", ["r1", "r2", "r3"], { arvores: 60 });
  assert.equal(res.situacao, "sem_ganho");
  assert.equal(res.melhor, null);
  assert.equal(res.importancia, null);
  assert.equal(res.intervalo, null);
  assert.ok(res.validacao.espacial.modelos.ridge.rmse > 0.95 * res.validacao.espacial.modelos.media.rmse);
  assert.match(P.relatar(res).join(" "), /nenhum.*recomendado/i);
});

test("8.4 ganho pequeno não basta: abaixo de 5% de redução do erro, nenhum preditor é recomendado", () => {
  // sinal fraco de intensidade crescente: procura um caso com ganho entre 0,5% e 4,5% e outro com 5% ou mais
  const D = FX.dependencia, rnd = E.aleatorio(31);
  const x = D.pontos.map(() => rnd()), ruido = D.pontos.map(() => E.normalInv(0.001 + 0.998 * rnd()));
  let fraco = null, forte = null;
  for (let b = 0.2; b <= 3 && !(fraco && forte); b += 0.1) {
    const linhas = D.pontos.map((p, i) => ({ latitude: p[0], longitude: p[1], x: x[i], lab_ph: ruido[i] + b * x[i] }));
    const res = P.analisar(linhas, "lab_ph", ["x"], { semente: 2, arvores: 20 });
    const ganho = res.candidato.ganho_pct;
    if (!fraco && ganho > 0.5 && ganho < 4.5) fraco = res;
    if (!forte && ganho >= 5) forte = res;
  }
  assert.ok(fraco, "nenhum caso com ganho pequeno na grade");
  assert.ok(forte, "nenhum caso com ganho suficiente na grade");
  assert.equal(fraco.situacao, "sem_ganho");
  assert.equal(fraco.melhor, null);
  assert.equal(P.GANHO_MINIMO_PCT, 5);
  assert.match(P.relatar(fraco).join(" "), /reduz o erro em só [0-9],[0-9]%/);
  assert.equal(forte.situacao, "ok");
  assert.ok(forte.melhor.ganho_pct >= 5);
});

/* ============================== 8.5 Importância e incerteza ============================== */

test("8.5 alvo que depende de uma variável: ela fica em primeiro na importância dos dois modelos (caso de aceite 4)", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph");
  const res = P.analisar(linhas, "lab_ph", D.colunas, { semente: 4 });
  assert.equal(res.situacao, "ok");
  assert.equal(res.n, 90);
  assert.equal(res.bloco.lado_km, D.lado.lado_km);
  assert.equal(res.bloco.blocos, D.lado.blocos);
  assert.equal(res.validacao.espacial.disponivel, true);
  assert.equal(res.validacao.espacial.dobras, Math.min(10, D.lado.blocos));
  assert.equal(res.validacao.aleatoria.dobras, res.validacao.espacial.dobras);
  assert.equal(res.validacao.aleatoria.otimista, false);
  for (const modelo of ["ridge", "floresta"]) {
    const ordem = res.importancia.slice().sort((a, b) => b[modelo] - a[modelo]);
    assert.equal(ordem[0].coluna, D.util, modelo);
    assert.ok(ordem[0][modelo] > 0);
    ordem.slice(1).forEach((q) => assert.ok(Math.abs(q[modelo]) < 0.1 * ordem[0][modelo], modelo + ": " + q.coluna + " = " + q[modelo]));
  }
  assert.equal(res.importancia[0].coluna, D.util, "a lista sai ordenada pelo melhor modelo");
  // o alvo é linear: os dois modelos ganham da média, e o ridge chega perto do ruído (dp 0,15)
  assert.ok(res.melhor.ganho_pct > 50);
  assert.ok(res.validacao.espacial.modelos.ridge.rmse < 0.2);
  assert.ok(res.validacao.espacial.modelos.ridge.r2 > 0.8);
  assert.equal(res.melhor.validacao, "espacial");
  const texto = P.relatar(res).join(" ");
  assert.match(texto, /Associação não é causa/);
  assert.match(texto, /não mede efeito causal/);
  assert.match(texto, /argila/);
  // mesma semente, mesmo resultado
  assert.deepEqual(P.resumir(P.analisar(linhas, "lab_ph", D.colunas, { semente: 4 })), P.resumir(res));
});

test("8.5 quantil conformal: o ⌈(n + 1)(1 − α)⌉-ésimo menor resíduo absoluto", () => {
  for (const c of FX.conformal) {
    const q = P.quantilConformal(c.residuos, c.alfa);
    if (c.quantil === null) assert.equal(q, Infinity, "n pequeno demais para a cobertura pedida");
    else perto(q, c.quantil, 1e-12, "quantil");
  }
  assert.equal(P.quantilConformal([-3, 1, -2, 0.5], 0.5), 2, "usa o valor absoluto");
  assert.equal(P.quantilConformal([], 0.1), Infinity);
});

test("8.5 intervalo de predição: meia largura conformal dos resíduos fora da amostra do melhor modelo", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph");
  const res = P.analisar(linhas, "lab_ph", D.colunas, { semente: 4 });
  assert.equal(res.intervalo.alfa, 0.1);
  assert.equal(res.intervalo.n, 90);
  const residuos = res.validacao.espacial.residuos[res.melhor.modelo];
  assert.equal(residuos.length, 90);
  perto(res.intervalo.meia_largura, P.quantilConformal(residuos, 0.1), 1e-12, "meia largura");
  const dentro = residuos.filter((r) => Math.abs(r) <= res.intervalo.meia_largura).length;
  assert.ok(dentro / 90 >= 0.9, "cobertura nos resíduos fora da amostra");
});

test("8.5 estimativa para amostras sem laboratório: valor, intervalo e avisos de faixa e de lacuna", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph");
  const res = P.analisar(linhas, "lab_ph", D.colunas, { semente: 4 });
  const novas = [
    { ruido_a: 0.1, argila: 35, ruido_b: 5, ruido_c: 0.5 },
    { ruido_a: 0.1, argila: 95, ruido_b: 5, ruido_c: 0.5 },         // argila fora da faixa do treino (10 a 60)
    { ruido_a: 0.1, argila: null, ruido_b: 5, ruido_c: 0.5 },       // sem a preditora: não há estimativa
  ];
  const est = P.estimar(res, novas);
  assert.equal(est.length, 3);
  perto(est[0].previsto, 4.5 + 0.03 * 35, 0.15, "estimativa");
  perto(est[0].superior - est[0].previsto, res.intervalo.meia_largura, 1e-12, "meia largura");
  perto(est[0].previsto - est[0].inferior, res.intervalo.meia_largura, 1e-12, "meia largura");
  assert.deepEqual(est[0].fora_da_faixa, []);
  assert.deepEqual(est[1].fora_da_faixa, ["argila"]);
  assert.equal(est[2].previsto, null);
  assert.deepEqual(est[2].faltam, ["argila"]);
  assert.equal(est[0].modelo, res.melhor.modelo);
  // sem modelo recomendado não há estimativa
  const recusa = P.analisar(linhas.slice(0, 12), "lab_ph", D.colunas);
  assert.throws(() => P.estimar(recusa, novas), /sem modelo/);
});

test("8.5 talhões: a validação aleatória acerta e a espacial desmente; o relatório diz isso (caso de aceite 5)", () => {
  const O = FX.otimismo, linhas = linhasDe(O, "lab_ph");
  const res = P.analisar(linhas, "lab_ph", O.colunas, { semente: 8 });
  assert.equal(res.n, 120);
  assert.equal(res.bloco.lado_km, O.lado.lado_km);
  assert.equal(res.validacao.espacial.dobras, O.dobras);
  const esp = res.validacao.espacial.modelos.floresta, ale = res.validacao.aleatoria.modelos.floresta;
  // o scikit-learn vê a mesma coisa nos mesmos dados (R² aleatório de 0,90 e espacial de −0,71)
  assert.ok(O.sklearn.r2_aleatoria > 0.8 && O.sklearn.r2_espacial < 0);
  assert.ok(ale.r2 > 0.7, "R² aleatório " + ale.r2);
  assert.ok(esp.r2 < 0.1, "R² espacial " + esp.r2);
  assert.equal(res.otimismo.alerta, true);
  assert.ok(res.otimismo.diferenca_pct > 30);
  assert.equal(res.situacao, "sem_ganho");
  assert.equal(res.melhor, null);
  const texto = P.relatar(res).join(" ");
  assert.match(texto, /validação aleatória/);
  assert.match(texto, /vizinhas/);
  assert.match(texto, /nenhum.*recomendado/i);
});

test("8.5 linhas sem coordenada ficam fora da análise quando sobram 30 com coordenada, e isso é dito", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph");
  for (const i of [0, 10, 20]) linhas[i] = Object.assign({}, linhas[i], { latitude: null });
  const res = P.analisar(linhas, "lab_ph", D.colunas, { semente: 4, arvores: 40 });
  assert.equal(res.n, 87);
  assert.equal(res.preparo.sem_coordenada, 3);
  assert.equal(res.validacao.espacial.disponivel, true);
  assert.match(P.relatar(res).join(" "), /3 amostras sem coordenada/);
});

test("8.5 com menos de 30 amostras com coordenada, nenhuma sai: a validação espacial é que fica indisponível", () => {
  const D = FX.dependencia, linhas = linhasDe(D, "lab_ph").map((l, i) => (i < 20 ? l : Object.assign({}, l, { longitude: "" })));
  const res = P.analisar(linhas, "lab_ph", D.colunas, { semente: 4, arvores: 40 });
  assert.equal(res.n, 90);
  assert.equal(res.preparo.sem_coordenada, 0);
  assert.equal(res.validacao.espacial.disponivel, false);
  assert.equal(res.validacao.espacial.motivo, "sem_coordenadas");
  assert.equal(res.melhor.validacao, "aleatoria");
});

test("8. resumo para guardar no banco: sem o modelo treinado e sem os resíduos", () => {
  const D = FX.dependencia, res = P.analisar(linhasDe(D, "lab_ph"), "lab_ph", D.colunas, { semente: 4, arvores: 40 });
  const r = P.resumir(res);
  assert.equal(r.modelo, undefined);
  assert.equal(r.validacao.espacial.residuos, undefined);
  assert.equal(r.validacao.espacial.modelos.ridge.rmse, res.validacao.espacial.modelos.ridge.rmse);
  assert.ok(JSON.stringify(r).length < 6000, "o resumo é pequeno: " + JSON.stringify(r).length);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r, "o resumo sobrevive ao JSON");
  assert.equal(r.semente, 4);
  assert.equal(r.arvores, 40);
});
