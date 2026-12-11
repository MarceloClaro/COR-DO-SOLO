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
  tem(/^SANTOS, H\. G\. dos et al\. Sistema Brasileiro de Classificação de Solos\. 5\. ed\. rev\. e ampl\. Brasília, DF: Embrapa, 2018\.$/);
  tem(/^TEIXEIRA, P\. C\. et al\. \(ed\.\)\. Manual de métodos de análise de solo\. 3\. ed\./);
  tem(/^POGGIO, L\. et al\. SoilGrids 2\.0/);
  const sem = R.referencias({ app: D.autor, data: "2026-12-11T10:00:00Z", territorio: false }).map((r) => r.chave);
  assert.ok(!sem.includes("Poggio et al., 2021") && sem.includes("Santos et al., 2018"), "sem levantamento, saem as fontes do levantamento");
  // o título é o elemento em destaque
  const sibcs = refs.find((r) => r.chave === "Santos et al., 2018");
  assert.equal(sibcs.partes[1], "Sistema Brasileiro de Classificação de Solos");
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
  const texto = Object.keys(tamanhos).filter((t) => Number(t) >= 9.5).reduce((a, t) => a + tamanhos[t], 0);
  const total = Object.values(tamanhos).reduce((a, b) => a + b, 0);
  assert.ok(texto / total > 0.85, "só rótulos internos das figuras ficam abaixo do tamanho menor uniforme");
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
  const altura = d.tabela([{ t: "Item", w: 0.7 }, { t: "Valor", w: 0.3, a: "d" }], curta, { titulo: "Tabela curta", fonte: "dados de teste.", medir: true });
  assert.ok(altura > 120 && d.contagem.Tabela === 1, "medir não desenha nem numera");
  d.tabela([{ t: "Item", w: 0.7 }, { t: "Valor", w: 0.3, a: "d" }], curta, { titulo: "Tabela curta", fonte: "dados de teste." });
  const u = paginas(doc.bytes()).map(textos);
  assert.equal(u.length, antes + 1);
  assert.equal(u[antes][0], "Tabela 2 – Tabela curta");
  assert.ok(u[antes].includes("linha 12") && !u[antes].includes("(conclusão)"));
});
