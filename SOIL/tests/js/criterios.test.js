/* Critérios do SiBCS conferidos na amostra e segunda conta da calagem (docs/CRITERIOS_ESPEC.md). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");

const { D, motor } = iniciar();
const C = require(path.join(WEB, "criterios.js")), TAB = D.criterios_sibcs;

/* Resultado mínimo: só o que a conferência lê. */
function amostra(x) {
  const e = Object.assign({ horizonte: "B", umidade: "umido", textura: null, argila_a: null, argila_b: null, transicao_abrupta: null, profundidade_solo: null, drenagem: null, estrutura: null, cerosidade: null }, x.entrada);
  return { entrada: e, conta: { horizonte: e.horizonte === "A" ? "A" : "B" }, perfil: x.perfil || null, composicao: { argila: x.composicao || { min: 20, max: 40, est: 30 } } };
}
const b = (argila_b, mais) => ({ entrada: Object.assign({ argila_b }, mais) }), DE_CIMA = { entrada: { horizonte: "A" } };
const obs = (x, analise, pst) => C.observar(amostra(x || {}), analise || {}, pst === undefined ? null : pst, TAB);
const situacao = (id, x, analise, pst) => C.testar(id, obs(x, analise, pst), {}, TAB).situacao;

test("toda classe do app tem os seus critérios, com página e texto, e o que só o perfil mostra", () => {
  assert.deepEqual(Object.keys(TAB.classes).sort(), Object.keys(D.classes).sort());
  Object.values(TAB.classes).forEach((c) => {
    assert.ok(c.perfil.length > 10);
    c.itens.forEach(([id, pagina]) => assert.ok(TAB.criterios[id] && pagina >= 35 && pagina <= 281, id));
  });
  assert.deepEqual(Object.keys(TAB.criterios).filter((id) => !Object.values(TAB.classes).some((c) => c.itens.some((i) => i[0] === id))), []);
});

