/* Cartão "Hortaliças" (docs/HORTALICAS_ESPEC.md, seção 6): o que plantar no mês, a ficha de cada uma, as que ficam de fora com o motivo, o que
 * falta com o botão que resolve, e a ligação com a página. Nada aqui toca na página de verdade. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const T = require(path.join(WEB, "tela_hortalicas.js")), Agua = require(path.join(WEB, "agua.js"));
const S = R.hortalicas;
const texto = (h) => h.replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const contar = (h, re) => (h.match(re) || []).length;
const limpo = (h) => assert.doesNotMatch(h, /undefined|NaN|null|\[object|Infinity/);
const citar = (ids) => ids.join("; ");
const nomesNo = (h) => [...h.matchAll(/<span class="nome-calibracao">([^<]+)<\/span>/g)].map((m) => m[1]);
/* O trecho do grupo de primeiro nível com este título. */
function grupo(h, titulo) {
  const i = h.indexOf('<details class="lab"><summary>' + titulo + " (");
  if (i < 0) return null;
  let n = 0;
  for (const m of h.slice(i).matchAll(/<(\/?)details/g)) { n += m[1] ? -1 : 1; if (!n) return h.slice(i, i + m.index); }
  return null;
}

async function contexto(extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3);
  const res = motor.analisarPixels(im.rgb, { larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30, drenagem: "boa", profundidade_solo: "mais_de_100" });
  const agua = Agua.avaliar(AG.entrada({ composicao: res.composicao, municipio_ibge: "2304103", agua: { ecw: null, ras: null }, classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }] }), AG.TABELAS);
  return Object.assign({ res, analise: {}, territorio: await levantamento({ fonte: "janela" }), prnt: 80, data: "2026-12-16T18:00:00Z", horta: null, agua: { resultado: agua } }, extra || {});
}

test("o cartão abre com o que plantar no mês, e cada hortaliça aparece uma vez: no mês, em outros meses ou entre as não indicadas", async () => {
  const x = await contexto(), h = T.resultado(x, citar), c = S.calcular(x), s = texto(h), m = S.noMes(c, 12);
  limpo(h);
  assert.ok(s.startsWith(S.fraseDoMes(c, 12) + " " + S.contagem(c)));
  S.cuidados(c).filter((k) => k.comum).forEach((k) => assert.ok(s.includes(k.porque + " " + k.fazer), k.porque));
  const agora = nomesNo(grupo(h, "Plante em dezembro")), depois = nomesNo(grupo(h, "Servem em outros meses")), fora = grupo(h, "Não indicadas, com o motivo");
  const nome = (id) => S.planta(c, id).nome;
  // primeiro as da época boa, depois as que pedem cuidado
  assert.deepEqual(agora, S.validas(c).filter((a) => m.bons.includes(a.id)).concat(S.validas(c).filter((a) => m.cuidado.includes(a.id))).map((a) => nome(a.id)));
  assert.equal(agora.length + depois.length + S.excluidas(c).reduce((n, g) => n + g.ids.length, 0), D.hortalicas.hortalicas.length);
  assert.equal(new Set(agora.concat(depois)).size, agora.length + depois.length);
  S.excluidas(c).forEach((g) => g.ids.forEach((id) => assert.ok(texto(fora).includes(nome(id) + ". " + g.motivo), id)));
  // em outros meses, a marca diz quando, e nunca o próprio mês
  const marcas = [...grupo(h, "Servem em outros meses").matchAll(/<span class="pill( alta| moderada)">em ([^<]+)<\/span>/g)].map((k) => k[2]);
  assert.equal(marcas.length, depois.length);
  assert.ok(!marcas.includes("dezembro"));
});

test("a ficha traz a época, o plantio, o calcário, o adubo em produto comercial e a rega, com os números do laudo", async () => {
  const x = await contexto({ horta: { regiao: null, mes: 4 } }), h = T.resultado(x, citar), c = S.calcular(x), a = c.r.lista.find((i) => i.id === "alface"), f = S.ficha(c, a);
  const s = texto(grupo(h, "Plante em abril")), i = s.indexOf(" Alface "), ficha = s.slice(i, s.indexOf(" Rega ", i) + 170);
  assert.ok(i > 0);
  ["Alface época boa", f.cuidado, "Plantio Muda no canteiro, com 0,25 × 0,25 m entre linhas e entre plantas. Ciclo de " + f.ciclo + " dias. Produção de 16 pés por m².",
    "Calcário por m² " + f.calcario + " g, para V de 70 a 80%.",
    "Adubo no plantio, por m² 4 a 6 kg de esterco curtido ou composto, 7 g de ureia, 139 a 222 g de superfosfato simples e 14 a 16 g de cloreto de potássio.",
    "Rega " + f.rega + " L/m² por dia no mês mais exigente, "].forEach((t) => assert.ok(ficha.includes(t), t + "\n" + ficha));
  assert.match(ficha, /Época de plantio [^.]*abril/);
});

