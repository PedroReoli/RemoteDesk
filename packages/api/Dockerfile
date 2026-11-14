FROM node:24-bookworm-slim AS runtime-base

RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

FROM runtime-base AS build

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable \
  && corepack prepare pnpm@10.33.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/api/package.json packages/api/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile

COPY packages/api packages/api
COPY packages/database packages/database
COPY packages/shared packages/shared

RUN pnpm --filter @remotedesk/database prisma:generate \
  && pnpm build:api \
  && pnpm --config.inject-workspace-packages=true \
    --filter @remotedesk/api deploy --prod /opt/remotedesk-api

FROM build AS migrate

USER node
CMD ["pnpm", "--filter", "@remotedesk/database", "prisma:migrate:deploy"]

FROM runtime-base AS runtime

ENV NODE_ENV=production

COPY --from=build --chown=node:node /opt/remotedesk-api ./

USER node
EXPOSE 3001 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "--input-type=module", "-e", "fetch('http://127.0.0.1:3001/readyz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "dist/server.js"]
