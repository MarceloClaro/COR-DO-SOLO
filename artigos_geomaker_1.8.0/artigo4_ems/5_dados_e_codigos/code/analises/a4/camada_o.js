/* Artigo 4, camada O: ET0 do app nos 517 climas em que RefET e pyfao56 já responderam. Uso: node _camada_o.js climas.json */
const path = require("path");
const { WEB } = require("./_iniciar");
const A = require(path.join(WEB, "agro.js")), climas = JSON.parse(require("fs").readFileSync(process.argv[2], "utf8"));
process.stdout.write(JSON.stringify(climas.map((c) => A.et0Fao56(c).et0)));
