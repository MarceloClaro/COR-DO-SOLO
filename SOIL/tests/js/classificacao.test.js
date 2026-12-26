/* Classificação medida em perfis reais (docs/CLASSIFICACAO_ESPEC.md). A conta das frequências é refeita aqui por um
 * terceiro caminho (produto de potências, direto do JSON), sem usar nenhuma função do motor. O modelo treinado, que
 * entra depois dela, é conferido em modelo_solos.test.js. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { iniciar, imagemFicha } = require("./_iniciar");

const { D, motor } = iniciar();
const R = D.referencia;
const perto = (a, b, tol = 1e-9, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≉ ${b}`);
const soma = (xs) => xs.reduce((s, x) => s + x, 0);
const prob = (r, cods) => soma(r.classes.filter((c) => cods.includes(c.codigo)).map((c) => c.prob));
const opcoes = (img, extra) => Object.assign({ larg: img.larg, alt: img.alt, canais: 4, lat: -15.8, lon: -47.9, umidade: "umido", simulacoes: 0 }, extra);

/* A conta da especificação, escrita de novo. */
function refeita({ cor, H = "B", sigma, lat = null, lon = null, bioma = null, niveis = {}, mosqueado = false }) {
  const K = R.classes.length, N = soma(R.n[H]), par = R.parametros;
  const peso = (nome) => {
    const w = R.pesos[H][nome], s = R.sigmas;
    let i = 0;
    while (i < s.length - 2 && sigma > s[i + 1]) i++;
    return w[i] + (w[i + 1] - w[i]) * (Math.min(sigma, s[s.length - 1]) - s[i]) / (s[i + 1] - s[i]);
  };
  const porClasse = Array(K).fill(0);
  let geral = 0;
  for (const [h, v, c, ...pares] of R.cores[H]) {
    const p = Math.min(1, Math.min(c, cor.c) / par.croma_matiz);
    const nucleo = Math.exp(-0.5 * (((p * (cor.h - h)) / par.sigma_cor.h) ** 2 + ((cor.v - v) / par.sigma_cor.v) ** 2 + ((cor.c - c) / par.sigma_cor.c) ** 2));
    for (let i = 0; i < pares.length; i += 2) { porClasse[pares[i]] += nucleo * pares[i + 1]; geral += nucleo * pares[i + 1]; }
  }
  geral = geral / N + 1e-9;
  const lcor = porClasse.map((x, k) => (x + par.suavizacao_cor * geral) / (R.n[H][k] + par.suavizacao_cor));
  const nB = R.n.B, pais = nB.map((n) => (n + 1) / (soma(nB) + K));
  const doBioma = bioma ? R.biomas[bioma].map((n, k) => (n + par.suavizacao_bioma * pais[k]) / (soma(R.biomas[bioma]) + par.suavizacao_bioma)) : pais;
  let lugar = doBioma;
  if (lat !== null) {
    const perto_ = Array(K).fill(0);
    for (const [y, x, ...pares] of R.celulas) {
      const d2 = (lat - y - 0.5) ** 2 + ((lon - x - 0.5) * Math.cos(lat * Math.PI / 180)) ** 2;
      const w = Math.exp(-0.5 * d2 / par.raio_graus ** 2);
      for (let i = 0; i < pares.length; i += 2) perto_[pares[i]] += w * pares[i + 1];
    }
    lugar = perto_.map((x, k) => (x + par.suavizacao_local * doBioma[k]) / (soma(perto_) + par.suavizacao_local));
  }
  const usadas = Object.entries(niveis).concat(mosqueado ? [["mosqueado", 1]] : []);
  const pontos = lcor.map((l, k) => {
    let p = l ** peso("cor") * lugar[k] ** peso("local");
    for (const [e, j] of usadas) {
      const t = R.contagens[e === "textura" && H === "A" ? "textura_a" : e], total = t.map((li) => li[j]);
      const m = (soma(total) + 1) / (soma(t.map(soma)) + t[0].length);
      p *= ((t[k][j] + par.suavizacao * m) / (soma(t[k]) + par.suavizacao)) ** peso(e);
    }
    return p;
  });
  return pontos.map((p) => p / soma(pontos));
}

