# The ATON Chain List builder (zero-downtime 22:01Z): one task run every 10 minutes; the key stays in KMS.
FROM node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY scripts/ scripts/
COPY chains/ chains/
USER node
ENTRYPOINT ["node", "scripts/task.mjs"]
