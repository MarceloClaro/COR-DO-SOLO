/* Mapas do território guardados para o laudo (docs/AGUA_SOLO_ESPEC.md, seção 3): as funções puras de web/territorio.js.
 * A1 registro, A2 retenção, A3 restauração, A4 decisão da emissão, A7 situação dos mapas e A9 metadados da exportação. */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { iniciar, RAIZ } = require("./_iniciar");

const { territorio: T } = iniciar();

const sha = (b) => crypto.createHash("sha256").update(Buffer.from(b)).digest("hex");
const b64 = (b) => Buffer.from(b).toString("base64");
const ORDEM = ["pedologia", "geologia", "topografia", "declive", "drenagem", "vegetacao", "ndvi", "magnetismo"];
const SALVO = "2026-12-16T15:05:00Z";

function bytes(n, semente) {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + semente) % 256;
  return b;
}
/* Imagem como o app a guarda na memória (prepararImagens): JPEG, tamanho e o endereço data: da tela. */
function imagemTela(k, i) {
  const j = bytes(200 + i, i);
  const im = { titulo: "Título de " + k, fonte: "Fonte de " + k, jpeg: j, largura: 512 - i, altura: 480 + i,
    url: "data:image/jpeg;base64," + b64(j), legenda: null };
  if (k === "pedologia") {
    const lj = bytes(50, 99);
    im.legenda = { jpeg: lj, largura: 14, altura: 29, url: "data:image/jpeg;base64," + b64(lj) };
  }
  if (k === "topografia") im.largura_m = 7600;
  if (k === "magnetismo") im.nota = "Grade de 2 minutos de arco.";
  return im;
}
function atualPronto(chaves) {
  const imagens = {};
  (chaves || ORDEM).forEach((k, i) => { imagens[k] = imagemTela(k, i); });
  return {
    chave: "-5.178000,-40.678000|2026-12-16", ponto: "-5.178000,-40.678000", lat: -5.178, lon: -40.678,
    ref: { data: "2026-12-16", origem: "exif" }, situacao: "pronto", inicio: 1, analises: ["a1", "a2"],
    lev: { quando: "2026-12-16T15:00:00Z", resultados: [{ id: "municipio", situacao: "ok" }], falhas: 0 },
    terreno: { altitude_m: 301, texto: "Relevo suave ondulado." }, geo: { quando: "2026-12-16T15:01:00Z", resultados: [] },
    imovel: { situacao: "ok", fonte: "janela", area_ha: 100 }, imagens, registros: [{ id: "territorio|x" }], promessa: Promise.resolve(),
  };
}
const OP = { sha256: sha, salvo_em: SALVO, app_versao: "1.8.0" };

/* ---------------------------------------------------------------- A1 -- */
test("A1: o registro dos mapas tem o SHA-256 de cada JPEG e da legenda, sem endereços data:", () => {
  const atual = atualPronto();
  const reg = T.registroMapas(atual, OP);
  assert.deepEqual(Object.keys(reg).sort(),
    ["app_versao", "geo", "id", "imagens", "imovel", "lat", "lev", "lon", "ponto", "ref", "salvo_em", "terreno"]);
  assert.equal(reg.id, atual.chave);
  assert.equal(reg.ponto, atual.ponto);
  assert.equal(reg.lat, -5.178);
  assert.equal(reg.lon, -40.678);
  assert.deepEqual(reg.ref, atual.ref);
  assert.equal(reg.salvo_em, SALVO);
  assert.equal(reg.app_versao, "1.8.0");
  assert.deepEqual(reg.lev, atual.lev);
  assert.deepEqual(reg.terreno, atual.terreno);
  assert.deepEqual(reg.geo, atual.geo);
  assert.deepEqual(reg.imovel, atual.imovel);
  assert.deepEqual(Object.keys(reg.imagens), ORDEM, "na ordem do laudo");
  ORDEM.forEach((k) => {
    const im = reg.imagens[k], orig = atual.imagens[k];
    assert.equal(im.sha256, sha(orig.jpeg), k);
    assert.deepEqual(Array.from(im.jpeg), Array.from(orig.jpeg), k);
    assert.equal(im.titulo, orig.titulo);
    assert.equal(im.fonte, orig.fonte);
    assert.equal(im.largura, orig.largura);
    assert.equal(im.altura, orig.altura);
    assert.ok(!("url" in im), "sem endereço data: em " + k);
  });
  const leg = reg.imagens.pedologia.legenda;
  assert.deepEqual(Object.keys(leg).sort(), ["altura", "jpeg", "largura", "sha256"]);
  assert.equal(leg.sha256, sha(atual.imagens.pedologia.legenda.jpeg));
  assert.equal(reg.imagens.geologia.legenda, null);
  assert.equal(reg.imagens.topografia.largura_m, 7600);
  assert.equal(reg.imagens.magnetismo.nota, "Grade de 2 minutos de arco.");
  assert.ok(!("largura_m" in reg.imagens.pedologia) && !("nota" in reg.imagens.pedologia), "campos opcionais só onde existem");
  // o registro vai para o IndexedDB: tem de passar pela clonagem estruturada (nada de promessa nem função)
  const clone = structuredClone(reg);
  assert.equal(clone.imagens.declive.sha256, reg.imagens.declive.sha256);
  assert.ok(!JSON.stringify(clone).includes("data:image"), "nenhum endereço data: no registro");
});

