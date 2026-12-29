# SteamAIReplyBot - Ultra-lightweight Pure HTTP Linux Docker Image (~50MB RAM)
FROM node:24-slim AS builder

WORKDIR /app
COPY package.json tsconfig.json ./
RUN npm install --omit=optional
COPY scripts ./scripts
COPY src ./src
RUN node scripts/build.js --no-sync

FROM node:24-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    STEAM_AI_REPLYBOT_DATA_DIR=/app/data \
    TRANSPORT_MODE=http \
    HEADLESS=true \
    WEB_UI_HOST=0.0.0.0 \
    WEB_UI_PORT=3000

COPY package.json ./
RUN npm install --omit=dev --omit=optional && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY prompts ./prompts
COPY templates ./templates
COPY config.example.json runtime-control.example.json .env.example ./

RUN mkdir -p /app/data && chown -R node:node /app
USER node

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.WEB_UI_PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js", "--headless", "--background"]