test("a pontuação do app repete a conta da especificação por outro caminho", () => {
  const casos = [
    { cor: { h: 2.5, v: 3, c: 6 }, sigma: 4, lat: -15.8, lon: -47.9, bioma: "Cerrado", niveis: {} },
    { cor: { h: 10, v: 6.4, c: 3.2 }, sigma: 5, lat: -5.18, lon: -40.68, bioma: "Caatinga", niveis: { textura: 0, relevo: 0 } },
    { cor: { h: 7.1, v: 4.4, c: 1.3 }, sigma: 8.1, lat: -29.9, lon: -53.2, bioma: "Mata Atlântica", niveis: { textura: 2, gradiente: 3, drenagem: 2 }, mosqueado: true },
    { cor: { h: 5, v: 3, c: 3 }, H: "A", sigma: 2.35, lat: -3.1, lon: -60, bioma: "Amazônia", niveis: { textura: 3, estrutura: 1 } },
    { cor: { h: 5, v: 4, c: 6 }, sigma: 12, niveis: { profundidade: 0, cerosidade: 2 } },
    { cor: { h: 2.5, v: 4, c: 6 }, sigma: 0, bioma: "Pampa", niveis: { textura: 1, gradiente: 4, profundidade: 2, drenagem: 1, estrutura: 2, cerosidade: 2, relevo: 2 } },
  ];
  for (const c of casos) {
    const nivel = (e) => (c.niveis[e] === undefined ? null : R.niveis[e][c.niveis[e]]);
    const razao = { 3: 2, 4: 3 }[c.niveis.gradiente] || null;
    const ctx = motor.contexto({ horizonte: c.H || "B", sigma: c.sigma, lat: c.lat, lon: c.lon, bioma: c.bioma, mosqueado: !!c.mosqueado, gradiente: razao,
      textura: nivel("textura"), profundidade_solo: nivel("profundidade"), drenagem: nivel("drenagem"), estrutura: nivel("estrutura"),
      cerosidade: nivel("cerosidade"), relevo: nivel("relevo") });
    const pr = motor.probabilidades(ctx, [[1, Object.assign({ gley: false }, c.cor)]]), q = refeita(c);
    assert.equal(pr.p.length, R.classes.length);
    perto(soma(pr.p), 1, 1e-12);
    perto(soma(pr.frequencias), 1, 1e-12);
    pr.frequencias.forEach((x, k) => perto(x, q[k], 1e-12, R.classes[k]));
  }
});

test("cor de ficha gley usa a posição dos cinzas do levantamento, e vários grupos somam pela área", () => {
  const ctx = motor.contexto({ horizonte: "B", sigma: 4 });
  const gley = motor.probabilidades(ctx, [[1, { gley: true, notacao: "N5", h: 9, v: 5, c: 1.7 }]]).cor;
  const cinza = motor.probabilidades(ctx, [[1, { gley: false, h: 12.5, v: 5, c: 0 }]]).cor;
  gley.forEach((x, k) => perto(x, cinza[k], 1e-15));
  const verde = motor.probabilidades(ctx, [[1, { gley: true, notacao: "5GY 5/1", h: 9, v: 5, c: 1.7 }]]).cor;
  const pagina = motor.probabilidades(ctx, [[1, { gley: false, h: 20, v: 5, c: 1 }]]).cor;
  verde.forEach((x, k) => perto(x, pagina[k], 1e-15));
  const mistura = motor.probabilidades(ctx, [[0.7, { h: 2.5, v: 3, c: 6 }], [0.3, { h: 12.5, v: 5, c: 0 }]]).cor;
  const verm = motor.probabilidades(ctx, [[1, { h: 2.5, v: 3, c: 6 }]]).cor;
  mistura.forEach((x, k) => perto(x, 0.7 * verm[k] + 0.3 * cinza[k], 1e-15));
});

