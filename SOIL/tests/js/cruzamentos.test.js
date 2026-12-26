/* Análise integrada do solo (web/cruzamentos.js, docs/CRUZAMENTOS_ESPEC.md). */
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const AG = require("./_agua");
const { levantamento } = require("./_imovel");

const { D, motor } = iniciar();
const X = require(path.join(WEB, "cruzamentos.js")), Agua = require(path.join(WEB, "agua.js"));
const TAB = D.cruzamentos;
const perto = (a, b, folga = 1e-9) => assert.ok(Math.abs(a - b) <= folga, a + " ≠ " + b);
const CLIMA = Agua.avaliar(AG.entrada(), AG.TABELAS).clima;
const CHUVA = CLIMA.meses.map((m) => m.chuva_mm), ET0 = CLIMA.meses.map((m) => m.et0_mm);

/* Uma entrada completa e coerente: Latossolo profundo, bem drenado, plano, no Cerrado úmido, com laboratório. */
function entrada(extra) {
  return Object.assign({
    lat: -15.6, bioma: "Cerrado", classe: { codigo: "LV", drenagem: "boa", profundidade: "profundo", fertilidade: "baixa", restricoes: [] },
    horizonte: "B", cor: { v: 3, c: 6, gley: false }, mosqueado: false, drenagem: "boa", profundidade_solo: "mais_de_100", relevo: null, transicao_abrupta: null,
    quimica: { v: 60, t: 8, m: 5, medidos: ["v", "t", "m"], p: 12, k: 60, mo: 32 }, cees: null, pst: null, ecw: 0.4,
    argila: { valor: 45, origem: "laboratorio" }, textura_usda: "Clay",
    clima: { chuva: [240, 200, 180, 90, 30, 10, 10, 20, 50, 130, 190, 230], et0: [140, 125, 130, 115, 105, 95, 105, 130, 145, 150, 135, 138], semiarido: false },
    ad: 1.2, evaporacao: { faixa: [40, 60], dias: 120 }, lamina_anual: 600, metodo: null,
    terreno: { declive: 2, tpi: 0 }, mapa: "classe", fontes_argila: [{ fonte: "laboratorio", valor: 45 }, { fonte: "soilgrids", valor: 42 }],
    ndvi: { media: 0.65, meses: [1, 2] },
  }, extra || {});
}
const item = (r, id) => r.itens.filter((i) => i.id === id)[0];

test("quadros-guia: o manejo B nunca aceita mais que o A, nem o C mais que o B, e a classe pior nunca aceita menos", () => {
  Object.values(TAB.quadro_guia).forEach((q) => {
    ["boa", "regular", "restrita"].forEach((k, i, ks) => ["f", "h", "o", "e", "m"].forEach((f) => {
      const [a, b, c] = q.lavoura[k][f];
      assert.ok(a >= b && b >= c, q.tabela + k + f);
      if (i) q.lavoura[k][f].forEach((x, j) => assert.ok(x >= q.lavoura[ks[i - 1]][f][j], q.tabela + k + f + j));
      ["pastagem_plantada", "silvicultura", "pastagem_natural"].forEach((uso) => {
        assert.ok(Number.isFinite(q[uso][k][f]));
        if (i) assert.ok(q[uso][k][f] >= q[uso][ks[i - 1]][f], q.tabela + uso + k + f);
      });
    }));
  });
});

