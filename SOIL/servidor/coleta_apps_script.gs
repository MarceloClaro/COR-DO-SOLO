/**
 * GeoMaker Solo – servidor de coleta (Google Apps Script, runtime V8).
 *
 * Recebe, uma vez por dia (12 h no celular), as análises que o app enviou com consentimento,
 * grava cada uma numa planilha do Google (sem duplicar), guarda a miniatura da foto no Drive
 * (só no nível "completo") e, todo dia às 12 h, manda por e-mail um resumo com CSV e JSONL
 * anexos, prontos para o metatreino.
 *
 * O e-mail vai para o dono do script (Session.getEffectiveUser), então nenhum endereço fica
 * no código público. Para mandar a outro endereço, crie a propriedade do script EMAIL_DESTINO.
 *
 * WhatsApp (opcional): o mesmo resumo vai, automaticamente, para o WhatsApp do autor
 * (+55 88 98158-7145, o mesmo do app; a propriedade WHATSAPP_DESTINO troca o número). Fica
 * desligado até você guardar uma chave nas propriedades do script, nunca no código:
 *   - WhatsApp Cloud API (Meta, oficial): WHATSAPP_TOKEN, WHATSAPP_PHONE_ID e WHATSAPP_MODELO
 *     (modelo aprovado com cabeçalho de documento): chega o resumo com o CSV do dia anexado;
 *   - CallMeBot (gratuito, uso pessoal, só para o próprio número): WHATSAPP_APIKEY; chega o
 *     resumo em texto com o link da planilha.
 * Depois de configurar, rode testarWhatsApp() no editor. Passo a passo em servidor/README.md.
 *
 * Instalação: veja servidor/README.md (3 passos, conta Google gratuita). Não é preciso rodar
 * nada no editor: o primeiro acesso à URL /exec (ou o primeiro envio do celular) cria a
 * planilha, a pasta das miniaturas e o gatilho das 12 h.
 */

var ESQUEMA = 1;
var MAX_REGISTROS = 500;
var MAX_FOTO_BYTES = 300000;
var WHATSAPP_PADRAO = '5588981587145';  // WhatsApp do autor, o mesmo do app
var GRAPH_VERSAO = 'v26.0';             // versão da Graph API (Meta); a propriedade WHATSAPP_VERSAO_API troca
var COLUNAS = ['recebido_ms', 'id', 'criado_em', 'aparelho', 'app_versao', 'origem', 'consentimento',
  'classe', 'nome', 'ordem', 'bioma', 'confianca', 'prob', 'estabilidade', 'prioridade_lab',
  'classe_ref', 'rotulo_confirmado', 'acerto', 'munsell_umida_ref', 'munsell_umida', 'latitude', 'longitude',
  'amostra', 'foto_url', 'caracteristicas', 'registro_json'];

function propriedades_() { return PropertiesService.getScriptProperties(); }
function fuso_() { return propriedades_().getProperty('FUSO') || 'America/Fortaleza'; }
function resposta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function planilha_() {
  var id = propriedades_().getProperty('PLANILHA_ID');
  if (!id) throw new Error('Rode configurar() uma vez antes de publicar.');
  return SpreadsheetApp.openById(id);
}
function aba_() {
  var p = planilha_();
  var a = p.getSheetByName('analises');
  if (!a) {
    a = p.insertSheet('analises');
    a.appendRow(COLUNAS);
    a.setFrozenRows(1);
  }
  return a;
}

