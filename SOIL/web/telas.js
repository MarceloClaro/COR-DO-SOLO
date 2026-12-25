/*
 * GeoMaker Solo – trechos de tela da cor e da classificação (docs/CALIBRACAO_ESPEC.md, seção 7).
 *
 * Perguntas de campo, acerto esperado com as respostas dadas, medida da folha branca e, no resultado, o acerto medido, as
 * ordens, a conta da classificação e as calibrações feitas por causa do celular. Cada função recebe dados já calculados e
 * devolve HTML (ou texto); quem põe na página e responde aos toques é o app.js. Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./motor.js"));
  else raiz.GeoTelas = fabrica(raiz.GeoMotor);
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";

  var CAMPOS = ["estrutura", "cerosidade", "profundidade", "drenagem", "relevo"];
  var TEXTOS = {
    achada: "Folha encontrada na foto: a cor é corrigida por ela. Se o círculo não estiver na folha, toque nela.",
    tocada: "A cor é corrigida pela folha no ponto tocado. Toque de novo para trocar.",
    nao_achada: "Não achei a folha branca nesta foto. Se ela aparece, ligue a correção e toque nela; sem a folha, a cor pesa menos na classificação."
  };
  var SITUACAO = { ok: ["alta", "conferida"], atencao: ["moderada", "com ressalva"], nao_usada: ["Inapta", "não usada"] };

  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function n(x, casas) { return Number(x).toLocaleString("pt-BR", { minimumFractionDigits: casas || 0, maximumFractionDigits: casas || 0 }); }
  function pct(x, casas) { return n(100 * x, casas) + "%"; }
  function css(c) { return "rgb(" + c.map(function (v) { return Math.round(Math.min(255, Math.max(0, v))); }).join(",") + ")"; }
  function perguntaDe(id) { return M.dados().perguntas.filter(function (q) { return q.id === id; })[0]; }
  function coluna(id) { return id === "profundidade" ? "profundidade_solo" : id; }
  /* Tabela de duas colunas do resultado: [rótulo, valor]; o par ausente (null) fica de fora. */
  function linhasTabela(pares) {
    return '<table class="tabela"><tbody>' + pares.filter(Boolean).map(function (p) { return "<tr><td>" + esc(p[0]) + "</td><td>" + esc(p[1]) + "</td></tr>"; }).join("") + "</tbody></table>";
  }
  function barra(nome, valor) {
    return '<div class="classe"><div class="classe-topo"><span>' + esc(nome) + "</span><span>" + pct(valor) + "</span></div>" +
      '<div class="trilho"><span style="width:' + Math.max(2, 100 * valor) + '%"></span></div></div>';
  }

  // ------------------------------------------------------------- perguntas de campo --
  /* Uma pergunta do formulário: rótulo com ajuda, e as opções com "Não sei" primeiro. `atual`: nível já respondido. */
  function pergunta(q, atual) {
    var id = "ajuda-" + q.id, escolhido = atual || "";
    var opcoes = [{ id: "", rotulo: "Não sei" }].concat(q.niveis);
    return '<div class="pergunta"><p class="rotulo">' + esc(q.rotulo) + ' <button type="button" class="link" data-ajuda="' + id + '" aria-expanded="false" aria-controls="' + id +
      '">como ver?</button></p>' +
      '<div class="ajuda" id="' + id + '" hidden>' + esc(q.ajuda) + "<br>" + q.niveis.map(function (x) { return "<b>" + esc(x.rotulo) + "</b>: " + esc(x.ajuda); }).join(".<br>") + ".</div>" +
      '<div class="fichas" role="radiogroup" aria-label="' + esc(q.rotulo) + '">' + opcoes.map(function (x) {
        return '<button type="button" role="radio" aria-checked="' + (x.id === escolhido) + '" data-campo="' + coluna(q.id) + '" data-nivel="' + x.id + '">' + esc(x.rotulo) + "</button>";
      }).join("") + "</div></div>";
  }

  // --------------------------------------------------------------- acerto esperado --
  /* Acerto medido com o que já foi informado no formulário, pela mesma conta do motor: f traz as entradas da análise mais
   * `folha` (há folha branca na foto?) e `perfil_cor` (calibração do celular, ou null). */
  function previsao(f) {
    var D = M.dados(), E = D.calibracao.erro, perfil = M.relacaoTextural(f.argila_a, f.argila_b, false), H = f.horizonte === "A" ? "A" : "B";
    var lat = f.lat === undefined ? null : f.lat, lon = f.lon === undefined ? null : f.lon, argila = perfil ? perfil[H === "A" ? "argila_a" : "argila_b"] : null;
    var erro = { camera: !f.folha ? E.sem_papel : f.perfil_cor ? Math.max(E.minimo, f.perfil_cor.sigma) : E.papel,
      conversao: f.umidade === "umido" ? 0 : D.referencia.umidade.conversao.erro_conversao };
    erro.total = Math.hypot(erro.camera, erro.conversao);
    var ctx = M.contexto({ horizonte: H, sigma: erro.total, lat: lat, lon: lon, bioma: null, textura: f.textura || (argila === null ? null : M.texturaDaArgila(argila)),
      gradiente: perfil ? perfil.relacao : null, profundidade_solo: f.profundidade_solo, drenagem: f.drenagem, estrutura: f.estrutura,
      cerosidade: f.cerosidade, relevo: f.relevo });
    return { erro: erro, folha: !!f.folha, desempenho: M.desempenhoMedido(H, erro.total, M.detectarBioma(lat, lon).nome !== null, ctx.niveis) };
  }
  function proximo(d) {
    var p = d.proximas[0];
    return p ? "O que mais ajuda agora: " + perguntaDe(p.evidencia).pedido + " (sobe para " + pct(p.top1) + ")." :
      "Com todas as respostas dadas, só a descrição do perfil e o laboratório aumentam o acerto.";
  }
  function acerto(p) {
    var d = p.desempenho;
    return "Com estas informações, o app acerta a classe em <b>" + pct(d.top1) + "</b> e a ordem em <b>" + pct(d.ordem) + "</b> de " + n(d.n) + " perfis reais de teste. " +
      esc(proximo(d)) + (p.folha ? "" : " Uma folha branca na foto também melhora a cor.");
  }

  // ----------------------------------------------------------------- folha branca --
  /* Resultado da foto da folha sozinha: a cor antes e depois da correção e o próximo passo, ou o que refazer. */
  function folha(av) {
    var lin = av.corrigida, cor = M.labParaRgb(lin);
    var h = '<div class="cores duas"><div class="cor"><div class="amostra" style="background:' + css(av.ref) + '"></div><b>na foto</b>como o celular viu</div>' +
      '<div class="cor"><div class="amostra" style="background:' + css(cor) + '"></div><b>corrigida</b>a cor conhecida da folha</div></div>';
    if (!av.ok) return h + '<p class="alerta">' + av.problemas.map(function (p) { return esc(p.texto); }).join(" ") + "</p>";
    return h + '<p class="alerta">' + (av.avisos.length ? av.avisos.map(function (a) { return esc(a.texto); }).join(" ") : "Luz pareja: a claridade varia " + pct(av.uniformidade - 1) +
      " de um lado para o outro da folha.") + " Agora, sem sair do lugar, fotografe o solo sobre esta folha, com um pedaço dela aparecendo.</p>";
  }
  /* A folha dentro da foto do solo: vale para corrigir a cor? `comparacao` é a da primeira foto com esta, ou null. */
  function folhaNaFoto(achada, comparacao, tocada) {
    if (!achada) return { usar: false, texto: TEXTOS.nao_achada };
    if (achada.estourado > M.dados().calibracao.limites.fracao_estouro) return { usar: false, texto: M.dados().calibracao.textos.ponto_estourado };
    var difere = comparacao && !comparacao.mesma_folha ? comparacao.texto.charAt(0).toUpperCase() + comparacao.texto.slice(1) + "." : "";
    if (difere && !tocada) return { usar: false, texto: difere };
    return { usar: true, texto: tocada ? (difere ? difere + " Por enquanto, vale o ponto tocado." : TEXTOS.tocada) : TEXTOS.achada };
  }

  // --------------------------------------------------------- calibração do celular --
  function data(iso) { var s = String(iso || "").slice(0, 10); return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4); }
  /* Resultado do ajuste com as cores conhecidas, ou o que falta. */
  function ajuste(aj) {
    if (!aj.ok) return '<p class="alerta">' + esc(aj.motivo) + "</p>";
    return '<p class="alerta"><b>' + esc(aj.nome.charAt(0).toUpperCase() + aj.nome.slice(1)) + "</b>, com " + aj.n + " cores conhecidas. " + esc(aj.motivo) + "</p>" +
      '<div class="rolagem"><table class="tabela grade-tabela numeros"><thead><tr><th>Correção testada</th><th>Erro por canal</th><th>Situação</th></tr></thead><tbody>' + aj.candidatos.map(function (c) {
        return "<tr><td>" + esc(c.nome) + "</td><td>" + (c.possivel ? n(c.erro, 1) : "–") + "</td><td>" + esc(c.modelo === aj.modelo ? "escolhida" : c.possivel ? "testada" : c.motivo) + "</td></tr>";
      }).join("") + '</tbody></table></div><p class="dica">Erro antes: ' + n(aj.erro_antes, 1) + ". Erro depois: " + n(aj.erro_depois, 1) + ". Cada erro foi medido em cores deixadas fora do ajuste, " +
      (aj.deixados === "foto" ? "uma foto por vez" : "uma por vez") + ". Fica a correção mais simples entre as que empatam com a melhor.</p>";
  }
  /* Uma calibração guardada, em uma linha da lista. */
  function perfil(p) {
    return "<b>" + esc(p.nome || "celular sem identificação na foto") + "</b>" + (p.ativa ? ' <span class="pill alta">em uso</span>' : "") + "<small>" + p.n + " cores, em " + data(p.criado_em) +
      " · erro por canal: " + n(p.erro_antes, 1) + " antes, " + n(p.erro_depois, 1) + " depois</small>";
  }
  /* Fichas do app separadas em matiz e valor/croma, na ordem da carta, para escolher sem digitar. */
  function opcoesMunsell(fichas) {
    var matizes = [], porMatiz = {};
    fichas.forEach(function (f) {
      var i = f.n.indexOf(" "), m = i < 0 ? "N" : f.n.slice(0, i), vc = f.n.slice(i < 0 ? 1 : i + 1);   // cinza neutro: "N2.5"
      if (!porMatiz[m]) { porMatiz[m] = []; matizes.push(m); }
      porMatiz[m].push(vc);
    });
    return { matizes: matizes, fichas: porMatiz };
  }
  function notacao(matiz, vc) { return matiz === "N" ? matiz + vc : matiz + " " + vc; }

  /* Acerto do método medido na validação (docs/CLASSIFICACAO_ESPEC.md), para a janela "Sobre". */
  function acertoGeral() {
    var R = M.dados().referencia, b = R.desempenho.B.resumo["4.0"];
    return "O método foi testado em " + n(R.perfis.usados) + " perfis reais de " + n(R.perfis.levantamentos) + " levantamentos, com cada levantamento julgado sem os próprios perfis. " +
      "Só com a foto e a folha branca, a classe sai certa em <b>" + pct(b.cor.top1) + "</b> e a ordem em <b>" + pct(b.cor.ordem) + "</b>. Com todas as respostas de campo, em <b>" +
      pct(b.completo.top1) + "</b> e <b>" + pct(b.completo.ordem) + "</b>: as respostas contam mais que a foto.";
  }

  // -------------------------------------------------------------------- resultado --
  function acertoMedido(res) {
    var d = res.desempenho;
    return "Com as mesmas informações, o app acertou a classe em <b>" + pct(d.top1) + "</b> de " + n(d.n) + " perfis reais de teste, a classe estava entre as três primeiras em <b>" + pct(d.top3) +
      "</b> e a ordem estava certa em <b>" + pct(d.ordem) + "</b>. " + esc(proximo(d));
  }
  function ordens(res) {
    var cinco = res.ordens.slice(0, 5), resto = res.ordens.slice(5).reduce(function (s, o) { return s + o.prob; }, 0);
    return '<h3>Ordem (1º nível do SiBCS)</h3><div class="classes">' + cinco.map(function (o) { return barra(o.ordem, o.prob); }).join("") + "</div>" +
      '<p class="dica">Demais ordens: ' + pct(resto) + ". Classe fora da lista do app: " + pct(res.fora_lista) + ".</p>";
  }
  function rotuloFator(f, res) {
    if (f.id === "cor") return "Cor úmida " + M.formatarMunsell(res.grupos[0].umida.notacao);
    if (f.id === "lugar") return res.entrada.lat !== null && res.bioma.nome ? "Lugar (perfis em volta do ponto)" : "Frequência no país";
    if (f.id === "modelo") return "Modelo treinado com fotos";
    if (f.id === "mosqueado") return "Mosqueado na foto";
    var q = perguntaDe(f.id), nivel = q.niveis.filter(function (x) { return x.id === f.nivel; })[0];
    return q.rotulo + ": " + (f.id === "gradiente" ? n(res.perfil.relacao, 2) : nivel ? nivel.rotulo : f.nivel);
  }
  /* A conta das três classes mais prováveis: cada informação, o peso e a frequência dela nos perfis da classe; depois, a
   * chance pelas frequências, a do modelo treinado e a final. */
  function conta(res) {
    var tres = res.classes.slice(0, 3), m = res.conta.modelo;
    function linha(nome, valor, forte) {
      var b = forte ? ["<b>", "</b>"] : ["", ""];
      return "<tr><td>" + b[0] + nome + b[1] + "</td><td>–</td>" + tres.map(function (c) { return "<td>" + b[0] + (valor(c) === null ? "–" : n(100 * valor(c), 1)) + b[1] + "</td>"; }).join("") + "</tr>";
    }
    return '<details class="lab"><summary>Como a chance foi calculada</summary>' +
      '<p class="dica">Cada número é a porcentagem dos perfis da classe com aquela informação; na cor, é a semelhança com as cores da classe, e no lugar, a parte da classe entre os perfis em volta. ' +
      "A chance pelas frequências é o produto da coluna, com cada número elevado ao peso, dividido pela soma das " + res.conta.classes.length + " classes.</p>" +
      '<p class="dica">O modelo foi treinado nos mesmos perfis e conta também o efeito de uma informação sobre a outra. A chance da classe é a média geométrica das duas, ajustada para a soma não mudar' +
      (tres.some(function (c) { return m.chance[c.codigo] === null; }) ? "; a classe com traço tem poucos perfis medidos, e ali vale a chance pelas frequências" : "") + ".</p>" +
      '<div class="rolagem"><table class="tabela grade-tabela numeros"><thead><tr><th>Informação</th><th>Peso</th>' + tres.map(function (c) { return "<th>" + esc(c.codigo) + " (%)</th>"; }).join("") +
      "</tr></thead><tbody>" + res.conta.fatores.map(function (f) {
        return "<tr><td>" + esc(rotuloFator(f, res)) + "</td><td>" + n(f.peso, 2) + "</td>" + tres.map(function (c) { return "<td>" + n(100 * f.valores[c.codigo], 1) + "</td>"; }).join("") + "</tr>";
      }).join("") + linha("Chance pelas frequências", function (c) { return m.frequencias[c.codigo]; }) + linha("Chance pelo modelo treinado", function (c) { return m.chance[c.codigo]; }) +
      linha("Chance da classe", function (c) { return c.prob; }, true) + "</tbody></table></div></details>";
  }
  /* As dez calibrações por causa do celular, cada uma com fórmula, conta, resultado e contraprova. `citar(ids)`: fontes. */
  function calibracoes(res, citar) {
    var itens = res.calibracao;
    if (!itens) return '<p class="dica">As calibrações não foram registradas nesta análise. Analise a foto de novo para vê-las.</p>';
    return itens.map(function (i) {
      var s = SITUACAO[i.situacao];
      return '<details class="lab"><summary><span class="nome-calibracao">' + esc(i.titulo) + '</span> <span class="pill ' + s[0] + '">' + s[1] + "</span></summary>" +
        '<p class="sub">' + esc(i.motivo) + "</p><dl class=\"conta\">" + [["Fórmula", i.formula], ["Conta", i.conta], ["Resultado", i.resultado], ["Contraprova", i.contraprova]].map(function (x) {
          return "<dt>" + x[0] + "</dt><dd>" + esc(x[1]) + "</dd>";
        }).join("") + (i.cit.length ? "<dt>Fonte</dt><dd>" + esc(citar(i.cit)) + "</dd>" : "") + "</dl></details>";
    }).join("");
  }

  return { CAMPOS: CAMPOS, TEXTOS: TEXTOS, esc: esc, linhasTabela: linhasTabela, barra: barra,
    coluna: coluna, pergunta: pergunta, previsao: previsao, acerto: acerto, acertoGeral: acertoGeral, folha: folha, folhaNaFoto: folhaNaFoto, ajuste: ajuste,
    perfil: perfil, opcoesMunsell: opcoesMunsell, notacao: notacao, acertoMedido: acertoMedido, ordens: ordens, conta: conta, calibracoes: calibracoes };
});