test("as probabilidades das classes mais fora_lista somam 1, e as ordens somam as classes", () => {
  const img = imagemFicha(D, "5YR 4/6");
  for (const extra of [{}, { textura: "media" }, { lat: null, lon: null }, { horizonte: "A" }, { drenagem: "ma", estrutura: "macica", umidade: "seco" }]) {
    const r = motor.analisarPixels(img.rgb, opcoes(img, extra));
    assert.equal(r.classes.length, 22);
    perto(soma(r.classes.map((c) => c.prob)) + r.fora_lista, 1, 1e-12);
    assert.ok(r.classes.every((c, i) => c.prob >= 0 && (i === 0 || c.prob <= r.classes[i - 1].prob)));
    perto(soma(r.ordens.map((o) => o.prob)) + r.fora_lista, 1, 1e-12);
    for (const o of r.ordens) perto(o.prob, soma(r.classes.filter((c) => D.classes[c.codigo].ordem === o.ordem).map((c) => c.prob)), 1e-12);
    // o memorial traz os fatores e os pesos: o produto das potências devolve as frequências, e com o modelo, as chances
    const pontos = r.conta.classes.map((cod) => r.conta.fatores.reduce((p, f) => p * f.valores[cod] ** f.peso, 1)), total = soma(pontos), m = r.conta.modelo;
    r.conta.classes.forEach((cod, i) => {
      const final = cod === "outras" ? r.fora_lista : r.classes.find((c) => c.codigo === cod).prob, f = pontos[i] / total;
      perto(f, m.frequencias[cod], 1e-9, cod);
      perto(m.chance[cod] === null ? f : m.constante * Math.sqrt(f * m.chance[cod]), final, 1e-9, cod);
    });
    const sem = motor.analisarPixels(img.rgb, opcoes(img, Object.assign({ modelo: false }, extra)));
    assert.equal(sem.conta.modelo, null);
    sem.classes.forEach((c) => perto(c.prob, m.frequencias[c.codigo], 1e-12, c.codigo));
  }
});

test("evidência igual em todas as classes não muda o resultado; evidência ausente não entra", () => {
  const guardadas = JSON.parse(JSON.stringify(R.contagens.relevo));
  const base = { horizonte: "B", sigma: 4, lat: -15.8, lon: -47.9, bioma: "Cerrado" }, g = [[1, { h: 5, v: 4, c: 6 }]];
  const sem = motor.probabilidades(motor.contexto(base), g);
  try {
    R.contagens.relevo = guardadas.map(() => [40, 40, 40, 40, 40]);
    motor.iniciar(D);
    motor.probabilidades(motor.contexto(Object.assign({ relevo: "ondulado" }, base)), g).frequencias.forEach((x, k) => perto(x, sem.frequencias[k], 1e-12));
  } finally { R.contagens.relevo = guardadas; motor.iniciar(D); }
  motor.probabilidades(motor.contexto(Object.assign({ relevo: "inexistente", drenagem: "" }, base)), g).p.forEach((x, k) => perto(x, sem.p[k], 0));
});

test("casos típicos: a classe esperada sai na frente e o motivo mostra a razão medida", () => {
  const casos = [
    ["2.5YR 3/6", { textura: "argilosa", lat: -17.8, lon: -51 }, "LV"],
    ["10YR 5/6", { textura: "argilosa", lat: -3.1, lon: -60 }, "LA"],
    ["10YR 7/3", { textura: "arenosa", lat: -12, lon: -45.5 }, "RQ"],
    ["5GY 5/1", { drenagem: "ma", relevo: "plano", lat: -15.8, lon: -47.9 }, "GX"],
    ["10YR 4/3", { profundidade_solo: "ate_50", relevo: "forte_ondulado", lat: -5.18, lon: -40.68 }, "RL"],
  ];
  for (const [ficha, extra, esperada] of casos) {
    const img = imagemFicha(D, ficha), r = motor.analisarPixels(img.rgb, opcoes(img, extra));
    assert.equal(r.classes[0].codigo, esperada, ficha + " " + r.classes.slice(0, 3).map((c) => c.codigo + c.prob.toFixed(2)));
    assert.match(r.classes[0].motivos.join(" "), /vezes mais comum nesta classe/);
    assert.match(r.classes[0].motivos.join(" "), /Critério do SiBCS/);
  }
});

