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

describe('legal seed content', () => {
  const read = (name: string) => fs.readFileSync(path.join(__dirname, 'seeds', name), 'utf8');

  it('no longer describes WeChat as the login method', () => {
    for (const name of ['terms.zh.html', 'privacy.zh.html']) {
      const html = read(name);
      expect(html).not.toContain('微信授权登录');
      expect(html).not.toContain('unionid');
      expect(html).not.toContain('openid');
    }
  });

  it('describes email registration and the password hash', () => {
    expect(read('terms.zh.html')).toContain('邮箱注册');
    expect(read('privacy.zh.html')).toContain('邮箱地址');
    expect(read('privacy.zh.html')).toContain('加盐哈希');
  });

  it('says truthfully that data is stored in Singapore, outside mainland China, and no longer claims a domestic Aliyun data center', () => {
    for (const name of ['privacy.zh.html', 'terms.zh.html']) {
      const html = read(name);
      expect(html).toContain('新加坡的亚马逊云科技');
      expect(html).toContain('位于中华人民共和国境外');
      expect(html).not.toContain('境内的阿里云');
      expect(html).not.toContain('阿里云');
    }
  });

  it('gives the cross-border notice: recipient, purpose, method, data types, how to exercise rights, and what continuing means', () => {
    const html = read('privacy.zh.html');
    const start = html.indexOf('个人信息出境说明');
    expect(start).toBeGreaterThan(-1);
    const section = html.slice(start, html.indexOf('</p>', start));
    for (const part of ['境外接收方', '处理目的', '处理方式', '涉及的个人信息', '行使', '同意上述个人信息出境']) {
      expect(section).toContain(part);
    }
  });

  it('lists every third party that processes personal information', () => {
    const html = read('privacy.zh.html');
    const start = html.indexOf('委托下列第三方处理您的个人信息');
    const end = html.indexOf('各第三方的个人信息处理规则');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const section = html.slice(start, end);

    expect(section).toContain('<table>');
    for (const party of ['亚马逊云科技', 'DeepSeek', 'Amazon SES', '支付宝', 'Apple']) {
      expect(section).toContain(party);
    }
  });

  it('names Alipay as the payment provider and no longer mentions WeChat Pay anywhere', () => {
    for (const name of ['terms.zh.html', 'privacy.zh.html']) {
      const html = read(name);
      expect(html).toContain('支付宝');
      expect(html).not.toContain('微信');
      expect(html).not.toContain('财付通');
    }
  });

  it('states what changed in this version, so users re-confirming know why', () => {
    for (const name of ['terms.zh.html', 'privacy.zh.html']) {
      expect(read(name)).toContain('本次更新（V1.5）的主要变化');
    }
    expect(read('terms.zh.html')).toContain('见第六条第（二）项');
  });

  // 退款规则和 App 里公示的规则、后端的判定必须一致：整笔一点没用、两个月内、赠送不可退、先用赠送再按时间先后
  it('terms: the refund clause matches what the app actually does (whole order, nothing consumed, within two months, gift excluded, consumption order)', () => {
    const html = read('terms.zh.html');
    const start = html.indexOf('（五）退款');
    expect(start).toBeGreaterThan(-1);
    const clause = html.slice(start, html.indexOf('</p>', start));

    for (const part of ['已消耗的点数不予退还', '付款后两个月内', '一点都尚未被消耗', '该笔订单的实际支付金额', '原路退回您的支付宝账户', '注册赠送的点数不可退款', '不计入可退款金额', '先使用赠送点数，再按充值时间由早到晚使用', '最迟不超过15个工作日']) {
      expect(clause, part).toContain(part);
    }
  });

  it('terms: the old partial-refund promise is gone (it would contradict whole-order refunds)', () => {
    const html = read('terms.zh.html');
    expect(html).not.toContain('就尚未消耗的充值点数申请退款');
    expect(html).not.toContain('按比例相应扣减');
    expect(html).not.toContain('15个工作日内完成审核');
  });
});