test("A1: só o levantamento pronto vira registro; pronto sem imagens guarda as camadas", () => {
  assert.equal(T.registroMapas(Object.assign(atualPronto(), { situacao: "mapas" }), OP), null);
  assert.equal(T.registroMapas(Object.assign(atualPronto(), { situacao: "falhou" }), OP), null);
  assert.equal(T.registroMapas(null, OP), null);
  const vazio = T.registroMapas(atualPronto([]), OP);
  assert.deepEqual(vazio.imagens, {});
  assert.deepEqual(vazio.lev, atualPronto().lev);
  // imagem sem bytes (o navegador não converteu) fica de fora
  const a = atualPronto(["pedologia", "geologia"]);
  delete a.imagens.geologia.jpeg;
  assert.deepEqual(Object.keys(T.registroMapas(a, OP).imagens), ["pedologia"]);
});

/* ---------------------------------------------------------------- A2 -- */
test("A2: a retenção deixa os 30 registros mais recentes", () => {
  const regs = [];
  for (let i = 0; i < 35; i++) regs.push({ id: "p" + String(i).padStart(2, "0"), salvo_em: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() });
  const embaralhados = regs.slice().reverse().sort((a, b) => (a.id.charCodeAt(2) % 3) - (b.id.charCodeAt(2) % 3));
  assert.equal(T.MAX_MAPAS, 30);
  assert.deepEqual(T.excedentesMapas(embaralhados).sort(), ["p00", "p01", "p02", "p03", "p04"]);
  assert.deepEqual(T.excedentesMapas(embaralhados, 33).sort(), ["p00", "p01"]);
  assert.deepEqual(T.excedentesMapas(regs.slice(0, 30)), []);
  assert.deepEqual(T.excedentesMapas([]), []);
  // empate em salvo_em: decide o id, para o resultado não depender da ordem do banco
  const iguais = [{ id: "b", salvo_em: SALVO }, { id: "a", salvo_em: SALVO }, { id: "c", salvo_em: SALVO }];
  assert.deepEqual(T.excedentesMapas(iguais, 2), ["a"]);
  assert.deepEqual(T.excedentesMapas(iguais.slice().reverse(), 2), ["a"]);
});

/* ---------------------------------------------------------------- A3 -- */
test("A3: a restauração refaz os endereços data: e marca a origem 'salvo'", () => {
  const atual = atualPronto();
  const t = T.restaurarMapas(structuredClone(T.registroMapas(atual, OP)), { base64: b64 });
  assert.equal(t.chave, atual.chave);
  assert.equal(t.ponto, atual.ponto);
  assert.equal(t.lat, atual.lat);
  assert.equal(t.lon, atual.lon);
  assert.deepEqual(t.ref, atual.ref);
  assert.equal(t.situacao, "pronto");
  assert.equal(t.origem, "salvo");
  assert.equal(t.salvo_em, SALVO);
  assert.deepEqual(t.lev, atual.lev);
  assert.deepEqual(t.terreno, atual.terreno);
  assert.deepEqual(t.geo, atual.geo);
  assert.deepEqual(t.imovel, atual.imovel);
  // registro gravado antes da divisão do imóvel (docs/IMOVEL_USO_ESPEC.md, A5)
  const antigo = T.registroMapas(atual, OP);
  delete antigo.imovel;
  assert.equal(T.restaurarMapas(antigo, { base64: b64 }).imovel, null);
  assert.deepEqual(t.analises, []);
  assert.deepEqual(Object.keys(t.imagens), ORDEM);
  ORDEM.forEach((k) => {
    assert.equal(t.imagens[k].url, atual.imagens[k].url, k);
    assert.equal(t.imagens[k].sha256, sha(atual.imagens[k].jpeg));
  });
  assert.equal(t.imagens.pedologia.legenda.url, atual.imagens.pedologia.legenda.url);
  assert.equal(t.imagens.topografia.largura_m, 7600);
  assert.equal(T.restaurarMapas(null, { base64: b64 }), null);
  assert.equal(T.restaurarMapas({ id: "" }, { base64: b64 }), null);
});

