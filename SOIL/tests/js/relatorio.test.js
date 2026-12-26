/* Laudo de triagem: apresentação pelas normas da ABNT (NBR 10719, 6023, 6024, 6027, 6028 e 10520),
 * tabelas e mapas pelas normas do IBGE, nomenclatura e unidades do SiBCS (Embrapa) e autoria em destaque. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { iniciar, imagemFicha } = require("./_iniciar");

const { D, motor, pesquisa: P, relatorio: R } = iniciar();
const latin1 = (b) => Buffer.from(b).toString("latin1");
const CM = 72 / 2.54;

function contexto(opcoes, extra) {
  const im = imagemFicha(D, "2.5YR 3/6", 120, 90, 3);
  const op = Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: -15.78, lon: -47.93, umidade: "umido",
    textura: "argilosa", horizonte: "B", profundidade_cm: 70, simulacoes: 200 }, opcoes || {});
  const res = motor.analisarPixels(im.rgb, op);
  return Object.assign({ res, amostra: "P01-Bw", data: "2026-12-11T10:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80,
    sensibilidade: P.sensibilidade(im.rgb, op, res.classes[0].codigo) }, extra || {});
}
const palavras = (s) => s.trim().split(/\s+/).length;

test("resumo em um parágrafo de 150 a 500 palavras, com palavras-chave (NBR 6028)", () => {
  [contexto(), contexto({ lat: undefined, lon: undefined, textura: undefined, horizonte: undefined, simulacoes: 0 },
    { sensibilidade: null, amostra: "" })].forEach((ctx) => {
    const r = R.resumo(ctx);
    assert.ok(!/\n/.test(r.texto), "parágrafo único");
    assert.ok(palavras(r.texto) >= 150 && palavras(r.texto) <= 500, `${palavras(r.texto)} palavras`);
    assert.match(r.texto, /Sistema Brasileiro de Classificação de Solos/);
    assert.match(r.texto, /não substitui/);
    assert.ok(r.texto.includes(R.nomeSiBCS(ctx.res.classes[0])), "a classe aparece na grafia do SiBCS");
    assert.ok(r.palavras.length >= 3 && r.palavras.length <= 6);
    r.palavras.forEach((p) => assert.ok(!/[;.]/.test(p), p));
    assert.ok(r.palavras.includes("SiBCS"));
  });
});

test("resumo: o dia da fotografia é o da coleta, e o da análise só aparece quando é outro", () => {
  const ctx = contexto(), coleta = { lat: -15.78, lon: -47.93, data_hora_utc: "2026-12-10T01:30:00Z", deslocamento_min: -180, origem_hora: "exif" };
  const outro = R.resumo(Object.assign({}, ctx, { coleta, data: "2026-12-11T12:00:00Z" })).texto;
  assert.ok(outro.includes("fotografada em 9 de dezembro de 2026 e analisada em 11 de dezembro de 2026"), "vale o dia no fuso da coleta");
  const mesmo = R.resumo(Object.assign({}, ctx, { coleta: Object.assign({}, coleta, { data_hora_utc: "2026-12-11T11:00:00Z" }), data: "2026-12-11T12:00:00Z" })).texto;
  assert.ok(mesmo.includes("fotografada em 11 de dezembro de 2026, nas coordenadas") && !mesmo.includes("analisada em"));
  assert.ok(R.resumo(ctx).texto.includes("analisada em 11 de dezembro de 2026"), "sem a data da coleta, só a da análise");
  assert.ok(!R.resumo(ctx).texto.includes("fotografada"));
});

test("as repetições da simulação saem com o ponto de milhar, como no resto do laudo", () => {
  const ctx = contexto();
  ctx.res.incerteza.n = 1000;
  assert.match(R.resumo(ctx).texto, /, com 1\.000 repetições/);
  assert.match(R.laudoTexto(ctx), /Monte Carlo \(1\.000 simulações\)/);
});

test("a tabela da cor não repete a cor medida, e toda notação usa vírgula", () => {
  assert.equal(motor.formatarMunsell("7.5YR 2.5/1"), "7,5YR 2,5/1");
  assert.equal(motor.formatarMunsell("N2.5"), "N 2,5/");
  [["umido", ["Medida (úmida)", "Seca (estimada)"], ["Úmida (estimada)", "Úmida"]], ["seco", ["Medida (seca)", "Úmida (estimada)"], ["Seca (estimada)", "Seca"]]].forEach(([umidade, sim, nao]) => {
    const t = latin1(R.laudoPDF(contexto({ umidade }))), tem = (s) => t.includes(`(${s.replace(/[()]/g, "\\$&")}) Tj`);
    sim.forEach((s) => assert.ok(tem(s), umidade + ": " + s));
    nao.forEach((s) => assert.ok(!tem(s), umidade + ": repete " + s));
  });
});

test("classes na grafia do SiBCS: 1º e 2º níveis em maiúsculas, com o símbolo", () => {
  assert.equal(R.nomeSiBCS({ nome: "Neossolo Litólico", codigo: "RL" }), "NEOSSOLO LITÓLICO (RL)");
  assert.equal(R.nomeSiBCS({ nome: "Latossolo Vermelho-Amarelo", codigo: "LVA" }), "LATOSSOLO VERMELHO-AMARELO (LVA)");
  assert.equal(R.nomeSiBCS({ nome: "Chernossolo", codigo: "M" }, true), "CHERNOSSOLO");
});

test("granulometria em g/kg (Embrapa) e coordenadas com hemisfério (IBGE)", () => {
  assert.equal(R.gKg(35), "350 g/kg");
  assert.equal(R.gKg(2.3, 1), "23 g/kg");
  assert.equal(R.gKg(null), "...", "dado não disponível: sinal convencional do IBGE");
  const c = R.coordenadas(-5.18, -40.68);
  assert.equal(c.gms, "5°10'48,0\" S, 40°40'48,0\" W");
  assert.match(c.datum, /SIRGAS 2000/);
  assert.match(c.datum, /WGS 84/);
  assert.equal(R.coordenadasONR(-5.18, -40.68).decimal, "-5.18000, -40.68000", "a busca do ONR continua em graus decimais");
});

test("código de identificação do laudo: sigla, categoria, data e sequência (NBR 10719)", () => {
  const ctx = contexto();
  assert.match(R.codigoLaudo(ctx), /^GMS-LT-202612\d\d-AB12CD34$/);
  assert.match(R.codigoLaudo(Object.assign({}, ctx, { sha256: null })), /^GMS-LT-202612\d\d-\d{6}$/, "sem foto, usa a hora");
});

test("referências no formato da NBR 6023, em ordem alfabética, com o aplicativo e as normas", () => {
  const refs = R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: true });
  const textos = refs.map((r) => r.partes.join(""));
  const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const ordenado = textos.slice().sort((a, b) => semAcento(a).localeCompare(semAcento(b), "pt", { sensitivity: "base" }));
  assert.deepEqual(textos, ordenado, "ordem alfabética");
  textos.forEach((t) => {
    assert.ok(!/[{}]/.test(t), t);
    assert.match(t, /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{2}/, "entrada pelo sobrenome ou pela entidade em maiúsculas: " + t);
    assert.match(t, /\.$/, t);
    if (/Disponível em:/.test(t)) assert.match(t, /Acesso em: 11 dez\. 2026\.$/, t);
  });
  refs.forEach((r) => {
    assert.equal(r.partes.length, 3);
    assert.match(r.chave, /, \d{4}[a-z]?$/, r.chave);
  });
  assert.equal(new Set(refs.map((r) => r.chave)).size, refs.length, "cada citação aponta para uma só referência");
  const tem = (re) => assert.ok(textos.some((t) => re.test(t)), String(re));
  tem(/^CLARO, M\. GeoMaker Solo: .*Versão \d+\.\d+\.\d+\. .*Aplicativo/);
  tem(/^ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS\. ABNT NBR 10719: .*relatório técnico e\/ou científico/);
  tem(/^ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS\. ABNT NBR 6023: /);
  tem(/^IBGE\. Normas de apresentação tabular\. 3\. ed\. Rio de Janeiro: IBGE, 1993\.$/);
  tem(/^IBGE\. Manual técnico de pedologia\. 3\. ed\./);
  tem(/^SANTOS, H\. G\. dos et al\. Sistema brasileiro de classificação de solos\. 6\. ed\. rev\. e ampl\. Brasília, DF: Embrapa, 2025\. Disponível em: https:\/\/www\.infoteca\.cnptia\.embrapa\.br\/infoteca\/handle\/doc\/1176834\. Acesso em: \d{1,2}º? \S+ \d{4}\.$/);
  tem(/^TEIXEIRA, P\. C\. et al\. \(ed\.\)\. Manual de métodos de análise de solo\. 3\. ed\./);
  tem(/^POGGIO, L\. et al\. SoilGrids 2\.0/);
  const sem = R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: false }).map((r) => r.chave);
  assert.ok(!sem.includes("Poggio et al., 2021") && sem.includes("Santos et al., 2025"), "sem levantamento, saem as fontes do levantamento");
  // o título é o elemento em destaque
  const sibcs = refs.find((r) => r.chave === "Santos et al., 2025");
  assert.equal(sibcs.partes[1], "Sistema brasileiro de classificação de solos");
});

test("laudo em PDF: margens de 3 e 2 cm, corpo 12 com tamanho menor uniforme e autoria nos metadados (NBR 10719)", () => {
  const ctx = contexto();
  const s = latin1(R.laudoPDF(ctx));
  const xs = [], ys = [];
  s.replace(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm/g, (_, x, y) => { xs.push(Number(x)); ys.push(Number(y)); return ""; });
  assert.ok(xs.length > 500);
  assert.ok(Math.min(...xs) >= 3 * CM - 0.01, `margem esquerda de 3 cm (menor x = ${Math.min(...xs)})`);
  assert.ok(Math.max(...xs) <= 595.28 - 2 * CM + 0.01, "nada começa além da margem direita de 2 cm");
  assert.ok(Math.max(...ys) <= 841.89 - 2 * CM + 0.01, "nada acima de 2 cm da borda superior (número da página)");
  const tamanhos = {};
  s.replace(/\/F[1245] ([\d.]+) Tf/g, (_, t) => { tamanhos[t] = (tamanhos[t] || 0) + 1; return ""; });
  assert.ok(tamanhos["12"] > 100 && tamanhos["10"] > 100, JSON.stringify(tamanhos));
  assert.ok(Object.keys(tamanhos).every((t) => Number(t) <= 12), "fonte 12 em todo o documento, sem títulos maiores");
  // 12 no texto; 10 em legendas, fontes, notas e quadros; 9 nos quadros de muitas colunas; abaixo disso, só rótulos internos das figuras
  assert.deepEqual(Object.keys(tamanhos).filter((t) => Number(t) >= 8.5).sort(), ["10", "12", "9"], JSON.stringify(tamanhos));
  const rotulos = Object.keys(tamanhos).filter((t) => Number(t) < 8.5).reduce((a, t) => a + tamanhos[t], 0);
  const total = Object.values(tamanhos).reduce((a, b) => a + b, 0);
  assert.ok(rotulos / total < 0.05, "só rótulos internos das figuras ficam abaixo dos tamanhos menores uniformes");
  assert.match(s, /\/Author <FEFF0050.*?>/, "autor nos metadados");
  assert.match(s, /\/Keywords <FEFF/);
  assert.match(s, /\/F4 1[02] Tf \(et al\./, "et al. em itálico");
  assert.match(s, / Tw /, "parágrafos justificados");
});

test("laudo em texto (WhatsApp) abre com o autor e o ORCID e mostra o código do laudo", () => {
  const ctx = contexto(), t = R.laudoTexto(ctx), linhas = t.split("\n");
  assert.match(linhas[0], /^\*LAUDO DE TRIAGEM DE SOLO\*/);
  assert.ok(linhas.slice(0, 4).some((l) => /Prof\. Marcelo Claro/.test(l) && /ORCID 0000-0001-8996-2887/.test(l)), "autor no início");
  assert.ok(t.includes(R.codigoLaudo(ctx)));
  assert.ok(t.includes(R.nomeSiBCS(ctx.res.classes[0])));
  assert.match(t, /Como citar: CLARO, M\. GeoMaker Solo/);
  assert.match(linhas[linhas.length - 1], /Prof\. Marcelo Claro/);
});

