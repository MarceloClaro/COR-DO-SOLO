/* Análise guardada por inteiro no aparelho, para reabrir e emitir o laudo depois (docs/AGUA_SOLO_ESPEC.md, B5 e B6; A47). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");

const { D, motor } = iniciar();
const G = require(path.join(WEB, "guardados.js"));
const OP = { salvo_em: "2026-12-16T15:05:00Z", app_versao: "1.8.0" };

function estado() {
  const im = imagemFicha(D, "2.5YR 4/6", 60, 45, 2);
  const resultado = motor.analisarPixels(im.rgb, { larg: 60, alt: 45, canais: 4, lat: -5.178, lon: -40.678, umidade: "umido", simulacoes: 5 });
  return { analiseId: "abc123", resultado, sensibilidade: { cenarios: [] }, cultura: "Milho", dataAnalise: "2026-12-16T15:00:00Z", amostra: "P01",
    gpsDaAnalise: 4, coleta: { data_hora_utc: "2026-12-16T13:00:00Z" }, registro: { classe_1: "LV" },
    documento: G.documento({ foto: { jpeg: new Uint8Array([1, 2, 3]), largura: 4, altura: 3 }, sha256: "f0", arquivo: "a.jpg" }, (id) => (id === "lab-ph" ? "5,4" : "")),
    imagem: { nodeType: 1 }, tf: () => 1, territorio: { promessa: Promise.resolve() }, meteo: { hist: {} } };
}

test("A47 o registro tem o que o laudo usa e cabe no banco", () => {
  const e = estado(), r = G.registro(e, OP);
  assert.equal(r.id, "abc123");
  assert.equal(r.salvo_em, OP.salvo_em);
  assert.equal(r.app_versao, "1.8.0");
  assert.equal(r.motor_versao, motor.VERSAO_MOTOR);
  assert.deepEqual(Object.keys(r.estado).sort(), G.ESTADO.slice().sort());
  assert.ok(!("imagem" in r.estado) && !("tf" in r.estado) && !("territorio" in r.estado) && !("meteo" in r.estado), "o que é da tela fica de fora");
  const volta = structuredClone(r);   // o IndexedDB guarda por clonagem estruturada
  assert.deepEqual(volta.estado.resultado, e.resultado);
  assert.deepEqual(Array.from(volta.estado.documento.foto.jpeg), [1, 2, 3]);
  assert.equal(volta.estado.documento.campos["lab-ph"], "5,4");
  assert.equal(G.registro({ resultado: null }, OP), null);
  assert.equal(G.registro(Object.assign(estado(), { analiseId: null }), OP), null);
});

test("A47 só reabre com o mesmo motor, e diz por quê", () => {
  const r = G.registro(estado(), OP);
  assert.equal(G.impedimento(r, motor.VERSAO_MOTOR), null);
  assert.match(G.impedimento(null, motor.VERSAO_MOTOR), /não está mais guardada/);
  assert.match(G.impedimento({ id: "x", estado: {} }, motor.VERSAO_MOTOR), /não está mais guardada/);
  const velho = Object.assign({}, r, { motor_versao: "1.2.0" });
  assert.match(G.impedimento(velho, motor.VERSAO_MOTOR), /motor 1\.2\.0.*2\.0\.0.*analise a foto de novo/i);
});

test("A48 o documento da análise não muda quando o formulário passa a ser de outra foto", () => {
  const campos = { "lab-ph": "5,4", obs: "barranco", prnt: "90" };
  const ler = (id) => campos[id] || "";
  const doc = G.documento({ foto: null, sha256: "aa", arquivo: "a.jpg" }, ler);
  assert.deepEqual(Object.keys(doc.campos).sort(), G.FORMULARIO.slice().sort());
  assert.equal(doc.campos.obs, "barranco");
  campos["lab-ph"] = "7";
  assert.equal(doc.campos["lab-ph"], "5,4");
  const novo = G.atualizar(doc, ler);
  assert.equal(novo.campos["lab-ph"], "7");
  assert.equal(novo.sha256, "aa");
  assert.equal(doc.campos["lab-ph"], "5,4", "a versão anterior não é alterada");
});
