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

/* ------------------------------------------------- glebas, GeoJSON, entrada do app e curvas (I17 a I20) -- */
/* Relevo com colinas, para as classes de declive formarem manchas. */
function colinas(lat, lon) {
  const t = terreno(lat, lon, 0);
  for (let i = 0; i < t.geo.lado; i++) {
    for (let j = 0; j < t.geo.lado; j++) t.alturas[i * t.geo.lado + j] = 300 + 22 * Math.sin(i / 3.1) * Math.cos(j / 3.7) + 0.4 * j;
  }
  return t;
}
/* Manchas da grade por união de vizinhos de lado, sem usar o código do módulo: [{ codigo, celulas: Set de "i,j" }]. */
function manchas(g) {
  const pai = new Map(), chave = (i, j) => i + "," + j;
  const raiz = (k) => { while (pai.get(k) !== k) { pai.set(k, pai.get(pai.get(k))); k = pai.get(k); } return k; };
  g.forEach((lin, i) => lin.forEach((c, j) => { if (c >= 1 && c <= 7) pai.set(chave(i, j), chave(i, j)); }));
  g.forEach((lin, i) => lin.forEach((c, j) => {
    if (c < 1 || c > 7) return;
    if (j && lin[j - 1] === c) pai.set(raiz(chave(i, j)), raiz(chave(i, j - 1)));
    if (i && g[i - 1][j] === c) pai.set(raiz(chave(i, j)), raiz(chave(i - 1, j)));
  }));
  const out = new Map();
  pai.forEach((_, k) => {
    const r = raiz(k), [i, j] = k.split(",").map(Number);
    if (!out.has(r)) out.set(r, { codigo: g[i][j], celulas: new Set() });
    out.get(r).celulas.add(k);
  });
  return Array.from(out.values());
}
function zonaVariada(extra) { return zona(Object.assign({ trechos: RIO, terreno: colinas(PLAT, PLON) }, extra || {})); }

test("I17: glebas são as manchas de mesma classe ligadas pelos lados, da maior para a menor, com os fragmentos somados", () => {
  const z = zonaVariada(), g = grade(z), ms = manchas(g), G = z.glebas;
  assert.equal(TAB.glebas.minimo_ha, 1);
  assert.equal(G.minimo_ha, 1);
  const grandes = ms.filter((m) => m.celulas.size >= 100).sort((a, b) => b.celulas.size - a.celulas.size);
  assert.ok(grandes.length >= 4 && ms.length > grandes.length, "o caso tem manchas e fragmentos: " + grandes.length + " de " + ms.length);
  assert.equal(G.lista.length, Math.min(grandes.length, TAB.glebas.maximo));
  assert.deepEqual(G.lista.map((x) => x.celulas), grandes.slice(0, G.lista.length).map((m) => m.celulas.size));
  assert.deepEqual(G.lista.map((x) => x.n), G.lista.map((_, i) => i + 1));
  const listadas = G.lista.reduce((s, x) => s + x.celulas, 0), todas = ms.reduce((s, m) => s + m.celulas.size, 0);
  assert.equal(G.demais.n, ms.length - G.lista.length);
  assert.ok(Math.abs(G.demais.ha - (todas - listadas) / 100) < 1e-9);
  G.lista.forEach((x) => {
    assert.ok(Math.abs(x.ha - x.celulas / 100) < 1e-9);
    assert.ok(Math.abs(x.pct - x.celulas / 100) < 1e-9, "a janela tem 10.000 células: pct = células ÷ 100");
    const i = Math.floor((z.grade.lat0 - x.lat) / z.grade.dlat), j = Math.floor((x.lon - z.grade.lon0) / z.grade.dlon);
    const m = ms.find((k) => k.celulas.has(i + "," + j));
    assert.equal(m.codigo, x.codigo, "o ponto de referência cai numa célula da classe");
    assert.equal(m.celulas.size, x.celulas, "e na própria gleba");
    // folga: o maior quadrado de células em volta que cabe na gleba, e nenhum outro ponto da gleba tem quadrado maior
    const cabe = (a, b, r) => { for (let p = -r; p <= r; p++) for (let q = -r; q <= r; q++) if (!m.celulas.has((a + p) + "," + (b + q))) return false; return true; };
    const r = Math.round(x.folga_m / 10 - 0.5);
    assert.ok(Math.abs(x.folga_m - (r + 0.5) * 10) < 1e-9, "folga = (d − 0,5) × célula, com d = raio + 1");
    assert.ok(cabe(i, j, r) && !cabe(i, j, r + 1), "gleba " + x.n + ", raio " + r);
    m.celulas.forEach((k) => { const [a, b] = k.split(",").map(Number); assert.ok(!cabe(a, b, r + 1), "não há ponto mais interno"); });
    if ([4, 5, 6].includes(x.codigo)) assert.equal(x.amostras, Math.ceil(x.ha / 10 - 1e-9));
    else assert.equal(x.amostras, null, "APP, uso restrito e Reserva Legal não pedem amostra de fertilidade");
    assert.ok(x.declive_medio_pct >= 0);
  });
  // o ponto da amostra está no centro da janela, a 2 m do rio: APP
  assert.equal(z.ponto_classe, 1);
  assert.deepEqual(G.lista.filter((x) => x.com_ponto).map((x) => x.codigo), [1]);
});