test("cada critério, com valores dos dois lados do limite do livro", () => {
  const casos = [
    // argila do B
    ["argila_15", b(15), {}, "atende"], ["argila_15", b(14.9), {}, "incerto"],
    ["argila_35", b(35), {}, "atende"], ["argila_35", b(34), {}, "nao_atende"],
    ["argila_30", b(30), {}, "atende"], ["argila_30", b(29), {}, "nao_atende"],
    ["arenosa", b(15), {}, "atende"], ["arenosa", b(16), {}, "nao_atende"],
    // sem ela, vale a faixa provável do horizonte da foto: 20 a 40% garante 15%, mas não garante 35%
    ["argila_15", {}, {}, "atende"], ["argila_35", {}, {}, "incerto"], ["arenosa", {}, {}, "nao_atende"],
    // a argila de 0 a 20 cm e a foto do horizonte de cima não falam do B; a argila do B vale com qualquer foto
    ["argila_35", {}, { argila: 60 }, "incerto"], ["argila_35", DE_CIMA, { argila: 60 }, "falta"], ["argila_35", b(40, { horizonte: "A" }), {}, "atende"],
    // CTC da argila do B: 8 / 0,60 = 13,3, com folga de 25% ainda abaixo de 17; 8 / 0,40 = 20, dúvida; 12 / 0,40 = 30, acima
    ["ctc_17", b(60), { t_b: 8 }, "atende"], ["ctc_17", b(40), { t_b: 8 }, "incerto"], ["ctc_17", b(40), { t_b: 12 }, "nao_atende"], ["ctc_17", b(60, { horizonte: "A" }), { t_b: 8 }, "atende"],
    ["ctc_17", {}, { t_b: 12 }, "falta"], ["ctc_17", b(60), {}, "falta"], ["ctc_17", b(40), { ctc_t: 12, argila: 40 }, "falta"],
    // a regra da atividade não vale para areia e areia franca
    ["ctc_17", b(10), { t_b: 3 }, "nao_aplica"], ["tb_ou_ta_v", b(10), {}, "nao_aplica"],
    ["tb_ou_ta_v", b(60), { t_b: 8 }, "atende"], ["tb_ou_ta_v", b(40), { t_b: 20, v_b: 30 }, "atende"],
    ["tb_ou_ta_v", b(40), { t_b: 20, v_b: 70 }, "nao_atende"], ["tb_ou_ta_v", b(40), { t_b: 20, v_pct: 70 }, "falta"],
    ["ta_v_alta", b(40), { t_b: 20, v_b: 70 }, "atende"], ["ta_v_alta", b(40), { t_b: 20, v_b: 49 }, "nao_atende"],
    ["ta_v_alta", b(60), { t_b: 8, v_b: 70 }, "nao_atende"], ["ta_v_alta", {}, { v_b: 20 }, "nao_atende"], ["ta_v_alta", {}, { v_pct: 20 }, "falta"],
    // alumínico: 4 cmolc ou mais de alumínio e 50% ou mais de saturação. V 10% de 20 = 2; m 70% → Al = 4,67
    ["tb_ou_aluminico", b(40), { t_b: 20, v_b: 10, m_b: 70 }, "atende"], ["tb_ou_aluminico", b(40), { t_b: 20, v_b: 10, m_b: 50 }, "nao_atende"], ["tb_ou_aluminico", b(40), { t_b: 20, v_b: 10, m_pct: 70 }, "falta"],
    // o horizonte A chernozêmico olha a análise de 0 a 20 cm, com qualquer foto: V de 65% e 6 g/kg de carbono (10,3 g/dm³ de matéria orgânica)
    ["chernozemico_a", {}, { v_pct: 64 }, "nao_atende"], ["chernozemico_a", {}, { v_pct: 80, mo: 10 }, "nao_atende"], ["chernozemico_a", {}, { v_pct: 80, mo: 30 }, "falta"], ["chernozemico_a", {}, { v_b: 20 }, "falta"],
    ["sodico", {}, {}, "atende", 15], ["sodico", {}, {}, "nao_atende", 14], ["sem_sodico", {}, {}, "atende", 14], ["sodico", {}, {}, "falta"],
    // 80 g/kg de carbono são 138 g/kg de matéria orgânica; por dm³, o solo orgânico leve pesa menos
    ["carbono_80", {}, { mo: 140 }, "atende"], ["carbono_80", {}, { mo: 40 }, "nao_atende"], ["carbono_80", {}, { mo: 60 }, "incerto"], ["carbono_80", {}, {}, "falta"],
    // respostas de campo
    ["rocha_50", { entrada: { profundidade_solo: "ate_50" } }, {}, "atende"], ["rocha_50", { entrada: { profundidade_solo: "50_a_100" } }, {}, "nao_atende"], ["rocha_50", {}, {}, "falta"],
    ["sem_rocha_50", { entrada: { profundidade_solo: "ate_50" } }, {}, "nao_atende"], ["sem_rocha_50", { entrada: { profundidade_solo: "mais_de_100" } }, {}, "atende"],
    ["agua", { entrada: { drenagem: "ma" } }, {}, "atende"], ["agua", { entrada: { drenagem: "imperfeita" } }, {}, "atende"], ["agua", { entrada: { drenagem: "moderada" } }, {}, "incerto"],
    ["agua", { entrada: { drenagem: "boa" } }, {}, "nao_atende"], ["cerosidade_fraca", { entrada: { cerosidade: "nitida" } }, {}, "nao_atende"], ["cerosidade_fraca", { entrada: { cerosidade: "fraca" } }, {}, "atende"],
    ["cerosidade_nitica", { entrada: { cerosidade: "nitida", estrutura: "blocos" } }, {}, "atende"], ["cerosidade_nitica", { entrada: { cerosidade: "nitida", estrutura: "granular" } }, {}, "nao_atende"],
    ["cerosidade_nitica", { entrada: { cerosidade: "fraca", estrutura: "prismas" } }, {}, "incerto"], ["cerosidade_nitica", { entrada: { cerosidade: "nitida" } }, {}, "falta"],
  ];
  casos.forEach(([id, x, a, esperado, pst]) => assert.equal(situacao(id, x, a, pst), esperado, id + " " + JSON.stringify([x, a, pst])));
  // o que falta vem separado, para a lista do laudo, e só quando falta
  const de = (id, x, a) => C.testar(id, obs(x, a), {}, TAB).faltam;
  assert.deepEqual(de("ctc_17", {}, {}), ["a CTC (T) do B", "a argila do B"]);
  assert.deepEqual(de("ta_v_alta", b(40), {}), ["a CTC (T) do B", "o V% do B"]);
  assert.deepEqual(de("tb_ou_aluminico", b(40), { t_b: 20 }), ["o V% do B", "a saturação por alumínio do B"]);
  assert.deepEqual(de("chernozemico_a", {}, { v_pct: 80 }), ["a cor do horizonte de cima", "a matéria orgânica do horizonte de cima"]);
  assert.deepEqual(de("ctc_17", b(60), { t_b: 8 }), []);
});