test("cor cinza-esverdeada, mal drenado e plano: Gleissolo na frente em quase todo o país, com e sem o modelo treinado", () => {
  // um ponto por grau; onde ele não é o primeiro, a classe da frente é a que foi descrita ali (Planossolos no Semiárido,
  // Organossolos e Gleissolos Melânicos no Sul)
  const gx = R.classes.indexOf("GX"), cor = { gley: true, notacao: "5GY 5/1", h: 0, v: 5, c: 1 };
  for (const modelo of [true, false]) {
    let n = 0, primeiro = 0, entreTres = 0;
    for (let lat = -33; lat <= 4; lat++) for (let lon = -73; lon <= -35; lon++) {
      const bioma = motor.detectarBioma(lat, lon).nome;
      if (!bioma) continue;
      const p = motor.probabilidades(motor.contexto({ horizonte: "B", sigma: 7.5, lat, lon, bioma, drenagem: "ma", relevo: "plano", modelo }), [[1, cor]]).p;
      const antes = p.filter((x) => x > p[gx]).length;
      n++; primeiro += antes === 0; entreTres += antes < 3;
    }
    assert.ok(n > 700, "pontos " + n);
    assert.ok(primeiro / n > 0.85 && entreTres / n > 0.92, `modelo ${modelo}: ${primeiro} em primeiro e ${entreTres} entre os três, de ${n}`);
  }
});

test("confiança pela probabilidade medida: baixa < 0,45, moderada < 0,70, alta a partir daí", () => {
  const img = imagemFicha(D, "10YR 7/3");
  const vistos = {};
  for (const extra of [{}, { textura: "arenosa" }, { textura: "arenosa", lat: -12, lon: -45.5, profundidade_solo: "mais_de_100", drenagem: "boa", estrutura: "graos_soltos", cerosidade: "nao", relevo: "plano" }]) {
    const r = motor.analisarPixels(img.rgb, opcoes(img, extra)), p = r.classes[0].prob;
    assert.equal(r.confianca, p >= 0.7 ? "alta" : p >= 0.45 ? "moderada" : "baixa");
    vistos[r.confianca] = 1;
  }
  assert.ok(vistos.baixa && vistos.alta, JSON.stringify(vistos));
});

test("desempenho medido: lê a tabela, interpola o erro de cor e aponta a pergunta que mais ajuda", () => {
  const img = imagemFicha(D, "5YR 4/6"), t = R.desempenho.B;
  const papel = [230, 222, 205];
  const d = motor.analisarPixels(img.rgb, opcoes(img, { ref_branco: papel })).desempenho;       // úmida com papel: erro 4,0
  assert.equal(d.n, t.completos);
  perto(d.top1, t.com_local[1][0][0] / 1000); perto(d.top3, t.com_local[1][0][1] / 1000); perto(d.ordem, t.com_local[1][0][2] / 1000);
  perto(d.corte, t.com_local[1][0][3] / 1000);
  assert.deepEqual(d.evidencias, []);
  assert.equal(d.proximas.length, 7);
  const melhor = Math.max(...R.evidencias.map((_, i) => t.com_local[1][1 << i][0]));
  perto(d.proximas[0].top1, melhor / 1000);
  assert.ok(d.proximas.every((x, i) => i === 0 || x.top1 <= d.proximas[i - 1].top1));
  const seca = motor.analisarPixels(img.rgb, opcoes(img, { ref_branco: papel, umidade: "seco", textura: "media" }));
  perto(seca.erro_cor.camera, 4); perto(seca.erro_cor.conversao, 3); perto(seca.erro_cor.total, 5);
  const bits = 1 << R.evidencias.indexOf("textura"), f = (5 - 4) / 1.5;
  perto(seca.desempenho.top1, (t.com_local[1][bits][0] + f * (t.com_local[2][bits][0] - t.com_local[1][bits][0])) / 1000);
  perto(seca.desempenho.corte, Math.min(t.com_local[1][bits][3], t.com_local[2][bits][3]) / 1000);
  assert.deepEqual(seca.desempenho.evidencias, ["textura"]);
  const semLugar = motor.analisarPixels(img.rgb, opcoes(img, { lat: null, lon: null }));
  perto(semLugar.erro_cor.total, 7.5);
  perto(semLugar.desempenho.top1, t.sem_local[3][0][0] / 1000);
  const a = motor.analisarPixels(img.rgb, opcoes(img, { horizonte: "A", ref_branco: papel })).desempenho;
  perto(a.top1, R.desempenho.A.com_local[1][0][0] / 1000);
  assert.equal(a.n, R.desempenho.A.completos);
});

