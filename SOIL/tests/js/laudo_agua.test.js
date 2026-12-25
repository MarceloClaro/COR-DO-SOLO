/* Laudo 1.8.0: seção "Água no solo, evaporação e irrigação" (docs/AGUA_SOLO_ESPEC.md, 6.2, L1 a L6) e quadro
 * "Mapas do território" (seção 3, M4). Testes A7 e A39 a A42. O texto é lido do PDF; os caracteres são conferidos
 * antes da codificação WinAnsi, para nenhum sair como "?". */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { T, LAT, LON, TABELAS, SEM_AGOSTO, SEM_ESTACAO, produto, entrada: base } = require("./_agua");

const { D, motor, pesquisa: P, relatorio: R, territorio: Terr } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const GeoPDF = require(path.join(WEB, "pdf.js"));
const TAB = D.agua;
const REVISAO = { numero: 2, resumo: "5d41402abc4b2a76b9719d911017c592".repeat(2) };
const MESES = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

function entrada(extra) { return base(Object.assign({ agua: { ecw: 1.2, ras: 4 }, municipio_ibge: 2304103 }, extra)); }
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
  assert.ok(l.tem("Portaria nº 218/2026"), "as fontes aparecem mesmo quando o solo limita as raízes");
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

// ------------------------------------------------------------------------------------------- A64 --
const CORRECAO = "Correção da ET0 pelas estações do INMET", DEPOIS_DA_CORRECAO = "Água disponível no solo";
/* As células de uma linha de tabela: o texto da 1ª coluna e as que vêm depois. */
const linhaDe = (textos, primeira, n) => { const i = textos.indexOf(primeira); return i < 0 ? null : textos.slice(i, i + n); };

test("A64 o laudo explica a correção da ET0: por que, com que estações, mês a mês e com que erro", () => {
  const ctx = comAgua(), r = ctx.agua.resultado, a = r.ajuste, V = D.ajuste_et0.validacao, f = R.fmt, l = gerar(ctx), t = entre(l, CORRECAO, DEPOIS_DA_CORRECAO);
  const tem = (x) => assert.ok(t.join("").replace(/\s+/g, "").includes(String(x).replace(/\s+/g, "")), x);
  assert.equal(a.situacao, "ok");
  // o motivo, com as fontes
  ["Rosa, Souza e Santos (2023)", "10 a 30%", "Pereira et al., 2025", "fator de correção"].forEach(tem);
  // o efeito neste ponto: vento e ET0 antes e depois
  tem(`de ${f(r.et0.nasa.u2_media, 1)} para ${f(r.et0.u2_media, 1)} m/s`);
  tem(`de ${f(r.et0.nasa.et0_media, 1)} para ${f(r.et0.et0_media, 1)} mm/dia`);
  // todas as estações, com a distância e o peso
  a.estacoes.forEach((e) => assert.deepEqual(linhaDe(t, `${e.nome} (${e.uf})`, 5), [`${e.nome} (${e.uf})`, e.codigo, f(e.distancia_km, 0), R.pct(e.peso, 1), String(e.meses)], e.codigo));
  // os doze meses: NASA, vento, fator, ET0 corrigida e umidade
  r.clima.meses.forEach((m, i) => {
    const k = a.meses[i];
    assert.deepEqual(linhaDe(t, MESES[i], 7), [MESES[i], f(m.et0_nasa_mm_dia, 1), f(m.u2_nasa, 1), f(k.u2, 1), f(k.fator, 2), f(m.et0_mm_dia, 1), f(k.rhmin, 0)], MESES[i]);
  });
  // o erro medido no país, na região do ponto, no ano que ficou de fora e nas estações convencionais
  const erro = (rotulo, x) => assert.deepEqual(linhaDe(t, rotulo, 6), [rotulo, R.agua.milhar(x.com.n), f(x.sem.vies_pct, 1), f(x.com.vies_pct, 1), f(x.sem.mediano_pct, 1), f(x.com.mediano_pct, 1)], rotulo);
  assert.equal(a.regiao, "NE");
  erro("País, 477 estações", V.mes);
  erro("Nordeste, a região deste ponto", V.regioes.NE);
  erro("2026, ano fora dos fatores", V.ano_seguinte);
  erro("Convencionais, 1991 a 2020", V.convencionais);
  tem(D.ajuste_et0.textos.chuva);
  // as fontes entram na lista
  const refs = entre(l, "REFERÊNCIAS", "FORMULÁRIO DE IDENTIFICAÇÃO").join("").replace(/\s+/g, "");
  ["10.1590/S1678-3921.pab2023.v58.03261", "INMET.", "NASA."].forEach((x) => assert.ok(refs.includes(x), x));
  // os fatores do local e o plano dizem de onde veio o vento
  assert.ok(l.tem(`${f(r.et0.u2_media, 1)} m/s nas estações do INMET`));
  assert.ok(l.tem("com as normais da NASA POWER e as estações do INMET"));
  limpo(l);
});

