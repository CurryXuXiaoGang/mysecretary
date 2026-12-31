import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskPlanService } from './task-plan.service';
import { TaskUndoService } from './task-undo.service';

@Module({
  imports: [TypeOrmModule.forFeature([Task, TaskUndoBatch, TaskUndoOperation])],
  controllers: [TasksController],
  providers: [TasksService, TaskUndoService, TaskPlanService],
  exports: [TasksService, TaskPlanService],
})
export class TasksModule {}