test("conjunto de 90%: classes a partir do corte medido, sem prometer certeza", () => {
  const img = imagemFicha(D, "5YR 4/6");
  const r = motor.analisarPixels(img.rgb, opcoes(img, { textura: "media" })), c = r.conjunto;
  assert.equal(c.tipo, "perfis");
  perto(c.cobertura_alvo, 0.9);
  assert.deepEqual(c.classes, r.classes.filter((x) => x.prob >= r.desempenho.corte).map((x) => x.codigo));
  assert.equal(c.classes[0], r.classes[0].codigo);
  assert.equal(c.outras, r.fora_lista >= r.desempenho.corte);
  assert.ok(c.abster && /não bastam para apontar uma classe/.test(c.texto) && /informe/.test(c.texto));
  const todas = [c, ...["10YR 7/3", "2.5YR 3/6"].map((n) => {
    const i = imagemFicha(D, n);
    return motor.analisarPixels(i.rgb, opcoes(i, { textura: "arenosa", lat: -12, lon: -45.5, estrutura: "graos_soltos", profundidade_solo: "mais_de_100", drenagem: "boa", relevo: "plano" })).conjunto;
  })];
  for (const x of todas) assert.doesNotMatch(x.texto, /\bfirme|definitiv|garant|reúne\(m\)|Monte Carlo/);
});

const LISTA = [["LV", 0.55], ["PV", 0.32], ["CX", 0.02], ["RQ", 0.01]].map(([codigo, prob_]) => ({ codigo, prob: prob_ }));
const SEM = { alfa: 0.1, qhat: null, n_calibracao: 0 };
const medida = (corte, extra) => Object.assign({ corte, n: 3021, proximas: [{ evidencia: "estrutura", top1: 0.4 }] }, extra);

test("conjunto pelo corte: uma classe, mesma ordem, duas possíveis, lista longa e classe fora da lista", () => {
  let c = motor.conjuntoPredicao(LISTA, medida(0.4), SEM, 0.1);
  assert.deepEqual(c.classes, ["LV"]); assert.equal(c.abster, false); assert.match(c.texto, /confirme no campo/i);
  c = motor.conjuntoPredicao([{ codigo: "LV", prob: 0.5 }, { codigo: "LVA", prob: 0.3 }, { codigo: "LA", prob: 0.1 }], medida(0.05), SEM, 0.02);
  assert.equal(c.ordem_comum, "Latossolos"); assert.equal(c.abster, false); assert.match(c.texto, /Todas são Latossolos/);
  c = motor.conjuntoPredicao(LISTA, medida(0.1), SEM, 0.05);
  assert.deepEqual(c.classes, ["LV", "PV"]); assert.equal(c.abster, false); assert.match(c.texto, /Duas classes possíveis/); assert.equal(c.outras, false);
  c = motor.conjuntoPredicao(LISTA, medida(0.02), SEM, 0.1);
  assert.deepEqual(c.classes, ["LV", "PV", "CX"]); assert.equal(c.abster, true); assert.match(c.texto, /estrutura do torrão/);
  assert.equal(c.outras, true); assert.match(c.texto, /classe que o app não traz/);
  assert.equal(motor.conjuntoPredicao(LISTA, null, SEM), null);
});

test("conjunto calibrado com as amostras confirmadas de quem usa o app", () => {
  const cal = { alfa: 0.1, qhat: 0.7, n_calibracao: 120 };
  const c = motor.conjuntoPredicao(LISTA, medida(0.02), cal, 0.1);
  assert.equal(c.tipo, "conformal"); perto(c.cobertura_alvo, 0.9);
  assert.deepEqual(c.classes, ["LV", "PV"]); assert.equal(c.abster, false); assert.match(c.texto, /n = 120/);
  const tudo = motor.conjuntoPredicao(LISTA, null, Object.assign({}, cal, { qhat: 1 }));
  assert.deepEqual(tudo.classes, ["LV", "PV", "CX", "RQ"]); assert.equal(tudo.abster, true);
  const vazio = motor.conjuntoPredicao(LISTA, null, Object.assign({}, cal, { qhat: 0.2 }));
  assert.deepEqual(vazio.classes, []); assert.equal(vazio.abster, true); assert.match(vazio.motivo, /atípica/);
});

