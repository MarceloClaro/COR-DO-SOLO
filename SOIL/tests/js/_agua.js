/* Caso de Crateús usado pelos testes da água no solo: as respostas gravadas da NASA POWER e a entrada de GeoAgua.avaliar. */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB, RAIZ } = require("./_iniciar");

const { D } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const TABELAS = { agua: D.agua, solos: D.classes, culturas: D.culturas, bases: D.bases_agro, ajuste: D.ajuste_et0 };
const T = "2026-12-16T13:00:00Z", LAT = -5.178, LON = -40.678;
const COLETA = { lat: LAT, lon: LON, data_hora_utc: T };
/* Vento, umidade e fator das estações do INMET no ponto da coleta (C6a), como o avaliar calcula. */
const AJUSTE = require(path.join(WEB, "agro.js")).ajusteInmet(LAT, LON, D.ajuste_et0);
/* As mesmas tabelas sem dado de agosto em nenhuma estação, e sem estação ao alcance. */
const SEM_AGOSTO = { ...TABELAS, ajuste: { ...D.ajuste_et0, estacoes: D.ajuste_et0.estacoes.map((e) => e.map((x, i) => (i > 6 ? x.map((v, m) => (m === 7 ? null : v)) : x))) } };
const SEM_ESTACAO = { ...TABELAS, ajuste: { ...D.ajuste_et0, metodo: { ...D.ajuste_et0.metodo, distancia_maxima_km: 0.001 } } };

function fixture(nome) { return JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "agua", nome), "utf8")); }
const DIARIO_RESP = fixture("power_diario_2026-08-18_12-15.json");
const MENSAL_RESP = fixture("power_mensal_2001_2025.json");

/* O produto "agua_solo" que a consulta "Na coleta" devolve para as duas respostas. */
function produto() {
  const diario = Object.assign({ url: G.urlPowerDiario(LAT, LON, G.janelaDiaria(T, LON)) }, G.lerPowerDiario(DIARIO_RESP));
  const normais = Object.assign({ url: G.urlNormais(LAT, LON, T) }, G.lerNormais(MENSAL_RESP));
  return { estado: "ok", modo: "coleta", T, diario, normais, fontes: [diario.url, normais.url] };
}
/* Milho na fase intermediária, em solo franco medido no laboratório, sem dados da água; `extra` troca o que o teste precisa. */
function entrada(extra) {
  return Object.assign({
    produto: produto(), revisao_aprovada: true, coleta: COLETA, cultura: "Milho", fase: "intermediaria", bioma: "Caatinga",
    classes: [{ codigo: "PV", fonte: "imagem" }], granulometria: { areia: 400, silte: 400, argila: 200 }, composicao: null,
    zr_informada: null, sistema: null, agua: { ecw: null, ras: null }, solo_quimica: { cees: null, pst: null },
    municipio_ibge: null, relevo: null,
  }, extra || {});
}

module.exports = { T, LAT, LON, COLETA, TABELAS, AJUSTE, SEM_AGOSTO, SEM_ESTACAO, DIARIO_RESP, MENSAL_RESP, fixture, produto, entrada };
