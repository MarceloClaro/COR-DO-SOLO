/* Dossiê de triagem no aparelho (web/dossie.js).
 * Especificação: docs/AGROTERRITORIAL_ESPEC.md, seções 6 e 11.1. O levantamento usa as respostas reais do território. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, WEB, RAIZ } = require("./_iniciar");

const { territorio: T, D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const G = require(path.join(WEB, "dossie.js"));
const REG = D.agro;
const RESP = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
const APROVADO = /aprovad[oa]/i;
const AGORA = "2026-12-13T10:00:00Z", DEPOIS = "2026-12-13T11:30:00-03:00", HOJE = "2026-12-13";
const SHA = "ab".repeat(32), SHA2 = "cd".repeat(32);

function levantar(respostas, quando) {
  const resultados = Object.keys(respostas).map((id) => T.interpretar(id, respostas[id]));
  return T.montar(-5.26, -40.78, resultados, quando || "2026-12-11T12:00:00Z");
}
const arcgis = (atributos) => ({ features: atributos.map((a) => ({ attributes: a })) });
const LEV = levantar({ car: RESP.car, ucs: arcgis([]), ti_funai: RESP.ti_funai, quilombolas: arcgis([]), embargos: RESP.embargos,
  florestas_publicas: RESP.florestas_publicas, municipio: RESP.municipio });
const ev = (tipo, sha) => A.evidencia(tipo, sha || SHA, 2048, AGORA, REG);
const novo = (perfil) => G.novo(perfil || "mcr_2_9", AGORA, "1a2b3c", REG);

/* ------------------------------------------------------------------ novo e código -- */
test("11.1 novo: identificador, código, campos vazios e perfil conferido", () => {
  const d = novo("pronaf_2026_2027");
  assert.equal(d.id, "dos-20261213-1a2b3c");
  assert.equal(G.codigo(d), "GMS-DC-20261213-1A2B3C");
  assert.equal(d.criado_em, AGORA);
  assert.equal(d.atualizado_em, AGORA);
  assert.equal(d.perfil, "pronaf_2026_2027");
  assert.deepEqual(d.operacao, { data: null, recursos: null, finalidade: null, modulos_fiscais: null, coletivo: null });
  assert.equal(d.analise_id, null);
  assert.equal(d.levantamento, null);
  assert.equal(d.perfil_revisado_em, null);
  assert.deepEqual(d.evidencias, []);
  assert.deepEqual(d.requisitos, {});
  assert.deepEqual(d.extras, []);
  assert.deepEqual(d.calculos, { solo: null, irrigacao: null, viabilidade: null });
  assert.deepEqual(d.fontes, {});
  assert.deepEqual(Object.keys(d), ["id", "criado_em", "atualizado_em", "perfil", "operacao", "analise_id", "levantamento",
    "perfil_revisado_em", "evidencias", "requisitos", "extras", "calculos", "fontes"]);
  assert.throws(() => G.novo("nao_existe", AGORA, "1a2b3c", REG), /perfil desconhecido: nao_existe/);
  assert.throws(() => G.novo("mcr_2_9", AGORA, "1A2B3C", REG), /6 dígitos hexadecimais minúsculos/);
  assert.throws(() => G.novo("mcr_2_9", "2026-12-13 10:00", "1a2b3c", REG), /ISO 8601 com fuso/);
  assert.throws(() => G.novo("mcr_2_9", AGORA, "1a2b3c", null), /registro de normas ausente/);
  assert.deepEqual(G.ESTADOS, A.ESTADOS, "os mesmos sete estados do motor");
});

