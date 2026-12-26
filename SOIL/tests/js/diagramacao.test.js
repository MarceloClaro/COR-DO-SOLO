/* Diagramação dos relatórios em PDF: o sumário ocupa quantas páginas precisar, o título não fica longe do que ele anuncia e nada sai das
 * margens da NBR 10719. As conferências são feitas no PDF pronto, em vários laudos completos. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const GeoPDF = require(path.join(WEB, "pdf.js")), Agua = require(path.join(WEB, "agua.js")), Calibracao = require(path.join(WEB, "calibracao.js"));
const CM = 72 / 2.54, A4 = GeoPDF.A4, ESQ = 3 * CM, DIR = A4[0] - 2 * CM, TOPO = 3 * CM, BASE = A4[1] - 2 * CM;

/* Textos de cada página, na ordem em que foram desenhados: {x, y (da borda de cima), fonte, tam, s}. */
function ler(bytes) {
  const s = new TextDecoder("windows-1252").decode(bytes), paginas = [];
  s.replace(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g, (_, c) => { paginas.push(c); return ""; });
  return paginas.map((p) => [...p.matchAll(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm ([\s\S]*?)ET/g)].map((m) => {
    const f = /\/(F\d) ([\d.]+) Tf/.exec(m[3]);
    return { x: Number(m[1]), y: A4[1] - Number(m[2]), fonte: f[1], tam: Number(f[2]), s: (m[3].match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map((t) => t.slice(1, -4).replace(/\\([()\\])/g, "$1")).join("") };
  }));
}
const corpo = (pagina) => pagina.filter((t) => t.y > TOPO && t.y < BASE + 1);
const NUMERO = /^\d+(\.\d+){0,2}$/;
/* Números de seção desenhados na margem esquerda, em corpo 12: os títulos numerados. */
const ehTitulo = (t) => NUMERO.test(t.s) && t.tam === 12 && Math.abs(t.x - ESQ) < 0.6;

/* Fora da área de texto só podem estar o cabeçalho e o rodapé. */
function foraDasMargens(paginas) {
  const ruins = [];
  paginas.forEach((p, i) => p.forEach((t) => {
    const cabeca = t.y < TOPO && t.y > 2 * CM && t.tam === 10, pe = i > 0 && t.y > BASE && t.y < BASE + 26 && t.tam === 10 && t.s.startsWith("Prof. ");
    const dentro = t.y > TOPO && t.y <= BASE + 0.5 && t.x >= ESQ - 0.6 && t.x <= DIR + 0.6;
    if (!(cabeca || pe || dentro)) ruins.push(`p. ${i + 1}: "${t.s}" em (${t.x.toFixed(0)}, ${t.y.toFixed(0)})`);
  }));
  return ruins;
}
/* Título sozinho: depois do número da seção, a página só traz as linhas do próprio título. */
function titulosSozinhos(paginas) {
  const ruins = [];
  paginas.forEach((p, i) => {
    const c = corpo(p), n = c.map(ehTitulo).lastIndexOf(true);
    if (n < 0 || c.some((t) => t.s === "SUMÁRIO") || !c.slice(n + 1).every((t) => t.tam === 12 && t.fonte !== "F1" && t.x > ESQ + 5)) return;
    // só vale como título se a continuação do sumário não for a página: nela há o número da página na margem direita
    if (c.slice(n + 1).some((t) => /^\d+$/.test(t.s))) return;
    ruins.push(`p. ${i + 1}: ${c.slice(n).map((t) => t.s).join(" ")}`);
  });
  return ruins;
}
/* Linha de parágrafo separada das outras: a primeira no pé da página ou a última no alto da seguinte. */
function linhasIsoladas(paginas) {
  const ENTRADA = ESQ + 1.25 * CM, ruins = [];
  const linhas = paginas.map((p) => {
    const porY = new Map();
    corpo(p).forEach((t) => { const k = t.y.toFixed(1); porY.set(k, (porY.get(k) || []).concat(t)); });
    return [...porY.values()].map((l) => ({ y: l[0].y, x: Math.min(...l.map((t) => t.x)), texto: l.map((t) => t.s).join(" "), comum: l.every((t) => t.tam === 12) && !l.some(ehTitulo) })).sort((a, b) => a.y - b.y);
  });
  const em = (l, x) => l && l.comum && Math.abs(l.x - x) < 0.6;
  linhas.forEach((l, i) => {
    const seguinte = linhas[i + 1] || [], ultima = l[l.length - 1], continua = em(seguinte[0], ESQ);
    if (continua && em(ultima, ENTRADA)) ruins.push(`p. ${i + 1}, pé: ${ultima.texto}`);
    if (continua && !(seguinte[1] && seguinte[1].y - seguinte[0].y < 19 && em(seguinte[1], ESQ))) ruins.push(`p. ${i + 2}, alto: ${seguinte[0].texto}`);
  });
  return ruins;
}
/* Palavras partidas no meio enquanto fn emite relatórios: só endereços e códigos longos podem ser cortados, e o hífen pode ficar no fim da linha. */
function palavrasPartidas(fn) {
  const original = GeoPDF.documento, ruins = new Set();
  GeoPDF.documento = (o) => {
    const doc = original(o), quebrar = doc.quebrar;
    doc.quebrar = (s, larg, tam, negrito) => {
      const linhas = quebrar.call(doc, s, larg, tam, negrito), pedacos = new Set(linhas.join(" ").split(/\s+/));
      String(s === null || s === undefined ? "" : s).split(/\s+/).forEach((p) => {
        if (p.length < 32 && !p.includes("/") && !pedacos.has(p) && !p.split(/(?<=-)/).every((x) => linhas.join(" ").includes(x))) ruins.add(`"${p}" em ${larg.toFixed(0)} pt, corpo ${tam}: ${String(s).slice(0, 50)}`);
      });
      return linhas;
    };
    return doc;
  };
  try { fn(); } finally { GeoPDF.documento = original; }
  return [...ruins];
}
/* Entradas do sumário: {numero, titulo, pagina}, lidas das páginas dele. */
function sumario(paginas) {
  const ini = paginas.findIndex((p) => corpo(p).some((t) => t.s === "SUMÁRIO")), fim = paginas.findIndex((p, i) => i > ini && corpo(p)[0].s === "1" && corpo(p)[1].s === "INTRODUÇÃO" && !/^\d+$/.test(corpo(p)[2].s));
  const porLinha = {};
  paginas.slice(ini, fim).forEach((p, k) => corpo(p).forEach((t) => { if (t.s !== "SUMÁRIO") (porLinha[k + ":" + t.y.toFixed(1)] = porLinha[k + ":" + t.y.toFixed(1)] || []).push(t); }));
  const entradas = [];
  let aberta = null;
  Object.values(porLinha).forEach((l) => {
    const numero = l.find(ehTitulo), pagina = l.find((t) => t.x > DIR - 30 && /^\d+$/.test(t.s)), titulo = l.filter((t) => t !== numero && t !== pagina).map((t) => t.s).join(" ");
    aberta = aberta ? Object.assign(aberta, { titulo: aberta.titulo + " " + titulo }) : { numero: numero ? numero.s : "", titulo };
    if (pagina) { aberta.pagina = Number(pagina.s); entradas.push(aberta); aberta = null; }
  });
  assert.equal(aberta, null, "entrada do sumário sem página");
  return { entradas, folhas: fim - ini };
}
function conferir(bytes, nome) {
  const ps = ler(bytes), s = sumario(ps);
  assert.deepEqual(foraDasMargens(ps), [], nome + ": texto fora das margens");
  assert.deepEqual(titulosSozinhos(ps), [], nome + ": título sozinho");
  assert.deepEqual(linhasIsoladas(ps.slice(1 + s.folhas)), [], nome + ": linha de parágrafo isolada");
  s.entradas.forEach((e) => {
    assert.ok(ps[e.pagina - 1], `${nome}: ${e.titulo} aponta para a página ${e.pagina}`);
    const l = corpo(ps[e.pagina - 1]).map((t) => t.s).join(" ").replace(/\s+/g, "");
    assert.ok(l.includes((e.numero + e.titulo).replace(/\s+/g, "")), `${nome}: "${e.numero} ${e.titulo}" não está na página ${e.pagina}`);
  });
  // todo título numerado do texto está no sumário
  const doTexto = [].concat(...ps.slice(2 + s.folhas).map((p) => corpo(p).filter(ehTitulo).map((t) => t.s)));
  assert.deepEqual(s.entradas.map((e) => e.numero).filter(Boolean), doTexto, nome + ": seções do texto e do sumário");
  const fim = ps[ps.length - 1].map((t) => t.s);
  assert.equal(fim[fim.indexOf("Número de páginas") + 1], String(ps.length), nome + ": número de páginas no formulário");
  return Object.assign(s, { paginas: ps });
}

test("sumário com mais de uma página: nenhuma entrada cortada, páginas certas e numeração contínua (NBR 6027)", () => {
  [20, 44, 45, 46, 60, 130].forEach((n) => {
    const doc = GeoPDF.documento({}), d = R.Diagramacao(doc);
    d.paragrafo("Folha de rosto.");
    d.nova();
    d.paragrafo("RESUMO");
    d.reservarSumario();
    d.nova();
    d.secao("Introdução");
    for (let i = 1; i < n; i++) {
      (i % 9 === 0 ? d.secao : i % 4 === 0 ? d.subsubsecao : d.subsecao)("Parte " + i + (i % 7 === 0 ? ", com um título comprido o bastante para precisar de mais de uma linha tanto no texto quanto no sumário do relatório" : ""));
      d.paragrafo("Texto da parte " + i + ". ".repeat(1) + "Frase de enchimento para ocupar a linha. ".repeat(4));
    }
    d.tituloCentral("FORMULÁRIO DE IDENTIFICAÇÃO", { sumario: true });
    d.pares([["Número de páginas", String(d.totalDePaginas())]], {});
    d.finalizar({ cabeca: "Relatório", pe: "Prof. de teste", capa: true });
    const s = conferir(doc.bytes(), n + " seções");
    assert.equal(s.entradas.length, n + 1);
    if (n === 20 || n >= 60) assert.equal(s.folhas > 1, n >= 60, n + " seções em " + s.folhas + " páginas de sumário");
    // a numeração começa na primeira página do texto, contada desde a folha de rosto
    s.paginas.forEach((p, i) => assert.equal(p.some((t) => t.y < TOPO && t.s === String(i + 1)), i >= 2 + s.folhas, "página " + (i + 1)));
  });
});

test("o título vai junto com o quadro ou a figura que não coube na página, e leva o título de cima", () => {
  const novo = (sobra) => { const doc = GeoPDF.documento({}), d = R.Diagramacao(doc); d.secao("Primeira"); d.paragrafo("Texto."); d.espaco(d.BASE - d.y - sobra); return { doc, d }; };
  const linhas = (n) => Array.from({ length: n }, (_, i) => ["linha " + (i + 1), "valor"]), colunas = [{ t: "Item", w: 0.7 }, { t: "Valor", w: 0.3 }];
  const textos = (doc) => ler(doc.bytes()).map((p) => corpo(p).map((t) => t.s));
  // quadro que cabe inteiro na página seguinte: os dois títulos vão com ele, e o sumário aponta para lá
  let { doc, d } = novo(200);
  d.secao("Segunda");
  d.subsecao("Com quadro");
  d.tabela(colunas, linhas(20), { titulo: "Quadro médio", fonte: "teste." });
  let t = textos(doc);
  assert.equal(t.length, 2);
  assert.ok(!t[0].includes("SEGUNDA") && t[1].slice(0, 4).join("|") === "2|SEGUNDA|2.1|Com quadro");
  assert.deepEqual(d.sumario.map((e) => [e.numero, e.pagina]), [["1", 1], ["2", 2], ["2.1", 2]]);
  // figura
  ({ doc, d } = novo(200));
  d.subsecao("Com figura");
  d.figura("Mapa", 300, () => 300, { fonte: "teste." });
  t = textos(doc);
  assert.ok(!t[0].includes("Com figura") && t[1][1] === "Com figura");
  // com texto entre o título e o quadro, só o quadro muda de página
  ({ doc, d } = novo(200));
  d.subsecao("Com texto");
  d.paragrafo("Uma linha.");
  d.tabela(colunas, linhas(20), { titulo: "Quadro médio", fonte: "teste." });
  t = textos(doc);
  assert.ok(t[0].includes("Com texto") && t[1][0].startsWith("Tabela 1"));
  // tabelas perto do tamanho da página: o título fica sempre com o começo da tabela; a que só caberia inteira sem ele é dividida
  const divididas = [];
  for (let n = 25; n <= 45; n++) {
    ({ doc, d } = novo(300));
    d.subsecao("Com tabela grande");
    d.tabela(colunas, linhas(n), { titulo: "Tabela grande", fonte: "teste." });
    t = textos(doc);
    const pagina = t.findIndex((p) => p.includes("Com tabela grande"));
    assert.ok(t[pagina].includes("linha 4") && t[t.length - 1].includes("linha " + n), n + " linhas");
    assert.deepEqual(titulosSozinhos(ler(doc.bytes())), [], n + " linhas");
    if (t[t.length - 1].includes("(conclusão)")) divididas.push(n);
  }
  assert.ok(divididas.length > 0 && divididas[0] > 25 && divididas.length === 46 - divididas[0], "a partir de um tamanho, todas são divididas: " + divididas);
});

test("quadro maior que a página: começa onde está sempre que sobra 40% da página, com linhas de qualquer altura, e nunca com menos de quatro linhas baixas", () => {
  const colunas = [{ t: "Item", w: 0.3 }, { t: "Explicação", w: 0.7 }], ruins = [];
  let comecou = 0;
  // de 1 a 30 frases por célula: linhas de 16 a 190 pt
  [1, 5, 12, 20, 30].forEach((frases) => {
    for (let sobra = 60; sobra <= 640; sobra += 20) {
      const doc = GeoPDF.documento({}), d = R.Diagramacao(doc);
      d.secao("Primeira"); d.paragrafo("Texto."); d.espaco(d.BASE - d.y - sobra);
      d.subsecao("Com quadro");
      const livre = (d.BASE - d.y) / (BASE - TOPO);
      d.tabela(colunas, Array.from({ length: 200 / frases }, (_, i) => ["linha " + (i + 1), "Frase que ocupa a célula toda. ".repeat(frases)]), { tipo: "Quadro", titulo: "Quadro", fonte: "teste." });
      const n = corpo(ler(doc.bytes())[0]).filter((x) => /^linha \d+$/.test(x.s)).length;
      if (n) comecou++;
      if ((!n && livre > 0.4 && livre < 0.95) || (frases === 1 && n > 0 && n < 4)) ruins.push(`${frases} frases, ${(100 * livre).toFixed(0)}% livres: ${n} linhas`);
    }
  });
  assert.deepEqual(ruins, []);
  assert.ok(comecou > 60, String(comecou));
});

function mapa(k) { return { titulo: "Mapa " + k, fonte: "fonte do mapa " + k, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 2, 128, 2, 128, 3]), largura: 640, altura: 640, legenda: null, largura_m: 10000 }; }
const MAPAS = ["pedologia", "geologia", "topografia", "declive", "vegetacao", "ndvi", "drenagem", "magnetismo"];

