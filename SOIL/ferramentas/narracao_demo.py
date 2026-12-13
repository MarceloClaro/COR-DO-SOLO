"""Narração em português do MP4 de demonstração (docs/demo.mp4): roteiro, voz, trilha e legendas.

O GIF do README continua curto e sem som (só as legendas na tela). O MP4 é a versão longa:
uma cena por função do app, cada uma com a vantagem pedagógica, narração, trilha original
sintetizada aqui (sem direitos de terceiros), efeitos nas transições e legendas embutidas.

    python ferramentas/narracao_demo.py --voz pt_BR-faber-medium.onnx --saida pasta_da_voz --conferir
    python ferramentas/narracao_demo.py --roteiro ../docs/roteiro_demo.md   # roteiro comentado
    python ferramentas/gerar_demo.py --telas telas --saida ../docs/demo.gif --mp4 ../docs/demo.mp4 \\
        --narracao pasta_da_voz

A voz é a mesma do vídeo da banca: Piper, modelo pt_BR-faber-medium (repositório
rhasspy/piper-voices no Hugging Face). `--conferir` transcreve cada fala com faster-whisper e
compara com o texto. Cada cena documenta a técnica de comportamento da narração e o efeito
visual, com o princípio que os explica (o roteiro comentado sai em docs/roteiro_demo.md).
Tudo o que a narração afirma é verificável no app; não há escassez falsa nem depoimento inventado.
"""
import argparse
import difflib
import json
import pathlib
import re
import sys
import wave

import numpy as np
from scipy.signal import butter, resample_poly, sosfilt

AQUI = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI / "video"))  # pronúncia e legendas vêm das ferramentas do vídeo da banca
import legendas as LG  # noqa: E402  # pylint: disable=wrong-import-position
from roteiro import PRONUNCIA as PRONUNCIA_VIDEO  # noqa: E402  # pylint: disable=wrong-import-position

SR = 48000


def F(texto, fala=None, aula=None):
    """Uma frase: texto da legenda, como a voz deve ler (se diferente) e o selo "Na aula" (opcional)."""
    return {"texto": texto, "fala": fala, "aula": aula}