/* ------------------------------------------------------------------------ operação -- */
test("11.1 operação: só os campos presentes mudam, e valor fora do domínio é erro", () => {
  const d0 = novo();
  const d = G.operacao(d0, { data: "2027-02-10", recursos: "controlados", finalidade: "custeio" }, DEPOIS, REG);
  assert.deepEqual(d.operacao, { data: "2027-02-10", recursos: "controlados", finalidade: "custeio", modulos_fiscais: null, coletivo: null });
  assert.equal(d.atualizado_em, DEPOIS);
  assert.equal(d0.operacao.data, null, "a função devolve uma cópia");
  const d2 = G.operacao(d, { modulos_fiscais: 16.5, coletivo: true }, DEPOIS, REG);
  assert.equal(d2.operacao.data, "2027-02-10");
  assert.equal(d2.operacao.modulos_fiscais, 16.5);
  assert.equal(d2.operacao.coletivo, true);
  const limpo = G.operacao(d2, { data: null, recursos: null, finalidade: null, modulos_fiscais: null, coletivo: null }, DEPOIS, REG);
  assert.deepEqual(limpo.operacao, { data: null, recursos: null, finalidade: null, modulos_fiscais: null, coletivo: null });
  const erros = [
    [{ data: "10/02/2027" }, /data da operação: use uma data válida no formato AAAA-MM-DD/],
    [{ data: "2027-02-30" }, /data da operação/],
    [{ recursos: "livres" }, /recursos: controlados, direcionados, outros ou nulo/],
    [{ finalidade: "consumo" }, /finalidade desconhecida: consumo/],
    [{ modulos_fiscais: 0 }, /módulos fiscais: informe um número maior que zero/],
    [{ modulos_fiscais: "4" }, /módulos fiscais/],
    [{ modulos_fiscais: Infinity }, /módulos fiscais/],
    [{ coletivo: "sim" }, /CAR coletivo: use verdadeiro, falso ou nulo/],
    [{ nome: "Fulano" }, /campo da operação desconhecido: nome/],
  ];
  erros.forEach(([campos, re]) => assert.throws(() => G.operacao(d0, campos, DEPOIS, REG), re, JSON.stringify(campos)));
  assert.throws(() => G.operacao(d0, [], DEPOIS, REG), /operação: informe um objeto/);
});

test("11.1 perfil: troca e apaga a revisão do perfil anterior; os registros ficam", () => {
  let d = G.registrar(novo(), "mcr_2_9_4", { estado: "PENDENTE" }, AGORA);
  d = G.revisarPerfil(d, true, AGORA);
  assert.equal(d.perfil_revisado_em, AGORA);
  const p = G.perfil(d, "pronamp_2026_2027", DEPOIS, REG);
  assert.equal(p.perfil, "pronamp_2026_2027");
  assert.equal(p.perfil_revisado_em, null);
  assert.equal(p.requisitos.mcr_2_9_4.estado, "PENDENTE");
  assert.throws(() => G.perfil(d, "outro", DEPOIS, REG), /perfil desconhecido: outro/);
  assert.equal(G.revisarPerfil(d, false, DEPOIS).perfil_revisado_em, null);
  assert.throws(() => G.revisarPerfil(d, "sim", DEPOIS), /revisão do perfil: use verdadeiro ou falso/);
});

/* --------------------------------------------------------------------------- ponto -- */
test("11.1 ponto: guarda a análise e a cópia do levantamento; nulo apaga", () => {
  const d = G.ponto(novo(), "a1b2c3d4e5f6a1b2c3d4e5f6", LEV, DEPOIS);
  assert.equal(d.analise_id, "a1b2c3d4e5f6a1b2c3d4e5f6");
  assert.equal(d.levantamento.quando, "2026-12-11T12:00:00Z");
  assert.deepEqual(d.levantamento.resultados.map((r) => r.id), LEV.resultados.map((r) => r.id));
  assert.notEqual(d.levantamento, LEV, "cópia, não referência");
  const sem = G.ponto(d, null, null, DEPOIS);
  assert.equal(sem.analise_id, null);
  assert.equal(sem.levantamento, null);
  assert.throws(() => G.ponto(novo(), "", LEV, DEPOIS), /análise: informe o identificador/);
  assert.throws(() => G.ponto(novo(), "a1", [], DEPOIS), /levantamento inválido/);
});

