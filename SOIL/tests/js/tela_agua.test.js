/* Cartão "Água no solo e irrigação" (docs/AGUA_SOLO_ESPEC.md, 6.1, I1 a I5; A37, A38 e A52): a entrada montada com a análise, o
 * mapa e o laboratório, o formulário, cada situação do resultado e o registro da loja `agua`. Nada aqui toca na página. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, COLETA, TABELAS, SEM_AGOSTO, SEM_ESTACAO, produto } = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const T = require(path.join(WEB, "tela_agua.js"));

const texto = (h) => h.replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const contar = (h, re) => (h.match(re) || []).length;
const limpo = (h) => assert.doesNotMatch(h, /undefined|NaN|null|\[object/);
const REVISAO = { numero: 2, resumo: "ab".repeat(32), aprovada_em: "2026-12-16T15:20:00Z", produtos: { agua_solo: produto() } };

function analise(op) {
  const im = imagemFicha(D, "2.5YR 3/6", 120, 90, 3);
  return motor.analisarPixels(im.rgb, { ...im, rgb: undefined, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 30, simulacoes: 0, ...op });
}
/* O que o app entrega ao cartão; `campos` completa o formulário vazio. */
function contexto(extra, campos) {
  return { id: "a1", res: analise(), cultura: "Milho", argila_lab: null, levantamento: null, terreno: null, revisao: REVISAO, coleta: COLETA, versao: "1.8.0",
    ...extra, campos: { ...T.vazios(), ...campos } };
}
const avaliar = (c) => G.avaliar(T.entrada(c), TABELAS);

// ------------------------------------------------------------------ entrada (I1, I2) --
test("a entrada junta a análise, a resposta de campo, o mapa e a revisão aprovada", () => {
  const res = analise({ relevo: "forte_ondulado", profundidade_solo: "ate_50", drenagem: "boa" });
  const lev = { municipio: { ibge: "2304103" }, pedologia: { codigo: "RL" } }, e = T.entrada(contexto({ res, levantamento: lev, terreno: { classe_relevo: "plano" } }));
  assert.equal(e.produto, REVISAO.produtos.agua_solo);
  assert.equal(e.revisao_aprovada, true);
  assert.deepEqual([e.coleta, e.cultura, e.fase, e.sistema, e.bioma], [COLETA, "Milho", "intermediaria", null, "Caatinga"]);
  assert.deepEqual(e.composicao, res.composicao);
  assert.deepEqual(e.classes, res.classes[0].codigo === "RL" ? [{ codigo: "RL", fonte: "imagem" }] : [{ codigo: res.classes[0].codigo, fonte: "imagem" }, { codigo: "RL", fonte: "mapa" }]);
  assert.deepEqual([e.municipio_ibge, e.relevo, e.campo], ["2304103", "forte ondulado", { profundidade: "ate_50", drenagem: "boa" }]);
  // sem resposta de campo, vale o relevo medido no mapa; a mesma classe no mapa e na imagem entra uma vez só
  const semCampo = contexto(), igual = { municipio: null, pedologia: { codigo: semCampo.res.classes[0].codigo } };
  const m = T.entrada({ ...semCampo, levantamento: igual, terreno: { classe_relevo: "suave ondulado" } });
  assert.deepEqual([m.relevo, m.municipio_ibge, m.classes.length], ["suave ondulado", null, 1]);
});

test("só a revisão aprovada entra no cálculo", () => {
  for (const revisao of [null, { ...REVISAO, aprovada_em: null }]) {
    const e = T.entrada(contexto({ revisao }));
    assert.deepEqual([e.produto, e.revisao_aprovada], [null, false]);
    assert.equal(avaliar(contexto({ revisao })).motivo, D.agua.textos.sem_revisao);
  }
  assert.equal(avaliar(contexto({ revisao: { ...REVISAO, produtos: {} } })).motivo, D.agua.textos.revisao_antiga);
});

test("os campos aceitam vírgula, o vazio é ausência e o texto inválido é recusado", () => {
  const e = T.entrada(contexto(null, { areia: "400", silte: " 400,0 ", argila: "200", fase: "final", sistema: "gotejamento", ecw: "1,2", ras: "4", cees: "", pst: "3.5", zr: "0,8" }));
  assert.deepEqual(e.granulometria, { areia: 400, silte: 400, argila: 200 });
  assert.deepEqual([e.fase, e.sistema, e.agua, e.solo_quimica, e.zr_informada], ["final", "gotejamento", { ecw: 1.2, ras: 4 }, { cees: null, pst: 3.5 }, 0.8]);
  for (const [campo, valor, motivo] of [["ecw", "alta", /CE da água/], ["ras", "x", /RAS da água/], ["cees", "-1", /extrato de saturação/], ["pst", "120", /PST/], ["zr", "5", /Zr informada/],
    ["argila", "20 a 30", /argila: informe/]]) {
    assert.match(G.conferirEntrada(T.entrada(contexto(null, { [campo]: valor })), TABELAS), motivo, campo);
  }
});

