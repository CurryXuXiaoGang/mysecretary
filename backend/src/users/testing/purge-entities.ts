import { MarketPlugin } from '../../plugins/market/entities/market-plugin.entity';
import { MarketReport } from '../../plugins/market/entities/market-report.entity';
import { User } from '../entities/user.entity';
import { CreditPackage } from '../../billing/entities/credit-package.entity';
import { PurchaseOrder } from '../../billing/entities/purchase-order.entity';
import { CreditTransaction } from '../../billing/entities/credit-transaction.entity';
import { UserCredits } from '../../billing/entities/user-credits.entity';
import { QuotaUsageLog } from '../../billing/entities/quota-usage-log.entity';
import { ChatMessage } from '../../chat/entities/chat-message.entity';
import { Task } from '../../tasks/entities/task.entity';
import { TaskUndoBatch } from '../../tasks/entities/task-undo-batch.entity';
import { TaskUndoOperation } from '../../tasks/entities/task-undo-operation.entity';
import { CalendarSyncAck } from '../../calendar-sync/entities/calendar-sync-ack.entity';
import { BatchComputeLog } from '../../batch-compute/entities/batch-compute-log.entity';
import { UserFeedback } from '../../feedback/entities/user-feedback.entity';
import { PluginInstallation } from '../../plugins/entities/plugin-installation.entity';
import { AiNewsDigest } from '../../plugins/ai-news/entities/ai-news-digest.entity';
import { PluginConnection } from '../../plugins/entities/plugin-connection.entity';
import { PluginOAuthState } from '../../plugins/entities/plugin-oauth-state.entity';
import { PluginAppFlow } from '../../plugins/entities/plugin-app-flow.entity';
import { FeishuNotesTarget } from '../../plugins/feishu-notes/entities/feishu-notes-target.entity';
import { UserPlugin } from '../../plugins/recipes/entities/user-plugin.entity';
import { PluginRecord } from '../../plugins/recipes/entities/plugin-record.entity';
import { PluginDailyContent } from '../../plugins/recipes/entities/plugin-daily-content.entity';
import { UsageEvent } from '../../analytics/entities/usage-event.entity';
import { ReviewAdvice } from '../../review-advice/entities/review-advice.entity';
import { ReviewLabel } from '../../review-categories/entities/review-label.entity';
import { ReviewLabelClaim } from '../../review-categories/entities/review-label-claim.entity';

import { RemotePlugin } from '../../plugins/remote/entities/remote-plugin.entity';
import { RemotePluginDisabled } from '../../plugins/remote/entities/remote-plugin-disabled.entity';

// 注销清除涉及的全部表对应的实体，测试库用它们建表
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, TaskUndoBatch, TaskUndoOperation, CalendarSyncAck, BatchComputeLog, UserFeedback, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, PluginAppFlow, FeishuNotesTarget, UserPlugin, PluginRecord, PluginDailyContent, UsageEvent, ReviewAdvice, ReviewLabel, ReviewLabelClaim, MarketPlugin, MarketReport, RemotePlugin, RemotePluginDisabled];
