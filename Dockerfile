# El servidor que lee ARCA. Se arma desde esta carpeta: docker build -t gestor-metricas .
FROM node:22-bookworm-slim

# Google Chrome, el mismo que usa el bot en la PC.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl fonts-liberation \
  && curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb \
  && apt-get install -y --no-install-recommends /tmp/chrome.deb \
  && rm -rf /tmp/chrome.deb /var/lib/apt/lists/*

# Los períodos y vencimientos se calculan con la hora argentina.
ENV NODE_ENV=production TZ=America/Argentina/Buenos_Aires DATA_DIR=/tmp/gestor-metricas

WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/tsconfig.json ./
COPY backend/src ./src
COPY shared /app/shared

USER node
EXPOSE 4010
CMD ["node", "--import", "tsx", "src/main.ts"]
