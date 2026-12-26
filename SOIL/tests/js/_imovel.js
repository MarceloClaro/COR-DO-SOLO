/* Levantamento de teste do imóvel: as respostas gravadas do território e das geociências no ponto p1 (Crateús, CE), com um
 * polígono sintético no lugar da geometria do CAR (a resposta gravada veio sem ela) e um relevo sintético de colinas.
 * levantamento({ fonte: "car" | "sigef" | "janela", poligono, relevo: false }) → { lev, geo, terreno, grade, imagens, imovel } */
const fs = require("fs");
const path = require("path");
const { iniciar, RAIZ, WEB } = require("./_iniciar");
const ORNL = require("./_ornl");

const { D, territorio: T } = iniciar();
const Geo = require(path.join(WEB, "geociencias.js")), I = require(path.join(WEB, "imovel.js"));
Geo.iniciar(D);
const ler = (...p) => JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", ...p), "utf8"));
const RESP_T = ler("territorio", "respostas.json"), RESP_G = ler("geociencias", "respostas.json"), SIGEF = ler("imovel", "sigef_crateus.json");
const [LAT, LON] = RESP_G.pontos.p1;
const CODIGO = RESP_T.car.features[0].properties.cod_imovel, AREA = RESP_T.car.features[0].properties.area;

/* Polígono de seis lados em volta do ponto, na escala que dá a área pedida (ha) no elipsoide. */
function hexagono(area) {
  const forma = [[-1.2, -0.7], [0.4, -1], [1.3, -0.2], [0.9, 0.9], [-0.5, 1.1], [-1.1, 0.4]];
  const anel = (k) => forma.concat([forma[0]]).map(([x, y]) => [LON + x * k, LAT + y * k]);
  const k = 0.005 * Math.sqrt(area / I.areaHa([[anel(0.005)]], D.imovel.elipsoide));
  return anel(k).map((p) => p.map((v) => Number(v.toFixed(6))));
}
/* Colinas com encostas de até 21% de declive: sobram pastagem e lavouras depois de tirar a Reserva Legal. */
function relevo(lat, lon) {
  const geo = T.tilesTerreno(lat, lon), alturas = [];
  for (let i = 0; i < geo.lado; i++) for (let j = 0; j < geo.lado; j++) alturas.push(300 + 60 * Math.sin(i / 7.5) * Math.cos(j / 8.5) + 0.5 * j);
  return { geo, alturas };
}

async function levantamento(op) {
  op = Object.assign({ fonte: "car", poligono: null, relevo: true }, op || {});
  const resp = JSON.parse(JSON.stringify(RESP_T)), porUrl = {}, urlG = {};
  if (op.fonte === "car") resp.car.features[0].geometry = { type: "Polygon", coordinates: [op.poligono || hexagono(AREA)] };
  else resp.car = Object.assign({}, resp.car, { features: [] });
  if (op.fonte === "sigef") {
    const f = JSON.parse(JSON.stringify(SIGEF.features[0]));
    f.geometry = { type: "MultiPolygon", coordinates: [[hexagono(f.properties.area_hectares)]] };
    resp.sigef = Object.assign({}, SIGEF, { features: [f] });
  }
  T.consultas(LAT, LON, "CE", "2026-12-11").forEach((c) => { porUrl[c.url] = c.id; });
  const lev = await T.levantar(LAT, LON, { buscar: (u) => Promise.resolve(resp[porUrl[u]]), hoje: "2026-12-11", agora: "2026-12-11T12:00:00Z" });
  const rg = Object.assign({ divisoes: RESP_G.divisoes.p1, ottobacia: RESP_G.ottobacia.p1, trechos: RESP_G.trechos.p1, magnetismo: RESP_G.magnetismo.p1 }, { espectral: ORNL.todas(RESP_G.modis) });
  Geo.consultas(LAT, LON, { data: "2026-11-30" }).forEach((c) => { urlG[c.url] = c.id; });
  const g = await Geo.levantar(LAT, LON, { buscar: (u) => Promise.resolve(JSON.parse(JSON.stringify(rg[urlG[u]]))), data: "2026-11-30", agora: "2026-12-11T12:01:00Z" });
  const grade = op.relevo ? relevo(LAT, LON) : null, terreno = grade ? T.terreno(grade.alturas, grade.geo) : null;
  const geo = Geo.comAltitude(g, terreno ? terreno.altitude_m : 301);
  return { lat: LAT, lon: LON, lev, geo, terreno, grade, imagens: {}, imovel: I.analisar({ lat: LAT, lon: LON, lev, geo, grade }, { semiarido: true }, D.imovel) };
}

module.exports = { D, T, I, LAT, LON, CODIGO, AREA, hexagono, relevo, levantamento };