/* --------------------------------------------------------------- A45 -- */
test("A45: a consulta nova não perde mapa: o que não veio fica com a data da consulta anterior", () => {
  const antes = atualPronto(), nova = atualPronto(["pedologia", "topografia"]);
  nova.lev = Object.assign({}, nova.lev, { quando: "2026-12-20T10:00:00Z" });
  nova.imagens.pedologia.titulo = "Mapa novo";
  const ims = T.completarMapas(nova, antes);
  assert.deepEqual(Object.keys(ims).sort(), ORDEM.slice().sort());
  assert.equal(ims.pedologia.titulo, "Mapa novo", "o mapa que veio agora vale");
  assert.ok(!("consulta_em" in ims.pedologia));
  assert.equal(ims.geologia.consulta_em, "2026-12-16T15:00:00Z");
  assert.ok(!("consulta_em" in antes.imagens.geologia), "o levantamento anterior não muda");
  // a data é a da consulta que trouxe a imagem, mesmo depois de outra consulta sem ela e de guardar e restaurar
  nova.imagens = ims;
  const volta = T.restaurarMapas(structuredClone(T.registroMapas(nova, OP)), { base64: b64 });
  assert.equal(volta.imagens.geologia.consulta_em, "2026-12-16T15:00:00Z");
  const terceira = atualPronto(["pedologia"]);
  assert.equal(T.completarMapas(terceira, volta).geologia.consulta_em, "2026-12-16T15:00:00Z");
  assert.equal(T.completarMapas(terceira, volta).topografia.consulta_em, "2026-12-20T10:00:00Z");
  assert.equal(T.metadadosMapas([T.registroMapas(nova, OP)])[0].imagens.geologia.consulta_em, "2026-12-16T15:00:00Z");
  // sem consulta anterior, ou com imagem sem bytes, não inventa nada
  assert.deepEqual(Object.keys(T.completarMapas(terceira, null)), ["pedologia"]);
  assert.deepEqual(Object.keys(T.completarMapas(terceira, { imagens: { ndvi: { titulo: "x" } } })), ["pedologia"]);
});

/* --------------------------------------------------------------- A65 -- */
test("A65: a camada que não respondeu agora continua com a resposta e a data da consulta anterior", () => {
  const RESP = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
  const IDS = ["municipio", "car", "ndvi", "npp", "quilombolas"], D1 = "2026-12-16T15:00:00Z", D2 = "2026-12-20T10:00:00Z";
  const lido = (id) => T.interpretar(id, RESP[id]), sem = (id) => T.falha(id, "HTTP 502");
  const levantar = (resultados, quando) => T.montar(-5.26, -40.78, resultados, quando);
  const datas = (lev) => lev.resultados.map((r) => [r.id, r.situacao, r.consulta_em]);
  const antes = levantar(IDS.map(lido), D1), copia = structuredClone(antes);
  const urbano = T.interpretar("npp", { subset: [{ calendar_date: "2025-01-01", data: [32762] }] });
  const nova = levantar([sem("municipio"), sem("car"), lido("ndvi"), urbano, sem("quilombolas")], D2);
  const lev = T.completarCamadas(nova, antes);
  assert.deepEqual(datas(lev), [["municipio", "ok", D1], ["car", "ok", D1], ["ndvi", "ok", undefined], ["npp", "sem_dados", undefined],
    ["quilombolas", "ok", D1]], "sem valor no ponto é resposta: vale a nova");
  // o que sai do conjunto das camadas é refeito, e a data do levantamento é a da consulta nova
  assert.deepEqual([lev.municipio.nome, lev.falhas, lev.alertas, lev.quando], ["Crateús", 0, 1, D2]);
  assert.ok(lev.biomassa.ndvi && !lev.biomassa.npp);
  assert.deepEqual(lev.resultados[1].dados, antes.resultados[1].dados);
  assert.deepEqual(antes, copia, "o levantamento anterior não muda");
  assert.equal(nova.falhas, 3, "nem o novo");
  // a data é a da consulta que trouxe a camada, mesmo depois de outra consulta sem ela e de guardar e restaurar
  const atual = Object.assign(atualPronto(), { lev }), volta = T.restaurarMapas(structuredClone(T.registroMapas(atual, OP)), { base64: b64 });
  const fim = T.completarCamadas(levantar(IDS.map(sem), "2026-12-22T10:00:00Z"), volta.lev);
  assert.deepEqual(datas(fim), [["municipio", "ok", D1], ["car", "ok", D1], ["ndvi", "ok", D2], ["npp", "sem_dados", D2], ["quilombolas", "ok", D1]]);
  // sem o que completar, o levantamento volta como veio
  assert.equal(T.completarCamadas(nova, null), nova);
  assert.equal(T.completarCamadas(nova, levantar(IDS.map(sem), D1)), nova);
  assert.equal(T.completarCamadas(antes, nova), antes);
  assert.equal(T.completarCamadas(nova, Object.assign({}, antes, { lat: -5.260001 })), nova, "outro ponto não completa nada");
});

