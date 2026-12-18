/* Bases oficiais e cálculos do dossiê (web/agro.js), seções 4.13 a 4.16 e 5.1 de docs/AGROTERRITORIAL_ESPEC.md.
 * Módulo fiscal e classe do imóvel, contexto do município, ET0 FAO-56 (exemplos do boletim conferidos em fao.org em
 * 18/12/2026) e janela do ZARC na tábua de risco do Ceará. Espelha tests/test_agro_bases.py. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./_iniciar");

const { D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const B = D.bases_agro;
const Z = JSON.parse(fs.readFileSync(path.join(WEB, "zarc_ce.json"), "utf8"));
const MILHO = "12015080000011";      // Milho 1ª Safra
const CAJU = "12011780437041";       // Caju Anão Produção (perene)
const ABACAXI = "12010040000041";    // tem ZARC no Ceará, mas não em Crateús

function perto(a, b, tol, msg) { assert.ok(Math.abs(a - b) <= tol, (msg || "") + ": " + a + " ≠ " + b); }
function erro(f, re) { assert.throws(f, (e) => re.test(e.message)); }

/* ----------------------------------------------------------------- 5.1 bases -- */
test("5.1 bases oficiais: contagens e linhas conhecidas", () => {
  const mf = B.modulo_fiscal.municipios;
  assert.equal(Object.keys(mf).length, 5570);
  assert.deepEqual(mf["2304103"], [80, 4], "Crateús");
  assert.deepEqual(mf["5101837"], [90, 4], "Boa Esperança do Norte, incluída pela IE INCRA 6/2025");
  assert.equal(mf["2605459"], undefined, "Fernando de Noronha não tem módulo fiscal");
  assert.equal(B.semiarido.municipios.length, 1477);
  assert.equal(B.sudene.municipios.length, 2074);
  assert.ok(B.semiarido.municipios.every((c) => B.sudene.municipios.indexOf(c) >= 0), "Semiárido dentro da SUDENE");
});

test("5.1 tábua do ZARC do Ceará", () => {
  assert.equal(Z.uf, "CE");
  assert.equal(Z.municipios.length, 184);
  assert.equal(Z.combos.length, 447);
  assert.ok(Z.matriz.every((linha) => linha.length === 184));
  assert.ok(Z.riscos.every((r) => /^[.234]{36}$/.test(r)));
});

/* -------------------------------------------------- 4.13 módulo fiscal e classe -- */
test("4.13 módulo fiscal do município", () => {
  assert.deepEqual(A.moduloFiscal("2304103", B), { cod_ibge: "2304103", mf_ha: 80, fmp_ha: 4 });
  assert.equal(A.moduloFiscal(2304103, B).mf_ha, 80);
  assert.equal(A.moduloFiscal(" 2304103\n", B).cod_ibge, "2304103");
  assert.equal(A.moduloFiscal("2605459", B), null);
  ["230410", "23041030", "23O4103", "\uff12\uff13\uff10\uff14\uff11\uff10\uff13", 230410, 2304103.5, true, null,
    [2304103]].forEach((ruim) => erro(() => A.moduloFiscal(ruim, B), /código do município/));
  erro(() => A.moduloFiscal("2304103", null), /bases oficiais/);
});

test("4.13 classe do imóvel em Crateús, com o alerta das duas casas", () => {
  [[3, 0.0375, "0,04", "abaixo_fmp", "ate_4", false], [320, 4, "4,00", "pequena", "ate_4", false],
    [320.2, 4.0025, "4,00", "media", "4_a_15", true], [1200, 15, "15,00", "media", "4_a_15", false],
    [1200.3, 15.00375, "15,00", "acima_15", "acima_15", true], [1200.8, 15.01, "15,01", "acima_15", "acima_15", false],
  ].forEach(([area, modulos, texto, classe, faixa, alerta]) => {
    const r = A.classeImovel(area, 80, 4);
    perto(r.modulos, modulos, 1e-12, String(area));
    assert.equal(r.modulos_texto, texto);
    assert.equal(r.classe, classe, String(area));
    assert.equal(r.faixa, faixa, String(area));
    assert.equal(r.alertas.some((a) => /duas casas/.test(a)), alerta, String(area));
    assert.match(r.base, /Lei 8\.629\/1993/);
  });
});

