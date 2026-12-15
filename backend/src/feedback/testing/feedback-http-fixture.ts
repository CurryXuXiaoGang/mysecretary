import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { setupApp } from '../../app.setup';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User } from '../../users/entities/user.entity';
import { UserFeedback } from '../entities/user-feedback.entity';
import { FeedbackController } from '../feedback.controller';
import { FeedbackService } from '../feedback.service';

export const FEEDBACK_ENTITIES = [User, UserFeedback];

// 用线上同款的 HTTP 配置（setupApp）和真实的全局登录守卫起一个只含反馈控制器的应用，数据库是测试库。
// 这里刻意不注册任何同步组件：提交接口不依赖它们。
export async function createFeedbackApp(ds: DataSource) {
  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({})],
    controllers: [FeedbackController],
    providers: [
      FeedbackService,
      { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);

  const jwt = moduleRef.get(JwtService);
  return {
    app,
    baseUrl: await app.getUrl(),
    // 与 JwtAuthGuard 默认读取的 jwt.secret 一致
    tokenFor: (userId: string) => jwt.sign({ sub: userId }, { secret: 'default-secret' }),
  };
}

// 清空并建两个用户，返回他们的编号
export async function resetFeedbackDb(ds: DataSource): Promise<[string, string]> {
  await ds.query('TRUNCATE user_feedback, users RESTART IDENTITY CASCADE');
  const ids: string[] = [];
  for (const email of ['a@example.com', 'b@example.com']) {
    const rows = await ds.query(`INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`, [email]);
    ids.push(String(rows[0].id));
  }
  return [ids[0], ids[1]];
}
