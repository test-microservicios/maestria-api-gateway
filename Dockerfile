FROM node:22-bookworm-slim AS build
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY tsconfig.build.json ./
COPY nest-cli.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS production
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# contracts/ is the local proto mirror. We copy it to /app/protos/
# so the three-tier resolver in src/app.module.ts falls through to
# the in-image fallback when PROTO_PATH is unset (raw `docker run`).
COPY contracts/ /app/protos/

# The api-gateway is the HTTP entrypoint — port 3000 (REST). gRPC
# clients connect to the downstream services on their respective
# ports (50051..50055) inside the maestria_network.
EXPOSE 3000
CMD ["node", "dist/main"]
