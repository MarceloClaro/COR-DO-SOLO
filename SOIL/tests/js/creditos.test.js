/* Chaves de crédito: números primos em sequência (3, 5, 7, 11, ...), 15 análises por chave, cumulativas. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { iniciar } = require("./_iniciar");

const C = iniciar().creditos;

test("reconhece primos e acha o próximo da sequência", () => {
  const n = [1, 2, 3, 4, 5, 9, 11, 15, 17, 25, 49, 97, 7919, 7917];
  assert.deepEqual(n.map(C.ehPrimo), [false, true, true, false, true, false, true, false, true, false, false, true, true, false]);
  assert.equal(C.proximoPrimo(3), 5);
  assert.equal(C.proximoPrimo(7), 11);
  assert.equal(C.proximoPrimo(13), 17);
  assert.equal(C.proximoPrimo(7907), 7919);
  assert.equal(C.CREDITOS_POR_CHAVE, 15);
  assert.equal(C.PRIMEIRA_CHAVE, 3);
});

test("o app começa travado e a primeira chave é 3", () => {
  const e = C.novo();
  assert.equal(e.saldo, 0);
  assert.equal(C.pode(e, 1), false);
  const r = C.resgatar(e, "3", "2026-12-11T10:00:00Z");
  assert.equal(r.ok, true);
  assert.equal(r.estado.saldo, 15);
  assert.match(r.mensagem, /aceita/i);
  assert.equal(e.saldo, 0, "não altera o estado recebido");
  assert.deepEqual(r.estado.resgates, [{ chave: 3, creditos: 15, data: "2026-12-11T10:00:00Z" }]);
});

test("cada primo seguinte libera mais 15 análises: 3, 5, 7, 11, 13, 17", () => {
  let e = C.novo();
  [3, 5, 7, 11, 13, 17].forEach((p, i) => {
    const r = C.resgatar(e, String(p));
    assert.equal(r.ok, true, String(p));
    e = r.estado;
    assert.equal(e.saldo, 15 * (i + 1));
    assert.equal(e.ultima_chave, p);
  });
  assert.deepEqual(C.chavesUsadas(e), [3, 5, 7, 11, 13, 17]);
});

test("chave fora de ordem, não prima, repetida ou mal digitada é recusada sem revelar a próxima", () => {
  const e = C.resgatar(C.novo(), "3").estado;
  for (const x of ["7", "4", "9", "2", "1", "abc", "", "  ", "5.0", "-5", "1e1", "5a", "05x", null, undefined]) {
    const r = C.resgatar(e, x);
    assert.equal(r.ok, false, String(x));
    assert.equal(r.estado.saldo, 15, String(x));
    assert.doesNotMatch(r.mensagem, /\b5\b/, "a mensagem não pode entregar a próxima chave");
  }
  assert.match(C.resgatar(e, "3").mensagem, /já foi usada/);
  assert.match(C.resgatar(e, "7").mensagem, /inválida/);
  assert.match(C.resgatar(e, "abc").mensagem, /número/);
});

test("aceita espaços em volta e zeros à esquerda", () => {
  assert.equal(C.resgatar(C.novo(), " 3 ").ok, true);
  assert.equal(C.resgatar(C.novo(), "003").ok, true);
});

test("créditos são cumulativos: a nova chave soma ao saldo que restou", () => {
  let e = C.resgatar(C.novo(), "3").estado;
  e = C.consumir(e, 10).estado;
  assert.equal(e.saldo, 5);
  e = C.resgatar(e, "5").estado;
  assert.equal(e.saldo, 20);
  e = C.resgatar(e, "7").estado;
  assert.equal(e.saldo, 35);
  assert.equal(e.usados, 10);
});

test("cada análise consome 1 crédito e o app trava ao zerar", () => {
  let e = C.resgatar(C.novo(), "3").estado;
  for (let i = 0; i < 15; i++) {
    const r = C.consumir(e, 1);
    assert.equal(r.ok, true);
    e = r.estado;
  }
  assert.equal(e.saldo, 0);
  assert.equal(C.pode(e, 1), false);
  const r = C.consumir(e, 1);
  assert.equal(r.ok, false);
  assert.equal(r.estado.saldo, 0);
  assert.match(r.mensagem, /próxima chave/);
  e = C.resgatar(e, "5").estado;
  assert.equal(C.pode(e, 15), true);
  assert.equal(C.pode(e, 16), false, "lote maior que o saldo");
  assert.equal(C.consumir(e, 16).ok, false);
  assert.equal(C.consumir(e, 0).ok, false);
  assert.equal(C.consumir(e, 2.5).ok, false);
});

test("o saldo salvo é recalculado a partir das chaves e do consumo", () => {
  const e = C.consumir(C.resgatar(C.resgatar(C.novo(), "3").estado, "5").estado, 3).estado;
  const salvo = JSON.parse(JSON.stringify(e));
  assert.deepEqual(C.normalizar(salvo), e);
  // editar só o saldo no armazenamento não cria créditos
  assert.equal(C.normalizar(Object.assign({}, salvo, { saldo: 9999 })).saldo, 27);
  for (const lixo of [null, undefined, "x", 3, [], {}, { ultima_chave: 4, usados: 0 }, { ultima_chave: 5, usados: -1 },
    { ultima_chave: 5, usados: 1.5 }, { ultima_chave: "5", usados: 0 }]) {
    assert.deepEqual(C.normalizar(lixo), C.novo(), JSON.stringify(lixo));
  }
  // consumo maior que o concedido não deixa saldo negativo
  assert.equal(C.normalizar({ versao: 1, ultima_chave: 3, usados: 40, resgates: [] }).saldo, 0);
});
