/* Água no solo no app (web/agua.js) sobre os casos do teste Python.
 * Uso: node tests/agua_paridade.js entrada.json   (ver tests/test_agua.py)
 * Cada caso é a lista de argumentos da função e sai como {ok: resultado} ou {erro: mensagem}. As tabelas
 * (dados/agua.json, as classes do SiBCS, as culturas, as bases do crédito rural e as estações do INMET) entram aqui,
 * como no app.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const { D } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const TAB = D.agua;
const TABELAS = { agua: D.agua, solos: D.classes, culturas: D.culturas, bases: D.bases_agro, ajuste: D.ajuste_et0 };
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

function rodar(f) {
  try {
    return { ok: f() };
  } catch (err) {
    return { erro: err.message };
  }
}

const FUNCOES = {
  janela_diaria: G.janelaDiaria,
  anos_normais: G.anosNormais,
  url_power_diario: G.urlPowerDiario,
  url_normais: G.urlNormais,
  ler_power_diario: G.lerPowerDiario,
  ler_normais: G.lerNormais,
  conferir_produto: G.conferirProduto,
  classe_textural: (a, s, c) => G.classeTextural(a, s, c, TAB),
  agua_disponivel: G.aguaDisponivel,
  profundidade_raizes: (param, classes, zr, campo) => G.profundidadeRaizes(param, classes, D.classes, zr, TAB, campo),
  fracao_p: G.fracaoP,
  ur_minima: G.urMinima,
  kc_fase: G.kcFase,
  et0_diaria: G.et0Diaria,
  balanco_intervalo: G.balancoIntervalo,
  decisao: G.decisao,
  balanco_irrigado: G.balancoIrrigado,
  evaporacao_intervalo: G.evaporacaoIntervalo,
  evaporacao_faixa: G.evaporacaoFaixa,
  emenda: G.emenda,
  trechos: G.trechos,
  concordancia: G.concordancia,
  percentil_seco: G.percentilSeco,
  plano_mensal: (normais, param, fase, op) => G.planoMensal(normais, param, fase, Object.assign({}, op, { TAB })),
  contexto_clima: (normais, cod, ajuste) => G.contextoClima(normais, cod, D.bases_agro, TAB, ajuste),
  classes_agua: (a) => G.classesAgua(a, TAB),
  salinidade: (x, cult, sistema, rhmin) => G.salinidade(x, cult, sistema, TAB, rhmin),
  cruzamentos: (x) => G.cruzamentos(x, TABELAS),
  conferir_entrada: (x) => G.conferirEntrada(x, TABELAS),
  avaliar: (x) => G.avaliar(x, TABELAS),
};

const saida = {};
Object.keys(e).forEach((k) => {
  if (!FUNCOES[k]) throw new Error("função sem caso no executor da paridade: " + k);
  saida[k] = e[k].map((args) => rodar(() => FUNCOES[k].apply(null, args)));
});
process.stdout.write(JSON.stringify(saida));
