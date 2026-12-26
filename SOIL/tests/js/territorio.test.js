/* Levantamento automático do território no app (web/territorio.js), sem internet:
 * as respostas reais do ponto de teste ficam em tests/territorio/respostas.json. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, RAIZ } = require("./_iniciar");
const ORNL = require("./_ornl");

const { D, territorio: T } = iniciar();
const RESP = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
const LAT = -5.26, LON = -40.78, HOJE = "2026-12-11";

function buscarFixo(pedidas) {
  const porUrl = {};
  T.consultas(LAT, LON, "CE", HOJE).forEach((c) => { porUrl[c.url] = c.id; });
  return (url, limite) => {
    pedidas.push([porUrl[url], limite]);
    if (!porUrl[url]) return Promise.reject(new Error("URL inesperada: " + url));
    return new Promise((ok) => setTimeout(() => ok(RESP[porUrl[url]]), porUrl[url] === "municipio" ? 15 : 1));
  };
}

test("levanta as camadas no ponto e consulta o CAR depois de saber a UF", async () => {
  const pedidas = [];
  const lev = await T.levantar(LAT, LON, { buscar: buscarFixo(pedidas), hoje: HOJE, agora: "2026-12-11T12:00:00Z" });
  assert.deepEqual(lev.resultados.map((r) => r.id), T.fontes().map((f) => f.id));
  assert.equal(lev.falhas, 0);
  assert.equal(lev.alertas, 3);
  assert.equal(lev.quando, "2026-12-11T12:00:00Z");
  assert.equal(pedidas[pedidas.length - 1][0], "car", "o CAR espera o município");
  assert.equal(lev.municipio.nome, "Crateús");
  assert.equal(lev.pedologia.codigo, "PV");
  assert.equal(T.resumo(lev), "Atenção: Territórios quilombolas (1); Florestas públicas (CNFP) (2); Processos minerários (1).");
  assert.match(lev.biomassa.texto, /NDVI médio 0,3 .*matéria seca/);
  assert.equal(new Map(pedidas).get("ndvi"), 80);
});

test("serviço fora do ar vira linha 'falhou' e o levantamento termina", async () => {
  const erro = () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" }));
  const lev = await T.levantar(LAT, LON, { buscar: erro, hoje: HOJE });
  assert.equal(lev.falhas, T.fontes().length);
  assert.match(lev.resultados[0].texto, /^Sem resposta do serviço \(tempo esgotado\)/);
  assert.match(lev.resultados.find((r) => r.id === "car").texto, /UF do ponto desconhecida/);
  const lancaNaHora = () => { throw new Error("síncrono"); };
  const lev2 = await T.levantar(LAT, LON, { buscar: lancaNaHora, hoje: HOJE });
  assert.equal(lev2.falhas, T.fontes().length);
});

test("o NDVI e a produção primária vêm do satélite Aqua: o Terra parou de observar em 1º de dezembro de 2026", () => {
  const urls = {}, cfg = T.config();
  T.consultas(LAT, LON, "CE", "2027-06-30").forEach((c) => { urls[c.id] = c.url; });
  assert.match(urls.ndvi, /\/MYD13Q1\/subset\?.*band=250m_16_days_NDVI&startDate=A2027031&endDate=A2027181/);
  assert.match(urls.npp, /\/MYD17A3HGF\/subset\?.*startDate=A2023001&endDate=A2027001/);
  assert.equal(cfg.mapas.wms.find((m) => m.id === "ndvi").camada, "MODIS_Aqua_L3_NDVI_16Day");
  const pedidos = JSON.stringify([T.fontes().map((f) => [f.url, f.fonte, f.camada]), cfg.mapas.wms]);
  assert.ok(!/MOD1[37]|MODIS_Terra|MODIS Terra/.test(pedidos), "nada mais é pedido ao Terra");
});

test("pixel sem valor não é falha do serviço: o texto traz o motivo que a fonte informa", () => {
  const npp = (...v) => T.interpretar("npp", { subset: v.map((x, i) => ({ calendar_date: (2022 + i) + "-01-01", data: [x] })) });
  const urbano = npp(32762, 32762);
  assert.deepEqual([urbano.situacao, urbano.n, urbano.alerta, urbano.itens], ["sem_dados", 0, false, []]);
  assert.equal(urbano.texto, "O serviço respondeu, mas não há valor neste pixel: a NASA o classifica como área urbana ou construída e não calcula a produção primária ali.");
  assert.match(npp(32766).texto, /classifica como corpo d'água e não calcula/);
  assert.match(npp(32767).texto, /neste pixel: a NASA não traz a produção primária dele\.$/);
  // um ano com valor basta; a produção negativa de um ano seco é leitura válida (−30000 a 32700 no guia do produto)
  assert.equal(npp(32762, 5000).situacao, "ok");
  assert.ok(Math.abs(npp(-1000, 5000).dados.media_kgc_m2 - 0.2) < 1e-12);
  const agua = T.interpretar("ndvi", { subset: [{ calendar_date: "2026-11-25", data: [-3000] }] });
  assert.equal(agua.situacao, "sem_dados");
  assert.match(agua.texto, /nenhuma composição do período tem NDVI válido ali, por água, nuvens ou falha de leitura\.$/);
  const sg = T.interpretar("soilgrids", { properties: { layers: [{ name: "clay", unit_measure: { d_factor: 10 }, depths: [{ label: "0-5cm", values: { mean: null } }] }] } });
  assert.equal(sg.situacao, "sem_dados");
  assert.match(sg.texto, /o SoilGrids não estima o solo em área urbana, corpo d'água nem superfície exposta\.$/);
  // a resposta sem leitura nenhuma do pixel continua sendo falha
  assert.equal(T.interpretar("ndvi", { subset: [] }).situacao, "falhou");
  assert.equal(T.interpretar("soilgrids", { properties: { layers: [] } }).situacao, "falhou");
  const lev = T.montar(LAT, LON, [urbano, sg, T.falha("ndvi", "HTTP 502")], "2026-12-11T12:00:00Z");
  assert.equal(lev.falhas, 1, "só a falha conta como falha");
  assert.equal(lev.soilgrids, null);
  assert.equal(T.variaveis(lev, null).terr_npp_ms_t_ha_ano, null, "sem valor é nulo, nunca zero");
});

// NDVI do satélite Aqua em Teresina, como o serviço o devolveu em 25/12/2026
const AQUA = { "2026-08-05": 7262, "2026-08-21": 6756, "2026-09-06": 5750, "2026-09-22": 5779, "2026-10-08": 6051, "2026-10-24": 5894, "2026-11-09": 5484 };
async function ndviEm(servico, hoje) {
  const lev = await T.levantar(-5.04, -42.8, { buscar: servico.buscar, hoje: hoje || "2026-12-25", fontes: ["ndvi"] });
  return Object.assign({ falhas: lev.falhas }, lev.resultados[0]);
}

test("composição com defeito no serviço do ORNL: a série é pedida sem ela, e o texto diz o que ficou de fora", async () => {
  // em 25/12/2026, a composição de 25/11/2026 derrubava todo pedido cuja janela a incluía: toda visita recente ficaria sem NDVI
  const s = ORNL.buscador(ORNL.serie(AQUA), ["2026-11-25"]), r = await ndviEm(s);
  assert.deepEqual(s.pedidos, ["2026-07-28 a 2026-12-25", "2026-07-28 a 2026-11-24", "2026-11-26 a 2026-12-25"]);
  assert.deepEqual([r.situacao, r.dados.n, r.dados.de, r.dados.ate, r.dados.puladas], ["ok", 7, "2026-08-05", "2026-11-09", ["2026-11-25"]]);
  assert.match(r.texto, /^NDVI médio 0,61 .* em 7 composições de 16 dias, .*\. Ficou de fora, por falha do serviço: composição de 25\/11\/2026\.$/);
  assert.ok(!/por falha/.test(r.dados.texto) && !("sem_resposta" in r.dados));
  // com composições mais novas, a série continua depois da data com defeito, em ordem
  const nova = ORNL.buscador(ORNL.serie(Object.assign({ "2026-12-11": 7000, "2026-12-27": 7900 }, AQUA)), ["2026-11-25"]), depois = await ndviEm(nova, "2027-01-20");
  assert.deepEqual([depois.dados.n, depois.dados.ate, depois.dados.ultimo], [7, "2026-12-27", 0.79]);
  // perto do fim da janela não cabe outra composição: um pedido a menos
  const fim = ORNL.buscador(ORNL.serie(AQUA), ["2026-11-25"]);
  assert.equal((await ndviEm(fim, "2026-12-05")).dados.n, 7);
  assert.deepEqual(fim.pedidos, ["2026-07-08 a 2026-12-05", "2026-07-08 a 2026-11-24"]);
  // duas datas com defeito; e o ano, na produção primária
  const duas = await ndviEm(ORNL.buscador(ORNL.serie(AQUA), ["2026-09-06", "2026-10-24"]));
  assert.equal(duas.dados.n, 5);
  assert.match(duas.texto, /Ficou de fora, por falha do serviço: composição de 06\/09\/2026; composição de 24\/10\/2026\.$/);
  const npp = ORNL.buscador(ORNL.serie({ "2022-01-01": 7916, "2023-01-01": 6536, "2024-01-01": 7952, "2025-01-01": 8057 }), ["2024-01-01"]);
  const ano = (await T.levantar(-5.04, -42.8, { buscar: npp.buscar, hoje: "2026-12-25", fontes: ["npp"] })).resultados[0];
  assert.deepEqual(ano.dados.anos, ["2022", "2023", "2025"]);
  assert.match(ano.texto, /Ficou de fora, por falha do serviço: ano de 2024\.$/);
});

test("série do MODIS: a parte sem resposta fica de fora, e a outra vale; sem nenhuma composição lida, é falha", async () => {
  const recente = (ini) => (ini > "2026-11-25" ? 502 : 0), antiga = (ini, fim) => (fim < "2026-11-25" ? 502 : 0);
  const r = await ndviEm(ORNL.buscador(ORNL.serie(AQUA), ["2026-11-25"], recente));
  assert.deepEqual([r.situacao, r.dados.n, r.dados.sem_resposta], ["ok", 7, [["2026-11-26", "2026-12-25"]]]);
  assert.match(r.texto, /por falha do serviço: composição de 25\/11\/2026; período de 26\/11\/2026 a 25\/12\/2026\.$/);
  const nada = await ndviEm(ORNL.buscador(ORNL.serie(AQUA), ["2026-11-25"], antiga));
  assert.deepEqual([nada.situacao, nada.falhas, nada.texto], ["falhou", 1, "Sem resposta do serviço (HTTP 502). Consulte de novo mais tarde."]);
  // sem a data no corpo não há o que refazer: um pedido só
  for (const codigo of [400, 502]) {
    const s = ORNL.buscador(ORNL.serie(AQUA), [], () => codigo);
    assert.match((await ndviEm(s)).texto, new RegExp("^Sem resposta do serviço \\(HTTP " + codigo + "\\)"));
    assert.equal(s.pedidos.length, 1);
  }
  // com defeito em tudo, os pedidos param
  const tudo = ORNL.buscador(ORNL.serie(AQUA), Object.keys(AQUA));
  assert.equal((await ndviEm(tudo)).situacao, "falhou");
  assert.equal(tudo.pedidos.length, 7);
});

test("série do MODIS: período sem composição é resposta, e o pedido só é refeito dentro do primeiro tempo-limite", async () => {
  const s = ORNL.buscador(ORNL.serie(AQUA), []), r = await ndviEm(s, "2028-12-25");
  assert.deepEqual([r.situacao, r.falhas, s.pedidos.length], ["sem_dados", 0, 1]);
  assert.equal(r.texto, "O serviço respondeu, mas não há composição do satélite no período consultado.");
  const url = T.consultas(-5.04, -42.8, null, "2026-12-25").find((c) => c.id === "ndvi").url;
  const lento = ORNL.buscador(ORNL.serie(AQUA), ["2026-11-25"]);
  await assert.rejects(T.buscarSerie((u) => new Promise((ok) => setTimeout(ok, 30)).then(() => lento.buscar(u)), url, 0.01), { name: "HTTP400" });
  assert.equal(lento.pedidos.length, 1, "o laudo espera no máximo 120 s");
});

test("A68: as partes de uma série ficam com o que resta de 120 s", async () => {
  const url = T.consultas(-5.04, -42.8, null, "2026-12-25").find((c) => c.id === "ndvi").url;
  const relogio = Date.now, limites = [];
  let agora = 1e12;
  Date.now = () => agora;
  const comEspera = async (limite, espera) => {
    const s = ORNL.buscador(ORNL.serie(AQUA), ["2026-11-25"]);
    limites.length = 0;
    await T.buscarSerie((u, lim) => { limites.push(lim); if (limites.length === 1) agora += espera * 1000; return s.buscar(u); }, url, limite);
    return limites.slice();
  };
  try {
    assert.deepEqual(await comEspera(80, 70), [80, 50, 50]);
    assert.deepEqual(await comEspera(80, 15), [80, 80, 80]);
  } finally { Date.now = relogio; }
  assert.deepEqual(["ndvi", "npp"].map((id) => D.territorio.fontes.find((f) => f.id === id).tempo_limite_s), [80, 80]);
});

test("o motivo que o serviço escreve no erro HTTP chega à consulta (fetch de verdade, sem o buscar dos testes)", async () => {
  const antes = global.fetch;
  global.fetch = (url) => {
    const r = ORNL.resposta(url, ORNL.serie(AQUA), ["2026-11-25"]);
    return Promise.resolve({ ok: r.status === 200, status: r.status, json: () => Promise.resolve(r.corpo), text: () => Promise.resolve(JSON.stringify(r.corpo)) });
  };
  try {
    assert.equal((await ndviEm({})).dados.n, 7);
    global.fetch = () => Promise.resolve({ ok: false, status: 500, text: () => Promise.reject(new Error("conexão caiu")) });
    assert.match((await ndviEm({})).texto, /^Sem resposta do serviço \(HTTP 500\)/);
  } finally { global.fetch = antes; }
});

test("A67: servidor sobrecarregado ou rede que cai: um segundo pedido, no mesmo tempo-limite; as outras recusas não se repetem", async (t) => {
  const antes = global.fetch, passar = () => new Promise((ok) => setImmediate(ok));
  const erro = (name, message) => Object.assign(new Error(message || "x"), { name });
  const recusa = (status, corpo) => ({ ok: status === 200, status, json: () => Promise.resolve(corpo), text: () => Promise.resolve(JSON.stringify(corpo)) });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // respostas: status HTTP, erro, ou null (só termina no tempo-limite); passos: milissegundos que o relógio anda de cada vez.
  // Devolve o que a consulta tinha e quantos pedidos fizera depois de cada passo; todo caso anda até a consulta terminar.
  async function pedir(respostas, passos) {
    let n = 0, saida = "esperando";
    const vistos = [];
    global.fetch = (url, op) => new Promise((ok, nao) => {
      const r = respostas[n++];
      op.signal.addEventListener("abort", () => nao(erro("AbortError")));
      if (typeof r === "number") ok(recusa(r, "corpo"));
      else if (r) nao(r);
    });
    T.buscarHTTP("https://servico/", 60).then((v) => { saida = v; }, (e) => { saida = T.motivoDoErro(e); });
    for (const ms of passos) { await passar(); t.mock.timers.tick(ms); await passar(); vistos.push([saida, n]); }
    return vistos;
  }
  try {
    for (const passageiro of [502, 503, 504, erro("TypeError", "Failed to fetch")]) {
      assert.deepEqual(await pedir([passageiro, 200], [1499, 1]), [["esperando", 1], ["corpo", 2]]);
    }
    assert.deepEqual(await pedir([503, 504, 200], [1500, 1500]), [["HTTP 504", 2], ["HTTP 504", 2]], "só um segundo pedido");
    for (const [r, motivo] of [[400, "HTTP 400"], [404, "HTTP 404"], [429, "HTTP 429"], [500, "HTTP 500"], [erro("SyntaxError"), "resposta que não se lê"]]) {
      assert.deepEqual(await pedir([r, 200], [1500]), [[motivo, 1]]);
    }
    // o tempo-limite conta do primeiro pedido, e tempo esgotado não se repete
    assert.deepEqual(await pedir([null, 200], [59999, 1, 1500]), [["esperando", 1], ["tempo esgotado", 1], ["tempo esgotado", 1]]);
    assert.deepEqual(await pedir([503, null], [1500, 58499, 1]), [["esperando", 2], ["esperando", 2], ["tempo esgotado", 2]]);
    // sem tempo para o segundo, vale a primeira recusa
    const tarde = new Promise((ok) => setTimeout(() => ok(recusa(503, "corpo")), 59000));
    let n = 0, saida = null;
    global.fetch = () => { n += 1; return tarde; };
    T.buscarHTTP("https://servico/", 60).catch((e) => { saida = T.motivoDoErro(e); });
    for (const ms of [59000, 1500]) { await passar(); t.mock.timers.tick(ms); await passar(); }
    assert.deepEqual([saida, n], ["HTTP 503", 1]);
    // o NDVI inteiro, com todo pedido recusado na primeira vez e a composição com defeito no meio
    const vistos = {};
    global.fetch = (url) => {
      const r = vistos[url] ? ORNL.resposta(url, ORNL.serie(AQUA), ["2026-11-25"]) : { status: 503, corpo: "sobrecarga" };
      vistos[url] = true;
      return Promise.resolve(recusa(r.status, r.corpo));
    };
    let ndvi = null;
    ndviEm({}).then((r) => { ndvi = r; });
    for (let i = 0; i < 9 && !ndvi; i++) { await passar(); t.mock.timers.tick(1500); }
    assert.deepEqual([ndvi.situacao, ndvi.dados.n, ndvi.dados.puladas, "sem_resposta" in ndvi.dados], ["ok", 7, ["2026-11-25"], false]);
  } finally { global.fetch = antes; }
});

test("só pede hosts liberados no APK e nunca campos com nome ou CPF", () => {
  const hosts = new Set(T.hosts());
  const urls = T.consultas(LAT, LON, "CE", HOJE).map((c) => c.url)
    .concat(T.config().mapas.wms.map((m) => T.urlMapa(m, LAT, LON)))
    .concat(T.tilesTerreno(LAT, LON).tiles.map((t) => t.url));
  urls.forEach((u) => assert.ok(hosts.has(new URL(u).hostname), u));
  const proibidos = /nome_embargado|cpf|cnpj|^NOME$|titular/i;
  // exceção conferida: no CNFP, "nome" é o nome da floresta pública (gleba, assentamento, território), não de pessoa
  const nomesDeArea = new Set(["florestas_publicas:nome"]);
  T.fontes().forEach((f) => f.campos.forEach((c) => assert.ok(!proibidos.test(c) || nomesDeArea.has(f.id + ":" + c), f.id + ": " + c)));
});

test("unidade geológica sem litologia: o rótulo termina na sigla, sem travessão", () => {
  const r = T.interpretar("geologia", { features: [{ properties: { nm_unidade: "Piauí", letra_simb: "C2pi", nm_lito1: null } }] });
  assert.equal(r.texto, "No ponto: Piauí (C2pi).");
  assert.deepEqual(r.dados.litos, []);
});

test("o motivo da falha sai em palavras, sem o nome técnico do erro", async () => {
  const erro = (name, message) => Object.assign(new Error(message || "x"), { name });
  const casos = [[erro("AbortError"), "tempo esgotado"], [erro("TimeoutError"), "tempo esgotado"], [erro("HTTP502"), "HTTP 502"],
    [erro("TypeError", "Failed to fetch"), "falha de rede"], [erro("TypeError", "fetch failed"), "falha de rede"],
    [erro("SyntaxError", "Unexpected token <"), "resposta que não se lê"], [erro("TypeError", "x is undefined"), "resposta que não se lê"],
    [new Error("síncrono"), "erro na consulta"], [null, "erro na consulta"]];
  casos.forEach(([e, texto]) => assert.equal(T.motivoDoErro(e), texto));
  const lev = await T.levantar(LAT, LON, { buscar: () => Promise.reject(erro("HTTP503")), hoje: HOJE });
  assert.equal(lev.resultados[0].texto, "Sem resposta do serviço (HTTP 503). Confira no mapa do ONR.");
  // o mapa do ONR não tem NDVI, SoilGrids nem as cartas do IBGE: ali a saída é consultar de novo
  lev.resultados.forEach((r) => assert.match(r.texto, /^(Meio físico|Vegetação e biomassa)$/.test(r.grupo) ? /\)\. Consulte de novo mais tarde\.$/ : /\)\. Confira no mapa do ONR\.$/, r.id));
});

test("o texto da carta sai sem espaço antes da pontuação e com a unidade separada do número", () => {
  const props = { nm_unidade: "Patamares do Parnaíba", nm_regiao: "Baixas Chapadas", forma: "topo convexo", aprof_inci: "muito fraco : até 50m", dens_dren: "média" };
  const r = T.interpretar("geomorfologia", { features: [{ properties: props }] });
  assert.match(r.texto, /aprofundamento muito fraco: até 50 m · drenagem média/);
  assert.equal(T.interpretar("geologia", { features: [{ properties: { nm_unidade: "Unidade", letra_simb: "NP3m", nm_lito1: null } }] }).texto, "No ponto: Unidade (NP3m).");
});

test("camadas com fase devolvem cada feição com a fase, sem cortar em cinco", () => {
  assert.deepEqual(T.interpretar("quilombolas", RESP.quilombolas).dados,
    { feicoes: [{ rotulo: "QUEIMADAS (fase RTID, FEDERAL)", fase: "RTID" }] });
  const flo = T.interpretar("florestas_publicas", RESP.florestas_publicas);
  assert.ok(flo.alerta);
  assert.deepEqual(flo.dados.feicoes, [
    { rotulo: "PA XAVIER (TIPO A, PA, FEDERAL)", fase: "TIPO A" },
    { rotulo: "QUEIMADAS (TIPO A, TRQ, FEDERAL)", fase: "TIPO A" },
  ]);
  assert.deepEqual(T.interpretar("ti_funai", RESP.ti_funai).dados, { feicoes: [] });
  assert.equal(T.interpretar("ucs", RESP.ucs).dados, undefined, "camada sem fase não devolve feições");
  const r = T.interpretar("quilombolas", { features: [
    { attributes: { nm_comunid: "A", fase: "  Titulado  ", esfera: "FEDERAL" } },
    { attributes: { nm_comunid: "A", fase: "Titulado", esfera: "FEDERAL" } },
    { attributes: { nm_comunid: "B", fase: "   ", esfera: "ESTADUAL" } },
    { attributes: { nm_comunid: "C", fase: null, esfera: null } },
    { attributes: { nm_comunid: "D", fase: 3, esfera: "FEDERAL" } },
    null,
  ] });
  assert.equal(r.n, 5);
  assert.deepEqual(r.dados.feicoes.map((x) => x.fase), ["Titulado", null, null, null, null]);
  const muitas = { features: Array.from({ length: 7 }, (_, i) => ({ attributes: { nm_comunid: "Q" + i, fase: "RTID", esfera: "FEDERAL" } })) };
  assert.equal(T.interpretar("quilombolas", muitas).dados.feicoes.length, 7);
});

test("SIGEF vem do WFS do INCRA, sem responsável técnico nem nome da área", () => {
  const u = T.consultas(LAT, LON, "CE", HOJE).find((c) => c.id === "sigef").url;
  assert.ok(u.startsWith("https://geoportal.incra.gov.br/geoserver/wfs?service=WFS&version=1.0.0&request=GetFeature"));
  assert.ok(u.includes("cql_filter=INTERSECTS(geometry%2CPOINT(-40.780000%20-5.260000))"), u);
  const campos = T.fontes().find((f) => f.id === "sigef").campos;
  assert.ok(!campos.includes("rt") && !campos.includes("nome_area"));
  const controle = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "sigef_controle.json"), "utf8"));
  assert.deepEqual(T.interpretar("sigef", controle).itens,
    ["parcela 7a94373b-c0a9-4e7f-bde9-c28b00744541 · REGISTRADA · Particular · 1.358 ha · matrícula 5973"]);
});

/* Imagem RGBA sintética com uma cor só. */
function imagem(larg, alt, cor) {
  const px = new Uint8ClampedArray(larg * alt * 4);
  for (let i = 0; i < larg * alt; i++) px.set(cor.concat(255), 4 * i);
  return { largura: larg, altura: alt, pixels: px };
}

