/* Triagem para crédito rural no app (web/agro.js) sobre os casos do teste Python.
 * Uso: node tests/agro_paridade.js entrada.json   (ver tests/test_agro.py)
 * Cada caso sai como {ok: resultado} ou {erro: mensagem}.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const { D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const REG = D.agro;
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

function rodar(f) {
  try {
    return { ok: f() };
  } catch (err) {
    return { erro: err.message };
  }
}
function cada(lista, f) { return lista.map((c) => rodar(() => f(c))); }
function reg(com) { return com ? REG : null; }

const saida = {
  supressao: cada(e.supressao, (c) => A.supressao(c[0], c[1], c[2])),
  granulometria: cada(e.granulometria, (c) => A.granulometria(c[0], c[1], c[2], c[3])),
  zarc_tipo_solo: cada(e.zarc_tipo_solo, (c) => A.zarcTipoSolo(c[0], c[1])),
  classe_ad: cada(e.classe_ad, (v) => A.classeAD(v)),
  zarc_ad: cada(e.zarc_ad, (c) => A.zarcAD(c[0], c[1], c[2])),
  zarc_solo: cada(e.zarc_solo, (c) => A.zarcSolo(c[0], c[1], c[2], c[3])),
  irrigacao: cada(e.irrigacao, (p) => A.irrigacao(p)),
  irrigacao_mensal: cada(e.irrigacao_mensal, (c) => A.irrigacaoMensal(c[0], c[1], c[2])),
  vpl: cada(e.vpl, (c) => A.vpl(c[0], c[1])),
  tir: cada(e.tir, (f) => A.tir(f)),
  payback: cada(e.payback, (f) => A.payback(f)),
  payback_descontado: cada(e.payback_descontado, (c) => A.paybackDescontado(c[0], c[1])),
  dscr: cada(e.dscr, (c) => A.dscr(c[0], c[1])),
  amortizacao: cada(e.amortizacao, (c) => A.amortizacao(c[0], c[1], c[2], c[3])),
  viabilidade: cada(e.viabilidade, (p) => A.viabilidade(p)),
  cenarios: cada(e.cenarios, (c) => A.cenarios(c[0], c[1])),
  avaliar: cada(e.avaliar, (c) => A.avaliar(c[0], c[1])),
  triagem: cada(e.triagem, (c) => A.triagem(c[0], c[1], c[2], c[3], reg(c[4]))),
  car_do_ponto: cada(e.car_do_ponto, (lev) => A.carDoPonto(lev)),
  avaliar_dossie: cada(e.avaliar_dossie, (c) => A.avaliarDossie(c[0], REG, c[1])),
  evidencia: cada(e.evidencia, (c) => A.evidencia(c[0], c[1], c[2], c[3], reg(c[4]))),
  data_valida: cada(e.data_valida, (s) => A.dataValida(s)),
  data_br: cada(e.data_br, (s) => A.dataBR(s)),
};
process.stdout.write(JSON.stringify(saida));
