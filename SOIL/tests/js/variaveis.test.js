/* Tabela de variáveis, laboratório e pendências do banco (web/variaveis.js).
 * Especificação: docs/BANCO_E_ESTATISTICA_NO_APP.md (os testes seguem a ordem das seções). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, WEB } = require("./_iniciar");

iniciar();
const V = require(path.join(WEB, "variaveis.js"));
const Meteo = require(path.join(WEB, "meteorologia.js"));
const T = require(path.join(WEB, "territorio.js"));
const G = require(path.join(WEB, "geociencias.js"));
const Pred = require(path.join(WEB, "preditores.js"));

const LAB = ["lab_ph", "lab_v", "lab_ctc", "lab_argila", "lab_m", "lab_mo", "lab_p", "lab_k", "produtividade"];

/* ------------------------------------------------------------------ fixtures -- */
function analise(id, op) {
  op = op || {};
  return {
    id, criado_em: op.criado_em || "2026-12-10T13:00:00+00:00", origem: op.origem || "amostra",
    registro: Object.assign({
      amostra: "P01", classe_1: "PV", prob_1: 0.62, confianca: "moderada", munsell_umida: "2.5YR 4/6",
      umida_h: 2.5, umida_v: 4, umida_c: 6, L: 41.2, a: 18.3, b: 22.1, argila_est: 32.5,
      horizonte: "B", profundidade_cm: 60, umidade: "umido", textura: "argilosa", bioma: "Caatinga",
      indice_avermelhamento: 12.4, estabilidade: 0.91, latitude: -5.26, longitude: -40.78
    }, op.registro || {})
  };
}

function meteo(id, op) {
  op = op || {};
  return {
    id,
    hist: {
      coleta: { data_hora_utc: op.coleta_utc || "2026-12-10T12:30:00Z", lat: -5.26, lon: -40.78, origem_hora: op.origem_hora || "exif" },
      revisoes: [
        { numero: 1, resumo: "primeira", produtos: { chuva: { estado: "ok", origem: "inmet_horario", estacao: { codigo: "A305", distancia_km: 12.3 },
          h24: { completa: true, soma_mm: 9.9, recebidas: 24 }, h72: { completa: true, soma_mm: 20, recebidas: 72 } } } },
        { numero: 2, resumo: "aprovada", aprovada_em: "2026-12-10T14:00:00Z", produtos: { chuva: { estado: "ok", origem: "inmet_horario",
          estacao: { codigo: "A305", distancia_km: 12.3 }, h24: { completa: true, soma_mm: 3.2, recebidas: 24 },
          h72: { completa: false, soma_mm: 1, recebidas: 50 } } } }
      ]
    }
  };
}

const LEV_TERR = {
  quando: "2026-12-10T13:01:00Z", soilgrids: { argila_a: 24, argila_b: 36, ph: 6, carbono_g_kg: 8.7 },
  resultados: [
    { id: "pedologia", situacao: "ok", dados: { simbolo: "PVe", codigo: "PV", ordem: "ARGISSOLO" } },
    { id: "municipio", situacao: "ok", dados: { nome: "Crateús", uf: "CE", ibge: "2304103" } }
  ],
  terreno: { altitude_m: 301, declive_ponto_pct: 5.3, declive_medio_pct: 4.9, tpi_m: -1.2, classe_relevo: "suave ondulado" }
};

function levGeo(quando, ndvi) {
  return {
    quando, lat: -5.26, lon: -40.78,
    bacia: { situacao: "ok", micro: { nome: "Poti" }, meso: { nome: "Parnaíba" }, ottobacia: { codigo: "74293451" },
      trecho: { area_montante_km2: 51.2, strahler: 3, distancia_foz_km: 812.5 }, distancia_drenagem_m: 723.14 },
    magnetismo: { situacao: "ok", anomalia_nT: -150.5, erro_nT: 116 },
    campo: { situacao: "ok", declinacao: -21.04, inclinacao: -22.92, f: 25832.2 },
    espectral: { situacao: "ok", n: 6, medias: { ndvi, evi: 0.2, savi: 0.25, msavi: 0.22, nbr: 0.1 } }
  };
}