test("A64 mês sem estação e lugar sem estação: o laudo diz o que ficou sem correção", () => {
  const p = G.avaliar(entrada(), SEM_AGOSTO), lp = gerar(contexto(null, { agua: { resultado: p, revisao: REVISAO } }));
  assert.equal(p.ajuste.situacao, "parcial");
  const tp = entre(lp, CORRECAO, DEPOIS_DA_CORRECAO), ago = p.clima.meses[7];
  assert.deepEqual(linhaDe(tp, "ago.", 7).slice(1), [R.fmt(ago.et0_nasa_mm_dia, 1), R.fmt(ago.u2_nasa, 1), "..", "..", R.fmt(ago.et0_nasa_mm_dia, 1), ".."]);
  assert.ok(lp.tem("Em agosto não há estação com dado a até 250 km") && lp.tem(".. não se aplica"));
  limpo(lp, "parcial");
  const s = G.avaliar(entrada(), SEM_ESTACAO), ls = gerar(contexto(null, { agua: { resultado: s, revisao: REVISAO } }));
  assert.equal(s.ajuste.situacao, "sem_estacao");
  assert.ok(!ls.todos.includes(CORRECAO), "sem estação não há o que mostrar mês a mês");
  assert.ok(ls.tem(D.ajuste_et0.textos.sem_estacao));
  assert.ok(ls.tem(D.ajuste_et0.textos.chuva) && !ls.tem("nas estações do INMET"));
  limpo(ls, "sem estação");
});