/* ---------------------------------------------------------------- A4 -- */
test("A4: proximoPassoMapas segue a tabela de M3, na ordem", () => {
  const salvo = { id: "x" };
  const P = (atual, extra) => T.proximoPassoMapas(Object.assign({ atual, salvo: null, online: true, coordenadas: true, automatico: true }, extra));
  const s = (situacao) => ({ situacao });
  assert.equal(P(s("pronto"), { coordenadas: false }), "sem_coordenadas");
  assert.equal(P(s("pronto"), { online: false, automatico: false }), "usar");
  assert.equal(P(s("consultando"), { salvo }), "aguardar");
  assert.equal(P(s("mapas"), { automatico: false }), "aguardar");
  assert.equal(P(null, { salvo, online: false }), "restaurar");
  assert.equal(P(s("falhou"), { salvo }), "restaurar");
  assert.equal(P(s("sem_internet"), { salvo }), "restaurar");
  assert.equal(P(s("falhou")), "usar");
  assert.equal(P(null, { automatico: false }), "nao_levantado");
  assert.equal(P(null, { automatico: false, online: false }), "nao_levantado");
  assert.equal(P(null), "levantar");
  assert.equal(P(s("sem_internet")), "levantar");
  // a pessoa já tentou "Levantar agora" com a consulta desligada: a vontade dela vale na emissão
  assert.equal(P(s("sem_internet"), { automatico: false }), "levantar");
  assert.equal(P(s("sem_internet"), { automatico: false, online: false }), "sem_internet");
  assert.equal(P(null, { online: false }), "sem_internet");
  assert.equal(P(s("sem_internet"), { online: false }), "sem_internet");
});

/* ---------------------------------------------------------------- A7 -- */
test("A7: os oito mapas presentes dão 'ok', com a origem e a data", () => {
  const s = T.situacaoMapas(atualPronto(), { coordenadas: true, online: true, automatico: true });
  assert.deepEqual(s, { estado: "ok", presentes: ORDEM, faltam: [], origem: "consulta", salvo_em: null });
  const r = T.restaurarMapas(T.registroMapas(atualPronto(), OP), { base64: b64 });
  const s2 = T.situacaoMapas(r, { coordenadas: true, online: false, automatico: true });
  assert.equal(s2.estado, "ok");
  assert.equal(s2.origem, "salvo");
  assert.equal(s2.salvo_em, SALVO);
});

test("A7: mapa que o serviço não mandou é ausente com o motivo; a drenagem depende da topografia", () => {
  const atual = atualPronto(ORDEM.filter((k) => !["topografia", "drenagem", "ndvi"].includes(k)));
  const s = T.situacaoMapas(atual, { coordenadas: true, online: true, automatico: true });
  assert.equal(s.estado, "parcial");
  assert.deepEqual(s.presentes, ["pedologia", "geologia", "declive", "vegetacao", "magnetismo"]);
  assert.deepEqual(s.faltam, [
    { chave: "topografia", titulo: "Mapa topográfico", motivo: "o serviço não respondeu" },
    { chave: "drenagem", titulo: "Mapa de drenagem", motivo: "depende do mapa topográfico" },
    { chave: "ndvi", titulo: "Índice de vegetação (NDVI)", motivo: "o serviço não respondeu" },
  ]);
  // com a topografia presente, a drenagem que falta é falta do serviço (a bacia não mandou trechos)
  const sem = T.situacaoMapas(atualPronto(ORDEM.filter((k) => k !== "drenagem")), { coordenadas: true, online: true, automatico: true });
  assert.deepEqual(sem.faltam, [{ chave: "drenagem", titulo: "Mapa de drenagem", motivo: "o serviço não respondeu" }]);
});