test("4.13 classe sem a fração mínima e entradas inválidas", () => {
  const r = A.classeImovel(3, 80, null);
  assert.equal(r.classe, "pequena");
  assert.ok(r.alertas.some((a) => /fração mínima/.test(a)));
  [[[0, 80, 4], /área do imóvel/], [[10, 0, 4], /módulo fiscal/], [[10, 80, 0], /fração mínima/],
    [[10, 80, 81], /fração mínima/], [[true, 80, 4], /área do imóvel/], [[10, "80", 4], /módulo/]]
    .forEach(([args, re]) => erro(() => A.classeImovel(args[0], args[1], args[2]), re));
});

test("4.13 módulos calculados conferem com o CAR", () => {
  const ok = A.conferirModulosCar(163.8851, 80, 2.0486);      // CAR real do ponto de teste
  assert.equal(ok.divergente, false);
  perto(ok.calculados, 2.04856375, 1e-12);
  assert.ok(ok.diferenca_rel < 1e-4);
  const ruim = A.conferirModulosCar(163.8851, 80, 2.3);
  assert.equal(ruim.divergente, true);
  perto(ruim.diferenca_rel, 0.1093201, 1e-6);
  assert.equal(A.conferirModulosCar(101, 100, 1).divergente, false, "1% exato não diverge");
  erro(() => A.conferirModulosCar(10, 80, 0), /módulos fiscais do CAR/);
});

/* ---------------------------------------------------------------- 4.14 contexto -- */
test("4.14 contexto do município", () => {
  const c = A.contextoMunicipio("2304103", B);
  assert.deepEqual([c.mf_ha, c.fmp_ha, c.semiarido, c.sudene], [80, 4, true, true]);
  assert.deepEqual(c.fontes.semiarido, ["ibge_semiarido_2025"]);
  assert.equal(c.base_gerada_em, "2026-12-18");
  const saoLuis = A.contextoMunicipio(2111300, B);
  assert.deepEqual([saoLuis.semiarido, saoLuis.sudene], [false, true], "São Luís: SUDENE sem Semiárido");
  const poa = A.contextoMunicipio("4314902", B);
  assert.deepEqual([poa.mf_ha, poa.semiarido, poa.sudene], [5, false, false]);
  const noronha = A.contextoMunicipio("2605459", B);
  assert.deepEqual([noronha.mf_ha, noronha.fmp_ha, noronha.sudene], [null, null, true]);
  erro(() => A.contextoMunicipio("abc", B), /código do município/);
});

/* -------------------------------------------------------------- 4.15 ET0 FAO-56 -- */
test("4.15 radiação no topo da atmosfera: exemplos 8 e 10 e noite polar", () => {
  const ex8 = A.radiacaoExtraterrestre(-20, 246);            // 3 de setembro, 20°S
  perto(ex8.ra, 32.2, 0.05, "Ra");
  perto(ex8.n_horas, 11.7, 0.05, "N");
  const ex10 = A.radiacaoExtraterrestre(-22.9, 135);         // Rio de Janeiro, 15 de maio
  perto(ex10.ra, 25.1, 0.05, "Ra");
  perto(ex10.n_horas, 10.9, 0.05, "N");
  const polar = A.radiacaoExtraterrestre(80, 355);
  assert.equal(polar.ra, 0);
  assert.equal(polar.n_horas, 0);
  [[91, 100], [-20, 0], [-20, 367], [-20, 1.5], [null, 100]].forEach(([lat, dia]) =>
    assert.throws(() => A.radiacaoExtraterrestre(lat, dia)));
});

test("4.15 fluxo de calor no solo (exemplo 13) e dia 15 de cada mês", () => {
  perto(A.gMensal(14.1, 16.1, 18.8), 0.329, 1e-12, "eq. 43");
  perto(A.gMensal(14.1, 16.1, null), 0.28, 1e-12, "eq. 44");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(A.diaDoMes15),
    [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349]);
  [0, 13, 1.5, "1", true, null].forEach((ruim) => erro(() => A.diaDoMes15(ruim), /mês/));
});

