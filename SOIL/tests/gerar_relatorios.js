/* Gera, pelo mesmo código do app offline, o laudo completo (PDF e texto) de cada amostra e o
 * relatório de validação do lote (PDF e Markdown), além do CSV e do GeoJSON.
 * Uso: node tests/gerar_relatorios.js casos.json   (ver tests/test_apk.py)
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");

const { D, motor, pesquisa: P, relatorio: R } = iniciar();
const Calibracao = require(path.join(WEB, "calibracao.js"));
const e = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const saida = e.saida;
const DATA = "2026-12-11T10:00:00Z";

const registros = [], laudos = [];
let primeiro = null;
e.casos.forEach((c, i) => {
  const op = Object.assign({}, c.opcoes, { larg: c.larg, alt: c.alt, canais: 3 });
  const res = motor.analisarPixels(c.rgb, op);
  const reg = P.registro(res, { amostra: c.amostra, arquivo: c.arquivo, sha256: c.sha256, data_hora_utc: DATA,
    precisao_gps_m: c.precisao_gps_m, extra: Object.assign({ observacao: c.observacao }, c.extra || {}) });
  registros.push(reg);
  if (i > 0) return;  // laudo completo só da primeira amostra (a foto real)
  res.calibracao = Calibracao.relatorio(res, {});
  const ctx = {
    res, cultura: c.cultura || res.culturas[0].nome, analise: c.analise || {}, prnt: 80,
    amostra: c.amostra, observacao: c.observacao, data: DATA, sha256: c.sha256, precisao_gps_m: c.precisao_gps_m,
    sensibilidade: P.sensibilidade(c.rgb, op, res.classes[0].codigo),
    foto: c.foto ? { jpeg: new Uint8Array(Buffer.from(c.foto.jpeg_b64, "base64")), largura: c.foto.largura, altura: c.foto.altura } : null,
    app: D.autor,
  };
  primeiro = primeiro || ctx;
  const pdf = R.laudoPDF(ctx);
  fs.writeFileSync(path.join(saida, `laudo_${i}.pdf`), pdf);
  fs.writeFileSync(path.join(saida, `laudo_${i}.txt`), R.laudoTexto(ctx));
  laudos.push({ classe: res.classes[0].nome, bytes: pdf.length, nome: R.nomeArquivo("laudo", c.amostra, DATA, "pdf"),
    codigo: R.codigoLaudo(ctx), classe_sibcs: R.nomeSiBCS(res.classes[0]) });
  if (c.territorio) {
    // o mesmo laudo com o levantamento automático do ponto e os mapas (como o app monta com internet)
    const jpeg = (b64) => new Uint8Array(Buffer.from(b64, "base64"));
    const imagens = {};
    Object.keys(c.territorio.imagens).forEach((k) => {
      const im = c.territorio.imagens[k];
      imagens[k] = { titulo: im.titulo, fonte: im.fonte, jpeg: jpeg(im.jpeg_b64), largura: im.largura, altura: im.altura,
        legenda: im.legenda ? { jpeg: jpeg(im.legenda.jpeg_b64), largura: im.legenda.largura, altura: im.legenda.altura } : null };
    });
    const ctxT = Object.assign({}, ctx, { territorio: { lev: c.territorio.lev, terreno: c.territorio.terreno, imagens } });
    const pdfT = R.laudoPDF(ctxT);
    fs.writeFileSync(path.join(saida, `laudo_${i}_territorio.pdf`), pdfT);
    fs.writeFileSync(path.join(saida, `laudo_${i}_territorio.txt`), R.laudoTexto(ctxT));
    laudos[laudos.length - 1].bytes_territorio = pdfT.length;
  }
});

const lote = registros.slice(1);
const metricas = P.avaliar(lote);
const ctxVal = { metricas, registros: lote, erros: [["corrompida.jpg", "Não foi possível abrir esta imagem."]], data: DATA, app: D.autor };
fs.writeFileSync(path.join(saida, "validacao.pdf"), R.validacaoPDF(ctxVal));
fs.writeFileSync(path.join(saida, "validacao.md"), R.validacaoMarkdown(ctxVal));
fs.writeFileSync(path.join(saida, "metricas.json"), JSON.stringify(metricas));
fs.writeFileSync(path.join(saida, "lote.csv"), P.paraCSV(registros));
fs.writeFileSync(path.join(saida, "lote.geojson"), JSON.stringify(P.paraGeoJSON(registros)));
// todas as referências que um laudo pode trazer: o teste confere que cada uma só aparece quando foi citada
const comAnalise = primeiro ? { res: primeiro.res, analise: primeiro.analise } : {};
const referencias = R.referencias(Object.assign({ app: D.autor, data: DATA, territorio: true }, comAnalise)).map((r) => ({ chave: r.chave, texto: r.partes.join("") }));
process.stdout.write(JSON.stringify({ laudos, n: registros.length, referencias }));