test("a argila do laboratório, em %, preenche o campo em g/kg até a pessoa digitar outra", () => {
  assert.equal(T.entrada(contexto({ argila_lab: 18.3 })).granulometria.argila, 183);
  assert.equal(T.valorDoCampo("argila", contexto({ argila_lab: 18.3 })), "183");
  assert.equal(T.entrada(contexto({ argila_lab: 18.3 }, { argila: "250" })).granulometria.argila, 250);
  assert.equal(T.valorDoCampo("argila", contexto({ argila_lab: 18.3 }, { argila: "250,5" })), "250,5");
  assert.equal(avaliar(contexto({ argila_lab: 18.3 })).ad.origem, "argila_medida");
  assert.equal(avaliar(contexto()).ad.origem, "estimativa");
});

// --------------------------------------------------------------------- formulário (I1, I5) --
test("formulário: um rótulo com unidade por campo, a fase marcada e todos os sistemas da ANA", () => {
  const h = T.formulario(contexto({ argila_lab: 25 }, { fase: "inicial", sistema: "pivo_central", ecw: '1,2"' }), D.agua);
  limpo(h);
  for (const [id, unidade] of [["areia", "g/kg"], ["silte", "g/kg"], ["argila", "g/kg"], ["ecw", "dS/m"], ["ras", "mmol/L"], ["cees", "dS/m"], ["pst", "%"], ["zr", "m"]]) {
    const m = h.match(new RegExp(`<label class="campo"><span>([^]*?)</span><input[^>]*data-agua="${id}"`));
    assert.ok(m && texto(m[1]).includes(unidade), id);
  }
  assert.equal(contar(h, /inputmode="decimal"/g), 8);
  assert.match(h, /data-agua="argila"[^>]*value="250"/);
  assert.match(h, /value="1,2&quot;"/);
  assert.equal(contar(h, /role="radio"/g), 3);
  assert.match(h, /data-agua-fase="inicial" aria-checked="true"/);
  assert.equal(contar(h, /<option /g), D.agua.sistemas.length + 1);
  assert.match(h, /<option value="pivo_central" selected>/);
  assert.match(h, /<option value="">Comparar todos<\/option>/);
  assert.ok(D.agua.sistemas.every((s) => h.includes(s.nome)));
  assert.match(texto(h), /10% do chão/);   // a ajuda diz como reconhecer cada fase (FAO-56, capítulo 5)
  assert.match(T.formulario(contexto(), D.agua), /<option value="" selected>Comparar todos/);
});