test("laudos completos: nada fora das margens, nenhum título sozinho e sumário certo, com o texto em várias posições", async () => {
  const im = imagemFicha(D, "5YR 4/6", 120, 90, 3), terr = await levantamento({ fonte: "janela" });
  terr.imagens = Object.fromEntries(MAPAS.map((k) => [k, mapa(k)]));
  const op = { larg: im.larg, alt: im.alt, canais: 4, umidade: "umido", textura: "media", horizonte: "B", profundidade_cm: 60, simulacoes: 30 }, folhas = new Set();
  const completo = motor.analisarPixels(im.rgb, Object.assign({ lat: LAT, lon: LON, drenagem: "boa", profundidade_solo: "mais_de_100" }, op)), simples = motor.analisarPixels(im.rgb, op);
  completo.calibracao = Calibracao.relatorio(completo, {});
  simples.calibracao = Calibracao.relatorio(simples, {});
  const e = AG.entrada({ composicao: completo.composicao, municipio_ibge: "2304103", agua: { ecw: 1.2, ras: 4 }, classes: [{ codigo: completo.classes[0].codigo, fonte: "imagem" }] });
  const agua = { resultado: Agua.avaliar(e, AG.TABELAS), revisao: { numero: 1, resumo: "ab".repeat(32) }, produto: e.produto };
  const lab = { ph: 5.2, v_pct: 38, ctc_t: 6.5, argila: 24, m_pct: 12, p: 6, k: 60, mo: 15 };
  const base = { amostra: "DIAG-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80 };
  // no Cerrado mais culturas são aptas, e a coluna do nitrogênio traz a inoculação da soja
  const lv = imagemFicha(D, "2.5YR 4/6", 120, 90, 3), cerrado = motor.analisarPixels(lv.rgb, Object.assign({}, op, { lat: -15.6, lon: -47.7, drenagem: "boa", profundidade_solo: "mais_de_100" }));
  cerrado.calibracao = Calibracao.relatorio(cerrado, {});
  assert.ok(cerrado.culturas.some((c) => c.nome === "Soja" && c.final !== "Baixa"), "a soja é apta neste ponto");
  const partidas = palavrasPartidas(() => {
    conferir(R.laudoPDF(Object.assign({ res: cerrado, cultura: "Soja", analise: lab }, base)), "cerrado");
    for (let i = 0; i < 16; i++) {
      // a observação maior empurra o resto do laudo e muda onde cada página termina
      const obs = { observacao: "Amostra coletada na parte alta do talhão, longe da estrada. ".repeat(1 + 3 * i), cultura: ["Milho", "Feijão-caupi", "Mandioca", "Pastagens"][i % 4], analise: i % 2 ? lab : {} };
      folhas.add(conferir(R.laudoPDF(Object.assign({ res: completo, territorio: terr, agua }, base, obs)), "completo " + i).folhas);
      conferir(R.laudoPDF(Object.assign({ res: simples }, base, obs)), "sem coordenadas " + i);
    }
  });
  assert.ok(folhas.has(2), "o laudo completo precisa de duas páginas de sumário");
  assert.deepEqual(partidas, [], "palavra partida no meio");
});