/** Rode uma vez no editor: cria a planilha, a pasta das miniaturas e o gatilho das 12 h. */
function configurar() {
  var props = propriedades_();
  var p = null;
  if (props.getProperty('PLANILHA_ID')) {
    try { p = SpreadsheetApp.openById(props.getProperty('PLANILHA_ID')); } catch (e) { p = null; }
  }
  if (!p) {
    p = SpreadsheetApp.create('GeoMaker Solo – análises recebidas');
    props.setProperty('PLANILHA_ID', p.getId());
  }
  if (!p.getSheetByName('analises')) {
    var a = p.insertSheet('analises');
    a.appendRow(COLUNAS);
    a.setFrozenRows(1);
    p.getSheets().forEach(function (s) { if (s.getName() !== 'analises' && s.getLastRow() === 0) p.deleteSheet(s); });
  }
  if (!props.getProperty('PASTA_ID')) {
    props.setProperty('PASTA_ID', DriveApp.createFolder('GeoMaker Solo – miniaturas das fotos').getId());
  }
  ScriptApp.getProjectTriggers().slice().forEach(function (t) {
    if (t.getHandlerFunction() === 'resumoDiario') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('resumoDiario').timeBased().atHour(12).everyDays(1).inTimezone(fuso_()).create();
  props.setProperty('CONFIGURADO', 'sim');
  return p.getUrl();
}

/** Monta tudo no primeiro acesso, para quem publicou sem rodar configurar(). Chame com a trava. */
function garantir_() {
  if (propriedades_().getProperty('CONFIGURADO') !== 'sim') configurar();
}

/** Teste da publicação: abra a URL /exec no navegador (o primeiro acesso já configura tudo). */
function doGet(e) {
  var trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try {
    garantir_();
  } finally {
    trava.releaseLock();
  }
  return resposta_({ ok: true, servico: 'GeoMaker Solo – coleta', esquema: ESQUEMA, configurado: true });
}

function valido_(r) {
  return r && typeof r.id === 'string' && r.id.length > 0 && r.id.length <= 64 &&
    r.classificacao && typeof r.classificacao === 'object' && r.registro && typeof r.registro === 'object';
}

/** Recebe o envio diário do app: {esquema, app, enviado_em, n, registros: [...]} */
function doPost(e) {
  var dados;
  try {
    dados = JSON.parse(e && e.postData ? e.postData.contents : '');
  } catch (err) {
    return resposta_({ ok: false, erro: 'JSON inválido' });
  }
  if (!dados || dados.esquema !== ESQUEMA || !Array.isArray(dados.registros)) {
    return resposta_({ ok: false, erro: 'esquema não suportado' });
  }
  if (dados.registros.length > MAX_REGISTROS || !dados.registros.every(valido_)) {
    return resposta_({ ok: false, erro: 'registros inválidos' });
  }
  var trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try {
    garantir_();
    var aba = aba_();
    var n = aba.getLastRow();
    var existentes = {};
    if (n > 1) aba.getRange(2, 2, n - 1, 1).getValues().forEach(function (l) { existentes[l[0]] = true; });
    // milissegundos (número): a planilha não converte em data e a comparação fica exata
    var pasta = null, agora = new Date().getTime(), novas = [], duplicados = 0;
    dados.registros.forEach(function (r) {
      if (existentes[r.id]) { duplicados++; return; }
      existentes[r.id] = true;
      var c = r.classificacao, rot = r.rotulo || {}, reg = r.registro, foto = '';
      if (r.foto_miniatura && r.consentimento === 'completo') {
        var bytes = Utilities.base64Decode(String(r.foto_miniatura));
        if (bytes.length <= MAX_FOTO_BYTES) {
          pasta = pasta || DriveApp.getFolderById(propriedades_().getProperty('PASTA_ID'));
          foto = pasta.createFile(Utilities.newBlob(bytes, 'image/jpeg', r.id + '.jpg')).getUrl();
        }
      }
      novas.push([agora, r.id, r.criado_em || '', r.aparelho || '', r.app_versao || '', r.origem || '', r.consentimento || '',
        c.classe || '', c.nome || '', c.ordem || '', c.bioma || '', c.confianca || '', c.prob, c.estabilidade,
        r.prioridade_lab ? r.prioridade_lab.nivel : '', rot.classe_ref || '', rot.confirmado === true,
        rot.acerto === null || rot.acerto === undefined ? '' : rot.acerto, rot.munsell_umida_ref || '',
        reg.munsell_umida || '', reg.latitude, reg.longitude, reg.amostra || '', foto,
        JSON.stringify(r.caracteristicas || null), JSON.stringify(reg)]);
    });
    if (novas.length) aba.getRange(n + 1, 1, novas.length, COLUNAS.length).setValues(novas);
    return resposta_({ ok: true, recebidos: dados.registros.length, novos: novas.length, duplicados: duplicados });
  } finally {
    trava.releaseLock();
  }
}

function csv_(linhas) {
  return linhas.map(function (l) {
    return l.map(function (v) {
      var s = v === null || v === undefined ? '' : String(v);
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',');
  }).join('\r\n') + '\r\n';
}
function esc_(s) {
  return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
}
function tabela_(titulo, contagem) {
  var chaves = Object.keys(contagem).sort(function (a, b) { return contagem[b] - contagem[a]; });
  return '<h3>' + esc_(titulo) + '</h3><table cellpadding="4" style="border-collapse:collapse">' + chaves.map(function (k) {
    return '<tr><td style="border-bottom:1px solid #ddd">' + esc_(k) + '</td><td style="border-bottom:1px solid #ddd;text-align:right">' + contagem[k] + '</td></tr>';
  }).join('') + '</table>';
}

// ------------------------------------------------------------- WhatsApp --
function whatsappDestino_() {
  return String(propriedades_().getProperty('WHATSAPP_DESTINO') || WHATSAPP_PADRAO).replace(/\D/g, '');
}
function whatsappProvedor_() {
  var p = propriedades_();
  if (p.getProperty('WHATSAPP_TOKEN') && p.getProperty('WHATSAPP_PHONE_ID') && p.getProperty('WHATSAPP_MODELO')) return 'meta';
  if (p.getProperty('WHATSAPP_APIKEY')) return 'callmebot';
  return null;
}
function umaLinha_(s, max) {
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
function lista_(contagem, max) {
  return Object.keys(contagem).sort(function (a, b) { return contagem[b] - contagem[a]; }).slice(0, max)
    .map(function (k) { return k + ' ' + contagem[k]; }).join(', ');
}
function erroHttp_(r) {
  var txt = r.getContentText(), msg = 'HTTP ' + r.getResponseCode();
  try { var j = JSON.parse(txt); if (j && j.error) msg += ': ' + (j.error.message || JSON.stringify(j.error)); } catch (e) { msg += ': ' + txt.slice(0, 200); }
  return new Error(msg);
}

/** CallMeBot: GET simples, texto até ~1000 caracteres, só para o número que ativou a chave. */
function enviarCallMeBot_(texto) {
  var url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent('+' + whatsappDestino_()) +
    '&text=' + encodeURIComponent(texto.slice(0, 1000)) + '&apikey=' + encodeURIComponent(propriedades_().getProperty('WHATSAPP_APIKEY'));
  var r = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw erroHttp_(r);
}

/** WhatsApp Cloud API: sobe o CSV (text/plain) e envia o modelo aprovado; o documento vai no cabeçalho. */
function enviarMeta_(n, data, resumo, csvTexto, csvNome) {
  var p = propriedades_();
  var base = 'https://graph.facebook.com/' + (p.getProperty('WHATSAPP_VERSAO_API') || GRAPH_VERSAO) + '/' + p.getProperty('WHATSAPP_PHONE_ID');
  var cab = { Authorization: 'Bearer ' + p.getProperty('WHATSAPP_TOKEN') };
  var componentes = [];
  if (p.getProperty('WHATSAPP_ANEXO') !== 'nao') {
    var up = UrlFetchApp.fetch(base + '/media', { method: 'post', headers: cab, muteHttpExceptions: true,
      payload: { messaging_product: 'whatsapp', type: 'text/plain', file: Utilities.newBlob(csvTexto, 'text/plain', csvNome) } });
    if (up.getResponseCode() >= 300) throw erroHttp_(up);
    var id = JSON.parse(up.getContentText()).id;
    if (!id) throw new Error('upload do CSV sem id de mídia');
    componentes.push({ type: 'header', parameters: [{ type: 'document', document: { id: id, filename: csvNome } }] });
  }
  // parâmetros de modelo não aceitam quebra de linha, tabulação nem mais de 4 espaços seguidos
  componentes.push({ type: 'body', parameters: [String(n), data, umaLinha_(resumo, 900)].map(function (x) { return { type: 'text', text: x }; }) });
  var corpo = { messaging_product: 'whatsapp', to: whatsappDestino_(), type: 'template',
    template: { name: p.getProperty('WHATSAPP_MODELO'), language: { code: p.getProperty('WHATSAPP_IDIOMA') || 'pt_BR' }, components: componentes } };
  var r = UrlFetchApp.fetch(base + '/messages', { method: 'post', headers: cab, contentType: 'application/json',
    payload: JSON.stringify(corpo), muteHttpExceptions: true });
  if (r.getResponseCode() >= 300) throw erroHttp_(r);
}

/** Envia o resumo ao WhatsApp, se configurado. Nunca lança erro: o e-mail segue de qualquer jeito. */
function enviarWhatsApp_(info) {
  var provedor = whatsappProvedor_();
  if (!provedor || propriedades_().getProperty('WHATSAPP_DESLIGADO') === 'sim') return { ok: false, provedor: null, erro: 'não configurado' };
  var estado = { quando: new Date().toISOString(), provedor: provedor, destino: '+' + whatsappDestino_() };
  try {
    if (provedor === 'meta') enviarMeta_(info.n, info.data, info.resumo, info.csv, info.csvNome);
    else enviarCallMeBot_('*GeoMaker Solo – ' + info.n + ' análises novas (' + info.data + ')*\n' + info.resumo +
      (info.planilha ? '\nPlanilha: ' + info.planilha : ''));
    estado.ok = true;
  } catch (e) {
    estado.ok = false;
    estado.erro = String(e && e.message ? e.message : e);
  }
  propriedades_().setProperty('WHATSAPP_ULTIMO', JSON.stringify(estado));
  return estado;
}

/** Rode no editor depois de guardar as chaves: manda uma mensagem de teste e diz o que aconteceu. */
function testarWhatsApp() {
  if (!whatsappProvedor_()) {
    return 'WhatsApp não configurado: guarde WHATSAPP_APIKEY (CallMeBot) ou WHATSAPP_TOKEN, WHATSAPP_PHONE_ID e ' +
      'WHATSAPP_MODELO (Meta) nas propriedades do script. Veja servidor/README.md.';
  }
  var data = Utilities.formatDate(new Date(), fuso_(), 'dd/MM/yyyy');
  var r = enviarWhatsApp_({ n: 0, data: data, resumo: 'Mensagem de teste do servidor de coleta.', csv: 'teste\r\nok\r\n',
    csvNome: 'geomaker_teste.csv', planilha: '' });
  return r.ok ? 'Mensagem de teste enviada para ' + r.destino + ' (' + r.provedor + ').' : 'Falhou (' + r.provedor + '): ' + r.erro;
}

/** Gatilho diário (12 h): e-mail (e WhatsApp, se configurado) com as análises recebidas desde o último resumo. */
function resumoDiario() {
  var props = propriedades_();
  var desde = Number(props.getProperty('ULTIMO_RESUMO') || 0);
  var valores = aba_().getDataRange().getValues();
  var cab = valores[0], novas = valores.slice(1).filter(function (l) { return Number(l[0]) > desde; });
  props.setProperty('ULTIMO_RESUMO', String(new Date().getTime()));
  if (!novas.length) return 0;
  var i = {};
  cab.forEach(function (k, j) { i[k] = j; });
  var porClasse = {}, porBioma = {}, rotulados = 0, prioritarias = 0, aparelhos = {};
  novas.forEach(function (l) {
    var nome = l[i.nome] + ' (' + l[i.classe] + ')';
    porClasse[nome] = (porClasse[nome] || 0) + 1;
    porBioma[l[i.bioma]] = (porBioma[l[i.bioma]] || 0) + 1;
    if (l[i.rotulo_confirmado] === true) rotulados++;
    else if (l[i.prioridade_lab] === 'alta') prioritarias++;
    aparelhos[l[i.aparelho]] = true;
  });
  var hoje = Utilities.formatDate(new Date(), fuso_(), 'dd/MM/yyyy');
  var jsonl = novas.map(function (l) {
    var criado = l[i.criado_em] instanceof Date ? l[i.criado_em].toISOString() : l[i.criado_em];
    return JSON.stringify({ id: l[i.id], aparelho: l[i.aparelho], criado_em: criado, consentimento: l[i.consentimento],
      rotulo: { classe_ref: l[i.classe_ref] || null, confirmado: l[i.rotulo_confirmado] === true },
      caracteristicas: JSON.parse(l[i.caracteristicas] || 'null'), foto_url: l[i.foto_url] || null,
      registro: JSON.parse(l[i.registro_json]) });
  }).join('\n') + '\n';
  var dataArq = hoje.split('/').reverse().join('-'), csvTexto = csv_([cab].concat(novas));
  var csvNome = 'geomaker_analises_' + dataArq + '.csv', urlPlanilha = planilha_().getUrl();
  var zap = enviarWhatsApp_({ n: novas.length, data: hoje, csv: csvTexto, csvNome: csvNome, planilha: urlPlanilha,
    resumo: Object.keys(aparelhos).length + ' aparelho(s); ' + rotulados + ' com rótulo confirmado; ' + prioritarias +
      ' com prioridade de laboratório. Classes: ' + lista_(porClasse, 6) + '. Biomas: ' + lista_(porBioma, 6) + '.' });
  var corpo = '<h2>GeoMaker Solo – ' + novas.length + ' análises novas</h2>' +
    '<p>' + Object.keys(aparelhos).length + ' aparelho(s) · ' + rotulados + ' com rótulo confirmado (servem para o metatreino) · ' +
    prioritarias + ' sem rótulo e com prioridade alta para análise de laboratório.</p>' +
    tabela_('Por classe (SiBCS)', porClasse) + tabela_('Por bioma (IBGE)', porBioma) +
    '<p>Planilha completa: <a href="' + urlPlanilha + '">abrir</a>. Anexos: CSV (uma linha por análise) e JSONL (registro completo, para o metatreino).</p>' +
    '<p>WhatsApp: ' + (zap.ok ? 'resumo enviado para ' + esc_(zap.destino) + ' (' + zap.provedor + ')' :
      zap.provedor ? 'falhou (' + esc_(zap.provedor) + ': ' + esc_(zap.erro) + '); rode testarWhatsApp() no editor' :
        'não configurado (veja servidor/README.md)') + '.</p>' +
    '<p style="color:#777">Só treine com rótulos confirmados (classe_ref de perfil descrito ou laboratório), nunca com a previsão do próprio app.</p>';
  MailApp.sendEmail({
    to: props.getProperty('EMAIL_DESTINO') || Session.getEffectiveUser().getEmail(),
    subject: 'GeoMaker Solo – ' + novas.length + ' análises novas (' + hoje + ')',
    htmlBody: corpo,
    attachments: [
      Utilities.newBlob(csvTexto, 'text/csv', csvNome),
      Utilities.newBlob(jsonl, 'application/json', 'geomaker_metatreino_' + dataArq + '.jsonl')
    ]
  });
  return novas.length;
}
