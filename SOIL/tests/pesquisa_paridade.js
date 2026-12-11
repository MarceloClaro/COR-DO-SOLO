/* Validação e registro de pesquisa no app offline, para comparar com geomaker_solo/pesquisa.py.
 * Uso: node tests/pesquisa_paridade.js entrada.json   (ver tests/test_apk.py)
 */
const fs = require("fs");
const { iniciar } = require("./js/_iniciar");

const { motor, pesquisa: P } = iniciar();
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

const registrosJs = e.casos.map((c) => {
  const op = Object.assign({}, c.opcoes, { larg: c.larg, alt: c.alt, canais: 3 });
  const res = motor.analisarPixels(c.rgb, op);
  return P.registro(res, { amostra: c.amostra, arquivo: c.arquivo, sha256: c.sha256, extra: c.extra });
});

process.stdout.write(JSON.stringify({
  metricas: P.avaliar(e.registros),
  csv: P.paraCSV(e.registros),
  registros_js: registrosJs,
}));
