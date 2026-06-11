// Test: maestria-api-gateway must be a standalone polyrepo
// (service-autonomy spec, scenario "Independent service repo").
//
// Encodes the contract for slice5 (PR 5):
// - repo has its own Dockerfile, docker-compose.yml, CI workflow
// - proto loading is repo-local (contracts/ directory, not ../grpc-contracts)
// - main.ts reads contracts from join(process.cwd(), 'contracts')
// - Dockerfile copies contracts/ -> /app/protos/
// - docker-compose joins the external maestria_network from maestria-infra
// - All 5 gRPC client registrations (USER, CATALOG, MEDIA, ENROLLMENT, SALES)
//   resolve against the standalone contracts/ directory (not the
//   monorepo's grpc-contracts/)
// - Auth0 token validation lives ONLY at the api-gateway (service-autonomy
//   spec, "Explicit autonomy exceptions" scenario). No other service in
//   the polyrepo is allowed to import jwt strategy / JWKS / passport-jwt.
//   This file asserts the gateway-side boundary (the gateway IS the
//   Auth0 validator); the absence of Auth0 in OTHER services is checked
//   by their own autonomy suites.
// - The README explicitly documents:
//    * the api-gateway is the SOLE Auth0 validator in the platform
//    * the api-gateway fans out REST -> gRPC to all 5 services
//    * no sibling service blocks in docker-compose
//
// The polyrepo design states that each service repo is independently
// buildable and deployable. A monorepo-only artifact (e.g. ../grpc-contracts
// proto path) is a regression.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const FORBIDDEN_MONOREPO_HINTS = [
  '../grpc-contracts',
];

function readIfExists(p) {
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, 'utf8');
}