test("balanço mensal do perfil: no ano fechado, a chuva é a evapotranspiração mais o excedente, e o armazenamento fica entre zero e a capacidade", () => {
  [[CHUVA, ET0, 133], [entrada().clima.chuva, entrada().clima.et0, 120], [CHUVA, ET0, 40], [Array(12).fill(0), ET0, 100], [Array(12).fill(300), ET0, 100]].forEach(([p, e, cad]) => {
    const b = X.balancoMensal(p, e, cad);
    const soma = (k) => b.meses.reduce((s, m) => s + m[k], 0);
    perto(p.reduce((s, x) => s + x, 0), soma("eta") + soma("excedente"), 1e-4);
    perto(b.excedente, soma("excedente"));
    perto(b.deficit, soma("deficit"));
    b.meses.forEach((m) => {
      assert.ok(m.armazenamento >= 0 && m.armazenamento <= cad + 1e-9);
      assert.ok(m.eta <= m.et0 + 1e-9 && m.deficit >= -1e-9 && m.excedente >= 0);
    });
    assert.deepStrictEqual(b.sem_agua, b.meses.filter((m) => m.razao < 0.5).map((m) => m.mes));
  });
  // um mês à mão: do perfil cheio (100 mm), sem chuva e com 100 mm de ET0, restam 100/e
  const seco = X.balancoMensal([300, 0].concat(Array(10).fill(300)), Array(12).fill(100), 100);
  perto(seco.meses[1].armazenamento, 100 / Math.E, 1e-9);
  perto(seco.meses[1].eta, 100 - 100 / Math.E, 1e-9);
  assert.throws(() => X.balancoMensal(CHUVA, ET0, 0), /água disponível/);
  assert.throws(() => X.balancoMensal(CHUVA.slice(1), ET0, 100), /12 meses/);
  assert.throws(() => X.balancoMensal(CHUVA.map((v, i) => (i === 3 ? null : v)), ET0, 100), /12 meses/);
});

test("deficiência de água: os meses sem água e a chuva anual dão o grau, e vale o mais severo", () => {
  const g = (n, chuva) => X.grauAgua(n, chuva, TAB).grau;
  assert.deepStrictEqual([g(0, 1800), g(2, 1500), g(3, 1200), g(5, 1200), g(5, 900), g(6, 1200), g(7, 1200), g(9, 1100), g(10, 1100)], [0, 0.5, 1, 1, 2, 2, 3, 3, 4]);
  assert.deepStrictEqual([g(0, 450), g(0, 650), g(0, 900), g(0, 1000)], [4, 3, 2, 0]);
});

test("deficiência de fertilidade: os limites de V, S, alumínio, sais e sódio da tabela", () => {
  const g = (q) => X.grauFertilidade(Object.assign({ v: 85, t: 10, m: 0, cees: null, pst: null }, q), TAB);
  assert.strictEqual(g({}).grau, 0);
  assert.strictEqual(g({ v: 80 }).grau, 1);
  assert.strictEqual(g({ t: 7 }).grau, 1);       // S = 5,95 cmolc/kg
  assert.strictEqual(g({ m: 5 }).grau, 1);
  assert.strictEqual(g({ v: 50 }).grau, 2);
  assert.strictEqual(g({ v: 60, t: 5 }).grau, 2); // S = 3,0
  assert.strictEqual(g({ v: 60, m: 30 }).grau, 2);
  assert.strictEqual(g({ v: 20, m: 50 }).grau, 3);
  assert.deepStrictEqual([g({ cees: 3.9 }), g({ cees: 4 }), g({ cees: 8.1 }), g({ cees: 16 })].map((x) => x.grau), [0, 2, 3, 4]);
  assert.deepStrictEqual([g({ pst: 5 }), g({ pst: 6 }), g({ pst: 15 }), g({ pst: 16 })].map((x) => x.grau), [0, 2, 2, 3]);
  perto(g({ v: 60, t: 5 }).soma_bases, 3);
});

test("erosão e mecanização: o declive, a mudança textural abrupta e os impedimentos do solo", () => {
  assert.deepStrictEqual([0, 2.9, 3, 8, 13, 20, 45].map((d) => X.grauErosao(d, false, TAB)), [0, 0, 1, 2, 3, 4, 5]);
  assert.deepStrictEqual([1, 5, 8].map((d) => X.grauErosao(d, true, TAB)), [1, 2, 2]); // só piora o declive menor que 8%
  const m = (x) => X.grauMecanizacao(Object.assign({ declive: 1, drenagem: "boa", profundidade: 1, argila: 30, codigo: "LV" }, x), TAB);
  assert.deepStrictEqual([1, 3, 8, 20, 45].map((d) => m({ declive: d })), [0, 1, 2, 3, 4]);
  assert.deepStrictEqual([m({ drenagem: "moderada" }), m({ drenagem: "imperfeita" }), m({ drenagem: "ma" })], [1, 2, 3]);
  assert.deepStrictEqual([m({ profundidade: 0.75 }), m({ profundidade: 0.5 }), m({ argila: 10 }), m({ argila: 65 }), m({ codigo: "VX" })], [1, 2, 1, 1, 2]);
});

