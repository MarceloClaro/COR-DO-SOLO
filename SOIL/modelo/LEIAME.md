# Modelos treinados

Esta pasta recebe os modelos gerados por `treinar_modelo.py`:

- `mlp_geomaker.json`: rede neural (TensorFlow/Keras) sobre características de cor e textura. Vai para o app Streamlit e, depois de `python ferramentas/sincronizar_web.py`, para o APK (TensorFlow.js).
- `geomaker_solo.keras` + `classes.json`: MobileNetV2 ajustada (opcional, só no app Streamlit).

Nenhum modelo é distribuído pronto: ele precisa ser treinado com fotos de solos já classificados (descrição de campo + laboratório). Sem modelo, o app usa só o motor de regras (cor Munsell + textura + bioma).
