# syntax=docker/dockerfile:1
# Backend Assinatura Designer — Multi-stage non-root build (Express + Prisma + Puppeteer/Chromium + sharp)

FROM node:22-bookworm-slim AS builder

WORKDIR /app

# openssl e ca-certificates são exigidos pelo Prisma durante o generate/build.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# O Chromium é instalado apenas no estágio runner como usuário `node`.
ENV PUPPETEER_SKIP_DOWNLOAD=true

RUN corepack enable

# 1) Dependências completas (devDependencies necessárias para `tsc` e `prisma generate`).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod=false

# 2) Client do Prisma
COPY prisma ./prisma
RUN pnpm exec prisma generate

# 3) Código + build TypeScript -> dist/
COPY tsconfig.json ./
COPY src ./src
RUN pnpm run build

# 4) Remove devDependencies preservando o client `.prisma` gerado ao lado de `@prisma/client`.
RUN PRISMA_GEN_DIR="$(node -e "const fs=require('fs'),p=require('path'); console.log(p.join(p.dirname(p.dirname(fs.realpathSync('node_modules/@prisma/client'))), '.prisma'))")" \
    && cp -R "$PRISMA_GEN_DIR" /tmp/.prisma \
    && pnpm prune --prod \
    && PRISMA_DEST_DIR="$(node -e "const fs=require('fs'),p=require('path'); console.log(p.dirname(p.dirname(fs.realpathSync('node_modules/@prisma/client'))))")" \
    && cp -R /tmp/.prisma "$PRISMA_DEST_DIR/.prisma" \
    && rm -rf /tmp/.prisma


FROM node:22-bookworm-slim AS runner

WORKDIR /app

# tini (PID 1 correto para repassar SIGTERM/SIGINT ao Node), deps do Prisma e libs do Chromium para o Puppeteer.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      tini \
      openssl \
      ca-certificates \
      unzip \
      ffmpeg \
      fonts-liberation \
      fonts-noto-color-emoji \
      libasound2 \
      libatk-bridge2.0-0 \
      libatk1.0-0 \
      libcairo2 \
      libcups2 \
      libdbus-1-3 \
      libdrm2 \
      libexpat1 \
      libgbm1 \
      libglib2.0-0 \
      libnspr4 \
      libnss3 \
      libpango-1.0-0 \
      libx11-6 \
      libx11-xcb1 \
      libxcb1 \
      libxcomposite1 \
      libxdamage1 \
      libxext6 \
      libxfixes3 \
      libxkbcommon0 \
      libxrandr2 \
      xdg-utils \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PUPPETEER_CACHE_DIR=/home/node/.cache/puppeteer

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/prisma ./prisma

RUN mkdir -p /home/node/.cache/puppeteer \
    && chown -R node:node /home/node/.cache

USER node

# Baixa apenas o binário do Chrome usado pelo `puppeteer-cluster` em `htmlRaster.ts`.
RUN ./node_modules/.bin/puppeteer browsers install chrome

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "const port = process.env.PORT || 80; fetch('http://127.0.0.1:' + port + '/api/health/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]

# Migrations rodam em etapa separada de pré-deploy (`pnpm run db:migrate`), nunca no startup de réplicas.
CMD ["node", "dist/server.js"]