test("I17: imóvel pequeno baixa o mínimo para 10% da área; sem relevo não há gleba; o limite de 20 vale", () => {
  const pequeno = { codigo: "P", situacao: "AT", area_declarada_ha: null, modulos_fiscais: 0.1, geometria: quadrado(PLON - 0.0009, PLAT - 0.0009, 0.0018) };
  const z = zona({ imovel: I.escolher(lev(resultado("car", [pequeno]), null), PLAT, PLON, TAB) });
  assert.ok(z.area_ha > 3 && z.area_ha < 5, String(z.area_ha));
  assert.ok(Math.abs(z.glebas.minimo_ha - 0.1 * z.area_celulas_ha) < 1e-9);
  assert.equal(z.glebas.lista.reduce((s, x) => s + x.celulas, 0), z.classes.reduce((s, c) => s + c.celulas, 0));
  const sem = zona({ terreno: null });
  assert.deepEqual(sem.glebas.lista, []);
  assert.deepEqual(sem.glebas.demais, { n: 0, ha: 0 });
  assert.equal(sem.ponto_classe, 8);
  const TAB3 = Object.assign({}, TAB, { glebas: Object.assign({}, TAB.glebas, { maximo: 3 }) });
  const base = { imovel: janela(PLAT, PLON), lat: PLAT, lon: PLON, terreno: colinas(PLAT, PLON), trechos: RIO, uf: "CE", semiarido: true, vegetacao: null };
  const tres = I.zonear(base, TAB3), todas = I.zonear(base, TAB);
  assert.equal(tres.glebas.lista.length, 3);
  assert.deepEqual(tres.glebas.lista, todas.glebas.lista.slice(0, 3));
  assert.equal(tres.glebas.demais.n, todas.glebas.demais.n + todas.glebas.lista.length - 3);
});

