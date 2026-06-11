import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

// AppController injects 5 gRPC client proxies (USER_SERVICE,
// CATALOG_SERVICE, MEDIA_SERVICE, ENROLLMENT_SERVICE,
// SALES_SERVICE). The default `useValue: {}` provider is enough to
// satisfy DI for the shape tests below — none of the gRPC methods
// are actually invoked, so we don't need a real ClientGrpc transport
// in the unit suite. The end-to-end behavior (auth, role guards,
// ownership, gRPC fanout) is covered by test/app.e2e-spec.ts.
describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        { provide: 'USER_SERVICE', useValue: {} },
        { provide: 'CATALOG_SERVICE', useValue: {} },
        { provide: 'MEDIA_SERVICE', useValue: {} },
        { provide: 'ENROLLMENT_SERVICE', useValue: {} },
        { provide: 'SALES_SERVICE', useValue: {} },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('health', () => {
    it('should return ok status', () => {
      expect(appController.health()).toEqual({ status: 'ok' });
    });
  });
});
