/* Motor 2.1: o modelo treinado em perfis reais (docs/CLASSIFICACAO_ESPEC.md, seção 4a). As árvores são percorridas aqui por
 * outro caminho (nó a nó, direto dos bytes do arquivo) e comparadas com as chances que o scikit-learn deu no treino. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const crypto = require("node:crypto");
const { RAIZ, iniciar, imagemFicha } = require("./_iniciar");

const { D, motor } = iniciar();
const R = D.referencia, S = D.modelo_solos;
const FIX = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "modelo_solos", "casos.json"), "utf8"));
const perto = (a, b, tol = 1e-9, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≉ ${b}`);
const soma = (xs) => xs.reduce((s, x) => s + x, 0);
const bytes = (t) => Uint8Array.from(Buffer.from(t, "base64"));

/* Leitura independente do arquivo: uma árvore por vez, com os filhos nos 4 bits baixos (esquerda) e altos (direita). */
function refazer(m, x) {
  const nos = bytes(m.nos), tam = bytes(m.tamanhos), f = Buffer.from(m.folhas, "base64"), K = m.classes.length, bruto = m.base.slice();
  let n0 = 0, f0 = 0;
  tam.forEach((n, t) => {
    let i = n ? 0 : 8;
    while (i < 8) {
      const [a, b, c] = nos.subarray(3 * (n0 + i), 3 * (n0 + i) + 3), v = x[a & 127];
      i = (v === null || Number.isNaN(v) ? a > 127 : v <= m.cortes[a & 127][b]) ? c & 15 : c >> 4;
    }
    bruto[t % K] += m.escala * f.readInt16LE(2 * (f0 + i - 8));
    n0 += n; f0 += n + 1;
  });
  const maior = Math.max(...bruto), e = bruto.map((y) => Math.exp(y - maior));
  return e.map((y) => y / soma(e));
}

test("modelo pequeno, feito à mão: corte, lado do dado que falta, folha única e soma das árvores", () => {
  // duas classes, duas informações; árvore da classe 0 com dois nós e a da classe 1 com uma folha só
  const nos = Buffer.from([0 | 128, 0, 1 << 4 | 8, 1, 1, 9 | 10 << 4]), folhas = Buffer.alloc(8);
  [100, -200, 300, 50].forEach((v, i) => folhas.writeInt16LE(v, 2 * i));
  const m = { classes: ["a", "b"], entradas: ["x", "y"], cortes: [[2.5], [0, 7]], base: [0.1, -0.1], escala: 0.01, iteracoes: 1,
    nos: nos.toString("base64"), folhas: folhas.toString("base64"), tamanhos: Buffer.from([2, 0]).toString("base64") };
  const A = motor.abrirArvores(m), casos = [[[2.5, 9], 1.0], [[NaN, 9], 1.0], [[2.6, 7], -2.0], [[3, 7.1], 3.0], [[3, NaN], 3.0]];
  for (const [x, folha] of casos) {
    const p = motor.chancesDasArvores(A, x), d = (0.1 + folha) - (-0.1 + 0.5);
    perto(p[0], 1 / (1 + Math.exp(-d)), 1e-12, String(x));
    perto(p[0] + p[1], 1, 1e-15);
    refazer(m, x).forEach((y, k) => perto(p[k], y, 1e-15));
  }
});

test("arquivo do modelo: classes, entradas, tamanho, árvores inteiras e ligação com as tabelas medidas", () => {
  const poucos = R.classes.filter((c, k) => Math.min(R.n.A[k], R.n.B[k]) < 30);
  assert.deepEqual(S.fora.map((x) => x.codigo), poucos);
  assert.deepEqual(S.classes, R.classes.filter((c) => !poucos.includes(c)));
  assert.deepEqual(S.entradas, ["matiz", "valor", "croma", "erro_cor", "horizonte_b", "lat", "lon", "bioma", ...R.evidencias]);
  assert.deepEqual(S.biomas, Object.keys(R.biomas));
  assert.ok(fs.statSync(path.join(RAIZ, "dados", "modelo_solos.json")).size < 300 * 1024);
  const tam = bytes(S.tamanhos), nos = bytes(S.nos), folhas = Buffer.from(S.folhas, "base64").length / 2;
  assert.equal(tam.length, S.iteracoes * S.classes.length);
  assert.equal(nos.length, 3 * soma([...tam]));
  assert.equal(folhas, soma([...tam].map((n) => n + 1)));
  let n0 = 0;
  for (const n of tam) {  // cada nó e cada folha da árvore aparecem uma vez como filho, e o filho vem depois do pai
    const filhos = [];
    for (let i = 0; i < n; i++) {
      const [a, b, c] = nos.subarray(3 * (n0 + i), 3 * (n0 + i) + 3);
      assert.ok((a & 127) < S.entradas.length && b < S.cortes[a & 127].length);
      for (const f of [c & 15, c >> 4]) { assert.ok(f >= 8 || f > i); filhos.push(f); }
    }
    const esperados = [...Array(Math.max(n - 1, 0)).keys()].map((i) => i + 1).concat([...Array(n ? n + 1 : 0).keys()].map((i) => i + 8));
    assert.deepEqual(filhos.sort((x, y) => x - y), esperados);
    n0 += n;
  }
  S.cortes.forEach((v) => v.forEach((x, i) => assert.ok(Number.isFinite(x) && (i === 0 || x > v[i - 1]))));
  assert.equal(R.modelo_sha256, crypto.createHash("sha256").update(S.nos + S.folhas + S.tamanhos).digest("hex"), "modelo e tabelas do mesmo treino");
});

