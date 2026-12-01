# The Express server serves both the API and the static frontend.
# Chromium is included so audits work without a PageSpeed API key
# (local Lighthouse). Set PAGESPEED_API_KEY to use Google's servers instead.
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production \
    CHROME_PATH=/usr/bin/chromium \
    LIGHTHOUSE_NO_SANDBOX=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation \
 && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY server.js index.html main.js ./
COPY lib ./lib
COPY src ./src

RUN mkdir -p /app/data && chown node:node /app/data
VOLUME /app/data

USER node
EXPOSE 8000
CMD ["node", "server.js"]
