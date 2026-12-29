import { Global, Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { EventBatchLimiter } from './rate-limit';
import { UsageRollupService } from './usage-rollup.service';

// 全局：任何模块都能注入写入口。它不依赖别的业务模块，所以不会成环
@Global()
@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService, UsageRollupService, { provide: EventBatchLimiter, useFactory: () => new EventBatchLimiter() }],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