test("época em texto: meses seguidos viram um trecho, e o ano pode virar no meio", () => {
  const a = (bons) => ({ meses: Array.from({ length: 12 }, (_, i) => (bons.includes(i + 1) ? { nivel: 0 } : null)) });
  assert.equal(S.meses(a([3, 4, 5, 6, 7]), 0), "março a julho");
  assert.equal(S.meses(a([10, 11, 12, 1, 2]), 0), "outubro a fevereiro");
  assert.equal(S.meses(a([1, 2, 9]), 0), "janeiro e fevereiro; setembro");
  assert.equal(S.meses(a([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 0), "o ano todo");
  assert.equal(S.meses(a([]), 0), null);
  assert.equal(S.meses(a([12]), 1), null);
});

test("sem o estado do mapa, o cartão pede a região e mostra o que o solo já decide; com a região escolhida, mostra o mês", async () => {
  const x = await contexto({ territorio: null, agua: null }), h = T.resultado(x, citar), s = texto(h);
  limpo(h);
  assert.match(h, /^<p class="alerta">Escolha a região para ver o que plantar em cada mês\.<\/p>/);
  assert.equal(grupo(h, "Plante em dezembro"), null);
  assert.equal(nomesNo(grupo(h, "Servem neste local")).length, S.validas(S.calcular(x)).length);
  assert.doesNotMatch(s, /Época de plantio|Rega /);
  assert.match(s, /Falta para completar O estado do ponto/);
  assert.match(h, /data-ir="cartao-meteo"/);
  assert.match(h, /data-ir="cartao-onr"/);
  assert.equal(contar(h, /data-ir="cartao-agua"/g), 0);
  const comRegiao = T.resultado(Object.assign({}, x, { horta: { regiao: "S", mes: 6 } }), citar);
  limpo(comRegiao);
  assert.match(comRegiao, /^<p class="situacao">Em junho, /);
});

test("todos os meses e regiões: nada incompleto na tela", async () => {
  const semMapa = await contexto({ territorio: null });
  ["N", "NE", "CO", "SE", "S"].forEach((regiao) => [1, 4, 7, 10].forEach((mes) => {
    const h = T.resultado(Object.assign({}, semMapa, { horta: { regiao, mes } }), citar);
    limpo(h);
    assert.doesNotMatch(texto(h), /\.\.|,,| ,| \.|\(\)/);
  }));
});

test("a página: o mês começa no da análise, a região só aparece sem o mapa, a escolha é guardada e só o que mudou é reescrito", async () => {
  const x = await contexto(), regiao = { hidden: null }, ouvintes = {}, escolhas = [];
  const el = { escritas: 0, set innerHTML(h) { this.escritas++; this.h = h; }, get innerHTML() { return this.h; }, parentNode: { querySelector: () => ({ parentNode: regiao }) } };
  let atual = { res: x.res, analise: x.analise, territorio: x.territorio, prnt: 80, data: x.data, horta: null };
  const tela = T.iniciar({ $: (id) => (id === "horta-resultado" ? el : id === "resultado" ? { addEventListener: (t, f) => { ouvintes[t] = f; } } : null), contexto: () => atual, citar,
    aoEscolher: (e) => { escolhas.push(e); atual = Object.assign({}, atual, { horta: e }); } });
  const mudar = (campo, value) => ouvintes.change({ target: { value, getAttribute: (n) => (n === "data-horta" ? campo : null) } });
  const b = tela.bloco();
  assert.match(b, /^<section class="cartao" id="cartao-horta"><h2>Hortaliças<\/h2>/);
  assert.match(b, /<option value="12" selected>Dezembro<\/option>/);
  assert.match(b, /role="status"/);
  tela.atualizar(x.agua.resultado);
  assert.equal(regiao.hidden, true);
  assert.equal(el.h, T.resultado(x, citar));
  tela.atualizar(x.agua.resultado);
  assert.equal(el.escritas, 1);
  mudar("mes", "3");
  assert.deepEqual(escolhas, [{ regiao: null, mes: 3 }]);
  assert.match(el.h, /^<p class="situacao">Em março, /);
  // sem o levantamento, a região passa a ser perguntada, e a escolha não perde o mês
  atual = Object.assign({}, atual, { territorio: null });
  tela.atualizar(null);
  assert.equal(regiao.hidden, false);
  assert.match(el.h, /^<p class="alerta">/);
  mudar("regiao", "CO");
  assert.deepEqual(escolhas[1], { regiao: "CO", mes: 3 });
  assert.match(el.h, /^<p class="situacao">Em março, /);
  assert.match(tela.bloco(), /<option value="CO" selected>Centro-Oeste<\/option>/);
  mudar(null, "x");
  assert.equal(escolhas.length, 2);
  atual = null;
  const antes = el.escritas;
  tela.atualizar(null);
  assert.equal(el.escritas, antes);
  assert.equal(tela.bloco(), "");
});
