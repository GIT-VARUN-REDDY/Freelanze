# Freelanze: zero npm dependencies, so there is no install step and nothing to patch besides Node itself.
FROM node:22.13-slim

ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/data/freelanze.db \
    UPLOAD_DIR=/data/uploads

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
COPY scripts ./scripts

# Unprivileged user; /data is the only writable path and should be a mounted volume.
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