test("composição e química: faixa medida da mistura das classes, na textura informada", () => {
  const img = imagemFicha(D, "2.5YR 3/6"), limites = { arenosa: [0, 15], media: [15, 35], argilosa: [35, 60], muito_argilosa: [60, 100] };
  for (const textura of [null, ...Object.keys(limites)]) for (const horizonte of ["A", "B"]) {
    const r = motor.analisarPixels(img.rgb, opcoes(img, { textura, horizonte })), c = r.composicao;
    for (const v of ["argila", "silte", "areia", "mo"]) assert.ok(c[v].min <= c[v].est && c[v].est <= c[v].max, `${textura} ${v} ${JSON.stringify(c[v])}`);
    perto(c.argila.est + c.silte.est + c.areia.est, 100, 1e-9);
    if (textura) assert.ok(c.argila.min >= limites[textura][0] - 1e-9 && c.argila.max <= limites[textura][1] + 1e-9, textura + JSON.stringify(c.argila));
    for (const v of ["ph", "ctc_t", "v_pct", "m_pct"]) assert.ok(r.quimica[v].min <= r.quimica[v].est && r.quimica[v].est <= r.quimica[v].max, v);
    assert.ok(r.quimica.v_pct.max <= 100 && r.quimica.m_pct.min >= 0);
  }
  // com uma classe só na mistura, os quantis voltam iguais aos da tabela
  const q = R.faixas.quimica.LV.v_pct.q, i = (u) => R.quantis.indexOf(u);
  perto(motor.quantilDaMistura([1], [q], 0.1), q[i(0.1)], 1e-6); perto(motor.quantilDaMistura([1], [q], 0.5), q[i(0.5)], 1e-6);
  perto(motor.quantilDaMistura([0.3, 0.7], [q, q], 0.9), q[i(0.9)], 1e-6);
});

test("culturas: aptidão ponderada pelas classes, com a chance e a chance de cada motivo", () => {
  const img = imagemFicha(D, "5YR 4/6");
  const base = motor.analisarPixels(img.rgb, opcoes(img, {})), mal = motor.analisarPixels(img.rgb, opcoes(img, { drenagem: "ma" }));
  const c = (r, nome) => r.culturas.find((x) => x.nome === nome);
  assert.equal(base.culturas.length, Object.keys(D.culturas).length);
  for (const x of base.culturas) {
    assert.ok(x.chance >= 0 && x.chance <= 1 + 1e-12, x.nome);
    assert.ok(["Inapta", "Baixa", "Média", "Alta"].includes(x.final));
    assert.equal(x.chance >= 0.5, ["Média", "Alta"].includes(x.final) || x.chance === 0.5, `${x.nome} ${x.chance} ${x.final}`);
  }
  assert.ok(base.culturas.every((x, i) => i === 0 || x.nota <= base.culturas[i - 1].nota));
  assert.ok(c(mal, "Soja").chance < c(base, "Soja").chance);
  assert.ok(c(mal, "Arroz irrigado").chance > c(base, "Arroz irrigado").chance);
  assert.ok(c(mal, "Soja").motivos.includes("solo mal drenado: exige drenagem"));    // observado: certeza, sem "chance"
  assert.ok(base.culturas.some((x) => x.motivos.some((m) => /\(chance de \d+%\)$/.test(m))));
  const raso = motor.analisarPixels(img.rgb, opcoes(img, { profundidade_solo: "ate_50" }));
  assert.ok(c(raso, "Café").motivos.includes("solo raso limita as raízes"));
});

