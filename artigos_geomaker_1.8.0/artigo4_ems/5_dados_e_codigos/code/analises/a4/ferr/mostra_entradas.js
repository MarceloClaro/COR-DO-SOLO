/* Artigo 4: valores das doze entradas do conjunto mínimo (minimo.json), tirados do mesmo sorteio de dif_vivos.js.
 * Uso: node ferr/mostra_entradas.js minimo.json saida.json   (lê dif_vivos.js até a parte da comparação e grava os argumentos em vez de chamar a função) */
"use strict";
const fs = require("fs"), path = require("path"), Module = require("module");
const [, , fMin, fSai] = process.argv;
const F = path.join(__dirname, "dif_vivos.js");
let t = fs.readFileSync(F, "utf8");
const corte = t.indexOf("if (process.env.DUMP)");
if (corte < 0) throw new Error("não achei o ponto de corte");
t = t.slice(0, corte) + `
module.exports = function (pedidos) {
  return pedidos.map(([nome, k]) => {
    const REG = [], M = new Proxy({}, { get: (_, f) => (...a) => { REG.push({ funcao: String(f), argumentos: a }); return null; } });
    semear(1 + k * 7919);
    CASOS[nome](M, true)();
    return { nome, k, chamadas: JSON.parse(JSON.stringify(REG)) };
  });
};`;
process.argv = [process.argv[0], F, process.env.COR_DO_SOLO, "x", "x", "x", "0", "1", "1"];
const m = new Module(F, null);
m.filename = F;
m.paths = Module._nodeModulePaths(__dirname);
m._compile(t, F);
const pedidos = JSON.parse(fs.readFileSync(fMin, "utf8")).conjunto.map((x) => { const [n, k] = x.entrada.split(":"); return [n, Number(k)]; });
fs.writeFileSync(fSai, JSON.stringify(m.exports(pedidos), null, 1));
