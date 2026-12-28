# syntax=docker/dockerfile:1
# One image runs the API, the relay and the watch-party server; "browser" adds Chromium for mb-resolver.
# Debian 13 like the server: the voice worker (mediasoup) needs its newer system libraries.
FROM node:22-trixie-slim AS base
WORKDIR /app
# procps: start-api.mjs watches the worker's memory with ps
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates procps \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY prisma ./prisma
RUN npx --no-install prisma generate

FROM base AS browser
RUN npx --no-install playwright-core install-deps chromium-headless-shell \
  && rm -rf /var/lib/apt/lists/*
USER node
RUN npx --no-install playwright-core install chromium-headless-shell
COPY --chown=node:node . .
CMD ["node", "mb-resolver.mjs"]

FROM base AS app
# wrangler writes .wrangler and .dev.vars next to the code, and small caches in node_modules
RUN mkdir -p node_modules/.mf node_modules/.cache && chown node:node /app node_modules/.mf node_modules/.cache
COPY --chown=node:node . .
USER node
EXPOSE 8787 8788 8790
CMD ["node", "play-relay.mjs"]
