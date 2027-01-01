#!/usr/bin/env bash
# Monta o pacote de Windows para baixar. Precisa do que pc/montar.sh precisa, mais o JDK, que faz o zip.
#   VERSAO   número da entrega
# Resultado: entrega/vozeta-0.1.<VERSAO>-windows.zip
set -euo pipefail
cd "$(dirname "$0")/.."
export GOOS=windows GOARCH=amd64
[ "$(go env GOHOSTOS)" = windows ] || { echo "Rode no Windows: os testes são do próprio programa."; exit 1; }
bash pc/montar.sh
p=entrega/tmp/Vozeta; rm -rf entrega/tmp; mkdir -p "$p/programa" "$p/celular/libs" "$p/docs"
cp programa/Vozeta.exe "$p/programa/"
cp "Abrir Painel.bat" "Liberar Celular.bat" iniciar-vozeta.vbs LICENSE README.md "$p/"
cp celular/liberar.ps1 "$p/celular/"; cp celular/libs/LICENCA-zxing.txt "$p/celular/libs/"
cp -r docs/. "$p/docs/"
zip="$PWD/entrega/vozeta-0.1.${VERSAO:-0}-windows.zip"; command -v cygpath > /dev/null && zip="$(cygpath -m "$zip")"
rm -f "$zip"; (cd entrega/tmp && jar cfM "$zip" Vozeta); rm -rf entrega/tmp
ls -l "$zip"
