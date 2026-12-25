/* Imóvel no app (web/imovel.js) sobre os casos do teste Python.
 * Uso: node tests/imovel_paridade.js entrada.json   (ver tests/test_imovel.py)
 * Cada caso é a lista de argumentos da função e sai como {ok: resultado} ou {erro: mensagem}. A tabela dados/imovel.json
 * entra aqui, como no app.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const { D } = iniciar();
const I = require(path.join(WEB, "imovel.js"));
const TAB = D.imovel;
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

function rodar(f) {
  try {
    return { ok: f() };
  } catch (err) {
    return { erro: err.message };
  }
}

const FUNCOES = {
  fmt: I.fmt,
  contem: I.contem,
  area_ha: (g, elip) => I.areaHa(g, elip),
  janela: (lat, lon, lado, elip) => I.janela(lat, lon, lado, elip),
  escolher: (lev, lat, lon) => I.escolher(lev, lat, lon, TAB),
  amazonia_legal: (uf, lat, lon) => I.amazoniaLegal(uf, lat, lon, TAB.amazonia_legal),
  reserva_legal: (uf, lat, lon, veg) => I.reservaLegal(uf, lat, lon, veg, TAB),
  zonear: (x) => I.zonear(x, TAB),
  // o caminho do app: escolher o imóvel no levantamento e dividir a área dele
  zonear_cadastro: (lev, x) => I.zonear(Object.assign({}, x, { imovel: I.escolher(lev, x.lat, x.lon, TAB) }), TAB),
};

const saida = {};
Object.keys(e).forEach((k) => {
  if (!FUNCOES[k]) throw new Error("função sem caso no executor da paridade: " + k);
  saida[k] = e[k].map((args) => rodar(() => FUNCOES[k].apply(null, args)));
});
process.stdout.write(JSON.stringify(saida));
