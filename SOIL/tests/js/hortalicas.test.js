/* Hortaliças para horta escolar e agricultura familiar (web/hortalicas.js, docs/HORTALICAS_ESPEC.md). */
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const AG = require("./_agua");
const { levantamento } = require("./_imovel");

const { D, motor } = iniciar();
const H = require(path.join(WEB, "hortalicas.js")), Agua = require(path.join(WEB, "agua.js")), Agro = require(path.join(WEB, "agro.js"));
const TAB = D.hortalicas, TODAS = TAB.hortalicas, REGIOES = ["S", "SE", "NE", "CO", "N"];
const perto = (a, b, folga = 1e-9) => assert.ok(Math.abs(a - b) <= folga, a + " ≠ " + b);
const planta = (id) => TODAS.filter((h) => h.id === id)[0];
const doze = (x) => Array(12).fill(x);
const PIOR = { indicada: 0, manejo: 1, nao_indicada: 2 };

/* Local bom em tudo: Latossolo médio, profundo, plano, com laboratório e 23 °C o ano inteiro. */
function local(extra) {
  return Object.assign({ regiao: "SE", clima: { tmed: doze(23), tmin: doze(17), et0_dia: doze(4), et0: doze(120), chuva: doze(50), chuva_origem: "ano_seco" }, altitude: 900, textura: "media",
    drenagem: "boa", profundidade: "profundo", declive: 3, pedras: false, classe_sodica: false, ece: 0.5, pst: 2, v: 40, t: 8, ph: 5.4, prnt: 80, ad: 1.2 }, extra || {});
}
const avaliar = (id, extra) => H.avaliar(planta(id), local(extra), TAB);
const fator = (r, id) => r.fatores.filter((f) => f.id === id)[0];

test("tabela: 48 hortaliças completas, com época nas cinco regiões, limites em ordem e fontes que se encaixam", () => {
  assert.strictEqual(TODAS.length, 48);
  assert.strictEqual(new Set(TODAS.map((h) => h.id)).size, 48);
  assert.strictEqual(new Set(TODAS.map((h) => h.nome)).size, 48);
  TODAS.forEach((h) => {
    const [a, b, c, d] = h.temp;
    assert.ok(a < b && b < c && c < d, h.id + " temperatura");
    assert.ok(h.textura.otima.length && h.textura.otima.every((t) => h.textura.aceita.includes(t)), h.id + " textura");
    assert.ok(h.tipos.length === 1 ? h.tipos[0].tipo === null : h.tipos.map((t) => t.tipo).join() === "de inverno,de verão", h.id);
    h.tipos.forEach((t) => {
      assert.deepStrictEqual(Object.keys(t.meses).sort(), REGIOES.slice().sort());
      REGIOES.forEach((r) => assert.ok(t.meses[r].every((m) => m >= 1 && m <= 12) && new Set(t.meses[r]).size === t.meses[r].length));
      assert.ok(t.ciclo[0] <= t.ciclo[1] && t.ciclo[0] >= 25);
    });
    assert.ok(REGIOES.some((r) => h.tipos.some((t) => t.meses[r].length)), h.id + " sem região");
    assert.ok(h.plantio.linhas > 0 && h.plantio.plantas > 0 && h.plantio.como && h.cuidado.endsWith("."), h.id);
    if (h.kc) assert.ok(h.kc[0] <= h.kc[1] && h.zr[0] <= h.zr[1] && h.p > 0 && h.p < 1, h.id);
    if (h.sais.limiar) assert.ok(h.sais.limiar[0] > 0 && h.sais.b[1] > 0, h.id);
  });
  assert.ok(planta(TAB.referencia.agua).kc && ["S", "MS"].every((k) => planta(TAB.referencia.sais[k]).sais.limiar));
  // as 27 unidades da federação aparecem uma vez
  assert.strictEqual(new Set(REGIOES.flatMap((r) => TAB.regioes[r])).size, 27);
});

