/* Fontes geocientíficas (docs/GEOCIENCIAS_FONTES.md): bacia hidrográfica (ANA), anomalia magnética (EMAG2v3),
 * campo principal (IGRF-14) e índices espectrais (MYD13Q1). Respostas reais gravadas em tests/geociencias/respostas.json
 * (o bloco modis é sintético e declarado); valores do IGRF conferidos com o ppigrf (tests/geociencias/igrf.json). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { RAIZ, dados, iniciar } = require("./_iniciar.js");
const ORNL = require("./_ornl.js");

const G = require(path.join(RAIZ, "web", "geociencias.js"));
const R = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "geociencias", "respostas.json"), "utf8"));
const ORACULO = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "geociencias", "igrf.json"), "utf8"));
const D = dados();
G.iniciar(D);
const [LAT, LON] = R.pontos.p1;
const DATA = "2026-12-13";

function perto(a, b, tol, msg) { assert.ok(Math.abs(a - b) <= tol, (msg || "") + ": " + a + " ≠ " + b + " (tol " + tol + ")"); }
function parametros(url) { return new URL(url).searchParams; }

// ------------------------------------------------------------------- 1. regras --
test("só consulta os hosts liberados no APK e leva só as coordenadas e a data", () => {
  const hosts = new Set(D.territorio.hosts);
  const urls = G.consultas(LAT, LON, { data: DATA }).map((c) => c.url).concat([G.urlMapaMagnetico(LAT, LON), G.urlLegendaMagnetica()]);
  assert.equal(urls.length, 7);
  urls.forEach((u) => {
    assert.ok(u.startsWith("https://"), u);
    assert.ok(hosts.has(new URL(u).hostname), u);
    assert.ok(!/cpf|cnpj|nome|amostra|email/i.test(u.replace(/NORIOCOMP/g, "")), u);
  });
  assert.ok(hosts.has("www.snirh.gov.br") && hosts.has("gis.ngdc.noaa.gov"));
  G.hosts().forEach((h) => assert.ok(hosts.has(h), h));
});

test("monta os endereços da ANA, da NOAA e do ORNL como foram verificados", () => {
  const div = parametros(G.urlDivisoes(LAT, LON));
  assert.equal(div.get("geometry"), "-40.780000,-5.260000");
  assert.equal(div.get("layers"), "all:1,2,3");
  assert.equal(div.get("sr"), "4326");
  assert.equal(div.get("returnGeometry"), "false");
  assert.equal(div.get("mapExtent"), "-41.280000,-5.760000,-40.280000,-4.760000");
  assert.equal(div.get("imageDisplay"), "400,400,96");
  assert.ok(G.urlDivisoes(LAT, LON).startsWith("https://www.snirh.gov.br/arcgis/rest/services/Divisoes_bacias_hidrograficas/MapServer/identify?"));
  const otto = parametros(G.urlOttobacia(LAT, LON));
  assert.equal(otto.get("outFields"), "COBACIA,COTRECHO,NUAREACONT,NUORDEMCDA");
  assert.equal(otto.get("spatialRel"), "esriSpatialRelIntersects");
  assert.equal(otto.get("returnGeometry"), "false");
  const tr = parametros(G.urlTrechos(LAT, LON));
  assert.equal(tr.get("distance"), "4300");
  assert.equal(tr.get("units"), "esriSRUnit_Meter");
  assert.equal(tr.get("returnGeometry"), "true");
  assert.equal(tr.get("outSR"), "4326");
  assert.equal(tr.get("geometryPrecision"), "5");
  assert.equal(tr.get("outFields"), "COTRECHO,NUCOMPTREC,NUDISTBACT,NUAREAMONT,NUSTRAHLER,DEDOMINIAL,NORIOCOMP");
  const mag = parametros(G.urlMagnetismo(LAT, LON));
  assert.equal(mag.get("layers"), "all:3,7,8");
  assert.equal(mag.get("tolerance"), "0");
  assert.ok(G.urlMagnetismo(LAT, LON).startsWith("https://gis.ngdc.noaa.gov/arcgis/rest/services/EMAG2v3/MapServer/identify?"));
  const nd = parametros(G.urlEspectral(LAT, LON, DATA));
  assert.equal(nd.has("band"), false, "sem a banda, o serviço devolve todas numa resposta só");
  assert.ok(G.urlEspectral(LAT, LON, DATA).startsWith("https://modis.ornl.gov/rst/api/v1/MYD13Q1/subset?"), "satélite Aqua: o Terra parou em 1º/12/2026");
  assert.equal(nd.get("startDate"), "A2026197");   // 150 dias antes da coleta
  assert.equal(nd.get("endDate"), "A2026347");     // dia da coleta
  assert.equal(nd.get("kmAboveBelow"), "0");
  assert.equal(parametros(G.urlEspectral(LAT, LON, "2024-03-01")).get("startDate"), "A2023276");
  assert.deepEqual(G.consultas(LAT, LON, { data: DATA }).map((c) => c.id), ["divisoes", "ottobacia", "trechos", "magnetismo", "espectral"]);
});

test("números no padrão brasileiro: vírgula decimal, sem zeros sobrando e sem \"-0\"", () => {
  assert.equal(G.fmt(-0.04, 1), "0");
  assert.equal(G.fmt(1.05, 2), "1,05");
  assert.equal(G.fmt(-21.04, 1), "-21");
  assert.equal(G.fmt(2.5, 0), "3");
  assert.equal(G.fmt(-2.5, 0), "-3");
  assert.equal(G.fmt(723.138, 0), "723");
});

// -------------------------------------------------------- 2. bacia hidrográfica --
test("bacia: micro e meso-região, DNAEE, ottobacia e o trecho que drena o ponto", () => {
  const b = G.interpretarBacia(R.divisoes.p1, R.ottobacia.p1, R.trechos.p1, LAT, LON);
  assert.equal(b.situacao, "ok");
  assert.deepEqual(b.micro, { codigo: "10419092", nome: "Poti", area_km2: 52021.68857 });
  assert.deepEqual(b.meso, { codigo: "10419", nome: "Médio Parnaíba", area_km2: 152066.461275 });
  assert.deepEqual(b.dnaee, { bacia: "3", subbacia: "34", nome: "Parnaíba" });
  assert.deepEqual(b.ottobacia, { codigo: "74293451", trecho: 223466, area_km2: 11.309 });
  assert.deepEqual(b.trecho, { codigo: 223466, rio: "Riacho dos Cavalos", strahler: 3, area_montante_km2: 241.64062878,
    distancia_foz_km: 814.328187, comprimento_km: 4.50351573, dominio: "Estadual" });
  perto(b.distancia_drenagem_m, 723.14, 1.5, "distância à drenagem");
  assert.equal(b.proximo.codigo, 223466);
  assert.equal(b.maior.rio, "Riacho dos Cavalos");
  assert.equal(b.maior.strahler, 3);
  perto(b.maior.distancia_m, 723.14, 1.5, "maior curso");
  assert.equal(b.trechos.length, 7);
  assert.equal(b.trechos.filter((t) => t.da_ottobacia).length, 1);
  assert.match(b.texto, /Micro-região hidrográfica Poti \(código 10419092/);
  assert.match(b.texto, /trecho 223466, do Riacho dos Cavalos \(ordem de Strahler 3; 241,6 km² a montante; 814,3 km até a foz/);
  assert.match(b.texto, /ordem de Strahler 3/);
  assert.match(b.texto, /723 m do ponto/);
  assert.match(b.texto, /na meso-região Médio Parnaíba \(10419\)/);
  assert.match(b.texto, /sub-bacia 34 \(Parnaíba\) da divisão do DNAEE/);
  assert.match(b.texto, /domínio estadual\)/);
  assert.doesNotMatch(b.texto, /Maior curso/);    // o mais próximo já é o de maior ordem
});

test("bacia: o maior curso d'água do raio é o de maior ordem, mesmo que não seja o mais próximo", () => {
  const [lat, lon] = R.pontos.p2;
  const b = G.interpretarBacia(R.divisoes.p2, R.ottobacia.p2, R.trechos.p2, lat, lon);
  assert.equal(b.trecho.codigo, 288025);
  assert.equal(b.trecho.rio, null);
  assert.equal(b.trecho.strahler, 1);
  perto(b.distancia_drenagem_m, 603.63, 1.5, "drenagem");
  assert.equal(b.maior.rio, "Rio Poti");
  assert.equal(b.maior.strahler, 5);
  perto(b.maior.distancia_m, 1555.59, 1.5, "Rio Poti");
  assert.match(b.texto, /trecho 288025, curso d'água sem nome na BHO \(ordem de Strahler 1;/);
  assert.match(b.texto, /mais próximo na BHO: trecho 288025, sem nome, a 604 m do ponto/);
  assert.match(b.texto, /Rio Poti \(ordem 5\), a 1,6 km/);
});

test("bacia: sem o trecho da ottobacia no raio, os campos dele ficam nulos, sem trocar por outro", () => {
  const sem = Object.assign({}, R.trechos.p1, { features: R.trechos.p1.features.filter((f) => f.attributes.COTRECHO !== 223466) });
  const b = G.interpretarBacia(R.divisoes.p1, R.ottobacia.p1, sem, LAT, LON);
  assert.equal(b.trecho, null);
  assert.equal(b.ottobacia.trecho, 223466);
  perto(b.distancia_drenagem_m, 1423.39, 1.5, "próximo restante");
  assert.equal(b.proximo.rio, "Riacho Caldeirão");
  assert.match(b.texto, /o trecho que a drena \(223466\) não veio na consulta/);
  assert.match(b.texto, /Riacho Caldeirão, a 1,4 km do ponto/);
  const v = G.variaveis({ bacia: b });
  assert.equal(v.bacia_ottobacia, "74293451");
  assert.equal(v.bacia_strahler, null);            // não herda a ordem do trecho vizinho
  assert.equal(v.bacia_area_montante_km2, null);
  assert.equal(v.bacia_dist_foz_km, null);
  perto(v.bacia_dist_drenagem_m, 1423.39, 1.5, "variável de distância");
});

test("bacia: no mar fica fora das bases; serviço com erro ou sem resposta não vira número", () => {
  const [lat, lon] = R.pontos.mar;
  const fora = G.interpretarBacia(R.divisoes.mar, R.ottobacia.mar, R.trechos.mar, lat, lon);
  assert.equal(fora.situacao, "fora");
  assert.equal(fora.distancia_drenagem_m, null);
  assert.match(fora.texto, /fora das bases hidrográficas/);
  const falhou = G.interpretarBacia(null, { error: { code: 500, message: "x" } }, null, LAT, LON);
  assert.equal(falhou.situacao, "falhou");
  assert.equal(falhou.trecho, null);
  const parcial = G.interpretarBacia(null, R.ottobacia.p1, R.trechos.p1, LAT, LON);
  assert.equal(parcial.situacao, "ok");
  assert.equal(parcial.micro, null);
  assert.match(parcial.texto, /divisões hidrográficas: sem resposta/);
  const soTrechos = G.interpretarBacia(null, null, R.trechos.p1, LAT, LON);
  assert.equal(soTrechos.situacao, "ok");          // os trechos responderam: não é "fora" nem "falhou"
  assert.equal(soTrechos.trecho, null);            // sem a ottobacia não se sabe qual trecho drena o ponto
  perto(soTrechos.distancia_drenagem_m, 723.14, 1.5, "só trechos");
  assert.deepEqual(soTrechos.falhas, ["divisões hidrográficas", "ottobacia"]);
  const semTrechos = G.interpretarBacia(R.divisoes.p1, R.ottobacia.p1, { features: [] }, LAT, LON);
  assert.equal(semTrechos.distancia_drenagem_m, null);
  assert.match(semTrechos.texto, /nenhum curso d'água da BHO num raio de 4,3 km/);
  const semResposta = G.interpretarBacia(R.divisoes.p1, R.ottobacia.p1, null, LAT, LON);
  assert.doesNotMatch(semResposta.texto, /nenhum curso d'água/);   // sem resposta não é "nenhum"
  assert.match(semResposta.texto, /trechos de drenagem: sem resposta/);
  assert.equal(G.variaveis({ bacia: semResposta }).bacia_dist_drenagem_m, null);
});

test("bacia: campos do DNAEE pelo nome, trecho de um só vértice e ordem não informada", () => {
  const div = { results: [{ layerId: 3, attributes: { DNS_DNB_CD: "3", DNS_NU_SUB: 34, DNS_NM: "Parnaíba" } }] };
  const otto = { features: [{ attributes: { COBACIA: "999", COTRECHO: 1, NUAREACONT: 2.5 } }] };
  const tre = { features: [{ attributes: { COTRECHO: 1, NUSTRAHLER: null, NORIOCOMP: null }, geometry: { paths: [[[LON, LAT + 0.01]]] } }] };
  const b = G.interpretarBacia(div, otto, tre, LAT, LON);
  assert.deepEqual(b.dnaee, { bacia: "3", subbacia: "34", nome: "Parnaíba" });
  perto(b.distancia_drenagem_m, 0.01 * Math.PI / 180 * 6371008.8, 0.01, "vértice isolado");
  assert.match(b.texto, /ordem não informada/);
});

// ---------------------------------------------------------------- 3. magnetismo --
test("anomalia magnética: valor da célula, código da fonte e erro estimado", () => {
  const m = G.interpretarMagnetismo(R.magnetismo.p1);
  assert.equal(m.situacao, "ok");
  assert.equal(m.anomalia_nT, -15.408976);
  assert.equal(m.erro_nT, 116);
  assert.equal(m.codigo, 19);
  assert.equal(m.origem, "Getech");
  assert.equal(m.distinguivel, false);
  assert.match(m.texto, /-15,4 nT a 4 km de altitude, na célula de 2 minutos de arco \(cerca de 3,7 km\) que contém o ponto \(EMAG2v3; dados de Getech\)/);
  assert.match(m.texto, /erro estimado de 116 nT/);
  assert.match(m.texto, /não se distingue de zero/);
  assert.equal(G.interpretarMagnetismo(R.magnetismo.p2).anomalia_nT, -4.626729);
  assert.equal(G.interpretarMagnetismo(R.magnetismo.mar).anomalia_nT, -23.206038);
});

test("anomalia magnética: NoData, 99999 e código 999 são sem dado; 888 sai com aviso", () => {
  function com(valor, codigo, erro) {
    return { results: [
      { layerId: 3, attributes: { "Stretch.Pixel Value": valor } },
      { layerId: 7, attributes: { "UniqueValue.Pixel Value": codigo } },
      { layerId: 8, attributes: { "Stretch.Pixel Value": erro } }] };
  }
  assert.equal(G.interpretarMagnetismo(com("NoData", "19", "116")).situacao, "sem_dados");
  assert.equal(G.interpretarMagnetismo(com("99999", "19", "116")).situacao, "sem_dados");
  assert.equal(G.interpretarMagnetismo(com("12.5", "999", "-999")).situacao, "sem_dados");
  const amb = G.interpretarMagnetismo(com("150.25", "888", "-888"));
  assert.equal(amb.situacao, "ok");
  assert.equal(amb.ambigua, true);
  assert.equal(amb.erro_nT, null);
  assert.match(amb.texto, /fonte ambígua/);
  assert.doesNotMatch(amb.texto, /dados de/);
  const desconhecido = G.interpretarMagnetismo(com("12.5", "4242", "30"));
  assert.equal(desconhecido.origem, null);
  assert.doesNotMatch(desconhecido.texto, /dados de/);
  const forte = G.interpretarMagnetismo(com("320.5", "19", "40"));
  assert.equal(forte.distinguivel, true);
  assert.doesNotMatch(forte.texto, /não se distingue/);
  assert.equal(G.interpretarMagnetismo(com("-150.5", "19", "116")).distinguivel, true);   // vale o módulo
  assert.equal(G.interpretarMagnetismo({ results: [] }).situacao, "sem_dados");
  assert.equal(G.interpretarMagnetismo({ error: { code: 400 } }).situacao, "falhou");
  assert.equal(G.interpretarMagnetismo(null).situacao, "falhou");
});

test("IGRF-14 confere com o ppigrf (0,01 nT e 0,00001°) nos oito casos do oráculo", () => {
  assert.equal(ORACULO.casos.length, 8);
  ORACULO.casos.forEach((c) => {
    const r = G.igrf(c.lat, c.lon, c.altitude_m, c.data);
    assert.equal(r.situacao, "ok", c.rotulo);
    ["x", "y", "z", "h", "f"].forEach((k) => perto(r[k], c[k], 0.01, c.rotulo + " " + k));
    perto(r.declinacao, c.declinacao, 1e-5, c.rotulo + " D");
    perto(r.inclinacao, c.inclinacao, 1e-5, c.rotulo + " I");
  });
});

test("IGRF-14: fora de 2000 a 2030 não há valor; o texto orienta a bússola e avisa a baixa latitude", () => {
  assert.equal(G.igrf(LAT, LON, 0, "1999-12-31").situacao, "fora_do_intervalo");
  assert.equal(G.igrf(LAT, LON, 0, "2030-01-02").situacao, "fora_do_intervalo");
  assert.equal(G.igrf(LAT, LON, 0, "2030-01-02").declinacao, null);
  const c = G.igrf(LAT, LON, 0, DATA);
  assert.equal(c.modelo, "IGRF-14");
  assert.equal(c.baixa_latitude, true);
  assert.match(c.texto, /declinação de -21° \(21° W\)/);
  assert.match(c.texto, /intensidade de 2\d\.\d{3} nT/, "ponto de milhar");
  assert.match(c.texto, /azimute verdadeiro = rumo magnético - 21°/);
  assert.match(c.texto, /baixa latitude magnética/);
  const norte = G.igrf(60, 10, 500, "2005-01-01");
  assert.equal(norte.baixa_latitude, false);
  assert.match(norte.texto, /\(\d+(,\d)?° E\)/);
  const sul = G.igrf(-80, 100, 0, "2026-06-01");
  assert.ok(sul.inclinacao < -30, String(sul.inclinacao));
  assert.equal(sul.baixa_latitude, false);         // inclinação negativa forte não é baixa latitude
  assert.match(c.texto, /ao nível do elipsoide/);
  assert.match(G.igrf(-23.55, -46.63, 760, "2010-07-01").texto, /a 760 m de altitude/);
  const polo = G.igrf(90, 0, 0, DATA);
  assert.equal(polo.declinacao, null);
  assert.match(polo.texto, /polo geográfico/);
  assert.doesNotMatch(polo.texto, /fora do intervalo/);
});

// -------------------------------------------------------- 4. índices espectrais --
test("índices: fórmulas de NDVI, SAVI, MSAVI e NBR", () => {
  perto(G.indices.ndvi(0.3, 0.1), 0.5, 1e-12);
  perto(G.indices.savi(0.3, 0.1), 1.5 * 0.2 / 0.9, 1e-12);
  perto(G.indices.msavi(0.3, 0.1), (1.6 - Math.sqrt(1.6 * 1.6 - 1.6)) / 2, 1e-12);
  perto(G.indices.nbr(0.3, 0.2), 0.2, 1e-12);
  assert.equal(G.indices.ndvi(0, 0), null);
  assert.equal(G.indices.nbr(null, 0.2), null);
});

const indicesDe = (porBanda) => G.interpretarEspectral(ORNL.todas(porBanda));

test("índices: só composições boas, conferidas com o NDVI oficial, e o resumo da janela", () => {
  const e = indicesDe(R.modis);
  assert.equal(e.situacao, "ok");
  assert.equal(e.n, 4);
  assert.equal(e.de, "2026-07-28");
  assert.equal(e.ate, "2026-10-16");
  perto(e.medias.ndvi, 0.309025, 1e-6, "ndvi");
  perto(e.medias.evi, 0.15875, 1e-6, "evi");
  perto(e.medias.savi, 0.173421, 1e-6, "savi");
  perto(e.medias.msavi, 0.148804, 1e-6, "msavi");
  perto(e.medias.nbr, 0.012449, 1e-6, "nbr");
  perto(e.minimos.ndvi, 0.2669, 1e-9, "min");
  perto(e.maximos.savi, 0.201166, 1e-6, "max");
  assert.deepEqual(e.descartadas, { nuvem: 1, neve: 0, sem_confiabilidade: 1, desencontradas: 1, invalidas: 0 });
  assert.equal(e.sem_controle_qualidade, false);
  assert.equal(e.composicoes.length, 7);
  assert.equal(e.composicoes[3].motivo, "ndvi_desencontrado");
  perto(e.composicoes[3].ndvi_calc, 0.376965, 1e-6, "calc");
  assert.match(e.texto, /4 composições de 16 dias/);
  assert.match(e.texto, /NDVI 0,31/);
  assert.match(e.texto, /1 nublada/);
  assert.match(e.texto, /destoou do oficial\.$/, "com todas as bandas, nada a dizer sobre banda que falta");
});

test("A68: resposta real do serviço, sem a banda no pedido: as seis bandas saem das doze, na data de cada uma", () => {
  const r = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "geociencias", "todas_as_bandas.json"), "utf8"));
  assert.equal(new Set(r.subset.map((s) => s.band)).size, 12);
  const e = G.interpretarEspectral(r);
  assert.deepEqual([e.situacao, e.n, e.de, e.ate, e.bandas_faltando, e.sem_controle_qualidade], ["ok", 8, "2026-07-20", "2026-11-09", [], false]);
  const ultima = e.composicoes[7];   // 09/11/2026: V 824, NIR 2826, SWIR 1083, NDVI 5484, EVI 3537, confiabilidade 1
  perto(ultima.ndvi, 0.5484, 1e-9, "ndvi");
  perto(ultima.evi, 0.3537, 1e-9, "evi");
  perto(ultima.ndvi_calc, (2826 - 824) / (2826 + 824), 1e-9, "ndvi das refletâncias");
  perto(ultima.nbr, (2826 - 1083) / (2826 + 1083), 1e-9, "nbr");
  perto(ultima.savi, 1.5 * (0.2826 - 0.0824) / (0.2826 + 0.0824 + 0.5), 1e-9, "savi");
  assert.equal(ultima.confiabilidade, 1);
  // as médias da janela, por uma conta separada (Python) sobre a mesma resposta
  const medias = { ndvi: 0.631787, evi: 0.360725, savi: 0.359509, msavi: 0.333211, nbr: 0.39847 };
  Object.keys(medias).forEach((k) => perto(e.medias[k], medias[k], 1e-6, k));
});

test("índices: sem a banda de qualidade, entram as válidas e o resultado sai marcado; o texto diz que índices faltam", () => {
  const e = indicesDe(Object.assign({}, R.modis, { confiabilidade: null }));
  assert.equal(e.sem_controle_qualidade, true);
  assert.equal(e.n, 6);
  assert.match(e.texto, /sem controle de qualidade/);
  assert.ok(!/não trouxe/.test(e.texto), "nenhum índice depende só da banda de qualidade");
  const soOficiais = indicesDe(Object.assign({}, R.modis, { vermelho: null, nir: null }));
  assert.equal(soOficiais.n, 5);
  assert.equal(soOficiais.medias.savi, null);
  assert.equal(soOficiais.medias.nbr, null);
  assert.ok(soOficiais.medias.ndvi > 0.29);
  assert.deepEqual(soOficiais.bandas_faltando, ["vermelho", "nir"]);
  assert.match(soOficiais.texto, / O serviço não trouxe as bandas destes índices: SAVI, MSAVI, NBR\.$/);
  const doIndice = { ndvi: "NDVI", evi: "EVI", vermelho: "SAVI, MSAVI", nir: "SAVI, MSAVI, NBR", mir: "NBR" };
  Object.keys(doIndice).forEach((k) => assert.ok(indicesDe(Object.assign({}, R.modis, { [k]: null })).texto.endsWith(` destes índices: ${doIndice[k]}.`), k));
  // resposta de erro, e resposta sem nenhuma banda dos índices
  [null, { error: "x" }, "texto", ORNL.todas({ confiabilidade: R.modis.confiabilidade })].forEach((r) => {
    const nada = G.interpretarEspectral(r);
    assert.deepEqual([nada.situacao, nada.n, nada.medias.ndvi], ["falhou", 0, null]);
  });
  const fill = JSON.parse(JSON.stringify(R.modis));
  ["ndvi", "evi", "vermelho", "nir", "mir"].forEach((k) => fill[k].subset.forEach((s) => { s.data = [k === "ndvi" || k === "evi" ? -3000 : -1000]; }));
  const semDados = indicesDe(fill);
  assert.equal(semDados.situacao, "sem_dados");
  assert.equal(semDados.medias.ndvi, null);
  assert.match(semDados.texto, /sem composição válida no pixel/);
});

test("índices: neve e composição sem valor entram na contagem; só o EVI ou só as bandas também servem", () => {
  const m = JSON.parse(JSON.stringify(R.modis));
  m.confiabilidade.subset[2].data = [2];                              // neve em vez de nuvem
  ["ndvi", "evi", "vermelho", "nir", "mir"].forEach((k) => { m[k].subset[6].data = [k === "ndvi" || k === "evi" ? -3000 : -1000]; });
  m.ndvi.subset.push({ calendar_date: "2026-11-17", band: m.ndvi.band, data: [] });      // registro sem valor não vira composição
  const e = indicesDe(m);
  assert.deepEqual(e.descartadas, { nuvem: 0, neve: 1, sem_confiabilidade: 0, desencontradas: 1, invalidas: 1 });
  assert.equal(e.composicoes.length, 7);
  assert.equal(e.n, 4);
  assert.match(e.texto, /1 com neve ou gelo/);
  assert.match(e.texto, /1 sem valor válido/);
  const soEvi = indicesDe({ evi: R.modis.evi, confiabilidade: R.modis.confiabilidade });
  assert.equal(soEvi.situacao, "ok");
  assert.equal(soEvi.n, 5);
  assert.equal(soEvi.medias.ndvi, null);
  perto(soEvi.medias.evi, (1950 + 1600 + 1480 + 1450 + 1350) / 5 * 1e-4, 1e-9, "evi");
  const soBandas = indicesDe(Object.assign({}, R.modis, { ndvi: null, evi: null }));
  assert.equal(soBandas.situacao, "ok");
  assert.equal(soBandas.n, 5);
  assert.equal(soBandas.medias.ndvi, null);   // o NDVI médio é o oficial; o calculado fica em cada composição
  assert.ok(soBandas.medias.savi > 0);
});

// ------------------------------------------------------- consulta e variáveis --
function servidor(trocas) {
  const porId = {};
  G.consultas(LAT, LON, { data: DATA }).forEach((c) => { porId[c.url] = c.id; });
  const respostas = { divisoes: R.divisoes.p1, ottobacia: R.ottobacia.p1, trechos: R.trechos.p1, magnetismo: R.magnetismo.p1, espectral: ORNL.todas(R.modis) };
  return (url) => {
    const id = porId[url];
    if (!id) return Promise.reject(new Error("url inesperada: " + url));
    if (trocas && trocas[id]) return trocas[id]();
    return Promise.resolve(JSON.parse(JSON.stringify(respostas[id])));
  };
}

test("levantar junta tudo, nunca rejeita e conta as falhas", async () => {
  const lev = await G.levantar(LAT, LON, { buscar: servidor(), data: DATA, agora: "2026-12-13T12:00:00Z" });
  assert.equal(lev.falhas, 0);
  assert.equal(lev.data, DATA);
  assert.equal(lev.bacia.trecho.codigo, 223466);
  assert.equal(lev.magnetismo.codigo, 19);
  assert.equal(lev.campo.modelo, "IGRF-14");
  assert.equal(lev.espectral.n, 4);
  assert.deepEqual(lev.resultados.map((r) => r.id), ["bacia", "magnetismo", "campo", "espectral"]);
  const erro = () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" }));
  const lev2 = await G.levantar(LAT, LON, { buscar: servidor({ magnetismo: erro, espectral: erro }), data: DATA });
  assert.equal(lev2.magnetismo.situacao, "falhou");
  assert.equal(lev2.magnetismo.texto, "Sem resposta do serviço da NOAA (tempo esgotado).");
  assert.equal(lev2.espectral.situacao, "falhou");
  assert.equal(lev2.espectral.texto, "Sem resposta do serviço do ORNL (MODIS) (tempo esgotado).");
  assert.equal(lev2.bacia.situacao, "ok");
  assert.equal(lev2.campo.situacao, "ok");
  assert.equal(lev2.falhas, 2);
  const lev3 = await G.levantar(LAT, LON, { buscar: () => { throw new Error("síncrono"); }, data: DATA });
  assert.equal(lev3.falhas, 3);
  assert.equal(lev3.campo.situacao, "ok");   // o IGRF não usa a rede
  assert.match(lev3.bacia.texto, /Sem resposta dos serviços da ANA \(erro na consulta\)/);
  const limites = {}, porUrl = {}, srv = servidor();
  G.consultas(LAT, LON, { data: DATA }).forEach((c) => { porUrl[c.url] = c.id; });
  const lev5 = await G.levantar(LAT, LON, { buscar: (u, lim) => { limites[porUrl[u]] = lim; return srv(u); }, data: DATA, altitude_m: 760 });
  assert.deepEqual(limites, { divisoes: 40, ottobacia: 40, trechos: 40, magnetismo: 40, espectral: 80 });
  assert.equal(lev5.altitude_m, 760);
  assert.equal(lev5.campo.altitude_m, 760);
  assert.match(lev5.campo.texto, /a 760 m de altitude/);
  const fill = JSON.parse(JSON.stringify(R.modis));
  ["ndvi", "evi", "vermelho", "nir", "mir"].forEach((k) => fill[k].subset.forEach((s) => { s.data = [k === "ndvi" || k === "evi" ? -3000 : -1000]; }));
  const copia = (x) => () => Promise.resolve(JSON.parse(JSON.stringify(x)));
  const trocas = { divisoes: copia(R.divisoes.mar), ottobacia: copia(R.ottobacia.mar), trechos: copia(R.trechos.mar), espectral: copia(ORNL.todas(fill)) };
  const lev4 = await G.levantar(LAT, LON, { buscar: servidor(trocas), data: DATA });
  assert.deepEqual(lev4.resultados.map((r) => r.situacao), ["fora", "ok", "ok", "sem_dados"]);
  assert.equal(lev4.falhas, 0);              // fora das bases e sem dado são respostas, não falhas
});

test("A65: bacia, magnetismo e índices sem resposta agora continuam com a da consulta anterior, com a data e a fonte dela", async () => {
  const D1 = "2026-12-13T12:00:00Z", D2 = "2026-12-20T12:00:00Z";
  const erro = () => Promise.reject(new Error("HTTP 502"));
  const levantar = (agora, sem) => G.levantar(LAT, LON, { buscar: servidor(Object.fromEntries((sem || []).map((id) => [id, erro]))), data: DATA, agora });
  const antes = await levantar(D1);
  antes.resultados[3].fonte = "MOD13Q1 v6.1, satélite Terra";   // índices salvos antes da troca de satélite
  const copia = structuredClone(antes), nova = await levantar(D2, ["trechos", "magnetismo", "espectral"]);
  assert.deepEqual([nova.bacia.situacao, nova.bacia.falhas, nova.falhas], ["ok", ["trechos de drenagem"], 2], "a bacia veio sem os trechos");
  const lev = G.completar(nova, antes);
  assert.deepEqual(lev.resultados.map((r) => [r.id, r.situacao, r.consulta_em]),
    [["bacia", "ok", D1], ["magnetismo", "ok", D1], ["campo", "ok", undefined], ["espectral", "ok", D1]]);
  assert.deepEqual([lev.bacia.trecho.codigo, lev.bacia.consulta_em, lev.magnetismo.codigo, lev.espectral.n, lev.espectral.consulta_em],
    [223466, D1, 19, 4, D1]);
  assert.equal(lev.resultados[3].fonte, "MOD13Q1 v6.1, satélite Terra", "a referência é a da consulta que trouxe os índices");
  assert.deepEqual([lev.quando, lev.falhas], [D2, 0]);
  assert.deepEqual(antes, copia, "o levantamento anterior não muda");
  // a data continua a mesma depois de outra consulta sem resposta e da altitude do relevo
  const fim = G.comAltitude(G.completar(await levantar("2026-12-22T12:00:00Z", ["magnetismo"]), lev), 301);
  assert.deepEqual(fim.resultados.map((r) => r.consulta_em), [undefined, D1, undefined, undefined]);
  // índices que voltaram sem um período também dão lugar aos que tinham vindo inteiros
  const parcial = Object.assign({}, antes, { quando: D2, espectral: Object.assign({}, antes.espectral, { n: 2, sem_resposta: [["2026-10-17", "2026-12-13"]] }) });
  assert.deepEqual([G.completar(parcial, antes).espectral.n, G.completar(parcial, antes).espectral.consulta_em], [4, D1]);
  assert.equal(G.completar(antes, parcial), antes);
  // resposta anterior pior, outra data de referência, outro ponto ou nada antes: fica o que veio agora
  assert.equal(G.completar(nova, await levantar(D1, ["ottobacia", "trechos", "magnetismo", "espectral"])), nova);
  assert.equal(G.completar(antes, nova), antes);
  assert.equal(G.completar(nova, Object.assign({}, antes, { data: "2026-11-01" })), nova);
  assert.equal(G.completar(nova, Object.assign({}, antes, { lon: -40.7 })), nova);
  assert.equal(G.completar(nova, null), nova);
});

test("A68: índices com menos bandas não tomam o lugar dos que vieram com mais, e as bandas pesam mais que os períodos", async () => {
  const D1 = "2026-12-13T12:00:00Z", D2 = "2026-12-20T12:00:00Z", mudos = [["2026-10-17", "2026-11-16"], ["2026-11-18", "2026-12-13"]];
  const com = (sem, agora) => G.levantar(LAT, LON, { data: DATA, agora, buscar: servidor({ espectral: () => Promise.resolve(
    ORNL.todas(Object.assign({}, R.modis, Object.fromEntries(sem.map((k) => [k, null]))))) }) });
  const inteira = await com([], D1), soNbr = await com(["ndvi", "evi", "vermelho", "confiabilidade"], D2);
  assert.deepEqual([soNbr.espectral.situacao, soNbr.espectral.medias.ndvi, soNbr.falhas], ["ok", null, 0]);
  const lev = G.completar(soNbr, inteira);
  assert.deepEqual([lev.espectral.consulta_em, lev.espectral.bandas_faltando, lev.resultados[3].consulta_em], [D1, [], D1]);
  assert.equal(G.completar(inteira, soNbr), inteira);
  // a anterior com todas as bandas vale mais, mesmo com dois períodos mudos, do que a nova sem uma banda
  const semPeriodos = Object.assign({}, inteira, { espectral: Object.assign({}, inteira.espectral, { sem_resposta: mudos }) });
  assert.equal(G.completar(await com(["mir"], D2), semPeriodos).espectral.consulta_em, D1);
  // com as mesmas bandas faltando, vale a nova
  const iguais = await com(["mir"], D2);
  assert.equal(G.completar(iguais, await com(["mir"], D1)), iguais);
});

test("índices: composição que o serviço não consegue ler fica de fora, e o texto diz qual", async () => {
  const fixo = servidor(), bandas = ORNL.todas(R.modis), pedidos = [];
  const com = (ruins, fora, data) => G.levantar(LAT, LON, { data: data || DATA, buscar: (url) => {
    if (new URL(url).hostname !== "modis.ornl.gov") return data ? Promise.resolve({}) : fixo(url);
    const s = ORNL.buscador(bandas, ruins, fora);
    return s.buscar(url).finally(() => pedidos.push(...s.pedidos));
  } }).then((lev) => lev.espectral);
  const e = await com(["2026-10-16"]);
  assert.deepEqual([e.situacao, e.n, e.composicoes.length, e.ate, e.puladas], ["ok", 3, 6, "2026-09-30", ["2026-10-16"]]);
  assert.match(e.texto, /destoou do oficial\. Ficou de fora, por falha do serviço: composição de 16\/10\/2026\.$/);
  assert.equal(pedidos.length, 3, "a janela inteira, antes e depois da data com defeito");
  // o período que ficou mudo entra na frase
  const mudo = await com(["2026-10-16"], (ini) => (ini > "2026-10-16" ? 502 : 0));
  assert.deepEqual([mudo.n, mudo.sem_resposta], [3, [["2026-10-17", "2026-12-13"]]]);
  assert.match(mudo.texto, /composição de 16\/10\/2026; período de 17\/10\/2026 a 13\/12\/2026\.$/);
  // a janela inteira sem composição é resposta, não falha
  const vazio = await com([], null, "2029-12-13");
  assert.deepEqual([vazio.situacao, vazio.bandas_faltando], ["sem_dados", []]);
});

test("variáveis para a estatística: uma linha com todas as colunas, nulo onde falta", async () => {
  const lev = await G.levantar(LAT, LON, { buscar: servidor(), data: DATA, agora: "2026-12-13T12:00:00Z" });
  const v = G.variaveis(lev);
  assert.deepEqual(Object.keys(v), G.CAMPOS_VARIAVEIS);
  assert.equal(v.bacia_micro, "Poti");
  assert.equal(v.bacia_meso, "Médio Parnaíba");
  assert.equal(v.bacia_ottobacia, "74293451");
  assert.equal(v.bacia_strahler, 3);
  assert.equal(v.bacia_area_montante_km2, 241.64062878);
  assert.equal(v.bacia_dist_foz_km, 814.328187);
  perto(v.bacia_dist_drenagem_m, 723.14, 1.5);
  assert.equal(v.mag_anomalia_nT, -15.408976);
  assert.equal(v.mag_erro_nT, 116);
  perto(v.igrf_declinacao_graus, ORACULO.casos[0].declinacao, 0.001);
  perto(v.igrf_inclinacao_graus, ORACULO.casos[0].inclinacao, 0.001);
  perto(v.igrf_intensidade_nT, ORACULO.casos[0].f, 0.01);
  perto(v.esp_ndvi, 0.309025, 1e-6);
  assert.equal(v.esp_composicoes, 4);
  assert.equal(v.geo_consulta_utc, "2026-12-13T12:00:00Z");
  const erro = () => Promise.reject(new Error("x"));
  const semRede = G.variaveis(await G.levantar(LAT, LON, { buscar: servidor({ magnetismo: erro, espectral: erro }), data: DATA }));
  assert.equal(semRede.bacia_strahler, 3);
  assert.equal(semRede.mag_anomalia_nT, null);
  assert.equal(semRede.esp_ndvi, null);
  assert.equal(semRede.esp_composicoes, null);   // serviço fora do ar não vira "0 composições"
  const vazio = G.variaveis(null);
  G.CAMPOS_VARIAVEIS.forEach((k) => assert.equal(vazio[k], null, k));
  const usos = new Set(G.VARIAVEIS.map((x) => x.uso));
  assert.deepEqual([...usos].sort(), ["contexto", "covariavel"]);
  assert.deepEqual(G.VARIAVEIS.map((x) => x.campo), G.CAMPOS_VARIAVEIS);
  ["igrf_declinacao_graus", "igrf_inclinacao_graus", "igrf_intensidade_nT", "mag_erro_nT", "esp_composicoes"].forEach((k) =>
    assert.equal(G.VARIAVEIS.find((x) => x.campo === k).uso, "contexto", k));
  ["bacia_dist_drenagem_m", "mag_anomalia_nT", "esp_ndvi", "bacia_micro"].forEach((k) =>
    assert.equal(G.VARIAVEIS.find((x) => x.campo === k).uso, "covariavel", k));
});

// ------------------------------------------------------------------------ mapas --
test("mapa magnético: janela de 2° quadrada em km, em Web Mercator, e legenda da camada 3", () => {
  const u = parametros(G.urlMapaMagnetico(LAT, LON));
  const bb = u.get("bbox").split(",").map(Number);
  perto((bb[1] + bb[3]) / 2, LAT, 1e-6, "centro lat");
  perto((bb[0] + bb[2]) / 2, LON, 1e-6, "centro lon");
  perto(bb[3] - bb[1], 2, 1e-6, "altura");
  perto((bb[2] - bb[0]) * Math.cos(LAT * Math.PI / 180), 2, 1e-5, "largura em km");
  assert.equal(u.get("bboxSR"), "4326");
  assert.equal(u.get("imageSR"), "3857");
  assert.equal(u.get("size"), "512,512");
  assert.equal(u.get("layers"), "show:3");
  assert.equal(u.get("f"), "image");
  const outra = { layerId: 7, legend: [{ label: "outra camada", contentType: "image/png", imageData: "AAAA" }] };
  const leg = G.legendaMagnetica({ layers: [outra, R.legenda_magnetica] });
  assert.equal(leg.rotulo, "200 nT or more - -200 nT or less");
  assert.equal(leg.tipo, "image/png");
  assert.ok(leg.base64.length > 100);
  assert.equal(G.legendaMagnetica({ layers: [] }), null);
});

test("mapas: devolve o mapa magnético com legenda e nunca rejeita", async () => {
  const img = (larg, alt) => ({ largura: larg, altura: alt, pixels: new Uint8ClampedArray(larg * alt * 4) });
  const m = await G.mapas(LAT, LON, {
    baixar: () => Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" })),
    buscar: () => Promise.resolve({ layers: [R.legenda_magnetica] }),
    decodificar: (blob) => Promise.resolve(blob.size === 3 ? img(512, 512) : img(20, 60)),
  });
  const mag = m.imagens.magnetismo;
  assert.equal(mag.mapa.largura, 512);
  assert.equal(mag.legenda.altura, 60);
  assert.equal(mag.marcador, "circulo");
  perto(mag.largura_m, 2 * 111320, 1);
  assert.match(mag.fonte, /EMAG2v3/);
  assert.doesNotMatch(mag.fonte, /2017|doi/, "a citação entra no laudo pelo sistema autor-data, não na fonte");
  assert.match(mag.nota, /−200 nT/, "as cores do serviço vão para a nota da figura");
  const falha = await G.mapas(LAT, LON, { baixar: () => Promise.reject(new Error("x")), buscar: () => Promise.reject(new Error("y")),
    decodificar: () => Promise.resolve(img(1, 1)) });
  assert.deepEqual(falha.imagens, {});
  const semLegenda = await G.mapas(LAT, LON, { baixar: () => Promise.resolve(new Blob([new Uint8Array([1, 2, 3])])),
    buscar: () => Promise.reject(new Error("y")), decodificar: () => Promise.resolve(img(512, 512)) });
  assert.equal(semLegenda.imagens.magnetismo.legenda, null);
});

test("mapa de drenagem: trechos da BHO desenhados sobre o relevo, sem alterar o original", () => {
  const { territorio } = iniciar();
  const geo = territorio.tilesTerreno(LAT, LON), lado = geo.lado;
  const base = new Uint8ClampedArray(lado * lado * 4).fill(255);
  const b = G.interpretarBacia(R.divisoes.p1, R.ottobacia.p1, R.trechos.p1, LAT, LON);
  const out = G.imagemDrenagem(base, geo, b);
  assert.equal(out.length, base.length);
  assert.ok(base.every((v) => v === 255), "o original não muda");
  let azuis = 0;
  for (let i = 0; i < out.length; i += 4) if (out[i + 2] > 150 && out[i] < 120) azuis++;
  assert.ok(azuis > 200, "desenhou as linhas: " + azuis);
  // um vértice do trecho da ottobacia cai num pixel azul
  const [lon0, lat0] = R.trechos.p1.features.find((f) => f.attributes.COTRECHO === 223466).geometry.paths[0][10];
  const n = Math.pow(2, geo.z), la = lat0 * Math.PI / 180;
  const j = Math.round((lon0 + 180) / 360 * 256 * n - geo.x0 - 0.5);
  const i = Math.round((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * 256 * n - geo.y0 - 0.5);
  const k = (i * lado + j) * 4;
  assert.ok(out[k + 2] > 150 && out[k] < 120, "pixel do vértice " + [i, j, out[k], out[k + 1], out[k + 2]]);
  // nas junções o trecho da ottobacia fica por cima dos vizinhos
  const proprio = R.trechos.p1.features.find((f) => f.attributes.COTRECHO === 223466).geometry.paths[0];
  [proprio[0], proprio[proprio.length - 1]].forEach(([lo, la]) => {
    const vizinho = R.trechos.p1.features.some((f) => f.attributes.COTRECHO !== 223466 &&
      f.geometry.paths.some((p) => [p[0], p[p.length - 1]].some((q) => q[0] === lo && q[1] === la)));
    assert.ok(vizinho, "a ponta encosta em outro trecho");
    const L = la * Math.PI / 180;
    const jj = Math.floor((lo + 180) / 360 * 256 * n - geo.x0), ii = Math.floor((1 - Math.log(Math.tan(L) + 1 / Math.cos(L)) / Math.PI) / 2 * 256 * n - geo.y0);
    const kk = (ii * lado + jj) * 4;
    assert.deepEqual([out[kk], out[kk + 1], out[kk + 2]], [0, 60, 235], "junção " + [lo, la]);
  });
  // a cruz vermelha do ponto continua por cima
  const c = (geo.c * lado + geo.c) * 4;
  assert.deepEqual([out[c], out[c + 1], out[c + 2]], [200, 0, 0]);
  assert.deepEqual(G.imagemDrenagem(base, geo, null), base);
});

test("IGRF refeito com a altitude do relevo, sem nova consulta e sem mudar o levantamento original", async () => {
  const lev = await G.levantar(LAT, LON, { buscar: servidor(), data: DATA, agora: "2026-12-13T12:00:00Z" });
  const alto = G.comAltitude(lev, 760);
  assert.notEqual(alto, lev);
  assert.equal(alto.altitude_m, 760);
  assert.deepEqual(alto.campo, G.igrf(LAT, LON, 760, DATA));
  assert.match(alto.campo.texto, /a 760 m de altitude/);
  assert.equal(alto.resultados.find((r) => r.id === "campo").texto, alto.campo.texto);
  assert.deepEqual(alto.resultados.map((r) => r.id), ["bacia", "magnetismo", "campo", "espectral"]);
  assert.equal(alto.bacia, lev.bacia, "o resto não muda");
  assert.equal(lev.altitude_m, 0, "o original fica como estava");
  assert.match(lev.campo.texto, /ao nível do elipsoide/);
  assert.equal(G.comAltitude(lev, null), lev, "sem altitude, nada muda");
  assert.equal(G.comAltitude(lev, NaN), lev);
  assert.equal(G.comAltitude(null, 300), null);
});
