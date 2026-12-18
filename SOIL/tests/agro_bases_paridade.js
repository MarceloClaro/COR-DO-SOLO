/* Bases oficiais e cálculos do dossiê no app (web/agro.js) sobre os casos do teste Python.
 * Uso: node tests/agro_bases_paridade.js entrada.json   (ver tests/test_agro_bases.py)
 * Cada caso sai como {ok: resultado} ou {erro: mensagem}.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const { D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const ZARC = JSON.parse(fs.readFileSync(path.join(WEB, "zarc_ce.json"), "utf8"));
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

function rodar(f) {
  try {
    return { ok: f() };
  } catch (err) {
    return { erro: err.message };
  }
}
function cada(lista, f) { return lista.map((c) => rodar(() => f(c))); }

const saida = {
  modulo_fiscal: cada(e.modulo_fiscal, (c) => A.moduloFiscal(c, D.bases_agro)),
  contexto_municipio: cada(e.contexto_municipio, (c) => A.contextoMunicipio(c, D.bases_agro)),
  classe_imovel: cada(e.classe_imovel, (c) => A.classeImovel(c[0], c[1], c[2])),
  conferir_modulos_car: cada(e.conferir_modulos_car, (c) => A.conferirModulosCar(c[0], c[1], c[2])),
  radiacao_extraterrestre: cada(e.radiacao_extraterrestre, (c) => A.radiacaoExtraterrestre(c[0], c[1])),
  g_mensal: cada(e.g_mensal, (c) => A.gMensal(c[0], c[1], c[2])),
  dia_do_mes_15: cada(e.dia_do_mes_15, (c) => A.diaDoMes15(c)),
  et0_fao56: cada(e.et0_fao56, (c) => A.et0Fao56(c)),
  zarc_janela: cada(e.zarc_janela, (c) => A.zarcJanela(ZARC, c)),
};
process.stdout.write(JSON.stringify(saida));
