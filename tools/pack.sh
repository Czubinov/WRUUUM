#!/bin/sh
# Składa do podanego katalogu same pliki gry, gotowe do publikacji jako strona.
set -e
out="$1"; [ -n "$out" ] || { echo "Użycie: tools/pack.sh <katalog>"; exit 1; }
root="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$out"; for d in css js data vendor; do rm -rf "$out/$d"; cp -R "$root/$d" "$out/$d"; done; cp "$root/index.html" "$out/"