// ------------------------------------------------------------------------------------------- A17 --
test("o laudo diz quando só a argila foi medida", () => {
  const comp = { argila: { min: 15, max: 25, est: 20 }, silte: { min: 35, max: 45, est: 40 }, areia: { min: 30, max: 50, est: 40 } };
  const l = gerar(comAgua({ granulometria: { areia: null, silte: null, argila: 250 }, composicao: comp }));
  assert.ok(l.tem("250 de argila (argila do laboratório e silte estimado pela imagem)"));
  assert.ok(l.tem("só a argila foi medida, e a faixa provável vai de"));
  assert.ok(l.tem("A análise granulométrica completa do laboratório estreita essa faixa."));
});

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
  tem("Textura franca:");
  tem("A textura deste solo é franca");

  // 1 ET0: série, lacunas sem preenchimento e aviso da POWER
  tem("18/08/2026");
  tem("15/12/2026");
  tem("117 de 120 dias");
  ["05/11/2026", "14/12/2026", "15/12/2026"].forEach((d) => tem(d));
  tem(String(Math.round(r.et0.et0_total)).replace(/\B(?=(\d{3})+(?!\d))/g, "."));   // 1.053 mm
  tem("Penman-Monteith");
  tem("vento das estações automáticas do INMET");

  // 2 água disponível: textura, AD, Zr com as duas fontes, TAW e RAW
  tem("1,33 mm/cm");
  tem("0,6 m no Zoneamento Agrícola de Risco Climático");
  tem("Portaria nº 218/2026");
  tem("de 0,6 a 1,5 m na Tabela 6.2 do Boletim 56");
  tem("80 mm");
  tem("0,50 na Tabela 8.2");
  assert.ok(secao.includes("Irrigada e de sequeiro") && !secao.includes("De sequeiro"), "zonas iguais: uma linha só");

  // 3 balanço: figura com a faixa de Dr, a RAW e a chuva; estado no dia anterior à coleta e decisão
  assert.ok(secao.some((x) => /^Figura \d+ – Balanço hídrico na zona de manejo da irrigação/.test(x)), "figura do balanço");
  ["RAW", "TAW", "Chuva (mm/dia)"].forEach((rot) => assert.ok(secao.includes(rot), "legenda da figura: " + rot));
  assert.ok(secao.some((x) => /^Tabela \d+ – Estado da água no solo no dia anterior à coleta/.test(x)));
  tem(TAB.textos.decisao.irrigar);
  tem("79,0 a 79,2 mm");
  tem("RAW, de 30,0 mm");
  tem("Eq. 8.7");
  tem("Eq. 8.6");
  tem("99%");   // sem irrigação, a lavoura chegou perto do ponto de murcha

  // 4 manejo: irrigações simuladas e a tabela dos 12 sistemas da ANA
  assert.ok(secao.some((x) => /^Tabela \d+ – Lâmina bruta por sistema de irrigação/.test(x)));
  D.agua.sistemas.forEach((s) => assert.ok(secao.includes(s.nome), s.nome));
  tem(String(r.manejo.n) + " irrigações");
  tem("sem percolação");
  tem("10,5%");

  // 5 evaporação e reanálise: TEW/REW, emenda MERRA-2/GEOS-IT, GWET, EVLAND e concordância
  tem("de 8 a 10 mm na velocidade que o ar pede (REW)");
  tem("de 16 a 22 mm (TEW)");
  tem("No período, a perda foi de " + R.agua.entre(r.evaporacao.total[0], r.evaporacao.total[1], 0) + " mm e, nos últimos sete dias, de ");
  tem("“Loam” na Tabela 7.5 do Boletim 56");
  tem("Eq. 7.3 a 7.10");
  tem("01/12/2026");
  ["MERRA-2", "GEOS-IT", "GWETTOP", "GWETROOT", "GWETPROF", "EVLAND"].forEach((k) => tem(k));
  tem("0,36");
  tem("concordância, não validação");
  assert.ok(l.brutos.some((x) => x.replace(/\s/g, "").includes("ρ=" + R.fmt(r.concordancia.raiz.rho, 2))), "ρ de Spearman da zona das raízes");

  // 6 planejamento mensal: 12 meses, mês crítico, normais de 2001 a 2025 e o Semiárido oficial
  assert.ok(secao.some((x) => /^Tabela \d+ – Planejamento mensal da irrigação de milho pelas normais de 2001 a 2025/.test(x)));
  MESES.forEach((m) => assert.ok(secao.includes(m), m));
  tem("outubro");
  tem("Semiárido");
  tem("P80");

  // 7 salinidade: classes da FAO-29, tolerância das Tabelas 8.8 a 8.11, rendimento e lixiviação
  tem("leve a moderada");
  tem("1,2 dS/m");
  tem("98,8%");
  tem("Tabelas 8.8 a 8.11 do Boletim 56");
  tem("Eq. 8.26");
  tem("Eq. 8.19");
  tem("Eq. 9");

  // 8 cruzamentos e 9 limitações, com a revisão congelada
  TAB.textos.limitacoes.forEach((x) => tem(x.slice(1, 40)));
  tem("a) a reanálise e a série da POWER");   // as alíneas começam em minúscula, também no artigo de uma letra (NBR 6024)
  tem("b) a ET0 é uma estimativa");
  tem("c) a chuva vem da NASA POWER, sem correção");
  tem("i) o Kc é o da fase");
  tem("l) é uma triagem");
  assert.ok(!/(para|de|do|da) Milho/.test(juntoSecao), "nome comum de cultura em minúscula no meio da frase");
  assert.ok(l.todos.some((x) => x.includes("5d41402abc4b2a76b9719d911017c592".repeat(2))), "SHA-256 inteiro numa linha só, para conferir e copiar");
  tem("revisão 2");
  assert.ok(semEspaco.includes(REVISAO.resumo), "SHA-256 da revisão nas limitações");
  tem("Allen et al., 1998");   // o "et al." sai em itálico, num trecho à parte do PDF
  tem("Pereira et al., 2025");
  assert.ok(!/Tabelas? (12|19|22|23) do Boletim|Eq\. (6[0-9]|7[0-9]|8[0-9]|93)\b/.test(juntoSecao), "nenhum número de tabela ou de equação da edição de 1998, salvo a ET0");
  assert.match(juntoSecao, /Ayers; Westcot, 1985/);

  // considerações finais: a decisão da irrigação e a salinidade numa frase
  const fim = entre(l, "CONSIDERAÇÕES FINAIS", "REFERÊNCIAS").join(" ");
  assert.match(fim, /irrigar/);
  assert.match(fim, /salinidade da água/);
  // referências novas
  ["ALLEN, R. G. ", "PEREIRA, L. S. ", "AYERS, R. S.; WESTCOT, D. W. ", "SOIL SCIENCE DIVISION STAFF. ", "SUDENE. Conselho Deliberativo. ",
    "BOSILOVICH, M. G.; LUCCHESI, R.; SUAREZ, M. ", "SPEARMAN, C. ", "NASA. "].forEach((x) => assert.ok(t.some((y) => y.startsWith(x)), x));
  assert.ok(t.includes("Zoneamento Agrícola de Risco Climático"), "portarias do ZARC");
  assert.ok(!t.some((y) => y.startsWith("RAES, D. ")), "o AquaCrop só entra com as texturas que a Tabela 7.5 não traz");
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

  const euc = comAgua({ cultura: "Eucalipto" }, { cultura: "Eucalipto" });
  assert.equal(euc.agua.resultado.situacao, "sem_parametro");
  const lc = gerar(euc), sc = entre(lc, SECAO, "CONSIDERAÇÕES FINAIS");
  SUBSECOES.forEach((s) => assert.ok(sc.includes(s), "eucalipto: " + s));
  assert.ok(lc.tem(TAB.textos.alertas.sem_parametro.slice(0, 60)));
  assert.ok(!sc.some((x) => /^Figura \d+ – Balanço hídrico/.test(x)), "sem cultura no FAO-56, sem balanço");
  assert.ok(lc.tem("Penman-Monteith"), "a ET0 não depende da cultura");
  assert.ok(lc.tem("leve a moderada"), "as classes da água não dependem da cultura");
  assert.ok(lc.todos.some((x) => x.startsWith("ALLEN, R. G. ")), "seção calculada em parte: entram as referências");
  limpo(lc, "eucalipto");
});