// ---- estrutura do relatório técnico --------------------------------------------------------
/* Páginas do PDF: os fluxos de conteúdo (sem as imagens), na ordem. */
function paginas(bytes) {
  const s = new TextDecoder("windows-1252").decode(bytes), out = [];   // o texto do PDF está em WinAnsi
  s.replace(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g, (_, c) => { out.push(c); return ""; });
  return out;
}
/* Textos de uma página, na ordem em que foram escritos (WinAnsi → texto). */
const textos = (pagina) => (pagina.match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map((t) => t.slice(1, -4).replace(/\\([()\\])/g, "$1"));
const numeroDaPagina = (pagina) => { const m = /1 0 0 1 [\d.]+ 777\.\d+ Tm \/F1 10 Tf \((\d+)\) Tj/.exec(pagina); return m ? Number(m[1]) : null; };

test("estrutura da NBR 10719: folha de rosto, resumo, sumário, seções numeradas, referências e formulário", () => {
  const ctx = contexto(), ps = paginas(R.laudoPDF(ctx)), t = ps.map((p) => textos(p));
  // folha de rosto: entidade, título e subtítulo, código, autor, ORCID e ano
  const rosto = t[0].join("\n");
  assert.match(rosto, /^GEOMAKER\n/);
  assert.match(rosto, /LAUDO DE TRIAGEM DE SOLO:\namostra P01-Bw, classe provável [A-ZÁÉÍÓÚÂÊÔÃÕÇ -]+ \([A-Z]+\)/);
  assert.ok(rosto.includes("Código de identificação: " + R.codigoLaudo(ctx)));
  assert.match(rosto, /Prof\. Marcelo Claro\nAutor do método e do aplicativo GeoMaker Solo\nORCID: https:\/\/orcid\.org\/0000-0001-8996-2887/);
  assert.match(rosto, /\n2026$/);
  // resumo e sumário em páginas próprias, com o título centralizado
  assert.equal(t[1][0], "RESUMO");
  assert.match(t[1].join(" "), /Palavras-chave: [^.]*; SiBCS; [^.]*\. /);
  assert.equal(t[2][0], "SUMÁRIO");
  // páginas contadas desde a folha de rosto, numeradas só a partir da primeira página textual
  assert.deepEqual(ps.slice(0, 3).map(numeroDaPagina), [null, null, null]);
  ps.slice(3).forEach((p, i) => assert.equal(numeroDaPagina(p), i + 4));
  assert.deepEqual(t[3].slice(0, 2), ["1", "INTRODUÇÃO"]);
  // seções primárias em maiúsculas, na ordem
  const todos = [].concat(...t.slice(3));
  const primarias = ["INTRODUÇÃO", "MATERIAL E MÉTODOS", "CARACTERIZAÇÃO DO LOCAL", "RESULTADOS", "APTIDÃO AGRÍCOLA E CORREÇÃO DO SOLO",
    "CONSIDERAÇÕES FINAIS", "REFERÊNCIAS", "FORMULÁRIO DE IDENTIFICAÇÃO"];
  let pos = -1;
  primarias.forEach((s) => { const i = todos.indexOf(s, pos + 1); assert.ok(i > pos, s); pos = i; });
  // o sumário aponta para a página em que cada seção está
  primarias.forEach((s) => {
    const i = t[2].indexOf(s), pagina = Number(t[2][i + 1]);
    assert.ok(i > 0 && pagina >= 4, s);
    assert.ok(t[pagina - 1].includes(s), `${s} na página ${pagina}`);
  });
  // autoria no pé de todas as páginas depois da folha de rosto
  t.slice(1).forEach((x, i) => assert.ok(x.some((l) => /^Prof\. Marcelo Claro · ORCID 0000-0001-8996-2887 · GeoMaker Solo/.test(l)), "página " + (i + 2)));
  // a última página traz o formulário, com o número de páginas e a forma de citar
  const fim = t[t.length - 1].join(" ");
  assert.ok(fim.includes("Número de páginas") && t[t.length - 1].includes(String(ps.length)));
  assert.match(fim, /CLARO, M\. GeoMaker Solo: triagem de solos por imagem/);
});

test("tabelas, quadros e figuras no padrão do IBGE: numerados em sequência, com título acima e fonte abaixo", () => {
  const todos = [].concat(...paginas(R.laudoPDF(contexto())).map(textos));
  ["Tabela", "Quadro", "Figura"].forEach((tipo) => {
    const ns = todos.map((x) => new RegExp("^" + tipo + " (\\d+) – ").exec(x)).filter(Boolean).map((m) => Number(m[1]));
    assert.ok(ns.length >= (tipo === "Figura" ? 2 : 3), tipo + ": " + ns.length);
    ns.forEach((n, i) => assert.ok(n === (i ? ns[i - 1] : 1) || n === ns[i - 1] + 1, `${tipo} ${n} fora de ordem`));
    // cada título tem a sua fonte adiante, antes do título seguinte do mesmo tipo
    const titulos = todos.map((x, i) => (new RegExp("^" + tipo + " \\d+ – ").test(x) ? i : -1)).filter((i) => i >= 0);
    titulos.forEach((i, k) => {
      const fim = k + 1 < titulos.length ? titulos[k + 1] : todos.length;
      const continua = todos.slice(i, fim).includes("(continua)") || todos.slice(i, fim).includes("(continuação)");
      assert.ok(continua || todos.slice(i, fim).some((x) => /^Fonte: /.test(x)), "sem fonte: " + todos[i]);
    });
  });
  assert.ok(todos.some((x) => /sinais convencionais utilizados: \.\.\. dado numérico não disponível/.test(x)));
  assert.ok(todos.includes("Símbolo"), "símbolo da classe, como no SiBCS");
  assert.ok(todos.includes("g/kg"), "granulometria em g/kg");
});

test("laudo mínimo (sem coordenadas, sem foto, sem simulação) sai completo e sem erro", () => {
  const ctx = contexto({ lat: undefined, lon: undefined, textura: undefined, horizonte: undefined, simulacoes: 0 },
    { sensibilidade: null, amostra: "", sha256: null, app: {} });
  const ps = paginas(R.laudoPDF(ctx)), todos = [].concat(...ps.map(textos)).join(" ");
  assert.ok(ps.length >= 8);
  assert.match(todos, /As coordenadas não foram informadas/);
  assert.match(todos, /REFERÊNCIAS/);
  assert.ok(!/undefined|NaN|null/.test(todos), "nada por preencher");
});

test("relatório de validação segue a mesma apresentação e cita o método", () => {
  const im = imagemFicha(D, "2.5YR 3/6", 60, 45, 1);
  const op = { larg: im.larg, alt: im.alt, canais: 4, lat: -15.78, lon: -47.93, umidade: "umido", textura: "argilosa", simulacoes: 50 };
  const res = motor.analisarPixels(im.rgb, op);
  const regs = ["LV", "LV", "PV"].map((ref, i) => P.registro(res, { arquivo: `f${i}.jpg`, amostra: `A${i}`, extra: { classe_ref: ref, munsell_umida_ref: "2.5YR 3/6" } }));
  const ps = paginas(R.validacaoPDF({ metricas: P.avaliar(regs), registros: regs, erros: [["ruim.jpg", "Imagem ilegível"]], data: "2026-12-11T10:00:00Z", app: D.autor }));
  const todos = [].concat(...ps.map(textos));
  assert.ok(todos.includes("RELATÓRIO DE VALIDAÇÃO:"));
  assert.ok(todos.some((x) => /^Prof\. Marcelo Claro · ORCID 0000-0001-8996-2887$/.test(x)), "autor no cabeçalho do relatório");
  ps.forEach((p, i) => assert.equal(numeroDaPagina(p), i + 1));
  ["LOTE AVALIADO", "MÉTODO", "REFERÊNCIAS"].forEach((s) => assert.ok(todos.includes(s), s));
  assert.ok(todos.some((x) => /^Tabela 1 – Matriz de confusão/.test(x)));
  assert.ok(todos.some((x) => /^WILSON, E\. B\. /.test(x)) && todos.some((x) => /^BRUS, D\. J\./.test(x)), "referências do método");
});

test("tabela maior que a página: continua, continuação e conclusão, com título e cabeçalho repetidos (IBGE)", () => {
  const doc = require("../../web/pdf.js").documento({}), d = R.Diagramacao(doc);
  const linhas = Array.from({ length: 120 }, (_, i) => ["linha " + (i + 1), String(i * 3)]);
  d.tabela([{ t: "Item", w: 0.7 }, { t: "Valor", w: 0.3, a: "d" }], linhas, { titulo: "Tabela comprida de teste", fonte: "dados de teste." });
  const t = paginas(doc.bytes()).map(textos);
  assert.ok(t.length >= 3);
  t.forEach((x) => {
    assert.equal(x[0], "Tabela 1 – Tabela comprida de teste", "o título se repete em cada página");
    assert.deepEqual(x.slice(1, 3), ["Item", "Valor"], "o cabeçalho também");
  });
  const marcas = t.map((x) => x.filter((l) => /^\(/.test(l)).join());
  assert.deepEqual(marcas, ["(continua)"].concat(t.slice(2).map(() => "(continuação)"), ["(conclusão)"]));
  assert.deepEqual(t.map((x) => x.includes("Fonte: dados de teste.")), t.map((_, i) => i === t.length - 1), "fonte só no fim");
  assert.equal(d.contagem.Tabela, 1);
  // uma tabela que cabe numa página não é dividida: vai inteira para a página seguinte
  const antes = doc.numeroDePaginas();
  d.espaco(d.BASE - d.y - 120);
  const curta = Array.from({ length: 12 }, (_, i) => ["linha " + (i + 1), "1"]);
  d.tabela([{ t: "Item", w: 0.7 }, { t: "Valor", w: 0.3, a: "d" }], curta, { titulo: "Tabela curta", fonte: "dados de teste." });
  const u = paginas(doc.bytes()).map(textos);
  assert.equal(u.length, antes + 1);
  assert.equal(u[antes][0], "Tabela 2 – Tabela curta");
  assert.ok(u[antes].includes("linha 12") && !u[antes].includes("(conclusão)"));
});

// ---- geociências no laudo (1.6.0) ------------------------------------------------------------
const fs = require("fs");
const path = require("path");
const { RAIZ } = require("./_iniciar");
const ORNL = require("./_ornl");
const Terr = require(path.join(RAIZ, "web", "territorio.js"));
const Geo = require(path.join(RAIZ, "web", "geociencias.js"));
Geo.iniciar(D);
const RESP_T = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
const RESP_G = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "geociencias", "respostas.json"), "utf8"));
const [GLAT, GLON] = RESP_G.pontos.p1;