/* ---------------------------------------------------------------------- evidências -- */
test("11.1 evidências: o mesmo arquivo entra uma vez; remover tira as marcas dos requisitos", () => {
  const e1 = ev("car_demonstrativo"), e2 = ev("cadastro_empregadores", SHA2);
  let r = G.anexar(novo(), e1, AGORA);
  assert.equal(r.nova, true);
  assert.deepEqual(r.dossie.evidencias, [{ id: "ev-abababababab", tipo: "car_demonstrativo", sha256: SHA, bytes: 2048, anexado_em: AGORA }]);
  const de_novo = G.anexar(r.dossie, ev("outro"), DEPOIS);
  assert.equal(de_novo.nova, false, "mesmo SHA-256, mesma evidência");
  assert.equal(de_novo.dossie.evidencias.length, 1);
  assert.equal(de_novo.dossie.evidencias[0].tipo, "car_demonstrativo", "a primeira anexação vale");
  let d = G.anexar(r.dossie, e2, DEPOIS).dossie;
  d = G.registrar(d, "mcr_2_9_3", { evidencias: [e1.id, e2.id] }, DEPOIS);
  d = G.registrar(d, "mcr_2_9_4", { evidencias: [e2.id] }, DEPOIS);
  const sem = G.remover(d, e2.id, DEPOIS);
  assert.deepEqual(sem.evidencias.map((x) => x.id), [e1.id]);
  assert.deepEqual(sem.requisitos.mcr_2_9_3.evidencias, [e1.id]);
  assert.deepEqual(sem.requisitos.mcr_2_9_4.evidencias, []);
  assert.throws(() => G.remover(d, "ev-000000000000", DEPOIS), /evidência não encontrada: ev-000000000000/);
  assert.throws(() => G.anexar(novo(), Object.assign({}, e1, { id: "ev-errado00000" }), AGORA), /evidência inválida/);
  assert.throws(() => G.anexar(novo(), Object.assign({}, e1, { sha256: "AB".repeat(32), id: "ev-ABABABABABAB" }), AGORA), /evidência inválida/);
  assert.throws(() => G.anexar(novo(), Object.assign({}, e1, { bytes: 0 }), AGORA), /evidência inválida/);
});

/* ----------------------------------------------------------------------- registros -- */
test("11.1 registrar: estado, evidências, conferência e justificativa, com os erros", () => {
  const e1 = ev("car_demonstrativo");
  let d = G.anexar(novo(), e1, AGORA).dossie;
  d = G.registrar(d, "mcr_2_9_3", { estado: "ATENDIDO_DOCUMENTADO", evidencias: [e1.id, e1.id], conferido: true, justificativa: "  conferido no SICAR  " }, DEPOIS);
  assert.deepEqual(d.requisitos.mcr_2_9_3, { estado: "ATENDIDO_DOCUMENTADO", evidencias: [e1.id], conferido_em: DEPOIS, justificativa: "conferido no SICAR" });
  const so_estado = G.registrar(d, "mcr_2_9_3", { estado: "" }, DEPOIS);
  assert.equal(so_estado.requisitos.mcr_2_9_3.estado, null, "vazio volta para a triagem do app");
  assert.deepEqual(so_estado.requisitos.mcr_2_9_3.evidencias, [e1.id], "o resto fica");
  assert.equal(G.registrar(d, "mcr_2_9_3", { conferido: false }, DEPOIS).requisitos.mcr_2_9_3.conferido_em, null);
  const novoReq = G.registrar(novo(), "edital-1", { justificativa: "x" }, DEPOIS).requisitos["edital-1"];
  assert.deepEqual(novoReq, { estado: null, evidencias: [], conferido_em: null, justificativa: "x" });
  const erros = [
    [{ estado: "APROVADO" }, /estado desconhecido \(mcr_2_9_3\): APROVADO/],
    [{ evidencias: ["ev-000000000000"] }, /evidência não anexada ao dossiê: ev-000000000000/],
    [{ evidencias: "ev-abababababab" }, /evidências: informe uma lista/],
    [{ conferido: "sim" }, /conferido: use verdadeiro ou falso/],
    [{ justificativa: 3 }, /justificativa: use um texto/],
    [{ arquivo: "foto.pdf" }, /campo do requisito desconhecido: arquivo/],
  ];
  erros.forEach(([campos, re]) => assert.throws(() => G.registrar(d, "mcr_2_9_3", campos, DEPOIS), re, JSON.stringify(campos)));
  assert.throws(() => G.registrar(d, " ", {}, DEPOIS), /requisito sem identificador/);
});