test("I23: a consulta nova só perde para a anterior quando um serviço não respondeu", () => {
  const nova = (op) => Object.assign({ situacao: "ok", fonte: "car", imovel: { motivos: { car: null, sigef: TAB.textos.motivo_nenhum } }, declive: { medio_pct: 5 }, drenagem_disponivel: true }, op);
  const anterior = nova({ marca: "anterior" }), fica = (n, a = anterior) => I.preferir(n, a, TAB) === a, SEM = TAB.textos.motivo_sem_resposta;
  const janelaPor = (motivo) => nova({ fonte: "janela", imovel: { motivos: { car: motivo, sigef: TAB.textos.motivo_nenhum } } });
  // sem perda, ou sem anterior que sirva, vale a nova
  assert.ok(!fica(nova()));
  for (const a of [null, undefined, { situacao: "falhou" }, { situacao: "sem_celulas" }]) assert.notEqual(I.preferir(janelaPor(SEM), a, TAB), a);
  // o SICAR respondeu que não há polígono: a mudança é do cadastro, e não uma falha
  assert.ok(!fica(janelaPor(TAB.textos.motivo_nenhum)));
  assert.ok(fica(janelaPor(SEM)));
  assert.ok(fica(nova({ fonte: "sigef", imovel: { motivos: { car: SEM, sigef: null } } })), "o CAR vem antes do SIGEF e não respondeu");
  assert.ok(!fica(nova({ fonte: "sigef", imovel: { motivos: { car: TAB.textos.motivo_fora, sigef: null } } })));
  assert.ok(fica(nova({ declive: null })));
  assert.ok(fica(nova({ drenagem_disponivel: false })));
  assert.ok(fica({ situacao: "falhou", motivo: "x" }));
  assert.ok(!fica(nova({ declive: null }), nova({ declive: null })), "a anterior também não tinha relevo");
  assert.ok(!fica({ situacao: "sem_celulas" }), "polígono novo menor que uma célula é resposta do cadastro");
});

/* Área com sinal de um anel em graus (positiva no sentido anti-horário, com o norte para cima). */
const sinal = (a) => a.slice(1).reduce((s, p, i) => s + a[i][0] * p[1] - p[0] * a[i][1], 0) / 2;

test("I18: GeoJSON do imóvel, das glebas, dos fragmentos e dos pontos, com a área das glebas conferida no elipsoide", () => {
  const z = zonaVariada(), j = JSON.parse(JSON.stringify(I.geojson(z, { criado_em: "2026-12-16T15:00:00Z", app: "GeoMaker Solo" })));
  assert.equal(j.type, "FeatureCollection");
  const tipo = (t) => j.features.filter((f) => f.properties.tipo === t);
  assert.equal(tipo("imovel").length, 1);
  assert.equal(tipo("gleba").length, z.glebas.lista.length);
  assert.equal(tipo("ponto_de_referencia").length, z.glebas.lista.length);
  assert.equal(tipo("curso_dagua").length, 1);
  assert.equal(tipo("amostra").length, 1);
  assert.deepEqual(tipo("amostra")[0].geometry.coordinates, [PLON, PLAT]);
  // o QGIS mostra o campo "name" como título de cada feição
  j.features.forEach((f) => assert.ok(typeof f.properties.name === "string" && f.properties.name.length > 3, f.properties.tipo));
  assert.equal(tipo("gleba")[0].properties.name, "Gleba 1: " + classe(z, z.glebas.lista[0].codigo).nome);
  assert.match(j.nota, /não é desmembramento, loteamento nem georreferenciamento/);
  let soma = 0;
  tipo("gleba").forEach((f, k) => {
    const x = z.glebas.lista[k];
    assert.equal(f.geometry.type, "Polygon");
    f.geometry.coordinates.forEach((a, i) => {
      assert.ok(a.length >= 5 && a[0][0] === a[a.length - 1][0] && a[0][1] === a[a.length - 1][1], "anel fechado");
      assert.ok(i ? sinal(a) < 0 : sinal(a) > 0, "externo anti-horário, buraco horário (RFC 7946)");
      a.forEach((p) => p.forEach((v) => assert.equal(v, Number(v.toFixed(7)))));
    });
    const ha = I.areaHa([f.geometry.coordinates], TAB.elipsoide);
    assert.ok(Math.abs(ha / x.ha - 1) < 1e-3, "gleba " + x.n + ": " + ha + " × " + x.ha);
    assert.ok(I.contem([f.geometry.coordinates], x.lon, x.lat), "o ponto de referência fica dentro do contorno");
    assert.equal(f.properties.n, x.n);
    assert.equal(f.properties.classe, x.codigo);
    assert.equal(f.properties.uso, classe(z, x.codigo).nome);
    soma += ha;
  });
  tipo("fragmentos").forEach((f) => { assert.equal(f.geometry.type, "MultiPolygon"); soma += I.areaHa(f.geometry.coordinates, TAB.elipsoide); });
  assert.ok(Math.abs(soma / z.area_celulas_ha - 1) < 1e-3, "glebas e fragmentos cobrem a área: " + soma);
});

