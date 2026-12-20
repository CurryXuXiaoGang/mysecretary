import { Module } from '@nestjs/common';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginsController } from './plugins.controller';

@Module({
  controllers: [PluginsController],
  providers: [
    PluginRegistry,
    PluginInstallationsService,
    PluginRuntime,
    // Task 3.5 在这里加入 AiNewsProvider
    { provide: PLUGIN_PROVIDERS, useFactory: () => [] },
  ],
  exports: [PluginRuntime, PluginRegistry, PluginInstallationsService],
})
export class PluginsModule {}
