import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'fs';
import { join } from 'path';
import { AppModule } from './app.module';

// Proto files are committed in-repo at contracts/ (synced from
// maestria-grpc-contracts). PROTO_PATH can override at runtime.
//
// The api-gateway is the polyrepo's REST entrypoint. Unlike the
// downstream gRPC services, this process is an HTTP server
// (NestExpressApplication) that fans out to gRPC clients, so the
// proto files are loaded by the gRPC client loader, not by
// `NestFactory.createMicroservice`. The proto path is therefore
// resolved in src/app.module.ts (via the same three-tier resolver
// as the downstream services) and applied to each
// `ClientsModule.register({ ... options: { protoPath } })` entry.
//
// Resolution order for the proto path (kept identical to the
// downstream services so the contract is uniform across the platform):
//   1. $PROTO_PATH (explicit override, used by docker-compose)
//   2. <cwd>/contracts (local dev: `npm run start:dev` from repo root)
//   3. /app/protos (Docker image, where the Dockerfile copies contracts/)
//
// This three-tier shape is what makes `docker run` self-bootstrapping —
// the gateway starts cleanly with no env vars set. PROTO_PATH still
// wins when set, so docker-compose and any other orchestrator can
// override.
function resolveProtoPath(): string {
  const env = process.env.PROTO_PATH;
  if (env) return env;
  const devPath = join(process.cwd(), 'contracts');
  if (existsSync(devPath)) return devPath;
  // Docker image: contracts/ is laid out at /app/protos/ by the
  // standalone Dockerfile. This is the raw-`docker run` fallback.
  return '/app/protos';
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix('v1');
  app.enableCors();

  // The api-gateway owns the local uploads/ directory for the cover
  // image + lesson video flow. The downstream catalog service is
  // the long-term owner of the actual blob storage (S3/MinIO via
  // maestria-media-service); the local fs flow is preserved in this
  // slice per the platform-architecture design ("local+presigned
  // flow preserved").
  const uploadsDir = join(process.cwd(), 'uploads');
  if (!existsSync(uploadsDir)) {
    const { mkdirSync } = await import('fs');
    mkdirSync(uploadsDir);
  }

  app.useStaticAssets(uploadsDir, {
    prefix: '/uploads/',
  });

  await app.listen(3000);
  console.log(`API Gateway running on http://localhost:3000/v1 (protoPath=${resolveProtoPath()})`);
}
bootstrap();