test("duas fontes de temperatura: toda hortaliça que a UFV classifica como de clima frio ou ameno tem ótimo da FAO ou limite da Embrapa até 25 °C", () => {
  const frias = TODAS.filter((h) => h.clima === "frio" || h.clima === "ameno");
  assert.ok(frias.length > 20);
  frias.forEach((h) => assert.ok(h.temp[2] <= 25 || h.tipos[0].amena_max === 25, h.id));
  // e nenhuma de clima quente perde o calor, menos o chuchu, que a Embrapa descreve como de temperatura amena
  assert.deepStrictEqual(TODAS.filter((h) => h.clima === "quente" && h.tipos[0].amena_max).map((h) => h.id), ["chuchu"]);
});

test("temperatura: o trapézio vale 0 nos limites absolutos, 1 na faixa ótima, meio no meio da rampa, e nunca salta", () => {
  const L = [5, 12, 21, 30];
  [[5, 0], [4, 0], [8.5, 0.5], [12, 1], [18, 1], [21, 1], [25.5, 0.5], [30, 0], [35, 0]].forEach(([t, s]) => perto(H.aptidaoTermica(t, L), s));
  for (let t = 0, antes = 0; t < 40; t += 0.01) {
    const s = H.aptidaoTermica(t, L);
    assert.ok(s >= 0 && s <= 1 && Math.abs(s - antes) < 0.01 / 7 + 1e-9);
    antes = s;
  }
});

test("ciclo e região: os meses no campo dão a volta no ano, e a região vem da sigla do estado", () => {
  assert.deepStrictEqual(H.mesesDoCiclo(12, 90, TAB), [12, 1, 2]);
  assert.deepStrictEqual(H.mesesDoCiclo(3, 30, TAB), [3]);
  assert.deepStrictEqual(H.mesesDoCiclo(3, 31, TAB), [3, 4]);
  assert.strictEqual(H.mesesDoCiclo(5, 360, TAB).length, 12);
  assert.deepStrictEqual(["CE", "SP", "RS", "GO", "AM", "XX", null].map((u) => H.regiaoDe(u, TAB)), ["NE", "SE", "S", "CO", "N", null, null]);
});

test("local bom: hortaliça de clima ameno sai indicada, com os meses da época oficial e só eles", () => {
  const r = avaliar("tomate");
  assert.strictEqual(r.veredito, "indicada");
  assert.ok(r.fatores.every((f) => f.nivel === 0));
  TODAS.forEach((h) => REGIOES.forEach((regiao) => {
    const a = H.avaliar(h, local({ regiao }), TAB), oficiais = new Set(h.tipos.flatMap((t) => t.meses[regiao]));
    a.meses.forEach((m, i) => assert.strictEqual(m !== null, oficiais.has(i + 1), h.id + regiao + (i + 1)));
  }));
});

