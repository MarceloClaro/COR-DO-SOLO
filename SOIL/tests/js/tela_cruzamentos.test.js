/* Cartão "Análise integrada do solo" (docs/CRUZAMENTOS_ESPEC.md, A1 a A4): a classe, os itens por gravidade, os graus da terra, o que falta com
 * o botão que resolve, e a ligação com a página. Nada aqui toca na página de verdade. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const T = require(path.join(WEB, "tela_cruzamentos.js")), Agua = require(path.join(WEB, "agua.js"));
const S = R.cruzamentos;
const texto = (h) => h.replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const contar = (h, re) => (h.match(re) || []).length;
const limpo = (h) => assert.doesNotMatch(h, /undefined|NaN|null|\[object|Infinity/);
const citar = (ids) => ids.join("; ");

async function contexto(extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3);
  const res = motor.analisarPixels(im.rgb, { larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30 });
  const agua = Agua.avaliar(AG.entrada({ composicao: res.composicao, granulometria: null, municipio_ibge: "2304103", agua: { ecw: null, ras: null }, classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }] }), AG.TABELAS);
  return Object.assign({ res, analise: {}, territorio: await levantamento({ fonte: "janela" }), agua: { resultado: agua } }, extra || {});
}

test("A1: a classe abre o cartão, e os cruzamentos vêm do mais grave para o mais tranquilo, com os alertas abertos", async () => {
  const c = await contexto(), h = T.resultado(c, citar), s = texto(h), itens = S.textos(S.calcular(c)).filter((t) => t.id !== "aptidao");
  limpo(h);
  assert.match(h, /^<p class="situacao"><b>Aptidão agrícola: 4\(p\)<\/b>/);
  assert.ok(s.startsWith("Aptidão agrícola: 4(p) Terra para pastagem plantada, com aptidão restrita. No nível de manejo B"));
  const pills = [...h.matchAll(/<details class="lab"( open)?><summary><span class="nome-calibracao">([^<]+)<\/span> <span class="pill([^"]*)">([^<]+)<\/span>/g)];
  assert.equal(pills.length, itens.length);
  const ordem = ["alerta", "atenção", "informativo", "favorável"], lidos = pills.map((p) => ordem.indexOf(p[4]));
  assert.deepEqual(lidos, lidos.slice().sort((a, b) => a - b));
  pills.forEach((p) => {
    assert.equal(!!p[1], p[4] === "alerta", p[2]);
    assert.equal(p[3].trim(), { alerta: "baixa", "atenção": "moderada", informativo: "", "favorável": "alta" }[p[4]]);
  });
  // as frases são as do laudo, com a fonte ao lado da explicação
  itens.forEach((t) => {
    [t.achado, t.fazer, t.porque].forEach((f) => assert.ok(s.includes(f), f));
    assert.ok(s.includes("Fonte " + citar(t.cit)), t.id);
  });
});

test("A2: os graus da terra saem numa tabela, com a limitação que decide em destaque", async () => {
  const c = await contexto(), h = T.resultado(c, citar), a = S.calcular(c).r.aptidao, tab = h.slice(h.indexOf('id="integrada-graus"'), h.indexOf("</table>", h.indexOf('id="integrada-graus"')));
  assert.equal(contar(tab, /<tr>/g), 1 + 5 + 1);
  assert.equal(contar(tab, /<td class="nao">/g), ["A", "B", "C"].reduce((n, k) => n + a.limitantes[k].length, 0));
  assert.match(texto(tab), /Deficiência de água forte forte forte/);
  assert.match(texto(tab), /Classe para lavouras inapta inapta inapta/);
});

test("A3: o que falta aparece com o botão do cartão que resolve, e sem dado nenhum de clima não há classe inventada", async () => {
  const completo = T.resultado(await contexto(), citar);
  assert.match(texto(completo), /Falta para completar.*falta a condutividade elétrica \(CE\) da água de irrigação/);
  assert.match(completo, /data-ir="cartao-agua"/);
  assert.equal(contar(completo, /data-ir="cartao-(meteo|onr)"/g), 0);
  const h = T.resultado(await contexto({ territorio: null, agua: null }), citar), s = texto(h);
  limpo(h);
  assert.match(h, /^<p class="alerta">/);
  assert.match(s, /^Ainda não dá para dizer a classe de aptidão agrícola: faltam o clima do ponto/);
  assert.equal(contar(h, /integrada-graus/g), 0);
  assert.match(h, /data-ir="cartao-meteo"/);
  assert.match(h, /data-ir="cartao-onr"/);
  assert.equal(contar(h, /data-ir="cartao-agua"/g), 0);
});

test("A4: o cartão nasce esperando, preenche com o resultado da água e só reescreve o que mudou", async () => {
  const c = await contexto(), el = { escritas: 0, set innerHTML(h) { this.escritas++; this.h = h; }, get innerHTML() { return this.h; } };
  let na_tela = c;
  const tela = T.iniciar({ $: (id) => (id === "integrada-resultado" ? el : null), contexto: () => (na_tela ? { res: c.res, analise: c.analise, territorio: c.territorio } : null), citar });
  const b = tela.bloco();
  assert.match(b, /^<section class="cartao" id="cartao-integrada"><h2>Análise integrada do solo<\/h2><div id="integrada-resultado">/);
  assert.match(b, /role="status"/);
  tela.atualizar(c.agua.resultado);
  assert.equal(el.h, T.resultado(c, citar));
  tela.atualizar(c.agua.resultado);
  assert.equal(el.escritas, 1);
  tela.atualizar(null);
  assert.equal(el.escritas, 2);
  na_tela = null;
  tela.atualizar(null);
  assert.equal(el.escritas, 2);
});
