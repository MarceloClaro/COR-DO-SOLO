"""Figuras do artigo 2 (RBEG). Saem de a2_resultados.json, a2_erro_observacao.json e a2_extra.json. Uso: python3 fig_a2.py [1 2 3 4]"""
from caminhos import FIGURAS  # noqa: E402
import json
import sys

import numpy as np

sys.path.insert(0, FIGURAS)
from fig_comum import AN, AZUL, BASE, EIXO, GRADE, LARANJA, SEQ, TINTA, TINTA2, cm, estilo, grade, grava, plt  # noqa: E402

estilo('Liberation Sans', 9)
R = json.load(open(AN / 'a2_resultados.json', encoding='utf-8'))
ERRO = json.load(open(AN / 'a2_erro_observacao.json', encoding='utf-8'))
X = json.load(open(AN / 'a2_extra.json', encoding='utf-8'))
SAI = BASE / 'figuras' / 'a2'
NOME = {'gradiente': 'Gradiente textural', 'cerosidade': 'Cerosidade', 'drenagem': 'Drenagem', 'estrutura': 'Estrutura', 'textura': 'Textura', 'profundidade': 'Profundidade', 'relevo': 'Relevo'}
v = lambda x, c=1: f'{x:.{c}f}'.replace('.', ',').replace('-', '−')
FORM = ('png', 'jpg', 'tif')


def equilibrio(tipo, obs):
    """Taxa de erro em que o ganho da observação chega a zero (interpolação linear); None se passa da maior taxa testada."""
    p = sorted((z['taxa'], z['ganho']) for z in ERRO if z['tipo'] == tipo and z['observacao'] == obs)
    for (a, ga), (b, gb) in zip(p, p[1:]):
        if ga > 0 >= gb:
            return 100 * (a + (b - a) * ga / (ga - gb))
    return None


def fig1():
    """Valor de Shapley de cada observação, com o valor sozinha e por último."""
    s = R['medidas']['ordem']['shapley']
    ks = sorted(s, key=lambda k: s[k]['valor'])
    fig, ax = plt.subplots(figsize=(cm(15.5), cm(7.6)))
    y = np.arange(len(ks))
    val = [s[k]['valor'] for k in ks]
    ax.barh(y, val, height=0.5, color=AZUL, zorder=2, label='Contribuição média (valor de Shapley)')
    for yy, k in zip(y, ks):
        a, b = s[k]['ic']
        ax.plot([a, b], [yy, yy], color=TINTA, lw=1.1, zorder=4, solid_capstyle='butt')
        ax.plot(s[k]['sozinha'], yy + 0.0, 'o', ms=5.6, mfc='white', mec=LARANJA, mew=1.5, zorder=5)
        ax.plot(s[k]['por_ultimo'], yy, 'D', ms=4.6, mfc=LARANJA, mec='white', mew=0.7, zorder=5)
    ax.set_yticks(y, [NOME[k] for k in ks], color=TINTA)
    ax.set_xlim(0, 7.4)
    ax.set_xlabel('Aumento na porcentagem de ordens certas (pontos percentuais)')
    grade(ax, 'x')
    from matplotlib.lines import Line2D
    ax.legend(handles=[plt.Rectangle((0, 0), 1, 1, color=AZUL), Line2D([], [], color=TINTA, lw=1.1), Line2D([], [], ls='', marker='o', ms=5.6, mfc='white', mec=LARANJA, mew=1.5),
                       Line2D([], [], ls='', marker='D', ms=4.6, mfc=LARANJA, mec='white')],
              labels=['Contribuição média (valor de Shapley)', 'Intervalo de confiança de 95%', 'Usada sozinha', 'Acrescentada por último'], loc='lower right', bbox_to_anchor=(1.01, 0.0), handlelength=1.4, fontsize=8.2)
    grava(fig, SAI / 'figura1_contribuicao', formatos=FORM)


