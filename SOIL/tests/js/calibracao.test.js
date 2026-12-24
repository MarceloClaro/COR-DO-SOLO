/* Calibração da cor no celular (docs/CALIBRACAO_ESPEC.md): folha branca, aparelho e relatório. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { WEB, iniciar, imagemFicha } = require("./_iniciar.js");

const { D, motor, pesquisa } = iniciar();
const Cal = require(path.join(WEB, "calibracao.js"));
const K = D.calibracao;

const soma2 = (v) => Math.sqrt(v.reduce((a, x) => a + x * x, 0));
const deltaE = (a, b) => soma2(a.map((x, i) => x - b[i]));
const perto = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ""} ${a} ≠ ${b}`);
const labDaFicha = (n) => { const f = D.fichas.find((x) => x.n === n); return motor.rgbParaLab(f.rgb[0], f.rgb[1], f.rgb[2]); };
const ids = (l) => l.map((x) => x.id).sort();

/* Foto simulada: cada ponto da cena tem uma cor conhecida (CIELAB, vista em D65); `luz` multiplica os canais lineares
 * (iluminação + balanço de branco e exposição do celular) e `sombra(x, y)` escurece por lugar. */
function foto({ larg = 160, alt = 120, cena, luz = [1, 1, 1], sombra = () => 1, ruido = 2, semente = 7 }) {
  let s = semente;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const rgb = new Uint8ClampedArray(larg * alt * 4);
  for (let y = 0; y < alt; y++) for (let x = 0; x < larg; x++) {
    const lin = motor.labParaLinear(cena(x / larg, y / alt)), k = sombra(x / larg, y / alt), o = 4 * (y * larg + x);
    for (let c = 0; c < 3; c++) rgb[o + c] = 255 * motor.deLinear(Math.min(1, lin[c] * luz[c] * k)) + (rnd() - 0.5) * ruido;
    rgb[o + 3] = 255;
  }
  return { rgb, larg, alt, canais: 4 };
}
const folhaDe = (luz) => K.folha[luz].lab;
const soFolha = (op = {}) => foto({ cena: () => folhaDe(op.onde || "ar_livre"), ...op });
const avaliar = (f, luz) => Cal.avaliarFolha(f.rgb, { ...f, luz });

// --------------------------------------------------------------- câmera ---
test("câmera: lê as tags EXIF e calcula o EV100; sem tags, tudo nulo", () => {
  const c = Cal.camera({ 0x010f: "samsung ", 0x0110: "SM-G991B", 0x829a: 1 / 250, 0x829d: 1.8, 0x8827: 50, 0xa402: 0, 0xa403: 1, 0x9209: 16 });
  assert.equal(c.nome, "samsung SM-G991B");
  perto(c.ev100, Math.log2(1.8 * 1.8 * 250) - Math.log2(0.5), 1e-12);
  assert.equal(c.branco_manual, true);
  assert.equal(c.exposicao_manual, false);
  assert.equal(c.flash, false);
  assert.equal(Cal.camera({ 0x9209: 1 }).flash, true);
  assert.equal(Cal.camera({ 0x010f: "Xiaomi", 0x0110: "Xiaomi 13T" }).nome, "Xiaomi 13T");    // sem repetir a marca
  for (const vazio of [null, {}, { 0x829a: 0, 0x829d: 1.8, 0x8827: 50 }]) {
    const n = Cal.camera(vazio);
    assert.equal(n.ev100, null);
    assert.equal(n.nome, null);
  }
});

test("câmera: sugere ar livre ou local fechado, descontando o quanto a folha saiu clara", () => {
  // sol e sombra aberta: 12 a 15 de EV100; escritório: 7 a 8 (a folha clara soma até 2,2 ao EV da câmera)
  const cam = (ev) => ({ ev100: ev });
  const cinza = 0.25;                       // folha sozinha sai perto do cinza médio
  assert.equal(Cal.sugerirLuz(cam(14.2), cinza).luz, "ar_livre");
  assert.equal(Cal.sugerirLuz(cam(9.3), cinza).luz, "interior");
  perto(Cal.sugerirLuz(cam(12), cinza).ev, 12 + Math.log2(cinza / motor.alvoFolha("ar_livre")[1]), 1e-12);
  assert.equal(Cal.sugerirLuz(cam(null), cinza), null);
  assert.equal(Cal.sugerirLuz(null, cinza), null);
});

