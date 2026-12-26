/*
 * GeoMaker Solo – créditos de análise liberados por chave.
 *
 * Cada chave é o número primo seguinte da sequência 3, 5, 7, 11, 13, 17, ... e libera
 * 15 análises (CREDITOS_POR_CHAVE). Os créditos são cumulativos: a chave nova soma ao
 * saldo que restou. Cada foto analisada (sozinha ou no lote) consome 1 crédito; com o
 * saldo zerado o app trava até a próxima chave da sequência.
 *
 * O saldo nunca é guardado como verdade: é recalculado pelas chaves aceitas e pelo
 * consumo, de modo que editar só o número do saldo no armazenamento não cria créditos.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoCreditos = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CREDITOS_POR_CHAVE = 15;
  var PRIMEIRA_CHAVE = 3;
  var VERSAO = 1;

  function inteiroValido(n) { return typeof n === "number" && Number.isSafeInteger(n); }

  function ehPrimo(n) {
    if (!inteiroValido(n) || n < 2) return false;
    if (n < 4) return true;
    if (n % 2 === 0 || n % 3 === 0) return false;
    for (var d = 5; d * d <= n; d += 6) if (n % d === 0 || n % (d + 2) === 0) return false;
    return true;
  }

  function proximoPrimo(n) {
    var p = Math.max(2, Math.floor(n) + 1);
    while (!ehPrimo(p)) p++;
    return p;
  }

  /* Chaves aceitas até `ultima`, em ordem: 3, 5, 7, ..., ultima. */
  function sequenciaAte(ultima) {
    var l = [];
    if (ultima === null) return l;
    for (var p = PRIMEIRA_CHAVE; p <= ultima; p = proximoPrimo(p)) l.push(p);
    return l;
  }

  function calcularSaldo(ultima, usados) {
    return Math.max(0, CREDITOS_POR_CHAVE * sequenciaAte(ultima).length - usados);
  }

  function novo() {
    return { versao: VERSAO, ultima_chave: null, usados: 0, saldo: 0, resgates: [] };
  }

  function copiar(e) {
    return { versao: VERSAO, ultima_chave: e.ultima_chave, usados: e.usados, saldo: e.saldo,
      resgates: e.resgates.map(function (r) { return { chave: r.chave, creditos: r.creditos, data: r.data }; }) };
  }

  /* Valida o estado lido do armazenamento; qualquer incoerência volta ao estado inicial. */
  function normalizar(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return novo();
    var u = o.ultima_chave === undefined ? null : o.ultima_chave, usados = o.usados;
    if (u !== null && (!ehPrimo(u) || u < PRIMEIRA_CHAVE)) return novo();
    if (!inteiroValido(usados) || usados < 0) return novo();
    if (u === null && usados !== 0) return novo();
    var resgates = Array.isArray(o.resgates) ? o.resgates.filter(function (r) {
      return r && ehPrimo(r.chave) && r.chave <= (u || 0);
    }).map(function (r) {
      return { chave: r.chave, creditos: CREDITOS_POR_CHAVE, data: typeof r.data === "string" ? r.data : null };
    }) : [];
    return { versao: VERSAO, ultima_chave: u, usados: usados, saldo: calcularSaldo(u, usados), resgates: resgates };
  }

  function proximaChave(e) { return e.ultima_chave === null ? PRIMEIRA_CHAVE : proximoPrimo(e.ultima_chave); }
  function chavesUsadas(e) { return sequenciaAte(e.ultima_chave); }
  function pode(e, n) { return inteiroValido(n) && n > 0 && e.saldo >= n; }

  function resgatar(e, entrada, data) {
    var t = entrada === null || entrada === undefined ? "" : String(entrada).trim();
    if (!/^\d+$/.test(t)) return { ok: false, estado: e, mensagem: "Digite o número da chave, só com algarismos." };
    var chave = Number(t);
    if (!inteiroValido(chave)) return { ok: false, estado: e, mensagem: "Chave inválida. Confira o número com quem forneceu a chave." };
    if (e.ultima_chave !== null && ehPrimo(chave) && chave >= PRIMEIRA_CHAVE && chave <= e.ultima_chave)
      return { ok: false, estado: e, mensagem: "Esta chave já foi usada neste aparelho." };
    if (chave !== proximaChave(e))
      return { ok: false, estado: e, mensagem: "Chave inválida. Confira o número com quem forneceu a chave." };
    var n = copiar(e);
    n.ultima_chave = chave;
    n.saldo = calcularSaldo(chave, n.usados);
    n.resgates.push({ chave: chave, creditos: CREDITOS_POR_CHAVE, data: data || new Date().toISOString() });
    return { ok: true, estado: n, creditos: CREDITOS_POR_CHAVE,
      mensagem: "Chave aceita: +" + CREDITOS_POR_CHAVE + " análises. Saldo: " + n.saldo + "." };
  }

  function consumir(e, n) {
    if (!inteiroValido(n) || n <= 0) return { ok: false, estado: e, mensagem: "Quantidade de análises inválida." };
    if (e.saldo < n) {
      return { ok: false, estado: e, mensagem: "Créditos insuficientes: " + n + (n === 1 ? " análise necessária" : " análises necessárias") + ", saldo " + e.saldo +
        ". Insira a próxima chave para liberar mais " + CREDITOS_POR_CHAVE + " análises." };
    }
    var c = copiar(e);
    c.usados += n;
    c.saldo = calcularSaldo(c.ultima_chave, c.usados);
    return { ok: true, estado: c, mensagem: "" };
  }

  return {
    CREDITOS_POR_CHAVE: CREDITOS_POR_CHAVE, PRIMEIRA_CHAVE: PRIMEIRA_CHAVE,
    ehPrimo: ehPrimo, proximoPrimo: proximoPrimo, novo: novo, normalizar: normalizar,
    resgatar: resgatar, consumir: consumir, pode: pode, chavesUsadas: chavesUsadas
  };
});
