/* "Critérios do SiBCS" no cartão da classificação (docs/CRITERIOS_ESPEC.md, A1). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");

const { D, motor, relatorio: R } = iniciar();
const T = require(path.join(WEB, "tela_criterios.js")), S = R.criterios;

function contexto(cor, op, analise) {
  const im = imagemFicha(D, cor, 90, 70, 3);
  return { res: motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: -5.178, lon: -40.678, umidade: "umido", textura: "media", horizonte: "B", simulacoes: 0 }, op)), analise: analise || {}, agua: null };
}
const texto = (h) => h.replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ");

test("traz os mesmos critérios e frases do laudo, com a situação de cada um", () => {
  const x = contexto("5YR 4/6", { estrutura: "blocos", cerosidade: "nitida" }), r = S.calcular(x), h = T.resultado(x), t = texto(h);
  S.linhas(r).forEach((i) => assert.ok(t.includes(i.exige + " " + S.ROTULO[i.situacao] + " " + i.nesta + ". Exigido em " + i.classes + "."), i.exige + "\n" + t));
  [S.fraseTopo(r), S.fraseContra(r), S.fraseFaltas(r)].forEach((f) => assert.ok(t.includes(f), f));
  assert.match(h, /^<details class="lab"><summary><span class="nome-calibracao">Critérios do SiBCS<\/span> <span class="pill alta">nada contra<\/span>/);
  assert.doesNotMatch(t, /undefined|NaN|\bnull\b|\[object|Infinity|\.\./);
});

test("critério medido e não atendido: o resumo já avisa, com o peso do sinal", () => {
  const x = contexto("2.5YR 3/6", { argila_b: 40 }, { v_b: 80, t_b: 25, m_b: 0 }), r = S.calcular(x), h = T.resultado(x), t = texto(h);
  assert.equal(r.classes[0].contradita, true);
  assert.match(h, /<span class="pill moderada">\d não atendidos?<\/span>/);
  assert.ok(t.includes(S.frasePeso(r)));
});

test("sem nada que atenda nem contradiga, o resumo diz que falta dado", () => {
  const x = contexto("5YR 4/6", { horizonte: "A", textura: null });
  const r = S.calcular(x), h = T.resultado(x);
  if (r.classes[0].itens.some((i) => i.situacao === "atende") || r.classes[0].contradita) assert.doesNotMatch(h, /falta dado<\/span><\/summary>/);
  else assert.match(h, /<span class="pill">falta dado<\/span><\/summary>/);
});

test("faixas prováveis: a mesma tabela do laudo, com o laboratório na linha da mesma camada", () => {
  const x = contexto("5YR 4/6", {}, { ph: 5.4, v_pct: 42, ctc_t: 6.2, mo: 14 }), m = S.medidas(x), h = T.faixas(x), t = texto(h), q = x.res.quimica;
  assert.ok(t.includes("pH em água " + R.fmt(q.ph.min, 1) + "–" + R.fmt(q.ph.max, 1) + " laboratório 5,4: " + S.NA_FAIXA[m.ph.situacao]), t);
  assert.ok(t.includes("laboratório 42: " + S.NA_FAIXA[m.v_pct.situacao]) && t.includes(S.fraseMedidas(m)) && t.includes(S.fraseCamadas(x.res)));
  assert.equal(h.match(/laboratório \d/g).length, 3, "a matéria orgânica de 0 a 20 cm não se compara com a do B");
  const sem = T.faixas(contexto("5YR 4/6"));
  assert.ok(!/laboratório \d/.test(sem) && sem.includes("Grupo textural") && sem.includes("Índice de avermelhamento"));
  assert.ok(texto(T.faixas(contexto("5YR 4/6", { argila_b: 40 }))).includes("Argila 40% (informada)"));
  assert.equal(T.faixas(null), "");
  [h, sem].forEach((v) => assert.doesNotMatch(texto(v), /undefined|NaN|\bnull\b|\[object|Infinity|\.\./));
});

test("sem análise não há lista; a tela só é reescrita quando muda", () => {
  assert.equal(T.resultado(null), "");
  const escritas = { "criterios-sibcs": 0, "composicao-faixas": 0 };
  let x = contexto("5YR 4/6", { argila_b: 40 });
  const $ = (id) => ({ set innerHTML(v) { escritas[id]++; } }), tela = T.iniciar({ $, contexto: () => x });
  assert.equal(tela.bloco(), '<div id="criterios-sibcs"></div>');
  assert.equal(tela.blocoFaixas(), '<div id="composicao-faixas"></div>');
  tela.atualizar();
  tela.atualizar();
  assert.deepEqual(escritas, { "criterios-sibcs": 1, "composicao-faixas": 1 });
  x = Object.assign({}, x, { analise: { v_b: 20, t_b: 25 } });   // a camada de baixo só muda os critérios
  tela.atualizar();
  assert.deepEqual(escritas, { "criterios-sibcs": 2, "composicao-faixas": 1 });
  x = Object.assign({}, x, { analise: { v_b: 20, t_b: 25, ph: 5 } });
  tela.atualizar();
  assert.equal(escritas["composicao-faixas"], 2);
  T.iniciar({ $: () => null, contexto: () => { throw new Error("não devia ler"); } }).atualizar();
});