function levantamento(tipo, analises, consultado_em, resultado, extra) {
  return Object.assign({ id: tipo + "|-5.260000,-40.780000|" + consultado_em, tipo, ponto: "-5.260000,-40.780000", lat: -5.26, lon: -40.78,
    analises, consultado_em, app_versao: "1.6.0", resultado }, extra || {});
}

const LAB_A1 = { id: "a1", amostra: "P01", valores: { lab_ph: 6.1, lab_argila: 35 }, origem: "formulario", arquivo: null,
  salvo_em: "2026-12-11T10:00:00Z", app_versao: "1.6.0", anteriores: [] };

/* ---------------------------------------------------------- 3. tabela -- */
test("colunas: análise (15 da 1.5.0 + 7), meteorologia, território, geociências e laboratório, nesta ordem", () => {
  const ant = ["analise_id", "analise_utc", "origem", "amostra", "classe_1", "prob_1", "confianca", "munsell_umida", "umida_h", "umida_v", "umida_c",
    "L", "a", "b", "argila_est"];
  assert.deepEqual(V.COLUNAS_ANALISE, ant.concat(["horizonte", "profundidade_cm", "umidade", "textura", "bioma", "indice_avermelhamento", "estabilidade"]));
  assert.deepEqual(V.colunas(), V.COLUNAS_ANALISE.concat(Meteo.CAMPOS_VARIAVEIS, T.CAMPOS_VARIAVEIS, ["geo_data_referencia", "geo_origem_data"],
    G.CAMPOS_VARIAVEIS, Object.keys(Pred.ALVOS), ["lab_origem", "lab_salvo_em"]));
  assert.deepEqual(Object.keys(Pred.ALVOS), LAB);
  assert.equal(new Set(V.colunas()).size, V.colunas().length, "sem coluna repetida");
});

test("caso 1: amostra com meteorologia, território, geociências e laboratório vira uma linha completa", () => {
  const levs = [
    levantamento("territorio", ["a1"], "2026-12-10T13:01:00Z", LEV_TERR),
    levantamento("geociencias", ["a1"], "2026-12-10T13:02:00Z", levGeo("2026-12-10T13:02:00Z", 0.31), { data_referencia: "2026-12-10", origem_data: "exif" })
  ];
  const linhas = V.linhas({ analises: [analise("a1")], meteo: [meteo("2026-12-10T13:00:00.123Z")], levantamentos: levs, laboratorio: [LAB_A1] });
  assert.equal(linhas.length, 1);
  const l = linhas[0];
  assert.deepEqual(Object.keys(l), V.colunas());
  assert.equal(l.analise_id, "a1");
  assert.equal(l.amostra, "P01");
  assert.equal(l.argila_est, 32.5);
  assert.equal(l.textura, "argilosa");
  assert.equal(l.indice_avermelhamento, 12.4);
  assert.equal(l.meteo_revisao, 2, "a última revisão aprovada");
  assert.equal(l.chuva_24h_mm, 3.2);
  assert.equal(l.chuva_72h_mm, null, "janela incompleta fica vazia");
  assert.equal(l.coleta_utc, "2026-12-10T12:30:00Z");
  assert.equal(l.terr_pedologia_classe, "PV");
  assert.equal(l.terr_municipio, "Crateús – CE");
  assert.equal(l.terr_sg_argila_0_30_pct, 24);
  assert.equal(l.terr_declive_ponto_pct, 5.3);
  assert.equal(l.geo_data_referencia, "2026-12-10");
  assert.equal(l.geo_origem_data, "exif");
  assert.equal(l.esp_ndvi, 0.31);
  assert.equal(l.mag_anomalia_nT, -150.5);
  assert.equal(l.bacia_strahler, 3);
  assert.equal(l.lab_ph, 6.1);
  assert.equal(l.lab_argila, 35);
  assert.equal(l.lab_v, null, "coluna não informada fica nula");
  assert.equal(l.lab_origem, "formulario");
  assert.equal(l.lab_salvo_em, "2026-12-11T10:00:00Z");
});

