// Abre o site montado (página inicial, app e vídeo) em desktop e celular e devolve JSON com
// erros de JavaScript, recursos com falha, largura do documento e legendas do vídeo.
// Uso: node site_navegador.js http://127.0.0.1:8000/COR-DO-SOLO/
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const base = process.argv[2];
  const navegador = await chromium.launch();
  const resultados = [];
  for (const [w, h] of [[1280, 860], [400, 860], [320, 740]]) {
    for (const rota of ['', 'app/', 'video/']) {
      const p = await navegador.newPage({ viewport: { width: w, height: h } });
      const erros = [], falhas = [];
      p.on('pageerror', e => erros.push(String(e)));
      p.on('console', m => { if (m.type() === 'error') erros.push(m.text()); });
      p.on('response', r => { if (r.status() >= 400) falhas.push(`${r.status()} ${r.url()}`); });
      p.on('requestfailed', r => { if (r.url().startsWith(base)) falhas.push(`falhou ${r.url()}`); });
      await p.goto(base + rota, { waitUntil: 'load' });
      if (rota === '') {
        // as imagens aparecem na proporção do estilo, e não esticadas pela altura do atributo "height"
        const proporcoes = await p.evaluate(() => [['.video img', 16 / 9], ['.pagina img', 4 / 3]].flatMap(([s, r]) =>
          Array.from(document.querySelectorAll(s)).map((i) => [s, i.clientWidth / i.clientHeight / r])));
        assert.equal(proporcoes.length, 4);
        proporcoes.forEach(([s, r]) => assert(Math.abs(r - 1) < 0.02, `${s} em ${w}px: ${r}`));
        assert(await p.locator('.leitura-medida').isVisible());
        await p.locator('label[for="cor-umida"]').click();
        assert(await p.locator('.leitura-umida').isVisible());
        assert(!(await p.locator('.leitura-medida').isVisible()));
        await p.locator('#cor-umida').press('ArrowLeft');
        assert(await p.locator('.leitura-medida').isVisible());
      }
      await p.waitForTimeout(1200);
      const info = await p.evaluate(() => {
        const v = document.querySelector('video');
        const t = v && v.textTracks[0];
        return {
          larguraDoc: document.documentElement.scrollWidth, larguraJanela: innerWidth,
          legendas: t && t.cues ? t.cues.length : 0, duracao: v ? v.duration : 0,
        };
      });
      resultados.push({ rota, largura: w, erros, falhas, ...info });
      await p.close();
    }
  }
  await navegador.close();
  process.stdout.write(JSON.stringify(resultados));
})().catch(e => { console.error(e); process.exit(1); });