/* Tile Terrarium de um plano que sobe para leste. */
function tilePlano(tx) {
  const px = new Uint8ClampedArray(256 * 256 * 4);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const e = 300 + 2 * (tx * 256 + x - 405000) + 32768, k = 4 * (y * 256 + x);
      px[k] = Math.floor(e / 256); px[k + 1] = Math.floor(e) % 256; px[k + 2] = 0; px[k + 3] = 255;
    }
  }
  return { largura: 256, altura: 256, pixels: px };
}

test("monta os mapas do laudo, com legenda recortada e relevo", async () => {
  const legenda = imagem(40, 60, [255, 255, 255]);
  // quadradinho vazio (início da última seção) em y = 20, e uma classe colorida logo abaixo
  for (let k = 0; k < 9; k++) {
    for (const x of [2, 10]) legenda.pixels.set([0, 0, 0, 255], 4 * ((20 + k) * 40 + x));
    for (let x = 2; x < 11; x++) { legenda.pixels.set([0, 0, 0, 255], 4 * (20 * 40 + x)); legenda.pixels.set([0, 0, 0, 255], 4 * (28 * 40 + x)); }
    for (let x = 2; x < 11; x++) legenda.pixels.set([200, 50, 50, 255], 4 * ((33 + k) * 40 + x));
  }
  const vistos = [];
  const baixar = (url) => { vistos.push(url); return Promise.resolve(url); };
  const decodificar = (url) => {
    if (url.indexOf("GetLegendGraphic") >= 0) return Promise.resolve(legenda);
    if (url.indexOf("terrarium") >= 0) return Promise.resolve(tilePlano(Number(url.split("/").slice(-2)[0])));
    if (url.indexOf("gibs") >= 0) return Promise.reject(new Error("fora do ar"));
    return Promise.resolve(imagem(512, 512, [120, 180, 90]));
  };
  const m = await T.mapas(LAT, LON, { baixar, decodificar });
  assert.deepEqual(Object.keys(m.imagens).sort(), ["declive", "geologia", "pedologia", "topografia", "vegetacao"]);
  const leg = m.imagens.pedologia.legenda;
  assert.equal(leg.y, 31);
  assert.equal(leg.altura, 60 - 31);
  assert.equal(leg.largura, 14);
  assert.equal(m.imagens.pedologia.marcador, "circulo");
  const geo = T.tilesTerreno(LAT, LON);
  assert.equal(m.imagens.topografia.mapa.largura, geo.lado);
  assert.equal(m.imagens.declive.marcador, "cruz");
  // o plano sobe 2 m por pixel (cerca de 38 m): declive de 2/38 ≈ 5,3%
  assert.ok(Math.abs(m.terreno.declive_ponto_pct - 200 / geo.mpp) < 1e-9);
  assert.equal(m.terreno.classe_relevo, "suave ondulado");
  assert.equal(m.terreno.orientacao, "vertente voltada para oeste");
  assert.ok(vistos.some((u) => u.indexOf("gibs") >= 0), "tentou o NDVI, que ficou de fora por erro");
});