test("laboratório ao lado da faixa: só na mesma camada, com folga no que vem por dm³", () => {
  const f = (min, max) => ({ min, max, est: (min + max) / 2 });
  const res = (horizonte, argila_a) => ({ entrada: { argila_a: argila_a === undefined ? null : argila_a }, conta: { horizonte }, composicao: { argila: f(20, 40), mo: f(1, 2) }, quimica: { ph: f(5, 6), v_pct: f(30, 60), ctc_t: f(5, 10), m_pct: f(0, 20) } });
  const LAB = { ph: 6.1, v_pct: 29, ctc_t: 13, m_pct: 20, argila: 45, mo: 26, t_b: 90, v_b: 99, m_b: 99 }, sit = (r) => Object.fromEntries(Object.entries(r).map(([k, x]) => [k, x.situacao]));
  // T: 13 × 0,75 = 9,75, ainda na faixa; matéria orgânica: 2,6% × 0,75 = 1,95, idem. A camada de baixo não entra
  assert.deepEqual(sit(C.estimativas(res("B"), LAB, TAB)), { ph: "acima", v_pct: "abaixo", ctc_t: "dentro", m_pct: "dentro" });
  assert.deepEqual(sit(C.estimativas(res("A"), LAB, TAB)), { ph: "acima", v_pct: "abaixo", ctc_t: "dentro", m_pct: "dentro", argila: "acima", mo: "dentro" });
  assert.equal(C.estimativas(res("A"), { ctc_t: 3.9 }, TAB).ctc_t.situacao, "abaixo");   // 3,9 × 1,25 = 4,9
  assert.equal(C.estimativas(res("A"), { ctc_t: 14 }, TAB).ctc_t.situacao, "acima");
  assert.equal(C.estimativas(res("A", 45), LAB, TAB).argila, undefined, "a argila informada já é a estimativa");
  assert.deepEqual(C.estimativas(res("A"), {}, TAB), {});
  assert.deepEqual(C.estimativas(res("A"), null, TAB), {});
});

test("B textural: a argila, a mudança abrupta ou a cerosidade bastam; sem nenhuma delas, não atende", () => {
  const perfil = (a, b, abrupta) => motor.relacaoTextural(a, b, abrupta);
  const com = (a, b, abrupta, campo) => ({ entrada: Object.assign({ argila_a: a, argila_b: b, transicao_abrupta: abrupta }, campo), perfil: perfil(a, b, abrupta), composicao: { min: b, max: b, est: b } });
  assert.equal(situacao("b_textural", com(20, 40, null)), "atende");
  assert.equal(situacao("sem_b_textural", com(20, 40, null)), "nao_atende");
  assert.equal(situacao("b_textural", com(40, 45, null, { cerosidade: "nitida", estrutura: "blocos" })), "atende");
  assert.equal(situacao("sem_b_textural", com(40, 45, null, { cerosidade: "nitida", estrutura: "blocos" })), "atende", "este critério só olha o aumento de argila");
  assert.equal(situacao("b_textural", com(40, 45, null, { cerosidade: "nao" })), "nao_atende");
  assert.equal(situacao("b_textural", com(40, 45, null)), "incerto");
  assert.equal(situacao("b_textural", {}), "falta");
  assert.equal(situacao("gradiente_nitico", com(40, 60, null)), "atende");
  assert.equal(situacao("gradiente_nitico", com(40, 61, null)), "nao_atende");
  // mudança textural abrupta: com 10% em cima, 25% embaixo é mais que o dobro
  assert.equal(situacao("abrupta", com(10, 25, true)), "atende");
  assert.equal(situacao("abrupta", com(10, 25, false)), "nao_atende");
  assert.equal(situacao("abrupta", com(10, 25, null)), "incerto");
  assert.equal(situacao("abrupta", com(40, 41, true)), "nao_atende");
});

