#!/usr/bin/env bash
# Compila o código de rede do aplicativo sem Android, para testar no computador.
#   bash celular/teste/montar.sh SAIDA
set -euo pipefail
aqui="$(cd "$(dirname "$0")" && pwd)"
rm -rf "$1"; mkdir -p "$1"
mapfile -t falsos < <(find "$aqui/falso" "$aqui/io" -name '*.java')
javac -encoding UTF-8 -nowarn -d "$1" "${falsos[@]}" "$aqui"/../src/io/github/flaviocesar/roteiros/{Ligacao,Canal}.java