// ---------------------------------------------------------------- folha ---
test("folha: aceita a folha pareja e devolve o ganho que a leva à cor conhecida", () => {
  for (const luz of ["ar_livre", "interior"]) {
    const a = avaliar(soFolha({ onde: luz, luz: [0.42, 0.36, 0.22] }), luz);
    assert.equal(a.ok, true, JSON.stringify(a.problemas));
    assert.deepEqual(a.avisos, []);
    perto(a.uniformidade, 1, 0.03);
    assert.ok(a.delta_e < K.limites.delta_folha, String(a.delta_e));
    a.ganhos.forEach((g, i) => perto(g * [0.42, 0.36, 0.22][i], 1, 0.015));      // a foto tem 8 bits por canal
  }
});

test("folha: recusa sombra de 30%, avisa com 15% e aceita calada com luz pareja", () => {
  const degrau = (q) => soFolha({ luz: [0.5, 0.5, 0.5], sombra: (x) => (x < 0.5 ? 1 : 1 / (1 + q)) });
  const forte = avaliar(degrau(0.30)), leve = avaliar(degrau(0.15)), pareja = avaliar(degrau(0));
  assert.equal(forte.ok, false);
  assert.deepEqual(ids(forte.problemas), ["sombra"]);
  perto(forte.uniformidade, 1.3, 0.04);
  assert.match(forte.problemas[0].texto, /30%|29%|31%/);
  assert.equal(leve.ok, true);
  assert.deepEqual(ids(leve.avisos), ["luz_desigual"]);
  assert.deepEqual([pareja.ok, pareja.avisos.length], [true, 0]);
});

test("folha: recusa folha estourada, escura e objeto que não é branco", () => {
  assert.deepEqual(ids(avaliar(soFolha({ luz: [1.6, 1.6, 1.6] })).problemas), ["estourada"]);
  assert.deepEqual(ids(avaliar(soFolha({ luz: [0.1, 0.1, 0.1] })).problemas).includes("escura"), true);
  const madeira = foto({ cena: () => labDaFicha("7.5YR 6/6") });
  assert.ok(ids(avaliar(madeira).problemas).includes("cor"));
  // luz muito colorida: um ganho bate no limite e o app avisa que a correção ficou incompleta
  const vela = avaliar(soFolha({ luz: [0.9, 0.5, 0.17] }));
  assert.ok(vela.ganhos_no_limite.includes("azul") && [...ids(vela.avisos), ...ids(vela.problemas)].includes("ganho_limite"));
});

test("folha: é achada sozinha na borda da foto do solo, sobre fundos diferentes", () => {
  const fundos = { grama: [48, -28, 34], "solo claro": labDaFicha("10YR 7/3"), madeira: labDaFicha("7.5YR 5/6") };
  for (const [nome, fundo] of Object.entries(fundos)) {
    const f = foto({
      luz: [0.75, 0.7, 0.5],
      cena: (x, y) => (Math.hypot(x - 0.55, y - 0.55) < 0.33 ? labDaFicha("2.5YR 4/6") : x < 0.2 ? folhaDe("ar_livre") : fundo),
    });
    const a = Cal.acharFolha(f.rgb, f);
    assert.ok(a, nome);
    assert.ok(a.x < 0.2, nome + " x=" + a.x);
    const g = motor.ganhosBranco(a.ref, "ar_livre");
    g.forEach((v, i) => perto(v, 1 / [0.75, 0.7, 0.5][i], 0.05, nome));
    assert.ok(a.area > 0.05 && a.area < 0.35, nome + " área " + a.area);
  }
});

test("folha: sem folha na foto, não inventa uma", () => {
  const semFolha = [
    foto({ cena: () => labDaFicha("5YR 4/6") }),
    foto({ cena: (x) => (x < 0.3 ? [48, -28, 34] : labDaFicha("10YR 5/4")) }),
    foto({ cena: () => labDaFicha("10YR 8/2") }),                 // areia clara ocupando o quadro
  ];
  semFolha.forEach((f, i) => assert.equal(Cal.acharFolha(f.rgb, f), null, "caso " + i));
});

