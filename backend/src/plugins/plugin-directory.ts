import { Injectable } from '@nestjs/common';
import { PluginRegistry } from './plugin-registry';
import { PluginNotFoundError } from './plugin-errors';
import type { PluginAudience, PluginProvider } from './plugin.types';
// Nest 按构造函数参数的类型注入，必须值导入
import { UserPluginsService } from './recipes/user-plugins.service';

// 按用户查插件的唯一入口：官方插件在 PluginRegistry（启动时固定），自建插件按请求从库里读
@Injectable()
export class PluginDirectory {
  constructor(
    private readonly registry: PluginRegistry,
    private readonly userPlugins: UserPluginsService,
  ) {}

  // isTestAccount 原样交给登记处（测试账户能看到主人名单里任一人能看到的官方插件）；自建插件只按 audience.userId 查，不吃这条规则

  /** 官方可用的 + 这个用户的自建插件（跳过读不出来的） */
  async available(audience: PluginAudience, isTestAccount = false): Promise<PluginProvider[]> {
    const mine = await this.userPlugins.providersFor(audience.userId);
    return [...this.registry.availableTo(audience, isTestAccount), ...mine];
  }

  /** u- 开头：查这个用户的自建插件，不是他的、不存在、读不出来都抛 PluginNotFoundError；否则交给登记处 */
  async getAvailable(id: string, audience: PluginAudience, isTestAccount = false): Promise<PluginProvider> {
    if (id.startsWith('u-')) {
      const provider = await this.userPlugins.providerFor(id, audience.userId);
      if (!provider) throw new PluginNotFoundError();
      return provider;
    }
    return this.registry.getAvailable(id, audience, isTestAccount);
  }

  /** 目录用：官方可用的 + 这个用户的全部自建插件（含读不出来的，provider 为 null） */
  async catalog(
    audience: PluginAudience,
    isTestAccount = false,
  ): Promise<Array<{ id: string; provider: PluginProvider | null; mine: boolean; raw?: unknown }>> {
    const official = this.registry.availableTo(audience, isTestAccount)
      .map(p => ({ id: p.manifest.id, provider: p as PluginProvider | null, mine: false }));
    const rows = await this.userPlugins.listMine(audience.userId);
    return [...official, ...rows.map(r => ({ id: r.id, provider: r.provider as PluginProvider | null, mine: true, raw: r.raw }))];
  }
}
