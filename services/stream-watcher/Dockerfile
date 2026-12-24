FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY services/stream-watcher/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY services/ai-worker/src ./src
COPY services/stream-watcher/stream_watcher ./stream_watcher
ENV PYTHONPATH=/app
CMD ["python", "-m", "stream_watcher.watcher"]