test("aptidão: os exemplos do livro que o quadro-guia reproduz saem iguais, e o melhoramento segue a tabela 12", () => {
  const g = (f, h, o, e, m) => ({ nutrientes: f, sais: 0, h, o, e, m });
  // Latossolo Vermelho-Escuro distrófico e Podzólico Vermelho-Amarelo do quadro 12: 2(a)bc
  assert.strictEqual(X.aptidao(g(2, 1, 0, 0, 0), "tropical_umido", TAB).simbolo, "2(a)bc");
  assert.strictEqual(X.aptidao(g(2, 0, 0, 1, 1), "tropical_umido", TAB).simbolo, "2(a)bc");
  const melhor = (x) => { const r = X.aptidao(x, "tropical_umido", TAB).graus; return ["A", "B", "C"].map((n) => [r[n].f, r[n].o, r[n].e]); };
  assert.deepStrictEqual(melhor(g(2, 1, 1.5, 2, 1)), [[2, 1.5, 2], [1, 1, 1], [0.5, 1, 0]]);
  assert.deepStrictEqual(melhor(g(1.5, 1, 0, 2.5, 1)), [[1.5, 0, 2.5], [0.5, 0, 2], [0, 0, 2]]);
  // fertilidade forte só melhora onde a máquina entra; sais e erosão forte não melhoram
  assert.deepStrictEqual(melhor(g(3, 1, 3, 3, 2)), [[3, 3, 3], [2, 3, 3], [1.5, 3, 3]]);
  assert.deepStrictEqual(melhor(g(3, 1, 0, 3, 3)), [[3, 0, 3], [3, 0, 3], [3, 0, 3]]);
  assert.strictEqual(X.aptidao({ nutrientes: 0, sais: 3, h: 1, o: 0, e: 0, m: 0 }, "tropical_umido", TAB).graus.C.f, 3);
});

test("aptidão: grupos, símbolos e fatores que limitam", () => {
  const g = (f, h, o, e, m) => ({ nutrientes: f, sais: 0, h, o, e, m });
  const r = (x, regiao) => X.aptidao(x, regiao || "tropical_umido", TAB);
  assert.strictEqual(r(g(0, 0, 0, 0, 0)).simbolo, "1ABC");
  assert.deepStrictEqual(r(g(0, 0, 0, 0, 0)).limitantes, { A: [], B: [], C: [] });
  const seco = r(g(1, 3, 0, 0, 1), "semiarido");
  assert.deepStrictEqual([seco.simbolo, seco.grupo, seco.lavoura.A, seco.pastagem_plantada], ["4(p)", 4, "inapta", "restrita"]);
  assert.deepStrictEqual(seco.limitantes.A, ["h"]);
  assert.strictEqual(r(g(1, 3.5, 0, 0, 1), "semiarido").simbolo, "5n");       // só a pastagem natural
  assert.strictEqual(r(Object.assign(g(3, 1, 1, 4, 3), { sais: 4 })).simbolo, "5(s)"); // silvicultura sozinha
  assert.strictEqual(r(g(1, 2, 0, 5, 4)).simbolo, "6");
  assert.strictEqual(r(g(0, 0, 0, 0, 0)).tabela, 10);
  assert.strictEqual(r(g(2, 2.5, 0, 0, 0)).simbolo, "3(abc)");                 // parênteses vizinhos se juntam
  // nota das tabelas 9 e 10: com erosão forte no nível A, a fertilidade não passa de ligeira a moderada
  assert.strictEqual(r(g(1.5, 1, 0, 3, 1)).lavoura.A, "restrita");
  assert.strictEqual(r(g(2, 1, 0, 3, 1)).lavoura.A, "inapta");
  assert.deepStrictEqual(r(g(2, 1, 0, 3, 1)).limitantes.A, ["f"]);
});

