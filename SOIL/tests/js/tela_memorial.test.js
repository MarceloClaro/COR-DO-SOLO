/* "Contas conferidas" no cartão do laudo (docs/PROVAS_ESPEC.md, camada E). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const T = require(path.join(WEB, "tela_memorial.js")), Agua = require(path.join(WEB, "agua.js"));

function contexto(comAgua) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3);
  const res = motor.analisarPixels(im.rgb, { larg: im.larg, alt: im.alt, canais: 4, lat: AG.LAT, lon: AG.LON, umidade: "umido", textura: "media", horizonte: "B", simulacoes: 0 });
  const e = AG.entrada({ composicao: res.composicao, municipio_ibge: "2304103" });
  return { res, cultura: "Milho", analise: {}, prnt: 80, data: "2026-12-16T18:00:00Z", app: D.autor, territorio: null, agua: comAgua ? { resultado: Agua.avaliar(e, AG.TABELAS), produto: e.produto } : null };
}
const texto = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("mostra quantas contas conferem e cada uma, com as mesmas frases do laudo", () => {
  const x = contexto(true), r = R.memorial.calcular(x), h = T.resultado(x), t = texto(h);
  assert.ok(r.n > 12 && !r.falhas.length);
  assert.ok(h.includes('<span class="pill alta">' + r.n + " de " + r.n + "</span>"));
  assert.ok(!h.includes('class="alerta"'));
  r.itens.forEach((i) => assert.ok(t.includes(i.nome) && t.includes(i.caminho), i.id));
  assert.ok(t.includes(R.memorial.fraseRobustez(x.agua.resultado)));
  assert.doesNotMatch(t, /undefined|NaN|\bnull\b|\[object|Infinity/);
});

test("conta que não confere vem primeiro, com aviso", () => {
  const x = contexto(true);
  x.res.grupos[0].prop += 0.2;
  const h = T.resultado(x), r = R.memorial.calcular(x);
  assert.equal(r.falhas.length, 1);
  assert.ok(h.startsWith('<p class="alerta">Das ' + r.n + " contas refeitas, uma não confere: partes da foto por cor."));
  assert.ok(h.includes('<span class="pill baixa">' + (r.n - 1) + " de " + r.n + "</span>"));
  assert.match(h, /<dl class="conta"><dt>Partes da foto por cor: não confere<\/dt>/);
});

test("sem análise não há lista; sem água, fica o que existe; a tela só é reescrita quando muda", () => {
  assert.equal(T.resultado(null), "");
  const seco = texto(T.resultado(contexto(false)));
  assert.match(seco, /Contas conferidas 8 de 8 /);
  ["Decisão da irrigação", "A decisão da irrigação", "Área"].forEach((s) => assert.ok(!seco.includes(s), s));
  let escritas = 0, x = contexto(false);
  const el = { set innerHTML(v) { escritas++; } }, tela = T.iniciar({ $: () => el, contexto: () => x });
  assert.equal(tela.bloco(), '<div id="contas-laudo"></div>');
  tela.atualizar();
  tela.atualizar();
  assert.equal(escritas, 1);
  T.iniciar({ $: () => null, contexto: () => { throw new Error("não devia ler"); } }).atualizar();
});
