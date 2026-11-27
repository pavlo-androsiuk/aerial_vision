FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY apps/admin/package.json apps/admin/
RUN pnpm install --frozen-lockfile --filter @vox/admin... --filter @vox/shared
COPY packages/shared packages/shared
COPY apps/admin apps/admin
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL
RUN cd apps/admin && npx vite build

FROM nginx:1.27-alpine
COPY --from=build /repo/apps/admin/dist /usr/share/nginx/html
RUN printf 'server {\n  listen 80;\n  root /usr/share/nginx/html;\n  add_header X-Frame-Options DENY;\n  add_header X-Content-Type-Options nosniff;\n  add_header Referrer-Policy no-referrer;\n  location / { try_files $uri /index.html; }\n}\n' > /etc/nginx/conf.d/default.conf