# Uma entrada por cena do MP4, na ordem (os nomes são os de ROTEIRO_NARRADO em gerar_demo.py).
CENAS = [
    {"cena": "gancho", "titulo": "Abertura", "falas": [
        F("Pare um instante e olhe para o chão."),
        F("Esse solo levou milhares de anos para se formar. E quase ninguém sabe o nome dele."),
        F("E se uma foto revelasse, em segundos, que solo é esse?"),
        F("Fique até o fim: vou mostrar como o primeiro código libera 15 análises completas do solo.",
          "Fique até o fim: vou mostrar como o primeiro código libera quinze análises completas do solo."),
     ],
     "tecnica": "Interrupção de padrão e lacuna de curiosidade (Loewenstein, 1994): uma ordem curta (\"olhe para o "
                "chão\") quebra a rolagem automática, e uma pergunta sem resposta cria um vazio de informação que a "
                "pessoa quer fechar. A promessa do que vem no fim abre um ciclo (efeito Zeigarnik, 1927: o que fica "
                "inacabado continua saliente; as replicações são mistas, então o ciclo é fechado de verdade na cena da "
                "oferta).",
     "efeito": "Abertura do preto com as faixas de cinema se abrindo sobre a textura do solo em macro, que se aproxima "
               "devagar (Ken Burns). O texto cinético entra junto com a fala: palavra dita e palavra escrita ao mesmo "
               "tempo (princípio da contiguidade temporal, Mayer, 2009)."},
    {"cena": "dor", "titulo": "O problema", "falas": [
        F("Hoje, conhecer um solo custa caro."),
        F("O laboratório leva dias ou semanas. A carta Munsell depende do olho e da luz do momento."),
        F("E cada coleta no lugar errado é tempo, dinheiro e aula perdidos."),
     ],
     "tecnica": "Aversão à perda (Kahneman e Tversky, 1979): perder pesa mais do que ganhar o mesmo tanto. Nomear o "
                "custo de não agir motiva mais do que listar vantagens. Os três custos são reais e verificáveis, sem "
                "exagero.",
     "efeito": "Fundo dessaturado e mais escuro; três cartões entram um por vez, cada um no momento em que é falado "
               "(segmentação, Mayer). A paleta fria contrasta com a paleta quente que volta quando a solução aparece."},
    {"cena": "titulo", "titulo": "A revelação", "falas": [
        F("Conheça o GeoMaker Solo."),
        F("Classificação de solos por imagem, com os critérios do SiBCS, da Embrapa, na palma da sua mão."),
     ],
     "tecnica": "Estrutura problema e solução: a tensão da cena anterior se resolve no nome do produto. Autoridade por "
                "padrões verificáveis (SiBCS), não por endosso de alguém (Cialdini, 2001).",
     "efeito": "Desfoque que se resolve em foco e título cujo espaçamento entre letras se fecha: o \"clique\" visual "
               "coincide com o nome. Batida grave curta na trilha marca o momento."},
    {"cena": "entrada", "titulo": "Três gestos", "falas": [
        F("São só três gestos."),
        F("Fotografe a amostra. Marque o ponto com o GPS. Informe umidade, textura e horizonte."),
        F("Enquanto isso, o aplicativo recorta a foto, corrige o branco e descarta sombra e vegetação."),
        F("Na escola, isso já é método científico: observar, registrar e controlar variáveis.",
          aula="Método científico: observar, registrar, controlar variáveis"),
     ],
     "tecnica": "Facilidade percebida (modelo de comportamento de Fogg, 2009: a ação acontece quando motivação, "
                "capacidade e gatilho coincidem). \"Só três gestos\" reduz o esforço percebido; a lista em três tempos "
                "é um padrão retórico fácil de lembrar.",
     "efeito": "Celular em perspectiva 3D com sombra e profundidade de campo: o fundo desfocado separa figura e fundo "
               "(Gestalt) e leva o olhar para a tela, que rola da foto às condições da amostra."},
    {"cena": "dolly", "titulo": "O resultado", "falas": [
        F("E então, a revelação."),
        F("A cor vira notação Munsell, seca e úmida, e o solo ganha um nome provável no SiBCS."),
     ],
     "tecnica": "Antecipação antes da recompensa: a pausa (\"e então\") aumenta a atenção ao que vem (erro de previsão "
                "de recompensa, Schultz, Dayan e Montague, 1997).",
     "efeito": "Dolly-in: a câmera avança até o cartão do resultado. Aproximar é dizer \"isto importa\"; o fundo perde "
               "ainda mais o foco."},
    {"cena": "classificacao", "titulo": "Classificação provável", "falas": [
        F("Você vê as três classes mais prováveis e os motivos de cada uma."),
        F("Quando a foto não basta, o aplicativo se abstém, em vez de chutar."),
        F("O estudante não decora a classificação: entende a "
          "lógica dela.", aula="Pedologia: a lógica do SiBCS, sem decoreba"),
     ],
     "tecnica": "Mensagem bilateral (Allen, 1991): mostrar as alternativas e admitir quando não sabe aumenta a "
                "credibilidade diante de um público crítico, como professores e bancas.",
     "efeito": "Lupa: o cartão sai do celular e se amplia, ligado por um feixe de luz ao trecho exato da tela "
               "(princípio da sinalização, Mayer). O espectador sabe de onde vem cada informação."},
    {"cena": "montecarlo", "titulo": "A incerteza, visível", "falas": [
        F("Agora, o detalhe que faz toda a diferença: a incerteza."),
        F("Mil simulações de Monte Carlo variam a cor medida pela câmera e contam quantas vezes cada classe vence."),
        F("Neste exemplo, o Neossolo Litólico venceu em quase 98 de cada 100 simulações.",
          "Neste exemplo, o Neossolo Litólico venceu em quase noventa e oito de cada cem simulações."),
     ],
     "tecnica": "Frequências naturais (Gigerenzer e Hoffrage, 1995): \"98 de cada 100\" é entendido com mais "
                "facilidade do que uma porcentagem ou uma probabilidade abstrata, por leigos e por especialistas.",
     "efeito": "Infográfico animado: mil pontos de cor aparecem em volta da cor medida e se somam nas barras da classe "
               "vencedora. A pessoa vê a incerteza acontecer, em vez de ouvir falar dela (aprendizagem multimídia, "
               "Mayer). Os números são os do exemplo: estabilidade de 97,5%."},
    {"cena": "indices", "titulo": "Índices estatísticos", "falas": [
        F("Estabilidade com intervalo de confiança de Wilson, entropia e a diferença de cor ΔE2000, tudo na tela."),
        F("É a aula de estatística que faltava: toda medida tem erro, e aqui o erro aparece.",
          aula="Matemática (BNCC): toda medida tem erro"),
     ],
     "tecnica": "Autoridade pelo método, não pela promessa: nomes técnicos verificáveis, seguidos da tradução para a "
                "sala de aula (ancoragem curricular).",
     "efeito": "Lupa com rolagem lenta dentro do cartão: o olho acompanha a tabela linha por linha, no ritmo da fala."},
    {"cena": "sensibilidade", "titulo": "Sensibilidade", "falas": [
        F("E se você tiver errado a textura?"),
        F("O aplicativo refaz a classificação mudando uma entrada por vez. Aqui, a classe se manteve em todos os "
          "cenários."),
        F("Pensamento crítico na prática: testar a própria "
          "hipótese.", aula="Investigação científica: testar a hipótese"),
     ],
     "tecnica": "Pergunta na segunda pessoa (\"e se você tiver errado?\"): ativa a autorreferência; o que se liga ao "
                "\"eu\" é mais bem lembrado (efeito de autorreferência, Rogers, Kuiper e Kirker, 1977). A dúvida é "
                "respondida antes de virar objeção.",
     "efeito": "Lupa sobre a tabela de cenários; o celular rola da seção anterior até esta, mantendo a continuidade."},
    {"cena": "mapa", "titulo": "Mapa", "falas": [
        F("O ponto entra no mapa dos biomas do IBGE. Aqui, na Caatinga."),
        F("Cada amostra vira um dado geográfico: é a linguagem cartográfica, da amostra ao território.",
          aula="Geografia (BNCC): linguagem cartográfica"),
     ],
     "tecnica": "Concretude e proximidade: o dado ganha um lugar (\"aqui, na Caatinga\"), e o abstrato vira "
                "território.",
     "efeito": "Lupa sobre o mapa dos biomas, com o ponto da amostra em destaque."},
    {"cena": "territorio", "titulo": "Território", "falas": [
        F("Com internet, o aplicativo consulta serviços públicos e traz ao laudo mapas de geologia, relevo e "
          "vegetação."),
        F("Só as coordenadas saem do aparelho. E, antes de cavar, você confere o ponto no mapa do Registro de "
          "Imóveis."),
        F("Pedologia, geologia e geomorfologia conversando na "
          "mesma página.", aula="Geologia, geomorfologia e geoprocessamento"),
     ],
     "tecnica": "Redução do risco percebido: dizer exatamente o que sai do aparelho (só as coordenadas) gera "
                "confiança. A instrução prática (\"antes de cavar, confira\") mostra cuidado com o usuário.",
     "efeito": "Páginas do laudo giram em 3D, uma de cada vez, como uma estante (cover flow): o movimento mostra "
               "volume de conteúdo sem exigir que se leia tudo."},
    {"cena": "composicao", "titulo": "Composição", "falas": [
        F("A composição provável estima argila, silte e areia, matéria orgânica, pH, CTC e saturação por bases."),
        F("São faixas típicas da classe, para confirmar no laboratório: química e física do solo ligadas a uma amostra "
          "real.",
          aula="Química e física do solo numa amostra real"),
     ],
     "tecnica": "Honestidade calibrada: prometer menos do que se entrega (\"faixas típicas, para confirmar\") preserva "
                "a confiança; a frustração nasce da distância entre promessa e resultado.",
     "efeito": "Lupa sobre a barra de argila, silte e areia e a tabela de faixas."},
    {"cena": "culturas", "titulo": "Culturas e correção", "falas": [
        F("Escolha uma cultura e veja a aptidão do solo e a correção recomendada, com a necessidade de calagem."),
        F("Trocar de cultura não gasta crédito."),
        F("Na aula, isso abre o debate sobre agropecuária, corretivos e conservação do solo.",
          aula="Agropecuária, corretivos e conservação do solo"),
     ],
     "tecnica": "Remoção de atrito (arquitetura de escolha, Thaler e Sunstein, 2008): responder \"isso gasta "
                "crédito?\" antes da pergunta aparecer tira um obstáculo do caminho.",
     "efeito": "Lupa com rolagem pela lista de culturas e seus selos de aptidão."},
    {"cena": "laudo", "titulo": "Laudo em PDF", "falas": [
        F("Um toque gera o laudo em PDF, na estrutura da ABNT, com tabelas do IBGE e a nomenclatura do SiBCS."),
        F("Resumo, sumário, métodos, mapas, índices, culturas e referências."),
        F("Para o estudante, é um modelo de relatório científico para "
          "escrever o seu.", aula="Modelo de relatório científico (ABNT)"),
     ],
     "tecnica": "Prova tangível: um documento formal materializa o valor do que foi feito, e a lista rápida dá a "
                "sensação de abundância sem exagero (todas as partes existem no laudo).",
     "efeito": "Cover flow pelas páginas reais do laudo de exemplo: capa, sumário, tabelas, índices, composição, "
               "aptidão e correção."},
    {"cena": "desktop", "titulo": "Navegador e lote", "falas": [
        F("No navegador, a versão Streamlit mostra o mapa dos biomas e valida lotes inteiros."),
        F("Acurácia com intervalo de confiança, kappa e matriz de confusão. Aqui, com seis amostras de teste."),
        F("A turma compara o aplicativo com a referência e mede o acerto, como numa pesquisa de verdade.",
          aula="Iniciação científica: medir o acerto"),
     ],
     "tecnica": "Prova verificável no lugar de depoimento, com transparência sobre a amostra (\"seis amostras de "
                "teste\"): quem assiste sabe o tamanho do exemplo.",
     "efeito": "Navegador em perspectiva com troca de telas e transição por foco: o desfoque marca a passagem de um "
               "assunto a outro."},
    {"cena": "aparelhos", "titulo": "Offline", "falas": [
        F("No Android, tudo funciona sem internet: no campo, na escola rural, longe do sinal."),
        F("O histórico fica no aparelho e sai em planilha e GeoJSON para o QGIS."),
        F("Inclusão de verdade: escola sem sinal também faz ciência.", aula="Inclusão: escola sem sinal faz ciência"),
     ],
     "tecnica": "Identificação e pertencimento: quem trabalha longe do sinal se vê incluído (\"escola rural\").",
     "efeito": "Rack focus entre dois aparelhos em profundidades diferentes: o foco muda de um para o outro e leva a "
               "atenção junto."},
    {"cena": "escola", "titulo": "Na sala de aula", "falas": [
        F("Agora, imagine a sua turma no pátio, cada estudante com uma amostra na mão."),
        F("O aplicativo atende habilidades da BNCC em Ciências Humanas, Ciências da Natureza e Matemática."),
        F("Na licenciatura em Geografia, integra pedologia, cartografia, estatística, educação ambiental e extensão."),
        F("Uma sequência possível em quatro aulas: coletar, comparar com a carta, mapear e debater a incerteza."),
     ],
     "tecnica": "Simulação mental (Escalas, 2004): imaginar-se usando aumenta a intenção de usar. A âncora em "
                "documentos oficiais (BNCC) reduz o esforço de adoção, e o plano em quatro aulas é uma intenção de "
                "implementação (Gollwitzer, 1999): quando, onde e como.",
     "efeito": "Selos da BNCC e da licenciatura e uma linha do tempo de quatro aulas que se desenha conforme a fala."},
    {"cena": "oferta", "titulo": "A oferta", "falas": [
        F("E agora, a promessa do começo."),
        F("O primeiro código libera 15 análises completas do solo.",
          "O primeiro código libera quinze análises completas do solo."),
        F("Cada uma com classe, estatística, mapa, composição, culturas e laudo."),
        F("Toque no botão Pedir chave no WhatsApp, digite o código e libere. Cada nova chave soma mais 15.",
          "Toque no botão Pedir chave no WhatsApp, digite o código e libere. Cada nova chave soma mais quinze."),
        F("E baixar o laudo ou exportar os dados não gasta crédito."),
     ],
     "tecnica": "Fechamento do ciclo aberto na abertura. Oferta concreta (um número) e passo a passo do que tocar: "
                "intenções de implementação (Gollwitzer, 1999) aumentam a chance de a pessoa agir.",
     "efeito": "Contador de 0 a 15 com impacto grave na trilha; ao lado, o celular mostra a tela real de créditos do "
               "app."},
    {"cena": "convite", "titulo": "Convite", "falas": [
        F("Hoje, fotografe um solo. Amanhã, compare com a carta. Na próxima aula, coloque a turma inteira no mapa."),
        F("É triagem: não substitui o laboratório, mas mostra onde coletar e o que confirmar."),
     ],
     "tecnica": "Pé na porta (Freedman e Fraser, 1966): um primeiro passo pequeno (uma foto hoje) prepara os maiores, "
                "e dizer quando fazer cada passo é uma intenção de implementação. A ressalva honesta vem logo depois: "
                "mensagem bilateral, que protege a confiança.",
     "efeito": "Três degraus (hoje, amanhã, na próxima aula) entram no ritmo da fala; a ressalva aparece num quadro "
               "com ícone de informação, sem pressa."},
    {"cena": "final", "titulo": "Assinatura", "falas": [
        F("Este é o GeoMaker Solo, do professor Marcelo Claro. O solo que você pisa tem nome. Descubra."),
     ],
     "tecnica": "Fecho curto, com autoria e uma ordem simples (\"descubra\"): o que vem por último é o mais lembrado "
                "(efeito de recência).",
     "efeito": "Cartão final com ícone, endereço e autoria; impacto grave e fade para o preto."},
]

