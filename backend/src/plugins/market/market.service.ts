import { randomBytes } from 'crypto';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import { errorKind } from '../../common/error.util';
import { currentLanguage } from '../../i18n/language-context';
import type { Language } from '../../i18n/language';
// Nest 按构造函数参数的类型注入，这几个类必须值导入
import { TestAccountOwners } from '../../test-account/test-account-owners';
import type { User } from '../../users/entities/user.entity';
import { PluginNotFoundError } from '../plugin-errors';
import { PluginInstallationsService } from '../plugin-installations.service';
import { validateProviders } from '../plugin-registry';
import type { PluginProvider } from '../plugin.types';
import { MarketPlugin } from './entities/market-plugin.entity';
import { MarketReport } from './entities/market-report.entity';
import { badText, isGoodAuthorName } from './market-checks';
import { MarketChangedError, MarketForbiddenError, MarketInvalidError } from './market-errors';
import { MARKET_LIMITS, mt } from './market-texts';
import { PackageKinds, type PackageKind } from './package-kind';

export interface MarketStatus {
  id: string | null;
  state: 'none' | 'listed' | 'delisted' | 'blocked';
  pending: boolean;
  rejectReason: string | null;
  blockReason: string | null;
  authorName: string | null;
}

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newMarketId = () => `m-${[...randomBytes(8)].map(b => ID_CHARS[b % 36]).join('')}`;

/** 审核动作带着看到的那一版；条件更新对不上说明作者刚又交过或撤回了 */
function changedUnless(affected: number | undefined): void {
  if (!affected) throw new MarketChangedError();
}

@Injectable()
export class MarketService {
  private readonly logger = new Logger(MarketService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly kinds: PackageKinds,
    private readonly config: ConfigService,
    private readonly installations: PluginInstallationsService,
    @Optional() private readonly testAccountOwners?: TestAccountOwners,
  ) {}

  private get plugins() { return this.dataSource.getRepository(MarketPlugin); }
  private get reports() { return this.dataSource.getRepository(MarketReport); }

  // ── 谁能用 ──

  private listOf(key: string): string[] {
    return (this.config.get<Array<string | number>>(`plugin_market.${key}`) ?? []).map(String);
  }

  /** 审核账户只认配置里写明的编号，没有 "*"，测试账户不算 */
  canReview(user: Pick<User, 'id' | 'isTest'>): boolean {
    return user.isTest !== true && this.listOf('reviewer_user_ids').includes(String(user.id));
  }

  /** 能不能浏览和安装；测试账户跟着主人 */
  canUse(user: Pick<User, 'id' | 'isTest'>): boolean {
    const ids = [...this.listOf('allowed_user_ids'), ...this.listOf('reviewer_user_ids')];
    if (ids.includes('*') || ids.includes(String(user.id))) return true;
    return user.isTest === true && (this.testAccountOwners?.all() ?? []).some(owner => ids.includes(owner));
  }

  assertCanUse(user: User): void {
    if (!this.canUse(user)) throw new MarketForbiddenError();
  }

  // ── 把一行变成能用的插件 ──

  /** pkg 缺省用市场上的那一版。包没了或读不出来时给一个空插件，装过的人还能卸载 */
  private provider(row: MarketPlugin, pkg: unknown = row.package): PluginProvider {
    const kind = this.kinds.get(row.kind);
    let provider: PluginProvider | null = null;
    if (kind && pkg) {
      try {
        provider = kind.toProvider(row.id, kind.parse(pkg));
      } catch (err) {
        this.logger.error(`市场插件 ${row.id} 读不出来：${errorKind(err)}`);
      }
    }
    provider ??= inertProvider(row);
    provider.manifest.market = {
      authorName: row.authorName ?? '',
      state: row.state === 'new' ? 'listed' : row.state,
      reason: row.blockReason,
    };
    return provider;
  }

  /** 已上架的谁都查得到；下架的只有装过、任务里记着的人查得到 */
  async providerFor(id: string, userId: string): Promise<PluginProvider | null> {
    const row = await this.plugins.findOneBy({ id });
    if (!row || row.state === 'new') return null;
    if (row.state !== 'listed' && !(await this.installations.usedIds(userId)).has(id)) return null;
    return this.provider(row);
  }

  async providersFor(ids: Iterable<string>): Promise<PluginProvider[]> {
    const wanted = [...ids].filter(id => id.startsWith('m-'));
    if (wanted.length === 0) return [];
    const rows = await this.plugins.find({ where: { id: In(wanted) }, order: { createdAt: 'ASC' } });
    return rows.filter(r => r.state !== 'new').map(r => this.provider(r));
  }