// ---------------------------------------------------------------------- resultado (I3, I4) --
test("A37 resultado: decisão, água que resta, zonas, ET0, evaporação, manejo, mês crítico, sais e alertas", () => {
  const c = contexto(null, { areia: "400", silte: "400", argila: "200", ecw: "1,2", ras: "4" }), r = avaliar(c), h = T.resultado(r, c), t = texto(h);
  assert.equal(r.situacao, "ok");
  limpo(h);
  assert.match(h, /<p class="destaque">Irrigar<\/p>/);
  assert.ok(t.includes(R.agua.textoDecisao(r)), "a frase é a do laudo");
  assert.match(t, /Milho, fase intermediária · situação em 15\/12\/2026, véspera da coleta/);
  const z = r.irrigacao_zona, dr = R.agua.entre(z.final.lo, z.final.hi, 1);
  for (const x of [dr + " mm", R.fmt(z.decisao.raw_ref, 1) + " mm", R.fmt(z.taw, 0) + " mm", "com raízes até 0,6 m", R.fmt(r.et0.et0_media, 1) + " mm/dia", "117 de 120 dias",
    R.fmt(r.etc.media, 1) + " mm/dia", R.fmt(r.manejo.lamina_media, 1) + " mm", "outubro", R.fmt(r.plano.meses[9].necessidade, 0) + " mm", "leve a moderada", R.pct(r.manejo.lr, 1)]) {
    assert.ok(t.includes(x), x);
  }
  assert.match(t, /Evaporação do solo nu [\d,]+/);
  assert.match(t, /Água que resta na zona das raízes/);
  // o solo em três linhas curtas: a classe com a origem, as três frações e quanto ele guarda
  assert.match(t, /Textura [^()]+ \(laboratório\) Areia, silte e argila 400, 400 e 200 g\/kg O solo guarda \(água disponível, AD\) [\d,]+ mm por cm/);
  // os doze sistemas, com a lâmina por irrigação e o volume por ano
  assert.equal(contar(h, /<tr><td>[^<]+<\/td><td>\d+%<\/td><td>/g), 12);
  const got = r.manejo.sistemas.find((s) => s.id === "gotejamento"), ano = r.plano.brutos.find((s) => s.id === "gotejamento");
  assert.ok(t.includes(`Gotejamento 95% ${R.fmt(got.total_bruto / r.manejo.n, 1)} ${R.agua.milhar(ano.m3_ha)}`), "gotejamento");
  for (const a of r.alertas) assert.ok(t.includes(a.texto), a.tema);
  // com as raízes na mesma profundidade, a lavoura sem irrigação não repete a linha; com raízes mais fundas, ela aparece
  assert.doesNotMatch(t, /Na lavoura sem irrigação/);
  const fundo = contexto({ cultura: "Caju" }, { areia: "400", silte: "400", argila: "200" }), rf = avaliar(fundo);
  assert.ok(texto(T.resultado(rf, fundo)).includes("Na lavoura sem irrigação, com raízes até 1,0 m TAW de " + R.fmt(rf.sequeiro.taw, 0) + " mm"));
});

test("A64 o cartão mostra a ET0 antes da correção, a conta de cada mês, as estações e o erro medido na região", () => {
  const c = contexto(), r = avaliar(c), f = R.fmt, h = T.resultado(r, c), t = texto(h), V = D.ajuste_et0.validacao.regioes.NE;
  assert.ok(t.includes(`Antes da correção pelas estações do INMET ${f(r.et0.nasa.et0_media, 1)} mm/dia, com o vento da NASA (${f(r.et0.nasa.u2_media, 1)} m/s, contra ${f(r.et0.u2_media, 1)} m/s nas estações)`));
  r.clima.meses.forEach((m, i) => {
    const k = r.ajuste.meses[i];
    assert.ok(t.includes(`${R.agua.mes(i + 1)} ${f(m.et0_nasa_mm_dia, 1)} ${f(m.u2_nasa, 1)} → ${f(k.u2, 1)} ${f(k.fator, 2)} ${f(m.et0_mm_dia, 1)}`), R.agua.mes(i + 1));
  });
  assert.ok(t.includes("Crateús (CE), a 1 km (" + R.pct(r.ajuste.estacoes[0].peso) + ")"), "a estação de maior peso");
  assert.ok(t.includes(`o laudo traz as ${r.ajuste.estacoes.length}`));
  assert.ok(t.includes(`Na região Nordeste, o erro típico da ET0 do mês foi de ${f(V.com.mediano_pct, 1)}% com a correção e de ${f(V.sem.mediano_pct, 1)}% sem ela`));
  assert.match(t, /a chuva dela não substitui um pluviômetro/);
  assert.match(h, /<details class="lab"><summary>Como a ET0 foi corrigida<\/summary>/);
  // mês sem estação: traço no vento e no fator, e a ET0 da NASA
  const p = G.avaliar(T.entrada(c), SEM_AGOSTO), tp = texto(T.resultado(p, c)), ago = p.clima.meses[7];
  assert.ok(tp.includes(`agosto ${f(ago.et0_nasa_mm_dia, 1)} ${f(ago.u2_nasa, 1)} – ${f(ago.et0_nasa_mm_dia, 1)}`), "agosto");
  assert.match(tp, /No mês com traço não há estação por perto: ficou a ET0 da NASA/);
  // lugar sem estação: só o aviso
  const s = G.avaliar(T.entrada(c), SEM_ESTACAO), hs = T.resultado(s, c), ts = texto(hs);
  assert.ok(ts.includes(D.ajuste_et0.textos.sem_estacao));
  assert.doesNotMatch(ts, /Antes da correção|Como a ET0 foi corrigida/);
  [h, T.resultado(p, c), hs].forEach(limpo);
});

