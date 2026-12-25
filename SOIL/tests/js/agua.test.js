/* Água no solo, evaporação, irrigação e salinidade (web/agua.js, GeoAgua).
 * Especificação: docs/AGUA_SOLO_ESPEC.md (A10 a A36). Oráculos: os exemplos publicados do FAO-56 e da FAO-29 e
 * tests/agua/oraculo.json, gerado por tests/oraculo_agua.py sem importar o módulo (força bruta, SciPy e NumPy). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, WEB } = require("./_iniciar");
const { T, LAT, LON, COLETA, TABELAS, AJUSTE, DIARIO_RESP, MENSAL_RESP, fixture, produto, entrada } = require("./_agua");

const { D } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const Agro = require(path.join(WEB, "agro.js"));
const TAB = D.agua;
const OR = fixture("oraculo.json");

function perto(a, b, tol, msg) {
  assert.ok(typeof a === "number" && Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol), (msg || "") + ": " + a + " ≠ " + b);
}
function relativo(a, b, tol, msg) { perto(a, b, (tol || 1e-9) * Math.max(1, Math.abs(b)), msg); }
function copia(x) { return JSON.parse(JSON.stringify(x)); }

function dias(n, chuva, et0) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    out.push({ data: d, chuva: typeof chuva === "function" ? chuva(i) : chuva, et0: typeof et0 === "function" ? et0(i) : et0 });
  }
  return out;
}

// ------------------------------------------------------------------ Parte B --
test("A10 endereços das consultas diária e mensal", () => {
  const j = G.janelaDiaria(T, LON);
  assert.equal(G.urlPowerDiario(LAT, LON, j),
    "https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M_MAX,T2M_MIN,T2MDEW,RH2M,WS2M," +
    "ALLSKY_SFC_SW_DWN,PS,GWETTOP,GWETROOT,GWETPROF,EVLAND&community=AG&longitude=-40.6780&latitude=-5.1780" +
    "&start=20260818&end=20261215&format=JSON&time-standard=LST");
  const mensal = G.urlNormais(LAT, LON, T);
  assert.equal(mensal, Agro.urlPowerMensal(LAT, LON, 2001, 2025, "2026-12-16"));
  assert.equal(decodeURIComponent(mensal),
    "https://power.larc.nasa.gov/api/temporal/monthly/point?parameters=T2M_MAX_AVG,T2M_MIN_AVG,T2MDEW,WS2M," +
    "ALLSKY_SFC_SW_DWN,PS,PRECTOTCORR&community=AG&longitude=-40.678000&latitude=-5.178000&start=2001&end=2025&format=JSON");
  assert.deepEqual(G.PARAMETROS, ["PRECTOTCORR", "T2M_MAX", "T2M_MIN", "T2MDEW", "RH2M", "WS2M", "ALLSKY_SFC_SW_DWN", "PS",
    "GWETTOP", "GWETROOT", "GWETPROF", "EVLAND"]);
});

test("A11 janela do dia solar local", () => {
  assert.deepEqual(G.janelaDiaria(T, LON), { inicio: "2026-08-18", fim: "2026-12-15", dias: 120, dia_solar: "2026-12-16" });
  assert.deepEqual(G.janelaDiaria("2026-12-17T01:00:00Z", LON), G.janelaDiaria(T, LON));
  assert.deepEqual(G.janelaDiaria("2026-12-16T15:00:00Z", 150), { inicio: "2026-08-19", fim: "2026-12-16", dias: 120, dia_solar: "2026-12-17" });
  assert.deepEqual(G.janelaDiaria("2026-12-16T10:00:00-03:00", LON), G.janelaDiaria(T, LON));
  assert.throws(() => G.janelaDiaria("16/12/2026", LON), /instante/);
  assert.throws(() => G.janelaDiaria(T, 181), /longitude/);
});

test("A12 anos das normais pelo ano do dia solar", () => {
  assert.deepEqual(G.anosNormais(T, LON), { inicio: 2001, fim: 2025 });
  assert.deepEqual(G.anosNormais("2027-01-01T01:00:00Z", LON), { inicio: 2001, fim: 2025 });
  assert.deepEqual(G.anosNormais("2027-01-01T12:00:00Z", LON), { inicio: 2002, fim: 2026 });
});

test("A13 leitura da série diária", () => {
  const s = G.lerPowerDiario(DIARIO_RESP);
  assert.equal(s.datas.length, 120);
  assert.equal(s.inicio, "2026-08-18");
  assert.equal(s.fim, "2026-12-15");
  assert.deepEqual(Object.keys(s.valores).sort(), G.PARAMETROS.slice().sort());
  assert.equal(s.versao_api, "v2.10.6");
  assert.equal(s.time_standard, "LST");
  assert.deepEqual(s.fontes_dados, ["MERRA2", "GEOSIT", "SYN1DEG", "FLASHFLUX", "POWER"]);
  assert.deepEqual(s.ponto_fonte, { lat: -5.178, lon: -40.678, alt: 389.89 });
  assert.equal(s.unidades.PRECTOTCORR, "mm/day");
  const nulos = s.datas.filter((d, i) => s.valores.ALLSKY_SFC_SW_DWN[i] === null);
  assert.deepEqual(nulos, ["2026-11-05", "2026-12-14", "2026-12-15"]);
  G.PARAMETROS.filter((p) => p !== "ALLSKY_SFC_SW_DWN").forEach((p) => assert.ok(s.valores[p].every((v) => typeof v === "number"), p));
  assert.deepEqual(G.lerPowerDiario(JSON.stringify(DIARIO_RESP)), s, "aceita o texto da resposta");
  const sem = copia(DIARIO_RESP);
  delete sem.properties.parameter.EVLAND;
  assert.throws(() => G.lerPowerDiario(sem), /parâmetro ausente na resposta da POWER: EVLAND/);
  assert.throws(() => G.lerPowerDiario("{x"), /resposta da POWER inválida/);
  const buraco = copia(DIARIO_RESP);
  G.PARAMETROS.forEach((p) => { delete buraco.properties.parameter[p]["20261001"]; });
  assert.throws(() => G.lerPowerDiario(buraco), /datas/);
});

test("A13 leitura das normais com a chuva de cada ano", () => {
  const n = G.lerNormais(MENSAL_RESP);
  assert.equal(n.situacao, "ok");
  assert.equal(n.ano_inicio, 2001);
  assert.equal(n.ano_fim, 2025);
  assert.equal(n.meses.length, 12);
  assert.deepEqual(n.ponto_fonte, { lat: -5.178, lon: -40.678, alt: 389.89 });
  assert.equal(Object.keys(n.chuva_anos).length, 25);
  const jan2001 = MENSAL_RESP.properties.parameter.PRECTOTCORR["200101"];
  perto(n.chuva_anos["2001"][0], jan2001 * 31, 1e-12, "janeiro de 2001 em mm");
  perto(n.chuva_anos["2004"][1], MENSAL_RESP.properties.parameter.PRECTOTCORR["200402"] * 29, 1e-12, "fevereiro bissexto");
  assert.throws(() => G.lerNormais({}), /POWER/);
});

test("A14 auditoria do produto: tudo conferido e um bloqueio para cada alteração", () => {
  const p = produto();
  const L = G.conferirProduto(p, COLETA);
  assert.ok(L.length > 0);
  L.forEach((x) => assert.equal(x.produto, "agua_solo"));
  assert.deepEqual(L.filter((x) => x.resultado === "bloqueio"), []);
  const alertas = L.filter((x) => x.resultado === "alerta").map((x) => x.mensagem).join(" | ");
  assert.match(alertas, /ALLSKY_SFC_SW_DWN.*05\/11\/2026/);
  assert.match(alertas, /GEOS-IT/);
  function bloqueia(mudar, verificacao) {
    const q = copia(p);
    mudar(q);
    const b = G.conferirProduto(q, COLETA).filter((x) => x.resultado === "bloqueio");
    assert.ok(b.some((x) => x.verificacao === verificacao), verificacao + ": " + JSON.stringify(b));
  }
  bloqueia((q) => { q.diario.ponto_fonte.lat += 0.02; }, "localizacao");
  bloqueia((q) => { q.normais.ponto_fonte.lon -= 0.02; }, "localizacao");
  bloqueia((q) => { q.diario.inicio = "2026-08-17"; }, "cronologia");
  bloqueia((q) => { q.diario.fim = "2026-12-16"; }, "cronologia");
  bloqueia((q) => { q.normais.ano_fim = 2026; }, "cronologia");
  bloqueia((q) => { q.T = "2026-12-15T13:00:00Z"; }, "cronologia");
  bloqueia((q) => { q.diario.unidades.PRECTOTCORR = "mm/hour"; }, "unidade");
  bloqueia((q) => { q.normais.unidades.T2M_MAX_AVG = "K"; }, "unidade");
  bloqueia((q) => { q.diario.time_standard = "UTC"; }, "unidade");
  bloqueia((q) => { q.diario.url = ""; }, "procedencia");
  bloqueia((q) => { q.diario.versao_api = null; }, "procedencia");
  bloqueia((q) => { q.normais.fontes_dados = []; }, "procedencia");
  // a mensagem diz o parâmetro em palavras, com a sigla da NASA entre parênteses
  [[(q) => { q.normais.unidades.T2M_MAX_AVG = "K"; }, "Média das temperaturas máximas (T2M_MAX_AVG) em K (esperada C)"],
    [(q) => { q.diario.valores.PRECTOTCORR[0] = -1; }, "Chuva (PRECTOTCORR) com valor negativo"],
    [(q) => { q.diario.valores.GWETTOP[0] = 1.2; }, "Umidade da superfície do solo (GWETTOP) fora de 0 a 1"]].forEach(([mudar, trecho]) => {
    const q = JSON.parse(JSON.stringify(p));
    mudar(q);
    assert.ok(G.conferirProduto(q, COLETA).some((x) => x.mensagem.includes(trecho)), trecho);
  });
  const ind = G.conferirProduto({ estado: "indisponivel", motivo: "sem internet", modo: "coleta", T }, COLETA);
  assert.deepEqual(ind.map((x) => [x.verificacao, x.resultado]), [["procedencia", "alerta"]]);
  assert.match(ind[0].mensagem, /sem internet/);
  assert.deepEqual(G.conferirProduto(null, COLETA), []);
  const agora = Object.assign(copia(p), { modo: "agora" });
  assert.deepEqual(G.conferirProduto(agora, COLETA).filter((x) => x.resultado === "bloqueio"), [], "no modo agora vale o T do produto");
});

test("A15 revisão aprovada sem o produto", () => {
  const r = G.avaliar(entrada({ produto: null }), TABELAS);
  assert.equal(r.situacao, "sem_produto");
  assert.equal(r.motivo, TAB.textos.revisao_antiga);
  assert.match(r.motivo, /não traz a série de água no solo/);
  const s = G.avaliar(entrada({ produto: null, revisao_aprovada: false }), TABELAS);
  assert.equal(s.motivo, TAB.textos.sem_revisao);
  const i = G.avaliar(entrada({ produto: { estado: "indisponivel", motivo: "sem internet", modo: "coleta", T } }), TABELAS);
  assert.equal(i.situacao, "indisponivel");
  assert.match(i.motivo, /sem internet/);
});

// ------------------------------------------------------------------ Parte C: solo --
test("A16 classe textural nas fronteiras do USDA", () => {
  const casos = [[40, 40, 20, "Loam", "Franca"], [52, 28, 20, "Loam", "Franca"], [53, 27, 20, "Sandy clay loam", "Franco-argiloarenosa"],
    [86, 14, 0, "Sand", "Areia"], [85, 15, 0, "Loamy sand", "Areia franca"], [45, 15, 40, "Clay", "Argila"],
    [46, 14, 40, "Sandy clay", "Argiloarenosa"], [10, 85, 5, "Silt", "Silte"], [20, 60, 20, "Silt loam", "Franco-siltosa"],
    [10, 55, 35, "Silty clay loam", "Franco-argilossiltosa"], [30, 40, 30, "Clay loam", "Franco-argilosa"],
    [5, 45, 50, "Silty clay", "Argilossiltosa"], [65, 25, 10, "Sandy loam", "Franco-arenosa"]];
  casos.forEach(([a, s, c, usda, sbcs]) => {
    const r = G.classeTextural(a, s, c, TAB);
    assert.equal(r.usda, usda, a + "/" + s + "/" + c);
    assert.equal(r.sbcs, sbcs);
  });
  assert.equal(G.classeTextural(40, 40, 20, TAB).grupo, "media");
  assert.equal(G.classeTextural(86, 14, 0, TAB).grupo, "grossa");
  assert.equal(G.classeTextural(45, 15, 40, TAB).grupo, "fina");
  assert.equal(G.classeTextural(15, 20, 65, TAB).sbcs, "Muito argilosa");
  assert.equal(G.classeTextural(15, 20, 65, TAB).retencao.linha, "Clay");
  assert.equal(G.classeTextural(10, 55, 35, TAB).retencao.linha, "Silt clay loam");
  assert.deepEqual(G.classeTextural(40, 40, 20, TAB).retencao, { linha: "Loam", theta_cc: [0.2, 0.3], theta_pmp: [0.07, 0.17], rew: [8, 10], tew: [16, 22], calculada: false });
  assert.deepEqual(G.classeTextural(53, 27, 20, TAB).retencao, { linha: "Sandy clay loam", theta_cc: [0.18, 0.32], theta_pmp: [0.1, 0.2], rew: [5, 9], tew: [13, 22], calculada: true });
  for (let c = 0; c <= 100; c += 2.5) for (let s = 0; s <= 100 - c; s += 2.5) G.classeTextural(100 - c - s, s, c, TAB);
  assert.throws(() => G.classeTextural(40, 40, 21, TAB), /somar 100%/);
  assert.throws(() => G.classeTextural(-1, 81, 20, TAB), /areia/);
});

test("A53 as três texturas fora da Tabela 7.5 saem da Eq. 7.5 e da Eq. 3.9b do AquaCrop, com as partes guardadas", () => {
  const calculadas = Object.keys(TAB.retencao).filter((k) => TAB.retencao[k].calculada);
  assert.deepEqual(calculadas, ["Sandy clay loam", "Clay loam", "Sandy clay"]);
  calculadas.forEach((k) => {
    const x = TAB.retencao[k], p = x.calculada, q = p.aquacrop;
    // TEW = 1000 (θcc − 0,5 θpmp) 0,10: com a AD e a θpmp do Brasil, 10 AD + 50 θpmp; com o AquaCrop, 100 (θcc − 0,5 θpmp)
    const v = [10 * p.ad[0] + 50 * p.theta_pmp[0], 10 * p.ad[1] + 50 * p.theta_pmp[1], 100 * (q.theta_cc - 0.5 * q.theta_pmp)];
    const menor = Math.min(...v), maior = Math.max(...v);
    assert.deepEqual(x.tew, [Math.round(menor), Math.round(maior)], k + " TEW");
    assert.deepEqual(x.rew, [Math.round(0.4 * menor), Math.round(0.4 * maior)], k + " REW");
    assert.ok(p.n >= 40 && p.levantamentos >= 10, k + ": horizontes medidos");
    assert.ok(x.theta_cc[0] <= q.theta_cc && q.theta_cc <= x.theta_cc[1] && x.theta_pmp[0] <= q.theta_pmp && q.theta_pmp <= x.theta_pmp[1], k);
  });
  // cada classe textural aponta para uma linha, e em toda linha 0 ≤ REW < TEW e θpmp < θcc
  Object.values(TAB.classes_texturais).forEach((c) => assert.ok(TAB.retencao[c.retencao], c.sbcs));
  Object.entries(TAB.retencao).forEach(([k, x]) => {
    ["rew", "tew", "theta_cc", "theta_pmp"].forEach((q) => assert.ok(x[q][0] < x[q][1], k + " " + q));
    assert.ok(x.rew[0] >= 0 && x.rew[1] < x.tew[1] && x.rew[0] < x.tew[0] && x.theta_pmp[0] < x.theta_cc[0] && x.theta_pmp[1] < x.theta_cc[1], k);
  });
});

test("A16 classe textural sem erro de arredondamento em toda composição em g/kg inteiros", () => {
  // a regra em números inteiros não arredonda; o app recebe g/kg dividido por 10
  function exata(a, s, c) {
    if (2 * s + 3 * c < 300) return "Sand";
    if (s + 2 * c < 300) return "Loamy sand";
    if (c >= 400) return a > 450 ? "Sandy clay" : s >= 400 ? "Silty clay" : "Clay";
    if (c >= 350 && a > 450) return "Sandy clay";
    if (c >= 270) return a <= 200 ? "Silty clay loam" : a <= 450 ? "Clay loam" : "Sandy clay loam";
    if (c >= 200 && s < 280 && a > 450) return "Sandy clay loam";
    if (s >= 800 && c < 120) return "Silt";
    if (s >= 500) return "Silt loam";
    return c >= 70 && s >= 280 && a <= 520 ? "Loam" : "Sandy loam";
  }
  const erradas = [];
  let n = 0;
  for (let a = 0; a <= 1000; a++) {
    for (let s = 0; s <= 1000 - a; s++) {
      const c = 1000 - a - s;
      n++;
      if (G.classeTextural(a / 10, s / 10, c / 10, TAB).usda !== exata(a, s, c)) erradas.push([a, s, c].join("/"));
    }
  }
  assert.equal(n, 501501);
  assert.deepEqual(erradas, []);
});

test("A17 água disponível do laboratório e da estimativa", () => {
  const lab = G.aguaDisponivel({ areia: 400, silte: 400, argila: 200 }, null);
  assert.deepEqual(lab, { ad: 1.33, faixa: [1.33, 1.33], origem: "laboratorio", textura: { areia: 40, silte: 40, argila: 20 }, aviso: null });
  assert.throws(() => G.aguaDisponivel({ areia: 400, silte: 400, argila: 199 }, null), /somar 1000 g\/kg/);
  const comp = { argila: { min: 15, max: 25, est: 20 }, silte: { min: 35, max: 45, est: 40 }, areia: { min: 30, max: 50, est: 40 } };
  const est = G.aguaDisponivel(null, comp);
  assert.equal(est.origem, "estimativa");
  assert.equal(est.ad, 1.33);
  const cantos = [[15, 35], [15, 45], [25, 35], [25, 45]].map(([c, s]) => Agro.zarcAD(100 - c - s, s, c).ad).concat([1.33]);
  assert.deepEqual(est.faixa, [Math.min.apply(null, cantos), Math.max.apply(null, cantos)]);
  assert.ok(est.faixa[0] < est.faixa[1]);
  const parcial = G.aguaDisponivel({ areia: 400, silte: null, argila: null }, comp);
  assert.deepEqual([parcial.origem, parcial.ad, parcial.faixa], ["estimativa", est.ad, est.faixa]);
  assert.match(parcial.aviso, /incompleta/);
  // a argila medida vale mesmo sozinha: o silte continua o estimado, até onde couber, e a areia é o que falta para 100%
  for (const [argila, silte, siltes] of [[300, 40, [35, 40, 45]], [600, 40, [35, 40, 40]], [700, 30, [30, 30, 30]]]) {
    for (const gran of [{ areia: null, silte: null, argila }, { areia: 100, silte: null, argila }]) {
      const m = G.aguaDisponivel(gran, comp), c = argila / 10, ads = siltes.map((s) => Agro.zarcAD(100 - c - s, s, c).ad);
      assert.deepEqual([m.origem, m.textura, m.ad], ["argila_medida", { areia: 100 - c - silte, silte, argila: c }, ads[1]]);
      assert.deepEqual(m.faixa, [Math.min(...ads), Math.max(...ads)]);
      assert.match(m.aviso, /argila medida/);
    }
  }
  assert.deepEqual(G.aguaDisponivel({ argila: 1000 }, comp).textura, { areia: 0, silte: 0, argila: 100 });
  assert.throws(() => G.aguaDisponivel({ argila: 1200 }, comp), /argila: informe um valor de 0 a 1000/);
  assert.throws(() => G.aguaDisponivel({ silte: -5 }, comp), /silte: informe um valor de 0 a 1000/);
  assert.throws(() => G.aguaDisponivel(null, null), /granulometria/);
  const rasa = { argila: { min: 50, max: 70, est: 60 }, silte: { min: 30, max: 45, est: 35 }, areia: { min: 0, max: 20, est: 5 } };
  const r = G.aguaDisponivel(null, rasa);
  assert.ok(r.faixa[0] <= r.ad && r.ad <= r.faixa[1], "cantos com areia negativa ficam de fora");
});

test("A18 profundidade das raízes pelas fontes oficiais e pelas classes do solo", () => {
  const cana = TAB.culturas["Cana-de-açúcar"], de = (param, codigo, zr) => G.profundidadeRaizes(param, [{ codigo, fonte: "imagem" }], D.classes, zr === undefined ? null : zr, TAB);
  assert.deepEqual(de(cana, "PV"), { zr_irrigacao: 1.0, zr_sequeiro: 1.5, tabela: [1.0, 1.5], origem: "tabela", restricoes: [], fontes: cana.zr });
  const la = G.profundidadeRaizes(cana, [{ codigo: "PV", fonte: "imagem" }, { codigo: "LA", fonte: "mapa do IBGE" }], D.classes, null, TAB);
  assert.equal(la.zr_sequeiro, 1.0);
  assert.deepEqual(la.restricoes, [{ codigo: "LA", fonte: "mapa do IBGE", motivo: "horizontes_coesos" }]);
  const rl = de(cana, "RL");
  assert.deepEqual([rl.zr_irrigacao, rl.zr_sequeiro], [0.5, 0.5]);
  assert.deepEqual(rl.restricoes.map((x) => x.motivo), ["pedregosidade", "raso"]);
  const gx = de(cana, "GX");
  assert.deepEqual(gx.restricoes.map((x) => x.motivo), ["encharcamento", "drenagem ma"]);
  assert.equal(gx.zr_sequeiro, 1.0);
  const inf = de(cana, "RL", 0.8);
  assert.deepEqual([inf.zr_irrigacao, inf.zr_sequeiro, inf.origem], [0.8, 0.8, "informada"]);
  assert.throws(() => G.profundidadeRaizes(cana, [], D.classes, 5, TAB), /Zr/);
  // [irrigação, sequeiro] de cada cultura: a menor das fontes para irrigar; no sequeiro, o zoneamento, a pesquisa ou a maior da FAO
  const esperado = { Soja: [0.6, 0.6], Milho: [0.6, 0.6], Feijão: [0.5, 0.6], "Feijão-caupi": [0.45, 0.45], "Arroz de sequeiro": [0.45, 0.45], "Arroz irrigado": [0.5, 0.5],
    Trigo: [0.6, 0.6], Café: [0.8, 0.8], "Cana-de-açúcar": [1.0, 1.5], Algodão: [0.45, 0.45], Mandioca: [0.5, 0.6], Sorgo: [0.5, 0.5], Citros: [1.0, 1.0], Banana: [0.5, 0.6],
    Caju: [0.6, 1.0], Coco: [0.6, 0.6], Açaí: [0.3, 0.6], Cacau: [0.7, 1.0], Pastagens: [0.5, 1.5], Hortaliças: [0.3, 0.5], "Palma forrageira": [0.3, 0.4] };
  assert.deepEqual(Object.keys(esperado), Object.keys(TAB.culturas));
  Object.entries(esperado).forEach(([k, v]) => {
    const r = de(TAB.culturas[k], "LVA"), z = TAB.culturas[k].zr;
    assert.deepEqual([r.zr_irrigacao, r.zr_sequeiro], v, k);
    [z.zarc, z.pesquisa, z.fao && z.fao[0]].filter((x) => typeof x === "number").forEach((x) => assert.ok(r.zr_irrigacao <= x, k + ": nenhuma fonte é mais rasa"));
    assert.ok(r.zr_irrigacao <= r.zr_sequeiro, k);
    assert.equal(!!z.zarc, !!z.portaria, k + ": a Ze do zoneamento traz a portaria");
    assert.equal(!!z.pesquisa, !!z.fonte && !!TAB.fontes[z.fonte], k + ": a pesquisa traz a fonte");
  });
});

test("A54 cada cultura do app tem a linha das tabelas de 2025 ou está em sem_parametro", () => {
  assert.deepEqual(Object.keys(D.culturas).filter((k) => !TAB.culturas[k]), TAB.sem_parametro);
  Object.entries(TAB.culturas).forEach(([k, c]) => {
    assert.ok(D.culturas[k], k);
    assert.match(c.tabela_kc, /^6\.[1-4]$/, k);
    assert.equal(c.tabela_p, "8." + c.tabela_kc.slice(2), k + ": o p está na tabela do mesmo grupo");
    ["ini", "mid", "end"].forEach((f) => [].concat(c.kc[f]).forEach((x) => assert.ok(x > 0 && x <= 1.3, k + " Kc " + f)));
    [].concat(c.h).forEach((x) => assert.ok(x > 0 && x < 10, k + " h"));
    // o p é um só: o da tabela, a fração da saturação (arroz inundado) ou o limiar na capacidade de campo (arroz de sequeiro)
    assert.equal([typeof c.p === "number", !!c.p_saturacao, !!c.p_limiar_cc].filter(Boolean).length, 1, k + " p");
    const s = c.salinidade;
    if (s) assert.equal(s.limiar === null, s.b === null, k + ": limiar e inclinação vêm juntos");
  });
});

test("A44 a resposta de campo vale sobre a profundidade e a drenagem típicas da classe", () => {
  const cana = TAB.culturas["Cana-de-açúcar"], um = (codigo) => [{ codigo, fonte: "imagem" }];
  const zr = (codigo, campo, z) => G.profundidadeRaizes(cana, um(codigo), D.classes, z === undefined ? null : z, TAB, campo);
  const motivos = (r) => r.restricoes.map((x) => [x.codigo, x.fonte, x.motivo]);
  // rocha até 50 cm vista no campo limita a raiz mesmo em classe profunda
  const raso = zr("LV", { profundidade: "ate_50", drenagem: null });
  assert.deepEqual([raso.zr_irrigacao, raso.zr_sequeiro], [0.5, 0.5]);
  assert.deepEqual(motivos(raso), [[null, "campo", "raso"]]);
  // rocha entre 50 e 100 cm: a raiz vai no máximo até 1 m; não é motivo para baixar à mínima da tabela
  const medio = zr("LV", { profundidade: "50_a_100", drenagem: "" });
  assert.deepEqual([medio.zr_irrigacao, medio.zr_sequeiro], [1, 1]);
  assert.deepEqual(motivos(medio), [[null, "campo", "pouco profundo"]]);
  const funda = Object.assign({}, cana, { zr: { fao: [1.2, 1.8] } });
  const f = G.profundidadeRaizes(funda, um("LV"), D.classes, null, TAB, { profundidade: "50_a_100" });
  assert.deepEqual([f.zr_irrigacao, f.zr_sequeiro], [1, 1], "a zona da irrigação também não passa da rocha");
  // mais de 1 m até a rocha: o "raso" típico do Neossolo Litólico não vale neste ponto
  const fundo = zr("RL", { profundidade: "mais_de_100", drenagem: "boa" });
  assert.deepEqual([fundo.zr_irrigacao, fundo.zr_sequeiro], [1, 1]);
  assert.deepEqual(motivos(fundo), [["RL", "imagem", "pedregosidade"]]);
  // drenagem respondida substitui a da classe e o encharcamento típico dela
  assert.deepEqual(motivos(zr("GX", { drenagem: "boa" })), []);
  assert.deepEqual(motivos(zr("LV", { drenagem: "ma" })), [[null, "campo", "drenagem ma"]]);
  assert.deepEqual(motivos(zr("GX", { drenagem: "imperfeita" })), [["GX", "imagem", "encharcamento"], [null, "campo", "drenagem imperfeita"]]);
  // a Zr digitada continua valendo sobre tudo
  assert.equal(zr("LV", { profundidade: "ate_50" }, 0.8).zr_irrigacao, 0.8);
  // sem resposta, nada muda
  assert.deepEqual(zr("GX", { profundidade: null, drenagem: null }), zr("GX", undefined));
  assert.throws(() => zr("LV", { profundidade: "fundo" }), /profundidade/);
  assert.throws(() => zr("LV", { drenagem: "ruim" }), /drenagem/);
  // os alertas seguem as mesmas respostas
  const temas = (codigo, campo) => G.cruzamentos({ cultura: "Milho", bioma: "Cerrado", classes: um(codigo), relevo: null, campo },
    { agua: TAB, solos: D.classes, culturas: D.culturas }).map((a) => a.tema + "|" + a.fonte);
  assert.deepEqual(temas("LV", { profundidade: "ate_50", drenagem: "ma" }), ["raso|resposta de campo", "drenagem|resposta de campo, drenagem ma"]);
  assert.deepEqual(temas("GX", { drenagem: "moderada" }), []);
  assert.deepEqual(temas("RL", { profundidade: "50_a_100" }), ["pedregosidade|classe RL (imagem)"]);
  // e o resultado inteiro: metade da raiz, metade da água disponível
  const base = entrada({ classes: um("LV"), cultura: "Cana-de-açúcar" }), a = G.avaliar(base, TABELAS), b = G.avaliar(Object.assign({}, base, { campo: { profundidade: "ate_50" } }), TABELAS);
  perto(b.irrigacao_zona.taw, a.irrigacao_zona.taw / 2, 1e-9);
  assert.deepEqual(b.entrada.campo, { profundidade: "ate_50" });
  assert.equal(G.avaliar(Object.assign({}, base, { campo: { drenagem: "x" } }), TABELAS).situacao, "entrada_invalida");
});

test("A19 fração p ajustada à ETc e à textura", () => {
  perto(G.fracaoP(0.55, 1, 8), 0.43, 1e-12);
  perto(G.fracaoP(0.55, 0.95, 5), 0.5225, 1e-12);
  assert.equal(G.fracaoP(0.65, 1.05, 1), 0.8);
  assert.equal(G.fracaoP(0.30, 0.95, 10), 0.1);
  // Exemplo 8.1 da edição de 2025: TAW e RAW, em mm, de cebola, tomate e milho em areia franca, franco-siltosa e argilossiltosa
  [[0.4, 0.30, [[36, 11], [68, 20], [48, 14]]], [0.8, 0.40, [[72, 29], [136, 54], [96, 38]]], [1.0, 0.50, [[90, 45], [170, 85], [120, 60]]]].forEach(([zr, p, v]) => {
    [90, 170, 120].forEach((ad, i) => {
      assert.equal(Math.round(ad * zr), v[i][0]);
      assert.equal(Math.round(G.fracaoP(p, 1, 5) * ad * zr), v[i][1]);
    });
  });
});

test("A55 arroz de sequeiro: a irrigação começa em 90% da capacidade de campo", () => {
  const r = G.avaliar(entrada({ cultura: "Arroz de sequeiro" }), TABELAS), z = r.irrigacao_zona;
  // solo franco da tabela: θcc 0,25 e θpmp 0,12 nos pontos médios; p = 0,1 × 0,25 ÷ (0,25 − 0,12)
  const p = 0.1 * 0.25 / 0.13;
  perto(z.p_fixo, p, 1e-12);
  assert.equal(z.p_tab, null);
  perto(z.decisao.p_ref, p, 1e-12);
  perto(z.decisao.raw_ref, p * z.taw, 1e-9);
  z.dias.filter((d) => d.p !== null).forEach((d) => perto(d.p, p, 1e-12, d.data));
  r.plano.meses.filter((m) => m.lamina !== null).forEach((m) => perto(m.lamina, p * z.taw, 1e-9, "mês " + m.mes));
  // no mesmo solo, a água no limiar é 90% da capacidade de campo
  perto(0.25 - p * (0.25 - 0.12), 0.9 * 0.25, 1e-12);
  assert.equal(G.avaliar(entrada(), TABELAS).irrigacao_zona.p_fixo, null, "nas outras culturas o p segue a ETc");
});

// ------------------------------------------------------------------ Parte C: clima e cultura --
test("A20 Kc da fase: exemplos do FAO-56, limites e fases", () => {
  const milho = { kc: { ini: 0.3, mid: 1.2, end: [0.35, 0.6] }, h: 2 };
  assert.equal(G.kcFase(milho, "intermediaria", 4.6, 44).kc.toFixed(2), "1.30", "Mocha");
  assert.equal(G.kcFase(milho, "intermediaria", 1.3, 75).kc.toFixed(2), "1.07", "Taipei");
  assert.equal(G.kcFase({ kc: { ini: 0.4, mid: 1.15, end: 0.35 }, h: 0.4 }, "intermediaria", 2.2, 30).kc.toFixed(2), "1.19", "Kimberly");
  perto(G.kcFase(milho, "intermediaria", 10, 44).kc, G.kcFase(milho, "intermediaria", 6, 44).kc, 1e-15, "u2 limitado a 6");
  perto(G.kcFase(milho, "intermediaria", 0.2, 44).kc, G.kcFase(milho, "intermediaria", 1, 44).kc, 1e-15, "u2 limitado a 1");
  perto(G.kcFase(milho, "intermediaria", 3, 5).kc, G.kcFase(milho, "intermediaria", 3, 20).kc, 1e-15, "RHmin limitada a 20");
  perto(G.kcFase(milho, "intermediaria", 3, 95).kc, G.kcFase(milho, "intermediaria", 3, 80).kc, 1e-15, "RHmin limitada a 80");
  const baixa = G.kcFase({ kc: { ini: 0.4, mid: 0.9, end: 0.8 }, h: 0.1 }, "intermediaria", 5, 20);
  assert.equal(baixa.kc, 0.9);
  assert.equal(baixa.ajustado, false);
  const ini = G.kcFase(milho, "inicial", 5, 20);
  assert.equal(ini.kc, 0.3);
  assert.equal(ini.ajustado, false);
  const fim = G.kcFase(milho, "final", 4.6, 44);
  perto(fim.kc_tab, 0.475, 1e-12);
  assert.equal(fim.ajustado, true);
  perto(fim.kc, 0.475 + (0.04 * 2.6 - 0.004 * -1) * Math.pow(2 / 3, 0.3), 1e-12);
  const feijaoFim = G.kcFase({ kc: { ini: 0.4, mid: 1.15, end: 0.35 }, h: 0.4 }, "final", 4.6, 44);
  assert.equal(feijaoFim.kc, 0.35);
  assert.equal(feijaoFim.ajustado, false);
  const semClima = G.kcFase(milho, "intermediaria", null, null);
  assert.equal(semClima.kc, 1.2);
  assert.equal(semClima.ajustado, false);
  perto(G.kcFase(TAB.culturas["Feijão-caupi"], "final", 2, 45).kc_tab, 0.475, 1e-12, "ponto médio da faixa");
  assert.throws(() => G.kcFase(milho, "colheita", 2, 45), /fase/);
  perto(G.urMinima(30, 15), 100 * 0.6108 * Math.exp(17.27 * 15 / 252.3) / (0.6108 * Math.exp(17.27 * 30 / 267.3)), 1e-12);
  assert.equal(G.urMinima(20, 22), 100);
});

test("A21 e A60 ET0 diária da fixture igual ao oráculo, com a correção e sem ela", () => {
  const s = G.lerPowerDiario(DIARIO_RESP), e = G.et0Diaria(s, AJUSTE), r = e.resumo;
  assert.equal(e.dias.length, 120);
  assert.equal(r.dias, 120);
  assert.equal(r.com_et0, OR.et0.com_et0);
  assert.equal(r.dias_corrigidos, OR.et0.com_et0);
  assert.deepEqual(r.lacunas, OR.et0.lacunas);
  relativo(r.et0_total, OR.et0.total, 1e-12, "ET0 total");
  relativo(r.et0_media, OR.et0.media, 1e-12, "ET0 média");
  relativo(r.et0_max, OR.et0.maxima, 1e-12, "ET0 máxima");
  relativo(r.frac_rad_media, OR.et0.frac_rad_media, 1e-12, "fração radiativa");
  relativo(r.rs_rso_media, OR.et0.rs_rso_media, 1e-12, "Rs/Rso");
  relativo(r.u2_media, OR.et0.u2_media, 1e-12, "u2");
  relativo(r.rhmin_media, OR.et0.rhmin_media, 1e-12, "RHmin");
  relativo(r.chuva_total, OR.et0.chuva_total, 1e-12, "chuva");
  relativo(e.dias[0].et0, OR.et0.primeiro, 1e-12, "primeiro dia");
  assert.equal(r.aviso, AJUSTE.aviso);
  // o dia guarda a ET0 só com a POWER, e o dia sem dado da POWER continua sem ET0, com o vento e a umidade das estações
  relativo(e.dias[0].et0_nasa, OR.et0.nasa.primeiro, 1e-12, "primeiro dia sem correção");
  const furo = e.dias[79], mes = AJUSTE.meses[Number(furo.data.slice(5, 7)) - 1];
  assert.deepEqual([furo.et0, furo.et0_nasa, furo.fator, furo.u2, furo.rhmin], [null, null, mes.fator, mes.u2, mes.rhmin]);
  assert.match(furo.motivo, /ALLSKY_SFC_SW_DWN/);
  [["et0_total", "total"], ["et0_media", "media"], ["et0_max", "maxima"], ["u2_media", "u2_media"], ["rhmin_media", "rhmin_media"]].forEach(([k, o]) =>
    relativo(r.nasa[k], OR.et0.nasa[o], 1e-12, "sem correção: " + k));
  // sem o ajuste, a série é a da POWER
  const cru = G.et0Diaria(s);
  assert.equal(cru.resumo.aviso, Agro.AVISO_POWER);
  assert.equal(cru.resumo.dias_corrigidos, 0);
  relativo(cru.resumo.et0_total, OR.et0.nasa.total, 1e-12, "série crua");
  assert.deepEqual(cru.dias.map((d) => d.et0), e.dias.map((d) => d.et0_nasa));
  ["et0_total", "et0_media", "et0_max", "u2_media", "rhmin_media"].forEach((k) => assert.equal(cru.resumo[k], cru.resumo.nasa[k]));
  // mês sem correção fica com os valores da POWER
  const so = Object.assign({}, AJUSTE, { meses: AJUSTE.meses.map((m) => (m.mes === 9 ? null : m)) }), misto = G.et0Diaria(s, so);
  misto.dias.forEach((d, i) => assert.equal(d.et0, d.data.slice(5, 7) === "09" ? cru.dias[i].et0 : e.dias[i].et0, d.data));
  assert.equal(misto.resumo.dias_corrigidos, OR.et0.com_et0 - e.dias.filter((d) => d.et0 !== null && d.data.slice(5, 7) === "09").length);
  // A61: o Kc da série usa o vento e a umidade das estações
  const k = G.kcFase(TAB.culturas.Milho, "intermediaria", r.u2_media, r.rhmin_media);
  relativo(k.kc, OR.kc, 1e-12, "Kc da série");
});

// ------------------------------------------------------------------ Parte C: balanço --
test("A22 balanço do exemplo do tomate do FAO-56", () => {
  const b = G.balancoIntervalo(dias(10, 0, 6), { taw: 160, kc: 1, p_fixo: 0.4, dr0: [55, 55] });
  const dr = [61.0, 67.0, 72.8, 78.3, 83.4, 88.2, 92.6, 96.9, 100.8, 104.5];
  const ks = [1.00, 1.00, 0.97, 0.91, 0.85, 0.80, 0.75, 0.70, 0.66, 0.62];
  b.dias.forEach((d, i) => {
    assert.equal(d.lo, d.hi);
    assert.equal(d.hi.toFixed(1), dr[i].toFixed(1), "Dr do dia " + (i + 1));
    assert.equal(d.ks[0].toFixed(2), ks[i].toFixed(2), "Ks do dia " + (i + 1));
    assert.equal(d.raw, 64);
  });
});

test("A23 balanço em faixa da fixture igual ao oráculo de força bruta", () => {
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP), AJUSTE);
  const ds = e.dias.map((d) => ({ data: d.data, chuva: d.chuva, et0: d.et0 }));
  const op = { kc: OR.kc, p_tab: 0.5, fator: 1, convergencia: 0.05 };
  [["funda", OR.caso.taw_funda], ["irrigacao", OR.caso.taw_irr]].forEach(([zona, taw]) => {
    const b = G.balancoIntervalo(ds, Object.assign({ taw }, op));
    b.dias.forEach((d, i) => {
      perto(d.lo, OR[zona].dias[i][0], 0.02, zona + " lo " + d.data);
      perto(d.hi, OR[zona].dias[i][1], 0.02, zona + " hi " + d.data);
    });
    assert.equal(b.convergidos, OR[zona].convergidos, zona + " dias convergidos");
    perto(b.final.lo, OR[zona].final[0], 0.02);
    perto(b.final.hi, OR[zona].final[1], 0.02);
  });
  const irr = G.balancoIntervalo(ds, Object.assign({ taw: OR.caso.taw_irr }, op));
  irr.dias.forEach((d, i) => {
    perto(d.eta[0], OR.irrigacao.eta[i][0], 0.02, "ETa mín. " + d.data);
    perto(d.eta[1], OR.irrigacao.eta[i][1], 0.02, "ETa máx. " + d.data);
  });
  assert.ok(irr.final.lo / OR.caso.taw_irr > 0.98, "cerca de 99% da TAW consumida");
  const seq = G.balancoIntervalo(ds, Object.assign({ taw: OR.caso.taw_funda }, op));
  assert.equal(seq.primeiro_convergido, OR.funda.primeiro_convergido);
  assert.deepEqual([seq.dias[0].lo, seq.dias[0].hi].map((x) => x <= OR.caso.taw_funda), [true, true]);
  // a faixa contém o balanço pontual de qualquer estado inicial e de qualquer ET0 nos dias sem ET0
  const emax = e.resumo.et0_max;
  [0, 0.25, 0.5, 0.75, 1].forEach((f) => [0, 0.5, 1].forEach((g) => {
    const taw = OR.caso.taw_funda;
    let D0 = f * taw;
    ds.forEach((d, i) => {
      const e0 = d.et0 === null ? g * emax : d.et0;
      const c = OR.kc * e0, p = G.fracaoP(0.5, 1, c), raw = p * taw;
      const D1 = Math.max(D0 - d.chuva, 0);
      const k = D1 <= raw ? 1 : (taw - D1) / ((1 - p) * taw);
      D0 = Math.min(taw, D1 + c * k);
      assert.ok(D0 >= seq.dias[i].lo - 1e-9 && D0 <= seq.dias[i].hi + 1e-9, "estado " + f + "/" + g + " no dia " + d.data);
    });
  }));
  // chuva desconhecida: a faixa mínima vai a zero; a máxima segue com o Ks (RAW = 50): dia 0 em [45, 64]
  const sem = G.balancoIntervalo(dias(3, (i) => (i === 1 ? null : 0), 5), { taw: 100, kc: 1, p_fixo: 0.5, dr0: [40, 60] });
  perto(sem.dias[0].lo, 45, 1e-12);
  perto(sem.dias[0].hi, 64, 1e-12);
  assert.equal(sem.dias[1].lo, 5);
  perto(sem.dias[1].hi, 64 + 5 * (100 - 64) / 50, 1e-12);
});

test("A24 decisão nas quatro situações", () => {
  const base = dias(10, 0, 5);
  const op = { taw: 100, kc: 1, p_tab: 0.5, fator: 1, dias_referencia: 7 };
  function com(lo, hi, ds) { return { dias: (ds || base).map((d) => Object.assign({}, d, { lo, hi })), final: { lo, hi } }; }
  const irr = G.decisao(com(60, 70), op);
  assert.equal(irr.acao, "irrigar");
  assert.deepEqual(irr.lamina, [60, 70]);
  perto(irr.raw_ref, 50, 1e-12);
  const ag = G.decisao(com(20, 30), op);
  assert.equal(ag.acao, "aguardar");
  assert.deepEqual(ag.dias, [4, 6]);
  assert.equal(G.decisao(com(40, 60), op).acao, "medir");
  const lac = base.map((d, i) => Object.assign({}, d, { et0: i >= 3 ? null : 5 }));
  assert.equal(G.decisao(com(60, 70, lac), op).acao, "indeterminada");
  const borda = G.decisao(com(50, 55), op);
  assert.equal(borda.acao, "irrigar", "Dr mín. igual à RAW já irriga");
});

test("A25 manejo irrigado na fixture igual ao oráculo", () => {
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP), AJUSTE);
  const ds = e.dias.map((d) => ({ data: d.data, chuva: d.chuva, et0: d.et0 }));
  const m = G.balancoIrrigado(ds, { taw: OR.caso.taw_irr, kc: OR.kc, p_tab: 0.5, fator: 1, trecho_minimo: 7 });
  assert.equal(m.situacao, "ok");
  assert.equal(m.inicio, OR.manejo.inicio);
  assert.equal(m.fim, OR.manejo.fim);
  assert.equal(m.dias, OR.manejo.dias);
  assert.equal(m.n, OR.manejo.n);
  m.eventos.forEach((ev, i) => {
    assert.equal(ev.data, OR.manejo.eventos[i].data);
    relativo(ev.lamina, OR.manejo.eventos[i].lamina, 1e-12);
  });
  ["total_liquido", "total_etc", "total_eta", "total_chuva", "percolacao", "lamina_media", "intervalo_medio"].forEach((k) => relativo(m[k], OR.manejo[k], 1e-12, k));
  const chuvoso = G.balancoIrrigado(dias(20, (i) => (i === 10 ? 80 : 0), 6), { taw: 100, kc: 1, p_tab: 0.5, fator: 1, trecho_minimo: 7 });
  assert.ok(chuvoso.percolacao > 0, "só a chuva gera percolação");
  // a conta da água fecha com a água que falta no fim (teorema conta_da_agua_fecha, em provas/)
  [m, chuvoso].forEach((x) => perto(x.total_chuva + x.total_liquido + x.falta_final, x.total_eta + x.percolacao, 1e-9));
  const seco = G.balancoIrrigado(dias(20, 0, 6), { taw: 100, kc: 1, p_tab: 0.5, fator: 1, trecho_minimo: 7 });
  assert.equal(seco.percolacao, 0, "a irrigação repõe só a depleção");
  assert.equal(G.balancoIrrigado(dias(6, 0, 6), { taw: 100, kc: 1, p_tab: 0.5, fator: 1, trecho_minimo: 7 }).situacao, "sem_trecho");
});

test("A26 evaporação do solo exposto: Exemplo 7.3 (35 na edição de 1998) e fixture", () => {
  const ev = G.evaporacaoIntervalo(dias(10, 0, 4.5), { tew: 20, rew: 9, kcb: 0.15, kc_max: 1.2, few: 1, de0: [0, 0] });
  const de = [4.73, 9.45, 13.98, 16.57, 18.04, 18.88, 19.36, 19.64, 19.79, 19.88];
  ev.dias.forEach((d, i) => {
    assert.equal(d.lo, d.hi);
    assert.equal(d.hi.toFixed(2), de[i].toFixed(2), "De do dia " + (i + 1));
  });
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP), AJUSTE);
  const ds = e.dias.map((d) => ({ data: d.data, chuva: d.chuva, et0: d.et0 }));
  const f = G.evaporacaoIntervalo(ds, { tew: OR.caso.tew, rew: OR.caso.rew, kcb: 0.15, kc_max: 1.2, few: 1, convergencia: 0.05 });
  f.dias.forEach((d, i) => {
    perto(d.lo, OR.evaporacao.dias[i][0], 0.01, "De mín. " + d.data);
    perto(d.hi, OR.evaporacao.dias[i][1], 0.01, "De máx. " + d.data);
  });
  perto(f.total[0], OR.evaporacao.total[0], 0.05);
  perto(f.total[1], OR.evaporacao.total[1], 0.05);
  perto(f.ultimos7[0], OR.evaporacao.ultimos7[0], 0.01);
  perto(f.ultimos7[1], OR.evaporacao.ultimos7[1], 0.01);
});

/* Balanço da superfície de um ponto: um par REW e TEW, uma umidade inicial e uma escolha para os dias sem dado. */
function evaporado(ds, tew, rew, de, chuvaSem, et0Sem) {
  const e = [];
  ds.forEach((d) => {
    const p = d.chuva === null ? chuvaSem : d.chuva, et0 = d.et0 === null ? et0Sem : d.et0;
    de = Math.max(0, de - p);
    const kr = de <= rew ? 1 : (tew - de) / (tew - rew), x = Math.min(tew - de, Math.min(kr * 1.05, 1.2) * et0);
    de += x;
    e.push(x);
  });
  const soma = (v) => v.reduce((a, b) => a + b, 0);
  return [soma(e), soma(e.slice(-7))];
}

