/* Análise integrada no app (web/cruzamentos.js) sobre os casos do teste Python.
 * Uso: node tests/cruzamentos_paridade.js entrada.json   (ver tests/test_cruzamentos.py)
 * Cada caso é a lista de argumentos da função e sai como {ok: resultado} ou {erro: mensagem}. A tabela
 * dados/cruzamentos.json entra aqui, como no app.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const TAB = iniciar().D.cruzamentos;
const X = require(path.join(WEB, "cruzamentos.js"));
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

function rodar(f) {
  try {
    return { ok: f() };
  } catch (err) {
    return { erro: err.message };
  }
}

const FUNCOES = {
  balanco_mensal: X.balancoMensal,
  erosividade: (chuva) => X.erosividade(chuva, TAB),
  grau_agua: (n, chuva) => X.grauAgua(n, chuva, TAB),
  grau_fertilidade: (q) => X.grauFertilidade(q, TAB),
  grau_erosao: (d, abrupta) => X.grauErosao(d, abrupta, TAB),
  grau_mecanizacao: (x) => X.grauMecanizacao(x, TAB),
  aptidao: (g, regiao) => X.aptidao(g, regiao, TAB),
  regiao: (lat, semiarido) => X.regiao(lat, semiarido, TAB),
  metodos: (usda, declive) => X.metodos(usda, declive, TAB),
  sais_da_agua: (ecw, lamina) => X.saisDaAgua(ecw, lamina, TAB),
  grupo_textural: X.grupoTextural,
  teor: (tabela, argila, x) => X.teor(tabela, argila, x, TAB),
  fosforo: (argila, p) => X.fosforo(argila, p, TAB),
  potassio: (t, k) => X.potassio(t, k, TAB),
  analisar: (x) => X.analisar(x, TAB),
};

const saida = {};
Object.keys(e).forEach((k) => {
  if (!FUNCOES[k]) throw new Error("função sem caso no executor da paridade: " + k);
  saida[k] = e[k].map((args) => rodar(() => FUNCOES[k].apply(null, args)));
});
process.stdout.write(JSON.stringify(saida));