test("caso 2: análise do lote sem nada fica com as colunas das fontes nulas, nunca zero", () => {
  const linhas = V.linhas({ analises: [analise("b1", { origem: "lote" })], meteo: [], levantamentos: [], laboratorio: [] });
  const l = linhas[0];
  const fontes = Meteo.CAMPOS_VARIAVEIS.concat(T.CAMPOS_VARIAVEIS, G.CAMPOS_VARIAVEIS, LAB, ["geo_data_referencia", "geo_origem_data", "lab_origem", "lab_salvo_em"])
    .filter((k) => k !== "latitude" && k !== "longitude");
  fontes.forEach((k) => assert.equal(l[k], null, k));
  assert.equal(l.latitude, -5.26, "coordenadas do registro da análise");
  assert.equal(l.longitude, -40.78);
  // o lote não pega meteorologia pela hora, mesmo que exista uma coleta na mesma hora
  const comMeteo = V.linhas({ analises: [analise("b1", { origem: "lote" })], meteo: [meteo("2026-12-10T13:00:00.123Z")], levantamentos: [], laboratorio: [] });
  assert.equal(comMeteo.length, 2, "a coleta sem análise vira uma linha própria");
  assert.equal(comMeteo[0].meteo_revisao, null);
  assert.equal(comMeteo[1].analise_id, null);
  assert.equal(comMeteo[1].analise_utc, "2026-12-10T13:00:00.123Z");
  assert.equal(comMeteo[1].chuva_24h_mm, 3.2);
});

test("caso 3: dois levantamentos de geociências da mesma análise: vale o mais recente", () => {
  const velho = levantamento("geociencias", ["a1"], "2026-12-10T13:02:00Z", levGeo("2026-12-10T13:02:00Z", 0.31), { data_referencia: "2026-12-10", origem_data: "exif" });
  const novo = levantamento("geociencias", ["a1"], "2026-12-12T09:00:00Z", levGeo("2026-12-12T09:00:00Z", 0.45), { data_referencia: "2026-12-10", origem_data: "exif" });
  [[velho, novo], [novo, velho]].forEach((lista) => {
    const l = V.linhas({ analises: [analise("a1")], meteo: [], levantamentos: lista, laboratorio: [] })[0];
    assert.equal(l.esp_ndvi, 0.45);
    assert.equal(l.geo_consulta_utc, "2026-12-12T09:00:00Z");
  });
});

test("caso 4: levantamento de outra análise no mesmo ponto não entra", () => {
  const levs = [levantamento("territorio", ["outra"], "2026-12-10T13:01:00Z", LEV_TERR),
    levantamento("geociencias", ["outra"], "2026-12-10T13:02:00Z", levGeo("q", 0.31))];
  const l = V.linhas({ analises: [analise("a1")], meteo: [], levantamentos: levs, laboratorio: [] })[0];
  assert.equal(l.terr_pedologia_classe, null);
  assert.equal(l.esp_ndvi, null);
  assert.equal(l.geo_data_referencia, null);
});