const BANGKOK = { tmax: 34.8, tmin: 25.6, ea: 2.85, u2: 2, rs: 22.65, lat: 13.73, dia_ano: 105, altitude: 2, g: 0.14 };
function bk(extra) { return Object.assign({}, BANGKOK, extra); }

test("4.15 ET0 do exemplo 17 (Bangkok, abril)", () => {
  const r = A.et0Fao56(BANGKOK);
  const esperado = { ra: [38.06, 0.05], n_horas: [12.31, 0.02], rso: [28.54, 0.05], rns: [17.44, 0.01],
    rnl: [3.11, 0.02], rn: [14.33, 0.03], delta: [0.246, 0.001], gama: [0.0674, 0.0002], pressao_kpa: [101.3, 0.05],
    es: [4.42, 0.01], ea: [2.85, 1e-12], et0: [5.72, 0.02] };
  Object.keys(esperado).forEach((k) => perto(r[k], esperado[k][0], esperado[k][1], k));
  assert.equal(r.origem_ea, "informado");
  assert.equal(r.g, 0.14);
  assert.deepEqual(r.alertas, []);
  perto(A.gMensal(29.2, 30.2, null), 0.14, 1e-12, "G do exemplo");
});

test("4.15 ET0: umidade, pressão e alertas", () => {
  const orvalho = A.et0Fao56(bk({ ea: null, tdew: 17 }));
  assert.equal(orvalho.origem_ea, "orvalho");
  perto(orvalho.ea, 1.938, 0.001, "ea pelo orvalho");
  const ur = A.et0Fao56(bk({ tmax: 25, tmin: 18, ea: null, ur_media: 68 }));
  assert.equal(ur.origem_ea, "umidade");
  perto(ur.ea, 1.779, 0.001, "ea pela umidade");
  assert.equal(A.et0Fao56(bk({ tdew: 17, ur_media: 68 })).origem_ea, "orvalho", "orvalho, depois umidade, depois ea");
  const soPressao = A.et0Fao56(bk({ altitude: null, pressao_kpa: 101.3 }));
  perto(soPressao.rso, 0.75 * soPressao.ra, 1e-12, "z = 0 quando só a pressão vem");
  const ambos = A.et0Fao56(bk({ altitude: 500, pressao_kpa: 100 }));
  assert.equal(ambos.pressao_kpa, 100);
  perto(ambos.rso, (0.75 + 2e-5 * 500) * ambos.ra, 1e-12, "Rso pela altitude");
  assert.ok(A.et0Fao56(bk({ rs: 40 })).alertas.some((a) => /céu claro/.test(a)));
  const frio = A.et0Fao56({ tmax: 1, tmin: 0, ur_media: 100, u2: 0, rs: 8, lat: -30, dia_ano: 172, altitude: 0, g: 5 });
  assert.ok(frio.et0 < 0 && frio.alertas.some((a) => /negativa/.test(a)), "não corta para zero sem avisar");
  assert.ok(A.et0Fao56(bk({ rs: 6.3 })).alertas.some((a) => /abaixo de 0,3/.test(a)), "kWh digitado como MJ");
});

test("4.15 ET0: entradas inválidas", () => {
  [[{ tmin: 35 }, /mínima/], [{ u2: -1 }, /vento/], [{ rs: -1 }, /radiação/], [{ lat: 91 }, /latitude/],
    [{ dia_ano: 0 }, /dia do ano/], [{ dia_ano: 366.5 }, /dia do ano/], [{ ea: null }, /ponto de orvalho/],
    [{ ea: null, ur_media: 101 }, /umidade/], [{ altitude: null }, /altitude ou a pressão/],
    [{ altitude: null, pressao_kpa: 0 }, /pressão/], [{ altitude: 9001 }, /altitude/], [{ g: "0" }, /calor/],
    [{ tmax: null }, /máxima/], [{ ea: -0.1 }, /vapor/]].forEach(([mudanca, re]) => erro(() => A.et0Fao56(bk(mudanca)), re));
});

