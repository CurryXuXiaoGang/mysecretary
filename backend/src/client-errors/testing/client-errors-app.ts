import { APP_GUARD, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createAppLogger } from '../../app.logger';
import { setupApp } from '../../app.setup';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { SessionService } from '../../session/session.service';
import { sessionConfig } from '../../testing/session';
import { ClientErrorsModule } from '../client-errors.module';
import { ClientErrorLimiter } from '../rate-limit';

export const sample = (over: Record<string, unknown> = {}) => ({
  platform: 'android',
  type: 'StateError',
  frames: [{ fn: 'ChatPage.build', file: 'package:mysecretary/pages/chat/chat_page.dart', line: 12, col: 5 }],
  page: '/task/:id',
  appVersion: '1.0.0+12',
  occurredAt: '2026-12-29T01:02:03.000Z',
  ...over,
});

/** 线上同款的 HTTP 配置、登录守卫和 JSON 日志；时钟可以拨 */
export async function startClientErrorsApp(clock: { now: number }, webDir: string) {
  process.env.WEB_DIR = webDir;
  const ref = await Test.createTestingModule({
    imports: [ClientErrorsModule],
    providers: [
      { provide: APP_GUARD, useFactory: (r: Reflector) => new JwtAuthGuard(r, {} as SessionService, sessionConfig()), inject: [Reflector] },
    ],
  })
    .overrideProvider(ClientErrorLimiter)
    .useValue(new ClientErrorLimiter(() => clock.now))
    .compile();
  const app = ref.createNestApplication<NestExpressApplication>({ logger: createAppLogger({ LOG_FORMAT: 'json' }) });
  setupApp(app);
  await app.listen(0);
  delete process.env.WEB_DIR;
  return { app, url: await app.getUrl() };
}
