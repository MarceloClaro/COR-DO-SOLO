"""Ponto de entrada do Streamlit: abre o GeoMaker Solo (projeto completo na pasta SOIL/).

    streamlit run app.py
"""
import pathlib
import runpy
import sys

PASTA = pathlib.Path(__file__).resolve().parent / "SOIL"
if str(PASTA) not in sys.path:
    sys.path.insert(0, str(PASTA))
runpy.run_path(str(PASTA / "app_streamlit.py"), run_name="__main__")