test("folha tocada: um ponto estourado é medido e diz quanto estourou", () => {
  const f = foto({ luz: [1.6, 1.6, 1.6], cena: () => folhaDe("ar_livre") }), g = foto({ luz: [0.7, 0.7, 0.6], cena: () => folhaDe("ar_livre") });
  assert.ok(Cal.folhaNoPonto(f.rgb, f, 0.5, 0.5).estourado > 0.9);
  assert.equal(Cal.folhaNoPonto(g.rgb, g, 0.5, 0.5).estourado, 0);
  assert.equal(Cal.folhaNoPonto(foto({ cena: () => labDaFicha("5YR 3/4") }).rgb, f, 0.5, 0.5), null);
});

test("cor no ponto: lê a ficha tocada, corrigida pela folha da mesma foto", () => {
  const luz = [0.75, 0.7, 0.5], alvo = labDaFicha("5YR 4/6");
  const f = foto({ luz, larg: 320, alt: 240, ruido: 1, cena: (x, y) => (Math.abs(x - 0.6) < 0.05 && Math.abs(y - 0.5) < 0.06 ? alvo : folhaDe("ar_livre")) });
  const folha = Cal.folhaNoPonto(f.rgb, f, 0.1, 0.1), ganhos = motor.ganhosBranco(folha.ref, "ar_livre");
  const p = Cal.corNoPonto(f.rgb, { ...f, ganhos }, 0.6, 0.5);
  assert.ok(deltaE(p.lab, alvo) < 1, "ΔE " + deltaE(p.lab, alvo));
  assert.ok(p.desvio < 1);
  assert.ok(Cal.corNoPonto(f.rgb, { ...f, ganhos }, 0.65, 0.5).desvio > 5);         // na borda da ficha, a cor não é uma só
  for (const [x, y] of [[0, 0], [1, 1], [-1, 2]]) assert.ok(Cal.corNoPonto(f.rgb, f, x, y).lab.every(Number.isFinite));
});

test("folhas: a comparação mede quanto o celular mudou o branco e a exposição", () => {
  const em = (luz) => ({ ref: motor.labParaLinear(folhaDe("ar_livre")).map((v, i) => 255 * motor.deLinear(v * luz[i])) });
  const r = Cal.compararFolhas(em([0.3, 0.25, 0.2]), em([0.8, 0.6, 0.5]), { ev100: 13 }, { ev100: 11.9 });
  perto(r.mudou_exposicao_ev, Math.log2(0.6 / 0.25), 1e-9);
  perto(r.rg, (0.8 / 0.6) / (0.3 / 0.25) - 1, 1e-9);
  perto(r.bg, (0.5 / 0.6) / (0.2 / 0.25) - 1, 1e-9);
  perto(r.mudou_luz_ev, Math.log2(0.6 / 0.25) - (13 - 11.9), 1e-9);
  assert.equal(r.mesma_folha, true);
  assert.match(r.texto, /\d/);
  const outra = Cal.compararFolhas(em([0.3, 0.25, 0.2]), em([0.8, 0.4, 0.2]), null, null);
  assert.equal(outra.mesma_folha, false);
  assert.equal(outra.mudou_luz_ev, null);
  assert.match(outra.texto, /refaça/i);
  const igual = Cal.compararFolhas({ ref: [226.4, 229, 240] }, { ref: [226.3, 229, 239.9] }, { ev100: 11.7 }, { ev100: 11.7 });
  assert.ok(igual.texto.includes("0% (vermelho) e 0% (azul) e a exposição em 0,0 EV; descontados os ajustes da câmera, a luz do lugar mudou 0,0 EV"), igual.texto);
  assert.doesNotMatch(igual.texto, /[+\u2212]0/, "diferença que arredonda para zero sai sem sinal");
});

// ------------------------------------------------------ ajuste do aparelho ---
/* Pares (medida, conhecida) de um aparelho que lê `real` como `leitura(real)`, com ruído. */
function pares(leitura, notacoes, ruido = 0.6, semente = 3) {
  let s = semente;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  return notacoes.map((n, i) => {
    const real = labDaFicha(n);
    return { conhecida: real, medida: leitura(real).map((v) => v + 2 * ruido * rnd()), foto: "f" + (i % 4), nome: n };
  });
}
const FICHAS12 = ["2.5YR 3/6", "2.5YR 5/8", "5YR 4/4", "5YR 6/6", "7.5YR 5/6", "7.5YR 7/4", "10YR 3/3", "10YR 5/4", "10YR 6/8", "10YR 8/2",
  "2.5Y 7/4", "5Y 6/2", "10R 4/6", "7.5YR 2.5/2", "10YR 4/2", "2.5YR 4/3"];