test("pendências: pontos sem levantamento, agrupados por coordenada (e por data nas geociências)", () => {
  const analises = [
    analise("a1"),                                                     // amostra com meteorologia: data da coleta
    analise("a2", { origem: "lote", criado_em: "2026-12-11T02:00:00+00:00" }),   // mesmo ponto, outra data
    analise("a3", { origem: "lote", criado_em: "2026-12-11T02:30:00+00:00" }),   // mesmo ponto e data de a2
    analise("a4", { origem: "lote", registro: { latitude: null, longitude: null } }),  // sem coordenadas: fica de fora
    analise("a5", { origem: "lote", registro: { latitude: -15.78, longitude: -47.93 } })
  ];
  const levs = [levantamento("territorio", ["a5"], "2026-12-10T13:01:00Z", LEV_TERR, { ponto: "-15.780000,-47.930000", lat: -15.78, lon: -47.93 })];
  const dataLocal = (iso) => new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10);   // UTC−3
  const p = V.pendentes({ analises, meteo: [meteo("2026-12-10T13:00:00.123Z", { coleta_utc: "2026-12-09T23:30:00Z", origem_hora: "informada" })], levantamentos: levs }, dataLocal);
  assert.deepEqual(p.territorio, [{ ponto: "-5.260000,-40.780000", lat: -5.26, lon: -40.78, analises: ["a1", "a2", "a3"] }]);
  assert.deepEqual(p.geociencias, [
    { ponto: "-5.260000,-40.780000", lat: -5.26, lon: -40.78, data: "2026-12-09", origem_data: "informada", analises: ["a1"] },
    { ponto: "-5.260000,-40.780000", lat: -5.26, lon: -40.78, data: "2026-12-10", origem_data: "analise", analises: ["a2", "a3"] },
    { ponto: "-15.780000,-47.930000", lat: -15.78, lon: -47.93, data: "2026-12-10", origem_data: "analise", analises: ["a5"] }
  ]);
  assert.equal(p.sem_coordenadas, 1);
});

test("resumo do banco: quantas análises têm cada fonte e cada coluna de laboratório", () => {
  const levs = [levantamento("territorio", ["a1"], "2026-12-10T13:01:00Z", LEV_TERR)];
  const linhas = V.linhas({ analises: [analise("a1"), analise("a2", { origem: "lote", registro: { latitude: null, longitude: null } })],
    meteo: [], levantamentos: levs, laboratorio: [LAB_A1] });
  const r = V.resumo(linhas);
  assert.equal(r.analises, 2);
  assert.equal(r.com_coordenadas, 1);
  assert.equal(r.com_territorio, 1);
  assert.equal(r.com_geociencias, 0);
  assert.equal(r.com_laboratorio, 1);
  assert.equal(r.laboratorio.lab_ph, 1);
  assert.equal(r.laboratorio.lab_v, 0);
  assert.deepEqual(Object.keys(r.laboratorio), LAB);
});

/* ---------------------------------------------------------- 3.2 dicionário -- */
test("caso 7: dicionário com uma entrada por coluna e os usos certos", () => {
  const d = V.dicionario();
  assert.deepEqual(d.map((x) => x.campo), V.colunas());
  const tipos = new Set(["numero", "categoria", "texto", "data", "logico"]);
  const usos = new Set(["identificacao", "alvo", "covariavel", "estimativa_app", "contexto"]);
  d.forEach((x) => {
    assert.ok(x.rotulo, x.campo);
    assert.ok(tipos.has(x.tipo), x.campo + ": " + x.tipo);
    assert.ok(usos.has(x.uso), x.campo + ": " + x.uso);
    ["unidade", "fonte", "resolucao"].forEach((k) => assert.equal(typeof x[k], "string", x.campo + "." + k));
  });
  const por = Object.fromEntries(d.map((x) => [x.campo, x]));
  LAB.forEach((k) => { assert.equal(por[k].uso, "alvo", k); assert.equal(por[k].tipo, "numero", k); });
  assert.equal(por.lab_ph.unidade, "");
  assert.equal(por.lab_ctc.unidade, "cmolc/dm³");
  ["argila_est", "prob_1", "estabilidade", "classe_1"].forEach((k) => assert.equal(por[k].uso, "estimativa_app", k));
  assert.equal(por.argila_est.unidade, "%");
  assert.equal(por.chuva_24h_mm.uso, "covariavel");
  assert.equal(por.chuva_modelo_24h_mm.resolucao, "0,5° × 0,625°");
  assert.equal(por.latitude.uso, "identificacao");
  assert.equal(por.esp_ndvi.uso, "covariavel");
  assert.equal(por.igrf_declinacao_graus.uso, "contexto");
  assert.equal(por.meteo_aprovada.tipo, "logico");
  assert.ok(d.filter((x) => x.uso === "alvo").every((x) => Pred.alvoPermitido(x.campo)), "todo alvo é aceito pelos preditores");
  assert.ok(d.filter((x) => x.uso !== "alvo").every((x) => !/^lab_/.test(x.campo) || x.campo === "lab_origem" || x.campo === "lab_salvo_em"));
});

