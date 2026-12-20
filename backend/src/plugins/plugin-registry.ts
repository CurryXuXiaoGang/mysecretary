import { Inject, Injectable } from '@nestjs/common';
import type { PluginProvider } from './plugin.types';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginNotFoundError } from './plugin-errors';

const PLUGIN_ID_RE = /^[a-z0-9-]{1,40}$/;
const CAPABILITY_NAME_RE = /^[a-z][a-z0-9_]{0,30}$/;

function validateProviders(providers: PluginProvider[]): void {
  const seenIds = new Set<string>();
  for (const p of providers) {
    const id = p.manifest.id;
    if (!PLUGIN_ID_RE.test(id)) {
      throw new Error(`插件 "${id}" 编号不合格：必须匹配 ^[a-z0-9-]{1,40}$`);
    }
    if (seenIds.has(id)) {
      throw new Error(`插件 "${id}" 编号重复`);
    }
    seenIds.add(id);
    if (p.capabilities.length > 5) {
      throw new Error(`插件 "${id}" 能力数量超过 5 项（当前 ${p.capabilities.length} 项）`);
    }
    for (const cap of p.capabilities) {
      if (!CAPABILITY_NAME_RE.test(cap.name)) {
        throw new Error(`插件 "${id}" 能力名 "${cap.name}" 不合格：必须匹配 ^[a-z][a-z0-9_]{0,30}$`);
      }
      if (cap.description.length > 200) {
        throw new Error(`插件 "${id}" 能力 "${cap.name}" 的说明超过 200 字（当前 ${cap.description.length} 字）`);
      }
    }
  }
}

@Injectable()
export class PluginRegistry {
  constructor(@Inject(PLUGIN_PROVIDERS) private readonly providers: PluginProvider[]) {
    validateProviders(providers);
  }

  all(): PluginProvider[] { return this.providers; }

  availableTo(userId: string): PluginProvider[] {
    return this.providers.filter(p => !p.isAvailableTo || p.isAvailableTo(userId));
  }

  // 不存在或对该用户不可用时抛 PluginNotFoundError
  getAvailable(id: string, userId: string): PluginProvider {
    const provider = this.availableTo(userId).find(p => p.manifest.id === id);
    if (!provider) throw new PluginNotFoundError();
    return provider;
  }
}
