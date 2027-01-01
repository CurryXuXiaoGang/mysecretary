import { Module } from '@nestjs/common';
import { PluginsModule } from '../plugins/plugins.module';
import { OwnerInsightsController } from './owner-insights.controller';
import { OwnerInsightsService } from './owner-insights.service';
import { OwnerTokenGuard } from './owner-token.guard';

// 站长后台的统计取数接口。「要我做的」那个接口在 plugins 模块里，两处共用同一个守卫
@Module({
  imports: [PluginsModule],
  controllers: [OwnerInsightsController],
  providers: [OwnerInsightsService, OwnerTokenGuard],
})
export class OwnerModule {}