test("A56 a faixa da evaporação contém todo par REW e TEW da textura, toda umidade inicial e todo valor nos dias sem dado", () => {
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP), AJUSTE), emax = e.resumo.et0_max;
  const seca = e.dias.map((d) => ({ data: d.data, chuva: d.chuva, et0: d.et0 }));
  const chuvosa = seca.map((d, i) => ({ data: d.data, chuva: i % 17 === 5 ? null : i % 9 === 0 ? 4 + (7 * i) % 23 : 0, et0: i % 23 === 7 ? null : 3 + (5 * i) % 4 }));
  const op = { kcb: 0.15, kc_max: 1.2, few: 1 }, grade = (f, n) => Array.from({ length: n }, (_, i) => f[0] + (f[1] - f[0]) * i / (n - 1));
  let casos = 0;
  Object.entries(TAB.retencao).forEach(([linha, x]) => [seca, chuvosa].forEach((serie, k) => {
    const maior = k ? 6 : emax, r = G.evaporacaoFaixa(serie, Object.assign({ tew: x.tew, rew: x.rew }, op));
    const achado = [[Infinity, -Infinity], [Infinity, -Infinity]];
    grade(x.tew, 5).forEach((tew) => grade(x.rew, 5).filter((rew) => rew < tew).forEach((rew) => [0, 0.5, 1].forEach((f) => {
      [[0, 0], [0, maior], [200, 0], [200, maior], [6, maior / 2]].forEach(([p, et0]) => {
        casos++;
        evaporado(serie, tew, rew, f * tew, p, et0).forEach((v, q) => { achado[q] = [Math.min(achado[q][0], v), Math.max(achado[q][1], v)]; });
      });
    })));
    [r.total, r.ultimos7].forEach((v, q) => {
      assert.ok(v[0] <= achado[q][0] + 1e-9 && v[1] >= achado[q][1] - 1e-9, linha + ", série " + k + ": " + v + " não contém " + achado[q]);
      assert.ok(v[0] >= 0 && v[0] <= v[1]);
    });
    perto(r.total[1], achado[0][1], 1e-9, linha + ": o máximo do total é alcançado");
    // sem chuva que encha a camada, o mínimo é o de um solo que começou seco: toda a chuva evapora
    if (!k) perto(r.total[0], achado[0][0], 0.35, linha + ": mínimo na série seca");
  }));
  assert.ok(casos > 7000, "casos conferidos: " + casos);
  // com um par só e a umidade inicial livre, a faixa contém a de evaporacaoIntervalo
  const um = G.evaporacaoFaixa(seca, Object.assign({ tew: [19, 19], rew: [9, 9] }, op)), banda = G.evaporacaoIntervalo(seca, Object.assign({ tew: 19, rew: 9 }, op));
  assert.ok(um.total[0] <= OR.evaporacao.total[0] + 0.05 && um.total[1] >= OR.evaporacao.total[1] - 0.05);
  assert.ok(um.total[1] <= banda.total[1] + 1e-9, "a soma dos máximos de cada dia passa do máximo do total");
  [{ tew: [6, 12], rew: [12, 13] }, { tew: [0, 5], rew: [0, 1] }, { tew: 19, rew: 9 }, { tew: [6, 5], rew: [1, 2] }, { tew: [6, 12], rew: [-1, 2] }].forEach((x) => {
    assert.throws(() => G.evaporacaoFaixa(seca, Object.assign({}, op, x)), /TEW e REW/, JSON.stringify(x));
  });
  assert.throws(() => G.evaporacaoFaixa(dias(5, 0, null), Object.assign({ tew: [6, 12], rew: [2, 7] }, op)), /ET0/);
});

