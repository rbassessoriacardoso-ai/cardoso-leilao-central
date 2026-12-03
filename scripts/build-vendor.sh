#!/usr/bin/env bash
# Regera vendor/supabase-js.js a partir do npm, na mesma versão usada pelas Edge Functions.
# Uso: bash scripts/build-vendor.sh   (requer Node.js 20+)
set -euo pipefail
VERSION=2.119.2
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
cd "$TMP"
npm init -y >/dev/null
npm install --silent "@supabase/supabase-js@$VERSION" esbuild
echo "export * from '@supabase/supabase-js';" > entry.js
npx esbuild entry.js --bundle --format=esm --platform=browser --minify --legal-comments=inline \
  --banner:js="/* @supabase/supabase-js $VERSION (MIT) - empacotado com esbuild para hospedagem local. Gerado por scripts/build-vendor.sh */" \
  --outfile="$ROOT/vendor/supabase-js.js"
rm -rf "$TMP"
echo "vendor/supabase-js.js atualizado para $VERSION"
