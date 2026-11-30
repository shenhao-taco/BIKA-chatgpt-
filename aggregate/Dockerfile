FROM node:22-bookworm-slim AS web
WORKDIR /build
COPY client/package*.json ./
RUN ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
COPY client/ ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY gateway/requirements.lock ./requirements.lock
RUN pip install --no-cache-dir -r requirements.lock
COPY gateway/ ./gateway/
RUN pip install --no-cache-dir --no-deps ./gateway && useradd --create-home --uid 10001 moko
COPY --from=web /build/dist /app/web
ENV MOKO_WEB_DIR=/app/web PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
USER moko
EXPOSE 8787
CMD ["uvicorn", "moko.app:app", "--host", "0.0.0.0", "--port", "8787"]