/* ------------------------------------------------------------- falhas do radar no relevo -- */
const BLOCOS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "territorio", "relevo_blocos.json"), "utf8")).blocos;
const extremos = (v) => [Math.min(...v), Math.max(...v)];

test("relevo público: poços e picos do radar saem, e o que entra no lugar bate com o modelo de outro satélite (blocos reais)", () => {
  const media = (v) => v.reduce((a, b) => a + b, 0) / v.length, lidos = BLOCOS.filter((b) => b.copernicus);
  assert.equal(lidos.length, 4);
  lidos.forEach((b) => {
    const r = T.corrigirRelevo(b.alturas, b.lado), erro = (v, k) => Math.abs(v[k] - b.copernicus[k]);
    // o fundo do mar vira 0 m de qualquer modo: só contam as células trocadas de fato
    const mudou = b.alturas.map((h, k) => k).filter((k) => r.alturas[k] !== Math.max(0, b.alturas[k]));
    assert.ok(mudou.length >= 3 && mudou.length <= r.trocadas && r.trocadas <= 16, `${b.nome}: ${r.trocadas} células`);
    assert.ok(media(mudou.map((k) => erro(b.alturas, k))) > 80, b.nome + ": erro antes");
    assert.ok(media(mudou.map((k) => erro(r.alturas, k))) < 12, b.nome + ": erro depois");
    assert.deepEqual(mudou.filter((k) => erro(r.alturas, k) > erro(b.alturas, k) + 5), [], b.nome + ": nenhuma célula piora");
    assert.ok(Math.max(...b.alturas.map((_, k) => erro(b.alturas, k))) > 150 && Math.max(...b.alturas.map((_, k) => erro(r.alturas, k))) < 100, b.nome + ": não sobra salto de mais de 100 m");
  });
});