test("aptidão: piorar um grau nunca melhora a classe", () => {
  const passos = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], nota = { boa: 3, regular: 2, restrita: 1, inapta: 0 }, soma = (a) => ["A", "B", "C"].map((n) => nota[a.lavoura[n]]).concat(["pastagem_plantada", "silvicultura", "pastagem_natural"].map((u) => nota[a[u]]));
  let n = 0;
  ["semiarido", "tropical_umido", "subtropical"].forEach((regiao) => {
    for (let i = 0; i < 4000; i++) {
      const s = (k) => passos[Math.floor(((i * 7919 + k * 104729 + i * k * 31) % 9973) / 9973 * passos.length)];
      const base = { nutrientes: Math.min(3, s(1)), sais: 0, h: s(2), o: Math.min(3, s(3)), e: s(4), m: s(5) };
      const antes = soma(X.aptidao(base, regiao, TAB));
      ["nutrientes", "h", "o", "e", "m"].forEach((f) => {
        const pior = Object.assign({}, base, { [f]: base[f] + 0.5 });
        if (f === "nutrientes" && pior[f] > 3) return;
        soma(X.aptidao(pior, regiao, TAB)).forEach((x, j) => assert.ok(x <= antes[j], JSON.stringify([regiao, base, f, j])));
        n++;
      });
    }
  });
  assert.ok(n > 50000);
});

test("região do quadro-guia: o semiárido oficial vence, depois o trópico de Capricórnio", () => {
  assert.strictEqual(X.regiao(-5, true, TAB), "semiarido");
  assert.strictEqual(X.regiao(-5, false, TAB), "tropical_umido");
  assert.strictEqual(X.regiao(-30, false, TAB), "subtropical");
  assert.strictEqual(X.regiao(null, null, TAB), "tropical_umido");
});

test("erosividade e concentração da chuva: Crateús e os extremos", () => {
  const e = X.erosividade(CHUVA, TAB), total = CHUVA.reduce((s, x) => s + x, 0);
  perto(e.meses[2], 68.73 * Math.pow(CHUVA[2] * CHUVA[2] / total, 0.841), 1e-9);
  perto(e.r, e.meses.reduce((s, x) => s + x, 0), 1e-9);
  assert.deepStrictEqual([Math.round(e.r), e.classe, Math.round(e.pci * 10) / 10, e.pci_classe], [4913, "média", 16.5, "irregular"]);
  const igual = X.erosividade(Array(12).fill(100), TAB), um = X.erosividade([1000].concat(Array(11).fill(0)), TAB);
  perto(igual.pci, 100 / 12, 1e-9);
  perto(um.pci, 100, 1e-9);
  assert.strictEqual(X.erosividade(Array(12).fill(0), TAB), null);
});

test("método de irrigação: a infiltração e o declive decidem a irrigação por superfície", () => {
  const m = (t, d) => X.metodos(t, d, TAB);
  assert.deepStrictEqual(m("Clay", 0.3), { infiltracao: [1, 5], superficie: "sulco_reto", motivos: [] });
  assert.strictEqual(m("Clay", 2).superficie, "sulco_em_contorno");
  assert.deepStrictEqual(m("Loam", 9), { infiltracao: [10, 20], superficie: "nao", motivos: ["declive"] });
  assert.deepStrictEqual(m("Sand", 9), { infiltracao: [30, null], superficie: "nao", motivos: ["infiltracao", "declive"] });
  assert.strictEqual(m("Loam", null).superficie, "sem_declive");
});

test("fósforo, potássio, matéria orgânica e CTC nas tabelas do Cerrado", () => {
  const p = X.fosforo(48, 4, TAB);
  perto(p.ctp, 2.43 * Math.exp(0.0483 * 48), 1e-9);
  perto(p.nc, 23 - 0.28 * 48, 1e-9);
  perto(p.dose, (p.nc - 4) * p.ctp, 1e-9);
  assert.strictEqual(p.classe, "baixa");
  assert.deepStrictEqual([0, 6, 6.1, 25, 40, 41].map((x) => X.fosforo(15, x, TAB).classe), ["muito baixa", "muito baixa", "baixa", "adequada", "alta", "muito alta"]);
  assert.strictEqual(X.fosforo(20, 30, TAB).dose, 0);
  assert.deepStrictEqual([X.fosforo(5, null, TAB).fora_da_faixa, X.fosforo(80, null, TAB).fora_da_faixa, X.fosforo(48, null, TAB).fora_da_faixa], [true, true, false]);
  assert.deepStrictEqual(X.potassio(3.9, 15, TAB), { classe: "baixo", total: 50, gradual: 70, ctc_baixa: true });
  assert.deepStrictEqual(X.potassio(4, 26, TAB), { classe: "médio", total: 50, gradual: 60, ctc_baixa: false });
  assert.deepStrictEqual(X.potassio(9, 81, TAB), { classe: "alto", total: 0, gradual: 0, ctc_baixa: false });
  assert.deepStrictEqual([X.teor("materia_organica", 45, 2.3, TAB), X.teor("materia_organica", 45, 3, TAB), X.teor("ctc", 10, 7, TAB), X.teor("ctc", 70, 9.6, TAB)], ["baixa", "média", "alta", "média"]);
});