/* ----------------------------------------------------------- 4.16 janela do ZARC -- */
test("4.16 janela do milho em Crateús", () => {
  const r = A.zarcJanela(Z, { geocodigo: "2304103", cultura: MILHO, solo: "AD5", ciclo: 20, manejo: 1 });
  assert.equal(r.situacao, "INDICADO");
  assert.equal(r.solo_da_cultura, "ad");
  assert.equal(r.fonte, "zarc_safra");
  assert.deepEqual(r.cultura, { codigo: MILHO, nome: "Milho 1ª Safra", safra: "2026/2027" });
  assert.equal(r.linhas.length, 1);
  const linha = r.linhas[0];
  assert.equal(linha.portaria, "Port.218_de_10-07-2026");
  assert.deepEqual([linha.ciclo, linha.solo, linha.manejo], [{ codigo: "20", nome: "Grupo I" },
    { codigo: "15", nome: "AD5" }, { codigo: "1", nome: "Sequeiro" }]);
  assert.deepEqual(linha.decendios.slice(0, 8), [null, null, 40, 30, 20, 30, 40, null]);
  assert.ok(linha.decendios.slice(8).every((x) => x === null));
  assert.deepEqual(linha.janelas, [
    { risco: 40, de: 3, ate: 3, texto: "21/01 a 31/01" },
    { risco: 30, de: 4, ate: 4, texto: "01/02 a 10/02" },
    { risco: 20, de: 5, ate: 5, texto: "11/02 a 20/02" },
    { risco: 30, de: 6, ate: 6, texto: "21/02 a 28/02" },
    { risco: 40, de: 7, ate: 7, texto: "01/03 a 10/03" },
  ]);
  assert.match(r.nota, /portaria vigente/);
  assert.match(r.nota, /cultivares/);
});

test("4.16 janela: situações e filtros", () => {
  const base = { geocodigo: 2304103, cultura: MILHO, solo: " ad5 " };
  const com = (extra) => A.zarcJanela(Z, Object.assign({}, base, extra));
  assert.deepEqual(com({}).linhas.map((l) => l.ciclo.codigo), ["20", "21", "22"], "sem ciclo: todos, em ordem");
  assert.equal(com({ solo: "AD1" }).situacao, "SEM_INDICACAO");
  const tipo = com({ solo: 2 });
  assert.equal(tipo.situacao, "SEM_INDICACAO");
  assert.match(tipo.nota, /classe de AD/);
  assert.equal(com({ manejo: 2 }).situacao, "SEM_INDICACAO");
  const abacaxi = com({ cultura: ABACAXI, solo: 2 });
  assert.equal(abacaxi.situacao, "SEM_ZARC_NO_MUNICIPIO");
  assert.equal(abacaxi.fonte, "zarc_perene");
  const nenhuma = com({ cultura: "99999999999999" });
  assert.equal(nenhuma.situacao, "SEM_ZARC_NA_UF");
  assert.equal(nenhuma.cultura, null);
  assert.deepEqual(nenhuma.linhas, []);
  const fora = com({ geocodigo: "4314902" });
  assert.equal(fora.situacao, "FORA_DO_SNAPSHOT");
  assert.match(fora.nota, /Painel de Indicação de Riscos/);
  const caju = A.zarcJanela(Z, { geocodigo: "2304103", cultura: CAJU, solo: 3, ciclo: "13", manejo: 1 });
  assert.equal(caju.solo_da_cultura, "tipo");
  assert.deepEqual(caju.linhas[0].janelas, [{ risco: 20, de: 1, ate: 36, texto: "01/01 a 31/12" }]);
});

test("4.16 janela: entradas inválidas", () => {
  const base = { geocodigo: "2304103", cultura: MILHO, solo: "AD5" };
  [[{ solo: "AD7" }, /solo/], [{ solo: 4 }, /solo/], [{ solo: null }, /solo/], [{ ciclo: 99 }, /ciclo/],
    [{ manejo: 3 }, /manejo/], [{ geocodigo: "230410" }, /código do município/], [{ cultura: " " }, /cultura/],
    [{ cultura: 12015080000011 }, /cultura/]]
    .forEach(([mudanca, re]) => erro(() => A.zarcJanela(Z, Object.assign({}, base, mudanca)), re));
  erro(() => A.zarcJanela(null, base), /tábua do ZARC/);
});
