# maestria-api-gateway

Standalone polyrepo for the api-gateway. REST entrypoint for the
platform: receives HTTP requests on port `3000` and fans them out
to the five gRPC downstream services.

This repo is part of the `test-microservicios` polyrepo platform. The
topology hub is [maestria-architecture](https://github.com/test-microservicios/maestria-architecture).

## Auth0 boundary (service-autonomy spec)

`maestria-api-gateway` is the **sole Auth0 validator** in the
platform. This is the explicit boundary declared in the
platform-architecture design and enforced by the
`service-autonomy` spec ("Explicit autonomy exceptions" scenario):

> **Auth0 token validation MUST exist only in
> `maestria-api-gateway`.**
>
> — `service-autonomy` spec, "Explicit autonomy exceptions" scenario

What "sole Auth0 validator" means in this slice:

- The gateway is the **only** service in the platform that imports
  `jwks-rsa` / `passport-jwt` / `JwtStrategy`. The downstream
  services (user, catalog, media, enrollment, sales) **trust the
  gRPC caller** — they do not validate Auth0 tokens.
- `JwtStrategy` is fail-fast: it throws at construction time when
  `AUTH0_ISSUER_URL` / `AUTH0_AUDIENCE` are missing. A misconfigured
  deploy can never accept tokens with no key verification.
- The auth boundary is enforced **two ways**:
  1. The gateway-side `Autonomy` test (in `test/autonomy.test.js`)
     asserts the gateway IS the validator.
  2. The downstream services each carry a complementary
     `Autonomy` test asserting they do NOT import the JWT strategy.

## REST -> gRPC fanout (5 gRPC clients)

| REST prefix    | gRPC client       | Target service             | gRPC port |
|----------------|-------------------|----------------------------|-----------|
| `/v1/users/*`  | `USER_SERVICE`    | `maestria-user-service`    | `50051`   |
| `/v1/courses/*`| `CATALOG_SERVICE` | `maestria-catalog-service` | `50052`   |
| `/v1/media/*`  | `MEDIA_SERVICE`   | `maestria-media-service`   | `50053`   |
| `/v1/enrollments/*` | `ENROLLMENT_SERVICE` | `maestria-enrollment-service` | `50054` |
| `/v1/sales/*`  | `SALES_SERVICE`   | `maestria-sales-service`   | `50055`   |

The gateway does not store data and does not run business logic.
It validates the inbound token (via Auth0 JWKS), resolves the
authenticated user (via `USER_SERVICE.ValidateToken`), enforces
role + ownership, and forwards the call to the right downstream
service.

## Overview

| Field | Value |
|-------|-------|
| Runtime | Node.js 22 (NestJS 11 HTTP application) |
| Transport | HTTP, port `3000` (REST entrypoint) |
| Auth | **Auth0 RS256 JWT (JWKS)** — gateway-only |
| Contracts | [maestria-grpc-contracts](https://github.com/test-microservicios/maestria-grpc-contracts) — 5 protos mirrored in `contracts/` |
| Persistence | None (stateless gateway; uploads/ scratch dir is the only on-disk state) |
| Guards | `AuthGuard` -> `ResolvedUserGuard` -> `RolesGuard` -> `OwnershipGuard` |

## Local development

```bash
# 1. Create the external network used by the polyrepo.
docker network create maestria_network

# 2. Bring up shared infra (postgres + rabbitmq + minio).
docker compose -f <maestria-infra>/docker-compose.yml up -d

# 3. Bring up the downstream gRPC services on the same network.
docker compose -f <maestria-user-service>/docker-compose.yml up -d
docker compose -f <maestria-catalog-service>/docker-compose.yml up -d
docker compose -f <maestria-media-service>/docker-compose.yml up -d
docker compose -f <maestria-enrollment-service>/docker-compose.yml up -d
docker compose -f <maestria-sales-service>/docker-compose.yml up -d

# 4. Bring up the gateway (this repo).
AUTH0_ISSUER_URL=https://your-tenant.auth0.com/ \
AUTH0_AUDIENCE=https://api.maestria-gateway.test \
docker compose up --build
```

The gateway expects all 5 protos at `contracts/*.proto` (default
`PROTO_PATH=contracts`) or at whatever `PROTO_PATH` you set in the
environment. Raw `docker run` is self-bootstrapping: the Dockerfile
copies `contracts/` to `/app/protos/` and `src/app.module.ts` falls
back to `/app/protos` when `PROTO_PATH` is unset.

## Build

```bash
npm run build
```

Produces `dist/main.js` ready to run with `node dist/main`.

## Docker

```bash
docker compose up --build
```

The standalone image:

- Listens on `:3000` (HTTP).
- Reads protos from `/app/protos/` (populated from `contracts/` at
  build time).
- Resolves the 5 downstream services on the external
  `maestria_network` (set via `*_SERVICE_URL`).
- Joins the external `maestria_network` from `maestria-infra`.
- Validates Auth0 tokens against the configured JWKS endpoint.

## CI

`.github/workflows/ci.yml` runs:

1. `npm ci` — install dependencies.
2. `npm run lint` — placeholder lint that the structural test
   suite covers.
3. `npm test` — `jest` unit tests + the structural
   `autonomy.test.js` and `contracts-sync.test.js` suites.
4. `docker build` — standalone image build.
5. Boot smoke test — starts the image with stub `AUTH0_*` env
   vars, opens a TCP socket on `3000`, confirms the HTTP port is
   listening.

## Contract sync

`contracts/{user,catalog,media,enrollment,sales}.proto` and
`contracts/index.ts` are byte-equal mirrors of the source files
in
[maestria-grpc-contracts](https://github.com/test-microservicios/maestria-grpc-contracts).
`test/contracts-sync.test.js` enforces that locally. The gateway
mirrors **all five** protos because it has a gRPC client for each
of the five services (no service is a transitive-only dep — every
downstream service is a first-class gRPC client on this side).

## Repository layout

```
maestria-api-gateway/
├── contracts/              # user/catalog/media/enrollment/sales.proto + generated index.ts (local copy)
├── src/                    # NestJS source
│ ├── main.ts               # HTTP bootstrap + 3-tier proto path resolver
│ ├── app.module.ts         # 5 gRPC clients + Auth0 JwtStrategy + guards
│ ├── app.controller.ts     # REST handlers (fan out to gRPC)
│ ├── app.controller.spec.ts
│ ├── app.service.ts
│ ├── auth.guard.ts         # Passport JWT (Auth0)
│ ├── jwt.strategy.ts       # JWKS-backed RS256 strategy
│ ├── ownership.guard.ts    # catalog.VerifyOwnership gate
│ ├── resolved-user.guard.ts# user.ValidateToken resolution
│ ├── roles.guard.ts        # @Roles() enforcement
│ ├── roles.decorator.ts
│ └── roles.ts              # role normalization helper
├── test/                   # jest test suites (autonomy + contracts-sync + e2e)
├── Dockerfile              # standalone (no monorepo prefix paths)
├── docker-compose.yml      # joins external maestria_network + Auth0 env
├── .github/workflows/ci.yml
└── README.md
```