test("Monte Carlo: erro da câmera e da conversão, com o ΔE simulado perto do teórico", () => {
  const img = imagemFicha(D, "5YR 4/6"), op = opcoes(img, { simulacoes: 800, ref_branco: [235, 235, 235], luz: "interior" });
  const r = motor.analisarPixels(img.rgb, op), i = r.incerteza;
  assert.equal(i.n, 800); perto(i.sigma_lab, 4); assert.equal(i.conversao, false);
  const teorico = 4 * Math.sqrt(8 / Math.PI), ep = 4 * 0.6734 / Math.sqrt(800);
  assert.ok(Math.abs(i.delta_e_medio - teorico) < 4 * ep, `${i.delta_e_medio} ≉ ${teorico}`);
  perto(soma(i.frequencia.map((f) => f.freq)), 1, 1e-9);
  assert.ok(i.frequencia.every((f) => D.classes[f.codigo]));
  const s = motor.analisarPixels(img.rgb, Object.assign({}, op, { umidade: "seco" })).incerteza;
  assert.equal(s.conversao, true);
  assert.ok(s.munsell_umida.v[1] - s.munsell_umida.v[0] > 0.6 * (i.munsell_umida.v[1] - i.munsell_umida.v[0]));
  assert.ok(s.munsell_umida.c[0] >= 0 && s.munsell_umida.h[0] >= 0 && s.munsell_umida.h[1] <= 15);
});

test("seco → úmido pela regressão medida: nunca clareia, nunca escurece ao secar, matiz igual", () => {
  const u = R.umidade;
  for (const f of D.fichas.filter((x) => x.pg !== "GLEY")) for (const textura of [null, ...motor.TEXTURAS]) {
    const m = { notacao: f.n, h: f.h, v: f.v, c: f.c, gley: false };
    const um = motor.converterUmidade(m, "umido", textura), se = motor.converterUmidade(m, "seco", textura);
    assert.ok(um.v <= f.v && se.v >= f.v && um.c >= 0 && se.c >= 0, f.n);
    assert.equal(um.h, f.h); assert.equal(se.h, f.h);
    const w = u.umido[textura ? "com_textura" : "sem_textura"], a = textura ? w.v[motor.TEXTURAS.indexOf(textura)] : w.v[0], n = w.v.length;
    perto(um.v, Math.min(Math.max(a + w.v[n - 2] * f.v + w.v[n - 1] * f.c, 1.5), f.v), 1e-12);
  }
  const g = motor.converterUmidade({ notacao: "N5", h: 9, v: 5, c: 1.2, gley: true }, "umido", null);
  assert.equal(g.c, 1.2); assert.equal(g.notacao.charAt(0), "N");
});

test("folha branca com cor conhecida: o ganho leva a folha à cor dela, e não ao cinza neutro", () => {
  const F = D.calibracao.folha;
  for (const [luz, alvo] of [["ar_livre", [0.828, 0.846, 1.018]], ["interior", [0.865, 0.877, 0.908]]]) {
    motor.alvoFolha(luz).forEach((x, i) => perto(x, alvo[i], 6e-4, luz));
    for (const ref of [[230, 222, 205], [180, 190, 214], [150, 146, 138]]) {
      const g = motor.ganhosBranco(ref, luz), lin = ref.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      const livre = g.every((x) => x > D.calibracao.ganho.min && x < D.calibracao.ganho.max);
      assert.ok(livre, JSON.stringify(g));
      lin.forEach((x, i) => perto(x * g[i], motor.alvoFolha(luz)[i], 1e-12));
    }
    perto(motor.labParaRgb(F[luz].lab)[0], 255 * (alvo[0] <= 0.0031308 ? alvo[0] * 12.92 : 1.055 * alvo[0] ** (1 / 2.4) - 0.055), 0.2);
  }
  assert.deepEqual(motor.alvoFolha(undefined), motor.alvoFolha("ar_livre"));
  assert.deepEqual(motor.ganhosBranco([20, 20, 20], "ar_livre"), [5, 5, 5]);   // folha escura demais: o app a recusa antes
  // ida e volta sRGB → CIELAB → sRGB
  for (const f of D.fichas) motor.labParaRgb(motor.rgbParaLab(...f.rgb)).forEach((x, i) => perto(x, f.rgb[i], 1e-6, f.n));
});

