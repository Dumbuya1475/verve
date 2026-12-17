FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=8080 \
    TMPDIR=/tmp

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      fonts-crosextra-caladea \
      fonts-crosextra-carlito \
      fonts-liberation \
      fonts-noto-core \
      libreoffice-writer \
      poppler-utils \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system converter \
    && useradd --system --gid converter --home-dir /home/converter converter

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --chown=converter:converter server.mjs ./

USER converter
EXPOSE 8080
CMD ["node", "server.mjs"]
