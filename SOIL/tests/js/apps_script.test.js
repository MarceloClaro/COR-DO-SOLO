/* Servidor de coleta (Google Apps Script) rodando no Node com os serviços do Google simulados:
 * recebe o envio diário do app, grava na planilha sem duplicar e manda o resumo por e-mail. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { iniciar, imagemFicha, RAIZ, WEB } = require("./_iniciar");

const { D, motor, pesquisa: P } = iniciar();
const C = require(path.join(WEB, "coleta.js"));
const CODIGO = fs.readFileSync(path.join(RAIZ, "servidor", "coleta_apps_script.gs"), "utf8");

function googleFalso(agora) {
  const g = { emails: [], gatilhos: [], arquivos: [], props: {}, planilhas: {}, agora: agora || new Date("2026-12-11T15:00:00Z"),
    requisicoes: [], responder: () => ({ codigo: 200, corpo: "{}" }) };
  function aba(nome) {
    const linhas = [];
    return {
      nome, linhas,
      getName: () => nome,
      appendRow: (l) => { linhas.push(l.slice()); },
      getLastRow: () => linhas.length,
      getLastColumn: () => (linhas[0] || []).length,
      setFrozenRows: () => {},
      getRange: (r, c, nr, nc) => ({
        getValues: () => linhas.slice(r - 1, r - 1 + (nr || 1)).map((l) => l.slice(c - 1, c - 1 + (nc || 1))),
        setValues: (vals) => { vals.forEach((v, i) => { linhas[r - 1 + i] = (linhas[r - 1 + i] || []).slice(0, c - 1).concat(v); }); },
        setFontWeight: function () { return this; },
      }),
      getDataRange: () => ({ getValues: () => linhas.map((l) => l.slice()) }),
    };
  }
  function planilha(id, nome) {
    const abas = {};
    const p = {
      getId: () => id, getUrl: () => "https://docs.google.com/spreadsheets/d/" + id, getName: () => nome,
      getSheetByName: (n) => abas[n] || null,
      insertSheet: (n) => (abas[n] = aba(n)),
      getSheets: () => Object.values(abas),
      deleteSheet: (s) => { delete abas[s.getName()]; },
      abas,
    };
    abas["Página1"] = aba("Página1");
    return p;
  }
  const ctx = {
    console,
    JSON, Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(g.agora.getTime()); } static now() { return g.agora.getTime(); } },
    SpreadsheetApp: {
      create: (nome) => { const id = "plan" + (Object.keys(g.planilhas).length + 1); return (g.planilhas[id] = planilha(id, nome)); },
      openById: (id) => { if (!g.planilhas[id]) throw new Error("sem planilha " + id); return g.planilhas[id]; },
    },
    DriveApp: {
      createFolder: (nome) => ({
        getId: () => "pasta1", getName: () => nome,
        createFile: (blob) => { g.arquivos.push(blob); return { getUrl: () => "https://drive.google.com/file/d/f" + g.arquivos.length }; },
      }),
      getFolderById: () => ctx.DriveApp.createFolder("pasta"),
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (k) => (k in g.props ? g.props[k] : null),
      setProperty: (k, v) => { g.props[k] = String(v); },
    }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (s) => ({ texto: s, setMimeType(t) { this.tipo = t; return this; } }),
    },
    MailApp: { sendEmail: (m) => { g.emails.push(m); }, getRemainingDailyQuota: () => 100 },
    UrlFetchApp: {
      fetch: (url, op) => {
        op = op || {};
        g.requisicoes.push({ url, op });
        const r = g.responder(url, op);
        return { getResponseCode: () => r.codigo, getContentText: () => r.corpo };
      },
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => "dono@exemplo.org" }), getScriptTimeZone: () => "America/Fortaleza" },
    Utilities: {
      newBlob: (dados, tipo, nome) => ({ dados, tipo, nome, getDataAsString: () => (typeof dados === "string" ? dados : Buffer.from(dados).toString("utf8")) }),
      base64Decode: (s) => Array.from(Buffer.from(s, "base64")),
      formatDate: (d, tz, f) => d.toISOString().slice(0, 10).split("-").reverse().join("/"),
    },
    ScriptApp: {
      getProjectTriggers: () => g.gatilhos,
      deleteTrigger: (t) => { g.gatilhos.splice(g.gatilhos.indexOf(t), 1); },
      newTrigger: (funcao) => {
        const t = { funcao, getHandlerFunction: () => funcao };
        const b = {
          timeBased: () => b, everyDays: (n) => { t.dias = n; return b; }, atHour: (h) => { t.hora = h; return b; },
          nearMinute: (m) => { t.minuto = m; return b; }, inTimezone: (z) => { t.fuso = z; return b; },
          create: () => { g.gatilhos.push(t); return t; },
        };
        return b;
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(CODIGO, ctx, { filename: "coleta_apps_script.gs" });
  g.ctx = ctx;
  return g;
}

function envio(nivel) {
  const pacotes = ["2.5YR 3/6", "10YR 5/4"].map((n, i) => {
    const img = imagemFicha(D, n);
    const res = motor.analisarPixels(img.rgb, { larg: img.larg, alt: img.alt, canais: 4, lat: -15.78 + i, lon: -47.93, umidade: "umido", simulacoes: 50 });
    const reg = P.registro(res, { amostra: "P" + i, sha256: String(i).repeat(64), data_hora_utc: "2026-12-11T10:0" + i + ":00+00:00",
      extra: i ? {} : { classe_ref: "LV" } });
    return C.pacote(reg, { origem: "amostra", aparelho: "ap-0102030405060708", app_versao: "1.2.0", caracteristicas: [1, 2, 3],
      foto_miniatura: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64") });
  });
  return C.paraEnvio(pacotes, nivel, { agora: "2026-12-11T15:00:00Z", app: "GeoMaker Solo 1.2.0" });
}
const post = (g, corpo) => JSON.parse(g.ctx.doPost({ postData: { contents: corpo, type: "application/json", length: corpo.length } }).texto);

test("configurar cria a planilha, a pasta das miniaturas e o gatilho diário das 12 h", () => {
  const g = googleFalso();
  const r = g.ctx.configurar();
  assert.match(r, /docs\.google\.com\/spreadsheets/);
  assert.ok(g.props.PLANILHA_ID && g.props.PASTA_ID);
  const p = g.planilhas[g.props.PLANILHA_ID];
  assert.ok(p.getSheetByName("analises"));
  assert.equal(p.getSheetByName("analises").linhas[0][1], "id");
  assert.equal(g.gatilhos.length, 1);
  assert.deepEqual([g.gatilhos[0].funcao, g.gatilhos[0].hora, g.gatilhos[0].dias], ["resumoDiario", 12, 1]);
  g.ctx.configurar();
  assert.equal(g.gatilhos.length, 1, "rodar de novo não duplica o gatilho");
  assert.equal(Object.keys(g.planilhas).length, 1, "nem a planilha");
});

test("recebe o envio do app, grava cada análise uma vez e guarda a miniatura no Drive", () => {
  const g = googleFalso();
  g.ctx.configurar();
  const corpo = JSON.stringify(envio("completo"));
  const r = post(g, corpo);
  assert.deepEqual([r.ok, r.recebidos, r.novos, r.duplicados], [true, 2, 2, 0]);
  const linhas = g.planilhas[g.props.PLANILHA_ID].getSheetByName("analises").linhas;
  assert.equal(linhas.length, 3);
  const cab = linhas[0], l1 = Object.fromEntries(cab.map((k, i) => [k, linhas[1][i]]));
  assert.equal(l1.classe_ref, "LV");
  assert.equal(l1.rotulo_confirmado, true);
  assert.equal(l1.bioma, "Cerrado");
  assert.equal(l1.consentimento, "completo");
  assert.match(l1.foto_url, /drive\.google\.com/);
  assert.deepEqual(JSON.parse(l1.caracteristicas), [1, 2, 3]);
  assert.equal(JSON.parse(l1.registro_json).amostra, "P0");
  assert.equal(g.arquivos.length, 2);
  // reenviar (o app não recebeu a resposta, por exemplo) não duplica
  const r2 = post(g, corpo);
  assert.deepEqual([r2.novos, r2.duplicados], [0, 2]);
  assert.equal(g.planilhas[g.props.PLANILHA_ID].getSheetByName("analises").linhas.length, 3);
});

test("sem consentimento para a foto, nada vai para o Drive; envios inválidos são recusados", () => {
  const g = googleFalso();
  g.ctx.configurar();
  assert.equal(post(g, JSON.stringify(envio("resultados"))).novos, 2);
  assert.equal(g.arquivos.length, 0);
  assert.equal(post(g, "{nada").ok, false);
  assert.equal(post(g, JSON.stringify({ esquema: 99, registros: [] })).ok, false);
  assert.equal(post(g, JSON.stringify({ esquema: 1, registros: [{ id: "x" }] })).ok, false);
  const r = JSON.parse(g.ctx.doGet({}).texto);
  assert.equal(r.ok, true);
});

test("o resumo diário vai por e-mail para o dono do script, com CSV e JSONL anexos, só quando há novidade", () => {
  const g = googleFalso();
  g.ctx.configurar();
  post(g, JSON.stringify(envio("resultados")));
  g.ctx.resumoDiario();
  assert.equal(g.emails.length, 1);
  const m = g.emails[0];
  assert.equal(m.to, "dono@exemplo.org");
  assert.match(m.subject, /2 análises novas/);
  assert.match(m.htmlBody, /Cerrado/);
  assert.match(m.htmlBody, /rótulo confirmado/);
  const [csv, jsonl] = m.attachments;
  assert.match(csv.nome, /\.csv$/);
  assert.equal(csv.getDataAsString().trim().split("\n").length, 3);
  assert.equal(jsonl.getDataAsString().trim().split("\n").length, 2);
  g.ctx.resumoDiario();
  assert.equal(g.emails.length, 1, "sem novidade, sem e-mail");
  // destinatário configurável sem mudar o código
  g.props.EMAIL_DESTINO = "pesquisa@exemplo.org";
  g.agora = new Date("2026-12-12T15:00:00Z");
  const e2 = envio("resultados");
  e2.registros.forEach((x, i) => { x.id = "novo" + i; });
  post(g, JSON.stringify(e2));
  g.ctx.resumoDiario();
  assert.equal(g.emails[1].to, "pesquisa@exemplo.org");
});

test("sem rodar configurar(): o primeiro acesso à URL /exec monta planilha, pasta e gatilho, uma vez só", () => {
  const g = googleFalso();
  const r = JSON.parse(g.ctx.doGet({}).texto);
  assert.deepEqual([r.ok, r.configurado], [true, true]);
  assert.ok(g.props.PLANILHA_ID && g.props.PASTA_ID);
  assert.equal(g.gatilhos.length, 1);
  assert.deepEqual([g.gatilhos[0].funcao, g.gatilhos[0].hora], ["resumoDiario", 12]);
  assert.ok(!JSON.stringify(r).includes("docs.google.com"), "a resposta pública não revela a planilha");
  g.ctx.doGet({});
  assert.equal(g.gatilhos.length, 1, "o segundo acesso não duplica o gatilho");
  assert.equal(Object.keys(g.planilhas).length, 1, "nem a planilha");
  // o primeiro envio do celular, sem ninguém ter aberto a URL antes, também monta tudo
  const g2 = googleFalso();
  assert.equal(post(g2, JSON.stringify(envio("completo"))).novos, 2);
  assert.equal(g2.gatilhos.length, 1);
  assert.equal(g2.arquivos.length, 2);
});


// ------------------------------------------------------------ WhatsApp --
function comAnalises(props) {
  const g = googleFalso();
  Object.assign(g.props, props || {});
  g.ctx.configurar();
  post(g, JSON.stringify(envio("resultados")));
  return g;
}

test("sem chave de WhatsApp configurada, o resumo vai só por e-mail", () => {
  const g = comAnalises();
  g.ctx.resumoDiario();
  assert.equal(g.emails.length, 1);
  assert.equal(g.requisicoes.length, 0);
  assert.match(g.ctx.testarWhatsApp(), /não configurado/);
});

test("CallMeBot: o resumo do dia chega ao WhatsApp do autor por padrão (+55 88 98158-7145)", () => {
  const g = comAnalises({ WHATSAPP_APIKEY: "123456" });
  assert.equal(g.ctx.resumoDiario(), 2);
  assert.equal(g.emails.length, 1, "o e-mail continua indo");
  assert.equal(g.requisicoes.length, 1);
  const u = new URL(g.requisicoes[0].url);
  assert.equal(u.origin + u.pathname, "https://api.callmebot.com/whatsapp.php");
  assert.equal(u.searchParams.get("phone"), "+5588981587145");
  assert.equal(u.searchParams.get("apikey"), "123456");
  const txt = u.searchParams.get("text");
  assert.match(txt, /2 análises novas/);
  assert.match(txt, /Cerrado/);
  assert.match(txt, /docs\.google\.com\/spreadsheets/);
  assert.ok(txt.length < 1500);
  assert.equal(JSON.parse(g.props.WHATSAPP_ULTIMO).ok, true);
  g.ctx.resumoDiario();
  assert.equal(g.requisicoes.length, 1, "sem novidade, sem mensagem");
});

test("WhatsApp Cloud API (Meta): sobe o CSV do dia e envia o modelo aprovado com o documento no cabeçalho", () => {
  const g = comAnalises({ WHATSAPP_TOKEN: "EAAtoken", WHATSAPP_PHONE_ID: "1098765", WHATSAPP_MODELO: "resumo_geomaker",
    WHATSAPP_DESTINO: "+55 (11) 99999-0000" });
  g.responder = (url) => (url.endsWith("/media") ? { codigo: 200, corpo: '{"id":"MID42"}' } : { codigo: 200, corpo: '{"messages":[{"id":"wamid.1"}]}' });
  g.ctx.resumoDiario();
  assert.equal(g.emails.length, 1);
  assert.equal(g.requisicoes.length, 2);
  const [up, msg] = g.requisicoes;
  assert.match(up.url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d+\/1098765\/media$/);
  assert.equal(up.op.method, "post");
  assert.equal(up.op.headers.Authorization, "Bearer EAAtoken");
  assert.equal(up.op.payload.messaging_product, "whatsapp");
  assert.equal(up.op.payload.type, "text/plain");
  assert.match(up.op.payload.file.nome, /^geomaker_analises_.*\.csv$/);
  assert.equal(up.op.payload.file.getDataAsString().trim().split("\n").length, 3);
  assert.match(msg.url, /\/1098765\/messages$/);
  const corpo = JSON.parse(msg.op.payload);
  assert.equal(corpo.to, "5511999990000");
  assert.equal(corpo.type, "template");
  assert.equal(corpo.template.name, "resumo_geomaker");
  assert.equal(corpo.template.language.code, "pt_BR");
  const [cab, texto] = corpo.template.components;
  assert.deepEqual(cab.parameters[0].document, { id: "MID42", filename: up.op.payload.file.nome });
  const params = texto.parameters.map((x) => x.text);
  assert.equal(params[0], "2");
  assert.match(params[1], /^\d\d\/\d\d\/\d{4}$/);
  assert.match(params[2], /Cerrado/);
  params.forEach((x) => assert.ok(!/[\n\t]| {5}/.test(x), "parâmetro de modelo sem quebra de linha"));
  assert.equal(JSON.parse(g.props.WHATSAPP_ULTIMO).provedor, "meta");
});

test("falha no WhatsApp não derruba o e-mail e fica registrada", () => {
  const g = comAnalises({ WHATSAPP_TOKEN: "x", WHATSAPP_PHONE_ID: "1", WHATSAPP_MODELO: "m" });
  g.responder = () => ({ codigo: 400, corpo: '{"error":{"message":"Template name does not exist","code":132001}}' });
  assert.equal(g.ctx.resumoDiario(), 2);
  assert.equal(g.emails.length, 1);
  const ult = JSON.parse(g.props.WHATSAPP_ULTIMO);
  assert.equal(ult.ok, false);
  assert.match(ult.erro, /Template name does not exist/);
  assert.match(g.emails[0].htmlBody, /WhatsApp/);
  // testarWhatsApp devolve o erro legível para quem está configurando no editor
  assert.match(g.ctx.testarWhatsApp(), /Template name does not exist/);
});

test("WHATSAPP_ANEXO = nao: modelo sem cabeçalho, só o texto", () => {
  const g = comAnalises({ WHATSAPP_TOKEN: "x", WHATSAPP_PHONE_ID: "1", WHATSAPP_MODELO: "m", WHATSAPP_ANEXO: "nao" });
  g.ctx.resumoDiario();
  assert.equal(g.requisicoes.length, 1);
  const corpo = JSON.parse(g.requisicoes[0].op.payload);
  assert.deepEqual(corpo.template.components.map((c) => c.type), ["body"]);
});

test("Green-API (plano Developer gratuito): o CSV do dia chega ao WhatsApp com o resumo na legenda", () => {
  const g = comAnalises({ GREENAPI_ID: "7103123456", GREENAPI_TOKEN: "tok123", GREENAPI_URL: "https://7103.api.greenapi.com" });
  g.responder = () => ({ codigo: 200, corpo: '{"idMessage":"3EB0C7","urlFile":"https://x/y.csv"}' });
  assert.equal(g.ctx.resumoDiario(), 2);
  assert.equal(g.emails.length, 1, "o e-mail continua indo");
  assert.equal(g.requisicoes.length, 1);
  const r = g.requisicoes[0];
  assert.equal(r.url, "https://7103.media.greenapi.com/waInstance7103123456/sendFileByUpload/tok123");
  assert.equal(r.op.method, "post");
  assert.equal(r.op.payload.chatId, "5588981587145@c.us");
  assert.match(r.op.payload.fileName, /^geomaker_analises_.*\.csv$/);
  assert.equal(r.op.payload.file.getDataAsString().trim().split("\n").length, 3);
  assert.match(r.op.payload.caption, /2 análises novas/);
  assert.match(r.op.payload.caption, /Cerrado/);
  assert.ok(r.op.payload.caption.length <= 1024);
  const ult = JSON.parse(g.props.WHATSAPP_ULTIMO);
  assert.equal(ult.ok, true);
  assert.equal(ult.provedor, "greenapi");
  assert.match(g.emails[0].htmlBody, /greenapi/);
});

test("Green-API: sem anexo (ou se o arquivo falhar) vai o texto pelo sendMessage", () => {
  const g = comAnalises({ GREENAPI_ID: "1101", GREENAPI_TOKEN: "t" });
  g.responder = (url) => (url.includes("sendFileByUpload") ? { codigo: 400, corpo: '{"message":"failed to upload file"}' } : { codigo: 200, corpo: '{"idMessage":"A1"}' });
  g.ctx.resumoDiario();
  assert.equal(g.requisicoes.length, 2);
  assert.equal(g.requisicoes[0].url, "https://media.green-api.com/waInstance1101/sendFileByUpload/t");
  const txt = g.requisicoes[1];
  assert.equal(txt.url, "https://api.green-api.com/waInstance1101/sendMessage/t");
  assert.equal(txt.op.contentType, "application/json");
  const corpo = JSON.parse(txt.op.payload);
  assert.equal(corpo.chatId, "5588981587145@c.us");
  assert.match(corpo.message, /2 análises novas[\s\S]*docs\.google\.com\/spreadsheets/);
  const ult = JSON.parse(g.props.WHATSAPP_ULTIMO);
  assert.equal(ult.ok, true);
  assert.match(ult.aviso, /anexo/);

  const s = comAnalises({ GREENAPI_ID: "1101", GREENAPI_TOKEN: "t", WHATSAPP_ANEXO: "nao" });
  s.ctx.resumoDiario();
  assert.deepEqual(s.requisicoes.map((x) => x.url), ["https://api.green-api.com/waInstance1101/sendMessage/t"]);
});

test("Meta tem prioridade sobre Green-API e CallMeBot quando há mais de uma chave", () => {
  const g = comAnalises({ WHATSAPP_APIKEY: "1", GREENAPI_ID: "2", GREENAPI_TOKEN: "3" });
  g.ctx.resumoDiario();
  assert.equal(JSON.parse(g.props.WHATSAPP_ULTIMO).provedor, "greenapi");
  const m = comAnalises({ WHATSAPP_APIKEY: "1", GREENAPI_ID: "2", GREENAPI_TOKEN: "3", WHATSAPP_TOKEN: "x", WHATSAPP_PHONE_ID: "1", WHATSAPP_MODELO: "m" });
  m.responder = (url) => (url.endsWith("/media") ? { codigo: 200, corpo: '{"id":"M"}' } : { codigo: 200, corpo: "{}" });
  m.ctx.resumoDiario();
  assert.equal(JSON.parse(m.props.WHATSAPP_ULTIMO).provedor, "meta");
});

test("Telegram (bot gratuito, oficial): o CSV do dia vai como documento, além do WhatsApp e do e-mail", () => {
  const g = comAnalises({ TELEGRAM_TOKEN: "123:ABC", TELEGRAM_CHAT_ID: "987654", WHATSAPP_APIKEY: "55" });
  g.responder = () => ({ codigo: 200, corpo: '{"ok":true}' });
  g.ctx.resumoDiario();
  assert.equal(g.emails.length, 1);
  const tg = g.requisicoes.find((r) => r.url.startsWith("https://api.telegram.org/"));
  assert.equal(tg.url, "https://api.telegram.org/bot123:ABC/sendDocument");
  assert.equal(tg.op.payload.chat_id, "987654");
  assert.match(tg.op.payload.document.nome, /\.csv$/);
  assert.match(tg.op.payload.caption, /2 análises novas/);
  assert.ok(tg.op.payload.caption.length <= 1024);
  assert.ok(g.requisicoes.some((r) => r.url.startsWith("https://api.callmebot.com/")), "o WhatsApp também vai");
  assert.equal(JSON.parse(g.props.TELEGRAM_ULTIMO).ok, true);
  assert.match(g.emails[0].htmlBody, /Telegram: resumo enviado/);
  assert.match(g.ctx.testarTelegram(), /enviada/);

  const f = comAnalises({ TELEGRAM_TOKEN: "1:x", TELEGRAM_CHAT_ID: "2" });
  f.responder = () => ({ codigo: 400, corpo: '{"ok":false,"description":"Bad Request: chat not found"}' });
  assert.equal(f.ctx.resumoDiario(), 2);
  assert.equal(f.emails.length, 1, "falha no Telegram não derruba o e-mail");
  assert.match(JSON.parse(f.props.TELEGRAM_ULTIMO).erro, /chat not found/);
  assert.match(comAnalises().ctx.testarTelegram(), /não configurado/);
});
