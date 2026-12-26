/*
 * GeoMaker Solo – partes do laudo sobre a classificação do solo: como a análise foi feita, as calibrações da cor por causa do
 * celular, a classe provável com a conta aberta, o acerto medido em perfis reais, a incerteza e a sensibilidade
 * (docs/CLASSIFICACAO_ESPEC.md e docs/CALIBRACAO_ESPEC.md, seção 5).
 *
 * Só apresenta o que o motor e GeoCalibracao calcularam e explica cada número: o que é, como saiu, como se lê e de onde vem
 * (citação autor-data da NBR 10520). O relatorio.js passa os formatos, as cores e os dados em criar(u) e continua sendo o único
 * dono da diagramação. Cada função recebe p = {d, ctx, res, ix, cit, doApp, proximo, amostra}.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoLaudoSolo = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CAMPOS = ["profundidade", "drenagem", "estrutura", "cerosidade", "relevo"];
  var GRUPO = { textura: "Textura", cores: "Grupos de cor", metodo: "Método", lugar: "Lugar", luz: "Cor da foto", campo: "Resposta de campo" };
  var SITUACAO = { ok: "feita e conferida", atencao: "com ressalva", nao_usada: "não usada" };

  function criar(u) {
    var fmt = u.fmt, pct = u.pct, NA = u.NA;

    function inteiro(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
    function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
    function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
    function pergunta(id) { return u.dados().perguntas.filter(function (q) { return q.id === id; })[0]; }
    function nivel(id, valor) {
      var n = (pergunta(id).niveis || []).filter(function (x) { return x.id === valor; })[0];
      return n ? n.rotulo : valor;
    }
    function resposta(e, id) { return e[id === "profundidade" ? "profundidade_solo" : id]; }
    function nomeDe(id) { return minuscula(pergunta(id).rotulo); }

    // ------------------------------------------------------------- identificação --
    /* Linhas do quadro de identificação: o que foi visto no campo e o que ficou sem resposta. */
    function respostas(res) {
      var e = res.entrada, linhas = [], faltam = [];
      linhas.push(["Textura", e.textura ? nivel("textura", e.textura) + (e.textura_origem === "argila" ? ", pela argila informada" : ", ao tato") : "não informada"]);
      CAMPOS.forEach(function (id) {
        var v = resposta(e, id);
        if (v) linhas.push([pergunta(id).rotulo, nivel(id, v)]); else faltam.push(nomeDe(id));
      });
      if (faltam.length) linhas.push(["Não respondido no campo", listar(faltam)]);
      return linhas;
    }
    function correcaoDeCor(res) {
      var e = res.entrada;
      if (!e.balanco_branco) return "não (sem folha branca na fotografia)";
      return "sim, pela folha branca da fotografia (" + u.dados().calibracao.folha[e.luz].rotulo + ")" + (e.perfil_cor ? " e pela calibração do aparelho" : "");
    }

    // --------------------------------------------------------------- procedimento --
    function evidencias(res) {
      var usadas = res.desempenho.evidencias.map(function (id) { return id === "textura" && res.entrada.textura_origem === "argila" ? "a textura pela argila" : pergunta(id).pedido; });
      return usadas.length ? listar(usadas) : null;
    }
    function procedimento(p) {
      var d = p.d, res = p.res, e = res.entrada, cit = p.cit, inc = res.incerteza, D = u.dados(), R = D.referencia, U = R.umidade, H = e.horizonte === "A" ? "A" : "B";
      d.subsecao("Procedimento de análise");
      d.paragrafo("A fotografia foi analisada no próprio aparelho. Da área central de " + pct(e.area) + " da imagem descartaram-se os pixels de reflexo, fundo claro, sombra, " +
        "vegetação e objetos azuis; restaram " + inteiro(res.pixels.validos) + " dos " + inteiro(res.pixels.total) + " pixels. As cores passaram do sRGB " + cit.c("iec1999") +
        " para o espaço CIELAB " + cit.c("cie2018") + ", em que distâncias iguais são diferenças de cor parecidas para o olho, e foram reunidas em " + res.grupos.length +
        " grupos pelo algoritmo k-médias. As correções feitas por causa do celular estão na subseção seguinte.");
      d.paragrafo("A cor de cada grupo foi lida na carta de cores de Munsell para solos " + cit.c("munsell") + ", com as coordenadas da renotação Munsell " + cit.c("newhall") +
        ": a notação é a da ficha mais próxima, e a diferença até ela é conferida pela fórmula CIEDE2000 " + cit.c("sharma") + ". O SiBCS trabalha com as cores úmidas dos horizontes de baixo " +
        cit.c("santos2025") + ". " + (e.umidade === "umido" ? "A amostra foi fotografada úmida, e por isso a cor medida já é a cor úmida." :
          "Como a amostra estava seca, a cor úmida foi estimada por uma regressão medida em " + inteiro(U.n) + " horizontes lidos seco e úmido " + cit.c("bdsolos") +
          ", que erra em média " + fmt(U.umido.erro_medio.v, 1) + " de valor e " + fmt(U.umido.erro_medio.c, 1) + " de croma.") +
        " O índice de avermelhamento segue " + cit.n("torrent") + ".");
      d.paragrafo("A classificação compara a amostra com " + inteiro(H === "A" ? R.perfis.usados_a : R.perfis.usados) + " perfis descritos e analisados por pedólogos em " +
        R.perfis.levantamentos + " levantamentos, reunidos pela Embrapa " + cit.c("bdsolos") + ". A chance de cada classe nasce de quanto cada informação da amostra é " +
        "frequente nos perfis daquela classe: a cor úmida, " + (p.ctx.res.bioma.nome ? "a frequência das classes em volta do ponto e no bioma " + res.bioma.nome + " " + cit.c("ibge2004") :
          "a frequência das classes no país, porque a análise está sem coordenadas") + (evidencias(res) ? " e o que foi informado no campo (" + evidencias(res) + ")" : "") +
        ". Cada informação entra com um peso ajustado nos mesmos perfis " + cit.c("zaidi2013") + ", e o que não foi informado não entra na conta. Os nomes e os critérios das classes são os do " +
        "SiBCS " + cit.c("santos2025") + (e.modelo_treinado ? "; as probabilidades de um modelo treinado com fotos, em TensorFlow, entraram como mais uma informação" : "") +
        ". As respostas de campo seguem os procedimentos de descrição de solo " + cit.c("ibge2015", "santos2015") + ".");
      d.paragrafo("Essa conta trata cada informação como se não dependesse das outras. Para contar também o efeito de uma sobre a outra, um modelo de árvores de decisão com reforço de " +
        "gradiente " + cit.c("friedman2001") + ", treinado nos mesmos perfis com o programa scikit-learn " + cit.c("pedregosa2011") + ", dá uma segunda chance a cada classe; nele, o que não foi " +
        "informado também fica de fora. A chance final é a média geométrica das duas " + cit.c("genest1986") + ", ajustada para a soma não mudar. " + ganhoDoModelo(res, H));
      if (inc) {
        d.paragrafo("A incerteza foi estimada por simulação de Monte Carlo: a cor medida recebeu " + inteiro(inc.n) + " vezes um erro aleatório gaussiano com desvio de " +
          fmt(inc.sigma_lab, 1) + " unidades CIELAB por canal, " + (e.perfil_cor ? "o medido na calibração deste aparelho" : e.balanco_branco ? "o de celulares com referência na foto " +
            cit.c("li2025") : "o de celulares sem referência na foto " + cit.c("li2025")) + (inc.conversao ? ", e a passagem de seco para úmido recebeu o erro medido da regressão" : "") +
          "; a classificação foi refeita em cada repetição (semente " + inc.semente + "). A estabilidade é a fração das repetições em que a classe mais provável se manteve, com " +
          "intervalo de confiança de 95% pelo método de " + cit.n("wilson") + ".");
      } else d.paragrafo("A simulação de Monte Carlo da incerteza foi desligada nesta análise.");
      d.paragrafo("O conjunto de predição reúne as classes com chance acima de um corte medido em perfis deixados de fora do ajuste, para conter a classe verdadeira em " +
        pct(res.conjunto.cobertura_alvo) + " dos casos " + cit.c("angelopoulos") + "." + (p.ctx.sensibilidade ? " A análise de sensibilidade refez a classificação trocando ou " +
          "retirando uma informação por vez." : ""));
      d.paragrafo("A composição granulométrica e os atributos químicos são os valores de laboratório dos perfis das classes possíveis, ponderados pela chance de cada classe; não são " +
        "medições desta amostra. A granulometria é expressa em g/kg, como nos métodos de análise de solo da Embrapa " + cit.c("teixeira") + ". A aptidão agrícola de cada cultura " +
        "combina o solo e o clima do bioma em cada classe possível e soma as chances; o que foi visto no campo vale no lugar do típico da classe. A necessidade de calagem segue o método da " +
        "saturação por bases " + cit.c("raij", "sousa") + ", e a mineralogia provável foi inferida da classe, da cor e, quando disponíveis, do mapa de solos e da geologia " +
        cit.c("ker", "melo") + ".");
    }

    /* Erro de cor medido mais próximo do desta foto, nas tabelas de resumo do acerto. */
    function erroMaisProximo(resumo, res) {
      return Object.keys(resumo).sort(function (a, b) { return Math.abs(a - res.erro_cor.total) - Math.abs(b - res.erro_cor.total); })[0];
    }
    /* Quanto o modelo treinado melhora o acerto em perfis de teste, e as classes que ele não avalia. */
    function ganhoDoModelo(res, H) {
      var D = u.dados(), des = D.referencia.desempenho[H], s = erroMaisProximo(des.resumo, res), com = des.resumo[s], sem = des.sem_modelo[s];
      function de(tipo, campo) { return pct(sem[tipo][campo], 1) + " para " + pct(com[tipo][campo], 1); }
      return "Nos perfis de teste, com todas as respostas de campo e erro de cor de " + fmt(Number(s), 1) + ", juntar o modelo levou o acerto da classe de " + de("completo", "top1") + " e o da ordem de " +
        de("completo", "ordem") + "; só com a foto e o lugar, o da classe foi de " + de("cor", "top1") + ". O modelo não avalia " + listar(D.modelo_solos.fora.map(function (x) {
          return "o " + D.classes[x.codigo].nome + ", com só " + x.perfis + " perfis";
        })) + ": ali vale a chance pelas frequências.";
    }

    // ---------------------------------------------- calibrações por causa do celular --
    /* Acerto medido com as mesmas informações se a foto tivesse a folha branca. */
    function acertoComFolha(res) {
      var niveis = {}, erro = u.dados().calibracao.erro;
      u.dados().referencia.evidencias.forEach(function (x) { niveis[x] = res.desempenho.evidencias.indexOf(x) >= 0 ? 0 : null; });
      return u.desempenho(res.entrada.horizonte === "A" ? "A" : "B", Math.hypot(erro.papel, res.erro_cor.conversao), res.desempenho.com_lugar, niveis);
    }
    function calibracoes(p) {
      var d = p.d, res = p.res, cit = p.cit, itens = res.calibracao, K = u.dados().calibracao, com;
      d.subsecao("Calibração da cor do celular");
      if (!itens) {
        d.paragrafo("As calibrações não foram registradas nesta análise. Analise a fotografia de novo para que o laudo as traga.");
        return;
      }
      d.paragrafo("Em cada foto, o celular escolhe sozinho a exposição e o branco e aplica curvas próprias de tom; por isso a mesma amostra sai com cores diferentes em aparelhos e " +
        "luzes diferentes " + cit.c("li2025", "nodi2023") + ". O " + p.proximo("Quadro") + " relata cada correção feita por esse motivo, com a fórmula, a conta com os números desta fotografia e a " +
        "contraprova, que chega ao mesmo resultado por outro caminho ou mede o erro que sobrou.");
      d.tabela([{ t: "Calibração", w: 0.16 }, { t: "Por que e fórmula", w: 0.28 }, { t: "Conta e resultado nesta fotografia", w: 0.29 }, { t: "Contraprova", w: 0.27 }],
        itens.map(function (i) {
          return [{ t: i.titulo + " (" + SITUACAO[i.situacao] + ")", negrito: true }, i.motivo + " Fórmula: " + i.formula + (i.cit.length ? " " + cit.c.apply(null, i.cit) : "") + ".",
            i.conta + ". Resultado: " + i.resultado + ".", i.contraprova + "."].map(semPontoDuplo);
        }), { tipo: "Quadro", titulo: "Calibrações da cor feitas por causa do celular na amostra " + p.amostra, tam: 8.5, fonte: p.doApp(),
          notas: ["a cor conhecida da folha é a da categoria do papel (" + K.folha.papel + "), porque o fabricante não publica a cor de cada marca."] });
      if (!res.entrada.balanco_branco) {
        com = acertoComFolha(res);
        d.paragrafo("Com a folha branca na foto, o erro de cor considerado cairia de " + fmt(K.erro.sem_papel, 1) + " para " + fmt(K.erro.papel, 1) + " por canal, e o acerto medido da classe, com as " +
          "mesmas respostas de campo, iria de " + pct(res.desempenho.top1, 1) + " para " + pct(com.top1, 1) + ". Na próxima coleta, fotografe primeiro uma folha de sulfite branca no lugar da foto e " +
          "depois o solo sobre a mesma folha, com um pedaço dela visível.");
      }
    }
    function semPontoDuplo(c) {
      if (typeof c === "string") return c.replace(/\.\.$/, ".");
      return c;
    }

    // -------------------------------------------------------------- classificação --
    function rotuloFator(f, res) {
      if (f.id === "cor") return "Cor úmida " + u.munsell(res.grupos[0].umida.notacao) + (res.grupos.length > 1 ? " e mais " + (res.grupos.length - 1) + (res.grupos.length > 2 ? " grupos" : " grupo") : "");
      if (f.id === "lugar") return res.entrada.lat !== null ? "Lugar (perfis em volta do ponto)" : res.bioma.nome ? "Lugar (bioma " + res.bioma.nome + ")" : "Frequência no país";
      if (f.id === "modelo") return "Modelo treinado com fotos (TensorFlow)";
      if (f.id === "mosqueado") return "Mosqueado na foto";
      return pergunta(f.id).rotulo + ": " + (f.id === "gradiente" ? fmt(res.perfil.relacao, 2) : nivel(f.id, f.nivel));
    }
    function classificacao(p) {
      var d = p.d, res = p.res, cit = p.cit, top = res.classes[0], des = res.desempenho, viz = res.vizinhanca, D = u.dados();
      var seis = res.classes.slice(0, 6), resto = res.classes.slice(6), cinco = res.ordens.slice(0, 5), outras = res.ordens.slice(5), tres = res.classes.slice(0, 3), mod = res.conta.modelo;
      function soma(v) { return v.reduce(function (s, x) { return s + x.prob; }, 0); }
      function linha(nome, simbolo, x, maior, forte) { return [{ t: nome, negrito: forte }, simbolo, { t: fmt(100 * x, 1), barra: x / maior, negrito: forte }]; }
      d.subsecao("Classificação provável (SiBCS)");
      d.paragrafo("A classe mais provável é " + u.nomeSiBCS(top) + ", com chance de " + pct(top.prob, 1) + " e confiança " + res.confianca + " (" + p.proximo("Tabela") + "). No 1º nível do sistema, " +
        "a ordem mais provável é a dos " + res.ordens[0].ordem + ", com " + pct(res.ordens[0].prob, 1) + " (" + p.proximo("Tabela", 2) + "). O " + p.proximo("Quadro") + " abre a conta, e o " +
        p.proximo("Quadro", 2) + " traz os fundamentos das três classes mais prováveis.");
      d.tabela([{ t: "Classe (SiBCS, 2º nível categórico)", w: 0.5 }, { t: "Símbolo", w: 0.12, a: "c" }, { t: "Chance (%)", w: 0.38 }],
        seis.map(function (c, i) { return linha(u.nomeSiBCS(c, true), c.codigo, c.prob, top.prob, i === 0); }).concat([
          linha("Demais classes do aplicativo (" + resto.length + ")", NA, soma(resto), Math.max(top.prob, soma(resto))), linha("Outra classe, fora da lista", NA, res.fora_lista, top.prob)]),
        { titulo: "Classes prováveis do solo da amostra " + p.amostra, fonte: p.doApp("com as classes do SiBCS " + cit.c("santos2025") + " e os perfis de " + cit.n("bdsolos")),
          notas: ["a barra é proporcional à chance da classe mais provável; as chances somam 100%, salvo arredondamento.", "sinal convencional utilizado: .. não se aplica dado numérico."] });
      d.tabela([{ t: "Ordem (1º nível)", w: 0.62 }, { t: "Chance (%)", w: 0.38 }],
        cinco.map(function (o, i) { return [{ t: o.ordem, negrito: i === 0 }, { t: fmt(100 * o.prob, 1), barra: o.prob / cinco[0].prob, negrito: i === 0 }]; }).concat([
          ["Demais ordens (" + outras.length + ")", { t: fmt(100 * soma(outras), 1), barra: soma(outras) / Math.max(cinco[0].prob, soma(outras)) }],
          ["Outra classe, fora da lista", { t: fmt(100 * res.fora_lista, 1), barra: res.fora_lista / cinco[0].prob }]]),
        { titulo: "Ordens prováveis do solo da amostra " + p.amostra, fonte: p.doApp() });

      // o que esperar da resposta: acerto medido em perfis reais
      var prox = des.proximas, melhora = prox.length ? "A informação que mais aumentaria o acerto é " + nomeDoPedido(prox[0].evidencia) + ", de " + pct(des.top1, 1) + " para " + pct(prox[0].top1, 1) +
        (prox.length > 1 ? "; em seguida, " + nomeDoPedido(prox[1].evidencia) + ", para " + pct(prox[1].top1, 1) : "") + "." :
        "Todas as perguntas de campo foram respondidas: daqui em diante, só a descrição do perfil e o laboratório aumentam o acerto.";
      d.paragrafo("O que esperar desta resposta: com as mesmas informações e o mesmo erro de cor, o método acertou a classe em " + pct(des.top1, 1) + " de " + inteiro(des.n) + " perfis, a ordem em " +
        pct(des.ordem, 1) + ", e a classe certa estava entre as três primeiras em " + pct(des.top3, 1) + ". São perfis descritos por pedólogos " + cit.c("bdsolos") + ", testados com os " +
        "levantamentos inteiros deixados fora do ajuste; ao acaso, o acerto seria de " + pct(1 / res.conta.classes.length) + ". " + melhora);

      // a conta: porcentagem dos perfis de cada classe com a característica da amostra
      d.tabela([{ t: "Informação da amostra", w: 0.46 }, { t: "Peso", w: 0.12, a: "d" }].concat(tres.map(function (c) { return { t: c.codigo + " (%)", w: 0.14, a: "d" }; })),
        res.conta.fatores.map(function (f) {
          return [rotuloFator(f, res), fmt(f.peso, 2)].concat(tres.map(function (c) { return fmt(100 * f.valores[c.codigo], 1); }));
        }).concat([
          ["Chance pelas frequências", NA].concat(tres.map(function (c) { return fmt(100 * mod.frequencias[c.codigo], 1); })),
          ["Chance pelo modelo treinado", NA].concat(tres.map(function (c) { return mod.chance[c.codigo] === null ? NA : fmt(100 * mod.chance[c.codigo], 1); })),
          [{ t: "Chance da classe", negrito: true }, NA].concat(tres.map(function (c) { return { t: fmt(100 * c.prob, 1), negrito: true }; }))
        ]),
        { tipo: "Quadro", titulo: "Conta da classificação das três classes mais prováveis", fonte: p.doApp("com as frequências medidas em " + cit.n("bdsolos")),
          notas: ["cada número é a porcentagem dos perfis da classe com aquela característica; na cor, é a semelhança média com as cores da classe (100 = iguais), e no lugar, a parte da classe entre " +
            "os perfis em volta.", "a chance pelas frequências é o produto dos números da coluna, cada um elevado ao seu peso, dividido pela soma desse produto nas " + res.conta.classes.length +
            " classes da conta.", "a chance da classe é " + fmt(mod.constante, 4) + " × √(frequências × modelo); o número " + fmt(mod.constante, 4) + " mantém a soma das classes."].concat(
            tres.some(function (c) { return mod.chance[c.codigo] === null; }) ? ["sinal convencional utilizado: .. classe com poucos perfis, que o modelo não avalia; vale a chance pelas frequências."] : []) });
      d.tabela([{ t: "Classe", w: 0.3 }, { t: "Fundamentos", w: 0.7 }], tres.map(function (c) {
        return [{ t: u.nomeSiBCS(c), negrito: true }, u.emFrase(c.motivos.map(function (m) { return m.replace(/^(critério do SiBCS: )(.)/, function (_, a, b) { return a + b.toLowerCase(); }); }))];
      }),
        { tipo: "Quadro", titulo: "Fundamentos das três classes mais prováveis", fonte: p.doApp("com os critérios de " + cit.n("santos2025")) });

      if (viz) {
        var perto = viz.classes.filter(function (c) { return c.codigo !== "outras"; }).slice(0, 5), km = inteiro(Math.round(viz.raio_graus * 111.32 / 5) * 5);
        d.paragrafo(viz.n ? "Perfis de referência na região: há " + viz.n + " perfis de referência a até " + km + " km do ponto, " + (perto.length > 1 ? "na maior parte " : "") +
          listar(perto.map(function (c) { return D.classes[c.codigo].nome + " (" + c.n + ")"; })) + ". Eles mostram o que já foi descrito por perto, não o solo do ponto." :
          "Perfis de referência na região: nenhum perfil de referência foi descrito a até " + km + " km do ponto; o lugar entrou na conta pela frequência das classes no bioma.");
      }
      d.paragrafo("Conjunto de predição" + (res.conjunto.abster ? " (abstenção)" : "") + ": " + res.conjunto.texto.replace(/^Conjunto /, "conjunto "));
      if (res.perfil) d.paragrafo("Perfil com dois horizontes: " + minuscula(res.perfil.texto));
      var lim = D.referencia.limites_confianca, med = faixasDeConfianca(res, D.referencia.desempenho[res.conta.horizonte].resumo);
      d.nota("Regra de confiança do aplicativo: alta com chance de " + pct(lim[1]) + " ou mais, moderada de " + pct(lim[0]) + " a " + pct(lim[1]) + " e baixa abaixo disso; se a classe muda em mais da metade das " +
        "simulações, a confiança é baixa, e se muda em mais de 20%, não passa de moderada." + (med ? " " + med : "") + " Pelo SiBCS, a classificação só se conclui depois de interpretadas as análises de laboratório do " +
        "perfil " + cit.c("santos2025") + ".");
    }
    function nomeDoPedido(id) { return pergunta(id).pedido; }
    /* Acerto medido por faixa de chance, com o erro de cor mais próximo do desta foto e o tipo de informação mais parecido. */
    function faixasDeConfianca(res, resumo) {
      var ev = res.desempenho.evidencias, tipo = !ev.length ? "cor" : ev.length === 1 && ev[0] === "textura" ? "cor_textura" : "completo";
      var como = { cor: "só com a foto", cor_textura: "com a foto e a textura", completo: "com todas as respostas" }[tipo], partes = [];
      resumo[erroMaisProximo(resumo, res)][tipo].confianca.forEach(function (c, i) {
        if (c[0] >= 30) partes.push(pct(c[1]) + " na confiança " + ["baixa", "moderada", "alta"][i]);
      });
      return "Nos perfis de teste " + como + ", a classe apontada estava certa em " + listar(partes) + ".";
    }

    // ------------------------------------------------------------------ incerteza --
    function incerteza(p) {
      var d = p.d, res = p.res, inc = res.incerteza, ix = p.ix, top = res.classes[0], mu;
      d.subsecao("Incerteza e índices estatísticos (Monte Carlo)");
      if (!inc) { d.paragrafo("A simulação de Monte Carlo foi desligada nesta análise; não há índices de incerteza."); return; }
      mu = inc.munsell_umida;
      d.paragrafo("Em " + inteiro(inc.n) + " simulações, " + pct(inc.estabilidade, 1) + " mantiveram " + u.nomeSiBCS(top) + " em primeiro lugar. A estabilidade mede só o efeito do erro da cor: uma classe pode ser " +
        "estável e ainda assim ter chance baixa, porque outras classes têm a mesma cor. O " + p.proximo("Quadro") + " resume os índices, e a " + p.proximo("Tabela") +
        " mostra a classe vencedora nas simulações.");
      d.pares([
        ["Estabilidade da classe", pct(inc.estabilidade, 1) + " das simulações mantêm " + top.codigo + " em 1º lugar (IC 95% de Wilson: " + u.ic(ix.ic95_estabilidade, 1) + ")"],
        ["Chance da classe", pct(top.prob, 1) + " (intervalo de 90% nas simulações: " + u.ic(inc.prob_intervalo, 1) + ")"],
        ["Cor úmida (faixa de 90%)", "matiz de " + u.matizMunsell(mu.h[0]) + " a " + u.matizMunsell(mu.h[1]) + "; valor " + fmt(mu.v[0], 1) + "–" + fmt(mu.v[1], 1) + "; croma " + fmt(mu.c[0], 1) + "–" +
          fmt(mu.c[1], 1)],
        ["Erro de cor considerado", fmt(res.erro_cor.camera, 1) + " da câmera" + (res.erro_cor.conversao ? " e " + fmt(res.erro_cor.conversao, 1) + " da passagem de seco para úmido; total de " + fmt(res.erro_cor.total, 1) : "") +
          " por canal CIELAB"],
        ["Margem entre a 1ª e a 2ª classe", fmt(100 * ix.margem, 1) + " pontos percentuais"],
        ["Entropia normalizada", fmt(ix.entropia, 3) + " (0 = uma só classe possível; 1 = todas igualmente prováveis)"],
        ["Número efetivo de classes", fmt(ix.classes_efetivas, 1) + " (quantas classes igualmente prováveis dariam a mesma dúvida)"]
      ], { titulo: "Índices de incerteza da classificação (" + inteiro(inc.n) + " simulações)", fonte: p.doApp() });
      d.tabela([{ t: "Classe (SiBCS)", w: 0.5 }, { t: "Símbolo", w: 0.12, a: "c" }, { t: "Frequência (%)", w: 0.38 }],
        ix.frequencia.slice(0, 6).map(function (f) { return [String(f.nome).toUpperCase(), f.codigo, { t: fmt(100 * f.freq, 1), barra: f.freq }]; }),
        { titulo: "Classe vencedora nas simulações de Monte Carlo", fonte: p.doApp() });
    }

    // -------------------------------------------------------------- sensibilidade --
    function sensibilidade(p) {
      var d = p.d, s = p.ctx.sensibilidade, top = p.res.classes[0], mudam;
      if (!s) return;
      mudam = s.cenarios.filter(function (c) { return !c.igual; });
      d.subsecao("Sensibilidade da classificação");
      d.paragrafo("A classificação foi refeita trocando ou retirando uma informação por vez. A classe " + top.codigo + " se manteve em " + pct(s.concordancia) + " dos " + s.cenarios.length + " cenários (" +
        p.proximo("Tabela") + "). " + (mudam.length ? "Mudaram a classe: " + listar(mudam.map(function (c) { return minuscula(c.cenario); })) + ". São as informações que mais vale conferir no campo." :
          "Nenhuma troca mudou a classe."));
      d.tabela([{ t: "Informação", w: 0.18 }, { t: "Cenário", w: 0.28 }, { t: "Classe mais provável", w: 0.3 }, { t: "Chance (%)", w: 0.11, a: "d" }, { t: "Mesma classe", w: 0.13, a: "c" }],
        s.cenarios.map(function (c) {
          return [GRUPO[c.grupo] || NA, c.cenario, u.nomeSiBCS(c), fmt(100 * c.prob, 0), { t: c.igual ? "sim" : "não", negrito: true, cor: c.igual ? u.VERDE : u.VERMELHO }];
        }), { titulo: "Classe mais provável em cada cenário da análise de sensibilidade", fonte: p.doApp() });
    }

    // ----------------------------------------------------------------- composição --
    function textoComposicao(p) {
      var e = p.res.entrada, c = u.dados().referencia.faixas_cobertura;
      return "Os números são os valores de laboratório dos perfis das classes possíveis " + p.cit.c("bdsolos") + ", ponderados pela chance de cada classe: a estimativa é a mediana, e a faixa vai do " +
        "percentil 10 ao 90" + ((p.res.conta.horizonte === "A" ? e.argila_a : e.argila_b) !== null ? "; a argila é a informada para o horizonte" : e.textura ? "; a argila fica dentro da textura " +
          (e.textura_origem === "argila" ? "dada pela argila informada" : "ao tato") : "") + ". Em perfis de teste, o valor do laboratório caiu dentro da faixa em " + pct(c.argila[1]) +
        " dos casos na argila, " + pct(c.ph[1]) + " no pH e " + pct(c.v_pct[1]) + " na saturação por bases. Não são medições desta amostra: confirme com a análise de laboratório.";
    }

    // ------------------------------------------------------------ resumo e mensagem --
    function fraseMetodo(res) {
      var e = res.entrada, ev = evidencias(res);
      return "A cor foi medida na área central da fotografia" + (e.balanco_branco ? ", corrigida pela folha branca" : "") + " e convertida para a notação Munsell; a classificação comparou a cor úmida" +
        (res.bioma.nome ? ", o lugar" : "") + (ev ? " e as respostas de campo (" + ev + ")" : "") + " com " + inteiro(res.conta.horizonte === "A" ? u.dados().referencia.perfis.usados_a : u.dados().referencia.perfis.usados) +
        " perfis descritos por pedólogos e reunidos pela Embrapa, pelas frequências medidas e por um modelo de árvores de decisão treinado neles.";
    }
    function fraseAcerto(res) {
      var d = res.desempenho;
      return "Com as mesmas informações, o método acertou a classe em " + pct(d.top1) + " e a ordem em " + pct(d.ordem) + " de " + inteiro(d.n) + " perfis de teste.";
    }
    function linhasTexto(res) {
      var d = res.desempenho, e = res.entrada, prox = d.proximas[0];
      return ["Ordem (1º nível): " + res.ordens[0].ordem + " – " + pct(res.ordens[0].prob),
        "Com estas informações, o método acerta a classe em " + pct(d.top1) + " e a ordem em " + pct(d.ordem) + " dos perfis de teste (n = " + inteiro(d.n) + ")." +
          (prox ? " O que mais ajuda agora: " + nomeDoPedido(prox.evidencia) + "." : ""),
        "Cor do celular: " + (e.balanco_branco ? "corrigida pela folha branca (" + u.dados().calibracao.folha[e.luz].rotulo + ")" + (e.perfil_cor ? " e pela calibração do aparelho" : "") :
          "sem folha branca na foto") + "; erro considerado de " + fmt(res.erro_cor.camera, 1) + " por canal CIELAB"];
    }

    return { respostas: respostas, correcaoDeCor: correcaoDeCor, procedimento: procedimento, calibracoes: calibracoes, classificacao: classificacao, incerteza: incerteza,
      sensibilidade: sensibilidade, textoComposicao: textoComposicao, fraseMetodo: fraseMetodo, fraseAcerto: fraseAcerto, linhasTexto: linhasTexto };
  }

  return { criar: criar };
});
