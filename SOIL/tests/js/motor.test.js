/* Perfil com dois horizontes e conjunto de predição no motor do app offline (paridade com geomaker_solo/motor.py). */
const test = require("node:test");
const assert = require("node:assert/strict");
const { iniciar, imagemFicha } = require("./_iniciar");

const { D, motor } = iniciar();
const perto = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test("relação textural B/A pelos limites do SiBCS", () => {
  const casos = [[45, 70, 1.5, true], [45, 67, 1.5, false], [30, 50, 1.7, false], [30, 52, 1.7, true],
    [40, 69, 1.7, true], [15, 26, 1.7, true], [10, 18, 1.8, false], [10, 19, 1.8, true]];
  for (const [a, b, limite, atende] of casos) {
    const p = motor.relacaoTextural(a, b);
    assert.equal(p.limite, limite);
    perto(p.relacao, b / a);
    assert.equal(p.atende_b_textural, atende, `${a}→${b}`);
    assert.equal(p.mudanca_abrupta, null);
    assert.match(p.texto, /Relação textural/);
  }
  assert.equal(motor.relacaoTextural(10, 20, true).mudanca_abrupta, true);
  assert.equal(motor.relacaoTextural(10, 19, true).mudanca_abrupta, false);
  assert.equal(motor.relacaoTextural(25, 45, true).mudanca_abrupta, true);
  assert.equal(motor.relacaoTextural(25, 44, true).mudanca_abrupta, false);
  assert.ok(motor.relacaoTextural(10, 20, true).fatores.SX > motor.relacaoTextural(10, 20).fatores.SX);
  for (const [a, b] of [[null, 30], [20, null], [0, 30], ["", 30], ["x", 30], [20, 120], [undefined, 30]]) {
    assert.equal(motor.relacaoTextural(a, b), null, `${a}, ${b}`);
  }
  perto(motor.relacaoTextural("18", "42,5").relacao, 42.5 / 18);   // texto digitado no campo
});

test("o gradiente textural desloca a probabilidade entre Argissolos e Latossolos", () => {
  const img = imagemFicha(D, "2.5YR 4/6");
  const op = { larg: img.larg, alt: img.alt, canais: 4, lat: -22.9, lon: -47.1, umidade: "umido", textura: "argilosa", simulacoes: 50 };
  const p = (r, cods) => r.classes.filter((c) => cods.includes(c.codigo)).reduce((s, c) => s + c.prob, 0);
  const base = motor.analisarPixels(img.rgb, op);
  const comBt = motor.analisarPixels(img.rgb, Object.assign({}, op, { argila_a: 18, argila_b: 42 }));
  const semBt = motor.analisarPixels(img.rgb, Object.assign({}, op, { argila_a: 45, argila_b: 50 }));
  const arg = ["PV", "PVA", "PA"], lat = ["LV", "LVA", "LA"];
  assert.equal(base.perfil, null);
  assert.ok(comBt.perfil.atende_b_textural && !semBt.perfil.atende_b_textural);
  assert.ok(p(comBt, arg) > p(base, arg) && p(base, arg) > p(semBt, arg));
  assert.ok(p(comBt, lat) < p(base, lat) && p(base, lat) < p(semBt, lat));
  assert.equal(comBt.entrada.argila_a, 18);
  assert.ok(comBt.classes.slice(0, 3).some((c) => c.motivos.some((m) => /Relação textural/.test(m))));
});

const CLASSES = [["LV", 0.55], ["PV", 0.42], ["CX", 0.02], ["RQ", 0.01]].map(([codigo, prob]) => ({ codigo, prob }));
const SEM = { alfa: 0.1, qhat: null, n_calibracao: 0 };
const inc = (...f) => ({ frequencia: f.map(([codigo, freq]) => ({ codigo, freq })) });

test("conjunto Monte Carlo (não calibrado) e abstenção", () => {
  let c = motor.conjuntoPredicao(CLASSES, inc(["LV", 0.7], ["LVA", 0.25], ["PV", 0.05]), SEM);
  assert.equal(c.tipo, "monte_carlo");
  assert.equal(c.cobertura_alvo, 0.9);
  assert.deepEqual(c.classes, ["LV", "LVA"]);
  assert.equal(c.ordem_comum, "Latossolos");
  assert.equal(c.abster, false);
  assert.match(c.texto, /não calibrado/);
  c = motor.conjuntoPredicao(CLASSES, inc(["LV", 0.6], ["LVA", 0.3], ["PV", 0.1]), SEM);
  assert.deepEqual(c.classes, ["LV", "LVA"]);
  c = motor.conjuntoPredicao(CLASSES, inc(["LV", 0.5], ["LVA", 0.3], ["LA", 0.15], ["PV", 0.05]), SEM);
  assert.deepEqual(c.classes, ["LV", "LVA", "LA"]);
  assert.equal(c.abster, false);
  c = motor.conjuntoPredicao(CLASSES, inc(["LV", 0.6], ["LVA", 0.25], ["PV", 0.1], ["RQ", 0.05]), SEM);
  assert.deepEqual(c.classes, ["LV", "LVA", "PV"]);
  assert.equal(c.ordem_comum, null);
  assert.equal(c.abster, true);
  assert.match(c.texto, /descreva o perfil/);
  assert.equal(motor.conjuntoPredicao(CLASSES, null, SEM), null);
});

test("conjunto conformal calibrado", () => {
  const cal = { alfa: 0.1, qhat: 0.6, n_calibracao: 120 };
  const c = motor.conjuntoPredicao(CLASSES, null, cal);
  assert.equal(c.tipo, "conformal");
  perto(c.cobertura_alvo, 0.9);
  assert.deepEqual(c.classes, ["LV", "PV"]);
  assert.equal(c.abster, false);
  assert.match(c.texto, /n = 120/);
  const tudo = motor.conjuntoPredicao(CLASSES, null, Object.assign({}, cal, { qhat: 1 }));
  assert.deepEqual(tudo.classes, ["LV", "PV", "CX", "RQ"]);
  assert.equal(tudo.abster, true);
  const vazio = motor.conjuntoPredicao(CLASSES, null, Object.assign({}, cal, { qhat: 0.2 }));
  assert.deepEqual(vazio.classes, []);
  assert.equal(vazio.abster, true);
  assert.match(vazio.motivo, /atípica/);
});

test("a análise traz o conjunto de predição (dados/conformal.json ainda sem calibração)", () => {
  const img = imagemFicha(D, "2.5YR 3/6");
  const op = { larg: img.larg, alt: img.alt, canais: 4, lat: -15.8, lon: -47.9, umidade: "umido", simulacoes: 50 };
  const r = motor.analisarPixels(img.rgb, op);
  assert.equal(r.conjunto.tipo, "monte_carlo");
  assert.equal(r.conjunto.classes[0], r.incerteza.frequencia[0].codigo);
  assert.equal(motor.analisarPixels(img.rgb, Object.assign({}, op, { simulacoes: 0 })).conjunto, null);
});
