import { Module } from '@nestjs/common';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { ConfigModule } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { existsSync } from 'fs';
import { join } from 'path';
import { AppController } from './app.controller';
import { JwtStrategy } from './jwt.strategy';
import { OwnershipGuard } from './ownership.guard';
import { RolesGuard } from './roles.guard';
import { ResolvedUserGuard } from './resolved-user.guard';

// Proto files are committed in-repo at contracts/ (synced from
// maestria-grpc-contracts). PROTO_PATH can override at runtime.
//
// Three-tier resolution:
//   1. $PROTO_PATH (explicit override, used by docker-compose)
//   2. <cwd>/contracts (local dev: `npm run start:dev` from repo root)
//   3. /app/protos (Docker image, where the Dockerfile copies contracts/)
//
// Keeping the resolver inside this file (not in main.ts) means the
// gRPC clients are bound to a directory that exists at DI resolution
// time, regardless of whether the gateway is started under `npm run
// start:dev`, `docker compose up`, or raw `docker run`.
function resolveProtoPath(): string {
  const env = process.env.PROTO_PATH;
  if (env) return env;
  const devPath = join(process.cwd(), 'contracts');
  if (existsSync(devPath)) return devPath;
  return '/app/protos';
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PassportModule.register({ defaultStrategy: 'jwt' }),
    ClientsModule.register([
      {
        name: 'USER_SERVICE',
        transport: Transport.GRPC,
        options: {
          package: 'user',
          protoPath: join(resolveProtoPath(), 'user.proto'),
          url: process.env.USER_SERVICE_URL || 'localhost:50051',
        },
      },
      {
        name: 'CATALOG_SERVICE',
        transport: Transport.GRPC,
        options: {
          package: 'catalog',
          protoPath: join(resolveProtoPath(), 'catalog.proto'),
          url: process.env.CATALOG_SERVICE_URL || 'localhost:50052',
        },
      },
      {
        name: 'MEDIA_SERVICE',
        transport: Transport.GRPC,
        options: {
          package: 'media',
          protoPath: join(resolveProtoPath(), 'media.proto'),
          url: process.env.MEDIA_SERVICE_URL || 'localhost:50053',
        },
      },
      {
        name: 'ENROLLMENT_SERVICE',
        transport: Transport.GRPC,
        options: {
          package: 'enrollment',
          protoPath: join(resolveProtoPath(), 'enrollment.proto'),
          url: process.env.ENROLLMENT_SERVICE_URL || 'localhost:50054',
        },
      },
      {
        name: 'SALES_SERVICE',
        transport: Transport.GRPC,
        options: {
          package: 'sales',
          protoPath: join(resolveProtoPath(), 'sales.proto'),
          url: process.env.SALES_SERVICE_URL || 'localhost:50055',
        },
      },
    ]),
  ],
  controllers: [AppController],
  providers: [JwtStrategy, OwnershipGuard, RolesGuard, ResolvedUserGuard],
})
export class AppModule {}
