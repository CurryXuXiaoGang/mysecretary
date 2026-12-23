import { describe, it, expect, vi } from 'vitest';
import { AuthController } from './auth.controller';
import type { AuthService } from './auth.service';
import type { TestAccountOwners } from '../test-account/test-account-owners';

const user = { id: '7', nickname: 'a', language: 'zh', timezone: 'Asia/Shanghai', isTest: false };
const authService = {
  login: vi.fn().mockResolvedValue({ accessToken: 'a', refreshToken: 'r', user, isNew: false }),
} as unknown as AuthService;
const dto = { email: 'a@example.com', password: 'Passw0rd1' };

describe('POST /auth/login 响应里的测试账户标记', () => {
  it('名单内的用户：canUseTestAccount 为真，isTestAccount 为假', async () => {
    const controller = new AuthController(authService, { includes: (id: string) => id === '7' } as unknown as TestAccountOwners);
    const res = await controller.login(dto);
    expect(res.user).toMatchObject({ isTestAccount: false, canUseTestAccount: true });
  });

  it('名单外的用户：两个都为假', async () => {
    const controller = new AuthController(authService, { includes: () => false } as unknown as TestAccountOwners);
    const res = await controller.login(dto);
    expect(res.user).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });

  it('没有注入名单（旧的测试装配）：canUseTestAccount 为假', async () => {
    const res = await new AuthController(authService).login(dto);
    expect(res.user).toMatchObject({ isTestAccount: false, canUseTestAccount: false });
  });
});
