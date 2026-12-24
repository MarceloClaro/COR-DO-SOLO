/* Água no solo, evaporação, irrigação e salinidade (web/agua.js, GeoAgua).
 * Especificação: docs/AGUA_SOLO_ESPEC.md (A10 a A36). Oráculos: os exemplos publicados do FAO-56 e da FAO-29 e
 * tests/agua/oraculo.json, gerado por tests/oraculo_agua.py sem importar o módulo (força bruta, SciPy e NumPy). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, WEB } = require("./_iniciar");
const { T, LAT, LON, COLETA, TABELAS, DIARIO_RESP, MENSAL_RESP, fixture, produto, entrada } = require("./_agua");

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
  assert.equal(G.classeTextural(15, 20, 65, TAB).tabela19.linha, "Clay");
  assert.equal(G.classeTextural(53, 27, 20, TAB).tabela19, null);
  assert.equal(G.classeTextural(10, 55, 35, TAB).tabela19.linha, "Silt clay loam");
  assert.deepEqual(G.classeTextural(40, 40, 20, TAB).tabela19, { linha: "Loam", theta_cc: [0.2, 0.3], theta_pmp: [0.07, 0.17], rew: [8, 10], tew: [16, 22] });
  for (let c = 0; c <= 100; c += 2.5) for (let s = 0; s <= 100 - c; s += 2.5) G.classeTextural(100 - c - s, s, c, TAB);
  assert.throws(() => G.classeTextural(40, 40, 21, TAB), /somar 100%/);
  assert.throws(() => G.classeTextural(-1, 81, 20, TAB), /areia/);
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

test("A18 profundidade das raízes pelas classes do solo", () => {
  const milho = TAB.culturas.Milho;
  const pv = G.profundidadeRaizes(milho, [{ codigo: "PV", fonte: "imagem" }], D.classes, null, TAB);
  assert.deepEqual(pv, { zr_irrigacao: 1.0, zr_sequeiro: 1.7, tabela: [1.0, 1.7], origem: "tabela", restricoes: [] });
  const la = G.profundidadeRaizes(milho, [{ codigo: "PV", fonte: "imagem" }, { codigo: "LA", fonte: "mapa do IBGE" }], D.classes, null, TAB);
  assert.equal(la.zr_sequeiro, 1.0);
  assert.deepEqual(la.restricoes, [{ codigo: "LA", fonte: "mapa do IBGE", motivo: "horizontes_coesos" }]);
  const rl = G.profundidadeRaizes(milho, [{ codigo: "RL", fonte: "imagem" }], D.classes, null, TAB);
  assert.equal(rl.zr_irrigacao, 0.5);
  assert.equal(rl.zr_sequeiro, 0.5);
  assert.deepEqual(rl.restricoes.map((x) => x.motivo), ["pedregosidade", "raso"]);
  const gx = G.profundidadeRaizes(milho, [{ codigo: "GX", fonte: "mapa do IBGE" }], D.classes, null, TAB);
  assert.deepEqual(gx.restricoes.map((x) => x.motivo), ["encharcamento", "drenagem ma"]);
  assert.equal(gx.zr_sequeiro, 1.0);
  const inf = G.profundidadeRaizes(milho, [{ codigo: "RL", fonte: "imagem" }], D.classes, 0.8, TAB);
  assert.equal(inf.zr_irrigacao, 0.8);
  assert.equal(inf.zr_sequeiro, 0.8);
  assert.equal(inf.origem, "informada");
  assert.throws(() => G.profundidadeRaizes(milho, [], D.classes, 5, TAB), /Zr/);
  const fe = G.profundidadeRaizes(TAB.culturas.Feijão, [{ codigo: "LVA", fonte: "imagem" }], D.classes, null, TAB);
  assert.deepEqual([fe.zr_irrigacao, fe.zr_sequeiro], [0.6, 0.9]);
});

test("A44 a resposta de campo vale sobre a profundidade e a drenagem típicas da classe", () => {
  const milho = TAB.culturas.Milho, um = (codigo) => [{ codigo, fonte: "imagem" }];
  const zr = (codigo, campo, z) => G.profundidadeRaizes(milho, um(codigo), D.classes, z === undefined ? null : z, TAB, campo);
  const motivos = (r) => r.restricoes.map((x) => [x.codigo, x.fonte, x.motivo]);
  // rocha até 50 cm vista no campo limita a raiz mesmo em classe profunda
  const raso = zr("LV", { profundidade: "ate_50", drenagem: null });
  assert.deepEqual([raso.zr_irrigacao, raso.zr_sequeiro], [0.5, 0.5]);
  assert.deepEqual(motivos(raso), [[null, "campo", "raso"]]);
  // rocha entre 50 e 100 cm: a raiz vai no máximo até 1 m; não é motivo para baixar à mínima da tabela
  const medio = zr("LV", { profundidade: "50_a_100", drenagem: "" });
  assert.deepEqual([medio.zr_irrigacao, medio.zr_sequeiro], [1, 1]);
  assert.deepEqual(motivos(medio), [[null, "campo", "pouco profundo"]]);
  const cana = G.profundidadeRaizes(TAB.culturas["Cana-de-açúcar"], um("LV"), D.classes, null, TAB, { profundidade: "50_a_100" });
  assert.deepEqual([cana.zr_irrigacao, cana.zr_sequeiro], [1, 1], "a mínima da tabela da cana (1,2 m) também não passa da rocha");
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
  const base = entrada({ classes: um("LV") }), a = G.avaliar(base, TABELAS), b = G.avaliar(Object.assign({}, base, { campo: { profundidade: "ate_50" } }), TABELAS);
  perto(b.irrigacao_zona.taw, a.irrigacao_zona.taw / 2, 1e-9);
  assert.deepEqual(b.entrada.campo, { profundidade: "ate_50" });
  assert.equal(G.avaliar(Object.assign({}, base, { campo: { drenagem: "x" } }), TABELAS).situacao, "entrada_invalida");
});

test("A19 fração p ajustada à ETc e à textura", () => {
  perto(G.fracaoP(0.55, 1, 8), 0.43, 1e-12);
  perto(G.fracaoP(0.55, 0.95, 5), 0.5225, 1e-12);
  assert.equal(G.fracaoP(0.65, 1.05, 1), 0.8);
  assert.equal(G.fracaoP(0.30, 0.95, 10), 0.1);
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
  perto(G.kcFase(TAB.culturas.Algodão, "intermediaria", 2, 45).kc_tab, 1.175, 1e-12, "ponto médio da faixa");
  assert.throws(() => G.kcFase(milho, "colheita", 2, 45), /fase/);
  perto(G.urMinima(30, 15), 100 * 0.6108 * Math.exp(17.27 * 15 / 252.3) / (0.6108 * Math.exp(17.27 * 30 / 267.3)), 1e-12);
  assert.equal(G.urMinima(20, 22), 100);
});

test("A21 ET0 diária da fixture igual ao oráculo", () => {
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP));
  const r = e.resumo;
  assert.equal(e.dias.length, 120);
  assert.equal(r.dias, 120);
  assert.equal(r.com_et0, OR.et0.com_et0);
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
  assert.equal(e.dias[79].et0, null);
  assert.match(e.dias[79].motivo, /ALLSKY_SFC_SW_DWN/);
  assert.equal(r.aviso, Agro.AVISO_POWER);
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
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP));
  const ds = e.dias.map((d) => ({ data: d.data, chuva: d.chuva, et0: d.et0 }));
  const op = { kc: OR.kc, p_tab: 0.55, fator: 1, convergencia: 0.05 };
  [["sequeiro", OR.caso.taw_seq], ["irrigacao", OR.caso.taw_irr]].forEach(([zona, taw]) => {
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
  const seq = G.balancoIntervalo(ds, Object.assign({ taw: OR.caso.taw_seq }, op));
  assert.equal(seq.primeiro_convergido, OR.sequeiro.primeiro_convergido);
  assert.deepEqual([seq.dias[0].lo, seq.dias[0].hi].map((x) => x <= OR.caso.taw_seq), [true, true]);
  // a faixa contém o balanço pontual de qualquer estado inicial e de qualquer ET0 nos dias sem ET0
  const emax = e.resumo.et0_max;
  [0, 0.25, 0.5, 0.75, 1].forEach((f) => [0, 0.5, 1].forEach((g) => {
    const taw = OR.caso.taw_seq;
    let D0 = f * taw;
    ds.forEach((d, i) => {
      const e0 = d.et0 === null ? g * emax : d.et0;
      const c = OR.kc * e0, p = G.fracaoP(0.55, 1, c), raw = p * taw;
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
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP));
  const ds = e.dias.map((d) => ({ data: d.data, chuva: d.chuva, et0: d.et0 }));
  const m = G.balancoIrrigado(ds, { taw: OR.caso.taw_irr, kc: OR.kc, p_tab: 0.55, fator: 1, trecho_minimo: 7 });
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

test("A26 evaporação do solo exposto: Exemplo 35 e fixture", () => {
  const ev = G.evaporacaoIntervalo(dias(10, 0, 4.5), { tew: 20, rew: 9, kcb: 0.15, kc_max: 1.2, few: 1, de0: [0, 0] });
  const de = [4.73, 9.45, 13.98, 16.57, 18.04, 18.88, 19.36, 19.64, 19.79, 19.88];
  ev.dias.forEach((d, i) => {
    assert.equal(d.lo, d.hi);
    assert.equal(d.hi.toFixed(2), de[i].toFixed(2), "De do dia " + (i + 1));
  });
  const e = G.et0Diaria(G.lerPowerDiario(DIARIO_RESP));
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
  const r = G.avaliar(entrada({ granulometria: { areia: 530, silte: 270, argila: 200 } }), TABELAS);
  assert.equal(r.textura.usda, "Sandy clay loam");
  assert.equal(r.evaporacao.situacao, "sem_tabela19");
  assert.equal(r.evaporacao.texto, TAB.textos.alertas.sem_tabela19);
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
    ["kc", "et0_mm", "etc_mm", "chuva_normal", "p80", "necessidade"].forEach((k) => relativo(m[k], o[k], 1e-12, k + " mês " + m.mes));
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
});

test("A30 contexto climático: Semiárido oficial e indicadores", () => {
  const n = G.lerNormais(MENSAL_RESP);
  const com = G.contextoClima(n, 2304103, D.bases_agro, TAB);
  assert.equal(com.oficial.semiarido, OR.semiarido_crateus);
  assert.ok(com.oficial.fontes.length > 0);
  relativo(com.chuva_anual, OR.plano.chuva_anual, 1e-12);
  relativo(com.et0_anual, OR.plano.et0_anual, 1e-12);
  relativo(com.razao, OR.plano.chuva_anual / OR.plano.et0_anual, 1e-12);
  assert.equal(com.rotulo_razao, "Penman-Monteith, POWER; não é o índice de Thornthwaite");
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
  const sem = G.salinidade({ ecw: 1.2, ras: null, cees: null, pst: null }, TAB.culturas.Banana, null, TAB, null);
  assert.equal(sem.rendimento, null);
  assert.equal(sem.lixiviacao, null);
  assert.equal(sem.nota_tolerancia, TAB.textos.salinidade.sem_tolerancia);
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
  const caju = G.avaliar(entrada({ cultura: "Caju" }), TABELAS);
  assert.equal(caju.situacao, "sem_parametro");
  assert.equal(caju.motivo, TAB.textos.alertas.sem_parametro);
  ["kc", "zr", "sequeiro", "irrigacao_zona", "manejo", "plano"].forEach((k) => assert.equal(caju[k], null, k));
  assert.ok(caju.et0.com_et0 > 0);
  assert.ok(caju.evaporacao.total[1] > 0);
  assert.equal(caju.reanalise.evland.length, 2);
  assert.equal(caju.clima.hipotese_fao29 !== undefined, true);
  const arroz = G.avaliar(entrada({ cultura: "Arroz irrigado" }), TABELAS);
  assert.equal(arroz.situacao, "ok");
  assert.equal(arroz.sequeiro, null);
  assert.equal(arroz.irrigacao_zona, null);
  assert.equal(arroz.manejo, null);
  assert.ok(arroz.kc.kc > 1);
  assert.ok(arroz.etc.total > 0);
  assert.ok(arroz.alertas.some((x) => x.texto === TAB.textos.alertas.arroz));
  const coco = G.avaliar(entrada({ cultura: "Coco" }), TABELAS);
  assert.ok(coco.alertas.some((x) => x.texto === TAB.culturas.Coco.aproximacao));
  assert.throws(() => G.avaliar(entrada({ cultura: "Uva" }), TABELAS), /cultura/);
});

test("A35 limitações sempre presentes", () => {
  [entrada(), entrada({ cultura: "Caju" }), entrada({ produto: null }), entrada({ cultura: "Arroz irrigado" })].forEach((e) => {
    const r = G.avaliar(e, TABELAS);
    assert.deepEqual(r.limitacoes, TAB.textos.limitacoes, r.situacao);
  });
  assert.equal(TAB.textos.limitacoes.length, 10);
});

test("A36 avaliar de ponta a ponta na fixture", () => {
  const r = G.avaliar(entrada({ municipio_ibge: 2304103, agua: { ecw: 1.2, ras: 4 }, sistema: "gotejamento" }), TABELAS);
  assert.equal(r.situacao, "ok");
  assert.equal(r.motivo, null);
  assert.equal(r.textura.sbcs, "Franca");
  assert.equal(r.ad.ad, OR.caso.ad);
  assert.deepEqual([r.zr.zr_irrigacao, r.zr.zr_sequeiro], [1.0, 1.7]);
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
  const bloq = entrada();
  bloq.produto.diario.unidades.PRECTOTCORR = "mm/hour";
  const b = G.avaliar(bloq, TABELAS);
  assert.equal(b.situacao, "bloqueado");
  assert.match(b.motivo, /unidade|mm\/hour/);
  const inval = G.avaliar(entrada({ granulometria: { areia: 400, silte: 400, argila: 100 } }), TABELAS);
  assert.equal(inval.situacao, "entrada_invalida");
  assert.match(inval.motivo, /1000 g\/kg/);
  // A51: o dado inválido do cartão é avisado antes de haver consulta, com a mesma mensagem do cálculo
  assert.equal(G.conferirEntrada(entrada({ produto: null }), TABELAS), null);
  for (const x of [{ granulometria: { areia: 400, silte: 400, argila: 100 } }, { fase: "colheita" }, { sistema: "xyz" }, { zr_informada: 5 }, { agua: { ecw: -1, ras: null } },
    { agua: { ecw: 1, ras: -2 } }, { solo_quimica: { cees: null, pst: 120 } }, { cultura: "Caju", zr_informada: 5 }]) {
    assert.equal(G.conferirEntrada(entrada({ produto: null, ...x }), TABELAS), G.avaliar(entrada(x), TABELAS).motivo, JSON.stringify(x));
  }
  const est = G.avaliar(entrada({ granulometria: null, composicao: { argila: { min: 15, max: 25, est: 20 }, silte: { min: 35, max: 45, est: 40 }, areia: { min: 30, max: 50, est: 40 } } }), TABELAS);
  assert.equal(est.ad.origem, "estimativa");
  assert.ok(est.sequeiro.taw_faixa[0] < est.sequeiro.taw_faixa[1]);
});
