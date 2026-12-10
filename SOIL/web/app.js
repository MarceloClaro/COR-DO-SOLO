/* GeoMaker Solo — interface do app offline (WebView do APK ou navegador). */
(function () {
  "use strict";

  var D = window.GEO_DADOS, MODELO = window.GEO_MODELO || null, A = D.autor;
  GeoMotor.iniciar(D);

  var $ = function (id) { return document.getElementById(id); };
  var estado = { imagem: null, refBranco: null, posBranco: null, umidade: "seco", textura: "", horizonte: "", precisaoGPS: null, resultado: null, cultura: null, tf: null, backend: "sem TensorFlow.js" };
  var MAX_ANALISE = 160;
  var ROTULO_HORIZONTE = { A: "A (superficial)", B: "B (subsuperficial)" };
  var ROTULO_TEXTURA = { arenosa: "arenosa", media: "média", argilosa: "argilosa", muito_argilosa: "muito argilosa" };
  var canvasAnalise = document.createElement("canvas");

  // ------------------------------------------------------------ utilidades --
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function n1(x, casas) { return Number(x).toLocaleString("pt-BR", { maximumFractionDigits: casas === undefined ? 1 : casas, minimumFractionDigits: casas === undefined ? 0 : casas }); }
  function pct(x) { return Math.round(100 * x) + "%"; }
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
  var armazenamento = {
    ler: function () { try { return JSON.parse(localStorage.getItem("geomaker_historico") || "[]"); } catch (e) { return []; } },
    gravar: function (l) { try { localStorage.setItem("geomaker_historico", JSON.stringify(l.slice(0, 100))); } catch (e) { /* sem armazenamento */ } }
  };

  // ------------------------------------------------------------ TensorFlow --
  function iniciarTF() {
    if (!window.tf) return;
    tf.setBackend("webgl").then(function (ok) {
      // GPUs de celular sem float32 perdem precisão: nesse caso usa a CPU
      if (!ok || !tf.env().getBool("WEBGL_RENDER_FLOAT32_CAPABLE")) return tf.setBackend("cpu");
      return true;
    }).catch(function () { return tf.setBackend("cpu"); }).then(function () {
      return tf.ready();
    }).then(function () {
      estado.tf = tf; estado.backend = "TensorFlow.js " + tf.version.tfjs + " (" + tf.getBackend() + ")";
      atualizarEstadoTecnico();
    }).catch(function () { estado.tf = null; atualizarEstadoTecnico(); });
  }

  // ------------------------------------------------------------------ foto --
  function carregarArquivo(arquivo) {
    if (!arquivo) return;
    mostrarErro("");
    var url = URL.createObjectURL(arquivo), img = new Image();
    img.onload = function () {
      estado.imagem = img; estado.refBranco = null; estado.posBranco = null;
      var esc_ = Math.min(1, MAX_ANALISE / Math.max(img.naturalWidth, img.naturalHeight));
      canvasAnalise.width = Math.max(1, Math.round(img.naturalWidth * esc_));
      canvasAnalise.height = Math.max(1, Math.round(img.naturalHeight * esc_));
      var cx = canvasAnalise.getContext("2d", { willReadFrequently: true });
      cx.imageSmoothingQuality = "high";
      cx.drawImage(img, 0, 0, canvasAnalise.width, canvasAnalise.height);
      $("area-previa").hidden = false;
      $("dica-foto").hidden = true;
      desenharPrevia();
      atualizarBotao();
    };
    img.onerror = function () { mostrarErro("Não foi possível abrir esta imagem."); };
    img.src = url;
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
      cx.lineWidth = Math.max(3, cv.width / 250); cx.strokeStyle = "#1f8a4c";
      cx.beginPath(); cx.arc(px, py, r, 0, 2 * Math.PI); cx.stroke();
    }
  }

  function tocarPrevia(ev) {
    if (!$("usar-branco").checked || !estado.imagem) return;
    var r = $("previa").getBoundingClientRect();
    var fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
    var cx = canvasAnalise.getContext("2d", { willReadFrequently: true });
    var x = Math.round(fx * (canvasAnalise.width - 1)), y = Math.round(fy * (canvasAnalise.height - 1));
    var x0 = Math.max(0, x - 2), y0 = Math.max(0, y - 2), x1 = Math.min(canvasAnalise.width, x + 3), y1 = Math.min(canvasAnalise.height, y + 3);
    var d = cx.getImageData(x0, y0, x1 - x0, y1 - y0).data, s = [0, 0, 0], n = d.length / 4;
    for (var i = 0; i < d.length; i += 4) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; }
    var ref = [s[0] / n, s[1] / n, s[2] / n];
    if (GeoMotor.rgbParaLab(ref[0], ref[1], ref[2])[0] < 55) {
      mostrarErro("O ponto tocado é escuro demais para ser papel branco. Toque no papel.");
      return;
    }
    mostrarErro("");
    estado.refBranco = ref; estado.posBranco = [fx, fy];
    $("dica-branco").textContent = "Referência de branco definida. Toque de novo para trocar.";
    desenharPrevia();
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

  function grupoRadio(container, atributo, aoMudar) {
    container.addEventListener("click", function (ev) {
      var b = ev.target.closest("button[role=radio]"); if (!b) return;
      container.querySelectorAll("button[role=radio]").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
      aoMudar(b.getAttribute(atributo));
    });
  }
  function atualizarBotao() { $("analisar").disabled = !estado.imagem; }

  // --------------------------------------------------------------- análise --
  function analisar() {
    mostrarErro("");
    if (!estado.imagem) return;
    var bt = $("analisar"); bt.disabled = true; bt.textContent = "Analisando…";
    setTimeout(function () {
      try {
        var c = coordenadas();
        var cx = canvasAnalise.getContext("2d", { willReadFrequently: true });
        var dadosImg = cx.getImageData(0, 0, canvasAnalise.width, canvasAnalise.height);
        var op = { larg: canvasAnalise.width, alt: canvasAnalise.height, canais: 4, lat: c.lat, lon: c.lon,
          umidade: estado.umidade, textura: estado.textura || null, area: Number($("area").value) / 100,
          k: 4, ref_branco: $("usar-branco").checked ? estado.refBranco : null, tf: estado.tf,
          horizonte: estado.horizonte || null, profundidade_cm: num($("profundidade").value) };
        if (MODELO) {
          var x = GeoMotor.caracteristicas(dadosImg.data, op);
          op.modelo_probs = GeoMotor.preverMLP(MODELO, x, estado.tf);
        }
        var res = GeoMotor.analisarPixels(dadosImg.data, op);
        estado.resultado = res;
        estado.cultura = res.culturas[0].nome;
        renderizar();
        salvarHistorico(res);
        $("resultado").scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        mostrarErro(e.message || String(e));
      }
      bt.disabled = false; bt.textContent = "Analisar solo";
    }, 30);
  }

  function analiseLab() {
    return { ph: num($("lab-ph").value), v_pct: num($("lab-v").value), ctc_t: num($("lab-t").value),
      argila: num($("lab-argila").value), m_pct: num($("lab-m").value) };
  }

  function amostraCor(rotulo, m) {
    return '<div class="cor"><div class="amostra" style="background:' + rgbCss(m.rgb) + '"></div><b>' +
      esc(GeoMotor.formatarMunsell(m.notacao)) + "</b>" + esc(rotulo) + "</div>";
  }

  function blocoIncerteza(inc) {
    if (!inc) return "";
    var mu = inc.munsell_umida, instavel = inc.estabilidade < 0.6;
    return '<div class="incerteza"><div class="classe-topo"><span>Estabilidade da classe</span><span>' + pct(inc.estabilidade) + "</span></div>" +
      '<div class="trilho' + (instavel ? " instavel" : "") + '"><span style="width:' + Math.max(2, 100 * inc.estabilidade) + '%"></span></div>' +
      '<p class="dica">Em ' + inc.n + " simulações do erro de cor da câmera, a classe ficou em 1º lugar em " + pct(inc.estabilidade) +
      " delas. Probabilidade entre " + pct(inc.prob_intervalo[0]) + " e " + pct(inc.prob_intervalo[1]) +
      "; cor úmida: valor " + n1(mu.v[0]) + "–" + n1(mu.v[1]) + ", croma " + n1(mu.c[0]) + "–" + n1(mu.c[1]) + " (90%).</p></div>";
  }

  function renderizar() {
    var r = estado.resultado, dom = r.grupos[0], top = r.classes[0], cl = D.classes[top.codigo], h = "";
    var medidaRot = r.entrada.umidade === "umido" ? "úmida (medida)" : "seca (medida)";
    h += '<section class="cartao resumo"><p class="sub">Classe mais provável (SiBCS)</p>' +
      '<p class="classe-principal">' + esc(top.nome) + " <small>(" + esc(top.codigo) + ")</small></p>" +
      '<p class="sub">' + pct(top.prob) + ' de probabilidade · confiança <span class="pill ' + esc(r.confianca) + '">' + esc(r.confianca) + "</span>" +
      (r.bioma.nome ? " · " + esc(r.bioma.nome) : "") + "</p>" +
      blocoIncerteza(r.incerteza) +
      '<p class="sub">' + esc(cl.descricao) + "</p>" +
      '<div class="cores">' +
      amostraCor(medidaRot, dom.medida) +
      amostraCor(r.entrada.umidade === "umido" ? "seca (estimada)" : "úmida (estimada)", r.entrada.umidade === "umido" ? dom.seca : dom.umida) +
      '<div class="cor"><div class="barra-cores" style="height:56px">' +
      r.grupos.map(function (g) { return '<span style="flex:' + g.prop + ";background:" + rgbCss(g.rgb) + '"></span>'; }).join("") +
      "</div><b>" + r.grupos.length + " cores</b>na foto</div></div></section>";

    if (r.alertas.length) h += '<section class="cartao">' + r.alertas.map(function (a) { return '<p class="alerta">' + esc(a) + "</p>"; }).join("") + "</section>";

    h += '<section class="cartao"><h2>Classificação provável</h2><div class="classes">' +
      r.classes.slice(0, 3).map(function (c) {
        return '<div class="classe"><div class="classe-topo"><span>' + esc(c.nome) + " (" + esc(c.codigo) + ")</span><span>" + pct(c.prob) + "</span></div>" +
          '<div class="trilho"><span style="width:' + Math.max(2, 100 * c.prob) + '%"></span></div>' +
          '<ul class="motivos">' + c.motivos.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul></div>";
      }).join("") + "</div>" +
      '<p class="dica">Outras possibilidades: ' + r.classes.slice(3, 7).map(function (c) { return esc(c.nome) + " " + pct(c.prob); }).join(" · ") + "</p></section>";

    var cp = r.composicao, q = r.quimica, ar = cp.argila.est, si = cp.silte.est, are = Math.max(0, 100 - ar - si);
    h += '<section class="cartao"><h2>Composição provável</h2>' +
      '<div class="granulo" role="img" aria-label="Argila ' + n1(ar, 0) + "%, silte " + n1(si, 0) + "%, areia " + n1(are, 0) + '%">' +
      '<span style="flex:' + ar + ';background:#8c3b1c">Argila ' + n1(ar, 0) + "%</span>" +
      '<span style="flex:' + si + ';background:#a77a52">Silte ' + n1(si, 0) + "%</span>" +
      '<span style="flex:' + are + ';background:#c9a227;color:#2a221d">Areia ' + n1(are, 0) + "%</span></div>" +
      '<table class="tabela"><tbody>' +
      "<tr><td>Grupo textural</td><td>" + esc(cp.grupo_textural) + "</td></tr>" +
      "<tr><td>Argila (faixa)</td><td>" + n1(cp.argila.min, 0) + "–" + n1(cp.argila.max, 0) + "%</td></tr>" +
      "<tr><td>Matéria orgânica</td><td>" + n1(cp.mo.min) + "–" + n1(cp.mo.max) + "%</td></tr>" +
      "<tr><td>pH em água</td><td>" + n1(q.ph.min) + "–" + n1(q.ph.max) + "</td></tr>" +
      "<tr><td>Saturação por bases (V%)</td><td>" + n1(q.v_pct.min, 0) + "–" + n1(q.v_pct.max, 0) + "%</td></tr>" +
      "<tr><td>CTC (T)</td><td>" + n1(q.ctc_t.min) + "–" + n1(q.ctc_t.max) + " cmolc/dm³</td></tr>" +
      "<tr><td>Saturação por alumínio (m%)</td><td>" + n1(q.m_pct.min, 0) + "–" + n1(q.m_pct.max, 0) + "%</td></tr>" +
      "<tr><td>Índice de avermelhamento</td><td>" + n1(r.indice_avermelhamento.valor) + "</td></tr>" +
      "</tbody></table>" +
      '<p class="sub">' + esc(r.indice_avermelhamento.interpretacao) + " " + esc(r.materia_organica_cor) + "</p>" +
      '<p class="dica">Faixas típicas das classes prováveis, não medições. Confirme com análise de laboratório.</p></section>';

    h += '<section class="cartao"><h2>Culturas e correção do solo</h2><p class="dica">Aptidão para ' + esc(top.nome) +
      (r.bioma.nome ? " no bioma " + esc(r.bioma.nome) : "") + '. Toque em uma cultura para ver a correção.</p><div class="culturas">' +
      r.culturas.map(function (c) {
        return '<button class="cultura" data-cultura="' + esc(c.nome) + '" aria-pressed="' + (c.nome === estado.cultura) + '"><span>' + esc(c.nome) +
          (c.motivos.length ? "<small>" + esc(c.motivos.slice(0, 2).join("; ")) + "</small>" : "") + '</span><span class="pill ' + esc(c.final) + '">' + esc(c.final) + "</span></button>";
      }).join("") + '</div><div id="correcao"></div></section>';

    h += '<section class="cartao"><div class="acoes">' +
      '<button class="botao primario" id="compartilhar">Compartilhar laudo</button>' +
      '<button class="botao" id="nova">Nova análise</button></div>' +
      '<p class="dica">Triagem por imagem: não substitui a descrição do perfil no campo nem a análise de laboratório.</p></section>';

    var sec = $("resultado"); sec.innerHTML = h; sec.hidden = false;
    renderizarCorrecao();
  }

  function renderizarCorrecao() {
    var r = estado.resultado, rec = GeoMotor.recomendar(r, estado.cultura, analiseLab(), num($("prnt").value) || 80, 20);
    estado.rec = rec;
    var cal = rec.calagem, h = '<div class="correcao"><h3>' + esc(rec.cultura) + "</h3>";
    h += '<p class="sub">Calagem (' + esc(cal.origem) + ')</p><p class="destaque">' + (cal.dose_t_ha > 0 ? n1(cal.dose_t_ha) + " t/ha de calcário" : "Não necessária") + "</p>";
    h += '<p class="sub">' + esc(cal.texto) + (cal.faixa_t_ha && cal.dose_t_ha > 0 ? " Faixa provável: " + n1(cal.faixa_t_ha[0]) + "–" + n1(cal.faixa_t_ha[1]) + " t/ha." : "") + "</p>";
    h += '<p class="dica">' + esc(cal.formula) + " · V1 = " + n1(cal.v1, 0) + "%, V2 = " + cal.v2 + "%, T = " + n1(cal.ctc_t) + ", PRNT = " + n1(cal.prnt, 0) + "%</p>";
    if (rec.gessagem) h += '<p class="sub"><b>Gessagem:</b> ' + esc(rec.gessagem.texto) + "</p>";
    h += '<table class="tabela"><tbody><tr><td>pH ideal</td><td>' + n1(rec.ph_ideal[0]) + "–" + n1(rec.ph_ideal[1]) + "</td></tr>" +
      "<tr><td>N (kg/ha)</td><td>" + esc(rec.npk.N) + "</td></tr><tr><td>P₂O₅ (kg/ha)</td><td>" + esc(rec.npk.P2O5) + "</td></tr>" +
      "<tr><td>K₂O (kg/ha)</td><td>" + esc(rec.npk.K2O) + "</td></tr><tr><td>Micronutrientes</td><td>" + esc(rec.micronutrientes.join(", ")) + "</td></tr></tbody></table>";
    h += '<p class="sub">' + esc(rec.observacao) + "</p><ul class=\"motivos\">" + rec.manejo.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul>";
    h += '<p class="dica">' + esc(rec.aviso) + "</p></div>";
    $("correcao").innerHTML = h;
  }

  // ----------------------------------------------------------------- laudo --
  function laudo() {
    var r = estado.resultado, rec = estado.rec, e = r.entrada, dom = r.grupos[0], cp = r.composicao, q = r.quimica, L = [];
    L.push("*Laudo de triagem de solo – " + A.app + "*");
    L.push("Data: " + new Date().toLocaleString("pt-BR"));
    L.push("Local: " + (e.lat !== null ? n1(e.lat, 5) + ", " + n1(e.lon, 5) : "não informado") + " · Bioma: " + (r.bioma.nome || "não identificado") + " (IBGE)");
    L.push("Amostra: " + (e.umidade === "umido" ? "úmida" : "seca") + " · Textura ao tato: " + (ROTULO_TEXTURA[e.textura] || "não informada"));
    L.push("Horizonte: " + (ROTULO_HORIZONTE[e.horizonte] || "não informado") + (e.profundidade_cm !== null ? " · " + n1(e.profundidade_cm, 0) + " cm" : ""));
    L.push("", "*Cor Munsell*");
    L.push("Predominante: " + GeoMotor.formatarMunsell(dom.medida.notacao) + " (" + pct(dom.prop) + " da área)");
    L.push("Úmida: " + GeoMotor.formatarMunsell(dom.umida.notacao) + " · Seca: " + GeoMotor.formatarMunsell(dom.seca.notacao));
    L.push("Índice de avermelhamento: " + n1(r.indice_avermelhamento.valor) + " – " + r.indice_avermelhamento.interpretacao);
    L.push("", "*Classe provável (SiBCS)*");
    r.classes.slice(0, 3).forEach(function (c, i) { L.push((i + 1) + ". " + c.nome + " (" + c.codigo + ") – " + pct(c.prob)); });
    L.push("Confiança: " + r.confianca + (r.incerteza ? " · estabilidade " + pct(r.incerteza.estabilidade) + " (" + r.incerteza.n + " simulações)" : ""));
    L.push("", "*Composição provável*");
    L.push("Argila ~" + n1(cp.argila.est, 0) + "% (" + n1(cp.argila.min, 0) + "–" + n1(cp.argila.max, 0) + "%) · Silte ~" + n1(cp.silte.est, 0) + "% · Areia ~" + n1(cp.areia.est, 0) + "%");
    L.push("Matéria orgânica " + n1(cp.mo.min) + "–" + n1(cp.mo.max) + "% · pH " + n1(q.ph.min) + "–" + n1(q.ph.max) + " · V% ~" + n1(q.v_pct.est, 0));
    L.push("", "*Culturas mais aptas:* " + r.culturas.slice(0, 6).map(function (c) { return c.nome + " (" + c.final + ")"; }).join(", "));
    if (rec) {
      L.push("", "*Correção para " + rec.cultura + "*");
      L.push("Calagem: " + rec.calagem.texto);
      if (rec.gessagem) L.push("Gessagem: " + rec.gessagem.texto);
      L.push("NPK (kg/ha): N " + rec.npk.N + " · P2O5 " + rec.npk.P2O5 + " · K2O " + rec.npk.K2O);
      L.push("Micronutrientes: " + rec.micronutrientes.join(", "));
    }
    L.push("", "Triagem por imagem: não substitui a descrição de campo nem a análise de laboratório.");
    L.push(A.app + " · " + A.autor + " · ORCID " + A.orcid + " · WhatsApp " + A.whatsapp);
    return L.join("\n");
  }

  // ------------------------------------------------------------- histórico --
  function r4(x, c) { return x === null || x === undefined ? null : Number(Number(x).toFixed(c === undefined ? 4 : c)); }
  function salvarHistorico(r) {
    var l = armazenamento.ler(), d = r.grupos[0], e = r.entrada, inc = r.incerteza, cl = r.classes;
    l.unshift({ data: new Date().toISOString(), motor: r.versao_motor, lat: e.lat, lon: e.lon,
      precisao_gps_m: e.lat !== null && estado.precisaoGPS !== null ? r4(estado.precisaoGPS, 0) : null, bioma: r.bioma.nome,
      horizonte: e.horizonte || null, profundidade_cm: e.profundidade_cm, umidade: e.umidade, textura: e.textura,
      balanco_branco: e.balanco_branco, classe: cl[0].nome, codigo: cl[0].codigo, prob: cl[0].prob,
      classe_2: cl[1].codigo, prob_2: cl[1].prob, classe_3: cl[2].codigo, prob_3: cl[2].prob, confianca: r.confianca,
      estabilidade: inc ? inc.estabilidade : null, prob_p05: inc ? inc.prob_intervalo[0] : null, prob_p95: inc ? inc.prob_intervalo[1] : null,
      munsell: d.medida.notacao, munsell_umida: d.umida.notacao, munsell_seca: d.seca.notacao,
      umida_hvc: [r4(d.umida.h, 3), r4(d.umida.v, 3), r4(d.umida.c, 3)], lab: d.lab.map(function (x) { return r4(x, 2); }),
      cor: d.rgb.map(Math.round) });
    armazenamento.gravar(l);
  }
  function abrirHistorico() {
    var l = armazenamento.ler(), ul = $("lista-historico");
    ul.innerHTML = l.length ? l.map(function (i) {
      return '<li><span style="display:inline-block;width:14px;height:14px;border-radius:4px;vertical-align:-2px;background:' + rgbCss(i.cor) + '"></span> <b>' +
        esc(i.classe) + "</b> · " + pct(i.prob) + (i.estabilidade !== null && i.estabilidade !== undefined ? " · estab. " + pct(i.estabilidade) : "") +
        (i.horizonte ? " · hor. " + esc(i.horizonte) : "") + "<small>" + esc(new Date(i.data).toLocaleString("pt-BR")) + " · " + esc(GeoMotor.formatarMunsell(i.munsell)) +
        " · " + esc(i.bioma || "sem bioma") + (i.lat !== null ? " · " + n1(i.lat, 4) + ", " + n1(i.lon, 4) : "") + "</small></li>";
    }).join("") : "<li>Nenhuma análise salva ainda.</li>";
    $("historico").showModal();
  }
  // CSV no mesmo padrão do app Streamlit (vírgula como separador, ponto decimal),
  // pronto para planilha, R, Python ou QGIS.
  var COLUNAS = [
    ["data_hora_utc", "data"], ["motor_versao", "motor"], ["latitude", "lat"], ["longitude", "lon"], ["precisao_gps_m", "precisao_gps_m"],
    ["bioma", "bioma"], ["horizonte", "horizonte"], ["profundidade_cm", "profundidade_cm"], ["umidade", "umidade"], ["textura", "textura"],
    ["balanco_branco", "balanco_branco"], ["classe_1", "codigo"], ["nome_1", "classe"], ["prob_1", "prob"], ["classe_2", "classe_2"],
    ["prob_2", "prob_2"], ["classe_3", "classe_3"], ["prob_3", "prob_3"], ["confianca", "confianca"], ["estabilidade", "estabilidade"],
    ["prob_1_p05", "prob_p05"], ["prob_1_p95", "prob_p95"], ["munsell_medida", "munsell"], ["munsell_umida", "munsell_umida"],
    ["munsell_seca", "munsell_seca"]
  ];
  function valorCSV(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return String(r4(v));
    v = String(v); return /[,"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function csv() {
    var cab = COLUNAS.map(function (c) { return c[0]; }).concat(["umida_h", "umida_v", "umida_c", "L", "a", "b"]);
    var linhas = armazenamento.ler().map(function (i) {
      var hvc = i.umida_hvc || [null, null, null], lab = i.lab || [null, null, null];
      return COLUNAS.map(function (c) { return i[c[1]]; }).concat(hvc, lab).map(valorCSV).join(",");
    });
    return [cab.join(",")].concat(linhas).join("\n");
  }
  function geojson() {
    var feicoes = armazenamento.ler().filter(function (i) { return i.lat !== null && i.lon !== null; }).map(function (i) {
      var prop = {};
      COLUNAS.forEach(function (c) { if (c[0] !== "latitude" && c[0] !== "longitude") prop[c[0]] = i[c[1]] === undefined ? null : i[c[1]]; });
      return { type: "Feature", geometry: { type: "Point", coordinates: [i.lon, i.lat] }, properties: prop };
    });
    return JSON.stringify({ type: "FeatureCollection", features: feicoes });
  }

  // ----------------------------------------------------------------- sobre --
  function atualizarEstadoTecnico() {
    var itens = [
      estado.tf ? estado.backend + ": agrupamento de cores em tensores" : "TensorFlow.js indisponível: cálculo em JavaScript puro",
      MODELO ? "Modelo treinado incluído (" + MODELO.classes.length + " classes, " + MODELO.n_amostras + " fotos" +
        (MODELO.metricas && MODELO.metricas.acuracia_validacao !== null ? ", acurácia de validação " + pct(MODELO.metricas.acuracia_validacao) : "") + ")" :
        "Sem modelo treinado: classificação pelo motor de regras (cor Munsell + textura + bioma)",
      D.fichas.length + " fichas Munsell · " + Object.keys(D.classes).length + " classes do SiBCS · " + Object.keys(D.culturas).length + " culturas",
      D.fonte_biomas
    ];
    $("estado-tecnico").innerHTML = itens.map(function (i) { return "<li>" + esc(i) + "</li>"; }).join("");
  }
  function preencherSobre() {
    $("autor-nome").textContent = A.autor;
    $("autor-orcid").textContent = A.orcid; $("autor-orcid").href = A.orcid_url;
    $("autor-whatsapp").textContent = A.whatsapp; $("autor-whatsapp-link").href = A.whatsapp_url;
    $("autor-site").href = A.site;
    $("versao").textContent = A.app + " v" + A.versao + " · motor " + GeoMotor.VERSAO_MOTOR + " · " + A.autor;
    atualizarEstadoTecnico();
  }

  // ---------------------------------------------------------------- eventos --
  $("entrada-camera").addEventListener("change", function (e) { carregarArquivo(e.target.files[0]); e.target.value = ""; });
  $("entrada-galeria").addEventListener("change", function (e) { carregarArquivo(e.target.files[0]); e.target.value = ""; });
  $("area").addEventListener("input", function () { $("valor-area").textContent = $("area").value + "%"; desenharPrevia(); });
  $("usar-branco").addEventListener("change", function () {
    $("dica-branco").hidden = !$("usar-branco").checked;
    $("dica-branco").textContent = estado.refBranco ? "Referência de branco definida. Toque de novo para trocar." : "Toque no papel branco na foto.";
  });
  $("previa").addEventListener("click", tocarPrevia);
  ["lat", "lon"].forEach(function (id) { $(id).addEventListener("input", function () { estado.precisaoGPS = null; atualizarBioma(); }); });
  $("usar-gps").addEventListener("click", usarGPS);
  grupoRadio($("grupo-umidade"), "data-umidade", function (v) { estado.umidade = v; });
  grupoRadio($("grupo-horizonte"), "data-horizonte", function (v) { estado.horizonte = v; });
  $("ajuda-horizonte").addEventListener("click", function () {
    var t = $("texto-horizonte"); t.hidden = !t.hidden; this.setAttribute("aria-expanded", String(!t.hidden));
  });
  grupoRadio(document.querySelector(".fichas"), "data-textura", function (v) { estado.textura = v; });
  $("ajuda-tato").addEventListener("click", function () {
    var t = $("texto-tato"); t.hidden = !t.hidden; this.setAttribute("aria-expanded", String(!t.hidden));
  });
  $("analisar").addEventListener("click", analisar);
  $("resultado").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-cultura]");
    if (b) {
      estado.cultura = b.getAttribute("data-cultura");
      document.querySelectorAll("[data-cultura]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      renderizarCorrecao();
      $("correcao").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    if (ev.target.id === "compartilhar") compartilhar("Laudo GeoMaker Solo", laudo());
    if (ev.target.id === "nova") { $("resultado").hidden = true; window.scrollTo({ top: 0, behavior: "smooth" }); }
  });
  ["lab-ph", "lab-v", "lab-t", "lab-argila", "lab-m", "prnt"].forEach(function (id) {
    $(id).addEventListener("change", function () { if (estado.resultado) renderizarCorrecao(); });
  });
  $("abrir-historico").addEventListener("click", abrirHistorico);
  $("abrir-sobre").addEventListener("click", function () { $("sobre").showModal(); });
  document.querySelectorAll("[data-fechar]").forEach(function (b) { b.addEventListener("click", function () { b.closest("dialog").close(); }); });
  document.querySelectorAll("dialog").forEach(function (d) { d.addEventListener("click", function (ev) { if (ev.target === d) d.close(); }); });
  $("exportar-csv").addEventListener("click", function () { compartilhar("Histórico GeoMaker Solo (CSV)", csv()); });
  $("exportar-geojson").addEventListener("click", function () {
    var g = geojson();
    if (JSON.parse(g).features.length === 0) { alert("Nenhuma análise com coordenadas no histórico."); return; }
    compartilhar("Pontos GeoMaker Solo (GeoJSON)", g);
  });
  $("limpar-historico").addEventListener("click", function () {
    if (confirm("Apagar todas as análises salvas neste aparelho?")) { armazenamento.gravar([]); abrirHistorico(); }
  });
  document.addEventListener("click", function (ev) {
    var a = ev.target.closest("a[data-externo]");
    if (a) { ev.preventDefault(); abrirExterno(a.href); }
  });

  preencherSobre();
  iniciarTF();

  // Exposto para testes automatizados
  window.GeoApp = { estado: estado, laudo: laudo, carregarArquivo: carregarArquivo };
})();