FALAS = {c["cena"]: c["falas"] for c in CENAS}

# Termos que a voz lê melhor escritos como se falam (além dos do vídeo da banca).
PRONUNCIA = PRONUNCIA_VIDEO + [
    ("GeoJSON", "Geo Jêison"),
    ("Monte Carlo", "Mônte Cárlo"),
    ("Streamlit", "Strímlit"),
    ("PDF", "pê dê éfe"),
    ("ABNT", "á bê ene tê"),
    ("IBGE", "i bê gê é"),
    ("GPS", "gê pê ésse"),
    ("Android", "Ândroid"),
    ("WhatsApp", "Uótsap"),
    ("CTC", "cê tê cê"),
    ("pH", "pê agá"),
]

MINIMO = 3.0       # s: duração mínima de uma cena do MP4
EXTRA = {"final": 1.6}  # s a mais depois da fala (o cartão final escurece com calma)
INICIO = 0.3       # s entre o começo da cena e a primeira fala
PAUSA = 0.3        # s entre frases da mesma cena
CAUDA = 0.4        # s de respiro depois da última fala da cena


def pronuncia(texto):
    """Texto com siglas e termos técnicos escritos como devem ser falados pela voz sintética."""
    for termo, falado in sorted(PRONUNCIA, key=lambda p: -len(p[0])):
        texto = re.sub(r"(?<![\w-])" + re.escape(termo) + r"(?![\w-])", falado, texto)
    return texto


