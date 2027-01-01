#!/usr/bin/env bash
# Monta o programa do computador, com a página dentro. Precisa de Node e de Go 1.27 ou mais novo.
#   VERSAO   número da entrega
# Resultado: programa/<nome>(.exe)
set -euo pipefail
cd "$(dirname "$0")/.."
for x in node npm go; do
  command -v "$x" > /dev/null || { echo "Falta o $x. Instale Node 24 (nodejs.org) e Go 1.27 (go.dev/dl), abra outro terminal e tente de novo."; exit 1; }
done
[ -d node_modules/vite ] || npm ci --ignore-scripts --no-audit --no-fund
npx vite build > /dev/null
nome="$(sed -n 's/.*"nome": *"\([^"]*\)".*/\1/p' marca/marca.json)"
rm -rf pc/web/dist; mkdir -p pc/web; cp -r dist pc/web/dist; cp marca/marca.json pc/marca.json
mkdir -p programa; cd pc
go vet ./...; go test ./...
go build -trimpath -ldflags "-s -w -X main.versao=0.1.${VERSAO:-0}" -o "../programa/$nome$(go env GOEXE)" .
echo "Pronto. Abra: programa/$nome$(go env GOEXE)"
