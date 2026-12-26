/* Telas e números da demonstração (vídeo e GIF do README), gravados na mesma visita que gera o laudo de exemplo.
 *
 * laudo_visita_passada.js usa este módulo quando GEOMAKER_TELAS aponta para uma pasta. Ficam nela:
 *   web_creditos.png                     o diálogo de créditos logo depois de liberar a chave (o campo da chave já está vazio)
 *   web_pagina_00.png, _01.png, ...      a página inteira em fatias, com o cabeçalho estático e sem a barra do resultado
 *   web_barra.png                        a barra do resultado, que o gerador recoloca no pé da tela
 *   web_estatistica.png, web_credito.png, web_lote.png, web_historico.png, web_escuro.png
 *   mapa_<chave>.jpg                     os mapas do território, como o app os guarda (GeoTerritorio.ORDEM_MAPAS)
 *   laudo.pdf                            o laudo da visita
 *   posicoes.json                        em px CSS: o cabeçalho, a página, as fatias, os mapas e a caixa de cada cartão, campo e texto
 *   exemplo.json                         os números do exemplo que o vídeo mostra, tirados do contexto do laudo
 * Autor: Prof. Marcelo Claro.
 */
const fs = require("fs");
const path = require("path");

const FATIA = 4000;  // px CSS por fatia: o Chromium não captura mais de 16.384 px de aparelho de uma vez
const PARADO = ".topo{position:static!important}#barra-resultado{visibility:hidden!important}" +
  "*{animation:none!important;transition:none!important;caret-color:transparent!important}";
const ABAS = ["lote", "estatistica", "credito"];

/* Roda na página: onde está cada cartão (pelo id dele ou do título), cada campo com id e cada texto ([x, y, largura, altura, texto]). */
function medir() {
  const caixa = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; };
  const secoes = {}, campos = {}, textos = [], limpo = (t) => t.replace(/\s+/g, " ").trim();
  for (const el of document.querySelectorAll("main [id]")) {
    const c = caixa(el);
    if (!c.h) continue;
    const m = /^(?:t|sec|cartao)-(.+)$/.exec(el.id), cartao = m && el.closest("section");
    if (cartao) secoes[m[1]] = caixa(cartao);
    else campos[el.id] = c;
  }
  for (const el of document.querySelectorAll("main *")) {
    if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.nodeValue.trim())) continue;
    const c = caixa(el);
    if (c.h) textos.push([c.x, c.y, c.w, c.h, limpo(el.textContent).slice(0, 90)]);
  }
  return { largura: innerWidth, altura: document.documentElement.scrollHeight, topo: Math.round(document.querySelector(".topo").getBoundingClientRect().height), secoes, campos, textos };
}

/* Roda na página: o contexto que o app entrega ao laudo e o que o laudo calcula com ele. */
function reunir() {
  const R = window.GeoRelatorio, original = R.laudoTexto;
  let x = null;
  R.laudoTexto = (c) => { x = c; return ""; };
  try { window.GeoApp.laudo(); } finally { R.laudoTexto = original; }
  const t = window.GeoApp.estado.territorio, z = t && t.imovel, c = R.cruzamentos.calcular(x);
  return { x, imovel: z || null, desenho: z && z.grade ? window.GeoImovel.desenho(z) : null, cruzamentos: R.cruzamentos.textos(c),
    aptidao: c.r.aptidao, horta: R.hortalicas.calcular(x).r, memorial: R.memorial.calcular(x) };
}

