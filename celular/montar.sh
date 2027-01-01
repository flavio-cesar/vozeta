#!/usr/bin/env bash
# Monta o aplicativo de Android sem Gradle: aapt2, javac, d8 e apksigner.
#   ANDROID_HOME   pasta do SDK, com platforms/android-36 e build-tools/35.0.0
#   ASSINATURA     pasta com chave.jks e senha.txt. Sem ela, cria uma chave de teste:
#                  serve para usar, mas o próximo APK não atualiza este.
#   SEM_ASSINAR=1  para antes da assinatura. Depois, celular/assinar.sh termina.
#   VERSAO         número inteiro, maior a cada APK
#   DEPURAR=1      deixa inspecionar a página pelo Chrome. Nunca distribuir.
# Resultado: celular/saida/<nome>.apk
set -euo pipefail
cd "$(dirname "$0")/.."
[ -d node_modules/vite ] || npm ci --ignore-scripts --no-audit --no-fund
npx vite build > /dev/null
cd celular
sdk="${ANDROID_HOME:-$HOME/AppData/Local/Android/Sdk}"
command -v cygpath > /dev/null && sdk="$(cygpath -m "$sdk")" # no Windows, o Java quer C:/
bt="$sdk/build-tools/35.0.0"; jar="$sdk/platforms/android-36/android.jar"
zxing=libs/zxing-core-3.5.3.jar; sep=:; command -v cygpath > /dev/null && sep=";"
versao="${VERSAO:-1}"; nome="$(sed -n 's/.*"nome": *"\([^"]*\)".*/\1/p' ../marca/marca.json)"
rm -rf saida/tmp; mkdir -p saida/tmp/{gen,classes,dex,assets}; t=saida/tmp
cp -r ../dist "$t/assets/web"; rm -f "$t/assets/web/pcm.js"
mkdir "$t/assets/licencas"; cp ../LICENSE ../docs/LICENCAS.md ../docs/licencas/*.txt libs/LICENCA-zxing.txt "$t/assets/licencas/"
printf '<?xml version="1.0" encoding="utf-8"?>\n<!-- Gerado por montar.sh. -->\n<resources><string name="nome">%s</string></resources>\n' "$nome" > res/values/marca.xml
"$bt/aapt2" compile --dir res -o "$t/res.zip"
"$bt/aapt2" link -o "$t/base.apk" -I "$jar" --manifest AndroidManifest.xml --java "$t/gen" \
  ${DEPURAR:+--debug-mode} --min-sdk-version 29 --target-sdk-version 35 --version-code "$versao" --version-name "0.1.$versao" "$t/res.zip"
javac -encoding UTF-8 -source 17 -target 17 -Xlint:-options -XDstringConcat=inline -classpath "$jar$sep$zxing" -d "$t/classes" $(find src "$t/gen" -name '*.java')
java -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 29 --lib "$jar" --output "$t/dex" $(find "$t/classes" -name '*.class') "$zxing"
cp "$t/base.apk" "$t/cru.apk"; (cd "$t/dex" && jar uf ../cru.apk classes.dex)
# No Windows o aapt2 grava as subpastas com barra invertida e o Android não acha: quem põe a página é o jar.
(cd "$t" && jar uf cru.apk assets)
"$bt/zipalign" -f -p 4 "$t/cru.apk" "$t/alinhado.apk"
apk="saida/$(echo "$nome" | tr 'A-Z ' 'a-z-')-0.1.$versao${DEPURAR:+-teste}"
if [ -n "${SEM_ASSINAR:-}" ]; then cp "$t/alinhado.apk" "$apk-sem-assinatura.apk"; ls -l "$apk-sem-assinatura.apk"; exit; fi
chave="${ASSINATURA:-saida/chave-de-teste}"; command -v cygpath > /dev/null && chave="$(cygpath -m "$chave")"
if [ ! -f "$chave/chave.jks" ]; then
  mkdir -p "$chave"; head -c 24 /dev/urandom | base64 | tr -d '/+=\n' > "$chave/senha.txt"
  keytool -genkeypair -keystore "$chave/chave.jks" -storetype PKCS12 -alias app -keyalg RSA -keysize 3072 -validity 10950 \
    -dname "CN=$nome" -storepass:file "$chave/senha.txt" 2> /dev/null
fi
bash assinar.sh "$t/alinhado.apk" "$apk.apk" "$chave"
ls -l "$apk.apk"