def fig2():
    """Melhor sequência de observações: acerto acumulado."""
    m = R['medidas']['ordem']
    seq = m['sequencia']
    x = np.arange(len(seq) + 1)
    y = [m['vazio']] + [p['valor'] for p in seq]
    lo = [m['ic_vazio'][0]] + [p['ic'][0] for p in seq]
    hi = [m['ic_vazio'][1]] + [p['ic'][1] for p in seq]
    fig, ax = plt.subplots(figsize=(cm(15.5), cm(7.4)))
    ax.fill_between(x, lo, hi, color=AZUL, alpha=0.13, lw=0)
    ax.plot(x, y, color=AZUL, marker='o', ms=6, mec='white', mew=1.2, zorder=4)
    for i, yy in enumerate(y):
        ax.text(i - (0.18 if i == 0 else 0), yy + 1.3, v(yy) + '%', ha='center', va='bottom', fontsize=8.6, color=TINTA)
        if i:
            ax.text(i, 35.6, f"{v(X['parte_do_ganho'][i - 1], 0)}%", ha='center', fontsize=8.4, color=TINTA2)
    ax.text(0, 35.6, 'parte do ganho:', ha='center', fontsize=7.8, color=TINTA2)
    ax.axhline(X['mais_comum']['pct'], color=EIXO, lw=1, ls=(0, (4, 3)))
    ax.text(7.35, X['mais_comum']['pct'] + 0.7, f"dizer sempre “Latossolo”: {v(X['mais_comum']['pct'])}%", ha='right', fontsize=8.2, color=TINTA2)
    rot = ['só cor\ne lugar'] + ['+ ' + NOME[p['observacao']].lower().replace(' textural', '\ntextural') for p in seq]
    ax.set_xticks(x, rot, color=TINTA, fontsize=7.4)
    ax.set_xlabel('Observação acrescentada a cada passo', labelpad=5)
    ax.set_xlim(-0.55, 7.4)
    ax.set_ylim(25, 70)
    ax.set_yticks([30, 40, 50, 60, 70])
    ax.set_ylabel('Ordens de solo certas (%)')
    grade(ax)
    grava(fig, SAI / 'figura2_sequencia', formatos=FORM)


def fig3():
    """Qual observação ajuda a reconhecer cada ordem."""
    cols = ['gradiente', 'cerosidade', 'drenagem', 'estrutura', 'textura', 'profundidade', 'relevo']
    lin = [o for o, z in R['ordens'].items() if z['n'] >= 47 and o != 'outras']
    M = np.array([[R['ordens'][o]['shapley'][c] for c in cols] for o in lin])
    fig, ax = plt.subplots(figsize=(cm(16), cm(10.2)))
    ax.imshow(np.clip(M, 0, 26), cmap=SEQ, vmin=0, vmax=26, aspect='auto')
    for i in range(len(lin)):
        for j in range(len(cols)):
            x = M[i, j]
            forte = x == M[i].max()
            ax.text(j, i, v(x), ha='center', va='center', fontsize=8.6 if forte else 8, fontweight='bold' if forte else 'normal', color='white' if x > 13 else (TINTA if x > 0.5 else '#8a8a8a'))
    for i in range(len(lin) + 1):
        ax.axhline(i - 0.5, color='white', lw=1.6)
    for j in range(len(cols) + 1):
        ax.axvline(j - 0.5, color='white', lw=1.6)
    ax.set_xticks(range(len(cols)), [NOME[c].replace(' textural', '\ntextural') for c in cols], color=TINTA, fontsize=8.4)
    ax.xaxis.tick_top()
    ax.set_yticks(range(len(lin)), [f"{o} ({R['ordens'][o]['n']})" for o in lin], color=TINTA, fontsize=8.6)
    t = ax.secondary_yaxis('right')
    t.set_yticks(range(len(lin)), [f"{v(R['ordens'][o]['vazio'], 0)}% → {v(R['ordens'][o]['tudo'], 0)}%" for o in lin], fontsize=8.2, color=TINTA2)
    t.tick_params(length=0)
    for s in ax.spines.values():
        s.set_visible(False)
    for s in t.spines.values():
        s.set_visible(False)
    ax.text(len(cols) - 0.42, -0.72, 'acerto', fontsize=8, color=TINTA2, ha='left')
    grava(fig, SAI / 'figura3_ordens', formatos=FORM)


