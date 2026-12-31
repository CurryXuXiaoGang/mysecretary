import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BatchComputeService } from './batch-compute.service';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { ChatModule } from '../chat/chat.module';
import { PluginsModule } from '../plugins/plugins.module';
import { TasksModule } from '../tasks/tasks.module';

@Module({
  imports: [TypeOrmModule.forFeature([User, Task, BatchComputeLog]), ChatModule, PluginsModule, TasksModule],
  providers: [BatchComputeService],
  exports: [BatchComputeService],
})
export class BatchComputeModule {}
