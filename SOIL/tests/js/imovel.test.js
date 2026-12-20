/* Imóvel, mapa síntese e divisão da área por melhor uso (docs/IMOVEL_USO_ESPEC.md, testes I1 a I14).
 * Polígonos reais do SIGEF em tests/imovel/sigef_crateus.json (sem o número da matrícula). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, RAIZ } = require("./_iniciar");

const { territorio: T, D } = iniciar();
const I = require(path.join(RAIZ, "web", "imovel.js"));
const TAB = D.imovel;
const SIGEF = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "imovel", "sigef_crateus.json"), "utf8"));
const R = 6378137, RAD = Math.PI / 180;
/* GRS80 (SIRGAS 2000), conta independente do módulo: metros por grau de latitude (raio meridiano) e de longitude. */
const E2 = (1 / 298.257222101) * (2 - 1 / 298.257222101);
const W = (lat) => 1 - E2 * Math.sin(lat * RAD) ** 2;
const KY = (lat) => R * (1 - E2) / W(lat) ** 1.5 * RAD, KX = (lat) => R / Math.sqrt(W(lat)) * Math.cos(lat * RAD) * RAD;
const LAT = -5.26, LON = -40.78, HOJE = "2026-12-11";

/* ------------------------------------------------------------------------ fontes (I1, I2) -- */
test("I1: o CAR e o SIGEF pedem a geometria; as outras camadas WFS não", () => {
  const cs = T.consultas(LAT, LON, "CE", HOJE);
  const url = (id) => cs.find((c) => c.id === id).url;
  assert.ok(url("car").includes("propertyName=cod_imovel%2Carea%2Cstatus_imovel%2Cm_fiscal%2Ctipo_imovel%2Cdat_criacao%2Cgeo_area_imovel&"), url("car"));
  assert.ok(url("sigef").includes("propertyName=parcela_codigo%2Cstatus%2Cnatureza%2Carea_hectares%2Cregistro_matricula%2Cgeometry&"), url("sigef"));
  T.fontes().filter((f) => f.tipo === "wfs" && !f.poligono).forEach((f) => {
    const u = url(f.id);
    if (u) assert.ok(!decodeURIComponent(u.split("propertyName=")[1].split("&")[0]).split(",").includes(f.geometria), f.id);
  });
  assert.deepEqual(T.fontes().filter((f) => f.poligono).map((f) => f.id), ["car", "sigef"]);
});

test("I2: interpretar guarda os polígonos (Polygon vira MultiPolygon), arredonda a 6 casas e ignora geometria inválida", () => {
  const r = T.interpretar("sigef", SIGEF);
  assert.equal(r.situacao, "ok");
  assert.equal(r.dados.poligonos.length, 6);
  const p = r.dados.poligonos[0];
  assert.deepEqual(Object.keys(p).sort(), ["area_declarada_ha", "codigo", "geometria", "modulos_fiscais", "situacao"]);
  assert.equal(p.situacao, "CERTIFICADA");
  assert.equal(p.area_declarada_ha, 420.0566);
  assert.equal(p.modulos_fiscais, null);
  assert.deepEqual(p.geometria[0][0][0], [-40.740499, -5.115896]);
  assert.equal(r.n, 6, "o texto e os atributos seguem como antes");
  const anel = [[-40.7, -5.2], [-40.69, -5.2], [-40.69, -5.19], [-40.7, -5.19], [-40.7, -5.2]];
  const car = T.interpretar("car", { features: [
    { properties: { cod_imovel: "CE-1", area: 120.5, status_imovel: "AT", m_fiscal: 2.0486, tipo_imovel: "IRU", dat_criacao: "2016-03-30T17:51:28Z" },
      geometry: { type: "Polygon", coordinates: [anel] } },
    { properties: { cod_imovel: "CE-2", area: 3, status_imovel: "PE", m_fiscal: 0.1 }, geometry: null },
    { properties: { cod_imovel: "CE-3", area: 3, status_imovel: "PE", m_fiscal: 0.1 }, geometry: { type: "Point", coordinates: [-40.7, -5.2] } },
    { properties: { cod_imovel: "CE-4", area: 3, status_imovel: "PE", m_fiscal: 0.1 }, geometry: { type: "Polygon", coordinates: [[[-40.7, -5.2], [1]]] } }] });
  assert.equal(car.dados.imoveis.length, 4, "os cadastros continuam todos na lista");
  assert.deepEqual(car.dados.poligonos, [{ codigo: "CE-1", situacao: "AT", area_declarada_ha: 120.5, modulos_fiscais: 2.0486, geometria: [[anel]] }]);
  assert.equal(T.interpretar("municipio", { features: [{ attributes: { NMMunicipio: "X" } }] }).dados.poligonos, undefined);
});

