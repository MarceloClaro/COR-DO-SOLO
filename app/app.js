/* GeoMaker Solo — interface do app offline (WebView do APK ou navegador). */
(function () {
  "use strict";

  var D = window.GEO_DADOS, MODELO = window.GEO_MODELO || null, A = D.autor;
  var P = window.GeoPesquisa, R = window.GeoRelatorio, C = window.GeoCreditos, Mapa = window.GeoMapa, Coleta = window.GeoColeta;
  var Territorio = window.GeoTerritorio, Meteo = window.GeoMeteo, Geo = window.GeoCiencias, Var = window.GeoVariaveis;
  var Agro = window.GeoAgro, Dossie = window.GeoDossie, Minuta = window.GeoMinuta, Calibracao = window.GeoCalibracao, Telas = window.GeoTelas;
  var Guardados = window.GeoGuardados, Imovel = window.GeoImovel;
  GeoMotor.iniciar(D);
  Mapa.iniciar(D);
  Territorio.iniciar(D, GeoMotor);
  Geo.iniciar(D);

  var $ = function (id) { return document.getElementById(id); };
  var estado = {
    imagem: null, refBranco: null, posBranco: null, umidade: "seco", horizonte: "", precisaoGPS: null,
    // cor: luz do lugar, foto da folha sozinha, folha achada na foto do solo e a comparação das duas (docs/CALIBRACAO_ESPEC.md)
    luz: "ar_livre", luzTocada: false, folha: null, camera: null, comparacao: null,
    // respostas de campo, pelo nome da coluna do registro; vazio = "Não sei"
    campo: { textura: "", estrutura: "", cerosidade: "", profundidade_solo: "", drenagem: "", relevo: "" },
    resultado: null, cultura: null, tf: null, backend: "sem TensorFlow.js",
    // foto escolhida no formulário; a da análise mostrada fica em documento, com os campos do formulário que são dela (guardados.js)
    arquivo: "", sha256: "", foto: null, miniatura: null, documento: null, sensibilidade: null, dataAnalise: null, amostra: "",
    gpsDaAnalise: null, registro: null, territorio: null,
    horaFoto: null, horaEditada: false, coleta: null, meteo: null,
    analiseId: null, formLabDe: null, lab: null
  };
  var MAX_ANALISE = 160, LADO_FOTO_LAUDO = 640, LADO_MINIATURA = 160, MAX_HISTORICO = 300;
  var ANDROID = !!(window.GeoAndroid && GeoAndroid.registrarAnalise);
  // ?seguro=1: sem TensorFlow.js nem WebGL (o APK abre assim depois de uma queda do WebView); ?recuperado=1: acabou de reabrir
  var PARAMS = (function () {
    try { return new URLSearchParams(window.location.search); } catch (e) { return { get: function () { return null; } }; }
  })();
  var MODO_SEGURO = PARAMS.get("seguro") === "1";
  var ROTULO_HORIZONTE = { A: "A (superficial)", B: "B (subsuperficial)" };
  var canvasAnalise = document.createElement("canvas");

  // ------------------------------------------------------------ utilidades --
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function n1(x, casas) {
    if (x === null || x === undefined || isNaN(x)) return "—";
    return Number(x).toLocaleString("pt-BR", { maximumFractionDigits: casas === undefined ? 1 : casas, minimumFractionDigits: casas === undefined ? 0 : casas });
  }
  function pct(x, casas) { return x === null || x === undefined || isNaN(x) ? "—" : n1(100 * x, casas || 0) + "%"; }
  function num(v) { if (v === null || v === undefined || String(v).trim() === "") return null; var x = Number(String(v).trim().replace(",", ".")); return isNaN(x) ? null : x; }
  function rgbCss(c) { return "rgb(" + Math.round(c[0]) + "," + Math.round(c[1]) + "," + Math.round(c[2]) + ")"; }
  function mostrarErro(msg) { var e = $("erro"); e.textContent = msg || ""; e.hidden = !msg; }
  function abrirExterno(url) {
    if (window.GeoAndroid && GeoAndroid.abrirLink) GeoAndroid.abrirLink(url);
    else window.open(url, "_blank", "noopener");
  }
  function compartilhar(titulo, texto) {
    if (window.GeoAndroid && GeoAndroid.compartilhar) { GeoAndroid.compartilhar(titulo, texto); return; }
    if (navigator.share) { navigator.share({ title: titulo, text: texto }).catch(function () {}); return; }
    if (navigator.clipboard) navigator.clipboard.writeText(texto).then(function () { alert("Texto copiado."); });
  }
  function lerJSON(chave, padrao) {
    try { var t = localStorage.getItem(chave); return t ? JSON.parse(t) : padrao; } catch (e) { return padrao; }
  }
  function gravarJSON(chave, valor) {
    try { localStorage.setItem(chave, JSON.stringify(valor)); return true; } catch (e) { return false; }
  }
  function paraBase64(bytes) {
    var s = "", passo = 0x8000;
    for (var i = 0; i < bytes.length; i += passo) s += String.fromCharCode.apply(null, bytes.subarray(i, i + passo));
    return btoa(s);
  }
  function deBase64(b64) {
    var s = atob(b64), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  /* Entrega um arquivo ao usuário: no APK abre "salvar ou compartilhar"; no navegador, baixa. */
  function baixarArquivo(nome, mime, dados) {
    var bytes = typeof dados === "string" ? new TextEncoder().encode(dados) : dados;
    if (window.GeoAndroid && GeoAndroid.exportarArquivo) { GeoAndroid.exportarArquivo(nome, mime, paraBase64(bytes)); return; }
    var url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    var a = document.createElement("a");
    a.href = url; a.download = nome; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  function resumoSHA256(buf) {
    var bytes = new Uint8Array(buf);
    if (window.crypto && crypto.subtle && crypto.subtle.digest) {
      return crypto.subtle.digest("SHA-256", bytes).then(function (h) {
        return Array.prototype.map.call(new Uint8Array(h), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
      }, function () { return P.sha256(bytes); });
    }
    return Promise.resolve(P.sha256(bytes));
  }
  function lerArquivo(arquivo, comoTexto) {
    return new Promise(function (ok, falha) {
      var fr = new FileReader();
      fr.onload = function () { ok(fr.result); };
      fr.onerror = function () { falha(new Error("Não foi possível ler " + arquivo.name + ".")); };
      if (comoTexto) fr.readAsText(arquivo, "utf-8"); else fr.readAsArrayBuffer(arquivo);
    });
  }
  function abrirImagem(arquivo) {
    return new Promise(function (ok, falha) {
      var url = URL.createObjectURL(arquivo), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); ok(img); };
      img.onerror = function () { URL.revokeObjectURL(url); falha(new Error("Não foi possível abrir esta imagem.")); };
      img.src = url;
    });
  }
  /* Reduz a foto para o lado máximo de 160 px (o mesmo tamanho do app Streamlit). */
  function reduzir(img, canvas) {
    var e = Math.min(1, MAX_ANALISE / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * e));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * e));
    var cx = canvas.getContext("2d", { willReadFrequently: true });
    cx.imageSmoothingQuality = "high";
    cx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return cx.getImageData(0, 0, canvas.width, canvas.height);
  }
  function fotoParaLaudo(img) {
    var e = Math.min(1, LADO_FOTO_LAUDO / Math.max(img.naturalWidth, img.naturalHeight));
    var cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(img.naturalWidth * e)); cv.height = Math.max(1, Math.round(img.naturalHeight * e));
    var cx = cv.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
    cx.drawImage(img, 0, 0, cv.width, cv.height);
    try {
      var url = cv.toDataURL("image/jpeg", 0.85);
      return { jpeg: deBase64(url.slice(url.indexOf(",") + 1)), largura: cv.width, altura: cv.height };
    } catch (err) { return null; }
  }
  /* Miniatura (160 px, JPEG em base64) guardada no banco local para o metatreino. */
  function miniatura(img) {
    var e = Math.min(1, LADO_MINIATURA / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(img.naturalWidth * e)); cv.height = Math.max(1, Math.round(img.naturalHeight * e));
    var cx = cv.getContext("2d");
    cx.imageSmoothingQuality = "high";
    cx.drawImage(img, 0, 0, cv.width, cv.height);
    try { var u = cv.toDataURL("image/jpeg", 0.7); return u.slice(u.indexOf(",") + 1); } catch (err) { return null; }
  }
  function caracteristicasSeguras(dados, op) {
    try { return Array.prototype.slice.call(GeoMotor.caracteristicas(dados, op)).map(function (v) { return Math.round(v * 1e5) / 1e5; }); }
    catch (err) { return null; }
  }

  // -------------------------------------------------------------- créditos --
  var creditos = C.normalizar(lerJSON("geomaker_creditos", null));
  function salvarCreditos() { gravarJSON("geomaker_creditos", creditos); atualizarSaldo(); }
  function atualizarSaldo() {
    $("saldo-creditos").textContent = creditos.saldo;
    $("saldo-dialogo").textContent = creditos.saldo;
    $("abrir-creditos").classList.toggle("zerado", creditos.saldo === 0);
    $("abrir-creditos").setAttribute("aria-label", "Créditos de análise: " + creditos.saldo);
    var usadas = creditos.resgates.length;
    $("chaves-usadas").textContent = usadas ? usadas + (usadas === 1 ? " chave usada" : " chaves usadas") + " neste aparelho · " +
      creditos.usados + (creditos.usados === 1 ? " análise feita" : " análises feitas") : "Nenhuma chave usada ainda.";
  }
  function abrirCreditos(aviso) {
    var m = $("msg-chave");
    m.textContent = aviso || ""; m.className = "msg-chave" + (aviso ? " erro" : "");
    $("chave").value = "";
    atualizarSaldo();
    if (!$("creditos").open) $("creditos").showModal();
    $("chave").focus();
  }
  function resgatar() {
    var r = C.resgatar(creditos, $("chave").value, new Date().toISOString()), m = $("msg-chave");
    m.textContent = r.mensagem;
    m.className = "msg-chave " + (r.ok ? "ok" : "erro");
    if (r.ok) { creditos = r.estado; salvarCreditos(); $("chave").value = ""; }
  }
  function gastar(n) {
    var r = C.consumir(creditos, n);
    if (r.ok) { creditos = r.estado; salvarCreditos(); }
    return r;
  }

  // ------------------------------------------- banco de análises (pesquisa) --
  var aparelho = lerJSON("geomaker_aparelho", null);
  if (!aparelho) { aparelho = Coleta.novoAparelho(); gravarJSON("geomaker_aparelho", aparelho); }
  /* Banco do aparelho (IndexedDB "geomaker_solo"), para uso offline e auditoria técnica e científica:
   * - analises: todas as análises classificadas;
   * - meteo (1.5.0): o histórico de revisões meteorológicas de cada coleta (aprovadas e emitidas), sem limite de quantidade;
   * - consultas (1.5.0): cada consulta às fontes, com a proveniência de cada download (URL sem o token, faixa, status,
   *   tamanho e SHA-256 do corpo) e, no modo "Agora", os produtos consultados;
   * - levantamentos (1.6.0): território e geociências de cada ponto, com as análises que os usam;
   * - laboratorio (1.6.0): resultados de laboratório e produtividade por análise, com a origem e as versões anteriores;
   * - estatisticas (1.6.0): cada cálculo da aba Estatística (parâmetros, resultado e SHA-256 da tabela usada);
   * - dossies (1.7.0): os dossiês de triagem para crédito rural, sempre passados por GeoDossie.normalizar (sem nome de
   *   arquivo, de pessoa, CPF nem CNPJ);
   * - mapas (1.8.0): os mapas do território de cada ponto, para o laudo sair completo sem internet;
   * - agua (1.8.0): os dados de solo, água e sistema de irrigação informados em cada análise;
   * - calibracoes (1.8.0): as calibrações do celular (tipo "aparelho") e o relatório da cor de cada análise (tipo "analise").
   * Especificação: docs/BANCO_E_ESTATISTICA_NO_APP.md e docs/AGROTERRITORIAL_ESPEC.md (seção 11.2). Sem IndexedDB, fica na
   * memória da sessão. */
  var banco = (function () {
    var memoria = { analises: {}, meteo: {}, consultas: {}, levantamentos: {}, laboratorio: {}, estatisticas: {}, dossies: {}, mapas: {}, agua: {}, calibracoes: {},
      resultados: {} }, db = null;
    function migrarMeteo(d) {
      // as revisões guardadas no localStorage pela 1.4.0 passam ao banco (o localStorage segue como cópia de trabalho)
      var m = lerMeteo(), ids = Object.keys(m);
      if (!ids.length) return Promise.resolve();
      return new Promise(function (ok) {
        var t = d.transaction("meteo", "readwrite"), loja = t.objectStore("meteo");
        ids.forEach(function (id) {
          var r = loja.get(id);
          r.onsuccess = function () { if (!r.result) loja.put({ id: id, hist: m[id], salvo_em: new Date().toISOString(), migrado_de: "localStorage" }); };
        });
        t.oncomplete = ok; t.onerror = ok; t.onabort = ok;
      });
    }
    function abrir() {
      if (db) return Promise.resolve(db);
      return new Promise(function (ok) {
        try {
          var req = indexedDB.open("geomaker_solo", 5);
          req.onupgradeneeded = function () {
            var d = req.result;
            if (!d.objectStoreNames.contains("analises")) d.createObjectStore("analises", { keyPath: "id" }).createIndex("criado_em", "criado_em");
            if (!d.objectStoreNames.contains("meteo")) d.createObjectStore("meteo", { keyPath: "id" });
            if (!d.objectStoreNames.contains("consultas")) d.createObjectStore("consultas", { keyPath: "id" }).createIndex("analise", "analise");
            if (!d.objectStoreNames.contains("levantamentos")) d.createObjectStore("levantamentos", { keyPath: "id" }).createIndex("ponto", "ponto");
            if (!d.objectStoreNames.contains("laboratorio")) d.createObjectStore("laboratorio", { keyPath: "id" });
            if (!d.objectStoreNames.contains("estatisticas")) d.createObjectStore("estatisticas", { keyPath: "id" });
            if (!d.objectStoreNames.contains("dossies")) d.createObjectStore("dossies", { keyPath: "id" }).createIndex("atualizado_em", "atualizado_em");
            if (!d.objectStoreNames.contains("mapas")) d.createObjectStore("mapas", { keyPath: "id" }).createIndex("salvo_em", "salvo_em");
            if (!d.objectStoreNames.contains("agua")) d.createObjectStore("agua", { keyPath: "id" });
            if (!d.objectStoreNames.contains("calibracoes")) d.createObjectStore("calibracoes", { keyPath: "id" }).createIndex("criado_em", "criado_em");
            if (!d.objectStoreNames.contains("resultados")) d.createObjectStore("resultados", { keyPath: "id" }).createIndex("salvo_em", "salvo_em");
          };
          req.onsuccess = function () { db = req.result; migrarMeteo(db).then(function () { ok(db); }, function () { ok(db); }); };
          req.onerror = function () { ok(null); };
        } catch (e) { ok(null); }
      });
    }
    /* Diz se gravou: aparelho sem espaço não derruba a análise, mas a tela precisa saber. */
    function gravar(loja, v) {
      return abrir().then(function (d) {
        if (!d) { memoria[loja][v.id] = v; return true; }
        return new Promise(function (ok) {
          var t = d.transaction(loja, "readwrite");
          t.objectStore(loja).put(v);
          t.oncomplete = function () { ok(true); };
          t.onerror = t.onabort = function () { ok(false); };
        });
      });
    }
    function ler(loja, id) {
      return abrir().then(function (d) {
        if (!d) return memoria[loja][id] || null;
        return new Promise(function (ok) {
          var req = d.transaction(loja, "readonly").objectStore(loja).get(id);
          req.onsuccess = function () { ok(req.result || null); };
          req.onerror = function () { ok(null); };
        });
      });
    }
    function apagar(loja, id) {
      return abrir().then(function (d) {
        if (!d) { delete memoria[loja][id]; return; }
        return new Promise(function (ok) {
          var t = d.transaction(loja, "readwrite");
          t.objectStore(loja).delete(id);
          t.oncomplete = ok; t.onerror = ok; t.onabort = ok;
        });
      });
    }
    function todos(loja, ordem) {
      return abrir().then(function (d) {
        if (!d) return Object.keys(memoria[loja]).map(function (k) { return memoria[loja][k]; });
        return new Promise(function (ok) {
          var req = d.transaction(loja, "readonly").objectStore(loja).getAll();
          req.onsuccess = function () { ok(req.result); };
          req.onerror = function () { ok([]); };
        });
      }).then(function (l) {
        return l.sort(function (a, b) { return String(a[ordem]).localeCompare(String(b[ordem])); });
      });
    }
    /* Id e data de gravação de cada registro, sem ler as imagens. */
    function datas(loja) {
      return abrir().then(function (d) {
        if (!d) return Object.keys(memoria[loja]).map(function (k) { return { id: k, salvo_em: memoria[loja][k].salvo_em }; });
        return new Promise(function (ok) {
          var l = [], req = d.transaction(loja, "readonly").objectStore(loja).index("salvo_em").openKeyCursor();
          req.onsuccess = function () {
            var c = req.result;
            if (!c) { ok(l); return; }
            l.push({ id: c.primaryKey, salvo_em: c.key });
            c.continue();
          };
          req.onerror = function () { ok([]); };
        });
      });
    }
    function apagarVarios(loja, ids) { return Promise.all(ids.map(function (id) { return apagar(loja, id); })); }
    /* Lojas com imagens: ficam só os registros mais recentes. */
    function gravarRecente(loja, v) {
      return gravar(loja, v).then(function (gravou) {
        return datas(loja).then(function (l) { return apagarVarios(loja, Territorio.excedentesMapas(l)); }).then(function () { return gravou; });
      });
    }
    return {
      salvar: function (p) {
        if (ANDROID) { try { GeoAndroid.registrarAnalise(JSON.stringify(p)); } catch (e) { /* segue só no WebView */ } }
        return gravar("analises", p);
      },
      listar: function () { return todos("analises", "criado_em"); },
      salvarMeteo: function (id, hist) { return gravar("meteo", { id: id, hist: hist, salvo_em: new Date().toISOString() }); },
      lerMeteo: function (id) { return ler("meteo", id); },
      listarMeteo: function () { return todos("meteo", "id"); },
      salvarConsulta: function (c) { return gravar("consultas", c); },
      listarConsultas: function () { return todos("consultas", "id"); },
      lerLevantamento: function (id) { return ler("levantamentos", id); },
      salvarLevantamento: function (l) { return gravar("levantamentos", l); },
      listarLevantamentos: function () { return todos("levantamentos", "consultado_em"); },
      lerLaboratorio: function (id) { return ler("laboratorio", id); },
      salvarLaboratorio: function (r) { return gravar("laboratorio", r); },
      listarLaboratorio: function () { return todos("laboratorio", "id"); },
      salvarEstatistica: function (e) { return gravar("estatisticas", e); },
      listarEstatisticas: function () { return todos("estatisticas", "executado_em"); },
      /* Cada gravação passa por normalizar: o que sai do aparelho é igual ao que ficou no banco. */
      salvarDossie: function (d) { return gravar("dossies", Dossie.normalizar(d)); },
      lerDossie: function (id) { return ler("dossies", id); },
      listarDossies: function () { return todos("dossies", "atualizado_em"); },
      salvarCalibracao: function (c) { return gravar("calibracoes", c); },
      apagarCalibracao: function (id) { return apagar("calibracoes", id); },
      listarCalibracoes: function (tipo) {
        return todos("calibracoes", "criado_em").then(function (l) { return tipo ? l.filter(function (c) { return c.tipo === tipo; }) : l; });
      },
      salvarMapas: function (m) { return gravarRecente("mapas", m); },
      lerMapas: function (id) { return ler("mapas", id); },
      listarMapas: function () { return todos("mapas", "salvo_em"); },
      salvarAgua: function (a) { return gravar("agua", a); },
      lerAgua: function (id) { return ler("agua", id); },
      listarAgua: function () { return todos("agua", "id"); },
      salvarResultado: function (r) { return gravarRecente("resultados", r); },
      lerResultado: function (id) { return ler("resultados", id); },
      idsResultados: function () { return datas("resultados").then(function (l) { return l.map(function (x) { return x.id; }); }); },
      apagarResultados: function () { return this.idsResultados().then(function (ids) { return apagarVarios("resultados", ids); }); },
      /* As lojas de dados de uma vez, para a tabela de variáveis e a exportação. As de imagens (mapas e resultados) ficam de fora. */
      tudo: function () {
        return Promise.all([this.listar(), this.listarMeteo(), this.listarConsultas(), this.listarLevantamentos(), this.listarLaboratorio(),
          this.listarEstatisticas(), this.listarDossies(), this.listarCalibracoes(), this.listarAgua()]).then(function (r) {
          return { analises: r[0], meteo: r[1], consultas: r[2], levantamentos: r[3], laboratorio: r[4], estatisticas: r[5], dossies: r[6], calibracoes: r[7], agua: r[8] };
        });
      }
    };
  })();
  /* O pacote é montado antes de gravar: o id da análise (SHA-256 de aparelho, foto, hora, amostra e arquivo) liga o
   * levantamento e o laboratório à análise. */
  function pacoteDe(reg, origem, carac, mini) {
    return Coleta.pacote(reg, { origem: origem, aparelho: aparelho, app_versao: A.versao, caracteristicas: carac, foto_miniatura: mini });
  }
  function registrarNoBanco(reg, origem, carac, mini) {
    var p = pacoteDe(reg, origem, carac, mini);
    return banco.salvar(p).then(function () { return p; });
  }
  function consentimento() { var c = lerJSON("geomaker_consentimento", null); return c && c.nivel ? c.nivel : ""; }
  function definirConsentimento(nivel) {
    if (Coleta.NIVEIS.indexOf(nivel) < 0) nivel = "";
    gravarJSON("geomaker_consentimento", { nivel: nivel, data: new Date().toISOString() });
    if (window.GeoAndroid && GeoAndroid.definirConsentimento) { try { GeoAndroid.definirConsentimento(nivel); } catch (e) { /* sem ponte */ } }
    var cart = $("consentimento-cartao"); if (cart) cart.remove();
    $("nivel-consentimento").value = nivel;
    atualizarResumoBanco();
  }
  function cartaoConsentimento() {
    if (consentimento()) return "";
    return '<section class="cartao consentimento" id="consentimento-cartao"><h2>Ajude a melhorar a classificação</h2>' +
      '<p class="sub">Esta análise ficou guardada só no seu aparelho. Posso enviar as análises novas uma vez por dia (12 h) para a pesquisa do autor? ' +
      "Só classes confirmadas por perfil ou laboratório entram no retreino. Você muda isso quando quiser em “Sobre”.</p>" +
      '<div class="acoes"><button class="botao primario" data-consentimento="completo">Sim, com miniatura da foto</button>' +
      '<button class="botao" data-consentimento="resultados">Sim, sem foto</button>' +
      '<button class="botao" data-consentimento="nao">Não enviar</button></div></section>';
  }
  function atualizarResumoBanco() {
    return banco.listar().then(function (l) {
      var r = Coleta.resumo(l), nivel = consentimento();
      var envio = !nivel ? "nada é enviado até você escolher" : nivel === "nao" ? "envio desligado" :
        ANDROID ? r.pendentes + " aguardando o envio das 12 h" : "no navegador o envio é pelo arquivo exportado";
      $("resumo-banco").textContent = r.total + (r.total === 1 ? " análise" : " análises") + " no aparelho · " + r.rotulados + " com rótulo confirmado · " +
        r.prioridade_alta + " com prioridade para laboratório · " + envio + ". Código deste aparelho: " + aparelho +
        " (informe-o ao autor para consultar ou apagar os seus dados).";
      return r;
    });
  }
  /* Banco para auditoria técnica e científica (esquema geomaker-auditoria-4): as lojas de dados, os mapas só com o SHA-256 de cada
   * imagem, a tabela de variáveis (uma linha por análise, GeoVariaveis.linhas) e o dicionário. O nome do arquivo leva o início do
   * SHA-256 do conteúdo (confira com sha256sum). A tabela em CSV e o dicionário saem em arquivos próprios, com BOM para abrir em
   * planilha. */
  function exportarAuditoria(tipo) {
    if (tipo === "dicionario") {
      baixarArquivo(R.nomeArquivo("dicionario_variaveis", "", new Date().toISOString(), "csv"), "text/csv", "\ufeff" + Var.dicionarioCSV());
      return Promise.resolve();
    }
    return Promise.all([banco.tudo(), tipo === "csv" ? [] : banco.listarMapas()]).then(function (x) {
      var b = x[0], quando = new Date().toISOString();
      if (!b.analises.length && !b.meteo.length && !b.dossies.length) { alert("Nada no banco ainda."); return; }
      var tabela = Var.linhas(b);
      if (tipo === "csv") {
        baixarArquivo(R.nomeArquivo("variaveis_estatistica", "", quando, "csv"), "text/csv", "\ufeff" + Var.csv(tabela));
        return;
      }
      var txt = JSON.stringify({ esquema: "geomaker-auditoria-4", gerado_em: quando, app_versao: A.versao, aparelho: aparelho,
        analises: b.analises, meteo: b.meteo, consultas: b.consultas, levantamentos: b.levantamentos, laboratorio: b.laboratorio,
        estatisticas: b.estatisticas, dossies: b.dossies, calibracoes: b.calibracoes, agua: b.agua, mapas: Territorio.metadadosMapas(x[1]),
        variaveis: tabela, dicionario: Var.dicionario() });
      var bytes = new TextEncoder().encode(txt);
      return Meteo.sha256Bytes(bytes).then(function (h) {
        baixarArquivo(R.nomeArquivo("banco_auditoria", "", quando, "json").replace(/\.json$/, "_" + h.slice(0, 12) + ".json"), "application/json", txt);
      });
    });
  }
  function exportarBanco() {
    banco.listar().then(function (l) {
      if (!l.length) { alert("Nenhuma análise no banco ainda."); return; }
      baixarArquivo(R.nomeArquivo("banco_analises", "", new Date().toISOString(), "jsonl"), "application/x-ndjson", Coleta.paraJSONL(l));
    });
  }

  // ------------------------------------------------------------ TensorFlow --
  /* TensorFlow.js (1,4 MB) é carregado depois que a tela está pronta, para o app abrir logo.
   * No modo seguro (?seguro=1, usado pelo APK depois de uma queda do WebView) ele nem é carregado:
   * nada de WebGL, e o agrupamento de cores roda em JavaScript puro, com o mesmo resultado. */
  var tfPronto = null;
  function carregarScript(src) {
    return new Promise(function (ok, falhou) {
      var el = document.createElement("script");
      el.src = src; el.async = true;
      el.onload = function () { ok(); };
      el.onerror = function () { falhou(new Error("não carregou " + src)); };
      document.head.appendChild(el);
    });
  }
  function iniciarTF() {
    if (tfPronto) return tfPronto;
    if (MODO_SEGURO) { tfPronto = Promise.resolve(null); return tfPronto; }
    tfPronto = carregarScript("vendor/tf.min.js").then(function () {
      return window.tf.setBackend("webgl");
    }).then(function (ok) {
      // GPUs de celular sem float32 perdem precisão: nesse caso usa a CPU
      if (!ok || !window.tf.env().getBool("WEBGL_RENDER_FLOAT32_CAPABLE")) return window.tf.setBackend("cpu");
      return true;
    }).catch(function () {
      if (!window.tf) throw new Error("TensorFlow.js indisponível");
      return window.tf.setBackend("cpu");
    }).then(function () {
      return window.tf.ready();
    }).then(function () {
      estado.tf = window.tf; estado.backend = "TensorFlow.js " + window.tf.version.tfjs + " (" + window.tf.getBackend() + ")";
      atualizarEstadoTecnico();
      return estado.tf;
    }).catch(function () { estado.tf = null; atualizarEstadoTecnico(); return null; });
    return tfPronto;
  }
  /* A análise espera a carga terminar (ou desistir): a mesma foto dá sempre o mesmo resultado, com ou sem pressa. */
  function esperarTF() {
    return Promise.race([iniciarTF(), new Promise(function (ok) { setTimeout(ok, 8000); })]);
  }

  // ------------------------------------------------------------------ foto --
  // SHA-256 da foto escolhida: a análise espera por ele, porque o id e o laudo levam esse número
  var hashDaFoto = Promise.resolve();
  function carregarArquivo(arquivo, daCamera) {
    if (!arquivo) return;
    mostrarErro("");
    estado.arquivo = arquivo.name || "foto.jpg"; estado.sha256 = ""; estado.foto = null;
    // laboratório é da amostra: valores que sobraram da análise anterior não podem entrar calados na nova
    // o formulário deixa de ser o da análise mostrada: mudar um campo agora não altera o laboratório dela
    estado.formLabDe = null;
    if (estado.analiseId && temValorLab()) {
      avisoLab("Os campos de laboratório ainda têm os valores da análise anterior. Apague-os se esta foto for de outra amostra: " +
        "ao analisar, eles são gravados com a nova análise.");
      $("lab-aviso").closest("details").open = true;
    }
    avisarCampoAnterior();
    var leitura = lerArquivo(arquivo);
    var esta = hashDaFoto = leitura.then(function (buf) { if (esta === hashDaFoto) preencherHoraColeta(buf, arquivo); return resumoSHA256(buf); })
      .then(function (h) { if (esta === hashDaFoto) estado.sha256 = h; }, function () { if (esta === hashDaFoto) estado.sha256 = ""; });
    Promise.all([abrirImagem(arquivo), leitura.catch(function () { return null; })]).then(function (x) {
      if (esta !== hashDaFoto) return;  // outra foto foi escolhida durante a leitura
      var img = x[0];
      estado.imagem = img;
      estado.camera = cameraDe(x[1]);
      reduzir(img, canvasAnalise);
      estado.foto = fotoParaLaudo(img);
      estado.miniatura = miniatura(img);
      $("area-previa").hidden = false;
      $("dica-foto").hidden = true;
      procurarFolha();
      atualizarBotao();
      // coleta no campo: foto da câmera sem coordenadas já pede o GPS
      if (daCamera && coordenadas().lat === null && navigator.geolocation) usarGPS();
    }, function (e) { mostrarErro(e.message); });
  }

  function cameraDe(buf) { return Calibracao.camera(buf ? Meteo.tagsExif(new Uint8Array(buf)) : null); }

  // ---------------------------------------------------------- folha branca --
  /* A foto da folha sozinha mede a luz do lugar e serve de contraprova. Quem corrige a cor do solo é a folha da própria foto
   * do solo: a câmera muda a exposição e o branco de uma foto para a outra (docs/CALIBRACAO_ESPEC.md, seção 3). */
  function carregarFolha(arquivo) {
    if (!arquivo) return;
    erroDaFolha("");
    var cv = document.createElement("canvas");
    return Promise.all([lerArquivo(arquivo), abrirImagem(arquivo)]).then(function (x) {
      var img = reduzir(x[1], cv);
      estado.folha = { foto: { rgb: img.data, larg: img.width, alt: img.height, canais: 4 }, camera: cameraDe(x[0]), medida: null };
      medirFolha();
      sugerirLuz(estado.folha.camera, estado.folha.medida.claridade);
    }, function (e) { erroDaFolha(e.message); });
  }
  function erroDaFolha(msg) { $("erro-folha").textContent = msg || ""; $("erro-folha").hidden = !msg; }
  function medirFolha() {
    if (!estado.folha) return;
    var f = estado.folha.foto;
    estado.folha.medida = Calibracao.avaliarFolha(f.rgb, { larg: f.larg, alt: f.alt, canais: f.canais, luz: estado.luz });
    $("folha-medida").innerHTML = Telas.folha(estado.folha.medida);
  }
  /* A exposição da câmera diz se a luz é de ar livre; a escolha da pessoa vale mais. */
  function sugerirLuz(camera, claridade) {
    var s = Calibracao.sugerirLuz(camera, claridade), dica = $("origem-luz");
    if (!s || estado.luzTocada) return;
    estado.luz = s.luz;
    marcarRadio($("grupo-luz"), "data-luz", s.luz);
    dica.textContent = "Pela exposição da câmera, parece luz de " + (s.luz === "ar_livre" ? "ar livre" : "local fechado") + ". Se não for, troque.";
    dica.hidden = false;
    medirFolha();
  }
  function fotoReduzida() {
    var img = canvasAnalise.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvasAnalise.width, canvasAnalise.height);
    return { rgb: img.data, larg: img.width, alt: img.height, canais: 4 };
  }
  function procurarFolha() {
    var f = fotoReduzida(), achada = Calibracao.acharFolha(f.rgb, f);
    if (achada && !estado.folha) sugerirLuz(estado.camera, achada.claridade);
    usarFolha(achada, false);
  }
  function usarFolha(achada, tocada) {
    estado.comparacao = achada && estado.folha ? Calibracao.compararFolhas(estado.folha.medida, achada, estado.folha.camera, estado.camera) : null;
    var s = Telas.folhaNaFoto(achada, estado.comparacao, tocada);
    estado.refBranco = s.usar ? achada.ref : null;
    estado.posBranco = s.usar ? [achada.x, achada.y] : null;
    $("usar-branco").checked = s.usar;
    $("dica-branco").textContent = s.texto;
    $("dica-branco").hidden = false;
    desenharPrevia();
    atualizarAcerto();
  }
  function refBrancoEmUso() { return $("usar-branco").checked ? estado.refBranco : null; }

  /* A calibração guardada deste celular serve para esta foto? {perfil, serve, confirmar, motivo}, ou null sem calibração. */
  function perfilDaFoto() {
    var p = telaCalibracao.ativo(), s;
    if (!p) return null;
    if (!refBrancoEmUso()) return { perfil: p, serve: false, confirmar: false, motivo: "a foto não tem a folha branca" };
    s = Calibracao.perfilServe(p, estado.camera, $("confirmar-aparelho").checked);
    return { perfil: p, serve: s.serve, confirmar: s.confirmar, motivo: s.motivo };
  }

  // ------------------------------------------------------ perguntas de campo --
  function desenharPerguntas() {
    var porId = {};
    D.perguntas.forEach(function (q) { porId[q.id] = Telas.pergunta(q, estado.campo[Telas.coluna(q.id)]); });
    $("pergunta-textura").innerHTML = porId.textura;
    $("perguntas-campo").innerHTML = Telas.CAMPOS.map(function (id) { return porId[id]; }).join("");
  }
  function temResposta() { return Object.keys(estado.campo).some(function (k) { return !!estado.campo[k]; }); }
  /* As respostas são da amostra: depois de uma análise, a foto nova pode ser de outra. O app avisa em vez de apagar calado. */
  function avisarCampoAnterior() { $("aviso-campo").hidden = !(estado.analiseId && temResposta()); }
  function limparCampo() {
    Object.keys(estado.campo).forEach(function (k) { estado.campo[k] = ""; });
    $("aviso-campo").hidden = true;
    desenharPerguntas();
    atualizarAcerto();
  }
  /* Acerto medido em perfis reais com o que já foi informado: muda a cada resposta. */
  function atualizarAcerto() {
    var c = coordenadas(), uso = perfilDaFoto(), el = $("linha-aparelho");
    var f = Object.assign({ lat: c.lat, lon: c.lon, horizonte: estado.horizonte || null, umidade: estado.umidade, folha: !!refBrancoEmUso(),
      perfil_cor: uso && uso.serve ? uso.perfil : null, argila_a: num($("argila-a").value), argila_b: num($("argila-b").value) }, estado.campo);
    try { $("acerto-esperado").innerHTML = Telas.acerto(Telas.previsao(f)); } catch (e) { $("acerto-esperado").textContent = e.message; }
    if (uso) $("texto-aparelho").textContent = "Esta foto foi feita com o celular calibrado" + (uso.perfil.nome ? " (" + uso.perfil.nome + ")" : "");
    el.hidden = !(uso && (uso.confirmar || $("confirmar-aparelho").checked));
    $("estado-aparelho").textContent = !telaCalibracao.ativo() ? "Este celular não foi calibrado: vale o erro médio publicado." :
      "Calibração em uso: erro de cor de " + n1(telaCalibracao.ativo().sigma) + " por canal" + (estado.imagem && uso && !uso.serve ? ", mas não nesta foto: " + uso.motivo : "") + ".";
  }

  function desenharPrevia() {
    var img = estado.imagem; if (!img) return;
    var cv = $("previa"), largura = Math.min(1080, img.naturalWidth);
    cv.width = largura; cv.height = Math.round(img.naturalHeight * largura / img.naturalWidth);
    var cx = cv.getContext("2d");
    cx.drawImage(img, 0, 0, cv.width, cv.height);
    var a = Number($("area").value) / 100, w = cv.width * a, h = cv.height * a, x = (cv.width - w) / 2, y = (cv.height - h) / 2;
    cx.fillStyle = "rgba(0,0,0,.45)";
    cx.fillRect(0, 0, cv.width, y); cx.fillRect(0, y + h, cv.width, cv.height - y - h);
    cx.fillRect(0, y, x, h); cx.fillRect(x + w, y, cv.width - x - w, h);
    cx.strokeStyle = "#fff"; cx.lineWidth = Math.max(2, cv.width / 300); cx.setLineDash([12, 8]);
    cx.strokeRect(x, y, w, h); cx.setLineDash([]);
    if (estado.posBranco) {
      var px = estado.posBranco[0] * cv.width, py = estado.posBranco[1] * cv.height, r = Math.max(10, cv.width / 40);
      cx.lineWidth = Math.max(3, cv.width / 250); cx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--alta").trim();
      cx.beginPath(); cx.arc(px, py, r, 0, 2 * Math.PI); cx.stroke();
    }
  }

  function tocarPrevia(ev) {
    if (!$("usar-branco").checked || !estado.imagem) return;
    var r = $("previa").getBoundingClientRect();
    var f = fotoReduzida(), achada = Calibracao.folhaNoPonto(f.rgb, f, (ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height);
    if (!achada) { mostrarErro(D.calibracao.textos.ponto_escuro + " Toque na folha."); return; }
    mostrarErro("");
    usarFolha(achada, true);
  }

  // ------------------------------------------------------- hora da coleta --
  var ROT_ORIGEM_HORA = { exif: "EXIF da foto", arquivo: "hora do arquivo da foto", informada: "informada por você", analise: "hora da análise" };
  function z2(n) { return (n < 10 ? "0" : "") + n; }
  /* ISO UTC → valor do campo datetime-local, na hora do aparelho. */
  function paraCampoLocal(iso) {
    var d = new Date(iso);
    return d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate()) + "T" + z2(d.getHours()) + ":" + z2(d.getMinutes()) + ":" + z2(d.getSeconds());
  }
  /* A hora vem do EXIF (com o fuso, se a câmera gravou) ou da data do arquivo; a pessoa confere e pode corrigir. */
  function preencherHoraColeta(buf, arquivo) {
    var ex = null, utc = null, origem = null, desloc = null;
    try { ex = Meteo.dataDaFoto(new Uint8Array(buf)); } catch (e) { ex = null; }
    if (ex && ex.utc) { utc = ex.utc; origem = "exif"; desloc = ex.deslocamento_min; }
    else if (ex && ex.local && isFinite(new Date(ex.local).getTime())) { utc = new Date(ex.local).toISOString(); origem = "exif"; }
    else if (arquivo && arquivo.lastModified) { utc = new Date(arquivo.lastModified).toISOString(); origem = "arquivo"; }
    estado.horaFoto = utc ? { utc: utc, origem: origem, deslocamento_min: desloc } : null;
    estado.horaEditada = false;
    $("hora-coleta").value = utc ? paraCampoLocal(utc) : "";
    atualizarOrigemHora();
  }
  function atualizarOrigemHora() {
    var o = estado.horaEditada ? "informada" : estado.horaFoto ? estado.horaFoto.origem : null;
    $("origem-hora").textContent = o ? "Origem: " + ROT_ORIGEM_HORA[o] + ". Confira antes de analisar: é o instante usado nas condições meteorológicas do laudo." :
      "Sem data na foto: informe a hora da coleta ou o app usará a hora da análise.";
  }
  function horaColetaFutura() {
    var v = $("hora-coleta").value, t = v ? new Date(v).getTime() : NaN;
    return isFinite(t) && t > Date.now() + 5 * 60e3;
  }
  /* Registro da coleta (não muda depois): ponto, precisão, hora UTC, fuso e deslocamento do aparelho e a origem da hora. */
  function montarColeta(c) {
    if (c.lat === null || c.lon === null || !Meteo) return null;
    var campo = $("hora-coleta").value, utc, origem, desloc = null;
    if (campo && (estado.horaEditada || !estado.horaFoto)) { utc = new Date(campo).toISOString(); origem = "informada"; }
    else if (estado.horaFoto) { utc = estado.horaFoto.utc; origem = estado.horaFoto.origem; desloc = estado.horaFoto.deslocamento_min; }
    else { utc = estado.dataAnalise; origem = "analise"; }
    if (desloc === null || desloc === undefined) desloc = -new Date(utc).getTimezoneOffset();
    var fuso = null;
    try { fuso = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { fuso = null; }
    try {
      return Meteo.coleta({ lat: c.lat, lon: c.lon, precisao_m: estado.gpsDaAnalise, data_hora_utc: utc, fuso: fuso, deslocamento_min: desloc, origem_hora: origem });
    } catch (e) { return null; }
  }

  // ----------------------------------------------------------------- local --
  function coordenadas() { return { lat: num($("lat").value), lon: num($("lon").value) }; }
  function atualizarBioma() {
    var c = coordenadas(), el = $("bioma-atual");
    if (c.lat === null || c.lon === null) { el.textContent = "Informe as coordenadas para identificar o bioma."; return; }
    var b = GeoMotor.detectarBioma(c.lat, c.lon);
    if (b.nome) el.innerHTML = "Bioma: <b>" + esc(b.nome) + "</b> (IBGE)" + (b.dentro ? "" : " · ponto a " + n1(b.distancia_km, 0) + " km do limite") +
      (estado.precisaoGPS !== null ? " · GPS ±" + n1(estado.precisaoGPS, 0) + " m" : "");
    else el.textContent = "Coordenadas fora do Brasil: a análise usará só a imagem.";
  }
  function usarGPS() {
    if (!navigator.geolocation) { mostrarErro("GPS indisponível neste aparelho."); return; }
    var bt = $("usar-gps"); bt.disabled = true; bt.textContent = "Obtendo posição…";
    navigator.geolocation.getCurrentPosition(function (p) {
      $("lat").value = p.coords.latitude.toFixed(5).replace(".", ",");
      $("lon").value = p.coords.longitude.toFixed(5).replace(".", ",");
      estado.precisaoGPS = p.coords.accuracy;
      bt.disabled = false; bt.textContent = "Usar GPS do celular"; atualizarBioma();
    }, function (e) {
      bt.disabled = false; bt.textContent = "Usar GPS do celular";
      mostrarErro(e.code === 1 ? "Permissão de localização negada." : "Não foi possível obter a posição. Tente ao ar livre.");
    }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 60000 });
  }

  function marcarRadio(container, atributo, valor) {
    container.querySelectorAll("button[role=radio]").forEach(function (x) { x.setAttribute("aria-checked", String(x.getAttribute(atributo) === valor)); });
  }
  function grupoRadio(container, atributo, aoMudar) {
    container.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[role=radio]"); if (!b) return;
      marcarRadio(container, atributo, b.getAttribute(atributo));
      aoMudar(b.getAttribute(atributo));
    });
  }
  function atualizarBotao() { $("analisar").disabled = !estado.imagem; }

  // --------------------------------------------------------------- análise --
  function analisar() {
    mostrarErro("");
    if (!estado.imagem) return;
    if (horaColetaFutura()) { mostrarErro("A data e hora da coleta está no futuro. Corrija antes de analisar."); return; }
    if (!C.pode(creditos, 1)) {
      abrirCreditos("Sem créditos. Insira a próxima chave para liberar mais " + C.CREDITOS_POR_CHAVE + " análises.");
      return;
    }
    var bt = $("analisar"); bt.disabled = true; bt.textContent = "Analisando…";
    Promise.all([esperarTF(), hashDaFoto]).then(function () { setTimeout(rodar, 30); });
    function rodar() {
      try {
        var c = coordenadas(), foto = fotoReduzida(), uso = perfilDaFoto(), ref = refBrancoEmUso();
        var op = { larg: foto.larg, alt: foto.alt, canais: foto.canais, lat: c.lat, lon: c.lon,
          umidade: estado.umidade, area: Number($("area").value) / 100,
          k: 4, ref_branco: ref, luz: ref ? estado.luz : null, perfil_cor: uso && uso.serve ? perfilResumido(uso.perfil) : null, tf: estado.tf,
          horizonte: estado.horizonte || null, profundidade_cm: num($("profundidade").value),
          argila_a: num($("argila-a").value), argila_b: num($("argila-b").value), transicao_abrupta: $("transicao-abrupta").checked,
          simulacoes: Number($("simulacoes").value) || 1000 };
        Object.keys(estado.campo).forEach(function (k) { op[k] = estado.campo[k] || null; });
        var carac = caracteristicasSeguras(foto.rgb, op);
        if (MODELO && carac) op.modelo_probs = GeoMotor.preverMLP(MODELO, carac, estado.tf);
        var res = GeoMotor.analisarPixels(foto.rgb, op);
        var sens = P.sensibilidade(foto.rgb, op, res.classes[0].codigo);
        res.calibracao = Calibracao.relatorio(res, {
          folha: estado.folha ? estado.folha.medida : null, comparacao: estado.comparacao, perfil_fora: uso && !uso.serve ? uso.motivo : null,
          sem_correcao: ref ? GeoMotor.analisarPixels(foto.rgb, Object.assign({}, op, { ref_branco: null, luz: null, perfil_cor: null, simulacoes: 0 })) : null
        });
        gastar(1);
        estado.resultado = res;
        estado.sensibilidade = sens;
        estado.cultura = res.culturas[0].nome;
        estado.dataAnalise = new Date().toISOString();
        estado.amostra = $("id-amostra").value.trim();
        estado.documento = Guardados.documento(estado, valorDe);
        estado.gpsDaAnalise = c.lat !== null && estado.precisaoGPS !== null ? estado.precisaoGPS : null;
        estado.coleta = montarColeta(c);
        iniciarMeteo();
        var extra = {};
        if (observacaoDaAnalise()) extra.observacao = observacaoDaAnalise();
        if ($("classe-ref").value) extra.classe_ref = $("classe-ref").value;
        estado.registro = P.registro(res, { amostra: estado.amostra, arquivo: estado.arquivo, sha256: estado.sha256,
          data_hora_utc: estado.dataAnalise.slice(0, 19) + "+00:00", precisao_gps_m: estado.gpsDaAnalise, extra: extra });
        // o id vem antes da tela: o levantamento do ponto e o laboratório ficam ligados a esta análise
        var pac = pacoteDe(estado.registro, "amostra", carac, estado.miniatura);
        estado.analiseId = pac.id;
        estado.formLabDe = pac.id;
        estado.lab = null;
        estado.horta = null;
        var labForm = avisarRecusadosLab();
        telaAgua.definir(null);
        renderizar();
        salvarHistorico();
        guardarResultado();
        banco.salvar(pac).then(function () { return gravarLabFormulario(pac.id, labForm); });
        banco.salvarCalibracao({ id: pac.id, tipo: "analise", criado_em: estado.dataAnalise, luz: res.entrada.luz, ponto: ref ? estado.posBranco : null, ref_branco: res.entrada.ref_branco,
          ganhos: res.entrada.ganhos, camera: estado.camera, aparelho: res.entrada.perfil_cor ? res.entrada.perfil_cor.id : null, comparacao: estado.comparacao, itens: res.calibracao });
        $("resultado").scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        mostrarErro(e.message || String(e));
      }
      bt.disabled = false; bt.textContent = "Analisar solo";
    }
  }

  /* O que o motor e o laudo usam da calibração do celular (as cores medidas ficam só no banco). */
  function perfilResumido(p) {
    var r = {};
    ["id", "nome", "modelo", "A", "b", "sigma", "erro_antes", "erro_depois", "n", "n_fotos", "deixados"].forEach(function (k) { r[k] = p[k]; });
    return r;
  }

  // ------------------------------------------------ documento da análise --
  /* A foto e os campos do formulário que são da análise mostrada (B7): escolher outra foto não muda o laudo dela. */
  function valorDe(id) { return $(id).value; }
  function campoDaAnalise(id) { return estado.documento ? estado.documento.campos[id] || "" : ""; }
  function observacaoDaAnalise() { return campoDaAnalise("obs").trim(); }
  function prntDaAnalise() { return num(campoDaAnalise("prnt")) || 80; }
  /* O laboratório das duas camadas; o valor recusado (fora da faixa ou que não é número) não entra em conta nenhuma. */
  function analiseLab() {
    var campos = { ph: "lab-ph", v_pct: "lab-v", ctc_t: "lab-t", argila: "lab-argila", m_pct: "lab-m", p: "lab-p", k: "lab-k", mo: "lab-mo", t_b: "b-t", v_b: "b-v", m_b: "b-m", ca_b: "b-ca" }, a = {};
    Object.keys(campos).forEach(function (k) {
      var coluna = FORM_LAB.concat(FORM_BAIXO).filter(function (p) { return p[0] === campos[k]; })[0][1], v = Var.valorLab(coluna, campoDaAnalise(campos[k]));
      a[k] = v.motivo ? null : v.valor;
    });
    return a;
  }
  /* O formulário é da análise mostrada até a pessoa escolher outra foto. */
  function atualizarDocumento() {
    if (!estado.resultado || !estado.formLabDe) return false;
    estado.documento = Guardados.atualizar(estado.documento, valorDe);
    return true;
  }
  /* B5: a análise inteira fica no aparelho, para reabrir e emitir o laudo depois. */
  function guardarResultado() {
    var r = Guardados.registro(estado, { salvo_em: new Date().toISOString(), app_versao: A.versao });
    return r ? banco.salvarResultado(r) : Promise.resolve(false);
  }
  /* B6: a análise volta à tela como ficou, sem gastar crédito. */
  function abrirAnalise(id) {
    return banco.lerResultado(id).then(function (r) {
      var motivo = Guardados.impedimento(r, GeoMotor.VERSAO_MOTOR);
      if (motivo) { alert(motivo); return; }
      if (!estado.formLabDe && temValorLab() && !confirm("Os campos de laboratório digitados para a foto nova serão trocados pelos desta análise. Abrir mesmo assim?")) return;
      return Promise.all([banco.lerMeteo(r.estado.dataAnalise), banco.lerLaboratorio(id), banco.lerAgua(id)]).then(function (x) {
        Guardados.ESTADO.forEach(function (k) { estado[k] = r.estado[k]; });
        Guardados.FORMULARIO.forEach(function (c) { $(c).value = campoDaAnalise(c); });
        avisoLab("");
        estado.formLabDe = id;
        estado.lab = x[1];
        estado.meteo = { id: estado.dataAnalise, hist: x[0] ? x[0].hist : lerMeteo()[estado.dataAnalise] || null, agora: null, modo: "coleta", situacao: null, motivos: null };
        telaAgua.definir(x[2]);
        $("historico").close();
        renderizar();
        $("resultado").scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
  }

  // ------------------------------------------- laboratório da amostra (1.6.0) --
  /* Campo do formulário → coluna de laboratório (docs/BANCO_E_ESTATISTICA_NO_APP.md, seção 4). */
  var FORM_LAB = [["lab-ph", "lab_ph"], ["lab-v", "lab_v"], ["lab-t", "lab_ctc"], ["lab-argila", "lab_argila"], ["lab-m", "lab_m"],
    ["lab-mo", "lab_mo"], ["lab-p", "lab_p"], ["lab-k", "lab_k"], ["lab-prod", "produtividade"]];
  /* Camada de baixo: fica com a análise, mas fora da estatística; os limites são os da mesma medida na de cima. */
  var FORM_BAIXO = [["b-t", "lab_ctc", "CTC (T)"], ["b-v", "lab_v", "V%"], ["b-m", "lab_m", "m%"], ["b-ca", "lab_ctc", "Cálcio"]];
  /* Valor como foi informado: até 2 casas, sem zeros acrescentados (5,4 e não 5,40). */
  function numLab(v) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }
  function infoLab(campo) { return Var.LABORATORIO.filter(function (x) { return x.campo === campo; })[0] || { rotulo: campo, unidade: "" }; }
  function textoLab(valores) {
    return Var.CAMPOS_LAB.filter(function (k) { return typeof valores[k] === "number"; }).map(function (k) {
      var x = infoLab(k);
      return x.rotulo + " " + numLab(valores[k]) + (x.unidade === "%" ? "%" : x.unidade ? " " + x.unidade : "");
    }).join("; ");
  }
  /* Valores do formulário: os aceitos e os recusados (com o motivo). Campo vazio não entra. */
  function lerFormLab() {
    var valores = {}, recusados = [];
    FORM_LAB.forEach(function (p) {
      var bruto = $(p[0]).value, v = Var.valorLab(p[1], bruto);
      if (v.motivo) recusados.push(infoLab(p[1]).rotulo + " “" + String(bruto).trim() + "”: " + v.motivo);
      else if (v.valor !== null) valores[p[1]] = v.valor;
    });
    FORM_BAIXO.forEach(function (p) {
      var bruto = $(p[0]).value, v = Var.valorLab(p[1], bruto);
      if (v.motivo) recusados.push(p[2] + " da camada de baixo “" + String(bruto).trim() + "”: " + v.motivo);
    });
    return { valores: valores, recusados: recusados };
  }
  function temValorLab() { return FORM_LAB.concat(FORM_BAIXO).some(function (p) { return String($(p[0]).value || "").trim() !== ""; }); }
  function avisoLab(texto) { var e = $("lab-aviso"); e.textContent = texto || ""; e.hidden = !texto; }
  /* O aviso dos valores recusados aparece ao sair do campo e antes de o resultado ser desenhado: surgir depois
   * empurraria o resultado para baixo, já com a tela rolada até ele. */
  function avisarRecusadosLab(f) {
    f = f || lerFormLab();
    avisoLab(f.recusados.length ? "Valor recusado, fora das contas e do banco: " + f.recusados.join("; ") + "." : "");
    return f;
  }
  /* O formulário representa o registro inteiro da análise mostrada: campo apagado sai, e a versão anterior vai para o histórico.
   * Na análise, id e valores são os do momento em que ela foi feita (a gravação termina depois). */
  function gravarLabFormulario(idAnalise, lido) {
    var id = idAnalise || estado.formLabDe;
    if (!id) return Promise.resolve(null);
    var f = lido || avisarRecusadosLab();
    return banco.lerLaboratorio(id).then(function (ant) {
      var novo = Var.mesclarLaboratorio(ant, f.valores, { id: id, amostra: estado.amostra || null, origem: "formulario", arquivo: null,
        salvo_em: new Date().toISOString(), app_versao: A.versao, substituir: true });
      if (!novo || novo === ant) return ant;
      return banco.salvarLaboratorio(novo).then(function () { return novo; });
    }).then(function (r) {
      if (estado.analiseId === id) { estado.lab = r; atualizarLabResultado(); }
      return r;
    });
  }
  function atualizarLabResultado() {
    var el = $("lab-gravado");
    if (!el) return;
    var v = estado.lab && estado.lab.valores ? estado.lab.valores : {}, t = textoLab(v);
    el.hidden = !t;
    el.innerHTML = t ? "<b>Laboratório gravado com esta análise:</b> " + esc(t) + ". Para corrigir, mude o formulário “Tenho análise de laboratório”: " +
      "a versão anterior fica no histórico do banco." : "";
  }

  function amostraCor(rotulo, m) {
    return '<div class="cor"><div class="amostra" style="background:' + rgbCss(m.rgb) + '"></div><b>' +
      esc(GeoMotor.formatarMunsell(m.notacao)) + "</b>" + esc(rotulo) + "</div>";
  }

  function blocoIncerteza(r, ix) {
    var inc = r.incerteza;
    if (!inc) return "";
    var mu = inc.munsell_umida, instavel = inc.estabilidade < 0.6, ic = ix.ic95_estabilidade;
    return '<div class="incerteza"><div class="classe-topo"><span>Estabilidade da classe</span><span>' + pct(inc.estabilidade) + "</span></div>" +
      '<div class="trilho' + (instavel ? " instavel" : "") + '"><span style="width:' + Math.max(2, 100 * inc.estabilidade) + '%"></span></div>' +
      '<p class="dica">Em ' + n1(inc.n, 0) + " simulações do erro de cor da câmera, a classe ficou em 1º lugar em " + pct(inc.estabilidade) +
      " delas (IC 95%: " + pct(ic[0]) + "–" + pct(ic[1]) + "). Isso mede só o efeito da cor: classes diferentes podem ter a mesma cor. Probabilidade entre " +
      pct(inc.prob_intervalo[0]) + " e " + pct(inc.prob_intervalo[1]) + "; cor úmida: valor " + n1(mu.v[0]) + "–" + n1(mu.v[1]) + ", croma " + n1(mu.c[0]) + "–" + n1(mu.c[1]) + " (90%).</p></div>";
  }
  /* Autor-data das fontes de cada calibração, como no laudo. */
  function citar(ids) { var c = new R.Citador(A, estado.dataAnalise); return c.c.apply(c, ids).slice(1, -1); }
  function blocoCalibracoes(r) {
    return '<section class="cartao" id="sec-calibracao"><h2>Cor do celular</h2>' +
      '<p class="sub">Cada celular e cada luz mudam a cor do solo. Aqui está cada correção feita nesta foto, com a conta e a contraprova.</p>' + Telas.calibracoes(r, citar) + "</section>";
  }

  var linhasTabela = Telas.linhasTabela;

  function blocoIndices(r, ix) {
    var h = '<section class="cartao" id="sec-indices"><h2>Índices estatísticos</h2>';
    if (!ix.n_simulacoes) return h + '<p class="dica">Simulação do erro de cor desligada nesta análise.</p></section>';
    h += linhasTabela([
      ["Estabilidade (IC 95% de Wilson)", pct(ix.estabilidade, 1) + " (" + pct(ix.ic95_estabilidade[0], 1) + "–" + pct(ix.ic95_estabilidade[1], 1) + ")"],
      ["Probabilidade da 1ª classe (faixa de 90%)", pct(ix.prob_intervalo[0]) + "–" + pct(ix.prob_intervalo[1])],
      ["Margem entre 1ª e 2ª classe", n1(100 * ix.margem, 1) + " pontos"],
      ["Entropia normalizada", n1(ix.entropia, 3) + " (0 = certeza; 1 = indefinido)"],
      ["Número efetivo de classes", n1(ix.classes_efetivas, 2)],
      ["ΔE2000 cor medida × ficha Munsell", n1(ix.delta_e2000_ficha, 2) + (ix.delta_e2000_ficha < 3 ? " (muito boa)" : ix.delta_e2000_ficha < 6 ? " (boa)" : " (fraca)")],
      ["Pixels de solo aproveitados", pct(ix.pixels_validos)],
      ["Cor dominante", pct(ix.prop_dominante) + " da área · " + ix.n_cores + " cores"],
      ["Simulações do erro de cor", n1(ix.n_simulacoes, 0) + ", com semente " + ix.semente + " e erro de " + n1(ix.sigma_lab, 1) + " por canal CIELAB"]
    ]);
    h += '<h3>Classe vencedora nas simulações</h3><div class="classes">' + ix.frequencia.slice(0, 5).map(function (f) {
      return '<div class="classe"><div class="classe-topo"><span>' + esc(f.nome) + " (" + esc(f.codigo) + ")</span><span>" + pct(f.freq, 1) + "</span></div>" +
        '<div class="trilho"><span style="width:' + Math.max(1, 100 * f.freq) + '%"></span></div></div>';
    }).join("") + "</div>";
    return h + '<p class="dica">Semente fixa: a mesma foto com os mesmos dados dá sempre o mesmo resultado.</p></section>';
  }

  function blocoSensibilidade(s, top) {
    if (!s) return "";
    return '<section class="cartao" id="sec-sensibilidade"><h2>Sensibilidade da classificação</h2>' +
      '<p class="sub">A classificação foi refeita mudando uma entrada por vez. ' + esc(top.codigo) + " se manteve em <b>" + pct(s.concordancia) + "</b> dos cenários.</p>" +
      '<div class="rolagem"><table class="tabela grade-tabela"><thead><tr><th>Cenário</th><th>Classe</th><th>Prob.</th><th>Igual?</th></tr></thead><tbody>' +
      s.cenarios.map(function (c) {
        return "<tr><td>" + esc(c.cenario) + "</td><td>" + esc(c.nome) + " (" + esc(c.codigo) + ")</td><td>" + pct(c.prob) +
          '</td><td class="' + (c.igual ? "sim" : "nao") + '">' + (c.igual ? "sim" : "não") + "</td></tr>";
      }).join("") + "</tbody></table></div></section>";
  }

  function blocoMapa(r) {
    var e = r.entrada, h = '<section class="cartao" id="sec-mapa"><h2>Mapa de localização</h2>';
    if (e.lat === null || e.lon === null) return h + '<p class="dica">Sem coordenadas: informe latitude e longitude ou use o GPS para situar a amostra no mapa dos biomas.</p></section>';
    return h + Mapa.svg([{ lat: e.lat, lon: e.lon, cor: "#b3261e", rotulo: estado.amostra || "Amostra" }]) +
      '<p class="dica">Ponto em ' + n1(e.lat, 5) + ", " + n1(e.lon, 5) + (r.bioma.nome ? " · bioma " + esc(r.bioma.nome) : "") + " (biomas do IBGE, 1:5.000.000).</p></section>";
  }

  function blocoConjunto(r) {
    var c = r.conjunto, h = "";
    if (c) h += '<div class="conjunto' + (c.abster ? " abster" : "") + '"><p class="sub"><b>Conjunto de predição' + (c.abster ? " · abstenção" : "") +
      "</b></p><p>" + esc(c.texto) + "</p></div>";
    if (r.perfil) h += '<p class="dica"><b>Perfil:</b> ' + esc(r.perfil.texto) + "</p>";
    return h;
  }

  function blocoONR(r) {
    var e = r.entrada, h = '<section class="cartao" id="cartao-onr"><h2>Mapa do Registro de Imóveis (ONR)</h2>';
    if (e.lat === null || e.lon === null) return h + '<p class="dica">Sem coordenadas não há como conferir o ponto no mapa do ONR.</p></section>';
    var co = R.coordenadasONR(e.lat, e.lon);
    return h + '<p class="sub">Antes de cavar, recomendar corretivo ou usar o laudo para crédito, confira o ponto no mapa público do ONR ' +
      "(busca por Latitude e Longitude): <b>" + esc(co.decimal) + "</b> · " + esc(co.gms) + "</p>" +
      '<div class="acoes"><button class="botao" id="abrir-onr">Copiar coordenadas e abrir o mapa do ONR</button></div>' +
      '<details class="lab"><summary>O que conferir em cada camada</summary><div class="rolagem"><table class="tabela grade-tabela camadas"><thead><tr>' +
      "<th>Camada (fonte)</th><th>O que conferir</th><th>Por que importa</th></tr></thead><tbody>" +
      R.CAMADAS_ONR.map(function (c) {
        return "<tr><td><b>" + esc(c[0]) + '</b></td><td data-rotulo="Conferir">' + esc(c[1]) + '</td><td data-rotulo="Por que importa">' + esc(c[2]) + "</td></tr>";
      }).join("") +
      '</tbody></table></div><p class="dica">O ONR não responde pelas camadas de terceiros: confirme na fonte. A consulta não substitui a certidão de matrícula.</p></details>' +
      '<h3>Levantamento automático das camadas (internet)</h3>' +
      '<label class="interruptor"><input type="checkbox" id="territorio-auto"' + (territorioAuto() ? " checked" : "") + "> Consultar sozinho quando houver internet</label>" +
      '<p class="dica">Só as coordenadas e a data da coleta saem do aparelho, para serviços públicos (ANM, SICAR, IBAMA, IBGE, ISRIC, ANA, NOAA, NASA e AWS). ' +
      "O resultado e os mapas de solos, geologia, relevo, declive, drenagem, anomalia magnética e vegetação entram no laudo e no banco do aparelho. " +
      "O polígono do imóvel e a divisão por uso saem do mesmo levantamento, no cartão seguinte.</p>" +
      '<div id="territorio">' + htmlTerritorio() + "</div></section>";
  }

  // ------------------------------------------- levantamento do território --
  var CHAVE_AUTO = "geomaker_territorio_auto";
  function territorioAuto() { return lerJSON(CHAVE_AUTO, true) !== false; }
  function chavePonto(e) { return e.lat.toFixed(6) + "," + e.lon.toFixed(6); }
  /* Dia "AAAA-MM-DD" de um instante UTC no fuso dado (minutos a leste de Greenwich) ou no do aparelho. */
  function diaLocal(iso, deslocamentoMin) {
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return String(iso || "").slice(0, 10);
    if (typeof deslocamentoMin === "number" && isFinite(deslocamentoMin)) return new Date(t + deslocamentoMin * 60e3).toISOString().slice(0, 10);
    var d = new Date(t);
    return d.getFullYear() + "-" + z2(d.getMonth() + 1) + "-" + z2(d.getDate());
  }
  /* Data de referência das geociências: o dia da coleta (com a origem da hora); sem coleta, o da análise. */
  function referenciaGeo() {
    var c = estado.coleta;
    if (c && c.data_hora_utc) return { data: diaLocal(c.data_hora_utc, c.deslocamento_min), origem: c.origem_hora || "analise" };
    return { data: diaLocal(estado.dataAnalise), origem: "analise" };
  }
  /* O levantamento vale para o ponto e, por causa da janela do MODIS e do IGRF, para a data de referência. */
  function chaveLevantamento(e) { return chavePonto(e) + "|" + referenciaGeo().data; }
  function territorioAtual() {
    var r = estado.resultado, t = estado.territorio;
    if (!r || r.entrada.lat === null || r.entrada.lon === null || !t || t.chave !== chaveLevantamento(r.entrada)) return null;
    return t;
  }

  function decodificarImagem(blob) {
    var abrir = window.createImageBitmap ? createImageBitmap(blob) : new Promise(function (ok, falha) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); ok(img); };
      img.onerror = function () { URL.revokeObjectURL(url); falha(new Error("imagem inválida")); };
      img.src = url;
    });
    return abrir.then(function (bmp) {
      var cv = document.createElement("canvas");
      cv.width = bmp.width; cv.height = bmp.height;
      var cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      return { largura: cv.width, altura: cv.height, pixels: cx.getImageData(0, 0, cv.width, cv.height).data };
    });
  }

  /* Imagem RGBA → JPEG (bytes para o PDF e data URL para a tela), com recorte, escala e marcador do ponto. */
  function jpegDe(img, op) {
    op = op || {};
    var r = op.recorte || { x: 0, y: 0, largura: img.largura, altura: img.altura };
    var src = document.createElement("canvas");
    src.width = img.largura; src.height = img.altura;
    src.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(img.pixels), img.largura, img.altura), 0, 0);
    var esc = op.lado ? op.lado / Math.max(r.largura, r.altura) : 1, cv = document.createElement("canvas");
    cv.width = Math.max(1, Math.round(r.largura * esc)); cv.height = Math.max(1, Math.round(r.altura * esc));
    var cx = cv.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
    cx.imageSmoothingEnabled = op.suave !== false;
    cx.drawImage(src, r.x, r.y, r.largura, r.altura, 0, 0, cv.width, cv.height);
    if (op.marcador === "circulo") {
      var c = [cv.width / 2, cv.height / 2], raio = Math.max(6, cv.width / 70);
      cx.lineWidth = 4; cx.strokeStyle = "#fff"; cx.beginPath(); cx.arc(c[0], c[1], raio, 0, 2 * Math.PI); cx.stroke();
      cx.lineWidth = 2; cx.strokeStyle = "#c80000"; cx.beginPath(); cx.arc(c[0], c[1], raio, 0, 2 * Math.PI); cx.stroke();
    }
    var url = cv.toDataURL("image/jpeg", 0.85);
    return { jpeg: deBase64(url.slice(url.indexOf(",") + 1)), largura: cv.width, altura: cv.height, url: url };
  }

  function prepararImagens(m) {
    var out = {};
    Object.keys(m.imagens).forEach(function (k) {
      var im = m.imagens[k];
      try {
        var terreno = k === "topografia" || k === "declive";
        var mapa = jpegDe(im.mapa, { lado: terreno ? 480 : 0, suave: k !== "declive", marcador: im.marcador });
        var leg = im.legenda ? jpegDe(im.legenda.origem, { recorte: im.legenda }) : null;
        out[k] = { titulo: im.titulo, fonte: im.fonte, jpeg: mapa.jpeg, largura: mapa.largura, altura: mapa.altura, url: mapa.url,
          legenda: leg ? { jpeg: leg.jpeg, largura: leg.largura, altura: leg.altura, url: leg.url } : null };
        if (im.largura_m) out[k].largura_m = im.largura_m;
        if (im.nota) out[k].nota = im.nota;
      } catch (e) { /* imagem que o navegador não converte fica de fora */ }
    });
    return out;
  }

  /* Trechos da BHO sobre o mapa topográfico (os pixels antes do JPEG), quando a bacia respondeu com trechos. */
  function mapaDrenagem(t) {
    var b = t.geo && t.geo.bacia;
    if (!t.topoBruto || !b || b.situacao !== "ok" || !b.trechos_ok || !(b.trechos || []).length) return null;
    try {
      var px = Geo.imagemDrenagem(t.topoBruto.pixels, Territorio.tilesTerreno(t.lat, t.lon), b);
      var j = jpegDe({ largura: t.topoBruto.largura, altura: t.topoBruto.altura, pixels: px }, { lado: 480 });
      return { titulo: "Mapa de drenagem", fonte: "ANA, Base Hidrográfica Ottocodificada 2017 (BHO 5k), sobre o relevo do Terrain Tiles",
        jpeg: j.jpeg, largura: j.largura, altura: j.altura, url: j.url, legenda: null, consulta_em: b.consulta_em || null };
    } catch (e) { return null; }
  }
  /* Grava no banco os dois levantamentos do ponto (seção 5 da especificação). Fonte que não respondeu nada não é gravada:
   * a análise continua pendente e "Completar levantamentos" tenta de novo. */
  function respondeu(lev) { return !!lev && lev.resultados.some(function (x) { return x.id !== "campo" && x.situacao !== "falhou"; }); }
  function emConsulta(t) { return !!t && (t.situacao === "consultando" || t.situacao === "mapas"); }
  function gravarLevantamentos(t) {
    var regs = [];
    if (respondeu(t.lev) || t.terreno) {
      regs.push({ id: "territorio|" + t.ponto + "|" + t.lev.quando, tipo: "territorio", ponto: t.ponto, lat: t.lat, lon: t.lon,
        analises: t.analises.slice(), data_referencia: null, origem_data: null, consultado_em: t.lev.quando, app_versao: A.versao,
        resultado: Object.assign({}, t.lev, { terreno: t.terreno || null, imovel: t.imovel || null }) });
    }
    if (respondeu(t.geo)) {
      regs.push({ id: "geociencias|" + t.ponto + "|" + t.ref.data + "|" + t.geo.quando, tipo: "geociencias", ponto: t.ponto, lat: t.lat, lon: t.lon,
        analises: t.analises.slice(), data_referencia: t.ref.data, origem_data: t.ref.origem, consultado_em: t.geo.quando,
        app_versao: A.versao, resultado: t.geo });
    }
    // o id sai da consulta: gravar de novo só acrescenta análises à lista do registro que já existe
    return Promise.all(regs.map(function (x) {
      return banco.lerLevantamento(x.id).then(function (ant) {
        if (!ant) return banco.salvarLevantamento(x);
        return banco.salvarLevantamento(Object.assign({}, ant, { analises: unir(ant.analises, x.analises) }));
      });
    }));
  }
  function unir(a, b) { return a.concat(b.filter(function (x) { return a.indexOf(x) < 0; })); }
  /* Análise nova no mesmo ponto e na mesma data: entra na lista do levantamento que já existe. */
  function vincularAnalise(t, id) {
    if (!id || t.analises.indexOf(id) >= 0) return;
    t.analises.push(id);
    if (t.situacao === "pronto") gravarLevantamentos(t);
  }
  /* M1 e M8: os mapas ficam no aparelho; se a gravação falhar, a pessoa sabe antes de fechar o app. */
  function guardarMapas(t) {
    return banco.salvarMapas(Territorio.registroMapas(t, { sha256: P.sha256, salvo_em: new Date().toISOString(), app_versao: A.versao })).then(function (gravou) {
      t.guardado = gravou;
      atualizarTerritorio();
    });
  }
  /* M2 e M3: o que fazer com o levantamento do ponto da análise mostrada. nova: análise que acabou de entrar na tela, que merece
   * outra tentativa se a anterior falhou. Termina com o levantamento escolhido (ou em andamento) em estado.territorio. */
  function decidirMapas(nova) {
    var r = estado.resultado, e = r.entrada, tem = e.lat !== null && e.lon !== null, atual = territorioAtual();
    if (nova && atual && atual.situacao === "falhou") atual = null;
    var procurar = tem && !(atual && (emConsulta(atual) || atual.situacao === "pronto"));
    return (procurar ? banco.lerMapas(chaveLevantamento(e)) : Promise.resolve(null)).then(function (salvo) {
      if (estado.resultado !== r) return;  // outra análise entrou na tela durante a leitura
      var passo = Territorio.proximoPassoMapas({ atual: atual, salvo: salvo, online: navigator.onLine !== false, coordenadas: tem, automatico: territorioAuto() });
      if (passo === "restaurar") atual = estado.territorio = Territorio.restaurarMapas(salvo, { base64: paraBase64 });
      if (passo === "restaurar" || passo === "usar" || passo === "aguardar") { vincularAnalise(atual, estado.analiseId); atualizarTerritorio(); }
      if (passo === "levantar" || passo === "sem_internet") levantarTerritorio(false);
    });
  }

  /* O polígono do imóvel, a divisão por uso e as glebas, com as camadas, o relevo e a drenagem desta consulta (docs/IMOVEL_USO_ESPEC.md,
   * A1). Se a conta falhar, o levantamento continua e o motivo aparece no cartão e no laudo. */
  function dividirArea(t, anterior) {
    var m = t.lev ? t.lev.municipio : null, seco = m && /^\d{7}$/.test(m.ibge || "") ? Agro.contextoMunicipio(m.ibge, D.bases_agro).semiarido : null, z;
    try { z = Imovel.analisar(t, { semiarido: seco }, D.imovel); } catch (e) { z = { situacao: "falhou", motivo: e.message }; }
    return Imovel.preferir(z, anterior ? anterior.imovel : null, D.imovel);
  }

  /* Território (camadas, relevo e mapas) e geociências (bacia, magnetismo, campo e índices espectrais) do ponto, juntos.
   * Só as coordenadas e a data de referência saem do aparelho. Consulta nova não apaga o que a anterior trouxe (M7 e M9). */
  function levantarTerritorio(manual) {
    var r = estado.resultado;
    if (!r || r.entrada.lat === null || r.entrada.lon === null) return;
    var e = r.entrada, ref = referenciaGeo(), chave = chaveLevantamento(e), t = territorioAtual();
    if (t && (emConsulta(t) || (t.situacao === "pronto" && !manual))) {
      vincularAnalise(t, estado.analiseId);
      atualizarTerritorio();
      return;
    }
    var anterior = t && t.situacao === "pronto" ? t : null;
    if (navigator.onLine === false) {
      if (anterior) anterior.aviso = "sem_internet";
      else estado.territorio = { chave: chave, situacao: "sem_internet", analises: [] };
      atualizarTerritorio();
      return;
    }
    var atual = { chave: chave, ponto: chavePonto(e), lat: e.lat, lon: e.lon, ref: ref, situacao: "consultando", inicio: Date.now(),
      analises: unir(anterior ? anterior.analises : [], estado.analiseId ? [estado.analiseId] : []), imagens: {} };
    function falhou(err) {
      if (anterior) { anterior.aviso = "falhou"; estado.territorio = anterior; }
      else { atual.situacao = "falhou"; atual.erro = err && err.message; }
      atualizarTerritorio();
    }
    estado.territorio = atual;
    atualizarTerritorio();
    function vale() { return estado.territorio === atual; }  // o ponto pode mudar no meio da consulta
    // as camadas aparecem assim que chegam; os mapas (mais pesados) vêm depois
    var camadas = Territorio.levantar(e.lat, e.lon).then(function (lev) {
      if (!vale()) return;
      atual.lev = respondeu(lev) ? Territorio.completarCamadas(lev, anterior && anterior.lev) : lev;
      if (atual.situacao === "consultando") { atual.situacao = "mapas"; atualizarTerritorio(); }
    });
    var mapas = Territorio.mapas(e.lat, e.lon, { decodificar: decodificarImagem }).then(function (m) {
      if (!vale()) return;
      atual.terreno = m.terreno;
      atual.topoBruto = m.imagens.topografia ? m.imagens.topografia.mapa : null;
      atual.grade = m.grade || null;
      Object.assign(atual.imagens, prepararImagens(m));
    });
    var geo = Geo.levantar(e.lat, e.lon, { data: ref.data }).then(function (g) {
      if (!vale()) return;
      atual.geo = respondeu(g) ? Geo.completar(g, anterior && anterior.geo) : g;
      if (atual.situacao === "mapas") atualizarTerritorio();
    });
    var geoMapas = Geo.mapas(e.lat, e.lon, { decodificar: decodificarImagem }).then(function (m) {
      if (vale()) Object.assign(atual.imagens, prepararImagens(m));
    });
    atual.promessa = Promise.all([camadas, mapas, geo, geoMapas]).then(function () {
      if (!vale()) return;
      if (anterior && !atual.terreno) atual.terreno = anterior.terreno;  // o relevo não muda de uma consulta para a outra
      // o IGRF sai com a altitude do relevo do ponto; a drenagem vai sobre o mapa topográfico
      if (atual.geo && atual.terreno) atual.geo = Geo.comAltitude(atual.geo, atual.terreno.altitude_m);
      var dren = mapaDrenagem(atual);
      if (dren) atual.imagens.drenagem = dren;
      atual.topoBruto = null;
      if (!respondeu(atual.lev) && !Object.keys(atual.imagens).length && !respondeu(atual.geo)) { falhou(null); return; }
      if (anterior) {
        atual.imagens = Territorio.completarMapas(atual, anterior);
        if (!respondeu(atual.geo)) atual.geo = anterior.geo;
        if (!respondeu(atual.lev)) atual.lev = anterior.lev;
      }
      atual.imovel = dividirArea(atual, anterior);
      atual.grade = null;  // as altitudes só servem à divisão: não vão para o banco
      atual.situacao = "pronto";
      gravarLevantamentos(atual);
      guardarMapas(atual);
      atualizarTerritorio();
    }).catch(function (err) { if (vale()) falhou(err); });
  }

  /* "Completar levantamentos" da aba Estatística (seção 5): ponto por ponto, nas análises com coordenadas e sem levantamento,
   * só as camadas que viram variáveis e o relevo (sem mapas) e as geociências (sem mapas). Os pontos do território vêm antes:
   * o IGRF das geociências usa a altitude do relevo do ponto. O que já foi gravado fica quando a pessoa para. */
  function completarLevantamentos(progresso, parar) {
    return banco.tudo().then(function (b) {
      var p = Var.pendentes(b, function (iso) { return diaLocal(iso); }), altitudes = {}, feitos = 0, falhas = 0, i = 0;
      b.levantamentos.forEach(function (l) {
        var ter = l.tipo === "territorio" && l.resultado ? l.resultado.terreno : null;
        if (ter && typeof ter.altitude_m === "number") altitudes[l.ponto] = ter.altitude_m;
      });
      var tarefas = p.territorio.map(function (x) { return { tipo: "territorio", item: x }; })
        .concat(p.geociencias.map(function (x) { return { tipo: "geociencias", item: x }; }));
      function territorio(x) {
        return Promise.all([Territorio.levantar(x.lat, x.lon, { fontes: Territorio.FONTES_VARIAVEIS }),
          Territorio.relevo(x.lat, x.lon, { decodificar: decodificarImagem })]).then(function (r) {
          var lev = r[0], ter = r[1];
          if (!respondeu(lev) && !ter) return false;
          if (ter) altitudes[x.ponto] = ter.altitude_m;
          return banco.salvarLevantamento({ id: "territorio|" + x.ponto + "|" + lev.quando, tipo: "territorio", ponto: x.ponto, lat: x.lat, lon: x.lon,
            analises: x.analises.slice(), data_referencia: null, origem_data: null, consultado_em: lev.quando, app_versao: A.versao,
            resultado: Object.assign({}, lev, { terreno: ter || null }) }).then(function () { return true; });
        });
      }
      function geociencias(x) {
        return Geo.levantar(x.lat, x.lon, { data: x.data }).then(function (g) {
          if (!respondeu(g)) return false;
          var geo = typeof altitudes[x.ponto] === "number" ? Geo.comAltitude(g, altitudes[x.ponto]) : g;
          return banco.salvarLevantamento({ id: "geociencias|" + x.ponto + "|" + x.data + "|" + geo.quando, tipo: "geociencias", ponto: x.ponto,
            lat: x.lat, lon: x.lon, analises: x.analises.slice(), data_referencia: x.data, origem_data: x.origem_data, consultado_em: geo.quando,
            app_versao: A.versao, resultado: geo }).then(function () { return true; });
        });
      }
      function proxima() {
        if (i >= tarefas.length || parar()) {
          return { total: tarefas.length, feitos: feitos, falhas: falhas, parado: i < tarefas.length, sem_coordenadas: p.sem_coordenadas };
        }
        var t = tarefas[i];
        progresso(i, tarefas.length, t);
        i++;
        return (t.tipo === "territorio" ? territorio(t.item) : geociencias(t.item))
          .then(function (ok) { if (ok) feitos++; else falhas++; }, function () { falhas++; })
          .then(proxima);
      }
      return proxima();
    });
  }

  /* O município, o mapa de solos e o relevo do levantamento também entram no cartão da água; o polígono e a divisão, no do imóvel. */
  function atualizarTerritorio() {
    var el = $("territorio");
    if (el) el.innerHTML = htmlTerritorio();
    telaImovel.atualizar();
    telaAgua.atualizar();
  }
  function dataHora(iso) { return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); }
  /* O mapa ou a camada que a última consulta não trouxe diz de que consulta é (M7 e M9). */
  function daConsulta(x) { return x.consulta_em ? " (consulta de " + esc(dataHora(x.consulta_em)) + ")" : ""; }
  /* Onde estão os mapas e o que houve com a última consulta (M2, M7 e M8). */
  function avisosTerritorio(t) {
    var h = "";
    if (t.aviso) {
      h += '<p class="alerta">' + (t.aviso === "sem_internet" ? "Sem internet agora." : "Nenhum serviço respondeu agora.") +
        " Continuam aqui as camadas e os mapas da consulta anterior.</p>";
    }
    if (t.guardado === false) h += '<p class="alerta">Os mapas não couberam na memória deste aparelho. Emita o laudo antes de fechar o aplicativo.</p>';
    else if (t.origem === "salvo") h += '<p class="dica">Mapas salvos em ' + esc(dataHora(t.salvo_em)) + " (consulta anterior). O laudo sai com eles mesmo sem internet.</p>";
    else if (t.guardado) h += '<p class="dica">Os mapas ficaram guardados neste aparelho: o laudo sai com eles mesmo sem internet.</p>';
    return h;
  }

  function htmlTerritorio() {
    var r = estado.resultado, t = territorioAtual();
    if (!r || r.entrada.lat === null || r.entrada.lon === null) return "";
    var botao = '<div class="acoes"><button class="botao" id="territorio-levantar">' + (t && t.situacao === "pronto" ? "Consultar de novo" : "Levantar agora") + "</button></div>";
    if (!t) return '<p class="dica">Levantamento ainda não feito.</p>' + botao;
    if (t.situacao === "consultando") {
      return '<p class="sub" role="status">Consultando ' + Territorio.fontes().length + " camadas, a bacia hidrográfica, o campo magnético e os índices " +
        "espectrais, e montando os mapas…</p>";
    }
    if (t.situacao === "sem_internet") {
      return '<p class="alerta">Sem internet agora. ' + (territorioAuto() ? "O levantamento começa sozinho quando o sinal voltar" : "Toque no botão quando houver sinal") +
        "; se você emitir o laudo antes, ele sai sem os mapas.</p>" + botao;
    }
    if (t.situacao === "falhou") return '<p class="alerta">Nenhum serviço respondeu' + (t.erro ? " (" + esc(t.erro) + ")" : "") + ". Confira no mapa do ONR.</p>" + botao;
    var lev = t.lev, ims = t.imagens || {}, top = r.classes[0], cruz = Territorio.cruzarPedologia(lev.pedologia, top.codigo);
    var h = t.situacao === "mapas" ? '<p class="sub" role="status">Camadas prontas; montando os mapas de solos, geologia, relevo, drenagem, vegetação e ' +
      "anomalia magnética" + (t.geo ? "" : " e consultando as geociências") + "…</p>" : "";
    h += avisosTerritorio(t);
    h += '<p class="sub"><b>' + esc(Territorio.resumo(lev)) + "</b>" + (lev.municipio ? " · " + esc(lev.municipio.nome + " – " + lev.municipio.uf) : "") + "</p>";
    h += '<div class="rolagem"><table class="tabela grade-tabela"><thead><tr><th>Camada</th><th>Resultado</th></tr></thead><tbody>' +
      lev.resultados.concat(t.geo ? t.geo.resultados : []).map(function (x) {
        var cls = x.situacao === "falhou" ? ' class="camada-falhou"' : x.alerta ? ' class="camada-alerta"' : "";
        return "<tr" + cls + "><td><b>" + esc(x.camada) + "</b></td><td>" + esc(x.texto) + daConsulta(x) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    if (cruz) h += '<p class="dica"><b>Solos:</b> ' + esc(cruz.texto) + "</p>";
    if (t.terreno) h += '<p class="dica"><b>Relevo:</b> ' + esc(t.terreno.texto) + "</p>";
    if (lev.biomassa) h += '<p class="dica"><b>Vegetação e biomassa:</b> ' + esc(lev.biomassa.texto) + "</p>";
    var ordem = Territorio.ORDEM_MAPAS.filter(function (k) { return ims[k]; });
    if (ordem.length) {
      h += '<div class="mapas-territorio">' + ordem.map(function (k) {
        var im = ims[k];
        return '<figure><img src="' + im.url + '" alt="' + esc(im.titulo) + ' em torno do ponto"><figcaption>' + esc(im.titulo) + daConsulta(im) + "</figcaption>" +
          (im.legenda ? '<img class="legenda" src="' + im.legenda.url + '" alt="Legenda do ' + esc(im.titulo.toLowerCase()) + '">' : "") + "</figure>";
      }).join("") + "</div>";
    }
    if (t.geo) {
      h += '<p class="dica"><b>Geociências:</b> índices espectrais de ' + esc(t.ref.data.split("-").reverse().join("/")) +
        " (fim da janela de 150 dias; origem da data: " + esc(ROT_ORIGEM_HORA[t.ref.origem] || t.ref.origem) + "). " +
        "Bacia, magnetismo e índices entram no laudo e na tabela de variáveis da aba Estatística.</p>";
    }
    return h + '<p class="dica">Consulta de ' + esc(new Date(lev.quando).toLocaleString("pt-BR")) + ". Serviços oficiais podem estar desatualizados: " +
      "o levantamento orienta a vistoria e não substitui a certidão nem o mapa do ONR.</p>" + (t.situacao === "pronto" ? botao : "");
  }

  // ------------------------------------------ condições meteorológicas --
  /* estado.meteo: { id (hora da análise), hist (GeoMeteo.historico + emitidos), agora (consulta "Agora"), modo, situacao, motivos }.
   * O histórico de cada coleta fica no aparelho: a revisão aprovada e a usada em cada laudo continuam recuperáveis. */
  var CHAVE_METEO = "geomaker_meteo", CHAVE_METEO_AUTO = "geomaker_meteo_auto", MAX_METEO = 40;
  function meteoAuto() { return lerJSON(CHAVE_METEO_AUTO, true) !== false; }
  function lerMeteo() { var m = lerJSON(CHAVE_METEO, {}); return m && typeof m === "object" && !Array.isArray(m) ? m : {}; }
  function gravarMeteo(id, hist) {
    var m = lerMeteo(); m[id] = hist;
    var ids = Object.keys(m).sort();
    while (ids.length > MAX_METEO) delete m[ids.shift()];
    while (!gravarJSON(CHAVE_METEO, m) && ids.length > 1) delete m[ids.shift()];  // cópia de trabalho cheia: saem as coletas mais antigas
    banco.salvarMeteo(id, hist);  // o banco guarda todas, sem limite
  }
  function iniciarMeteo() {
    var id = estado.dataAnalise, hist = null;
    if (Meteo && estado.coleta) { hist = Meteo.historico(estado.coleta); hist.emitidos = []; gravarMeteo(id, hist); }
    estado.meteo = { id: id, hist: hist, agora: null, modo: "coleta", situacao: null, motivos: null };
  }
  function ultimaRevisao() {
    var m = estado.meteo, revs = m && m.hist ? m.hist.revisoes || [] : [];
    return revs.length ? revs[revs.length - 1] : null;
  }
  /* Código IBGE do município do ponto: do levantamento do território ou, se ainda não houver, da camada de municípios do IBGE. */
  function municipioDoPonto(lat, lon) {
    var t = territorioAtual();
    if (t && t.lev && t.lev.municipio && /^\d{7}$/.test(String(t.lev.municipio.ibge))) return Promise.resolve(String(t.lev.municipio.ibge));
    var f = Territorio.fontes().filter(function (x) { return x.id === "municipio"; })[0];
    if (!f || navigator.onLine === false) return Promise.resolve(null);
    return fetch(Territorio.urlFonte(f, lat, lon), { credentials: "omit", referrerPolicy: "no-referrer" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var m = j ? Territorio.interpretar("municipio", j) : null, cod = m && m.dados ? String(m.dados.ibge) : "";
        return /^\d{7}$/.test(cod) ? cod : null;
      }).catch(function () { return null; });
  }
  function consultarMeteo(modo) {
    var m = estado.meteo;
    if (!m || !m.hist || !Meteo || m.situacao === "consultando") return;
    m.modo = modo === "agora" ? "agora" : "coleta";
    if (navigator.onLine === false) { m.situacao = "sem_internet"; atualizarMeteo(); return; }
    m.situacao = "consultando"; m.erro = null; m.motivos = null;
    atualizarMeteo();
    var c = m.hist.coleta, registro = [];
    m.promessa = municipioDoPonto(c.lat, c.lon).then(function (mun) {
      return Meteo.consultar(c, { modo: m.modo, agora: new Date().toISOString(), municipio: mun, token_inmet: tokenInmet(), registro: registro });
    }).then(function (p) {
      var rv = null;
      if (p.modo !== "agora") {
        var h = Object.assign(Meteo.registrarConsulta(m.hist, p, new Date().toISOString()), { emitidos: m.hist.emitidos || [] });
        rv = (h.revisoes || [])[(h.revisoes || []).length - 1] || null;
        if (estado.meteo === m) { m.hist = h; gravarMeteo(m.id, m.hist); }
      }
      // a proveniência fica no banco mesmo se outra análise começou no meio da consulta; "Agora" não vira revisão, então o banco
      // guarda os produtos e o SHA-256 deles (o mesmo cálculo do resumo das revisões)
      banco.salvarConsulta({ id: m.id + "|" + p.modo + "|" + p.consultado_em, analise: m.id, modo: p.modo, consultado_em: p.consultado_em,
        app_versao: A.versao, revisao: rv ? rv.numero : null, resumo: rv ? rv.resumo : Meteo.resumo(p), pedidos: registro,
        produtos: p.modo === "agora" ? p : null });
      if (estado.meteo !== m) return;  // outra análise começou no meio da consulta
      if (p.modo === "agora") m.agora = p;
      m.situacao = "pronto";
      atualizarMeteo();
      telaAgua.atualizar();
    }).catch(function (e) {
      if (estado.meteo !== m) return;
      m.situacao = "falhou"; m.erro = (e && e.message) || "erro";
      atualizarMeteo();
    });
  }
  function aprovarMeteo() {
    var m = estado.meteo, rv = ultimaRevisao();
    if (!m || !rv || rv.aprovada_em) return;
    m.hist = Object.assign(Meteo.aprovar(m.hist, rv.numero, new Date().toISOString()), { emitidos: m.hist.emitidos || [] });
    m.motivos = null;
    gravarMeteo(m.id, m.hist);
    atualizarMeteo();
    telaAgua.atualizar();
  }
  function trocarModoMeteo(modo) {
    var m = estado.meteo;
    if (!m) return;
    m.modo = modo === "agora" ? "agora" : "coleta";
    atualizarMeteo();
    if (m.modo === "agora" && !m.agora) consultarMeteo("agora");
  }
  function atualizarMeteo() { var el = $("meteo"); if (el) el.innerHTML = htmlMeteo(); }

  function blocoMeteo(r) {
    var e = r.entrada, h = '<section class="cartao" id="cartao-meteo"><h2>Condições meteorológicas na coleta</h2>';
    if (e.lat === null || e.lon === null) return h + '<p class="dica">Sem coordenadas não há como consultar o tempo no ponto da coleta.</p></section>';
    return h + '<p class="dica">Imagem infravermelha do GOES-19 (NOAA e CPTEC/INPE), chuva das estações e avisos oficiais do INMET, seca regional ' +
      "(Monitor de Secas da ANA) e a série diária do clima (NASA POWER) que calcula a água no solo, no ponto e no instante da coleta. Só as coordenadas e a data saem do aparelho.</p>" +
      '<label class="interruptor"><input type="checkbox" id="meteo-auto"' + (meteoAuto() ? " checked" : "") + "> Consultar sozinho quando houver internet</label>" +
      '<div id="meteo">' + htmlMeteo() + "</div></section>";
  }
  var CLASSE_AUDITORIA = { ok: "aud-ok", alerta: "aud-alerta", bloqueio: "aud-bloqueio" };
  function htmlProdutos(p, desloc) {
    var s = p.satelite || {}, h = "";
    if (s.imagem && s.imagem.recorte) {
      h += '<figure class="meteo-figura"><img src="' + esc(s.imagem.recorte) + '" alt="Imagem infravermelha do GOES-19 em torno do ponto, com o ponto marcado">' +
        "<figcaption>Canal 13 (10,3 µm), temperatura de brilho em °C. Nuvens frias não são, sozinhas, evento no talhão.</figcaption></figure>";
    }
    h += '<ul class="meteo-lista">' +
      "<li><b>Satélite:</b> " + esc(Meteo.textoSatelite(s)) + "</li>" +
      "<li><b>Chuva medida:</b> " + esc(Meteo.textoChuva(p.chuva)) + "</li>" +
      (p.chuva_modelo ? "<li><b>Chuva estimada:</b> " + esc(Meteo.textoChuvaModelo(p.chuva_modelo)) + "</li>" : "") +
      (p.agua_solo ? "<li><b>Água no solo:</b> " + esc(Meteo.textoAguaSolo(p.agua_solo)) + "</li>" : "") +
      "<li><b>Avisos:</b> " + esc(Meteo.textoAvisos(p.avisos, desloc)) + "</li>" +
      "<li><b>Seca:</b> " + esc(Meteo.textoSeca(p.seca)) + "</li></ul>";
    var lim = Meteo.limitacoes(p);
    if (lim.length) h += '<details class="lab"><summary>Limitações (' + lim.length + ")</summary><ul>" + lim.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul></details>";
    return h;
  }
  /* O que falta para o laudo sair, com o botão que resolve. */
  function avisoDeBloqueio(m) {
    var rv = ultimaRevisao(), aud = (rv && rv.auditoria) || [];
    function conta(r) { return aud.filter(function (x) { return x.resultado === r; }).length; }
    if (!m.falta_aprovar) {
      var obs = m.motivos.some(function (x) { return x.indexOf("Afirmação sem suporte") === 0; });
      return '<div class="alerta" role="alert"><b>Laudo bloqueado:</b><ul>' + m.motivos.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" +
        (obs ? "<p>Corrija as observações de campo, no passo 3 do formulário, e peça o laudo de novo.</p>" : "") +
        (conta("bloqueio") ? '<div class="acoes"><button class="botao" data-acao="consultar-meteo">Consultar de novo</button></div>' : "") + "</div>";
    }
    var na = conta("alerta");
    return '<div class="alerta" role="alert"><p><b>Falta a sua aprovação.</b> Os dados do tempo só entram no laudo depois que o engenheiro responsável confere. Na revisão ' + rv.numero + ", a auditoria deu " +
      conta("ok") + " itens certos, " + (na ? na + (na === 1 ? " alerta" : " alertas") : "nenhum alerta") + ' e nenhum bloqueio. Os dados estão logo abaixo.</p><div class="acoes">' +
      '<button class="botao primario" data-acao="aprovar">Aprovar e ' + (m.pedido === "compartilhar" ? "compartilhar" : "gerar o laudo") + "</button></div></div>";
  }
  function htmlMeteo() {
    var m = estado.meteo;
    if (!m || !m.hist) return "";
    var c = m.hist.coleta, h = '<div class="segmentado" role="radiogroup" aria-label="Momento da consulta">' +
      '<button role="radio" data-meteo-modo="coleta" aria-checked="' + (m.modo === "coleta") + '">Na coleta</button>' +
      '<button role="radio" data-meteo-modo="agora" aria-checked="' + (m.modo === "agora") + '">Agora</button></div>';
    h += '<p class="sub">Coleta: <b>' + esc(Meteo.horaLocal(c.data_hora_utc, c.deslocamento_min)) + "</b> · " + esc(Meteo.horaUTC(c.data_hora_utc)) +
      " · hora: " + esc(ROT_ORIGEM_HORA[c.origem_hora] || "—") + "</p>";
    if (m.motivos && m.motivos.length && m.modo === "coleta") h += avisoDeBloqueio(m);
    var consultar = function (rot) { return '<div class="acoes"><button class="botao" id="meteo-consultar">' + rot + "</button></div>"; };
    if (m.situacao === "consultando") return h + '<p class="sub" role="status">Consultando NOAA, CPTEC/INPE, INMET, ANA e NASA POWER…</p>';
    if (m.situacao === "sem_internet") h += '<p class="alerta">Sem internet agora. A coleta está guardada; consulte quando houver sinal. O laudo pode sair sem esta seção.</p>';
    if (m.situacao === "falhou") h += '<p class="alerta">A consulta falhou (' + esc(m.erro) + ").</p>";
    if (m.modo === "agora") {
      if (!m.agora) return h + consultar("Consultar agora");
      var a = m.agora, prev = a.previsao || {};
      h += '<p class="dica">Para planejar a visita. Nada desta aba entra no laudo. Consulta de ' + esc(Meteo.horaUTC(a.consultado_em)) + ".</p>" + htmlProdutos(a, c.deslocamento_min);
      if (prev.estado === "ok") {
        h += '<p class="sub"><b>Previsão do INMET</b> (' + esc(prev.observacao) + ")</p><ul class=\"meteo-lista\">" + prev.dias.map(function (d) {
          return "<li><b>" + esc(d.data) + ":</b> " + Object.keys(d.periodos).map(function (k) {
            var x = d.periodos[k];
            return esc({ manha: "manhã", tarde: "tarde", noite: "noite" }[k] || k) + ": " + esc(x.resumo || "") + (x.temp_max !== undefined ? " (" + esc(x.temp_min) + "–" + esc(x.temp_max) + " °C)" : "");
          }).join("; ") + "</li>";
        }).join("") + "</ul>";
      } else if (prev.motivo) h += '<p class="dica">Previsão: ' + esc(prev.motivo) + ".</p>";
      return h + consultar("Atualizar");
    }
    var rv = ultimaRevisao();
    if (!rv) return h + '<p class="dica">Ainda não consultado.</p>' + consultar("Consultar agora");
    var aud = rv.auditoria || [], nb = aud.filter(function (x) { return x.resultado === "bloqueio"; }).length, na = aud.filter(function (x) { return x.resultado === "alerta"; }).length;
    h += '<p class="sub"><b>Revisão ' + rv.numero + "</b> · consulta de " + esc(Meteo.horaUTC(rv.produtos.consultado_em)) + " · " +
      (rv.aprovada_em ? '<span class="pill alta">aprovada em ' + esc(Meteo.horaUTC(rv.aprovada_em)) + "</span>" : '<span class="pill moderada">rascunho</span>') + "</p>";
    h += htmlProdutos(rv.produtos, c.deslocamento_min);
    h += "<details" + (nb ? " open" : "") + ' class="lab"><summary>Auditoria: ' + (aud.length - nb - na) + " ok, " + na + " alerta" + (na === 1 ? "" : "s") + ", " + nb +
      " bloqueio" + (nb === 1 ? "" : "s") + '</summary><ul class="auditoria">' + aud.map(function (x) {
        return '<li class="' + CLASSE_AUDITORIA[x.resultado] + '"><b>' + esc(x.resultado) + "</b> · " + esc(R.ROT_VERIFICACAO[x.verificacao] || x.verificacao) + " · " +
          esc(R.ROT_PRODUTO[x.produto] || x.produto) + ": " + esc(x.mensagem) + "</li>";
      }).join("") + "</ul></details>";
    var obs = observacaoDaAnalise(), val = obs ? Meteo.validarTexto(obs, rv.produtos) : [];
    if (val.length) {
      h += '<p class="sub"><b>Observações de campo conferidas:</b></p><ul class="auditoria">' + val.map(function (v) {
        return '<li class="' + CLASSE_AUDITORIA[v.resultado] + '">"' + esc(v.trecho) + '" (' + esc(v.afirmacao) + "): " + esc(v.motivo) + "</li>";
      }).join("") + "</ul>";
    }
    var acoes = '<div class="acoes">';
    if (!rv.aprovada_em) {
      acoes += '<button class="botao primario" id="meteo-aprovar"' + (nb ? " disabled" : "") + ">Aprovar revisão " + rv.numero + " (engenheiro)</button>";
    }
    acoes += '<button class="botao" id="meteo-consultar">Consultar de novo</button></div>';
    h += acoes;
    if (nb) h += '<p class="alerta">A auditoria tem bloqueio: a revisão não pode ser aprovada. Consulte de novo.</p>';
    else if (!rv.aprovada_em) h += '<p class="dica">Confira as fontes e aprove. Depois de aprovada a revisão fica congelada e é a que entra no laudo; uma consulta com evidência diferente cria a revisão seguinte.</p>';
    var em = m.hist.emitidos || [];
    if (em.length) {
      var u = em[em.length - 1];
      h += '<p class="dica">Último laudo emitido (' + esc(u.codigo) + ") com a revisão " + u.revisao + ", resumo " + esc(String(u.resumo).slice(0, 16)) + "…, em " +
        esc(new Date(u.em).toLocaleString("pt-BR")) + ".</p>";
    }
    return h;
  }

  function abrirONR() {
    var e = estado.resultado.entrada, txt = R.coordenadasONR(e.lat, e.lon).decimal;
    try { if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(function () { /* sem área de transferência */ }); } catch (err) { /* idem */ }
    abrirExterno(R.URL_ONR);
  }

  function renderizar() {
    var r = estado.resultado, dom = r.grupos[0], top = r.classes[0], cl = D.classes[top.codigo], ix = P.indices(r), h = "";
    var medidaRot = r.entrada.umidade === "umido" ? "úmida (medida)" : "seca (medida)";
    h += '<section class="cartao resumo"><p class="sub">Classe mais provável (SiBCS)' + (estado.amostra ? " · " + esc(estado.amostra) : "") + "</p>" +
      '<p class="classe-principal">' + esc(top.nome) + " <small>(" + esc(top.codigo) + ")</small></p>" +
      '<p class="sub">' + pct(top.prob) + ' de probabilidade · confiança <span class="pill ' + esc(r.confianca) + '">' + esc(r.confianca) + "</span>" +
      (r.bioma.nome ? " · " + esc(r.bioma.nome) : "") + "</p>" +
      '<p class="sub" id="acerto-medido">' + Telas.acertoMedido(r) + "</p>" +
      blocoIncerteza(r, ix) +
      '<p class="sub">' + esc(cl.descricao) + "</p>" +
      '<div class="cores">' +
      amostraCor(medidaRot, dom.medida) +
      amostraCor(r.entrada.umidade === "umido" ? "seca (estimada)" : "úmida (estimada)", r.entrada.umidade === "umido" ? dom.seca : dom.umida) +
      '<div class="cor"><div class="barra-cores" style="height:56px">' +
      r.grupos.map(function (g) { return '<span style="flex:' + g.prop + ";background:" + rgbCss(g.rgb) + '"></span>'; }).join("") +
      "</div><b>" + r.grupos.length + " cores</b>na foto</div></div>" +
      '<div class="acoes"><button class="botao primario" id="laudo-pdf" data-acao="laudo">Baixar laudo completo (PDF)</button></div></section>';

    // o resultado é longo: atalhos para cada seção (a barra do pé da tela traz de volta até aqui)
    h += '<nav class="atalhos" id="atalhos" aria-label="Seções do resultado">' + ATALHOS.map(function (a) {
      return '<button type="button" data-ir="' + a[0] + '">' + esc(a[1]) + "</button>";
    }).join("") + "</nav>";

    if (r.alertas.length) h += '<section class="cartao">' + r.alertas.map(function (a) { return '<p class="alerta">' + esc(a) + "</p>"; }).join("") + "</section>";

    h += '<section class="cartao" id="sec-classificacao"><h2>Classificação provável</h2><div class="classes">' +
      r.classes.slice(0, 3).map(function (c) {
        return '<div class="classe"><div class="classe-topo"><span>' + esc(c.nome) + " (" + esc(c.codigo) + ")</span><span>" + pct(c.prob) + "</span></div>" +
          '<div class="trilho"><span style="width:' + Math.max(2, 100 * c.prob) + '%"></span></div>' +
          '<ul class="motivos">' + c.motivos.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul></div>";
      }).join("") + "</div>" +
      '<p class="dica">Outras possibilidades: ' + r.classes.slice(3, 7).map(function (c) { return esc(c.nome) + " " + pct(c.prob); }).join(" · ") + "</p>" +
      Telas.ordens(r) + blocoConjunto(r) + Telas.conta(r) + telaCriterios.bloco() + "</section>";

    h += blocoCalibracoes(r);
    h += blocoIndices(r, ix);
    h += blocoSensibilidade(estado.sensibilidade, top);
    h += blocoMapa(r);
    h += blocoONR(r);
    h += telaImovel.bloco();
    h += blocoMeteo(r);
    h += telaAgua.bloco();
    h += telaIntegrada.bloco();
    h += telaHorta.bloco();

    var cp = r.composicao, q = r.quimica, ar = cp.argila.est, si = cp.silte.est, are = Math.max(0, 100 - ar - si);
    h += '<section class="cartao" id="sec-composicao"><h2>Composição provável</h2>' +
      '<div class="granulo" role="img" aria-label="Argila ' + n1(ar, 0) + "%, silte " + n1(si, 0) + "%, areia " + n1(are, 0) + '%">' +
      '<span style="flex:' + ar + ';background:#8c3b1c">Argila ' + n1(ar, 0) + "%</span>" +
      '<span style="flex:' + si + ';background:#8f6a47">Silte ' + n1(si, 0) + "%</span>" +
      '<span style="flex:' + are + ';background:#c9a227;color:#2a221d">Areia ' + n1(are, 0) + "%</span></div>" +
      telaCriterios.blocoFaixas() +
      '<p class="sub">' + esc(r.indice_avermelhamento.interpretacao) + " " + esc(r.materia_organica_cor) + "</p>" +
      '<p class="dica" id="lab-gravado" hidden></p></section>';

    h += '<section class="cartao" id="sec-culturas"><h2>Culturas e correção do solo</h2><p class="dica">Aptidão para ' + esc(top.nome) +
      (r.bioma.nome ? " no bioma " + esc(r.bioma.nome) : "") + '. Toque em uma cultura para ver a correção.</p><div class="culturas">' +
      r.culturas.map(function (c) {
        return '<button class="cultura" data-cultura="' + esc(c.nome) + '" aria-pressed="' + (c.nome === estado.cultura) + '"><span>' + esc(c.nome) +
          (c.motivos.length ? "<small>" + esc(c.motivos.slice(0, 2).join("; ")) + "</small>" : "") + '</span><span class="pill ' + esc(c.final) + '">' + esc(c.final) + "</span></button>";
      }).join("") + '</div><div id="correcao"></div></section>';

    h += '<section class="cartao" id="sec-laudo"><h2>Laudo técnico</h2>' +
      '<p class="sub">O laudo em PDF segue a estrutura de relatório técnico da ABNT (NBR 10719), as normas de apresentação tabular do IBGE e ' +
      "a nomenclatura do SiBCS (Embrapa): resumo, sumário, material e métodos, foto, mapas, cor Munsell, classificação, índices, sensibilidade, " +
      "composição, aptidão, correção para a cultura escolhida e referências. Com internet, entram também o território, a bacia hidrográfica, " +
      "o campo magnético e os índices espectrais do ponto; o que já foi consultado fica no aparelho e entra mesmo sem internet.</p>" +
      '<div class="acoes">' +
      '<button class="botao primario" id="laudo-pdf-2" data-acao="laudo">Laudo completo (PDF)</button>' +
      '<button class="botao" id="compartilhar" data-acao="compartilhar">Compartilhar resumo</button>' +
      '<button class="botao" id="nova" data-acao="nova">Nova análise</button></div>' + telaMemorial.bloco() +
      '<p class="dica">Método e aplicativo: <b>' + esc(A.autor) + "</b> · ORCID " + esc(A.orcid) + ". Triagem por imagem: não substitui a descrição " +
      "do perfil no campo nem a análise de laboratório. Projeto independente, sem vínculo com a Embrapa.</p></section>";

    // ações sempre à mão enquanto a pessoa percorre o resultado
    var barra = '<div class="barra-resultado" id="barra-resultado" role="toolbar" aria-label="Ações do resultado">' +
      '<button type="button" class="botao primario" data-acao="laudo">Laudo (PDF)</button>' +
      '<button type="button" class="botao" data-acao="compartilhar">Compartilhar</button>' +
      '<button type="button" class="botao" data-acao="secoes" aria-label="Voltar aos atalhos das seções">Seções</button></div>';

    var sec = $("resultado"); sec.innerHTML = h + cartaoConsentimento() + barra; sec.hidden = false;
    renderizarCorrecao();
    atualizarLabResultado();
    // a água espera os mapas guardados: calcular antes, sem o município e o mapa de solos, gravaria outro resultado
    decidirMapas(true).then(telaAgua.atualizar);
    if (meteoAuto() && estado.meteo && estado.meteo.hist && !ultimaRevisao()) consultarMeteo("coleta");
  }

  function renderizarCorrecao() {
    var r = estado.resultado, rec = GeoMotor.recomendar(r, estado.cultura, analiseLab(), prntDaAnalise(), 20);
    estado.rec = rec;
    var cal = rec.calagem, h = '<div class="correcao"><h3>' + esc(rec.cultura) + "</h3>";
    h += '<p class="sub">Calagem (' + esc(cal.origem) + ')</p><p class="destaque">' + (cal.dose_t_ha > 0 ? n1(cal.dose_t_ha) + " t/ha de calcário" : "Não necessária") + "</p>";
    h += '<p class="sub">' + esc(cal.texto) + (cal.faixa_t_ha && cal.dose_t_ha > 0 ? " Faixa provável: " + n1(cal.faixa_t_ha[0]) + "–" + n1(cal.faixa_t_ha[1]) + " t/ha." : "") + "</p>";
    h += '<p class="dica">' + esc(cal.formula) + " · V1 = " + n1(cal.v1, 0) + "%, V2 = " + cal.v2 + "%, T = " + n1(cal.ctc_t) + ", PRNT = " + n1(cal.prnt, 0) + "%</p>";
    var outra = R.criterios.fraseCalagem({ analise: analiseLab() }, rec);
    if (outra) h += '<p class="sub"><b>Contraprova:</b> ' + esc(outra) + "</p>";
    h += '<p class="sub"><b>Gessagem:</b> ' + esc(rec.gessagem ? rec.gessagem.texto : "não indicada: " + rec.gessagem_motivo + ".") + "</p>";
    h += '<table class="tabela"><tbody><tr><td>pH ideal</td><td>' + n1(rec.ph_ideal[0]) + "–" + n1(rec.ph_ideal[1]) + "</td></tr>" +
      "<tr><td>N (kg/ha)</td><td>" + esc(rec.npk.N) + "</td></tr><tr><td>P₂O₅ (kg/ha)</td><td>" + esc(rec.npk.P2O5) + "</td></tr>" +
      "<tr><td>K₂O (kg/ha)</td><td>" + esc(rec.npk.K2O) + "</td></tr><tr><td>Micronutrientes</td><td>" + esc(rec.micronutrientes.join(", ")) + "</td></tr></tbody></table>";
    h += '<p class="sub">' + esc(rec.observacao) + "</p><ul class=\"motivos\">" + rec.manejo.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul>";
    h += '<p class="dica">' + esc(rec.aviso) + "</p></div>";
    $("correcao").innerHTML = h;
    telaCriterios.atualizar();
    telaMemorial.atualizar();
  }

  var ATALHOS = [["sec-classificacao", "Classificação"], ["sec-calibracao", "Cor do celular"], ["sec-indices", "Estatística"], ["sec-sensibilidade", "Sensibilidade"],
    ["sec-mapa", "Mapa"], ["cartao-onr", "ONR e território"], ["cartao-imovel", "Imóvel"], ["cartao-meteo", "Meteorologia"], ["cartao-agua", "Água"],
    ["cartao-integrada", "Análise integrada"], ["cartao-horta", "Hortaliças"], ["sec-composicao", "Composição"], ["sec-culturas", "Culturas"]];
  function irPara(id) {
    var alvo = $(id);
    if (alvo) alvo.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ----------------------------------------------------------------- laudo --
  function contextoLaudo() {
    var e = estado.resultado.entrada, t = territorioAtual(), comCamadas = t && t.lev ? t : null;
    return { res: estado.resultado, cultura: estado.cultura, analise: analiseLab(), prnt: prntDaAnalise(),
      amostra: estado.amostra, observacao: observacaoDaAnalise(), data: estado.dataAnalise, sha256: estado.documento.sha256,
      precisao_gps_m: estado.gpsDaAnalise, sensibilidade: estado.sensibilidade, foto: estado.documento.foto, app: A,
      territorio: comCamadas,
      // as figuras saem com as camadas: sem elas, o quadro dos mapas também não conta as imagens que chegaram
      mapas: Territorio.situacaoMapas(t && !comCamadas ? Object.assign({}, t, { imagens: {} }) : t,
        { coordenadas: e.lat !== null && e.lon !== null, online: navigator.onLine !== false, automatico: territorioAuto() }),
      coleta: estado.coleta, meteo: meteoDoLaudo(), agua: telaAgua.doLaudo(), horta: estado.horta || null };
  }
  /* O que o cartão do imóvel usa da análise mostrada (docs/IMOVEL_USO_ESPEC.md, A2). */
  function contextoImovel() {
    var r = estado.resultado, e = r ? r.entrada : null;
    return r ? { temPonto: e.lat !== null && e.lon !== null, territorio: territorioAtual(), amostra: estado.amostra, data: estado.dataAnalise, app: A } : null;
  }
  /* O que a análise integrada cruza; o resultado da água chega do cartão dela (docs/CRUZAMENTOS_ESPEC.md, A4). */
  function contextoIntegrada() {
    var t = territorioAtual();
    return estado.resultado ? { res: estado.resultado, analise: analiseLab(), territorio: t && t.lev ? t : null } : null;
  }
  /* O que o cartão das hortaliças usa da análise mostrada (docs/HORTALICAS_ESPEC.md, seção 6). */
  function contextoHorta() {
    var c = contextoIntegrada();
    return c ? Object.assign(c, { prnt: prntDaAnalise(), data: estado.dataAnalise, horta: estado.horta || null }) : null;
  }
  /* O que o cartão da água usa da análise mostrada (docs/AGUA_SOLO_ESPEC.md, 6.1). */
  function contextoAgua() {
    var r = estado.resultado, t = territorioAtual();
    return r ? { id: estado.analiseId, res: r, cultura: estado.cultura, argila_lab: analiseLab().argila, levantamento: t && t.lev ? t.lev : null,
      terreno: t && t.terreno ? t.terreno : null, revisao: ultimaRevisao(), coleta: estado.coleta, versao: A.versao } : null;
  }
  /* Só a revisão aprovada entra no laudo (GeoMeteo.podeEmitir confere antes). */
  function meteoDoLaudo() {
    var m = estado.meteo, rv = ultimaRevisao();
    return m && m.hist && rv && rv.aprovada_em ? { coleta: m.hist.coleta, revisao: rv } : null;
  }
  /* Regra de emissão (docs/METEOROLOGIA_ESPEC.md, seção 7): revisão aprovada, auditoria e observações sem bloqueio. */
  function conferirEmissao() {
    atualizarDocumento();
    var m = estado.meteo;
    if (m && m.situacao === "consultando") return { ok: false, motivos: ["A consulta meteorológica ainda está em andamento. Aguarde o resultado e toque de novo."] };
    return Meteo ? Meteo.podeEmitir(m && m.hist ? m.hist : null, observacaoDaAnalise()) : { ok: true, motivos: [] };
  }
  /* Bloqueio esperado (não é erro): o cartão da meteorologia, para onde a tela vai, diz o que falta. `pedido`: "laudo" ou "compartilhar". */
  function bloquearEmissao(e, pedido) {
    var m = estado.meteo;
    if (m && m.hist) {
      m.modo = "coleta";  // o aviso fala da revisão, que é da coleta
      m.motivos = e.motivos; m.falta_aprovar = !!e.falta_aprovar; m.pedido = pedido;
      atualizarMeteo(); irPara("cartao-meteo");
      return;
    }
    mostrarErro("O laudo ainda não pode ser emitido: " + e.motivos.join(" "));
    irPara("erro");
  }
  function registrarEmissao(codigo) {
    var m = estado.meteo, rv = ultimaRevisao();
    if (!m || !m.hist || !rv || !rv.aprovada_em) return;
    m.hist.emitidos = (m.hist.emitidos || []).concat([{ revisao: rv.numero, resumo: rv.resumo, codigo: codigo, em: new Date().toISOString() }]);
    gravarMeteo(m.id, m.hist);
    atualizarMeteo();
  }
  function laudo() { return R.laudoTexto(contextoLaudo()); }
  function compartilharLaudo() {
    var e = conferirEmissao();
    if (!e.ok) { bloquearEmissao(e, "compartilhar"); return; }
    compartilhar("Laudo GeoMaker Solo", laudo());
  }
  /* O botão do aviso: aprova a revisão e segue com o que a pessoa tinha pedido. */
  function aprovarESeguir() {
    var pedido = estado.meteo ? estado.meteo.pedido : null;
    aprovarMeteo();
    if (pedido === "compartilhar") compartilharLaudo();
    else baixarLaudo(document.querySelector('#barra-resultado [data-acao="laudo"]'));
  }
  /* M3: o laudo espera a meteorologia e os mapas que ainda estão chegando, e o botão diz o que falta. O bloqueio da meteorologia
   * vem antes da espera pelos mapas. A espera termina sem laudo se outra análise entrar na tela. */
  var ESPERA_MAX = 120e3, emitindo = null;
  function pausa(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function baixarLaudo(bt) {
    var r = estado.resultado, texto = bt.textContent, botoes = Array.prototype.slice.call(document.querySelectorAll('[data-acao="laudo"]'));
    if (emitindo === r) return;
    function esperar(oque, promessa) {
      bt.textContent = "Aguardando " + oque + "…";
      return Promise.race([promessa, pausa(ESPERA_MAX)]);
    }
    function podeSeguir() {
      if (estado.resultado !== r) return false;
      var e = conferirEmissao();
      if (!e.ok) bloquearEmissao(e, "laudo");
      return e.ok;
    }
    emitindo = r;
    botoes.forEach(function (b) { b.disabled = true; });
    (estado.meteo && estado.meteo.situacao === "consultando" ? esperar("a meteorologia", estado.meteo.promessa) : Promise.resolve()).then(function () {
      if (!podeSeguir()) return;
      return decidirMapas(false).then(function () {
        var t = territorioAtual();
        return emConsulta(t) ? esperar("os mapas", t.promessa) : null;
      }).then(function () {
        if (!podeSeguir()) return;
        if (estado.meteo) estado.meteo.motivos = null;
        bt.textContent = "Gerando laudo…";
        return pausa(20).then(function () {
          var ctx = contextoLaudo();
          baixarArquivo(R.nomeArquivo("laudo", estado.amostra, estado.dataAnalise, "pdf"), "application/pdf", R.laudoPDF(ctx));
          registrarEmissao(R.codigoLaudo(ctx));
        });
      });
    }).catch(function (e) {
      var msg = "Não foi possível gerar o laudo: " + (e.message || e);
      mostrarErro(msg);
      if (window.GeoErros) GeoErros.mostrar(msg, false);  // o botão pode estar longe do campo de erro do formulário
    }).then(function () {
      if (emitindo === r) emitindo = null;
      botoes.forEach(function (b) { b.disabled = false; });
      bt.textContent = texto;
    });
  }

  // ------------------------------------------------------------- histórico --
  /* Itens antigos (v1.1) viram registros no formato do CSV de pesquisa. */
  function migrar(i) {
    if (i && i.registro) return i;
    var hvc = i.umida_hvc || [null, null, null], lab = i.lab || [null, null, null];
    return { cor: i.cor || [128, 128, 128], registro: {
      amostra: "", arquivo: "", sha256: "", data_hora_utc: i.data, motor_versao: i.motor, latitude: i.lat, longitude: i.lon,
      precisao_gps_m: i.precisao_gps_m, bioma: i.bioma, horizonte: i.horizonte, profundidade_cm: i.profundidade_cm,
      umidade: i.umidade, textura: i.textura, balanco_branco: i.balanco_branco, munsell_medida: i.munsell,
      munsell_umida: i.munsell_umida, munsell_seca: i.munsell_seca, umida_h: hvc[0], umida_v: hvc[1], umida_c: hvc[2],
      L: lab[0], a: lab[1], b: lab[2], classe_1: i.codigo, nome_1: i.classe, prob_1: i.prob, classe_2: i.classe_2,
      prob_2: i.prob_2, classe_3: i.classe_3, prob_3: i.prob_3, confianca: i.confianca, estabilidade: i.estabilidade,
      prob_1_p05: i.prob_p05, prob_1_p95: i.prob_p95 } };
  }
  var historico = {
    ler: function () { var l = lerJSON("geomaker_historico", []); return Array.isArray(l) ? l.filter(Boolean).map(migrar) : []; },
    gravar: function (l) {
      // se o armazenamento encher, descarta as análises mais antigas
      for (var n = Math.min(l.length, MAX_HISTORICO); n >= 0; n = n > 20 ? Math.floor(n * 0.8) : n - 1) {
        if (gravarJSON("geomaker_historico", l.slice(0, n))) return;
      }
    }
  };
  function salvarHistorico() {
    var r = estado.resultado, l = historico.ler();
    l.unshift({ id: estado.analiseId, registro: estado.registro, cor: r.grupos[0].rgb.map(Math.round) });
    historico.gravar(l);
  }
  function registrosHistorico() { return historico.ler().map(function (i) { return i.registro; }); }
  function pontosDe(registros) {
    var codigos = [];
    registros.forEach(function (x) { if (codigos.indexOf(x.classe_1) < 0) codigos.push(x.classe_1); });
    return {
      codigos: codigos,
      pontos: registros.filter(function (x) { return x.latitude !== null && x.latitude !== undefined && x.longitude !== null && x.longitude !== undefined; })
        .map(function (x) {
          return { lat: Number(x.latitude), lon: Number(x.longitude), cor: Mapa.corDaClasse(x.classe_1, codigos),
            rotulo: (x.amostra ? x.amostra + " · " : "") + x.classe_1 };
        }),
      legenda: codigos.map(function (c) { return { codigo: c, nome: D.classes[c] ? D.classes[c].nome : "", cor: Mapa.corDaClasse(c, codigos) }; })
    };
  }
  function abrirHistorico() { return banco.idsResultados().then(desenharHistorico); }
  function desenharHistorico(guardados) {
    var l = historico.ler(), ul = $("lista-historico"), regs = l.map(function (i) { return i.registro; });
    ul.innerHTML = l.length ? l.map(function (i) {
      var x = i.registro;
      return '<li><span class="mini-cor" style="background:' + rgbCss(i.cor) + '"></span> <b>' + esc(x.nome_1) + "</b> · " + pct(x.prob_1) +
        (x.estabilidade !== null && x.estabilidade !== undefined ? " · estab. " + pct(x.estabilidade) : "") +
        (x.amostra ? " · " + esc(x.amostra) : "") + (x.horizonte ? " · hor. " + esc(x.horizonte) : "") +
        "<small>" + esc(new Date(x.data_hora_utc).toLocaleString("pt-BR")) + " · " + esc(GeoMotor.formatarMunsell(x.munsell_medida)) +
        " · " + esc(x.bioma || "sem bioma") + (x.latitude !== null && x.latitude !== undefined ? " · " + n1(x.latitude, 4) + ", " + n1(x.longitude, 4) : "") + "</small>" +
        (i.id && guardados.indexOf(i.id) >= 0 ? '<div class="acoes"><button type="button" class="botao" data-abrir="' + esc(i.id) + '">Abrir</button></div>' : "") + "</li>";
    }).join("") : "<li>Nenhuma análise salva ainda.</li>";
    var pm = pontosDe(regs);
    $("mapa-historico").innerHTML = pm.pontos.length ? Mapa.svg(pm.pontos, { classes: pm.legenda, titulo: "Análises do histórico no mapa dos biomas" }) : "";
    if (!$("historico").open) $("historico").showModal();
  }
  function exportarHistorico(tipo) {
    var regs = registrosHistorico(), agora = new Date().toISOString();
    if (!regs.length) { alert("Nenhuma análise salva ainda."); return; }
    if (tipo === "csv") { baixarArquivo(R.nomeArquivo("historico", "", agora, "csv"), "text/csv", P.paraCSV(regs)); return; }
    var g = P.paraGeoJSON(regs);
    if (!g.features.length) { alert("Nenhuma análise com coordenadas no histórico."); return; }
    baixarArquivo(R.nomeArquivo("historico", "", agora, "geojson"), "application/geo+json", JSON.stringify(g));
  }

  // ------------------------------------------------------------------ lote --
  var lote = { arquivos: [], meta: null, metaArquivo: null, metaPromessa: null, registros: [], erros: [], avisosLab: [], comLab: 0, metricas: null, data: null };
  var UMIDADES = { seco: "seco", seca: "seco", umido: "umido", "úmido": "umido", umida: "umido", "úmida": "umido" };
  var RESPOSTAS_LOTE = ["textura", "estrutura", "cerosidade", "profundidade_solo", "drenagem", "relevo", "luz"];
  var MODELO_CSV = "arquivo,amostra,lat,lon,umidade,textura,estrutura,cerosidade,profundidade_solo,drenagem,relevo,horizonte,profundidade_cm,argila_a,argila_b," +
    "ref_branco_x,ref_branco_y,luz,classe_ref,munsell_umida_ref,munsell_seca_ref,observacao\r\n" +
    "foto01.jpg,P01-Bw,-15.7801,-47.9292,seco,argilosa,granular,nao,mais_de_100,boa,plano,B,80,42,48,0.05,0.5,ar_livre,LV,2.5YR 3/6,,barranco de estrada\r\n" +
    "foto02.jpg,P02-Bt,-5.1800,-40.6800,umido,media,blocos,nitida,mais_de_100,moderada,suave_ondulado,B,60,12,28,,,,PVA,5YR 4/6,5YR 5/8,trincheira\r\n";

  function atualizarBotaoLote() {
    var n = lote.arquivos.length, bt = $("lote-processar");
    bt.disabled = !n;
    bt.textContent = n ? "Processar " + n + (n === 1 ? " foto (1 crédito)" : " fotos (" + n + " créditos)") : "Processar fotos";
    $("lote-qtd").textContent = n ? n + (n === 1 ? " foto escolhida." : " fotos escolhidas.") : "Nenhuma foto escolhida.";
    atualizarInfoMeta();
  }
  function atualizarInfoMeta() {
    var el = $("lote-meta-info");
    if (!lote.meta) { el.textContent = "Sem planilha: usa os valores padrão abaixo."; return; }
    var nomes = {};
    lote.meta.forEach(function (m) { if (m.arquivo) nomes[m.arquivo.toLowerCase()] = 1; });
    var ligadas = lote.arquivos.filter(function (f) { return nomes[f.name.toLowerCase()]; }).length;
    var comRef = lote.meta.filter(function (m) { return (m.classe_ref || "").trim(); }).length;
    el.textContent = lote.meta.length + (lote.meta.length === 1 ? " linha" : " linhas") + " na planilha · " + comRef + " com classe de referência" +
      (lote.arquivos.length ? " · " + ligadas + " de " + lote.arquivos.length + " fotos encontradas na planilha" : "") + ".";
  }
  function lerMeta(arquivo) {
    // os bytes dão o SHA-256 da planilha, guardado com os valores de laboratório que vierem dela
    lote.metaPromessa = lerArquivo(arquivo).then(function (buf) {
      return resumoSHA256(buf).then(function (h) {
        var linhas = P.linhasCSV(new TextDecoder("utf-8").decode(new Uint8Array(buf)));
        if (linhas.length && !("arquivo" in linhas[0])) throw new Error("A planilha precisa da coluna 'arquivo' com o nome de cada foto.");
        lote.meta = linhas;
        lote.metaArquivo = { nome: arquivo.name, sha256: h };
        atualizarInfoMeta();
      });
    }).catch(function (e) {
      lote.meta = null; lote.metaArquivo = null;
      $("lote-meta-info").textContent = e.message || String(e);
    });
  }
  /* Colunas de laboratório da linha da planilha: valor inválido não impede a análise da foto; o motivo vai para o resumo. */
  function labDaPlanilha(m) {
    var valores = {}, recusados = [];
    Var.CAMPOS_LAB.forEach(function (k) {
      var bruto = valorMeta(m, k);
      if (!bruto) return;
      var v = Var.valorLab(k, bruto);
      if (v.motivo) recusados.push(k + " “" + bruto + "”: " + v.motivo);
      else if (v.valor !== null) valores[k] = v.valor;
    });
    return { valores: valores, recusados: recusados };
  }
  function gravarLabDoLote(p, lab) {
    if (!Object.keys(lab.valores).length) return Promise.resolve();
    return banco.lerLaboratorio(p.id).then(function (ant) {
      var novo = Var.mesclarLaboratorio(ant, lab.valores, { id: p.id, amostra: p.registro.amostra || null, origem: "planilha do lote",
        arquivo: lote.metaArquivo, salvo_em: new Date().toISOString(), app_versao: A.versao });
      if (novo && novo !== ant) { lote.comLab++; return banco.salvarLaboratorio(novo); }
    });
  }
  function valorMeta(m, chave) { var v = m[chave]; return v === undefined || v === null ? "" : String(v).trim(); }
  function numeroMeta(m, chave) {
    var v = valorMeta(m, chave);
    if (!v) return null;
    try { return P.numero(v); } catch (e) { throw new Error("Valor inválido na coluna " + chave + ": '" + v + "'."); }
  }
  function processarFoto(arquivo, m) {
    var cv = document.createElement("canvas");
    return lerArquivo(arquivo).then(function (buf) {
      return Promise.all([resumoSHA256(buf), abrirImagem(arquivo)]);
    }).then(function (x) {
      var sha = x[0], foto = x[1], img = reduzir(foto, cv);
      var umid = valorMeta(m, "umidade").toLowerCase();
      var hor = valorMeta(m, "horizonte").toUpperCase() || $("lote-horizonte").value || null;
      if (umid && !UMIDADES[umid]) throw new Error("Umidade inválida: '" + m.umidade + "' (use seco ou umido).");
      var bx = numeroMeta(m, "ref_branco_x"), by = numeroMeta(m, "ref_branco_y");
      var folha = Calibracao.folhaDaFoto(img.data, { larg: img.width, alt: img.height, canais: 4 }, bx !== null && by !== null ? [bx, by] : null, $("lote-folha").value === "procurar");
      var op = { larg: img.width, alt: img.height, canais: 4, lat: numeroMeta(m, "lat"), lon: numeroMeta(m, "lon"),
        umidade: UMIDADES[umid] || $("lote-umidade").value,
        area: 0.7, k: 4, horizonte: hor === "A" || hor === "B" ? hor : null, profundidade_cm: numeroMeta(m, "profundidade_cm"),
        argila_a: numeroMeta(m, "argila_a"), argila_b: numeroMeta(m, "argila_b"),
        ref_branco: folha ? folha.ref : null,
        simulacoes: Number($("lote-simulacoes").value) || 1000, tf: estado.tf };
      RESPOSTAS_LOTE.forEach(function (c) { op[c] = P.respostaDeCampo(c, valorMeta(m, c)); });
      op.textura = op.textura || $("lote-textura").value || null;
      op.luz = op.luz || $("lote-luz").value;
      var carac = caracteristicasSeguras(img.data, op);
      if (MODELO && carac) op.modelo_probs = GeoMotor.preverMLP(MODELO, carac, estado.tf);
      var res = GeoMotor.analisarPixels(img.data, op), extra = {};
      ["classe_ref", "munsell_umida_ref", "munsell_seca_ref", "observacao"].forEach(function (k) { if (valorMeta(m, k)) extra[k] = valorMeta(m, k); });
      var reg = P.registro(res, { amostra: valorMeta(m, "amostra") || arquivo.name.replace(/\.[^.]+$/, ""), arquivo: arquivo.name, sha256: sha, extra: extra });
      var lab = labDaPlanilha(m);
      if (lab.recusados.length) lote.avisosLab.push([arquivo.name, lab.recusados]);
      return registrarNoBanco(reg, "lote", carac, miniatura(foto)).then(function (p) { return gravarLabDoLote(p, lab); }).then(function () { return reg; });
    });
  }
  function mostrarErroLote(msg) { var e = $("lote-erro"); e.textContent = msg || ""; e.hidden = !msg; }
  function progresso(feitas, total, nome) {
    $("lote-progresso").max = total; $("lote-progresso").value = feitas;
    $("lote-progresso-texto").textContent = feitas < total ? "Analisando " + (feitas + 1) + " de " + total + ": " + nome : "Concluído: " + total + " fotos.";
  }
  function processarLote() {
    var arquivos = lote.arquivos.slice(), n = arquivos.length;
    mostrarErroLote("");
    if (!n) return;
    if (!C.pode(creditos, n)) { mostrarErroLote(C.consumir(creditos, n).mensagem); return; }
    var bt = $("lote-processar");
    bt.disabled = true;
    lote.avisosLab = []; lote.comLab = 0;
    $("lote-andamento").hidden = false;
    $("lote-resultado").hidden = true;
    Promise.all([lote.metaPromessa, esperarTF()]).then(function () {
      var porArquivo = {}, ordem = {};
      (lote.meta || []).forEach(function (m, j) {
        var k = valorMeta(m, "arquivo").toLowerCase();
        if (k && !(k in porArquivo)) { porArquivo[k] = m; ordem[k] = j; }
      });
      // mesma ordem da planilha (como no app Streamlit); fotos fora dela vêm no fim
      arquivos.sort(function (a, b) {
        var oa = ordem[a.name.toLowerCase()], ob = ordem[b.name.toLowerCase()];
        return (oa === undefined ? 1e9 : oa) - (ob === undefined ? 1e9 : ob);
      });
      var regs = [], erros = [], i = 0;
      function proxima() {
        if (i >= n) return concluir(regs, erros);
        var f = arquivos[i];
        progresso(i, n, f.name);
        i++;
        processarFoto(f, porArquivo[f.name.toLowerCase()] || {}).then(function (reg) {
          gastar(1);
          regs.push(reg);
        }, function (e) {
          erros.push([f.name, e.message || String(e)]);
        }).then(function () { setTimeout(proxima, 0); });
      }
      proxima();
    });
    function concluir(regs, erros) {
      progresso(n, n, "");
      bt.disabled = false;
      lote.registros = regs; lote.erros = erros; lote.data = new Date().toISOString();
      if (!regs.length) { mostrarErroLote("Nenhuma foto pôde ser analisada. " + erros.map(function (e) { return e[0] + ": " + e[1]; }).join(" ")); return; }
      lote.metricas = P.avaliar(regs);
      renderizarLote();
    }
  }
  function renderizarLote() {
    var met = lote.metricas, c = met.classificacao, regs = lote.registros, h = "";
    h += '<section class="cartao"><h2>Resumo do lote</h2>' + linhasTabela([
      ["Fotos analisadas", String(regs.length)],
      ["Com classe de referência", String(c ? c.n : 0)],
      ["Fotos não processadas", String(lote.erros.length)],
      ["Com laboratório gravado (planilha)", String(lote.comLab)],
      ["Fotos com a cor corrigida pela folha", String(regs.filter(function (r) { return r.luz; }).length)],
      ["Simulações do erro de cor por foto", n1(regs[0].n_simulacoes, 0)]
    ]) + (lote.erros.length ? '<ul class="motivos">' + lote.erros.map(function (e) { return "<li>" + esc(e[0]) + ": " + esc(e[1]) + "</li>"; }).join("") + "</ul>" : "") +
      (lote.avisosLab.length ? '<p class="sub"><b>Valores de laboratório recusados</b> (a foto foi analisada; só a coluna ficou de fora):</p><ul class="motivos">' +
        lote.avisosLab.map(function (a) { return "<li>" + esc(a[0]) + ": " + esc(a[1].join("; ")) + "</li>"; }).join("") + "</ul>" : "") +
      (regs.some(function (x) { return x.latitude !== null && x.latitude !== undefined; }) ? '<p class="dica">O lote não consulta a internet. ' +
        "Para levar o território e as geociências destas amostras à estatística, use “Completar levantamentos” na aba Estatística.</p>" : "") + "</section>";

    if (c) {
      h += '<section class="cartao"><h2>Validação da classificação (SiBCS)</h2>' + linhasTabela([
        ["Acurácia top-1", pct(c.acuracia_top1, 1) + " (IC 95% de Wilson: " + pct(c.ic95_top1[0], 1) + "–" + pct(c.ic95_top1[1], 1) + ")"],
        ["Acurácia top-3", pct(c.acuracia_top3, 1) + " (IC 95%: " + pct(c.ic95_top3[0], 1) + "–" + pct(c.ic95_top3[1], 1) + ")"],
        ["Kappa de Cohen", n1(c.kappa, 3) + " – concordância " + R.nivelKappa(c.kappa) + " (Landis e Koch)"],
        ["Acurácia no 1º nível (ordem)", pct(c.acuracia_ordem, 1) + " (IC 95%: " + pct(c.ic95_ordem[0], 1) + "–" + pct(c.ic95_ordem[1], 1) + ")"],
        ["Acurácia ponderada · kappa ponderado", pct(c.acuracia_ponderada, 1) + " · " + n1(c.kappa_ponderado, 3) + " (distância taxonômica do SiBCS)"],
        ["Escore de Brier · ECE", n1(c.brier, 3) + " · " + n1(c.calibracao.ece, 3) + " (0 = probabilidades perfeitas)"],
        ["Estabilidade média: acertos × erros", pct(c.estabilidade_media_acertos) + " × " + pct(c.estabilidade_media_erros)]
      ]);
      h += '<h3>Matriz de confusão</h3><p class="dica">Linhas: referência; colunas: app.</p><div class="rolagem"><table class="tabela matriz"><thead><tr><th>ref. \\ app</th>' +
        c.rotulos.map(function (r) { return "<th>" + esc(r) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        c.rotulos.map(function (a) {
          return "<tr><th>" + esc(a) + "</th>" + c.rotulos.map(function (b) {
            var v = c.matriz[a][b];
            return "<td" + (a === b && v ? ' class="diag"' : v ? ' class="fora"' : "") + ">" + v + "</td>";
          }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
      h += '<h3>Por classe</h3><div class="rolagem"><table class="tabela grade-tabela"><thead><tr><th>Classe</th><th>n</th><th>Precisão (exatidão do usuário)</th><th>Revocação (exatidão do produtor)</th><th>F1</th></tr></thead><tbody>' +
        c.rotulos.map(function (r) {
          var p = c.por_classe[r];
          return "<tr><td>" + esc(r) + "</td><td>" + p.n_ref + "</td><td>" + pct(p.precisao) + "</td><td>" + pct(p.revocacao) + "</td><td>" + n1(p.f1, 2) + "</td></tr>";
        }).join("") + "</tbody></table></div></section>";
    } else {
      h += '<section class="cartao"><h2>Validação</h2><p class="dica">A planilha não tem a coluna classe_ref: o lote vale como levantamento, sem métricas de acerto.</p></section>';
    }

    Object.keys(met.cor || {}).forEach(function (st) {
      var m = met.cor[st];
      h += '<section class="cartao"><h2>Cor Munsell (' + (st === "umida" ? "úmida" : "seca") + ") × carta</h2>" + linhasTabela([
        ["Amostras com referência", String(m.n)],
        ["Acerto da página de matiz", pct(m.acerto_pagina_matiz)],
        ["Erro médio de matiz", n1(m.erro_matiz_paginas_medio, 2) + (m.erro_matiz_paginas_medio >= 2 ? " páginas" : " página") + " de 2,5"],
        ["Erro médio de valor / croma", n1(m.erro_valor_medio, 2) + " / " + n1(m.erro_croma_medio, 2)],
        ["ΔE2000 médio / mediano", m.delta_e2000_medio === null ? "— (umidade da foto diferente da referência)" : n1(m.delta_e2000_medio, 2) + " / " + n1(m.delta_e2000_mediano, 2)]
      ]) + "</section>";
    });

    var pm = pontosDe(regs);
    h += '<section class="cartao"><h2>Mapa das amostras</h2>' +
      (pm.pontos.length ? Mapa.svg(pm.pontos, { classes: pm.legenda, titulo: "Amostras do lote no mapa dos biomas" }) : '<p class="dica">Nenhuma amostra com coordenadas (colunas lat e lon).</p>') + "</section>";

    h += '<section class="cartao"><h2>Amostras</h2><div class="rolagem"><table class="tabela grade-tabela"><thead><tr><th>Amostra</th><th>App</th><th>Prob.</th><th>Estab.</th><th>Ref.</th><th>Certo?</th></tr></thead><tbody>' +
      regs.map(function (x) {
        var ref = String(x.classe_ref || "").trim().toUpperCase(), certo = ref ? ref === x.classe_1 : null;
        return "<tr><td>" + esc(x.amostra) + "</td><td>" + esc(x.classe_1) + "</td><td>" + pct(x.prob_1) + "</td><td>" + pct(x.estabilidade) + "</td><td>" +
          esc(ref || "—") + '</td><td class="' + (certo === null ? "" : certo ? "sim" : "nao") + '">' + (certo === null ? "—" : certo ? "sim" : "não") + "</td></tr>";
      }).join("") + "</tbody></table></div></section>";

    $("lote-metricas").innerHTML = h;
    $("lote-resultado").hidden = false;
    $("lote-resultado").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function contextoValidacao() { return { metricas: lote.metricas, registros: lote.registros, erros: lote.erros, data: lote.data, app: A }; }
  function exportarLote(tipo) {
    if (!lote.registros.length) return;
    var d = lote.data;
    if (tipo === "csv") baixarArquivo(R.nomeArquivo("lote", "", d, "csv"), "text/csv", P.paraCSV(lote.registros));
    else if (tipo === "geojson") {
      var g = P.paraGeoJSON(lote.registros);
      if (!g.features.length) { alert("Nenhuma amostra do lote tem coordenadas."); return; }
      baixarArquivo(R.nomeArquivo("lote", "", d, "geojson"), "application/geo+json", JSON.stringify(g));
    } else if (tipo === "pdf") baixarArquivo(R.nomeArquivo("validacao", "", d, "pdf"), "application/pdf", R.validacaoPDF(contextoValidacao()));
    else baixarArquivo(R.nomeArquivo("validacao", "", d, "md"), "text/markdown", R.validacaoMarkdown(contextoValidacao()));
  }

  // ----------------------------------------------------------------- abas --
  function mostrarAba(qual) {
    ["amostra", "lote", "estatistica", "credito"].forEach(function (a) {
      $("aba-" + a).setAttribute("aria-selected", String(a === qual));
      $("painel-" + a).hidden = a !== qual;
    });
    window.scrollTo({ top: 0 });
    if (qual === "estatistica") abaEstatistica.abrir();   // relê o banco: a tabela sempre reflete o que está gravado
    if (qual === "credito") abaCredito.abrir();
  }
  var abaEstatistica = GeoAbaEstatistica.iniciar({ $: $, esc: esc, n1: n1, banco: banco, Var: Var, E: window.GeoEstatistica, Pred: window.GeoPreditores,
    A: A, baixarArquivo: baixarArquivo, lerArquivo: lerArquivo, sha256Bytes: Meteo.sha256Bytes, diaLocal: function (iso) { return diaLocal(iso); },
    completar: completarLevantamentos, exportar: exportarAuditoria });
  var abaCredito = GeoAbaCredito.iniciar({ $: $, esc: esc, n1: n1, num: num, banco: banco, A: A, D: D, Agro: Agro, Dossie: Dossie, Minuta: Minuta,
    R: R, Territorio: Territorio, Meteo: Meteo, baixarArquivo: baixarArquivo, lerArquivo: lerArquivo, sha256Bytes: Meteo.sha256Bytes,
    diaLocal: function (iso) { return diaLocal(iso); }, aparelho: aparelho, decodificar: decodificarImagem });

  // ----------------------------------------------------------------- sobre --
  function atualizarEstadoTecnico() {
    var itens = [
      estado.tf ? estado.backend + ": agrupamento de cores em tensores" :
        MODO_SEGURO ? "Modo seguro: cálculo em JavaScript puro, sem aceleração por GPU (mesmo resultado, um pouco mais lento)" :
          "TensorFlow.js indisponível: cálculo em JavaScript puro",
      "Classificação por comparação com " + n1(D.referencia.perfis.usados, 0) + " perfis descritos por pedólogos (BDSolos, Embrapa), pelas frequências medidas e por um modelo de árvores de decisão treinado neles",
      MODELO ? "Modelo de fotos incluído (" + MODELO.classes.length + " classes, " + MODELO.n_amostras + " fotos" +
        (MODELO.metricas && MODELO.metricas.acuracia_validacao !== null ? ", acurácia de validação " + pct(MODELO.metricas.acuracia_validacao) : "") + ")" : null,
      D.fichas.length + " fichas Munsell · " + Object.keys(D.classes).length + " classes do SiBCS · " + Object.keys(D.culturas).length + " culturas",
      D.fonte_biomas
    ];
    $("estado-tecnico").innerHTML = itens.filter(Boolean).map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("");
    $("sair-modo-seguro").hidden = !(MODO_SEGURO && window.GeoAndroid && GeoAndroid.modoSeguro);
  }
  function preencherSobre() {
    $("acerto-geral").innerHTML = Telas.acertoGeral();
    $("autor-nome").textContent = A.autor;
    $("autor-orcid").textContent = A.orcid; $("autor-orcid").href = A.orcid_url;
    $("autor-whatsapp").textContent = A.whatsapp; $("autor-whatsapp-link").href = A.whatsapp_url;
    $("pedir-chave").href = A.whatsapp_url;
    $("autor-site").href = A.site;
    $("versao").textContent = A.app + " v" + A.versao + " · motor " + GeoMotor.VERSAO_MOTOR + " · " + A.autor;
    $("rodape-versao").textContent = A.app + " v" + A.versao;
    atualizarEstadoTecnico();
    atualizarEstadoToken();
  }
  var CHAVE_TOKEN = "geomaker_token_inmet";
  function tokenInmet() { try { return localStorage.getItem(CHAVE_TOKEN) || ""; } catch (e) { return ""; } }
  function atualizarEstadoToken() {
    $("estado-token").textContent = (tokenInmet() ? "Token salvo neste aparelho. " : "Nenhum token salvo: a chuva medida vem do arquivo de dados históricos do INMET (publicado mais ou menos uma vez por mês). ") +
      "O token fica só aqui: não vai para o laudo, para os registros nem para a pesquisa.";
  }

  // ---------------------------------------------------------------- eventos --
  $("entrada-camera").addEventListener("change", function (e) { carregarArquivo(e.target.files[0], true); e.target.value = ""; });
  $("entrada-galeria").addEventListener("change", function (e) { carregarArquivo(e.target.files[0], false); e.target.value = ""; });
  $("area").addEventListener("input", function () { $("valor-area").textContent = $("area").value + "%"; desenharPrevia(); });
  $("usar-branco").addEventListener("change", function () {
    $("dica-branco").textContent = !$("usar-branco").checked ? "Correção desligada: vale a cor que o celular registrou, e ela pesa menos na classificação." :
      estado.refBranco ? Telas.TEXTOS.tocada : "Toque na folha branca na foto.";
    atualizarAcerto();
  });
  ["folha-camera", "folha-galeria"].forEach(function (id) { $(id).addEventListener("change", function (e) { carregarFolha(e.target.files[0]); e.target.value = ""; }); });
  grupoRadio($("grupo-luz"), "data-luz", function (v) {
    estado.luz = v; estado.luzTocada = true;
    $("origem-luz").hidden = true;
    medirFolha();
  });
  $("abrir-calibracao").addEventListener("click", function () { telaCalibracao.abrir(); });
  $("confirmar-aparelho").addEventListener("change", atualizarAcerto);
  $("previa").addEventListener("click", tocarPrevia);
  ["lat", "lon"].forEach(function (id) { $(id).addEventListener("input", function () { estado.precisaoGPS = null; atualizarBioma(); atualizarAcerto(); }); });
  ["argila-a", "argila-b"].forEach(function (id) { $(id).addEventListener("input", atualizarAcerto); });
  $("usar-gps").addEventListener("click", usarGPS);
  grupoRadio($("grupo-umidade"), "data-umidade", function (v) { estado.umidade = v; atualizarAcerto(); });
  grupoRadio($("grupo-horizonte"), "data-horizonte", function (v) { estado.horizonte = v; atualizarAcerto(); });
  $("ajuda-horizonte").addEventListener("click", function () {
    var t = $("texto-horizonte"); t.hidden = !t.hidden; this.setAttribute("aria-expanded", String(!t.hidden));
  });
  // perguntas de campo: todas pela mesma escuta (o texto delas vem dos dados)
  $("painel-amostra").addEventListener("click", function (ev) {
    var aj = ev.target.closest("[data-ajuda]"), op = ev.target.closest("button[data-campo]");
    if (aj) { var t = $(aj.getAttribute("data-ajuda")); t.hidden = !t.hidden; aj.setAttribute("aria-expanded", String(!t.hidden)); }
    if (op) {
      estado.campo[op.getAttribute("data-campo")] = op.getAttribute("data-nivel");
      marcarRadio(op.closest("[role=radiogroup]"), "data-nivel", op.getAttribute("data-nivel"));
      atualizarAcerto();
    }
  });
  $("limpar-campo").addEventListener("click", limparCampo);
  $("analisar").addEventListener("click", analisar);
  $("resultado").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-cultura]");
    if (b) {
      estado.cultura = b.getAttribute("data-cultura");
      document.querySelectorAll("[data-cultura]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      renderizarCorrecao();
      telaAgua.atualizar();
      guardarResultado();
      $("correcao").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    var bt = ev.target.closest("[data-acao]"), acao = bt ? bt.getAttribute("data-acao") : "";
    if (acao === "laudo") baixarLaudo(bt);
    if (acao === "compartilhar") compartilharLaudo();
    if (acao === "aprovar") aprovarESeguir();
    if (acao === "consultar-meteo") consultarMeteo("coleta");
    if (acao === "secoes") irPara("atalhos");
    if (acao === "nova") { $("resultado").hidden = true; window.scrollTo({ top: 0, behavior: "smooth" }); }
    var at = ev.target.closest("[data-ir]");
    if (at) irPara(at.getAttribute("data-ir"));
    if (ev.target.id === "abrir-onr") abrirONR();
    if (ev.target.id === "territorio-levantar") levantarTerritorio(true);
    var mm = ev.target.closest("[data-meteo-modo]");
    if (mm) trocarModoMeteo(mm.getAttribute("data-meteo-modo"));
    if (ev.target.id === "meteo-consultar") consultarMeteo(estado.meteo ? estado.meteo.modo : "coleta");
    if (ev.target.id === "meteo-aprovar") aprovarMeteo();
  });
  Guardados.FORMULARIO.forEach(function (id) {
    $(id).addEventListener("change", function () { if (atualizarDocumento()) { renderizarCorrecao(); telaAgua.atualizar(); guardarResultado(); } });
  });
  // mudança depois da análise atualiza o registro de laboratório da análise mostrada (com histórico)
  FORM_LAB.concat(FORM_BAIXO).forEach(function (p) {
    $(p[0]).addEventListener("change", function () { if (estado.resultado && estado.formLabDe) gravarLabFormulario(); else avisarRecusadosLab(); });
  });

  $("resultado").addEventListener("change", function (ev) {
    if (ev.target.id === "meteo-auto") {
      gravarJSON(CHAVE_METEO_AUTO, ev.target.checked);
      if (ev.target.checked && estado.meteo && !ultimaRevisao()) consultarMeteo("coleta");
      return;
    }
    if (ev.target.id !== "territorio-auto") return;
    gravarJSON(CHAVE_AUTO, ev.target.checked);
    if (ev.target.checked) levantarTerritorio(false);
  });
  $("resultado").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-consentimento]");
    if (b) definirConsentimento(b.getAttribute("data-consentimento"));
  });
  $("nivel-consentimento").addEventListener("change", function () { definirConsentimento(this.value); });
  $("exportar-banco").addEventListener("click", exportarBanco);
  $("exportar-auditoria").addEventListener("click", function () { exportarAuditoria("json"); });
  $("exportar-variaveis").addEventListener("click", function () { exportarAuditoria("csv"); });
  $("exportar-dicionario").addEventListener("click", function () { exportarAuditoria("dicionario"); });
  $("enviar-agora").addEventListener("click", function () {
    if (window.GeoAndroid && GeoAndroid.enviarAgora) GeoAndroid.enviarAgora();
  });
  $("sair-modo-seguro").addEventListener("click", function () {
    if (window.GeoAndroid && GeoAndroid.modoSeguro) GeoAndroid.modoSeguro(false);  // o APK reabre a página no modo normal
  });
  $("abrir-creditos").addEventListener("click", function () { abrirCreditos(""); });
  $("resgatar").addEventListener("click", resgatar);
  $("chave").addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); resgatar(); } });

  $("aba-amostra").addEventListener("click", function () { mostrarAba("amostra"); });
  $("aba-lote").addEventListener("click", function () { mostrarAba("lote"); });
  $("aba-estatistica").addEventListener("click", function () { mostrarAba("estatistica"); });
  $("aba-credito").addEventListener("click", function () { mostrarAba("credito"); });
  $("lote-fotos").addEventListener("change", function (e) {
    lote.arquivos = Array.prototype.slice.call(e.target.files || []);
    mostrarErroLote("");
    atualizarBotaoLote();
  });
  $("lote-meta").addEventListener("change", function (e) { if (e.target.files[0]) lerMeta(e.target.files[0]); e.target.value = ""; });
  $("lote-modelo").addEventListener("click", function () { baixarArquivo("modelo_metadados.csv", "text/csv", MODELO_CSV); });
  $("lote-processar").addEventListener("click", processarLote);
  $("lote-csv").addEventListener("click", function () { exportarLote("csv"); });
  $("lote-geojson").addEventListener("click", function () { exportarLote("geojson"); });
  $("lote-pdf").addEventListener("click", function () { exportarLote("pdf"); });
  $("lote-md").addEventListener("click", function () { exportarLote("md"); });

  $("abrir-historico").addEventListener("click", abrirHistorico);
  $("lista-historico").addEventListener("click", function (ev) {
    var id = ev.target.getAttribute("data-abrir");
    if (id) abrirAnalise(id);
  });
  $("abrir-sobre").addEventListener("click", function () { atualizarResumoBanco(); $("sobre").showModal(); });
  $("salvar-token").addEventListener("click", function () {
    var v = $("token-inmet").value.trim();
    try { if (v) localStorage.setItem(CHAVE_TOKEN, v); } catch (e) { /* armazenamento indisponível */ }
    $("token-inmet").value = "";
    atualizarEstadoToken();
  });
  $("apagar-token").addEventListener("click", function () {
    try { localStorage.removeItem(CHAVE_TOKEN); } catch (e) { /* idem */ }
    atualizarEstadoToken();
  });
  $("hora-coleta").addEventListener("input", function () { estado.horaEditada = true; atualizarOrigemHora(); });
  $("obs").addEventListener("input", function () { if (atualizarDocumento() && estado.meteo && estado.meteo.hist) atualizarMeteo(); });
  document.querySelectorAll("[data-fechar]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
  document.querySelectorAll("dialog").forEach(function (d) { d.addEventListener("click", function (ev) { if (ev.target === d) d.close(); }); });
  $("exportar-csv").addEventListener("click", function () { exportarHistorico("csv"); });
  $("exportar-geojson").addEventListener("click", function () { exportarHistorico("geojson"); });
  $("limpar-historico").addEventListener("click", function () {
    if (!confirm("Apagar todas as análises salvas neste aparelho? Os créditos não são afetados.")) return;
    historico.gravar([]);
    banco.apagarResultados().then(abrirHistorico);
  });
  // M5: o sinal voltou com um resultado na tela
  window.addEventListener("online", function () {
    if (!estado.resultado || $("resultado").hidden) return;
    var t = territorioAtual(), m = estado.meteo;
    if (territorioAuto() && (!t || t.situacao === "sem_internet")) decidirMapas(false);
    if (meteoAuto() && m && m.hist && m.situacao === "sem_internet" && !ultimaRevisao()) consultarMeteo(m.modo);
  });
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest("a[data-externo]");
    if (a) { ev.preventDefault(); abrirExterno(a.href); }
  });

  Object.keys(D.classes).forEach(function (c) {
    var o = document.createElement("option");
    o.value = c; o.textContent = D.classes[c].nome + " (" + c + ")";
    $("classe-ref").appendChild(o);
  });
  $("nivel-consentimento").value = consentimento();
  $("enviar-agora").hidden = !(window.GeoAndroid && GeoAndroid.enviarAgora);
  var telaCalibracao = GeoTelaCalibracao.iniciar({ $: $, D: D, Motor: GeoMotor, Cal: Calibracao, T: Telas, Meteo: Meteo, banco: banco, lerArquivo: lerArquivo,
    abrirImagem: abrirImagem, grupoRadio: grupoRadio, marcarRadio: marcarRadio, versao: A.versao, luz: function () { return estado.luz; }, aoMudar: atualizarAcerto });
  var telaIntegrada = GeoTelaCruzamentos.iniciar({ $: $, contexto: contextoIntegrada, citar: citar });
  var telaHorta = GeoTelaHortalicas.iniciar({ $: $, contexto: contextoHorta, citar: citar, aoEscolher: function (escolha) { estado.horta = escolha; guardarResultado(); } });
  var telaMemorial = GeoTelaMemorial.iniciar({ $: $, contexto: function () { return estado.resultado ? contextoLaudo() : null; } });
  var telaCriterios = GeoTelaCriterios.iniciar({ $: $, contexto: function () { return estado.resultado ? contextoLaudo() : null; } });
  var telaAgua = GeoTelaAgua.iniciar({ $: $, banco: banco, marcarRadio: marcarRadio, contexto: contextoAgua,
    aoCalcular: function (agua) { telaIntegrada.atualizar(agua); telaHorta.atualizar(agua); telaCriterios.atualizar(); telaMemorial.atualizar(); },
    TABELAS: { agua: D.agua, solos: D.classes, culturas: D.culturas, bases: D.bases_agro, ajuste: D.ajuste_et0 } });
  var telaImovel = GeoTelaImovel.iniciar({ $: $, contexto: contextoImovel, baixar: baixarArquivo, levantar: function () { levantarTerritorio(true); } });
  desenharPerguntas();
  atualizarAcerto();
  telaCalibracao.carregar();
  preencherSobre();
  atualizarSaldo();
  // o TensorFlow.js entra depois que a página terminou de carregar (a tela já está em uso)
  if (document.readyState === "complete") iniciarTF();
  else window.addEventListener("load", function () { setTimeout(iniciarTF, 50); });
  if (PARAMS.get("recuperado") === "1") {
    if (window.GeoErros) {
      GeoErros.mostrar("o visualizador do sistema (WebView) falhou e o aplicativo foi reaberto" +
        (MODO_SEGURO ? " em modo seguro, sem aceleração por GPU" : ""), false);
    }
    // o aviso é só desta reabertura: tira a marca do endereço para não repetir ao girar a tela ou voltar ao app
    try { window.history.replaceState(null, "", window.location.pathname + (MODO_SEGURO ? "?seguro=1" : "")); } catch (e) { /* segue */ }
  }

  // Exposto para testes automatizados
  window.GeoApp = { estado: estado, laudo: laudo, carregarArquivo: carregarArquivo, lote: lote, banco: banco, credito: abaCredito };
})();