def fig4():
    """Quando o observador erra."""
    fig, (a, b) = plt.subplots(1, 2, figsize=(cm(16.2), cm(7.8)), gridspec_kw={'wspace': 0.62, 'width_ratios': [1, 1.12]})
    p = sorted((z['taxa'], z['ordem'], *z['ic_ordem']) for z in ERRO if z['tipo'] == 'todas')
    x = [100 * z[0] for z in p]
    a.fill_between(x, [z[2] for z in p], [z[3] for z in p], color=AZUL, alpha=0.13, lw=0)
    a.plot(x, [z[1] for z in p], color=AZUL, marker='o', ms=5.4, mec='white', mew=1.1, zorder=4)
    base = R['medidas']['ordem']['vazio']
    a.axhline(base, color=TINTA2, lw=1.1, ls=(0, (4, 3)))
    a.text(0, base - 1.0, f'só cor e lugar: {v(base)}%', fontsize=8, color=TINTA2, va='top')
    for i in (0, 2, 5):
        a.text(x[i] + 1.5, p[i][1] + 0.9, v(p[i][1]) + '%', fontsize=8.4)
    a.set_xticks([0, 20, 40, 60])
    a.set_ylim(33, 68)
    a.set_xlabel('Respostas erradas (%)')
    a.set_ylabel('Ordens de solo certas (%)')
    a.set_title('(a)', loc='left')
    grade(a)
    ks = ['profundidade', 'drenagem', 'relevo', 'estrutura', 'textura', 'cerosidade', 'gradiente']
    for i, k in enumerate(ks):
        so, co = equilibrio('sozinha', k), equilibrio('com_as_outras', k)
        so_, co_ = so or 62, co or 62
        if so and co:
            b.plot([co_, so_], [i, i], color=EIXO, lw=2, zorder=2, solid_capstyle='butt')
        if co:
            b.plot(co_, i, 'D', ms=5.4, mfc=LARANJA, mec='white', mew=0.8, zorder=4)
        if so:
            b.plot(so_, i, 'o', ms=6.4, mfc=AZUL, mec='white', mew=0.9, zorder=4)
        if so and co:
            junto = abs(so_ - co_) < 5
            b.text(co_ - 2, i, v(co_, 0), ha='right', va='center', fontsize=8.2)
            b.text(so_ + 2, i, v(so_, 0), ha='left', va='center', fontsize=8.2)
        else:
            b.annotate('', xy=(66, i), xytext=(58, i), arrowprops={'arrowstyle': '-|>', 'color': TINTA2, 'lw': 1.2})
            b.text(56.5, i, 'mais de 60', ha='right', va='center', fontsize=8.2)
    b.set_yticks(range(len(ks)), [NOME[k].replace(' textural', '\ntextural') for k in ks], color=TINTA)
    b.set_xlim(0, 68)
    b.set_xticks([0, 20, 40, 60])
    b.set_ylim(-0.6, len(ks) - 0.15)
    b.set_xlabel('Erro a partir do qual a resposta\ndeixa de ajudar (%)')
    b.set_title('(b)', loc='left')
    grade(b, 'x')
    from matplotlib.lines import Line2D
    b.legend(handles=[Line2D([], [], ls='', marker='o', ms=6.4, mfc=AZUL, mec='white'), Line2D([], [], ls='', marker='D', ms=5.4, mfc=LARANJA, mec='white')], labels=['sozinha', 'com as outras seis'],
             loc='lower left', bbox_to_anchor=(0.08, 0.985), ncol=2, handletextpad=0.1, columnspacing=1.0, fontsize=8)
    grava(fig, SAI / 'figura4_erro', formatos=FORM)


if __name__ == '__main__':
    print({t: {k: equilibrio(t, k) and round(equilibrio(t, k), 1) for k in NOME} for t in ('sozinha', 'com_as_outras')})
    for f in sys.argv[1:] or '1234':
        globals()[f'fig{f}']()