async function levantamentos(semRede) {
  const porUrlT = {};
  Terr.consultas(GLAT, GLON, "CE", "2026-12-11").forEach((c) => { porUrlT[c.url] = c.id; });
  const lev = await Terr.levantar(GLAT, GLON, { buscar: (u) => Promise.resolve(RESP_T[porUrlT[u]]), hoje: "2026-12-11", agora: "2026-12-11T12:00:00Z" });
  const porUrlG = {}, resp = { divisoes: RESP_G.divisoes.p1, ottobacia: RESP_G.ottobacia.p1, trechos: RESP_G.trechos.p1, magnetismo: RESP_G.magnetismo.p1 };
  resp.espectral = ORNL.todas(RESP_G.modis);
  Geo.consultas(GLAT, GLON, { data: "2026-11-30" }).forEach((c) => { porUrlG[c.url] = c.id; });
  const erro = () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" }));
  const geo = await Geo.levantar(GLAT, GLON, { buscar: semRede ? erro : (u) => Promise.resolve(JSON.parse(JSON.stringify(resp[porUrlG[u]]))),
    data: "2026-11-30", agora: "2026-12-11T12:01:00Z" });
  return { lev, terreno: null, imagens: {}, geo: Geo.comAltitude(geo, 301) };
}

test("laudo com geociências: bacia, campo magnético e índices espectrais, com fonte e referências", async () => {
  const tl = await levantamentos(false);
  const ctx = contexto({ lat: GLAT, lon: GLON }, { territorio: tl });
  const t = [].concat(...paginas(R.laudoPDF(ctx)).map(textos)), junto = t.join(" ");
  ["Bacia hidrográfica e drenagem", "Campo magnético", "Índices espectrais da vegetação"].forEach((s) => assert.ok(t.some((x) => x.endsWith(s)), s));
  assert.match(junto, /Micro-região hidrográfica Poti/);
  assert.match(junto, /ordem de Strahler 3/);
  assert.match(junto, /EMAG2v3/);
  assert.match(junto, /a 301 m de altitude/, "IGRF na altitude do ponto");
  assert.match(junto, /azimute verdadeiro = rumo magnético - 21°/);
  assert.ok(t.some((x) => /^Tabela \d+ – Índices espectrais do MODIS no pixel do ponto/.test(x)), "tabela dos índices");
  ["NDVI", "EVI", "SAVI", "MSAVI", "NBR"].forEach((k) => assert.ok(t.includes(k), k));
  assert.match(junto, /WDVI/);
  assert.match(junto, /linha do solo/);
  ["^STRAHLER, A\\. N\\.", "^MEYER, B\\.; SALTUS, R\\.; CHULLIAT, A\\.", "^INTERNATIONAL ASSOCIATION OF GEOMAGNETISM AND AERONOMY",
    "^HUETE, A\\. R\\.", "^QI, J\\.", "^ROUSE, J\\. W\\.", "^KEY, C\\. H\\.", "^CLEVERS, J\\. G\\. P\\. W\\.", "^AGÊNCIA NACIONAL DE ÁGUAS \\(Brasil\\)\\."]
    .forEach((re) => assert.ok(t.some((x) => new RegExp(re).test(x)), re));
  assert.ok(!/undefined|NaN|null/.test(junto), "nada por preencher");
  assert.ok(!/gratuit/i.test(junto), "o laudo não chama os serviços de gratuitos");
  // as referências possíveis incluem as das geociências só quando há levantamento delas
  const com = R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: tl }).map((r) => r.chave);
  const sem = R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: { lev: tl.lev } }).map((r) => r.chave);
  assert.ok(com.includes("Strahler, 1957") && com.includes("Meyer; Saltus; Chulliat, 2017") && !sem.includes("Strahler, 1957"));
  // laudo em texto
  const txt = R.laudoTexto(ctx);
  assert.match(txt, /\nBacia: Micro-região hidrográfica Poti/);
  assert.match(txt, /\nMagnetismo: Anomalia magnética de -15,4 nT/);
  assert.match(txt, /\nCampo principal: /);
  assert.match(txt, /\nÍndices espectrais: /);
});