test("com o sistema escolhido, só ele; sem dados da água, o cartão pede a medida", () => {
  const c = contexto(null, { sistema: "gotejamento" }), h = T.resultado(avaliar(c), c), t = texto(h);
  assert.equal(contar(h, /<tr><td>[^<]+<\/td><td>\d+%<\/td><td>/g), 1);
  assert.match(t, /Sais da água não avaliados: informe a CE da água/);
  assert.match(t, /\(estimativa pela imagem\)/);
});

test("cada decisão tem o seu título, e a água que resta só aparece com a faixa fechada", () => {
  const c = contexto(null, { areia: "400", silte: "400", argila: "200" }), r = avaliar(c);
  const com = (troca) => { const x = JSON.parse(JSON.stringify(r)); troca(x.irrigacao_zona, x.irrigacao_zona.decisao); const h = T.resultado(x, c); limpo(h); return h; };
  const aguardar = com((z, d) => Object.assign(d, { acao: "aguardar", dias: [2.1, 2.4], lamina: null }));
  assert.match(aguardar, /<p class="destaque">Aguardar<\/p>/);
  assert.match(texto(aguardar), /Água que resta na zona das raízes \d+%/);
  const medir = com((z, d) => { d.acao = "medir"; z.dias[z.dias.length - 1].convergiu = false; });
  assert.match(medir, /<p class="destaque">Medir a umidade antes de irrigar<\/p>/);
  assert.doesNotMatch(medir, /Água que resta/);
  const sem = com((z, d) => Object.assign(d, { acao: "indeterminada", raw_ref: null, p_ref: null, etc_ref: null, lamina: null, dias: null }));
  assert.match(sem, /<p class="destaque">Sem decisão<\/p>/);
  assert.doesNotMatch(sem, /Água que resta|RAW/);
});

test("arroz inundado e cultura sem parâmetro: sem balanço, mas com a ET0, a evaporação e os sais", () => {
  for (const [cultura, titulo] of [["Arroz irrigado", "Manter a lâmina de inundação"], ["Eucalipto", "Sem decisão"]]) {
    const c = contexto({ cultura }, { ecw: "1,2", ras: "4" }), r = avaliar(c), h = T.resultado(r, c), t = texto(h);
    limpo(h);
    assert.ok(h.includes(`<p class="destaque">${titulo}</p>`), cultura);
    assert.ok(t.includes(R.fmt(r.et0.et0_media, 1) + " mm/dia"));
    assert.match(t, /Evaporação do solo nu/);
    assert.match(t, /leve a moderada/);
    assert.doesNotMatch(t, /TAW/);
  }
});

test("A38 sem cálculo: diz por quê e o que fazer, com o caminho até a consulta", () => {
  const sem = contexto({ revisao: null }), h = T.resultado(avaliar(sem), sem);
  assert.match(texto(h), /Faça a consulta "Na coleta" e aprove a revisão para calcular o balanço/);
  assert.match(h, /data-ir="cartao-meteo"/);
  const fora = contexto({ revisao: { ...REVISAO, produtos: { agua_solo: { estado: "indisponivel", motivo: "sem internet" } } } });
  assert.match(texto(T.resultado(avaliar(fora), fora)), /sem internet[^]*refaça a consulta “Na coleta”/i);
  const errado = contexto(null, { areia: "400", silte: "400", argila: "100" }), he = T.resultado(avaliar(errado), errado);
  assert.match(he, /<p class="erro" role="alert">[^<]*somar 1000 g\/kg/);
  assert.doesNotMatch(texto(he), /emita o laudo/);
  [h, he].forEach(limpo);
  // o dado errado é avisado também antes da consulta, junto com o que falta (I3)
  const antes = contexto({ revisao: null }, { pst: "120" }), x = T.calcular(antes, TABELAS), ha = T.resultado(x.r, antes, x.invalido);
  assert.match(ha, /<p class="erro" role="alert">PST[^<]*0 a 100%/);
  assert.match(texto(ha), /Faça a consulta/);
  assert.equal(T.situacao(x.r, antes, x.invalido), "Corrija o dado para calcular.");
  assert.equal(T.calcular(sem, TABELAS).invalido, null);
});

test("o cartão sem coordenadas não pede dados que não poderia usar", () => {
  const h = T.cartao(contexto({ res: analise({ lat: null, lon: null }) }), D.agua);
  limpo(h);
  assert.match(texto(h), /Sem coordenadas/);
  assert.doesNotMatch(h, /<input|<select/);
  const com = T.cartao(contexto(), D.agua);
  assert.match(com, /<section class="cartao" id="cartao-agua"><h2>Água no solo e irrigação<\/h2>/);
  assert.match(com, /id="agua-situacao" role="status"/);
  assert.match(com, /id="agua-resultado"/);
});

