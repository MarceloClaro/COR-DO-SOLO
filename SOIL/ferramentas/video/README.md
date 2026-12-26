# Vídeo, GIF e página de demonstração

Estes scripts gravam uma visita de demonstração com o aplicativo de verdade e montam, com ela:

| Arquivo | O que é |
|---|---|
| `docs/demo.mp4` | Vídeo narrado em português (1280×720), com trilha original e legenda embutida |
| `docs/demo.srt` | As legendas do vídeo |
| `docs/roteiro_demo.md` | Roteiro comentado: a fala de cada cena, a técnica de comportamento e o efeito visual |
| `docs/demo.gif` | GIF do README, curto e sem som |
| `site/video/` | Página do vídeo no site: capa, capítulos, legendas, roteiro, comparação de métodos e BNCC |

O MP4 e o SRT ficam só em `docs/`; `montar_site.py` os copia para o site.

## Passo a passo

Rode dentro desta pasta. A pasta `trabalho/` guarda as capturas e a voz e fica fora do Git.

```bash
# 1. foto da amostra, folha branca, respostas do formulário e lote de fotos simuladas
python preparar_exemplo.py trabalho/exemplo

# 2. a visita no celular, com as fontes públicas de verdade: telas, mapas, números e laudo (de 6 a 8 minutos)
GEOMAKER_CHAVE=<chave de crédito> GEOMAKER_TELAS=trabalho/telas GEOMAKER_CASO=trabalho/exemplo/caso.json \
  node ../laudo_visita_passada.js trabalho/exemplo/solo.jpg -5.04 -42.80 trabalho/visita

# 3. as telas no computador, com o lote
GEOMAKER_CHAVE=<chave de crédito> node telas_navegador.js trabalho/exemplo/lote trabalho/telas

# 4. a voz, conferida por reconhecimento de fala; a frase que não foi entendida é gravada de novo
python narracao_demo.py --voz pt_BR-faber-medium.onnx --saida trabalho/voz --conferir

# 5. o vídeo, o GIF, a capa, o roteiro comentado e a página
python gerar_demo.py --telas trabalho/telas --narracao trabalho/voz --mp4 ../../../docs/demo.mp4
python gerar_demo.py --telas trabalho/telas --narracao trabalho/voz --gif ../../../docs/demo.gif --capa ../../../site/video/capa.jpg
python narracao_demo.py --roteiro ../../../docs/roteiro_demo.md
python pagina.py
```

O passo 5 também grava aqui `exemplo.json` (os números que o vídeo mostra) e `falas.json` (as falas e a duração de cada uma). Os testes, o roteiro comentado e a página saem desses dois arquivos.

## O que há em cada arquivo

| Arquivo | Conteúdo |
|---|---|
| `narracao_demo.py` | O texto de cada cena, a pronúncia das siglas, a voz, a trilha, os tempos e o roteiro comentado |
| `demo_cenas.py` | As cenas com o aplicativo, o laudo e os cartões de texto; a capa |
| `demo_graficos.py` | Os infográficos: folha branca, acerto, Monte Carlo, água, imóvel, cruzamentos e contas |
| `demo_base.py` | Câmera, sombras, molduras e textos usados pelas cenas |
| `gerar_demo.py` | A ordem das cenas, as passagens e a gravação do MP4 e do GIF |
| `legendas.py` | A quebra das legendas: até 2 linhas de 42 caracteres, com o tempo na proporção do texto |
| `telas_demo.js`, `telas_navegador.js` | As capturas no celular e no computador |
| `preparar_exemplo.py`, `caso.json` | A amostra de demonstração e as respostas do formulário |
| `pagina.py` | A página do vídeo no site |

## Regras do conteúdo

- Todo número dito ou mostrado sai de `dados/` ou de `exemplo.json`, e `tests/test_demo.py` confere.
- O que é de demonstração é dito como tal: a folha branca, as respostas de campo, o laboratório e as seis fotos do lote.
- A chave de crédito nunca aparece nas telas nem no código.
- Nada de depoimento inventado, escassez falsa ou promessa que o aplicativo não cumpre.

## Requisitos

- Python 3.11 ou mais novo, com `numpy`, `scipy` e `pillow`; Node.js com Playwright; `ffmpeg` e `poppler`; fonte Inter.
- Para a voz: `pip install piper-tts` e o modelo `pt_BR-faber-medium.onnx`, com o `.json` ao lado (repositório `rhasspy/piper-voices`, no Hugging Face).
- Para `--conferir`: `pip install faster-whisper`.

## Publicação

O site é servido do ramo `gh-pages`, com o conteúdo montado por este comando, na raiz do repositório:

```bash
python SOIL/ferramentas/montar_site.py _site   # site/ na raiz, SOIL/web em app/ e o vídeo de docs/ em video/
python -m http.server -d _site                 # para ver antes de publicar
```

O workflow `.github/workflows/pages.yml` testa, monta e publica sozinho a cada mudança no `master`. Para isso, a conta precisa ter o GitHub Actions ativo, e o Pages precisa estar com a origem "GitHub Actions" (Settings → Pages).

## Testes

Em `SOIL/`: `python -m pytest -q tests/test_demo.py tests/test_site.py tests/test_video.py`. Eles conferem os números da narração, as legendas (no máximo 20 caracteres por segundo), se o vídeo, o roteiro e a página publicados são os desta narração, os links do site e a página no navegador, em tela de computador e de celular.