test("aparelho: a calibração reduz o erro deixado de fora e recupera o viés conhecido", () => {
  const vies = ([L, a, b]) => [0.88 * L + 9, 1.25 * a - 1, 1.15 * b + 3];
  const r = Cal.ajustar(pares(vies, FICHAS12));
  assert.equal(r.ok, true);
  assert.equal(r.modelo, "reta");
  assert.ok(r.erro_depois < 0.35 * r.erro_antes, `${r.erro_antes} → ${r.erro_depois}`);
  const teste = labDaFicha("5YR 5/6");
  assert.ok(deltaE(Cal.aplicar(r, vies(teste)), teste) < 1, String(Cal.aplicar(r, vies(teste))));
  assert.equal(r.sigma, K.erro.minimo);                     // nunca promete menos que o melhor resultado publicado
  assert.ok(r.candidatos.length === 3 && r.candidatos.every((c) => c.modelo && c.nome));
});

test("aparelho: a transformação completa só entra quando a mistura de canais aparece fora do ajuste", () => {
  const mistura = ([L, a, b]) => [0.9 * L + 0.25 * a + 6, 0.8 * a + 0.30 * b - 4, -0.12 * L + 0.2 * a + 0.9 * b + 5];
  const r = Cal.ajustar(pares(mistura, FICHAS12, 0.4));
  assert.equal(r.modelo, "afim");
  assert.ok(r.erro_depois < 1);
});

test("aparelho sem viés: escolhe não corrigir e guarda o erro medido", () => {
  const r = Cal.ajustar(pares((v) => v.slice(), FICHAS12, 4));
  assert.equal(r.modelo, "nenhum");
  assert.deepEqual(r.A, [[1, 0, 0], [0, 1, 0], [0, 0, 1]]);
  assert.deepEqual(r.b, [0, 0, 0]);
  assert.equal(r.erro_antes, r.erro_depois);
  assert.ok(r.sigma >= K.erro.minimo);
  const ruim = Cal.ajustar(pares((v) => v.slice(), FICHAS12, 14));
  assert.ok(ruim.sigma > K.erro.papel, "aparelho ruim aumenta o erro de cor: " + ruim.sigma);
});

test("aparelho: pares insuficientes, repetidos ou só escuros não viram calibração", () => {
  const vies = ([L, a, b]) => [L + 8, a, b];
  const poucos = Cal.ajustar(pares(vies, FICHAS12.slice(0, 5)));
  assert.equal(poucos.ok, false);
  assert.match(poucos.motivo, /6/);
  const escuros = Cal.ajustar(pares(vies, ["2.5YR 3/6", "5YR 3/3", "7.5YR 3/4", "10YR 3/3", "10R 3/4", "2.5YR 3/2", "10YR 3/2"]));
  assert.equal(escuros.modelo, "nenhum");
  assert.match(escuros.candidatos.find((c) => c.modelo === "reta").motivo, /clar/);
  const iguais = Cal.ajustar(Array.from({ length: 14 }, () => pares(vies, ["5YR 4/4"])[0]));
  assert.equal(iguais.modelo, "nenhum");
  assert.ok(iguais.candidatos.filter((c) => !c.possivel).length === 2);
});

test("aparelho: com três fotos ou mais, cada foto inteira fica de fora por vez", () => {
  // cada foto com um desvio próprio (outra luz): o erro deixado de fora por foto enxerga isso, o por par não
  const base = pares((v) => v.slice(), FICHAS12, 0.3), desvio = { f0: 6, f1: -6, f2: 5, f3: -5 };
  base.forEach((p) => { p.medida = [p.medida[0] + desvio[p.foto], p.medida[1], p.medida[2]]; });
  const porFoto = Cal.ajustar(base), semFoto = Cal.ajustar(base.map((p) => ({ ...p, foto: null })));
  assert.equal(porFoto.deixados, "foto");
  assert.equal(semFoto.deixados, "par");
  assert.equal(porFoto.n_fotos, 4);
  assert.ok(porFoto.erro_depois >= semFoto.erro_depois - 1e-12);
});