test("A26 toda classe textural tem a evaporação do solo exposto", () => {
  const casos = { "Franco-argiloarenosa": [530, 270, 200], "Franco-argilosa": [300, 400, 300], Argiloarenosa: [460, 140, 400], Areia: [900, 60, 40], Argila: [300, 200, 500] };
  Object.entries(casos).forEach(([nome, [areia, silte, argila]]) => {
    const r = G.avaliar(entrada({ granulometria: { areia, silte, argila } }), TABELAS), v = r.evaporacao, x = r.textura.retencao;
    assert.equal(r.textura.sbcs, nome);
    assert.deepEqual([v.situacao, v.linha, v.calculada, v.tew, v.rew], ["ok", x.linha, x.calculada, x.tew, x.rew]);
    assert.deepEqual([v.tew_medio, v.rew_medio], [(x.tew[0] + x.tew[1]) / 2, (x.rew[0] + x.rew[1]) / 2]);
    const f = G.evaporacaoFaixa(r.et0.serie, { tew: x.tew, rew: x.rew, kcb: 0.15, kc_max: 1.2, few: 1 });
    assert.deepEqual([v.total, v.ultimos7], [f.total, f.ultimos7]);
    assert.ok(v.total[1] <= 1.05 * r.et0.et0_total + 1.05 * 3 * r.et0.et0_max, "a energia limita a evaporação");
    assert.equal(r.concordancia.superficie.calculada, true, nome);
  });
});

