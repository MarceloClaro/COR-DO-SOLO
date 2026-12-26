/* Conferência dos números do laudo por outro caminho (docs/PROVAS_ESPEC.md, camada E). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const Agua = require(path.join(WEB, "agua.js")), V = require(path.join(WEB, "verificacao.js"));
const copia = (x) => structuredClone(x);
const TODAS = ["classe", "soma", "ordem", "conjunto", "partes", "fracoes", "calcario", "et0", "faixa", "decisao", "manejo", "conta_agua", "bruta", "sais", "evaporacao", "plano", "ano", "chuva", "area", "divisao",
  "calcario_horta"];

/* O que o laudo entrega à conferência, com tudo preenchido (Crateús, milho, água salobra, janela de 1 km). */
async function completo(op) {
  const x = Object.assign({ cor: "5YR 4/6", analise: {}, agua: { ecw: 1.2, ras: 4 }, extra: {} }, op), im = imagemFicha(D, x.cor, 120, 90, 3);
  const res = motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30,
    drenagem: "boa", profundidade_solo: "mais_de_100" }, x.extra));
  const e = AG.entrada({ composicao: res.composicao, municipio_ibge: "2304103", agua: x.agua, classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }] });
  const agua = Agua.avaliar(e, AG.TABELAS), territorio = await levantamento({ fonte: "janela" });
  const ctx = { res, analise: x.analise, amostra: "V-01", data: "2026-12-16T18:00:00Z", app: D.autor, prnt: 80, cultura: "Milho", territorio, agua: { resultado: agua } };
  const h = R.hortalicas.calcular(ctx), alface = h.r.lista.find((a) => a.id === "alface");
  return { res, classes: D.classes, cultura: "Milho", correcao: motor.recomendar(res, "Milho", x.analise, 80, 20), agua, produto: e.produto, integrada: R.cruzamentos.calcular(ctx).r, imovel: territorio.imovel,
    horta: { nome: "alface", dose: alface.calcario.dose, v2: alface.calcario.v2, v: h.e.v, t: h.e.t, prnt: h.e.prnt } };
}

