import { describe, it, expect } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { AlipayService, REQUIRED_ALIPAY_SETTINGS } from './alipay.service';
import { fakeConfig, validSettings, AlipaySettings } from './testing/alipay-test-kit';

// 走真正的依赖注入：provider 在 compile() 时构造，构造失败就等于应用启动失败
const boot = (mode: string, settings: AlipaySettings) =>
  Test.createTestingModule({
    providers: [AlipayService, { provide: ConfigService, useValue: fakeConfig(mode, settings) }],
  }).compile();

describe('AlipayService wiring at application start', () => {
  it('starts in development billing mode with no payment configuration at all', async () => {
    const moduleRef = await boot('dev_test', {});
    expect(moduleRef.get(AlipayService).enabled).toBe(false);
  });

  it('starts in production billing mode with a complete configuration', async () => {
    const moduleRef = await boot('production', validSettings());
    expect(moduleRef.get(AlipayService).enabled).toBe(true);
  });

  it.each(REQUIRED_ALIPAY_SETTINGS)('does not start in production billing mode without alipay.%s, and names exactly that setting', async (missing) => {
    const settings = { ...validSettings(), [missing]: undefined };
    const error = await boot('production', settings).then(
      () => null,
      (e: Error) => e,
    );
    expect(error).not.toBeNull();
    expect(error!.message).toContain(`alipay.${missing}`);
    for (const other of REQUIRED_ALIPAY_SETTINGS.filter((k) => k !== missing)) expect(error!.message).not.toContain(`alipay.${other}`);
    // 错误信息里不带任何配置值
    expect(error!.message).not.toContain(validSettings().notify_url!);
  });

  it('treats a missing app.mode as production (the safe default)', async () => {
    const config = { get: (key: string, fallback?: unknown) => (key.startsWith('alipay.') ? undefined : fallback) } as unknown as ConfigService;
    await expect(Test.createTestingModule({ providers: [AlipayService, { provide: ConfigService, useValue: config }] }).compile()).rejects.toThrow(/alipay\.app_id/);
  });
});
