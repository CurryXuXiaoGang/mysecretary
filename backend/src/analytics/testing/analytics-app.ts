import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { createAppLogger } from '../../app.logger';
import { setupApp } from '../../app.setup';
import { NicknameSync } from '../../session/nickname-sync';
import { testGuardProvider, testNicknameSync } from '../../testing/session';
import { User } from '../../users/entities/user.entity';
import { UsersController } from '../../users/users.controller';
import { UsersService } from '../../users/users.service';
import { AnalyticsController } from '../analytics.controller';
import { AnalyticsService } from '../analytics.service';
import { EventBatchLimiter } from '../rate-limit';

export const TEST_SUBJECT_KEY = 'test-subject-key';

/** 接真库的写入口；不传密钥就是没配（功能关闭） */
export const testAnalytics = (ds: DataSource, key?: string) =>
  new AnalyticsService(new ConfigService({ analytics: { subject_key: key } }), ds);

/** 只关心别的功能的测试用：功能关闭的写入口 */
export const analyticsOff = (ds: DataSource) => ({ provide: AnalyticsService, useValue: testAnalytics(ds) });

/** 线上同款的 HTTP 配置和登录守卫，带上报接口和设置接口；时钟只管限流 */
export async function startAnalyticsApp(ds: DataSource, clock: { now: number }, opts: { key?: string; owners?: string[] } = {}) {
  const analytics = testAnalytics(ds, opts.key);
  const ref = await Test.createTestingModule({
    controllers: [AnalyticsController, UsersController],
    providers: [
      { provide: AnalyticsService, useValue: analytics },
      { provide: EventBatchLimiter, useValue: new EventBatchLimiter(() => clock.now) },
      UsersService,
      { provide: NicknameSync, useValue: testNicknameSync(ds) },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      testGuardProvider(ds, { owners: opts.owners }),
    ],
  }).compile();
  const app = ref.createNestApplication<NestExpressApplication>({ logger: createAppLogger({ LOG_FORMAT: 'json' }) });
  setupApp(app);
  await app.listen(0);
  return { app, analytics, url: await app.getUrl() };
}
