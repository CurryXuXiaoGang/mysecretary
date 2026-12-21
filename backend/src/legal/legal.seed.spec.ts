import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { LegalDocument } from './entities/legal-document.entity';
import { LegalSeed, LEGAL_CURRENT_VERSION } from './legal.seed';
import { LegalService } from './legal.service';
import { UsersService } from '../users/users.service';
import { runWithLanguage } from '../i18n/language-context';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 20_000 });

const ds: DataSource | null = await createTestDataSource([LegalDocument]);

describe.skipIf(!ds)('LegalSeed', () => {
  const docs = () => ds!.getRepository(LegalDocument);
  const seedFile = (type: string, language = 'zh') => fs.readFileSync(path.join(__dirname, 'seeds', `${type}.${language}.html`), 'utf8');
  const run = () => new LegalSeed(docs()).onModuleInit();
  const activeOf = (type: 'terms' | 'privacy', language = 'zh') => docs().find({ where: { type, language, isActive: true } });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('TRUNCATE legal_documents RESTART IDENTITY');
  });

  it('seeds both documents at the current version when the table is empty', async () => {
    await run();

    for (const type of ['terms', 'privacy'] as const) {
      for (const language of ['zh', 'en'] as const) {
        const active = await activeOf(type, language);
        expect(active).toHaveLength(1);
        expect(active[0].version).toBe(LEGAL_CURRENT_VERSION);
        expect(active[0].htmlContent).toBe(seedFile(type, language));
      }
    }
    expect(await docs().count()).toBe(4);
  });

  it('upgrades an existing database: old version is kept but deactivated, new version becomes the only active one', async () => {
    await docs().save([
      docs().create({ type: 'terms', language: 'zh', version: '2026-10-17', htmlContent: 'OLD TERMS (wechat)', isActive: true }),
      docs().create({ type: 'privacy', language: 'zh', version: '2026-10-17', htmlContent: 'OLD PRIVACY (wechat)', isActive: true }),
    ]);

    await run();

    for (const type of ['terms', 'privacy'] as const) {
      const active = await activeOf(type, 'zh');
      expect(active).toHaveLength(1);
      expect(active[0].version).toBe(LEGAL_CURRENT_VERSION);
      expect(active[0].htmlContent).toBe(seedFile(type, 'zh'));
      const old = await docs().findOneByOrFail({ type, version: '2026-10-17' });
      expect(old.isActive).toBe(false);
      expect(old.htmlContent).toContain('OLD');
    }
    expect(await docs().count()).toBe(6);
  });

  it('does not write anything when the current version is already active', async () => {
    await run();
    await run();
    await run();
    expect(await docs().count()).toBe(4);
  });

  it('upgrades only the type whose active version is out of date', async () => {
    await docs().save([
      docs().create({ type: 'terms', language: 'zh', version: LEGAL_CURRENT_VERSION, htmlContent: 'KEEP ME', isActive: true }),
      docs().create({ type: 'privacy', language: 'zh', version: '2026-10-17', htmlContent: 'OLD PRIVACY', isActive: true }),
    ]);

    await run();

    expect((await activeOf('terms'))[0].htmlContent).toBe('KEEP ME');
    expect((await activeOf('privacy'))[0].version).toBe(LEGAL_CURRENT_VERSION);
    expect(await docs().count()).toBe(5);
  });

  it('只补发缺少的英文版：版本号不变，不动中文记录', async () => {
    await docs().save([
      docs().create({ type: 'terms', language: 'zh', version: LEGAL_CURRENT_VERSION, htmlContent: 'KEEP ZH TERMS', isActive: true }),
      docs().create({ type: 'privacy', language: 'zh', version: LEGAL_CURRENT_VERSION, htmlContent: 'KEEP ZH PRIVACY', isActive: true }),
    ]);

    await run();

    expect((await activeOf('terms'))[0].htmlContent).toBe('KEEP ZH TERMS');
    expect((await activeOf('privacy'))[0].htmlContent).toBe('KEEP ZH PRIVACY');
    for (const type of ['terms', 'privacy'] as const) {
      const en = await activeOf(type, 'en');
      expect(en).toHaveLength(1);
      expect(en[0].version).toBe(LEGAL_CURRENT_VERSION);
    }
    expect(await docs().count()).toBe(4);
  });

  it('seeded English docs: LegalService returns language:en with LEGAL_CURRENT_VERSION matching zh', async () => {
    await run();
    const recordTermsConsent = vi.fn();
    const service = new LegalService(docs(), { recordTermsConsent } as unknown as UsersService);

    for (const type of ['terms', 'privacy'] as const) {
      const enResult = await runWithLanguage('en', () => service.getDocument(type));
      const zhResult = await service.getDocument(type);
      expect(enResult.language).toBe('en');
      expect(enResult.version).toBe(LEGAL_CURRENT_VERSION);
      expect(enResult.version).toBe(zhResult.version);
    }

    const version = await service.getVersion();
    expect(version.termsVersion).toBe(LEGAL_CURRENT_VERSION);
    expect(version.privacyVersion).toBe(LEGAL_CURRENT_VERSION);
  });
});