test("A7: espera esgotada, sem internet, falha, consulta desligada e análise sem coordenadas", () => {
  const titulos = {
    pedologia: "Mapa de solos", geologia: "Mapa geológico", topografia: "Mapa topográfico", declive: "Mapa de declive",
    drenagem: "Mapa de drenagem", vegetacao: "Mapa de vegetação e uso", ndvi: "Índice de vegetação (NDVI)",
    magnetismo: "Anomalia magnética a 4 km de altitude (EMAG2v3)",
  };
  const todos = (motivo, exceto) => ORDEM.filter((k) => !(exceto || []).includes(k)).map((k) => ({ chave: k, titulo: titulos[k], motivo }));
  const ctx = { coordenadas: true, online: true, automatico: true };

  // a emissão só encontra o levantamento em andamento depois de esperar os 120 s
  for (const situacao of ["consultando", "mapas"]) {
    const andando = Object.assign(atualPronto(situacao === "mapas" ? ["pedologia", "geologia"] : []), { situacao });
    const te = T.situacaoMapas(andando, ctx);
    assert.equal(te.estado, "tempo_esgotado");
    const chegaram = situacao === "mapas" ? ["pedologia", "geologia"] : [];
    assert.deepEqual(te.presentes, chegaram);
    assert.deepEqual(te.faltam, todos("tempo esgotado", chegaram));
  }

  for (const atual of [null, { situacao: "sem_internet", imagens: {} }]) {
    const si = T.situacaoMapas(atual, Object.assign({}, ctx, { online: false }));
    assert.deepEqual(si, { estado: "sem_internet", presentes: [], faltam: todos("sem internet"), origem: null, salvo_em: null });
  }
  const fa = T.situacaoMapas({ situacao: "falhou", imagens: {} }, ctx);
  assert.equal(fa.estado, "falhou");
  assert.deepEqual(fa.faltam, todos("o serviço não respondeu"));

  const nl = T.situacaoMapas(null, Object.assign({}, ctx, { automatico: false }));
  assert.equal(nl.estado, "nao_levantado");
  assert.deepEqual(nl.faltam, todos("consulta automática desligada"));
  const nf = T.situacaoMapas(null, ctx);
  assert.equal(nf.estado, "nao_levantado");
  assert.deepEqual(nf.faltam, todos("levantamento não feito"));

  const sc = T.situacaoMapas(atualPronto(), Object.assign({}, ctx, { coordenadas: false }));
  assert.deepEqual(sc, { estado: "sem_coordenadas", presentes: [], faltam: todos("análise sem coordenadas"), origem: null, salvo_em: null });
});

test("A7: os títulos dos mapas ausentes são os das figuras do laudo", () => {
  assert.deepEqual(T.ORDEM_MAPAS, ORDEM);
  const wms = T.config().mapas.wms;
  wms.forEach((m) => assert.equal(T.TITULOS_MAPAS[m.id], m.titulo));
  assert.equal(T.TITULOS_MAPAS.topografia, "Mapa topográfico");
  assert.equal(T.TITULOS_MAPAS.declive, "Mapa de declive");
});

/* ---------------------------------------------------------------- A9 -- */
test("A9: os metadados dos mapas para a exportação têm os SHA-256 e nenhum byte de imagem", () => {
  const r1 = T.registroMapas(atualPronto(), OP);
  const r2 = T.registroMapas(Object.assign(atualPronto(["geologia"]), { chave: "-5.2,-40.7|2026-12-17", ponto: "-5.2,-40.7" }),
    Object.assign({}, OP, { salvo_em: "2026-12-17T10:00:00Z" }));
  const m = T.metadadosMapas([r2, r1]);
  assert.deepEqual(m.map((x) => x.id), [r1.id, r2.id], "em ordem de gravação");
  assert.deepEqual(Object.keys(m[0]).sort(), ["app_versao", "id", "imagens", "ponto", "salvo_em"]);
  const ped = m[0].imagens.pedologia;
  assert.deepEqual(ped, {
    titulo: "Título de pedologia", fonte: "Fonte de pedologia", largura: 512, altura: 480, sha256: r1.imagens.pedologia.sha256,
    bytes: 200, legenda: { largura: 14, altura: 29, sha256: r1.imagens.pedologia.legenda.sha256, bytes: 50 },
  });
  assert.equal(m[0].imagens.geologia.legenda, null);
  const txt = JSON.stringify(m);
  assert.ok(!txt.includes('"jpeg"') && !txt.includes("data:image"), "nenhum byte de imagem na exportação");
  assert.deepEqual(T.metadadosMapas([]), []);
});
