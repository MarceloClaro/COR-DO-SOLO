/* Executa web/calibracao.js sobre os casos do teste Python (tests/test_calibracao.py) e imprime o resultado em JSON. */
const fs = require("fs");
const path = require("path");
const { WEB, iniciar } = require("./js/_iniciar.js");

iniciar();
const Cal = require(path.join(WEB, "calibracao.js"));
const FAZ = {
  camera: (c) => Cal.camera(c.tags),
  luz: (c) => Cal.sugerirLuz(c.camera, c.claridade),
  folha: (c) => Cal.avaliarFolha(c.rgb, c),
  achar: (c) => Cal.acharFolha(c.rgb, c),
  ponto: (c) => Cal.folhaNoPonto(c.rgb, c, c.fx, c.fy),
  da_foto: (c) => { try { return Cal.folhaDaFoto(c.rgb, c, c.ponto, c.procurar); } catch (e) { return { erro: e.message }; } },
  cor_ponto: (c) => Cal.corNoPonto(c.rgb, c, c.fx, c.fy),
  comparar: (c) => Cal.compararFolhas(c.so, c.no_solo, c.cam1, c.cam2),
  ajustar: (c) => Cal.ajustar(c.pares),
  cartela: (c) => Cal.lerCartela(c.rgb, c),
};
const casos = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
process.stdout.write(JSON.stringify(casos.map((c) => FAZ[c.faz](Object.assign({ canais: 3 }, c)))));