test("as chances do app são as do scikit-learn, com respostas faltando e sem lugar", () => {
  const A = motor.abrirArvores(S);
  assert.ok(FIX.entradas.length >= 300);
  let vazios = 0, maior = 0;
  FIX.entradas.forEach((x, i) => {
    const p = motor.chancesDasArvores(A, x.map((v) => (v === null ? NaN : v)));
    perto(soma(p), 1, 1e-12);
    p.forEach((y, k) => { maior = Math.max(maior, Math.abs(y - FIX.chances[i][k])); });
    refazer(S, x).forEach((y, k) => perto(p[k], y, 1e-12));
    vazios += x.filter((v) => v === null).length;
  });
  assert.ok(vazios > 300 && maior < 1e-3, `maior diferença ${maior}`);
});

const GRUPOS = [[0.7, { gley: false, h: 5, v: 4, c: 6 }], [0.3, { gley: false, h: 7.5, v: 5, c: 4 }]];
const PEDIDO = { horizonte: "B", sigma: 4, lat: -15.8, lon: -47.9, bioma: "Cerrado", textura: "argilosa", gradiente: 1.3, relevo: "plano" };

test("mistura: média geométrica nas classes do modelo; a classe de fora guarda a chance das frequências", () => {
  for (const pedido of [PEDIDO, { horizonte: "A", sigma: 8.08 }, Object.assign({}, PEDIDO, { drenagem: "ma", profundidade_solo: "ate_50", estrutura: "macica", cerosidade: "nao" })]) {
    const pr = motor.probabilidades(motor.contexto(pedido), GRUPOS), nivel = (e) => {
      const v = pedido[e === "profundidade" ? "profundidade_solo" : e];
      return v === undefined ? NaN : e === "gradiente" ? R.cortes_gradiente.filter((c) => v >= c).length : R.niveis[e].indexOf(v);
    };
    const resto = [pedido.sigma, pedido.horizonte === "B" ? 1 : 0, pedido.lat === undefined ? NaN : pedido.lat, pedido.lon === undefined ? NaN : pedido.lon,
      pedido.bioma ? Object.keys(R.biomas).indexOf(pedido.bioma) : NaN, ...R.evidencias.map(nivel)];
    const q = S.classes.map(() => 0);
    GRUPOS.forEach(([a, m]) => refazer(S, [m.h, m.v, m.c, ...resto]).forEach((y, k) => { q[k] += a * y; }));
    const dentro = S.classes.map((c) => R.classes.indexOf(c)), massa = soma(dentro.map((k) => pr.frequencias[k]));
    const raiz = dentro.map((k, j) => Math.sqrt(pr.frequencias[k] * q[j])), C = massa / soma(raiz);
    dentro.forEach((k, j) => { perto(pr.p[k], C * raiz[j], 1e-12, S.classes[j]); perto(pr.modelo[k], q[j], 1e-12); });
    R.classes.forEach((c, k) => { if (!S.classes.includes(c)) { assert.equal(pr.p[k], pr.frequencias[k]); assert.equal(pr.modelo[k], null); } });
    perto(pr.constante, C, 1e-12);
    perto(soma(pr.p), 1, 1e-12);
    // sem o modelo, a conta das frequências sai pura
    motor.probabilidades(motor.contexto(Object.assign({ modelo: false }, pedido)), GRUPOS).p.forEach((x, k) => perto(x, pr.frequencias[k], 1e-15));
  }
});

test("o resultado traz as duas chances e a constante, e o motivo diz o que o modelo daria sozinho", () => {
  const img = imagemFicha(D, "2.5YR 3/6"), r = motor.analisarPixels(img.rgb, { larg: img.larg, alt: img.alt, canais: 4, lat: -17.8, lon: -51, umidade: "umido", textura: "argilosa", simulacoes: 0 });
  const m = r.conta.modelo;
  assert.equal(r.versao_motor, "2.1.0");
  r.classes.concat([{ codigo: "outras", prob: r.fora_lista }]).forEach((c) => {
    if (m.chance[c.codigo] === null) perto(c.prob, m.frequencias[c.codigo], 1e-15, c.codigo);
    else perto(c.prob, m.constante * Math.sqrt(m.frequencias[c.codigo] * m.chance[c.codigo]), 1e-12, c.codigo);
  });
  assert.match(r.classes[0].motivos.join(" "), /Modelo treinado em perfis: sozinho daria \d+% a esta classe; as frequências, \d+%/);
});

test("com o modelo, o acerto medido não piora em nenhum resumo, e melhora com todas as respostas", () => {
  for (const H of ["B", "A"]) {
    const d = R.desempenho[H];
    for (const [s, r] of Object.entries(d.resumo)) {
      const antes = d.sem_modelo[s];
      for (const tipo of ["cor", "cor_textura", "completo"]) {
        assert.ok(r[tipo].logloss <= antes[tipo].logloss + 0.006, `${H} ${s} ${tipo}: ${antes[tipo].logloss} → ${r[tipo].logloss}`);
        assert.ok(r[tipo].cobertura.every((c) => c > 0.87 && c < 0.94), `${H} ${s} ${tipo} cobertura ${r[tipo].cobertura}`);
        // a chance média de cada classe continua perto da frequência real dela: o treino não exagera as classes raras
        assert.ok(r[tipo].desvio <= antes[tipo].desvio && r[tipo].desvio < 5, `${H} ${s} ${tipo} desvio ${antes[tipo].desvio} → ${r[tipo].desvio}`);
      }
      assert.ok(r.completo.logloss < antes.completo.logloss - 0.05 && r.completo.ordem > antes.completo.ordem, `${H} ${s}`);
    }
  }
});
