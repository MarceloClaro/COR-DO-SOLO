/* Fontes online do dossiê (web/agro.js), seção 10 de docs/AGROTERRITORIAL_ESPEC.md.
 * Lista do MMA/INPE pelo CAR, clima mensal da NASA POWER com a ET0, água disponível do SoilGrids, produção do município
 * (IBGE, PAM) e taxas de referência (BCB, SGS), sobre as respostas reais gravadas em 18/12/2026 no ponto de teste de
 * Crateús (tests/agro/online/). Espelha tests/test_agro_online.py. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, WEB, RAIZ } = require("./_iniciar");

const { territorio: T, D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const M = require(path.join(WEB, "meteorologia.js"));
const REG = D.agro;
const ONLINE = path.join(RAIZ, "tests", "agro", "online");
const CAPTURAS = JSON.parse(fs.readFileSync(path.join(ONLINE, "capturas.json"), "utf8"));
const RESP = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
const HOJE = "2026-12-18";
const CAR_CONSTA = "AC-1200013-216D04BF92C04FBEAA086058D52739C6";
const CAR_CRATEUS = "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2";

function bruto(nome) { return fs.readFileSync(path.join(ONLINE, nome), "utf8"); }
function json(nome) { return JSON.parse(bruto(nome)); }
function copia(x) { return JSON.parse(JSON.stringify(x)); }
function perto(a, b, tol, msg) { assert.ok(Math.abs(a - b) <= tol, (msg || "") + ": " + a + " ≠ " + b); }
function erro(f, re) { assert.throws(f, (e) => re.test(e.message)); }
function levantar(respostas) {
  return T.montar(-5.26, -40.78, Object.keys(respostas).map((id) => T.interpretar(id, respostas[id])), "2026-12-11T12:00:00Z");
}
function wfs(props) { return { type: "FeatureCollection", features: props.map((p) => ({ type: "Feature", geometry: null, properties: p })) }; }
function car(extra) { return Object.assign({}, RESP.car.features[0].properties, extra); }
function req(id) {
  for (const p of REG.perfis) for (const r of p.requisitos) if (r.id === id) return r;
  throw new Error("requisito inexistente: " + id);
}
function fontesLista(resultado, quando, codigo) {
  return { lista_mma: { url: A.urlListaMma(codigo || CAR_CONSTA), consultado_em: quando === undefined ? "2026-12-18T14:00:00Z" : quando,
    resultado } };
}

/* ------------------------------------------------------------------ hosts -- */
test("10 hosts: fetch pelo território e ponte nativa para quem não manda CORS", () => {
  ["rest.isric.org", "servicodados.ibge.gov.br", "api.bcb.gov.br"].forEach((h) => assert.ok(D.territorio.hosts.indexOf(h) >= 0, h));
  ["power.larc.nasa.gov", "terrabrasilis.dpi.inpe.br"].forEach((h) => assert.ok(M.HOSTS.indexOf(h) >= 0, h));
  assert.equal(CAPTURAS["lista_mma_consta.txt"].cors, null, "o INPE não manda CORS");
});

/* ------------------------------------------------------- 10.1 lista do MMA/INPE -- */
test("10.1 endereço da lista do MMA pelo código do CAR", () => {
  assert.equal(A.urlListaMma(CAR_CRATEUS), CAPTURAS["lista_mma_crateus.txt"].url);
  assert.equal(A.urlListaMma(" " + CAR_CRATEUS.toLowerCase() + "\n"), CAPTURAS["lista_mma_crateus.txt"].url);
  ["CE-230410-E3D86FADDA3F40E49546F0A108BBC5A2", "CE2304103E3D86FADDA3F40E49546F0A108BBC5A2",
    "CE-2304103-G3D86FADDA3F40E49546F0A108BBC5A2", "", null, 2304103, [CAR_CRATEUS],
    "ſE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"].forEach((ruim) => erro(() => A.urlListaMma(ruim), /código do CAR/));
});

