"""GeoMaker Solo – triagem de solos por imagem segundo critérios do SiBCS (Embrapa)."""
from .biomas import detectar_bioma
from .dados import AUTOR, CLASSES, CULTURAS
from .laudo import gerar_laudo
from .motor import VERSAO_MOTOR, analisar_pixels
from .recomendacoes import recomendar

__all__ = ["AUTOR", "CLASSES", "CULTURAS", "VERSAO_MOTOR", "analisar_pixels",
           "detectar_bioma", "gerar_laudo", "recomendar"]
