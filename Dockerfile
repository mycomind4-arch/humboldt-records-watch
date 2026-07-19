FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable && corepack prepare pnpm@11.11.0 --activate

WORKDIR /app
COPY package.json pnpm-workspace.yaml tsconfig.base.json vitest.workspace.ts ./
COPY apps ./apps
COPY packages ./packages
COPY test ./test
RUN pnpm install --no-frozen-lockfile && pnpm build

COPY --chmod=755 infra/docker/entrypoint.sh /usr/local/bin/records-watch-entrypoint
RUN chown -R node:node /app

ENV NODE_ENV=production
USER node
HEALTHCHECK NONE
ENTRYPOINT ["records-watch-entrypoint"]
CMD ["api"]
