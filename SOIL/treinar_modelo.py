"""Treina o modelo TensorFlow do GeoMaker Solo com fotos de solos já classificados.

Organize as fotos em uma pasta por classe, usando os códigos do SiBCS do app
(LV, LVA, LA, PV, PVA, PA, NV, RQ, RL, CX, TC, FF, GX, SX, VX, M, E, O):

    dataset/
      LV/  foto1.jpg  foto2_umido.jpg ...
      RQ/  ...

O estado da amostra vem do nome do arquivo ("umido" no nome = amostra úmida;
caso contrário, seca) ou de um dataset/metadados.csv com colunas arquivo,umidade.
Use fotos de perfis/amostras com classificação confirmada (descrição de campo
e análise de laboratório); quanto mais fotos e locais diferentes, melhor.

    python treinar_modelo.py --dados dataset              # rede MLP (vai para o app e o APK)
    python treinar_modelo.py --dados dataset --tipo cnn   # MobileNetV2 (só app Streamlit)

Depois rode ferramentas/sincronizar_web.py e gere o APK de novo
(ferramentas/construir_apk.sh) para levar o modelo ao celular.
"""
import argparse
import csv
import json
import pathlib
import sys
from datetime import datetime

import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(RAIZ))

from geomaker_solo.caracteristicas import (  # noqa: E402  # pylint: disable=wrong-import-position
    NOMES, extrair_caracteristicas, prever_mlp)
from geomaker_solo.dados import CLASSES  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo.imagem import abrir_imagem, reduzir  # noqa: E402  # pylint: disable=wrong-import-position

EXTENSOES = {".jpg", ".jpeg", ".png", ".webp"}


def listar(pasta):
    """Fotos da pasta (uma subpasta por classe) como (arquivo, classe, "umido" ou "seco")."""
    pasta = pathlib.Path(pasta)
    meta = {}
    arq_meta = pasta / "metadados.csv"
    if arq_meta.exists():
        with arq_meta.open(encoding="utf-8") as f:
            for linha in csv.DictReader(f):
                meta[linha["arquivo"]] = linha.get("umidade", "seco").strip().lower()
    itens = []
    for sub in sorted(p for p in pasta.iterdir() if p.is_dir()):
        if sub.name not in CLASSES:
            print(f"Aviso: pasta '{sub.name}' ignorada (não é um código de classe do app)")
            continue
        for arq in sorted(sub.iterdir()):
            if arq.suffix.lower() in EXTENSOES:
                umidade = meta.get(arq.name) or ("umido" if "umid" in arq.stem.lower() else "seco")
                itens.append((arq, sub.name, "umido" if umidade.startswith("umid") else "seco"))
    return itens


def dividir(rotulos, frac_val, semente):
    """Separação estratificada treino/validação."""
    rng = np.random.default_rng(semente)
    treino, val = [], []
    for c in sorted(set(rotulos)):
        idx = [i for i, r in enumerate(rotulos) if r == c]
        rng.shuffle(idx)
        n_val = max(1, int(round(len(idx) * frac_val))) if len(idx) >= 3 else 0
        val += idx[:n_val]
        treino += idx[n_val:]
    return np.array(sorted(treino)), np.array(sorted(val))


def matriz_confusao(y, p, n):
    """Matriz de confusão n x n: linha = classe real, coluna = classe prevista."""
    m = np.zeros((n, n), dtype=int)
    for a, b in zip(y, p):
        m[a, b] += 1
    return m


def treinar_mlp(itens, classes, args, tf):
    """Treina a rede MLP com as características de cor e devolve a rede exportada (JSON) com as métricas."""
    X, y = [], []
    for arq, rotulo, umidade in itens:
        try:
            X.append(extrair_caracteristicas(reduzir(abrir_imagem(arq)), args.area, None, umidade))
            y.append(classes.index(rotulo))
        except ValueError:
            print(f"Aviso: {arq} ignorada (pouco solo visível)")
    X, y = np.array(X), np.array(y)
    tr, va = dividir(list(y), args.validacao, args.semente)
    media = X[tr].mean(axis=0)
    desvio = X[tr].std(axis=0) + 1e-6
    Z = (X - media) / desvio

    tf.keras.utils.set_random_seed(args.semente)
    modelo = tf.keras.Sequential([
        tf.keras.layers.Input(shape=(X.shape[1],)),
        tf.keras.layers.Dense(32, activation="relu"),
        tf.keras.layers.Dropout(0.2),
        tf.keras.layers.Dense(16, activation="relu"),
        tf.keras.layers.Dense(len(classes), activation="softmax"),
    ])
    modelo.compile(optimizer=tf.keras.optimizers.Adam(1e-3),
                   loss="sparse_categorical_crossentropy", metrics=["accuracy"])
    contagem = np.bincount(y[tr], minlength=len(classes))
    pesos = {i: len(tr) / (len(classes) * max(c, 1)) for i, c in enumerate(contagem)}
    validacao = (Z[va], y[va]) if len(va) else None
    parar = tf.keras.callbacks.EarlyStopping(monitor="val_loss" if validacao else "loss",
                                             patience=30, restore_best_weights=True)
    modelo.fit(Z[tr], y[tr], validation_data=validacao, epochs=args.epocas, batch_size=16,
               class_weight=pesos, callbacks=[parar], verbose=0)

    camadas = [{"pesos": c.get_weights()[0].tolist(), "vies": c.get_weights()[1].tolist(),
                "ativacao": c.get_config()["activation"]}
               for c in modelo.layers if isinstance(c, tf.keras.layers.Dense)]
    exportado = {"tipo": "mlp", "versao": 1, "classes": classes, "caracteristicas": NOMES,
                 "media": media.tolist(), "desvio": desvio.tolist(), "camadas": camadas,
                 "treinado_em": datetime.now().isoformat(timespec="seconds"),
                 "n_amostras": int(len(y)), "area": args.area}

    # Confere se a rede exportada dá o mesmo resultado que o TensorFlow
    p_tf = modelo.predict(Z, verbose=0)
    p_json = np.array([[prever_mlp(exportado, x)[c] for c in classes] for x in X])
    assert np.abs(p_tf - p_json).max() < 1e-4, "exportação diverge do TensorFlow"

    if len(va):
        pred = p_tf[va].argmax(axis=1)
        exportado["metricas"] = {"acuracia_validacao": float((pred == y[va]).mean()),
                                 "n_validacao": int(len(va)),
                                 "matriz_confusao": matriz_confusao(y[va], pred, len(classes)).tolist()}
    else:
        exportado["metricas"] = {"acuracia_validacao": None, "n_validacao": 0}
    return exportado