test("10.1 imóvel que consta, imóvel que não consta e falhas", () => {
  const texto = bruto("lista_mma_consta.txt");
  assert.ok(texto.indexOf("\r\n") >= 0, "resposta real com CRLF");
  const r = A.lerListaMma(texto, CAR_CONSTA);
  assert.deepEqual([r.situacao, r.consta, r.status_car, r.cod_ibge, r.municipio, r.area_ha, r.modulos, r.total_ha, r.poligonos,
    r.processado_em], ["ok", true, "PE", "1200013", "Acrelândia", 7073.6641, 70.0018, 58.93, 9, "2026-11-16 08:38:32"]);
  assert.deepEqual(Object.keys(r.supressao_ha), ["2019", "2020", "2021", "2022", "2023", "2024", "2025", "2026"]);
  assert.equal(r.supressao_ha["2021"], 27.87150005923698);
  assert.deepEqual(A.lerListaMma(texto.replace(/\r\n/g, "\n"), CAR_CONSTA.toLowerCase()), r, "LF e código em minúsculas");
  assert.deepEqual(A.lerListaMma("\ufeff" + texto, CAR_CONSTA), r, "BOM no começo");
  assert.equal(A.lerListaMma(texto.replace("m_fiscal;70.0018", "m_fiscal;70,0018"), CAR_CONSTA).modulos, null);
  assert.equal(bruto("lista_mma_crateus.txt"), "", "o código que não consta devolve corpo vazio");
  assert.deepEqual(A.lerListaMma(" \r\n\ufeff", CAR_CRATEUS), { situacao: "ok", consta: false, codigo_car: CAR_CRATEUS });
  assert.deepEqual(A.lerListaMma(texto, CAR_CRATEUS), { situacao: "falha", motivo: "a resposta é de outro imóvel" });
  assert.deepEqual(A.lerListaMma("<html>Requisição inválida!</html>", CAR_CRATEUS),
    { situacao: "falha", motivo: "resposta sem o código do imóvel" });
  assert.deepEqual(A.lerListaMma(null, CAR_CRATEUS), { situacao: "falha", motivo: "resposta não é texto" });
  erro(() => A.lerListaMma("", "CE-1"), /código do CAR/);
});

test("10.1 triagem do 2-9-17 com a consulta à lista", () => {
  const regra = req("mcr_2_9_17"), op = { data: "2026-12-18", recursos: "controlados" };
  const consta = A.lerListaMma(bruto("lista_mma_consta.txt"), CAR_CONSTA);
  const lev = levantar({ car: wfs([car({ cod_imovel: CAR_CONSTA })]) });
  const sem = A.triagem(regra, lev, HOJE, op, REG);
  assert.equal(sem.estado, "PENDENTE");
  assert.equal(sem.lista_mma, undefined, "sem consulta, nada muda");
  const r = A.triagem(regra, lev, HOJE, op, REG, fontesLista(consta));
  assert.equal(r.estado, "INDICIO_REVISAR");
  ["consta da lista do MMA/INPE", "58,93 ha", "2021: 27,87 ha", "16/11/2026", "18/12/2026", "MCR 2-9-18", "03/01/2028"]
    .forEach((t) => assert.ok(r.nota.indexOf(t) >= 0, t));
  assert.ok(r.nota.indexOf("2022") < 0, "só os anos com supressão");
  assert.equal(r.calculo.inicio, "2028-01-03");
  assert.deepEqual(r.lista_mma, { situacao: "ok", codigo_car: CAR_CONSTA, consta: true, total_ha: 58.93,
    processado_em: "2026-11-16 08:38:32", consultado_em: "2026-12-18T14:00:00Z" });
  const crateus = levantar({ car: RESP.car });
  const nao = A.triagem(regra, crateus, HOJE, op, REG, fontesLista(A.lerListaMma("", CAR_CRATEUS), undefined, CAR_CRATEUS));
  assert.equal(nao.estado, "PENDENTE");
  ["não consta", "15 módulos fiscais", "não prova"].forEach((t) => assert.ok(nao.nota.indexOf(t) >= 0, t));
  const outro = A.triagem(regra, crateus, HOJE, op, REG, fontesLista(consta));
  assert.equal(outro.estado, "PENDENTE");
  assert.ok(outro.nota.indexOf("outro CAR (" + CAR_CONSTA + ")") >= 0);
  const falhou = A.triagem(regra, crateus, HOJE, op, REG, fontesLista({ situacao: "falha", motivo: "tempo esgotado" }, null));
  assert.equal(falhou.estado, "PENDENTE");
  assert.ok(falhou.nota.indexOf("data não registrada falhou (tempo esgotado)") >= 0);
  const semCar = A.triagem(regra, levantar({ car: wfs([]) }), HOJE, Object.assign({ modulos_fiscais: 20 }, op), REG, fontesLista(consta));
  assert.equal(semCar.estado, "INDICIO_REVISAR", "sem CAR no ponto, vale o código consultado");
});

/* -------------------------------------------------------------- 10.2 NASA POWER -- */
test("10.2 endereço do clima mensal", () => {
  assert.equal(A.urlPowerMensal(-5.26, -40.78, 2001, 2025, HOJE), CAPTURAS["power_mensal_2001_2025.json"].url);
  assert.ok(A.urlPowerMensal(0.0078125, -0.0078125, 1984, 2013, HOJE).indexOf("longitude=-0.007813&latitude=0.007813") > 0,
    "seis casas com o toFixed");
  [[1983, 2000], [2001, 2026], [1990, 2020], [2010, 2009], [2001.5, 2010], [true, 2010], ["2001", 2010]]
    .forEach(([a, b]) => erro(() => A.urlPowerMensal(-5.26, -40.78, a, b, HOJE), /anos da série/));
  erro(() => A.urlPowerMensal(91, -40.78, 2001, 2025, HOJE), /latitude/);
  erro(() => A.urlPowerMensal(-5.26, -181, 2001, 2025, HOJE), /longitude/);
  erro(() => A.urlPowerMensal(-5.26, -40.78, 2001, 2025, "18/12/2026"), /data de hoje/);
});

