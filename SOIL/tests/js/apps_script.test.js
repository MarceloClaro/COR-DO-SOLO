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
  const g = { emails: [], gatilhos: [], arquivos: [], props: {}, planilhas: {}, agora: agora || new Date("2026-12-11T15:00:00Z") };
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