def sintetizar(voz_modelo, saida):
    """Gera um WAV por frase (Piper) e grava falas.json com o texto, a fala e a duração de cada uma."""
    # O Piper é opcional (só para regravar a voz) e mudou de nome: piper_tts nas versões novas, piper nas antigas.
    # pylint: disable=import-outside-toplevel
    try:
        from piper_tts import PiperVoice, SynthesisConfig
    except ImportError:
        from piper import PiperVoice, SynthesisConfig
    voz = PiperVoice.load(str(voz_modelo))
    # um pouco mais ágil que a voz da banca (1,04): ritmo de vitrine
    cfg = SynthesisConfig(length_scale=0.93, noise_scale=0.62, noise_w_scale=0.8, sentence_silence=0.2)
    saida.mkdir(parents=True, exist_ok=True)
    for velho in saida.glob("*.wav"):
        velho.unlink()
    info = {}
    for cena, frases in FALAS.items():
        info[cena] = []
        for i, f in enumerate(frases):
            arq = saida / f"{cena}_{i}.wav"
            falado = pronuncia(f["fala"] or f["texto"])
            with wave.open(str(arq), "wb") as w:
                voz.synthesize_wav(falado, w, syn_config=cfg)
            with wave.open(str(arq)) as w:
                seg = w.getnframes() / w.getframerate()
            info[cena].append({"arquivo": arq.name, "legenda": f["texto"], "fala": falado, "aula": f["aula"],
                               "seg": round(seg, 3)})
            print(f"{cena}_{i}: {seg:.2f} s", file=sys.stderr)
    (saida / "falas.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    total = sum(f["seg"] for fs in info.values() for f in fs)
    print(f"fala total: {total:.1f} s")
    return info


def conferir(saida):
    """Transcreve cada fala e compara com a legenda (como video/qa_voz.py)."""
    from faster_whisper import WhisperModel  # pylint: disable=import-outside-toplevel  # opcional: só para conferir
    m = WhisperModel("small", device="cpu", compute_type="int8")
    info = json.loads((saida / "falas.json").read_text(encoding="utf-8"))

    def norm(s):
        return re.sub(r"[^a-z0-9à-ú ]", "", s.lower())

    piores = []
    for fs in info.values():
        for f in fs:
            a = _ler(saida / f["arquivo"])
            a = resample_poly(a, 16000, SR).astype(np.float32)
            segs, _ = m.transcribe(a, language="pt", beam_size=5)
            txt = " ".join(s.text.strip() for s in segs)
            r = difflib.SequenceMatcher(None, norm(txt), norm(f["legenda"])).ratio()
            piores.append(r)
            print(f"{f['arquivo']:<18} {r:.2f}{'  <<<' if r < 0.9 else ''} | {txt}")
    return min(piores)


def tempos(info, cena):
    """Início e fim de cada frase, em segundos desde o começo da cena, com o selo "Na aula" de cada uma."""
    out, t = [], INICIO
    roteiro = FALAS.get(cena, [])
    for i, f in enumerate(info.get(cena, [])):
        aula = roteiro[i]["aula"] if i < len(roteiro) else f.get("aula")  # o selo segue o roteiro atual
        out.append({"ini": t, "fim": t + f["seg"], "aula": aula})
        t += f["seg"] + PAUSA
    return out


def duracao_cena(info, cena, minimo, extra=0.0):
    """Duração da cena no MP4: o tempo da fala (mais `extra`) ou o mínimo, o que for maior."""
    fs = info.get(cena, [])
    fala = INICIO + sum(f["seg"] for f in fs) + PAUSA * max(0, len(fs) - 1) + CAUDA
    return max(minimo, fala + extra)


# --------------------------------------------------------------- áudio ---
def _ler(arq):
    with wave.open(str(arq)) as w:
        sr = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768
    if sr != SR:
        g = np.gcd(SR, sr)
        a = resample_poly(a, SR // g, sr // g)
    return a


def _lp(x, f):
    return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)


def _hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def _env(n, ataque, solta):
    e = np.ones(n)
    a, r = min(n, int(ataque * SR)), min(n, int(solta * SR))
    if a:
        e[:a] = np.linspace(0, 1, a)
    if r:
        e[n - r:] *= np.linspace(1, 0, r)
    return e


def _faixas_ganho(n, trechos, rampa=1.0):
    """Curva de ganho 0..g a partir de trechos [(t0, t1, g)], com rampas suaves nas bordas."""
    g = np.zeros(n)
    for t0, t1, ganho in trechos:
        i0, i1 = max(0, int(t0 * SR)), min(n, int(t1 * SR))
        if i1 <= i0:
            continue
        g[i0:i1] = np.maximum(g[i0:i1], ganho * _env(i1 - i0, rampa, rampa))
    return g


def trilha(total, cortes, camadas=None, rng=None):
    """Trilha original em estéreo, em Lá menor a 100 bpm: pad quente, baixo, arpejo dedilhado e,
    se `camadas` pedir, pulso grave nas batidas e brilho uma oitava acima (crescendo da oferta).

    camadas: {"arpejo": [(t0, t1, ganho)], "pulso": [...], "brilho": [...]}; sem ela, arpejo o tempo todo.
    """
    rng = rng or np.random.default_rng(11)
    n = int(total * SR) + SR
    L, R = np.zeros(n), np.zeros(n)
    camadas = camadas or {"arpejo": [(0, total + 1, 1.0)]}
    g_arp = _faixas_ganho(n, camadas.get("arpejo", []))
    g_pul = _faixas_ganho(n, camadas.get("pulso", []))
    g_bri = _faixas_ganho(n, camadas.get("brilho", []))
    batida = 60 / 100
    acordes = [(57, 60, 64, 69), (53, 57, 60, 65), (48, 55, 60, 64), (55, 59, 62, 67)]  # Am F C G
    compasso = 4 * batida
    t, k = 0.0, 0
    while t < total:
        notas = acordes[k % 4]
        i0, m = int(t * SR), int(compasso * SR)
        tt = np.arange(m) / SR
        pad = sum(np.sin(2 * np.pi * _hz(x) * tt * (1 + d)) for x in notas for d in (-0.0025, 0.0025)) / 8
        pad = _lp(pad * _env(m, 0.6, 0.7) * 0.05, 1800)
        fim = min(n, i0 + m)
        L[i0:fim] += pad[:fim - i0]
        R[i0:fim] += pad[:fim - i0]
        bx = np.sin(2 * np.pi * _hz(notas[0] - 12) * tt) * _env(m, 0.02, 0.5) * 0.06
        L[i0:fim] += bx[:fim - i0]
        R[i0:fim] += bx[:fim - i0]
        for j in range(8):  # arpejo em colcheias, alternando os lados
            t0 = t + j * batida / 2
            if t0 >= total:
                break
            a0 = int(t0 * SR)
            mm = int(0.9 * SR)
            a1 = min(n, a0 + mm)
            tp = np.arange(mm) / SR
            for nota, base, ganho in ((notas[(j * 3) % 4] + 12, 0.028, g_arp[a0]),
                                      (notas[(j * 5 + 1) % 4] + 24, 0.012, g_bri[a0])):
                if ganho <= 0.001:
                    continue
                onda = np.sin(2 * np.pi * _hz(nota) * tp) + 0.35 * np.sin(4 * np.pi * _hz(nota) * tp)
                p = onda * np.exp(-tp / 0.32) * base * ganho
                lado = 0.3 if j % 2 else 0.7
                L[a0:a1] += p[:a1 - a0] * (1 - lado) * 2
                R[a0:a1] += p[:a1 - a0] * lado * 2
        for j in range(4):  # pulso grave em cada batida (quando pedido)
            t0 = t + j * batida
            a0 = int(t0 * SR)
            if t0 >= total or g_pul[a0] <= 0.001:
                continue
            mm = int(0.35 * SR)
            tp = np.arange(mm) / SR
            f = 52 + 38 * np.exp(-tp / 0.04)  # queda de afinação: "bumbo" macio
            p = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tp / 0.12) * 0.11 * g_pul[a0]
            a1 = min(n, a0 + mm)
            L[a0:a1] += p[:a1 - a0]
            R[a0:a1] += p[:a1 - a0]
        t += compasso
        k += 1
    # efeitos: "whoosh" nas trocas rápidas de cena e impacto grave nos momentos-chave
    for tc, tipo in cortes:
        if tipo == "whoosh":
            m = int(0.8 * SR)
            env = np.sin(np.linspace(0, np.pi, m)) ** 2
            w = _lp(rng.standard_normal(m) * env, 2500) * 0.09
            a0 = max(0, int((tc - 0.4) * SR))
            L[a0:a0 + m] += w[:len(L[a0:a0 + m])]
            R[a0:a0 + m] += w[:len(R[a0:a0 + m])] * 0.8
        elif tipo == "impacto":
            m = int(1.4 * SR)
            tp = np.arange(m) / SR
            imp = np.sin(2 * np.pi * 55 * tp) * np.exp(-tp / 0.35) * 0.16
            a0 = int(tc * SR)
            L[a0:a0 + m] += imp[:len(L[a0:a0 + m])]
            R[a0:a0 + m] += imp[:len(R[a0:a0 + m])]
    e = _env(n, 1.2, 2.2)  # entrada e saída suaves
    return L * e, R * e