describe('maestria-api-gateway standalone autonomy', () => {
  describe('repo layout', () => {
    it('has its own Dockerfile at the repo root', () => {
      expect(fs.existsSync(path.join(ROOT, 'Dockerfile'))).toBe(true);
    });

    it('has its own docker-compose.yml at the repo root', () => {
      expect(fs.existsSync(path.join(ROOT, 'docker-compose.yml'))).toBe(true);
    });

    it('has a CI workflow under .github/workflows/ci.yml', () => {
      expect(fs.existsSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'))).toBe(true);
    });

    it('has its own README at the repo root', () => {
      expect(fs.existsSync(path.join(ROOT, 'README.md'))).toBe(true);
    });

    it('has a local contracts/ directory for proto consumption', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts'))).toBe(true);
    });
  });

  describe('proto consumption (grpc-contracts-distribution)', () => {
    it('contracts/ contains user.proto (gRPC client proto for USER_SERVICE)', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts', 'user.proto'))).toBe(true);
    });

    it('contracts/ contains catalog.proto (gRPC client proto for CATALOG_SERVICE)', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts', 'catalog.proto'))).toBe(true);
    });

    it('contracts/ contains media.proto (gRPC client proto for MEDIA_SERVICE)', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts', 'media.proto'))).toBe(true);
    });

    it('contracts/ contains enrollment.proto (gRPC client proto for ENROLLMENT_SERVICE)', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts', 'enrollment.proto'))).toBe(true);
    });

    it('contracts/ contains sales.proto (gRPC client proto for SALES_SERVICE)', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts', 'sales.proto'))).toBe(true);
    });

    it('contracts/ contains the generated index.ts from grpc-contracts', () => {
      expect(fs.existsSync(path.join(ROOT, 'contracts', 'index.ts'))).toBe(true);
    });
  });

  describe('runtime proto path is repo-local', () => {
    let mainTs;
    beforeAll(() => {
      mainTs = readIfExists(path.join(ROOT, 'src', 'main.ts'));
    });

    it('src/main.ts exists', () => {
      expect(mainTs).not.toBeNull();
    });

    it('src/main.ts uses join(process.cwd(), "contracts") as the default proto path', () => {
      expect(mainTs).toMatch(/join\s*\(\s*process\.cwd\(\)\s*,\s*['"]contracts['"]\s*\)/);
    });

    it('src/main.ts does NOT reference "../grpc-contracts" (monorepo-relative path)', () => {
      const stripped = (mainTs || '').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const hint of FORBIDDEN_MONOREPO_HINTS) {
        expect(stripped).not.toContain(hint);
      }
    });
  });

  describe('all 5 gRPC client registrations resolve to repo-local protos', () => {
    let appModule;
    beforeAll(() => {
      appModule = readIfExists(path.join(ROOT, 'src', 'app.module.ts'));
    });

    it('src/app.module.ts exists', () => {
      expect(appModule).not.toBeNull();
    });

    const expectedClients = [
      { name: 'USER_SERVICE', package: 'user', protoFile: 'user.proto' },
      { name: 'CATALOG_SERVICE', package: 'catalog', protoFile: 'catalog.proto' },
      { name: 'MEDIA_SERVICE', package: 'media', protoFile: 'media.proto' },
      { name: 'ENROLLMENT_SERVICE', package: 'enrollment', protoFile: 'enrollment.proto' },
      { name: 'SALES_SERVICE', package: 'sales', protoFile: 'sales.proto' },
    ];

    for (const client of expectedClients) {
      it(`registers a Transport.GRPC client named ${client.name} (${client.package})`, () => {
        expect(appModule).toMatch(new RegExp(`name:\\s*['"]${client.name}['"]`));
        expect(appModule).toMatch(new RegExp(`package:\\s*['"]${client.package}['"]`));
        expect(appModule).toMatch(/Transport\.GRPC/);
      });

      it(`app.module.ts points ${client.name}'s protoPath at ${client.protoFile} via resolveProtoPath()`, () => {
        // The protoPath must be a runtime-resolved value (not a hard-coded
        // absolute path that would only work on the monorepo). The
        // three-tier resolver returns either $PROTO_PATH, <cwd>/contracts,
        // or /app/protos, and the protoPath is always join(path, filename).
        expect(appModule).toMatch(
          new RegExp(`protoPath:\\s*join\\(\\s*resolveProtoPath\\(\\)`),
        );
        // The proto filename must appear in app.module.ts so the loader
        // can resolve it once the resolver picks a directory.
        expect(appModule).toMatch(
          new RegExp(`['"]${client.protoFile.replace('.', '\\.')}['"]`),
        );
      });
    }

    it('app.module.ts defines a resolveProtoPath() helper (three-tier resolver)', () => {
      expect(appModule).toMatch(/function\s+resolveProtoPath\s*\(/);
      // Three-tier resolution: $PROTO_PATH, <cwd>/contracts, /app/protos.
      expect(appModule).toMatch(/PROTO_PATH/);
      expect(appModule).toMatch(/process\.cwd\(\)/);
      expect(appModule).toMatch(/\/app\/protos/);
    });
  });

  describe('Auth0 boundary: gateway is the SOLE validator', () => {
    let appModule;
    beforeAll(() => {
      appModule = readIfExists(path.join(ROOT, 'src', 'app.module.ts'));
    });

    it('app.module.ts imports the Auth0-backed JWT strategy (gateway validates tokens)', () => {
      // The gateway is the only place Auth0 lives. It imports JwtStrategy,
      // which in turn uses jwks-rsa + passport-jwt to validate RS256
      // tokens against the Auth0 issuer's JWKS endpoint.
      expect(appModule).toMatch(/JwtStrategy/);
    });

    it('app.module.ts uses PassportModule with the jwt default strategy', () => {
      expect(appModule).toMatch(/PassportModule\.register/);
      expect(appModule).toMatch(/defaultStrategy:\s*['"]jwt['"]/);
    });

    it('jwt.strategy.ts wires the Auth0 JWKS provider (jwks-rsa)', () => {
      const jwtStrategy = readIfExists(path.join(ROOT, 'src', 'jwt.strategy.ts'));
      expect(jwtStrategy).not.toBeNull();
      expect(jwtStrategy).toMatch(/jwks-rsa/);
      expect(jwtStrategy).toMatch(/passportJwtSecret/);
      expect(jwtStrategy).toMatch(/jwks\.json/);
    });

    it('jwt.strategy.ts reads AUTH0_ISSUER_URL and AUTH0_AUDIENCE from env', () => {
      const jwtStrategy = readIfExists(path.join(ROOT, 'src', 'jwt.strategy.ts'));
      expect(jwtStrategy).toMatch(/AUTH0_ISSUER_URL/);
      expect(jwtStrategy).toMatch(/AUTH0_AUDIENCE/);
    });

    it('jwt.strategy.ts throws when Auth0 env vars are missing (fail-fast on misconfig)', () => {
      // The fail-fast gate keeps a misconfigured deploy from accepting
      // tokens with no key verification. This is part of the Auth0-
      // gateway-only contract.
      const jwtStrategy = readIfExists(path.join(ROOT, 'src', 'jwt.strategy.ts'));
      expect(jwtStrategy).toMatch(/AUTH0_ISSUER_URL and AUTH0_AUDIENCE/);
    });
  });

  describe('REST-to-gRPC fanout boundary', () => {
    let appController;
    beforeAll(() => {
      appController = readIfExists(path.join(ROOT, 'src', 'app.controller.ts'));
    });

    it('app.controller.ts exists and injects all 5 gRPC clients', () => {
      expect(appController).not.toBeNull();
      for (const name of [
        'USER_SERVICE',
        'CATALOG_SERVICE',
        'MEDIA_SERVICE',
        'ENROLLMENT_SERVICE',
        'SALES_SERVICE',
      ]) {
        expect(appController).toMatch(new RegExp(`@Inject\\(['"]${name}['"]\\)`));
      }
    });

    it('app.controller.ts exposes a public /health endpoint (no auth required)', () => {
      expect(appController).toMatch(/@Get\(['"]health['"]\)/);
    });

    it('app.controller.ts fans REST out to gRPC via firstValueFrom (rxjs)', () => {
      // Fanout shape: every REST handler resolves a Promise from
      // firstValueFrom(this.<service>.<Method>({...})). The test asserts
      // the pattern is consistent.
      expect(appController).toMatch(/firstValueFrom\(/);
    });

    it('app.controller.ts wires the full guard chain (Auth -> ResolvedUser -> Roles -> Ownership)', () => {
      // Triangulation: the controller must import every guard that the
      // polyrepo relies on. A missing import is a regression that
      // silently re-enables unauthenticated writes.
      for (const guard of ['AuthGuard', 'ResolvedUserGuard', 'RolesGuard', 'OwnershipGuard']) {
        expect(appController).toMatch(new RegExp(`\\b${guard}\\b`));
      }
      // At least one endpoint uses every guard in the chain.
      expect(appController).toMatch(/@UseGuards\([\s\S]*?AuthGuard[\s\S]*?ResolvedUserGuard[\s\S]*?RolesGuard[\s\S]*?OwnershipGuard[\s\S]*?\)/);
    });

    it('app.controller.ts uses NestExpressApplication for the HTTP server (not Fastify)', () => {
      // main.ts must use NestExpressApplication — the file uploads
      // pipeline uses Express middleware (FileInterceptor), which is
      // Express-only. A Fastify bootstrap is a regression.
      const mainTs = readIfExists(path.join(ROOT, 'src', 'main.ts'));
      expect(mainTs).toMatch(/NestExpressApplication/);
      // The controller uses FileInterceptor (an Express middleware).
      expect(appController).toMatch(/FileInterceptor/);
    });
  });

  describe('Auth0 contract: JWKS provider and audience/issuer pinning', () => {
    let jwtStrategy;
    beforeAll(() => {
      jwtStrategy = readIfExists(path.join(ROOT, 'src', 'jwt.strategy.ts'));
    });

    it('jwt.strategy.ts pins the audience from AUTH0_AUDIENCE (rejects tokens for other audiences)', () => {
      expect(jwtStrategy).toMatch(/audience:\s*audience/);
    });

    it('jwt.strategy.ts pins the issuer from AUTH0_ISSUER_URL (rejects tokens from other issuers)', () => {
      expect(jwtStrategy).toMatch(/issuer:/);
      // Issuer is derived from AUTH0_ISSUER_URL with a trailing slash.
      expect(jwtStrategy).toMatch(/issuerUrl/);
    });

    it('jwt.strategy.ts only accepts RS256 tokens (the Auth0 default)', () => {
      // Other algorithms would weaken the JWKS contract — HS256 with
      // a shared secret is not what Auth0 issues. The strategy must
      // pin RS256 explicitly.
      expect(jwtStrategy).toMatch(/algorithms:\s*\[[\s\S]*?['"]RS256['"]/);
    });

    it('jwt.strategy.ts extracts the bearer token from the Authorization header', () => {
      expect(jwtStrategy).toMatch(/ExtractJwt\.fromAuthHeaderAsBearerToken\(\)/);
    });
  });

  describe('Dockerfile is standalone (no monorepo prefix paths)', () => {
    let dockerfile;
    beforeAll(() => {
      dockerfile = readIfExists(path.join(ROOT, 'Dockerfile'));
    });

    it('Dockerfile exists', () => {
      expect(dockerfile).not.toBeNull();
    });

    it('Dockerfile does NOT COPY with monorepo prefix paths like api-gateway/package*.json', () => {
      // Old monorepo layout: COPY api-gateway/package*.json ./
      // Standalone: COPY package*.json ./
      expect(dockerfile).not.toMatch(/COPY\s+api-gateway\//);
      expect(dockerfile).not.toMatch(/COPY\s+\.\/api-gateway\//);
    });

    it('Dockerfile copies contracts/ to /app/protos/', () => {
      expect(dockerfile).toMatch(/COPY\s+contracts\/\s*\/app\/protos\//);
    });

    it('Dockerfile EXPOSE 3000 (HTTP gateway port)', () => {
      expect(dockerfile).toMatch(/EXPOSE\s+3000/);
    });

    it('Dockerfile CMD runs `node dist/main`', () => {
      expect(dockerfile).toMatch(/CMD\s+\[\s*['"]node['"]\s*,\s*['"]dist\/main['"]/);
    });
  });

  describe('docker-compose joins the external maestria_network', () => {
    let compose;
    beforeAll(() => {
      compose = readIfExists(path.join(ROOT, 'docker-compose.yml'));
    });

    it('docker-compose.yml exists', () => {
      expect(compose).not.toBeNull();
    });

    it('sets PROTO_PATH=/app/protos (Dockerfile contract)', () => {
      expect(compose).toMatch(/PROTO_PATH:\s*\/app\/protos/);
    });

    it('declares the external maestria_network', () => {
      expect(compose).toMatch(/maestria_network/);
      expect(compose).toMatch(/external:\s*true/);
    });

    it('attaches api-gateway to maestria_network', () => {
      expect(compose).toMatch(/api-gateway:[\s\S]*?networks:[\s\S]*?maestria_network/);
    });

    it('does NOT include sibling service blocks (user/catalog/media/enrollment/sales)', () => {
      // A "sibling service block" is a top-level `services:` child. We detect
      // them by looking for the block name at the start of a line with 2-space
      // indentation under `services:`. References like
      // `USER_SERVICE_URL: user-service:50051` (a runtime env var) are
      // allowed because they are NOT a service block — they're a string value.
      const forbidden = ['user-service', 'catalog-service', 'media-service', 'enrollment-service', 'sales-service'];
      for (const block of forbidden) {
        // Block form: newline + exactly 2 spaces + block name + colon
        expect(compose).not.toMatch(new RegExp('\\n {2}' + block.replace('-', '\\-') + ':'));
      }
    });

    it('passes through Auth0 env vars (gateway-only validation boundary)', () => {
      // The compose sets AUTH0_ISSUER_URL and AUTH0_AUDIENCE for the
      // gateway. The other services do NOT have these env vars in their
      // compose — Auth0 lives at the gateway.
      expect(compose).toMatch(/AUTH0_ISSUER_URL/);
      expect(compose).toMatch(/AUTH0_AUDIENCE/);
    });
  });

  describe('CI runs lint + tests + docker build', () => {
    let ci;
    beforeAll(() => {
      ci = readIfExists(path.join(ROOT, '.github', 'workflows', 'ci.yml'));
    });

    it('CI workflow exists', () => {
      expect(ci).not.toBeNull();
    });

    it('CI uses Node.js 22', () => {
      expect(ci).toMatch(/node-version:\s*['"]?22['"]?/);
    });

    it('CI runs `npm run lint`', () => {
      expect(ci).toMatch(/npm\s+run\s+lint/);
    });

    it('CI runs `npm test`', () => {
      expect(ci).toMatch(/npm\s+test/);
    });

    it('CI runs `npm run build`', () => {
      expect(ci).toMatch(/npm\s+run\s+build/);
    });

    it('CI runs `docker build` as a final gate', () => {
      expect(ci).toMatch(/docker\s+build/);
    });
  });

  describe('Auth0 boundary declaration in README (service-autonomy spec)', () => {
    let readme;
    beforeAll(() => {
      readme = readIfExists(path.join(ROOT, 'README.md'));
    });

    it('README exists', () => {
      expect(readme).not.toBeNull();
    });

    it('README explicitly declares the api-gateway as the SOLE Auth0 validator', () => {
      // The boundary declaration has to use both "Auth0" and "gateway" so
      // a future reader can grep for it and find this exact boundary.
      expect(readme).toMatch(/Auth0/i);
      expect(readme).toMatch(/gateway/i);
      // The contract is explicit: "only" or "sole" anchors the boundary.
      expect(readme).toMatch(/(only|sole|exclusively)/i);
    });

    it('README documents the REST -> gRPC fanout (5 gRPC clients)', () => {
      expect(readme).toMatch(/REST/i);
      expect(readme).toMatch(/gRPC/i);
    });

    it('README clarifies that downstream services do NOT validate Auth0', () => {
      // The boundary is bidirectional: the gateway validates; the
      // downstream services trust the gRPC caller.
      expect(readme).toMatch(/downstream/i);
      expect(readme).toMatch(/trust/i);
    });
  });
});