/* --------------------------------------------------------------------- geometria (I3, I4) -- */
const PLAT0 = -5.18, PLON0 = -40.70;
const QUADRADO_FURADO = [[[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]]];

test("I3: ponto dentro, fora e no buraco (par-ímpar)", () => {
  assert.equal(I.contem(QUADRADO_FURADO, 2, 2), true);
  assert.equal(I.contem(QUADRADO_FURADO, 5, 5), false, "no buraco");
  assert.equal(I.contem(QUADRADO_FURADO, 11, 5), false);
  const duas = QUADRADO_FURADO.concat([[[[20, 0], [30, 0], [30, 10], [20, 10], [20, 0]]]]);
  assert.equal(I.contem(duas, 25, 5), true, "segunda parte do MultiPolygon");
});

test("I4: área no elipsoide GRS80 (latitude autálica) e conferência com as áreas declaradas no SIGEF", () => {
  // quadrilátero de 0,01° × 0,01°: integral de M·N·cos φ pela regra de Simpson, sem a latitude autálica
  const MN = (p) => { const w = W(p / RAD); return R * (1 - E2) / w ** 1.5 * (R / Math.sqrt(w)) * Math.cos(p); };
  const simpson = (f, x0, x1, n) => {
    const h = (x1 - x0) / n;
    let s = f(x0) + f(x1);
    for (let k = 1; k < n; k++) s += (k % 2 ? 4 : 2) * f(x0 + k * h);
    return s * h / 3;
  };
  [[0, 0], [PLAT0, PLON0], [-30, -51]].forEach(([lat, lon]) => {
    const d = 0.01, q = [[[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]]];
    const esperado = d * RAD * simpson(MN, lat * RAD, (lat + d) * RAD, 64) / 1e4;
    assert.ok(Math.abs(I.areaHa(q) - esperado) < 1e-9 * esperado, lat + ": " + I.areaHa(q) + " vs " + esperado);
  });
  const furado = I.areaHa(QUADRADO_FURADO.map((p) => p.map((a) => a.map((v) => [v[0] / 1000, v[1] / 1000]))));
  const cheio = I.areaHa([[[[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01], [0, 0]]]]);
  const buraco = I.areaHa([[[[0.004, 0.004], [0.006, 0.004], [0.006, 0.006], [0.004, 0.006], [0.004, 0.004]]]]);
  assert.ok(Math.abs(furado - (cheio - buraco)) < 1e-9 * cheio, "o buraco é descontado");
  // o INCRA calcula a área no Sistema Geodésico Local; na esfera a diferença passava de 0,6%
  T.interpretar("sigef", SIGEF).dados.poligonos.forEach((p) => {
    const a = I.areaHa(p.geometria);
    assert.ok(Math.abs(a - p.area_declarada_ha) / p.area_declarada_ha < 5e-4, p.codigo + ": " + a + " ha vs " + p.area_declarada_ha);
  });
});

/* -------------------------------------------------------------------------- escolha (I5, I6) -- */
function quadrado(lon, lat, lado) {
  return [[[[lon, lat], [lon + lado, lat], [lon + lado, lat + lado], [lon, lat + lado], [lon, lat]]]];
}
function resultado(id, poligonos, extra) {
  return Object.assign({ id: id, situacao: "ok", n: poligonos.length, dados: { poligonos: poligonos } }, extra || {});
}
function lev(car, sigef) { return { municipio: { uf: "CE" }, resultados: [car, sigef].filter(Boolean) }; }
const PLAT = -5.18, PLON = -40.70;