test("aparelho: o perfil só serve no mesmo aparelho ou com a confirmação da pessoa", () => {
  const p = { id: "x", camera: { fabricante: "samsung", modelo: "SM-G991B" } };
  assert.equal(Cal.perfilServe(p, { fabricante: "samsung", modelo: "SM-G991B" }).serve, true);
  const outro = Cal.perfilServe(p, { fabricante: "motorola", modelo: "moto g84" });
  assert.equal(outro.serve, false);
  assert.match(outro.motivo, /moto g84/);
  const semExif = Cal.perfilServe(p, { fabricante: null, modelo: null });
  assert.equal(semExif.serve, false);
  assert.equal(semExif.confirmar, true);
  assert.equal(Cal.perfilServe(p, null, true).serve, true);
  // calibração feita com fotos sem o modelo do celular: não há como conferir sozinho
  const semNome = Cal.perfilServe({ ...p, camera: null, nome: null }, { fabricante: "samsung", modelo: "SM-G991B" });
  assert.equal(semNome.serve, false);
  assert.equal(semNome.confirmar, true);
  assert.match(semNome.motivo, /confirme/);
});

// -------------------------------------------------------------- cartela ---
/* Cartela de 24 cores fotografada em perspectiva, sobre a folha branca. */
function fotoCartela(cantos, luz) {
  const [A, B, Q, R] = cantos, larg = 480, alt = 360;
  const centro = (c, l) => {       // interpolação projetiva por bilinear basta para a cena de teste
    const u = c / 5, v = l / 3;
    return [0, 1].map((i) => (1 - u) * (1 - v) * A[i] + u * (1 - v) * B[i] + u * v * Q[i] + (1 - u) * v * R[i]);
  };
  const quadros = K.cartela24.cores.map((cor, k) => ({ lab: cor.lab, p: centro(k % 6, Math.floor(k / 6)) }));
  return foto({
    larg, alt, luz, ruido: 1,
    cena: (x, y) => { const q = quadros.find((d) => Math.abs(d.p[0] - x) < 0.045 && Math.abs(d.p[1] - y) < 0.06); return q ? q.lab : folhaDe("ar_livre"); },
  });
}

test("cartela: lê as 24 cores pelos quatro cantos, em qualquer ordem de toque", () => {
  const cantos = [[0.16, 0.2], [0.85, 0.22], [0.84, 0.82], [0.15, 0.8]], luz = [0.8, 0.75, 0.6];
  const f = fotoCartela(cantos, luz);
  const ganhos = luz.map((v) => 1 / v);
  for (const ordem of [[0, 1, 2, 3], [2, 3, 0, 1], [3, 2, 1, 0]]) {
    const r = Cal.lerCartela(f.rgb, { ...f, cantos: ordem.map((i) => cantos[i]), ganhos });
    assert.equal(r.ok, true, JSON.stringify(ordem) + " " + r.erro);
    assert.equal(r.pares.length, K.cartela24.cores.filter((c) => c.usar).length);
    r.pares.forEach((p) => assert.ok(deltaE(p.medida, p.conhecida) < 1.5, p.nome + " " + deltaE(p.medida, p.conhecida)));
  }
  const errado = Cal.lerCartela(f.rgb, { ...f, cantos: [[0.4, 0.4], [0.5, 0.4], [0.5, 0.5], [0.4, 0.5]], ganhos });
  assert.equal(errado.ok, false);
  assert.match(errado.motivo, /cantos/);
});

// ------------------------------------------------------------ relatório ---
function analise(extra = {}) {
  const f = foto({
    luz: [0.78, 0.7, 0.52], semente: 11,
    cena: (x, y) => (x < 0.12 ? folhaDe("ar_livre") : [labDaFicha("2.5YR 4/6"), labDaFicha("5YR 5/6")][(Math.floor(8 * x) + Math.floor(6 * y)) % 2]),
  });
  const achada = Cal.acharFolha(f.rgb, f), so = avaliar(soFolha({ luz: [0.33, 0.31, 0.25] }), "ar_livre");
  const op = { ...f, lat: -15.8, lon: -47.9, umidade: "seco", textura: "argilosa", ref_branco: achada.ref, luz: "ar_livre", simulacoes: 200, ...extra };
  const res = motor.analisarPixels(f.rgb, op);
  return { f, op, res, achada, so };
}