test("época: região não recomendada, calor, frio e noites quentes impedem, cada um com o seu motivo", () => {
  const motivo = (r) => [r.veredito, fator(r, "epoca").motivo];
  assert.deepStrictEqual(motivo(avaliar("acelga", { regiao: "NE" })), ["nao_indicada", "regiao"]);
  const clima = (tmed, tmin) => ({ clima: Object.assign(local().clima, { tmed: doze(tmed), tmin: doze(tmin) }) });
  assert.deepStrictEqual(motivo(avaliar("couve", clima(31, 19))), ["nao_indicada", "calor"]);
  assert.deepStrictEqual(motivo(avaliar("quiabo", clima(11, 6))), ["nao_indicada", "frio"]);
  // batata: 22 °C de média servem, mas noites de 20,5 °C por mais de 60 dias não deixam formar os tubérculos
  assert.deepStrictEqual(motivo(avaliar("batata", clima(22, 20.5))), ["nao_indicada", "noites"]);
  assert.strictEqual(avaliar("batata", clima(22, 19)).veredito, "indicada");
  // calor acima do ideal, sem passar do limite: com cuidado; a alface de verão entra quando o calor aperta
  const a = avaliar("alface", clima(27, 20)), b = avaliar("alface", clima(18, 12));
  assert.deepStrictEqual([a.veredito, fator(a, "epoca").motivo, a.meses[3].tipo], ["manejo", "calor", "de verão"]);
  assert.deepStrictEqual([b.veredito, b.meses[3].tipo, b.meses[10].tipo], ["indicada", "de inverno", "de verão"]);
  // acima dos 25 °C da temperatura amena da Embrapa, com a FAO ainda no ideal: com cuidado; a cultivar de verão não tem esse limite
  const alho = avaliar("alho", clima(26, 19)), repolho = avaliar("repolho", clima(26, 19));
  assert.deepStrictEqual([alho.veredito, fator(alho, "epoca").motivo, alho.meses[2].s], ["manejo", "calor", 1]);
  assert.strictEqual(avaliar("alho", clima(25, 18)).veredito, "indicada");
  assert.deepStrictEqual([repolho.veredito, repolho.meses[2].tipo, repolho.meses[2].nivel, repolho.meses[9].tipo, repolho.meses[9].nivel], ["indicada", "de inverno", 1, "de verão", 0]);
  // sem o estado não há época; sem as normais, vale o calendário
  assert.strictEqual(fator(avaliar("alface", { regiao: null }), "epoca"), undefined);
  assert.ok(avaliar("alface", { clima: null }).meses.every((m) => m.nivel === 0 && m.s === null));
});

test("época: o pior mês do ciclo decide, e quando as publicações divergem a hortaliça nunca sai sem ressalva", () => {
  const tmed = doze(24);
  tmed[6] = 8;
  const r = avaliar("quiabo", { regiao: "NE", clima: Object.assign(local().clima, { tmed }) });
  assert.deepStrictEqual([5, 6, 7].map((m) => r.meses[m - 1].nivel), [2, 2, 2]);
  assert.strictEqual(r.meses[7].nivel, 0);
  const b = avaliar("batata_doce", { regiao: "NE" });
  assert.deepStrictEqual([b.veredito, fator(b, "epoca").motivo], ["manejo", "divergencia"]);
  assert.strictEqual(avaliar("batata_doce").veredito, "indicada");
});

test("altitude: a mandioquinha-salsa só sai acima da cota da Embrapa, e sem altitude o app pede para conferir", () => {
  const nivel = (altitude, regiao = "SE") => fator(avaliar("mandioquinha", { altitude, regiao, clima: null }), "altitude").nivel;
  assert.deepStrictEqual([nivel(799), nivel(800), nivel(null), nivel(499, "S"), nivel(500, "S")], [2, 0, 1, 2, 0]);
  assert.strictEqual(fator(avaliar("alface"), "altitude"), undefined);
});

test("solo: textura, drenagem, profundidade, pedras e declive seguem o que cada espécie pede", () => {
  const nivel = (id, f, extra) => fator(avaliar(id, extra), f).nivel;
  // rúcula não aceita argila que encharca; com a drenagem boa, a argila pede manejo
  assert.deepStrictEqual([nivel("rucula", "textura"), nivel("rucula", "textura", { textura: "argilosa" }), nivel("rucula", "textura", { textura: "argilosa", drenagem: "imperfeita" })], [0, 1, 2]);
  assert.deepStrictEqual([nivel("almeirao", "textura", { textura: "arenosa", drenagem: "imperfeita" }), nivel("espinafre", "textura")], [1, 0]);
  assert.strictEqual(nivel("milho_verde", "textura", { textura: "muito_argilosa" }), 0);
  // solo que encharca só serve para agrião e taro
  const firmes = TODAS.filter((h) => H.avaliar(h, local({ regiao: "S", drenagem: "ma" }), TAB).veredito !== "nao_indicada").map((h) => h.id);
  assert.deepStrictEqual(firmes, ["agriao", "taro"]);
  assert.deepStrictEqual(["ma", "imperfeita", "moderada", "boa"].map((d) => nivel("agriao", "drenagem", { drenagem: d })), [0, 0, 1, 1]);
  assert.deepStrictEqual(["raso", "medio", "profundo"].map((p) => [nivel("rucula", "profundidade", { profundidade: p }), nivel("pimentao", "profundidade", { profundidade: p }), nivel("abobora", "profundidade", { profundidade: p })]),
    [[1, 2, 1], [0, 0, 1], [0, 0, 0]]);
  assert.deepStrictEqual([nivel("cenoura", "pedras", { pedras: true }), fator(avaliar("couve", { pedras: true }), "pedras")], [1, undefined]);
  assert.deepStrictEqual([8, 8.1, 20, 20.1].map((d) => nivel("couve", "declive", { declive: d })), [0, 1, 1, 2]);
  assert.strictEqual(fator(avaliar("couve", { declive: null }), "declive"), undefined);
});