test("sais que a irrigação deixa no solo: 1 dS/m são 700 mg/L, e cada mm em um hectare são 10 m³", () => {
  perto(X.saisDaAgua(1, 100, TAB), 700, 1e-9);   // 1.000 m³ × 0,7 kg/m³
  perto(X.saisDaAgua(0, 500, TAB), 0);
});

test("entrada completa e coerente: aptidão de lavoura, nenhum alerta e nada em falta", () => {
  const r = X.analisar(entrada(), TAB);
  assert.deepStrictEqual(r.faltas, []);
  assert.deepStrictEqual(r.itens.map((i) => i.id), ["aptidao", "reserva", "drenagem", "erosao", "irrigacao_metodo", "salinizacao", "cobertura", "fosforo", "lixiviacao", "aluminio", "materia_organica", "mapa_oficial", "textura", "ndvi"]);
  assert.strictEqual(r.itens.filter((i) => i.nivel === "alerta").length, 0);
  assert.strictEqual(r.aptidao.regiao, "tropical_umido");
  assert.ok([1, 2].includes(r.aptidao.grupo));
  assert.deepStrictEqual(r.resumo, { alerta: 0, atencao: r.itens.filter((i) => i.nivel === "atencao").length, informativo: r.itens.filter((i) => i.nivel === "informativo").length, favoravel: r.itens.filter((i) => i.nivel === "favoravel").length });
});

test("o que falta não vira resultado: cada cruzamento sem dado diz o dado que falta", () => {
  const r = X.analisar(entrada({ clima: null, terreno: null, ecw: null, mapa: null, ndvi: null, evaporacao: null, argila: null, textura_usda: null, ad: null, cor: null, fontes_argila: [],
    quimica: { v: null, t: null, m: null, medidos: [], p: null, k: null, mo: null }, drenagem: null, classe: null, profundidade_solo: null }), TAB);
  assert.deepStrictEqual(r.itens, []);
  assert.strictEqual(r.aptidao, null);
  const falta = Object.fromEntries(r.faltas.map((f) => [f.id, f.falta]));
  assert.deepStrictEqual(falta.aptidao, ["quimica", "clima", "drenagem", "declive", "argila", "profundidade"]);
  assert.deepStrictEqual(falta.erosao, ["clima"]);
  assert.deepStrictEqual(falta.salinizacao, ["clima", "ecw"]);
  assert.deepStrictEqual(falta.ndvi, ["ndvi", "clima"]);
  assert.strictEqual(r.faltas.length, 14);
  // com a água sem análise, o cruzamento sai pelo que há, e a falta continua dita
  const s = X.analisar(entrada({ ecw: null }), TAB);
  assert.ok(item(s, "salinizacao"));
  assert.deepStrictEqual(s.faltas, [{ id: "salinizacao", falta: ["ecw"] }]);
});

test("drenagem: a cor, a resposta de campo, a classe e o relevo têm de concordar", () => {
  const d = (x) => { const i = item(X.analisar(entrada(x), TAB), "drenagem"); return [i.valores.leitura, i.nivel]; };
  const cinza = { v: 5, c: 1.5, gley: false };
  assert.deepStrictEqual(d({}), ["coerente", "favoravel"]);
  assert.deepStrictEqual(d({ cor: cinza, drenagem: "ma" }), ["cor_e_drenagem", "alerta"]);
  assert.deepStrictEqual(d({ cor: cinza }), ["cor_contra_drenagem", "atencao"]);
  assert.deepStrictEqual(d({ cor: cinza, horizonte: "A" }), ["coerente", "favoravel"]);          // no A a cor cinzenta não basta
  assert.deepStrictEqual(d({ cor: cinza, horizonte: "A", mosqueado: true, drenagem: "ma" }), ["cor_e_drenagem", "alerta"]);
  assert.deepStrictEqual(d({ drenagem: "ma" }), ["viva_contra_drenagem", "atencao"]);
  assert.deepStrictEqual(d({ cor: { v: 3, c: 3, gley: false }, drenagem: "imperfeita" }), ["restrita", "atencao"]);
  assert.deepStrictEqual(d({ terreno: { declive: 2, tpi: -6 } }), ["baixada", "atencao"]);
});

