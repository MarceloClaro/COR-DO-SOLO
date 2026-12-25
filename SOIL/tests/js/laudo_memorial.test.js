/* Laudo 1.8.0: apêndice "Memorial de cálculo e verificação" (docs/PROVAS_ESPEC.md, camada E). O texto é lido do PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const C = require(path.join(WEB, "calibracao.js")), GeoPDF = require(path.join(WEB, "pdf.js")), Agua = require(path.join(WEB, "agua.js"));
const S = R.memorial, REVISAO = { numero: 2, resumo: "5d41402abc4b2a76b9719d911017c592".repeat(2) };
const RUIM = /undefined|NaN|\bnull\b|\[object|Infinity|\s{2,}|\.\.|,,| ,| \./;

async function contexto(extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3), x = extra || {};
  const res = motor.analisarPixels(im.rgb, { larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30, drenagem: "boa",
    profundidade_solo: "mais_de_100" });
  res.calibracao = C.relatorio(res, {});
  const e = AG.entrada({ composicao: res.composicao, municipio_ibge: "2304103", agua: { ecw: 1.2, ras: 4 }, classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }] });
  return Object.assign({ res, analise: {}, amostra: "MEM-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80, cultura: "Milho", territorio: await levantamento({ fonte: "janela" }),
    agua: { resultado: Agua.avaliar(e, AG.TABELAS), revisao: REVISAO, produto: e.produto } }, x);
}
function gerar(ctx) {
  const brutos = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    return doc;
  };
  try { R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  const ini = brutos.findIndex((s) => s.startsWith("APÊNDICE A")), fim = brutos.findIndex((s, i) => i > ini && s === "FORMULÁRIO DE IDENTIFICAÇÃO"), refs = brutos.indexOf("REFERÊNCIAS");
  assert.ok(refs > 0 && ini > refs && fim > ini, "o apêndice vem depois das referências e antes do formulário (NBR 10719)");
  const junto = (v) => v.join("").replace(/\s+/g, "");
  return { brutos, secao: brutos.slice(ini, fim).join(" "), referencias: junto(brutos.slice(refs, ini)), antes: junto(brutos.slice(0, refs)), semEspaco: junto(brutos.slice(ini, fim)),
    tem(f) { assert.ok(this.semEspaco.includes(String(f).replace(/\s+/g, "")), "falta: " + f + "\n" + this.secao.slice(0, 1200)); },
    naoTem(f) { assert.ok(!this.semEspaco.includes(String(f).replace(/\s+/g, "")), "não devia ter: " + f); } };
}

test("o apêndice traz cada conta refeita, as garantias provadas e o que a conferência não garante", async () => {
  const ctx = await contexto(), r = S.calcular(ctx), l = gerar(ctx);
  assert.deepEqual(GeoPDF.naoRepresentaveis(l.brutos.join("")), []);
  assert.doesNotMatch(l.secao, /undefined|NaN|\bnull\b|\[object|Infinity/);
  assert.deepEqual(r.falhas, []);
  assert.equal(r.n, 21);
  r.itens.forEach((i) => { l.tem(i.nome + i.caminho + S.escrever(i, "laudo") + S.escrever(i, "refeito") + "sim"); });
  l.tem("Das " + r.n + " contas, todas conferem.");
  l.tem(D.provas.teoremas.length + " teoremas, que valem para qualquer solo, clima e cultura");
  l.tem("517.388 casos: nenhuma divergência, e a maior diferença só apareceu na 13ª casa decimal");
  ["A faixa contém o estado real do solo", "Sem desperdício na conta", "A lixiviação aplica só o necessário", "A dose de calcário é a exata", "As probabilidades das classes são probabilidades de verdade"].forEach((s) => l.tem(s));
  l.tem("em 117 dias reais e 400 climas sorteados: a maior diferença foi de 0,0017 mm por dia");
  l.tem("Conta certa não garante dado certo.");
  l.tem("também foi refeita em 27 combinações do que entrou na conta");
  // as citações do apêndice estão na lista, que é impressa antes dele
  ["MOURA,L.de;ULLRICH,S.", "THEMATHLIBCOMMUNITY", "MORTON,C.", "THORP,K.R.", "PEREIRA,L.S."].forEach((s) => assert.ok(l.referencias.includes(s), "falta na lista: " + s));
  // e o texto das considerações finais aponta para o apêndice
  assert.ok(l.antes.includes((S.fraseFinal(r)).replace(/\s+/g, "")));
  assert.match(R.laudoTexto(ctx), new RegExp("\\*Conferência das contas:\\* " + r.n + " contas refeitas por outro caminho, e todas conferem\\."));
});

test("com laboratório, a segunda conta do calcário também é refeita e leva a sua garantia", async () => {
  const ctx = await contexto({ analise: { v_pct: 20, ctc_t: 8, m_pct: 45, argila: 40, ph: 4.9 } }), r = S.calcular(ctx), l = gerar(ctx), i = r.itens.find((x) => x.id === "contraprova");
  assert.deepEqual([r.n, r.falhas.length, i.ok], [22, 0, true]);
  l.tem(i.nome + i.caminho + S.escrever(i, "laudo") + S.escrever(i, "refeito") + "sim");
  l.tem("A segunda dose de calcário basta: aplicada, neutraliza todo o alumínio");
  l.tem("O conjunto de 90% cumpre o que promete");
  l.tem("Quando os dois métodos concordam, a ordem fica");
  gerar(await contexto()).naoTem("A segunda dose de calcário basta");
});

test("a ET0 só é refeita com a série que entrou na conta", async () => {
  const ctx = await contexto(), ids = () => S.calcular(ctx).itens.map((i) => i.id);
  assert.ok(ids().includes("et0"));
  delete ctx.agua.produto;
  assert.ok(!ids().includes("et0"));
  gerar(ctx).naoTem("a ET0, que aceita até");
});

test("conta que não confere: aviso no apêndice, nas considerações finais e no resumo em texto", async () => {
  const ctx = await contexto();
  ctx.agua.resultado = structuredClone(ctx.agua.resultado);
  ctx.agua.resultado.manejo.total_liquido += 25;
  const r = S.calcular(ctx), l = gerar(ctx);
  assert.deepEqual(r.falhas.map((i) => i.id), ["manejo", "conta_agua", "bruta"]);
  l.tem("3 não conferem: irrigação de reposição em 38 dias, conta da água do manejo e lâmina líquida a partir da bruta. Não use esses números: refaça a análise antes de decidir.");
  r.falhas.forEach((i) => l.tem(i.nome + i.caminho + S.escrever(i, "laudo") + S.escrever(i, "refeito") + "não"));
  assert.match(R.laudoTexto(ctx), /\*ATENÇÃO, conferência das contas:\*/);
});