/* ---------------------------------------------------------- requisitos do edital -- */
test("11.1 requisitos do edital: identificador sequencial, título obrigatório e remoção com o registro", () => {
  let d = G.adicionarExtra(novo(), { titulo: " Declaração de aptidão ", base: "", resumo: "" }, AGORA);
  d = G.adicionarExtra(d, { titulo: "Plano de trabalho", base: "Edital 02/2026, item 7.1" }, AGORA);
  assert.deepEqual(d.extras, [{ id: "edital-1", titulo: "Declaração de aptidão", base: "", resumo: "" },
    { id: "edital-2", titulo: "Plano de trabalho", base: "Edital 02/2026, item 7.1", resumo: "" }]);
  d = G.registrar(d, "edital-1", { estado: "PENDENTE" }, AGORA);
  d = G.removerExtra(d, "edital-1", DEPOIS);
  assert.deepEqual(d.extras.map((x) => x.id), ["edital-2"]);
  assert.equal(d.requisitos["edital-1"], undefined);
  d = G.adicionarExtra(d, { titulo: "Outro" }, DEPOIS);
  assert.equal(d.extras[1].id, "edital-3", "o identificador não volta a um já usado");
  assert.throws(() => G.adicionarExtra(d, { titulo: "  " }, DEPOIS), /requisito do edital: informe o título/);
  assert.throws(() => G.adicionarExtra(d, { titulo: "x", base: 7 }, DEPOIS), /requisito do edital: use texto/);
  assert.throws(() => G.removerExtra(d, "edital-9", DEPOIS), /requisito do edital não encontrado: edital-9/);
});

/* -------------------------------------------------------------- cálculos e fontes -- */
test("11.1 cálculos e fontes online: tipos aceitos e consulta com endereço e hora", () => {
  let d = G.calculo(novo(), "irrigacao", { entrada: { area_ha: 2 }, resultado: { total_m3: 2500 } }, DEPOIS);
  assert.deepEqual(d.calculos.irrigacao, { entrada: { area_ha: 2 }, resultado: { total_m3: 2500 } });
  assert.equal(G.calculo(d, "irrigacao", null, DEPOIS).calculos.irrigacao, null);
  assert.throws(() => G.calculo(d, "aptidao", {}, DEPOIS), /cálculo desconhecido: aptidao/);
  assert.throws(() => G.calculo(d, "solo", [1], DEPOIS), /cálculo: informe um objeto ou nulo/);
  assert.deepEqual(G.FONTES, ["lista_mma", "power", "soilgrids", "pam", "sgs_432", "sgs_433", "sgs_13522", "sgs_20770"]);
  const url = A.urlSgs(432, "2025-12-18", "2026-12-18");
  d = G.fonte(d, "sgs_432", url, "2026-12-18T13:30:17Z", { situacao: "falha", motivo: "HTTP 503" }, DEPOIS);
  assert.deepEqual(d.fontes.sgs_432, { url: url, consultado_em: "2026-12-18T13:30:17Z", resultado: { situacao: "falha", motivo: "HTTP 503" } });
  assert.throws(() => G.fonte(d, "funceme", url, AGORA, {}, DEPOIS), /fonte desconhecida: funceme/);
  assert.throws(() => G.fonte(d, "pam", "http://servicodados.ibge.gov.br/x", AGORA, {}, DEPOIS), /endereço da consulta: use https/);
  assert.throws(() => G.fonte(d, "pam", url, "2026-12-18", {}, DEPOIS), /hora da consulta: use ISO 8601 com fuso/);
  assert.throws(() => G.fonte(d, "pam", url, AGORA, "ok", DEPOIS), /resultado da consulta: informe um objeto/);
});

