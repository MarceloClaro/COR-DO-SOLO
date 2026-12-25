"""Modelos TensorFlow opcionais, treinados com fotos rotuladas (treinar_modelo.py).

* modelo/mlp_geomaker.json  – rede pequena sobre características de cor e textura.
  Roda no app Streamlit (numpy) e no APK (TensorFlow.js), sem internet.
* modelo/geomaker_solo.keras – MobileNetV2 ajustada (só no app Streamlit, exige TensorFlow).

Sem modelo treinado com fotos, a classificação usa os perfis medidos (cor, lugar e respostas de campo) e o
modelo de árvores que acompanha o app (arvores.py), treinado nesses perfis.
"""
import functools
import importlib.util
import json

import numpy as np

from .caracteristicas import extrair_caracteristicas, prever_mlp
from .dados import RAIZ

PASTA_MODELO = RAIZ / "modelo"
ARQ_MLP = PASTA_MODELO / "mlp_geomaker.json"
ARQ_CNN = PASTA_MODELO / "geomaker_solo.keras"
ARQ_CLASSES_CNN = PASTA_MODELO / "classes.json"


def tensorflow_instalado():
    """Verifica se o TensorFlow está instalado sem importá-lo (a importação é lenta)."""
    return importlib.util.find_spec("tensorflow") is not None


@functools.lru_cache(maxsize=1)
def _mlp():
    return json.loads(ARQ_MLP.read_text(encoding="utf-8")) if ARQ_MLP.exists() else None


@functools.lru_cache(maxsize=1)
def _cnn():
    if not (ARQ_CNN.exists() and ARQ_CLASSES_CNN.exists() and tensorflow_instalado()):
        return None
    import tensorflow as tf  # pylint: disable=import-outside-toplevel  # opcional e pesado: só com um modelo CNN
    classes = json.loads(ARQ_CLASSES_CNN.read_text(encoding="utf-8"))["classes"]
    return tf.keras.models.load_model(ARQ_CNN), classes


def modelos_disponiveis():
    """Diz o que há para usar: modelo MLP, modelo CNN e TensorFlow instalado."""
    return {"mlp": _mlp() is not None, "cnn": ARQ_CNN.exists(), "tensorflow": tensorflow_instalado()}


def info_mlp():
    """Classes, métricas, data e número de amostras do modelo MLP treinado (None se não houver)."""
    m = _mlp()
    return None if m is None else {k: m.get(k) for k in ("classes", "metricas", "treinado_em", "n_amostras")}


def probabilidades(rgb, imagem_pil=None, area=0.7, ref_branco=None, umidade="seco", usar_cnn=True):
    """Probabilidades por classe dos modelos treinados (média se houver os dois), ou None."""
    saidas = []
    m = _mlp()
    if m is not None:
        x = extrair_caracteristicas(rgb, area, ref_branco, umidade)
        saidas.append(prever_mlp(m, x))
    c = _cnn() if usar_cnn and imagem_pil is not None else None
    if c is not None:
        modelo, classes = c
        x = np.asarray(imagem_pil.convert("RGB").resize((224, 224)), dtype=np.float32)[None]
        p = modelo.predict(x, verbose=0)[0]
        saidas.append({k: float(v) for k, v in zip(classes, p)})
    if not saidas:
        return None
    chaves = set().union(*saidas)
    return {k: sum(s.get(k, 0.0) for s in saidas) / len(saidas) for k in chaves}