test("I5: escolha do imóvel: CAR ativo antes do SIGEF, cancelado nunca, empate pela menor área; sobrepostos com alerta", () => {
  const ativo = { codigo: "CE-AT", situacao: "AT", area_declarada_ha: 400, modulos_fiscais: 2.05, geometria: quadrado(PLON - 0.01, PLAT - 0.01, 0.02) };
  const pendente = { codigo: "CE-PE", situacao: "PE", area_declarada_ha: 100, modulos_fiscais: 0.5, geometria: quadrado(PLON - 0.005, PLAT - 0.005, 0.01) };
  const cancelado = { codigo: "CE-CA", situacao: "CA", area_declarada_ha: 10, modulos_fiscais: 0.1, geometria: quadrado(PLON - 0.001, PLAT - 0.001, 0.002) };
  const fora = { codigo: "CE-FORA", situacao: "AT", area_declarada_ha: 10, modulos_fiscais: 0.1, geometria: quadrado(PLON + 0.1, PLAT, 0.01) };
  const parcela = { codigo: "sig-1", situacao: "CERTIFICADA", area_declarada_ha: 50, modulos_fiscais: null, geometria: quadrado(PLON - 0.003, PLAT - 0.003, 0.006) };
  const e = I.escolher(lev(resultado("car", [cancelado, pendente, fora, ativo]), resultado("sigef", [parcela])), PLAT, PLON, TAB);
  assert.equal(e.situacao, "ok");
  assert.equal(e.fonte, "car");
  assert.equal(e.codigo, "CE-AT");
  assert.equal(e.situacao_cadastro, "AT");
  assert.equal(e.modulos_fiscais, 2.05);
  assert.ok(Math.abs(e.area_ha - I.areaHa(ativo.geometria)) < 1e-9);
  assert.deepEqual(e.sobrepostos.map((s) => s.fonte + ":" + s.codigo), ["car:CE-PE", "sigef:sig-1", "car:CE-CA"]);
  assert.ok(e.alertas.some((a) => /mais de um polígono/.test(a)), e.alertas.join(" | "));
  assert.ok(e.alertas.some((a) => /difere da declarada/.test(a)), "400 ha declarados contra cerca de 490 ha calculados");
  // só o cancelado e a parcela contêm o ponto: vale a parcela do SIGEF
  const s = I.escolher(lev(resultado("car", [cancelado]), resultado("sigef", [parcela])), PLAT, PLON, TAB);
  assert.equal(s.fonte, "sigef");
  assert.equal(s.codigo, "sig-1");
  assert.deepEqual(s.sobrepostos.map((x) => x.codigo), ["CE-CA"]);
  // mesma prioridade: a menor área
  const outroAtivo = Object.assign({}, pendente, { codigo: "CE-AT2", situacao: "AT" });
  assert.equal(I.escolher(lev(resultado("car", [ativo, outroAtivo]), null), PLAT, PLON, TAB).codigo, "CE-AT2");
});

test("I6: sem polígono, janela de 1.000 m com o motivo de cada fonte", () => {
  const sem = I.escolher(lev({ id: "car", situacao: "falhou", motivo: "HTTP500" }, resultado("sigef", [])), PLAT, PLON, TAB);
  assert.equal(sem.situacao, "janela");
  assert.equal(sem.fonte, "janela");
  assert.deepEqual(sem.motivos, { car: "sem resposta do serviço", sigef: "nenhum imóvel no ponto" });
  const g = sem.geometria[0][0];
  assert.ok(Math.abs((g[1][0] - g[0][0]) * KX(PLAT) - 1000) < 1e-6, "1.000 m no elipsoide");
  assert.ok(Math.abs((g[2][1] - g[1][1]) * KY(PLAT) - 1000) < 1e-6);
  assert.ok(Math.abs(sem.area_ha - 100) < 1e-4, String(sem.area_ha));
  assert.equal(sem.codigo, null);
  const semGeo = I.escolher(lev(resultado("car", [], { n: 1 }), null), PLAT, PLON, TAB);
  assert.deepEqual(semGeo.motivos, { car: "a resposta não trouxe a geometria", sigef: "não consultado" });
  const longe = I.escolher(lev(resultado("car", [{ codigo: "X", situacao: "AT", area_declarada_ha: 1, modulos_fiscais: 1, geometria: quadrado(0, 0, 0.001) }]), null), PLAT, PLON, TAB);
  assert.equal(longe.motivos.car, "nenhum polígono contém o ponto");
  // polígono grande demais (P6) não é zoneado
  const enorme = { codigo: "G", situacao: "AT", area_declarada_ha: 99999, modulos_fiscais: 900, geometria: quadrado(PLON - 1, PLAT - 1, 2) };
  const g6 = I.escolher(lev(resultado("car", [enorme]), null), PLAT, PLON, TAB);
  assert.equal(g6.situacao, "janela");
  assert.ok(g6.alertas.some((a) => /25\.000 ha/.test(a)), g6.alertas.join(" | "));
});

