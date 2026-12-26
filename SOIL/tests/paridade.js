/* Executa o motor JS sobre os casos gerados pelo teste Python e imprime o resultado em JSON.
 * Uso: node tests/paridade.js casos.json [caminho/para/@tensorflow/tfjs]
 */
const fs = require("fs");
const path = require("path");
const raiz = path.resolve(__dirname, "..");
const motor = require(path.join(raiz, "web", "motor.js"));
const ler = (n) => JSON.parse(fs.readFileSync(path.join(raiz, "dados", n), "utf8"));
const solos = ler("solos_sibcs.json"), biomas = ler("biomas_ibge.json");
motor.iniciar({
  autor: ler("autor.json"), fichas: ler("munsell_fichas.json"), classes: solos.classes,
  perfil_textural: solos.perfil_textural, perguntas: solos.perguntas, conformal: ler("conformal.json"),
  referencia: ler("referencia_solos.json"), modelo_solos: ler("modelo_solos.json"), calibracao: ler("calibracao.json"),
  culturas: ler("culturas.json").culturas, biomas: biomas.biomas, fonte_biomas: biomas.fonte,
});

let tf = null;
if (process.argv[3]) {
  tf = require(process.argv[3]);
  tf.setBackend("cpu");
}
const casos = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const saida = casos.map((c) => {
  const op = Object.assign({}, c.opcoes, { larg: c.larg, alt: c.alt, canais: 3, tf });
  const res = motor.analisarPixels(c.rgb, op);
  const rec = motor.recomendar(res, c.cultura, c.analise || null, 80, 20);
  const out = { res, rec, bioma: motor.detectarBioma(c.opcoes.lat, c.opcoes.lon) };
  out.caracteristicas = motor.caracteristicas(c.rgb, op);
  if (c.modelo) out.mlp = motor.preverMLP(c.modelo, out.caracteristicas, tf);
  return out;
});
process.stdout.write(JSON.stringify(saida));
