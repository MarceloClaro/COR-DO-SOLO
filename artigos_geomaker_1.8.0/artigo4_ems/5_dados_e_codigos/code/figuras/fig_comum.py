"""Estilo comum das figuras dos quatro artigos: fundo branco, tinta neutra, paleta validada, 300 dpi."""
from caminhos import RAIZ_ARTIGO  # noqa: E402
import json
import sys
from pathlib import Path

import matplotlib  # noqa: E402

matplotlib.use('Agg')
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import font_manager as fm  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402
from matplotlib.patches import PathPatch  # noqa: E402
from matplotlib.path import Path as MPath  # noqa: E402

BASE = Path(RAIZ_ARTIGO)
AN = BASE / 'analises'
TINTA, TINTA2, GRADE, EIXO = '#191919', '#5c5c5c', '#e6e6e6', '#b5b5b5'
AZUL, LARANJA, AQUA, AMARELO, ROSA, VERDE, VIOLETA, VERMELHO = ('#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17',
                                                             '#6a4ce2', '#ec4647')
CINZA = '#a9a9a9'
DIV = LinearSegmentedColormap.from_list('div', ['#0f4a96', '#257de0', '#84b9f3', '#efefef', '#f59a9a', '#ec4647', '#a81c1d'])
SEQ = LinearSegmentedColormap.from_list('seq', ['#eef6ff', '#cce3fd', '#84b9f3', '#338ced', '#1b64be', '#0e3d7e'])


def estilo(fonte='Carlito', tam=9.5):
    for f in fm.findSystemFonts():
        if any(n in f for n in ('Carlito', 'Liberation', 'Inter')):
            try:
                fm.fontManager.addfont(f)
            except RuntimeError:
                pass
    plt.rcParams.update({
        'font.family': fonte, 'font.size': tam, 'axes.titlesize': tam + 0.5, 'axes.labelsize': tam, 'xtick.labelsize': tam - 0.7,
        'ytick.labelsize': tam - 0.7, 'legend.fontsize': tam - 0.5, 'axes.edgecolor': EIXO, 'axes.linewidth': 0.7, 'axes.labelcolor': TINTA,
        'text.color': TINTA, 'xtick.color': TINTA2, 'ytick.color': TINTA2, 'xtick.major.size': 0, 'ytick.major.size': 0,
        'axes.spines.top': False, 'axes.spines.right': False, 'axes.grid': False, 'grid.color': GRADE, 'grid.linewidth': 0.6,
        'legend.frameon': False, 'lines.linewidth': 1.8, 'lines.solid_capstyle': 'round', 'lines.solid_joinstyle': 'round',
        'figure.facecolor': 'white', 'axes.facecolor': 'white', 'savefig.facecolor': 'white', 'axes.titleweight': 'bold',
        'axes.titlelocation': 'left', 'mathtext.fontset': 'custom', 'mathtext.rm': fonte, 'mathtext.it': fonte + ':italic',
        'mathtext.bf': fonte + ':bold', 'pdf.fonttype': 42, 'axes.axisbelow': True})


def cm(x):
    return x / 2.54


def painel(ax, letra, titulo=''):
    ax.set_title(f'({letra}) {titulo}' if titulo else f'({letra})', loc='left', pad=6)


def grade(ax, eixo='y'):
    ax.grid(True, axis=eixo)
    for s in ('left',) if eixo == 'y' else ('bottom',):
        ax.spines[s].set_visible(False)


def brasil(ax, cor='#8c8c8c', lw=0.45, fundo='#fafafa'):
    """Contorno dos estados (IBGE, malha municipal, qualidade mínima)."""
    for f in json.load(open(AN / 'mapa' / 'ufs.json', encoding='utf-8'))['features']:
        g = f['geometry']
        for pol in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']):
            v, c = [], []
            for anel in pol:
                v += anel
                c += [MPath.MOVETO] + [MPath.LINETO] * (len(anel) - 2) + [MPath.CLOSEPOLY]
            ax.add_patch(PathPatch(MPath(v, c), fc=fundo, ec=cor, lw=lw, zorder=1))
    ax.set_xlim(-74.5, -34)
    ax.set_ylim(-34.2, 5.8)
    ax.set_aspect(1.03)
    ax.axis('off')


def escala_norte(ax, x=-72.5, y=-31.5, km=500, texto='500 km', norte='N'):
    g = km / 111.32 / 0.93
    ax.plot([x, x + g], [y, y], color=TINTA2, lw=1.4, solid_capstyle='butt', zorder=5)
    ax.text(x + g / 2, y - 1.6, texto, ha='center', va='top', fontsize=7.5, color=TINTA2)
    ax.annotate(norte, xy=(-71, -25.2), xytext=(-71, -28.6), ha='center', va='center', fontsize=8, color=TINTA2,
                arrowprops={'arrowstyle': '-|>', 'color': TINTA2, 'lw': 1})


def grava(fig, destino, dpi=300, formatos=('png',)):
    destino = Path(destino)
    destino.parent.mkdir(parents=True, exist_ok=True)
    for f in formatos:
        extra = {'pil_kwargs': {'compression': 'tiff_lzw'}} if f == 'tif' else {'pil_kwargs': {'quality': 95}} if f == 'jpg' else {}
        fig.savefig(destino.with_suffix('.' + f), dpi=dpi, bbox_inches='tight', pad_inches=0.05, metadata={} if f == 'png' else None, **extra)
    plt.close(fig)
    print('figura', destino.name, *formatos)
