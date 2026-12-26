/* Gerador de PDF sem dependências (laudo e relatório de validação do app offline). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, RAIZ } = require("./_iniciar");

const { pdf: GeoPDF, mapa } = iniciar();
const latin1 = (b) => Buffer.from(b).toString("latin1");

test("mede o texto com as métricas das fontes padrão do PDF", () => {
  const d = GeoPDF.documento();
  assert.ok(Math.abs(d.largura("Hello", 10) - 22.78) < 1e-9);
  assert.ok(Math.abs(d.largura("Ação", 12, true) - 29.34) < 1e-9);
  assert.ok(d.largura("ΔE ≥ σ", 10) > 0, "símbolos gregos e matemáticos têm largura");
});

test("quebra parágrafos dentro da largura disponível", () => {
  const d = GeoPDF.documento();
  const txt = "Triagem por imagem: não substitui a descrição do perfil no campo nem a análise de laboratório. ".repeat(4);
  const linhas = d.quebrar(txt, 200, 10);
  assert.ok(linhas.length >= 6);
  linhas.forEach((l) => assert.ok(d.largura(l, 10) <= 200 + 1e-9, l));
  assert.equal(linhas.join(" ").replace(/\s+/g, " ").trim(), txt.replace(/\s+/g, " ").trim());
  assert.deepEqual(d.quebrar("", 100, 10), [""]);
  const enorme = d.quebrar("a".repeat(500), 100, 10);
  enorme.forEach((l) => assert.ok(d.largura(l, 10) <= 100 + 1e-9));
  // nome composto maior que a coluna separa no hífen
  assert.deepEqual(d.quebrar("Espinafre-da-nova-zelândia", 100, 10), ["Espinafre-da-nova-", "zelândia"]);
});

test("endereço comprido separa depois da última barra que cabe, nunca no hífen nem em https://", () => {
  const d = GeoPDF.documento(), url = "https://www.infoteca.cnptia.embrapa.br/bitstream/doc/887213/1/Catalogohortalicas.pdf";
  assert.deepEqual(d.quebrar(url, 453, 12), ["https://www.infoteca.cnptia.embrapa.br/bitstream/doc/887213/1/", "Catalogohortalicas.pdf"]);
  // depois da barra, o pedaço que ainda não cabe separa por caracteres: o hífen poderia ser do endereço
  const comHifen = "https://exemplo.br/a-b-c-" + "d".repeat(40), partes = d.quebrar(comHifen, 100, 10);
  assert.equal(partes[0], "https://exemplo.br/");
  assert.ok(d.largura(comHifen.slice(19, 19 + partes[1].length + 1), 10) > 100, partes[1]);
  assert.equal(partes.join(""), comHifen);
  // sem barra no caminho, a primeira linha não fica só com "https://"
  const semBarra = "https://exemplo-" + "d".repeat(40) + ".br", primeira = d.quebrar(semBarra, 100, 10)[0];
  assert.ok(d.largura(semBarra.slice(0, primeira.length + 1), 10) > 100, primeira);
});

test("gera um PDF 1.4 válido, com xref correto, várias páginas, texto acentuado, desenho e JPEG", () => {
  const d = GeoPDF.documento({ titulo: "Teste – laudo", autor: "Prof. Marcelo Claro" });
  d.pagina();
  d.texto(40, 60, "Classificação: Neossolo Litólico — ação, pH ≥ 5,5, ΔE2000 = 2,3, σ = 1,5", { tam: 12, negrito: true });
  d.retangulo(40, 80, 100, 20, { preencher: [0.6, 0.3, 0.1], contorno: [0, 0, 0] });
  d.linha(40, 110, 200, 110, { cor: [0.2, 0.2, 0.2], espessura: 0.5, tracejado: [2, 2] });
  d.circulo(300, 120, 6, { preencher: [1, 0, 0] });
  d.caminho([[[300, 200], [400, 200], [350, 260]]], { preencher: [0.1, 0.5, 0.2] });
  const jpg = fs.readFileSync(path.join(RAIZ, "..", "imagens", "solo1.jpg"));
  const dim = GeoPDF.dimensoesJPEG(new Uint8Array(jpg));
  assert.deepEqual([dim.largura, dim.altura, dim.componentes], [1067, 1422, 3]);
  d.imagemJPEG(new Uint8Array(jpg), 40, 300, 120, 160);
  d.pagina();
  d.texto(40, 60, "Segunda página");
  assert.equal(d.numeroDePaginas(), 2);
  d.irParaPagina(0);
  d.texto(40, 800, "rodapé 1/2", { tam: 8 });
  const bytes = d.bytes();
  const s = latin1(bytes);
  assert.ok(s.startsWith("%PDF-1.4"));
  assert.ok(s.trimEnd().endsWith("%%EOF"));
  // cada entrada da tabela xref aponta para o início do objeto correspondente
  const inicioXref = Number(/startxref\s+(\d+)/.exec(s)[1]);
  assert.equal(s.slice(inicioXref, inicioXref + 4), "xref");
  const [, primeiro, total] = /xref\s+(\d+) (\d+)/.exec(s.slice(inicioXref)).map(Number);
  assert.equal(primeiro, 0);
  const entradas = s.slice(inicioXref).split("\n").slice(2, 2 + total);
  entradas.slice(1).forEach((e, i) => {
    const off = Number(e.slice(0, 10));
    assert.equal(s.slice(off, off + String(i + 1).length + 6), `${i + 1} 0 obj`);
  });
  assert.match(s, /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 2/);
  assert.match(s, /\/BaseFont \/Helvetica-Bold/);
  assert.match(s, /\/Encoding \/WinAnsiEncoding/);
  assert.match(s, /\/BaseFont \/Symbol/);
  assert.match(s, /\/Filter \/DCTDecode/);
  // metadados em UTF-16BE (acentos e travessão corretos em qualquer leitor)
  const titulo = Buffer.from("﻿Teste – laudo", "utf16le").swap16().toString("hex").toUpperCase();
  assert.ok(s.includes("/Title <" + titulo + ">"));
  assert.ok(s.includes("Classifica\xe7\xe3o"), "acentos em WinAnsi");
});

test("desenha o mapa dos biomas no PDF com o ponto da amostra", () => {
  const d = GeoPDF.documento();
  d.pagina();
  const caixa = mapa.desenharPDF(d, 40, 40, 300, 300, [{ lat: -5.18, lon: -40.68, cor: [0.8, 0.1, 0.1], rotulo: "P1" }]);
  assert.ok(caixa.largura <= 300 && caixa.altura <= 300);
  const s = latin1(d.bytes());
  const preenchimentos = (s.match(/ [fB]\* /g) || []).length;
  assert.ok(preenchimentos >= 6, "um polígono preenchido por bioma");
  assert.ok(s.length < 400000, "mapa simplificado para o PDF ficar leve");
});

test("o nome do ponto fica dentro da moldura do mapa: à esquerda do ponto quando não cabe à direita", () => {
  const nomes = [[-7.1, -34.9, "Ponto na Paraíba"], [-5.04, -42.8, "DEMO-TERESINA-01"], [-9.9, -67.8, "Ponto no Acre"]];
  nomes.forEach(([lat, lon, rotulo]) => {
    const d = GeoPDF.documento(), escritos = [], texto = d.texto;
    d.pagina();
    d.texto = function (x, y, s, o) { if (s === rotulo) escritos.push({ x: o.alinhar === "direita" ? x - d.largura(s, o.tam, true) : x, w: d.largura(s, o.tam, true) }); return texto.apply(d, arguments); };
    const caixa = mapa.desenharPDF(d, 40, 40, 450, 290, [{ lat, lon, cor: "#b3261e", rotulo }]);
    assert.equal(escritos.length, 1, rotulo);
    assert.ok(escritos[0].x >= caixa.x && escritos[0].x + escritos[0].w <= caixa.x + caixa.largura, `${rotulo}: de ${escritos[0].x} a ${escritos[0].x + escritos[0].w}`);
  });
});

test("escreve itálico, texto justificado e palavras-chave nos metadados", () => {
  const d = GeoPDF.documento({ titulo: "Teste", palavras: "solos; SiBCS" });
  d.pagina();
  d.texto(85, 100, "et al.", { tam: 12, italico: true });
  d.texto(85, 120, "In:", { tam: 12, italico: true, negrito: true });
  d.texto(85, 140, "linha justificada do parágrafo", { tam: 12, entrePalavras: 2.5 });
  d.texto(85, 160, "linha comum", { tam: 12 });
  const s = latin1(d.bytes());
  assert.match(s, /\/BaseFont \/Helvetica-Oblique /);
  assert.match(s, /\/BaseFont \/Helvetica-BoldOblique /);
  assert.match(s, /\/F4 12 Tf \(et al\.\) Tj/);
  assert.match(s, /\/F5 12 Tf \(In:\) Tj/);
  assert.match(s, /2\.5 Tw \/F1 12 Tf \(linha justificada do par.grafo\) Tj 0 Tw ET/, "o espaço extra vale só para aquela linha");
  assert.ok(!/Tw \/F1 12 Tf \(linha comum\)/.test(s));
  assert.match(s, /\/Keywords <FEFF/);
  assert.equal(d.largura("et al.", 12), GeoPDF.larguraTexto("et al.", 12), "o itálico tem as mesmas larguras");
});

test("símbolos da seção da água (θ, ρ, Na⁺, Cl⁻) saem pela fonte Symbol, e o resto que faltar é apontado", () => {
  assert.deepEqual(GeoPDF.naoRepresentaveis("θcc = 0,30; ρ = 0,88; Na⁺ e Cl⁻; ΔDr ≥ 0; ET₀; 25 °C; 1·10⁴"), []);
  assert.deepEqual(GeoPDF.naoRepresentaveis("ŋ e ∂ e ŋ"), ["ŋ", "∂"], "cada caractere uma vez, na ordem");
  assert.deepEqual(GeoPDF.naoRepresentaveis(null), []);
  const d = GeoPDF.documento();
  d.pagina();
  d.texto(85, 100, "ρ = 0,9 e θ", { tam: 10 });
  d.texto(85, 120, "Na⁺ e P₂O₅", { tam: 10 });
  const s = latin1(d.bytes());
  assert.match(s, /\/F3 10 Tf \(r\) Tj/, "ρ é o r da Symbol");
  assert.match(s, /\/F3 10 Tf \(q\) Tj/, "θ é o q da Symbol");
  assert.match(s, /\(Na\) Tj \/F1 6\.5 Tf 3\.3 Ts \(\+\) Tj 0 Ts \/F1 10 Tf \( e P\) Tj/, "sobrescrito: corpo menor, acima da linha, e o texto volta ao normal");
  assert.match(s, /\/F1 6\.5 Tf -1\.5 Ts \(2\) Tj 0 Ts \/F1 10 Tf \(O\) Tj \/F1 6\.5 Tf -1\.5 Ts \(5\) Tj 0 Ts/, "subscrito: corpo menor, abaixo da linha");
  assert.ok(Math.abs(GeoPDF.larguraTexto("O₂", 10) - (7.78 + 0.65 * 5.56)) < 1e-9, "a largura conta o corpo menor");
  assert.ok(!/\(\?\)/.test(s));
  assert.ok(Math.abs(GeoPDF.larguraTexto("θ", 10) - 5.21) < 1e-9);
});

test("espaço fixo na linha justificada: sai como o código 160, que não recebe o espaço extra e não empurra a linha para fora da margem", () => {
  const d = GeoPDF.documento();
  d.pagina();
  d.texto(85, 100, "ρ\u00a0=\u00a00,46, com 103", { tam: 12, entrePalavras: 3 });
  d.texto(85, 120, "10\u202f000 kg", { tam: 12 });   // espaço fino também é fixo
  const s = latin1(d.bytes());
  assert.match(s, /\(\\?\xa0=\\?\xa00,46, com 103\) Tj|\(\\240=\\2400,46, com 103\) Tj/);
  assert.match(s, /\(10(\xa0|\\240)000 kg\) Tj/);
  assert.equal(GeoPDF.larguraTexto("a\u00a0b", 12), GeoPDF.larguraTexto("a b", 12), "mesma largura do espaço comum");
});

test("imagem indexada: grade de células exata, comprimida por corridas e com o fundo transparente", () => {
  const d = GeoPDF.documento();
  d.pagina();
  // 5 × 3 células; o código 0 é o fundo
  const linhas = [[[0, 2], [1, 3]], [[2, 1], [1, 4]], [[0, 5]]], paleta = [[255, 255, 255], [168, 210, 120], [70, 130, 200]];
  d.imagemIndexada(linhas, paleta, 100, 200, 50, 30);
  const s = latin1(d.bytes()), obj = /<< \/Type \/XObject \/Subtype \/Image \/Width (\d+) \/Height (\d+) ([^\n]*)>>\nstream\n([\s\S]*?)\nendstream/.exec(s);
  assert.ok(obj, "um XObject de imagem");
  const [, w, h, resto, fluxo] = obj, f = Number(w) / 5;
  assert.ok(Number.isInteger(f) && f >= 1 && Number(h) === 3 * f, "cada célula vira um quadrado de " + f + " pixels");
  assert.ok(Number(w) >= 600, "ampliada antes, para o leitor não borrar a borda das células");
  assert.match(resto, /\/ColorSpace \[\/Indexed \/DeviceRGB 2 <FFFFFFA8D2784682C8>\]/);
  assert.match(resto, /\/BitsPerComponent 8 \/Mask \[0 0\] \/Filter \/RunLengthDecode/);
  assert.equal(Number(/\/Length (\d+)/.exec(resto)[1]), fluxo.length);
  // decodifica o RunLengthDecode e compara com a grade
  const pixels = [];
  let i = 0;
  while (fluxo.charCodeAt(i) !== 128) {
    const n = fluxo.charCodeAt(i++);
    if (n < 128) for (let k = 0; k <= n; k++) pixels.push(fluxo.charCodeAt(i++));
    else { const v = fluxo.charCodeAt(i++); for (let k = 0; k < 257 - n; k++) pixels.push(v); }
  }
  assert.equal(i, fluxo.length - 1, "termina no marcador de fim");
  assert.equal(pixels.length, w * h);
  const grade = linhas.map((l) => [].concat(...l.map(([c, n]) => Array(n).fill(c))));
  for (let y = 0; y < h; y += Math.max(1, f - 1)) for (let x = 0; x < w; x++) assert.equal(pixels[y * w + x], grade[Math.floor(y / f)][Math.floor(x / f)]);
  assert.match(s, /q 50 0 0 30 100 [\d.]+ cm \/Im1 Do Q/);
  assert.ok(fluxo.length < 40000, "leve: " + fluxo.length);
  // junto com um JPEG, cada imagem continua com o seu dicionário
  d.imagemJPEG(new Uint8Array(fs.readFileSync(path.join(RAIZ, "..", "imagens", "solo1.jpg"))), 40, 300, 60, 80);
  const s2 = latin1(d.bytes());
  assert.match(s2, /\/XObject << \/Im1 \d+ 0 R \/Im2 \d+ 0 R >>/);
  assert.match(s2, /\/Filter \/DCTDecode/);
  assert.throws(() => d.imagemIndexada([[[0, 2]], [[1, 3]]], paleta, 0, 0, 1, 1), /linhas de tamanhos diferentes/);
});

test("linha com vários pontos num traço só", () => {
  const d = GeoPDF.documento();
  d.pagina();
  d.poligonal([[10, 10], [20, 30], [40, 15]], { cor: [0, 0, 1], espessura: 1.2 });
  const s = latin1(d.bytes());
  assert.match(s, /q 0 0 1 RG 1\.2 w 1 J 1 j 10 [\d.]+ m 20 [\d.]+ l 40 [\d.]+ l S Q/);
});