// ------------------------------------------------------------------ Parte C: reanálise --
test("A27 emenda entre MERRA-2 e GEOS-IT", () => {
  const s = G.lerPowerDiario(DIARIO_RESP);
  const em = G.emenda(s, TAB.constantes);
  assert.equal(em.tipo, "emenda");
  assert.equal(em.data, OR.emenda.data);
  assert.equal(em.indice, OR.emenda.indice);
  perto(em.delta, OR.emenda.delta, 1e-12);
  const tr = G.trechos(s, em);
  assert.deepEqual(tr.map((t) => [t.rotulo, t.inicio, t.fim]), [["MERRA-2", "2026-08-18", "2026-11-30"], ["GEOS-IT", "2026-12-01", "2026-12-15"]]);
  const so = copia(s);
  so.fontes_dados = ["MERRA2", "SYN1DEG", "POWER"];
  assert.equal(G.emenda(so, TAB.constantes).tipo, "unico");
  assert.deepEqual(G.trechos(so, G.emenda(so, TAB.constantes)).map((t) => t.rotulo), ["MERRA-2"]);
  const plano = copia(s);
  plano.valores.GWETROOT = plano.valores.GWETROOT.map(() => 0.4);
  plano.valores.GWETPROF = plano.valores.GWETPROF.map(() => 0.4);
  const ind = G.emenda(plano, TAB.constantes);
  assert.equal(ind.tipo, "indeterminado");
  assert.deepEqual(G.trechos(plano, ind), []);
});

