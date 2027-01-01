import { PluginDirectory } from '../plugin-directory';
import { PluginRegistry } from '../plugin-registry';
import type { UserPluginsService } from '../recipes/user-plugins.service';
import type { PluginInstallationsService } from '../plugin-installations.service';
import type { PluginProvider } from '../plugin.types';

/** 只有官方插件、没有任何自建插件的目录：给直接 new PluginRuntime / PluginConnectionService 的单元测试用，不连库 */
export function officialDirectory(providers: PluginProvider[]): PluginDirectory {
  const noRecipes = {
    listMine: async () => [],
    providersFor: async () => [],
    providerFor: async () => null,
  } as unknown as UserPluginsService;
  const nothingUsed = { usedIds: async () => new Set<string>(), storedIds: async () => new Set<string>() } as unknown as PluginInstallationsService;
  return new PluginDirectory(new PluginRegistry(providers), noRecipes, nothingUsed);
}
