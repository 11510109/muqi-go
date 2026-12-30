#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${KATAGO_MODEL_URL:-}" ]]; then
  echo "ERROR: Set KATAGO_MODEL_URL to a direct download URL for a KataGo-compatible neural network model."
  exit 1
fi

if [[ ! -s "${KATAGO_MODEL}" ]]; then
  echo "Downloading KataGo model to temporary storage..."
  curl -fL --retry 3 --connect-timeout 20 "${KATAGO_MODEL_URL}" -o "${KATAGO_MODEL}"
fi

if [[ ! -s "${KATAGO_MODEL}" ]]; then
  echo "ERROR: KataGo model download failed or produced an empty file."
  exit 1
fi

exec /app/build/go_server
