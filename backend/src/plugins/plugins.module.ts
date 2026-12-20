import { Module } from '@nestjs/common';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginRegistry } from './plugin-registry';
import { PluginRuntime } from './plugin-runtime';
import { PLUGIN_PROVIDERS } from './plugin.types';
import { PluginsController } from './plugins.controller';
import { PluginChatBridge } from './plugin-chat.bridge';

@Module({
  controllers: [PluginsController],
  providers: [
    PluginRegistry,
    PluginInstallationsService,
    PluginRuntime,
    PluginChatBridge,
    // Task 3.5 在这里加入 AiNewsProvider
    { provide: PLUGIN_PROVIDERS, useFactory: () => [] },
  ],
  exports: [PluginRuntime, PluginRegistry, PluginInstallationsService, PluginChatBridge],
})
export class PluginsModule {}
