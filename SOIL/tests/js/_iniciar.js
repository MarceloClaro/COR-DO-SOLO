/* Carrega os dados e os módulos do app offline (SOIL/web) no Node, como o navegador faz. */
const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..", "..");
const WEB = path.join(RAIZ, "web");

function ler(nome) {
  return JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", nome), "utf8"));
}

function dados() {
  const solos = ler("solos_sibcs.json"), biomas = ler("biomas_ibge.json");
  return {
    autor: ler("autor.json"), fichas: ler("munsell_fichas.json"), classes: solos.classes,
    perfil_textural: solos.perfil_textural, perguntas: solos.perguntas, conformal: ler("conformal.json"),
    referencia: ler("referencia_solos.json"), modelo_solos: ler("modelo_solos.json"), calibracao: ler("calibracao.json"),
    culturas: ler("culturas.json").culturas, biomas: biomas.biomas, fonte_biomas: biomas.fonte,
    territorio: ler("territorio.json"), geociencias: ler("geociencias.json"), agro: ler("agro.json"),
    bases_agro: ler("bases_agro.json"), agua: ler("agua.json"), ajuste_et0: ler("ajuste_et0.json"), imovel: ler("imovel.json"),
    cruzamentos: ler("cruzamentos.json"), hortalicas: ler("hortalicas.json"), provas: ler("provas.json"), programas: ler("programas.json"),
    criterios_sibcs: ler("criterios_sibcs.json"), criterios_validacao: ler("criterios_validacao.json"),
  };
}

let pronto = null;
function iniciar() {
  if (pronto) return pronto;
  const D = dados();
  const motor = require(path.join(WEB, "motor.js"));
  motor.iniciar(D);
  const mapa = require(path.join(WEB, "mapa.js"));
  mapa.iniciar(D);
  const territorio = require(path.join(WEB, "territorio.js"));
  territorio.iniciar(D, motor);
  pronto = {
    D, motor, mapa, territorio,
    pesquisa: require(path.join(WEB, "pesquisa.js")),
    pdf: require(path.join(WEB, "pdf.js")),
    relatorio: require(path.join(WEB, "relatorio.js")),
    creditos: require(path.join(WEB, "creditos.js")),
  };
  return pronto;
}

/* Imagem sintética (RGBA) com a cor de uma ficha Munsell e ruído leve, reproduzível. */
function imagemFicha(D, notacao, larg = 120, alt = 90, semente = 1) {
  const f = D.fichas.find((x) => x.n === notacao);
  if (!f) throw new Error("ficha inexistente: " + notacao);
  let s = semente;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const rgb = new Uint8ClampedArray(larg * alt * 4);
  for (let i = 0; i < larg * alt; i++) {
    for (let c = 0; c < 3; c++) rgb[4 * i + c] = f.rgb[c] + (rnd() - 0.5) * 16;
    rgb[4 * i + 3] = 255;
  }
  return { rgb, larg, alt, canais: 4 };
}

module.exports = { RAIZ, WEB, dados, iniciar, imagemFicha };
