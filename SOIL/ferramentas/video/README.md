# Vídeo de apresentação (banca)

Scripts que geram o vídeo narrado do GeoMaker Solo, com cerca de 6 minutos em 1280×720 e 25 fps, e a página `site/video/` publicada no GitHub Pages.

Tudo é feito por código:
- As animações usam Pillow e NumPy, com dados reais do motor (simulações de Monte Carlo, máscara de pixels, fichas Munsell e biomas do IBGE).
- A narração usa voz sintética em português do Brasil ([Piper](https://github.com/rhasspy/piper), voz `pt_BR-faber-medium`).
- A trilha é original e sintetizada com NumPy e SciPy.

## Ordem de execução

Rode os comandos dentro desta pasta. Cada script lê as saídas do anterior.

| Passo | Comando | Gera |
|---|---|---|
| 1 | `python dados_mc.py` | `dados_mc.json`: as 100 simulações do motor real para `imagens/solo3.jpg` |
| 2 | `python narrar.py` | `voz/*.wav` e `duracoes.json`, uma fala por arquivo |
| 3 | `python qa_voz.py` (opcional) | Transcrição automática de cada fala, que aponta pronúncias ruins |
| 4 | `python linha.py` | `timeline.json`: início e fim de cada fala e de cada cena |
| 5 | `python musica.py` | `audio/mix.wav`: trilha, efeitos e narração com *ducking* |
| 6 | `python montar.py render` | `video.mp4`: renderização em 4 processos |
| 7 | `python montar.py master` | `saida/GeoMaker_Solo_banca.mp4` (alta qualidade, com legendas) |
| 8 | `python montar.py web 27` | `saida/GeoMaker_Solo_banca_web.mp4` (cerca de 10 MB) e `saida/capa.jpg` |
| 9 | `python pagina.py` | `site/video/index.html`, com o MP4, a capa e as legendas copiados para lá |

O texto falado, as legendas e a técnica de persuasão ou aprendizagem de cada cena ficam em `roteiro.py`. As cenas ficam em `cenas.py`. Para ver um quadro isolado, use `python cenas.py 105`, que grava o quadro de 1 min 45 s em `amostras/`.

## Requisitos

- Python 3.11 ou mais novo, `numpy`, `scipy`, `pillow` e `qrcode`.
- `ffmpeg` no PATH.
- Para a narração: `pip install piper-tts` e o modelo `pt_BR-faber-medium.onnx` com o `.json` que o acompanha (repositório `rhasspy/piper-voices` no Hugging Face). O caminho padrão é `tts/`; outro caminho pode ser indicado com `PIPER_VOZ=/caminho/modelo.onnx`.
- Para conferir a pronúncia (opcional): `pip install faster-whisper`.
- Capturas de tela do app em `telas/` ou em `GEOMAKER_TELAS=/caminho`. São as mesmas de `ferramentas/gerar_demo.py`, mais `web_inicio.png`, `st_validacao2.png`, `st_lote.png` e `st_classificacao.png`.

## Publicação

O workflow `.github/workflows/pages.yml` monta o site a cada push no `master` que altere `site/` ou `SOIL/web/`:
- `site/` vira a raiz do site;
- `SOIL/web/` vira `app/`.

Depois o workflow publica tudo no GitHub Pages.

A tela de validação do vídeo usa imagens sintéticas, e o vídeo avisa isso na própria tela. A acurácia em campo ainda depende do banco de fotos rotuladas, o passo 1 dos próximos passos.
