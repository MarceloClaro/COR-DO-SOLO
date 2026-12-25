/* Cartão "Imóvel e melhor uso da área" (docs/IMOVEL_USO_ESPEC.md, A2, A4 e A5; I21): cada situação sem divisão, o polígono do CAR,
 * o do SIGEF e a janela, o escape dos textos do cadastro e a ligação com a página. Nada aqui toca na página de verdade. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, WEB } = require("./_iniciar");
const { D, CODIGO, levantamento } = require("./_imovel");

const { relatorio: R } = iniciar();
const T = require(path.join(WEB, "tela_imovel.js"));

const texto = (h) => h.replace(/<\/?b>/g, "").replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const contar = (h, re) => (h.match(re) || []).length;
const limpo = (h) => assert.doesNotMatch(h, /undefined|NaN|null|\[object|Infinity/);
const contexto = (territorio, extra) => ({ temPonto: true, territorio, amostra: "P1", data: "2026-12-16T15:00:00Z", app: { app: "GeoMaker Solo", versao: "1.8.0" }, ...extra });
const pronto = (t, extra) => ({ ...t, situacao: "pronto", ...extra });
const clone = (o) => JSON.parse(JSON.stringify(o));

// ------------------------------------------------------------------- sem a divisão --
test("I21: cada situação sem a divisão diz o motivo e oferece o botão que resolve", async () => {
  const t = await levantamento(), semPonto = T.resultado(contexto(null, { temPonto: false }));
  assert.match(texto(semPonto), /^Sem coordenadas/);
  assert.equal(contar(semPonto, /<button/g), 0);
  const ir = [[null, /ainda não feito/], [{ situacao: "sem_internet" }, /Sem internet agora/], [{ situacao: "falhou" }, /Nenhum serviço respondeu/]];
  for (const [territorio, frase] of ir) {
    const h = T.resultado(contexto(territorio));
    assert.match(texto(h), frase);
    assert.match(h, /<button type="button" class="botao" data-ir="cartao-onr">Ir para o levantamento<\/button>/);
    limpo(h);
  }
  for (const situacao of ["consultando", "mapas"]) {
    const h = T.resultado(contexto({ situacao, lev: situacao === "mapas" ? t.lev : undefined }));
    assert.match(h, /role="status"/);
    assert.equal(contar(h, /<button/g), 0);
  }
  const refazer = [[{ imovel: undefined }, /versão anterior/], [{ imovel: { situacao: "falhou", motivo: "grade inválida" } }, /não foi concluída \(grade inválida\)/],
    [{ imovel: { situacao: "sem_celulas", fonte: "sigef", celula_m: 10, area_ha: 0.004, alertas: [], limitacoes: [] } }, /menor que uma célula da grade/]];
  for (const [extra, frase] of refazer) {
    const h = T.resultado(contexto(pronto(t, extra)));
    assert.match(texto(h), frase);
    assert.match(h, /<button type="button" class="botao" id="imovel-levantar">Consultar de novo<\/button>/);
    assert.equal(contar(h, /<svg/g), 0);
    limpo(h);
  }
});

// ------------------------------------------------------------------- com a divisão --
test("I21: polígono do CAR com desenho, legenda que soma a área, glebas, amostras e aviso", async () => {
  const t = await levantamento(), z = t.imovel, h = T.resultado(contexto(pronto(t))), s = texto(h);
  limpo(h);
  assert.match(s, /^Imóvel do Cadastro Ambiental Rural \(CAR\) que contém a amostra, em situação ativa no cadastro: 163,9 ha\./);
  assert.ok(s.includes(CODIGO));
  assert.equal(contar(h, /<svg class="mapa" role="img" aria-label="[^"]*11 glebas[^"]*"/g), 1);
  // a tabela das classes é a legenda: uma linha por classe com área, com a cor do desenho
  const legenda = h.slice(h.indexOf("imovel-classes"), h.indexOf("</table>", h.indexOf("imovel-classes"))), com = z.classes.filter((c) => c.celulas);
  assert.equal(contar(legenda, /class="mini-cor"/g), com.length);
  for (const c of com) {
    assert.ok(legenda.includes(`background:rgb(${c.cor.join(",")})`), "cor da legenda: " + c.nome);
    assert.ok(h.includes(`fill="rgb(${c.cor.join(",")})"`), "cor do desenho: " + c.nome);
    assert.ok(texto(legenda).includes(`${c.nome} ${R.fmt(c.ha, 1)} ${R.fmt(c.pct, 1)}`), c.nome);
  }
  // glebas: todas numeradas, com o ponto de referência; a da amostra em destaque
  const glebas = h.slice(h.indexOf('<details class="lab"')), lista = z.glebas.lista;
  assert.match(texto(glebas), new RegExp("^Glebas e pontos para as próximas amostras \\(" + lista.length + "\\)"));
  for (const g of lista) assert.ok(texto(glebas).includes(`${R.fmt(g.lat, 5)}; ${R.fmt(g.lon, 5)}`), "gleba " + g.n);
  assert.match(texto(glebas), /gleba da amostra/);
  assert.match(s, /Reserva Legal exigida 32,8 ha \(20%/);
  assert.match(s, /\d+ compostas, uma para cada 10 ha ou fração/);
  assert.match(h, /<button type="button" class="botao" id="imovel-geojson">Baixar o mapa \(GeoJSON\)<\/button>/);
  assert.match(s, /não é desmembramento, loteamento nem georreferenciamento/);
  assert.doesNotMatch(s, /aprovad[oa]/i);
});

test("I21: parcela do SIGEF e janela de 1 km com o motivo de cada fonte", async () => {
  const s = await levantamento({ fonte: "sigef" }), hs = T.resultado(contexto(pronto(s))), j = await levantamento({ fonte: "janela" }), hj = T.resultado(contexto(pronto(j)));
  assert.match(texto(hs), /^Parcela do Sistema de Gestão Fundiária \(SIGEF\) que contém a amostra/);
  assert.ok(texto(hs).includes(String(s.imovel.imovel.codigo)));
  assert.match(hj, /^<p class="alerta">/);
  assert.match(texto(hj), /1 km × 1 km em volta da amostra, e não o imóvel/);
  for (const k of ["car", "sigef"]) assert.ok(texto(hj).includes(j.imovel.imovel.motivos[k]), k);
  assert.match(texto(hj), /100,0 ha/);
  [hs, hj].forEach(limpo);
});

test("I21: sem relevo o cartão diz o que faltou, e o levantamento de outra versão não derruba a tela", async () => {
  const t = await levantamento({ relevo: false }), h = T.resultado(contexto(pronto(t)));
  limpo(h);
  assert.match(texto(h), /Sem relevo/);
  assert.match(texto(h), /Relevo sem resposta do modelo de elevação/);
});

test("I21: nenhum texto do cadastro entra sem escape", async () => {
  const t = await levantamento(), j = await levantamento({ fonte: "janela" }), mau = '<img src=x onerror="alert(1)">';
  const a = clone(t.imovel), b = clone(j.imovel);
  Object.assign(a.imovel, { codigo: mau, situacao_cadastro: mau });
  a.alertas.push(mau);
  a.rl.motivo = mau; a.rl.percentual = null; a.rl.exigida_ha = null;
  Object.assign(b.imovel.motivos, { car: mau, sigef: mau });
  for (const imovel of [a, b, { situacao: "falhou", motivo: mau }]) {
    const h = T.resultado(contexto(pronto(t, { imovel })));
    assert.doesNotMatch(h, /<img/);
    assert.match(h, /&lt;img src=x/);
  }
});

// ------------------------------------------------------------------ ligação à página --
test("I21: o cartão só reescreve o que mudou, baixa o GeoJSON e pede a consulta nova", async () => {
  const t = await levantamento(), chamadas = [], ouvintes = {};
  let escritas = 0, c = contexto(pronto(t));
  const alvo = { set innerHTML(h) { escritas++; this.h = h; }, get innerHTML() { return this.h; } };
  const pagina = { resultado: { addEventListener: (ev, f) => { ouvintes[ev] = f; } }, "imovel-resultado": alvo };
  const tela = T.iniciar({ $: (id) => pagina[id], contexto: () => c, baixar: (...x) => chamadas.push(["baixar", ...x]), levantar: () => chamadas.push(["levantar"]) });
  const bloco = tela.bloco();
  assert.match(bloco, /^<section class="cartao" id="cartao-imovel"><h2>Imóvel e melhor uso da área<\/h2><div id="imovel-resultado">/);
  tela.atualizar();
  assert.equal(escritas, 0, "o bloco já está na tela com o mesmo conteúdo");
  c = contexto(pronto(t, { imovel: undefined }));
  tela.atualizar(); tela.atualizar();
  assert.equal(escritas, 1);
  c = contexto(pronto(t));
  tela.atualizar();
  assert.equal(escritas, 2);
  const clicar = (id) => ouvintes.click({ target: { id, closest: () => null } });
  clicar("imovel-geojson"); clicar("imovel-levantar"); clicar("outro");
  assert.equal(chamadas.length, 2);
  const [, nome, mime, dados] = chamadas[0], g = JSON.parse(dados);
  assert.match(nome, /^imovel_P1_2026-12-16_\d{4}\.geojson$/);
  assert.equal(mime, "application/geo+json");
  assert.equal(g.type, "FeatureCollection");
  assert.equal(g.features.filter((f) => f.properties.tipo === "gleba").length, t.imovel.glebas.lista.length);
  assert.deepEqual(chamadas[1], ["levantar"]);
  c = null;
  tela.atualizar();  // sem análise na tela não há o que mostrar
  assert.equal(escritas, 2);
  assert.ok(D.imovel);
});
