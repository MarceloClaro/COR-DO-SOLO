/* Artigo 4: gera os defeitos plantados (mutantes) nas funções de cálculo que o Lean confere.
 * Uso: node gera_mutantes.js PASTA_SOIL funcoes.json saida.json
 * Cada mutante é uma troca de texto [ini, fim) no arquivo do módulo; nada é gravado no repositório.
 */
const fs = require("fs");
const path = require("path");
const acorn = require("acorn");
const walk = require("acorn-walk");

const [, , SOIL, FUNCOES, SAIDA] = process.argv;
const alvos = JSON.parse(fs.readFileSync(FUNCOES, "utf8"));
const lista = [];

const REL_LIMITE = { "<": "<=", "<=": "<", ">": ">=", ">=": ">" };
const REL_INVERTE = { "<": ">=", "<=": ">", ">": "<=", ">=": "<", "===": "!==", "!==": "===" };
const ARIT = { "+": "-", "-": "+", "*": "/", "/": "*" };

function digitosTrocados(raw) {
  // erro de digitação: troca os dois últimos algarismos diferentes entre si (0.408 -> 0.480; 17.27 -> 17.72)
  const m = /^(\d*\.?\d+)(e-?\d+)?$/i.exec(raw);
  if (!m) return null;
  const s = m[1].split("");
  const pos = s.map((c, i) => (/\d/.test(c) ? i : -1)).filter((i) => i >= 0);
  for (let k = pos.length - 1; k > 0; k--) {
    const a = pos[k - 1], b = pos[k];
    if (s[a] !== s[b] && !(k === 1 && s[b] === "0" && s.length > 1 && !s.includes("."))) {
      [s[a], s[b]] = [s[b], s[a]];
      const t = s.join("") + (m[2] || "");
      return Number(t) === Number(raw) ? null : String(Number(t));
    }
  }
  return null;
}

for (const [arquivo, nomes] of Object.entries(alvos)) {
  const fonte = fs.readFileSync(path.join(SOIL, "web", arquivo), "utf8");
  const arvore = acorn.parse(fonte, { ecmaVersion: 2020, locations: true });
  const funcoes = [];
  walk.simple(arvore, { FunctionDeclaration(n) { if (nomes.includes(n.id.name) && n.loc.start.column === 2) funcoes.push(n); } });
  if (funcoes.length !== nomes.length) throw new Error(arquivo + ": " + funcoes.length + " de " + nomes.length);
  for (const f of funcoes) {
    const por = (operador, ini, fim, novo, no) => {
      const velho = fonte.slice(ini, fim);
      if (velho === novo) return;
      lista.push({ arquivo, funcao: f.id.name, operador, ini, fim, velho, novo, linha: no.loc.start.line,
        trecho: fonte.split("\n")[no.loc.start.line - 1].trim().slice(0, 200) });
    };
    const operadorEm = (n) => {   // posição do operador entre os dois lados
      const meio = fonte.slice(n.left.end, n.right.start), i = meio.indexOf(n.operator);
      return [n.left.end + i, n.left.end + i + n.operator.length];
    };
    const texto = (n) => n.type === "Literal" && typeof n.value === "string" || (n.type === "BinaryExpression" && n.operator === "+" && (texto(n.left) || texto(n.right)));
    walk.fullAncestor(f.body, (n, pais) => {
      if (n.type === "BinaryExpression") {
        const [a, b] = operadorEm(n);
        if (ARIT[n.operator] && !texto(n)) por("aritmético", a, b, ARIT[n.operator], n);
        if (REL_LIMITE[n.operator]) por("limite da comparação", a, b, REL_LIMITE[n.operator], n);
        if (REL_INVERTE[n.operator]) por("comparação invertida", a, b, REL_INVERTE[n.operator], n);
      } else if (n.type === "LogicalExpression" && (n.operator === "&&" || n.operator === "||")) {
        const [a, b] = operadorEm(n);
        por("lógico", a, b, n.operator === "&&" ? "||" : "&&", n);
      } else if (n.type === "MemberExpression" && n.object.name === "Math" && /^(min|max)$/.test(n.property.name)) {
        por("mínimo e máximo", n.property.start, n.property.end, n.property.name === "min" ? "max" : "min", n);
      } else if (n.type === "Literal" && typeof n.value === "number") {
        const pai = pais[pais.length - 2];
        const indice = pai && pai.type === "MemberExpression" && pai.computed && pai.property === n;
        if (indice || (pai && pai.type === "Property" && pai.key === n)) return;
        if (n.value !== 0 && !Number.isInteger(n.value)) {
          por("constante +1%", n.start, n.end, String(Number((n.value * 1.01).toPrecision(12))), n);
          const t = digitosTrocados(n.raw);
          if (t) por("algarismos trocados", n.start, n.end, t, n);
        } else if (n.value === 0) por("constante inteira", n.start, n.end, "1", n);
        else {
          por("constante inteira", n.start, n.end, String(n.value + 1), n);
          const t = n.value >= 10 ? digitosTrocados(n.raw) : null;
          if (t) por("algarismos trocados", n.start, n.end, t, n);
        }
      } else if (n.type === "UnaryExpression" && n.operator === "-") {
        por("sinal", n.start, n.start + 1, "+", n);
      } else if (n.type === "UnaryExpression" && n.operator === "!") {
        por("negação", n.start, n.start + 1, "!!", n);
      } else if (n.type === "CallExpression" && n.arguments.length >= 2 && n.callee.type === "Identifier") {
        const [x, y] = n.arguments;
        por("argumentos trocados", x.start, y.end, fonte.slice(y.start, y.end) + fonte.slice(x.end, y.start) + fonte.slice(x.start, x.end), n);
      } else if (n.type === "ExpressionStatement" && (n.expression.type === "AssignmentExpression" || n.expression.type === "UpdateExpression")) {
        por("comando apagado", n.start, n.end, ";", n);
      } else if (n.type === "AssignmentExpression" && (n.operator === "+=" || n.operator === "-=")) {
        const meio = fonte.slice(n.left.end, n.right.start), i = meio.indexOf(n.operator);
        por("aritmético", n.left.end + i, n.left.end + i + 2, n.operator === "+=" ? "-=" : "+=", n);
      }
    });
  }
}
// só ficam os que continuam sendo JavaScript válido
const validos = lista.filter((m) => {
  const fonte = fs.readFileSync(path.join(SOIL, "web", m.arquivo), "utf8");
  try { acorn.parse(fonte.slice(0, m.ini) + m.novo + fonte.slice(m.fim), { ecmaVersion: 2020 }); return true; } catch (e) { return false; }
});
validos.forEach((m, i) => { m.id = i + 1; });
fs.writeFileSync(SAIDA, JSON.stringify(validos, null, 0));
const conta = {};
validos.forEach((m) => { conta[m.operador] = (conta[m.operador] || 0) + 1; });
const porF = {};
validos.forEach((m) => { porF[m.funcao] = (porF[m.funcao] || 0) + 1; });
console.log(validos.length, "mutantes;", lista.length - validos.length, "inválidos");
console.log(conta);
console.log(porF);
