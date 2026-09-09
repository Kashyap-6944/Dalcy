# syntax=docker/dockerfile:1

FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:20-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_SITE_URL
ARG PUBLY_API_ORIGIN=http://api:4000
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV PUBLY_API_ORIGIN=$PUBLY_API_ORIGIN
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
RUN test -n "$NEXT_PUBLIC_SITE_URL" \
  && echo "$NEXT_PUBLIC_SITE_URL" | grep -Eq '^https://[^/]+$' \
  && echo "$NEXT_PUBLIC_SITE_URL" | grep -Eqv 'localhost|127\.0\.0\.1' \
  || (echo "NEXT_PUBLIC_SITE_URL must be https://<domain> (not localhost)" >&2; exit 1)
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV NEXT_TELEMETRY_DISABLED=1
ENV PUBLY_IMAGE=1
RUN apk add --no-cache wget \
  && addgroup -S publy && adduser -S publy -G publy

COPY --from=build /app/public ./public
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static

RUN chown -R publy:publy /app
USER publy

EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --retries=12 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", "server.js"]