// ------------------------------------------------------------------------------------------- A57 --
/* Texto da seção da água de uma cultura, e se ele tem cada trecho. */
function secaoDe(extra) {
  const ctx = comAgua(extra, { cultura: extra.cultura || "Milho" }), l = gerar(ctx), sec = entre(l, SECAO, "CONSIDERAÇÕES FINAIS");
  limpo(l, JSON.stringify(extra));
  const corrido = sec.join("").replace(/\s+/g, "");
  return { l, sec, r: ctx.agua.resultado, tem: (...fs) => fs.forEach((f) => assert.ok(corrido.includes(f.replace(/\s+/g, "")), (extra.cultura || "") + ": " + f)) };
}
test("A57 raízes: cada fonte com o seu número, e as duas zonas separadas só quando são diferentes", () => {
  const caju = secaoDe({ cultura: "Caju" });
  caju.tem("1,0 m no Zoneamento Agrícola de Risco Climático", "Portaria nº 405/2020", "0,6 m em pesquisa de campo (Miranda; Gondim; Oliveira, 2013)",
    "Para irrigar vale a menor delas, 0,6 m", "na lavoura sem irrigação, a do zoneamento, 1,0 m");
  assert.ok(caju.sec.includes("Para a irrigação") && caju.sec.includes("De sequeiro"), "duas linhas nas tabelas");
  secaoDe({ cultura: "Coco" }).tem("0,6 m em pesquisa de campo (Miranda et al., 2003)", "de 0,7 a 1,1 m na Tabela 22 da edição de 1998 do Boletim 56",
    "sem portaria do zoneamento, também na lavoura sem irrigação");
  secaoDe({ cultura: "Açaí" }).tem("0,3 m em pesquisa de campo (Brasil et al., 2025)", "0,6 m no Zoneamento");
  secaoDe({ cultura: "Palma forrageira" }).tem("0,3 m em pesquisa de campo (Inglese et al., 2017)", "0,4 m no Zoneamento");
  const pasto = secaoDe({ cultura: "Pastagens" });
  pasto.tem("de 0,5 a 1,5 m na Tabela 22 da edição de 1998 do Boletim 56", "na lavoura sem irrigação, a maior, 1,5 m");
  secaoDe({ cultura: "Feijão-caupi" }).tem("0,45 m no Zoneamento", "Portaria nº 121/2026");
  secaoDe({ zr_informada: 0.35 }).tem("foi a informada no aplicativo, de 0,35 m");
  // o impedimento do solo só é a causa quando muda a profundidade
  const sx = [{ codigo: "PV", fonte: "imagem" }, { codigo: "SX", fonte: "mapa" }];
  const milho = secaoDe({ classes: sx });
  milho.tem("Neste ponto há encharcamento (SX, pelo mapa de solos do IBGE) e drenagem imperfeita (SX, pelo mapa de solos do IBGE), o que não muda essa profundidade");
  secaoDe({ classes: [{ codigo: "PA", fonte: "imagem" }, { codigo: "LA", fonte: "mapa" }] })
    .tem("Neste ponto há horizontes coesos (PA, pela imagem, e LA, pelo mapa de solos do IBGE), o que não muda essa profundidade");
  secaoDe({ cultura: "Cana-de-açúcar", classes: sx }).tem("Neste ponto, a zona de sequeiro ficou em 1,0 m por causa de encharcamento");
  secaoDe({ classes: [{ codigo: "RL", fonte: "imagem" }] }).tem("Neste ponto, a zona das raízes ficou em 0,5 m por causa de");
  const inundado = secaoDe({ cultura: "Arroz irrigado" });
  inundado.tem("a fonte dá 0,5 m na Tabela 6.2 do Boletim 56");
  assert.ok(!inundado.sec.join(" ").includes("Para irrigar vale"), "o arroz inundado não tem zona de depleção");
});