test("listas para a tela: numéricas por uso e categorias", () => {
  const num = V.numericas(["covariavel", "estimativa_app"]);
  assert.ok(num.includes("esp_ndvi") && num.includes("argila_est") && num.includes("terr_sg_argila_0_30_pct"));
  assert.ok(!num.includes("lab_ph") && !num.includes("latitude") && !num.includes("classe_1") && !num.includes("igrf_intensidade_nT"));
  const cat = V.categorias();
  assert.ok(cat.includes("classe_1") && cat.includes("terr_pedologia_classe") && cat.includes("bacia_meso") && cat.includes("textura"));
  assert.ok(!cat.includes("amostra") && !cat.includes("terr_municipio"));
});

/* ---------------------------------------------------------- 4. laboratório -- */
test("faixas aceitas por coluna (seção 4.1)", () => {
  assert.deepEqual(V.LABORATORIO.map((x) => [x.campo, x.min, x.max]), [
    ["lab_ph", 0, 14], ["lab_v", 0, 100], ["lab_ctc", 0, 200], ["lab_argila", 0, 100], ["lab_m", 0, 100],
    ["lab_mo", 0, 1000], ["lab_p", 0, 10000], ["lab_k", 0, 10000], ["produtividade", 0, 300000]]);
  assert.deepEqual(V.valorLab("lab_ph", "6,1"), { valor: 6.1 });
  assert.deepEqual(V.valorLab("lab_ph", " 6.10 "), { valor: 6.1 });
  assert.deepEqual(V.valorLab("lab_v", 55), { valor: 55 });
  assert.match(V.valorLab("lab_k", "<1").motivo, /não é número/);
  assert.match(V.valorLab("lab_k", "n.d.").motivo, /não é número/);
  assert.match(V.valorLab("lab_mo", "1.234,5").motivo, /não é número/);
  assert.match(V.valorLab("lab_argila", "150").motivo, /fora da faixa \(0 a 100 %\)/);
  assert.match(V.valorLab("lab_ph", "-1").motivo, /fora da faixa/);
  assert.deepEqual(V.valorLab("lab_p", "0"), { valor: 0 }, "zero medido é valor");
  assert.deepEqual(V.valorLab("lab_p", ""), { valor: null }, "vazio é ausência, não zero");
  assert.deepEqual(V.valorLab("lab_p", null), { valor: null });
  assert.match(V.valorLab("cor", "1").motivo, /coluna desconhecida/);
});

const CSV_LAB = "﻿Amostra;LAB_PH;lab_argila;lab_k;cor\r\nP01;6,1;35;<1;vermelho\r\nP02;5,2;150;80;x\r\nP03;;;;\r\n\r\nP04;7;\"12,5\";;\r\n";

test("caso 5: leitura do CSV de laboratório (ponto e vírgula, vírgula decimal, recusas com motivo)", () => {
  const r = V.lerLaboratorio(CSV_LAB);
  assert.equal(r.erro, null);
  assert.deepEqual(r.colunas, ["lab_ph", "lab_argila", "lab_k"]);
  assert.deepEqual(r.desconhecidas, ["cor"]);
  assert.equal(r.linhas.length, 4, "linha em branco não vira registro");
  assert.deepEqual(r.linhas.map((l) => l.numero), [2, 3, 4, 6], "a linha do arquivo, contando o cabeçalho como 1");
  const [l1, l2, l3, l4] = r.linhas;
  assert.equal(l1.amostra, "P01");
  assert.equal(l1.analise_id, null);
  assert.deepEqual(l1.valores, { lab_ph: 6.1, lab_argila: 35 });
  assert.equal(l1.recusados.length, 1);
  assert.equal(l1.recusados[0].coluna, "lab_k");
  assert.equal(l1.recusados[0].valor, "<1");
  assert.deepEqual(l2.valores, { lab_ph: 5.2, lab_k: 80 });
  assert.match(l2.recusados[0].motivo, /fora da faixa/);
  assert.deepEqual(l3.valores, {});
  assert.deepEqual(l3.recusados, []);
  assert.deepEqual(l4.valores, { lab_ph: 7, lab_argila: 12.5 });
});

