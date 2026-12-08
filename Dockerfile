FROM node:24-alpine
WORKDIR /app
COPY package.json standalone.mjs ./
COPY backend/core.js ./backend/core.js
COPY docs ./docs
RUN mkdir -p /data && chown node:node /data
ENV NODE_ENV=production DATA_FILE=/data/rooms.sqlite PORT=3000
USER node
EXPOSE 3000
CMD ["node", "standalone.mjs"]
