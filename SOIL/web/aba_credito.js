/*
 * GeoMaker Solo – aba Crédito rural (1.7.0).
 *
 * Dossiê de triagem documental para crédito rural: operação, ponto e território, evidências (só tipo, SHA-256, tamanho
 * e data), requisitos do perfil e do edital, calculadoras (solo e ZARC, irrigação, viabilidade), consultas online e a
 * minuta em PDF. As regras ficam em GeoAgro, as operações sobre o dossiê em GeoDossie e a minuta em GeoMinuta; aqui
 * ficam só a tela, as consultas e a gravação na loja "dossies". O app não aprova crédito: organiza o dossiê e faz
 * triagem. Especificação: docs/AGROTERRITORIAL_ESPEC.md, seção 11. Autor: Prof. Marcelo Claro.
 */
(function (raiz) {
  "use strict";

  /* dep: { $, esc, n1, num, banco, A (autor), D (dados), Agro, Dossie, Minuta, R, Territorio, Meteo, baixarArquivo,
   *        lerArquivo, sha256Bytes, diaLocal, aparelho, decodificar } */
  function iniciar(dep) {
    var $ = dep.$, esc = dep.esc, n1 = dep.n1, num = dep.num, banco = dep.banco, Ag = dep.Agro, G = dep.Dossie, Mi = dep.Minuta;
    var R = dep.R, Territorio = dep.Territorio, Meteo = dep.Meteo, REG = dep.D.agro, BASES = dep.D.bases_agro, AJUSTE = dep.D.ajuste_et0, APP = dep.A;
    var st = { d: null, sujo: false, novo: false, av: null, analises: [], dossies: [], analise: null, zarc: null, abertos: {}, ocupado: {}, carDigitado: false };
    var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
    var CAMPOS_MES = [["et0", "ET0 (mm)"], ["kc", "Kc"], ["chuva", "Chuva efetiva (mm)"], ["solo", "Contribuição do solo (mm)"]];
    var CAMPOS_PERIODO = [["receita", "Receita"], ["custo", "Custo"], ["investimento", "Investimento"], ["liberacao", "Liberação do crédito"],
      ["servico_divida", "Serviço da dívida"]];
    var CENARIOS = [
      { id: "preco", nome: "Preço 20% menor", preco: -20, producao: 0, custo: 0, atraso: 0 },
      { id: "producao", nome: "Produção 30% menor", preco: 0, producao: -30, custo: 0, atraso: 0 },
      { id: "custo", nome: "Custo 15% maior", preco: 0, producao: 0, custo: 15, atraso: 0 },
      { id: "atraso", nome: "Receita com um período de atraso", preco: 0, producao: 0, custo: 0, atraso: 1 }
    ];
    var SERIES = ["432", "13522", "20770"];   // meta Selic, IPCA em 12 meses e juros do crédito rural (seção 11.3)
    var PRODUTOS_PAM = [40122, 40112, 40124, 40119, 40330];
    var ROTULO_FONTE = { lista_mma: "lista do MMA/INPE", power: "NASA POWER", soilgrids: "SoilGrids", pam: "Produção Agrícola Municipal",
      sgs_432: "SGS 432", sgs_433: "SGS 433", sgs_13522: "SGS 13522", sgs_20770: "SGS 20770" };
    var TIPOS_CAR = { IRU: "imóvel rural", AST: "assentamento", PCT: "povos e comunidades tradicionais" };
    var SEM_INTERNET = "Sem internet agora: nada foi consultado. Tente quando houver sinal.";

    // ------------------------------------------------------------ utilidades --
    function agora() { return new Date().toISOString(); }
    function hoje() { return dep.diaLocal(agora()); }
    function aleatorio() {
      var b = new Uint8Array(3);
      if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
      else for (var i = 0; i < 3; i++) b[i] = Math.floor(Math.random() * 256);
      return Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("");
    }
    function objeto(x) { return x !== null && typeof x === "object" && !Array.isArray(x); }
    function finito(x) { return typeof x === "number" && isFinite(x); }
    function mensagem(e) { return e && e.message ? e.message : String(e); }
    function dataBR(iso) { return iso ? Ag.dataBR(String(iso).slice(0, 10)) : "—"; }
    function dataHora(iso) {
      var t = new Date(iso);
      if (!iso || isNaN(t.getTime())) return "—";
      var s = t.toISOString();
      return s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) + " " + s.slice(11, 16) + " UTC";
    }
    function rotulo(lista, id) {
      var a = null;
      (lista || []).forEach(function (x) { if (x.id === id) a = x.rotulo || x.nome; });
      return a;
    }
    function perfilDe(id) { var a = null; REG.perfis.forEach(function (p) { if (p.id === id) a = p; }); return a; }
    function aviso(el, texto, tipo) {
      var e = typeof el === "string" ? $(el) : el;
      if (e) e.innerHTML = texto ? '<p class="' + (tipo || "sub") + '" role="' + (tipo === "alerta" ? "alert" : "status") + '">' + esc(texto) + "</p>" : "";
    }
    function tabela(cab, linhas) {
      return '<div class="rolagem"><table class="tabela grade-tabela"><thead><tr>' + cab.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") +
        "</tr></thead><tbody>" + linhas.map(function (l) {
          return "<tr>" + l.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
    }
    function online(el) {
      if (navigator.onLine !== false) return true;
      aviso(el, SEM_INTERNET, "alerta");
      return false;
    }
    /* Muda o dossiê por uma função de GeoDossie; o erro (em português) aparece no lugar indicado. */
    function mudar(f, el) {
      try {
        st.d = f(st.d);
        st.sujo = true;
        if (el) aviso(el, "");
        atualizar();
        return true;
      } catch (e) {
        aviso(el || "cr-salvo", mensagem(e), "alerta");
        return false;
      }
    }
    function ocupar(chave, botao, f) {
      if (st.ocupado[chave]) return Promise.resolve();
      st.ocupado[chave] = true;
      if (botao) botao.disabled = true;
      return Promise.resolve().then(f).catch(function () { /* cada consulta mostra a própria falha */ }).then(function () {
        st.ocupado[chave] = false;
        if (botao) botao.disabled = false;
      });
    }
    /* Coordenadas do ponto do dossiê, ou da análise escolhida enquanto o território não foi consultado. */
    function coordenadas() {
      var l = st.d && st.d.levantamento;
      if (l && finito(l.lat) && finito(l.lon)) return { lat: l.lat, lon: l.lon };
      var g = st.analise && st.analise.registro;
      return g && finito(g.latitude) && finito(g.longitude) ? { lat: g.latitude, lon: g.longitude } : null;
    }
    function municipio() {
      var m = st.d && st.d.levantamento && st.d.levantamento.municipio;
      return m && /^\d{7}$/.test(String(m.ibge)) ? { nome: m.nome, uf: m.uf, ibge: String(m.ibge) } : null;
    }

    // ------------------------------------------------------------- consultas --
    /* Toda consulta vira resultado gravado em fontes (11.4): status diferente de 200, erro de rede ou corpo que não se
       lê é { situacao: "falha", motivo }. */
    function falha(motivo) { return { situacao: "falha", motivo: motivo }; }
    function buscarJSON(url) {
      return fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" }).then(function (r) {
        if (r.status !== 200) return { falha: "HTTP " + r.status };
        return r.text().then(function (t) {
          try { return { json: JSON.parse(t) }; } catch (e) { return { falha: "resposta que não se lê" }; }
        });
      }, function () { return { falha: "sem resposta pela rede" }; });
    }
    function buscarPadrao(url) {
      return Meteo.buscarPadrao(url).then(function (r) { return r; }, function (e) { return { falha: mensagem(e) }; });
    }
    function gravarFonte(id, url, quando, resultado) {
      st.d = G.fonte(st.d, id, url, quando, resultado, agora());
      st.sujo = true;
      atualizar();
    }

    // ------------------------------------------------------------- dossiês --
    function novo() {
      if (st.sujo && st.d && !confirm("Há alterações não salvas neste dossiê. Começar outro e descartá-las?")) return;
      carregarDossie(G.novo("mcr_2_9", agora(), aleatorio(), REG), false);
    }
    function carregarDossie(d, salvo) {
      st.d = G.normalizar(d);
      st.sujo = false;        // nada mudou desde a abertura (ou a criação)
      st.novo = !salvo;       // criado agora e ainda não gravado no banco
      st.abertos = {};
      st.carDigitado = false;
      st.analise = null;
      st.analises.forEach(function (a) { if (a.id === st.d.analise_id) st.analise = a; });
      preencherFormulario();
      atualizar();
    }
    function listarDossies() {
      return banco.listarDossies().then(function (l) {
        st.dossies = l;
        var el = $("cr-lista");
        if (!l.length) { el.innerHTML = '<p class="sub">Nenhum dossiê salvo neste aparelho.</p>'; return; }
        el.innerHTML = '<ul class="lista-historico">' + l.slice().reverse().map(function (x) {
          var p = perfilDe(x.perfil);
          return '<li><button class="link" data-abrir="' + esc(x.id) + '">' + esc(G.codigo(x)) + "</button><small>" + esc(p ? p.nome : x.perfil) +
            " · gravado em " + esc(dataHora(x.atualizado_em)) + "</small></li>";
        }).join("") + "</ul>";
      });
    }
    function listarAnalises() {
      return banco.listar().then(function (l) {
        st.analises = l.filter(function (a) { return a.registro && finito(a.registro.latitude) && finito(a.registro.longitude); });
        if (st.d) st.analises.forEach(function (a) { if (a.id === st.d.analise_id) st.analise = a; });
        preencherAnalises();
      });
    }
    function preencherAnalises() {
      var el = $("cr-analise");
      el.innerHTML = '<option value="">' + (st.analises.length ? "Escolha a análise do ponto" : "Nenhuma análise com coordenadas no aparelho") + "</option>" +
        st.analises.slice().reverse().map(function (a) {
          var g = a.registro, c = a.classificacao || {};
          return '<option value="' + esc(a.id) + '">' + esc((g.amostra || "sem identificação") + " · " + dataBR(dep.diaLocal(a.criado_em)) + " · " +
            (c.classe ? c.classe : "sem classe") + " · " + n1(g.latitude, 5) + ", " + n1(g.longitude, 5)) + "</option>";
        }).join("");
      el.value = st.analise ? st.analise.id : "";
    }
    function salvar() {
      var d = st.d;
      return banco.salvarDossie(d).then(function () {
        if (st.d === d) { st.sujo = false; st.novo = false; }
        mostrarSujo();
        aviso("cr-salvo", "Dossiê " + G.codigo(d) + " salvo no aparelho em " + dataHora(agora()) + ".");
        return listarDossies();
      });
    }

    // ------------------------------------------------------------ formulário --
    function opcoes(el, lista, vazio) {
      $(el).innerHTML = (vazio ? '<option value="">' + esc(vazio) + "</option>" : "") + lista.map(function (x) {
        return '<option value="' + esc(x[0]) + '">' + esc(x[1]) + "</option>";
      }).join("");
    }
    function montarFormularios() {
      opcoes("cr-perfil", REG.perfis.map(function (p) {
        var marca = p.situacao === "nao_carregado" ? " (requisitos não carregados)" :
          p.tipo === "estudo" && p.nome.indexOf("sem avaliação de crédito") < 0 ? " (sem avaliação de crédito)" : "";
        return [p.id, p.nome + marca];
      }));
      opcoes("cr-recursos", REG.recursos.map(function (r) { return [r.id, r.rotulo]; }), "não sei");
      opcoes("cr-finalidade", REG.finalidades.map(function (f) { return [f.id, f.rotulo]; }), "não informada");
      opcoes("cr-ev-tipo", REG.tipos_evidencia.map(function (t) { return [t.id, t.rotulo]; }));
      $("cr-irr-meses").innerHTML = MESES.map(function (m, i) {
        return "<tr><th scope=\"row\">" + esc(m) + "</th>" + CAMPOS_MES.map(function (c) {
          return '<td><input inputmode="decimal" data-mes="' + (i + 1) + '" data-campo="' + c[0] + '" aria-label="' + esc(c[1] + ", " + m) + '"></td>';
        }).join("") + '<td class="power" data-power="' + (i + 1) + '"></td></tr>';
      }).join("");
      montarPeriodos(3);
      $("cr-vb-cenarios").innerHTML = CENARIOS.map(function (c, i) {
        return '<tr data-cenario="' + c.id + '"><td><input data-cen="' + i + '" data-campo="nome" value="' + esc(c.nome) + '" aria-label="Nome do cenário"></td>' +
          ["preco", "producao", "custo", "atraso"].map(function (k) {
            return '<td><input inputmode="decimal" data-cen="' + i + '" data-campo="' + k + '" value="' + c[k] + '" aria-label="' + esc(k) + '"></td>';
          }).join("") + "</tr>";
      }).join("");
    }
    function montarPeriodos(n, valores) {
      var antes = valores || lerPeriodos(true);
      $("cr-vb-periodos").value = String(n);
      $("cr-vb-tabela").innerHTML = Array.apply(null, { length: n }).map(function (_, t) {
        return "<tr><th scope=\"row\">" + t + "</th>" + CAMPOS_PERIODO.map(function (c) {
          var v = antes[t] && antes[t][c[0]] !== undefined && antes[t][c[0]] !== null ? antes[t][c[0]] : "";
          return '<td><input inputmode="decimal" data-t="' + t + '" data-campo="' + c[0] + '" value="' + esc(v) + '" aria-label="' +
            esc(c[1] + ", período " + t) + '"></td>';
        }).join("") + "</tr>";
      }).join("");
    }
    function lerPeriodos(bruto) {
      var out = [];
      document.querySelectorAll("#cr-vb-tabela input").forEach(function (i) {
        var t = Number(i.dataset.t);
        out[t] = out[t] || {};
        out[t][i.dataset.campo] = bruto ? i.value : num(i.value);
      });
      return out;
    }
    function campo(id, v) { $(id).value = v === null || v === undefined ? "" : String(v).replace(".", ","); }
    function preencherFormulario() {
      var d = st.d, o = d.operacao;
      $("cr-perfil").value = d.perfil;
      $("cr-data").value = o.data || "";
      $("cr-recursos").value = o.recursos || "";
      $("cr-finalidade").value = o.finalidade || "";
      campo("cr-modulos", o.modulos_fiscais);
      $("cr-coletivo").value = o.coletivo === true ? "sim" : o.coletivo === false ? "nao" : "";
      $("cr-car").value = d.fontes.lista_mma && d.fontes.lista_mma.resultado && d.fontes.lista_mma.resultado.codigo_car || "";
      st.carDigitado = !!$("cr-car").value;
      preencherAnalises();
      // calculadoras: os campos voltam com o que foi calculado
      var s = d.calculos.solo && d.calculos.solo.entrada || {};
      ["areia", "silte", "argila"].forEach(function (k) { campo("cr-" + k, s[k]); });
      $("cr-metodo").value = s.metodo || "";
      campo("cr-tolerancia", s.tolerancia === undefined ? 1 : s.tolerancia);
      campo("cr-prof-topo", s.profundidade_cm ? s.profundidade_cm[0] : null);
      campo("cr-prof-base", s.profundidade_cm ? s.profundidade_cm[1] : null);
      var j = d.calculos.solo && d.calculos.solo.janela;
      if (j && j.cultura && st.zarc) $("cr-zarc-cultura").value = j.cultura;
      var ir = d.calculos.irrigacao && d.calculos.irrigacao.entrada || {}, porMes = {};
      (ir.meses || []).forEach(function (m) { porMes[m.mes] = m; });
      campo("cr-irr-area", ir.area_ha);
      campo("cr-irr-eficiencia", finito(ir.eficiencia) ? Math.round(ir.eficiencia * 1000) / 10 : 85);
      document.querySelectorAll("#cr-irr-meses input").forEach(function (i) {
        var m = porMes[i.dataset.mes], k = { et0: "et0_mm", kc: "kc", chuva: "chuva_efetiva_mm", solo: "contribuicao_solo_mm" }[i.dataset.campo];
        i.value = m && m[k] !== null && m[k] !== undefined ? String(m[k]).replace(".", ",") : "";
      });
      var vb = d.calculos.viabilidade && d.calculos.viabilidade.entrada;
      if (vb && Array.isArray(vb.periodos) && vb.periodos.length) {
        campo("cr-vb-taxa", finito(vb.taxa) ? Math.round(vb.taxa * 10000) / 100 : null);
        montarPeriodos(vb.periodos.length, vb.periodos.map(function (p) {
          var x = {};
          CAMPOS_PERIODO.forEach(function (c) { x[c[0]] = finito(p[c[0]]) ? String(p[c[0]]).replace(".", ",") : ""; });
          return x;
        }));
        (vb.cenarios || []).forEach(function (c, i) {
          document.querySelectorAll('#cr-vb-cenarios input[data-cen="' + i + '"]').forEach(function (inp) {
            var k = inp.dataset.campo, v = c[k];
            inp.value = k === "nome" ? v || "" : k === "atraso" ? String(v || 0) : String(Math.round((v || 0) * 10000) / 100).replace(".", ",");
          });
        });
      } else {
        campo("cr-vb-taxa", null);
        montarPeriodos(3, []);
      }
    }

    // ---------------------------------------------------------------- tela --
    function atualizar() {
      st.av = Ag.avaliarDossie(st.d, REG, hoje());
      mostrarCabecalho();
      mostrarPerfil();
      mostrarPonto();
      mostrarEvidencias();
      mostrarRequisitos();
      mostrarExtras();
      mostrarSolo();
      mostrarIrrigacao();
      mostrarViabilidade();
      mostrarResultado();
      mostrarSujo();
    }
    function mostrarSujo() {
      $("cr-sujo").textContent = st.sujo ? "Alterações não salvas" : st.novo ? "Dossiê novo, ainda não salvo" : "Tudo salvo";
      $("cr-sujo").className = st.sujo ? "selo-sujo" : st.novo ? "selo-novo" : "selo-salvo";
    }
    function mostrarCabecalho() {
      var p = perfilDe(st.d.perfil);
      $("cr-codigo").innerHTML = "Dossiê <b>" + esc(G.codigo(st.d)) + "</b> · " + esc(p ? p.nome : st.d.perfil) + " · criado em " +
        esc(dataHora(st.d.criado_em));
    }
    function mostrarPerfil() {
      var p = perfilDe(st.d.perfil), el = $("cr-perfil-info");
      if (!p) { el.textContent = ""; return; }
      var v = p.vigencia || {}, partes = [];
      if (p.tipo === "estudo") partes.push("Perfil de estudo: só as calculadoras, sem avaliação de crédito.");
      else if (p.situacao === "nao_carregado") partes.push("Os requisitos deste programa não estão no registro de normas: cadastre os do edital ou do banco em “Requisitos do edital”.");
      if (v.inicio) partes.push("Vigência " + (v.fim ? "de " + dataBR(v.inicio) + " a " + dataBR(v.fim) : "a partir de " + dataBR(v.inicio)) + ".");
      if (Array.isArray(p.inclui) && p.inclui.length) partes.push("Inclui: " + p.inclui.map(function (i) { var x = perfilDe(i); return x ? x.nome : i; }).join("; ") + ".");
      el.textContent = partes.join(" ");
    }
    function mostrarPonto() {
      var el = $("cr-ponto"), lev = st.d.levantamento, h = "";
      if (!lev) {
        el.innerHTML = '<p class="sub">Nenhum levantamento do território no dossiê. Escolha a análise do ponto' +
          (st.analise ? " e use “Consultar o território agora”." : ".") + "</p>";
        $("cr-modulos-car").textContent = "";
        return;
      }
      var m = municipio(), car = Ag.carDoPonto(lev), ctx = null;
      h += '<p class="sub">Levantamento de <b>' + esc(dataHora(lev.quando)) + "</b>" + (m ? " · " + esc(m.nome + " – " + m.uf) + " (IBGE " + esc(m.ibge) + ")" : "") +
        " · " + n1(lev.lat, 5) + ", " + n1(lev.lon, 5) + "</p>";
      if (m) {
        try { ctx = Ag.contextoMunicipio(m.ibge, BASES); } catch (e) { ctx = null; }
      }
      var linhas = [];
      if (ctx) {
        linhas.push(["Módulo fiscal", finito(ctx.mf_ha) ? n1(ctx.mf_ha, 2) + " ha" : "—"]);
        linhas.push(["Fração mínima de parcelamento", finito(ctx.fmp_ha) ? n1(ctx.fmp_ha, 2) + " ha" : "—"]);
        linhas.push(["Semiárido", ctx.semiarido ? "sim" : "não"]);
        linhas.push(["Área de atuação da SUDENE", ctx.sudene ? "sim" : "não"]);
      }
      if (car) {
        var doCar = lev.resultados.filter(function (x) { return x.id === "car"; })[0];
        linhas.push(["CAR do ponto", car.codigo + (doCar.consulta_em ? " (consulta de " + dataHora(doCar.consulta_em) + ")" : "")]);
        linhas.push(["Situação e tipo", (Ag.ROTULO_CAR[car.situacao] || car.situacao || "—") + " · " + (TIPOS_CAR[car.tipo] || car.tipo || "—")]);
        linhas.push(["Área declarada", finito(car.area_ha) ? n1(car.area_ha, 4) + " ha" : "—"]);
        linhas.push(["Módulos fiscais no CAR", finito(car.modulos_fiscais) ? n1(car.modulos_fiscais, 4) : "—"]);
        linhas.push(["Inscrição", dataBR(car.criado_em)]);
        if (ctx && finito(car.area_ha) && car.area_ha > 0 && finito(ctx.mf_ha)) {
          try {
            var cl = Ag.classeImovel(car.area_ha, ctx.mf_ha, ctx.fmp_ha);
            linhas.push(["Classe do imóvel", cl.rotulo + " · " + cl.modulos_texto + " módulos fiscais pela área"]);
            if (finito(car.modulos_fiscais) && car.modulos_fiscais > 0) {
              var cf = Ag.conferirModulosCar(car.area_ha, ctx.mf_ha, car.modulos_fiscais);
              linhas.push(["Conferência dos módulos", cf.divergente ? "diverge do CAR (" + n1(100 * cf.diferenca_rel, 1) + "%): confira no SICAR" : "confere com o CAR"]);
            }
          } catch (e) { linhas.push(["Classe do imóvel", mensagem(e)]); }
        }
        if (!st.carDigitado) $("cr-car").value = car.codigo;
      }
      h += linhas.length ? tabela(["Item", "Valor"], linhas) : "";
      if (!car) h += '<p class="dica">O levantamento não achou um CAR só no ponto. Para consultar a lista do MMA, digite o código do CAR do imóvel.</p>';
      el.innerHTML = h;
      $("cr-modulos-car").textContent = car && finito(car.modulos_fiscais) ? "Vazio usa o do CAR do ponto: " + n1(car.modulos_fiscais, 4) + "." :
        "Vazio usa o do CAR do ponto, quando houver.";
      mostrarListaMma();
    }
    function mostrarListaMma() {
      var f = st.d.fontes.lista_mma, el = $("cr-lista-mma-resultado");
      if (!f) { el.innerHTML = ""; return; }
      var r = f.resultado || {}, h;
      if (r.situacao !== "ok") h = '<p class="alerta">Consulta de ' + esc(dataHora(f.consultado_em)) + " falhou (" + esc(r.motivo || "sem motivo") + "): falha não vale como “não consta”.</p>";
      else if (r.consta) {
        h = '<p class="alerta"><b>O CAR ' + esc(r.codigo_car) + " consta da lista</b> (consulta de " + esc(dataHora(f.consultado_em)) + "). Indício para revisão: confira a área e o ano da supressão.</p>";
      } else h = '<p class="sub">O CAR ' + esc(r.codigo_car) + " <b>não consta</b> da lista (consulta de " + esc(dataHora(f.consultado_em)) + "). Não constar não prova que não houve supressão.</p>";
      el.innerHTML = h;
    }
    function mostrarEvidencias() {
      var el = $("cr-evidencias"), evs = st.d.evidencias;
      if (!evs.length) { el.innerHTML = '<p class="sub">Nenhuma evidência anexada.</p>'; return; }
      el.innerHTML = '<ul class="lista-historico">' + evs.map(function (e) {
        return "<li><b>" + esc(rotulo(REG.tipos_evidencia, e.tipo) || e.tipo) + "</b><small>" + esc(e.id) + " · SHA-256 " + esc(e.sha256.slice(0, 12)) + "… · " +
          esc(n1(e.bytes, 0)) + " bytes · " + esc(dataHora(e.anexado_em)) + '</small><button class="link" data-remover-ev="' + esc(e.id) + '">Remover</button></li>';
      }).join("") + "</ul>";
    }
    function mostrarRequisitos() {
      var el = $("cr-requisitos"), linhas = st.av.linhas, evs = st.d.evidencias;
      if (!linhas.length) {
        el.innerHTML = '<p class="sub">' + (perfilDe(st.d.perfil) && perfilDe(st.d.perfil).tipo === "estudo" ? "O perfil de estudo não tem requisitos de crédito." :
          "Nenhum requisito: cadastre os do edital ou do banco abaixo.") + "</p>";
        return;
      }
      el.innerHTML = linhas.map(function (l) {
        var reg = l.registro || {}, tri = l.triagem, pend = l.motivos.length > 0;
        var estados = '<option value="">usar a triagem do app' + (tri ? " (" + esc(Ag.ROTULOS[tri.estado]) + ")" : "") + "</option>" +
          Ag.ESTADOS.map(function (e) { return '<option value="' + e + '"' + (reg.estado === e ? " selected" : "") + ">" + esc(Ag.ROTULOS[e]) + "</option>"; }).join("");
        var marcas = evs.length ? evs.map(function (e) {
          var aceita = l.aceitas.indexOf(e.tipo) >= 0;
          return '<label class="chave"><input type="checkbox" data-req="' + esc(l.id) + '" data-ev="' + esc(e.id) + '"' +
            (l.evidencias.indexOf(e.id) >= 0 ? " checked" : "") + "> " + esc((rotulo(REG.tipos_evidencia, e.tipo) || e.tipo) + " · " + e.sha256.slice(0, 12) + "…" +
            (aceita ? " (aceita por este requisito)" : "")) + "</label>";
        }).join("") : '<p class="dica">Anexe as evidências na parte 4 para marcar aqui.</p>';
        var aceitas = l.aceitas.map(function (t) { return rotulo(REG.tipos_evidencia, t) || t; });
        return '<details class="req" data-req-id="' + esc(l.id) + '"' + (st.abertos[l.id] ? " open" : "") + "><summary><span>" + esc(l.titulo) +
          (l.origem === "edital" ? " (edital)" : "") + '</span><span class="selo ' + (pend ? "pendente" : "ok") + '">' + esc(Ag.ROTULOS[l.estado] || l.estado) + "</span></summary>" +
          '<p class="sub">Cláusula: <b>' + esc(l.base || "sem cláusula de base") + "</b></p>" +
          (l.resumo ? '<p class="dica">' + esc(l.resumo) + "</p>" : "") + (l.excecoes ? '<p class="dica">Exceções: ' + esc(l.excecoes) + "</p>" : "") +
          (tri ? '<p class="ajuda">Triagem do app: <b>' + esc(Ag.ROTULOS[tri.estado]) + "</b>. " + esc(tri.nota || "") + "</p>" : "") +
          '<label class="campo"><span>Estado registrado</span><select data-req="' + esc(l.id) + '" data-campo="estado">' + estados + "</select></label>" +
          '<fieldset class="evidencias-req"><legend>Evidências deste requisito</legend>' + marcas +
          (aceitas.length ? '<p class="dica">Aceitas: ' + esc(aceitas.join("; ")) + ".</p>" : "") + "</fieldset>" +
          '<label class="campo"><span>Justificativa (sem nome, CPF ou CNPJ)</span><textarea rows="2" maxlength="600" data-req="' + esc(l.id) +
          '" data-campo="justificativa">' + esc(reg.justificativa || "") + "</textarea></label>" +
          '<label class="chave"><input type="checkbox" data-req="' + esc(l.id) + '" data-campo="conferido"' + (l.conferido ? " checked" : "") +
          "> conferi a evidência com a cláusula</label>" +
          (pend ? '<ul class="motivos">' + l.motivos.map(function (m) { return "<li>" + esc(Ag.ROTULOS_MOTIVO[m] || m) + "</li>"; }).join("") + "</ul>" : "") +
          "</details>";
      }).join("");
    }
    function mostrarExtras() {
      var el = $("cr-extras"), ex = st.d.extras;
      el.innerHTML = ex.length ? '<ul class="lista-historico">' + ex.map(function (x) {
        return "<li><b>" + esc(x.titulo) + "</b><small>" + esc(x.base || "sem cláusula de base: fica pendente") + '</small><button class="link" data-remover-extra="' +
          esc(x.id) + '">Remover</button></li>';
      }).join("") + "</ul>" : "";
    }
    function mostrarResultado() {
      var r = st.av.resultado, el = $("cr-resultado"), cont = r.contagem || {};
      var h = '<p class="situacao"><b>' + esc(Ag.ROTULOS[r.situacao] || r.situacao) + "</b>" +
        (r.motivo_situacao ? " (" + esc(Ag.ROTULOS_MOTIVO[r.motivo_situacao] || r.motivo_situacao) + ")" : "") + "</p>";
      h += '<p class="sub">Tipo de relatório: ' + esc(Ag.ROTULOS[r.relatorio] || r.relatorio) + (r.relatorio === "REVISAO_REGISTRADA" ?
        " (há parecer assinado anexado; o app não confere a assinatura)." : ".") + "</p>";
      var cs = Ag.ESTADOS.filter(function (e) { return cont[e]; });
      if (cs.length) h += tabela(["Estado", "Requisitos"], cs.map(function (e) { return [Ag.ROTULOS[e], String(cont[e])]; }));
      if (r.bloqueios.length) h += '<p class="alerta">Não atendidos: ' + esc(r.bloqueios.join(", ")) + ".</p>";
      if (r.pendentes.length) {
        h += '<details class="lab"><summary>Pendências (' + r.pendentes.length + ')</summary><ul class="motivos">' + r.pendentes.map(function (id) {
          var l = null;
          st.av.linhas.forEach(function (x) { if (x.id === id) l = x; });
          return "<li><b>" + esc(l ? l.titulo : id) + ":</b> " + esc((r.motivos[id] || []).map(function (m) { return Ag.ROTULOS_MOTIVO[m] || m; }).join("; ")) + "</li>";
        }).join("") + "</ul></details>";
      }
      el.innerHTML = h;
      $("cr-revisado").checked = !!st.d.perfil_revisado_em;
      $("cr-nota").textContent = r.nota;
    }

    // --------------------------------------------------------- calculadoras --
    function lerSolo() {
      var topo = num($("cr-prof-topo").value), base = num($("cr-prof-base").value);
      return { areia: num($("cr-areia").value), silte: num($("cr-silte").value), argila: num($("cr-argila").value),
        metodo: $("cr-metodo").value.trim() || null, tolerancia: num($("cr-tolerancia").value),
        profundidade_cm: topo === null && base === null ? null : [topo, base] };
    }
    function calcularSolo() {
      var e = lerSolo();
      try {
        var res = Ag.zarcSolo(e.areia, e.silte, e.argila, { metodo: e.metodo, tolerancia: e.tolerancia, profundidade_cm: e.profundidade_cm });
        var antes = st.d.calculos.solo, janela = antes && antes.janela ? antes.janela : null;
        mudar(function (d) { return G.calculo(d, "solo", { entrada: e, resultado: res, janela: null }, agora()); }, "cr-solo-msg");
        if (janela && janela.cultura && st.zarc) calcularJanela(janela.cultura);
      } catch (x) { aviso("cr-solo-msg", mensagem(x), "alerta"); }
    }
    function mostrarSolo() {
      var c = st.d.calculos.solo, el = $("cr-solo-resultado"), h = "";
      if (c && c.entrada) {
        try {
          var e = c.entrada, r = Ag.zarcSolo(e.areia, e.silte, e.argila, { metodo: e.metodo, tolerancia: e.tolerancia, profundidade_cm: e.profundidade_cm });
          var g = r.granulometria;
          h += '<p class="sub">Soma ' + n1(g.soma, 1) + "% (" + (g.fechamento === "FECHAMENTO_OK" ? "fecha" : "revise o fechamento") + "). " +
            (r.tipo && r.tipo.tipo ? "<b>Tipo " + r.tipo.tipo + "</b> (" + esc(r.tipo.base) + "). " : r.tipo ? esc(r.tipo.motivo || "") + " " : "") +
            (r.ad && finito(r.ad.ad) ? "<b>AD " + n1(r.ad.ad, 2) + " mm/cm, classe " + esc(r.ad.classe) + "</b> (" + esc(r.ad.base) + ")." : r.ad ? esc(r.ad.motivo || "") : "") + "</p>";
          if (r.alertas.length) h += '<ul class="motivos">' + r.alertas.map(function (a) { return "<li>" + esc(a) + "</li>"; }).join("") + "</ul>";
        } catch (x) { h += '<p class="alerta">' + esc(mensagem(x)) + "</p>"; }
      }
      el.innerHTML = h;
      mostrarJanela();
      mostrarSoilgrids();
    }
    function carregarZarc() {
      if (st.zarc) return Promise.resolve(st.zarc);
      aviso("cr-zarc-msg", "Lendo a tábua do ZARC…");
      return fetch("zarc_ce.json").then(function (r) {
        if (!r.ok) throw new Error("tábua do ZARC não encontrada");
        return r.json();
      }).then(function (z) {
        st.zarc = z;
        var nomes = z.culturas.map(function (c) { return [c[0], c[1] + " (" + c[2] + ")"]; }).sort(function (a, b) { return a[1].localeCompare(b[1], "pt"); });
        opcoes("cr-zarc-cultura", nomes, "Escolha a cultura");
        var j = st.d.calculos.solo && st.d.calculos.solo.janela;
        if (j && j.cultura) $("cr-zarc-cultura").value = j.cultura;
        aviso("cr-zarc-msg", "Tábua do ZARC de " + z.uf + ", cópia de " + dataBR(z.gerado_em) + ". " + z.aviso);
        return z;
      }, function (e) { aviso("cr-zarc-msg", mensagem(e), "alerta"); throw e; });
    }
    function calcularJanela(cultura) {
      var c = st.d.calculos.solo, m = municipio();
      if (!cultura) { aviso("cr-zarc-msg", "Escolha a cultura.", "alerta"); return; }
      if (!c || !c.entrada) { aviso("cr-zarc-msg", "Calcule primeiro o tipo de solo e a AD acima.", "alerta"); return; }
      if (!m) { aviso("cr-zarc-msg", "O dossiê precisa do levantamento do território (o município do ponto).", "alerta"); return; }
      carregarZarc().then(function (z) {
        var e = c.entrada, r0 = Ag.zarcSolo(e.areia, e.silte, e.argila, { metodo: e.metodo, tolerancia: e.tolerancia, profundidade_cm: e.profundidade_cm });
        var solo = r0.tipo && r0.tipo.tipo ? r0.tipo.tipo : null, ad = r0.ad && r0.ad.classe ? r0.ad.classe : null;
        var r = Ag.zarcJanela(z, { geocodigo: m.ibge, cultura: cultura, solo: solo || ad || 2 });
        if (r.solo_da_cultura === "ad" && ad) r = Ag.zarcJanela(z, { geocodigo: m.ibge, cultura: cultura, solo: ad });
        else if (r.solo_da_cultura === "tipo" && solo) r = Ag.zarcJanela(z, { geocodigo: m.ibge, cultura: cultura, solo: solo });
        var usado = r.solo_da_cultura === "ad" ? ad : solo;
        var f = r.fonte && z.fontes[r.fonte] ? z.fontes[r.fonte] : null;
        mudar(function (d) {
          var atual = d.calculos.solo;
          return G.calculo(d, "solo", { entrada: atual.entrada, resultado: atual.resultado, janela: { cultura: cultura, solo: usado, resultado: r,
            fonte: f ? { titulo: f.titulo, orgao: f.orgao, url: f.url, conferido_em: f.baixado_em } : null } }, agora());
        }, "cr-zarc-msg");
      }).catch(function (x) { aviso("cr-zarc-msg", mensagem(x), "alerta"); });
    }
    function mostrarJanela() {
      var j = st.d.calculos.solo && st.d.calculos.solo.janela, el = $("cr-zarc-resultado");
      if (!j || !j.resultado) { el.innerHTML = ""; return; }
      var r = j.resultado, h = "";
      if (r.situacao === "INDICADO") {
        h = '<p class="sub"><b>' + esc(r.cultura.nome) + "</b>, solo " + esc(typeof j.solo === "number" ? "tipo " + j.solo : j.solo) + ":</p>" +
          tabela(["Portaria", "Ciclo", "Manejo", "Janelas (risco)"], r.linhas.map(function (l) {
            return [l.portaria || "—", l.ciclo.nome || "—", l.manejo.nome || "—", l.janelas.map(function (x) { return x.texto + " (" + x.risco + "%)"; }).join("; ")];
          }));
      } else h = '<p class="alerta">Sem janela: ' + esc(r.nota) + "</p>";
      el.innerHTML = h + '<p class="dica">' + esc(r.situacao === "INDICADO" ? r.nota : "") + "</p>";
    }
    function consultarSoilgrids() {
      var c = coordenadas(), el = "cr-soilgrids-msg";
      if (!c) { aviso(el, "Escolha o ponto primeiro.", "alerta"); return; }
      if (!online(el)) return;
      var base = num($("cr-prof-base").value), prof = base !== null && base > 0 && base <= 200 ? base : 100, url = Ag.urlSoilgridsAgua(c.lat, c.lon);
      aviso(el, "Consultando o SoilGrids…");
      return buscarJSON(url).then(function (r) {
        var res = r.falha ? falha(r.falha) : Ag.aguaSoilgrids(r.json, prof);
        gravarFonte("soilgrids", url, agora(), res);
        aviso(el, "");
      });
    }
    function mostrarSoilgrids() {
      var f = st.d.fontes.soilgrids, el = $("cr-soilgrids-resultado");
      if (!f) { el.innerHTML = ""; return; }
      var r = f.resultado || {};
      if (r.situacao !== "ok") { el.innerHTML = '<p class="alerta">SoilGrids sem resposta útil (' + esc(r.motivo || "sem motivo") + ").</p>"; return; }
      el.innerHTML = '<p class="sub">Água disponível estimada pelo SoilGrids até ' + n1(r.prof_cm, 0) + " cm: <b>" + (finito(r.total_mm) ? n1(r.total_mm, 1) + " mm" : "—") +
        "</b>" + (r.motivo ? " (" + esc(r.motivo) + ")" : "") + " · consulta de " + esc(dataHora(f.consultado_em)) + '.</p><p class="dica">' + esc(r.nota || "") + "</p>";
    }

    function calcularIrrigacao() {
      var area = num($("cr-irr-area").value), ef = num($("cr-irr-eficiencia").value), meses = [], fora = [], porMes = {};
      document.querySelectorAll("#cr-irr-meses input").forEach(function (i) {
        porMes[i.dataset.mes] = porMes[i.dataset.mes] || {};
        porMes[i.dataset.mes][i.dataset.campo] = i;
      });
      for (var m = 1; m <= 12; m++) {
        var x = porMes[m], et0 = num(x.et0.value), kc = num(x.kc.value);
        if (et0 === null || kc === null) { fora.push(m); continue; }
        // no mês que entra, chuva efetiva ou contribuição vazia vira 0 visível antes do cálculo
        if (x.chuva.value.trim() === "") x.chuva.value = "0";
        if (x.solo.value.trim() === "") x.solo.value = "0";
        meses.push({ mes: m, et0_mm: et0, kc: kc, chuva_efetiva_mm: num(x.chuva.value), contribuicao_solo_mm: num(x.solo.value) });
      }
      try {
        var efic = ef === null ? null : ef / 100, res = Ag.irrigacaoMensal(area, efic, meses);
        mudar(function (d) {
          return G.calculo(d, "irrigacao", { entrada: { area_ha: area, eficiencia: efic, meses: meses, excluidos: fora }, resultado: res }, agora());
        }, "cr-irr-msg");
      } catch (e) { aviso("cr-irr-msg", mensagem(e), "alerta"); }
    }
    /* ET0 de cada mês no ponto da consulta, corrigida pelas estações do INMET. */
    function et0DoPonto(res) { return Ag.et0Mensal(res, Ag.ajusteInmet(res.lat, res.lon, AJUSTE)); }
    function valorDoMes(mm) { return String(Math.round(mm * 10) / 10).replace(".", ","); }
    function campoEt0(mes) { return document.querySelector('#cr-irr-meses input[data-mes="' + mes + '"][data-campo="et0"]'); }
    /* Até a versão 1.7.0, os meses eram preenchidos com a ET0 da NASA sem a correção: algum ainda está assim? */
    function et0SemCorrecao(et0) {
      return et0.meses.some(function (m) {
        return m && m.fator !== null && valorDoMes(m.et0_nasa_mm) !== valorDoMes(m.et0_mm) && campoEt0(m.mes).value.trim() === valorDoMes(m.et0_nasa_mm);
      });
    }
    function mostrarIrrigacao() {
      var c = st.d.calculos.irrigacao, el = $("cr-irr-resultado"), h = "";
      if (c && c.entrada) {
        try {
          var e = c.entrada, r = Ag.irrigacaoMensal(e.area_ha, e.eficiencia, e.meses);
          h = '<p class="sub">Volume nos meses calculados: <b>' + n1(r.total_m3, 1) + " m³</b>" + (r.pico ? "; maior em " + MESES[r.pico.mes - 1] + " (" +
            n1(r.pico.volume_m3, 1) + " m³)" : "") + "." + (e.excluidos && e.excluidos.length ? " Fora do cálculo (sem ET0 ou sem Kc): " +
            e.excluidos.map(function (m) { return MESES[m - 1]; }).join(", ") + "." : "") + '</p><p class="dica">' + esc(r.nota) + "</p>";
        } catch (x) { h = '<p class="alerta">' + esc(mensagem(x)) + "</p>"; }
      }
      el.innerHTML = h;
      var f = st.d.fontes.power, pw = $("cr-power-resultado");
      document.querySelectorAll("#cr-irr-meses [data-power]").forEach(function (td) { td.textContent = ""; });
      if (!f) { pw.innerHTML = ""; return; }
      var res = f.resultado || {};
      if (res.situacao !== "ok") { pw.innerHTML = '<p class="alerta">NASA POWER sem resposta útil (' + esc(res.motivo || "sem motivo") + ").</p>"; return; }
      try {
        var et0 = et0DoPonto(res), corrigida = et0.meses.some(function (m) { return m && m.fator !== null; });
        et0.meses.forEach(function (m, i) {
          var td = document.querySelector('#cr-irr-meses [data-power="' + (i + 1) + '"]');
          if (td) td.textContent = m ? "chuva " + n1(m.chuva_mm, 0) + " mm" : "—";
        });
        pw.innerHTML = (et0SemCorrecao(et0) ? '<p class="alerta">Há mês com a ET0 da NASA POWER sem a correção pelas estações do INMET, que as versões até a 1.7.0 usavam. Preencha de novo e recalcule a demanda.</p>' : "") +
          '<p class="sub">ET0 média de ' + et0.inicio + " a " + et0.fim + ", com a NASA POWER (consulta de " + esc(dataHora(f.consultado_em)) + ")" + (corrigida ? " e as estações do INMET" : "") + ": " +
          n1(et0.total_et0_mm, 0) + " mm no ano" + (corrigida ? "; seriam " + n1(et0.total_et0_nasa_mm, 0) + " mm sem a correção pelas estações do INMET" : "") + ". Chuva: " + n1(et0.total_chuva_mm, 0) +
          ' mm.</p><p class="dica">' + esc(et0.aviso) + " Use o valor como estimativa editável na demanda de irrigação. A chuva aparece só como referência: a chuva efetiva é escolha de quem faz o projeto.</p>";
      } catch (x) { pw.innerHTML = '<p class="alerta">' + esc(mensagem(x)) + "</p>"; }
    }
    function preencherPower() {
      var c = coordenadas(), el = "cr-irr-msg";
      if (!c) { aviso(el, "Escolha o ponto primeiro.", "alerta"); return; }
      if (!online(el)) return;
      var fim = Number(hoje().slice(0, 4)) - 1, inicio = fim - 24, url = Ag.urlPowerMensal(c.lat, c.lon, inicio, fim, hoje());
      aviso(el, "Consultando a NASA POWER (" + inicio + " a " + fim + ")…");
      return buscarPadrao(url).then(function (r) {
        var res;
        if (r.falha) res = falha(r.falha);
        else if (r.status !== 200) res = falha("HTTP " + r.status);
        else {
          try { res = Ag.climaPower(JSON.parse(r.texto)); } catch (e) { res = falha("resposta que não se lê"); }
        }
        if (res.situacao === "ok") {
          et0DoPonto(res).meses.forEach(function (m) { if (m) campoEt0(m.mes).value = valorDoMes(m.et0_mm); });
        }
        gravarFonte("power", url, agora(), res);
        aviso(el, res.situacao === "ok" ? "ET0 preenchida: os campos continuam editáveis. Recalcule a demanda." :
          "A NASA POWER não respondeu: " + res.motivo + ".", res.situacao === "ok" ? "sub" : "alerta");
      });
    }

    function calcularViabilidade() {
      var taxa = num($("cr-vb-taxa").value), periodos = [];
      document.querySelectorAll("#cr-vb-tabela input").forEach(function (i) { if (i.value.trim() === "") i.value = "0"; });   // vazio vira 0 visível
      lerPeriodos(false).forEach(function (p) { periodos.push(p); });
      var cen = CENARIOS.map(function (c, i) {
        var v = {};
        document.querySelectorAll('#cr-vb-cenarios input[data-cen="' + i + '"]').forEach(function (inp) { v[inp.dataset.campo] = inp.value; });
        function pctOu0(x) { var n = num(x); return n === null ? 0 : n / 100; }
        return { id: c.id, nome: (v.nome || c.nome).trim(), preco: pctOu0(v.preco), producao: pctOu0(v.producao), custo: pctOu0(v.custo),
          atraso: num(v.atraso) === null ? 0 : num(v.atraso) };
      });
      try {
        var projeto = { taxa: taxa === null ? null : taxa / 100, periodos: periodos };
        var res = { viabilidade: Ag.viabilidade(projeto), cenarios: Ag.cenarios(projeto, cen) };
        mudar(function (d) { return G.calculo(d, "viabilidade", { entrada: Object.assign({ cenarios: cen }, projeto), resultado: res }, agora()); }, "cr-vb-msg");
      } catch (e) { aviso("cr-vb-msg", mensagem(e), "alerta"); }
    }
    function mostrarViabilidade() {
      var c = st.d.calculos.viabilidade, el = $("cr-vb-resultado"), h = "";
      if (c && c.entrada) {
        try {
          var e = c.entrada, projeto = { taxa: e.taxa, periodos: e.periodos }, v = Ag.viabilidade(projeto);
          h = '<p class="sub">VPL <b>' + n1(v.vpl, 2) + "</b> · TIR <b>" + (finito(v.tir) ? n1(100 * v.tir, 2) + "% por período" : "indefinida") + "</b> · payback " +
            (finito(v.payback) ? n1(v.payback, 2) : "além do horizonte") + " · descontado " + (finito(v.payback_descontado) ? n1(v.payback_descontado, 2) : "além do horizonte") +
            " · DSCR mínimo " + (finito(v.dscr_min) ? n1(v.dscr_min, 2) : "—") + (v.dscr_abaixo_de_1.length ? " (abaixo de 1 nos períodos " + v.dscr_abaixo_de_1.join(", ") + ")" : "") + ".</p>";
          if (Array.isArray(e.cenarios) && e.cenarios.length) {
            var cs = Ag.cenarios(projeto, e.cenarios);
            h += tabela(["Cenário", "VPL", "TIR", "DSCR mínimo"], cs.map(function (x) {
              return [x.nome, n1(x.vpl, 2), finito(x.tir) ? n1(100 * x.tir, 2) + "%" : "—", finito(x.dscr_min) ? n1(x.dscr_min, 2) : "—"];
            })) + '<p class="dica">As variações são sugestões editáveis: não são regra do app nem limite para a decisão de crédito.</p>';
          }
        } catch (x) { h = '<p class="alerta">' + esc(mensagem(x)) + "</p>"; }
      }
      el.innerHTML = h;
      mostrarSgs();
      mostrarPam();
    }
    function consultarSgs() {
      var el = "cr-sgs-msg";
      if (!online(el)) return;
      var fim = hoje(), inicio = (Number(fim.slice(0, 4)) - 1) + fim.slice(4);
      aviso(el, "Consultando o SGS do Banco Central…");
      return SERIES.reduce(function (cadeia, s) {
        return cadeia.then(function () {
          var url = Ag.urlSgs(s, inicio, fim);
          return buscarJSON(url).then(function (r) {
            gravarFonte("sgs_" + s, url, agora(), r.falha ? falha(r.falha) : Ag.lerSgs(r.json, hoje()));
          });
        });
      }, Promise.resolve()).then(function () { aviso(el, ""); });
    }
    function mostrarSgs() {
      var el = $("cr-sgs-resultado"), linhas = [];
      ["432", "433", "13522", "20770"].forEach(function (s) {
        var f = st.d.fontes["sgs_" + s];
        if (!f) return;
        var r = f.resultado || {}, info = Ag.SERIES_SGS[s];
        linhas.push([s, info.nome, r.situacao === "ok" && r.ultimo ? n1(r.ultimo.valor, 2) + (/^%/.test(info.unidade) ? "" : " ") + info.unidade + " em " + dataBR(r.ultimo.data) :
          "falha: " + (r.motivo || "sem motivo")]);
      });
      el.innerHTML = linhas.length ? tabela(["Série", "Nome", "Último valor"], linhas) + '<p class="dica">Só referência: a viabilidade usa a taxa informada.</p>' : "";
    }
    function consultarPam() {
      var m = municipio(), el = "cr-pam-msg";
      if (!m) { aviso(el, "O dossiê precisa do levantamento do território (o município do ponto).", "alerta"); return; }
      if (!online(el)) return;
      var extras = $("cr-pam-codigos").value.split(/[\s,;]+/).filter(Boolean), url;
      try { url = Ag.urlPam(m.ibge, PRODUTOS_PAM.concat(extras), 5); } catch (e) { aviso(el, mensagem(e), "alerta"); return; }
      aviso(el, "Consultando a Produção Agrícola Municipal do IBGE…");
      return buscarJSON(url).then(function (r) {
        gravarFonte("pam", url, agora(), r.falha ? falha(r.falha) : Ag.lerPam(r.json));
        aviso(el, "");
      });
    }
    function mostrarPam() {
      var f = st.d.fontes.pam, el = $("cr-pam-resultado");
      if (!f) { el.innerHTML = ""; return; }
      var r = f.resultado || {};
      if (r.situacao !== "ok") { el.innerHTML = '<p class="alerta">PAM sem resposta útil (' + esc(r.motivo || "sem motivo") + ").</p>"; return; }
      el.innerHTML = '<p class="sub">' + esc(r.municipio || "") + ", " + esc((r.anos[0] || "") + " a " + (r.anos[r.anos.length - 1] || "")) + " (consulta de " +
        esc(dataHora(f.consultado_em)) + "):</p>" + tabela(["Produto", "Rendimento médio (kg/ha)", "Mínimo e máximo", "Anos sem colheita"], r.produtos.map(function (p) {
          var rd = p.rendimento, anos = r.anos || [];
          var semPlantio = anos.length > 0 && anos.every(function (a) { return p.valores && p.valores[a] && p.valores[a].area_plantada_ha === 0; });
          return [p.nome, rd ? n1(rd.media, 0) : "—", rd ? n1(rd.min, 0) + "–" + n1(rd.max, 0) : "—",
            p.anos_sem_colheita.length ? p.anos_sem_colheita.join(", ") : rd ? "nenhum" : semPlantio ? "sem área plantada no período" : "—"];
        })) + '<p class="dica">' + esc(r.nota) + "</p>";
    }

    // ------------------------------------------------------------- ponto --
    function escolherAnalise(id) {
      st.analise = null;
      st.analises.forEach(function (a) { if (a.id === id) st.analise = a; });
      if (!st.analise) { mudar(function (d) { return G.ponto(d, null, null, agora()); }, "cr-ponto-msg"); return; }
      var a = st.analise, ponto = a.registro.latitude.toFixed(6) + "," + a.registro.longitude.toFixed(6);
      banco.listarLevantamentos().then(function (levs) {
        var rec = G.escolherLevantamento(levs, ponto);
        if (rec) {
          mudar(function (d) { return G.ponto(d, a.id, rec.resultado, agora()); }, "cr-ponto-msg");
          aviso("cr-ponto-msg", "Levantamento do território de " + dataHora(rec.consultado_em) + " copiado para o dossiê.");
        } else {
          mudar(function (d) { return G.ponto(d, null, null, agora()); }, "cr-ponto-msg");
          aviso("cr-ponto-msg", "Este ponto ainda não tem levantamento do território: use “Consultar o território agora”.", "alerta");
        }
        mostrarLab();
      });
    }
    function mostrarLab() {
      var el = $("cr-solo-lab");
      el.textContent = "";
      if (!st.analise) return;
      banco.lerLaboratorio(st.analise.id).then(function (l) {
        var v = l && l.valores ? l.valores.lab_argila : null;
        if (finito(v)) el.textContent = "Argila de laboratório da análise do ponto: " + n1(v, 1) + "% (referência; o campo não é preenchido sozinho).";
      });
    }
    function consultarTerritorio() {
      var el = "cr-ponto-msg", c = coordenadas(), analiseId = st.analise ? st.analise.id : st.d.analise_id;
      if (!c || !analiseId) { aviso(el, "Escolha a análise do ponto primeiro.", "alerta"); return; }
      if (!online(el)) return;
      aviso(el, "Consultando " + Territorio.fontes().length + " camadas do território e o relevo no ponto…");
      // como "Completar levantamentos": as camadas e o relevo (sem mapas). O levantamento novo passa a ser o do ponto também na
      // tabela de variáveis, e por isso leva o relevo como os outros
      return Promise.all([Territorio.levantar(c.lat, c.lon),
        Territorio.relevo(c.lat, c.lon, { decodificar: dep.decodificar }).catch(function () { return null; })]).then(function (r) {
        var novo = r[0], antes = st.d.levantamento, respondeu = novo.resultados.some(function (x) { return x.situacao === "ok"; });
        if (!respondeu && !r[1]) {
          aviso(el, "Nenhum serviço respondeu: o dossiê fica com o levantamento anterior.", "alerta");
          return;
        }
        // o que não respondeu agora fica com a resposta da consulta anterior deste ponto (docs/AGUA_SOLO_ESPEC.md, M9)
        var lev = Territorio.completarCamadas(novo, antes), ter = r[1] || (Territorio.mesmoPonto(novo, antes) && antes.terreno) || null;
        function ficou(n, como) { return n ? "; " + n + (n === 1 ? " ficou " : " ficaram ") + como : ""; }
        var ponto = c.lat.toFixed(6) + "," + c.lon.toFixed(6), resultado = Object.assign({}, lev, { terreno: ter });
        return banco.salvarLevantamento({ id: "territorio|" + ponto + "|" + lev.quando, tipo: "territorio", ponto: ponto, lat: c.lat, lon: c.lon,
          analises: [analiseId], data_referencia: null, origem_data: null, consultado_em: lev.quando, app_versao: APP.versao,
          resultado: resultado }).then(function () {
          mudar(function (d) { return G.ponto(d, analiseId, resultado, agora()); }, el);
          aviso(el, "Território consultado em " + dataHora(lev.quando) + ": " + (lev.resultados.length - novo.falhas) + " de " + lev.resultados.length +
            " camadas responderam" + ficou(novo.falhas - lev.falhas, "com a resposta da consulta anterior") + ficou(lev.falhas, "como fonte indisponível") + ".");
        });
      }).catch(function (e) { aviso(el, "Não foi possível consultar: " + mensagem(e) + ".", "alerta"); });
    }
    function consultarListaMma() {
      var el = "cr-lista-mma-msg", codigo = $("cr-car").value.trim(), url;
      try { url = Ag.urlListaMma(codigo); } catch (e) { aviso(el, mensagem(e), "alerta"); return; }
      if (!online(el)) return;
      aviso(el, "Consultando a lista do MMA/INPE…");
      return buscarPadrao(url).then(function (r) {
        // só a resposta 200 com corpo vazio vale como "não consta"; falha de rede nunca vira "não consta"
        var res = r.falha ? falha(r.falha) : r.status !== 200 ? falha("HTTP " + r.status) : Ag.lerListaMma(r.texto, codigo);
        gravarFonte("lista_mma", url, agora(), res);
        aviso(el, "");
      });
    }

    // ------------------------------------------------------------ evidências --
    function anexar(arquivo) {
      var el = "cr-ev-msg", tipo = $("cr-ev-tipo").value;
      aviso(el, "Calculando o SHA-256 no aparelho…");
      return dep.lerArquivo(arquivo).then(function (buf) {
        var bytes = new Uint8Array(buf);
        return dep.sha256Bytes(bytes).then(function (h) {
          var ev = Ag.evidencia(tipo, h, bytes.length, agora(), REG), nova = true;
          mudar(function (d) { var r = G.anexar(d, ev, agora()); nova = r.nova; return r.dossie; }, el);
          aviso(el, nova ? "Evidência " + ev.id + " anexada: guardados só o tipo, o SHA-256, o tamanho e a data." : "Este arquivo já está no dossiê (" + ev.id + ").");
        });
      }).catch(function (e) { aviso(el, mensagem(e), "alerta"); });
    }

    // ------------------------------------------------------------- exportar --
    function exportar() {
      return salvar().then(function () {
        var quando = agora(), d = st.d, txt = JSON.stringify(G.exportar(d, st.av, REG, APP, quando, dep.aparelho));
        return dep.sha256Bytes(new TextEncoder().encode(txt)).then(function (h) {
          dep.baixarArquivo(R.nomeArquivo("dossie", G.codigo(d), quando, "json").replace(/\.json$/, "_" + h.slice(0, 12) + ".json"), "application/json", txt);
        });
      }).catch(function (e) { aviso("cr-salvo", mensagem(e), "alerta"); });
    }
    function minuta() {
      return salvar().then(function () {
        var quando = agora(), d = st.d;
        var bytes = Mi.minutaPDF({ dossie: d, avaliacao: st.av, registro: REG, bases: BASES, ajuste: AJUSTE, app: APP, data: quando });
        dep.baixarArquivo(R.nomeArquivo("minuta", G.codigo(d), quando, "pdf"), "application/pdf", bytes);
      }).catch(function (e) { aviso("cr-salvo", "Não foi possível gerar a minuta: " + mensagem(e) + ".", "alerta"); });
    }

    // ---------------------------------------------------------------- eventos --
    function operacao(campos) { mudar(function (d) { return G.operacao(d, campos, agora(), REG); }, "cr-operacao-msg"); }
    $("cr-novo").addEventListener("click", novo);
    $("cr-lista").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-abrir]");
      if (!b) return;
      if (st.sujo && !confirm("Há alterações não salvas neste dossiê. Abrir o outro e descartá-las?")) return;
      banco.lerDossie(b.dataset.abrir).then(function (d) { if (d) carregarDossie(d, true); });
    });
    $("cr-perfil").addEventListener("change", function () {
      var id = this.value;
      mudar(function (d) { return G.perfil(d, id, agora(), REG); }, "cr-operacao-msg");
    });
    $("cr-data").addEventListener("change", function () { operacao({ data: this.value || null }); });
    $("cr-recursos").addEventListener("change", function () { operacao({ recursos: this.value || null }); });
    $("cr-finalidade").addEventListener("change", function () { operacao({ finalidade: this.value || null }); });
    $("cr-modulos").addEventListener("change", function () {
      var v = this.value.trim(), x = num(v);
      if (v && x === null) { aviso("cr-operacao-msg", "Módulos fiscais: use um número maior que zero, ou deixe vazio para usar o do CAR do ponto.", "alerta"); return; }
      operacao({ modulos_fiscais: x });
    });
    $("cr-coletivo").addEventListener("change", function () { operacao({ coletivo: this.value === "sim" ? true : this.value === "nao" ? false : null }); });
    $("cr-analise").addEventListener("change", function () { escolherAnalise(this.value); });
    $("cr-consultar-territorio").addEventListener("click", function () { ocupar("territorio", this, consultarTerritorio); });
    $("cr-car").addEventListener("input", function () { st.carDigitado = true; });
    $("cr-lista-mma").addEventListener("click", function () { ocupar("lista_mma", this, consultarListaMma); });
    $("cr-ev-arquivo").addEventListener("change", function (e) { if (e.target.files[0]) anexar(e.target.files[0]); e.target.value = ""; });
    $("cr-evidencias").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-remover-ev]");
      if (b) mudar(function (d) { return G.remover(d, b.dataset.removerEv, agora()); }, "cr-ev-msg");
    });
    $("cr-requisitos").addEventListener("toggle", function (ev) {
      var dt = ev.target.closest && ev.target.closest("details[data-req-id]");
      if (dt) st.abertos[dt.dataset.reqId] = dt.open;
    }, true);
    $("cr-requisitos").addEventListener("change", function (ev) {
      var t = ev.target, id = t.dataset.req;
      if (!id) return;
      if (t.dataset.ev) {
        var marcadas = [];
        document.querySelectorAll('#cr-requisitos input[data-req="' + id + '"][data-ev]').forEach(function (c) { if (c.checked) marcadas.push(c.dataset.ev); });
        mudar(function (d) { return G.registrar(d, id, { evidencias: marcadas }, agora()); }, "cr-req-msg");
      } else if (t.dataset.campo === "estado") mudar(function (d) { return G.registrar(d, id, { estado: t.value || null }, agora()); }, "cr-req-msg");
      else if (t.dataset.campo === "conferido") mudar(function (d) { return G.registrar(d, id, { conferido: t.checked }, agora()); }, "cr-req-msg");
      else if (t.dataset.campo === "justificativa") mudar(function (d) { return G.registrar(d, id, { justificativa: t.value }, agora()); }, "cr-req-msg");
    });
    $("cr-extra-adicionar").addEventListener("click", function () {
      var x = { titulo: $("cr-extra-titulo").value, base: $("cr-extra-base").value, resumo: $("cr-extra-resumo").value };
      if (mudar(function (d) { return G.adicionarExtra(d, x, agora()); }, "cr-extra-msg")) {
        ["cr-extra-titulo", "cr-extra-base", "cr-extra-resumo"].forEach(function (k) { $(k).value = ""; });
      }
    });
    $("cr-extras").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-remover-extra]");
      if (b) mudar(function (d) { return G.removerExtra(d, b.dataset.removerExtra, agora()); }, "cr-extra-msg");
    });
    $("cr-solo-calcular").addEventListener("click", calcularSolo);
    $("cr-soilgrids").addEventListener("click", function () { ocupar("soilgrids", this, consultarSoilgrids); });
    $("cr-zarc-cultura").addEventListener("focus", function () { carregarZarc().catch(function () {}); });
    $("cr-zarc-janela").addEventListener("click", function () {
      carregarZarc().then(function () { calcularJanela($("cr-zarc-cultura").value); }).catch(function () {});
    });
    $("cr-irr-power").addEventListener("click", function () { ocupar("power", this, preencherPower); });
    $("cr-irr-calcular").addEventListener("click", calcularIrrigacao);
    $("cr-vb-periodos").addEventListener("change", function () {
      var n = Math.round(num(this.value) || 0);
      if (n < 1 || n > 30) { aviso("cr-vb-msg", "Use de 1 a 30 períodos.", "alerta"); this.value = String(document.querySelectorAll("#cr-vb-tabela tr").length); return; }
      montarPeriodos(n);
    });
    $("cr-vb-calcular").addEventListener("click", calcularViabilidade);
    $("cr-sgs").addEventListener("click", function () { ocupar("sgs", this, consultarSgs); });
    $("cr-pam").addEventListener("click", function () { ocupar("pam", this, consultarPam); });
    $("cr-revisado").addEventListener("change", function () {
      var sim = this.checked;
      mudar(function (d) { return G.revisarPerfil(d, sim, agora()); }, "cr-salvo");
    });
    $("cr-salvar").addEventListener("click", function () { salvar(); });
    $("cr-exportar").addEventListener("click", function () { exportar(); });
    $("cr-minuta").addEventListener("click", function () { minuta(); });

    montarFormularios();

    /* Ao abrir a aba: relê o banco; sem dossiê em edição, começa um novo com o perfil MCR 2-9 (só vai para o banco ao salvar). */
    function abrir() {
      return Promise.all([listarDossies(), listarAnalises()]).then(function () {
        if (!st.d) carregarDossie(G.novo("mcr_2_9", agora(), aleatorio(), REG), false);
        else atualizar();
      });
    }
    return { abrir: abrir, estado: st };
  }

  raiz.GeoAbaCredito = { iniciar: iniciar };
})(typeof self !== "undefined" ? self : this);