/* ---------------------------------------------------------------------- zoneamento (I7 a I13) -- */
/* Relevo sintético na janela do app: plano com declive (m/m) ao longo de x; ou declive diferente a oeste do ponto. */
function terreno(lat, lon, declive, oeste) {
  const geo = T.tilesTerreno(lat, lon), alt = new Array(geo.lado * geo.lado);
  for (let i = 0; i < geo.lado; i++) {
    for (let j = 0; j < geo.lado; j++) {
      const d = oeste !== undefined && j < geo.c ? oeste : declive;
      const base = oeste !== undefined && j >= geo.c ? oeste * geo.mpp * geo.c + declive * geo.mpp * (j - geo.c) : d * geo.mpp * j;
      alt[i * geo.lado + j] = 300 + base;
    }
  }
  return { geo: { z: geo.z, mpp: geo.mpp, x0: geo.x0, y0: geo.y0, lado: geo.lado }, alturas: alt };
}
function janela(lat, lon) { return I.escolher(lev(resultado("car", []), resultado("sigef", [])), lat, lon, TAB); }
function zona(extra) {
  return I.zonear(Object.assign({ imovel: janela(PLAT, PLON), lat: PLAT, lon: PLON, terreno: terreno(PLAT, PLON, 0),
    trechos: [], uf: "CE", semiarido: true, vegetacao: "Savana-Estépica Arborizada" }, extra || {}), TAB);
}
function classe(z, c) { return z.classes.find((x) => x.codigo === c); }
function grade(z) {
  return z.grade.linhas.map((l) => { const lin = []; l.forEach((p) => { for (let k = 0; k < p[1]; k++) lin.push(p[0]); }); return lin; });
}

test("I7: grade de células de 10 m na janela de 1 km", () => {
  const z = zona({ uf: null });
  assert.equal(z.situacao, "ok");
  assert.equal(z.celula_m, 10);
  assert.equal(z.grade.nx, 100);
  assert.equal(z.grade.ny, 100);
  assert.equal(classe(z, 6).celulas, 10000, "plano: tudo lavoura anual");
  assert.ok(Math.abs(z.area_celulas_ha - 100) < 1e-9);
  assert.equal(z.cobertura_relevo_pct, 100);
  assert.equal(z.fonte, "janela");
  assert.ok(z.limitacoes.includes(TAB.textos.limitacoes.janela));
});

test("I8: classes pelo declive num plano inclinado", () => {
  [[0.03, 6], [0.049, 6], [0.051, 5], [0.149, 5], [0.151, 4], [0.46, 4], [0.47, 3], [0.99, 3], [1.01, 2]].forEach(([s, c]) => {
    const z = zona({ terreno: terreno(PLAT, PLON, s), vegetacao: null, uf: null });
    assert.equal(classe(z, c).celulas, 10000, s + " → classe " + c);
    assert.ok(Math.abs(z.declive.medio_pct - 100 * s) < 1e-6, String(z.declive.medio_pct));
  });
  const fora = zona({ terreno: null });
  assert.equal(classe(fora, 8).celulas, 10000);
  assert.equal(fora.cobertura_relevo_pct, 0);
});