test("sais: a produção esperada sai do menor limiar e da maior perda publicados, e a espécie sem dado usa outra da mesma classe", () => {
  const f = (id, ece) => fator(avaliar(id, { ece }), "sais");
  perto(f("cenoura", 2).rendimento, 86);
  perto(f("alface", 3).rendimento, 100 - 13 * 1.7);
  assert.deepStrictEqual([f("cenoura", 1).nivel, f("cenoura", 2).nivel, f("cenoura", 5).nivel, f("abobrinha", 5).nivel, f("acelga", 7).nivel], [0, 1, 2, 0, 0]);
  assert.deepStrictEqual([f("maxixe", 2).referencia, f("quiabo", 2).referencia, f("tomate", 2).referencia], ["cenoura", "alface", null]);
  perto(f("maxixe", 2).rendimento, 86);
  assert.strictEqual(f("cenoura", 90).rendimento, 0);
  assert.strictEqual(f("couve", null), undefined);
  const sodio = (extra) => fator(avaliar("couve", extra), "sodio");
  assert.deepStrictEqual([sodio({ pst: 5.9 }).nivel, sodio({ pst: 6 }).nivel, sodio({ pst: 15 }).nivel, sodio({ pst: null, classe_sodica: true }).motivo, sodio({ pst: null })], [0, 1, 2, "sem_medida", undefined]);
});

test("doses por metro quadrado: calcário entre o V% da UFV e o do IAC, adubo da Embrapa e nada de calcário com pH no alto da faixa", () => {
  const r = avaliar("alface");
  assert.deepStrictEqual(r.calcario, { v2: [70, 80], ph_alto: false, dose: [300, 400] });
  assert.deepStrictEqual([r.adubo.n, r.adubo.p2o5, r.adubo.k2o, r.adubo.organico, r.adubo.geral], [[3, 3], [25, 40], [8, 9], [4, 6], false]);
  assert.deepStrictEqual(avaliar("alface", { ph: 6.8 }).calcario.dose, [0, 0]);
  assert.deepStrictEqual(avaliar("batata").calcario, { v2: [60, 60], ph_alto: false, dose: [200, 200] });
  assert.deepStrictEqual(avaliar("batata", { v: 65 }).calcario.dose, [0, 0]);
  assert.deepStrictEqual([avaliar("batata").adubo.geral, avaliar("batata").adubo.organico], [true, TAB.geral.adubo_organico]);
  // a mostarda tem só o adubo orgânico na tabela: não cai na regra geral
  assert.deepStrictEqual([avaliar("mostarda").adubo.geral, avaliar("mostarda").adubo.organico, avaliar("mostarda").adubo.n], [false, [4, 5], null]);
  assert.strictEqual(avaliar("alface", { v: null }).calcario, null);
  // a dose é a que leva V1 a V2: V1 + dose·PRNT/(100·T) = V2
  TODAS.forEach((h) => { const c = H.avaliar(h, local(), TAB).calcario; c.dose.forEach((d, i) => { if (d > 0) perto(40 + d * 80 / (100 * 8), c.v2[i], 1e-9); }); });
});