test("com tudo preenchido, as 21 contas são refeitas e conferem", async () => {
  const r = V.verificar(await completo());
  assert.deepEqual(r.itens.map((i) => i.id), TODAS);
  assert.deepEqual(r.falhas.map((i) => [i.id, i.laudo, i.refeito, i.caminho]), []);
  r.itens.forEach((i) => {
    assert.ok(i.nome && i.caminho && i.grupo, i.id);
    assert.doesNotMatch([i.nome, i.caminho, V.escrever(i, "laudo"), V.escrever(i, "refeito")].join(" "), /undefined|NaN|null|\[object|Infinity/);
  });
  const de = (id) => r.itens.find((i) => i.id === id);
  // a forma com resistências e a química do calcário não repetem o número: chegam perto por constantes que não foram arredondadas
  const et0 = de("et0"), cal = de("calcario");
  assert.match(cal.caminho, /50,04 g de CaCO₃ por mol de carga/);
  assert.ok(et0.refeito !== et0.laudo && Math.abs(et0.refeito / et0.laudo - 1) < 0.01, "ET0: " + et0.laudo + " e " + et0.refeito);
  assert.ok(cal.refeito !== cal.laudo && Math.abs(cal.refeito / cal.laudo - 1) < 0.002, "calcário: " + cal.laudo + " e " + cal.refeito);
  assert.equal(V.escrever(de("soma"), "laudo"), "100,0%");
  assert.match(V.escrever(de("faixa"), "laudo"), /^\d+,\d a \d+,\d mm$/);
  assert.equal(V.escrever(de("decisao"), "refeito"), "irrigar");
});

test("a segunda conta do calcário é refeita pela química, em solo arenoso e nos outros", async () => {
  const Criterios = require(path.join(WEB, "criterios.js")), base = await completo();
  const de = (a) => V.verificar(Object.assign({}, base, { contraprova: Criterios.calagem(a, 80, D.criterios_sibcs) })).itens.find((i) => i.id === "contraprova");
  [{ v_pct: 20, ctc_t: 8, m_pct: 45, argila: 40 }, { v_pct: 20, ctc_t: 8, m_pct: 45, argila: 40, k: 60 }, { v_pct: 12, ctc_t: 3, m_pct: 60, argila: 9 }, { v_pct: 60, ctc_t: 2, m_pct: 0, argila: 9 },
    { v_pct: 90, ctc_t: 12, m_pct: 0, argila: 50 }].forEach((a) => {
    const i = de(a);
    assert.ok(i.ok, JSON.stringify([a, i.laudo, i.refeito]));
    assert.ok(i.laudo === 0 ? i.refeito === 0 : i.refeito !== i.laudo, "a química não repete a constante do livro");
    assert.match(i.caminho, a.argila < 15 ? /a maior parcela entre/ : /o dobro do alumínio mais/);
  });
  assert.equal(de({ v_pct: 20 }), undefined);
  const x = copia(Object.assign({}, base, { contraprova: Criterios.calagem({ v_pct: 20, ctc_t: 8, m_pct: 45, argila: 40 }, 80, D.criterios_sibcs) }));
  x.contraprova.dose *= 1.02;
  assert.deepEqual(V.verificar(x).falhas.map((i) => i.id), ["contraprova"]);
});

test("um número alterado no laudo aparece como conta que não confere", async () => {
  const base = await completo(), ultimo = base.agua.et0.serie.map((d) => d.et0 !== null).lastIndexOf(true);
  const MUDANCAS = {
    classe: (x) => { x.res.classes[0].prob *= 1.02; }, soma: (x) => { x.res.fora_lista += 0.01; }, ordem: (x) => { x.res.ordens[0].prob += 0.01; }, conjunto: (x) => { x.res.conjunto.classes.pop(); },
    partes: (x) => { x.res.grupos[0].prop += 0.01; }, fracoes: (x) => { x.res.composicao.silte.est += 1; }, calcario: (x) => { x.correcao.calagem.dose_t_ha *= 1.02; },
    et0: (x) => { x.agua.et0.serie[ultimo].et0 *= 1.03; }, faixa: (x) => { x.agua.irrigacao_zona.final.lo -= 1; }, decisao: (x) => { x.agua.irrigacao_zona.decisao.acao = "aguardar"; },
    manejo: (x) => { x.agua.manejo.total_liquido += 1; }, conta_agua: (x) => { x.agua.manejo.percolacao += 1; }, bruta: (x) => { x.agua.manejo.sistemas[3].total_bruto *= 1.02; },
    sais: (x) => { x.agua.salinidade.lixiviacao.lr *= 1.05; }, evaporacao: (x) => { x.agua.evaporacao.total[1] *= 0.5; }, plano: (x) => { x.agua.plano.total_liquido += 5; },
    ano: (x) => { x.integrada.balanco.meses[2].eta += 1; }, chuva: (x) => { x.integrada.chuva.pci += 0.5; }, area: (x) => { x.imovel.area_ha *= 1.02; },
    divisao: (x) => { x.imovel.glebas.lista[0].ha += 0.5; }, calcario_horta: (x) => { x.horta.dose[1] *= 1.02; }
  };
  assert.deepEqual(Object.keys(MUDANCAS), TODAS);
  for (const id of TODAS) {
    const x = copia(base);
    MUDANCAS[id](x);
    const ruins = V.verificar(x).falhas.map((i) => i.id);
    assert.ok(ruins.includes(id), id + " devia falhar; falharam: " + ruins.join(", "));
  }
});

test("conta que quebra no meio não passa em silêncio nem derruba o laudo", async () => {
  const x = await completo();
  x.res.conta.fatores = null;
  const r = V.verificar(x), item = r.itens.find((i) => i.id === "classe");
  assert.equal(item.ok, false);
  assert.match(item.caminho, /^A conta não pôde ser refeita/);
  assert.equal(V.escrever(item, "refeito"), "–");
});

test("só a foto: ficam as contas que existem, e nada é inventado", async () => {
  const { res, classes } = await completo();
  const r = V.verificar({ res, classes, cultura: "Milho", correcao: motor.recomendar(res, "Milho", {}, 80, 20) });
  assert.deepEqual(r.itens.map((i) => i.id), TODAS.slice(0, 7));
  assert.deepEqual(r.falhas, []);
});

test("solos, águas e respostas diferentes continuam conferindo", async () => {
  const casos = [
    { cor: "2.5YR 3/6", analise: { v_pct: 32, ctc_t: 9.5, ph: 5.2 }, agua: { ecw: null, ras: null }, extra: { textura: "argilosa", relevo: "ondulado" } },
    { cor: "10YR 6/2", agua: { ecw: 3, ras: 8 }, extra: { textura: "arenosa", drenagem: "ma", umidade: "seco" } },
    { cor: "7.5YR 5/4", analise: { v_pct: 85, ctc_t: 6 }, extra: { textura: null, drenagem: null, profundidade_solo: null } },
    { cor: "10YR 3/1", analise: { ph: 6.8, v_pct: 30, ctc_t: 9 }, extra: { lat: null, lon: null } }
  ];
  for (const c of casos) {
    const r = V.verificar(await completo(c));
    assert.deepEqual(r.falhas.map((i) => [c.cor, i.id, i.laudo, i.refeito, i.caminho]), []);
    assert.ok(r.n >= 18, c.cor + ": " + r.n);
  }
});

test("dias sem chuva ou sem ET0 registradas: a faixa e a decisão seguem os dois casos possíveis", async () => {
  const produto = copia(AG.entrada({}).produto), v = produto.diario.valores;
  [30, 31, 100, 110].forEach((i) => { v.PRECTOTCORR[i] = null; });
  [12, 95, 111].forEach((i) => { v.T2M_MAX[i] = null; });
  const base = await completo(), agua = Agua.avaliar(AG.entrada({ produto, municipio_ibge: "2304103", agua: { ecw: 1.2, ras: 4 } }), AG.TABELAS);
  assert.equal(agua.situacao, "ok");
  const r = V.verificar(Object.assign(base, { agua, produto }));
  assert.deepEqual(r.falhas.map((i) => [i.id, i.laudo, i.refeito]), []);
});

test("robustez: a decisão é refeita em 27 combinações do que entrou, e sem erro nenhum é a do laudo", async () => {
  const { agua } = await completo(), r = V.robustez(agua, 0.119);
  assert.equal(r.total, 27);
  assert.equal(r.conta.irrigar + r.conta.aguardar + r.conta.medir, 27);
  assert.equal(r.iguais, r.conta[agua.irrigacao_zona.decisao.acao]);
  // série seca de Crateús, no fim da estação seca: a decisão não depende do erro dos dados
  assert.deepEqual([r.acao, r.iguais], ["irrigar", 27]);
  // uma chuva que enche o solo, cada vez mais perto do fim: a decisão passa de irrigar a medir e a aguardar, e no meio parte das combinações discorda
  const vistas = new Set(), divididas = [];
  for (let k = 108; k < 119; k++) {
    const produto = copia(AG.entrada({}).produto);
    produto.diario.valores.PRECTOTCORR[k] = 200;
    const a = Agua.avaliar(AG.entrada({ produto, municipio_ibge: "2304103" }), AG.TABELAS), x = V.robustez(a, 0.119);
    assert.equal(x.iguais, x.conta[a.irrigacao_zona.decisao.acao]);
    vistas.add(x.acao);
    if (x.iguais < 27) divididas.push(k);
  }
  assert.deepEqual([...vistas].sort(), ["aguardar", "irrigar", "medir"]);
  assert.ok(divididas.length > 0 && divididas.length < 11, divididas.join());
  assert.equal(V.robustez(null, 0.1), null);
  assert.equal(V.robustez({ situacao: "sem_parametro" }, 0.1), null);
});

test("a conferência não chama os módulos que fizeram as contas", () => {
  const fonte = fs.readFileSync(path.join(WEB, "verificacao.js"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(fonte, /require\(|raiz\.Geo(?!Verificacao)|GeoMotor|GeoAgua|GeoAgro|GeoCruza|GeoHorta|GeoImovel/);
  assert.doesNotMatch(fonte, /=>|\blet\b|\bconst\b|`/, "ES5, como o resto do app");
});
