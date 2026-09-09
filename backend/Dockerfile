# syntax=docker/dockerfile:1

FROM node:20-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
COPY templates ./templates
RUN pnpm build

FROM node:20-alpine AS runner
WORKDIR /app
RUN apk add --no-cache docker-cli curl \
  && addgroup -S publy && adduser -S publy -G publy \
  && corepack enable

ENV NODE_ENV=production
ENV PUBLY_ENV=production
ENV PUBLY_STORAGE_PATH=/var/lib/publy
ENV PORT=4000

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod --ignore-scripts
COPY --from=build /app/dist ./dist
COPY --from=build /app/templates ./templates

RUN mkdir -p /var/lib/publy/uploads /var/lib/publy/generated \
  && chown -R publy:publy /var/lib/publy

# The API talks to the host Docker engine via a mounted socket. That socket
# typically requires root; keep the default user root in production compose.
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --retries=12 \
  CMD curl -fsS http://127.0.0.1:4000/ready || exit 1

CMD ["node", "dist/server.js"]