test("A68: a nota da tabela dos índices só fala em confiabilidade conferida quando a banda de qualidade veio", async () => {
  const laudo = (tl) => [].concat(...paginas(R.laudoPDF(contexto({ lat: GLAT, lon: GLON }, { territorio: tl }))).map(textos)).join(" ");
  const tl = await levantamentos(false), a = laudo(tl);
  assert.match(a, /4 composições de 16 dias com confiabilidade boa ou marginal; pixel de 250 m/);
  const sem = ORNL.todas(Object.assign({}, RESP_G.modis, { confiabilidade: null })), b = laudo(Object.assign({}, tl, { geo: Object.assign({}, tl.geo,
    { espectral: Geo.interpretarEspectral(sem) }) }));
  assert.match(b, /6 composições de 16 dias, sem a conferência de qualidade do pixel \(a banda de confiabilidade não veio\); pixel de 250 m/);
  assert.ok(!/confiabilidade boa ou marginal/.test(b));
  const uma = Object.assign({}, tl.geo.espectral, { n: 1 });
  assert.match(laudo(Object.assign({}, tl, { geo: Object.assign({}, tl.geo, { espectral: uma }) })), /1 composição de 16 dias com confiabilidade/);
});

test("MODIS no laudo: a consulta nova cita o satélite Aqua, e a análise salva antes da 1.8.0 continua com o Terra", async () => {
  const laudo = (tl) => [].concat(...paginas(R.laudoPDF(contexto({ lat: GLAT, lon: GLON }, { territorio: tl }))).map(textos)).join(" ");
  const chaves = (tl) => R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: tl }).map((r) => r.partes.join("")).join("\n");
  const novo = await levantamentos(false), a = laudo(novo);
  assert.match(a, /As composições de 16 dias são do produto MYD13Q1, do satélite Aqua \(Didan, 2021\)/);
  assert.match(a, /MYD13Q1 MODIS\/Aqua vegetation indices/);
  assert.match(a, /MYD17A3HGF MODIS\/Aqua net primary production/);
  assert.ok(!/MOD1[37]|MODIS\/Terra|satélite Terra/.test(a), "nada do Terra na consulta nova");
  const antigo = JSON.parse(JSON.stringify(novo).replace(/MYD1/g, "MOD1")), b = laudo(antigo);
  assert.match(b, /são do produto MOD13Q1, do satélite Terra \(Didan, 2021\)/);
  assert.match(b, /MOD13Q1 MODIS\/Terra vegetation indices/);
  assert.match(b, /MOD17A3HGF MODIS\/Terra net primary production/);
  assert.ok(!/MYD1|MODIS\/Aqua|satélite Aqua/.test(b), "os números salvos são do Terra, e a referência também");
  // os dois satélites no mesmo laudo: o ano leva letra, na ordem da lista (NBR 10520)
  const m = laudo(Object.assign({}, novo, { geo: antigo.geo }));
  assert.match(m, /satélite Terra \(Didan, 2021a\)/);
  assert.match(m, /\(Didan, 2021b[;)]/);
  assert.match(m, /MOD13Q1 MODIS\/Terra.{0,90}V061.{0,6}Sioux Falls: NASA EOSDIS Land Processes DAAC, 2021a\./);
  assert.match(m, /MYD13Q1 MODIS\/Aqua.{0,90}V061.{0,6}Sioux Falls: NASA EOSDIS Land Processes DAAC, 2021b\./);
  assert.ok(/MYD13Q1/.test(chaves(novo)) && !/MOD13Q1/.test(chaves(novo)));
  assert.ok(/MOD13Q1/.test(chaves(antigo)) && !/MYD13Q1/.test(chaves(antigo)));
});

