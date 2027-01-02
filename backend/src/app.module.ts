import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import * as yaml from 'js-yaml';
import * as fs from 'fs';
import * as path from 'path';
import { UsersModule } from './users/users.module';
import { ChatModule } from './chat/chat.module';
import { TasksModule } from './tasks/tasks.module';
import { CalendarSyncModule } from './calendar-sync/calendar-sync.module';
import { BillingModule } from './billing/billing.module';
import { BatchComputeModule } from './batch-compute/batch-compute.module';
import { FeedbackModule } from './feedback/feedback.module';
import { OwnerModule } from './owner/owner.module';
import { PluginsModule } from './plugins/plugins.module';
import { ReviewAdviceModule } from './review-advice/review-advice.module';
import { ReviewCategoriesModule } from './review-categories/review-categories.module';
import { VoiceModule } from './voice/voice.module';
import { TestAccountModule } from './test-account/test-account.module';
import { ClientErrorsModule } from './client-errors/client-errors.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { UsageEvent } from './analytics/entities/usage-event.entity';
import { UsageDaily } from './analytics/entities/usage-daily.entity';
import { UserFeedback } from './feedback/entities/user-feedback.entity';
import { ReviewAdvice } from './review-advice/entities/review-advice.entity';
import { ReviewLabel } from './review-categories/entities/review-label.entity';
import { ReviewLabelClaim } from './review-categories/entities/review-label-claim.entity';
import { User } from './users/entities/user.entity';
import { Task } from './tasks/entities/task.entity';
import { TaskUndoBatch } from './tasks/entities/task-undo-batch.entity';
import { TaskUndoOperation } from './tasks/entities/task-undo-operation.entity';
import { ChatMessage } from './chat/entities/chat-message.entity';
import { CreditPackage } from './billing/entities/credit-package.entity';
import { PurchaseOrder } from './billing/entities/purchase-order.entity';
import { QuotaUsageLog } from './billing/entities/quota-usage-log.entity';
import { UserCredits } from './billing/entities/user-credits.entity';
import { CreditTransaction } from './billing/entities/credit-transaction.entity';
import { BatchComputeLog } from './batch-compute/entities/batch-compute-log.entity';
import { CalendarSyncAck } from './calendar-sync/entities/calendar-sync-ack.entity';
import { PluginInstallation } from './plugins/entities/plugin-installation.entity';
import { PluginConnection } from './plugins/entities/plugin-connection.entity';
import { PluginOAuthState } from './plugins/entities/plugin-oauth-state.entity';
import { PluginAppFlow } from './plugins/entities/plugin-app-flow.entity';
import { AiNewsDigest } from './plugins/ai-news/entities/ai-news-digest.entity';
import { FeishuNotesTarget } from './plugins/feishu-notes/entities/feishu-notes-target.entity';
import { UserPlugin } from './plugins/recipes/entities/user-plugin.entity';
import { PluginRecord } from './plugins/recipes/entities/plugin-record.entity';
import { PluginDailyContent } from './plugins/recipes/entities/plugin-daily-content.entity';
import { MarketPlugin } from './plugins/market/entities/market-plugin.entity';
import { MarketReport } from './plugins/market/entities/market-report.entity';
import { RemotePlugin } from './plugins/remote/entities/remote-plugin.entity';
import { RemotePluginDisabled } from './plugins/remote/entities/remote-plugin-disabled.entity';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { SessionModule } from './session/session.module';
import { HealthController } from './health/health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        () => {
          const configPath = path.join(process.cwd(), 'config.yaml');
          if (fs.existsSync(configPath)) {
            return yaml.load(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
          }
          return {};
        },
      ],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        url: configService.get<string>('database.url'),
        entities: [
          User,
          Task,
          TaskUndoBatch,
          TaskUndoOperation,
          ChatMessage,
          CreditPackage,
          PurchaseOrder,
          QuotaUsageLog,
          UserCredits,
          CreditTransaction,
          BatchComputeLog,
          CalendarSyncAck,
          UserFeedback,
          PluginInstallation,
          PluginConnection,
          PluginOAuthState,
          PluginAppFlow,
          AiNewsDigest,
          FeishuNotesTarget,
          UserPlugin,
          PluginRecord,
          PluginDailyContent,
          MarketPlugin,
          MarketReport,
          RemotePlugin,
          RemotePluginDisabled,
          UsageEvent,
          UsageDaily,
          ReviewAdvice,
          ReviewLabel,
          ReviewLabelClaim,
        ],
        synchronize: configService.get<string>('app.env') !== 'production',
        // 不开 query 和 error：TypeORM 自带的日志会把参数一起打印出来
        logging: configService.get<string>('app.env') === 'development' ? ['schema', 'warn'] : false,
      }),
      inject: [ConfigService],
    }),
    ScheduleModule.forRoot(),
    AnalyticsModule,
    SessionModule,
    UsersModule,
    ChatModule,
    TasksModule,
    CalendarSyncModule,
    BillingModule,
    BatchComputeModule,
    FeedbackModule,
    PluginsModule,
    OwnerModule,
    ReviewAdviceModule,
    ReviewCategoriesModule,
    TestAccountModule,
    VoiceModule,
    ClientErrorsModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule {}
