import { Inject, Injectable } from '@nestjs/common';
import type { PluginProvider } from './plugin.types';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginNotFoundError } from './plugin-errors';

@Injectable()
export class PluginRegistry {
  constructor(@Inject(PLUGIN_PROVIDERS) private readonly providers: PluginProvider[]) {}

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
