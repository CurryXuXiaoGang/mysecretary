import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { createAppLogger } from '../../app.logger';
import { setupApp } from '../../app.setup';
import { NicknameSync } from '../../session/nickname-sync';
import { LanguageSync } from '../../session/language-sync';
import { testGuardProvider, testLanguageSync, testNicknameSync } from '../../testing/session';
import { User } from '../../users/entities/user.entity';
import { UsersController } from '../../users/users.controller';
import { UsersService } from '../../users/users.service';
import { AnalyticsController } from '../analytics.controller';
import { AnalyticsService } from '../analytics.service';
import { EventBatchLimiter } from '../rate-limit';
import { testAnalytics } from './analytics-stub';

export { analyticsOff, TEST_SUBJECT_KEY, testAnalytics } from './analytics-stub';

/** 线上同款的 HTTP 配置和登录守卫，带上报接口和设置接口；时钟只管限流 */
export async function startAnalyticsApp(ds: DataSource, clock: { now: number }, opts: { key?: string; enabled?: boolean; owners?: string[] } = {}) {
  const analytics = testAnalytics(ds, opts.key, opts.enabled);
  const ref = await Test.createTestingModule({
    controllers: [AnalyticsController, UsersController],
    providers: [
      { provide: AnalyticsService, useValue: analytics },
      { provide: EventBatchLimiter, useValue: new EventBatchLimiter(() => clock.now) },
      UsersService,
      { provide: NicknameSync, useValue: testNicknameSync(ds) },
      { provide: LanguageSync, useValue: testLanguageSync(ds) },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      testGuardProvider(ds, { owners: opts.owners }),
    ],
  }).compile();
  const app = ref.createNestApplication<NestExpressApplication>({ logger: createAppLogger({ LOG_FORMAT: 'json' }) });
  setupApp(app);
  await app.listen(0);
  return { app, analytics, url: await app.getUrl() };
}