test("A28 concordância dentro de um só trecho", () => {
  const r = G.avaliar(entrada(), TABELAS);
  const c = r.concordancia;
  assert.equal(c.raiz.calculada, true);
  relativo(c.raiz.rho, OR.concordancia.raiz.rho, 1e-9, "ρ raízes");
  assert.equal(c.raiz.n, OR.concordancia.raiz.n);
  assert.equal(c.raiz.trecho.rotulo, "MERRA-2");
  assert.equal(c.raiz.nota, "concordância, não validação");
  assert.equal(c.raiz.p, undefined, "sem valor-p");
  relativo(c.superficie.rho, OR.concordancia.superficie.rho, 1e-9, "ρ superfície");
  assert.equal(c.superficie.n, OR.concordancia.superficie.n);
  const poucos = G.concordancia([0.1, 0.2, 0.3], [0.3, 0.2, 0.1], [true, true, true], [{ rotulo: "MERRA-2", inicio: "a", fim: "b", i0: 0, i1: 2 }], 10);
  assert.equal(poucos.calculada, false);
  assert.match(poucos.motivo, /10 pares/);
  const ev = r.reanalise.evland;
  assert.equal(ev.length, 2);
  ev.forEach((t, i) => {
    assert.equal(t.inicio, OR.evland[i].inicio);
    assert.equal(t.dias, OR.evland[i].dias);
    relativo(t.total, OR.evland[i].total, 1e-12);
    assert.equal(t.comparacao.dias, OR.evland[i].comparacao.dias);
    relativo(t.comparacao.evland, OR.evland[i].comparacao.evland, 1e-12);
    perto(t.comparacao.eta_seq[0], OR.evland[i].comparacao.eta_seq[0], 0.05);
    perto(t.comparacao.eta_seq[1], OR.evland[i].comparacao.eta_seq[1], 0.05);
  });
  const gw = r.reanalise.gwet.GWETROOT;
  const s = G.lerPowerDiario(DIARIO_RESP);
  assert.equal(gw.ultimo, s.valores.GWETROOT[119]);
  perto(gw.media7, s.valores.GWETROOT.slice(113).reduce((a, b) => a + b, 0) / 7, 1e-12);
});

