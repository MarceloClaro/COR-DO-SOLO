#!/usr/bin/env bash
# Gera o APK offline do GeoMaker Solo em dist/geomaker-solo-v<versão>.apk
#
# Requisitos: JDK 17+, Android SDK (platforms;android-35 e build-tools;35.0.0) e Python 3.
#   ANDROID_HOME=/caminho/do/sdk bash ferramentas/construir_apk.sh
#
# Na primeira vez cria a chave de assinatura em android/assinatura/ (fora do Git).
# GUARDE essa pasta: as próximas versões só instalam por cima da atual se usarem a mesma chave.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RAIZ"
export ANDROID_HOME="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/opt/android-sdk}}"

VERSAO=$(python3 -c "import json;print(json.load(open('dados/autor.json'))['versao'])")
echo "== GeoMaker Solo v$VERSAO"

echo "== 1/3 Sincronizando dados e modelo com o app web"
python3 ferramentas/sincronizar_web.py

echo "== 2/3 Chave de assinatura"
ASS="$RAIZ/android/assinatura"
if [ ! -f "$ASS/assinatura.properties" ]; then
  mkdir -p "$ASS"
  SENHA=$(python3 -c "import secrets;print(secrets.token_urlsafe(18))")
  keytool -genkeypair -keystore "$ASS/geomaker-solo.jks" -alias geomaker-solo -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass "$SENHA" -keypass "$SENHA" \
    -dname "CN=Prof. Marcelo Claro, O=GeoMaker, L=Ceara, C=BR" >/dev/null
  printf "arquivo=geomaker-solo.jks\nalias=geomaker-solo\nsenha=%s\n" "$SENHA" > "$ASS/assinatura.properties"
  echo "   chave criada em android/assinatura/ (guarde esta pasta em local seguro)"
else
  echo "   usando a chave existente em android/assinatura/"
fi

echo "== 3/3 Compilando"
cd "$RAIZ/android"
if [ -x ./gradlew ]; then GRADLE=./gradlew; else GRADLE=gradle; fi
$GRADLE --no-daemon -q assembleRelease
mkdir -p "$RAIZ/dist"
SAIDA="$RAIZ/dist/geomaker-solo-v$VERSAO.apk"
cp app/build/outputs/apk/release/app-release.apk "$SAIDA"
echo "APK pronto: $SAIDA ($(du -h "$SAIDA" | cut -f1))"
