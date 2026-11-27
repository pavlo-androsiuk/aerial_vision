# VOX STUDIO AI – API / worker image (same image, PROCESS_ROLE selects the role)
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @vox/api... --filter @vox/shared
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @vox/shared build && cd apps/api && DATABASE_URL=postgresql://build:build@localhost/build npx prisma generate && npx tsc -p tsconfig.build.json

FROM node:22-bookworm-slim
# FFmpeg with libass (captions), libx264, AAC; fontconfig for libass font discovery
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fontconfig ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/apps/api
RUN mkdir -p tmp storage-data && chown -R node:node tmp storage-data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:3000/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "if [ \"$PROCESS_ROLE\" = worker ]; then node dist/src/worker.js; else npx prisma migrate deploy && node dist/src/main.js; fi"]