  /** 新装：要在名单里，而且还在市场上 */
  async assertInstallable(user: User, id: string): Promise<void> {
    this.assertCanUse(user);
    const row = await this.plugins.findOneBy({ id, state: 'listed' });
    if (!row || !(this.provider(row).allowsMarketUser?.(user.id, user.isTest === true) ?? true)) throw new PluginNotFoundError();
  }

  // ── 市场 ──

  async listed(user: User, language: Language): Promise<PluginProvider[]> {
    this.assertCanUse(user);
    const rows = await this.plugins.find({ where: { state: 'listed' }, order: { publishedAt: 'DESC' } });
    return rows.map(r => this.provider(r))
      .filter(p => p.allowsMarketUser?.(user.id, user.isTest === true) ?? true)
      .filter(p => !p.manifest.singleLanguage || p.manifest.singleLanguage === language);
  }

  // ── 作者 ──

  /** 是哪一类的原件；不是他的、不存在的是 null */
  private async sourceOf(userId: string, sourceId: string): Promise<{ kind: PackageKind; raw: unknown } | null> {
    for (const kind of this.kinds.all()) {
      const raw = await kind.source(userId, sourceId);
      if (raw !== null) return { kind, raw };
    }
    return null;
  }

  async status(user: User, sourceId: string): Promise<MarketStatus> {
    this.assertCanUse(user);
    const userId = user.id;
    const row = await this.plugins.findOneBy({ authorId: userId, sourceId });
    return {
      id: row?.id ?? null,
      state: !row || row.state === 'new' ? 'none' : row.state,
      pending: !!row?.pendingPackage,
      rejectReason: row?.rejectReason ?? null,
      blockReason: row?.blockReason ?? null,
      authorName: row?.pendingAuthorName ?? row?.authorName
        ?? (await this.plugins.findOne({ where: { authorId: userId }, order: { submittedAt: 'DESC' } }))?.authorName ?? null,
    };
  }

  async submit(user: User, sourceId: string, authorName: unknown): Promise<void> {
    this.assertCanUse(user);
    // 测试账户的数据每天清空，不让它上架
    if (user.isTest === true) throw new MarketForbiddenError();
    const lang = currentLanguage();
    const source = await this.sourceOf(user.id, sourceId);
    if (!source) throw new PluginNotFoundError();
    const name = typeof authorName === 'string' ? authorName.trim() : '';
    if (!name) throw new MarketInvalidError(mt('missingAuthor', lang));
    if (!isGoodAuthorName(name)) throw new MarketInvalidError(mt('badAuthor', lang));
    const { kind } = source;
    const pkg = kind.parse(source.raw);
    const bad = badText(kind.reviewFacts(pkg).map(f => ({ label: f.label[lang], text: f.text, external: f.external })));
    if (bad) throw new MarketInvalidError(mt(bad.external ? 'badTextExternal' : 'badText', lang, { label: bad.label, found: bad.found }));

    const row = await this.plugins.findOneBy({ authorId: user.id, sourceId });
    if (row?.package && kind.checkUpgrade) kind.checkUpgrade(kind.parse(row.package), pkg);
    const id = row?.id ?? newMarketId();
    const { manifest } = kind.toProvider(id, pkg);
    validateProviders([kind.toProvider(id, pkg)]);
    const pending = { pendingPackage: pkg as object, pendingAuthorName: name, submittedAt: new Date(), rejectReason: null };
    if (row) {
      await this.plugins.update({ id }, { ...pending, pendingRev: row.pendingRev + 1 });
    } else {
      try {
        await this.plugins.insert({
          id, authorId: user.id, sourceId, kind: kind.kind, pendingRev: 1, ...pending,
          name: manifest.name.zh, icon: { glyph: manifest.icon.glyph.zh, color: manifest.icon.color },
        });
      } catch (err) {
        // 两台设备同时交第一次：唯一索引挡住后一个
        if ((err as { code?: string }).code === '23505') throw new MarketChangedError();
        throw err;
      }
    }
  }

  async withdraw(user: User, sourceId: string): Promise<void> {
    this.assertCanUse(user);
    await this.plugins.update({ authorId: user.id, sourceId }, { pendingPackage: null, pendingAuthorName: null, submittedAt: null });
  }

  async unlist(user: User, sourceId: string): Promise<void> {
    this.assertCanUse(user);
    await this.plugins.update({ authorId: user.id, sourceId, state: 'listed' }, { state: 'delisted' });
  }

  // ── 装的人反映问题 ──

  async report(user: User, id: string, text: unknown): Promise<void> {
    this.assertCanUse(user);
    const userId = user.id;
    if (!id.startsWith('m-') || !(await this.installations.isInstalled(userId, id))) throw new PluginNotFoundError();
    const body = typeof text === 'string' ? text.trim() : '';
    if (!body || body.length > MARKET_LIMITS.report) throw new MarketInvalidError(mt('badReport', currentLanguage()));
    await this.reports.upsert({ userId, marketId: id, text: body, createdAt: new Date() }, ['userId', 'marketId']);
  }