test("camada que respondeu sem valor no pixel sai como “sem valor”, conta como resposta e não deixa conta sem número", async () => {
  const tl = await levantamentos(false), n = tl.lev.resultados.length;
  const urbano = Terr.interpretar("npp", { subset: [{ calendar_date: "2025-01-01", data: [32762] }] });
  tl.lev = Terr.montar(GLAT, GLON, tl.lev.resultados.map((r) => (r.id === "npp" ? urbano : r)), tl.lev.quando);
  const t = [].concat(...paginas(R.laudoPDF(contexto({ lat: GLAT, lon: GLON }, { territorio: tl }))).map(textos)), junto = t.join(" ");
  assert.match(junto, new RegExp("obteve resposta de " + n + " das " + n + " camadas"));
  assert.ok(t.includes("sem valor") && !t.includes("sem resposta"));
  assert.match(junto, /O NDVI vem de satélite \(MODIS, com pixel de 250 m\) e mistura o que há no pixel \(Didan, 2021\)\./);
  assert.ok(!/A biomassa anual é estimada|MYD17A3HGF/.test(junto), "sem produção primária, nem a conta nem a referência dela");
});

test("A66: a camada que a consulta nova não trouxe sai com a resposta anterior e a data dela, no PDF e no texto", async () => {
  const antes = await levantamentos(false), sem = await levantamentos(true);
  const nova = Terr.montar(GLAT, GLON, antes.lev.resultados.map((r) => (/^(car|quilombolas)$/.test(r.id) ? Terr.falha(r.id, "HTTP 502") : r)), "2026-12-20T12:00:00Z");
  const tl = Object.assign({}, antes, { lev: Terr.completarCamadas(nova, antes.lev), geo: Geo.completar(sem.geo, antes.geo) });
  const ctx = contexto({ lat: GLAT, lon: GLON }, { territorio: tl });
  const junto = [].concat(...paginas(R.laudoPDF(ctx)).map(textos)).join(" "), texto = R.laudoTexto(ctx);
  const conta = (s) => (s.match(/Resposta da consulta de 11\/12\/2026 \d\d:\d\d; a consulta seguinte não trouxe esta camada\./g) || []).length;
  assert.equal(conta(junto), 5, "CAR e quilombolas no quadro; bacia, magnetismo e índices nos parágrafos");
  assert.equal(conta(texto), 4, "o alerta dos quilombolas e as três geociências");
  assert.ok(!/sem resposta|Sem resposta/.test(junto + texto));
  assert.ok(!/a consulta seguinte/.test(R.laudoTexto(contexto({ lat: GLAT, lon: GLON }, { territorio: antes }))));
});

test("laudo com geociências sem resposta: a falha vira limitação com o motivo, sem tabela vazia", async () => {
  const tl = await levantamentos(true);
  const ctx = contexto({ lat: GLAT, lon: GLON }, { territorio: tl });
  const t = [].concat(...paginas(R.laudoPDF(ctx)).map(textos)), junto = t.join(" ");
  assert.match(junto, /Sem resposta dos serviços da ANA \(tempo esgotado\)/);
  assert.match(junto, /Sem resposta do serviço da NOAA \(tempo esgotado\)/);
  assert.ok(!t.some((x) => /^Tabela \d+ – Índices espectrais/.test(x)), "sem índices, sem tabela");
  assert.match(junto, /a 301 m de altitude/, "o IGRF não depende de rede");
  assert.ok(!/undefined|NaN|null/.test(junto));
});