test("10.2 clima mensal e ET0 em Crateús (2001 a 2025)", () => {
  const c = A.climaPower(json("power_mensal_2001_2025.json"));
  assert.deepEqual([c.situacao, c.lat, c.lon, c.altitude_m, c.inicio, c.fim], ["ok", -5.26, -40.78, 438.57, 2001, 2025]);
  assert.ok(c.meses.every((m, i) => m.mes === i + 1 && m.anos === 25));
  perto(c.meses[0].tmax, 32.964, 6e-4, "média das máximas diárias");
  perto(c.meses[0].chuva_mm, 106.2, 0.05, "chuva de janeiro");
  perto(c.meses[1].chuva_mm, c.meses[1].chuva_mm_dia * 28.25, 1e-9, "fevereiro com 28,25 dias");
  const r = A.et0Mensal(c);
  perto(r.meses[0].et0_mm_dia, 5.758, 0.001, "janeiro");
  perto(r.meses[8].et0_mm_dia, 8.8, 0.001, "setembro");
  perto(r.total_et0_mm, 2342.2, 0.1, "ano");
  perto(r.total_chuva_mm, 673.7, 0.1, "chuva do ano");
  assert.ok(r.aviso.indexOf("17%") >= 0 && r.aviso.indexOf("50 km") >= 0);
  const t = c.meses.map((m) => (m.tmax + m.tmin) / 2);
  const jan = A.et0Fao56({ tmax: c.meses[0].tmax, tmin: c.meses[0].tmin, tdew: c.meses[0].tdew, u2: c.meses[0].u2, rs: c.meses[0].rs,
    lat: -5.26, dia_ano: 15, altitude: 438.57, pressao_kpa: c.meses[0].ps, g: A.gMensal(t[11], t[0], t[1]) });
  assert.equal(r.meses[0].et0_mm_dia, jan.et0, "dezembro e janeiro são vizinhos");
});

test("10.2 valor de preenchimento, meses faltando e entradas inválidas", () => {
  const resp = json("power_mensal_1983_1984.json");
  assert.equal(resp.properties.parameter.ALLSKY_SFC_SW_DWN["198301"], -999);
  const c = A.climaPower(resp);
  assert.ok(c.meses.every((m) => m.anos === 1), "1983 sai inteiro: falta a radiação");
  const sem = copia(resp);
  delete sem.properties.parameter.PS;
  assert.deepEqual(A.climaPower(sem), { situacao: "falha", motivo: "resposta da POWER sem os parâmetros pedidos" });
  assert.deepEqual(A.climaPower([]), { situacao: "falha", motivo: "resposta da POWER inválida" });
  const cheio = A.climaPower(json("power_mensal_2001_2025.json"));
  const furado = copia(cheio);
  furado.meses[5] = null;
  const r = A.et0Mensal(furado);
  assert.equal(r.meses[5], null);
  assert.equal(r.total_et0_mm, null);
  assert.ok(r.meses[6].alertas.some((a) => a.indexOf("mês anterior") >= 0), "julho: G = 0 sem junho");
  const ruim = copia(cheio);
  ruim.meses[0].tmin = 99;
  const jan = A.et0Mensal(ruim).meses[0];
  assert.equal(jan.et0_mm_dia, null);
  assert.ok(jan.alertas.some((a) => a.indexOf("mínima maior que a máxima") >= 0));
  [null, { situacao: "falha", motivo: "x" }, Object.assign({}, cheio, { meses: cheio.meses.slice(0, 11) })]
    .forEach((x) => erro(() => A.et0Mensal(x), /climaPower/));
  erro(() => A.et0Mensal(Object.assign({}, cheio, { lat: null })), /latitude/);
});