/* Trecho reto norte-sul 2 m a leste do ponto: os centros das células ficam a 3, 7, 13, 17, 23, 27, 33 e 37 m do eixo. */
const DX = 2 / (Math.cos(PLAT * RAD) * RAD * R);
const RIO = [{ codigo: 1, rio: "Riacho de teste", strahler: 2, caminhos: [[[PLON + DX, PLAT - 0.02], [PLON + DX, PLAT + 0.02]]] }];

test("I9: APP de 30 m em volta de um trecho reto; sem BHO, sem APP e com aviso", () => {
  const z = zona({ trechos: RIO });
  assert.equal(classe(z, 1).celulas, 600, "6 colunas de 10 m (até 27 m do eixo) × 100 linhas");
  assert.ok(Math.abs(classe(z, 1).ha - 6) < 1e-9);
  assert.ok(Math.abs(z.drenagem_m - 1000) <= 5, String(z.drenagem_m));
  assert.equal(z.trechos_desenho.length, 1);
  const sem = zona({ trechos: null });
  assert.equal(classe(sem, 1).celulas, 0);
  assert.ok(sem.limitacoes.includes(TAB.textos.limitacoes.sem_drenagem));
  assert.ok(!sem.limitacoes.includes(TAB.textos.limitacoes.drenagem));
  assert.ok(z.limitacoes.includes(TAB.textos.limitacoes.drenagem));
});

test("I10: percentual da Reserva Legal (art. 12) e Amazônia Legal (art. 3º, I)", () => {
  const rl = (uf, lat, lon, veg) => I.reservaLegal(uf, lat, lon, veg, TAB);
  assert.equal(rl("CE", -5, -40, "Savana-Estépica").percentual, 20);
  assert.equal(rl("CE", -5, -40, null).base, "art. 12, II");
  assert.equal(rl("MT", -12, -55, "Floresta Ombrófila Aberta").percentual, 80);
  assert.equal(rl("MT", -15, -55, "Savana Arborizada").percentual, 35);
  assert.equal(rl("RR", 3, -61, "Savana-Estépica Parque").percentual, 20);
  assert.equal(rl("MA", -4, -45, "Floresta Estacional").percentual, 80, "MA a oeste de 44° W");
  assert.equal(rl("MA", -4, -43, "Floresta Estacional").percentual, 20, "MA a leste de 44° W");
  assert.equal(rl("TO", -10, -48, "Savana").percentual, 35, "TO ao norte de 13° S");
  assert.equal(rl("TO", -14, -48, "Savana").percentual, 20);
  assert.equal(rl("GO", -12.5, -49, "Savana").amazonia_legal, true);
  const semVeg = rl("PA", -3, -52, null);
  assert.equal(semVeg.percentual, null);
  assert.equal(semVeg.motivo, TAB.textos.sem_vegetacao);
  assert.equal(rl(null, -3, -52, "Floresta").percentual, null);
  assert.equal(rl(null, -3, -52, "Floresta").motivo, TAB.textos.motivo_uf);
});

test("I11: Reserva Legal sugerida pela fragilidade e pela proximidade da drenagem", () => {
  const z = zona({ trechos: RIO });
  const n = Math.ceil(0.2 * z.area_ha * 1e4 / 100);
  assert.equal(z.rl.percentual, 20);
  assert.ok(Math.abs(z.rl.exigida_ha - 0.2 * z.area_ha) < 1e-9);
  assert.equal(classe(z, 7).celulas, n);
  assert.ok(Math.abs(z.rl.sugerida_ha - n / 100) < 1e-9);
  assert.deepEqual(Object.keys(z.rl.origem), ["6"]);
  // as escolhidas são as colunas mais perto do rio
  const g = grade(z), colunas = new Set();
  g.forEach((lin) => lin.forEach((c, j) => { if (c === 7) colunas.add(j); }));
  const lista = Array.from(colunas).sort((a, b) => a - b);
  assert.deepEqual(lista, [...Array(10).keys()].map((k) => 37 + k).concat([...Array(10).keys()].map((k) => 53 + k)));
  // fragilidade primeiro: com o oeste em 60% (uso restrito), a RL sai de lá
  const f = zona({ terreno: terreno(PLAT, PLON, 0, 0.6) });
  assert.deepEqual(Object.keys(f.rl.origem), ["3"]);
  assert.ok(classe(f, 3).celulas > 0);
  // sem percentual (Amazônia Legal sem vegetação), sem sugestão
  const a = zona({ uf: "PA", vegetacao: null });
  assert.equal(a.rl.percentual, null);
  assert.equal(a.rl.exigida_ha, null);
  assert.equal(classe(a, 7).celulas, 0);
});

