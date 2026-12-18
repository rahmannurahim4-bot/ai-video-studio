# AI Video Studio provider server: Ollama (small model) + Piper TTS (Indonesian)
# + FFmpeg render + ComfyUI status proxy. One container, one public port.
# Works on Hugging Face Spaces (Docker SDK, port 7860), Render, Koyeb, or any VPS.
FROM ollama/ollama:latest AS ollama

FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=7860 \
    OLLAMA_HOST=127.0.0.1:11434 \
    OLLAMA_MODELS=/home/user/.ollama/models \
    OLLAMA_MODEL=qwen2.5:1.5b \
    PIPER_BIN=piper \
    PIPER_MODEL=/app/voices/id_ID-news_tts-medium.onnx \
    FFMPEG_BIN=ffmpeg

RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg fonts-dejavu-core curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Ollama binary + CPU libraries from the official image (no 1.6 GB tarball).
COPY --from=ollama /usr/bin/ollama /usr/local/bin/ollama
COPY --from=ollama /usr/lib/ollama /usr/local/lib/ollama

# Piper TTS (CPU) + Indonesian voice (~63 MB) baked into the image.
RUN pip install --no-cache-dir piper-tts \
    && mkdir -p /app/voices \
    && curl -fsSL -o /app/voices/id_ID-news_tts-medium.onnx \
        https://huggingface.co/rhasspy/piper-voices/resolve/main/id/id_ID/news_tts/medium/id_ID-news_tts-medium.onnx \
    && curl -fsSL -o /app/voices/id_ID-news_tts-medium.onnx.json \
        https://huggingface.co/rhasspy/piper-voices/resolve/main/id/id_ID/news_tts/medium/id_ID-news_tts-medium.onnx.json

# Hugging Face Spaces runs containers as UID 1000.
RUN useradd -m -u 1000 user
WORKDIR /app
COPY server.py start.sh /app/
RUN chmod +x /app/start.sh && chown -R user:user /app
USER user
ENV HOME=/home/user

EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["/app/start.sh"]