test("A57 limite de água fácil do arroz de sequeiro, tolerância em faixa ou só em classe e textura fora da Tabela 7.5", () => {
  const arroz = secaoDe({ cultura: "Arroz de sequeiro" });
  arroz.tem("90% da água da capacidade de campo", "Tabela 8.2", "o p fica em 0,19");
  secaoDe({ cultura: "Citros" }).tem("de até 1,3 a 1,7 dS/m", "de 13,1 a 16,0% da produção", "ponto médio");
  secaoDe({ cultura: "Banana" }).tem("moderadamente sensível aos sais", "não trazem o limiar", "não foram calculados");
  const franco = secaoDe({ granulometria: { areia: 530, silte: 270, argila: 200 } });
  assert.equal(franco.r.evaporacao.calculada, true);
  franco.tem("não está na Tabela 7.5", "185 horizontes brasileiros dessa textura, de 20 levantamentos (Embrapa Solos, 2026)", "Raes et al., 2026", "de 13 a 22 mm (TEW)");
  assert.ok(franco.l.todos.some((x) => x.startsWith("RAES, D. ")), "referência do AquaCrop");
  assert.ok(!franco.sec.join(" ").replace(/\s+/g, " ").includes("(TEW) (Pereira"), "a faixa calculada não é atribuída à FAO");
  secaoDe({}).tem("(TEW) (Pereira et al., 2025)");
});

test("o resumo diz a restrição da água de irrigação em frase inteira", () => {
  const frase = (agua) => R.resumo(comAgua({ agua })).texto;
  assert.ok(frase({ ecw: 1.2, ras: 4 }).includes("pela condutividade elétrica, a água de irrigação tem restrição leve a moderada de uso."));
  assert.ok(frase({ ecw: 0.3, ras: 1 }).includes("pela condutividade elétrica, a água de irrigação não tem restrição de uso."));
  assert.ok(frase(null).includes("o risco de sais não foi avaliado, por falta da condutividade elétrica da água."));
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
  const NOVAS = ["Allen et al., 1998", "Pereira et al., 2025", "Ayers; Westcot, 1985", "Agência Nacional de Águas e Saneamento Básico, 2021", "Soil Science Division Staff, 2017",
    "Brasil, 2022", "Brasil, 2026", "Brasil et al., 2025", "Miranda et al., 2003", "Miranda; Gondim; Oliveira, 2013", "Inglese et al., 2017", "Raes et al., 2026", "SUDENE, 2021",
    "IBGE, 2025", "Bosilovich; Lucchesi; Suarez, 2016", "Spearman, 1904", "NASA, 2026"];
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
  assert.match(linha, /79,0 a 79,2 mm/);
  assert.match(linha, /RAW de 30,0 mm/);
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
