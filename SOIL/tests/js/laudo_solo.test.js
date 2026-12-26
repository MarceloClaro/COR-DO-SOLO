/* Laudo 1.8.0: como o solo foi classificado, com a conta aberta, o acerto medido em perfis reais e as calibrações da cor feitas
 * por causa do celular (docs/CLASSIFICACAO_ESPEC.md e docs/CALIBRACAO_ESPEC.md, seção 5). O texto é lido do PDF. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");

const { D, motor, pesquisa: P, relatorio: R } = iniciar();
const C = require(path.join(WEB, "calibracao.js"));
const GeoPDF = require(path.join(WEB, "pdf.js"));
const LAT = -5.178, LON = -40.678, IDENTIDADE = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

function contexto(opcoes, extra) {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3);
  const op = Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "seco", textura: "media",
    horizonte: "B", profundidade_cm: 60, simulacoes: 200, drenagem: "boa", estrutura: "blocos" }, opcoes || {});
  const res = motor.analisarPixels(im.rgb, op);
  const sem = op.ref_branco ? motor.analisarPixels(im.rgb, Object.assign({}, op, { ref_branco: null, luz: null, perfil_cor: null, simulacoes: 0 })) : null;
  res.calibracao = C.relatorio(res, { sem_correcao: sem });
  return Object.assign({ res, amostra: "CRA-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80,
    sensibilidade: P.sensibilidade(im.rgb, op, res.classes[0].codigo), cultura: "Milho" }, extra || {});
}

/* Páginas do PDF e os textos de cada uma, decodificados do WinAnsi. */
function paginas(bytes) {
  const s = new TextDecoder("windows-1252").decode(bytes), out = [];
  s.replace(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g, (_, c) => {
    out.push((c.match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map((t) => t.slice(1, -4).replace(/\\([()\\])/g, "$1")));
    return "";
  });
  return out;
}
function gerar(ctx) {
  const brutos = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    return doc;
  };
  let bytes;
  try { bytes = R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  const todos = [].concat(...paginas(bytes)), junto = todos.join(" ");
  return { todos, junto, semEspaco: todos.join("").replace(/\s+/g, ""), brutos,
    tem(f) { assert.ok(this.semEspaco.includes(String(f).replace(/\s+/g, "")), String(f)); },
    naoTem(f) { assert.ok(!this.semEspaco.includes(String(f).replace(/\s+/g, "")), "não devia ter: " + f); } };
}
function entre(l, de, ate) {
  const i = l.todos.lastIndexOf(de), j = l.todos.indexOf(ate, i + 1);
  assert.ok(i >= 0, "falta " + de);
  assert.ok(j > i, "falta " + ate + " depois de " + de);
  return l.todos.slice(i, j);
}
function limpo(l, msg) {
  assert.ok(!/undefined|NaN|null|\?\?|\[object|Infinity/.test(l.junto), "nada por preencher " + (msg || ""));
  assert.deepEqual(GeoPDF.naoRepresentaveis(l.brutos.join("")), [], "todo caractere existe nas fontes do PDF " + (msg || ""));
}
const num = (s) => Number(String(s).replace(/\./g, "").replace(",", "."));

test("classes, ordens e chance fora da lista somam 100% no laudo", () => {
  const ctx = contexto(), l = gerar(ctx), res = ctx.res;
  const classes = entre(l, "Classificação provável (SiBCS)", "Ordem (1º nível)"), ordens = entre(l, "Ordem (1º nível)", "Informação da amostra");
  // seis primeiras classes, as demais somadas e a chance de outra classe
  const probs = (bloco) => bloco.filter((x) => /^\d{1,3},\d$/.test(x)).map(num);
  const pc = probs(classes), po = probs(ordens);
  assert.equal(pc.length, 8);
  assert.ok(Math.abs(pc.reduce((a, b) => a + b, 0) - 100) < 0.45, "classes: " + pc);
  assert.ok(Math.abs(po.reduce((a, b) => a + b, 0) - 100) < 0.45, "ordens: " + po);
  assert.ok(classes.includes("Outra classe, fora da lista") && ordens.includes("Outra classe, fora da lista"));
  l.tem(res.ordens[0].ordem);
  limpo(l);
});

/* As células de uma linha do quadro da conta, na ordem em que saem no PDF. */
function linhaDaConta(bloco, rotulo) {
  const i = bloco.findIndex((x) => x.replace(/\s/g, " ") === rotulo);
  assert.ok(i >= 0, "falta a linha " + rotulo);
  return bloco.slice(i + 1, i + 5);
}

test("o matiz e a faixa dele saem em notação Munsell, e as datas num só formato", () => {
  const casos = [[-12, "8RP"], [-2.5, "7,5R"], [-0.02, "10R"], [0, "10R"], [0.04, "10R"], [0.8, "0,8YR"], [6.6, "6,6YR"], [10, "10YR"], [14.6, "4,6Y"], [20, "10Y"], [21, "1GY"]];
  casos.forEach(([h, texto]) => assert.equal(R.matizMunsell(h), texto));
  const ctx = contexto(), l = gerar(ctx), h = ctx.res.incerteza.munsell_umida.h, dom = ctx.res.grupos[0];
  l.tem("matiz de " + R.matizMunsell(h[0]) + " a " + R.matizMunsell(h[1]) + "; valor ");
  assert.ok(l.todos.includes(R.matizMunsell(dom.medida.h)), "a tabela da cor traz o matiz com a letra da página");
  l.naoTem("escala numérica contínua usada pelo aplicativo");
  l.tem("(16/12/2026 18:00 UTC)");
  assert.doesNotMatch(l.junto + R.laudoTexto(ctx), /\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
});

test("a nota do triângulo só fala do traço quando a argila é uma faixa", () => {
  gerar(contexto()).tem("o traço sobre o triângulo é a faixa provável de argila");
  const l = gerar(contexto({ textura: null, argila_a: 16, argila_b: 30 }));
  l.naoTem("o traço sobre o triângulo");
  l.tem("a argila é a informada para o horizonte; as linhas tracejadas");
});

test("os conselhos não se repetem nem afirmam o que esta amostra não mostrou", () => {
  const { res } = contexto();
  for (const codigo of Object.keys(D.classes)) {
    const r = motor.recomendar(Object.assign({}, res, { classes: [Object.assign({}, res.classes[0], { codigo })] }), "Milho", {}, 80, 20);
    assert.ok(r.manejo.filter((m) => /fósforo/.test(m)).length <= 1, codigo + ": " + r.manejo.join(" | "));
    assert.ok(!r.manejo.some((m) => /^Solo com óxidos/.test(m)), codigo);
  }
  // com tudo respondido no campo, a dúvida não é só da foto
  const baixa = [{}, { textura: "media", profundidade_solo: "50_100", drenagem: "moderada", cerosidade: "nitida", relevo: "suave_ondulado", argila_a: 16, argila_b: 30 }]
    .map((op) => contexto(op).res).filter((r) => r.confianca === "baixa");
  assert.ok(baixa.length);
  baixa.forEach((r) => assert.ok(r.alertas.some((a) => a.startsWith("Confiança baixa: com o que foi informado, várias classes são possíveis.")), r.alertas.join(" | ")));
});

test("a conta impressa refaz a chance das três primeiras classes", () => {
  const ctx = contexto(), l = gerar(ctx), res = ctx.res, bloco = entre(l, "Informação da amostra", "Incerteza e índices estatísticos (Monte Carlo)");
  // cada linha traz o peso e as porcentagens das três classes; a linha final, a chance
  const f = res.conta.fatores;
  const linhas = bloco.join("|");
  f.forEach((x) => assert.ok(linhas.includes(x.peso.toFixed(2).replace(".", ",")), x.id));
  ["Cor úmida", "Lugar", "Textura: Média", "Estrutura do torrão: Blocos", "Drenagem: Boa"].forEach((r) =>
    assert.ok(bloco.some((x) => x.replace(/\s/g, " ").startsWith(r)), r));
  // pelos números arredondados do laudo, a razão entre as chances das classes se repete
  const cods = res.classes.slice(0, 3).map((c) => c.codigo), m = res.conta.modelo;
  const produto = (c) => f.reduce((s, x) => s * Math.pow(Number((100 * x.valores[c]).toFixed(1)) / 100, Number(x.peso.toFixed(2))), 1);
  const razao = produto(cods[1]) / produto(cods[0]), real = m.frequencias[cods[1]] / m.frequencias[cods[0]];
  assert.ok(Math.abs(razao - real) < 0.06, razao + " contra " + real);
  l.tem("produto dos números da coluna");
  // a chance final sai das duas linhas de cima e da constante impressa
  const freq = linhaDaConta(bloco, "Chance pelas frequências").slice(1).map(num), mod = linhaDaConta(bloco, "Chance pelo modelo treinado").slice(1).map(num);
  const fim = linhaDaConta(bloco, "Chance da classe").slice(1).map(num);
  // o sinal de raiz sai de outra fonte do PDF: a frase é lida antes de virar código da página
  const constante = num(l.brutos.join(" ").replace(/\s+/g, " ").match(/a chance da classe é (\d,\d+) × √/)[1]);
  assert.ok(Math.abs(constante - m.constante) < 1e-3);
  fim.forEach((x, i) => {
    assert.ok(Math.abs(constante * Math.sqrt(freq[i] * mod[i]) - x) < 0.2, `${cods[i]}: ${freq[i]} e ${mod[i]} dão ${x}`);
    assert.ok(Math.abs(x - 100 * res.classes[i].prob) <= 0.051);
  });
});

test("modelo treinado: o que é, quanto melhora em perfis de teste, o que não avalia e as fontes", () => {
  for (const op of [{}, { ref_branco: [214, 212, 205], luz: "ar_livre", umidade: "umido" }, { horizonte: "A" }]) {
    const ctx = contexto(op), l = gerar(ctx), H = op.horizonte === "A" ? "A" : "B", p1 = (x) => (100 * x).toFixed(1).replace(".", ",") + "%";
    const des = D.referencia.desempenho[H], total = ctx.res.erro_cor.total;
    const s = Object.keys(des.resumo).sort((a, b) => Math.abs(a - total) - Math.abs(b - total))[0], com = des.resumo[s], sem = des.sem_modelo[s];
    l.tem("árvores de decisão com reforço de gradiente");
    l.tem(`da classe de ${p1(sem.completo.top1)} para ${p1(com.completo.top1)}`);
    l.tem(`da ordem de ${p1(sem.completo.ordem)} para ${p1(com.completo.ordem)}`);
    l.tem(`só com a foto e o lugar, o da classe foi de ${p1(sem.cor.top1)} para ${p1(com.cor.top1)}`);
    l.tem("Vertissolo Háplico, com só 17 perfis");
    ["Friedman, 2001", "Pedregosa et al., 2011", "Genest; Zidek, 1986"].forEach((x) => l.tem(x));
    ["FRIEDMAN, J. H. ", "PEDREGOSA, F. ", "GENEST, C.; ZIDEK, J. V. "].forEach((x) => assert.ok(l.todos.some((y) => y.startsWith(x)), x));
    limpo(l, JSON.stringify(op));
  }
});

test("classe que o modelo não avalia entra na conta só com as frequências", () => {
  const ctx = contexto(), res = ctx.res, i = res.classes.findIndex((c) => c.codigo === "VX");
  res.classes = [res.classes[0], Object.assign({ motivos: [] }, res.classes[i])].concat(res.classes.filter((_, j) => j !== 0 && j !== i));
  const l = gerar(ctx), bloco = entre(l, "Informação da amostra", "Incerteza e índices estatísticos (Monte Carlo)");
  assert.equal(linhaDaConta(bloco, "Chance pelo modelo treinado")[2], "..");
  l.tem("classe com poucos perfis, que o modelo não avalia");
  limpo(l);
});

test("acerto medido, vizinhança e a pergunta que mais ajuda aparecem com os números do motor", () => {
  const ctx = contexto(), l = gerar(ctx), d = ctx.res.desempenho, pct = (x) => (100 * x).toFixed(1).replace(".", ",") + "%";
  l.tem("acertou a classe em " + pct(d.top1));
  l.tem("a ordem em " + pct(d.ordem));
  l.tem("3.021 perfis");
  l.tem("Embrapa Solos, 2026");
  l.tem("Zaidi");
  l.tem("45 perfis de referência");
  l.tem("profundidade até a rocha");
  // a estabilidade não é confundida com a chance da classe
  l.tem("A estabilidade mede só o efeito do erro da cor");
  l.naoTem("identificação firme");
  l.naoTem("faixas típicas");
});

test("calibrações por causa do celular: as dez, com fórmula, conta, contraprova e fonte", () => {
  for (const op of [{}, { ref_branco: [214, 212, 205], luz: "ar_livre" }, { ref_branco: [214, 212, 205], luz: "interior", umidade: "umido" },
    { ref_branco: [214, 212, 205], perfil_cor: { id: "cel", modelo: "reta", A: IDENTIDADE, b: [1, 0, -1], sigma: 2.6, erro_antes: 4.4, erro_depois: 2.6, n: 12 } }]) {
    const ctx = contexto(op), l = gerar(ctx);
    // o texto antes da codificação: o PDF escreve o sinal de menos com outra fonte
    entre(l, "Calibração da cor do celular", "CARACTERIZAÇÃO DO LOCAL");
    const bloco = l.brutos.slice(l.brutos.indexOf("Calibração da cor do celular")).join("").replace(/\s+/g, "");
    assert.equal(ctx.res.calibracao.length, 10);
    ctx.res.calibracao.forEach((i) => ["titulo", "formula", "conta", "resultado", "contraprova"].forEach((k) =>
      assert.ok(bloco.includes(i[k].replace(/\s+/g, "")), i.id + "." + k + ": " + i[k])));
    l.tem("Bundesverband Druck und Medien, 2018");
    limpo(l, JSON.stringify(op));
  }
  // sem a folha, o laudo diz quanto ela melhoraria o acerto; com a folha, não repete o conselho
  gerar(contexto()).tem("Com a folha branca na foto");
  gerar(contexto({ ref_branco: [214, 212, 205], luz: "ar_livre" })).naoTem("Com a folha branca na foto");
});

test("laudo sem lugar, sem respostas, no horizonte A e sem simulação continua completo", () => {
  const vazio = { textura: null, drenagem: null, estrutura: null, horizonte: null, profundidade_cm: null };
  const casos = [Object.assign({ lat: null, lon: null }, vazio), Object.assign({ simulacoes: 0 }, vazio), { horizonte: "A" },
    { argila_a: 18, argila_b: 42, transicao_abrupta: true, cerosidade: "nitida", relevo: "ondulado", profundidade_solo: "mais_de_100" }];
  casos.forEach((op) => {
    const ctx = contexto(op), l = gerar(ctx);
    limpo(l, JSON.stringify(op));
    l.tem("Classificação provável (SiBCS)");
    if (op.lat === null) l.tem("sem coordenadas");
    if (op.simulacoes === 0) l.tem("não há índices de incerteza");
    if (op.relevo) l.tem("Todas as perguntas de campo foram respondidas");
  });
});

test("identificação da amostra traz as respostas de campo e o que faltou responder", () => {
  const l = gerar(contexto()), q = entre(l, "Amostra e proveniência", "Procedimento de análise").join(" ").replace(/\s+/g, " ");
  assert.match(q, /Estrutura do torrão Blocos/);
  assert.match(q, /Drenagem Boa/);
  assert.match(q, /Não respondido no campo .*cerosidade/i);
  assert.match(q, /Correção de cor não \(sem folha branca na fotografia\)/);
  const m = gerar(contexto({ ref_branco: [214, 212, 205], luz: "ar_livre" }));
  m.tem("sim, pela folha branca da fotografia (ao ar livre)");
});

test("toda citação do laudo tem a referência e a edição vigente do SiBCS é a de 2025", () => {
  const l = gerar(contexto({ ref_branco: [214, 212, 205], luz: "ar_livre" }));
  l.tem("Santos et al., 2025");
  l.naoTem("Santos et al., 2018");
  l.tem("6. ed. rev. e ampl. Brasília, DF: Embrapa, 2025");
  ["EMBRAPA SOLOS. ", "LI, S. ", "ZAIDI, N. A. ", "GÓMEZ-ROBLEDO, L. ", "NODI, S. S. ", "INTERNATIONAL ELECTROTECHNICAL COMMISSION. ",
    "COMMISSION INTERNATIONALE DE L'ÉCLAIRAGE. ", "BUNDESVERBAND DRUCK UND MEDIEN. "].forEach((x) => assert.ok(l.todos.some((y) => y.startsWith(x)), x));
});

test("laudo em texto: acerto medido, ordem, cor corrigida ou não e nenhuma certeza", () => {
  const ctx = contexto(), t = R.laudoTexto(ctx), d = ctx.res.desempenho;
  assert.match(t, new RegExp("Ordem \\(1º nível\\): " + ctx.res.ordens[0].ordem));
  assert.match(t, new RegExp("acerta a classe em " + Math.round(100 * d.top1) + "%"));
  assert.match(t, /Cor do celular: sem folha branca na foto/);
  assert.doesNotMatch(t, /undefined|NaN|faixas típicas/);
  const b = R.laudoTexto(contexto({ ref_branco: [214, 212, 205], luz: "ar_livre" }));
  assert.match(b, /Cor do celular: corrigida pela folha branca \(ao ar livre\)/);
});
