/* Estatística e registro de pesquisa do app offline (porte de geomaker_solo/pesquisa.py). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { iniciar, imagemFicha } = require("./_iniciar");

const { D, motor, pesquisa: P } = iniciar();
const perto = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test("CIEDE2000 bate com os valores de referência de Sharma, Wu e Dalal (2005)", () => {
  const casos = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
    [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  ];
  for (const [a, b, esperado] of casos) {
    perto(P.deltaE2000(a, b), esperado);
    perto(P.deltaE2000(b, a), esperado);
  }
});

test("resposta de campo da planilha: vale o código ou o nome, sem diferenciar maiúsculas e acentos", () => {
  const casos = [
    ["drenagem", "Boa", "boa"], ["drenagem", " MÁ ", "ma"], ["profundidade_solo", "mais de 100 cm", "mais_de_100"], ["profundidade_solo", "50_a_100", "50_a_100"],
    ["estrutura", "Prismas ou colunas", "prismas"], ["cerosidade", "Brilho fraco", "fraca"], ["relevo", "forte ondulado", "forte_ondulado"], ["textura", "média", "media"],
    ["textura", "muito_argilosa", "muito_argilosa"], ["luz", "ao ar livre", "ar_livre"], ["luz", "interior", "interior"], ["drenagem", "", null], ["luz", undefined, null],
  ];
  for (const [coluna, texto, esperado] of casos) assert.equal(P.respostaDeCampo(coluna, texto), esperado, `${coluna}: ${texto}`);
  assert.throws(() => P.respostaDeCampo("drenagem", "ótima"), /drenagem: "ótima" não é uma das respostas \(boa, moderada, imperfeita, ma\)/);
});

test("CSV com registros de versões anteriores: as colunas novas ficam vazias", () => {
  const linhas = P.paraCSV([{ amostra: "antiga", classe_1: "LV" }]).trim().split("\r\n");
  assert.equal(linhas[0], P.CAMPOS.join(","));
  assert.equal(linhas[1].split(",").length, P.CAMPOS.length);
  assert.doesNotMatch(linhas[1], /undefined|null|NaN/);
});

test("intervalo de Wilson e kappa de Cohen", () => {
  const [lo, hi] = P.wilson(5, 10);
  perto(lo, 0.2366, 1e-3);
  perto(hi, 0.7634, 1e-3);
  assert.deepEqual(P.wilson(0, 0), [null, null]);
  const [l1, h1] = P.wilson(100, 100);
  assert.ok(l1 > 0.96 && h1 > 0.9999999 && h1 <= 1);
  perto(P.kappaCohen([..."AABB"], [..."AABB"]), 1);
  perto(P.kappaCohen([..."AABB"], [..."ABAB"]), 0);
  assert.equal(P.kappaCohen([], []), null);
});

test("lê notações Munsell digitadas no campo", () => {
  const m = P.lerMunsell("2,5yr 3/6");
  assert.deepEqual([m.h, m.v, m.c, m.notacao], [2.5, 3, 6, "2.5YR 3/6"]);
  assert.equal(P.lerMunsell("10R 4/6").h, 0);
  assert.equal(P.lerMunsell("5Y 6/3").h, 15);
  const n = P.lerMunsell("N 5/");
  assert.equal(n.h, null);
  assert.equal(n.v, 5);
  assert.equal(P.lerMunsell(""), null);
  assert.equal(P.lerMunsell(null), null);
  assert.throws(() => P.lerMunsell("abc"), /não reconhecida/);
  assert.equal(P.matizNumerico("5YR"), 5);
  assert.equal(P.matizNumerico("GLEY1"), null);
});

test("SHA-256 da foto", () => {
  const b = (s) => new TextEncoder().encode(s);
  assert.equal(P.sha256(b("")), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(P.sha256(b("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const longo = new Uint8Array(1000).map((_, i) => i % 251);
  assert.equal(P.sha256(longo).length, 64);
  assert.notEqual(P.sha256(longo), P.sha256(longo.slice(1)));
});

test("planilha de metadados aceita vírgula, ponto e vírgula, tabulação, BOM e decimal com vírgula", () => {
  const a = P.linhasCSV("﻿arquivo;amostra;lat;lon\r\nP1.jpg;P-1;-15,78;-47,93\r\n\r\nP2.jpg;\"P;2\";;\r\n");
  assert.deepEqual(a, [{ arquivo: "P1.jpg", amostra: "P-1", lat: "-15,78", lon: "-47,93" },
    { arquivo: "P2.jpg", amostra: "P;2", lat: "", lon: "" }]);
  const b = P.linhasCSV("arquivo,classe_ref\nx.png,LV\n");
  assert.deepEqual(b, [{ arquivo: "x.png", classe_ref: "LV" }]);
  const c = P.linhasCSV("arquivo\tlat\nx.png\t-3.1\n");
  assert.deepEqual(c, [{ arquivo: "x.png", lat: "-3.1" }]);
  assert.equal(P.numero("-15,78"), -15.78);
  assert.equal(P.numero(" "), null);
});

function analisar(notacao, op) {
  const img = imagemFicha(D, notacao);
  return motor.analisarPixels(img.rgb, Object.assign({ larg: img.larg, alt: img.alt, canais: 4 }, op));
}

test("registro de pesquisa tem as mesmas colunas do app Streamlit, CSV e GeoJSON", () => {
  const res = analisar("2.5YR 3/6", { lat: -15.78, lon: -47.93, umidade: "umido", textura: "argilosa", horizonte: "B", profundidade_cm: 80 });
  const r = P.registro(res, { amostra: "P1", arquivo: "p1.png", sha256: "ab".repeat(32), data_hora_utc: "2026-12-11T10:00:00+00:00",
    precisao_gps_m: 6, extra: { classe_ref: "LV", observacao: "barranco, 80 cm" } });
  assert.deepEqual(Object.keys(r).slice(0, P.CAMPOS.length), P.CAMPOS);
  assert.equal(r.classe_1, res.classes[0].codigo);
  assert.equal(r.horizonte, "B");
  assert.equal(r.precisao_gps_m, 6);
  assert.equal(r.classe_ref, "LV");
  assert.ok(r.estabilidade > 0 && r.estabilidade <= 1);
  assert.ok(r.n_simulacoes === 100);
  const r2 = P.registro(analisar("10YR 5/4", { umidade: "seco", simulacoes: 0 }), { amostra: "P2" });
  assert.equal(r2.estabilidade, null);
  assert.equal(r2.latitude, null);

  const csv = P.paraCSV([r, r2]).split("\r\n");
  const cab = csv[0].split(",");
  assert.deepEqual(cab.slice(0, P.CAMPOS.length), P.CAMPOS);
  assert.ok(cab.includes("classe_ref") && cab.includes("observacao"));
  assert.equal(csv.length, 4, "cabeçalho, 2 linhas e a quebra final");
  assert.ok(csv[1].includes('"barranco, 80 cm"'), "campo com vírgula vai entre aspas");
  const gj = P.paraGeoJSON([r, r2]);
  assert.equal(gj.type, "FeatureCollection");
  assert.equal(gj.features.length, 1, "só amostras com coordenadas");
  assert.deepEqual(gj.features[0].geometry.coordinates, [-47.93, -15.78]);
  assert.equal(gj.features[0].properties.latitude, undefined);
});

test("registro guarda as respostas de campo, a luz, o erro de cor e o acerto medido", () => {
  const res = analisar("2.5YR 4/6", { lat: -15.78, lon: -47.93, umidade: "seco", textura: "argilosa", horizonte: "B", drenagem: "boa",
    estrutura: "granular", relevo: "plano", profundidade_solo: "mais_de_100", ref_branco: [240, 238, 230], luz: "interior",
    perfil_cor: { id: "cel-1", A: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], b: [0, 0, 0], sigma: 2.6 } });
  const r = P.registro(res, {});
  assert.deepEqual([r.textura_origem, r.profundidade_solo, r.drenagem, r.estrutura, r.cerosidade, r.relevo, r.luz, r.perfil_cor],
    ["tato", "mais_de_100", "boa", "granular", null, "plano", "interior", "cel-1"]);
  perto(r.sigma_cor, Math.hypot(2.6, 3), 0.005);
  perto(r.prob_outras, res.fora_lista, 5e-5);
  assert.equal(r.ordem_1, res.ordens[0].ordem);
  perto(r.prob_ordem_1, res.ordens[0].prob, 5e-5);
  perto(r.acerto_medido, res.desempenho.top1, 5e-4);
});

test("entropia conta também a chance de ser uma classe fora da lista", () => {
  const res = analisar("10YR 5/4", { lat: -15.78, lon: -47.93, umidade: "umido", simulacoes: 0 }), ix = P.indices(res);
  const ps = res.classes.map((c) => c.prob).concat(res.fora_lista), h = -ps.reduce((s, p) => s + (p > 0 ? p * Math.log(p) : 0), 0);
  perto(ps.reduce((s, p) => s + p, 0), 1, 1e-9);
  assert.ok(res.fora_lista > 0);
  perto(ix.entropia, h / Math.log(23), 1e-12);
  perto(ix.classes_efetivas, Math.exp(h), 1e-9);
});

test("índices de rigor da classificação", () => {
  const res = analisar("2.5YR 3/6", { lat: -15.78, lon: -47.93, umidade: "umido", textura: "argilosa", simulacoes: 1000 });
  const ix = P.indices(res);
  assert.equal(ix.n_simulacoes, 1000);
  assert.ok(ix.ic95_estabilidade[0] <= ix.estabilidade && ix.estabilidade <= ix.ic95_estabilidade[1]);
  perto(ix.margem, res.classes[0].prob - res.classes[1].prob, 1e-12);
  assert.ok(ix.entropia >= 0 && ix.entropia <= 1);
  assert.ok(ix.classes_efetivas >= 1 && ix.classes_efetivas <= res.classes.length + 1);
  assert.ok(ix.delta_e2000_ficha >= 0 && ix.delta_e2000_ficha < 15);
  assert.ok(ix.pixels_validos > 0.9);
  assert.equal(ix.semente, 12345);
  assert.ok(Array.isArray(ix.frequencia) && ix.frequencia.length >= 1);
  // sem simulação, os índices de Monte Carlo ficam vazios mas o resto existe
  const sem = P.indices(analisar("2.5YR 3/6", { umidade: "umido", simulacoes: 0 }));
  assert.equal(sem.estabilidade, null);
  assert.deepEqual(sem.ic95_estabilidade, [null, null]);
  assert.ok(sem.entropia >= 0);
});

test("análise de sensibilidade tira ou troca uma informação por vez", () => {
  const img = imagemFicha(D, "2.5YR 3/6");
  const op = { larg: img.larg, alt: img.alt, canais: 4, lat: -15.78, lon: -47.93, umidade: "umido", textura: "argilosa", k: 4 };
  const base = motor.analisarPixels(img.rgb, Object.assign({}, op, { simulacoes: 0 }));
  const s = P.sensibilidade(img.rgb, op, base.classes[0].codigo);
  assert.deepEqual(s.cenarios.map((c) => c.cenario), ["Textura arenosa", "Textura média", "Textura argilosa", "Textura muito argilosa",
    "3 cores (k-means)", "4 cores (k-means)", "5 cores (k-means)", "Sem o modelo treinado", "Sem o lugar"]);
  const sem = s.cenarios.find((c) => c.cenario === "Sem o modelo treinado"), f = base.conta.modelo.frequencias;
  const melhor = Object.keys(D.classes).reduce((a, b) => (f[b] > f[a] ? b : a));
  assert.equal(sem.codigo, melhor);
  perto(sem.prob, f[melhor], 1e-12);
  s.cenarios.forEach((c) => { assert.ok(c.codigo && c.nome && c.prob > 0 && c.prob <= 1); assert.equal(typeof c.igual, "boolean"); });
  const arg = s.cenarios.find((c) => c.cenario === "Textura argilosa");
  assert.equal(arg.codigo, base.classes[0].codigo);
  assert.equal(arg.igual, true);
  perto(s.concordancia, s.cenarios.filter((c) => c.igual).length / s.cenarios.length, 1e-12);

  // sem lugar, sem folha, com a outra luz, sem a calibração e sem cada resposta de campo
  const cheio = Object.assign({}, op, { ref_branco: [240, 238, 230], luz: "ar_livre", drenagem: "ma", estrutura: "macica", argila_a: 20, argila_b: 45,
    perfil_cor: { id: "x", A: [[1, 0, 0], [0, 1.1, 0], [0, 0, 1]], b: [0, 0, 0], sigma: 3 } });
  const t = P.sensibilidade(img.rgb, cheio, "GX"), por = Object.fromEntries(t.cenarios.map((c) => [c.cenario, c]));
  assert.deepEqual(t.cenarios.slice(7).map((c) => c.cenario), ["Sem o modelo treinado", "Sem o lugar", "Sem a folha branca", "Folha em local fechado",
    "Sem a calibração do celular", "Sem a resposta de estrutura do torrão", "Sem a resposta de drenagem", "Sem a argila das duas camadas"]);
  assert.deepEqual([...new Set(t.cenarios.map((c) => c.grupo))], ["textura", "cores", "metodo", "lugar", "luz", "campo"]);
  const semDrenagem = motor.analisarPixels(img.rgb, Object.assign({}, cheio, { drenagem: null, simulacoes: 0 })).classes[0];
  perto(por["Sem a resposta de drenagem"].prob, semDrenagem.prob, 1e-12);
  const outraLuz = motor.analisarPixels(img.rgb, Object.assign({}, cheio, { luz: "interior", simulacoes: 0 })).classes[0];
  perto(por["Folha em local fechado"].prob, outraLuz.prob, 1e-12);
});

test("validação: acurácia, Wilson, kappa, matriz e métricas por classe", () => {
  const reg = (c1, c2, c3, ref, est) => ({ classe_1: c1, classe_2: c2, classe_3: c3, classe_ref: ref, estabilidade: est });
  const m = P.avaliar([reg("LV", "LA", "PV", "LV", 0.9), reg("LV", "PV", "LA", "lv", 0.8), reg("PV", "LV", "LA", "LV", 0.4),
    reg("RQ", "LA", "PV", "RQ", 1.0), { classe_1: "LV", classe_2: "LA", classe_3: "PV" }]);
  assert.equal(m.n_amostras, 5);
  const c = m.classificacao;
  assert.equal(c.n, 4);
  perto(c.acuracia_top1, 0.75);
  perto(c.acuracia_top3, 1);
  assert.deepEqual(c.rotulos, ["LV", "PV", "RQ"], "na ordem das classes do SiBCS");
  assert.equal(c.matriz.LV.PV, 1);
  assert.equal(c.matriz.LV.LV, 2);
  perto(c.por_classe.LV.revocacao, 2 / 3);
  perto(c.por_classe.LV.precisao, 1);
  perto(c.estabilidade_media_acertos, 0.9);
  perto(c.estabilidade_media_erros, 0.4);
  assert.ok(c.kappa > 0 && c.kappa < 1);
  const [lo, hi] = c.ic95_top1;
  assert.ok(lo < 0.75 && hi > 0.75);
  assert.equal(P.avaliar([]).classificacao, undefined);
});

test("validação da cor Munsell contra a carta, com ΔE2000 só no mesmo estado de umidade", () => {
  const res = analisar("2.5YR 3/6", { lat: -15.78, lon: -47.93, umidade: "umido", textura: "argilosa" });
  const r = P.registro(res, { amostra: "A", extra: { munsell_umida_ref: "2.5YR 3/6", munsell_seca_ref: "2.5YR 4/6" } });
  const m = P.avaliar([r, Object.assign({}, r, { amostra: "B", munsell_umida_ref: "5YR4-6" })]);
  assert.equal(m.cor.umida.n, 1);
  assert.equal(m.cor.umida.acerto_pagina_matiz, 1);
  assert.ok(m.cor.umida.delta_e2000_medio < 6);
  assert.equal(m.cor.seca.delta_e2000_medio, null, "foto úmida não tem ΔE da cor seca");
  assert.deepEqual(m.referencias_invalidas, [["B", "munsell_umida_ref", "5YR4-6"]]);
});

// ---------------------------------------------- rigor: distância taxonômica --
const reg = (ref, c1, p1, c2, p2, c3, p3) => ({ amostra: ref + c1, classe_ref: ref, classe_1: c1, prob_1: p1,
  classe_2: c2, prob_2: p2, classe_3: c3, prob_3: p3, estabilidade: 0.9 });
const LOTE_RIGOR = [
  reg("LV", "LV", 0.7, "LVA", 0.2, "PV", 0.05),
  reg("LV", "LVA", 0.5, "LV", 0.4, "PV", 0.05),
  reg("PV", "LV", 0.6, "PV", 0.3, "LVA", 0.05),
  reg("RQ", "RQ", 0.9, "LA", 0.05, "E", 0.03),
];

test("similaridade pela hierarquia do SiBCS e kappa ponderado", () => {
  assert.equal(P.similaridade("LV", "LV"), 1);
  assert.equal(P.similaridade("LV", "LA"), 0.5);
  assert.equal(P.similaridade("LV", "PV"), 0);
  assert.equal(P.similaridade("XX", "XX"), 1);
  assert.equal(P.similaridade("XX", "LV"), 0);
  const ref = [..."AABBC"], pred = [..."ABBBC"];
  perto(P.kappaPonderado(ref, pred, (a, b) => (a === b ? 1 : 0)), P.kappaCohen(ref, pred), 1e-12);
  assert.equal(P.kappaPonderado([], []), null);
});

test("métricas de rigor pedológico: ordem, ponderadas, Brier e calibração", () => {
  const c = P.avaliar(LOTE_RIGOR).classificacao;
  perto(c.acuracia_ordem, 0.75, 1e-12);
  perto(c.acuracia_ponderada, 0.625, 1e-12);
  perto(c.kappa_ponderado, 0.4, 1e-12);
  perto(c.brier, (0.135 + 0.615 + 0.855 + 0.0138) / 4, 1e-12);
  assert.equal(c.n_brier, 4);
  assert.deepEqual(c.calibracao.faixas.map((f) => f.n), [0, 0, 0, 0, 0, 1, 1, 1, 0, 1]);
  assert.deepEqual(c.calibracao.faixas[7], { de: 0.7, ate: 0.8, n: 1, confianca_media: 0.7, acuracia: 1 });
  perto(c.calibracao.ece, 1.5 / 4, 1e-12);
  const regs = LOTE_RIGOR.map((r) => Object.assign({}, r));
  regs[0].prob_1 = "0,7"; regs[3].prob_2 = null; regs[3].prob_1 = "";
  const c2 = P.avaliar(regs).classificacao;
  assert.equal(c2.n_brier, 3);
  perto(c2.brier, (0.135 + 0.615 + 0.855) / 3, 1e-12);
});