/* Só o que o vídeo mostra: nada de foto, código do imóvel, nome ou observação. Roda na página e no Node. */
function resumir(c) {
  const casas = (v, n) => Math.round(v * 10 ** n) / 10 ** n, par = (p) => [casas(p[0], 1), casas(p[1], 1)];
  const r = c.x.res, a = c.x.agua && c.x.agua.resultado, z = c.imovel, d = c.desenho, dias = a && a.irrigacao_zona.dias;
  const cor = (m) => ({ notacao: m.notacao, rgb: m.rgb });
  const linha = (pontos) => pontos.map(par).filter((p, i, l) => !i || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1]);
  return {
    versao: c.x.app.versao, motor: r.versao_motor, amostra: c.x.amostra, coleta: c.x.coleta.data_hora_utc, cultura: c.x.cultura,
    entrada: Object.assign({}, r.entrada, { perfil_cor: undefined }), bioma: r.bioma.nome, erro_cor: r.erro_cor, mosqueado: r.mosqueado,
    relacao_textural: r.perfil ? r.perfil.relacao : null,
    grupos: r.grupos.map((g) => ({ prop: g.prop, lab: g.lab, rgb: g.rgb.map((v) => casas(v, 1)), seca: cor(g.seca), umida: cor(g.umida) })),
    classes: r.classes.slice(0, 5).map((k) => ({ codigo: k.codigo, nome: k.nome, prob: casas(k.prob, 4) })),
    ordens: r.ordens.slice(0, 5).map((o) => ({ ordem: o.ordem, prob: casas(o.prob, 4) })),
    confianca: r.confianca, conjunto: { classes: r.conjunto.classes, abster: r.conjunto.abster },
    desempenho: { n: r.desempenho.n, top1: r.desempenho.top1, top3: r.desempenho.top3, ordem: r.desempenho.ordem },
    incerteza: { n: r.incerteza.n, semente: r.incerteza.semente, sigma_lab: r.incerteza.sigma_lab, frequencia: r.incerteza.frequencia },
    agua: a && { decisao: a.irrigacao_zona.decisao.acao, lamina_mm: a.irrigacao_zona.decisao.lamina, taw: a.irrigacao_zona.taw, kc: a.kc.kc,
      dias: dias.map((i) => ({ data: i.data, chuva: i.chuva, etc: i.etc === undefined ? null : casas(i.etc, 4), raw: casas(i.raw, 3), falta: [casas(i.lo, 2), casas(i.hi, 2)] })),
      manejo: { inicio: a.manejo.inicio, fim: a.manejo.fim, n: a.manejo.n, total_mm: a.manejo.total_liquido, media_mm: a.manejo.lamina_media,
        percolacao_mm: a.manejo.percolacao, falta_final_mm: a.manejo.falta_final },
      sais: { agua: a.salinidade.agua.salinidade, lava_pct: 100 * a.salinidade.lixiviacao.lr } },
    imovel: d && { fonte: z.fonte, area_ha: z.area_ha, nx: d.nx, ny: d.ny, moldura: d.moldura.map((v) => casas(v, 1)),
      classes: z.classes.filter((k) => k.ha > 0).map((k) => ({ codigo: k.codigo, nome: k.nome, cor: k.cor, ha: k.ha, pct: casas(k.pct, 2) })),
      retangulos: d.retangulos.map((k) => [k.x, k.y, k.w, k.h, k.codigo]), contorno: d.contorno.map(linha), drenagem: d.drenagem.map(linha),
      curvas: d.curvas.map((k) => linha(k.pontos)), ponto: par(d.ponto), glebas: d.numeros.map((k) => par([k.x, k.y])),
      amostras: z.glebas.lista.reduce((s, k) => s + (k.amostras || 0), 0) },
    cruzamentos: c.cruzamentos.map((k) => ({ id: k.id, titulo: k.titulo, nivel: k.nivel, rotulo: k.rotulo, fazer: k.fazer })), aptidao: c.aptidao && c.aptidao.simbolo,
    horta: { total: c.horta.lista.length, servem: c.horta.lista.filter((k) => k.veredito !== "nao_indicada").length },
    contas: c.memorial.itens.map((k) => ({ id: k.id, grupo: k.grupo, nome: k.nome, laudo: k.laudo, refeito: k.refeito, un: k.un, casas: k.casas, pct: k.pct, ok: k.ok })),
  };
}