test("relevo público: paredão de verdade não é tocado", () => {
  BLOCOS.filter((b) => b.tipo === "paredao").forEach((b) => {
    const r = T.corrigirRelevo(b.alturas, b.lado);
    assert.equal(r.trocadas, 0, b.nome);
    assert.deepEqual(r.alturas, b.alturas, b.nome);
  });
  // degrau vertical de 300 m, reto e em quina, e encosta de 45 graus
  const lado = 21, de = (f) => Array.from({ length: lado * lado }, (_, k) => f(Math.floor(k / lado), k % lado));
  [de((i, j) => (j < 9 ? 100 : 400)), de((i, j) => (j < 9 || i < 9 ? 100 : 400)), de((i, j) => 200 + 38 * j), de((i, j) => 900 - 38 * Math.hypot(i - 10, j - 10))]
    .forEach((g, n) => assert.equal(T.corrigirRelevo(g, lado).trocadas, 0, "relevo " + n));
});

test("relevo público: no plano inclinado a célula refeita volta ao plano, e o fundo do mar entra como 0 m", () => {
  const lado = 15, plano = Array.from({ length: lado * lado }, (_, k) => 200 + 12 * (k % lado) - 7 * Math.floor(k / lado)), furado = plano.slice(), meio = 7 * lado + 7;
  furado[meio] = -500;
  const r = T.corrigirRelevo(furado, lado);
  assert.equal(r.trocadas, 1);
  assert.ok(Math.abs(r.alturas[meio] - plano[meio]) < 1e-9);
  const mar = T.corrigirRelevo(plano.map((_, k) => (k % lado < 5 ? -40 : 3)), lado);
  assert.equal(mar.trocadas, 0);
  assert.deepEqual(extremos(mar.alturas), [0, 3]);
});