  // ── 审核 ──

  /** skipReporter 的反映不计：站长后台不算测试账户的 */
  async reviewQueue(skipReporter?: string): Promise<{
    pending: MarketPlugin[]; listed: MarketPlugin[]; reported: MarketPlugin[]; counts: Map<string, number>; latest: Map<string, Date>;
  }> {
    const rows = await this.plugins.find({ order: { submittedAt: 'ASC', publishedAt: 'DESC' } });
    const counts = new Map<string, number>();
    const latest = new Map<string, Date>();
    for (const r of await this.reports.find({ order: { createdAt: 'ASC' } })) {
      if (String(r.userId) === skipReporter) continue;
      counts.set(r.marketId, (counts.get(r.marketId) ?? 0) + 1);
      latest.set(r.marketId, r.createdAt);
    }
    return {
      pending: rows.filter(r => r.pendingPackage),
      listed: rows.filter(r => !r.pendingPackage && r.state === 'listed'),
      reported: rows.filter(r => counts.has(r.id)),
      counts,
      latest,
    };
  }

  /** 审核页里看的那一份：有等审核的看它，没有看市场上的 */
  async reviewItem(id: string) {
    const row = await this.plugins.findOneBy({ id });
    const raw = row?.pendingPackage ?? row?.package;
    const kind = row && this.kinds.get(row.kind);
    if (!row || !raw || !kind) return null;
    const pkg = kind.parse(raw);
    const reports = await this.reports.find({ where: { marketId: id }, order: { createdAt: 'DESC' }, take: 50 });
    return { row, kind, pkg, reports };
  }

  async approve(id: string, rev: number): Promise<void> {
    const result = await this.dataSource.query(
      `UPDATE market_plugins
          SET package = pending_package, author_name = pending_author_name, state = 'listed', published_at = now(),
              pending_package = NULL, pending_author_name = NULL, submitted_at = NULL, reject_reason = NULL, block_reason = NULL
        WHERE id = $1 AND pending_rev = $2 AND pending_package IS NOT NULL`,
      [id, rev],
    );
    changedUnless(result?.[1]);
    const row = await this.plugins.findOneByOrFail({ id });
    const { manifest } = this.provider(row);
    await this.plugins.update({ id }, { name: manifest.name.zh, icon: { glyph: manifest.icon.glyph.zh, color: manifest.icon.color } });
  }

  async reject(id: string, rev: number, reason: string): Promise<void> {
    const result = await this.dataSource.query(
      `UPDATE market_plugins
          SET pending_package = NULL, pending_author_name = NULL, submitted_at = NULL, reject_reason = $3
        WHERE id = $1 AND pending_rev = $2 AND pending_package IS NOT NULL`,
      [id, rev, this.reasonOf(reason)],
    );
    changedUnless(result?.[1]);
  }

  /** 审核下架：装过的人立刻停用。包换成退役后的样子，想恢复要作者重新交、重新审 */
  async block(id: string, reason: string): Promise<void> {
    const why = this.reasonOf(reason);
    const row = await this.plugins.findOneBy({ id });
    if (!row?.package) throw new MarketChangedError();
    const kind = this.kinds.get(row.kind);
    const retired = kind?.retire ? (kind.retire(kind.parse(row.package)) as object) : null;
    await this.plugins.update({ id }, {
      state: 'blocked', package: retired, blockReason: why,
      pendingPackage: null, pendingAuthorName: null, submittedAt: null,
    });
  }

  async dismissReports(id: string): Promise<void> {
    await this.reports.delete({ marketId: id });
  }

  private reasonOf(reason: string): string {
    const why = (reason ?? '').trim().slice(0, MARKET_LIMITS.reason);
    if (!why) throw new MarketInvalidError(mt('emptyReason', currentLanguage()));
    return why;
  }
}

/** 没有包的市场插件：什么都不做，只够认出来、卸载 */
function inertProvider(row: MarketPlugin): PluginProvider {
  const both = (s: string) => ({ zh: s, en: s });
  const intro = { zh: mt('retiredIntro', 'zh'), en: mt('retiredIntro', 'en') };
  return {
    manifest: {
      id: row.id, kind: 'recipe', name: both(row.name), icon: { glyph: both(row.icon.glyph), color: row.icon.color },
      intro, description: intro, dataLocation: intro, willDo: [], cannotDo: [], needsAccount: false, hasDailyCard: false,
    },
    capabilities: [],
    getPage: async ctx => ({ title: row.name, blocks: [{ type: 'text', text: mt('retiredPage', ctx.language) }] }),
    handleAction: async () => ({}),
    onUninstall: async () => {},
  };
}