test("I12: art. 15, art. 67 e faixa do art. 61-A pelos módulos fiscais", () => {
  const imovel = Object.assign({}, janela(PLAT, PLON), { fonte: "car", situacao: "ok", codigo: "CE-X", modulos_fiscais: 2.0486 });
  const z = zona({ trechos: RIO, imovel: imovel });
  assert.ok(Math.abs(z.rl.falta_art15_ha - (z.rl.exigida_ha - 6)) < 1e-9);
  assert.equal(z.rl.art67, true);
  assert.equal(z.consolidada.faixa_m, 15);
  assert.equal(z.consolidada.texto, TAB.consolidada[2].texto);
  assert.ok(Math.abs(z.consolidada.ha - 3) < 1e-9, String(z.consolidada.ha));
  const m15 = zona({ trechos: RIO, imovel: Object.assign({}, imovel, { modulos_fiscais: 1.5 }) });
  assert.equal(m15.consolidada.faixa_m, 8);
  assert.ok(Math.abs(m15.consolidada.ha - 2) < 1e-9);
  const grande = zona({ trechos: RIO, imovel: Object.assign({}, imovel, { modulos_fiscais: 6 }) });
  assert.equal(grande.consolidada.faixa_m, null);
  assert.equal(grande.consolidada.ha, null);
  assert.equal(grande.rl.art67, false);
  assert.equal(zona({ trechos: RIO }).consolidada, null, "janela: sem módulos fiscais");
});

test("I13: corridas reconstroem a grade e as áreas fecham; uso indicado ajustado ao semiárido", () => {
  const z = zona({ trechos: RIO, terreno: terreno(PLAT, PLON, 0.02, 0.6) });
  const g = grade(z);
  assert.equal(g.length, z.grade.ny);
  g.forEach((lin) => assert.equal(lin.length, z.grade.nx));
  const conta = {};
  g.forEach((lin) => lin.forEach((c) => { conta[c] = (conta[c] || 0) + 1; }));
  z.classes.forEach((c) => assert.equal(c.celulas, conta[c.codigo] || 0, "classe " + c.codigo));
  const soma = z.classes.reduce((t, c) => t + c.ha, 0);
  assert.ok(Math.abs(soma - z.area_celulas_ha) < 1e-9);
  assert.ok(Math.abs(z.classes.reduce((t, c) => t + c.pct, 0) - 100) < 1e-9);
  assert.ok(classe(z, 6).uso.endsWith(TAB.textos.semiarido));
  assert.ok(!classe(zona({ semiarido: false }), 6).uso.includes("semiárido"));
  assert.ok(z.altitude.max_m > z.altitude.min_m);
  z.limitacoes.concat(z.alertas).forEach((t) => assert.ok(!/aprovad|regular[^i]/i.test(t), t));
});

test("I14: desenho em SVG só com números e cores da tabela", () => {
  const z = zona({ trechos: RIO });
  const s = I.svg(z, { largura: 320 });
  assert.ok(s.startsWith("<svg "), s.slice(0, 40));
  assert.ok(s.includes('width="320"'));
  assert.ok(s.includes("rgb(168,210,120)") && s.includes("rgb(70,130,200)"));
  assert.ok(!/Riacho|script|&|on[a-z]+=/i.test(s), "nada vindo das fontes");
  assert.ok(/^[<>\/="a-zA-Z0-9 .,:;#()\-]+$/.test(s), "só números, cores e marcação");
  const d = I.desenho(z);
  assert.equal(d.nx, z.grade.nx);
  assert.ok(d.retangulos.length > 0 && d.contorno.length === 1 && d.drenagem.length === 1);
  assert.ok(Math.abs(d.ponto[0] - 50) < 1e-6 && Math.abs(d.ponto[1] - 50) < 1e-6, String(d.ponto));
});
