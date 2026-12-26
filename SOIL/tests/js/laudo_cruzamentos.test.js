/* Laudo 1.8.0: análise integrada do solo (docs/CRUZAMENTOS_ESPEC.md, L1 a L6). O texto é lido do PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, pesquisa: P, relatorio: R } = iniciar();
const C = require(path.join(WEB, "calibracao.js")), GeoPDF = require(path.join(WEB, "pdf.js")), Agua = require(path.join(WEB, "agua.js")), X = require(path.join(WEB, "cruzamentos.js"));
const S = R.cruzamentos, REVISAO = { numero: 2, resumo: "5d41402abc4b2a76b9719d911017c592".repeat(2) };
const LAB = { ph: 5.2, v_pct: 32, ctc_t: 9.5, argila: 52, m_pct: 38, p: 4.5, k: 38, mo: 24 };

async function contexto(op, extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3), x = extra || {};
  const res = motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30 }, op || {}));
  res.calibracao = C.relatorio(res, {});
  const agua = { resultado: Agua.avaliar(AG.entrada({ composicao: res.composicao, granulometria: x.granulometria || null, municipio_ibge: "2304103", agua: x.agua || { ecw: null, ras: null },
    classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }], sistema: x.sistema || null }), AG.TABELAS), revisao: REVISAO };
  return Object.assign({ res, analise: {}, amostra: "CRA-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80, cultura: "Milho", territorio: await levantamento({ fonte: "janela" }), agua }, x.ctx || {});
}
function gerar(ctx) {
  const brutos = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    return doc;
  };
  try { R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  const inicio = brutos.findIndex((s) => s.includes("ANÁLISE INTEGRADA DO SOLO")), fim = brutos.findIndex((s, i) => i > inicio && s.includes("CONSIDERAÇÕES FINAIS"));
  assert.ok(inicio > 0 && fim > inicio, "a seção existe, antes das considerações finais");
  const semEspaco = brutos.slice(inicio, fim).join("").replace(/\s+/g, "");
  return { brutos, semEspaco, final: brutos.slice(fim).join("").replace(/\s+/g, ""), referencias: brutos.slice(brutos.indexOf("REFERÊNCIAS")).join(" "), secao: brutos.slice(inicio, fim).join(" "),
    tem(f) { assert.ok(this.semEspaco.includes(String(f).replace(/\s+/g, "")), "falta: " + f + "\n" + this.secao.slice(0, 600)); },
    naoTem(f) { assert.ok(!this.semEspaco.includes(String(f).replace(/\s+/g, "")), "não devia ter: " + f); } };
}
const RUIM = /undefined|NaN|\bnull\b|\[object|Infinity|\s{2,}|\.\.|,,| ,| \./;

test("L1 e L2: a seção traz o quadro-resumo com cada cruzamento, a aptidão, o ano no perfil, a explicação de cada item e o que faltou", async () => {
  const ctx = await contexto(), c = S.calcular(ctx), l = gerar(ctx);
  assert.deepEqual(GeoPDF.naoRepresentaveis(l.brutos.join("")), []);
  assert.doesNotMatch(l.secao, /undefined|NaN|null|\[object|Infinity/);
  S.textos(c).forEach((t) => {
    l.tem(t.titulo);
    l.tem(t.achado);
    l.tem(t.fazer);
    l.tem(t.rotulo);
  });
  ["Resumo da análise integrada do solo", "Aptidão agrícola das terras", "O ano no perfil", "Por que cada cruzamento importa e o que fazer", "O que ficou sem cruzar"].forEach((s) => l.tem(s));
  l.tem("sais da água, chuva e drenagem: falta a condutividade elétrica (CE) da água de irrigação");
  // a classe e os graus do quadro são os do cálculo
  l.tem("A classe é " + c.r.aptidao.simbolo);
  assert.equal(c.r.aptidao.simbolo, "4(p)");
  l.tem("Tabela 11 do livro, a do trópico semiárido, porque o município está na lista oficial do Semiárido");
  l.tem("O método avalia a terra sem irrigação");
});

test("números de quatro algarismos ou mais saem com ponto de milhar no laudo inteiro, no texto, nos quadros e nas figuras", async () => {
  const ctx = await contexto(null, { ctx: {} }), l = gerar(ctx), soltos = l.brutos.join(" | ");
  const RE = /(?<![\w.,/:;°\-])\d{4,7}(?:,\d+)? ?(?:mm|ha|m|km|km²|kg|g|t|MJ|nT|pixels|perfis|células)(?![\wà-ú²³])/g;
  assert.deepEqual(soltos.match(RE), null);
  assert.match(soltos, /\d\.\d{3} de \d\.\d{3} pixels válidos/, "a área analisada");
  assert.ok(soltos.includes("1.000 km"), "a escala do mapa do Brasil");
  const inicio = l.brutos.indexOf("Erosividade da chuva (MJ mm/(ha h))");
  assert.ok(inicio > 0);
  assert.ok(l.brutos.slice(inicio - 12, inicio).includes("1.000"), l.brutos.slice(inicio - 12, inicio).join(" "));
});

test("L3: cada citação da seção está nas referências, e as referências do módulo só entram quando ele cita", async () => {
  const ctx = await contexto(), l = gerar(ctx), ids = S.referencias(ctx);
  ["RAMALHO FILHO, A.; BEEK, K. J.", "THORNTHWAITE, C. W.; MATHER, J. R.", "LOMBARDI NETO, F.; MOLDENHAUER, W. C.", "OLIVER, J. E.", "BROUWER, C.", "RHOADES, J. D.", "FONTANA, A.", "SOUSA, D. M. G. de; LOBATO, E.; REIN, T. A."].forEach((x) =>
    assert.ok(l.referencias.replace(/\s+/g, "").includes(x.replace(/\s+/g, "")), x));
  const chaves = (o) => R.referencias(Object.assign({ app: D.autor, data: ctx.data }, o)).map((r) => r.id);
  ids.forEach((i) => assert.ok(chaves(ctx).includes(i), i));
  assert.ok(!chaves({ territorio: ctx.territorio }).includes("ramalho1995"));
});

test("L4: com laboratório e água analisada, o laudo dá a classe e a dose de fósforo e potássio, o alumínio, a matéria orgânica e os sais", async () => {
  const ctx = await contexto({ textura: "argilosa", drenagem: "boa", relevo: "suave_ondulado" }, { granulometria: { areia: null, silte: null, argila: 520 }, agua: { ecw: 1.2, ras: 4 }, sistema: "sulcos_abertos", ctx: { analise: LAB } });
  const l = gerar(ctx), v = (id) => S.calcular(ctx).r.itens.find((i) => i.id === id).valores;
  l.tem("O fósforo de 4,5 mg/dm³ fica na classe " + v("fosforo").classe + " para 52% de argila");
  l.tem("são cerca de " + R.fmt(v("fosforo").dose, 0) + " kg/ha de P₂O₅");
  assert.doesNotMatch(l.brutos.join(" "), /P2O5|K2O|CaCO3/, "as fórmulas levam o índice, como nos quadros da correção");
  l.tem("O potássio de 38 mg/dm³ é " + v("lixiviacao").k_classe);
  l.tem("A saturação por alumínio medida de 0 a 20 cm é de 38%");
  l.tem("Amostre de 20 a 60 cm: o gesso se justifica nessa camada");
  l.tem("A matéria orgânica de 2,4%");
  l.tem("Cada 100 mm de uma água com CE de 1,2 dS/m deixam cerca de 840 kg de sais por hectare");
  l.tem("O sistema escolhido no cartão da água é de superfície: troque-o");
  l.tem("do laboratório");
  l.naoTem("O que ficou sem cruzar");
});

test("L5: sem mapa, sem clima e sem laboratório, a seção sai com o que há e diz o que falta, sem falar do relevo nem inventar classe", async () => {
  const ctx = await contexto(null, { ctx: { territorio: null, agua: null } }), l = gerar(ctx);
  l.tem("aptidão agrícola das terras: faltam o clima do ponto");
  l.tem("água do perfil e clima do ano: falta o clima do ponto");
  l.naoTem("A classe é");
  l.naoTem("O ano no perfil");
  l.naoTem("a posição no relevo");
  assert.ok(l.final.includes("faltou dado para a classe de aptidão agrícola".replace(/\s+/g, "")));
  assert.equal(S.fraseResumo(ctx), null);
});

test("L6: resumo, considerações finais e laudo em texto dizem a classe, o que pede ação e o que fazer", async () => {
  const ctx = await contexto(), l = gerar(ctx), T = S.textos(S.calcular(ctx)), txt = R.laudoTexto(ctx);
  assert.ok(R.resumo(ctx).texto.includes(S.fraseResumo(ctx)));
  assert.ok(l.final.includes(S.fraseFinal(ctx).replace(/\s+/g, "")));
  assert.match(S.fraseFinal(ctx), /classe de aptidão agrícola é 4\(p\), terra para pastagem plantada, com aptidão restrita\. Pede.* ação: /);
  // os títulos têm vírgula ("chuva, declive e erosão"): o que separa um do outro é o ponto e vírgula
  ["alerta", "atencao"].forEach((nivel) => {
    const t = T.filter((x) => x.nivel === nivel && x.id !== "aptidao").map((x) => x.titulo.charAt(0).toLowerCase() + x.titulo.slice(1));
    if (t.length) assert.ok(S.fraseFinal(ctx).includes((nivel === "alerta" ? " ação: " : " atenção: ") + t.join("; ") + "."), S.fraseFinal(ctx));
  });
  assert.ok(T.filter((x) => x.nivel === "atencao").length > 1);
  assert.ok(txt.includes("*Análise integrada do solo*"));
  T.forEach((t) => assert.equal(txt.includes("- " + t.titulo + ": " + t.achado), t.id === "aptidao" || t.nivel === "alerta" || t.nivel === "atencao", t.id));
});

test("textura: cada fonte diz a camada, e quem já tem a argila do laboratório não é mandado pedir a granulometria", async () => {
  const c = S.calcular(await contexto()), de = (fontes) => {
    const e = Object.assign({}, c.e, { fontes_argila: fontes });
    return S.textos({ e, r: X.analisar(e, D.cruzamentos) }).find((t) => t.id === "textura");
  };
  const lab = { fonte: "laboratorio", valor: 16, camada: "cima" }, iguais = de([lab, { fonte: "soilgrids", valor: 22, camada: "cima" }, { fonte: "mapa", grupo: "media", camada: "cima" }]);
  assert.equal(iguais.achado, "Laboratório de 0 a 20 cm, média (16%); SoilGrids de 0 a 30 cm, média (22%); mapa do IBGE na superfície, média.");
  assert.match(iguais.fazer, /bem apoiada/);
  const outras = de([lab, { fonte: "soilgrids", valor: 40, camada: "cima" }]);
  assert.equal(outras.nivel, "atencao");
  assert.equal(outras.fazer, "Nas contas vale a argila do laboratório, medida na amostra: confira se a amostra é deste ponto e desta camada.");
  const campo = de([{ fonte: "tato", grupo: "media", camada: "baixo" }, { fonte: "soilgrids", valor: 40, camada: "baixo" }, { fonte: "mapa", grupo: "argilosa", camada: "baixo" }]);
  assert.equal(campo.achado, "Tato, média; SoilGrids de 30 a 100 cm, argilosa (40%); mapa do IBGE no subsolo, argilosa.");
  assert.match(campo.fazer, /^Peça a granulometria/);
  assert.equal(de([{ fonte: "informada", valor: 30, camada: "baixo" }, { fonte: "soilgrids", valor: 29, camada: "baixo" }]).achado, "Argila informada no formulário, média (30%); SoilGrids de 30 a 100 cm, média (29%).");
});

test("meses por extenso: os blocos emendam dezembro com janeiro", () => {
  assert.equal(S.quando([6, 7, 8, 9, 10, 11, 12]), "de junho a dezembro");
  assert.equal(S.quando([1, 11, 12]), "de novembro a janeiro");
  assert.equal(S.quando([3, 7, 8, 9]), "em março e de julho a setembro");
  assert.equal(S.quando([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), "de janeiro a dezembro");
  assert.equal(S.quando([5]), "em maio");
});

test("frases: em 6.000 combinações de solo, clima, relevo, campo e laboratório, nenhuma sai incompleta, e toda fonte citada existe", () => {
  const al = motor.aleatorio(20261225), ent = (a, b) => a + (b - a) * al(), um = (v) => v[Math.floor(al() * v.length)], talvez = (f, p) => (al() < (p || 0.5) ? f() : null);
  const usdas = Object.keys(D.agua.classes_texturais), codigos = Object.keys(D.classes), cit = new R.Citador(D.autor, "2026-12-16T18:00:00Z", []), vistos = {}, leituras = new Set();
  for (let n = 0; n < 6000; n++) {
    const codigo = um(codigos), at = D.classes[codigo].atributos, arg = ent(3, 80), seco = al() < 0.4, decl = ent(0, 60) * al();
    const e = { lat: ent(-33, 5), bioma: um(["Cerrado", "Caatinga", "Amazônia"]), horizonte: um(["A", "B", null]), cor: { v: ent(2, 7), c: ent(0.5, 8), gley: al() < 0.1 }, mosqueado: al() < 0.1,
      classe: { codigo, nome: D.classes[codigo].nome, prob: 0.4, drenagem: at.drenagem, profundidade: at.profundidade, fertilidade: at.fertilidade, restricoes: at.restricoes.slice() },
      drenagem: talvez(() => um(["boa", "moderada", "imperfeita", "ma"])), profundidade_solo: talvez(() => um(["ate_50", "50_a_100", "mais_de_100"])), relevo: null, transicao_abrupta: talvez(() => al() < 0.5),
      quimica: { v: ent(3, 95), t: ent(1, 30), m: ent(0, 90), medidos: um([[], ["v", "t"], ["v", "t", "m"]]), p: talvez(() => ent(0.5, 60)), k: talvez(() => ent(5, 200)), mo: talvez(() => ent(4, 70)) },
      cees: talvez(() => ent(0, 18), 0.2), pst: talvez(() => ent(0, 30), 0.2), ecw: talvez(() => ent(0.05, 5)), argila: { valor: arg, origem: um(["laboratorio", "classe"]) }, textura_usda: um(usdas),
      clima: talvez(() => ({ chuva: Array.from({ length: 12 }, () => (seco ? ent(0, 60) : ent(0, 350))), et0: Array.from({ length: 12 }, () => ent(60, 220)), anos: [2001, 2025], semiarido: seco, semiarido_origem: "oficial" }), 0.85),
      ad: ent(0.4, 2), evaporacao: talvez(() => ({ faixa: [ent(5, 30), ent(30, 90)], dias: 120 })), lamina_anual: talvez(() => ent(200, 2500)), metodo: talvez(() => um(["Superfície", "Aspersão", "Localizado"])),
      terreno: talvez(() => ({ declive: talvez(() => decl, 0.9), origem: um(["mapa", "campo"]), tpi: talvez(() => ent(-30, 30), 0.8) }), 0.85), mapa: um([null, "classe", "componente", "ordem", "diverge"]),
      fontes_argila: [{ fonte: um(["laboratorio", "tato", "classe"]), grupo: um(["arenosa", "media", "argilosa", "muito_argilosa"]) }].concat(al() < 0.7 ? [{ fonte: "soilgrids", valor: ent(5, 75) }] : []),
      ndvi: talvez(() => ({ media: ent(0.05, 0.95), meses: [1, 2, 3], de: "2026-01-01", ate: "2026-03-30" })) };
    const c = { e, r: X.analisar(e, D.cruzamentos) };
    S.textos(c).forEach((t) => {
      const tudo = [t.titulo, t.achado, t.porque, t.fazer, t.rotulo].join(" | ");
      assert.doesNotMatch(tudo.replace(/ \| /g, " "), RUIM, tudo);
      [t.achado, t.porque, t.fazer].forEach((f) => assert.match(f, /^[A-ZÀ-Ú].*\.$/u, f));
      t.cit.forEach((i) => assert.ok(cit.c(i).length > 4, i));
      if (t.id === "drenagem") {
        const v = c.r.itens.find((i) => i.id === "drenagem").valores;
        leituras.add(v.leitura);
        if (v.tpi === null) assert.doesNotMatch(t.achado, /relevo|entorno/);
      }
      vistos[t.id] = (vistos[t.id] || 0) + 1;
    });
    S.faltas(c).forEach((f) => assert.doesNotMatch(f, RUIM, f));
    if (c.r.aptidao) assert.match(S.nomeDaTerra(c.r.aptidao), /^terra (para|sem) .+/);
  }
  assert.equal(Object.keys(vistos).length, 14, Object.keys(vistos).join(", "));
  assert.equal(leituras.size, 6, [...leituras].join(", "));
});
