/*
 * GeoMaker Solo – banco de análises para pesquisa e metatreino.
 *
 * Cada análise (sozinha ou do lote) vira um registro classificado: classe e ordem do SiBCS,
 * bioma, confiança, rótulo de referência (quando existe) e prioridade de laboratório.
 * O registro fica sempre no aparelho; só é enviado (todo dia às 12 h) se a pessoa consentir,
 * no nível que escolheu (LGPD, Lei 13.709/2018, art. 7º, I, e art. 8º):
 *   "completo"   – resultados, coordenadas, características da imagem e miniatura da foto;
 *   "resultados" – o mesmo, sem a miniatura da foto;
 *   "nao"        – nada sai do aparelho.
 * Para o metatreino valem só os rótulos confirmados (classe_ref de perfil descrito ou
 * laboratório): o modelo nunca aprende com as próprias previsões.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./motor.js"), require("./pesquisa.js"));
  else raiz.GeoColeta = fabrica(raiz.GeoMotor, raiz.GeoPesquisa);
})(typeof self !== "undefined" ? self : this, function (M, P) {
  "use strict";

  var ESQUEMA = 1;
  var NIVEIS = ["completo", "resultados", "nao"];
  var HORA_ENVIO = 12;

  function hex(bytes) {
    return Array.prototype.map.call(bytes, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function bytesAleatorios(n) {
    var c = typeof crypto !== "undefined" ? crypto : (typeof self !== "undefined" ? self.crypto : null);
    var b = new Uint8Array(n);
    if (c && c.getRandomValues) return c.getRandomValues(b);
    for (var i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
    return b;
  }
  /* Identificador aleatório da instalação: agrupa as fotos de um mesmo celular (validação
   * sem vazamento entre aparelhos) sem revelar quem é a pessoa. */
  function novoAparelho(aleatorio) {
    return "ap-" + hex((aleatorio || bytesAleatorios)(8)).slice(0, 16);
  }

  function utf8(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s);
    var e = unescape(encodeURIComponent(s)), out = new Uint8Array(e.length);
    for (var i = 0; i < e.length; i++) out[i] = e.charCodeAt(i);
    return out;
  }
  function vazio(v) { return v === null || v === undefined || String(v).trim() === ""; }

  /* Aprendizado ativo: quanto mais instável ou ambígua a classificação, mais valiosa a análise de laboratório. */
  function prioridade(r) {
    var estab = r.estabilidade === null || r.estabilidade === undefined ? null : Number(r.estabilidade);
    var ent = r.entropia === null || r.entropia === undefined ? 0 : Number(r.entropia);
    var margem = r.margem_1_2 !== null && r.margem_1_2 !== undefined ? Number(r.margem_1_2)
      : (r.prob_1 !== undefined && r.prob_2 !== undefined && r.prob_1 !== null && r.prob_2 !== null ? r.prob_1 - r.prob_2 : 1);
    var score = Math.max(estab === null ? 0 : 1 - estab, ent, 1 - Math.min(1, margem / 0.5));
    score = Math.round(Math.max(0, Math.min(1, score)) * 1000) / 1000;
    var nivel = (estab !== null && estab < 0.6) || margem < 0.1 ? "alta"
      : (estab !== null && estab < 0.9) || ent > 0.6 || margem < 0.2 ? "media" : "baixa";
    return { score: score, nivel: nivel };
  }

  /* Registro classificado de uma análise (o registro de pesquisa completo vai junto). */
  function pacote(reg, info) {
    info = info || {};
    var D = M.dados() || { classes: {} };
    var aparelho = info.aparelho || "";
    var chave = [aparelho, reg.sha256 || "", reg.data_hora_utc || "", reg.amostra || "", reg.arquivo || ""].join("|");
    var cl = D.classes[reg.classe_1] || {};
    var ref = vazio(reg.classe_ref) ? null : String(reg.classe_ref).trim().toUpperCase();
    var confirmado = ref !== null && !!D.classes[ref];
    return {
      id: P.sha256(utf8(chave)).slice(0, 24),
      esquema: ESQUEMA,
      criado_em: reg.data_hora_utc,
      origem: info.origem || "amostra",
      aparelho: aparelho,
      app_versao: info.app_versao || "",
      classificacao: {
        classe: reg.classe_1, nome: reg.nome_1, ordem: cl.ordem || "", bioma: reg.bioma || "sem bioma",
        confianca: reg.confianca, prob: reg.prob_1, estabilidade: reg.estabilidade
      },
      rotulo: {
        classe_ref: ref,
        munsell_umida_ref: vazio(reg.munsell_umida_ref) ? null : String(reg.munsell_umida_ref).trim(),
        munsell_seca_ref: vazio(reg.munsell_seca_ref) ? null : String(reg.munsell_seca_ref).trim(),
        confirmado: confirmado,
        acerto: confirmado ? ref === reg.classe_1 : null
      },
      prioridade_lab: prioridade(reg),
      registro: reg,
      caracteristicas: info.caracteristicas ? Array.prototype.slice.call(info.caracteristicas) : null,
      foto_miniatura: info.foto_miniatura || null,
      enviado: false
    };
  }

  /* Monta o envio diário; devolve null se não houver consentimento ou nada pendente. */
  function paraEnvio(pacotes, nivel, opcoes) {
    opcoes = opcoes || {};
    if (nivel === undefined || nivel === null || nivel === "" || nivel === "pendente" || nivel === "nao") return null;
    if (NIVEIS.indexOf(nivel) < 0) throw new Error("Nível de consentimento inválido: " + nivel);
    var limite = opcoes.limite || 100;
    var regs = pacotes.filter(function (p) { return !p.enviado; }).slice(0, limite).map(function (p) {
      var c = JSON.parse(JSON.stringify(p));
      delete c.enviado; delete c.enviado_em;
      if (nivel === "resultados") delete c.foto_miniatura;
      c.consentimento = nivel;
      return c;
    });
    if (!regs.length) return null;
    return { esquema: ESQUEMA, app: opcoes.app || "", enviado_em: opcoes.agora || new Date().toISOString(), n: regs.length, registros: regs };
  }

  function marcoDoDia(agora, hora) {
    return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), hora, 0, 0, 0);
  }
  /* Já passou das 12 h (hora local) e ainda não houve envio desde o último marco? */
  function devoEnviar(ultimoISO, agora, hora) {
    hora = hora === undefined ? HORA_ENVIO : hora;
    agora = agora || new Date();
    var hoje = marcoDoDia(agora, hora);
    if (!ultimoISO) return agora >= hoje;
    var marco = agora >= hoje ? hoje : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1, hora);
    return new Date(ultimoISO) < marco;
  }
  function proximoHorario(agora, hora) {
    hora = hora === undefined ? HORA_ENVIO : hora;
    var m = marcoDoDia(agora, hora);
    return agora < m ? m : new Date(m.getFullYear(), m.getMonth(), m.getDate() + 1, hora);
  }

  function resumo(pacotes) {
    var r = { total: pacotes.length, pendentes: 0, rotulados: 0, prioridade_alta: 0, por_classe: {}, por_bioma: {} };
    pacotes.forEach(function (p) {
      if (!p.enviado) r.pendentes++;
      if (p.rotulo && p.rotulo.confirmado) r.rotulados++;
      if (p.prioridade_lab && p.prioridade_lab.nivel === "alta" && !(p.rotulo && p.rotulo.confirmado)) r.prioridade_alta++;
      var c = p.classificacao || {};
      r.por_classe[c.classe] = (r.por_classe[c.classe] || 0) + 1;
      r.por_bioma[c.bioma] = (r.por_bioma[c.bioma] || 0) + 1;
    });
    return r;
  }

  function paraJSONL(pacotes) {
    return pacotes.map(function (p) { return JSON.stringify(p); }).join("\n") + (pacotes.length ? "\n" : "");
  }

  return {
    ESQUEMA: ESQUEMA, NIVEIS: NIVEIS, HORA_ENVIO: HORA_ENVIO,
    novoAparelho: novoAparelho, prioridade: prioridade, pacote: pacote, paraEnvio: paraEnvio,
    devoEnviar: devoEnviar, proximoHorario: proximoHorario, resumo: resumo, paraJSONL: paraJSONL
  };
});