/* -------------------------------------------------------------- normalizar (A17) -- */
test("11.1 normalizar: só as chaves da seção 6, em todos os níveis (sem nome, CPF, CNPJ nem arquivo)", () => {
  const e1 = ev("car_demonstrativo");
  let d = G.anexar(novo(), e1, AGORA).dossie;
  d = G.registrar(d, "mcr_2_9_3", { estado: "PENDENTE", evidencias: [e1.id] }, AGORA);
  d = G.adicionarExtra(d, { titulo: "Plano" }, AGORA);
  d = G.fonte(d, "pam", "https://servicodados.ibge.gov.br/api/v3/x", AGORA, { situacao: "ok" }, AGORA);
  const sujo = JSON.parse(JSON.stringify(d));
  sujo.nome_proponente = "Fulano de Tal";
  sujo.cpf = "123.456.789-09";
  sujo.operacao.cnpj = "12.345.678/0001-90";
  sujo.evidencias[0].arquivo = "recibo_fulano.pdf";
  sujo.evidencias[0].nome = "Fulano";
  sujo.requisitos.mcr_2_9_3.assinante = "Fulano";
  sujo.extras[0].contato = "fulano@exemplo.com";
  sujo.calculos.outro = { x: 1 };
  sujo.fontes.pam.cookie = "segredo";
  sujo.fontes.funceme = { url: "https://x", consultado_em: AGORA, resultado: {} };
  const n = G.normalizar(sujo), txt = JSON.stringify(n);
  ["Fulano", "123.456.789-09", "12.345.678/0001-90", "recibo_fulano", "fulano@", "segredo", "funceme", "outro"].forEach((s) => {
    assert.ok(!txt.includes(s), "descartado: " + s);
  });
  assert.deepEqual(n, d, "o dossiê limpo não muda");
  assert.deepEqual(Object.keys(n.evidencias[0]), ["id", "tipo", "sha256", "bytes", "anexado_em"]);
  assert.deepEqual(Object.keys(n.requisitos.mcr_2_9_3), ["estado", "evidencias", "conferido_em", "justificativa"]);
  assert.deepEqual(Object.keys(n.fontes.pam), ["url", "consultado_em", "resultado"]);
  assert.throws(() => G.normalizar(null), /dossiê inválido/);
  // dossiê gravado por outra versão, sem algumas chaves: sai completo, com nulos
  const velho = G.normalizar({ id: "dos-20261201-aaaaaa", criado_em: AGORA, atualizado_em: AGORA, perfil: "mcr_2_9" });
  assert.deepEqual(velho.operacao, { data: null, recursos: null, finalidade: null, modulos_fiscais: null, coletivo: null });
  assert.deepEqual(velho.calculos, { solo: null, irrigacao: null, viabilidade: null });
  assert.deepEqual([velho.evidencias, velho.extras, velho.requisitos, velho.fontes], [[], [], {}, {}]);
});

/* ------------------------------------------------------- escolherLevantamento -- */
test("11.1 escolherLevantamento: o mais recente do ponto com a camada do CAR, senão o mais recente", () => {
  const reg = (id, ponto, quando, ids, tipo) => ({ id, tipo: tipo || "territorio", ponto, consultado_em: quando,
    resultado: { quando, resultados: ids.map((x) => ({ id: x, situacao: "ok" })) } });
  const lista = [
    reg("t1", "-5.260000,-40.780000", "2026-12-01T10:00:00Z", ["municipio", "car"]),
    reg("t2", "-5.260000,-40.780000", "2026-12-10T10:00:00Z", ["municipio", "pedologia"]),
    reg("t3", "-5.260000,-40.780000", "2026-12-05T10:00:00Z", ["car", "ucs"]),
    reg("g1", "-5.260000,-40.780000", "2026-12-12T10:00:00Z", ["car"], "geociencias"),
    reg("t4", "-6.000000,-40.000000", "2026-12-12T10:00:00Z", ["car"]),
  ];
  assert.equal(G.escolherLevantamento(lista, "-5.260000,-40.780000").id, "t3");
  assert.equal(G.escolherLevantamento(lista.filter((x) => x.id === "t2"), "-5.260000,-40.780000").id, "t2", "sem CAR, o mais recente");
  assert.equal(G.escolherLevantamento(lista, "-1.000000,-1.000000"), null);
  assert.equal(G.escolherLevantamento([], "-5.260000,-40.780000"), null);
});