def treinar_cnn(itens, classes, args, tf):
    """Ajusta a MobileNetV2 (base congelada, só a camada final) e devolve o modelo Keras e as métricas."""
    caminhos = [str(a) for a, _, _ in itens]
    y = np.array([classes.index(r) for _, r, _ in itens])
    tr, va = dividir(list(y), args.validacao, args.semente)

    def carregar(caminho, rotulo):
        img = tf.io.decode_image(tf.io.read_file(caminho), channels=3, expand_animations=False)
        return tf.image.resize(tf.cast(img, tf.float32), (224, 224)), rotulo

    def aumentar(img, rotulo):  # só transformações geométricas: a cor não pode mudar
        img = tf.image.random_flip_left_right(img)
        img = tf.image.random_flip_up_down(img)
        img = tf.image.rot90(img, tf.random.uniform([], 0, 4, dtype=tf.int32))
        return img, rotulo

    def lote(idx, treino):
        ds = tf.data.Dataset.from_tensor_slices(([caminhos[i] for i in idx], y[idx])).map(carregar)
        if treino:
            ds = ds.shuffle(len(idx), seed=args.semente).map(aumentar)
        return ds.batch(16).prefetch(2)

    base = tf.keras.applications.MobileNetV2(include_top=False, weights="imagenet",
                                             input_shape=(224, 224, 3), pooling="avg")
    base.trainable = False
    entrada = tf.keras.Input((224, 224, 3))
    x = tf.keras.layers.Rescaling(1 / 127.5, offset=-1)(entrada)
    x = base(x, training=False)
    x = tf.keras.layers.Dropout(0.3)(x)
    saida = tf.keras.layers.Dense(len(classes), activation="softmax")(x)
    modelo = tf.keras.Model(entrada, saida)
    modelo.compile(optimizer=tf.keras.optimizers.Adam(1e-3),
                   loss="sparse_categorical_crossentropy", metrics=["accuracy"])
    val = lote(va, False) if len(va) else None
    modelo.fit(lote(tr, True), validation_data=val, epochs=args.epocas_cnn, verbose=2)
    metricas = {}
    if len(va):
        pred = modelo.predict(val, verbose=0).argmax(axis=1)
        metricas = {"acuracia_validacao": float((pred == y[va]).mean()), "n_validacao": int(len(va)),
                    "matriz_confusao": matriz_confusao(y[va], pred, len(classes)).tolist()}
    return modelo, metricas


def main():
    """Linha de comando: lê as fotos, treina a MLP e/ou a CNN e grava o resultado na pasta de saída."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dados", required=True, help="pasta com uma subpasta por classe")
    ap.add_argument("--tipo", choices=["mlp", "cnn", "ambos"], default="mlp")
    ap.add_argument("--saida", default=str(RAIZ / "modelo"))
    ap.add_argument("--epocas", type=int, default=400, help="épocas da rede MLP")
    ap.add_argument("--epocas-cnn", type=int, default=15)
    ap.add_argument("--validacao", type=float, default=0.2)
    ap.add_argument("--area", type=float, default=0.7, help="fração central da foto analisada")
    ap.add_argument("--semente", type=int, default=42)
    args = ap.parse_args()

    import tensorflow as tf  # pylint: disable=import-outside-toplevel  # pesado: só depois de validar os argumentos

    itens = listar(args.dados)
    classes = sorted({r for _, r, _ in itens}, key=list(CLASSES).index)
    if len(classes) < 2:
        sys.exit("São necessárias fotos de pelo menos 2 classes.")
    print(f"{len(itens)} fotos, {len(classes)} classes: " +
          ", ".join(f"{c}={sum(r == c for _, r, _ in itens)}" for c in classes))
    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    if args.tipo in ("mlp", "ambos"):
        exp = treinar_mlp(itens, classes, args, tf)
        (saida / "mlp_geomaker.json").write_text(json.dumps(exp), encoding="utf-8")
        print(f"MLP salva em {saida / 'mlp_geomaker.json'} – acurácia de validação: "
              f"{exp['metricas']['acuracia_validacao']}")
    if args.tipo in ("cnn", "ambos"):
        modelo, met = treinar_cnn(itens, classes, args, tf)
        modelo.save(saida / "geomaker_solo.keras")
        (saida / "classes.json").write_text(json.dumps({"classes": classes, "metricas": met}), encoding="utf-8")
        print(f"CNN salva em {saida / 'geomaker_solo.keras'} – métricas: {met}")
    print("Próximo passo: python ferramentas/sincronizar_web.py (leva a MLP para o app web/APK).")


if __name__ == "__main__":
    main()