test("I18: gleba com buraco que encosta na borda sai como anel externo e buraco, sem anel que se cruza", () => {
  // moldura 3 × 3 com o centro de outra classe e uma ponta que toca só pela quina
  const g = [[6, 6, 6, 0], [6, 5, 6, 0], [6, 6, 0, 6], [0, 0, 6, 6]];
  const aneis = I.contornos(g.map((l) => l.map((c) => [c, 1])), 4, 4);
  const seis = aneis.filter((a) => a.codigo === 6).sort((a, b) => b.celulas - a.celulas);
  assert.deepEqual(seis.map((a) => a.celulas), [7, 3], "ligação só pelos lados: a quina não junta");
  assert.equal(seis[0].aneis.length, 2);
  const area = (a) => a.slice(1).reduce((s, p, i) => s + a[i][0] * p[1] - p[0] * a[i][1], 0) / 2;
  assert.equal(area(seis[0].aneis[0]), -8, "em células com y para o sul, o anel externo é horário na conta e anti-horário no mapa");
  assert.equal(area(seis[0].aneis[1]), 1);
  seis[0].aneis.concat(seis[1].aneis).forEach((a) => {
    const v = a.slice(1).map(String);
    assert.equal(new Set(v).size, v.length, "nenhum vértice repetido no anel: " + v.join(" "));
  });
});

