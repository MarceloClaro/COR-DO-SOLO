/* Laudo 1.8.0: seção "Água no solo, evaporação e irrigação" (docs/AGUA_SOLO_ESPEC.md, 6.2, L1 a L6) e quadro
 * "Mapas do território" (seção 3, M4). Testes A7 e A39 a A42. O texto é lido do PDF; os caracteres são conferidos
 * antes da codificação WinAnsi, para nenhum sair como "?". */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, imagemFicha, WEB, RAIZ } = require("./_iniciar");

const { D, motor, pesquisa: P, relatorio: R, territorio: Terr } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const GeoPDF = require(path.join(WEB, "pdf.js"));
const TAB = D.agua;
const TABELAS = { agua: D.agua, solos: D.classes, culturas: D.culturas, bases: D.bases_agro };
const LAT = -5.178, LON = -40.678, T = "2026-12-16T13:00:00Z";
const REVISAO = { numero: 2, resumo: "5d41402abc4b2a76b9719d911017c592".repeat(2) };
const MESES = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

function fixture(nome) { return JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "agua", nome), "utf8")); }
const DIARIO = fixture("power_diario_2026-08-18_12-15.json"), MENSAL = fixture("power_mensal_2001_2025.json");

function produto() {
  const j = G.janelaDiaria(T, LON);
  const diario = Object.assign({ url: G.urlPowerDiario(LAT, LON, j) }, G.lerPowerDiario(DIARIO));
  const normais = Object.assign({ url: G.urlNormais(LAT, LON, T) }, G.lerNormais(MENSAL));
  return { estado: "ok", modo: "coleta", T, diario, normais, fontes: [diario.url, normais.url] };
}
function entrada(extra) {
  return Object.assign({
    produto: produto(), revisao_aprovada: true, coleta: { lat: LAT, lon: LON, data_hora_utc: T }, cultura: "Milho",
    fase: "intermediaria", bioma: "Caatinga", classes: [{ codigo: "PV", fonte: "imagem" }],
    granulometria: { areia: 400, silte: 400, argila: 200 }, composicao: null, zr_informada: null, sistema: null,
    agua: { ecw: 1.2, ras: 4 }, solo_quimica: { cees: null, pst: null }, municipio_ibge: 2304103, relevo: null,
  }, extra || {});
}
function contexto(opcoes, extra) {
  const im = imagemFicha(D, "2.5YR 3/6", 120, 90, 3);
  const op = Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, umidade: "umido", textura: "media",
    horizonte: "B", profundidade_cm: 30, simulacoes: 50 }, opcoes || {});
  const res = motor.analisarPixels(im.rgb, op);
  return Object.assign({ res, amostra: "CRA-01", data: "2026-12-16T18:00:00Z", sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80,
    sensibilidade: P.sensibilidade(im.rgb, op, res.classes[0].codigo), cultura: "Milho" }, extra || {});
}
function comAgua(extraEntrada, extraCtx, op) {
  const resultado = G.avaliar(entrada(extraEntrada), TABELAS);
  return contexto(op, Object.assign({ agua: { resultado, revisao: REVISAO } }, extraCtx || {}));
}