test("regras de cor: cada ficha da carta cai em Vermelho, Vermelho-Amarelo ou Amarelo, e só num deles", () => {
  const cor = (n) => { const p = motor.decompor(n); return C.lerCor(p); };
  const de = (id, n) => C.CORES[id](cor(n));
  D.fichas.filter((f) => f.pg !== "GLEY").forEach((f) => {
    assert.equal(["matiz_vermelho", "matiz_meio", "matiz_amarelo"].filter((id) => de(id, f.n)).length, 1, f.n);
    assert.equal(de("matiz_nao_vermelho", f.n), !de("matiz_vermelho", f.n), f.n);
  });
  const sim = [["matiz_vermelho", "2.5YR 4/6"], ["matiz_vermelho", "10R 3/4"], ["matiz_meio", "5YR 5/6"], ["matiz_amarelo", "7.5YR 5/8"], ["matiz_amarelo", "10YR 6/6"], ["cromico", "2.5YR 4/3"], ["cromico", "5YR 3/4"],
    ["glei_cor", "10YR 6/1"], ["glei_cor", "2.5Y 5/2"], ["glei_cor", "5YR 6/2"], ["glei_cor", "N5"], ["planico_cor", "10YR 6/3"], ["planico_cor", "7.5YR 5/2"], ["planico_sodico_cor", "10YR 5/6"]];
  const nao = [["matiz_vermelho", "5YR 4/6"], ["matiz_amarelo", "5YR 4/6"], ["cromico", "2.5YR 4/2"], ["cromico", "5YR 4/3"], ["cromico", "7.5YR 5/6"], ["glei_cor", "10YR 6/3"], ["glei_cor", "2.5YR 5/2"],
    ["glei_cor", "10YR 3/2"], ["planico_cor", "2.5YR 4/2"], ["planico_cor", "7.5YR 5/4"], ["planico_cor", "10YR 5/6"]];
  sim.forEach(([id, n]) => assert.equal(de(id, n), true, id + " " + n));
  nao.forEach(([id, n]) => assert.equal(de(id, n), false, id + " " + n));
});

function analise(notacao, op) {
  const im = imagemFicha(D, notacao, 120, 90, 3);
  return motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, umidade: "umido", textura: "argilosa", horizonte: "B", simulacoes: 0 }, op));
}

test("chance da cor: soma 1 entre os três matizes, repete com a mesma foto e fica mais firme com a folha branca", () => {
  ["2.5YR 4/6", "5YR 4/6", "7.5YR 5/6", "10YR 6/2"].forEach((n) => ["umido", "seco"].forEach((umidade) => {
    const r = analise(n, { umidade }), c = C.chancesDaCor(r, D, motor);
    assert.ok(Math.abs(c.matiz_vermelho + c.matiz_meio + c.matiz_amarelo - 1) < 1e-9, n);
    Object.values(c).forEach((p) => assert.ok(p >= 0 && p <= 1));
    assert.deepEqual(C.chancesDaCor(r, D, motor), c);
  }));
  const vermelho = analise("10R 4/8");
  assert.ok(C.chancesDaCor(vermelho, D, motor).matiz_vermelho > 0.8);
  // com erro quase nulo, a chance é a leitura da ficha
  const firme = analise("5YR 4/6");
  firme.erro_cor = { camera: 0.01, conversao: 0, total: 0.01 };
  assert.equal(C.chancesDaCor(firme, D, motor).matiz_meio, 1);
});