test("água: lâmina, intervalo e total do ciclo batem com a conta à mão, e sequeiro só quando a chuva cobre todos os meses", () => {
  // alface: Kc 1,05 × 4 mm = 4,2 mm/dia; p = 0,30 + 0,04 × 0,8 = 0,332; 0,332 × 100 × 1,2 × 0,3 = 11,952 mm por vez
  const a = avaliar("alface").agua, meses = 70 / 30, falta = 1.05 * 120 - 50;
  perto(a.etc, 4.2);
  perto(a.lamina, 11.952);
  perto(a.intervalo, 11.952 / 4.2);
  assert.deepStrictEqual([a.kc, a.referencia, a.sequeiro], [1.05, null, false]);
  const tipo = planta("alface").tipos.filter((t) => t.tipo === avaliar("alface").meses[a.mes - 1].tipo)[0];
  perto(a.total, falta * Math.min(tipo.ciclo[1] / 30, 12), 1e-9);
  assert.ok(meses > 2);
  const molhado = Object.assign(local().clima, { chuva: doze(130) });
  assert.deepStrictEqual([avaliar("alface", { clima: molhado }).agua.sequeiro, avaliar("alface", { clima: molhado }).agua.total], [true, 0]);
  assert.strictEqual(avaliar("jilo").agua.referencia, "alface");
  assert.strictEqual(avaliar("alface", { clima: null }).agua, null);
  assert.strictEqual(avaliar("alface", { ad: null }).agua.lamina, null);
});

test("melhor mês: o de menor nível, depois o mais perto da temperatura ideal, depois o que pede menos rega", () => {
  const tmed = [27, 26, 25, 23, 21, 20, 19, 20, 22, 24, 25, 26], chuva = [200, 180, 160, 80, 60, 40, 30, 20, 60, 110, 150, 190];
  const r = avaliar("cenoura", { clima: Object.assign(local().clima, { tmed, chuva }) });
  assert.strictEqual(r.meses[r.melhor - 1].nivel, 0);
  r.meses.forEach((m) => { if (m) assert.ok(m.nivel > 0 || m.s <= r.meses[r.melhor - 1].s + 1e-9); });
  const iguais = r.meses.filter((m) => m && m.nivel === 0 && m.s === r.meses[r.melhor - 1].s);
  iguais.forEach((m) => assert.ok(m.rega >= r.meses[r.melhor - 1].rega));
});