// ------------------------------------------------------------------ Parte C: plano, clima e salinidade --
test("A29 plano mensal com a chuva de ano seco", () => {
  perto(G.percentilSeco([10, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25], 0.2), 5.2, 1e-12);
  assert.equal(G.percentilSeco([3, 1, 2], 0.2), 1);
  const r = G.avaliar(entrada(), TABELAS);
  const p = r.plano;
  assert.equal(p.mes_critico, OR.plano.mes_critico);
  assert.deepEqual(p.meses_lixiviacao, OR.plano.meses_lixiviacao);
  relativo(p.total_liquido, OR.plano.total_liquido, 1e-12);
  p.meses.forEach((m, i) => {
    const o = OR.plano.meses[i];
    ["kc", "u2", "rhmin", "et0_mm", "etc_mm", "chuva_normal", "p80", "necessidade"].forEach((k) => relativo(m[k], o[k], 1e-12, k + " mês " + m.mes));
    if (o.lamina === null) { assert.equal(m.lamina, null); assert.equal(m.intervalo, null); } else {
      relativo(m.lamina, o.lamina, 1e-12);
      relativo(m.intervalo, o.intervalo, 1e-12);
    }
    assert.equal(m.lixiviacao_natural, o.lixiviacao_natural);
  });
  const gotas = p.brutos.find((b) => b.id === "gotejamento");
  relativo(gotas.total_bruto, OR.plano.total_liquido / 0.95, 1e-12);
  relativo(gotas.m3_ha, OR.plano.total_liquido / 0.95 * 10, 1e-12);
  assert.equal(p.brutos.length, 12);
  // A61: no mês sem correção, o vento e a umidade são os da POWER
  const n = G.lerNormais(MENSAL_RESP), op = { taw: 80, p_tab: 0.5, fator: 1, lr: 0, sistema: null, TAB, percentil: 0.2, m3_por_mm_ha: 10 };
  const so = Object.assign({}, AJUSTE, { meses: AJUSTE.meses.map((m) => (m.mes === 9 ? null : m)) });
  const cru = G.planoMensal(n, TAB.culturas.Milho, "intermediaria", op).meses, misto = G.planoMensal(n, TAB.culturas.Milho, "intermediaria", Object.assign({ ajuste: so }, op)).meses;
  misto.forEach((m, i) => ["kc", "u2", "rhmin", "et0_mm"].forEach((k) => (m.mes === 9 ? assert.equal(m[k], cru[i][k]) : relativo(m[k], OR.plano.meses[i][k], 1e-12, k))));
  assert.equal(cru[8].u2, n.meses[8].u2);
  relativo(cru[8].rhmin, G.urMinima(n.meses[8].tmax, n.meses[8].tdew), 1e-12);
});

