# ---- Stage 1: Build Next.js production bundle ----
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Skip Playwright browser binary download (runtime uses Debian's Chromium)
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG NEXT_PUBLIC_BACKEND_API_URL=http://10.20.103.37:3000
ARG NEXT_PUBLIC_NOVNC_PORT=6080
ENV NEXT_PUBLIC_BACKEND_API_URL=${NEXT_PUBLIC_BACKEND_API_URL}
ENV NEXT_PUBLIC_NOVNC_PORT=${NEXT_PUBLIC_NOVNC_PORT}
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# ---- Stage 2: Production runtime with Chromium + Xvfb + x11vnc + noVNC ----
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV TZ=Europe/Istanbul
ENV DISPLAY=:99
ENV APAMA_DATA_DIR=/app/data
ENV PLAYWRIGHT_CHANNEL=""
ENV PLAYWRIGHT_PROFILE_DIR_NAME=.browser-profile
ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    xvfb \
    x11vnc \
    fluxbox \
    novnc \
    websockify \
    fonts-liberation \
    fonts-dejavu-core \
    ca-certificates \
    tzdata \
    dbus-x11 \
    procps \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src/lib/apamaHistoryCore.mjs ./src/lib/apamaHistoryCore.mjs

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
  && chmod +x /usr/local/bin/docker-entrypoint.sh \
  && mkdir -p /app/data/apama-history-archive /app/data/.browser-profile

EXPOSE 3000 6080

VOLUME ["/app/data"]

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
