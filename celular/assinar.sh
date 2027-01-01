#!/usr/bin/env bash
# Assina um APK já montado e confere.
#   bash celular/assinar.sh ENTRADA.apk SAIDA.apk PASTA_DA_CHAVE
# A pasta tem chave.jks e senha.txt. A senha vai por arquivo, nunca na linha de comando.
set -euo pipefail
sdk="${ANDROID_HOME:-$HOME/AppData/Local/Android/Sdk}"; chave="$3"
command -v cygpath > /dev/null && { sdk="$(cygpath -m "$sdk")"; chave="$(cygpath -m "$chave")"; } # no Windows, o Java quer C:/
assina="$sdk/build-tools/35.0.0/lib/apksigner.jar"
java -jar "$assina" sign --ks "$chave/chave.jks" --ks-pass "file:$chave/senha.txt" --out "$2" "$1"
rm -f "$2.idsig"
java -jar "$assina" verify --min-sdk-version 29 --print-certs "$2" | grep SHA-256