test("A30 contexto climático: Semiárido oficial e indicadores", () => {
  const n = G.lerNormais(MENSAL_RESP);
  const com = G.contextoClima(n, 2304103, D.bases_agro, TAB, AJUSTE);
  assert.equal(com.oficial.semiarido, OR.semiarido_crateus);
  assert.ok(com.oficial.fontes.length > 0);
  relativo(com.chuva_anual, OR.plano.chuva_anual, 1e-12);
  relativo(com.et0_anual, OR.plano.et0_anual, 1e-12);
  relativo(com.razao, OR.plano.chuva_anual / OR.plano.et0_anual, 1e-12);
  relativo(com.et0_nasa_anual, OR.plano.et0_nasa_anual, 1e-12);
  assert.deepEqual(com.meses, Agro.et0Mensal(n, AJUSTE).meses, "A62: a mesma conta da aba Crédito rural");
  assert.equal(com.rotulo_razao, "Penman-Monteith; não é o índice de Thornthwaite");
  assert.equal(com.indicador_800, OR.plano.chuva_anual <= 800);
  assert.equal(com.hipotese_fao29, true);
  const sem = G.contextoClima(n, null, D.bases_agro, TAB);
  assert.equal(sem.oficial, null);
  assert.equal(sem.hipotese_fao29, sem.indicador_800);
  const umido = G.contextoClima(n, 3550308, D.bases_agro, TAB);
  assert.equal(umido.oficial.semiarido, false);
  assert.equal(umido.hipotese_fao29, false);
  assert.equal(umido.nota, TAB.textos.salinidade.clima_umido);
});

test("A31 classes da água pela FAO-29 nas fronteiras", () => {
  const c = (ecw) => G.classesAgua({ ecw, ras: null }, TAB).salinidade;
  assert.deepEqual([c(0.69), c(0.7), c(3.0), c(3.01)], ["nenhuma", "leve a moderada", "leve a moderada", "severa"]);
  const inf = (ras, ecw) => G.classesAgua({ ecw, ras }, TAB).infiltracao;
  assert.equal(inf(2.99, 0.71), "nenhuma");
  assert.equal(inf(2.99, 0.7), "leve a moderada");
  assert.equal(inf(2.99, 0.19), "severa");
  assert.equal(inf(3, 0.71), "leve a moderada", "RAS 3 já é da linha de 3 a 6");
  assert.equal(inf(6, 1.2), "leve a moderada");
  assert.equal(inf(11.99, 2.0), "nenhuma");
  assert.equal(inf(12, 2.0), "leve a moderada", "RAS 12 já é da linha de 12 a 20");
  assert.equal(inf(20, 2.9), "leve a moderada");
  assert.equal(inf(40, 5.1), "nenhuma", "RAS 40 fica na última linha");
  assert.equal(inf(40, 2.8), "severa");
  assert.equal(inf(40.01, 6), "fora da tabela");
  assert.equal(inf(10, null), null);
  const na = (ras) => G.classesAgua({ ecw: null, ras }, TAB).sodio_raizes;
  assert.deepEqual([na(2.99), na(3), na(9), na(9.01)], ["nenhuma", "leve a moderada", "leve a moderada", "severa"]);
  assert.throws(() => G.classesAgua({ ecw: -1, ras: null }, TAB), /CE da água/);
});

test("A32 lixiviação do milho (FAO-29) e caracteres do SiBCS", () => {
  const s = G.salinidade({ ecw: 1.2, ras: null, cees: null, pst: null }, TAB.culturas.Milho, null, TAB, null);
  perto(s.lixiviacao.alvo, OR.salinidade_milho.alvo, 1e-12);
  perto(s.lixiviacao.lr, OR.salinidade_milho.lr, 1e-12);
  perto(800 / (1 - s.lixiviacao.lr), OR.salinidade_milho.aw_800, 1e-9);
  assert.ok(Math.abs(800 / (1 - s.lixiviacao.lr) - 890) < 10, "cerca de 890 mm");
  assert.equal(s.lixiviacao.viavel, true);
  perto(s.ece.esperada, 1.8, 1e-12);
  assert.equal(s.ece.origem, "esperada");
  perto(s.rendimento, 100 - 12 * (1.8 - 1.7), 1e-12);
  const alta = G.salinidade({ ecw: 2, ras: null, cees: null, pst: null }, TAB.culturas.Milho, null, TAB, null);
  assert.equal(alta.lixiviacao.alvo, 1.7, "com ECw acima de 1,5 a ECe alvo é a do limiar");
  const inv = G.salinidade({ ecw: 6, ras: null, cees: null, pst: null }, TAB.culturas.Feijão, null, TAB, null);
  assert.equal(inv.lixiviacao.viavel, false);
  assert.equal(inv.lixiviacao.texto, TAB.textos.salinidade.inviavel);
  assert.equal(inv.rendimento, 0);
  const so = (cees, pst) => G.salinidade({ ecw: null, ras: null, cees, pst }, TAB.culturas.Milho, null, TAB, null).solo;
  assert.deepEqual([so(3.99, null).salinidade, so(4, null).salinidade, so(6.99, null).salinidade, so(7, null).salinidade],
    ["não salino", "salino", "salino", "sálico"]);
  assert.deepEqual([so(null, 5.99).sodicidade, so(null, 6).sodicidade, so(null, 14.99).sodicidade, so(null, 15).sodicidade],
    ["não sódico", "solódico", "solódico", "sódico"]);
  const medida = G.salinidade({ ecw: 1.2, ras: null, cees: 3, pst: null }, TAB.culturas.Milho, null, TAB, null);
  assert.equal(medida.ece.usada, 3);
  assert.equal(medida.ece.origem, "medida");
  const vazio = G.salinidade({ ecw: null, ras: null, cees: null, pst: null }, TAB.culturas.Milho, null, TAB, null);
  assert.deepEqual(vazio.medir, ["CE da água a 25 °C (dS/m)", "RAS da água", "CE do extrato de saturação do solo (dS/m)", "PST do solo (%)"]);
  assert.equal(vazio.lixiviacao, null);
  // só a classe de tolerância (banana) ou nenhuma linha (café): sem rendimento e sem lixiviação
  [["Banana", { linha: "Banana", limiar: null, b: null, classe: "MS", faixa: null }], ["Café", null]].forEach(([k, tol]) => {
    const sem = G.salinidade({ ecw: 1.2, ras: null, cees: null, pst: null }, TAB.culturas[k], null, TAB, null);
    assert.deepEqual([sem.tolerancia, sem.rendimento, sem.lixiviacao, sem.nota_tolerancia], [tol, null, null, TAB.textos.salinidade.sem_tolerancia], k);
  });
  // limiar e inclinação em faixa (laranja): vale o ponto médio, com a faixa ao lado
  const la = G.salinidade({ ecw: 1.4, ras: null, cees: null, pst: null }, TAB.culturas.Citros, null, TAB, null), b = (13.1 + 16) / 2;
  assert.deepEqual(la.tolerancia, { linha: "Orange", limiar: 1.5, b, classe: "S", faixa: { limiar: [1.3, 1.7], b: [13.1, 16] } });
  perto(la.rendimento, 100 - b * (2.1 - 1.5), 1e-9);
  perto(la.lixiviacao.alvo, 1.5 + 10 / b, 1e-12);
  assert.equal(s.tolerancia.faixa, null);
  const asp = G.salinidade({ ecw: 1.2, ras: 4, cees: null, pst: null }, TAB.culturas.Milho, "pivo_central", TAB, 25);
  assert.equal(asp.agua.folhas, TAB.textos.salinidade.folhas_ur_baixa);
  const asp2 = G.salinidade({ ecw: 1.2, ras: 4, cees: null, pst: null }, TAB.culturas.Milho, "pivo_central", TAB, 45);
  assert.equal(asp2.agua.folhas, TAB.textos.salinidade.folhas);
  const got = G.salinidade({ ecw: 1.2, ras: 4, cees: null, pst: null }, TAB.culturas.Milho, "gotejamento", TAB, 25);
  assert.equal(got.agua.folhas, null);
  assert.equal(got.localizada, TAB.textos.salinidade.localizada);
  assert.equal(got.agua.sodio_raizes, "leve a moderada");
  assert.equal(got.agua.nota_sodio, TAB.textos.salinidade.sodio_raizes);
});

