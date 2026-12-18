#!/bin/sh
# Start Ollama internally (never exposed publicly), pull the small model in the
# background so /health answers immediately, then serve the provider API.
set -eu

mkdir -p "${OLLAMA_MODELS:-$HOME/.ollama/models}"

if command -v ollama >/dev/null 2>&1; then
  ollama serve &
  # Wait briefly for the daemon, then pull in background (first boot only;
  # on ephemeral disks this repeats after restart, ~1 GB for qwen2.5:1.5b).
  (
    i=0
    while [ $i -lt 30 ]; do
      if curl -fsS "http://${OLLAMA_HOST:-127.0.0.1:11434}/api/tags" >/dev/null 2>&1; then
        break
      fi
      i=$((i + 1))
      sleep 2
    done
    if [ "${OLLAMA_PULL_ON_START:-1}" = "1" ]; then
      echo "Pulling Ollama model ${OLLAMA_MODEL:-qwen2.5:1.5b} ..."
      ollama pull "${OLLAMA_MODEL:-qwen2.5:1.5b}" || echo "Model pull gagal; cek koneksi/disk."
    fi
  ) &
else
  echo "Ollama binary tidak ditemukan; endpoint teks akan nonaktif."
fi

exec python3 /app/server.py