test("só a foto: o apêndice fica com as contas que existem", async () => {
  const ctx = await contexto({ territorio: null, agua: null }), r = S.calcular(ctx), l = gerar(ctx);
  assert.deepEqual(r.falhas, []);
  l.tem("As probabilidades das classes são probabilidades de verdade");
  ["A faixa contém o estado real do solo", "27 combinações", "e a área, até"].forEach((s) => l.naoTem(s));
  assert.doesNotMatch(l.secao, /undefined|NaN|\bnull\b/);
});

test("as frases não saem quebradas em nenhuma situação", async () => {
  const ctx = await contexto(), r = S.calcular(ctx), cit = { c: () => "(Autor, 2020)" };
  const m = S.preparar(ctx, cit), item = r.itens[0], falhas = [[], [item], r.itens.slice(0, 2), r.itens.slice(0, 5)];
  Object.values(m).filter((x) => typeof x === "string").forEach((s) => assert.doesNotMatch(s.trim(), RUIM, s));
  falhas.forEach((f) => { const s = S.fraseFinal({ n: 21, itens: r.itens, falhas: f }); assert.doesNotMatch(s, RUIM); assert.match(s, /\(Apêndice A\)\.$/); });
  assert.match(S.fraseRobustez(ctx.agua.resultado), /^A decisão da irrigação \(irrigar\) também foi refeita em 27 combinações .*A resposta foi a mesma em 27 das 27\. O erro desses dados não muda a decisão\.$/);
  assert.equal(S.fraseRobustez(null), null);
});
