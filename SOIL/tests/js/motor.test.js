/* Perfil com dois horizontes no motor do app offline (paridade com geomaker_solo/motor.py). */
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
  assert.match(motor.relacaoTextural(10, 20, true).texto, /mudança textural abrupta, comum em Planossolos/);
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
  assert.ok(comBt.classes.slice(0, 3).some((c) => c.motivos.some((m) => /Argila de baixo ÷ argila de cima \(2,33\)/.test(m))));
  // sem a textura ao tato, a argila informada do horizonte da amostra vale como textura e como composição
  const soArgila = motor.analisarPixels(img.rgb, Object.assign({}, op, { textura: null, argila_a: 18, argila_b: 42 }));
  assert.equal(soArgila.entrada.textura, "argilosa"); assert.equal(soArgila.entrada.textura_origem, "argila");
  assert.deepEqual(soArgila.composicao.argila, { min: 42, max: 42, est: 42 });
  assert.equal(motor.analisarPixels(img.rgb, Object.assign({}, op, { textura: null, horizonte: "A", argila_a: 18, argila_b: 42 })).entrada.textura, "media");
  // a argila só do horizonte da foto também vale; a do outro, sozinha, não muda a classe
  const soB = motor.analisarPixels(img.rgb, Object.assign({}, op, { textura: null, argila_b: 42 }));
  assert.deepEqual([soB.entrada.textura, soB.entrada.textura_origem, soB.entrada.argila_a, soB.entrada.argila_b, soB.perfil, soB.composicao.argila.est], ["argilosa", "argila", null, 42, null, 42]);
  const soA = motor.analisarPixels(img.rgb, Object.assign({}, op, { textura: null, argila_a: 18 })), sem = motor.analisarPixels(img.rgb, Object.assign({}, op, { textura: null }));
  assert.equal(soA.entrada.argila_a, 18);
  assert.deepEqual(soA.classes, sem.classes);
  ["", "abc", 0, 101, -5, null].forEach((v) => assert.equal(motor.analisarPixels(img.rgb, Object.assign({}, op, { argila_b: v })).entrada.argila_b, null));
});