test("caso 5: aspas com quebra de linha não desalinham o número da linha", () => {
  const r = V.lerLaboratorio("amostra,lab_ph,obs\n\"P1\",6.0,\"duas\nlinhas\"\nP2,5.5,\n");
  assert.deepEqual(r.linhas.map((l) => [l.numero, l.amostra, l.valores.lab_ph]), [[2, "P1", 6], [4, "P2", 5.5]]);
  assert.deepEqual(r.desconhecidas, ["obs"]);
  assert.equal(V.lerLaboratorio("amostra;lab_v\n").linhas.length, 0, "só o cabeçalho: nenhuma linha, sem erro");
  assert.equal(V.lerLaboratorio("amostra;lab_v\n").erro, null);
});

test("caso 5: CSV sem chave, sem coluna de laboratório ou vazio dá erro com o que falta", () => {
  assert.match(V.lerLaboratorio("lab_ph,lab_v\n6,50\n").erro, /analise_id ou amostra/);
  assert.match(V.lerLaboratorio("amostra,cor\nP1,x\n").erro, /nenhuma coluna de laboratório/i);
  assert.match(V.lerLaboratorio("").erro, /vazia/);
  const virgula = V.lerLaboratorio("analise_id,lab_ph,produtividade\nabc,\"6,4\",3500\n");
  assert.equal(virgula.erro, null);
  assert.deepEqual(virgula.linhas[0].valores, { lab_ph: 6.4, produtividade: 3500 });
  assert.equal(virgula.linhas[0].analise_id, "abc");
});

test("caso 5: pareamento por id e por amostra, com ambígua, duplicada, não encontrada e sem valores", () => {
  const analises = [analise("a1", { registro: { amostra: "P01" } }), analise("a2", { registro: { amostra: " p02" } }),
    analise("a3", { registro: { amostra: "P02" } }), analise("a4", { registro: { amostra: "P04" } }), analise("a5", { registro: { amostra: "P05" } })];
  const linhas = [
    { numero: 2, analise_id: null, amostra: "p01 ", valores: { lab_ph: 6.1 }, recusados: [] },
    { numero: 3, analise_id: null, amostra: "P02", valores: { lab_ph: 5.2 }, recusados: [] },
    { numero: 4, analise_id: null, amostra: "P03", valores: { lab_ph: 5 }, recusados: [] },
    { numero: 5, analise_id: null, amostra: "P04", valores: {}, recusados: [] },
    { numero: 6, analise_id: "a5", amostra: null, valores: { lab_ph: 7 }, recusados: [] },
    { numero: 7, analise_id: null, amostra: "P05", valores: { lab_v: 40 }, recusados: [] },
    { numero: 8, analise_id: "zz", amostra: null, valores: { lab_ph: 7 }, recusados: [] },
    { numero: 9, analise_id: "a4", amostra: "P99", valores: { lab_ph: 6.6 }, recusados: [] }
  ];
  const p = V.parear(linhas, analises);
  assert.deepEqual(p.map((x) => [x.numero, x.situacao, x.analise_id]), [
    [2, "ok", "a1"], [3, "ambigua", null], [4, "nao_encontrada", null], [5, "sem_valores", null],
    [6, "duplicada", "a5"], [7, "duplicada", "a5"], [8, "nao_encontrada", null], [9, "ok", "a4"]]);
  assert.deepEqual(p[1].candidatos, ["a2", "a3"]);
  assert.match(p[7].aviso, /P99.*P04/, "o id manda, mas a diferença de amostra é avisada");
  assert.deepEqual(V.contarPareamento(p), { ok: 2, nao_encontrada: 2, ambigua: 1, duplicada: 2, sem_valores: 1 });
});