test("relatório: cada correção traz motivo, fórmula, conta, contraprova e fonte", () => {
  const { op, f, res, achada, so } = analise();
  const sem = motor.analisarPixels(f.rgb, { ...op, ref_branco: null, simulacoes: 0 });
  const itens = Cal.relatorio(res, { folha: so, achada, comparacao: Cal.compararFolhas(so, achada, null, null), sem_correcao: sem, camera: null });
  assert.deepEqual(itens.map((i) => i.id), ["luz_local", "branco", "srgb_lab", "munsell", "umidade", "pixels", "erro_camera", "peso_cor", "aparelho", "limites"]);
  itens.forEach((i) => {
    ["titulo", "motivo", "formula", "conta", "resultado", "contraprova"].forEach((c) => assert.ok(i[c] && i[c].length > 2, i.id + "." + c));
    assert.ok(["ok", "atencao", "nao_usada"].includes(i.situacao), i.id);
    assert.ok(Array.isArray(i.cit), i.id);
    assert.doesNotMatch(JSON.stringify(i), /NaN|undefined|null|Infinity|\[object/, i.id);
  });
  const por = Object.fromEntries(itens.map((i) => [i.id, i]));
  assert.equal(por.branco.situacao, "ok");
  assert.ok(por.branco.valores.delta_e < 0.5);
  assert.match(por.branco.contraprova, new RegExp(sem.classes[0].codigo));
  // contas refeitas aqui por outro caminho
  const dom = res.grupos[0], u = D.referencia.umidade.umido.com_textura, i = 2;
  perto(por.umidade.valores.v, Math.min(Math.max(u.v[i] + u.v[4] * dom.medida.v + u.v[5] * dom.medida.c, 1.5), dom.medida.v), 1e-9);
  perto(por.erro_camera.valores.teorico, 4 * Math.sqrt(8 / Math.PI), 1e-12);
  perto(por.erro_camera.valores.simulado, res.incerteza.delta_e_medio, 1e-12);
  const rgbVolta = motor.labParaRgb(dom.lab);
  assert.ok(por.srgb_lab.valores.volta < 0.01);
  assert.deepEqual(rgbVolta.map((v) => Math.round(v)), por.srgb_lab.valores.rgb.map((v) => Math.round(v)));
  assert.equal(por.pixels.valores.soma, res.pixels.total);
  const perto2000 = D.fichas.reduce((m, x) => {
    const d = pesquisa.deltaE2000(dom.lab, motor.rgbParaLab(x.rgb[0], x.rgb[1], x.rgb[2]));
    return d < m.d ? { d, n: x.n } : m;
  }, { d: Infinity });
  assert.equal(por.munsell.valores.ficha_2000, perto2000.n);
});

test("relatório: sem folha e sem simulação, diz o que não foi feito", () => {
  const img = imagemFicha(D, "5YR 4/6");
  const res = motor.analisarPixels(img.rgb, { ...img, umidade: "umido", simulacoes: 0 });
  const itens = Cal.relatorio(res, {}), por = Object.fromEntries(itens.map((i) => [i.id, i]));
  assert.equal(por.luz_local.situacao, "nao_usada");
  assert.equal(por.branco.situacao, "atencao");
  assert.equal(por.umidade.situacao, "nao_usada");
  assert.equal(por.aparelho.situacao, "nao_usada");
  itens.forEach((i) => assert.doesNotMatch(JSON.stringify(i), /NaN|undefined|null|Infinity|\[object/, i.id));
  // havia uma calibração guardada, mas ela não serviu para esta foto: o motivo aparece
  const fora = Cal.relatorio(res, { perfil_fora: "a foto não tem a folha branca" }).find((i) => i.id === "aparelho");
  assert.equal(fora.situacao, "atencao");
  assert.match(fora.conta, /não tem a folha branca/);
});

test("relatório: o perfil do aparelho mostra o erro antes e depois", () => {
  const aj = Cal.ajustar(pares(([L, a, b]) => [0.88 * L + 9, 1.25 * a - 1, 1.15 * b + 3], FICHAS12));
  const perfil = { id: "p1", nome: "samsung SM-G991B", ...aj };
  const { res } = analise({ perfil_cor: perfil });
  const item = Cal.relatorio(res, {}).find((i) => i.id === "aparelho");
  assert.equal(item.situacao, "ok");
  assert.match(item.contraprova, /antes|depois|sem a calibração/);
  perto(item.valores.antes, aj.erro_antes, 1e-12);
  assert.equal(res.erro_cor.camera, aj.sigma);
});
