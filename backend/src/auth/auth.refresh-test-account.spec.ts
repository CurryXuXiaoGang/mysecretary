/**
 * 补充测试：测试账户的刷新令牌应当有效（Task 1 的 isSessionRevoked 对 isTest 账户放行）。
 * 仅装配 AuthService 本身，参照 auth.service.spec.ts 中 refreshTokens 的装配方式。
 */
import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from './testing/test-db';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { isSessionRevoked } from './session.util';

// 这组测试直接调用 isSessionRevoked（和 AuthService.refreshTokens 的核心路径），
// 无需起完整 HTTP 应用；只需要一个带 isTest 字段的 user 对象即可。

describe('测试账户刷新令牌：isSessionRevoked 对 isTest 账户放行', () => {
  it('isTest 为真、status 为 1、email 为 null 时 isSessionRevoked 返回 false', () => {
    const user = { email: null, status: 1, passwordUpdatedAt: null, isTest: true };
    expect(isSessionRevoked(user, 1_000)).toBe(false);
  });

  it('isTest 为真但 status 不为 1 时仍然被拒绝', () => {
    const user = { email: null, status: 2, passwordUpdatedAt: null, isTest: true };
    expect(isSessionRevoked(user, 1_000)).toBe(true);
  });

  it('isTest 为假、email 为 null 时仍然被拒绝（旧 WeChat 账号回归保护）', () => {
    const user = { email: null, status: 1, passwordUpdatedAt: null, isTest: false };
    expect(isSessionRevoked(user, 1_000)).toBe(true);
  });
});

// 以下是连库版本：通过 AuthService.refreshTokens 验证完整路径
const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

describe.skipIf(!ds)('测试账户刷新令牌：AuthService.refreshTokens 完整路径（连库）', () => {
  // 动态导入避免在无库时报错
  let AuthService: typeof import('./auth.service').AuthService;
  let service: import('./auth.service').AuthService;
  let jwtService: JwtService;

  beforeAll(async () => {
    ({ AuthService } = await import('./auth.service'));
    jwtService = new JwtService({ secret: 'test-secret', signOptions: { expiresIn: '30d' } });

    // 最小化 stub：只给 refreshTokens 需要的依赖
    const userRepo = ds!.getRepository(User);
    // CreditService 和 VerificationCodeService 在 refreshTokens 中不被用到，传入最小 stub
    service = new AuthService(
      userRepo,
      jwtService,
      { get: (_k: string, fb?: unknown) => fb } as never,
      { hasBalance: async () => true } as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query(
      'TRUNCATE auth_verification_codes, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_feishu_notes_targets, users RESTART IDENTITY CASCADE',
    );
  });

  it('测试账户的刷新令牌返回新令牌对', async () => {
    // 直接插入一个 is_test=true、email=null、status=1 的账户
    const rows = await ds!.query(
      `INSERT INTO users (is_test, email, password_hash, nickname, timezone, language)
       VALUES (true, null, null, '测试账户', 'Asia/Shanghai', 'zh')
       RETURNING id`,
    );
    const testUserId = String(rows[0].id);
    const { refreshToken } = service.generateTokens({ id: testUserId } as User);

    const pair = await service.refreshTokens(refreshToken);

    expect(pair.accessToken).toBeTruthy();
    expect(pair.refreshToken).toBeTruthy();
  });

  it('测试账户 status 不为 1 时刷新被拒绝（401）', async () => {
    const rows = await ds!.query(
      `INSERT INTO users (is_test, email, password_hash, nickname, timezone, language, status)
       VALUES (true, null, null, '测试账户', 'Asia/Shanghai', 'zh', 2)
       RETURNING id`,
    );
    const testUserId = String(rows[0].id);
    const { refreshToken } = service.generateTokens({ id: testUserId } as User);

    const err = await service.refreshTokens(refreshToken).catch((e) => e);
    expect(err.getStatus()).toBe(401);
  });
});