// ------------------------------------------------------------------------ mensagem e registro --
test("a mensagem diz de que revisão e de que cultura é o cálculo, ou o que falta", () => {
  const c = contexto();
  assert.equal(T.situacao(avaliar(c), c), "Calculado para Milho com a revisão 2 da consulta.");
  const sem = contexto({ revisao: null });
  assert.equal(T.situacao(avaliar(sem), sem), "Ainda não calculado: falta a revisão aprovada.");
  const errado = contexto(null, { ecw: "x" });
  assert.equal(T.situacao(avaliar(errado), errado), "Corrija o dado para calcular.");
});

test("A52 o registro da loja agua traz o que foi digitado, a revisão usada e o resumo do resultado, sem a série", () => {
  const c = contexto(null, { ecw: "1,2", sistema: "gotejamento" }), r = avaliar(c), x = T.registro(r, c, "2026-12-16T16:00:00Z");
  assert.deepEqual([x.id, x.salvo_em, x.app_versao, x.cultura, x.revisao], ["a1", "2026-12-16T16:00:00Z", "1.8.0", "Milho", { numero: 2, resumo: REVISAO.resumo }]);
  assert.deepEqual(x.campos, c.campos);
  assert.equal(x.resultado.situacao, "ok");
  assert.deepEqual(x.resultado.decisao, r.irrigacao_zona.decisao);
  assert.deepEqual([x.resultado.taw, x.resultado.et0_media, x.resultado.manejo.lamina_media], [r.irrigacao_zona.taw, r.et0.et0_media, r.manejo.lamina_media]);
  // para a auditoria: a ET0 só com a NASA, a versão da tabela e as estações que a corrigiram
  assert.equal(x.resultado.et0_nasa_media, r.et0.nasa.et0_media);
  assert.deepEqual(x.resultado.ajuste, { versao: D.ajuste_et0.versao, situacao: "ok", estacoes: r.ajuste.estacoes.map((e) => e.codigo) });
  assert.deepEqual(x.resultado.entrada, r.entrada);
  assert.ok(JSON.stringify(x).length < 12000, "sem a série de 120 dias: " + JSON.stringify(x).length);
  assert.doesNotThrow(() => structuredClone(x));
  // sem nada digitado e sem cálculo não há o que guardar; com um dado digitado, há
  const sem = contexto({ revisao: null }), digitado = contexto({ revisao: null }, { pst: "3" });
  assert.deepEqual([T.guardavel(avaliar(sem), sem), T.guardavel(avaliar(digitado), digitado), T.guardavel(r, c)], [false, true, true]);
  assert.deepEqual([T.registro(avaliar(digitado), digitado, "x").campos.pst, T.registro(avaliar(digitado), digitado, "x").revisao], ["3", null]);
});

test("a loja agua acompanha o cartão: não repete o que não mudou, e o dado apagado some também do registro", () => {
  const nos = {}, gravados = [], ouvintes = {};
  const no = () => ({ textContent: "", innerHTML: "", value: "", addEventListener(tipo, f) { ouvintes[tipo] = f; }, parentNode: { querySelector: () => no() } });
  const $ = (id) => (nos[id] = nos[id] || no());
  let revisao = null;
  const tela = T.iniciar({ $, TABELAS, marcarRadio() {}, banco: { salvarAgua: (x) => { gravados.push(x); } }, contexto: () => { const { campos, ...c } = contexto({ revisao }); return c; } });
  const digitar = (campo, value) => ouvintes.change({ target: { value, getAttribute: () => campo } });
  tela.definir(null); tela.bloco(); tela.atualizar();
  assert.equal(gravados.length, 0, "formulário vazio e sem cálculo");
  digitar("pst", "120"); digitar("pst", "");
  assert.deepEqual(gravados.map((x) => x.campos.pst), ["120", ""]);
  revisao = REVISAO;
  tela.atualizar(); tela.atualizar();
  assert.equal(gravados.length, 3, "o mesmo cálculo não é gravado de novo");
  assert.equal(tela.doLaudo().resultado.situacao, "ok");
  // reaberta, a análise traz os campos dela e não regrava o que já está guardado
  digitar("ecw", "1,2");
  const guardado = JSON.parse(JSON.stringify(gravados[gravados.length - 1]));
  gravados.length = 0;
  tela.definir(guardado);
  assert.match(tela.bloco(), /data-agua="ecw" value="1,2"/);
  tela.atualizar();
  assert.equal(gravados.length, 0);
});