test("níveis: erosão, sais, alumínio, fósforo, lixiviação e NDVI", () => {
  const n = (id, x) => { const i = item(X.analisar(entrada(x), TAB), id); return i ? i.nivel : null; };
  const chuva = { chuva: CHUVA, et0: ET0, semiarido: true };
  assert.strictEqual(n("erosao", { terreno: { declive: 9, tpi: 0 }, clima: chuva }), "alerta");
  assert.strictEqual(n("erosao", { terreno: { declive: 4, tpi: 0 }, clima: chuva }), "atencao");
  assert.strictEqual(n("salinizacao", { ecw: 1, clima: chuva }), "alerta");           // sem excedente, o sal fica
  assert.strictEqual(n("salinizacao", { ecw: 0.5, clima: chuva }), "atencao");
  assert.strictEqual(n("salinizacao", {}), "favoravel");
  assert.strictEqual(n("salinizacao", { cees: 5 }), "alerta");
  const q = (x) => ({ quimica: Object.assign({}, entrada().quimica, x) });
  assert.deepStrictEqual([n("aluminio", q({ m: 60 })), n("aluminio", q({ m: 20 })), n("aluminio", q({ m: 5 })), n("aluminio", q({ m: 5, medidos: [] }))], ["alerta", "atencao", "favoravel", "informativo"]);
  // a camada de baixo, medida, vale sobre a de cima e sobre a estimativa
  assert.deepStrictEqual([n("aluminio", q({ m: 60, m_b: 5 })), n("aluminio", q({ m: 5, m_b: 25 })), n("aluminio", q({ m: 5, m_b: 55, medidos: [] })), n("aluminio", q({ m: 60, m_b: 3, medidos: [] }))],
    ["favoravel", "atencao", "alerta", "favoravel"]);
  assert.deepStrictEqual([n("fosforo", q({ p: 2 })), n("fosforo", q({ p: 7 })), n("fosforo", q({ p: 12 })), n("fosforo", q({ p: null }))], ["alerta", "atencao", "favoravel", "atencao"]);
  assert.strictEqual(n("lixiviacao", { argila: { valor: 10, origem: "laboratorio" } }), "atencao");
  assert.strictEqual(n("lixiviacao", q({ t: 3 })), "atencao");
  assert.strictEqual(n("lixiviacao", {}), "favoravel");
  const seca = { clima: chuva, bioma: "Caatinga" };
  assert.deepStrictEqual([n("ndvi", Object.assign({ ndvi: { media: 0.3, meses: [8, 9, 10] } }, seca)), n("ndvi", Object.assign({ ndvi: { media: 0.3, meses: [2, 3] } }, seca))], ["informativo", "atencao"]);
  assert.strictEqual(n("irrigacao_metodo", { terreno: { declive: 9, tpi: 0 }, metodo: "Superfície" }), "alerta");
  assert.strictEqual(n("irrigacao_metodo", { terreno: { declive: 9, tpi: 0 }, metodo: "Localizado" }), "atencao");
});

