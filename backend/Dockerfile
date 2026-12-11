FROM python:3.11-slim

ARG SCRCPY_SERVER_VERSION=2.7

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    SCRCPY_SERVER_VERSION=${SCRCPY_SERVER_VERSION} \
    SCRCPY_SERVER_PATH=/app/builtin_assets/scrcpy-server.jar

WORKDIR /app

RUN apt-get update -qq && \
    apt-get install -y --no-install-recommends \
      android-tools-adb \
      curl \
      ca-certificates \
      libjpeg62-turbo \
      zlib1g && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

RUN mkdir -p /app/builtin_assets /app/db /app/phone_data /app/apks /app/screenshots /app/assets && \
    curl -fL "https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_SERVER_VERSION}/scrcpy-server-v${SCRCPY_SERVER_VERSION}" \
      -o /app/builtin_assets/scrcpy-server.jar

COPY app ./app

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