test("varredura: em todas as combinações de fatores nada é recomendado contra um impedimento, toda exclusão diz o motivo e piorar um fator nunca melhora", () => {
  const climas = [null, [23, 17], [27.5, 21], [15, 9], [33, 26]].map((c) => c && Object.assign({}, local().clima, { tmed: doze(c[0]), tmin: doze(c[1]) }));
  const texturas = ["arenosa", "media", "argilosa", "muito_argilosa"], drens = ["boa", "moderada", "imperfeita", "ma"], profs = ["profundo", "medio", "raso"];
  const declives = [2, 14, 32], sais = [0.5, 2.5, 6, 14], psts = [2, 10, 20], listas = new Set();
  const conta = { indicada: 0, manejo: 0, nao_indicada: 0 };
  let combinacoes = 0;
  const nivelDe = (h, e) => PIOR[H.avaliar(h, e, TAB).veredito];
  REGIOES.concat([null]).forEach((regiao) => climas.forEach((clima) => texturas.forEach((textura) => drens.forEach((drenagem, d) => profs.forEach((profundidade, p) => declives.forEach((declive, g) => {
    const k = combinacoes++, e = local({ regiao, clima, textura, drenagem, profundidade, declive, ece: sais[k % 4], pst: psts[k % 3], pedras: k % 2 === 1 });
    const chave = [];
    TODAS.forEach((h) => {
      const r = H.avaliar(h, e, TAB), niveis = r.fatores.map((f) => f.nivel), pior = Math.max(...niveis);
      assert.strictEqual(PIOR[r.veredito], pior);
      conta[r.veredito]++;
      if (r.veredito === "nao_indicada") assert.ok(r.fatores.some((f) => f.nivel === 2 && f.motivo), h.id);
      if (r.veredito === "manejo") assert.ok(r.fatores.some((f) => f.nivel === 1 && f.motivo), h.id);
      r.fatores.forEach((f) => assert.strictEqual(f.nivel === 0, f.motivo === null, h.id + f.id));
      r.meses.forEach((m, i) => { if (m) assert.ok(h.tipos.some((t) => t.meses[regiao].includes(i + 1))); });
      chave.push(PIOR[r.veredito]);
      // um passo pior em cada fator, de quatro em quatro combinações para a varredura caber no tempo
      if (k % 4) return;
      const v = pior;
      if (d < 3 && !h.umido) assert.ok(nivelDe(h, Object.assign({}, e, { drenagem: drens[d + 1] })) >= v, h.id + " drenagem");
      if (p < 2) assert.ok(nivelDe(h, Object.assign({}, e, { profundidade: profs[p + 1] })) >= v, h.id + " profundidade");
      if (g < 2) assert.ok(nivelDe(h, Object.assign({}, e, { declive: declives[g + 1] })) >= v, h.id + " declive");
      assert.ok(nivelDe(h, Object.assign({}, e, { ece: e.ece + 2 })) >= v, h.id + " sais");
      assert.ok(nivelDe(h, Object.assign({}, e, { pst: e.pst + 6 })) >= v, h.id + " sódio");
    });
    listas.add(chave.join(""));
  }))))));
  assert.strictEqual(combinacoes, 6 * 5 * 4 * 4 * 3 * 3);
  assert.ok(conta.indicada > 0 && conta.manejo > 0 && conta.nao_indicada > 0);
  assert.ok(listas.size > 100, "só " + listas.size + " listas diferentes");
});

test("lista do local: conta os vereditos, diz o que falta e separa o que se planta em cada mês", () => {
  const r = H.analisar(local(), TAB);
  assert.strictEqual(r.lista.length, 48);
  assert.strictEqual(r.resumo.indicada + r.resumo.manejo + r.resumo.nao_indicada, 48);
  assert.deepStrictEqual(r.faltas, []);
  assert.deepStrictEqual(H.analisar(local({ regiao: null, clima: null, declive: null, ece: null, v: null }), TAB).faltas, ["regiao", "clima", "declive", "sais", "quimica"]);
  const marco = H.doMes(r, 3);
  assert.ok(marco.length > 10 && marco.every((x) => x.nivel < 2 && r.lista.filter((a) => a.id === x.id)[0].veredito !== "nao_indicada"));
  marco.forEach((x, i) => { if (i) assert.ok(marco[i - 1].nivel < x.nivel || (marco[i - 1].nivel === x.nivel && marco[i - 1].s >= x.s)); });
  assert.deepStrictEqual(H.doMes(H.analisar(local({ regiao: null }), TAB), 3), []);
});

test("cuidados comuns: o que o local pede a quase todas sai uma vez só, com as exceções, e não atrapalha a comparação", () => {
  const a = H.analisar(local({ declive: 14, drenagem: "imperfeita" }), TAB);
  assert.deepStrictEqual(a.comuns.map((c) => [c.id, c.motivo, c.exceto]), [["drenagem", "lenta", ["agriao", "taro"]], ["declive", "declive", []]]);
  assert.strictEqual(a.resumo.indicada, 0);
  assert.ok(a.resumo.so_comum > 20 && a.resumo.so_comum === a.lista.filter((x) => x.proprio === 0).length);
  const igual = H.analisar(local(), TAB), so = (r) => r.lista.filter((x) => x.proprio === 0).map((x) => x.id);
  assert.deepStrictEqual(igual.comuns, []);
  assert.strictEqual(igual.resumo.so_comum, igual.resumo.indicada);
  a.lista.forEach((x) => assert.ok(x.veredito !== "nao_indicada" || x.proprio === 2));
  assert.ok(so(a).every((id) => id === "agriao" || id === "taro" || so(igual).includes(id)));
});