test("caso 6: mescla guarda a versão anterior; valores iguais não criam histórico; o formulário substitui", () => {
  const info = { id: "a1", amostra: "P01", origem: "importacao", arquivo: { nome: "lab.csv", sha256: "ab12" }, salvo_em: "2026-12-12T10:00:00Z", app_versao: "1.6.0" };
  const r1 = V.mesclarLaboratorio(LAB_A1, { lab_ph: 6.3, lab_k: 80 }, info);
  assert.deepEqual(r1.valores, { lab_ph: 6.3, lab_argila: 35, lab_k: 80 });
  assert.deepEqual(Object.keys(r1.valores), ["lab_ph", "lab_argila", "lab_k"], "na ordem das colunas");
  assert.equal(r1.origem, "importacao");
  assert.deepEqual(r1.arquivo, { nome: "lab.csv", sha256: "ab12" });
  assert.equal(r1.anteriores.length, 1);
  assert.deepEqual(r1.anteriores[0], { valores: { lab_ph: 6.1, lab_argila: 35 }, origem: "formulario", arquivo: null, salvo_em: "2026-12-11T10:00:00Z", app_versao: "1.6.0" });
  assert.equal(LAB_A1.anteriores.length, 0, "o registro anterior não é alterado");
  const igual = V.mesclarLaboratorio(r1, { lab_ph: 6.3 }, Object.assign({}, info, { salvo_em: "2026-12-13T00:00:00Z" }));
  assert.equal(igual, r1, "nada mudou: o mesmo registro volta");
  const form = V.mesclarLaboratorio(r1, { lab_ph: 6.3, lab_v: 55 }, { id: "a1", amostra: "P01", origem: "formulario", salvo_em: "2026-12-13T01:00:00Z", app_versao: "1.6.0", substituir: true });
  assert.deepEqual(form.valores, { lab_ph: 6.3, lab_v: 55 }, "campo apagado no formulário sai");
  assert.equal(form.anteriores.length, 2);
  assert.equal(form.arquivo, null);
  const novo = V.mesclarLaboratorio(null, { lab_mo: 21 }, { id: "a9", amostra: "P09", origem: "planilha do lote", arquivo: { nome: "m.csv", sha256: "cd" }, salvo_em: "s", app_versao: "1.6.0" });
  assert.deepEqual(novo, { id: "a9", amostra: "P09", valores: { lab_mo: 21 }, origem: "planilha do lote", arquivo: { nome: "m.csv", sha256: "cd" },
    salvo_em: "s", app_versao: "1.6.0", anteriores: [] });
  assert.equal(V.mesclarLaboratorio(null, {}, { id: "a9", substituir: true }), null, "sem anterior e sem valores, não há registro");
  assert.equal(V.mesclarLaboratorio(null, { lab_ph: null }, { id: "a9" }), null);
});

/* ---------------------------------------------------------- 7. CSV -- */
test("caso 8: CSV da tabela e do dicionário", () => {
  const cols = ["a", "b", "c", "d", "e"];
  const csv = V.csv([{ a: 1.5, b: null, c: "x, \"y\"\nz", d: true, e: NaN }, { a: -40.78, b: undefined, c: "", d: false, e: 0 }], cols);
  assert.equal(csv, "a,b,c,d,e\n1.5,,\"x, \"\"y\"\"\nz\",1,\n-40.78,,,0,0\n");
  const tab = V.csv(V.linhas({ analises: [analise("a1")], meteo: [], levantamentos: [], laboratorio: [LAB_A1] }));
  const [cab, linha] = tab.split("\n");
  assert.equal(cab, V.colunas().join(","));
  assert.ok(linha.startsWith("a1,2026-12-10T13:00:00+00:00,amostra,P01,PV,0.62,"));
  const dic = V.dicionarioCSV().split("\n");
  assert.equal(dic[0], "campo,rotulo,unidade,tipo,uso,fonte,resolucao");
  assert.equal(dic.length, V.colunas().length + 2, "cabeçalho, uma linha por coluna e a quebra final");
  assert.ok(dic.some((l) => l.startsWith("lab_ctc,CTC a pH 7 (T),cmolc/dm³,numero,alvo,")));
});