def mixar(info, inicios, total, cortes, pasta, camadas=None):
    """Voz no centro sobre a trilha, que abaixa (ducking) enquanto a voz fala. Grava mix.wav."""
    n = int(total * SR) + SR
    voz = np.zeros(n)
    cues = []
    for cena, t0 in inicios.items():
        for f, tf in zip(info.get(cena, []), tempos(info, cena)):
            a = _ler(pasta / f["arquivo"])
            i0 = int((t0 + tf["ini"]) * SR)
            voz[i0:i0 + len(a)] += a[:n - i0]
            cues.append((t0 + tf["ini"], t0 + tf["fim"], f["legenda"]))
    L, R = trilha(total, cortes, camadas)
    # ducking: envelope da voz suavizado, a trilha cai ~9 dB enquanto há fala
    env = np.abs(voz)
    jan = int(0.25 * SR)
    env = np.convolve(env, np.ones(jan) / jan, mode="same")
    duck = 1 - 0.65 * np.clip(env / (env.max() * 0.15 + 1e-9), 0, 1)
    duck = np.convolve(duck, np.ones(jan) / jan, mode="same")
    voz = voz * 0.9
    mix = np.stack([voz + L * duck, voz + R * duck], axis=1)[: int(total * SR)]
    mix /= max(1e-9, np.abs(mix).max()) / 0.89
    arq = pasta / "mix.wav"
    # O pylint deduz Wave_read para wave.open(); no modo "wb" o objeto é um Wave_write.
    # pylint: disable=no-member
    with wave.open(str(arq), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((mix * 32767).astype("<i2").tobytes())
    return arq, cues


def legendas_srt(cues, arq):
    """SRT com no máximo duas linhas de 42 caracteres (mesmas regras do vídeo da banca)."""
    blocos = []
    for ini, fim, texto in cues:
        blocos += LG.cues_da_fala(ini, fim, texto)
    arq.write_text(LG.srt(blocos), encoding="utf-8")
    return arq


# ------------------------------------------------------ roteiro comentado ---
INTRO = """# Roteiro comentado do vídeo de demonstração

Este é o roteiro do vídeo narrado do GeoMaker Solo ([`demo.mp4`](demo.mp4), legendas em [`demo.srt`](demo.srt)).
Ele serve a dois públicos: a quem vai **usar** o app (professor, estudante, técnico de campo) e a quem quer
**entender como um vídeo persuasivo é construído** (por exemplo, estudantes de Psicologia).

Cada cena tem três camadas:

- **Narração**: o que a voz diz, frase por frase.
- **Técnica (comportamento)**: o princípio de Psicologia que a narração usa, com a referência, explicado de forma \
simples.
- **Efeito visual**: o que a imagem faz e por que isso ajuda a prestar atenção e a aprender.

## Como ler as técnicas (para quem estuda Psicologia)

Persuasão não é truque: é organizar a informação para que a atenção, a memória e a decisão trabalhem a favor
de quem assiste. Três fontes sustentam o roteiro:

1. **Economia comportamental** (Kahneman e Tversky; Thaler e Sunstein): como as pessoas pesam ganhos e
   perdas e como pequenos obstáculos mudam decisões.
2. **Psicologia social da influência** (Cialdini; Allen; Freedman e Fraser): autoridade, mensagem bilateral,
   pé na porta.
3. **Aprendizagem multimídia** (Mayer): palavra e imagem juntas, no mesmo momento, sinalizando o que importa,
   em partes pequenas.

Do mentalismo de palco, o vídeo usa três recursos de forma aberta e ética: o **comando embutido** ("olhe para o
chão"), a **pressuposição** ("na próxima aula, coloque a turma inteira no mapa": fala do uso como algo que já vai
acontecer) e a **direção do olhar**: o efeito visual leva o olho exatamente para onde a voz está falando.
Não há leitura fria, escassez inventada nem depoimento falso.

## O que faz a diferença

- **No app**: a incerteza aparece na tela (mil simulações, intervalo de confiança, sensibilidade), funciona sem
  internet, gera laudo em PDF na estrutura da ABNT e com tabelas do IBGE, valida lotes com métricas de pesquisa e
  liga cada função a um conteúdo do currículo.
- **No vídeo**: abrir um ciclo e fechá-lo de verdade, nomear o custo de não agir, mostrar (não só dizer) a incerteza
  com frequências naturais, uma vantagem pedagógica por função e terminar com um primeiro passo pequeno e concreto.
- **Na ética**: tudo o que a voz afirma pode ser conferido no app ou no laudo de exemplo; a ressalva "é triagem,
  não substitui o laboratório" fica no fim, onde é mais lembrada.

## Cenas
"""

REFERENCIAS = """
## Referências

- ALLEN, M. Meta-analysis comparing the persuasiveness of one-sided and two-sided messages. *Western Journal of Speech \
Communication*, v. 55, n. 4, p. 390-404, 1991.
- CIALDINI, R. B. *Influence: science and practice*. 4. ed. Boston: Allyn & Bacon, 2001.
- ESCALAS, J. E. Imagine yourself in the product: mental simulation, narrative transportation, and persuasion. \
*Journal of Advertising*, v. 33, n. 2, p. 37-48, 2004.
- FOGG, B. J. A behavior model for persuasive design. In: PERSUASIVE TECHNOLOGY CONFERENCE, 4., 2009, Claremont. \
*Proceedings*. New York: ACM, 2009.
- FREEDMAN, J. L.; FRASER, S. C. Compliance without pressure: the foot-in-the-door technique. *Journal of Personality \
and Social Psychology*, v. 4, n. 2, p. 195-202, 1966.
- GIGERENZER, G.; HOFFRAGE, U. How to improve Bayesian reasoning without instruction: frequency formats. \
*Psychological Review*, v. 102, n. 4, p. 684-704, 1995.
- GOLLWITZER, P. M. Implementation intentions: strong effects of simple plans. *American Psychologist*, v. 54, n. 7, \
p. 493-503, 1999.
- KAHNEMAN, D.; TVERSKY, A. Prospect theory: an analysis of decision under risk. *Econometrica*, v. 47, n. 2, p. \
263-291, 1979.
- LOEWENSTEIN, G. The psychology of curiosity: a review and reinterpretation. *Psychological Bulletin*, v. 116, n. 1, \
p. 75-98, 1994.
- MAYER, R. E. *Multimedia learning*. 2. ed. Cambridge: Cambridge University Press, 2009.
- ROGERS, T. B.; KUIPER, N. A.; KIRKER, W. S. Self-reference and the encoding of personal information. *Journal of \
Personality and Social Psychology*, v. 35, n. 9, p. 677-688, 1977.
- SCHULTZ, W.; DAYAN, P.; MONTAGUE, P. R. A neural substrate of prediction and reward. *Science*, v. 275, n. 5306, p. \
1593-1599, 1997.
- THALER, R. H.; SUNSTEIN, C. R. *Nudge: improving decisions about health, wealth, and happiness*. New Haven: Yale \
University Press, 2008.
- ZEIGARNIK, B. Das Behalten erledigter und unerledigter Handlungen. *Psychologische Forschung*, v. 9, p. 1-85, 1927.
"""


def roteiro_md(info=None):
    """Roteiro comentado em Markdown; com `info` (falas.json), cada cena traz o instante em que começa."""
    partes, t = [INTRO], 0.0
    for i, c in enumerate(CENAS, 1):
        quando = ""
        if info is not None:
            m, s = divmod(int(t), 60)
            quando = f" · {m}:{s:02d}"
            t += duracao_cena(info, c["cena"], MINIMO, EXTRA.get(c["cena"], 0.0))
        partes.append(f"\n### {i}. {c['titulo']}{quando}\n")
        partes.append("**Narração**\n")
        for f in c["falas"]:
            selo = f" *(selo na tela: Na aula · {f['aula']})*" if f["aula"] else ""
            partes.append(f"> {f['texto']}{selo}\n>")
        partes[-1] = partes[-1].rstrip(">").rstrip()
        partes.append(f"\n**Técnica (comportamento).** {c['tecnica']}\n")
        partes.append(f"**Efeito visual.** {c['efeito']}\n")
    partes.append(REFERENCIAS)
    return "\n".join(partes)


def main():
    """Sintetiza as falas, confere a pronúncia e/ou grava o roteiro comentado, conforme as opções."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--voz", type=pathlib.Path, help="modelo Piper pt_BR-faber-medium.onnx (com o .json ao lado)")
    ap.add_argument("--saida", type=pathlib.Path, help="pasta das falas (wav + falas.json)")
    ap.add_argument("--conferir", action="store_true", help="transcreve as falas e compara com o texto")
    ap.add_argument("--roteiro", type=pathlib.Path, help="grava o roteiro comentado em Markdown")
    a = ap.parse_args()
    if a.voz:
        sintetizar(a.voz, a.saida)
    if a.conferir:
        print(f"pior semelhança: {conferir(a.saida):.2f}")
    if a.roteiro:
        info = None
        if a.saida and (a.saida / "falas.json").exists():
            info = json.loads((a.saida / "falas.json").read_text(encoding="utf-8"))
        a.roteiro.write_text(roteiro_md(info), encoding="utf-8")
        print(f"roteiro comentado: {a.roteiro}")


if __name__ == "__main__":
    main()
