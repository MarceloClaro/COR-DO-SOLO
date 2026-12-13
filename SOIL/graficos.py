"""Gráficos compartilhados pelos modos do app Streamlit (funcionam sem internet)."""
import plotly.graph_objects as go

from geomaker_solo.dados import BIOMAS

CORES_BIOMA = {"Amazônia": "#2e7d32", "Cerrado": "#d4a017", "Caatinga": "#c2703d",
               "Mata Atlântica": "#0e7490", "Pampa": "#9e9d24", "Pantanal": "#5c6bc0"}


def mapa_biomas(altura=560):
    """Mapa do Brasil com os biomas do IBGE desenhados a partir dos polígonos locais."""
    fig = go.Figure()
    for nome, poligonos in BIOMAS.items():
        xs, ys = [], []
        for pol in poligonos:
            xs += [p[0] for p in pol[0]] + [None]
            ys += [p[1] for p in pol[0]] + [None]
        cor = CORES_BIOMA.get(nome, "#888")
        fig.add_trace(go.Scatter(x=xs, y=ys, fill="toself", mode="lines", name=nome, line={"width": 0.6, "color": cor},
                                 fillcolor=cor, opacity=0.5, hoverinfo="name"))
    fig.update_layout(height=altura, margin={"l": 0, "r": 0, "t": 10, "b": 0},
                      xaxis={"title": "Longitude", "range": [-75, -33]},
                      yaxis={"title": "Latitude", "range": [-35, 6], "scaleanchor": "x", "scaleratio": 1})
    return fig