test("a entrada registra a folha, a luz e o perfil do aparelho; perfil sem a folha na foto não entra", () => {
  const img = imagemFicha(D, "5YR 4/6");
  const perfil = { id: "p1", modelo: "reta", A: [[0.9, 0, 0], [0, 1.1, 0], [0, 0, 1]], b: [3, 0, -1], sigma: 3 };
  const com = motor.analisarPixels(img.rgb, opcoes(img, { ref_branco: [235, 235, 235], luz: "interior", perfil_cor: perfil }));
  const sem = motor.analisarPixels(img.rgb, opcoes(img, { ref_branco: [235, 235, 235], luz: "interior" }));
  assert.equal(com.entrada.luz, "interior"); assert.deepEqual(com.entrada.ref_branco, [235, 235, 235]);
  assert.equal(com.entrada.perfil_cor.id, "p1"); perto(com.erro_cor.total, 3);
  const media = (r) => [0, 1, 2].map((i) => soma(r.grupos.map((g) => g.prop * g.lab[i])));
  const [L, a, b] = media(sem), lab = media(com);              // a média da foto passa pela mesma correção
  perto(lab[0], 0.9 * L + 3, 1e-9); perto(lab[1], 1.1 * a, 1e-9); perto(lab[2], b - 1, 1e-9);
  com.grupos.forEach((g) => motor.rgbParaLab(...g.rgb).forEach((x, i) => perto(x, g.lab[i], 1e-6)));
  const fora = motor.analisarPixels(img.rgb, opcoes(img, { perfil_cor: perfil }));
  assert.equal(fora.entrada.perfil_cor, null); perto(fora.erro_cor.camera, 7.5); assert.equal(fora.entrada.luz, null);
  assert.ok(fora.alertas.some((x) => /calibração do aparelho/.test(x)));
  const otimista = motor.analisarPixels(img.rgb, opcoes(img, { ref_branco: [235, 235, 235], perfil_cor: Object.assign({}, perfil, { sigma: 0.4 }) }));
  perto(otimista.erro_cor.camera, 2.35);
});

test("vizinhança: perfis medidos perto do ponto, com contagem inteira", () => {
  const img = imagemFicha(D, "5YR 4/6"), v = motor.analisarPixels(img.rgb, opcoes(img, { lat: -5.18, lon: -40.68 })).vizinhanca;
  assert.ok(v.n > 0 && Number.isInteger(v.n) && v.raio_graus === 1.5);
  assert.equal(soma(v.classes.map((c) => c.n)), v.n);
  assert.ok(v.classes.every((c, i) => i === 0 || c.n <= v.classes[i - 1].n));
  assert.equal(motor.analisarPixels(img.rgb, opcoes(img, { lat: null, lon: null })).vizinhanca, null);
});

test("dados: as 22 classes, atributos na mediana medida e regra de matiz da edição vigente", () => {
  const cods = Object.keys(D.classes);
  assert.deepEqual(cods, R.classes.slice(0, -1));
  const mediana = (li) => { let a = 0; const t = soma(li); return li.findIndex((n) => (a += n) >= t / 2); };
  cods.forEach((c, i) => {
    const at = D.classes[c].atributos, q = R.faixas.quimica[c].v_pct.q;
    assert.equal(at.drenagem, R.niveis.drenagem[mediana(R.contagens.drenagem[i])], c);
    assert.equal(at.profundidade, ["raso", "medio", "profundo"][mediana(R.contagens.profundidade[i])], c);
    assert.equal(at.textura, R.niveis.textura[mediana(R.contagens.textura_a[i])], c);
    assert.equal(at.fertilidade, q[4] < 50 ? "baixa" : q[3] >= 50 ? "alta" : "media", c);
    assert.ok(D.territorio.mineralogia.classes[c], "mineralogia " + c);
    for (const chave of ["nome", "ordem", "descricao", "criterio_cor", "manejo"]) assert.ok(D.classes[c][chave], c + " " + chave);
    assert.equal(R.ordens[c], D.classes[c].ordem);
  });
  assert.match(D.classes.LV.criterio_cor, /2,5YR ou mais vermelho/);
  assert.match(D.classes.LA.criterio_cor, /7,5YR ou mais amarelo/);
});