test("mapas: o relevo corrigido vale para o texto, as figuras e a divisão do imóvel, e o texto conta as trocas", async () => {
  const geo = T.tilesTerreno(LAT, LON);
  const comFalha = (tx, ty) => {
    const t = tilePlano(tx), x = geo.x0 + geo.c + 30 - 256 * tx, y = geo.y0 + geo.c - 256 * ty;
    if (x >= 0 && x < 256 && y >= 0 && y < 256) t.pixels.set([126, 0, 0, 255], 4 * (y * 256 + x));  // −512 m
    return t;
  };
  const decodificar = (url) => (url.indexOf("terrarium") >= 0 ? Promise.resolve(comFalha(...url.replace(".png", "").split("/").slice(-2).map(Number))) : Promise.reject(new Error("fora")));
  const m = await T.mapas(LAT, LON, { baixar: (u) => Promise.resolve(u), decodificar });
  assert.equal(m.terreno.celulas_trocadas, 1);
  assert.ok(Math.abs(m.terreno.amplitude_m - 2 * (geo.lado - 1)) < 1e-9, "amplitude do plano, sem o poço");
  assert.ok(Math.min(...m.grade.alturas) > 0);
  assert.match(m.terreno.texto, /1 célula do modelo de relevo tinha altitude impossível, falha do radar, e foi refeita pelas vizinhas\.$/);
  assert.ok(!/falha do radar/.test(T.terreno(m.grade.alturas, geo).texto));
  assert.match(T.terreno(m.grade.alturas, geo, 12).texto, /12 células do modelo de relevo tinham altitude impossível, falha do radar, e foram refeitas pelas vizinhas\.$/);
});

