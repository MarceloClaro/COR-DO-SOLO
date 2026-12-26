/* Trechos de tela da cor e da classificação (docs/CALIBRACAO_ESPEC.md, seção 7): perguntas de campo, acerto esperado,
 * folha branca, conta aberta e calibrações. As funções devolvem HTML e não tocam na página. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { WEB, iniciar, imagemFicha } = require("./_iniciar.js");

const { D, motor } = iniciar();
const Cal = require(path.join(WEB, "calibracao.js"));
const T = require(path.join(WEB, "telas.js"));

const texto = (h) => h.replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const contar = (h, re) => (h.match(re) || []).length;
const limpo = (h) => assert.doesNotMatch(h, /undefined|NaN|null|\[object/);
const pergunta = (id) => D.perguntas.find((q) => q.id === id);
const base = { ...imagemFicha(D, "5YR 4/6"), lat: -5.18, lon: -40.68, horizonte: "B", textura: "media", simulacoes: 100 };
const BRANCO = [205, 207, 226];
function analisar(op) {
  const { rgb, ...o } = { ...base, ...op };
  const res = motor.analisarPixels(rgb, o);
  res.calibracao = Cal.relatorio(res, {});
  return res;
}

// ------------------------------------------------------------- perguntas de campo --
test("pergunta de campo: um grupo de opções com Não sei, a resposta atual marcada e a ajuda de cada nível", () => {
  for (const id of ["textura", "estrutura", "cerosidade", "profundidade", "drenagem", "relevo"]) {
    const q = pergunta(id), h = T.pergunta(q, q.niveis[1].id);
    assert.equal(contar(h, /role="radio"/g), q.niveis.length + 1);
    assert.equal(contar(h, /aria-checked="true"/g), 1);
    assert.match(h, new RegExp(`aria-checked="true" data-campo="${T.coluna(id)}" data-nivel="${q.niveis[1].id}"`));
    assert.match(h, new RegExp(`role="radiogroup" aria-label="${q.rotulo}"`));
    assert.match(h, /aria-expanded="false"/);
    for (const n of q.niveis) assert.ok(texto(h).includes(`${n.rotulo}: ${n.ajuda}`), n.id);
    limpo(h);
  }
  assert.match(T.pergunta(pergunta("drenagem"), ""), /aria-checked="true" data-campo="drenagem" data-nivel=""/);
  assert.equal(T.coluna("profundidade"), "profundidade_solo");
});

// --------------------------------------------------------------- acerto esperado --
test("o acerto esperado no formulário é o mesmo que o motor devolve depois da análise", () => {
  const casos = [
    {}, { umidade: "umido" }, { horizonte: "A", textura: null }, { lat: null, lon: null }, { lat: 40, lon: -3 },
    { drenagem: "boa", relevo: "plano", estrutura: "blocos", cerosidade: "nitida", profundidade_solo: "mais_de_100" },
    { textura: null, argila_a: 18, argila_b: 42 }, { ref_branco: BRANCO, luz: "ar_livre" },
    { ref_branco: BRANCO, luz: "ar_livre", perfil_cor: { id: "x", modelo: "nenhum", A: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], b: [0, 0, 0], sigma: 3.1 } },
  ];
  for (const c of casos) {
    const res = analisar({ ...c, simulacoes: 0 }), { rgb, ...o } = { ...base, ...c };
    const p = T.previsao({ ...o, folha: !!c.ref_branco });
    assert.deepEqual(p.desempenho, res.desempenho, JSON.stringify(c));
    assert.equal(p.erro.total, res.erro_cor.total);
  }
});

test("o texto do acerto diz os números, quantos perfis e a resposta que mais ajuda", () => {
  const f = { lat: -5.18, lon: -40.68, horizonte: "B", umidade: "seco", folha: false }, p = T.previsao(f), t = texto(T.acerto(p));
  assert.ok(t.includes(motor.dados().referencia.desempenho.B.completos.toLocaleString("pt-BR")), t);
  assert.ok(t.includes(Math.round(100 * p.desempenho.top1) + "%"));
  assert.ok(t.includes(pergunta(p.desempenho.proximas[0].evidencia).pedido));
  assert.match(t, /folha branca/);
  const tudo = T.previsao({ ...f, folha: true, textura: "media", argila_a: 10, argila_b: 30, drenagem: "boa", relevo: "plano", estrutura: "blocos",
    cerosidade: "nao", profundidade_solo: "ate_50" });
  assert.equal(tudo.desempenho.proximas.length, 0);
  assert.match(texto(T.acerto(tudo)), /todas as respostas/);
  assert.doesNotMatch(texto(T.acerto(tudo)), /folha branca/);
});

// ----------------------------------------------------------------- folha branca --
const lisa = (r, g, b, larg = 80, alt = 60) => {
  const rgb = new Uint8ClampedArray(larg * alt * 4);
  for (let i = 0; i < larg * alt; i++) rgb.set([r, g, b, 255], 4 * i);
  return { rgb, larg, alt, canais: 4 };
};
test("medida da folha: mostra a cor antes e depois e diz o próximo passo ou o que refazer", () => {
  const f = lisa(150, 152, 168), av = Cal.avaliarFolha(f.rgb, { ...f, luz: "ar_livre" }), h = T.folha(av);
  assert.equal(av.ok, true);
  assert.equal(contar(h, /class="amostra"/g), 2);
  assert.match(texto(h), /Luz pareja/);
  assert.match(texto(h), /fotografe o solo sobre esta folha, com um pedaço dela aparecendo/);
  limpo(h);
  const e = lisa(255, 255, 255), ruim = Cal.avaliarFolha(e.rgb, { ...e, luz: "ar_livre" }), hr = T.folha(ruim);
  assert.equal(ruim.ok, false);
  for (const p of ruim.problemas) assert.ok(texto(hr).includes(p.texto));
  assert.doesNotMatch(texto(hr), /fotografe o solo/);
});

test("folha na foto do solo: achada, não achada, estourada ou diferente da primeira", () => {
  const f = lisa(150, 152, 168), av = Cal.avaliarFolha(f.rgb, { ...f, luz: "ar_livre" });
  const achada = { x: 0.1, y: 0.1, ref: [150, 152, 168], lab: av.lab, claridade: av.claridade, area: 0.2, estourado: 0 };
  assert.deepEqual(T.folhaNaFoto(achada, null), { usar: true, texto: T.TEXTOS.achada });
  assert.equal(T.folhaNaFoto(null, null).usar, false);
  assert.match(T.folhaNaFoto(null, null).texto, /[Nn]ão achei a folha/);
  assert.equal(T.folhaNaFoto({ ...achada, estourado: 0.5 }, null).usar, false);
  assert.match(T.folhaNaFoto({ ...achada, estourado: 0.5 }, null).texto, /clara demais/);
  const outra = Cal.compararFolhas(av, { ref: [240, 120, 60] });
  assert.equal(outra.mesma_folha, false);
  const r = T.folhaNaFoto({ ...achada, ref: [240, 120, 60] }, outra);
  assert.equal(r.usar, false);
  assert.match(r.texto, /refaça as duas fotos/);
  assert.equal(T.folhaNaFoto(achada, Cal.compararFolhas(av, achada)).usar, true);
  // o ponto tocado pela pessoa vale mesmo assim, com o aviso
  const t = T.folhaNaFoto({ ...achada, ref: [240, 120, 60] }, outra, true);
  assert.equal(t.usar, true);
  assert.match(t.texto, /não combina/);
  assert.equal(T.folhaNaFoto(achada, null, true).texto, T.TEXTOS.tocada);
});

test("calibração do celular: resumo guardado, resultado do ajuste e opções da carta", () => {
  const cores = ["2.5YR 3/4", "2.5YR 4/6", "5YR 5/6", "7.5YR 5/6", "10YR 6/4", "10YR 8/2", "5YR 3/3", "10YR 3/2"];
  const pares = cores.map((c) => {
    const f = D.fichas.find((x) => x.n === c), lab = motor.rgbParaLab(...f.rgb);
    return { nome: c, medida: [0.9 * lab[0] + 6, lab[1] + 2, lab[2] - 1], conhecida: lab, foto: 1 };
  });
  const aj = Cal.ajustar(pares), h = T.ajuste(aj), t = texto(h);
  assert.equal(aj.ok, true);
  assert.ok(t.includes("uma reta por canal"));
  assert.ok(t.includes("8 cores"));
  assert.match(t, /antes.*depois/i);
  limpo(h);
  const falta = texto(T.ajuste(Cal.ajustar(pares.slice(0, 3))));
  assert.match(falta, /pelo menos 6 cores/);
  const p = { ...aj, id: "a", nome: "samsung SM-G991B", criado_em: "2026-12-24T12:00:00Z", ativa: true, camera: { fabricante: "samsung", modelo: "SM-G991B" } };
  const l = texto(T.perfil(p));
  assert.match(l, /samsung SM-G991B/);
  assert.match(l, /24\/12\/2026/);
  assert.match(l, /em uso/i);
  limpo(T.perfil({ ...p, nome: null, ativa: false }));
  const o = T.opcoesMunsell(D.fichas);
  assert.equal(o.matizes.reduce((s, m) => s + o.fichas[m].length, 0), D.fichas.length);
  assert.ok(o.matizes.includes("7.5YR"));
  assert.ok(o.fichas["7.5YR"].includes("5/6"));
  assert.ok(o.matizes.indexOf("2.5YR") < o.matizes.indexOf("10YR"));
  const voltas = o.matizes.flatMap((m) => o.fichas[m].map((vc) => T.notacao(m, vc)));      // inclui os cinzas, "N2.5"
  assert.deepEqual([...voltas].sort(), D.fichas.map((f) => f.n).sort());
});

// -------------------------------------------------------------------- resultado --
test("acerto medido no resultado: classe, três primeiras e ordem, em perfis de teste", () => {
  const res = analisar({}), t = texto(T.acertoMedido(res)), d = res.desempenho;
  for (const x of [d.top1, d.top3, d.ordem]) assert.ok(t.includes(Math.round(100 * x) + "%"), t);
  assert.ok(t.includes("3.021"));
});

test("acerto geral do método: só a foto com a folha, e com todas as respostas de campo", () => {
  const t = texto(T.acertoGeral()), r = D.referencia, b = r.desempenho.B.resumo["4.0"], p = (x) => `${Math.round(100 * x)}%`;
  assert.ok(t.includes(`${r.perfis.usados.toLocaleString("pt-BR")} perfis`) && t.includes(`${r.perfis.levantamentos} levantamentos`));
  assert.match(t, new RegExp(`foto e a folha branca.*${p(b.cor.top1)}.*${p(b.cor.ordem)}`));
  assert.match(t, new RegExp(`respostas de campo.*${p(b.completo.top1)}.*${p(b.completo.ordem)}`));
});

test("ordens: as cinco mais prováveis e o resto, somando o total", () => {
  const res = analisar({}), h = T.ordens(res);
  assert.equal(contar(h, /class="trilho"/g), 5);
  // a barra mostra a própria porcentagem, na mesma escala das barras das classes
  const larguras = [...h.matchAll(/width:([\d.]+)%/g)].map((m) => Number(m[1]));
  larguras.forEach((w, i) => assert.ok(Math.abs(w - Math.max(2, 100 * res.ordens[i].prob)) < 1e-9, String(w)));
  assert.ok(texto(h).includes(res.ordens[0].ordem));
  limpo(h);
});

test("conta aberta: um fator por linha, com o peso e a frequência nas três primeiras classes", () => {
  const res = analisar({ drenagem: "boa", relevo: "plano" }), h = T.conta(res), t = texto(h), m = res.conta.modelo;
  assert.equal(contar(h, /<tr>/g), 1 + res.conta.fatores.length + 3);          // cabeçalho, fatores, as duas chances e a final
  for (const c of res.classes.slice(0, 3)) assert.ok(t.includes(c.codigo));
  const p1 = (x) => (100 * x).toFixed(1).replace(".", ","), tres = res.classes.slice(0, 3).map((c) => c.codigo);
  assert.ok(t.replace(/\s/g, "").includes("Chancepelasfrequências–" + tres.map((c) => p1(m.frequencias[c])).join("")), t);
  assert.ok(t.replace(/\s/g, "").includes("Chancepelomodelotreinado–" + tres.map((c) => p1(m.chance[c])).join("")), t);
  assert.match(t, /média geométrica/);
  assert.match(t, /Drenagem: Boa/);
  assert.match(t, /Relevo: Plano/);
  limpo(h);
});

test("conta aberta: a classe que o modelo não avalia aparece com traço, e a chance dela é a das frequências", () => {
  const res = analisar({}), i = res.classes.findIndex((c) => res.conta.modelo.chance[c.codigo] === null);
  assert.ok(i >= 0, "o Vertissolo Háplico fica fora do modelo");
  const trocado = Object.assign({}, res, { classes: [res.classes[i]].concat(res.classes.filter((_, j) => j !== i)) });
  const t = texto(T.conta(trocado));
  assert.match(t.replace(/\s/g, ""), /Chancepelomodelotreinado––/);
  assert.match(t, /poucos perfis medidos/);
  limpo(T.conta(trocado));
});

test("calibrações: os dez itens com situação, fórmula, conta, resultado, contraprova e fonte", () => {
  const res = analisar({ ref_branco: BRANCO, luz: "ar_livre" }), h = T.calibracoes(res, (ids) => "(" + ids.join("; ") + ")"), t = texto(h);
  assert.equal(contar(h, /<details/g), 10);
  for (const i of res.calibracao) {
    assert.ok(t.includes(i.titulo), i.id);
    for (const k of ["motivo", "formula", "conta", "resultado", "contraprova"]) assert.ok(t.includes(i[k]), i.id + "." + k);
    if (i.cit.length) assert.ok(t.includes("(" + i.cit.join("; ") + ")"), i.id);
  }
  assert.equal(contar(h, /Contraprova/g), 10);
  limpo(h);
  assert.match(texto(T.calibracoes({ ...res, calibracao: undefined }, () => "")), /não foram registradas/);
});

test("todo texto vindo de fora sai escapado", () => {
  const res = analisar({ ref_branco: BRANCO, luz: "ar_livre", perfil_cor: { id: "x", nome: "<img src=x>", modelo: "nenhum", A: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    b: [0, 0, 0], sigma: 3, erro_antes: 3, erro_depois: 3, n: 8, n_fotos: 1, deixados: "par" } });
  assert.doesNotMatch(T.calibracoes(res, () => ""), /<img/);
});
