/* GeoMaker Solo — aviso de erro.
 * É o primeiro script da página e não depende de nenhum outro: se algo falhar na carga ou durante o uso,
 * a pessoa vê o que houve e como avisar o autor, em vez de uma tela em branco ou de um botão que não responde.
 * Autor: Prof. Marcelo Claro · ORCID 0000-0001-8996-2887.
 */
(function () {
  "use strict";

  var AUTOR = "Prof. Marcelo Claro", CONTATO = "https://wa.me/5588981587145", APP = "GeoMaker Solo";
  var caixa = null, ultimo = "", carregou = false;

  function dados() {
    try { return (window.GEO_DADOS && window.GEO_DADOS.autor) || {}; } catch (e) { return {}; }
  }
  function identificacao() {
    var a = dados();
    return (a.app || APP) + (a.versao ? " " + a.versao : "");
  }
  function texto(v) {
    if (v === null || v === undefined) return "";
    try { return String(v && v.message ? v.message : v); } catch (e) { return ""; }
  }
  function el(tag, classe, conteudo) {
    var e = document.createElement(tag);
    if (classe) e.className = classe;
    if (conteudo) e.textContent = conteudo;
    return e;
  }
  function abrir(url) {
    try {
      if (window.GeoAndroid && window.GeoAndroid.abrirLink) { window.GeoAndroid.abrirLink(url); return; }
    } catch (e) { /* segue pelo navegador */ }
    window.open(url, "_blank", "noopener");
  }

  /* inicio = true: o app não chegou a funcionar (falha de carga). Caso contrário, o erro foi numa ação e o app segue aberto. */
  function mostrar(detalhe, inicio, trocar) {
    detalhe = texto(detalhe).slice(0, 300) || "erro sem descrição";
    if (/^ResizeObserver loop/.test(detalhe)) return;  // aviso inofensivo do navegador
    if (!document.body) {  // ainda lendo a página: mostra quando o corpo existir
      document.addEventListener("DOMContentLoaded", function () { mostrar(detalhe, inicio, trocar); });
      return;
    }
    // a primeira causa de uma falha de partida fica na tela; erro repetido não redesenha o aviso
    if (aberto() && !trocar && (deInicio() || ultimo === detalhe)) return;
    ultimo = detalhe;
    if (!caixa) {
      caixa = el("div", "aviso-erro");
      caixa.id = "aviso-erro";
      caixa.setAttribute("role", "alert");
      // o essencial do visual vai embutido: o aviso precisa aparecer mesmo que a folha de estilo não carregue
      caixa.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:50;max-width:560px;margin:0 auto;" +
        "padding:14px 16px;border-radius:14px;border:2px solid #b3261e;background:#fff8f6;color:#2a221d;" +
        "box-shadow:0 8px 28px rgba(0,0,0,.28);font:15px/1.45 system-ui,sans-serif";
      document.body.appendChild(caixa);
    }
    caixa.setAttribute("data-inicio", inicio ? "1" : "0");
    while (caixa.firstChild) caixa.removeChild(caixa.firstChild);

    var id = identificacao(), a = dados();
    var titulo = el("p", "aviso-titulo", inicio ? "O aplicativo não conseguiu iniciar" : "Algo deu errado nesta ação");
    titulo.style.cssText = "margin:0 0 4px;font-weight:700;font-size:16px";
    var corpo = el("p", "", inicio
      ? "Toque em Recarregar. Se continuar assim, instale a versão mais recente por cima desta (os seus dados ficam guardados) e avise o autor."
      : "O aplicativo continua aberto e os seus dados estão guardados. Tente de novo; se o erro se repetir, avise o autor.");
    corpo.style.margin = "0 0 6px";
    var tecnico = el("p", "aviso-detalhe", id + " · " + detalhe);
    tecnico.style.cssText = "margin:0 0 10px;font-size:13px;color:#6b5d54;overflow-wrap:anywhere";

    var acoes = el("div", "aviso-acoes");
    acoes.style.cssText = "display:flex;flex-wrap:wrap;gap:8px";
    var estiloBotao = "flex:1 1 130px;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid #c9b8ab;" +
      "background:#fff;color:#2a221d;font:inherit;font-weight:600;text-align:center;text-decoration:none;cursor:pointer;" +
      "display:inline-flex;align-items:center;justify-content:center";
    var msg = id + " – erro: " + detalhe + " | aparelho: " + (navigator.userAgent || "").slice(0, 160);
    var avisar = el("a", "", "Avisar " + (a.autor || AUTOR) + " (WhatsApp)");
    avisar.href = (a.whatsapp_url || CONTATO) + "?text=" + encodeURIComponent(msg);
    avisar.target = "_blank"; avisar.rel = "noopener";
    avisar.setAttribute("data-avisar", "");
    avisar.style.cssText = estiloBotao + ";background:#1f8a4c;border-color:#1f8a4c;color:#fff";
    avisar.addEventListener("click", function (ev) { ev.preventDefault(); ev.stopPropagation(); abrir(avisar.href); });
    acoes.appendChild(avisar);
    if (inicio) {
      var recarregar = el("button", "", "Recarregar");
      recarregar.type = "button"; recarregar.setAttribute("data-recarregar", "");
      recarregar.style.cssText = estiloBotao;
      recarregar.addEventListener("click", function () { window.location.reload(); });
      acoes.appendChild(recarregar);
    } else {
      var fechar = el("button", "", "Fechar");
      fechar.type = "button"; fechar.setAttribute("data-dispensar", "");
      fechar.style.cssText = estiloBotao;
      fechar.addEventListener("click", function () { caixa.hidden = true; caixa.style.display = "none"; });
      acoes.appendChild(fechar);
    }
    caixa.appendChild(titulo); caixa.appendChild(corpo); caixa.appendChild(tecnico); caixa.appendChild(acoes);
    caixa.hidden = false; caixa.style.display = "";
  }

  function iniciou() { return !!window.GeoApp; }
  function aberto() { return !!caixa && !caixa.hidden; }
  function deInicio() { return !!caixa && caixa.getAttribute("data-inicio") === "1"; }

  // Erros de script (inclusive de sintaxe, em WebView antiga) e arquivos do app que não carregaram.
  window.addEventListener("error", function (ev) {
    var alvo = ev && ev.target;
    if (alvo && alvo !== window && alvo.tagName) {
      // script da página que não carregou impede a partida; depois que o app abriu (TensorFlow.js, opcional), não
      if (alvo.tagName === "SCRIPT" && !iniciou()) mostrar("não carregou o arquivo " + String(alvo.getAttribute("src") || ""), true);
      return;  // imagem ou estilo que falhou não impede o uso
    }
    var onde = ev && ev.filename ? " (" + String(ev.filename).split("/").pop() + ":" + (ev.lineno || 0) + ")" : "";
    mostrar(texto(ev && (ev.error || ev.message)) + onde, !carregou || !iniciou());
  }, true);
  window.addEventListener("unhandledrejection", function (ev) {
    mostrar(texto(ev && ev.reason), !iniciou() && carregou);
  });
  // Página carregada sem o app no ar: algo impediu a partida e nenhum erro chegou até aqui.
  window.addEventListener("load", function () {
    carregou = true;
    setTimeout(function () {
      if (!iniciou()) mostrar(ultimo || "o aplicativo não respondeu ao abrir", true);
      else if (aberto() && deInicio()) mostrar(ultimo, false, true);  // houve erro na carga, mas o app abriu
    }, 0);
  });

  window.GeoErros = { mostrar: mostrar };
})();