/* --------------------------------------------------------------- 10.3 SoilGrids -- */
test("10.3 água disponível pelo SoilGrids", () => {
  assert.equal(A.urlSoilgridsAgua(-5.26, -40.78), CAPTURAS["soilgrids_agua.json"].url);
  const resp = json("soilgrids_agua.json");
  const r = A.aguaSoilgrids(resp);
  assert.equal(r.prof_cm, 100);
  assert.equal(r.camadas.length, 5);
  perto(r.camadas[0].ad_mm, 8.55, 1e-9, "0-5 cm");
  perto(r.total_mm, 130.9, 1e-9, "até 100 cm");
  perto(A.aguaSoilgrids(resp, 50).total_mm, 72, 1e-9, "até 50 cm");
  perto(A.aguaSoilgrids(resp, 200).total_mm, 259.9, 1e-9, "até 200 cm");
  assert.ok(r.nota.indexOf("não análise de laboratório") >= 0);
  [0, -5, 201, "100", true, NaN].forEach((p) => erro(() => A.aguaSoilgrids(resp, p), /profundidade/));
  const buraco = copia(resp);
  buraco.properties.layers[1].depths[3].values.mean = null;
  assert.equal(A.aguaSoilgrids(buraco).motivo, "camada 30-60 cm sem valor");
  assert.equal(A.aguaSoilgrids(buraco).total_mm, null);
  perto(A.aguaSoilgrids(buraco, 30).total_mm, 51, 1e-9, "a camada sem valor fica abaixo");
  const semFator = copia(resp);
  delete semFator.properties.layers[0].unit_measure.d_factor;
  assert.deepEqual(A.aguaSoilgrids(semFator), { situacao: "falha", motivo: "resposta do SoilGrids sem d_factor" });
  assert.equal(A.aguaSoilgrids("x").situacao, "falha");
});

/* ---------------------------------------------------------------- 10.4 IBGE, PAM -- */
test("10.4 produção do município em Crateús", () => {
  assert.equal(A.urlPam("2304103", [40122, 40112, 40124, 40330], 5), CAPTURAS["pam_crateus.json"].url);
  assert.ok(A.urlPam(2304103, [40122, "40122", " 40112 "], 3).endsWith("&classificacao=782[40122,40112]"));
  [[], "40122", [40122.5], [true], ["milho"], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]].forEach((p) =>
    erro(() => A.urlPam("2304103", p, 5), /produtos da PAM/));
  [0, 11, 2.5, null].forEach((n) => erro(() => A.urlPam("2304103", [40122], n), /anos da PAM/));
  const r = A.lerPam(json("pam_crateus.json"));
  assert.deepEqual([r.cod_ibge, r.municipio, r.anos.join()], ["2304103", "Crateús (CE)", "2021,2022,2023,2024,2025"]);
  assert.deepEqual(r.produtos.map((p) => p.codigo), ["40122", "40112", "40124", "40330"], "a ordem da resposta, não a numérica");
  const [milho, feijao, soja, caju] = r.produtos;
  perto(milho.rendimento.media, 881.2, 1e-9, "milho");
  assert.equal(milho.rendimento.cv_pct.toFixed(1), "19.0");
  assert.equal(feijao.rendimento.cv_pct.toFixed(1), "24.7");
  assert.equal(soja.rendimento, null);
  assert.equal(soja.valores["2025"].producao_t, 0, "\"-\" vale zero");
  assert.equal(caju.ausentes.length, 25);
  assert.deepEqual(caju.ausentes[0], { ano: "2021", variavel: "area_plantada_ha", simbolo: "...", motivo: "indisponível" });
  assert.ok(r.nota.indexOf("não são a produtividade do imóvel") >= 0);
  assert.deepEqual(A.lerPam({ message: "erro" }), { situacao: "falha", motivo: "resposta da PAM inválida" });
});

/* ----------------------------------------------------------------- 10.5 BCB, SGS -- */
test("10.5 taxas de referência do SGS", () => {
  assert.equal(A.urlSgs(432, "2025-12-18", "2026-12-18"), CAPTURAS["sgs_432.json"].url);
  assert.ok(A.urlSgs(433, "2016-12-18", "2026-12-18").indexOf("dataInicial=18/12/2016") > 0, "10 anos cabem");
  erro(() => A.urlSgs(433, "2016-12-17", "2026-12-18"), /período do SGS/);
  [11, "11", 432.5, true, null].forEach((s) => erro(() => A.urlSgs(s, "2025-12-18", "2026-12-18"), /série do SGS/));
  assert.deepEqual(Object.keys(A.SERIES_SGS), ["432", "433", "13522", "20770"]);
  const f = A.lerSgs(json("sgs_432_com_futuro.json"), HOJE);
  assert.deepEqual([f.futuros, f.valores.length], [40, 352]);
  assert.deepEqual(f.ultimo, { data: "2026-12-18", valor: 13.75 });
  assert.deepEqual(A.lerSgs(json("sgs_20770.json"), HOJE).ultimo, { data: "2026-10-01", valor: 9.04 });
  assert.deepEqual(A.lerSgs([{ data: "01/01/2026", valor: "1,5" }], HOJE),
    { situacao: "falha", motivo: "item 1 da série sem data ou valor legível" });
  erro(() => A.lerSgs([], "hoje"), /data de hoje/);
});
