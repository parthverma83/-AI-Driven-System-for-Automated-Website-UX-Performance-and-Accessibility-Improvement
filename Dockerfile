# The Express server serves both the API and the static frontend.
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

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
