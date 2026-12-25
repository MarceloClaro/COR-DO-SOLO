/* Laudo 1.8.0: imóvel, mapa síntese e divisão da área por melhor uso (docs/IMOVEL_USO_ESPEC.md, L1 a L7, teste I16).
 * O texto é lido do PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { D, T, I, LAT, LON, CODIGO, hexagono, levantamento } = require("./_imovel");

const { motor, pesquisa: P, relatorio: R } = iniciar();
const C = require(path.join(WEB, "calibracao.js"));
const GeoPDF = require(path.join(WEB, "pdf.js"));
const TITULO = "Imóvel, mapa síntese e divisão da área por melhor uso", MAIUSCULO = TITULO.toUpperCase();

function contexto(territorio, extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3);
  const op = { larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "seco", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 100 };
  const res = motor.analisarPixels(im.rgb, op);
  res.calibracao = C.relatorio(res, {});
  return Object.assign({ res, amostra: "CRA-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80,
    sensibilidade: P.sensibilidade(im.rgb, op, res.classes[0].codigo), cultura: "Milho", territorio }, extra || {});
}
function gerar(ctx) {
  const brutos = [], imagens = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto, imagem = doc.imagemIndexada;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    doc.imagemIndexada = function (...a) { imagens.push(a); return imagem.apply(doc, a); };
    return doc;
  };
  let bytes;
  try { bytes = R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  // na ordem do desenho o corpo vem antes do sumário; o título longo quebra em duas linhas
  const inicio = brutos.findIndex((s) => s.length > 12 && MAIUSCULO.startsWith(s)), fim = brutos.indexOf("CONSIDERAÇÕES FINAIS", inicio);
  const secao = brutos.slice(inicio, fim), junto = (v) => v.join("").replace(/\s+/g, "");
  assert.ok(inicio > 0 && fim > inicio, "a seção existe, antes das considerações finais");
  const referencias = brutos.slice(brutos.indexOf("REFERÊNCIAS"), brutos.indexOf("FORMULÁRIO DE IDENTIFICAÇÃO")).join(" ");
  return { bytes, brutos, imagens, secao, referencias, texto: secao.join(" "), semEspaco: junto(secao), tudo: brutos.join(" "),
    tem(f) { assert.ok(this.semEspaco.includes(String(f).replace(/\s+/g, "")), "falta: " + f + "\n" + this.texto.slice(0, 400)); },
    naoTem(f) { assert.ok(!this.semEspaco.includes(String(f).replace(/\s+/g, "")), "não devia ter: " + f); } };
}
function limpo(l) {
  assert.ok(!/undefined|NaN|null|\[object|Infinity/.test(l.tudo), "nada por preencher");
  assert.deepEqual(GeoPDF.naoRepresentaveis(l.brutos.join("")), []);
  assert.ok(!/aprovad[oa]|desmembr(?!amento)/i.test(l.texto), "triagem: nada aprovado");
}
const classe = (z, c) => z.classes.find((x) => x.codigo === c);

test("I16: laudo com o imóvel do CAR: origem, vértices, mapa, síntese, áreas, glebas, Reserva Legal e limitações", async () => {
  const t = await levantamento(), z = t.imovel, l = gerar(contexto(t));
  limpo(l);
  assert.equal(z.fonte, "car");
  ["Polígono analisado", "Mapa síntese", "Síntese das informações levantadas", "Áreas e uso indicado por classe", "Glebas e amostragem do solo",
    "Área de preservação permanente e Reserva Legal", "Limitações"].forEach((s) => l.tem(s));
  l.tem(CODIGO);
  l.tem("163,9 ha");
  l.tem("2,05 módulos fiscais");
  l.tem("situação ativa");
  // vértices: todos, com 6 casas
  l.tem("Vértices do polígono");
  hexagono(163.8851).slice(0, -1).forEach((v) => { l.tem(R.fmt(v[1], 6)); l.tem(R.fmt(v[0], 6)); });
  assert.equal(l.secao.filter((s) => s === "Longitude").length, 3, "três vértices por linha");
  // mapa: a grade inteira, sem perda, e a legenda com as áreas
  assert.equal(l.imagens.length, 1);
  const celulas = l.imagens[0][0].reduce((s, lin) => s + lin.reduce((a, p) => a + p[1], 0), 0);
  assert.equal(celulas, z.grade.nx * z.grade.ny);
  z.classes.filter((c) => c.celulas).forEach((c) => { l.tem(c.nome); l.tem(R.fmt(c.ha, 1)); });
  // glebas: uma linha por gleba, com o ponto de referência
  assert.ok(z.glebas.lista.length >= 4);
  z.glebas.lista.forEach((g) => l.tem(R.fmt(g.lat, 5) + "; " + R.fmt(g.lon, 5)));
  assert.match(l.texto, /15 a 20 amostras simples/);
  // síntese: solo do mapa e da amostra, bacia, relevo
  l.tem("Poti");
  l.tem(R.nomeSiBCS(contexto(t).res.classes[0]));
  l.tem("Unidade Tamboril-Santa Quitéria (NP2NP3(G)tsq): ");
  l.tem("Lei nº 12.651");
  assert.match(l.texto, /não é desmembramento, loteamento nem georreferenciamento/);
  ["LEPSCH, I. F.", "CHAMBERLAIN, R. G.", "SNYDER, J. P.", "SERVIÇO FLORESTAL BRASILEIRO", "CRAVO, M. da S.", "HORN, B. K. P."].forEach((r) => assert.ok(l.referencias.includes(r), r));
  assert.ok(l.referencias.includes("INSTITUTO NACIONAL DE COLONIZAÇÃO E REFORMA AGRÁRIA") === /INCRA, 2026/.test(l.texto), "o SIGEF só entra se citado");
});

test("I16: unidade geológica sem litologia na carta: a síntese diz que é uma unidade e que falta a litologia", async () => {
  const t = await levantamento();
  t.lev.geologia = Object.assign({}, t.lev.geologia, { unidade: "Piauí", sigla: "C2pi", litos: [] });
  const l = gerar(contexto(t));
  limpo(l);
  l.tem("Unidade Piauí (C2pi); litologia não informada na carta");
});

test("relevo com falha do radar: o laudo conta as células refeitas e cita a regra; sem falha, não fala dela", async () => {
  const t = await levantamento(), sem = gerar(contexto(t));
  assert.ok(!/falha do radar/.test(sem.tudo) && !sem.referencias.includes("SLATER"));
  const com = gerar(contexto(Object.assign({}, t, { terreno: T.terreno(t.grade.alturas, t.grade.geo, 9) })));
  assert.match(com.tudo.replace(/\s+/g, " "), /9 células do modelo de relevo tinham altitude impossível, falha do radar, e foram refeitas pelas vizinhas\. Vale a regra do acabamento do SRTM/);
  assert.ok(com.referencias.includes("SLATER, J. A."));
});

test("I16: sem polígono oficial o laudo diz que a janela não é o imóvel e o motivo de cada fonte", async () => {
  const t = await levantamento({ fonte: "janela" }), z = t.imovel, l = gerar(contexto(t));
  limpo(l);
  assert.equal(z.fonte, "janela");
  l.tem("não é o imóvel");
  l.tem("nenhum imóvel no ponto");
  l.tem("1.000 m × 1.000 m");
  l.naoTem("Vértices do polígono");
  l.naoTem("módulos fiscais");
});

test("I16: parcela do SIGEF, com a citação do INCRA", async () => {
  const t = await levantamento({ fonte: "sigef" }), l = gerar(contexto(t));
  limpo(l);
  assert.equal(t.imovel.fonte, "sigef");
  l.tem("SIGEF");
  l.tem(t.imovel.imovel.codigo);
  assert.match(l.texto, /certificada/i);
  assert.ok(l.referencias.includes("INSTITUTO NACIONAL DE COLONIZAÇÃO E REFORMA AGRÁRIA"));
});

test("I16: sem a divisão, a seção diz o motivo e o que fazer", async () => {
  const t = await levantamento();
  const casos = [
    [null, /levantamento do território não foi feito/],
    [Object.assign({}, t, { imovel: undefined }), /versão anterior do aplicativo/],
    [Object.assign({}, t, { imovel: { situacao: "falhou", motivo: "conta interrompida" } }), /conta interrompida/],
    [Object.assign({}, t, { imovel: { situacao: "sem_celulas", fonte: "car", celula_m: 10, area_ha: 0.004, alertas: [], limitacoes: [] } }), /menor que uma célula/]
  ];
  casos.forEach(([tl, re]) => {
    const l = gerar(contexto(tl));
    limpo(l);
    assert.match(l.texto, re);
    assert.match(l.texto, /O que fazer/);
    assert.equal(l.imagens.length, 0);
    ["LEPSCH", "SNYDER", "CHAMBERLAIN"].forEach((r) => assert.ok(!l.referencias.includes(r), "sem a divisão, sem " + r));
  });
  const im = imagemFicha(D, "5YR 4/6", 60, 45, 3);
  const semPonto = contexto(null, { res: motor.analisarPixels(im.rgb, { larg: 60, alt: 45, canais: 4, umidade: "seco", textura: "media", simulacoes: 20 }) });
  semPonto.res.calibracao = C.relatorio(semPonto.res, {});
  assert.match(gerar(semPonto).texto, /sem coordenadas/i);
});

test("I16: polígono com muitos vértices sai com os limites, e não com a lista", async () => {
  const c = hexagono(163.8851), muitos = [];
  c.slice(0, -1).forEach((v, k) => { for (let q = 0; q < 30; q++) muitos.push([v[0] + (c[k + 1][0] - v[0]) * q / 30, v[1] + (c[k + 1][1] - v[1]) * q / 30].map((x) => Number(x.toFixed(6)))); });
  muitos.push(muitos[0]);
  const t = await levantamento({ poligono: muitos }), l = gerar(contexto(t));
  limpo(l);
  l.tem("180 vértices");
  l.tem("GeoJSON");
  l.naoTem("Vértices do polígono");
  ["Limite norte", "Limite sul", "Limite leste", "Limite oeste"].forEach((s) => l.tem(s));
});

test("I16: uso e cultura: aptas nas lavouras, só pastagem e eucalipto na classe de pastagem, com a ressalva da amostra", async () => {
  const t = await levantamento(), ctx = contexto(t), z = t.imovel, l = gerar(ctx);
  const aptas = ctx.res.culturas.filter((c) => c.final === "Alta" || c.final === "Média").map((c) => c.nome);
  assert.ok(classe(z, 5).celulas && classe(z, 6).celulas && classe(z, 4).celulas, "o relevo de teste tem as três classes");
  assert.ok(aptas.length > 0);
  aptas.slice(0, 3).forEach((n) => l.tem(n.toLowerCase()));
  const g = z.glebas.lista.find((x) => x.com_ponto);
  if (g) l.tem("gleba " + g.n);
  assert.match(l.texto, /vale no ponto da amostra/);
});

test("L5: resumo e considerações finais dizem a área e as partes, sem o código do cadastro no meio da frase", async () => {
  const t = await levantamento(), z = t.imovel, ctx = contexto(t), r = R.resumo(ctx).texto, l = gerar(ctx), n = r.split(/\s+/).length;
  assert.ok(n <= 500, n + " palavras no resumo");
  assert.match(r, /A divisão por melhor uso do imóvel do CAR que contém a amostra, de 163,9 ha, indicou /);
  assert.ok(r.includes(R.fmt(classe(z, 5).ha + classe(z, 6).ha, 1) + " ha de lavouras") && !r.includes(CODIGO));
  const finais = l.brutos.slice(l.brutos.indexOf("CONSIDERAÇÕES FINAIS"), l.brutos.indexOf("REFERÊNCIAS")).join(" ");
  assert.match(finais, /A divisão por melhor uso do imóvel do CAR que contém a amostra, de 163,9 ha, resultou em/);
  assert.match(finais, /precisam de amostra própria/);
  assert.ok(!R.resumo(contexto(null)).texto.includes("divisão por melhor uso"));
});

test("L5: o laudo em texto traz uma linha com a origem, a área e as partes", async () => {
  const t = await levantamento(), z = t.imovel, txt = R.laudoTexto(contexto(t)), linha = txt.split("\n").find((s) => s.startsWith("*Imóvel"));
  assert.ok(linha, txt);
  assert.ok(linha.includes(CODIGO) && linha.includes("163,9 ha"));
  assert.ok(linha.includes(R.fmt(classe(z, 5).ha + classe(z, 6).ha, 1) + " ha"), linha);
  assert.ok(linha.includes(R.fmt(z.rl.exigida_ha, 1) + " ha"), linha);
  assert.ok(!/aprovad/i.test(linha));
  const j = R.laudoTexto(contexto(await levantamento({ fonte: "janela" })));
  assert.match(j.split("\n").find((s) => s.startsWith("*Imóvel")), /janela de 1 km/);
  assert.ok(!R.laudoTexto(contexto(null)).includes("*Imóvel"), "sem levantamento, sem linha");
});

test("L4: as referências possíveis incluem as do imóvel só quando há a divisão", async () => {
  const t = await levantamento(), chaves = (tl) => R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: tl }).map((r) => r.id);
  ["lepsch2015", "incra_sigef", "chamberlain2007", "snyder1987", "embrapa_amostragem"].forEach((id) => {
    assert.ok(chaves(t).includes(id), id);
    assert.ok(!chaves(Object.assign({}, t, { imovel: null })).includes(id), id);
  });
});
