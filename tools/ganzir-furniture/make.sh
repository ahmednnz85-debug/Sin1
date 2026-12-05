#!/bin/bash
# Rebuild assets/اثاث_قصر_غازير.glb from the source upload (see README.md).
# usage: TOOLS=<dir whose node_modules has @gltf-transform/{core,extensions,functions}@4 and meshoptimizer> \
#        tools/ganzir-furniture/make.sh [source.glb] [out.glb]
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
SRC=${1:-$D/source/اثاث_قصر_غازير.glb}
OUT=${2:-$D/../../assets/اثاث_قصر_غازير.glb}
: "${TOOLS:?set TOOLS to a directory with the node packages installed}"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
TOOLS=$TOOLS node "$D/decompress.cjs" "$SRC" "$TMP/plain.glb"
python3 "$D/build.py" "$TMP/plain.glb" "$TMP/out.glb"
TOOLS=$TOOLS node "$D/compress.cjs" "$TMP/out.glb" "$OUT"
