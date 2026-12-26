/* GeoMaker Solo — a análise guardada por inteiro no aparelho (1.8.0), para reabrir e emitir o laudo depois: no campo a análise sai
 * sem internet, e o laudo completo, com os mapas, quando houver sinal. Especificação: docs/AGUA_SOLO_ESPEC.md (B5 e B6).
 *
 * O "documento" é o que entra no laudo e não está no resultado do motor: foto, SHA-256 dela, nome do arquivo e os campos do
 * formulário que pertencem à análise. Escolher outra foto não muda o documento da análise que está na tela. Só funções puras. */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoGuardados = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FORMULARIO = ["lab-ph", "lab-v", "lab-t", "lab-argila", "lab-m", "lab-mo", "lab-p", "lab-k", "b-t", "b-v", "b-m", "b-ca", "lab-prod", "prnt", "obs"];
  var ESTADO = ["analiseId", "resultado", "sensibilidade", "cultura", "dataAnalise", "amostra", "gpsDaAnalise", "coleta", "registro", "documento", "horta"];

  /* ler(id) devolve o texto digitado no campo. */
  function campos(ler) {
    var r = {};
    FORMULARIO.forEach(function (id) { r[id] = ler(id); });
    return r;
  }
  function documento(foto, ler) { return { foto: foto.foto, sha256: foto.sha256, arquivo: foto.arquivo, campos: campos(ler) }; }
  function atualizar(doc, ler) { return Object.assign({}, doc, { campos: campos(ler) }); }

  /* Registro da loja "resultados": só o que a análise precisa para voltar à tela e ao laudo. */
  function registro(estado, op) {
    if (!estado || !estado.resultado || !estado.analiseId) return null;
    var e = {};
    ESTADO.forEach(function (k) { e[k] = estado[k] === undefined ? null : estado[k]; });
    return { id: estado.analiseId, salvo_em: op.salvo_em, app_versao: op.app_versao, motor_versao: estado.resultado.versao_motor, estado: e };
  }

  /* Motivo para não reabrir, ou null. O laudo descreve o método do motor atual: resultado de outro motor não pode sair nele. */
  function impedimento(r, motor) {
    if (!r || !r.estado || !r.estado.resultado) return "Esta análise não está mais guardada por inteiro neste aparelho.";
    if (r.motor_versao !== motor) {
      return "Esta análise foi feita com o motor " + r.motor_versao + ", e o aplicativo agora usa o " + motor + ". Analise a foto de novo.";
    }
    return null;
  }

  return { FORMULARIO: FORMULARIO, ESTADO: ESTADO, documento: documento, atualizar: atualizar, registro: registro, impedimento: impedimento };
});
