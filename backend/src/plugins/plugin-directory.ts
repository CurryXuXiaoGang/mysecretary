import { Injectable, Optional } from '@nestjs/common';
// Nest 按构造函数参数的类型注入，必须值导入
import { MarketService } from './market/market.service';
import { PluginRegistry } from './plugin-registry';
import { PluginNotFoundError } from './plugin-errors';
// Nest 按构造函数参数的类型注入，必须值导入
import { PluginInstallationsService } from './plugin-installations.service';
import type { PluginAudience, PluginProvider } from './plugin.types';
import { unavailableProvider } from './unavailable';
// Nest 按构造函数参数的类型注入，必须值导入
import { UserPluginsService } from './recipes/user-plugins.service';
// Nest 按构造函数参数的类型注入，必须值导入
import { RemotePluginsService } from './remote/remote-plugins.service';

// 按用户查插件的唯一入口：官方插件在 PluginRegistry（启动时固定），自建插件按请求从库里读
@Injectable()
export class PluginDirectory {
  constructor(
    private readonly registry: PluginRegistry,
    private readonly userPlugins: UserPluginsService,
    private readonly installations: PluginInstallationsService,
    @Optional() private readonly market?: MarketService,
    @Optional() private readonly remote?: RemotePluginsService,
  ) {}

  /** 官方插件本身，不看名单：断开时要通知对方撤销 */
  official(id: string): PluginProvider | undefined {
    return this.registry.all().find(p => p.manifest.id === id);
  }

  private async withUsed(audience: PluginAudience): Promise<PluginAudience> {
    return { ...audience, usedPluginIds: await this.installations.usedIds(audience.userId) };
  }

  // isTestAccount 原样交给登记处（测试账户能看到主人名单里任一人能看到的官方插件）；自建插件只按 audience.userId 查，不吃这条规则

  /** 官方可用的 + 这个用户的自建插件（跳过读不出来的） */
  async available(audience: PluginAudience, isTestAccount = false): Promise<PluginProvider[]> {
    const mine: PluginProvider[] = [
      ...await this.userPlugins.providersFor(audience.userId),
      ...await this.remote?.providersFor(audience.userId, isTestAccount) ?? [],
    ];
    const used = await this.withUsed(audience);
    const fromMarket = (await this.market?.providersFor(used.usedPluginIds!) ?? [])
      .filter(p => p.allowsMarketUser?.(audience.userId, isTestAccount) ?? true);
    return [...this.registry.availableTo(used, isTestAccount), ...mine, ...fromMarket];
  }

  /** u- 开头：查这个用户的自建插件，不是他的、不存在、读不出来都抛 PluginNotFoundError；否则交给登记处 */
  async getAvailable(id: string, audience: PluginAudience, isTestAccount = false): Promise<PluginProvider> {
    if (id.startsWith('u-')) {
      const provider = await this.userPlugins.providerFor(id, audience.userId);
      if (!provider) throw new PluginNotFoundError();
      return provider;
    }
    if (id.startsWith('m-')) {
      const provider = await this.market?.providerFor(id, audience.userId);
      if (!provider || !(provider.allowsMarketUser?.(audience.userId, isTestAccount) ?? true)) throw new PluginNotFoundError();
      return provider;
    }
    if (id.startsWith('r-')) {
      const found = (await this.remote?.providersFor(audience.userId, isTestAccount))?.find(p => p.manifest.id === id);
      if (!found) throw new PluginNotFoundError();
      return found;
    }
    return this.registry.getAvailable(id, await this.withUsed(audience), isTestAccount);
  }

  /** 移出名单以后还存着东西的、和读不出来的自己接入的（空壳）。只给目录、详情、断开、卸载用；聊天和插件页走 available / getAvailable，碰不到 */
  private async unavailable(audience: PluginAudience, isTestAccount: boolean): Promise<PluginProvider[]> {
    const stored = await this.installations.storedIds(audience.userId);
    const usable = new Set(this.registry.availableTo(await this.withUsed(audience), isTestAccount).map(p => p.manifest.id));
    const official = this.registry.all().filter(p => stored.has(p.manifest.id) && !usable.has(p.manifest.id));
    const fromMarket = (await this.market?.providersFor(stored) ?? [])
      .filter(p => !(p.allowsMarketUser?.(audience.userId, isTestAccount) ?? true));
    return [
      ...[...official, ...fromMarket].map(unavailableProvider),
      ...await this.remote?.stranded(audience.userId, isTestAccount) ?? [],
    ];
  }

  /** 看详情、断开、卸载用：能用的，或者用不了但还存着东西的。不看名单，别人的和没存过东西的照旧找不到 */
  async getStored(id: string, audience: PluginAudience, isTestAccount = false): Promise<PluginProvider> {
    try {
      return await this.getAvailable(id, audience, isTestAccount);
    } catch (err) {
      if (!(err instanceof PluginNotFoundError)) throw err;
      const found = (await this.unavailable(audience, isTestAccount)).find(p => p.manifest.id === id);
      if (!found) throw err;
      return found;
    }
  }

  /** 目录用：官方可用的 + 这个用户的全部自建插件（含读不出来的，provider 为 null） */
  async catalog(
    audience: PluginAudience,
    isTestAccount = false,
  ): Promise<Array<{ id: string; provider: PluginProvider | null; mine: boolean; raw?: unknown }>> {
    const official = this.registry.availableTo(await this.withUsed(audience), isTestAccount)
      .map(p => ({ id: p.manifest.id, provider: p as PluginProvider | null, mine: false }));
    const rows = await this.userPlugins.listMine(audience.userId);
    // 市场里的只列装着的；没装的在市场里看
    const fromMarket = (await this.market?.providersFor(await this.installations.installedIds(audience.userId)) ?? [])
      .filter(p => p.allowsMarketUser?.(audience.userId, isTestAccount) ?? true);
    const remote = await this.remote?.providersFor(audience.userId, isTestAccount) ?? [];
    return [
      ...official,
      ...remote.map(p => ({ id: p.manifest.id, provider: p as PluginProvider | null, mine: true })),
      ...rows.map(r => ({ id: r.id, provider: r.provider as PluginProvider | null, mine: true, raw: r.raw })),
      ...fromMarket.map(p => ({ id: p.manifest.id, provider: p as PluginProvider | null, mine: false })),
      ...(await this.unavailable(audience, isTestAccount))
        .map(p => ({ id: p.manifest.id, provider: p as PluginProvider | null, mine: p.manifest.id.startsWith('r-') })),
    ];
  }
}
