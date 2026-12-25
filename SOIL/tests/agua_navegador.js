/* O cartão "Água no solo e irrigação" no Chromium de celular (360 px): sem revisão aprovada, cálculo ao vivo, atalho, laudo com os
 * mesmos números, reabertura sem internet e análise nova com o formulário vazio (docs/AGUA_SOLO_ESPEC.md, 6.1, A37 e A38).
 * Imprime um JSON conferido por tests/test_apk.py. Uso: node tests/agua_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const { chromium } = require("playwright");
const { criar, limpo } = require("./cenario_navegador");

const [base, pasta] = process.argv.slice(2), erros = [], abrir = criar({ base, pasta, erros });

(async () => {
  const browser = await chromium.launch(), s = await abrir(browser), { page } = s, out = { erros };
  /* Muda um campo do cartão como a pessoa faria: digita e sai dele. */
  const digitar = async (campo, valor) => { await page.fill(`[data-agua="${campo}"]`, valor); await page.locator(`[data-agua="${campo}"]`).blur(); };
  const situacao = async () => { await s.esperar(() => document.getElementById("agua-situacao").textContent); return s.texto("#agua-situacao"); };
  const cartao = async () => ({ situacao: await situacao(), decisao: limpo(await page.locator("#agua-resultado .destaque").first().textContent()), texto: await s.texto("#agua-resultado") });
  const campos = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#cartao-agua [data-agua]")].map((el) => [el.getAttribute("data-agua"), el.value])));
  const marcada = (atributo) => page.getAttribute(`[${atributo}][aria-checked="true"]`, atributo);
  const guardado = () => page.evaluate(() => GeoApp.banco.lerAgua(GeoApp.estado.analiseId));

  await s.entrar();
  await s.analisar("campo.jpg", { "id-amostra": "CRA-AGUA", "lab-argila": "25" });
  await page.click('[data-cultura="Milho"]');

  // A38: com a revisão em rascunho não há cálculo; o cartão diz o que fazer e leva até lá. Um dado errado já é avisado.
  await page.waitForSelector("#meteo-aprovar", { timeout: 30000 });
  out.rascunho = { situacao: await situacao(), texto: await s.texto("#agua-resultado"), argila: (await campos()).argila };
  out.aberto = await page.locator("#cartao-agua details").first().evaluate((d) => d.open);
  out.guardado_vazio = await guardado();
  await digitar("pst", "120");
  out.invalido = { situacao: await situacao(), erro: await s.texto('#agua-resultado [role="alert"]') };
  await digitar("pst", "");
  out.guardado_sem_calculo = await guardado();
  await page.click('#agua-resultado [data-ir="cartao-meteo"]');
  await s.esperar(() => Math.abs(document.getElementById("cartao-meteo").getBoundingClientRect().top) < 200);
  out.lista_meteo = await s.texto("#meteo .meteo-lista");

  // A37: aprovada a revisão, o cálculo aparece e acompanha cada mudança
  await s.mapasProntos();
  await page.click("#meteo-aprovar");
  await s.esperar(() => /^Calculado/.test(document.getElementById("agua-situacao").textContent));
  out.milho = await cartao();
  // com todos os quadros abertos (12 sistemas e os 12 meses da ET0), nenhuma tabela pede rolagem para o lado
  out.sobra = await page.evaluate(() => {
    const quadros = [...document.querySelectorAll("#agua-resultado details")], antes = quadros.map((d) => d.open);
    quadros.forEach((d) => { d.open = true; });
    const r = [...document.querySelectorAll("#agua-resultado .rolagem")].map((el) => el.scrollWidth - el.clientWidth);
    quadros.forEach((d, i) => { d.open = antes[i]; });
    return r;
  });
  await s.capturar("agua_calculado", "#cartao-agua");
  await page.click('[data-cultura="Feijão-caupi"]');
  out.caupi = await cartao();
  await page.click('[data-cultura="Milho"]');
  await page.click('[data-agua-fase="final"]');
  out.final = Object.assign(await cartao(), { marcada: await marcada("data-agua-fase") });
  await page.click('[data-agua-fase="intermediaria"]');
  await digitar("ecw", "1,2");
  await digitar("ras", "4");
  await page.selectOption('[data-agua="sistema"]', "gotejamento");
  out.completo = Object.assign(await cartao(), { linhas: await page.locator("#agua-resultado details", { hasText: "Quanto captar" }).locator("tbody tr").count() });
  await page.click('#agua-resultado summary:text("Como a ET0 foi corrigida")');
  out.correcao = await s.texto('#agua-resultado details:has(summary:text("Como a ET0 foi corrigida"))');
  await page.click('#cartao-agua [data-ajuda="ajuda-fase"]');
  out.ajuda = await s.texto("#ajuda-fase");
  out.guardado = await guardado();
  out.estouro = await page.evaluate(() => [...document.querySelectorAll("#cartao-agua *")].filter((el) => !el.closest(".rolagem") && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline")
    .map((el) => el.tagName + "." + el.className));
  // com a tabela dos sistemas aberta, a página continua da largura da tela: só a tabela rola para o lado
  out.largura = await page.evaluate(() => [document.documentElement.scrollWidth, Math.ceil(document.getElementById("cartao-agua").getBoundingClientRect().right)]);
  await s.capturar("agua_completo", "#cartao-agua");
  // I5: o atalho leva ao cartão
  await page.click('#atalhos [data-ir="cartao-agua"]');
  await s.esperar(() => { const r = document.getElementById("cartao-agua").getBoundingClientRect(); return r.top > -60 && r.top < 300; });
  await s.laudo("laudo_agua.pdf");

  // recarregado e sem internet, o cartão volta como ficou, sem pedido à rede
  await page.reload();
  await s.ctx.setOffline(true);
  const pedidos = s.servicos.externas.length, antes = out.guardado.salvo_em;
  await s.reabrir();
  out.reaberto = Object.assign(await cartao(), { campos: await campos(), pedidos: s.servicos.externas.length - pedidos, mesmo_registro: (await guardado()).salvo_em === antes });
  // a análise seguinte começa com o formulário do cartão vazio e na fase padrão
  await s.analisar("campo.jpg", { "id-amostra": "CRA-NOVA", "lab-argila": "" });
  out.nova = { campos: await campos(), fase: await marcada("data-agua-fase"), situacao: await situacao() };
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e.stack || String(e), erros.join("\n")); process.exit(1); });