test("normais do ponto: a média e a mínima de cada mês saem com a ET0, e a altitude da célula acompanha o clima", () => {
  const agua = Agua.avaliar(AG.entrada(), AG.TABELAS), normais = AG.entrada().produto.normais;
  assert.ok(agua.clima.meses.every((m) => m.tmed > 20 && m.tmed < 32 && m.tmin < m.tmed));
  assert.ok(Number.isFinite(agua.clima.altitude_m));
  Agro.et0Mensal(normais, null).meses.forEach((m, i) => { perto(m.tmed, (normais.meses[i].tmax + normais.meses[i].tmin) / 2); assert.strictEqual(m.tmin, normais.meses[i].tmin); });
});

test("da análise ao local: região pelo município, temperatura levada à altitude do ponto e laboratório antes da estimativa", async () => {
  const f = imagemFicha(D, "2.5YR 4/6"), res = motor.analisarPixels(f.rgb, { larg: f.larg, alt: f.alt, canais: f.canais, umidade: "umido", lat: -5.26, lon: -40.78, horizonte: "B", profundidade_cm: 80, textura: "media" });
  const agua = Agua.avaliar(AG.entrada({ agua: { ecw: 2, ras: 3 } }), AG.TABELAS), t = await levantamento();
  const base = { res, analise: { v_pct: 55, ctc_t: 9, ph: 6.1, argila: 28 }, agua, prnt: 90 };
  const e = H.deContexto(Object.assign({ territorio: t }, base), D);
  assert.deepStrictEqual([e.regiao, e.regiao_origem, e.textura, e.v, e.t, e.ph, e.prnt], ["NE", "mapa", "media", 55, 9, 6.1, 90]);
  perto(e.ece, 3);
  assert.strictEqual(e.ece_origem, "agua");
  const altitude = t.terreno.altitude_m;
  assert.ok(Number.isFinite(altitude));
  const dz = altitude - agua.clima.altitude_m;
  e.clima.tmed.forEach((x, i) => perto(x, agua.clima.meses[i].tmed - 0.0065 * dz, 1e-9));
  e.clima.tmin.forEach((x, i) => perto(x, agua.clima.meses[i].tmin - 0.0065 * dz, 1e-9));
  // 600 m mais alto: 3,9 °C a menos, e a lista muda
  const serra = H.deContexto(Object.assign({ territorio: Object.assign({}, t, { terreno: Object.assign({}, t.terreno, { altitude_m: altitude + 600 }) }) }, base), D);
  perto(serra.clima.tmed[0], e.clima.tmed[0] - 3.9, 1e-9);
  const calendario = (x) => H.analisar(x, D.hortalicas).lista.map((a) => a.meses.map((m) => (m ? m.nivel : "-")).join("")).join();
  assert.notStrictEqual(calendario(e), calendario(serra));
  // sem o mapa: a região vem do código do IBGE do município, ou da escolha da pessoa; nunca é adivinhada
  const sem = (extra) => H.deContexto(Object.assign({ territorio: null }, base, extra), D);
  assert.deepStrictEqual([sem({ agua: null }).regiao, sem({ agua: null, regiao: "S" }).regiao, sem({ agua: null, regiao: "S" }).regiao_origem], [null, "S", "escolhida"]);
  assert.strictEqual(sem({ agua: null }).clima, null);
  assert.strictEqual(sem({}).clima.ajuste_altitude, null);
  assert.ok(H.analisar(sem({ agua: null, analise: null }), D.hortalicas).faltas.includes("regiao"));
});