describe('English legal documents', () => {
  const read = (name: string) => fs.readFileSync(path.join(__dirname, 'seeds', name), 'utf8');
  const count = (html: string, tag: string) => (html.match(new RegExp(`<${tag}[\\s>]`, 'gi')) ?? []).length;
  const TAGS = ['h1', 'h2', 'h3', 'p', 'li', 'ul', 'ol', 'table', 'tr', 'td', 'th', 'strong'];

  it.each(['terms', 'privacy'])('%s：结构与中文版一一对应', (type) => {
    const zh = read(`${type}.zh.html`);
    const en = read(`${type}.en.html`);
    for (const tag of TAGS) expect(count(en, tag), `${type} <${tag}>`).toBe(count(zh, tag));
  });

  it.each(['terms', 'privacy'])('%s：英文版没有汉字', (type) => {
    expect(read(`${type}.en.html`)).not.toMatch(/[一-鿿]/);
  });

  it('如实说明数据存放在新加坡、位于中华人民共和国境外（不缩为"mainland China"），不再提阿里云或微信', () => {
    for (const name of ['privacy.en.html', 'terms.en.html']) {
      const html = read(name);
      expect(html).toContain('Singapore');
      expect(html).toMatch(/outside (of )?the (territory of the )?People's Republic of China/i);
      expect(html).not.toMatch(/outside mainland China/i);
      expect(html).not.toMatch(/Alibaba|Aliyun|WeChat|Tenpay/i);
    }
  });

  it('列出每一个处理个人信息的第三方，并提到支付宝', () => {
    const privacy = read('privacy.en.html');
    for (const party of ['Amazon Web Services', 'DeepSeek', 'Amazon SES', 'Alipay', 'Apple']) {
      expect(privacy, party).toContain(party);
    }
    expect(read('terms.en.html')).toContain('Alipay');
  });

  it('描述邮箱注册和密码的加盐哈希', () => {
    expect(read('terms.en.html')).toMatch(/email/i);
    expect(read('privacy.en.html')).toMatch(/salted hash/i);
  });

  it('英文版含 Tavily、V1.4（历史）、December 21, 2026（生效日），不含汉字；四份文档版本号相同', () => {
    for (const type of ['terms', 'privacy'] as const) {
      const en = read(`${type}.en.html`);
      expect(en, `${type}.en.html contains Tavily`).toContain('Tavily');
      expect(en, `${type}.en.html contains V1.4`).toContain('V1.4');
      expect(en, `${type}.en.html contains December 21, 2026`).toContain('December 21, 2026');
      expect(en, `${type}.en.html has no CJK`).not.toMatch(/[一-鿿]/);
    }
    expect(LEGAL_CURRENT_VERSION).toBe('2026-12-21');
  });
});

describe('协议文案披露联网搜索服务商', () => {
  const seedText = (type: string) => fs.readFileSync(path.join(__dirname, 'seeds', `${type}.zh.html`), 'utf8');

  it('隐私政策的第三方表格和使用说明里提到联网搜索服务商，且说明不发送账号信息', () => {
    const privacy = seedText('privacy');
    expect(privacy).toContain('Tavily');
    expect(privacy).toContain('搜索关键词');
    expect(privacy).toContain('不发送您的账号信息');
  });

  it('用户协议的数据处理条款和第三方责任条款里提到联网搜索服务商', () => {
    const terms = seedText('terms');
    expect(terms).toContain('联网搜索服务商（Tavily）');
    expect(terms).toContain('支付宝、DeepSeek、联网搜索服务商、亚马逊云科技');
  });

  it('版本号已经升级到发布日', () => {
    expect(LEGAL_CURRENT_VERSION).toBe('2026-12-21');
  });

  it('用户协议版本记录里有 V1.3 条目，包含联网搜索服务商披露说明', () => {
    const terms = seedText('terms');
    expect(terms).toContain('V1.3');
    expect(terms).toContain('披露联网搜索服务商（Tavily）及搜索关键词的处理方式');
  });
});
