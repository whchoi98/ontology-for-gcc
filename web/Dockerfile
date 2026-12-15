FROM --platform=linux/arm64 public.ecr.aws/docker/library/node:20-slim AS deps
WORKDIR /app
COPY web/package*.json ./
RUN npm ci --legacy-peer-deps

FROM --platform=linux/arm64 public.ecr.aws/docker/library/node:20-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY web/ .
# next build fixes NEXT_PUBLIC_* values into the bundle, so the version shown
# in the sidebar is a build argument. Empty = no version shown.
ARG NEXT_PUBLIC_APP_VERSION=""
ENV NEXT_PUBLIC_APP_VERSION=$NEXT_PUBLIC_APP_VERSION
RUN npm run build

FROM --platform=linux/arm64 public.ecr.aws/docker/library/node:20-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
# Next.js standalone output does NOT auto-copy public/ — must be copied
# explicitly or every static asset (favicon, codegraph snapshots, etc.)
# returns 404 at the origin.
COPY --from=build --chown=node:node /app/public ./public
# The server runs as the unprivileged `node` user of the base image (ADR-0025).
USER node
EXPOSE 3000
CMD ["node", "server.js"]