test("conferência inteira: o laboratório contradiz a classe apontada e mostra a primeira que combina", () => {
  const r = analise("2.5YR 4/6", { argila_a: 40, argila_b: 45, cerosidade: "nao", estrutura: "granular", profundidade_solo: "mais_de_100", drenagem: "boa" });
  const c = C.conferir(r, { t_b: 6, v_b: 40, m_b: 10 }, null, D, motor);
  assert.equal(c.classes.length, 22);
  assert.deepEqual(c.classes.map((x) => x.codigo), r.classes.map((x) => x.codigo));
  const de = (cod) => c.classes.find((x) => x.codigo === cod);
  assert.ok(!de("LV").contradita && de("PV").contradita && de("RL").contradita && de("RQ").contradita && de("TC").contradita && de("GX").contradita);
  assert.equal(c.compativel.codigo, r.classes.find((x) => !de(x.codigo).contradita).codigo);
  const soma = c.classes.filter((x) => x.contradita).reduce((s, x) => s + x.prob, 0);
  assert.ok(Math.abs(c.chance_contradita - soma) < 1e-12 && soma > 0);
  // só com a foto, nada é contradito: a cor e a faixa provável de argila não bastam para isso
  const so = C.conferir(analise("2.5YR 4/6", { textura: null }), {}, null, D, motor);
  assert.ok(so.classes.every((x) => !x.contradita) && so.compativel.codigo === so.classes[0].codigo && so.chance_contradita === 0);
  c.classes.concat(so.classes).forEach((k) => k.itens.forEach((i) => {
    assert.ok(["atende", "nao_atende", "incerto", "falta", "nao_aplica"].includes(i.situacao));
    assert.equal(i.situacao === "falta", i.faltam.length > 0, i.id);
    assert.doesNotMatch(i.nesta, /undefined|NaN|null|\[object|Infinity/);
    assert.ok(i.nesta.length > 3, i.id);
  }));
});

test("segunda conta da calagem: exemplos feitos à mão com as fórmulas do livro", () => {
  // T 8, V 30% → S 2,4; m 40% → Al 1,6; K 39,0625 mg/dm³ = 0,1 → Ca + Mg 2,3 (acima de 2): 2 × 1,6 × 100/80 = 4,0
  const a = C.calagem({ v_pct: 30, ctc_t: 8, m_pct: 40, k: 39.0625, argila: 45 }, 80, TAB);
  assert.ok(Math.abs(a.al - 1.6) < 1e-12 && Math.abs(a.ca_mg - 2.3) < 1e-12 && Math.abs(a.dose - 4) < 1e-12);
  assert.ok(Math.abs(a.v_final - (30 + 4 * 80 / 8)) < 1e-12);
  assert.equal(a.regra, "aluminio");
  // V 15% → S 1,2; m 40% → Al 0,8; Ca + Mg 1,1: (1,6 + 2 − 1,1) × 1,25 = 3,125
  const b = C.calagem({ v_pct: 15, ctc_t: 8, m_pct: 40, k: 39.0625, argila: 45 }, 80, TAB);
  assert.ok(Math.abs(b.dose - 3.125) < 1e-12 && b.regra === "aluminio_ca_mg");
  // areia: o maior entre 2 × Al e 2 − (Ca + Mg)
  const c = C.calagem({ v_pct: 30, ctc_t: 3, m_pct: 20, k: 0, argila: 8 }, 100, TAB);
  assert.ok(Math.abs(c.dose - 1.1) < 1e-12 && c.regra === "areia" && c.ctc === "baixa");
  // sem K, a soma de bases inteira entra como cálcio e magnésio; sem V, T, m ou argila não há conta
  assert.equal(C.calagem({ v_pct: 30, ctc_t: 8, m_pct: 40, argila: 45 }, 80, TAB).sem_k, true);
  ["v_pct", "ctc_t", "m_pct", "argila"].forEach((k) => {
    const x = { v_pct: 30, ctc_t: 8, m_pct: 40, argila: 45 };
    delete x[k];
    assert.equal(C.calagem(x, 80, TAB), null, k);
  });
  assert.equal(C.calagem({ v_pct: 70, ctc_t: 14, m_pct: 0, argila: 45 }, 80, TAB).dose, 0);
  assert.equal(C.calagem({ v_pct: 70, ctc_t: 14, m_pct: 0, argila: 45 }, 80, TAB).ctc, "alta");
});

test("segunda conta da calagem: o alumínio deduzido devolve a saturação do laboratório, e a dose não dá salto em Ca + Mg = 2", () => {
  for (let i = 0; i < 2000; i++) {
    const t = 1 + (i % 40) * 0.5, v = 2 + (i * 7) % 95, m = (i * 13) % 99, x = C.calagem({ v_pct: v, ctc_t: t, m_pct: m, argila: 20 + i % 60 }, 80, TAB), s = v * t / 100;
    assert.ok(Math.abs(100 * x.al / (s + x.al) - m) < 1e-9 && x.dose >= 0);
  }
  const perto = (v) => C.calagem({ v_pct: v, ctc_t: 10, m_pct: 30, k: 0, argila: 45 }, 80, TAB).dose;
  assert.ok(Math.abs(perto(20 - 1e-7) - perto(20 + 1e-7)) < 1e-5);
});
