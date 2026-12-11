/* Banco de análises para o metatreino: registro classificado, prioridade de laboratório,
 * pacote de envio conforme o consentimento e horário do envio diário (12 h). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");

const { D, motor, pesquisa: P } = iniciar();
const C = require(path.join(WEB, "coleta.js"));

function registro(notacao, info, op) {
  const img = imagemFicha(D, notacao);
  const res = motor.analisarPixels(img.rgb, Object.assign({ larg: img.larg, alt: img.alt, canais: 4, lat: -15.78, lon: -47.93,
    umidade: "umido", textura: "argilosa", simulacoes: 200 }, op || {}));
  return P.registro(res, Object.assign({ amostra: "P1", arquivo: "p1.jpg", sha256: "ab".repeat(32),
    data_hora_utc: "2026-12-11T10:00:00+00:00" }, info || {}));
}

test("identificador do aparelho é pseudônimo, aleatório e não pessoal", () => {
  const id = C.novoAparelho(() => new Uint8Array([1, 2, 3, 4, 250, 251, 252, 253]));
  assert.equal(id, "ap-01020304fafbfcfd");
  assert.match(C.novoAparelho(), /^ap-[0-9a-f]{16}$/);
  assert.notEqual(C.novoAparelho(), C.novoAparelho());
});

test("cada análise vira um registro classificado (classe, ordem, bioma, rótulo) para o banco", () => {
  const reg = registro("2.5YR 3/6", { extra: { classe_ref: " lv ", munsell_umida_ref: "2.5YR 3/6" } });
  const p = C.pacote(reg, { origem: "lote", aparelho: "ap-0000000000000001", app_versao: "1.2.0",
    caracteristicas: [0.1, 0.2], foto_miniatura: "/9j/AAA" });
  assert.equal(p.esquema, C.ESQUEMA);
  assert.match(p.id, /^[0-9a-f]{24}$/);
  assert.equal(p.criado_em, "2026-12-11T10:00:00+00:00");
  assert.equal(p.origem, "lote");
  assert.equal(p.classificacao.classe, reg.classe_1);
  assert.equal(p.classificacao.ordem, D.classes[reg.classe_1].ordem);
  assert.equal(p.classificacao.bioma, "Cerrado");
  assert.equal(p.rotulo.classe_ref, "LV");
  assert.equal(p.rotulo.confirmado, true);
  assert.equal(p.rotulo.acerto, reg.classe_1 === "LV");
  assert.deepEqual(p.caracteristicas, [0.1, 0.2]);
  assert.equal(p.foto_miniatura, "/9j/AAA");
  assert.equal(p.registro, reg);
  assert.equal(p.enviado, false);

  // sem referência (ou com código que não existe no SiBCS) não entra como rótulo confirmado
  const sem = C.pacote(registro("10YR 5/4"), { origem: "amostra", aparelho: "ap-1" });
  assert.deepEqual([sem.rotulo.classe_ref, sem.rotulo.confirmado, sem.rotulo.acerto], [null, false, null]);
  const ruim = C.pacote(registro("10YR 5/4", { extra: { classe_ref: "XX" } }), { origem: "amostra", aparelho: "ap-1" });
  assert.deepEqual([ruim.rotulo.classe_ref, ruim.rotulo.confirmado], ["XX", false]);
  const fora = C.pacote(registro("10YR 5/4", {}, { lat: null, lon: null }), { origem: "amostra", aparelho: "ap-1" });
  assert.equal(fora.classificacao.bioma, "sem bioma");
});

test("o identificador é estável para a mesma análise e muda com outra foto ou outro aparelho", () => {
  const reg = registro("2.5YR 3/6");
  const a = C.pacote(reg, { origem: "amostra", aparelho: "ap-1" });
  assert.equal(C.pacote(reg, { origem: "amostra", aparelho: "ap-1" }).id, a.id);
  assert.notEqual(C.pacote(reg, { origem: "amostra", aparelho: "ap-2" }).id, a.id);
  assert.notEqual(C.pacote(registro("2.5YR 3/6", { sha256: "cd".repeat(32) }), { origem: "amostra", aparelho: "ap-1" }).id, a.id);
});

test("prioridade de laboratório (aprendizado ativo): instáveis e ambíguas primeiro", () => {
  assert.equal(C.prioridade({ estabilidade: 0.5, entropia: 0.3, margem_1_2: 0.3, prob_1: 0.6, prob_2: 0.3 }).nivel, "alta");
  assert.equal(C.prioridade({ estabilidade: 0.95, entropia: 0.3, margem_1_2: 0.05, prob_1: 0.4, prob_2: 0.35 }).nivel, "alta");
  assert.equal(C.prioridade({ estabilidade: 0.8, entropia: 0.4, margem_1_2: 0.3, prob_1: 0.6, prob_2: 0.3 }).nivel, "media");
  const b = C.prioridade({ estabilidade: 0.99, entropia: 0.2, margem_1_2: 0.5, prob_1: 0.7, prob_2: 0.2 });
  assert.equal(b.nivel, "baixa");
  assert.ok(b.score >= 0 && b.score <= 1);
  // sem Monte Carlo usa só a margem e a entropia
  assert.equal(C.prioridade({ estabilidade: null, entropia: 0.2, margem_1_2: 0.5, prob_1: 0.7, prob_2: 0.2 }).nivel, "baixa");
  assert.ok(C.prioridade({ estabilidade: 0.5 }).score > C.prioridade({ estabilidade: 0.9 }).score);
});

test("o pacote de envio respeita o consentimento e só leva o que está pendente", () => {
  const ps = [0, 1, 2].map((i) => C.pacote(registro("2.5YR 3/6", { sha256: String(i).repeat(64) }),
    { origem: "amostra", aparelho: "ap-1", foto_miniatura: "/9j/" + i }));
  ps[1].enviado = true;
  assert.equal(C.paraEnvio(ps, "nao"), null);
  assert.equal(C.paraEnvio(ps, undefined), null, "sem resposta não envia");
  assert.equal(C.paraEnvio(ps.slice(1, 2), "completo"), null, "nada pendente");
  const r = C.paraEnvio(ps, "resultados", { agora: "2026-12-11T15:00:00Z", app: "GeoMaker Solo 1.2.0" });
  assert.equal(r.esquema, C.ESQUEMA);
  assert.equal(r.enviado_em, "2026-12-11T15:00:00Z");
  assert.equal(r.app, "GeoMaker Solo 1.2.0");
  assert.deepEqual(r.registros.map((x) => x.id), [ps[0].id, ps[2].id]);
  assert.ok(r.registros.every((x) => !("foto_miniatura" in x) && !("enviado" in x)), "sem foto no nível 'resultados'");
  assert.equal(ps[0].foto_miniatura, "/9j/0", "não altera o banco");
  const c = C.paraEnvio(ps, "completo", { limite: 1 });
  assert.equal(c.registros.length, 1);
  assert.equal(c.registros[0].foto_miniatura, "/9j/0");
  assert.throws(() => C.paraEnvio(ps, "tudo"), /consentimento/);
});

test("envio diário às 12 h (hora local), com recuperação se o aparelho estava desligado", () => {
  const h = (d, hh, mm) => new Date(2026, 11, d, hh, mm || 0);
  assert.equal(C.devoEnviar(null, h(11, 11, 59)), false);
  assert.equal(C.devoEnviar(null, h(11, 12, 0)), true);
  assert.equal(C.devoEnviar(h(11, 12, 5).toISOString(), h(11, 18)), false, "já enviou hoje");
  assert.equal(C.devoEnviar(h(10, 12, 5).toISOString(), h(11, 13)), true, "último envio foi ontem");
  assert.equal(C.devoEnviar(h(10, 12, 5).toISOString(), h(11, 9)), false, "ainda não deu 12 h hoje");
  assert.equal(C.devoEnviar(h(9, 12, 5).toISOString(), h(11, 9)), true, "perdeu o envio de ontem");
  assert.deepEqual(C.proximoHorario(h(11, 9)), h(11, 12));
  assert.deepEqual(C.proximoHorario(h(11, 12)), h(12, 12));
  assert.deepEqual(C.proximoHorario(h(31, 15)), new Date(2027, 0, 1, 12));
  assert.deepEqual(C.proximoHorario(h(11, 9), 7), h(12, 7));
});

test("resumo do banco e exportação em JSON Lines", () => {
  const a = C.pacote(registro("2.5YR 3/6", { extra: { classe_ref: "LV" } }), { origem: "amostra", aparelho: "ap-1" });
  const b = C.pacote(registro("10YR 5/4", { sha256: "ef".repeat(32) }, { lat: null, lon: null }), { origem: "lote", aparelho: "ap-1" });
  b.enviado = true;
  const r = C.resumo([a, b]);
  assert.equal(r.total, 2);
  assert.equal(r.pendentes, 1);
  assert.equal(r.rotulados, 1);
  assert.equal(r.por_classe[a.classificacao.classe] >= 1, true);
  assert.equal(r.por_bioma.Cerrado, 1);
  assert.equal(r.por_bioma["sem bioma"], 1);
  const linhas = C.paraJSONL([a, b]).trim().split("\n");
  assert.equal(linhas.length, 2);
  assert.equal(JSON.parse(linhas[0]).id, a.id);
  assert.equal(C.paraJSONL([]), "");
});
