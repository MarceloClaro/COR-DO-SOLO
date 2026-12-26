/*
 * GeoMaker Solo – seção "Análise integrada do solo" do laudo (docs/CRUZAMENTOS_ESPEC.md, L1 a L6).
 *
 * Põe em palavras o que GeoCruza.analisar decidiu: o que os dados dizem juntos, por que isso importa e o que fazer, com a fonte de
 * cada regra. As mesmas frases servem ao cartão do app (web/tela_cruzamentos.js), sem as citações. O relatorio.js passa os formatos
 * e as cores em criar(u) e continua sendo o único dono da diagramação.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./cruzamentos.js"));
  else raiz.GeoLaudoCruzamentos = fabrica(raiz.GeoCruza);
})(typeof self !== "undefined" ? self : this, function (Cruza) {
  "use strict";

  var TITULOS = { aptidao: "Aptidão agrícola das terras", reserva: "Água do perfil e clima do ano", drenagem: "Cor, drenagem e relevo", erosao: "Chuva, declive e erosão",
    irrigacao_metodo: "Infiltração, declive e método de irrigação", salinizacao: "Sais da água, chuva e drenagem", cobertura: "Cobertura morta e evaporação", fosforo: "Argila e fósforo",
    lixiviacao: "Nitrogênio, potássio e textura", aluminio: "Alumínio e profundidade das raízes", materia_organica: "Matéria orgânica, CTC e textura", mapa_oficial: "Classe do aplicativo e mapa do IBGE",
    textura: "Textura por fontes independentes", ndvi: "Vegetação por satélite e chuva" };
  var ROT_NIVEL = { alerta: "alerta", atencao: "atenção", informativo: "informativo", favoravel: "favorável" };
  var FALTAS = { quimica: "a química do solo", clima: "o clima do ponto (consulta “Na coleta”)", drenagem: "a drenagem", declive: "o declive (mapa com internet ou a resposta do relevo)", argila: "a argila",
    profundidade: "a profundidade do solo", ad: "a água disponível", cor: "a cor", textura: "a textura", ecw: "a condutividade elétrica (CE) da água de irrigação", evaporacao: "o cálculo da evaporação",
    materia_organica: "a matéria orgânica do laboratório", mapa: "a classe do mapa de solos do IBGE", fontes: "uma segunda fonte de textura", ndvi: "o NDVI do ponto" };
  var FATORES = { f: "a deficiência de fertilidade", h: "a deficiência de água", o: "o excesso de água", e: "a suscetibilidade à erosão", m: "os impedimentos à mecanização" };
  var ROT_DRENAGEM = { boa: "boa", moderada: "moderada", imperfeita: "imperfeita", ma: "má" }, ROT_TEXTURA = { arenosa: "arenosa", media: "média", argilosa: "argilosa", muito_argilosa: "muito argilosa" };
  var ROT_FONTE = { laboratorio: "laboratório", tato: "tato", informada: "argila informada no formulário", classe: "estimativa da classe", soilgrids: "SoilGrids", mapa: "mapa do IBGE" };
  var ROT_CAMADA = { laboratorio: { cima: " de 0 a 20 cm" }, soilgrids: { cima: " de 0 a 30 cm", baixo: " de 30 a 100 cm" }, mapa: { cima: " na superfície", baixo: " no subsolo" } };
  var REGIOES = { semiarido: "a do trópico semiárido", tropical_umido: "a do trópico úmido", subtropical: "a da região subtropical" };
  var AZUL = [0.145, 0.49, 0.878], LARANJA = [0.957, 0.447, 0.188], VERDE_AGUA = [0, 0.722, 0.58], SECO = [0.93, 0.93, 0.93], GRADE = [0.85, 0.85, 0.85], EIXO = [0.45, 0.43, 0.41];

  var MANEJOS = ["A", "B", "C"];

  function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
  function maiuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function criar(u) {
    var fmt = u.fmt;
    function graus(g) { return u.dados().cruzamentos.graus[String(g)]; }
    function de(x, y, casas) { var a = fmt(x, casas), b = fmt(y, casas); return a === b ? a : "de " + a + " a " + b; }
    function milhar(x) { return fmt(x, 0).replace(/\B(?=(\d{3})+$)/g, "."); }
    function mes(m) { return u.MESES[(m - 1 + 12) % 12]; }
    /* "de junho a dezembro", "em março e de julho a setembro"; o ano emenda dezembro com janeiro. */
    function quando(meses) {
      if (meses.length === 12) return "de janeiro a dezembro";
      function tem(m) { return meses.indexOf((m - 1 + 12) % 12 + 1) >= 0; }
      var blocos = [];
      meses.forEach(function (m) {
        if (tem(m - 1)) return;
        var fim = m;
        while (tem(fim + 1)) fim++;
        blocos.push(fim === m ? "em " + mes(m) : "de " + mes(m) + " a " + mes(fim));
      });
      return listar(blocos);
    }

    /* `x` = { res, analise, territorio, agua: { resultado } }: o contexto do laudo ou o do cartão. */
    function calcular(x) {
      var D = u.dados();
      if (!D || !D.cruzamentos || !x || !x.res) return null;
      var e = Cruza.deContexto({ res: x.res, analise: x.analise, territorio: x.territorio, agua: x.agua ? x.agua.resultado : null }, D);
      return { e: e, r: Cruza.analisar(e, D.cruzamentos), didan: u.refNdvi(x.territorio) };
    }

    // ------------------------------------------------------- frases de cada cruzamento --
    function nomeDaTerra(a) {
      var usos = [];
      if (a.grupo <= 3) return "terra para lavouras, com aptidão " + ["boa", "regular", "restrita"][a.grupo - 1];
      if (a.grupo === 4) return "terra para pastagem plantada, com aptidão " + a.pastagem_plantada;
      if (a.grupo === 6) return "terra sem aptidão para uso agrícola, indicada para preservar a flora e a fauna";
      if (a.silvicultura !== "inapta") usos.push("silvicultura, com aptidão " + a.silvicultura);
      if (a.pastagem_natural !== "inapta") usos.push("pastagem natural, com aptidão " + a.pastagem_natural);
      return "terra para " + usos.join(", e ");
    }
    /* O nível de manejo com a melhor classe de lavoura; sem lavoura, o B, que decide a pastagem plantada e a silvicultura. */
    function melhorNivel(a) {
      var ordem = ["boa", "regular", "restrita", "inapta"], niveis = ["B", "C", "A"];
      return niveis.slice().sort(function (x, y) { return ordem.indexOf(a.lavoura[x]) - ordem.indexOf(a.lavoura[y]) || niveis.indexOf(x) - niveis.indexOf(y); })[0];
    }
    function limites(a) {
      var n = melhorNivel(a), l = a.limitantes[n];
      return "No nível de manejo " + n + ", " + (l.length ? "o que impede uma classe melhor para lavouras " + (l.length > 1 || l[0] === "m" ? "são " : "é ") + listar(l.map(function (f) { return FATORES[f]; })) :
        "nenhuma limitação impede a melhor classe para lavouras");
    }
    function lavagem(exc) {
      return exc === null ? "" : exc < 1 ? "; pela normal, a chuva não passa das raízes em nenhum mês, e nada lava os sais" :
        "; pela normal, " + fmt(exc, 0) + " mm de chuva por ano passam das raízes e ajudam a lavar os sais";
    }
    function vindaDaClasse(origem, codigo) { return origem === "campo" ? "informada" : "típica da classe " + codigo; }

    var FRASES = {
      aptidao: function (v, c) {
        return { achado: "Classe " + v.simbolo + ": " + nomeDaTerra(c.r.aptidao) + ".", porque: "O sistema da Embrapa compara cinco limitações da terra com o que cada uso suporta, em três níveis de manejo", cit: ["ramalho1995"],
          fazer: limites(c.r.aptidao) + "." };
      },
      reserva: function (v, c) {
        var n = v.meses.length, umidos = [];
        for (var m = 1; m <= 12; m++) if (v.meses.indexOf(m) < 0) umidos.push(m);
        return { achado: n ? maiuscula(quando(v.meses)) + ", a chuva e a água guardada no perfil cobrem menos da metade do que o clima pede." : "Em todos os meses, a chuva e a água guardada no perfil cobrem pelo menos metade do que o clima pede.",
          porque: "Um perfil de " + fmt(100 * v.profundidade, 0) + " cm deste solo guarda até " + fmt(v.cad, 0) + " mm, o que dura cerca de " + fmt(v.dias, 0) + " dias no mês de maior demanda. A conta é um balanço mensal com o clima médio de " +
            c.e.clima.anos[0] + " a " + c.e.clima.anos[1] + ", e metade da ET0 é o limite que a FAO usa para um mês de crescimento", cit: ["fao1996", "thornthwaite1955"],
          fazer: n === 12 ? "Sem irrigação não há mês seguro para plantar." : n >= 3 ? "Sem irrigação, escolha ciclos que caibam " + quando(umidos) + "." : "O plantio sem irrigação cabe na maior parte do ano." };
      },
      drenagem: function (v, c) {
        var cor = "A cor úmida (valor " + fmt(v.v, 1) + " e croma " + fmt(v.c, 1) + ")", dren = "a drenagem " + vindaDaClasse(v.origem, c.e.classe.codigo) + " é " + ROT_DRENAGEM[v.drenagem];
        var t = { cor_e_drenagem: [cor + " é a de solo que perde o ferro por ficar saturado, e " + dren + ": os dois sinais apontam água parada.", "Culturas sensíveis ao encharcamento pedem dreno ou canteiro alto, e a irrigação tem de ser leve."],
          cor_contra_drenagem: [cor + " é a de solo que fica saturado, mas " + dren + ".", "Procure manchas de ferrugem e o nível da água numa tradagem na época das chuvas; a cor clara também pode vir da rocha."],
          viva_contra_drenagem: [cor + " é a de solo com ferro oxidado, mas " + dren + ".", v.origem === "campo" ? "Confira a resposta: solo mal drenado costuma perder a cor viva." : "A classe provável pode não ser a deste ponto: responda à pergunta da drenagem."],
          restrita: [maiuscula(dren) + ", e a cor não mostra o sinal de saturação longa.", "Observe se a água empoça depois da chuva antes de escolher culturas sensíveis."],
          baixada: ["O solo tem drenagem " + ROT_DRENAGEM[v.drenagem] + ", mas o ponto está " + fmt(-v.tpi, 0) + " m abaixo do entorno.", "Baixada recebe água da encosta: observe se empoça depois das chuvas fortes."],
          coerente: [cor + (v.tpi === null ? " e " + dren.replace(" é ", ", ") + "," : ", " + dren.replace(" é ", ", ") + ", e a posição no relevo") + " concordam: nada indica água parada.", "Nenhuma medida de drenagem é necessária por estes sinais."] }[v.leitura];
        return { achado: t[0], porque: "O solo que passa muito tempo saturado perde o ferro oxidado e fica cinzento, com valor 4 ou mais e croma 2 ou menos", cit: ["nrcs2018"], fazer: t[1] };
      },
      erosao: function (v, c) {
        var ordem = v.meses.map(function (x, i) { return [x, i + 1]; }).sort(function (a, b) { return b[0] - a[0]; }).slice(0, 3);
        var tres = ordem.map(function (x) { return x[1]; }).sort(function (a, b) { return a - b; }), parte = 100 * ordem.reduce(function (s, x) { return s + x[0]; }, 0) / v.r;
        return { achado: "A chuva tem erosividade " + v.classe + " (" + milhar(v.r) + " MJ mm/(ha h) por ano)" + (v.declive === null ? "" : " e o declive é de " + fmt(v.declive, 1) + "%") + (v.solo_suscetivel ? ", em solo suscetível à erosão." : "."),
          porque: "A erosividade é a força da chuva para arrancar o solo; " + fmt(parte, 0) + "% dela cai em " + listar(tres.map(mes)) + ", e a chuva do ano é " + v.pci_classe + " (concentração de " + fmt(v.pci, 1) +
            "%). A equação foi ajustada em Campinas (SP) e aqui serve de estimativa", cit: ["lima2023", "lombardi1992", "oliver1980"],
          fazer: ({ alerta: "Plante em nível, com terraços ou faixas, e chegue a " + mes(tres[0]) + " com o solo coberto.", atencao: "Plante em nível e mantenha o solo coberto na época das chuvas.",
            favoravel: "Manter o solo coberto basta para controlar a erosão." })[c.nivel] };
      },
      irrigacao_metodo: function (v) {
        var nome = u.dados().agua.classes_texturais[v.usda].sbcs.toLowerCase(), i = v.infiltracao;
        var fazer = { nao: "Prefira gotejamento, microaspersão ou aspersão com as linhas em nível e com intensidade menor que a infiltração, que vale medir no local." + (v.metodo === "Superfície" ? " O sistema escolhido no cartão da água é de superfície: troque-o." : ""),
          sulco_reto: "Sulco, aspersão e gotejamento servem; escolha pela água disponível e pelo custo.", sulco_em_contorno: "Sulcos, só em nível; aspersão e gotejamento servem.", sem_declive: "Confirme o declive antes de escolher sulcos." }[v.superficie];
        return { achado: "Na classe textural " + nome + ", o solo infiltra " + (i[1] === null ? "cerca de " + fmt(i[0], 0) + " mm por hora ou mais" : de(i[0], i[1], 0) + " mm por hora") + (v.declive === null ? "." : ", e o declive é de " + fmt(v.declive, 1) + "%."),
          porque: "Sulcos retos servem até 0,5% de declive e sulcos em nível, até 3%; a areia que infiltra mais de 30 mm por hora perde a água antes do fim do sulco", cit: ["brouwer1985"], fazer: fazer };
      },
      salinizacao: function (v, c) {
        return { achado: (v.ecw === null ? "A água de irrigação está sem análise" : "Cada 100 mm de uma água com CE de " + fmt(v.ecw, 1) + " dS/m deixam cerca de " + fmt(v.por_100mm, 0) + " kg de sais por hectare") + lavagem(v.excedente) + ".",
          porque: "A planta tira a água e deixa os sais; só a água que passa das raízes os leva embora. Por isso o solo mal drenado em clima seco saliniza" + (v.sodicidade ? ", e o sódio deste solo agrava o risco" : ""),
          cit: ["fao29", "rhoades1992"], fazer: v.ecw === null ? "Meça a CE e a RAS da água antes de irrigar." : ({ alerta: "Aplique a fração de lixiviação da seção da água, garanta a saída da água e meça a CE do solo todo ano.",
            atencao: "Meça a CE do solo todo ano e não irrigue em excesso onde a água não sai.", favoravel: "Repita a análise da água uma vez por ano." })[c.nivel] };
      },
      cobertura: function (v) {
        return { achado: "Nos " + v.dias + " dias antes da coleta, a superfície descoberta perdeu " + de(v.evaporacao[0], v.evaporacao[1], 0) + " mm de água por evaporação.", porque: "Cobrir metade do solo com palha reduz a evaporação em cerca de um quarto",
          cit: ["fao56"], fazer: "Nesse período a cobertura teria guardado " + de(v.economia[0], v.economia[1], 1) + " mm, além de proteger da chuva forte." };
      },
      fosforo: function (v, c) {
        var arg = fmt(v.argila, 0) + "% de argila";
        return { achado: v.p === null ? "Com " + arg + ", cada 1 mg/dm³ de fósforo a mais pede cerca de " + fmt(v.ctp, 1) + " kg/ha de P₂O₅, " + fmt(v.vezes, 1) + " vezes o que pede um solo com 10%." :
          "O fósforo de " + fmt(v.p, 1) + " mg/dm³ fica na classe " + v.classe + " para " + arg + ".",
        porque: "Os óxidos de ferro e de alumínio da argila prendem o fósforo: o mesmo teor vale mais no solo argiloso, e a correção custa mais. As tabelas são de culturas anuais do Cerrado, com extração por Mehlich-1" +
          (c.e.bioma === "Cerrado" ? "" : "; neste bioma servem de referência") + (v.fora_da_faixa ? ", e a equação vale de 10% a 70% de argila" : ""), cit: ["fontana2021", "sousa2016"],
        fazer: v.dose === null ? "Peça o fósforo por Mehlich-1: o nível crítico aqui é de " + fmt(v.nc, 1) + " mg/dm³." : v.dose > 0 ? "Para chegar ao nível crítico de " + fmt(v.nc, 1) + " mg/dm³ são cerca de " + fmt(v.dose, 0) +
          " kg/ha de P₂O₅, além da adubação de plantio." : "Basta a adubação de manutenção." };
      },
      lixiviacao: function (v) {
        var fazer = [], o = v.parcelar_n && v.parcelar_k ? "o nitrogênio e o potássio descem fácil com a água" : v.parcelar_n ? "o nitrogênio desce fácil com a água" : v.parcelar_k ? "o potássio desce fácil com a água" : "o solo segura bem o nitrogênio e o potássio";
        if (v.parcelar_n) fazer.push("divida o nitrogênio em duas aplicações ou mais");
        if (v.parcelar_k) fazer.push("divida as doses de K₂O acima de 40 kg/ha");
        if (v.k_total) fazer.push("a adubação corretiva de potássio é de " + fmt(v.k_total, 0) + " kg/ha de K₂O de uma vez ou " + fmt(v.k_gradual, 0) + " kg/ha por ano");
        return { achado: "Com " + fmt(v.argila, 0) + "% de argila e CTC de " + fmt(v.t, 1) + " cmolc/dm³" + (v.t_medida ? "" : " (estimada)") + ", " + o + "." + (v.k === null ? "" : " O potássio de " + fmt(v.k, 0) + " mg/dm³ é " + v.k_classe + "."),
          porque: "No Cerrado, a Embrapa recomenda dividir o nitrogênio com menos de 15% de argila e o potássio com CTC menor que 4 cmolc/dm³", cit: ["sousa"], fazer: fazer.length ? maiuscula(fazer.join("; ")) + "." : "Adube na época normal; só doses de K₂O acima de 100 kg/ha pedem divisão." };
      },
      aluminio: function (v) {
        var baixo = v.camada === "baixo";
        return { achado: "A saturação por alumínio " + (baixo ? "medida na camada de baixo" : v.medido ? "medida de 0 a 20 cm" : "estimada pela classe") + " é de " + fmt(v.m, 0) + "%, " +
            (v.m >= 50 ? "alta o bastante para parar as raízes." : v.m >= 20 ? "acima dos 20% em que as raízes perdem força." : "abaixo dos 20% que prejudicam as raízes."),
          porque: "O alumínio impede a raiz de descer" + (v.agua_10cm === null ? "" : ", e cada 10 cm a mais de raiz alcançam " + fmt(v.agua_10cm, 1) + " mm de água"), cit: ["sousa2005"],
          fazer: !baixo ? "Amostre de 20 a 60 cm: o gesso se justifica nessa camada com m acima de 20% ou cálcio abaixo de 0,5 cmolc/dm³." :
            v.m > 20 ? "O gesso se justifica: a dose está na correção do solo." : "Pelo alumínio, o gesso não se justifica; ele também se usa com cálcio abaixo de 0,5 cmolc/dm³ nessa camada." };
      },
      materia_organica: function (v) {
        return { achado: "A matéria orgânica de " + fmt(v.mo, 1) + "% é " + v.classe + " para " + fmt(v.argila, 0) + "% de argila" + (v.ctc === null ? "." : ", e a CTC de " + fmt(v.ctc, 1) + " cmolc/dm³ é " + v.ctc_classe + "."),
          porque: "As classes mudam com a textura: a mesma porcentagem é adequada na areia e baixa na argila", cit: ["sousa"],
          fazer: v.classe === "baixa" || v.classe === "média" ? "Adubo verde, palha e esterco elevam a matéria orgânica." : "Mantenha a palha e revolva pouco o solo." };
      },
      mapa_oficial: function (v) {
        var t = { classe: ["O mapa de solos do IBGE mostra a mesma classe neste ponto.", "É uma evidência independente a favor da classificação."],
          componente: ["O mapa de solos do IBGE traz a classe do aplicativo como componente secundário.", "A classe existe na unidade mapeada: confirme no perfil."],
          ordem: ["O mapa de solos do IBGE mostra a mesma ordem, com outra subordem.", "Confira a cor do horizonte B, que separa as subordens."],
          diverge: ["O mapa de solos do IBGE mostra outra classe neste ponto.", "Abra uma trincheira antes de decidir: pode ser uma mancha que o mapa não separa ou erro da foto."] }[v.concordancia];
        return { achado: t[0], porque: "O mapa é da escala 1:250.000 e não separa manchas pequenas", cit: ["ibgebdia"], fazer: t[1] };
      },
      textura: function (v) {
        var n = v.fontes.length, iguais = v.concordam === n;
        function nome(f) { return ROT_FONTE[f.fonte] + ((ROT_CAMADA[f.fonte] || {})[f.camada] || ""); }
        return { achado: maiuscula(v.fontes.map(function (f) { return nome(f) + ", " + ROT_TEXTURA[f.grupo] + (f.valor === null ? "" : " (" + fmt(f.valor, 0) + "%)"); }).join("; ")) + ".",
          porque: (iguais ? "As fontes concordam no grupo de textura" : v.concordam > 1 ? "Só parte das fontes concorda no grupo de textura" : "As fontes não concordam no grupo de textura") + ". O SoilGrids é uma estimativa global de 250 m", cit: ["poggio"],
          fazer: iguais ? "A textura usada nas contas está bem apoiada." :
            v.fontes[0].fonte === "laboratorio" ? "Nas contas vale a argila do laboratório, medida na amostra: confira se a amostra é deste ponto e desta camada." :
              "Peça a granulometria: a textura muda a água disponível, o fósforo e a irrigação." };
      },
      ndvi: function (v) {
        var base = "NDVI médio de " + fmt(v.ndvi, 2) + " em meses com " + fmt(v.chuva_media, 0) + " mm de chuva na normal";
        var t = { caducifolia: [": a Caatinga perde as folhas na seca, e o valor baixo é esperado.", "Compare com imagens da época das chuvas antes de falar em degradação."], seca: [": valor baixo, comum na seca.", "Compare com imagens da época das chuvas antes de falar em degradação."],
          baixo_na_chuva: [": a vegetação responde menos do que a chuva permite.", "Procure solo exposto, compactado ou pobre na área."], baixo: [": vegetação rala.", "Compare com imagens de outros meses."],
          intermediario: [": vegetação intermediária.", "Nada indica solo exposto nesta época."], denso: [": vegetação densa.", "O solo está protegido da chuva e do sol."] }[v.leitura];
        return { achado: base + t[0], porque: "O NDVI mede o verde da vegetação; sozinho, confunde a seca normal com degradação", cit: v.leitura === "caducifolia" ? ["didan", "ibge2012"] : ["didan"], fazer: t[1] };
      }
    };

    /* As frases de todos os cruzamentos feitos, na ordem do módulo: { id, titulo, nivel, rotulo, achado, porque, cit, fazer }. */
    function textos(c) {
      return c.r.itens.map(function (i) {
        var t = FRASES[i.id](i.valores, { e: c.e, r: c.r, nivel: i.nivel });
        return { id: i.id, titulo: TITULOS[i.id], nivel: i.nivel, rotulo: ROT_NIVEL[i.nivel], achado: t.achado, porque: t.porque + ".", semPonto: t.porque,
          cit: t.cit.map(function (id) { return id === "didan" ? c.didan || id : id; }), fazer: t.fazer };
      });
    }
    function oQueFalta(f) { return "falta" + (f.falta.length > 1 ? "m " : " ") + listar(f.falta.map(function (x) { return FALTAS[x]; })); }
    function faltas(c) { return c.r.faltas.map(function (f) { return TITULOS[f.id] + ": " + oQueFalta(f) + "."; }); }
    function faltaDaAptidao(c) { return oQueFalta(c.r.faltas.filter(function (f) { return f.id === "aptidao"; })[0]); }

    // --------------------------------------------------------------- aptidão no laudo --
    /* De onde veio o grau de cada limitação. */
    function origens(c) {
      var e = c.e, q = e.quimica, m = q.medidos, ap = c.r.itens.filter(function (i) { return i.id === "aptidao"; })[0].valores;
      function campo(x) { return x ? "vista no campo" : "típica da classe"; }
      return { f: "V de " + fmt(q.v, 0) + "%, soma de bases de " + fmt(ap.soma_bases, 1) + " cmolc/dm³ e m de " + fmt(q.m, 0) + "%, " + (m.length === 3 ? "do laboratório" : m.length ? "em parte do laboratório" : "estimados pela classe"),
        h: c.r.balanco.sem_agua.length + " meses sem água e " + milhar(e.clima.chuva.reduce(function (s, x) { return s + x; }, 0)) + " mm de chuva por ano", o: "drenagem " + ROT_DRENAGEM[e.drenagem || e.classe.drenagem] + ", " + campo(e.drenagem),
        e: "declive de " + fmt(e.terreno.declive, 1) + "%" + (e.terreno.origem === "campo" ? ", pelo relevo visto no campo" : ", do mapa") + (e.transicao_abrupta ? ", com mudança textural abrupta" : ""), m: "declive, drenagem, profundidade e textura" };
    }
    /* As cinco limitações com o nome do grau nos níveis A, B e C, se é ela que impede uma classe melhor e de onde veio o dado. */
    function grausDaTerra(c) {
      var a = c.r.aptidao, de_ = origens(c);
      return ["f", "h", "o", "e", "m"].map(function (f) {
        return { nome: maiuscula(FATORES[f].replace(/^(a|os?) /, "")), graus: MANEJOS.map(function (n) { return graus(a.graus[n][f]); }), limita: MANEJOS.map(function (n) { return a.limitantes[n].indexOf(f) >= 0; }), origem: de_[f] };
      });
    }
    function blocoAptidao(d, c, cit) {
      var a = c.r.aptidao, semi = a.regiao === "semiarido", agua = a.limitantes[melhorNivel(a)].indexOf("h") >= 0;
      d.subsecao("Aptidão agrícola das terras");
      d.paragrafo("O Sistema de Avaliação da Aptidão Agrícola das Terras, da Embrapa, dá a cada uma de cinco limitações um grau, de nulo a muito forte, em três níveis de manejo: A, com trabalho braçal e sem insumos; B, com insumos e práticas simples; " +
        "e C, com máquinas e práticas intensivas " + cit.c("ramalho1995") + ". O Quadro " + (d.contagem.Quadro + 1) + " traz os graus deste ponto. A classe sai da Tabela " + a.tabela + " do livro, " + REGIOES[a.regiao] +
        (semi && c.e.clima.semiarido_origem === "oficial" ? ", porque o município está na lista oficial do Semiárido" : "") + ", e quem decide é sempre a limitação mais forte.");
      var linhas = grausDaTerra(c).map(function (g) {
        return [{ t: g.nome, negrito: true }].concat(g.graus.map(function (n, i) { return g.limita[i] ? { t: n, negrito: true, cor: u.VERMELHO } : n; }), [g.origem]);
      });
      linhas.push([{ t: "Classe para lavouras", negrito: true }].concat(MANEJOS.map(function (n) { return { t: a.lavoura[n], negrito: true }; }),
        ["pastagem plantada: " + a.pastagem_plantada + "; silvicultura: " + a.silvicultura + "; pastagem natural: " + a.pastagem_natural]));
      d.tabela([{ t: "Limitação", w: 0.24 }, { t: "Nível A", w: 0.13 }, { t: "Nível B", w: 0.13 }, { t: "Nível C", w: 0.13 }, { t: "De onde veio o grau", w: 0.37 }], linhas,
        { tipo: "Quadro", titulo: "Graus de limitação da terra e classe de aptidão agrícola nos três níveis de manejo", tam: 9, fonte: "calculado pelo aplicativo com a Tabela " + a.tabela + " de " + cit.n("ramalho1995") + ".",
          notas: ["em vermelho, a limitação que impede a classe imediatamente melhor. Os níveis B e C já contam as melhorias que cada um pode fazer."] });
      d.paragrafo([{ t: "A classe é " }, { t: a.simbolo, negrito: true }, { t: ": " + nomeDaTerra(a) + ". " + limites(a) + ". " + (a.grupo <= 3 ? "O número é o da melhor classe entre os níveis; as letras são os níveis de manejo, com maiúscula para aptidão boa, minúscula para regular e " +
        "parênteses para restrita, e a letra que falta é um nível inapto." : a.grupo === 6 ? "" : "O número é o grupo de uso, e a letra entre parênteses marca aptidão restrita; minúscula sozinha, regular; maiúscula, boa.") }]);
      d.paragrafo("O método avalia a terra sem irrigação" + (agua ? ": com água garantida, a deficiência de água deixa de decidir, e as outras limitações continuam valendo" : "") + ". O quadro do livro foi aplicado ao pé da letra; nos sete exemplos que os autores publicaram, isso repete dois " +
        "resultados e, em quatro dos outros cinco, dá uma classe mais severa do que a deles. A pedregosidade não entrou na conta, porque a foto não a mostra: confira no campo.");
    }

    // ------------------------------------------------------------ figura do ano no perfil --
    var PASSOS = [10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
    function passoDoEixo(max) { return PASSOS.filter(function (p) { return max / p <= 4; })[0] || Math.ceil(max / 4000) * 1000; }
    /* Dois painéis com o mesmo eixo de meses: chuva e ET0 em cima (mesma unidade) e erosividade embaixo; meses sem água ficam em cinza. */
    function figuraAno(d, doc, c, cit) {
      var b = c.r.balanco, ei = c.r.chuva.meses, hA = 118, hB = 70, vao = 24, MARGEM = 40;
      d.figura("Chuva, ET0 e erosividade de cada mês no clima médio de " + c.e.clima.anos[0] + " a " + c.e.clima.anos[1], hA + hB + vao + 46, function (x, topo, w) {
        var px = x + MARGEM, pw = w - MARGEM - 4, lm = pw / 12, y1 = topo + 14, y2 = y1 + hA + vao;
        function eixo(y, h, max, titulo) {
          var p = passoDoEixo(max), teto = Math.ceil(max / p) * p;
          for (var v = 0; v <= teto + 1e-9; v += p) {
            var yv = y + h - h * v / teto;
            doc.linha(px, yv, px + pw, yv, { cor: v ? GRADE : EIXO, espessura: 0.5 });
            doc.texto(px - 4, yv + 2.5, milhar(v), { tam: 7, alinhar: "direita", cor: EIXO });
          }
          doc.texto(px, y - 5, titulo, { tam: 8, negrito: true });
          return teto;
        }
        b.sem_agua.forEach(function (m) {
          doc.retangulo(px + (m - 1) * lm, y1, lm, hA, { preencher: SECO });
        });
        var teto = eixo(y1, hA, Math.max.apply(null, c.e.clima.chuva.concat(c.e.clima.et0)), "Chuva e evapotranspiração de referência (mm/mês)");
        b.meses.forEach(function (m, i) {
          var h = hA * m.chuva / teto;
          if (h > 0) doc.retangulo(px + i * lm + lm * 0.2, y1 + hA - h, lm * 0.6, h, { preencher: AZUL });
        });
        var pontos = b.meses.map(function (m, i) { return [px + (i + 0.5) * lm, y1 + hA - hA * m.et0 / teto]; });
        for (var i = 1; i < 12; i++) doc.linha(pontos[i - 1][0], pontos[i - 1][1], pontos[i][0], pontos[i][1], { cor: LARANJA, espessura: 1.6 });
        pontos.forEach(function (p) { doc.circulo(p[0], p[1], 2.2, { preencher: LARANJA }); });
        var topoB = eixo(y2, hB, Math.max.apply(null, ei), "Erosividade da chuva (MJ mm/(ha h))");
        ei.forEach(function (v, k) {
          var h = hB * v / topoB;
          if (h > 0) doc.retangulo(px + k * lm + lm * 0.2, y2 + hB - h, lm * 0.6, h, { preencher: VERDE_AGUA });
          doc.texto(px + (k + 0.5) * lm, y2 + hB + 10, u.MESES_ABNT[k], { tam: 7, alinhar: "centro", cor: EIXO });
        });
        var xl = px, yl = y2 + hB + 24;
        [[function (a, y) { doc.retangulo(a, y - 6.5, 9, 7, { preencher: AZUL }); }, 9, "Chuva"], [function (a, y) { doc.linha(a, y - 3, a + 14, y - 3, { cor: LARANJA, espessura: 1.6 }); doc.circulo(a + 7, y - 3, 2.2, { preencher: LARANJA }); }, 14, "ET0"],
          [function (a, y) { doc.retangulo(a, y - 6.5, 9, 7, { preencher: SECO }); }, 9, "Mês sem água no perfil"], [function (a, y) { doc.retangulo(a, y - 6.5, 9, 7, { preencher: VERDE_AGUA }); }, 9, "Erosividade"]].forEach(function (k) {
          k[0](xl, yl);
          doc.texto(xl + k[1] + 4, yl, k[2], { tam: 8 });
          xl += k[1] + 18 + doc.largura(k[2], 8);
        });
        return yl + 5 - topo;
      }, { fonte: "calculado pelo aplicativo com o clima médio da NASA POWER " + cit.c("nasa_power") + ".",
        notas: ["mês sem água é o que tem a chuva e a reserva do perfil cobrindo menos da metade da ET0 (evapotranspiração de referência)."] });
    }

    function secao(d, doc, ctx, cit) {
      d.secao("Análise integrada do solo", 120);
      var c = calcular(ctx);
      if (!c) { d.paragrafo("A análise integrada não foi calculada nesta emissão."); return; }
      var T = textos(c), cor = { alerta: u.VERMELHO, atencao: u.AMBAR, informativo: u.CINZA, favoravel: u.VERDE };
      d.paragrafo("Um dado sozinho diz pouco. Esta seção cruza a cor, a classe, as respostas de campo, o laboratório, o clima, o relevo, os mapas e o satélite, e mostra o que eles dizem juntos. O Quadro " + (d.contagem.Quadro + 1) + " resume " + T.length +
        " cruzamentos: “alerta” pede uma ação, “atenção” pede cuidado ou conferência, “informativo” explica e “favorável” confirma. Onde faltou um dado, o cruzamento não foi feito, e o que falta está no fim da seção.");
      d.tabela([{ t: "Cruzamento", w: 0.25 }, { t: "O que os dados dizem juntos", w: 0.6 }, { t: "Leitura", w: 0.15, a: "c" }],
        T.map(function (t) { return [{ t: t.titulo, negrito: true }, t.achado, { t: t.rotulo, negrito: true, cor: cor[t.nivel] }]; }),
        { tipo: "Quadro", titulo: "Resumo da análise integrada do solo", tam: 9, fonte: "regras do aplicativo " + cit.c("claro") + ", com a fonte de cada uma nas subseções seguintes." });
      if (c.r.aptidao) blocoAptidao(d, c, cit);
      if (c.r.balanco && c.r.chuva) {
        d.subsecao("O ano no perfil");
        d.paragrafo("A Figura " + (d.contagem.Figura + 1) + " junta a chuva, a demanda do clima e a força erosiva da chuva. Pela normal, faltam " + milhar(c.r.balanco.deficit) + " mm por ano para as plantas usarem toda a água que o clima pede, e " +
          (c.r.balanco.excedente < 1 ? "não sobra água para passar das raízes." : "sobram " + milhar(c.r.balanco.excedente) + " mm que passam das raízes."));
        figuraAno(d, doc, c, cit);
      }
      d.subsecao("Por que cada cruzamento importa e o que fazer");
      T.filter(function (t) { return t.id !== "aptidao"; }).forEach(function (t) {
        d.paragrafo([{ t: t.titulo + ". ", negrito: true }, { t: t.semPonto + " " + cit.c.apply(null, t.cit) + ". " + t.fazer }]);
      });
      if (c.r.faltas.length) {
        d.subsecao("O que ficou sem cruzar");
        d.paragrafo("Estes dados completariam a análise:", { depois: 3 });
        d.alineas(faltas(c));
      }
    }

    // -------------------------------------------------------------------- frases do laudo --
    function comNivel(T, nivel) { return T.filter(function (t) { return t.nivel === nivel; }).map(function (t) { return t.titulo.charAt(0).toLowerCase() + t.titulo.slice(1); }); }
    function fraseFinal(ctx) {
      var c = calcular(ctx);
      if (!c) return "A análise integrada não foi calculada nesta emissão.";
      var T = textos(c), al = comNivel(T, "alerta"), at = comNivel(T, "atencao").filter(function (t) { return t !== "aptidão agrícola das terras"; });
      return "Na análise integrada, " + (c.r.aptidao ? "a classe de aptidão agrícola é " + c.r.aptidao.simbolo + ", " + nomeDaTerra(c.r.aptidao) + ". " : "faltou dado para a classe de aptidão agrícola. ") +
        (al.length ? "Pede" + (al.length > 1 ? "m" : "") + " ação: " + al.join("; ") + "." : "Nenhum cruzamento pede ação imediata.") + (at.length ? " Pede" + (at.length > 1 ? "m" : "") + " atenção: " + at.join("; ") + "." : "");
    }
    function fraseResumo(ctx) {
      var c = calcular(ctx);
      return c && c.r.aptidao ? "A aptidão agrícola da terra, sem irrigação, é da classe " + c.r.aptidao.simbolo + "." : null;
    }
    function linhasTexto(ctx) {
      var c = calcular(ctx);
      if (!c || !c.r.itens.length) return [];
      return ["*Análise integrada do solo*"].concat(textos(c).filter(function (t) { return t.id === "aptidao" || t.nivel === "alerta" || t.nivel === "atencao"; }).map(function (t) { return "- " + t.titulo + ": " + t.achado + " " + t.fazer; }));
    }
    /* Ids das referências que a seção cita neste laudo. */
    function referencias(ctx) {
      var c = calcular(ctx), ids = [];
      if (!c) return ids;
      textos(c).forEach(function (t) { ids = ids.concat(t.cit); });
      return ids;
    }

    return { calcular: calcular, textos: textos, faltas: faltas, faltaDaAptidao: faltaDaAptidao, graus: grausDaTerra, secao: secao, fraseFinal: fraseFinal, fraseResumo: fraseResumo, linhasTexto: linhasTexto,
      referencias: referencias, quando: quando, nomeDaTerra: nomeDaTerra };
  }

  return { criar: criar };
});
