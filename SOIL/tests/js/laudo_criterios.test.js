/* Laudo 1.8.0: critérios do SiBCS conferidos na amostra e contraprova da calagem (docs/CRITERIOS_ESPEC.md). O texto é lido do PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");

const { D, motor, relatorio: R } = iniciar();
const GeoPDF = require(path.join(WEB, "pdf.js")), S = R.criterios;
const RUIM = /undefined|NaN|\bnull\b|\[object|Infinity|\s{2,}|\.\.|,,| ,| \.|;;|falta falta/;
const LAB = { ph: 5.4, v_pct: 42, ctc_t: 6.2, argila: 30, m_pct: 12, mo: 14, p: 6, k: 78, t_b: 7, v_b: 55, m_b: 4, ca_b: 1.8 };

function analisar(cor, op, semente) {
  const im = imagemFicha(D, cor, 90, 70, semente || 3);
  return motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: -5.178, lon: -40.678, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30 }, op || {}));
}
const contexto = (res, analise, extra) => Object.assign({ res, analise: analise || {}, amostra: "CRI-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80, cultura: "Milho" }, extra);
function gerar(ctx) {
  const brutos = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    return doc;
  };
  try { R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  assert.deepEqual(GeoPDF.naoRepresentaveis(brutos.join("")), []);
  const junto = brutos.join("").replace(/\s+/g, "");
  return { tem(f) { assert.ok(junto.includes(String(f).replace(/\s+/g, "")), "falta: " + f); }, naoTem(f) { assert.ok(!junto.includes(String(f).replace(/\s+/g, "")), "não devia ter: " + f); } };
}

test("o quadro traz os critérios das três classes, com página, o que se viu e o que só o perfil mostra", () => {
  const ctx = contexto(analisar("5YR 4/6", { estrutura: "blocos", cerosidade: "nitida", drenagem: "boa", profundidade_solo: "mais_de_100" }), LAB), r = S.calcular(ctx), l = gerar(ctx);
  l.tem("Critérios do SiBCS conferidos nesta amostra");
  l.tem("Critérios do SiBCS conferidos nas três classes mais prováveis");
  const linhas = S.linhas(r), tres = r.classes.slice(0, 3);
  linhas.forEach((i) => l.tem(i.exige + i.nesta + S.ROTULO[i.situacao] + i.classes));
  // nenhum critério das três classes fica de fora, e nenhum se repete
  tres.forEach((k) => {
    k.itens.forEach((i) => assert.equal(linhas.filter((x) => x.exige.startsWith(i.exige + " (p. ") && x.exige.includes(String(i.pagina)) && x.classes.split(/, | e /).includes(k.codigo)).length, 1, k.codigo + " " + i.id));
    assert.equal(linhas.filter((x) => x.exige === "Só o perfil mostra: " + k.perfil && x.classes.split(/, | e /).includes(k.codigo)).length, 1);
  });
  assert.equal(new Set(linhas.map((x) => x.exige)).size, linhas.length);
  l.tem(S.fraseTopo(r));
  l.tem(S.fraseOutras(r));
  l.tem("Santos et al. (2025)");
});

test("critério medido e não atendido: aviso com o peso medido em perfis reais, sem trocar a classe", () => {
  const res = analisar("2.5YR 3/6", { drenagem: "boa", profundidade_solo: "mais_de_100", argila_b: 40 }), antes = JSON.stringify(res.classes);
  const ctx = contexto(res, { v_b: 80, t_b: 25, m_b: 0 }), r = S.calcular(ctx), top = r.classes[0], l = gerar(ctx);
  assert.equal(top.contradita, true, top.codigo);
  assert.equal(JSON.stringify(res.classes), antes, "a conferência não mexe na classe");
  assert.match(S.fraseContra(r), /não (é atendido|são atendidos) pelo que foi medido ou visto no campo/);
  l.tem(S.fraseContra(r));
  l.tem("Esse sinal pede conferência no perfil, e não troca de classe");
  l.tem("em 5.132 perfis");
  l.tem("18,1%");
  l.tem("de 68,1% para 60,7%");
  l.tem(S.fraseFinal(ctx));
  assert.match(S.fraseFinal(ctx), /confira no perfil/);
  assert.match(R.laudoTexto(ctx), /Critérios do SiBCS: .*não atendido/);
});

test("nada medido contra a classe: o laudo diz que isso não a confirma e o que falta medir", () => {
  const ctx = contexto(analisar("5YR 4/6"), {}), r = S.calcular(ctx), l = gerar(ctx);
  assert.equal(r.classes[0].contradita, false);
  l.tem("Nada do que foi medido ou visto no campo a contradiz, mas isso não a confirma");
  l.tem(S.fraseFaltas(r));
  assert.match(S.fraseFaltas(r), /a CTC \(T\) do B/);
  l.naoTem("Esse sinal pede conferência no perfil");
  l.naoTem("Contraprova da calagem");
});

test("contraprova da calagem: as duas doses, a que V cada uma leva e os limites do método", () => {
  const res = analisar("5YR 4/6"), casos = [
    // [análise, cultura, o que o texto diz]
    [LAB, "Milho", /a dose sai em 1,\d t\/ha|a dose sai em 0,\d t\/ha/],
    [{ v_pct: 90, ctc_t: 9, argila: 40, m_pct: 0 }, "Milho", /Os dois métodos dizem o mesmo: não é preciso calcário\./],
    [{ v_pct: 20, ctc_t: 3, argila: 30, m_pct: 50 }, "Milho", /Com CTC menor que 4, esse método tende a indicar mais calcário que o necessário\./],
    [{ v_pct: 20, ctc_t: 14, argila: 60, m_pct: 30 }, "Milho", /Com CTC maior que 12, esse método tende a indicar menos calcário que o necessário\./],
    [{ v_pct: 10, ctc_t: 9, argila: 50, m_pct: 80 }, "Mandioca", /acima dos \d+% que mandioca pede/],
    [{ v_pct: 45, ctc_t: 10, argila: 50, m_pct: 5 }, "Soja", /a saturação por bases iria a \d+%, e soja pede \d+%/]
  ];
  casos.forEach(([a, cultura, esperado]) => {
    const ctx = contexto(res, a, { cultura }), f = S.fraseCalagem(ctx, motor.recomendar(res, cultura, a, 80, 20));
    assert.match(f, esperado, JSON.stringify(a) + "\n" + f);
    assert.doesNotMatch(f, RUIM);
  });
  // a conta à mão: S = 42% de 6,2 = 2,604; Al = 12 × 2,604 / 88 = 0,355; K = 78 × 0,00256 = 0,2; Ca + Mg = 2,40
  const ctx = contexto(res, LAB), l = gerar(ctx);
  l.tem("Contraprova da calagem");
  l.tem("0,36 de alumínio e 2,40 de cálcio com magnésio");
  l.tem("a dose sai em 0,9 t/ha, contra 1,8 t/ha pela saturação por bases");
  l.tem("(Sousa; Lobato, 2004, p. 82-83)");
  // sem um dos quatro números do laboratório, não há segunda conta
  ["v_pct", "ctc_t", "m_pct", "argila"].forEach((k) => assert.equal(S.fraseCalagem(contexto(res, Object.assign({}, LAB, { [k]: null })), motor.recomendar(res, "Milho", LAB, 80, 20)), null));
});

test("composição: o laboratório fica ao lado da faixa provável, com a camada de cada atributo", () => {
  const res = analisar("5YR 4/6"), ctx = contexto(res, LAB), m = S.medidas(ctx), l = gerar(ctx);
  assert.deepEqual(Object.keys(m), ["ph", "v_pct", "ctc_t", "m_pct"]);
  l.tem("Laboratório");
  l.tem("%42" + S.NA_FAIXA[m.v_pct.situacao]);
  l.tem("cmolc/dm³6,2" + S.NA_FAIXA[m.ctc_t.situacao]);
  // 10 e 50 cm são as profundidades em que os perfis foram lidos, e não a da amostra
  l.tem("a saturação por alumínio são da camada de cima, que recebe a calagem, lidos nos perfis a 10 cm de profundidade");
  l.tem("a argila, o silte, a areia e a matéria orgânica são do horizonte da foto, lidos nos perfis a 50 cm.");
  l.tem(S.fraseMedidas(m));
  // foto do horizonte de cima: a argila e a matéria orgânica também se comparam
  const cima = contexto(analisar("5YR 4/6", { horizonte: "A" }), LAB);
  assert.deepEqual(Object.keys(S.medidas(cima)), ["ph", "v_pct", "ctc_t", "m_pct", "argila", "mo"]);
  gerar(cima).tem("Todos os atributos são da camada de cima, lidos nos perfis a 10 cm de profundidade.");
  // sem laboratório, a tabela fica como era
  const sem = gerar(contexto(res, { t_b: 7 }));
  sem.naoTem("LaboratórioSituação");
  sem.tem("da camada de cima, que recebe a calagem");
  // fora da faixa: diz o que isso quer dizer e que a correção usa a medida
  const fora = S.fraseMedidas(S.medidas(contexto(res, { ph: 9, v_pct: 100 })));
  assert.match(fora, /^No laboratório, o pH ficou acima da faixa provável e a saturação por bases ficou acima da faixa provável\. Isso é comum/);
  assert.match(fora, /70,3% com pH, V, CTC e m na faixa e de 66,5% com algum fora/);
});

test("gesso: o laudo diz por que não indica e usa a medida da camada de baixo", () => {
  const res = analisar("5YR 4/6"), texto = (a) => R.laudoTexto(contexto(res, a));
  gerar(contexto(res, LAB)).tem("não indicada: a camada de baixo tem saturação por Al de 4% e cálcio de 1,8 cmolc/dm³");
  gerar(contexto(res, Object.assign({}, LAB, { m_b: 45 }))).tem("Subsolo pobre, medido na camada de baixo: saturação por Al de 45%");
  assert.match(texto(LAB), /Gessagem: não indicada: a camada de baixo tem saturação por Al de 4% e cálcio de 1,8 cmolc\/dm³\./);
  assert.match(texto({ m_pct: 3 }), /Gessagem: não indicada: sem sinal de subsolo ácido com alumínio\./);
  gerar(contexto(res, LAB)).tem("de 0 a 20 cm: pH (água) 5,4 · V% 42,0 · CTC (T) 6,2 · Argila (%) 30,0 · m% 12,0; camada de baixo: CTC (T) 7,0 · V% 55,0 · m% 4,0 · Ca 1,8");
});

test("as frases saem inteiras em qualquer combinação de cor, horizonte, campo e laboratório", () => {
  const cores = ["10R 3/6", "2.5YR 4/8", "5YR 4/6", "7.5YR 5/6", "10YR 6/4", "2.5Y 6/2", "10YR 2/1", "5Y 5/1"], campos = [{}, { estrutura: "blocos", cerosidade: "nitida", drenagem: "ma", profundidade_solo: "ate_50" },
    { estrutura: "granular", cerosidade: "nao", drenagem: "boa", profundidade_solo: "mais_de_100", argila_a: 20, argila_b: 45, transicao_abrupta: true }, { argila_b: 9 }, { argila_b: 40 }];
  const labs = [{}, LAB, { v_b: 80, t_b: 25, m_b: 0, v_pct: 80, ctc_t: 25, argila: 40 }, { argila: 8, ctc_t: 3, v_pct: 15, m_pct: 60, mo: 90, t_b: 20, m_b: 60 }], topos = new Set();
  const lugares = [[-5.178, -40.678], [-15.6, -47.7], [-27.2, -52.0], [-3.1, -60.0]];   // Crateús, DF, Chapecó e Manaus
  cores.forEach((cor, n) => campos.forEach((campo) => ["A", "B"].forEach((horizonte) => {
    const [lat, lon] = lugares[n % 4], res = analisar(cor, Object.assign({ horizonte, simulacoes: 0, lat, lon }, campo), n + 1);
    labs.forEach((a, j) => {
      const ctx = contexto(res, a, j === 2 ? { agua: { resultado: { entrada: { solo_quimica: { pst: 18 } } } } } : {}), r = S.calcular(ctx);
      topos.add(r.classes[0].codigo);
      [S.fraseTopo(r), S.fraseOutras(r), S.fraseContra(r), S.frasePeso(r), S.fraseFaltas(r), S.fraseFinal(ctx), S.linhaTexto(ctx), S.fraseCamadas(res), S.medidas(ctx) && S.fraseMedidas(S.medidas(ctx))].filter(Boolean).forEach((f) => {
        assert.doesNotMatch(f, RUIM, f);
        assert.match(f, /[.]$/, f);
        assert.ok(!f.includes("—"), f);
      });
    });
  })));
  assert.ok(topos.size >= 8, "a varredura passa por muitas classes: " + [...topos].join(" "));
});

test("a porcentagem de sódio do cartão da água entra nos critérios dos Planossolos", () => {
  const res = analisar("10YR 5/2", { argila_a: 10, argila_b: 35, transicao_abrupta: true, drenagem: "ma" });
  const de = (pst) => S.calcular(contexto(res, {}, pst === null ? {} : { agua: { resultado: { entrada: { solo_quimica: { pst } } } } })).classes.find((k) => k.codigo === "SN").itens.find((i) => i.id === "sodico");
  assert.equal(de(null).situacao, "falta");
  assert.equal(de(20).situacao, "atende");
  assert.equal(de(4).situacao, "nao_atende");
});
