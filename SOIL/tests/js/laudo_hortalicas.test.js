/* Laudo 1.8.0: hortaliças para horta escolar e agricultura familiar (docs/HORTALICAS_ESPEC.md, seção 6). O texto é lido do PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const C = require(path.join(WEB, "calibracao.js")), GeoPDF = require(path.join(WEB, "pdf.js")), Agua = require(path.join(WEB, "agua.js")), H = require(path.join(WEB, "hortalicas.js"));
const S = R.hortalicas, T = D.hortalicas, REVISAO = { numero: 2, resumo: "5d41402abc4b2a76b9719d911017c592".repeat(2) };
const RUIM = /undefined|NaN|\bnull\b|\[object|Infinity|\s{2,}|\.\.|,,| ,| \./;
const REGIOES = Object.keys(T.regioes);

async function contexto(op, extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3), x = extra || {};
  const res = motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30,
    drenagem: "boa", profundidade_solo: "mais_de_100" }, op || {}));
  res.calibracao = C.relatorio(res, {});
  const agua = { resultado: Agua.avaliar(AG.entrada({ composicao: res.composicao, municipio_ibge: "2304103", agua: x.agua || { ecw: null, ras: null }, classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }] }), AG.TABELAS), revisao: REVISAO };
  return Object.assign({ res, analise: {}, amostra: "HOR-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80, cultura: "Hortaliças", territorio: await levantamento({ fonte: "janela" }), agua }, x.ctx || {});
}
function gerar(ctx) {
  const brutos = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    return doc;
  };
  try { R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  const inicio = brutos.findIndex((s) => s.includes("HORTALIÇAS PARA HORTA ESCOLAR")), fim = brutos.findIndex((s, i) => i > inicio && s.includes("CONSIDERAÇÕES FINAIS"));
  assert.ok(inicio > 0 && fim > inicio, "a seção existe, antes das considerações finais");
  const junto = (v) => v.join("").replace(/\s+/g, "");
  return { brutos, secao: brutos.slice(inicio, fim).join(" "), final: junto(brutos.slice(fim)), referencias: junto(brutos.slice(brutos.indexOf("REFERÊNCIAS"))), semEspaco: junto(brutos.slice(inicio, fim)),
    tem(f) { assert.ok(this.semEspaco.includes(String(f).replace(/\s+/g, "")), "falta: " + f + "\n" + this.secao.slice(0, 900)); },
    naoTem(f) { assert.ok(!this.semEspaco.includes(String(f).replace(/\s+/g, "")), "não devia ter: " + f); } };
}
const planta = (id) => H.planta(id, T);

test("a seção traz a conta, os dados do local, os cuidados, o calendário, o plantio, o canteiro, a rotação e as não indicadas com o motivo", async () => {
  const ctx = await contexto(), c = S.calcular(ctx), l = gerar(ctx);
  assert.deepEqual(GeoPDF.naoRepresentaveis(l.brutos.join("")), []);
  assert.doesNotMatch(l.secao, /undefined|NaN|\bnull\b|\[object|Infinity/);
  l.tem(S.contagem(c));
  l.tem(S.fraseDoMes(c, 12));
  assert.match(S.fraseDoMes(c, 12), /^Em dezembro, /);
  S.local(c).forEach((x) => x.forEach((s) => l.tem(s)));
  const origem = async (op, analise) => S.local(S.calcular(await contexto(op, { ctx: { analise, agua: null } }))).find((x) => x[0] === "Textura");
  assert.deepEqual(await origem({ argila_a: 9 }, {}), ["Textura", "arenosa, com 9% de argila", "informada no formulário"]);
  assert.equal((await origem({}, { argila: 12 }))[2], "laboratório");
  assert.equal((await origem({}, {}))[2], "estimada pela classe e pelas respostas de campo");
  S.cuidados(c).forEach((k) => [k.porque, k.fazer, k.quem].forEach((s) => l.tem(s)));
  S.excluidas(c).forEach((x) => [x.motivo, x.quem].forEach((s) => l.tem(s)));
  assert.ok(S.excluidas(c).length > 0 && S.cuidados(c).length > 0);
  ["Dados do local usados na escolha das hortaliças", "Meses de plantio das hortaliças que servem neste local", "Plantio, produção e rega de cada hortaliça", "Preparo do canteiro por metro quadrado", "Famílias para a rotação dos canteiros",
    "Hortaliças não indicadas neste local e o motivo", "pelo menos 45% do dinheiro federal da alimentação escolar"].forEach((s) => l.tem(s));
  // cada hortaliça que serve tem a sua linha de plantio e de canteiro
  S.validas(c).forEach((a) => { const f = S.ficha(c, a); l.tem([f.nome, f.espacamento, f.como, f.ciclo, f.producao, f.rega, f.intervalo, f.total].join("")); l.tem([f.nome, f.v, f.calcario, f.organico, f.n, f.p2o5, f.k2o].join("")); });
  // o adubo sai também em produto comercial, com o teor publicado: 3 g de N são 7 g de ureia (45%), 25 a 40 g de P2O5 são 139 a 222 g de superfosfato simples (18%)
  l.tem("ureia (45% de N), superfosfato simples (18% de P₂O₅) e cloreto de potássio (58% de K₂O), conforme Costa, Ferreira e Araújo (2008)");
  assert.doesNotMatch(l.brutos.join(" "), /P2O5|K2O/, "as fórmulas levam o índice, como nos quadros da correção");
  l.tem("Por metro quadrado de alface, são 7 g de ureia, 139 a 222 g de superfosfato simples e 14 a 16 g de cloreto de potássio.");
  l.tem("10 g/m² de sulfato de amônio ou 5 g/m² de ureia");
  // a correção da temperatura pela altitude aparece com o erro medido
  l.tem("baixou o erro da temperatura média do mês de 1,31 para 1,05 °C");
});

test("cada fonte citada na seção está nas referências do laudo", async () => {
  const ctx = await contexto(), l = gerar(ctx), ids = S.referencias(ctx), chaves = R.referencias(ctx).map((r) => r.id);
  ids.forEach((i) => assert.ok(chaves.includes(i), i));
  ["CLEMENTE, F. M. V. T. (ed.).", "COSTA, M. C. G.; FERREIRA, G. B.", "GONDIM, A. (ed.).", "JORGE, M. H. A.", "LE PAGE, Y.", "PUIATTI, M.", "RAMIREZ-VILLEGAS, J.", "REYES, C. P.", "ECOCROP", "Lei nº 11.947", "Lei nº 15.226"].forEach((x) =>
    assert.ok(l.referencias.includes(x.replace(/\s+/g, "")), x));
  assert.ok(!R.referencias({ app: D.autor, data: ctx.data, territorio: ctx.territorio }).map((r) => r.id).includes("reyes2019"));
});

test("sem mapa, clima nem região, a seção usa só o solo, não traz calendário nem rega e diz o que falta", async () => {
  const ctx = await contexto(null, { ctx: { territorio: null, agua: null } }), l = gerar(ctx), c = S.calcular(ctx);
  assert.deepEqual([c.e.regiao, c.e.clima], [null, null]);
  l.tem("Falta o estado do ponto para dizer o que plantar em cada mês");
  l.tem("Para completar a avaliação, faltam o estado do ponto");
  l.tem("a época não foi avaliada");
  l.naoTem("Meses de plantio das hortaliças");
  l.naoTem("Rega por dia");
  l.naoTem("baixou o erro da temperatura");
  l.tem("Plantio e produção de cada hortaliça");
  // a região escolhida na tela completa a época
  const comRegiao = Object.assign({}, ctx, { horta: { regiao: "SE", mes: 3 } }), m = gerar(comRegiao);
  m.tem("Sudeste");
  m.tem("escolhida na tela");
  m.tem("Em março, é época de");
});

test("resumo, considerações finais e laudo em texto trazem a conta, o mês e o motivo das que ficaram de fora", async () => {
  const ctx = await contexto(), l = gerar(ctx), txt = R.laudoTexto(ctx), c = S.calcular(ctx);
  assert.ok(R.resumo(ctx).texto.includes(S.fraseResumo(ctx)));
  assert.ok(l.final.includes(S.fraseFinal(ctx).replace(/\s+/g, "")));
  assert.ok(txt.includes("*Hortaliças para horta escolar e agricultura familiar*") && txt.includes(S.contagem(c)));
  S.excluidas(c).forEach((x) => assert.ok(txt.includes(x.motivo), x.motivo));
});

test("frases: em todas as combinações de solo, relevo, sal, região e clima, nenhuma sai incompleta, e a conta fecha", () => {
  const climas = [null, [17, 12], [22, 17], [27, 22], [31, 26]].map((x) => x && { tmed: Array(12).fill(x[0]), tmin: Array(12).fill(x[1]), et0: Array(12).fill(150), et0_dia: Array(12).fill(5), chuva: Array(12).fill(40), chuva_origem: "ano_seco", ajuste_altitude: -1.3, altitude_celula: 300, anos: [1991, 2020] });
  const vistos = { cuidado: new Set(), motivo: new Set() };
  let n = 0;
  [null].concat(REGIOES).forEach((regiao) => climas.forEach((clima) => ["arenosa", "media", "argilosa"].forEach((textura) => ["boa", "moderada", "imperfeita", "ma"].forEach((drenagem) => ["raso", "medio", "profundo"].forEach((profundidade) => [null, 5, 12, 25].forEach((declive) => {
    n++;
    const sal = n % 4, e = { regiao, regiao_origem: regiao ? "mapa" : null, uf: null, clima, altitude: n % 3 ? 500 : null, textura, argila: { valor: 30, origem: "classe" }, drenagem, drenagem_origem: "classe", profundidade, profundidade_origem: "campo", declive, declive_origem: "mapa",
      pedras: n % 5 === 0, classe_sodica: n % 7 === 0, ece: [null, 0.5, 3, 9][sal], ece_origem: sal ? "agua" : null, pst: [null, 3, 9, 20][(n >> 2) % 4], v: 40, t: 6, medidos: [], ph: null, prnt: 80, ad: 1, classe: { codigo: "LV", nome: "Latossolo Vermelho" } };
    const c = { e, r: H.analisar(e, T), T }, V = S.validas(c), K = S.cuidados(c), X = S.excluidas(c);
    [S.contagem(c), S.fraseDoMes(c, 1 + n % 12)].concat(K.map((k) => k.porque + " " + k.fazer + " " + k.quem), X.map((x) => x.motivo + " " + x.quem), S.faltas(c), S.local(c).map((x) => x.join(" "))).forEach((f) => assert.doesNotMatch(f, RUIM, f));
    // toda hortaliça com cuidado aparece no quadro dos cuidados, e toda não indicada, uma vez só, no dos motivos
    assert.equal(X.reduce((s, x) => s + x.ids.length, 0) + V.length, T.hortalicas.length);
    V.forEach((a) => assert.equal(a.veredito === "manejo", K.some((k) => k.ids.includes(a.id)), a.id));
    K.forEach((k) => vistos.cuidado.add(k.id));
    X.forEach((x) => vistos.motivo.add(x.motivo));
    if (n % 9 === 0) V.forEach((a) => Object.values(S.ficha(c, a)).forEach((v) => assert.doesNotMatch(String(v), RUIM, a.id + ": " + v)));
  }))))));
  assert.ok(vistos.cuidado.size >= 14, [...vistos.cuidado].join(", "));
  assert.ok(vistos.motivo.size >= 12, vistos.motivo.size);
});

test("rega: menos de um dia de água vira vezes ao dia, e o intervalo nunca é arredondado para cima", () => {
  const clima = { tmed: Array(12).fill(24), tmin: Array(12).fill(19), et0: Array(12).fill(180), et0_dia: Array(12).fill(6), chuva: Array(12).fill(0), chuva_origem: "normal", ajuste_altitude: null, altitude_celula: null, anos: [1991, 2020] };
  const ficha = (ad) => {
    const e = { regiao: "SE", clima, textura: "media", drenagem: "boa", profundidade: "profundo", declive: 2, pedras: false, classe_sodica: false, ece: 0.5, pst: null, v: 40, t: 6, ph: null, prnt: 80, ad };
    const a = H.avaliar(planta("alface"), e, T);
    return { f: S.ficha({ e, T }, a), dias: a.agua.intervalo };
  };
  [0.3, 0.6, 1, 1.5].forEach((ad) => {
    const x = ficha(ad), n = parseInt(x.f.intervalo, 10);
    if (x.dias < 1) { assert.match(x.f.intervalo, /^\d+× ao dia$/); assert.ok(n * x.dias >= 1 - 1e-9); } else { assert.match(x.f.intervalo, /^\d+ dias?$/); assert.ok(n <= x.dias && n >= 1); }
  });
});