/* Roda na página: os mapas do território, em base64, com a chave e o título. */
function mapas() {
  const t = window.GeoApp.estado.territorio, ims = (t && t.imagens) || {};
  return Object.keys(ims).map((chave) => ({ chave, titulo: ims[chave].titulo, dados: ims[chave].url.replace(/^data:[^,]*,/, "") }));
}

/* Páginas de um PDF do app: cada uma é um objeto /Type /Page, sem compressão. */
function contarPaginas(pdf) {
  return (fs.readFileSync(pdf, "latin1").match(/\/Type \/Page(?!s)/g) || []).length;
}

function criar(pasta) {
  fs.mkdirSync(pasta, { recursive: true });
  const destino = (nome) => path.join(pasta, nome);
  const aoResultado = async (page) => {
    await page.evaluate(() => {
      const topo = document.querySelector(".topo").getBoundingClientRect().height;
      scrollTo(0, document.getElementById("resultado").getBoundingClientRect().top + scrollY - topo - 6);
    });
    await page.waitForTimeout(700);
  };
  return {
    celular: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: "light" },

    /* Diálogo de créditos aberto, logo depois de liberar a chave. */
    async creditos(page) {
      await page.waitForSelector("#msg-chave.ok");
      await page.waitForTimeout(400);
      await page.screenshot({ path: destino("web_creditos.png") });
    },

    /* Depois do laudo (em `pdf`): os números do exemplo, a página, as abas, o histórico e o tema escuro. */
    async resultado(page, pdf) {
      const exemplo = JSON.parse(await page.evaluate("JSON.stringify((" + resumir + ")((" + reunir + ")()))"));
      exemplo.laudo = { paginas: contarPaginas(pdf) };
      fs.writeFileSync(destino("exemplo.json"), JSON.stringify(exemplo));
      await page.waitForTimeout(5000);  // avisos passageiros já sumiram
      await aoResultado(page);
      await page.locator("#barra-resultado").screenshot({ path: destino("web_barra.png") });
      const estilo = await page.addStyleTag({ content: PARADO });
      await page.evaluate(() => {  // os critérios do SiBCS abertos, como depois de um toque
        document.querySelector("#criterios-sibcs details").open = true;
        scrollTo(0, 0);
      });
      await page.waitForTimeout(500);
      const pos = await page.evaluate(medir);
      pos.fatias = [];
      for (let y = 0, i = 0; y < pos.altura; y += FATIA, i++) {
        const nome = "web_pagina_" + String(i).padStart(2, "0") + ".png";
        await page.screenshot({ path: destino(nome), fullPage: true, clip: { x: 0, y, width: pos.largura, height: Math.min(FATIA, pos.altura - y) } });
        pos.fatias.push(nome);
      }
      await estilo.evaluate((s) => s.remove());
      pos.mapas = (await page.evaluate(mapas)).map((m) => {
        fs.writeFileSync(destino("mapa_" + m.chave + ".jpg"), Buffer.from(m.dados, "base64"));
        return { chave: m.chave, titulo: m.titulo };
      });
      fs.writeFileSync(destino("posicoes.json"), JSON.stringify(pos));
      fs.copyFileSync(pdf, destino("laudo.pdf"));

      await page.emulateMedia({ colorScheme: "dark" });
      await aoResultado(page);
      await page.screenshot({ path: destino("web_escuro.png") });
      await page.emulateMedia({ colorScheme: "light" });
      for (const aba of ABAS) {
        await page.click("#aba-" + aba);
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForTimeout(1500);
        await page.screenshot({ path: destino("web_" + aba + ".png") });
      }
      await page.click("#aba-amostra");
      await page.click("#abrir-historico");
      await page.waitForTimeout(1000);
      await page.screenshot({ path: destino("web_historico.png") });
      await page.click("#historico [data-fechar]");
      return pos;
    },
  };
}

module.exports = criar;
module.exports.resumir = resumir;
module.exports.contarPaginas = contarPaginas;
