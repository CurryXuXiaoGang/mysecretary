import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LegalDocument } from './entities/legal-document.entity';
import { LegalService } from './legal.service';
import { UsersService } from '../users/users.service';
import { runWithLanguage } from '../i18n/language-context';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([LegalDocument]);

describe.skipIf(!ds)('LegalService 按语言读取', () => {
  const docs = () => ds!.getRepository(LegalDocument);
  const recordTermsConsent = vi.fn();
  let service: LegalService;

  const doc = (type: 'terms' | 'privacy', language: 'zh' | 'en', html: string, isActive = true) =>
    docs().create({ type, language, version: '2026-12-19', htmlContent: html, isActive });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE legal_documents RESTART IDENTITY');
    recordTermsConsent.mockReset();
    service = new LegalService(docs(), { recordTermsConsent } as unknown as UsersService);
  });

  it('按请求语言返回对应文档，并带上 language', async () => {
    await docs().save([doc('terms', 'zh', '中文协议'), doc('terms', 'en', 'English terms')]);
    expect(await runWithLanguage('en', () => service.getDocument('terms'))).toEqual({
      version: '2026-12-19',
      html: 'English terms',
      language: 'en',
    });
    expect(await service.getDocument('terms')).toMatchObject({ html: '中文协议', language: 'zh' });
  });

  it('请求的语言没有有效文档时回退中文，不返回 404', async () => {
    await docs().save([doc('terms', 'zh', '中文协议'), doc('terms', 'en', 'old English', false)]);
    const result = await runWithLanguage('en', () => service.getDocument('terms'));
    expect(result).toMatchObject({ html: '中文协议', language: 'zh' });
  });

  it('任何语言都没有有效文档时是 404', async () => {
    await expect(service.getDocument('privacy')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('版本接口与语言无关，只看中文文档', async () => {
    await docs().save([
      doc('terms', 'zh', 'a'),
      doc('privacy', 'zh', 'b'),
      docs().create({ type: 'terms', language: 'en', version: '2099-01-01', htmlContent: 'c', isActive: true }),
    ]);
    expect(await runWithLanguage('en', () => service.getVersion())).toEqual({
      termsVersion: '2026-12-19',
      privacyVersion: '2026-12-19',
    });
  });

  it('同意版本与语言无关：英文界面同意当前版本成功', async () => {
    await docs().save([doc('terms', 'zh', 'a'), doc('terms', 'en', 'b')]);
    await expect(runWithLanguage('en', () => service.agreeToTerms('7', '2026-12-19'))).resolves.toEqual({ success: true });
    expect(recordTermsConsent).toHaveBeenCalledWith('7', '2026-12-19');
  });

  it('版本号不对仍然是 400', async () => {
    await docs().save([doc('terms', 'zh', 'a')]);
    await expect(service.agreeToTerms('7', 'old')).rejects.toThrow('Invalid or outdated version');
  });
});
