/* Usa no Chromium de celular (360 px) as telas da cor: folha branca, foto do solo, perguntas de campo, calibração do aparelho
 * e o lote com a posição da folha na planilha. Imprime um JSON conferido por tests/test_apk.py. Critérios: seção 7 de
 * docs/CALIBRACAO_ESPEC.md.
 * Uso: node tests/cor_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const [base, pasta] = process.argv.slice(2);
const cena = JSON.parse(fs.readFileSync(path.join(pasta, "cena.json"), "utf8"));
const CAPTURAS = process.env.GEOMAKER_CAPTURAS;
const limpo = (t) => (t || "").replace(/\s+/g, " ").trim();

(async () => {
  const browser = await chromium.launch(), erros = [], out = {};
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, acceptDownloads: true, locale: "pt-BR" });
  // no campo, sem internet: folha, calibração, análise e laudo têm de funcionar assim
  await ctx.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
  await ctx.route((u) => u.protocol === "https:", (r) => { erros.push("pedido à internet: " + r.request().url()); return r.abort(); });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => erros.push("pageerror: " + e));
  page.on("dialog", (d) => d.accept());
  const texto = (sel) => page.innerText(sel).then(limpo);
  const enviar = async (sel, arquivo) => {
    await page.setInputFiles(sel, path.join(pasta, arquivo));
    await page.waitForTimeout(350);
  };
  const tocar = async (sel, x, y) => {
    const c = await (await page.$(sel)).boundingBox();
    await page.locator(sel).click({ position: { x: x * c.width, y: y * c.height } });
  };
  const responder = (campo, nivel) => page.click(`button[data-campo="${campo}"][data-nivel="${nivel}"]`);
  const analisar = async () => {
    await page.evaluate(() => { GeoApp.estado.resultado = null; });
    await page.click("#analisar");
    await page.waitForFunction(() => GeoApp.estado.resultado && !document.getElementById("analisar").disabled, null, { timeout: 30000 });
    return page.evaluate(() => { const r = GeoApp.estado.resultado; return { entrada: r.entrada, erro: r.erro_cor, desempenho: r.desempenho, itens: r.calibracao, classe: r.classes[0].codigo }; });
  };
  const capturar = async (nome) => { if (CAPTURAS) await page.screenshot({ path: path.join(CAPTURAS, nome + ".png"), fullPage: true }); };

  await page.goto(base + "index.html");
  // em 360 px, a largura mais comum no Android, os nomes do app e do autor aparecem inteiros no cabeçalho
  out.topo_cortado = await page.evaluate(() => [...document.querySelectorAll(".marca h1, .marca p")].filter((el) => el.scrollWidth > el.clientWidth + 1).length);
  await page.click("#abrir-creditos");
  await page.fill("#chave", "3");
  await page.click("#resgatar");
  await page.click("#creditos [data-fechar]");
  out.aparelho_inicial = await texto("#estado-aparelho");
  out.esperado_inicial = await texto("#acerto-esperado");

  // 1. folha sozinha: medida, luz sugerida pela exposição e próximo passo
  await enviar("#folha-galeria", "folha.jpg");
  out.folha = await texto("#folha-medida");
  out.luz_sugerida = await texto("#origem-luz");
  out.luz_marcada = await page.getAttribute('#grupo-luz [aria-checked="true"]', "data-luz");

  // 2. solo sobre a folha: achada sozinha; ponto estourado recusado; ponto no solo recusado; volta à folha
  await enviar("#entrada-galeria", "solo.jpg");
  out.achada = { dica: await texto("#dica-branco"), ligada: await page.isChecked("#usar-branco"), ponto: await page.evaluate(() => GeoApp.estado.posBranco) };
  await tocar("#previa", cena.estourado[0], cena.estourado[1]);
  out.estourada = { dica: await texto("#dica-branco"), ligada: await page.isChecked("#usar-branco") };
  await page.check("#usar-branco");
  await tocar("#previa", cena.solo[0], cena.solo[1]);
  out.no_solo = await texto("#erro");
  await tocar("#previa", cena.folha[0], cena.folha[1]);
  out.tocada = { dica: await texto("#dica-branco"), ligada: await page.isChecked("#usar-branco"), erro: await page.isVisible("#erro") };

  // 3. perguntas de campo: o acerto esperado muda a cada resposta e é o mesmo do resultado
  out.perguntas = await page.locator("#perguntas-campo .pergunta").count();
  await page.fill("#lat", "-5,18");
  await page.fill("#lon", "-40,68");
  await page.click('[data-horizonte="B"]');
  out.esperado_sem_respostas = await texto("#acerto-esperado");
  await page.click('[data-ajuda="ajuda-drenagem"]');
  out.ajuda_visivel = await page.isVisible("#ajuda-drenagem");
  for (const [c, n] of [["textura", "media"], ["estrutura", "blocos"], ["cerosidade", "nao"], ["drenagem", "boa"], ["relevo", "ondulado"]]) await responder(c, n);
  out.esperado = await texto("#acerto-esperado");
  await capturar("cor_formulario");
  out.analise = await analisar();
  out.acerto_medido = await texto("#acerto-medido");
  out.cartao = { titulo: await texto("#sec-calibracao h2"), itens: await page.locator("#sec-calibracao details").count() };
  await page.evaluate(() => document.querySelectorAll("#sec-calibracao details, #sec-classificacao details").forEach((d) => { d.open = true; }));
  out.cartao.texto = await texto("#sec-calibracao");
  out.conta = await texto("#sec-classificacao details");
  await capturar("cor_resultado");

  // 4. outra foto depois da análise: aviso e limpeza das respostas
  await enviar("#entrada-galeria", "solo_sem_modelo.jpg");
  out.aviso_campo = await page.isVisible("#aviso-campo");
  await page.click("#limpar-campo");
  out.depois_de_limpar = { aviso: await page.isVisible("#aviso-campo"), campo: await page.evaluate(() => GeoApp.estado.campo),
    marcadas: await page.$$eval("#painel-amostra [data-campo][aria-checked=true]", (l) => l.map((b) => b.getAttribute("data-nivel"))) };

  // 5. calibração do aparelho pela carta de Munsell
  await page.click("#abrir-calibracao");
  await enviar("#calibracao-galeria", "carta.jpg");
  for (const c of cena.carta) {
    await tocar("#previa-calibracao", c.x, c.y);
    const i = c.notacao.indexOf(" ");
    await page.selectOption("#ficha-matiz", c.notacao.slice(0, i));
    await page.selectOption("#ficha-valor", c.notacao.slice(i + 1));
    await page.click("#adicionar-cor");
  }
  out.cores = await page.locator("#cores-calibracao li").count();
  await enviar("#calibracao-galeria", "outro_celular.jpg");
  out.outro_na_calibracao = await texto("#erro-calibracao");
  await page.click("#calcular-calibracao");
  out.ajuste = await texto("#resultado-calibracao");
  await capturar("cor_calibracao");
  out.largura_dialogo = await page.evaluate(() => { const d = document.querySelector("#calibracao .dialogo"); return [d.scrollWidth, d.clientWidth]; });
  await page.click("#guardar-calibracao");
  await page.waitForSelector("#lista-calibracoes li");
  out.guardada = await texto("#lista-calibracoes");
  await page.click("#calibracao [data-fechar]");
  // a foto carregada não diz de que celular é: o app pede para confirmar
  out.sem_modelo = { estado: await texto("#estado-aparelho"), pergunta: await page.isVisible("#linha-aparelho"), rotulo: await texto("#texto-aparelho") };
  await page.check("#confirmar-aparelho");
  out.confirmada = await texto("#estado-aparelho");
  await page.uncheck("#confirmar-aparelho");

  // 6. foto do celular calibrado usa a calibração; a de outro celular, não
  await enviar("#entrada-galeria", "solo.jpg");
  await tocar("#previa", cena.folha[0], cena.folha[1]);
  out.mesmo_celular = { pergunta: await page.isVisible("#linha-aparelho"), analise: await analisar() };
  await enviar("#entrada-galeria", "outro_celular.jpg");
  await tocar("#previa", cena.folha[0], cena.folha[1]);
  out.outro_celular = { estado: await texto("#estado-aparelho"), analise: await analisar() };
  const [d] = await Promise.all([page.waitForEvent("download"), page.click("#laudo-pdf")]);
  out.laudo = path.join(pasta, "laudo_cor.pdf");
  await d.saveAs(out.laudo);

  // 7. cartela de 24 cores: quatro toques leem as cores
  await page.click("#abrir-calibracao");
  await page.click('[data-origem="cartela"]');
  await enviar("#calibracao-galeria", "cartela.jpg");
  for (const c of cena.cartela) await tocar("#previa-calibracao", c[0], c[1]);
  out.cartela = { passo: await texto("#passo-calibracao"), lista: await texto("#cores-calibracao"), erro: await page.isVisible("#erro-calibracao") };
  await page.click("#calcular-calibracao");
  out.cartela.ajuste = await texto("#resultado-calibracao");
  await page.click("#calibracao [data-fechar]");

  // 8. lote: a posição da folha na planilha vai de 0 a 1 (folha à direita da foto)
  await page.click("#aba-lote");
  await page.setInputFiles("#lote-fotos", [path.join(pasta, "lote_direita.png"), path.join(pasta, "lote_sem_posicao.png")]);
  await page.setInputFiles("#lote-meta", path.join(pasta, "lote.csv"));
  await page.waitForFunction(() => /2 fotos/.test(document.getElementById("lote-processar").textContent));
  await page.click("#lote-processar");
  await page.waitForSelector("#lote-resultado:not([hidden]) table", { timeout: 60000 });
  out.lote = await page.evaluate(() => GeoApp.lote.registros);
  out.lote_resumo = await texto("#lote-resultado");

  // 9. o que fica no banco depois de recarregar, e a exportação para auditoria
  await page.reload();
  await page.waitForFunction(() => /Calibração em uso/.test(document.getElementById("estado-aparelho").textContent), null, { timeout: 10000 });
  out.banco = await page.evaluate(() => GeoApp.banco.listarCalibracoes().then((l) => l.map((c) => ({ tipo: c.tipo, ativa: c.ativa, itens: (c.itens || []).length, pares: (c.pares || []).length,
    camera: c.camera && c.camera.modelo, luz: c.luz, aparelho: c.aparelho }))));
  out.larguras = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  out.erros = erros;
  process.stdout.write(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
