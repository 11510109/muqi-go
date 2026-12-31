#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${KATAGO_MODEL_URL:-}" ]]; then
  echo "ERROR: Set KATAGO_MODEL_URL to a direct download URL for a KataGo-compatible neural network model."
  exit 1
fi

# 根據網址結尾自動判斷副檔名（支援 .txt.gz 與 .bin.gz）
if [[ "${KATAGO_MODEL_URL}" == *.txt.gz ]]; then
  export KATAGO_MODEL="/tmp/katago-model.txt.gz"
else
  export KATAGO_MODEL="/tmp/katago-model.bin.gz"
fi

if [[ ! -s "${KATAGO_MODEL}" ]]; then
  echo "Downloading KataGo model to temporary storage (${KATAGO_MODEL})..."
  curl -fL --retry 3 --connect-timeout 20 "${KATAGO_MODEL_URL}" -o "${KATAGO_MODEL}"
fi

if [[ ! -s "${KATAGO_MODEL}" ]]; then
  echo "ERROR: KataGo model download failed or produced an empty file."
  exit 1
fi

exec /app/build/go_server
