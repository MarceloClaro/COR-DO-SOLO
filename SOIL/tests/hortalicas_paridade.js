/* Hortaliças no app (web/hortalicas.js) sobre os casos do teste Python.
 * Uso: node tests/hortalicas_paridade.js entrada.json   (ver tests/test_hortalicas.py)
 * Cada caso é a lista de argumentos da função e sai como {ok: resultado} ou {erro: mensagem}. A tabela
 * dados/hortalicas.json entra aqui, como no app; a hortaliça entra pelo código.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const TAB = iniciar().D.hortalicas;
const H = require(path.join(WEB, "hortalicas.js"));
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const p = (id) => H.planta(id, TAB);

function rodar(f) {
  try {
    return { ok: f() };
  } catch (err) {
    return { erro: err.message };
  }
}

const FUNCOES = {
  aptidao_termica: H.aptidaoTermica,
  meses_do_ciclo: (m, dias) => H.mesesDoCiclo(m, dias, TAB),
  regiao_de: (uf) => H.regiaoDe(uf, TAB),
  agua_do_ciclo: (id, m, dias, x) => H.aguaDoCiclo(p(id), m, dias, x, TAB),
  mes_de_plantio: (id, m, x) => H.mesDePlantio(p(id), m, x, TAB),
  rendimento: (id, ece) => H.rendimento(p(id), ece, TAB),
  calcario: (id, x) => H.calcario(p(id), x, TAB),
  adubo: (id) => H.adubo(p(id), TAB),
  analisar: (x) => H.analisar(x, TAB),
  do_mes: (x, m) => H.doMes(H.analisar(x, TAB), m),
};

const saida = {};
Object.keys(e).forEach((k) => {
  if (!FUNCOES[k]) throw new Error("função sem caso no executor da paridade: " + k);
  saida[k] = e[k].map((args) => rodar(() => FUNCOES[k].apply(null, args)));
});
process.stdout.write(JSON.stringify(saida));
