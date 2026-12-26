/*
 * GeoMaker Solo – diálogo "Calibrar este celular" (docs/CALIBRACAO_ESPEC.md, seções 4 e 7).
 *
 * Com cores conhecidas fotografadas junto da folha branca (fichas da carta de Munsell ou a cartela de 24 cores), mede o erro
 * deste celular, escolhe a correção e a guarda na loja "calibracoes". As contas ficam em GeoCalibracao e os trechos de tela em
 * GeoTelas; aqui ficam só as fotos, os toques e a gravação. Autor: Prof. Marcelo Claro.
 */
(function (raiz) {
  "use strict";

  var LADO = 640, DESVIO_MAX = 4, DISTANCIA_MAX = 25;
  var DICAS = {
    munsell: "Abra a carta de Munsell para solos e fotografe uma página com a folha branca ao lado. Também serve o próprio solo, se a cor dele foi lida na carta. " +
      "São 6 cores no mínimo, umas claras e outras escuras; com 12 ou mais, a correção pode ser melhor.",
    cartela: "Use uma cartela ColorChecker Classic de 24 cores, com a folha branca ao lado. Sem reflexo: incline a cartela até o brilho sumir."
  };

  /* dep: { $, D, Motor, Cal, T, Meteo, banco, lerArquivo, abrirImagem, grupoRadio, marcarRadio, versao, luz(), aoMudar() } */
  function iniciar(dep) {
    var $ = dep.$, T = dep.T, Cal = dep.Cal, Motor = dep.Motor, cv = $("previa-calibracao"), limpa = document.createElement("canvas");
    var st = { perfis: [], pares: [], fotos: 0, camera: null, luz: "ar_livre", origem: "munsell", foto: null, ajuste: null };
    var fichas = T.opcoesMunsell(dep.D.fichas);

    function erro(msg) { $("erro-calibracao").textContent = msg || ""; $("erro-calibracao").hidden = !msg; }
    function passo(msg) { $("passo-calibracao").textContent = msg; }
    function cor(nome) { return getComputedStyle(document.documentElement).getPropertyValue(nome).trim(); }
    function labDaFicha(notacao) {
      var f = dep.D.fichas.filter(function (x) { return x.n === notacao; })[0];
      return Motor.rgbParaLab(f.rgb[0], f.rgb[1], f.rgb[2]);
    }
    function distancia(a, b) { return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2)); }

    // ------------------------------------------------------------- calibrações guardadas --
    function ativo() { return st.perfis.filter(function (p) { return p.ativa; })[0] || null; }
    function carregar() {
      return dep.banco.listarCalibracoes("aparelho").then(function (l) { st.perfis = l.reverse(); lista(); dep.aoMudar(); });
    }
    function lista() {
      $("lista-calibracoes").innerHTML = st.perfis.map(function (p) {
        return "<li>" + T.perfil(p) + '<div class="acoes"><button type="button" class="botao" data-usar="' + p.id + '">' + (p.ativa ? "Parar de usar" : "Usar") +
          '</button><button type="button" class="botao" data-apagar="' + p.id + '">Apagar</button></div></li>';
      }).join("");
    }
    function trocarUso(id) {
      return Promise.all(st.perfis.map(function (p) {
        var novo = p.id === id && !p.ativa, mudou = p.ativa !== novo;
        p.ativa = novo;
        return mudou ? dep.banco.salvarCalibracao(p) : null;
      })).then(carregar);
    }

    // ------------------------------------------------------------------- foto e toques --
    function novaFoto(arquivo) {
      if (!arquivo) return;
      erro("");
      Promise.all([dep.lerArquivo(arquivo), dep.abrirImagem(arquivo)]).then(function (x) {
        var cam = Cal.camera(dep.Meteo.tagsExif(new Uint8Array(x[0]))), img = x[1];
        if (st.pares.length && st.camera && st.camera.modelo && cam.modelo && cam.modelo !== st.camera.modelo) {
          erro("Esta foto é de outro celular (" + cam.nome + "). Use o mesmo aparelho em todas as fotos da calibração.");
          return;
        }
        if (cam.modelo || !st.camera) st.camera = cam;
        var e = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight)), cx = limpa.getContext("2d", { willReadFrequently: true });
        limpa.width = Math.max(1, Math.round(img.naturalWidth * e)); limpa.height = Math.max(1, Math.round(img.naturalHeight * e));
        cx.imageSmoothingQuality = "high";
        cx.drawImage(img, 0, 0, limpa.width, limpa.height);
        var d = cx.getImageData(0, 0, limpa.width, limpa.height);
        st.fotos++;
        st.foto = { id: st.fotos, rgb: d.data, larg: d.width, alt: d.height, canais: 4, folha: null, ganhos: null, ponto: null, lida: null, cantos: [] };
        $("area-calibracao").hidden = false;
        marcarFolha(Cal.acharFolha(d.data, st.foto));
      }, function (e) { erro(e.message); });
    }
    function marcarFolha(achada) {
      var f = st.foto, s = T.folhaNaFoto(achada, null, false);
      f.folha = s.usar ? achada : null;
      f.ganhos = s.usar ? Motor.ganhosBranco(achada.ref, st.luz) : null;
      f.ponto = null; f.lida = null; f.cantos = [];
      if (achada && !s.usar) erro(s.texto);
      proximoPasso();
    }
    function proximoPasso() {
      var f = st.foto, munsell = st.origem === "munsell";
      $("dica-origem-cores").textContent = DICAS[st.origem];
      $("remarcar-folha").hidden = !f || !f.folha;
      $("escolha-ficha").hidden = $("adicionar-cor").hidden = !(f && f.lida);
      if (!f) return;
      if (!f.folha) passo("Toque na folha branca na foto.");
      else if (munsell) passo(f.lida ? "Cor lida na foto: " + Motor.formatarMunsell(Motor.munsellDeLab(f.lida.lab).notacao) + ". Escolha a cor da carta e adicione." :
        "Confira se o círculo está na folha de sulfite, e não na página da carta. Depois toque no meio de uma ficha, ou no solo.");
      else passo(f.cantos.length ? "Faltam " + (4 - f.cantos.length) + " cantos." : "Confira se o círculo está na folha de sulfite. Depois toque no centro das quatro cores dos cantos da cartela.");
      desenhar();
    }
    function anel(cx, p, tinta) {
      var r = Math.max(9, cv.width / 40);
      cx.beginPath(); cx.arc(p[0] * cv.width, p[1] * cv.height, r, 0, 2 * Math.PI);
      cx.lineWidth = Math.max(5, cv.width / 130); cx.strokeStyle = "#fff"; cx.stroke();
      cx.lineWidth = Math.max(3, cv.width / 220); cx.strokeStyle = tinta; cx.stroke();
    }
    function desenhar() {
      var f = st.foto, cx = cv.getContext("2d");
      cv.width = f.larg; cv.height = f.alt;
      cx.drawImage(limpa, 0, 0);
      if (f.folha) anel(cx, [f.folha.x, f.folha.y], cor("--alta"));
      if (f.ponto) anel(cx, f.ponto, cor("--acento"));
      f.cantos.forEach(function (p) { anel(cx, p, cor("--acento")); });
    }
    function tocar(ev) {
      var f = st.foto, r = cv.getBoundingClientRect(), p = [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height];
      if (!f) return;
      erro("");
      if (!f.folha) {
        var achada = Cal.folhaNoPonto(f.rgb, f, p[0], p[1]);
        if (!achada) { erro(dep.D.calibracao.textos.ponto_escuro + " Toque na folha."); return; }
        marcarFolha(achada);
      } else if (st.origem === "munsell") {
        f.ponto = p;
        f.lida = Cal.corNoPonto(f.rgb, f, p[0], p[1]);
        if (f.lida.desvio > DESVIO_MAX) erro("A cor varia muito em volta deste ponto. Toque no meio da ficha, longe da borda.");
        sugerirFicha(Motor.munsellDeLab(f.lida.lab).notacao);
        proximoPasso();
      } else {
        f.cantos.push(p);
        if (f.cantos.length === 4) lerCartela(); else proximoPasso();
      }
    }

    // --------------------------------------------------------------------- cores lidas --
    function opcoes(lista) { return lista.map(function (v) { return '<option value="' + v + '">' + v.replace(".", ",") + "</option>"; }).join(""); }
    function preencherValores() { $("ficha-valor").innerHTML = opcoes(fichas.fichas[$("ficha-matiz").value]); }
    /* Deixa as listas perto da cor lida: a pessoa só ajusta. */
    function sugerirFicha(notacao) {
      fichas.matizes.some(function (m) {
        return fichas.fichas[m].some(function (v) {
          if (T.notacao(m, v) !== notacao) return false;
          $("ficha-matiz").value = m; preencherValores(); $("ficha-valor").value = v;
          return true;
        });
      });
    }
    function adicionar() {
      var f = st.foto, notacao = T.notacao($("ficha-matiz").value, $("ficha-valor").value), conhecida = labDaFicha(notacao), d = distancia(f.lida.lab, conhecida);
      erro(d > DISTANCIA_MAX ? "A cor lida está longe da ficha " + Motor.formatarMunsell(notacao) + " (ΔE " + Math.round(d) + "). Se escolheu a ficha errada, apague essa cor da lista." : "");
      st.pares.push({ nome: notacao, medida: f.lida.lab, conhecida: conhecida, foto: f.id, origem: "munsell" });
      f.ponto = null; f.lida = null;
      mudaramCores();
      proximoPasso();
    }
    function lerCartela() {
      var f = st.foto, r = Cal.lerCartela(f.rgb, f);
      if (r.ok) {
        st.pares = st.pares.concat(r.pares.map(function (p) { return { nome: p.nome, medida: p.medida, conhecida: p.conhecida, foto: f.id, origem: "cartela" }; }));
        mudaramCores();
        passo("Cartela lida: " + r.pares.length + " cores parecidas com as de solo. Tire outra foto, em outro ponto da luz, ou calcule a calibração.");
        desenhar();
      } else { f.cantos = []; proximoPasso(); erro(r.motivo); }
    }
    function mudaramCores() {
      var cartelas = {};
      st.ajuste = null;
      $("resultado-calibracao").innerHTML = "";
      $("guardar-calibracao").hidden = true;
      $("calcular-calibracao").hidden = $("dica-cores-calibracao").hidden = !st.pares.length;
      $("cores-calibracao").innerHTML = st.pares.map(function (p, i) {
        if (p.origem === "cartela") {
          if (cartelas[p.foto]) return "";
          cartelas[p.foto] = true;
          return "<li>Cartela de 24 cores, foto " + p.foto + ' <button type="button" class="link" data-tirar-foto="' + p.foto + '">apagar</button></li>';
        }
        var lida = Motor.labParaRgb(p.medida), certa = Motor.labParaRgb(p.conhecida);
        return "<li>" + [lida, certa].map(function (c) { return '<i class="mini-cor" style="background:rgb(' + c.map(Math.round).join(",") + ')"></i> '; }).join("") + "<b>" + Motor.formatarMunsell(p.nome) +
          '</b><br>foto ' + p.foto + ' <button type="button" class="link" data-tirar="' + i + '">apagar</button></li>';
      }).join("");
    }

    // ------------------------------------------------------------------ ajuste e gravação --
    function calcular() {
      st.ajuste = Cal.ajustar(st.pares);
      $("resultado-calibracao").innerHTML = T.ajuste(st.ajuste);
      $("guardar-calibracao").hidden = !st.ajuste.ok;
    }
    function guardar() {
      var a = st.ajuste, quando = new Date().toISOString(), c = st.camera || {};
      var perfil = { id: "aparelho_" + quando.replace(/\D/g, ""), tipo: "aparelho", criado_em: quando, ativa: true, camera: { fabricante: c.fabricante || null, modelo: c.modelo || null },
        nome: c.nome || null, luz: st.luz, modelo: a.modelo, A: a.A, b: a.b, sigma: a.sigma, erro_antes: a.erro_antes, erro_depois: a.erro_depois, delta_e_antes: a.delta_e_antes,
        delta_e_depois: a.delta_e_depois, n: a.n, n_fotos: a.n_fotos, deixados: a.deixados, faixa_L: a.faixa_L, candidatos: a.candidatos, pares: st.pares, app_versao: dep.versao };
      return Promise.all(st.perfis.filter(function (p) { return p.ativa; }).map(function (p) { p.ativa = false; return dep.banco.salvarCalibracao(p); }))
        .then(function () { return dep.banco.salvarCalibracao(perfil); }).then(function () { recomecar(); return carregar(); });
    }
    function recomecar() {
      st.pares = []; st.foto = null; st.camera = null; st.fotos = 0;
      $("area-calibracao").hidden = true;
      mudaramCores();
    }
    function abrir() {
      st.luz = dep.luz();
      dep.marcarRadio($("grupo-luz-calibracao"), "data-luz", st.luz);
      erro("");
      proximoPasso();
      $("calibracao").showModal();
    }

    $("ficha-matiz").innerHTML = opcoes(fichas.matizes);
    $("ficha-matiz").value = "5YR"; preencherValores();
    $("ficha-matiz").addEventListener("change", preencherValores);
    ["calibracao-camera", "calibracao-galeria"].forEach(function (id) { $(id).addEventListener("change", function (ev) { novaFoto(ev.target.files[0]); ev.target.value = ""; }); });
    cv.addEventListener("click", tocar);
    dep.grupoRadio($("grupo-origem-cores"), "data-origem", function (v) { st.origem = v; if (st.foto) { st.foto.ponto = st.foto.lida = null; st.foto.cantos = []; } proximoPasso(); });
    dep.grupoRadio($("grupo-luz-calibracao"), "data-luz", function (v) {
      st.luz = v;
      if (st.foto && st.foto.folha) marcarFolha(st.foto.folha);
    });
    $("adicionar-cor").addEventListener("click", adicionar);
    $("remarcar-folha").addEventListener("click", function () { erro(""); marcarFolha(null); });
    $("calcular-calibracao").addEventListener("click", calcular);
    $("guardar-calibracao").addEventListener("click", guardar);
    $("cores-calibracao").addEventListener("click", function (ev) {
      var i = ev.target.getAttribute("data-tirar"), foto = ev.target.getAttribute("data-tirar-foto");
      if (i === null && foto === null) return;
      st.pares = st.pares.filter(function (p, k) { return i !== null ? k !== Number(i) : !(p.origem === "cartela" && String(p.foto) === foto); });
      mudaramCores();
    });
    $("lista-calibracoes").addEventListener("click", function (ev) {
      var usar = ev.target.getAttribute("data-usar"), apagar = ev.target.getAttribute("data-apagar");
      if (usar) trocarUso(usar);
      if (apagar && confirm("Apagar esta calibração? As análises já feitas não mudam.")) dep.banco.apagarCalibracao(apagar).then(carregar);
    });
    return { abrir: abrir, ativo: ativo, carregar: carregar, estado: st };
  }

  raiz.GeoTelaCalibracao = { iniciar: iniciar };
})(typeof self !== "undefined" ? self : this);
