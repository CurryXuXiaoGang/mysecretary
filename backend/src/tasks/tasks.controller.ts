import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { TasksService } from './tasks.service';
import { taskNotFound } from './task-errors';
import { User } from '../users/entities/user.entity';
import { todayCN, dateToCN } from '../common/date.util';
import { IsBoolean } from 'class-validator';
import { t } from '../i18n/messages';

const MONTH_PATTERN = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

class SetCompletionDto {
  @IsBoolean()
  completed: boolean;
}

@ApiTags('任务与日历')
@ApiBearerAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get('today')
  @ApiOperation({ summary: '获取当天日级别任务（打开App时调用）' })
  async getToday(@CurrentUser() user: User) {
    const today = todayCN(user.timezone);
    const tasks = await this.tasksService.getTodayTasks(user.id, today);
    return { date: today, tasks };
  }

  @Get('upcoming')
  @ApiOperation({ summary: '获取今天起30天内的日级别任务（用于日历同步）' })
  async getUpcoming(@CurrentUser() user: User) {
    const tz = user.timezone;
    const startDate = todayCN(tz);
    const endDate = dateToCN(new Date(Date.now() + 30 * 86400 * 1000), tz);
    const tasks = await this.tasksService.getUpcomingDailyTasks(user.id, startDate, endDate);
    return { startDate, endDate, tasks };
  }

  @Get('calendar-marks')
  @ApiOperation({ summary: '日历月视图打点数据' })
  @ApiQuery({ name: 'month', example: '2026-08' })
  async getCalendarMarks(@CurrentUser() user: User, @Query('month') month: string) {
    const marks = await this.tasksService.getCalendarMarks(user.id, month);
    return { month, marks };
  }

  // 要写在 :id 前面，不然 review 会被当成任务编号
  @Get('review')
  @ApiOperation({ summary: '按月复盘：安排和打勾的数量、各时段的打勾情况、延期最多的任务' })
  @ApiQuery({ name: 'month', example: '2026-12', required: false })
  async getReview(@CurrentUser() user: User, @Query('month') month?: string) {
    const today = todayCN(user.timezone);
    if (month !== undefined && !(typeof month === 'string' && MONTH_PATTERN.test(month))) {
      throw new BadRequestException(t('task.badMonth'));
    }
    return this.tasksService.getMonthlyReview(user.id, month ?? today.slice(0, 7), today);
  }

  @Get('hierarchy')
  @ApiOperation({ summary: '获取某年的年/月/周层级结构' })
  @ApiQuery({ name: 'year', example: '2026' })
  async getHierarchy(@CurrentUser() user: User, @Query('year') year: string) {
    const tasks = await this.tasksService.getHierarchy(user.id, parseInt(year));
    return { year, tasks };
  }

  @Get()
  @ApiOperation({ summary: '查看某天事项列表' })
  @ApiQuery({ name: 'date', example: '2026-08-30' })
  async getByDate(@CurrentUser() user: User, @Query('date') date: string) {
    const tasks = await this.tasksService.getTasksByDate(user.id, date);
    return { date, tasks };
  }

  @Get(':id')
  @ApiOperation({ summary: '任务详情（含层级链路）' })
  async getById(@CurrentUser() user: User, @Param('id') id: string) {
    const task = await this.tasksService.getTaskById(user.id, id);
    if (!task) return { error: t('task.notFound') };
    return task;
  }

  @Patch(':id/completion')
  @ApiOperation({ summary: '勾选或取消勾选日级任务的完成状态（只改完成状态和完成时间）' })
  async setCompletion(@CurrentUser() user: User, @Param('id') id: string, @Body() body: SetCompletionDto) {
    if (!/^\d{1,18}$/.test(id)) throw new NotFoundException(t('task.notFound'));
    return this.tasksService.setDailyTaskCompletion(id, user.id, body.completed, user.timezone);
  }

  @Delete(':id')
  @HttpCode(200)
  @ApiOperation({ summary: '直接删除一条日级任务（年、月、周目标只能通过聊天删除）' })
  async deleteTask(@CurrentUser() user: User, @Param('id') id: string) {
    if (!/^\d{1,18}$/.test(id)) throw taskNotFound();
    await this.tasksService.deleteDailyTask(id, user.id);
    return { success: true };
  }
}