/* --------------------------------------------- caminho completo com o motor -- */
function dossieCompleto() {
  const e1 = ev("car_demonstrativo");
  let d = novo("pronaf_2026_2027");
  d = G.operacao(d, { data: HOJE, recursos: "controlados", finalidade: "custeio" }, AGORA, REG);
  d = G.ponto(d, "a1b2c3d4e5f6a1b2c3d4e5f6", LEV, AGORA);
  d = G.anexar(d, e1, AGORA).dossie;
  A.avaliarDossie(d, REG, HOJE).linhas.forEach((l) => {
    d = G.registrar(d, l.id, { estado: "ATENDIDO_DOCUMENTADO", evidencias: [e1.id], conferido: true }, AGORA);
  });
  return d;
}

test("11.1 do dossiê novo ao apto para encaminhamento à revisão, sem nunca dizer aprovado", () => {
  const vazio = A.avaliarDossie(novo("pronaf_2026_2027"), REG, HOJE);
  assert.equal(vazio.resultado.situacao, "DOSSIE_EM_PREPARACAO");
  assert.ok(vazio.linhas.every((l) => l.triagem.estado !== "ATENDIDO_DOCUMENTADO"));
  const sem_revisao = A.avaliarDossie(dossieCompleto(), REG, HOJE);
  assert.equal(sem_revisao.resultado.situacao, "PENDENCIAS_PARA_ANALISE", "o perfil ainda não foi revisado");
  const d = G.revisarPerfil(dossieCompleto(), true, DEPOIS);
  const r = A.avaliarDossie(d, REG, HOJE);
  assert.equal(r.resultado.situacao, "APTO_PARA_ENCAMINHAMENTO_A_REVISAO");
  assert.equal(r.resultado.relatorio, "MINUTA");
  assert.doesNotMatch(JSON.stringify(r), APROVADO);
  const comParecer = G.anexar(d, ev("parecer_assinado", SHA2), DEPOIS).dossie;
  assert.equal(A.avaliarDossie(comParecer, REG, HOJE).resultado.relatorio, "REVISAO_REGISTRADA");
});

/* ------------------------------------------------------------------- exportar -- */
test("11.1 exportar: esquema geomaker-dossie-1 com o dossiê limpo e o resumo da avaliação", () => {
  const d = G.revisarPerfil(dossieCompleto(), true, DEPOIS), r = A.avaliarDossie(d, REG, HOJE);
  const x = G.exportar(d, r, REG, D.autor, "2026-12-13T12:00:00Z", "aparelho-teste");
  assert.deepEqual(Object.keys(x), ["esquema", "gerado_em", "app_versao", "aparelho", "registro_normas", "dossie", "avaliacao"]);
  assert.equal(x.esquema, "geomaker-dossie-1");
  assert.equal(x.gerado_em, "2026-12-13T12:00:00Z");
  assert.equal(x.app_versao, D.autor.versao);
  assert.equal(x.aparelho, "aparelho-teste");
  assert.deepEqual(x.registro_normas, { versao: REG.versao, conferido_em: REG.conferido_em });
  assert.deepEqual(x.dossie, G.normalizar(d));
  assert.deepEqual(Object.keys(x.avaliacao), ["situacao", "relatorio", "motivo_situacao", "pendentes", "motivos", "bloqueios", "contagem", "nota"]);
  assert.equal(x.avaliacao.situacao, "APTO_PARA_ENCAMINHAMENTO_A_REVISAO");
  const txt = JSON.stringify(x);
  assert.doesNotMatch(txt, APROVADO);
  assert.deepEqual(JSON.parse(txt), x, "volta igual do JSON");
});