test("A33 alertas de cruzamento com o solo, o bioma e o relevo", () => {
  function temas(classes, extra) {
    return G.cruzamentos(Object.assign({ cultura: "Milho", bioma: "Cerrado", classes, relevo: null }, extra || {}),
      { agua: TAB, solos: D.classes, culturas: D.culturas }).map((a) => a.tema);
  }
  assert.deepEqual(temas([{ codigo: "LA", fonte: "imagem" }]), ["horizontes_coesos"]);
  assert.deepEqual(temas([{ codigo: "RL", fonte: "imagem" }]), ["pedregosidade", "raso"]);
  assert.deepEqual(temas([{ codigo: "GX", fonte: "mapa do IBGE" }]), ["encharcamento", "drenagem"]);
  assert.deepEqual(temas([{ codigo: "VX", fonte: "imagem" }]), ["argila_expansiva", "drenagem"]);
  assert.deepEqual(temas([{ codigo: "SX", fonte: "imagem" }]), ["encharcamento", "sodicidade", "drenagem"]);
  assert.deepEqual(temas([{ codigo: "RQ", fonte: "imagem" }]), ["lixiviacao"]);
  assert.deepEqual(temas([{ codigo: "O", fonte: "imagem" }]), ["encharcamento", "subsidencia", "drenagem"]);
  assert.deepEqual(temas([{ codigo: "PV", fonte: "imagem" }], { relevo: "forte ondulado" }), ["relevo"]);
  assert.deepEqual(temas([{ codigo: "PV", fonte: "imagem" }], { relevo: "suave ondulado" }), []);
  assert.deepEqual(temas([{ codigo: "PV", fonte: "imagem" }], { cultura: "Trigo", bioma: "Caatinga" }), ["bioma"]);
  const a = G.cruzamentos({ cultura: "Café", bioma: "Caatinga", classes: [{ codigo: "LA", fonte: "mapa do IBGE" }], relevo: null },
    { agua: TAB, solos: D.classes, culturas: D.culturas });
  assert.equal(a[0].tema, "bioma");
  assert.equal(a[0].texto, TAB.textos.alertas.bioma_B);
  assert.match(a[1].fonte, /LA.*mapa do IBGE/);
  const dois = temas([{ codigo: "LA", fonte: "imagem" }, { codigo: "PA", fonte: "mapa do IBGE" }]);
  assert.deepEqual(dois, ["horizontes_coesos"], "o mesmo alerta não se repete");
});

test("A34 culturas sem parâmetro e arroz irrigado", () => {
  const euc = G.avaliar(entrada({ cultura: "Eucalipto" }), TABELAS);
  assert.equal(euc.situacao, "sem_parametro");
  assert.equal(euc.motivo, TAB.textos.alertas.sem_parametro);
  ["kc", "zr", "sequeiro", "irrigacao_zona", "manejo", "plano", "referencia"].forEach((k) => assert.equal(euc[k], null, k));
  assert.ok(euc.et0.com_et0 > 0);
  assert.ok(euc.evaporacao.total[1] > 0);
  assert.equal(euc.reanalise.evland.length, 2);
  assert.equal(euc.clima.hipotese_fao29 !== undefined, true);
  assert.match(euc.alertas.find((x) => x.tema === "sem_parametro").fonte, /Tabelas 6\.1 a 6\.4/);
  const arroz = G.avaliar(entrada({ cultura: "Arroz irrigado" }), TABELAS);
  assert.equal(arroz.situacao, "ok");
  assert.equal(arroz.sequeiro, null);
  assert.equal(arroz.irrigacao_zona, null);
  assert.equal(arroz.manejo, null);
  assert.ok(arroz.kc.kc > 1);
  assert.ok(arroz.etc.total > 0);
  assert.ok(arroz.alertas.some((x) => x.texto === TAB.textos.alertas.arroz && x.fonte === "FAO-56 (2025), Tabela 8.2, linha “Rice, flooded”"));
  assert.throws(() => G.avaliar(entrada({ cultura: "Uva" }), TABELAS), /cultura/);
  // toda cultura com linha nas tabelas calcula, e o resultado diz de qual linha e para que lavoura
  Object.keys(TAB.culturas).filter((k) => k !== "Arroz irrigado").forEach((k) => {
    const r = G.avaliar(entrada({ cultura: k }), TABELAS), c = TAB.culturas[k];
    assert.equal(r.situacao, "ok", k);
    assert.deepEqual(r.referencia, { linha: c.linha, condicao: c.condicao, tabela_kc: c.tabela_kc, tabela_p: c.tabela_p }, k);
    assert.ok(r.irrigacao_zona.taw > 0 && r.plano.total_liquido > 0, k);
    assert.equal(r.alertas.some((x) => /aproxima/.test(x.tema)), false, k);
  });
});

test("A35 limitações sempre presentes", () => {
  [entrada(), entrada({ cultura: "Eucalipto" }), entrada({ produto: null }), entrada({ cultura: "Arroz irrigado" })].forEach((e) => {
    const r = G.avaliar(e, TABELAS);
    assert.deepEqual(r.limitacoes, TAB.textos.limitacoes, r.situacao);
  });
  assert.equal(TAB.textos.limitacoes.length, 12);
  assert.ok(TAB.textos.limitacoes.some((x) => /estações do INMET/.test(x)) && TAB.textos.limitacoes.some((x) => /pluviômetro/.test(x)));
  assert.ok(!/17%/.test(JSON.stringify(TAB)), "o erro da ET0 vem da tabela das estações, e não de um caso só");
});

test("A36 avaliar de ponta a ponta na fixture", () => {
  const r = G.avaliar(entrada({ municipio_ibge: 2304103, agua: { ecw: 1.2, ras: 4 }, sistema: "gotejamento" }), TABELAS);
  assert.equal(r.situacao, "ok");
  assert.equal(r.motivo, null);
  assert.deepEqual(r.ajuste, AJUSTE);
  relativo(r.et0.et0_media, OR.et0.media, 1e-12);
  relativo(r.clima.et0_anual, OR.plano.et0_anual, 1e-12);
  assert.equal(r.textura.sbcs, "Franca");
  assert.equal(r.ad.ad, OR.caso.ad);
  assert.deepEqual([r.zr.zr_irrigacao, r.zr.zr_sequeiro], [0.6, 0.6]);
  relativo(r.kc.kc, OR.kc, 1e-12);
  relativo(r.irrigacao_zona.taw, OR.caso.taw_irr, 1e-12);
  relativo(r.sequeiro.taw, OR.caso.taw_seq, 1e-12);
  assert.equal(r.irrigacao_zona.decisao.acao, OR.decisao.acao);
  relativo(r.irrigacao_zona.decisao.raw_ref, OR.decisao.raw_ref, 1e-12);
  assert.equal(r.irrigacao_zona.decisao.texto, TAB.textos.decisao.irrigar);
  assert.equal(r.irrigacao_zona.dias.length, 120);
  assert.equal(r.manejo.n, OR.manejo.n);
  const lr = r.salinidade.lixiviacao.lr;
  relativo(r.manejo.total_lr, OR.manejo.total_liquido / (1 - lr), 1e-12);
  const got = r.manejo.sistemas.find((s) => s.id === "gotejamento");
  relativo(got.total_bruto, OR.manejo.total_liquido / (1 - lr) / 0.95, 1e-12);
  assert.equal(r.manejo.sistemas.length, 1, "com o sistema escolhido, só ele");
  assert.equal(r.reanalise.emenda.data, "2026-12-01");
  assert.equal(r.clima.oficial.semiarido, true);
  assert.equal(r.salinidade.agua.salinidade, "leve a moderada");
  assert.ok(Array.isArray(r.auditoria) && r.auditoria.every((x) => x.resultado !== "bloqueio"));
  assert.equal(r.entrada.cultura, "Milho");
  const todos = G.avaliar(entrada(), TABELAS);
  assert.equal(todos.manejo.sistemas.length, 12, "sem sistema, compara todos");
  assert.match(todos.manejo.nota_lr, /lixiviação ficou em zero/);
  // sem estação perto, valem os dados da POWER, e o resultado diz isso; sem a tabela, o cálculo é recusado
  const longe = { ...TABELAS, ajuste: { ...D.ajuste_et0, estacoes: D.ajuste_et0.estacoes.filter((e) => e[2] === "RS") } }, so = G.avaliar(entrada(), longe);
  assert.equal(so.ajuste.situacao, "sem_estacao");
  assert.equal(so.et0.aviso, D.ajuste_et0.textos.sem_estacao);
  relativo(so.et0.et0_media, OR.et0.nasa.media, 1e-12);
  relativo(so.clima.et0_anual, OR.plano.et0_nasa_anual, 1e-12);
  assert.throws(() => G.avaliar(entrada(), { ...TABELAS, ajuste: undefined }), /dados\/ajuste_et0\.json/);
  const bloq = entrada();
  bloq.produto.diario.unidades.PRECTOTCORR = "mm/hour";
  const b = G.avaliar(bloq, TABELAS);
  assert.equal(b.situacao, "bloqueado");
  assert.equal(b.ajuste, null);
  assert.match(b.motivo, /unidade|mm\/hour/);
  const inval = G.avaliar(entrada({ granulometria: { areia: 400, silte: 400, argila: 100 } }), TABELAS);
  assert.equal(inval.situacao, "entrada_invalida");
  assert.match(inval.motivo, /1000 g\/kg/);
  // A51: o dado inválido do cartão é avisado antes de haver consulta, com a mesma mensagem do cálculo
  assert.equal(G.conferirEntrada(entrada({ produto: null }), TABELAS), null);
  for (const x of [{ granulometria: { areia: 400, silte: 400, argila: 100 } }, { fase: "colheita" }, { sistema: "xyz" }, { zr_informada: 5 }, { agua: { ecw: -1, ras: null } },
    { agua: { ecw: 1, ras: -2 } }, { solo_quimica: { cees: null, pst: 120 } }, { cultura: "Eucalipto", zr_informada: 5 }]) {
    assert.equal(G.conferirEntrada(entrada({ produto: null, ...x }), TABELAS), G.avaliar(entrada(x), TABELAS).motivo, JSON.stringify(x));
  }
  const est = G.avaliar(entrada({ granulometria: null, composicao: { argila: { min: 15, max: 25, est: 20 }, silte: { min: 35, max: 45, est: 40 }, areia: { min: 30, max: 50, est: 40 } } }), TABELAS);
  assert.equal(est.ad.origem, "estimativa");
  assert.ok(est.sequeiro.taw_faixa[0] < est.sequeiro.taw_faixa[1]);
});