/* Páginas do PDF (fluxos de conteúdo, sem as imagens) e os textos de cada uma, decodificados do WinAnsi. */
function paginas(bytes) {
  const s = new TextDecoder("windows-1252").decode(bytes), out = [];
  s.replace(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g, (_, c) => {
    out.push((c.match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map((t) => t.slice(1, -4).replace(/\\([()\\])/g, "$1")));
    return "";
  });
  return out;
}
/* Gera o laudo guardando também cada texto antes da codificação (para conferir os caracteres). */
function gerar(ctx) {
  const brutos = [], original = GeoPDF.documento;
  GeoPDF.documento = function (o) {
    const doc = original(o), texto = doc.texto;
    doc.texto = function (x, y, s, op) { brutos.push(String(s)); return texto.call(doc, x, y, s, op); };
    return doc;
  };
  let bytes;
  try { bytes = R.laudoPDF(ctx); } finally { GeoPDF.documento = original; }
  const ps = paginas(bytes), todos = [].concat(...ps);
  const junto = todos.join(" "), semEspaco = todos.join("").replace(/\s+/g, "");
  return { ps, todos, junto, semEspaco, brutos, tem: (frase) => semEspaco.includes(String(frase).replace(/\s+/g, "")) };
}
test("A44 o que foi visto no campo aparece nos fatores e no motivo da profundidade das raízes", () => {
  const l = gerar(comAgua({ campo: { profundidade: "ate_50", drenagem: "ma" }, classes: [{ codigo: "LV", fonte: "imagem" }] }));
  assert.ok(l.tem("Visto no campo") && l.tem("rocha a até 50 cm e drenagem má"));
  assert.ok(l.tem("ficou em 0,5 m por causa de drenagem má (visto no campo) e solo raso (visto no campo)"));
  assert.ok(!gerar(comAgua()).tem("Visto no campo"), "sem resposta, a linha não aparece");
});

/* Trecho do laudo entre dois títulos (índices em todos). O sumário repete os títulos antes: vale a última ocorrência do primeiro. */
function entre(l, de, ate) {
  const i = l.todos.lastIndexOf(de), j = ate ? l.todos.indexOf(ate, i + 1) : l.todos.length;
  assert.ok(i >= 0, "falta " + de);
  assert.ok(j > i, "falta " + ate + " depois de " + de);
  return l.todos.slice(i, j);
}
function limpo(l, msg) {
  assert.ok(!/undefined|NaN|null|\?\?|\[object/.test(l.junto), "nada por preencher " + (msg || ""));
  assert.deepEqual(GeoPDF.naoRepresentaveis(l.brutos.join("")), [], "todo caractere existe nas fontes do PDF " + (msg || ""));
}

const SECAO = "ÁGUA NO SOLO, EVAPORAÇÃO E IRRIGAÇÃO";
const SUBSECOES = ["Condições meteorológicas e ET0 da série", "Água disponível no solo", "Balanço hídrico", "Manejo da irrigação",
  "Evaporação e reanálise", "Planejamento mensal", "Salinidade e sodicidade", "Cruzamentos", "Limitações"];

// ------------------------------------------------------------------------------------------- A39 --
test("A39 laudo com a seção da água: nove subseções, figura do balanço, tabelas e frase final", () => {
  const ctx = comAgua();
  const r = ctx.agua.resultado;
  assert.equal(r.situacao, "ok");
  const l = gerar(ctx), t = l.todos;
  // entre a aptidão e as considerações finais
  const depois = t.lastIndexOf("INTRODUÇÃO");   // depois do sumário
  const iApt = t.indexOf("APTIDÃO AGRÍCOLA E CORREÇÃO DO SOLO", depois), iAgua = t.indexOf(SECAO, depois), iFim = t.indexOf("CONSIDERAÇÕES FINAIS", depois);
  assert.ok(iApt >= 0 && iAgua > iApt && iFim > iAgua, `${iApt} < ${iAgua} < ${iFim}`);
  let pos = iAgua;
  SUBSECOES.forEach((s) => { const i = t.indexOf(s, pos + 1); assert.ok(i > pos && i < iFim, s); pos = i; });
  const secao = t.slice(iAgua, iFim), juntoSecao = secao.join(" "), semEspaco = secao.join("").replace(/\s+/g, "");
  const tem = (f) => assert.ok(semEspaco.includes(String(f).replace(/\s+/g, "")), f);

  // fatores do local que ajustam o cálculo (solo, bioma, clima, radiação, cultura, água e relevo)
  assert.ok(secao.some((x) => /^Quadro \d+ – Fatores do local que ajustam o cálculo da água no solo/.test(x)));
  ["Solo", "Bioma", "Clima", "Radiação solar", "Cultura", "Água de irrigação", "Relevo"].forEach((f) => assert.ok(secao.includes(f), f));
  tem("Caatinga");
  tem("Franca");

  // 1 ET0: série, lacunas sem preenchimento e aviso da POWER
  tem("18/08/2026");
  tem("15/12/2026");
  tem("117 de 120 dias");
  ["05/11/2026", "14/12/2026", "15/12/2026"].forEach((d) => tem(d));
  tem(String(Math.round(r.et0.et0_total)).replace(/\B(?=(\d{3})+(?!\d))/g, "."));   // 1.053 mm
  tem("Penman-Monteith");
  tem("17%");

  // 2 água disponível: textura, AD, Zr das duas zonas, TAW e RAW
  tem("1,33 mm/cm");
  tem("1,0 m");
  tem("1,7 m");
  tem("133 mm");
  tem("226 mm");
  tem("Tabela 22");

  // 3 balanço: figura com a faixa de Dr, a RAW e a chuva; estado no dia anterior à coleta e decisão
  assert.ok(secao.some((x) => /^Figura \d+ – Balanço hídrico na zona de manejo da irrigação/.test(x)), "figura do balanço");
  ["RAW", "TAW", "Chuva (mm/dia)"].forEach((rot) => assert.ok(secao.includes(rot), "legenda da figura: " + rot));
  assert.ok(secao.some((x) => /^Tabela \d+ – Estado da água no solo no dia anterior à coleta/.test(x)));
  tem(TAB.textos.decisao.irrigar);
  tem("131,7");
  tem("132,0");
  tem("41,8");
  tem("Eq. 85");
  tem("Eq. 84");
  tem("99%");   // a zona de sequeiro chegou perto do ponto de murcha

  // 4 manejo: irrigações simuladas e a tabela dos 12 sistemas da ANA
  assert.ok(secao.some((x) => /^Tabela \d+ – Lâmina bruta por sistema de irrigação/.test(x)));
  D.agua.sistemas.forEach((s) => assert.ok(secao.includes(s.nome), s.nome));
  tem(String(r.manejo.n) + " irrigações");
  tem("sem percolação");
  tem("10,5%");

  // 5 evaporação e reanálise: TEW/REW, emenda MERRA-2/GEOS-IT, GWET, EVLAND e concordância
  tem("TEW");
  tem("REW");
  tem("01/12/2026");
  ["MERRA-2", "GEOS-IT", "GWETTOP", "GWETROOT", "GWETPROF", "EVLAND"].forEach((k) => tem(k));
  tem("0,36");
  tem("concordância, não validação");
  assert.ok(l.brutos.some((x) => /ρ\s=\s0,88/.test(x)), "ρ de Spearman da zona das raízes");

  // 6 planejamento mensal: 12 meses, mês crítico, normais de 2001 a 2025 e o Semiárido oficial
  assert.ok(secao.some((x) => /^Tabela \d+ – Planejamento mensal da irrigação de milho pelas normais de 2001 a 2025/.test(x)));
  MESES.forEach((m) => assert.ok(secao.includes(m), m));
  tem("outubro");
  tem("Semiárido");
  tem("P80");

  // 7 salinidade: classes da FAO-29, tolerância da Tabela 23, rendimento e lixiviação
  tem("leve a moderada");
  tem("1,2 dS/m");
  tem("98,8%");
  tem("Tabela 23");
  tem("Eq. 9");

  // 8 cruzamentos e 9 limitações, com a revisão congelada
  TAB.textos.limitacoes.forEach((x) => tem(x.slice(1, 40)));
  tem("a) a reanálise e a série da POWER");   // as alíneas começam em minúscula, também no artigo de uma letra (NBR 6024)
  tem("b) a ET0 calculada");
  tem("h) o Kc é o da fase");
  tem("j) é uma triagem");
  assert.ok(!/(para|de|do|da) Milho/.test(juntoSecao), "nome comum de cultura em minúscula no meio da frase");
  assert.ok(l.todos.some((x) => x.includes("5d41402abc4b2a76b9719d911017c592".repeat(2))), "SHA-256 inteiro numa linha só, para conferir e copiar");
  tem("revisão 2");
  assert.ok(semEspaco.includes(REVISAO.resumo), "SHA-256 da revisão nas limitações");
  tem("Allen et al., 1998");   // o "et al." sai em itálico, num trecho à parte do PDF
  assert.match(juntoSecao, /Ayers; Westcot, 1985/);

  // considerações finais: a decisão da irrigação e a salinidade numa frase
  const fim = entre(l, "CONSIDERAÇÕES FINAIS", "REFERÊNCIAS").join(" ");
  assert.match(fim, /irrigar/);
  assert.match(fim, /salinidade da água/);
  // referências novas
  ["ALLEN, R. G. ", "AYERS, R. S.; WESTCOT, D. W. ", "SOIL SCIENCE DIVISION STAFF. ", "SUDENE. Conselho Deliberativo. ",
    "BOSILOVICH, M. G.; LUCCHESI, R.; SUAREZ, M. ", "SPEARMAN, C. ", "NASA. "].forEach((x) => assert.ok(t.some((y) => y.startsWith(x)), x));
  assert.ok(t.includes("Atlas irrigação"), "Atlas Irrigação da ANA");
  assert.ok(t.includes("Instrução Normativa SPA/MAPA nº 1, de 21 de junho de 2022"), "IN SPA/MAPA 1/2022");
  assert.ok(t.includes("Semiárido brasileiro"), "lista do IBGE");
  limpo(l);
});

test("A39 sistema escolhido, arroz irrigado e cultura sem parâmetro: cada bloco diz o que foi e o que não foi calculado", () => {
  const got = gerar(comAgua({ sistema: "gotejamento" }));
  const sec = entre(got, SECAO, "CONSIDERAÇÕES FINAIS");
  assert.ok(sec.includes("Gotejamento") && !sec.includes("Sulcos abertos"), "com o sistema escolhido, só ele");
  assert.ok(got.tem(TAB.textos.salinidade.localizada.slice(0, 60)), "nota da FAO-29 para o gotejamento");
  limpo(got, "gotejamento");
  // um sistema só e água sem análise: a frase não compara sistemas nem diz que há lixiviação
  const semCE = gerar(comAgua({ sistema: "gotejamento", agua: { ecw: null, ras: null } }));
  assert.ok(semCE.tem("sem a parcela de lixiviação"), "sem a CE da água, o plano diz que a lixiviação não entrou");
  assert.ok(!semCE.tem("com a lixiviação"), "e não afirma lixiviação");
  assert.ok(semCE.tem("que o sistema escolhido (gotejamento) precisa captar"), "um sistema só: a frase é sobre ele");

  const arroz = gerar(comAgua({ cultura: "Arroz irrigado" }, { cultura: "Arroz irrigado" }));
  const sa = entre(arroz, SECAO, "CONSIDERAÇÕES FINAIS");
  assert.ok(arroz.tem(TAB.textos.alertas.arroz.slice(0, 50)), "arroz: p da saturação");
  assert.ok(!sa.some((x) => /^Figura \d+ – Balanço hídrico/.test(x)), "arroz sem figura do balanço");
  assert.ok(arroz.tem("ETc"));
  assert.ok(!sa.some((x) => /ETa calculada para a zona de sequeiro/.test(x)), "sem balanço, a tabela da EVLAND não promete a ETa");
  assert.ok(sa.some((x) => /^Tabela \d+ – Evapotranspiração da reanálise \(EVLAND\) por trecho/.test(x)));
  SUBSECOES.forEach((s) => assert.ok(sa.includes(s), "arroz: " + s));
  limpo(arroz, "arroz");

  const caju = comAgua({ cultura: "Caju" }, { cultura: "Caju" });
  assert.equal(caju.agua.resultado.situacao, "sem_parametro");
  const lc = gerar(caju), sc = entre(lc, SECAO, "CONSIDERAÇÕES FINAIS");
  SUBSECOES.forEach((s) => assert.ok(sc.includes(s), "caju: " + s));
  assert.ok(lc.tem(TAB.textos.alertas.sem_parametro.slice(0, 60)));
  assert.ok(!sc.some((x) => /^Figura \d+ – Balanço hídrico/.test(x)), "sem cultura no FAO-56, sem balanço");
  assert.ok(lc.tem("Penman-Monteith"), "a ET0 não depende da cultura");
  assert.ok(lc.tem("leve a moderada"), "as classes da água não dependem da cultura");
  assert.ok(lc.todos.some((x) => x.startsWith("ALLEN, R. G. ")), "seção calculada em parte: entram as referências");
  limpo(lc, "caju");
});

// ------------------------------------------------------------------------------------------- A40 --
test("A40 laudo sem cálculo: a seção não some, diz por quê e o que fazer", () => {
  const bloq = entrada();
  bloq.produto.diario.unidades.PRECTOTCORR = "mm/hour";
  const casos = [
    ["sem coordenadas", contexto({ lat: undefined, lon: undefined }), /sem coordenadas/i],
    ["sem revisão", comAgua({ produto: null, revisao_aprovada: false }), TAB.textos.sem_revisao],
    ["revisão antiga", comAgua({ produto: null }), TAB.textos.revisao_antiga],
    ["indisponível", comAgua({ produto: { estado: "indisponivel", motivo: "sem internet", modo: "coleta", T } }), /sem internet/],
    ["bloqueado", contexto({}, { agua: { resultado: G.avaliar(bloq, TABELAS), revisao: REVISAO } }), /mm\/hour/],
    ["entrada inválida", comAgua({ granulometria: { areia: 400, silte: 400, argila: 100 } }), /1000 g\/kg/],
    ["sem resultado", contexto({}, { agua: null }), /não foi calculad/],
  ];
  casos.forEach(([nome, ctx, motivo]) => {
    const l = gerar(ctx), sec = entre(l, SECAO, "CONSIDERAÇÕES FINAIS"), junto = sec.join(" ");
    if (typeof motivo === "string") assert.ok(sec.join("").replace(/\s+/g, "").includes(motivo.replace(/\s+/g, "")), nome + ": " + motivo);
    else assert.match(junto, motivo, nome);
    assert.match(junto, /O que fazer/, nome + ": o que fazer");
    assert.ok(!sec.includes("Balanço hídrico"), nome + ": sem subseções de cálculo");
    assert.ok(!l.todos.some((x) => x.startsWith("ALLEN, R. G. ")), nome + ": sem as referências da seção");
    const fim = entre(l, "CONSIDERAÇÕES FINAIS", "REFERÊNCIAS").join(" ");
    assert.match(fim, /água no solo não foi calculad/i, nome + ": considerações finais");
    limpo(l, nome);
  });
  // com entrada inválida, o laudo aponta o cartão onde corrigir
  const inv = gerar(comAgua({ granulometria: { areia: 400, silte: 400, argila: 100 } }));
  assert.match(entre(inv, SECAO, "CONSIDERAÇÕES FINAIS").join(" "), /cartão “Água no solo e irrigação”/);
});

// ------------------------------------------------------------------------------------------- A41 --
test("A41 referências novas só com a seção calculada, no formato da NBR 6023", () => {
  const data = "2026-12-16T18:00:00Z";
  const ok = { resultado: G.avaliar(entrada(), TABELAS), revisao: REVISAO };
  const com = R.referencias({ app: D.autor, data, territorio: true, agua: ok });
  const sem = R.referencias({ app: D.autor, data, territorio: true });
  const semCalculo = R.referencias({ app: D.autor, data, territorio: true, agua: { resultado: G.avaliar(entrada({ produto: null }), TABELAS) } });
  const chaves = (rs) => rs.map((r) => r.chave);
  const NOVAS = ["Allen et al., 1998", "Ayers; Westcot, 1985", "Agência Nacional de Águas e Saneamento Básico, 2021", "Soil Science Division Staff, 2017",
    "Brasil, 2022", "SUDENE, 2021", "IBGE, 2025", "Bosilovich; Lucchesi; Suarez, 2016", "Spearman, 1904", "NASA, 2026"];
  NOVAS.forEach((k) => {
    assert.ok(chaves(com).includes(k), "com a seção: " + k);
    assert.ok(!chaves(sem).includes(k) && !chaves(semCalculo).includes(k), "sem a seção: " + k);
  });
  assert.equal(new Set(chaves(com)).size, com.length, "cada citação aponta para uma só referência");
  const textos = com.map((r) => r.partes.join(""));
  const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  assert.deepEqual(textos, textos.slice().sort((a, b) => semAcento(a).localeCompare(semAcento(b), "pt", { sensitivity: "base" })), "ordem alfabética");
  textos.forEach((x) => {
    assert.ok(!/[{}]/.test(x), x);
    assert.match(x, /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{2}/, x);
    assert.match(x, /\.$/, x);
    if (/Disponível em:/.test(x)) assert.match(x, /Acesso em: 16 dez\. 2026\.$/, x);
  });
  // a chuva estimada (1.5.0) e a água no solo usam a mesma referência da NASA POWER, sem duplicar
  const meteo = { revisao: { produtos: { chuva_modelo: { estado: "ok" } } }, coleta: {} };
  const ambos = chaves(R.referencias({ app: D.autor, data, meteo, agua: ok }));
  assert.equal(ambos.filter((k) => k === "NASA, 2026").length, 1);
  // o título é o elemento em destaque
  const sud = com.find((r) => r.chave === "SUDENE, 2021");
  assert.equal(sud.partes[1], "Resolução CONDEL/SUDENE nº 150, de 13 de dezembro de 2021");
  assert.match(sud.partes[2], /Diário Oficial da União: seção 1, Brasília, DF, n\. 246, p\. 52, 30 dez\. 2021/);
});

// ------------------------------------------------------------------------------------------- A42 --
test("A42 laudo em texto: uma linha com a decisão, a faixa de Dr e a salinidade", () => {
  const tx = R.laudoTexto(comAgua());
  const linha = tx.split("\n").find((x) => x.startsWith("*Água no solo*"));
  assert.ok(linha, "linha da água");
  assert.match(linha, /revisão 2/);
  assert.match(linha, /irrigar/);
  assert.match(linha, /131,7 a 132,0 mm/);
  assert.match(linha, /RAW de 41,8 mm/);
  assert.match(linha, /salinidade da água: leve a moderada/);
  const sem = R.laudoTexto(comAgua({ produto: null, revisao_aprovada: false })).split("\n").find((x) => x.startsWith("*Água no solo*"));
  assert.match(sem, /não calculada/);
  assert.ok(sem.includes(TAB.textos.sem_revisao));
  assert.ok(!R.laudoTexto(contexto({ lat: undefined, lon: undefined })).includes("*Água no solo*"), "sem coordenadas, sem a linha");
});

// --------------------------------------------------------------------------------------------- A7 --
const ORDEM = Terr.ORDEM_MAPAS;
function imagemFalsa(k) { return { titulo: Terr.TITULOS_MAPAS[k], fonte: "teste", jpeg: null, largura: 10, altura: 10 }; }
test("A7 quadro “Mapas do território”: os oito mapas, no laudo ou ausentes com o motivo", () => {
  const presentes = ["pedologia", "geologia", "declive", "vegetacao", "magnetismo"];
  const atual = { situacao: "pronto", origem: "salvo", salvo_em: "2026-12-16T15:04:00Z", imagens: {} };
  presentes.forEach((k) => { atual.imagens[k] = imagemFalsa(k); });
  const mapas = Terr.situacaoMapas(atual, { coordenadas: true, online: false, automatico: true });
  assert.equal(mapas.estado, "parcial");
  const l = gerar(contexto({}, { mapas }));
  const sec = entre(l, "Mapas do território", "RESULTADOS");
  assert.ok(sec.some((x) => /^Quadro \d+ – Mapas do território no laudo/.test(x)));
  ORDEM.forEach((k) => assert.ok(sec.includes(Terr.TITULOS_MAPAS[k]), k));
  assert.equal(sec.filter((x) => x === "no laudo").length, presentes.length);
  assert.equal(sec.filter((x) => x === "ausente").length, ORDEM.length - presentes.length);
  const junto = sec.join(" ");
  assert.match(junto, /o serviço não respondeu/);
  assert.match(junto, /depende do mapa topográfico/);
  assert.match(junto, /salvos em 16\/12\/2026/);
  limpo(l, "mapas parciais");

  // sem coordenadas: os oito ausentes, com o motivo; sem levantamento e sem situação informada: "levantamento não feito"
  const sc = entre(gerar(contexto({ lat: undefined, lon: undefined })), "Mapas do território", "RESULTADOS");
  assert.equal(sc.filter((x) => x === "ausente").length, 8);
  assert.match(sc.join(" "), /análise sem coordenadas/);
  const nf = entre(gerar(contexto()), "Mapas do território", "RESULTADOS");
  assert.equal(nf.filter((x) => x === "ausente").length, 8);
  assert.match(nf.join(" "), /levantamento não feito/);
  // espera esgotada: o que chegou entra, o resto é "tempo esgotado"
  const andando = { situacao: "mapas", imagens: { pedologia: imagemFalsa("pedologia") } };
  const te = entre(gerar(contexto({}, { mapas: Terr.situacaoMapas(andando, { coordenadas: true, online: true, automatico: true }) })),
    "Mapas do território", "RESULTADOS");
  assert.equal(te.filter((x) => x === "no laudo").length, 1);
  assert.match(te.join(" "), /tempo esgotado/);
});