test("do contexto do laudo: Crateús com território e água, sem laboratório", async () => {
  const res = motor.analisarPixels(...(() => { const f = imagemFicha(D, "5YR 4/6"); return [f.rgb, { larg: f.larg, alt: f.alt, canais: f.canais, lat: -5.26, lon: -40.78, umidade: "umido", textura: "media", horizonte: "B" }]; })());
  const territorio = await levantamento(), agua = Agua.avaliar(AG.entrada({ composicao: res.composicao, granulometria: null, municipio_ibge: "2304103" }), AG.TABELAS);
  const e = X.deContexto({ res, analise: {}, territorio, agua }, D);
  assert.strictEqual(e.classe.codigo, res.classes[0].codigo);
  assert.deepStrictEqual(e.quimica.medidos, []);
  assert.strictEqual(e.argila.origem, "classe");
  assert.strictEqual(e.textura_usda, agua.textura.usda);
  perto(e.terreno.declive, territorio.terreno.declive_medio_pct);
  assert.strictEqual(e.clima.semiarido, true);
  assert.deepStrictEqual(e.ndvi.meses, [7, 8, 9, 10, 11]);
  // a estimativa da classe já contou a resposta do tato, por isso as duas não entram juntas como fontes
  assert.deepStrictEqual(e.fontes_argila.map((f) => [f.fonte, f.grupo || null, f.camada]), [["tato", "media", "baixo"], ["soilgrids", null, "baixo"], ["mapa", "argilosa", "baixo"]]);
  // as fontes são da mesma camada: a foto do B, ou sem horizonte, pede o subsolo; a do A e o laboratório, que é de 0 a 20 cm, pedem a superfície
  const grade = territorio.lev.soilgrids, fontes = (campos, analise) => X.deContexto({ res: Object.assign({}, res, { entrada: Object.assign({}, res.entrada, campos) }), analise, territorio, agua }, D).fontes_argila;
  assert.notStrictEqual(grade.argila_a, grade.argila_b);
  assert.strictEqual(e.fontes_argila[1].valor, grade.argila_b);
  assert.deepStrictEqual(fontes({ horizonte: null }, {}), e.fontes_argila);
  assert.deepStrictEqual(fontes({ horizonte: "A" }, {}), [{ fonte: "tato", grupo: "media", camada: "cima" }, { fonte: "soilgrids", valor: grade.argila_a, camada: "cima" }, { fonte: "mapa", grupo: "media", camada: "cima" }]);
  assert.deepStrictEqual(fontes({}, { argila: 12 }), [{ fonte: "laboratorio", valor: 12, camada: "cima" }, { fonte: "soilgrids", valor: grade.argila_a, camada: "cima" }, { fonte: "mapa", grupo: "media", camada: "cima" }]);
  // a argila informada do horizonte da foto não é estimativa da classe
  assert.strictEqual(fontes({ textura_origem: "argila" }, {})[0].fonte, "informada");
  assert.strictEqual(fontes({ textura: null, textura_origem: null }, {})[0].fonte, "classe");
  // sem a argila do laboratório, a do horizonte A é a da camada de cima, a das classes de fósforo e de matéria orgânica
  const comA = Object.assign({}, res, { entrada: Object.assign({}, res.entrada, { argila_a: 9 }) }), doA = X.deContexto({ res: comA, analise: { p: 10 }, territorio, agua }, D);
  assert.deepStrictEqual([doA.argila, doA.fontes_argila.map((f) => [f.fonte, f.camada])], [{ valor: 9, origem: "informada" }, [["informada", "cima"], ["soilgrids", "cima"], ["mapa", "cima"]]]);
  assert.strictEqual(item(X.analisar(doA, TAB), "fosforo").valores.argila, 9);
  assert.deepStrictEqual(X.deContexto({ res: comA, analise: { argila: 12 }, territorio, agua }, D).argila, { valor: 12, origem: "laboratorio" });
  const r = X.analisar(e, TAB);
  assert.strictEqual(r.aptidao.regiao, "semiarido");
  assert.deepStrictEqual(r.faltas.map((f) => f.id), ["salinizacao", "materia_organica"]);
  assert.strictEqual(item(r, "reserva").nivel, "alerta");
  // a resposta de campo do relevo vale sobre o mapa de declive, e o laboratório vale sobre a estimativa
  const e2 = X.deContexto({ res: Object.assign({}, res, { entrada: Object.assign({}, res.entrada, { relevo: "plano" }) }), analise: { v_pct: 70, argila: 12 }, territorio, agua }, D);
  assert.deepStrictEqual([e2.terreno.declive, e2.terreno.origem, e2.quimica.v, e2.quimica.medidos, e2.argila], [1.5, "campo", 70, ["v"], { valor: 12, origem: "laboratorio" }]);
  // sem território e sem água, o que depende deles aparece como falta
  const so = X.analisar(X.deContexto({ res, analise: {}, territorio: null, agua: null }, D), TAB);
  assert.ok(so.faltas.some((f) => f.id === "aptidao" && f.falta.includes("clima") && f.falta.includes("declive")));
  assert.ok(so.itens.some((i) => i.id === "fosforo"));
});
