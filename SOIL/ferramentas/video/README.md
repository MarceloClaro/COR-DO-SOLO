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
| 9 | `python montar.py legendas` | `saida/legendas_pt-BR.srt` e `.vtt` (só as legendas, sem renderizar de novo) |
| 10 | `python pagina.py` | `site/video/index.html`, com o MP4, a capa e as legendas copiados para lá |

O texto falado, as legendas e a técnica de persuasão ou aprendizagem de cada cena ficam em `roteiro.py`. A quebra das legendas fica em `legendas.py`: no máximo 2 linhas de 42 caracteres, quebra em fim de frase, depois em vírgula e por último entre palavras, sem sobras curtas, e tempo de cada bloco proporcional ao texto. As cenas ficam em `cenas.py`. Para ver um quadro isolado, use `python cenas.py 105`, que grava o quadro de 1 min 45 s em `amostras/`.

## Requisitos

- Python 3.11 ou mais novo, `numpy`, `scipy`, `pillow` e `qrcode`.
- `ffmpeg` no PATH.
- Para a narração: `pip install piper-tts` e o modelo `pt_BR-faber-medium.onnx` com o `.json` que o acompanha (repositório `rhasspy/piper-voices` no Hugging Face). O caminho padrão é `tts/`; outro caminho pode ser indicado com `PIPER_VOZ=/caminho/modelo.onnx`.
- Para conferir a pronúncia (opcional): `pip install faster-whisper`.
- Capturas de tela do app em `telas/` ou em `GEOMAKER_TELAS=/caminho`, todas feitas por `ferramentas/capturar_telas.js` (as mesmas de `ferramentas/gerar_demo.py`, mais `web_inicio.png`, `st_classificacao.png`, `st_lote.png` e `st_validacao2.png`), e as páginas `laudo_capa`, `laudo_mapa` e `laudo_tabela` de um laudo em PDF. Veja abaixo.

## Capturas de tela (antes do passo 1)

A cena da solução rola o celular até o cartão citado em cada fala, pelas posições que a captura grava em `telas/posicoes.json`. Por isso, refaça as capturas sempre que o leiaute do app mudar. A tela de validação usa o lote sintético de `lote_sintetico.py`. Na pasta `SOIL/`:

```bash
python -m http.server -d web 8765 &
streamlit run app_streamlit.py --server.port 8501 &
python ferramentas/video/lote_sintetico.py ferramentas/video/lote
GEOMAKER_CHAVE=<chave de crédito> node ferramentas/capturar_telas.js \
  --web http://127.0.0.1:8765/ --streamlit http://127.0.0.1:8501/ \
  --foto ../imagens/solo3.jpg --lote ferramentas/video/lote --saida ferramentas/video/telas
for par in capa:1 mapa:12 tabela:15; do
  pdftoppm -r 130 -png -singlefile -f ${par##*:} -l ${par##*:} laudo.pdf ferramentas/video/telas/laudo_${par%%:*}
done
```

O `laudo.pdf` é o laudo completo da amostra de exemplo, baixado no app offline ou gerado por `tests/test_apk.py`. Essas três páginas não aparecem no vídeo, mas `gerar_demo.Cena` precisa delas.

## Publicação

O workflow `.github/workflows/pages.yml` roda a cada push no `master` que altere o site, o app, o motor ou estes scripts. Ele faz três coisas, nesta ordem:
1. Roda `pytest tests/test_site.py tests/test_video.py`. Se algum teste falhar, nada é publicado.
2. Monta o site com `python SOIL/ferramentas/montar_site.py _site`: `site/` vira a raiz e `SOIL/web/` vira `app/`.
3. Publica `_site/` no GitHub Pages.

Para ver o site como ficará publicado, rode na raiz do repositório:

```bash
python SOIL/ferramentas/montar_site.py _site
python -m http.server -d _site
```

## Testes

Rode em `SOIL/` com `python -m pytest -q tests/test_site.py tests/test_video.py`. Os testes conferem:
- **Legendas:** limites de linha e de leitura (no máximo 20 caracteres por segundo, cada legenda com pelo menos 0,8 s), as mesmas falas no SRT e no VTT, e o arredondamento dos tempos.
- **Site:** arquivos obrigatórios, links internos, `lang`, `title`, `viewport` e `alt` em cada página, um capítulo por cena e o tamanho do MP4.
- **Números do vídeo:** os números citados batem com o motor, que é rodado de novo em `imagens/solo3.jpg`.
- **Sem promessa de gratuidade:** o app offline funciona por créditos (cada chave libera 15 análises). Nenhuma fala, legenda, texto de tela ou trecho da página pode dizer que o app é grátis. Só dados públicos, como o SoilGrids no quadro comparativo, podem ser chamados de gratuitos.
- **Navegador:** com Node e Playwright instalados, as três páginas abrem no Chromium em tela de computador e de celular, sem erro de JavaScript, sem link quebrado e sem rolagem lateral, e o vídeo toca com legendas.

A tela de validação do vídeo usa imagens sintéticas, e o vídeo avisa isso na própria tela. A acurácia em campo ainda depende do banco de fotos rotuladas, o passo 1 dos próximos passos.