test("I19: analisar monta a entrada com o levantamento, o relevo e a bacia, e avisa do raio da BHO", () => {
  const veg = { id: "vegetacao", situacao: "ok", n: 1, dados: { legenda: "Agropecuária", original: "Savana-Estépica Arborizada" } };
  const cadastro = { codigo: "CE-1", situacao: "AT", area_declarada_ha: 490, modulos_fiscais: 6, geometria: quadrado(PLON - 0.01, PLAT - 0.01, 0.02) };
  const bacia = { situacao: "ok", trechos_ok: true, trechos: RIO, raio_m: 4300 };
  const relevo = colinas(PLAT, PLON);
  const t = { lat: PLAT, lon: PLON, lev: { municipio: { nome: "Crateús", uf: "CE", ibge: "2304103" }, resultados: [resultado("car", [cadastro]), veg] },
    geo: { bacia }, grade: relevo };
  const z = I.analisar(t, { semiarido: true }, TAB);
  assert.equal(z.situacao, "ok");
  assert.equal(z.fonte, "car");
  const direto = I.zonear({ imovel: I.escolher(t.lev, PLAT, PLON, TAB), lat: PLAT, lon: PLON, terreno: relevo, trechos: RIO, raio_drenagem_m: 4300,
    uf: "CE", semiarido: true, vegetacao: "Savana-Estépica Arborizada" }, TAB);
  assert.ok(z.curvas.linhas.length > 0);
  const semCurvas = Object.assign({}, z);
  delete semCurvas.curvas;
  assert.deepEqual(semCurvas, direto);
  assert.ok(!z.alertas.some((a) => /raio/.test(a)), "o imóvel cabe no raio da BHO");
  const curto = I.analisar(Object.assign({}, t, { geo: { bacia: Object.assign({}, bacia, { raio_m: 1000 }) } }), { semiarido: true }, TAB);
  assert.ok(curto.alertas.some((a) => /raio de 1 km do ponto/.test(a) && /cursos d'água/.test(a)), curto.alertas.join(" | "));
  // a BHO que não respondeu não vira "sem rio"
  [null, { bacia: null }, { bacia: Object.assign({}, bacia, { trechos_ok: false }) }, { bacia: { situacao: "falhou" } }].forEach((geo) => {
    const s = I.analisar(Object.assign({}, t, { geo }), {}, TAB);
    assert.equal(s.drenagem_disponivel, false);
    assert.ok(s.limitacoes.includes(TAB.textos.limitacoes.sem_drenagem));
  });
  // sem camadas e sem relevo: janela, com os motivos
  const nada = I.analisar({ lat: PLAT, lon: PLON, lev: null, geo: null, grade: null }, {}, TAB);
  assert.equal(nada.fonte, "janela");
  assert.deepEqual(nada.imovel.motivos, { car: "não consultado", sigef: "não consultado" });
  assert.equal(nada.curvas, null);
  assert.equal(nada.rl.percentual, null);
});

test("I20: curvas de nível: retas no plano inclinado e anéis fechados no cone", () => {
  const t = terreno(PLAT, PLON, 0.05), G = t.geo, n2 = 256 * 2 ** G.z, caixa = janela(PLAT, PLON).geometria[0][0];
  const cx = [caixa[0][0], caixa[0][1], caixa[2][0], caixa[2][1]];
  const c = I.curvas(t, cx, TAB);
  assert.equal(c.intervalo_m, TAB.curvas.intervalos[0]);
  const lonDe = (j) => (G.x0 + j + 0.5) / n2 * 360 - 180;
  assert.ok(c.linhas.length >= 5);
  c.linhas.forEach((l) => {
    assert.equal(l.altitude_m % c.intervalo_m, 0);
    const esperado = lonDe((l.altitude_m - 300) / (0.05 * G.mpp));
    l.pontos.forEach((p) => assert.ok(Math.abs(p[0] - esperado) < 2e-6, l.altitude_m + " m: " + p[0] + " × " + esperado));
    const lats = l.pontos.map((p) => p[1]);
    assert.ok(Math.max(...lats) >= cx[3] && Math.min(...lats) <= cx[1], "a curva atravessa a caixa");
  });
  // cone com o topo no meio da janela do relevo
  const cone = terreno(PLAT, PLON, 0), m = Math.floor(G.lado / 2);
  for (let i = 0; i < G.lado; i++) for (let j = 0; j < G.lado; j++) cone.alturas[i * G.lado + j] = 500 - 4 * Math.hypot(i - m, j - m);
  const latDe = (i) => Math.atan(Math.sinh(Math.PI * (1 - 2 * (G.y0 + i + 0.5) / n2))) / RAD;
  const larga = [lonDe(m - 20), latDe(m + 20), lonDe(m + 20), latDe(m - 20)];
  const k = I.curvas(cone, larga, TAB), aneis = k.linhas.filter((l) => l.altitude_m >= 440 && l.altitude_m < 500);
  assert.ok(aneis.length >= 3, k.linhas.map((l) => l.altitude_m).join(" "));
  aneis.forEach((l) => {
    assert.deepEqual(l.pontos[0], l.pontos[l.pontos.length - 1], "anel fechado");
    const raio = (500 - l.altitude_m) / 4;
    l.pontos.forEach((p) => {
      const x = (p[0] + 180) / 360 * n2 - G.x0 - 0.5, la = p[1] * RAD;
      const y = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n2 - G.y0 - 0.5;
      assert.ok(Math.abs(Math.hypot(x - m, y - m) - raio) < 0.13, "raio de " + raio + " pixels");
    });
  });
  assert.equal(I.curvas(null, cx, TAB), null);
  const plano = I.curvas(terreno(PLAT, PLON, 0), cx, TAB);
  assert.deepEqual(plano.linhas, []);
});
