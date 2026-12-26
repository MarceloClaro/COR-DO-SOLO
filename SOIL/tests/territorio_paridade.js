/* Funções do levantamento territorial no app (web/territorio.js) sobre os casos do teste Python.
 * Uso: node tests/territorio_paridade.js entrada.json   (ver tests/test_territorio.py)
 */
const fs = require("fs");
const { iniciar } = require("./js/_iniciar");
const ORNL = require("./js/_ornl");

const { territorio: T } = iniciar();
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

const saida = {
  fmt: e.numeros.map((x) => [T.fmt(x, 0), T.fmt(x, 1), T.fmt(x, 2)]),
  texto_valor: e.valores.map(T.textoValor),
  consultas: e.pontos.map((p) => T.consultas(p.lat, p.lon, p.uf, e.hoje)),
  mapas: e.pontos.map((p) => T.config().mapas.wms.map((m) => [T.urlMapa(m, p.lat, p.lon), T.urlLegenda(m, p.lat, p.lon)])),
  interpretar: Object.keys(e.respostas).map((id) => T.interpretar(id, e.respostas[id])),
  extremos: e.extremos.map((x) => T.interpretar(x[0], x[1])),
  cruzar: e.cruzar.map((x) => T.cruzarPedologia(x[0], x[1])),
  mineralogia: e.mineralogia.map((x) => T.mineralogia(x[0], x[1], x[2], x[3])),
  terreno: e.grades.map((g) => ({
    terreno: T.terreno(g.grade, g.geo),
    topografia: Array.from(T.imagemTerreno(g.grade, g.geo, "topografia")),
    declive: Array.from(T.imagemTerreno(g.grade, g.geo, "declive")),
  })),
  relevo: e.relevos.map((r) => T.corrigirRelevo(r.alturas, r.lado)),
  terreno_trocado: [1, 7].map((n) => T.terreno(e.grades[0].grade, e.grades[0].geo, n)),
  tiles: e.pontos.map((p) => T.tilesTerreno(p.lat, p.lon)),
  legenda: T.inicioUltimaSecao(e.legenda.px, e.legenda.larg, e.legenda.alt),
  largura_legenda: T.larguraUtil(e.legenda.px, e.legenda.larg, e.legenda.alt, T.inicioUltimaSecao(e.legenda.px, e.legenda.larg, e.legenda.alt)),
};
const resultados = Object.keys(e.respostas).map((id) => T.interpretar(id, e.respostas[id]));
const lev = T.montar(e.pontos[0].lat, e.pontos[0].lon, resultados, "2026-12-11T12:00:00Z");
saida.montar = lev;
saida.resumo = T.resumo(lev);
Promise.all(e.series.map((c) => {
  const s = ORNL.buscador(c.gravada, c.ruins, (ini) => (c.muda_desde && ini >= c.muda_desde ? 502 : 0));
  return T.buscarSerie(s.buscar, c.url, 60).then((r) => T.interpretar("ndvi", r), (err) => T.falha("ndvi", T.motivoDoErro(err)))
    .then((r) => ({ r, pedidos: s.pedidos.sort() }));
})).then((series) => { process.stdout.write(JSON.stringify(Object.assign(saida, { series }))); });
