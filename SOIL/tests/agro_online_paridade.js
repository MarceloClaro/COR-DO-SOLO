/* Fontes online do dossiê no app (web/agro.js) sobre os casos do teste Python, com as respostas reais gravadas.
 * Uso: node tests/agro_online_paridade.js entrada.json   (ver tests/test_agro_online.py)
 * Cada caso sai como {ok: resultado} ou {erro: mensagem}.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const { D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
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
  url_lista_mma: cada(e.url_lista_mma, (c) => A.urlListaMma(c)),
  ler_lista_mma: cada(e.ler_lista_mma, (c) => A.lerListaMma(c[0], c[1])),
  triagem: cada(e.triagem, (c) => A.triagem(c[0], c[1], c[2], c[3], D.agro, c[4])),
  url_power_mensal: cada(e.url_power_mensal, (c) => A.urlPowerMensal(c[0], c[1], c[2], c[3], c[4])),
  clima_power: cada(e.clima_power, (c) => A.climaPower(c)),
  ajuste_inmet: cada(e.ajuste_inmet, (c) => A.ajusteInmet(c[0], c[1], c.length > 2 ? c[2] : D.ajuste_et0)),
  et0_mensal: cada(e.et0_mensal, (c) => A.et0Mensal(A.climaPower(c[0]), c[1] && A.ajusteInmet(c[1][0], c[1][1], D.ajuste_et0))),
  url_soilgrids_agua: cada(e.url_soilgrids_agua, (c) => A.urlSoilgridsAgua(c[0], c[1])),
  agua_soilgrids: cada(e.agua_soilgrids, (c) => A.aguaSoilgrids(c[0], c[1])),
  url_pam: cada(e.url_pam, (c) => A.urlPam(c[0], c[1], c[2])),
  ler_pam: cada(e.ler_pam, (c) => A.lerPam(c)),
  url_sgs: cada(e.url_sgs, (c) => A.urlSgs(c[0], c[1], c[2])),
  ler_sgs: cada(e.ler_sgs, (c) => A.lerSgs(c[0], c[1])),
};
process.stdout.write(JSON.stringify(saida));
