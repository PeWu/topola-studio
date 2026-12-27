# Stage 1: Compile the React/TypeScript bundle
FROM node:22-alpine AS react-builder
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && corepack install
RUN pnpm install --frozen-lockfile
COPY . .
ARG BUNDLE_PLUGINS=0
ARG REGISTRY_URL=https://pewu.github.io/oaks-registry/registry.json
ARG BUNDLE_REGISTRY_URL=${REGISTRY_URL}
RUN if [ "$BUNDLE_PLUGINS" = "1" ]; then \
      node scripts/bundle-plugins.mjs --registry "$BUNDLE_REGISTRY_URL" --out public/plugins && \
      VITE_BASE_URL=./ VITE_STRICT_FRAME_SRC=1 VITE_REGISTRY_URL=./plugins/registry.json VITE_ALLOW_REGISTRY_OVERRIDE=0 pnpm build; \
    else \
      VITE_BASE_URL=./ VITE_STRICT_FRAME_SRC=1 pnpm build; \
    fi

# Stage 2: Package static assets & Caddy binary on Distroless Static
FROM gcr.io/distroless/static-debian12
USER nonroot:nonroot
WORKDIR /app

# Copy static Caddy binary from the official Caddy image
COPY --from=caddy:2.11.9-alpine /usr/bin/caddy /usr/bin/caddy

# Copy Caddy server config with nonroot ownership
COPY --chown=nonroot:nonroot docker/Caddyfile ./

# Copy React build outputs with nonroot ownership to support strict read-only filesystem deployments
COPY --chown=nonroot:nonroot --from=react-builder /app/dist ./public

EXPOSE 8080
ENTRYPOINT ["/usr/bin/caddy", "run", "--config", "./Caddyfile", "--adapter", "caddyfile"]
