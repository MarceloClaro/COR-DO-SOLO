/*
 * GeoMaker Solo – aba Estatística (1.6.0).
 *
 * Banco do aparelho, importação de laboratório, correlações, comparação entre grupos, componentes principais,
 * dependência espacial e preditores, tudo calculado no aparelho sobre a tabela de GeoVariaveis.linhas.
 * As contas são de GeoEstatistica e GeoPreditores; aqui ficam só a tela e a gravação de cada cálculo na loja
 * "estatisticas". Especificação: docs/BANCO_E_ESTATISTICA_NO_APP.md, seção 6. Autor: Prof. Marcelo Claro.
 */
(function (raiz) {
  "use strict";

  /* dep: { $, esc, n1, banco, Var, E, Pred, A, baixarArquivo, nomeArquivo, lerArquivo, sha256Bytes, diaLocal,
   *        completar(progresso, parar), exportar(tipo) } */
  function iniciar(dep) {
    var $ = dep.$, esc = dep.esc, n1 = dep.n1, banco = dep.banco, Var = dep.Var, E = dep.E, Pred = dep.Pred, A = dep.A;
    var st = { b: null, tabela: [], dic: {}, rodando: false, parar: false, importacao: null, pred: null };
    var NOME_METODO = { spearman: "ρ de Spearman", pearson: "r de Pearson", kendall: "τ-b de Kendall" };
    var NOME_MODELO = { media: "Média", ridge: "Regressão ridge", floresta: "Floresta aleatória" };
    var ROT_SITUACAO = { ok: "prontas para gravar", nao_encontrada: "sem análise correspondente", ambigua: "amostra repetida no banco",
      duplicada: "duas ou mais linhas para a mesma análise", sem_valores: "sem valor aceito" };
    Var.dicionario().forEach(function (v) { st.dic[v.campo] = v; });

    // ------------------------------------------------------------ utilidades --
    function rotulo(campo) {
      var v = st.dic[campo];
      return v ? v.rotulo + (v.unidade ? " (" + v.unidade + ")" : "") : campo;
    }
    function fmtP(p) { return p === null || p === undefined ? "—" : p < 0.001 ? "< 0,001" : n1(p, 3); }
    function analises() { return st.tabela.filter(function (l) { return !!l.analise_id; }); }
    function contaValores(linhas, c) { return linhas.filter(function (l) { return E.numero(l[c]) !== null; }).length; }
    function lacunas(linhas, c) { return linhas.length ? 1 - contaValores(linhas, c) / linhas.length : 1; }
    function sha256Texto(t) { return dep.sha256Bytes(new TextEncoder().encode(t)); }
    function semAviso(frase) { return frase.replace(" " + E.AVISO_CAUSA, ""); }
    function tabela(cab, linhas) {
      return '<div class="rolagem"><table class="tabela grade-tabela"><thead><tr>' + cab.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") +
        "</tr></thead><tbody>" + linhas.map(function (l) {
          return "<tr>" + l.map(function (c) { return "<td>" + esc(c) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table></div>";
    }
    /* Cada cálculo vai para a loja "estatisticas", com o SHA-256 do CSV das linhas usadas (sem valores por amostra). */
    function gravar(tipo, parametros, n, resultado, linhas) {
      var quando = new Date().toISOString();
      return sha256Texto(Var.csv(linhas)).then(function (h) {
        return banco.salvarEstatistica({ id: tipo + "|" + quando, tipo: tipo, parametros: parametros, n: n, resultado: resultado,
          tabela_sha256: h, executado_em: quando, app_versao: A.versao });
      }).then(function () {
        st.calculos = (st.calculos || 0) + 1;
        var c = $("est-calculos");
        if (c) c.textContent = String(st.calculos);
      });
    }

    // ------------------------------------------------------------------ banco --
    function carregar() {
      return banco.tudo().then(function (b) {
        st.b = b;
        st.tabela = Var.linhas(b);
        st.calculos = b.estatisticas.length;
        mostrarResumo();
        preencherListas();
      });
    }
    function mostrarResumo() {
      var r = Var.resumo(st.tabela), p = Var.pendentes(st.b, dep.diaLocal);
      var lab = Var.CAMPOS_LAB.filter(function (k) { return r.laboratorio[k]; }).map(function (k) { return k + " " + r.laboratorio[k]; });
      var h = tabela(["Banco", "Análises"], [
        ["Análises no aparelho", String(r.analises)],
        ["Com coordenadas", String(r.com_coordenadas)],
        ["Com território", String(r.com_territorio)],
        ["Com geociências", String(r.com_geociencias)],
        ["Com laboratório", String(r.com_laboratorio) + (lab.length ? " (" + lab.join(", ") + ")" : "")]
      ]);
      var falta = [];
      if (p.territorio.length) falta.push(p.territorio.length + (p.territorio.length === 1 ? " ponto sem território" : " pontos sem território"));
      if (p.geociencias.length) falta.push(p.geociencias.length + (p.geociencias.length === 1 ? " ponto e data sem geociências" : " pontos e datas sem geociências"));
      h += '<p class="sub">' + (falta.length ? "Pendente: " + falta.join("; ") + "." : "Todas as análises com coordenadas já têm levantamento.") +
        (p.sem_coordenadas ? " " + p.sem_coordenadas + (p.sem_coordenadas === 1 ? " análise sem coordenadas fica" : " análises sem coordenadas ficam") +
          " fora do território, das geociências e da parte espacial." : "") + "</p>" +
        '<p class="dica">Cálculos gravados no banco: <b id="est-calculos">' + st.calculos + "</b>. " +
        "Correlação a partir de 4 análises (abaixo de 10, amostra pequena); preditores a partir de " + Pred.N_MINIMO + " análises completas.</p>";
      $("est-resumo").innerHTML = h;
      $("est-completar").disabled = st.rodando || !(p.territorio.length || p.geociencias.length);
    }
    /* Listas de variáveis com valor no banco; a escolha atual fica. */
    function opcoes(sel, campos, linhas, comContagem) {
      var el = $(sel), atual = el.value;
      el.innerHTML = campos.length ? campos.map(function (c) {
        return '<option value="' + esc(c) + '">' + esc(rotulo(c)) + (comContagem ? " · " + contaValores(linhas, c) : "") + "</option>";
      }).join("") : '<option value="">Nenhuma variável com valor ainda</option>';
      if (campos.indexOf(atual) >= 0) el.value = atual;
    }
    function numericasComValor(usos, linhas) {
      return Var.numericas(usos).filter(function (c) { return contaValores(linhas, c) > 0; });
    }
    function preencherListas() {
      var linhas = analises(), num = numericasComValor(["alvo", "covariavel", "estimativa_app"], linhas);
      var cats = Var.categorias().filter(function (c) {
        var vistos = {};
        linhas.forEach(function (l) { if (l[c] !== null && l[c] !== undefined && String(l[c]).trim()) vistos[String(l[c]).trim()] = 1; });
        return Object.keys(vistos).length >= 2;
      });
      var alvos = Var.CAMPOS_LAB.filter(function (c) { return contaValores(linhas, c) > 0; });
      opcoes("est-cor-variavel", num, linhas, true);
      opcoes("est-grupo-valor", num, linhas, true);
      opcoes("est-grupo-categoria", cats, linhas, false);
      opcoes("est-esp-variavel", num, linhas, true);
      opcoes("est-pred-alvo", alvos, linhas, true);
      // preditores precisam de laboratório; correlação de uma variável de laboratório é o caso mais comum
      if (!$("est-cor-variavel").dataset.escolhida && alvos.length) $("est-cor-variavel").value = alvos[0];
    }

    // ------------------------------------------------- completar levantamentos --
    function completar() {
      if (st.rodando) return;
      if (navigator.onLine === false) { $("est-progresso-texto").textContent = "Sem internet agora: tente quando houver sinal."; $("est-andamento").hidden = false; return; }
      st.rodando = true; st.parar = false;
      $("est-completar").disabled = true; $("est-parar").hidden = false; $("est-andamento").hidden = false;
      dep.completar(function (feitas, total, t) {
        $("est-progresso").max = total || 1; $("est-progresso").value = feitas;
        $("est-progresso-texto").textContent = "Consultando " + (feitas + 1) + " de " + total + ": " +
          (t.tipo === "territorio" ? "território" : "geociências de " + t.item.data.split("-").reverse().join("/")) + " em " +
          n1(t.item.lat, 4) + ", " + n1(t.item.lon, 4) + " (" + t.item.analises.length + (t.item.analises.length === 1 ? " análise)" : " análises)") + "…";
      }, function () { return st.parar; }).then(function (r) {
        $("est-progresso").max = r.total || 1; $("est-progresso").value = r.parado ? $("est-progresso").value : r.total;
        $("est-progresso-texto").textContent = (r.parado ? "Parado. " : "Concluído. ") + r.feitos + (r.feitos === 1 ? " levantamento gravado" : " levantamentos gravados") +
          (r.falhas ? "; " + r.falhas + " sem resposta dos serviços (ficam pendentes para a próxima vez)" : "") + ".";
      }, function (e) {
        $("est-progresso-texto").textContent = "Não foi possível completar: " + (e && e.message ? e.message : e) + ".";
      }).then(function () {
        st.rodando = false;
        $("est-parar").hidden = true;
        return carregar();
      });
    }

    // ------------------------------------------------------------ laboratório --
    function modeloLab() {
      var cab = ["analise_id", "amostra"].concat(Var.CAMPOS_LAB), linhas = analises();
      var corpo = linhas.length ? linhas.map(function (l) {
        return [l.analise_id, l.amostra || ""].concat(Var.CAMPOS_LAB.map(function (k) { return l[k] === null ? "" : String(l[k]); }));
      }) : [["", "P01"].concat(Var.CAMPOS_LAB.map(function () { return ""; }))];
      var csv = [cab].concat(corpo).map(function (l) {
        return l.map(function (v) { return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",");
      }).join("\r\n") + "\r\n";
      dep.baixarArquivo("modelo_laboratorio.csv", "text/csv", "﻿" + csv);
    }
    function importarLab(arquivo) {
      var el = $("est-lab-previa");
      el.innerHTML = '<p class="sub" role="status">Lendo a planilha…</p>';
      dep.lerArquivo(arquivo).then(function (buf) {
        return dep.sha256Bytes(new Uint8Array(buf)).then(function (h) {
          var lido = Var.lerLaboratorio(new TextDecoder("utf-8").decode(new Uint8Array(buf)));
          if (lido.erro) { st.importacao = null; el.innerHTML = '<p class="alerta">' + esc(lido.erro) + "</p>"; return; }
          return banco.listar().then(function (lista) {
            var par = Var.parear(lido.linhas, lista), c = Var.contarPareamento(par), porNumero = {}, porId = {};
            lido.linhas.forEach(function (l) { porNumero[l.numero] = l; });
            lista.forEach(function (a) { porId[a.id] = a; });
            st.importacao = { arquivo: { nome: arquivo.name, sha256: h }, lido: lido, par: par, porNumero: porNumero, porId: porId };
            var html = '<p class="sub"><b>' + esc(arquivo.name) + "</b> (SHA-256 " + esc(h.slice(0, 12)) + "…): " + lido.linhas.length +
              (lido.linhas.length === 1 ? " linha" : " linhas") + "; colunas " + esc(lido.colunas.join(", ")) + "." +
              (lido.desconhecidas.length ? " Colunas ignoradas: " + esc(lido.desconhecidas.join(", ")) + "." : "") + "</p>";
            html += tabela(["Situação", "Linhas"], Object.keys(c).filter(function (k) { return c[k]; }).map(function (k) { return [ROT_SITUACAO[k], String(c[k])]; }));
            var problemas = [];
            par.forEach(function (p) {
              var l = porNumero[p.numero], quem = l.analise_id || l.amostra || "sem identificação";
              if (p.situacao !== "ok") problemas.push("Linha " + p.numero + " (" + quem + "): " + ROT_SITUACAO[p.situacao] + ".");
              if (p.aviso) problemas.push("Linha " + p.numero + ": " + p.aviso + ".");
              l.recusados.forEach(function (x) { problemas.push("Linha " + p.numero + ", " + x.coluna + " “" + x.valor + "”: " + x.motivo + "."); });
            });
            if (problemas.length) html += '<ul class="motivos">' + problemas.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
            var oks = par.filter(function (p) { return p.situacao === "ok"; });
            if (oks.length) {
              html += tabela(["Linha", "Amostra", "Valores"], oks.map(function (p) {
                var a = porId[p.analise_id], v = porNumero[p.numero].valores;
                return [String(p.numero), (a.registro && a.registro.amostra) || p.analise_id,
                  Object.keys(v).map(function (k) { return k + " " + v[k].toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }).join("; ")];
              }));
              html += '<div class="acoes"><button class="botao primario" id="est-lab-gravar">Gravar ' + oks.length + (oks.length === 1 ? " linha" : " linhas") +
                '</button><button class="botao" id="est-lab-cancelar">Cancelar</button></div>' +
                '<p class="dica">As colunas da planilha substituem as da análise; as outras ficam. A versão anterior vai para o histórico do banco.</p>';
            } else html += '<p class="alerta">Nenhuma linha pode ser gravada.</p>';
            el.innerHTML = html;
          });
        });
      }).catch(function (e) { st.importacao = null; el.innerHTML = '<p class="alerta">' + esc(e && e.message ? e.message : String(e)) + "</p>"; });
    }
    function gravarImportacao() {
      var im = st.importacao, el = $("est-lab-previa");
      if (!im) return;
      st.importacao = null;
      var oks = im.par.filter(function (p) { return p.situacao === "ok"; }), gravadas = 0, iguais = 0, quando = new Date().toISOString();
      el.innerHTML = '<p class="sub" role="status">Gravando…</p>';
      oks.reduce(function (cadeia, p) {
        return cadeia.then(function () { return banco.lerLaboratorio(p.analise_id); }).then(function (ant) {
          var a = im.porId[p.analise_id];
          var novo = Var.mesclarLaboratorio(ant, im.porNumero[p.numero].valores, { id: p.analise_id, amostra: (a.registro && a.registro.amostra) || null,
            origem: "importacao", arquivo: im.arquivo, salvo_em: quando, app_versao: A.versao });
          if (!novo || novo === ant) { iguais++; return; }
          gravadas++;
          return banco.salvarLaboratorio(novo);
        });
      }, Promise.resolve()).then(function () {
        el.innerHTML = '<p class="sub" role="status">' + gravadas + (gravadas === 1 ? " análise atualizada" : " análises atualizadas") +
          (iguais ? "; " + iguais + " já tinham os mesmos valores" : "") + " (arquivo " + esc(im.arquivo.nome) + ").</p>";
        return carregar();
      });
    }

    // ------------------------------------------------------------- correlações --
    function correlacoes() {
      var alvo = $("est-cor-variavel").value, metodo = $("est-cor-metodo").value, linhas = analises(), el = $("est-cor-resultado");
      if (!alvo) { el.innerHTML = '<p class="dica">Ainda não há variáveis com valor no banco.</p>'; return; }
      var cols = numericasComValor(["alvo", "covariavel", "estimativa_app"], linhas).filter(function (c) { return c !== alvo; });
      var res = E.ordenar(linhas, alvo, cols, metodo);
      var com = res.itens.filter(function (q) { return q.r !== null; }), sem = res.itens.filter(function (q) { return q.r === null; });
      function item(q) {
        return "<li><b>" + esc(rotulo(q.coluna)) + ":</b> " + esc(semAviso(E.descrever(q))) + "</li>";
      }
      var h = '<p class="sub">' + esc(NOME_METODO[metodo]) + " entre <b>" + esc(rotulo(alvo)) + "</b> e " + cols.length + " variáveis, em " +
        linhas.length + " análises; p ajustado por Benjamini-Hochberg em " + res.testes + (res.testes === 1 ? " teste" : " testes") + ".</p>";
      if (com.length) {
        h += '<ol class="correlacoes">' + com.slice(0, 12).map(item).join("") + "</ol>";
        if (com.length > 12) h += '<details class="lab"><summary>Outras ' + (com.length - 12) + ' correlações</summary><ol class="correlacoes" start="13">' +
          com.slice(12).map(item).join("") + "</ol></details>";
      } else h += '<p class="alerta">Nenhuma correlação calculável: são precisos pelo menos 4 pares completos com variação.</p>';
      if (sem.length) {
        h += '<details class="lab"><summary>Sem correlação calculável (' + sem.length + ')</summary><ul class="motivos">' + sem.map(function (q) {
          return "<li>" + esc(rotulo(q.coluna)) + ": " + (q.motivo === "sem_variacao" ? "não varia nos " + q.n + " pares" : q.n + (q.n === 1 ? " par completo" : " pares completos")) + "</li>";
        }).join("") + "</ul></details>";
      }
      el.innerHTML = h + '<p class="dica"><b>' + esc(E.AVISO_CAUSA) + "</b> Correlação com estimativa do próprio app (classe, argila estimada) " +
        "mostra coerência, não validação: valida quem compara com laboratório.</p>";
      gravar("correlacoes", { variavel: alvo, metodo: metodo, colunas: cols }, linhas.length, {
        alvo: alvo, metodo: metodo, testes: res.testes, itens: res.itens.map(function (q) {
          return { coluna: q.coluna, n: q.n, r: q.r, ic95: q.ic95, p: q.p, p_ajustado: q.p_ajustado, amostra_pequena: q.amostra_pequena, motivo: q.motivo };
        })
      }, linhas);
    }

    // ------------------------------------------------------------------ grupos --
    function grupos() {
      var v = $("est-grupo-valor").value, g = $("est-grupo-categoria").value, linhas = analises(), el = $("est-grupo-resultado");
      if (!v || !g) { el.innerHTML = '<p class="dica">São precisas uma variável numérica e uma categoria com pelo menos dois grupos.</p>'; return; }
      var kw = E.kruskalWallis(E.agrupar(linhas, v, g)), h = "";
      if (kw.motivo === "grupos_insuficientes") h = '<p class="alerta">São precisos pelo menos dois grupos com 2 ou mais valores.</p>';
      else if (kw.motivo === "sem_variacao") h = '<p class="alerta">A variável não varia entre as ' + kw.n + " análises.</p>";
      else {
        h = '<p class="sub">Kruskal-Wallis de <b>' + esc(rotulo(v)) + "</b> entre os grupos de <b>" + esc(rotulo(g)) + "</b>: H = " + n1(kw.h, 2) +
          "; gl = " + kw.gl + "; p " + (kw.p < 0.001 ? "< 0,001" : "= " + n1(kw.p, 3)) + "; ε² = " + n1(kw.epsilon2, 2) + " (n = " + kw.n + "). " +
          (kw.p < E.ALFA ? "As distribuições diferem entre os grupos." : "Sem diferença estatística entre os grupos (p ≥ 0,05).") + "</p>";
        h += tabela(["Grupo", "n", "Mediana"], kw.grupos.map(function (x) { return [x.nome, String(x.n), n1(x.mediana, 2)]; }));
      }
      if (kw.excluidos.length) h += '<p class="dica">Grupos com menos de 2 valores ficaram fora: ' + esc(kw.excluidos.map(function (x) { return x.nome + " (" + x.n + ")"; }).join(", ")) + ".</p>";
      el.innerHTML = h + '<p class="dica">' + esc(E.AVISO_CAUSA) + "</p>";
      gravar("grupos", { variavel: v, grupos: g }, kw.n, { h: kw.h, gl: kw.gl, p: kw.p, epsilon2: kw.epsilon2, grupos: kw.grupos, excluidos: kw.excluidos, motivo: kw.motivo }, linhas);
    }

    // ----------------------------------------------------- componentes principais --
    function componentes() {
      var linhas = analises(), el = $("est-pca-resultado");
      var cols = Var.numericas(["covariavel"]).filter(function (c) { return contaValores(linhas, c) > 0 && lacunas(linhas, c) <= 0.2 + 1e-12; });
      var res = E.pca(linhas, cols), h = "";
      if (res.motivo === "colunas_insuficientes") h = '<p class="alerta">São precisas pelo menos duas covariáveis com variação e até 20% de lacunas.</p>';
      else if (res.motivo === "amostra_insuficiente") {
        h = '<p class="alerta">Há ' + res.n + " análises com todas as " + res.colunas.length + " covariáveis; o cálculo precisa de mais análises completas que variáveis.</p>";
      } else {
        var k = Math.min(5, res.colunas.length);
        h = '<p class="sub">' + res.n + " análises completas e " + res.colunas.length + " covariáveis padronizadas.</p>";
        h += tabela(["Componente", "Autovalor", "Variância", "Acumulada"], res.autovalores.slice(0, k).map(function (v, i) {
          return ["CP" + (i + 1), n1(v, 2), n1(100 * res.variancia[i], 1) + "%", n1(100 * res.acumulada[i], 1) + "%"];
        }));
        h += '<ul class="motivos">' + res.cargas.slice(0, Math.min(3, k)).map(function (c, i) {
          var ordem = c.map(function (v, j) { return [v, j]; }).sort(function (a, b) { return Math.abs(b[0]) - Math.abs(a[0]); }).slice(0, 4);
          return "<li><b>CP" + (i + 1) + ":</b> " + esc(ordem.map(function (x) { return rotulo(res.colunas[x[1]]) + " (" + n1(x[0], 2) + ")"; }).join("; ")) + "</li>";
        }).join("") + "</ul>";
      }
      if (res.descartadas.length) h += '<p class="dica">Sem variação nas análises completas: ' + esc(res.descartadas.map(function (x) { return x.coluna; }).join(", ")) + ".</p>";
      el.innerHTML = h;
      gravar("componentes", { colunas: cols }, res.n, { colunas: res.colunas, descartadas: res.descartadas, autovalores: res.autovalores,
        variancia: res.variancia, acumulada: res.acumulada, cargas: res.cargas, medias: res.medias, desvios: res.desvios, motivo: res.motivo }, linhas);
    }

    // ---------------------------------------------------------------- espacial --
    function espacial() {
      var v = $("est-esp-variavel").value, linhas = analises(), el = $("est-esp-resultado");
      if (!v) { el.innerHTML = '<p class="dica">Ainda não há variáveis com valor no banco.</p>'; return; }
      var valores = linhas.map(function (l) { return l[v]; }), pontos = linhas.map(function (l) { return [l.latitude, l.longitude]; });
      var mo = E.moran(valores, pontos, { k: 5, permutacoes: 999, semente: 1 }), vg = E.variograma(valores, pontos), h = "";
      if (mo.motivo === "amostra_insuficiente") h += '<p class="alerta">O I de Moran precisa de pelo menos 10 análises com coordenadas e valor (há ' + mo.n + ").</p>";
      else if (mo.motivo === "sem_variacao") h += '<p class="alerta">A variável não varia nas ' + mo.n + " análises com coordenadas.</p>";
      else {
        var sig = mo.p_permutacao < E.ALFA;
        h += '<p class="sub">I de Moran de <b>' + esc(rotulo(v)) + "</b> = " + n1(mo.i, 3) + " (esperado " + n1(mo.esperado, 3) + " sem dependência; z = " +
          n1(mo.z, 2) + "; p = " + fmtP(mo.p_permutacao) + " por " + mo.permutacoes + " permutações), com os " + mo.k + " vizinhos mais próximos de cada uma das " +
          mo.n + " análises. " + (!sig ? "Sem dependência espacial detectada." : mo.i > mo.esperado ? "Valores parecidos ficam próximos (autocorrelação positiva): " +
          "amostras vizinhas não são independentes, e por isso os preditores são validados em blocos espaciais." : "Vizinhos tendem a diferir (autocorrelação negativa).") + "</p>";
      }
      if (vg.lags.length) {
        h += "<h3>Semivariograma empírico</h3>" + tabela(["Distância (km)", "Semivariância", "Pares"], vg.lags.map(function (x) {
          return [n1(x.h, 2), n1(x.gama, 3), x.pares + (x.poucos_pares ? " (poucos)" : "")];
        })) + '<p class="dica">Classes até a metade da maior distância (' + n1(vg.max_km, 1) + " km); variância da amostra: " + n1(vg.variancia, 3) +
          ". Classe com menos de 30 pares é instável.</p>";
      }
      el.innerHTML = h;
      gravar("espacial", { variavel: v, k: 5, permutacoes: 999, semente: 1 }, mo.n, {
        moran: { n: mo.n, k: mo.k, i: mo.i, esperado: mo.esperado, z: mo.z, p_normal: mo.p_normal, p_permutacao: mo.p_permutacao, motivo: mo.motivo },
        variograma: { n: vg.n, max_km: vg.max_km, variancia: vg.variancia, lags: vg.lags, motivo: vg.motivo }
      }, linhas);
    }

    // --------------------------------------------------------------- preditores --
    function preditores() {
      var alvo = $("est-pred-alvo").value, linhas = analises(), el = $("est-pred-resultado"), bt = $("est-pred-calcular");
      if (!alvo) { el.innerHTML = '<p class="dica">Ainda não há resultado de laboratório nem produtividade no banco.</p>'; return; }
      var cand = Var.numericas(["covariavel", "estimativa_app"]);
      el.innerHTML = '<p class="sub" role="status">Calculando… (validação cruzada de três modelos; pode levar alguns segundos)</p>';
      bt.disabled = true;
      setTimeout(function () {
        try {
          var a = Pred.analisar(linhas, alvo, cand, { semente: 1 });
          st.pred = { a: a, linhas: linhas, alvo: alvo };
          // a conclusão vem primeiro; as variáveis descartadas ficam numa lista recolhida, com o motivo de cada uma
          var desc = a.preparo ? a.preparo.descartadas : [];
          var h = '<p class="sub">Alvo: <b>' + esc(rotulo(alvo)) + "</b>.</p>" + Pred.relatar(a, { semDescartadas: true }).map(function (t) {
            return '<p class="sub">' + esc(t) + "</p>";
          }).join("");
          var v = a.validacao;
          if (v) {
            var lin = [];
            ["espacial", "aleatoria"].forEach(function (k) {
              if (!v[k].disponivel) return;
              ["media", "ridge", "floresta"].forEach(function (m) {
                var x = v[k].modelos[m];
                lin.push([k === "espacial" ? "Espacial (blocos)" : "Aleatória", NOME_MODELO[m], n1(x.rmse, 3), n1(x.r2, 2), n1(x.mae, 3)]);
              });
            });
            h += tabela(["Validação", "Modelo", "RMSE", "R²", "MAE"], lin);
          }
          if (a.situacao === "ok") {
            h += "<h3>Importância por permutação</h3>" + tabela(["Variável", "Aumento do RMSE"], a.importancia.slice(0, 10).map(function (q) {
              return [rotulo(q.coluna), n1(q[a.melhor.modelo], 3)];
            }));
            var sem = linhas.filter(function (l) { return E.numero(l[alvo]) === null; }).length;
            if (sem) h += '<div class="acoes"><button class="botao" id="est-pred-estimar">Estimar para as ' + sem + (sem === 1 ? " amostra" : " amostras") +
              ' sem laboratório</button></div><div id="est-pred-estimativas"></div>';
          }
          if (desc.length) {
            h += '<details class="lab"><summary>Variáveis descartadas (' + desc.length + ")</summary>" + '<ul class="motivos">' + desc.map(function (q) {
              return "<li>" + esc(rotulo(q.coluna)) + ": " + (q.motivo === "sem_variacao" ? "não varia" : Math.round(100 * q.lacunas) + "% de lacunas") + "</li>";
            }).join("") + "</ul></details>";
          }
          el.innerHTML = h;
          gravar("preditores", { alvo: alvo, candidatas: cand, semente: 1 }, a.n, Pred.resumir(a), linhas);
        } catch (e) {
          el.innerHTML = '<p class="alerta">Não foi possível calcular: ' + esc(e && e.message ? e.message : String(e)) + "</p>";
        }
        bt.disabled = false;
      }, 30);
    }
    function estimar() {
      var p = st.pred, el = $("est-pred-estimativas");
      if (!p || !p.a.modelo || !el) return;
      var sem = p.linhas.filter(function (l) { return E.numero(l[p.alvo]) === null; }), est = Pred.estimar(p.a, sem);
      el.innerHTML = '<p class="alerta"><b>Estimativa do modelo, não é análise de laboratório.</b> Intervalo de predição de 90%; não é gravada como laboratório.</p>' +
        tabela(["Amostra", "Estimativa", "Intervalo de 90%", "Observação"], est.map(function (x) {
          var l = sem[x.indice];
          return [l.amostra || l.analise_id, x.previsto === null ? "—" : n1(x.previsto, 2), x.previsto === null ? "—" : n1(x.inferior, 2) + " a " + n1(x.superior, 2),
            x.faltam.length ? "sem estimativa: falta " + x.faltam.join(", ") : x.fora_da_faixa.length ? "fora da faixa do treino: " + x.fora_da_faixa.join(", ") : ""];
        }));
    }

    // ------------------------------------------------------------------ eventos --
    $("est-completar").addEventListener("click", completar);
    $("est-parar").addEventListener("click", function () { st.parar = true; $("est-progresso-texto").textContent = "Parando depois do ponto atual…"; });
    $("est-exportar-tabela").addEventListener("click", function () { dep.exportar("csv"); });
    $("est-exportar-dicionario").addEventListener("click", function () { dep.exportar("dicionario"); });
    $("est-exportar-banco").addEventListener("click", function () { dep.exportar("json"); });
    $("est-lab-modelo").addEventListener("click", modeloLab);
    $("est-lab-arquivo").addEventListener("change", function (e) { if (e.target.files[0]) importarLab(e.target.files[0]); e.target.value = ""; });
    $("est-lab-previa").addEventListener("click", function (ev) {
      if (ev.target.id === "est-lab-gravar") gravarImportacao();
      if (ev.target.id === "est-lab-cancelar") { st.importacao = null; $("est-lab-previa").innerHTML = '<p class="dica">Importação cancelada: nada foi gravado.</p>'; }
    });
    $("est-cor-variavel").addEventListener("change", function () { this.dataset.escolhida = "1"; });
    $("est-cor-calcular").addEventListener("click", correlacoes);
    $("est-grupo-calcular").addEventListener("click", grupos);
    $("est-pca-calcular").addEventListener("click", componentes);
    $("est-esp-calcular").addEventListener("click", espacial);
    $("est-pred-calcular").addEventListener("click", preditores);
    $("est-pred-resultado").addEventListener("click", function (ev) { if (ev.target.id === "est-pred-estimar") estimar(); });

    return { abrir: carregar };
  }

  raiz.GeoAbaEstatistica = { iniciar: iniciar };
})(typeof self !== "undefined" ? self : this);