test("altitude acima de mil metros sai com ponto de milhar", () => {
  const lado = 41, geo = { lado, mpp: 30, c: 20 };
  assert.match(T.terreno(new Array(lado * lado).fill(2723.6), geo).texto, /^Altitude de 2\.724 m\. Declive de 0%/);
  assert.match(T.terreno(new Array(lado * lado).fill(999.4), geo).texto, /^Altitude de 999 m\./);
});

test("textos do app: o plural sai pela quantidade, sem “(s)”", () => {
  const ruins = [];
  fs.readdirSync(path.join(RAIZ, "web")).filter((f) => f.endsWith(".js") && f !== "dados.js" && f !== "modelo.js").forEach((f) => {
    fs.readFileSync(path.join(RAIZ, "web", f), "utf8").split("\n").forEach((l, i) => {
      if (/[a-zçãéíóú]\((?:s|es|ões)\)(?:["'”]| [a-zà-ú]|, [a-zà-ú]+ [a-zà-ú])/.test(l)) ruins.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
    });
  });
  assert.deepEqual(ruins, []);
  assert.match(T.resumo({ resultados: [], falhas: 1 }), / 1 serviço sem resposta: consulte de novo mais tarde\.$/);
  assert.match(T.resumo({ resultados: [], falhas: 2 }), / 2 serviços sem resposta: consulte de novo mais tarde\.$/);
});

/* ---------------------------------------------------- variáveis para a estatística (1.6.0) -- */
async function levFixo(op) {
  return T.levantar(LAT, LON, Object.assign({ buscar: buscarFixo([]), hoje: HOJE, agora: "2026-12-11T12:00:00Z" }, op || {}));
}

test("variáveis do território: uma coluna por campo, com os valores de cada camada", async () => {
  const lev = await levFixo();
  const terreno = { altitude_m: 301.4, declive_ponto_pct: 5.26, declive_medio_pct: 4.9, tpi_m: -1.2, classe_relevo: "suave ondulado", texto: "x" };
  const v = T.variaveis(lev, terreno);
  assert.deepEqual(Object.keys(v), T.CAMPOS_VARIAVEIS);
  assert.deepEqual(T.VARIAVEIS.map((x) => x.campo), T.CAMPOS_VARIAVEIS);
  assert.deepEqual(v, {
    terr_consulta_utc: "2026-12-11T12:00:00Z", terr_municipio: "Crateús – CE", terr_municipio_ibge: "2304103",
    terr_pedologia_simbolo: "PVe", terr_pedologia_classe: "PV", terr_pedologia_ordem: "ARGISSOLO",
    terr_geologia_unidade: "Tamboril-Santa Quitéria", terr_geologia_sigla: "NP2NP3(G)tsq",
    terr_geomorfologia: "Depressão Sertaneja Setentrional", terr_vegetacao: "4Ag - Agropecuária",
    terr_sg_argila_0_30_pct: lev.soilgrids.argila_a, terr_sg_argila_30_100_pct: lev.soilgrids.argila_b,
    terr_sg_ph_agua: 6, terr_sg_carbono_g_kg: lev.soilgrids.carbono_g_kg, terr_npp_ms_t_ha_ano: lev.biomassa.npp.ms_t_ha_ano,
    terr_altitude_m: 301.4, terr_declive_ponto_pct: 5.26, terr_declive_medio_pct: 4.9, terr_tpi_m: -1.2, terr_classe_relevo: "suave ondulado"
  });
  assert.ok(Math.abs(v.terr_sg_argila_0_30_pct - 23.983333333333334) < 1e-12);
  assert.ok(Math.abs(v.terr_npp_ms_t_ha_ano - 16.202659574468086) < 1e-12);
  const usos = {};
  T.VARIAVEIS.forEach((x) => { usos[x.campo] = x.uso; });
  ["terr_sg_argila_0_30_pct", "terr_sg_ph_agua", "terr_sg_carbono_g_kg"].forEach((k) => assert.equal(usos[k], "covariavel", k));
  assert.equal(usos.terr_municipio, "identificacao");
  assert.ok(T.VARIAVEIS.every((x) => x.uso !== "alvo"), "estimativa do território nunca é alvo");
  assert.match(T.VARIAVEIS.find((x) => x.campo === "terr_sg_argila_0_30_pct").resolucao, /250 m/);
});

test("variáveis do território: camada que falhou e relevo ausente ficam nulos, nunca zero", async () => {
  const erro = () => Promise.reject(Object.assign(new Error("x"), { name: "AbortError" }));
  const lev = await T.levantar(LAT, LON, { buscar: erro, hoje: HOJE, agora: "2026-12-11T12:00:00Z" });
  const v = T.variaveis(lev, null);
  T.CAMPOS_VARIAVEIS.forEach((k) => assert.equal(v[k], k === "terr_consulta_utc" ? "2026-12-11T12:00:00Z" : null, k));
  const vazio = T.variaveis(null, null);
  T.CAMPOS_VARIAVEIS.forEach((k) => assert.equal(vazio[k], null, k));
  // SoilGrids com o pH e sem a argila: só o pH entra
  const parcial = T.variaveis({ quando: "q", soilgrids: { argila_a: null, argila_b: null, ph: 5.4, carbono_g_kg: null }, resultados: [] }, null);
  assert.equal(parcial.terr_sg_ph_agua, 5.4);
  assert.equal(parcial.terr_sg_argila_0_30_pct, null);
});

test("levantamento só das camadas pedidas (para completar o banco)", async () => {
  const pedidas = [];
  const ids = ["municipio", "geologia", "geomorfologia", "pedologia", "soilgrids", "vegetacao", "npp"];  // na ordem das fontes
  const lev = await levFixo({ buscar: buscarFixo(pedidas), fontes: ids });
  assert.deepEqual(lev.resultados.map((r) => r.id), ids);
  assert.deepEqual(pedidas.map((p) => p[0]).sort(), ids.slice().sort());
  assert.equal(lev.falhas, 0);
  assert.equal(T.variaveis(lev, null).terr_pedologia_classe, "PV");
  assert.equal(T.FONTES_VARIAVEIS.join(","), ids.join(","));
});

test("relevo do ponto sem os mapas", async () => {
  const vistos = [];
  const baixar = (url) => { vistos.push(url); return Promise.resolve(url); };
  const decodificar = (url) => Promise.resolve(tilePlano(Number(url.split("/").slice(-2)[0])));
  const t = await T.relevo(LAT, LON, { baixar, decodificar });
  const geo = T.tilesTerreno(LAT, LON);
  assert.ok(Math.abs(t.declive_ponto_pct - 200 / geo.mpp) < 1e-9);
  assert.equal(t.classe_relevo, "suave ondulado");
  assert.ok(vistos.every((u) => u.indexOf("terrarium") >= 0), "só os tiles do relevo");
  assert.equal(vistos.length, geo.tiles.length);
  const falhou = await T.relevo(LAT, LON, { baixar: () => Promise.reject(new Error("fora")), decodificar });
  assert.equal(falhou, null);
});
